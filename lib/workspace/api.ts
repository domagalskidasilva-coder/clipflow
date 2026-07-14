import { NextResponse } from "next/server";
import { BridgeRequestError, assertSameOriginAppRequest } from "@/lib/workspace/bridge";
import { WorkspaceValidationError } from "@/lib/workspace/validation";
import { RequestBodyError } from "@/lib/http";

export function validateWorkspaceRequest(request: Request): NextResponse | null {
  try {
    assertSameOriginAppRequest(request);
    return null;
  } catch (error) {
    return workspaceError(error);
  }
}

export function workspaceError(error: unknown): NextResponse {
  if (error instanceof BridgeRequestError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof WorkspaceValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
  if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
  const message = error instanceof Error ? error.message : "Falha inesperada no AI Workspace.";
  const expected = /não encontrad|precisa|antes|desfaça|inválid|indisponível|não está/i.test(message);
  return NextResponse.json({ error: expected ? message : "Não foi possível concluir a ação no AI Workspace." }, { status: expected ? 409 : 500 });
}
