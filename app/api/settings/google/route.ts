import { NextResponse } from "next/server";
import { googleKeysFromEnvironment } from "@/lib/ai/google-key-pool";
import { googlePoolStatus, testGeminiConnection, GoogleCapacityError, GoogleConfigurationError } from "@/lib/ai/gemini";
import {
  deleteGoogleApiKeys,
  maskedGoogleApiKeys,
  normalizeGoogleApiKeys,
  writeGoogleApiKeys,
} from "@/lib/ai/local-secret-vault";
import { readJsonBody, RequestBodyError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({
      localKeys: maskedGoogleApiKeys(),
      environmentKeyCount: googleKeysFromEnvironment().length,
      pool: googlePoolStatus(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível abrir o cofre de credenciais." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const originError = validateOrigin(request);
  if (originError) return originError;
  try {
    const parsed = await readJsonBody(request, 32_000);
    if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { keys?: unknown }).keys)) {
      return NextResponse.json({ error: "Envie uma lista de chaves." }, { status: 400 });
    }
    const rawKeys = (parsed as { keys: unknown[] }).keys;
    if (!rawKeys.every((key) => typeof key === "string")) {
      return NextResponse.json({ error: "Todas as chaves devem ser texto." }, { status: 400 });
    }
    const keys = normalizeGoogleApiKeys(rawKeys);
    writeGoogleApiKeys(keys);
    return NextResponse.json({
      saved: keys.length,
      localKeys: maskedGoogleApiKeys(),
      pool: googlePoolStatus(),
    });
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível salvar as chaves." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const originError = validateOrigin(request);
  if (originError) return originError;
  try {
    const deleted = deleteGoogleApiKeys();
    return NextResponse.json({ deleted, pool: googlePoolStatus() });
  } catch {
    return NextResponse.json({ error: "Não foi possível remover as chaves locais." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const originError = validateOrigin(request);
  if (originError) return originError;
  try {
    const result = await testGeminiConnection();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof GoogleConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof GoogleCapacityError) {
      return NextResponse.json({ error: error.message, retryAfterMs: error.retryAfterMs }, {
        status: 503,
        headers: { "Retry-After": String(Math.ceil(error.retryAfterMs / 1_000)) },
      });
    }
    return NextResponse.json({ error: "O Google recusou o teste. Revise as chaves e o modelo configurado." }, { status: 502 });
  }
}

function validateOrigin(request: Request): NextResponse | null {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== requestUrl.host) {
        return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
    }
    return null;
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(requestUrl.hostname)) {
    return NextResponse.json({ error: "Origem obrigatória." }, { status: 403 });
  }
  return null;
}
