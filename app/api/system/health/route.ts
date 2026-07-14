import { googlePoolStatus } from "@/lib/ai/gemini";
import { jobQueueStatus, workerHealth } from "@/lib/jobs";
import { resolveMediaBinaries } from "@/lib/media/binaries";

export const dynamic = "force-dynamic";

export async function GET() {
  let mediaReady = false;
  try {
    resolveMediaBinaries();
    mediaReady = true;
  } catch {
    mediaReady = false;
  }
  return Response.json({
    server: { online: true, now: new Date().toISOString() },
    worker: workerHealth(),
    queue: jobQueueStatus(),
    gemini: googlePoolStatus(),
    media: { ready: mediaReady },
  }, { headers: { "Cache-Control": "no-store" } });
}
