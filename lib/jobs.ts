import crypto from "node:crypto";
import { database } from "@/lib/db";

export type JobStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELED";

export interface ProcessingJob {
  id: string;
  projectId: string;
  type: "PROCESS_PROJECT" | "ANALYZE_REFERENCE" | "RENDER_CLIP";
  targetId: string | null;
  status: JobStatus;
  attempts: number;
  runAfter: number;
  leaseUntil: number | null;
  lockedBy: string | null;
  lastError: string | null;
}

interface JobRow {
  id: string;
  project_id: string;
  type: "PROCESS_PROJECT" | "ANALYZE_REFERENCE" | "RENDER_CLIP";
  target_id: string | null;
  status: JobStatus;
  attempts: number;
  run_after: number;
  lease_until: number | null;
  locked_by: string | null;
  last_error: string | null;
}

export function enqueueProjectJob(projectId: string, delayMs = 0): ProcessingJob {
  const db = database();
  const existing = db.prepare(`
    SELECT id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error
    FROM jobs
    WHERE project_id = ? AND type = 'PROCESS_PROJECT' AND status IN ('QUEUED', 'RUNNING')
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId) as unknown as JobRow | undefined;
  if (existing) return mapJob(existing);

  const now = Date.now();
  const row: JobRow = {
    id: `job_${crypto.randomUUID().replaceAll("-", "")}`,
    project_id: projectId,
    type: "PROCESS_PROJECT",
    target_id: null,
    status: "QUEUED",
    attempts: 0,
    run_after: now + Math.max(0, delayMs),
    lease_until: null,
    locked_by: null,
    last_error: null,
  };
  db.prepare(`
    INSERT INTO jobs (id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)
  `).run(row.id, row.project_id, row.type, row.target_id, row.status, row.attempts, row.run_after, now, now);
  return mapJob(row);
}

export function enqueueReferenceAnalysisJob(projectId: string, referenceId: string, delayMs = 0): ProcessingJob {
  const db = database();
  const existing = db.prepare(`
    SELECT id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error
    FROM jobs WHERE project_id = ? AND type = 'ANALYZE_REFERENCE' AND target_id = ? AND status IN ('QUEUED', 'RUNNING')
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId, referenceId) as unknown as JobRow | undefined;
  if (existing) return mapJob(existing);
  const now = Date.now();
  const row: JobRow = { id: `job_${crypto.randomUUID().replaceAll("-", "")}`, project_id: projectId, type: "ANALYZE_REFERENCE", target_id: referenceId, status: "QUEUED", attempts: 0, run_after: now + Math.max(0, delayMs), lease_until: null, locked_by: null, last_error: null };
  db.prepare(`INSERT INTO jobs (id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, NULL, NULL, NULL, ?, ?)`)
    .run(row.id, projectId, row.type, referenceId, row.status, row.run_after, now, now);
  return mapJob(row);
}

export function enqueueClipRenderJob(projectId: string, clipId: string, delayMs = 0): ProcessingJob {
  const db = database();
  const existing = db.prepare(`
    SELECT id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error
    FROM jobs WHERE project_id = ? AND type = 'RENDER_CLIP' AND target_id = ? AND status = 'QUEUED'
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId, clipId) as unknown as JobRow | undefined;
  if (existing) return mapJob(existing);
  const now = Date.now();
  const row: JobRow = { id: `job_${crypto.randomUUID().replaceAll("-", "")}`, project_id: projectId, type: "RENDER_CLIP", target_id: clipId, status: "QUEUED", attempts: 0, run_after: now + Math.max(0, delayMs), lease_until: null, locked_by: null, last_error: null };
  db.prepare(`INSERT INTO jobs (id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, NULL, NULL, NULL, ?, ?)`)
    .run(row.id, projectId, row.type, clipId, row.status, row.run_after, now, now);
  return mapJob(row);
}

export function touchWorkerHeartbeat(workerId: string, status: "ONLINE" | "STOPPED" = "ONLINE"): void {
  const now = Date.now();
  database().prepare(`
    INSERT INTO worker_heartbeats (worker_id, status, started_at, last_seen_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(worker_id) DO UPDATE SET status = excluded.status, last_seen_at = excluded.last_seen_at
  `).run(workerId, status, now, now);
}

export function workerHealth(staleAfterMs = 15_000): { online: boolean; workerId: string | null; lastSeenAt: string | null } {
  const row = database().prepare(`
    SELECT worker_id, status, last_seen_at FROM worker_heartbeats
    ORDER BY last_seen_at DESC LIMIT 1
  `).get() as unknown as { worker_id: string; status: string; last_seen_at: number } | undefined;
  const online = Boolean(row && row.status === "ONLINE" && row.last_seen_at >= Date.now() - staleAfterMs);
  return {
    online,
    workerId: online && row ? row.worker_id : null,
    lastSeenAt: row ? new Date(row.last_seen_at).toISOString() : null,
  };
}

export function jobQueueStatus(): { queued: number; running: number; failed: number } {
  const rows = database().prepare(`
    SELECT status, COUNT(*) AS count FROM jobs
    WHERE status IN ('QUEUED', 'RUNNING', 'FAILED')
    GROUP BY status
  `).all() as unknown as Array<{ status: string; count: number }>;
  const count = (status: string) => Number(rows.find((row) => row.status === status)?.count ?? 0);
  return { queued: count("QUEUED"), running: count("RUNNING"), failed: count("FAILED") };
}

export function claimNextJob(workerId: string, leaseMs = 15 * 60_000): ProcessingJob | undefined {
  const db = database();
  const now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      UPDATE jobs
      SET status = 'QUEUED', locked_by = NULL, lease_until = NULL, updated_at = ?
      WHERE status = 'RUNNING' AND lease_until IS NOT NULL AND lease_until < ?
    `).run(now, now);
    const candidate = db.prepare(`
      SELECT id, project_id, type, target_id, status, attempts, run_after, lease_until, locked_by, last_error
      FROM jobs
      WHERE status = 'QUEUED' AND run_after <= ?
      ORDER BY created_at ASC LIMIT 1
    `).get(now) as unknown as JobRow | undefined;
    if (!candidate) {
      db.exec("COMMIT");
      return undefined;
    }
    db.prepare(`
      UPDATE jobs
      SET status = 'RUNNING', attempts = attempts + 1, locked_by = ?, lease_until = ?, updated_at = ?
      WHERE id = ? AND status = 'QUEUED'
    `).run(workerId, now + leaseMs, now, candidate.id);
    db.exec("COMMIT");
    return mapJob({ ...candidate, status: "RUNNING", attempts: candidate.attempts + 1, locked_by: workerId, lease_until: now + leaseMs });
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
    throw error;
  }
}

