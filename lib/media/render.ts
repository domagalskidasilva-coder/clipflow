import path from "node:path";
import { chmod, rename, unlink } from "node:fs/promises";
import type { MediaBinaries } from "@/lib/media/binaries";
import { resolveMediaBinaries } from "@/lib/media/binaries";
import type { ProjectMediaPaths } from "@/lib/media/paths";
import { assertPathContained, ensureProjectMediaDirectories, getClipOutputPath, validateMediaId } from "@/lib/media/paths";
import type { MediaProbeResult } from "@/lib/media/probe";
import { probeSourceMedia, verifyRenderedOutput } from "@/lib/media/probe";
import { runMediaProcess } from "@/lib/media/process";
import type { MediaCaptionFont, MediaCaptionPosition, MediaCaptionStyle, TimedSubtitleSegment } from "@/lib/media/subtitles";
import { writeAssFile } from "@/lib/media/subtitles";
import type { EditorialKeepRange } from "@/lib/editorial-timeline";

export const MEDIA_ASPECT_RATIOS = ["9:16", "1:1", "16:9"] as const;
export type MediaAspectRatio = (typeof MEDIA_ASPECT_RATIOS)[number];
export type MediaRenderPreset = "ultrafast" | "veryfast" | "fast" | "medium";

export interface OutputDimensions {
  width: number;
  height: number;
}

export interface RenderClipOptions {
  paths: ProjectMediaPaths;
  sourcePath?: string;
  clipId: string;
  startSeconds: number;
  endSeconds: number;
  aspectRatio: MediaAspectRatio;
  subtitles: readonly TimedSubtitleSegment[];
  captionStyle: MediaCaptionStyle;
  captionFont: MediaCaptionFont;
  captionPosition: MediaCaptionPosition;
  cropX?: number;
  preset?: MediaRenderPreset;
  crf?: number;
  binaries?: MediaBinaries;
  timeoutMs?: number;
  signal?: AbortSignal;
  layout?: MediaLayout;
  editRanges?: readonly EditorialKeepRange[];
}

export interface MediaLayout {
  type: "react_vertical" | "video_vertical" | "caption_layout";
  background?: string;
  zones: Array<{ id: string; heightRatio: number }>;
}

export interface RenderedClip {
  path: string;
  assPath: string;
  dimensions: OutputDimensions;
  probe: MediaProbeResult;
}

export function dimensionsForAspectRatio(aspectRatio: MediaAspectRatio): OutputDimensions {
  if (aspectRatio === "9:16") return { width: 1_080, height: 1_920 };
  if (aspectRatio === "1:1") return { width: 1_080, height: 1_080 };
  if (aspectRatio === "16:9") return { width: 1_920, height: 1_080 };
  throw new RangeError("Proporção de saída inválida.");
}

