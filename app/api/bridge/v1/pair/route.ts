import { BRIDGE_PROTOCOL_VERSION } from "@/lib/workspace/contracts";
import { authorizeBridgeRequest, bridgeCorsHeaders, bridgeFailureHeaders, bridgeOptionsResponse, BridgeRequestError } from "@/lib/workspace/bridge";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) { return bridgeOptionsResponse(request, { pairing: true }); }

export async function POST(request: Request) {
  let origin = request.headers.get("origin") ?? "";
  try {
    const client = authorizeBridgeRequest(request, { pairing: true, rateLimit: 10 });
    origin = client.origin;
    return Response.json({ paired: true, protocolVersion: BRIDGE_PROTOCOL_VERSION, app: "ClipFlow", workspaceUrl: `${new URL(request.url).origin}/workspace` }, { status: 201, headers: bridgeCorsHeaders(origin) });
  } catch (error) {
    const status = error instanceof BridgeRequestError ? error.status : 500;
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível parear." }, { status, headers: bridgeFailureHeaders(origin, true) });
  }
}