export function renewJobLease(jobId: string, workerId: string, leaseMs = 15 * 60_000): boolean {
  const now = Date.now();
  const result = database().prepare(`
    UPDATE jobs SET lease_until = ?, updated_at = ?
    WHERE id = ? AND status = 'RUNNING' AND locked_by = ?
  `).run(now + leaseMs, now, jobId, workerId);
  return Number(result.changes) === 1;
}

export function recoverOrphanedLocalJobs(hostname: string, isProcessAlive: (pid: number) => boolean = processIsAlive): number {
  const db = database();
  const rows = db.prepare(`
    SELECT id, locked_by
    FROM jobs
    WHERE status = 'RUNNING' AND locked_by LIKE ?
  `).all(`${hostname}:%`) as unknown as Array<{ id: string; locked_by: string | null }>;
  const now = Date.now();
  let recovered = 0;
  const release = db.prepare(`
    UPDATE jobs
    SET status = 'QUEUED', run_after = ?, lease_until = NULL, locked_by = NULL, updated_at = ?
    WHERE id = ? AND status = 'RUNNING' AND locked_by = ?
  `);
  for (const row of rows) {
    const lockedBy = row.locked_by ?? "";
    const pid = Number(lockedBy.slice(hostname.length + 1));
    if (!Number.isInteger(pid) || pid <= 0 || isProcessAlive(pid)) continue;
    recovered += Number(release.run(now, now, row.id, lockedBy).changes);
  }
  return recovered;
}

export function completeJob(jobId: string, workerId: string): void {
  finishJob(jobId, workerId, "COMPLETED", null);
}

export function failJob(jobId: string, workerId: string, message: string): void {
  finishJob(jobId, workerId, "FAILED", message.slice(0, 2_000));
}

export function retryJob(jobId: string, workerId: string, message: string, delayMs: number): void {
  const now = Date.now();
  database().prepare(`
    UPDATE jobs
    SET status = 'QUEUED', run_after = ?, lease_until = NULL, locked_by = NULL, last_error = ?, updated_at = ?
    WHERE id = ? AND status = 'RUNNING' AND locked_by = ?
  `).run(now + Math.max(1_000, delayMs), message.slice(0, 2_000), now, jobId, workerId);
}

export function cancelProjectJobs(projectId: string): void {
  database().prepare(`
    UPDATE jobs SET status = 'CANCELED', lease_until = NULL, locked_by = NULL, updated_at = ?
    WHERE project_id = ? AND status IN ('QUEUED', 'RUNNING')
  `).run(Date.now(), projectId);
}

function finishJob(jobId: string, workerId: string, status: "COMPLETED" | "FAILED", message: string | null): void {
  database().prepare(`
    UPDATE jobs SET status = ?, lease_until = NULL, locked_by = NULL, last_error = ?, updated_at = ?
    WHERE id = ? AND status = 'RUNNING' AND locked_by = ?
  `).run(status, message, Date.now(), jobId, workerId);
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
}

function mapJob(row: JobRow): ProcessingJob {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.type,
    targetId: row.target_id,
    status: row.status,
    attempts: row.attempts,
    runAfter: row.run_after,
    leaseUntil: row.lease_until,
    lockedBy: row.locked_by,
    lastError: row.last_error,
  };
}
