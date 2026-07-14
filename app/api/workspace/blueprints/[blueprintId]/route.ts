import { readJsonBody } from "@/lib/http";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { reviseBlueprint } from "@/lib/workspace/store";
import { parseBlueprintDocument } from "@/lib/workspace/validation";

export async function PATCH(request: Request, context: { params: Promise<{ blueprintId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { blueprintId } = await context.params;
    const body = await readJsonBody(request, 256_000) as { document?: unknown; reason?: unknown };
    const document = parseBlueprintDocument(body.document);
    return Response.json({ blueprint: reviseBlueprint(blueprintId, document, String(body.reason ?? "Edição manual no Workspace")) });
  } catch (error) { return workspaceError(error); }
}
