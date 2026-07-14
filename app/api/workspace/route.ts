import { listProjects } from "@/lib/store";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { workspaceState } from "@/lib/workspace/store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const projects = listProjects().map((project) => ({ id: project.id, name: project.name, status: project.status, sourceName: project.sourceName, pipelineMode: project.pipelineMode, activeBlueprintId: project.activeBlueprintId, activePipelineVersionId: project.activePipelineVersionId, updatedAt: project.updatedAt }));
    const url = new URL(request.url);
    const projectId = url.searchParams.get("projectId") ?? projects[0]?.id;
    const sessionId = url.searchParams.get("sessionId") ?? undefined;
    return Response.json({ projects, state: projectId ? workspaceState(projectId, sessionId) : null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return workspaceError(error); }
}
