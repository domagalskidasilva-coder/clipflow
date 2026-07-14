import { lstat } from "node:fs/promises";
import type { MediaBinaries } from "@/lib/media/binaries";
import { resolveMediaBinaries } from "@/lib/media/binaries";
import { runMediaProcess } from "@/lib/media/process";

interface RawProbeStream {
  index?: number;
  codec_name?: string;
  codec_type?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
}

interface RawProbeOutput {
  streams?: RawProbeStream[];
  format?: {
    filename?: string;
    format_name?: string;
    duration?: string;
    size?: string;
  };
}

export interface MediaStreamProbe {
  index: number;
  codecName: string;
  codecType: string;
  width?: number;
  height?: number;
  pixelFormat?: string;
  sampleRate?: number;
  channels?: number;
  durationSeconds?: number;
  frameRate?: number;
}

export interface MediaProbeResult {
  path: string;
  durationSeconds: number;
  sizeBytes: number;
  formatNames: string[];
  streams: MediaStreamProbe[];
  videoStreams: MediaStreamProbe[];
  audioStreams: MediaStreamProbe[];
}

export interface ProbeOptions {
  binaries?: MediaBinaries;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SourceMediaConstraints {
  maxDurationSeconds?: number;
  maxSizeBytes?: number;
  maxWidth?: number;
  maxHeight?: number;
}

export interface VerifyRenderedOutputOptions extends ProbeOptions {
  expectedWidth: number;
  expectedHeight: number;
  expectedDurationSeconds: number;
  durationToleranceSeconds?: number;
  expectAudio?: boolean;
  minimumFrameRate?: number;
}

export class MediaProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaProbeError";
  }
}

function optionalNumber(value: string | number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function optionalFrameRate(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const [numerator, denominator = "1"] = value.split("/");
  const parsedNumerator = Number(numerator);
  const parsedDenominator = Number(denominator);
  if (!Number.isFinite(parsedNumerator) || !Number.isFinite(parsedDenominator) || parsedDenominator <= 0) return undefined;
  const rate = parsedNumerator / parsedDenominator;
  return rate > 0 ? rate : undefined;
}

export async function probeMedia(inputPath: string, options: ProbeOptions = {}): Promise<MediaProbeResult> {
  const information = await lstat(inputPath).catch(() => undefined);
  if (!information?.isFile() || information.isSymbolicLink()) {
    throw new MediaProbeError("O arquivo de mídia não existe ou não é um arquivo regular.");
  }

  const binaries = options.binaries ?? resolveMediaBinaries();
  const result = await runMediaProcess({
    command: binaries.ffprobePath,
    args: ["-v", "error", "-show_format", "-show_streams", "-of", "json", inputPath],
    timeoutMs: options.timeoutMs ?? 30_000,
    maxStdoutBytes: 4 * 1024 * 1024,
    maxStderrBytes: 64 * 1024,
    signal: options.signal,
  });

  let raw: RawProbeOutput;
  try {
    raw = JSON.parse(result.stdout) as RawProbeOutput;
  } catch {
    throw new MediaProbeError("FFprobe retornou metadados inválidos.");
  }

  const durationSeconds = optionalNumber(raw.format?.duration)
    ?? Math.max(0, ...(raw.streams ?? []).map((stream) => optionalNumber(stream.duration) ?? 0));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new MediaProbeError("Não foi possível determinar a duração da mídia.");
  }

  const streams = (raw.streams ?? []).map((stream, index): MediaStreamProbe => ({
    index: stream.index ?? index,
    codecName: stream.codec_name ?? "unknown",
    codecType: stream.codec_type ?? "unknown",
    width: optionalNumber(stream.width),
    height: optionalNumber(stream.height),
    pixelFormat: stream.pix_fmt,
    sampleRate: optionalNumber(stream.sample_rate),
    channels: optionalNumber(stream.channels),
    durationSeconds: optionalNumber(stream.duration),
    frameRate: optionalFrameRate(stream.avg_frame_rate) ?? optionalFrameRate(stream.r_frame_rate),
  }));
  const sizeBytes = optionalNumber(raw.format?.size) ?? information.size;

  return {
    path: inputPath,
    durationSeconds,
    sizeBytes,
    formatNames: (raw.format?.format_name ?? "").split(",").filter(Boolean),
    streams,
    videoStreams: streams.filter((stream) => stream.codecType === "video"),
    audioStreams: streams.filter((stream) => stream.codecType === "audio"),
  };
}

export async function probeSourceMedia(
  inputPath: string,
  constraints: SourceMediaConstraints = {},
  options: ProbeOptions = {},
): Promise<MediaProbeResult> {
  const probe = await probeMedia(inputPath, options);
  const maxDurationSeconds = constraints.maxDurationSeconds ?? 7_200;
  const maxSizeBytes = constraints.maxSizeBytes ?? 2 * 1024 * 1024 * 1024;
  const maxWidth = constraints.maxWidth ?? 7_680;
  const maxHeight = constraints.maxHeight ?? 4_320;

  if (!probe.videoStreams.length) throw new MediaProbeError("A fonte não possui uma faixa de vídeo.");
  if (probe.durationSeconds > maxDurationSeconds) throw new MediaProbeError("A fonte excede a duração permitida.");
  if (probe.sizeBytes > maxSizeBytes) throw new MediaProbeError("A fonte excede o tamanho permitido.");
  if (probe.videoStreams.some((stream) => (stream.width ?? 0) > maxWidth || (stream.height ?? 0) > maxHeight)) {
    throw new MediaProbeError("A fonte excede as dimensões permitidas.");
  }
  return probe;
}

export async function verifyRenderedOutput(
  outputPath: string,
  options: VerifyRenderedOutputOptions,
): Promise<MediaProbeResult> {
  const probe = await probeMedia(outputPath, options);
  const video = probe.videoStreams[0];
  if (!video) throw new MediaProbeError("O arquivo renderizado não possui vídeo.");
  if (video.codecName !== "h264") throw new MediaProbeError("O vídeo renderizado não está em H.264.");
  if (video.width !== options.expectedWidth || video.height !== options.expectedHeight) {
    throw new MediaProbeError("O vídeo renderizado possui dimensões inesperadas.");
  }
  if (!probe.formatNames.some((name) => name === "mp4" || name === "mov")) {
    throw new MediaProbeError("O arquivo renderizado não está em um contêiner MP4 compatível.");
  }
  if (options.minimumFrameRate !== undefined && (!video.frameRate || video.frameRate + 0.01 < options.minimumFrameRate)) {
    throw new MediaProbeError("O vídeo renderizado possui taxa de quadros abaixo do esperado.");
  }

  const tolerance = options.durationToleranceSeconds ?? 1;
  if (Math.abs(probe.durationSeconds - options.expectedDurationSeconds) > tolerance) {
    throw new MediaProbeError("O vídeo renderizado possui duração inesperada.");
  }
  if (options.expectAudio) {
    const audio = probe.audioStreams[0];
    if (!audio) throw new MediaProbeError("O vídeo renderizado não possui o áudio esperado.");
    if (audio.codecName !== "aac") throw new MediaProbeError("O áudio renderizado não está em AAC.");
  }
  return probe;
}
