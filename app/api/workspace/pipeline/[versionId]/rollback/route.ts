import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { rollbackPipeline } from "@/lib/workspace/pipeline";

export async function POST(request: Request, context: { params: Promise<{ versionId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { versionId } = await context.params;
    return Response.json({ pipelineVersion: rollbackPipeline(versionId) });
  } catch (error) { return workspaceError(error); }
}
