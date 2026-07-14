import { chmod, rename, unlink } from "node:fs/promises";
import type { MediaBinaries } from "@/lib/media/binaries";
import { resolveMediaBinaries } from "@/lib/media/binaries";
import type { ProjectMediaPaths } from "@/lib/media/paths";
import { assertPathContained, ensureProjectMediaDirectories } from "@/lib/media/paths";
import type { MediaProbeResult } from "@/lib/media/probe";
import { MediaProbeError, probeMedia, probeSourceMedia } from "@/lib/media/probe";
import { runMediaProcess } from "@/lib/media/process";

export interface ExtractAudioSegmentOptions {
  paths: ProjectMediaPaths;
  sourcePath?: string;
  startSeconds: number;
  endSeconds: number;
  bitrateKbps?: number;
  binaries?: MediaBinaries;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ExtractedAudio {
  path: string;
  probe: MediaProbeResult;
}

export async function extractAudioSegment(options: ExtractAudioSegmentOptions): Promise<ExtractedAudio> {
  const sourcePath = assertPathContained(options.paths.projectDir, options.sourcePath ?? options.paths.sourceFile, "Arquivo-fonte");
  const startSeconds = options.startSeconds;
  const endSeconds = options.endSeconds;
  if (!Number.isFinite(startSeconds) || startSeconds < 0 || !Number.isFinite(endSeconds) || endSeconds <= startSeconds) {
    throw new RangeError("Faixa de extração de áudio inválida.");
  }

  await ensureProjectMediaDirectories(options.paths);
  const binaries = options.binaries ?? resolveMediaBinaries();
  const sourceProbe = await probeSourceMedia(sourcePath, {}, { binaries, signal: options.signal });
  if (!sourceProbe.audioStreams.length) throw new MediaProbeError("A fonte não possui uma faixa de áudio.");
  if (endSeconds > sourceProbe.durationSeconds + 0.1) throw new RangeError("A faixa de áudio ultrapassa a duração da fonte.");

  const temporary = `${options.paths.audioFile}.${process.pid}.${crypto.randomUUID()}.part.flac`;
  const durationSeconds = endSeconds - startSeconds;

  try {
    await runMediaProcess({
      command: binaries.ffmpegPath,
      args: [
        "-y", "-nostdin", "-hide_banner", "-loglevel", "error",
        "-ss", startSeconds.toFixed(3), "-i", sourcePath, "-t", durationSeconds.toFixed(3),
        "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "flac", "-compression_level", "8",
        "-f", "flac", temporary,
      ],
      cwd: options.paths.projectDir,
      timeoutMs: options.timeoutMs ?? 180_000,
      maxStderrBytes: 128 * 1024,
      signal: options.signal,
    });
    const probe = await probeMedia(temporary, { binaries, signal: options.signal });
    if (probe.videoStreams.length || probe.audioStreams[0]?.codecName !== "flac") {
      throw new MediaProbeError("A extração não produziu um FLAC válido.");
    }
    if (Math.abs(probe.durationSeconds - durationSeconds) > 1) {
      throw new MediaProbeError("O áudio extraído possui duração inesperada.");
    }
    await rename(temporary, options.paths.audioFile);
    await chmod(options.paths.audioFile, 0o600);
    return { path: options.paths.audioFile, probe: { ...probe, path: options.paths.audioFile } };
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}
