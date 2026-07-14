import { analyzeReference } from "@/lib/workspace/analysis";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { enqueueReferenceAnalysisJob } from "@/lib/jobs";
import { createTask, ensureWorkspaceSession, findTask, getReference } from "@/lib/workspace/store";

export async function POST(request: Request, context: { params: Promise<{ referenceId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { referenceId } = await context.params;
    const analysis = analyzeReference(referenceId);
    const reference = getReference(referenceId);
    let deepAnalysisQueued = false;
    if (reference?.kind === "video" && reference.metadata.rightsConfirmed === true) {
      enqueueReferenceAnalysisJob(reference.projectId, reference.id);
      const existingTask = findTask("DEEP_REFERENCE_ANALYSIS", reference.id);
      if (!existingTask || !["QUEUED", "RUNNING"].includes(existingTask.status)) {
        const session = ensureWorkspaceSession(reference.projectId);
        createTask(reference.projectId, session.id, "DEEP_REFERENCE_ANALYSIS", reference.id, { status: "QUEUED", progress: 0, stage: "Aguardando worker multimodal" });
      }
      deepAnalysisQueued = true;
    }
    return Response.json({ analysis, deepAnalysisQueued }, { status: 201 });
  } catch (error) { return workspaceError(error); }
}
