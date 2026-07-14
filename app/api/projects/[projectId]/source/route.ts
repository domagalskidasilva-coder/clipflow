import fs from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { NextResponse } from "next/server";
import { projectSourcePath } from "@/lib/artifacts";
import { enqueueProjectJob } from "@/lib/jobs";
import { getProject, setProjectSourceReady } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SOURCE_BYTES = Number(process.env.CLIPFLOW_MAX_SOURCE_BYTES) || 2 * 1024 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm", "video/x-matroska", "application/octet-stream"]);

export async function PUT(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const originError = validateOrigin(request);
  if (originError) return originError;
  const { projectId } = await context.params;
  const project = getProject(projectId);
  if (!project) return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
  if (project.pipelineMode !== "real" || project.sourceType !== "upload") {
    return NextResponse.json({ error: "Este projeto não aceita upload de fonte." }, { status: 409 });
  }
  if (project.sourceReady) return NextResponse.json({ error: "O vídeo deste projeto já foi enviado." }, { status: 409 });
  if (!request.body) return NextResponse.json({ error: "Arquivo ausente." }, { status: 400 });

  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim() ?? "";
  if (!ALLOWED_TYPES.has(contentType)) {
    return NextResponse.json({ error: "Envie MP4, MOV, MKV ou WebM." }, { status: 415 });
  }
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0) {
    return NextResponse.json({ error: "Content-Length é obrigatório para o upload." }, { status: 411 });
  }
  if (declared > MAX_SOURCE_BYTES) return NextResponse.json({ error: "O vídeo excede o limite de 2 GB." }, { status: 413 });

  const target = projectSourcePath(projectId);
  const temporary = `${target}.${crypto.randomUUID()}.part`;
  let handle;
  let total = 0;
  try {
    if (fs.existsSync(target)) return NextResponse.json({ error: "A fonte já existe." }, { status: 409 });
    handle = await open(temporary, "wx", 0o600);
    const reader = request.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_SOURCE_BYTES || total > declared) {
        await reader.cancel();
        return NextResponse.json({ error: "O upload excedeu o tamanho declarado ou o limite permitido." }, { status: 413 });
      }
      await handle.write(value);
    }
    if (total !== declared) return NextResponse.json({ error: "O upload terminou incompleto." }, { status: 400 });
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporary, target);
    setProjectSourceReady(projectId, total);
    enqueueProjectJob(projectId);
    return NextResponse.json({ uploaded: true, bytes: total }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      return NextResponse.json({ error: "Já existe um upload em andamento." }, { status: 409 });
    }
    return NextResponse.json({ error: "Não foi possível armazenar o vídeo." }, { status: 500 });
  } finally {
    if (handle) await handle.close().catch(() => undefined);
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

function validateOrigin(request: Request): NextResponse | null {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== requestUrl.host) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
    } catch {
      return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
    }
    return null;
  }
  return ["127.0.0.1", "localhost", "[::1]"].includes(requestUrl.hostname)
    ? null
    : NextResponse.json({ error: "Origem obrigatória." }, { status: 403 });
}

