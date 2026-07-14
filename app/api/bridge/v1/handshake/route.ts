import { BRIDGE_PROTOCOL_VERSION } from "@/lib/workspace/contracts";
import { authorizeBridgeRequest, bridgeCorsHeaders, bridgeFailureHeaders, bridgeOptionsResponse, BridgeRequestError } from "@/lib/workspace/bridge";
import { googlePoolStatus } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) { return bridgeOptionsResponse(request); }

export async function GET(request: Request) {
  let origin = request.headers.get("origin") ?? "";
  try {
    const client = authorizeBridgeRequest(request, { rateLimit: 120 });
    origin = client.origin;
    const provider = googlePoolStatus();
    return Response.json({ connected: true, protocolVersion: BRIDGE_PROTOCOL_VERSION, appVersion: "0.1.0", serverTime: new Date().toISOString(), capabilities: ["page", "element", "region", "video", "screenshot", "transcript", "blueprint"], provider: { configured: provider.configured, available: provider.available } }, { headers: bridgeCorsHeaders(origin) });
  } catch (error) {
    const status = error instanceof BridgeRequestError ? error.status : 500;
    return Response.json({ connected: false, error: error instanceof Error ? error.message : "App indisponível." }, { status, headers: bridgeFailureHeaders(origin) });
  }
}
