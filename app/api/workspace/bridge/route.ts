import { readJsonBody } from "@/lib/http";
import { bridgeToken, listBridgeOrigins, revokeBridgeOrigin } from "@/lib/workspace/bridge";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  return Response.json({ token: bridgeToken(), baseUrl: new URL(request.url).origin, origins: listBridgeOrigins(), protocolVersion: "1.0" }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const body = await readJsonBody(request, 4_000) as { origin?: unknown };
    const origin = String(body.origin ?? "");
    return Response.json({ revoked: revokeBridgeOrigin(origin) });
  } catch (error) { return workspaceError(error); }
}
