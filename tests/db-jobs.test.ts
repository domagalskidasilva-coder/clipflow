import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

type DbModule = typeof import("@/lib/db");
type JobsModule = typeof import("@/lib/jobs");

describe.sequential("SQLite job foundation", () => {
  let directory: string;
  let originalDirectory: string | undefined;
  let dbModule: DbModule;
  let jobs: JobsModule;

  beforeAll(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipflow-db-jobs-"));
    originalDirectory = process.env.CLIPFLOW_DATA_DIR;
    process.env.CLIPFLOW_DATA_DIR = directory;

    dbModule = await import("@/lib/db");
    jobs = await import("@/lib/jobs");
    dbModule.database();
  });

  beforeEach(() => {
    const db = dbModule.database();
    db.exec("DELETE FROM jobs; DELETE FROM worker_heartbeats; DELETE FROM projects;");
  });

  afterAll(() => {
    dbModule.database().close();
    fs.rmSync(directory, { recursive: true, force: true });
    if (originalDirectory === undefined) delete process.env.CLIPFLOW_DATA_DIR;
    else process.env.CLIPFLOW_DATA_DIR = originalDirectory;
  });

  function insertProject(projectId: string): void {
    const now = new Date().toISOString();
    dbModule.database().prepare(`
      INSERT INTO projects (id, data, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `).run(projectId, JSON.stringify({ id: projectId }), now, now);
  }

  it("persiste no diretório isolado e não duplica enqueue ativo", () => {
    insertProject("project_enqueue");

    const first = jobs.enqueueProjectJob("project_enqueue");
    const second = jobs.enqueueProjectJob("project_enqueue");
    const count = dbModule.database().prepare("SELECT COUNT(*) AS count FROM jobs").get() as unknown as { count: number };

    expect(fs.existsSync(path.join(directory, "clipflow.db"))).toBe(true);
    expect(first).toMatchObject({ projectId: "project_enqueue", status: "QUEUED", attempts: 0 });
    expect(second.id).toBe(first.id);
    expect(Number(count.count)).toBe(1);
  });

  it("permite que somente um worker reivindique o job", () => {
    insertProject("project_claim");
    const queued = jobs.enqueueProjectJob("project_claim");

    const claimed = jobs.claimNextJob("worker-a", 60_000);
    const competingClaim = jobs.claimNextJob("worker-b", 60_000);

    expect(claimed).toMatchObject({
      id: queued.id,
      status: "RUNNING",
      attempts: 1,
      lockedBy: "worker-a",
    });
    expect(claimed?.leaseUntil).toBeGreaterThan(Date.now());
    expect(competingClaim).toBeUndefined();
  });

  it("deduplica análises profundas por referência e preserva o alvo tipado", () => {
    insertProject("project_reference");
    const first = jobs.enqueueReferenceAnalysisJob("project_reference", "reference_abc");
    const second = jobs.enqueueReferenceAnalysisJob("project_reference", "reference_abc");
    expect(second.id).toBe(first.id);
    expect(jobs.claimNextJob("worker-deep", 60_000)).toMatchObject({ type: "ANALYZE_REFERENCE", projectId: "project_reference", targetId: "reference_abc", status: "RUNNING" });
  });

  it("deduplica renders aguardando e preserva uma revisão posterior ao render em curso", () => {
    insertProject("project_render");
    const first = jobs.enqueueClipRenderJob("project_render", "clip_abc");
    const duplicate = jobs.enqueueClipRenderJob("project_render", "clip_abc");
    expect(duplicate.id).toBe(first.id);

    expect(jobs.claimNextJob("worker-render", 60_000)).toMatchObject({ id: first.id, type: "RENDER_CLIP", targetId: "clip_abc", status: "RUNNING" });
    const successor = jobs.enqueueClipRenderJob("project_render", "clip_abc");
    const successorDuplicate = jobs.enqueueClipRenderJob("project_render", "clip_abc");
    expect(successor.id).not.toBe(first.id);
    expect(successorDuplicate.id).toBe(successor.id);
    expect(jobs.jobQueueStatus()).toMatchObject({ queued: 1, running: 1 });
  });

  it("publica saúde do worker e expira heartbeat antigo ou encerrado", () => {
    jobs.touchWorkerHeartbeat("worker-health");
    expect(jobs.workerHealth()).toMatchObject({ online: true, workerId: "worker-health" });

    dbModule.database().prepare("UPDATE worker_heartbeats SET last_seen_at = ? WHERE worker_id = ?").run(Date.now() - 30_000, "worker-health");
    expect(jobs.workerHealth(15_000)).toMatchObject({ online: false, workerId: null });

    jobs.touchWorkerHeartbeat("worker-health", "STOPPED");
    expect(jobs.workerHealth()).toMatchObject({ online: false, workerId: null });
  });

  it("renova o lease apenas para o dono e recupera lease expirado", () => {
    insertProject("project_lease");
    const queued = jobs.enqueueProjectJob("project_lease");
    const firstClaim = jobs.claimNextJob("worker-a", 60_000);

    expect(firstClaim?.id).toBe(queued.id);
    expect(jobs.renewJobLease(queued.id, "worker-b", 60_000)).toBe(false);
    expect(jobs.renewJobLease(queued.id, "worker-a", 60_000)).toBe(true);

    dbModule.database().prepare("UPDATE jobs SET lease_until = ? WHERE id = ?").run(Date.now() - 1, queued.id);
    const recovered = jobs.claimNextJob("worker-b", 60_000);

    expect(recovered).toMatchObject({
      id: queued.id,
      status: "RUNNING",
      attempts: 2,
      lockedBy: "worker-b",
    });
    expect(jobs.renewJobLease(queued.id, "worker-a", 60_000)).toBe(false);
  });

  it("retoma imediatamente jobs de um processo local encerrado", () => {
    insertProject("project_orphaned");
    const queued = jobs.enqueueProjectJob("project_orphaned");
    expect(jobs.claimNextJob("host-local:424242", 15 * 60_000)?.id).toBe(queued.id);

    expect(jobs.recoverOrphanedLocalJobs("host-local", () => false)).toBe(1);
    expect(jobs.claimNextJob("host-local:999999", 60_000)).toMatchObject({
      id: queued.id,
      status: "RUNNING",
      attempts: 2,
      lockedBy: "host-local:999999",
    });
  });

  it("não toma um job de outro worker local ainda vivo", () => {
    insertProject("project_alive_worker");
    const queued = jobs.enqueueProjectJob("project_alive_worker");
    expect(jobs.claimNextJob("host-local:1234", 60_000)?.id).toBe(queued.id);

    expect(jobs.recoverOrphanedLocalJobs("host-local", () => true)).toBe(0);
    expect(jobs.claimNextJob("host-local:5678", 60_000)).toBeUndefined();
  });

  it("agenda retry, preserva o erro e só libera depois de run_after", () => {
    insertProject("project_retry");
    const queued = jobs.enqueueProjectJob("project_retry");
    expect(jobs.claimNextJob("worker-a", 60_000)?.id).toBe(queued.id);

    const retryStartedAt = Date.now();
    jobs.retryJob(queued.id, "worker-a", "Gemini sem capacidade", 50);
    const row = dbModule.database().prepare(`
      SELECT status, attempts, run_after, lease_until, locked_by, last_error
      FROM jobs WHERE id = ?
    `).get(queued.id) as unknown as {
      status: string;
      attempts: number;
      run_after: number;
      lease_until: number | null;
      locked_by: string | null;
      last_error: string | null;
    };

    expect(row).toMatchObject({
      status: "QUEUED",
      attempts: 1,
      lease_until: null,
      locked_by: null,
      last_error: "Gemini sem capacidade",
    });
    expect(row.run_after).toBeGreaterThanOrEqual(retryStartedAt + 1_000);
    expect(jobs.claimNextJob("worker-b", 60_000)).toBeUndefined();

    dbModule.database().prepare("UPDATE jobs SET run_after = ? WHERE id = ?").run(Date.now() - 1, queued.id);
    expect(jobs.claimNextJob("worker-b", 60_000)).toMatchObject({
      id: queued.id,
      status: "RUNNING",
      attempts: 2,
      lockedBy: "worker-b",
      lastError: "Gemini sem capacidade",
    });
  });
});
