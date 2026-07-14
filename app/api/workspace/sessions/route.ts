import { readJsonBody } from "@/lib/http";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { createWorkspaceSession } from "@/lib/workspace/store";

export async function POST(request: Request) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const body = await readJsonBody(request, 8_000) as { projectId?: unknown; title?: unknown };
    const projectId = String(body.projectId ?? "");
    const title = String(body.title ?? "");
    if (!projectId) throw new Error("Projeto inválido.");
    return Response.json({ session: createWorkspaceSession(projectId, title) }, { status: 201 });
  } catch (error) { return workspaceError(error); }
}
