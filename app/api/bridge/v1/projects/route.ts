import { listProjects } from "@/lib/store";
import { authorizeBridgeRequest, bridgeCorsHeaders, bridgeFailureHeaders, bridgeOptionsResponse, BridgeRequestError } from "@/lib/workspace/bridge";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) { return bridgeOptionsResponse(request); }

export async function GET(request: Request) {
  let origin = request.headers.get("origin") ?? "";
  try {
    origin = authorizeBridgeRequest(request).origin;
    const projects = listProjects().map((project) => ({ id: project.id, name: project.name, status: project.status, sourceName: project.sourceName, updatedAt: project.updatedAt }));
    return Response.json({ projects }, { headers: bridgeCorsHeaders(origin) });
  } catch (error) {
    const status = error instanceof BridgeRequestError ? error.status : 500;
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível listar projetos." }, { status, headers: bridgeFailureHeaders(origin) });
  }
}
