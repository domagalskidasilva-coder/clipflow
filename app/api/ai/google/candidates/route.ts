import { NextResponse } from "next/server";
import {
  analyzeTranscriptWithGemini,
  googlePoolStatus,
  GoogleCapacityError,
  GoogleConfigurationError,
} from "@/lib/ai/gemini";
import { readJsonBody, RequestBodyError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ google: googlePoolStatus() });
}

export async function POST(request: Request) {
  try {
    const parsed = await readJsonBody(request, 80_000);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Entrada inválida." }, { status: 400 });
    }
    const input = parsed as Record<string, unknown>;
    if (typeof input.transcript !== "string") {
      return NextResponse.json({ error: "A transcrição é obrigatória." }, { status: 400 });
    }
    const result = await analyzeTranscriptWithGemini({
      transcript: input.transcript,
      editorialDirection: typeof input.editorialDirection === "string" ? input.editorialDirection.slice(0, 500) : undefined,
      maxCandidates: typeof input.maxCandidates === "number" ? input.maxCandidates : undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof GoogleConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof GoogleCapacityError) {
      return NextResponse.json(
        { error: error.message, retryAfterMs: error.retryAfterMs },
        { status: 503, headers: { "Retry-After": String(Math.ceil(error.retryAfterMs / 1_000)) } },
      );
    }
    if (error instanceof RangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: "Falha ao analisar a transcrição com o Gemini." }, { status: 502 });
  }
}
