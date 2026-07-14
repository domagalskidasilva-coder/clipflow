import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { createPattern } from "@/lib/workspace/store";

export async function POST(request: Request, context: { params: Promise<{ blueprintId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { blueprintId } = await context.params;
    return Response.json({ pattern: createPattern(blueprintId) }, { status: 201 });
  } catch (error) { return workspaceError(error); }
}
