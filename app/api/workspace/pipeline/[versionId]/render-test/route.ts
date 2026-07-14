import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { renderPipelineTest } from "@/lib/workspace/render-test";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request, context: { params: Promise<{ versionId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { versionId } = await context.params;
    return Response.json(await renderPipelineTest(versionId, request.signal), { status: 201 });
  } catch (error) { return workspaceError(error); }
}