export async function renderClip(options: RenderClipOptions): Promise<RenderedClip> {
  const safeClipId = validateMediaId(options.clipId, "ID do clip");
  const sourcePath = assertPathContained(options.paths.projectDir, options.sourcePath ?? options.paths.sourceFile, "Arquivo-fonte");
  if (!Number.isFinite(options.startSeconds) || options.startSeconds < 0 || !Number.isFinite(options.endSeconds) || options.endSeconds <= options.startSeconds) {
    throw new RangeError("Faixa de renderização inválida.");
  }
  if (!MEDIA_ASPECT_RATIOS.includes(options.aspectRatio)) throw new RangeError("Proporção de saída inválida.");

  const preset = options.preset ?? "veryfast";
  if (!["ultrafast", "veryfast", "fast", "medium"].includes(preset)) throw new RangeError("Preset de renderização inválido.");
  const crf = options.crf ?? 22;
  if (!Number.isInteger(crf) || crf < 0 || crf > 51) throw new RangeError("CRF inválido.");

  await ensureProjectMediaDirectories(options.paths);
  const binaries = options.binaries ?? resolveMediaBinaries();
  const sourceProbe = await probeSourceMedia(sourcePath, {}, { binaries, signal: options.signal });
  if (options.endSeconds > sourceProbe.durationSeconds + 0.1) throw new RangeError("A faixa do clip ultrapassa a duração da fonte.");

  const sourceDurationSeconds = options.endSeconds - options.startSeconds;
  const editRanges = normalizedEditRanges(options.editRanges, sourceDurationSeconds);
  const durationSeconds = editRanges.reduce((total, range) => total + (range.endMs - range.startMs) / 1_000, 0);
  const dimensions = dimensionsForAspectRatio(options.aspectRatio);
  const cropX = options.cropX ?? 50;
  if (!Number.isFinite(cropX) || cropX < 0 || cropX > 100) throw new RangeError("Posição horizontal inválida.");
  const assPath = await writeAssFile(options.paths, safeClipId, options.subtitles, {
    width: dimensions.width,
    height: dimensions.height,
    style: options.captionStyle,
    font: options.captionFont,
    position: options.captionPosition,
    maxDurationMs: Math.round(durationSeconds * 1_000),
  });
  const relativeAssPath = path.relative(options.paths.projectDir, assPath).split(path.sep).join("/");
  const fontsDirectory = path.resolve(path.join(/*turbopackIgnore: true*/ process.cwd(), "assets", "fonts")).split(path.sep).join("/");
  const outputPath = getClipOutputPath(options.paths, safeClipId);
  const temporary = assertPathContained(
    options.paths.outputDir,
    path.join(options.paths.outputDir, `.${safeClipId}.${process.pid}.${crypto.randomUUID()}.part.mp4`),
    "Saída temporária",
  );
  const videoFilter = [
    `scale=${dimensions.width}:${dimensions.height}:force_original_aspect_ratio=increase`,
    `crop=${dimensions.width}:${dimensions.height}:(iw-ow)*${(cropX / 100).toFixed(4)}:(ih-oh)/2`,
    "setsar=1",
    "fps=30",
    `subtitles=filename=${relativeAssPath}:fontsdir=${fontsDirectory}`,
  ].join(",");
  const appliedVideoFilter = options.layout?.type === "react_vertical"
    ? reactVerticalFilter(options.layout, dimensions, durationSeconds, relativeAssPath, fontsDirectory, cropX)
    : videoFilter;

  try {
    const hasAudio = sourceProbe.audioStreams.length > 0;
    const hasEditorialCuts = options.editRanges !== undefined;
    const mediaFilters = hasEditorialCuts
      ? editedMediaFilters(editRanges, appliedVideoFilter, hasAudio)
      : undefined;
    const filterArguments = mediaFilters
      ? ["-filter_complex", mediaFilters.graph, "-map", "[video_out]", ...(hasAudio ? ["-map", "[audio_out]"] : [])]
      : ["-map", "0:v:0", ...(hasAudio ? ["-map", "0:a:0", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11"] : []), "-vf", appliedVideoFilter];
    await runMediaProcess({
      command: binaries.ffmpegPath,
      args: [
        "-y", "-nostdin", "-hide_banner", "-loglevel", "error",
        "-ss", options.startSeconds.toFixed(3), "-i", sourcePath, "-t", sourceDurationSeconds.toFixed(3),
        ...filterArguments,
        "-c:v", "libx264", "-preset", preset, "-crf", String(crf), "-pix_fmt", "yuv420p",
        ...(hasAudio ? ["-c:a", "aac", "-b:a", "192k"] : []), "-movflags", "+faststart",
        "-map_metadata", "-1", "-map_chapters", "-1", "-f", "mp4", temporary,
      ],
      cwd: options.paths.projectDir,
      timeoutMs: options.timeoutMs ?? 10 * 60_000,
      maxStderrBytes: 256 * 1024,
      signal: options.signal,
    });
    const probe = await verifyRenderedOutput(temporary, {
      binaries,
      signal: options.signal,
      expectedWidth: dimensions.width,
      expectedHeight: dimensions.height,
      expectedDurationSeconds: durationSeconds,
      durationToleranceSeconds: 1,
      minimumFrameRate: 30,
      expectAudio: sourceProbe.audioStreams.length > 0,
    });
    await rename(temporary, outputPath);
    await chmod(outputPath, 0o600);
    return { path: outputPath, assPath, dimensions, probe: { ...probe, path: outputPath } };
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

function reactVerticalFilter(layout: MediaLayout, dimensions: OutputDimensions, _durationSeconds: number, relativeAssPath: string, fontsDirectory: string, cropX: number): string {
  const ratioFor = (id: string, fallback: number) => layout.zones.find((zone) => zone.id === id)?.heightRatio ?? fallback;
  const topHeight = evenHeight(dimensions.height * ratioFor("creator_camera", 0.34));
  const hookHeight = evenHeight(dimensions.height * ratioFor("hook", 0.12));
  const sourceHeight = dimensions.height - topHeight - hookHeight;
  if (sourceHeight < 2 || sourceHeight % 2 !== 0) throw new RangeError("As zonas do layout react não produzem dimensões válidas.");
  const background = /^#[0-9a-f]{6}$/i.test(layout.background ?? "") ? `0x${layout.background!.slice(1)}` : "0x101916";
  return [
    `scale=${dimensions.width}:${dimensions.height}:force_original_aspect_ratio=increase`,
    `crop=${dimensions.width}:${dimensions.height}:(iw-ow)*${(cropX / 100).toFixed(4)}:(ih-oh)/2`,
    "setsar=1",
    "fps=30",
    `drawbox=x=0:y=${topHeight}:w=iw:h=${hookHeight}:color=${background}:t=fill`,
    `drawbox=x=0:y=${topHeight}:w=iw:h=2:color=white@0.18:t=fill`,
    `drawbox=x=0:y=${topHeight + hookHeight - 2}:w=iw:h=2:color=white@0.18:t=fill`,
    `subtitles=filename=${relativeAssPath}:fontsdir=${fontsDirectory}`,
  ].join(",");
}

function normalizedEditRanges(ranges: readonly EditorialKeepRange[] | undefined, sourceDurationSeconds: number): EditorialKeepRange[] {
  const sourceDurationMs = Math.round(sourceDurationSeconds * 1_000);
  if (ranges === undefined) return [{ startMs: 0, endMs: sourceDurationMs }];
  if (!ranges.length) throw new RangeError("A edição remove todo o conteúdo do clip.");
  let previousEnd = 0;
  return ranges.map((range) => {
    const startMs = Math.round(range.startMs);
    const endMs = Math.round(range.endMs);
    if (!Number.isFinite(range.startMs) || !Number.isFinite(range.endMs) || startMs < 0 || endMs <= startMs || endMs > sourceDurationMs + 1 || startMs < previousEnd) {
      throw new RangeError("A timeline de edição é inválida.");
    }
    previousEnd = endMs;
    return { startMs, endMs: Math.min(sourceDurationMs, endMs) };
  });
}

function editedMediaFilters(ranges: readonly EditorialKeepRange[], videoFilter: string, hasAudio: boolean): { graph: string } {
  const filters: string[] = [];
  ranges.forEach((range, index) => {
    const start = (range.startMs / 1_000).toFixed(3);
    const end = (range.endMs / 1_000).toFixed(3);
    filters.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[video_${index}]`);
    if (hasAudio) {
      const duration = (range.endMs - range.startMs) / 1_000;
      const fadeDuration = Math.min(0.012, Math.max(0.002, duration / 4));
      const fadeOutStart = Math.max(0, duration - fadeDuration);
      filters.push(`[0:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeDuration.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeDuration.toFixed(3)}[audio_${index}]`);
    }
  });
  const concatInputs = ranges.map((_, index) => `[video_${index}]${hasAudio ? `[audio_${index}]` : ""}`).join("");
  filters.push(`${concatInputs}concat=n=${ranges.length}:v=1:a=${hasAudio ? 1 : 0}[video_cut]${hasAudio ? "[audio_cut]" : ""}`);
  filters.push(`[video_cut]${videoFilter}[video_out]`);
  if (hasAudio) filters.push("[audio_cut]loudnorm=I=-14:TP=-1.5:LRA=11[audio_out]");
  return { graph: filters.join(";") };
}

function evenHeight(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}
