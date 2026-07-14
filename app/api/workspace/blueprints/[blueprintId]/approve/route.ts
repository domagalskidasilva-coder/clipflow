import { readJsonBody } from "@/lib/http";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { approveBlueprint } from "@/lib/workspace/store";

export async function POST(request: Request, context: { params: Promise<{ blueprintId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { blueprintId } = await context.params;
    const body = await readJsonBody(request, 8_000) as { note?: unknown };
    return Response.json({ blueprint: approveBlueprint(blueprintId, String(body.note ?? "Aprovado no preview do Workspace")) });
  } catch (error) { return workspaceError(error); }
}
