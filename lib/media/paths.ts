import { constants as fsConstants } from "node:fs";
import { chmod, lstat, mkdir, realpath } from "node:fs/promises";
import path from "node:path";

const MEDIA_ID_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{1,78}[A-Za-z0-9])?$/;

export interface ProjectMediaPaths {
  rootDir: string;
  projectId: string;
  projectDir: string;
  sourceDir: string;
  sourceFile: string;
  workDir: string;
  audioFile: string;
  outputDir: string;
}

export class MediaPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaPathError";
  }
}

export function validateMediaId(value: string, label = "identificador"): string {
  if (!MEDIA_ID_PATTERN.test(value)) {
    throw new MediaPathError(`${label} inválido.`);
  }
  return value;
}

export function isPathContained(parent: string, candidate: string): boolean {
  const relative = path.relative(/* turbopackIgnore: true */ path.resolve(/*turbopackIgnore: true*/ parent), path.resolve(/*turbopackIgnore: true*/ candidate));
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(/* turbopackIgnore: true */ relative));
}

export function assertPathContained(parent: string, candidate: string, label = "caminho"): string {
  const resolved = path.resolve(/*turbopackIgnore: true*/ candidate);
  if (!isPathContained(parent, resolved)) {
    throw new MediaPathError(`${label} fora do diretório de mídia permitido.`);
  }
  return resolved;
}

export function getMediaRoot(override?: string): string {
  return path.resolve(/*turbopackIgnore: true*/ override ?? process.env.CLIPFLOW_MEDIA_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), ".clipflow-media"));
}

export function getProjectMediaPaths(projectId: string, rootOverride?: string): ProjectMediaPaths {
  const safeProjectId = validateMediaId(projectId, "ID do projeto");
  const rootDir = getMediaRoot(rootOverride);
  const projectDir = assertPathContained(rootDir, path.join(/* turbopackIgnore: true */ rootDir, safeProjectId), "Diretório do projeto");
  const sourceDir = assertPathContained(projectDir, path.join(/* turbopackIgnore: true */ projectDir, "source"));
  const workDir = assertPathContained(projectDir, path.join(/* turbopackIgnore: true */ projectDir, "work"));
  const outputDir = assertPathContained(projectDir, path.join(/* turbopackIgnore: true */ projectDir, "outputs"));

  return {
    rootDir,
    projectId: safeProjectId,
    projectDir,
    sourceDir,
    sourceFile: assertPathContained(sourceDir, path.join(/* turbopackIgnore: true */ sourceDir, "input.mp4"), "Arquivo-fonte"),
    workDir,
    audioFile: assertPathContained(workDir, path.join(/* turbopackIgnore: true */ workDir, "audio.flac"), "Arquivo de áudio"),
    outputDir,
  };
}

export function getClipAssPath(paths: ProjectMediaPaths, clipId: string): string {
  const safeClipId = validateMediaId(clipId, "ID do clip");
  return assertPathContained(paths.workDir, path.join(/* turbopackIgnore: true */ paths.workDir, `${safeClipId}.ass`), "Arquivo ASS");
}

export function getClipOutputPath(paths: ProjectMediaPaths, clipId: string): string {
  const safeClipId = validateMediaId(clipId, "ID do clip");
  return assertPathContained(paths.outputDir, path.join(/* turbopackIgnore: true */ paths.outputDir, `${safeClipId}.mp4`), "Arquivo de saída");
}

async function ensurePrivateDirectory(directory: string): Promise<void> {
  await mkdir(/* turbopackIgnore: true */ directory, { recursive: true, mode: 0o700 });
  const information = await lstat(/* turbopackIgnore: true */ directory);
  if (!information.isDirectory() || information.isSymbolicLink()) {
    throw new MediaPathError("Um caminho reservado para mídia não é um diretório seguro.");
  }
  await chmod(/* turbopackIgnore: true */ directory, 0o700);
}

export async function ensureProjectMediaDirectories(paths: ProjectMediaPaths): Promise<void> {
  await ensurePrivateDirectory(paths.rootDir);
  const canonicalRoot = await realpath(/* turbopackIgnore: true */ paths.rootDir);

  for (const directory of [paths.projectDir, paths.sourceDir, paths.workDir, paths.outputDir]) {
    await ensurePrivateDirectory(directory);
    const canonicalDirectory = await realpath(/* turbopackIgnore: true */ directory);
    assertPathContained(canonicalRoot, canonicalDirectory, "Diretório de mídia");
  }
}

export const PRIVATE_FILE_MODE = fsConstants.S_IRUSR | fsConstants.S_IWUSR;
