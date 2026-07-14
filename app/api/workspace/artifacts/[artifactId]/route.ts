import fs from "node:fs";
import { Readable } from "node:stream";
import { getArtifact } from "@/lib/workspace/store";
import { resolveWorkspaceArtifact } from "@/lib/workspace/files";
import { workspaceError } from "@/lib/workspace/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ artifactId: string }> }) {
  return serveArtifact(request, context, false);
}

export async function HEAD(request: Request, context: { params: Promise<{ artifactId: string }> }) {
  return serveArtifact(request, context, true);
}

async function serveArtifact(request: Request, context: { params: Promise<{ artifactId: string }> }, headOnly: boolean) {
  try {
    const { artifactId } = await context.params;
    const artifact = getArtifact(artifactId);
    if (!artifact) return Response.json({ error: "Artefato não encontrado." }, { status: 404 });
    const target = resolveWorkspaceArtifact(artifact.relativePath);
    const size = fs.statSync(target).size;
    const headers = new Headers({ "Content-Type": artifact.mimeType, "Content-Length": String(size), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": `inline; filename="${safeFilename(artifact.name)}"`, "Accept-Ranges": "bytes" });
    if (artifact.mimeType === "image/svg+xml") headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
    const range = request.headers.get("range");
    if (!range) return new Response(headOnly ? null : Readable.toWeb(fs.createReadStream(target)) as ReadableStream, { headers });
    const parsed = parseRange(range, size);
    if (!parsed) { headers.set("Content-Range", `bytes */${size}`); return new Response(null, { status: 416, headers }); }
    headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${size}`);
    headers.set("Content-Length", String(parsed.end - parsed.start + 1));
    return new Response(headOnly ? null : Readable.toWeb(fs.createReadStream(target, parsed)) as ReadableStream, { status: 206, headers });
  } catch (error) { return workspaceError(error); }
}

function safeFilename(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "artifact";
}

function parseRange(value: string, size: number): { start: number; end: number } | null {
  const match = value.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] ? (match[2] ? Number(match[2]) : size - 1) : size - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}
