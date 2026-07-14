import fs from "node:fs";
import path from "node:path";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import type { MediaBinaries } from "@/lib/media/binaries";
import { resolveMediaBinaries } from "@/lib/media/binaries";
import type { ProjectMediaPaths } from "@/lib/media/paths";
import { assertPathContained, ensureProjectMediaDirectories } from "@/lib/media/paths";
import { runMediaProcess } from "@/lib/media/process";

export interface ExtractedKeyFrame {
  path: string;
  timestampSeconds: number;
  widthLimit: number;
}

export async function extractKeyFrames(options: { paths: ProjectMediaPaths; sourcePath?: string; timestamps: number[]; widthLimit?: number; binaries?: MediaBinaries; timeoutMs?: number; signal?: AbortSignal }): Promise<ExtractedKeyFrame[]> {
  const sourcePath = assertPathContained(options.paths.projectDir, options.sourcePath ?? options.paths.sourceFile, "Arquivo-fonte");
  const timestamps = [...new Set(options.timestamps.map((value) => Math.round(value * 1000) / 1000))].filter((value) => Number.isFinite(value) && value >= 0).slice(0, 12);
  if (!timestamps.length) throw new RangeError("Informe ao menos um timestamp de frame.");
  const widthLimit = Math.round(options.widthLimit ?? 720);
  if (widthLimit < 160 || widthLimit > 1920) throw new RangeError("Largura de frame inválida.");
  await ensureProjectMediaDirectories(options.paths);
  const directory = assertPathContained(options.paths.workDir, path.join(options.paths.workDir, "keyframes"), "Diretório de frames");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const binaries = options.binaries ?? resolveMediaBinaries();
  const frames: ExtractedKeyFrame[] = [];
  for (const [index, timestampSeconds] of timestamps.entries()) {
    const target = assertPathContained(directory, path.join(directory, `frame_${String(index + 1).padStart(2, "0")}.jpg`), "Frame");
    const temporary = `${target}.${process.pid}.${crypto.randomUUID()}.part.jpg`;
    try {
      await runMediaProcess({
        command: binaries.ffmpegPath,
        args: ["-y", "-nostdin", "-hide_banner", "-loglevel", "error", "-ss", timestampSeconds.toFixed(3), "-i", sourcePath, "-map", "0:v:0", "-frames:v", "1", "-vf", `scale=${widthLimit}:-2:force_original_aspect_ratio=decrease`, "-q:v", "3", "-f", "image2", temporary],
        cwd: options.paths.projectDir,
        timeoutMs: options.timeoutMs ?? 60_000,
        maxStderrBytes: 128 * 1024,
        signal: options.signal,
      });
      const bytes = fs.readFileSync(temporary);
      if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw new Error("FFmpeg não produziu um frame JPEG válido.");
      await rm(target, { force: true });
      await rename(temporary, target);
      await chmod(target, 0o600);
      frames.push({ path: target, timestampSeconds, widthLimit });
    } finally { await rm(temporary, { force: true }).catch(() => undefined); }
  }
  return frames;
}

export function distributedKeyFrameTimestamps(durationSeconds: number, count = 5): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new RangeError("Duração inválida para amostragem de frames.");
  const amount = Math.max(1, Math.min(12, Math.floor(count)));
  const start = Math.min(1, durationSeconds * 0.05);
  const usable = Math.max(0, durationSeconds - start - 0.15);
  return Array.from({ length: amount }, (_, index) => Math.round((start + usable * (index / Math.max(1, amount - 1))) * 1000) / 1000)
    .filter((value, index, all) => value >= 0 && value < durationSeconds && all.indexOf(value) === index);
}
