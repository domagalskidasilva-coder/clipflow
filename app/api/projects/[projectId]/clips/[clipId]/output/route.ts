import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { clipOutputPath } from "@/lib/artifacts";
import { getProject } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ projectId: string; clipId: string }> }) {
  return serveOutput(request, context, false);
}

export async function HEAD(request: Request, context: { params: Promise<{ projectId: string; clipId: string }> }) {
  return serveOutput(request, context, true);
}

async function serveOutput(
  request: Request,
  context: { params: Promise<{ projectId: string; clipId: string }> },
  headOnly: boolean,
): Promise<Response> {
  const { projectId, clipId } = await context.params;
  const project = getProject(projectId);
  const clip = project?.clips.find((candidate) => candidate.id === clipId);
  if (!project || !clip) return NextResponse.json({ error: "Clip não encontrado." }, { status: 404 });
  if (!clip.outputReady) return NextResponse.json({ error: "O MP4 deste clip ainda não está pronto." }, { status: 409 });

  const target = clipOutputPath(projectId, clipId);
  let size: number;
  try {
    size = fs.statSync(target).size;
  } catch {
    return NextResponse.json({ error: "O arquivo renderizado não foi encontrado." }, { status: 404 });
  }

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  const filename = `${sanitizeFilename(clip.title) || "clip"}.mp4`;
  const baseHeaders = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Content-Type": "video/mp4",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
  });

  const range = request.headers.get("range");
  if (!range) {
    baseHeaders.set("Content-Length", String(size));
    const body = headOnly ? null : Readable.toWeb(fs.createReadStream(target)) as ReadableStream;
    return new Response(body, { status: 200, headers: baseHeaders });
  }
  const parsed = parseRange(range, size);
  if (!parsed) {
    baseHeaders.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers: baseHeaders });
  }
  const { start, end } = parsed;
  baseHeaders.set("Content-Length", String(end - start + 1));
  baseHeaders.set("Content-Range", `bytes ${start}-${end}/${size}`);
  const body = headOnly ? null : Readable.toWeb(fs.createReadStream(target, { start, end })) as ReadableStream;
  return new Response(body, { status: 206, headers: baseHeaders });
}

function parseRange(value: string, size: number): { start: number; end: number } | null {
  const match = value.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

function sanitizeFilename(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

