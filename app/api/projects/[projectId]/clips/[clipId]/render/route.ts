import { enqueueClipRenderJob } from "@/lib/jobs";
import { getProject, updateClip } from "@/lib/store";
import { validateWorkspaceRequest } from "@/lib/workspace/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ projectId: string; clipId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  const { projectId, clipId } = await context.params;
  const project = getProject(projectId);
  const clip = project?.clips.find((candidate) => candidate.id === clipId);
  if (!project || !clip) return Response.json({ error: "Clip não encontrado." }, { status: 404 });
  if (project.pipelineMode !== "real" || !project.sourceReady || !clip.real) {
    return Response.json({ error: "Este clip não possui uma fonte real disponível para renderização." }, { status: 409 });
  }
  const job = enqueueClipRenderJob(projectId, clipId);
  const updated = updateClip(projectId, clipId, { renderStatus: job.status === "RUNNING" ? "RENDERING" : "QUEUED", renderError: undefined });
  return Response.json({ accepted: true, job, clip: updated }, { status: 202 });
}
