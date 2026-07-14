import { constants as fsConstants } from "node:fs";
import { accessSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export interface MediaBinaries {
  ffmpegPath: string;
  ffprobePath: string;
}

export interface MediaBinaryOverrides {
  ffmpegPath?: string;
  ffprobePath?: string;
}

export class MediaBinaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaBinaryError";
  }
}

const requireFromHere = createRequire(import.meta.url);

function packageBinaryPaths(): MediaBinaries {
  const ffmpegExport = requireFromHere("ffmpeg-static") as unknown;
  const ffprobeExport = requireFromHere("ffprobe-static") as unknown;
  const ffmpegPath = typeof ffmpegExport === "string" ? ffmpegExport : undefined;
  const ffprobePath = ffprobeExport && typeof ffprobeExport === "object" && "path" in ffprobeExport
    ? (ffprobeExport as { path?: unknown }).path
    : undefined;

  if (!ffmpegPath || typeof ffprobePath !== "string") {
    throw new MediaBinaryError("Os binários estáticos de FFmpeg/FFprobe não estão disponíveis nesta plataforma.");
  }
  return { ffmpegPath, ffprobePath };
}

function assertExecutable(value: string, label: string): string {
  const resolved = path.resolve(value);
  try {
    accessSync(resolved, fsConstants.X_OK);
  } catch {
    throw new MediaBinaryError(`${label} não encontrado ou sem permissão de execução.`);
  }
  return resolved;
}

export function resolveMediaBinaries(overrides: MediaBinaryOverrides = {}): MediaBinaries {
  const packaged = packageBinaryPaths();
  return {
    ffmpegPath: assertExecutable(overrides.ffmpegPath ?? process.env.FFMPEG_PATH ?? packaged.ffmpegPath, "FFmpeg"),
    ffprobePath: assertExecutable(overrides.ffprobePath ?? process.env.FFPROBE_PATH ?? packaged.ffprobePath, "FFprobe"),
  };
}
