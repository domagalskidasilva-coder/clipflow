import os from "node:os";
import { claimNextJob, completeJob, failJob, recoverOrphanedLocalJobs, renewJobLease, retryJob, touchWorkerHeartbeat } from "@/lib/jobs";
import { updateProject } from "@/lib/store";
import { GoogleCapacityError, processProject } from "@/worker/pipeline";
import { deeplyAnalyzeReference } from "@/lib/workspace/deep-analysis";
import { rerenderClip } from "@/lib/rerender-clip";

const workerId = `${os.hostname()}:${process.pid}`;
let stopping = false;

process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });

async function main(): Promise<void> {
  workerLog("info", "worker.started");
  touchWorkerHeartbeat(workerId);
  const workerHeartbeat = setInterval(() => touchWorkerHeartbeat(workerId), 5_000);
  workerHeartbeat.unref();
  const recoveredJobs = recoverOrphanedLocalJobs(os.hostname());
  if (recoveredJobs > 0) workerLog("warn", "jobs.recovered", { count: recoveredJobs });
  try {
    while (!stopping) {
      const job = claimNextJob(workerId);
      if (!job) {
        await sleep(1_000);
        continue;
      }
      workerLog("info", "job.started", { jobId: job.id, jobType: job.type, projectId: job.projectId, targetId: job.targetId, attempt: job.attempts });
      const heartbeat = setInterval(() => renewJobLease(job.id, workerId), 5 * 60_000);
      heartbeat.unref();
      try {
        if (job.type === "PROCESS_PROJECT") await processProject(job.projectId);
        else if (job.type === "ANALYZE_REFERENCE" && job.targetId) await deeplyAnalyzeReference(job.targetId);
        else if (job.type === "RENDER_CLIP" && job.targetId) await rerenderClip(job.projectId, job.targetId);
        else throw new Error("Job sem alvo válido.");
        completeJob(job.id, workerId);
        workerLog("info", "job.completed", { jobId: job.id, jobType: job.type, projectId: job.projectId, targetId: job.targetId });
      } catch (error) {
        const message = publicErrorMessage(error);
        if (error instanceof GoogleCapacityError) {
          retryJob(job.id, workerId, message, error.retryAfterMs);
          if (job.type === "PROCESS_PROJECT") updateProject(job.projectId, { status: "QUEUED", progress: 40, currentStage: "Aguardando capacidade do Gemini", failureReason: undefined });
          workerLog("warn", "job.capacity_retry", { jobId: job.id, jobType: job.type, projectId: job.projectId, targetId: job.targetId, retryAfterMs: error.retryAfterMs });
        } else {
          failJob(job.id, workerId, message);
          if (job.type === "PROCESS_PROJECT") updateProject(job.projectId, { status: "FAILED", currentStage: "Processamento interrompido", failureReason: message });
          workerLog("error", "job.failed", { jobId: job.id, jobType: job.type, projectId: job.projectId, targetId: job.targetId, error: message });
        }
      } finally {
        clearInterval(heartbeat);
      }
    }
  } finally {
    clearInterval(workerHeartbeat);
    touchWorkerHeartbeat(workerId, "STOPPED");
  }
  workerLog("info", "worker.stopped");
}

function publicErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "Falha inesperada no pipeline.";
  return raw.replace(/auth-key-[\w-]+/gi, "[credencial]").slice(0, 1_000);
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function workerLog(level: "info" | "warn" | "error", event: string, details: Record<string, unknown> = {}): void {
  const message = JSON.stringify({ timestamp: new Date().toISOString(), level, component: "clipflow-worker", event, workerId, ...details });
  if (level === "error") console.error(message);
  else if (level === "warn") console.warn(message);
  else console.log(message);
}

void main().catch((error) => {
  workerLog("error", "worker.fatal", { error: publicErrorMessage(error) });
  process.exitCode = 1;
});
