import { NextResponse } from "next/server";
import { readJsonBody, RequestBodyError } from "@/lib/http";
import { updateClip } from "@/lib/store";
import type { CaptionFont, CaptionPosition, CaptionStyle, TranscriptWord } from "@/lib/types";

const captionStyles: CaptionStyle[] = ["impact", "clean", "minimal"];
const captionFonts: CaptionFont[] = ["manrope", "montserrat", "poppins", "bebas"];
const captionPositions: CaptionPosition[] = ["top", "center", "bottom"];

function isTranscript(value: unknown): value is TranscriptWord[] {
  return Array.isArray(value) && value.length <= 500 && value.every((word) => {
    if (!word || typeof word !== "object") return false;
    const candidate = word as Record<string, unknown>;
    return typeof candidate.id === "string"
      && candidate.id.length <= 80
      && typeof candidate.text === "string"
      && candidate.text.length <= 120
      && typeof candidate.startMs === "number"
      && Number.isFinite(candidate.startMs)
      && candidate.startMs >= 0
      && typeof candidate.endMs === "number"
      && Number.isFinite(candidate.endMs)
      && candidate.endMs > candidate.startMs
      && (candidate.removed === undefined || typeof candidate.removed === "boolean")
      && (candidate.emphasis === undefined || typeof candidate.emphasis === "boolean");
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ projectId: string; clipId: string }> }) {
  const { projectId, clipId } = await context.params;
  let body: Record<string, unknown>;
  try {
    const parsed = await readJsonBody(request, 128_000);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Dados de edição inválidos." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Não foi possível ler a edição." }, { status: 400 });
  }
  const updates: {
    title?: string;
    captionStyle?: CaptionStyle;
    captionFont?: CaptionFont;
    captionPosition?: CaptionPosition;
    cropX?: number;
    liked?: boolean;
    hidden?: boolean;
    transcript?: TranscriptWord[];
  } = {};

  if (body.title !== undefined) {
    if (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 100) {
      return NextResponse.json({ error: "O título deve ter entre 3 e 100 caracteres." }, { status: 400 });
    }
    updates.title = body.title.trim();
  }
  if (body.captionStyle !== undefined) {
    if (!captionStyles.includes(body.captionStyle as CaptionStyle)) {
      return NextResponse.json({ error: "Estilo de legenda inválido." }, { status: 400 });
    }
    updates.captionStyle = body.captionStyle as CaptionStyle;
  }
  if (body.captionFont !== undefined) {
    if (!captionFonts.includes(body.captionFont as CaptionFont)) {
      return NextResponse.json({ error: "Fonte de legenda inválida." }, { status: 400 });
    }
    updates.captionFont = body.captionFont as CaptionFont;
  }
  if (body.captionPosition !== undefined) {
    if (!captionPositions.includes(body.captionPosition as CaptionPosition)) {
      return NextResponse.json({ error: "Posição de legenda inválida." }, { status: 400 });
    }
    updates.captionPosition = body.captionPosition as CaptionPosition;
  }
  if (body.cropX !== undefined) {
    if (typeof body.cropX !== "number" || !Number.isFinite(body.cropX) || body.cropX < 0 || body.cropX > 100) {
      return NextResponse.json({ error: "Enquadramento inválido." }, { status: 400 });
    }
    updates.cropX = body.cropX;
  }
  if (body.liked !== undefined) {
    if (typeof body.liked !== "boolean") return NextResponse.json({ error: "Favorito inválido." }, { status: 400 });
    updates.liked = body.liked;
  }
  if (body.hidden !== undefined) {
    if (typeof body.hidden !== "boolean") return NextResponse.json({ error: "Visibilidade inválida." }, { status: 400 });
    updates.hidden = body.hidden;
  }
  if (body.transcript !== undefined) {
    if (!isTranscript(body.transcript)) {
      return NextResponse.json({ error: "Transcrição inválida." }, { status: 400 });
    }
    if (body.transcript.length > 0 && body.transcript.every((word) => word.removed)) {
      return NextResponse.json({ error: "Mantenha pelo menos uma palavra para renderizar o clip." }, { status: 400 });
    }
    updates.transcript = body.transcript;
  }

  const clip = updateClip(projectId, clipId, updates as Parameters<typeof updateClip>[2]);
  if (!clip) return NextResponse.json({ error: "Clip não encontrado." }, { status: 404 });
  return NextResponse.json({ clip });
}
