import { generateBlueprint } from "@/lib/workspace/blueprints";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";

export async function POST(request: Request, context: { params: Promise<{ analysisId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { analysisId } = await context.params;
    return Response.json({ blueprint: generateBlueprint(analysisId) }, { status: 201 });
  } catch (error) { return workspaceError(error); }
}
