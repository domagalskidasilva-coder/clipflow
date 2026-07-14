import fs from "node:fs";
import path from "node:path";

const SAFE_ID = /^(?:project|clip|reference)_[a-zA-Z0-9_]{1,96}$/;

function assertSafeId(id: string): void {
  if (!SAFE_ID.test(id)) throw new Error("Identificador de mídia inválido.");
}

export function projectMediaDirectory(projectId: string): string {
  assertSafeId(projectId);
  const root = path.resolve(/* turbopackIgnore: true */ process.env.CLIPFLOW_MEDIA_DIR ?? ".clipflow-media");
  const target = path.join(/* turbopackIgnore: true */ root, projectId);
  if (!target.startsWith(`${root}${path.sep}`)) throw new Error("Caminho de mídia inválido.");
  return target;
}

export function ensureProjectMediaDirectories(projectId: string): string {
  const target = projectMediaDirectory(projectId);
  for (const directory of [target, path.join(target, "source"), path.join(target, "work"), path.join(target, "outputs")]) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(directory, 0o700); } catch { /* POSIX permissions may be unavailable. */ }
  }
  return target;
}

export function projectSourcePath(projectId: string): string {
  return path.join(ensureProjectMediaDirectories(projectId), "source", "input.mp4");
}

export function projectAnalysisAudioPath(projectId: string): string {
  return path.join(ensureProjectMediaDirectories(projectId), "work", "audio.flac");
}

export function clipSubtitlePath(projectId: string, clipId: string): string {
  assertSafeId(clipId);
  return path.join(ensureProjectMediaDirectories(projectId), "work", `${clipId}.ass`);
}

export function clipOutputPath(projectId: string, clipId: string): string {
  assertSafeId(clipId);
  return path.join(ensureProjectMediaDirectories(projectId), "outputs", `${clipId}.mp4`);
}

export function removeProjectMedia(projectId: string): void {
  const target = projectMediaDirectory(projectId);
  fs.rmSync(target, { recursive: true, force: true });
}
