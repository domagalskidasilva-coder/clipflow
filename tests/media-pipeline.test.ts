import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  dimensionsForAspectRatio,
  ensureProjectMediaDirectories,
  extractAudioSegment,
  extractKeyFrames,
  getProjectMediaPaths,
  probeSourceMedia,
  renderClip,
  resolveMediaBinaries,
  runMediaProcess,
} from "@/lib/media";

describe("local media pipeline", () => {
  let root: string;
  let paths: ReturnType<typeof getProjectMediaPaths>;
  const binaries = resolveMediaBinaries();

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "clipflow-media-pipeline-"));
    paths = getProjectMediaPaths("project_pipeline", root);
    await ensureProjectMediaDirectories(paths);
    await runMediaProcess({
      command: binaries.ffmpegPath,
      args: [
        "-y", "-nostdin", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "color=c=0x315f52:s=320x180:d=2:r=24",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2:sample_rate=48000",
        "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", paths.sourceFile,
      ],
      timeoutMs: 30_000,
    });
  }, 40_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("resolve binários e valida a fonte sintética", async () => {
    expect(binaries.ffmpegPath).toContain("ffmpeg");
    expect(binaries.ffprobePath).toContain("ffprobe");
    const probe = await probeSourceMedia(paths.sourceFile, { maxDurationSeconds: 3 }, { binaries });
    expect(probe.videoStreams[0]).toMatchObject({ codecName: "h264", width: 320, height: 180 });
    expect(probe.audioStreams[0]?.codecName).toBe("aac");
  });

  it("extrai o áudio do trecho como FLAC mono", async () => {
    const audio = await extractAudioSegment({
      paths,
      startSeconds: 0.25,
      endSeconds: 1.5,
      binaries,
      timeoutMs: 30_000,
    });
    expect(audio.path).toBe(paths.audioFile);
    expect(audio.probe.path).toBe(paths.audioFile);
    expect(audio.probe.audioStreams[0]?.codecName).toBe("flac");
    expect(audio.probe.videoStreams).toHaveLength(0);
  });

  it("mapeia as três proporções sociais", () => {
    expect(dimensionsForAspectRatio("9:16")).toEqual({ width: 1_080, height: 1_920 });
    expect(dimensionsForAspectRatio("1:1")).toEqual({ width: 1_080, height: 1_080 });
    expect(dimensionsForAspectRatio("16:9")).toEqual({ width: 1_920, height: 1_080 });
  });

  it("extrai múltiplos keyframes JPEG em timestamps distintos", async () => {
    const frames = await extractKeyFrames({ paths, timestamps: [0.2, 0.9, 1.6], widthLimit: 320, binaries, timeoutMs: 30_000 });
    expect(frames.map((frame) => frame.timestampSeconds)).toEqual([0.2, 0.9, 1.6]);
    expect(frames).toHaveLength(3);
    for (const frame of frames) expect(frame.path).toMatch(/\.jpg$/);
  }, 40_000);

  it("corta, burna ASS, codifica MP4 e verifica o output", async () => {
    const rendered = await renderClip({
      paths,
      clipId: "clip_rendered",
      startSeconds: 0.2,
      endSeconds: 1.4,
      aspectRatio: "9:16",
      subtitles: [
        { startMs: 0, endMs: 600, text: "Uma {ideia}" },
        { startMs: 600, endMs: 1_150, text: "vira um clip" },
      ],
      captionStyle: "impact",
      captionFont: "manrope",
      captionPosition: "bottom",
      cropX: 20,
      preset: "ultrafast",
      binaries,
      timeoutMs: 60_000,
    });

    expect(rendered.dimensions).toEqual({ width: 1_080, height: 1_920 });
    expect(rendered.probe.path).toBe(rendered.path);
    expect(rendered.probe.videoStreams[0]).toMatchObject({ codecName: "h264", width: 1_080, height: 1_920 });
    expect(rendered.probe.videoStreams[0].frameRate).toBeCloseTo(30, 1);
    expect(rendered.probe.audioStreams[0]?.codecName).toBe("aac");
  }, 70_000);

  it("remove intervalos reais, compacta áudio e vídeo e preserva um MP4 social válido", async () => {
    const rendered = await renderClip({
      paths,
      clipId: "clip_jump_cuts",
      startSeconds: 0,
      endSeconds: 1.8,
      aspectRatio: "9:16",
      subtitles: [{ startMs: 0, endMs: 850, text: "Corte real", emphasizedWordIndexes: [1] }],
      captionStyle: "clean",
      captionFont: "poppins",
      captionPosition: "bottom",
      editRanges: [{ startMs: 0, endMs: 400 }, { startMs: 900, endMs: 1_400 }],
      preset: "ultrafast",
      binaries,
      timeoutMs: 60_000,
    });

    expect(rendered.probe.durationSeconds).toBeCloseTo(0.9, 1);
    expect(rendered.probe.videoStreams[0]).toMatchObject({ codecName: "h264", width: 1_080, height: 1_920 });
    expect(rendered.probe.videoStreams[0].frameRate).toBeCloseTo(30, 1);
    expect(rendered.probe.audioStreams[0]?.codecName).toBe("aac");
  }, 70_000);

  it("executa blueprint react no fallback de fonte única", async () => {
    const rendered = await renderClip({
      paths,
      clipId: "clip_react_layout",
      startSeconds: 0.1,
      endSeconds: 1.2,
      aspectRatio: "9:16",
      subtitles: [{ startMs: 0, endMs: 1_000, text: "Layout em teste" }],
      captionStyle: "clean",
      captionFont: "manrope",
      captionPosition: "bottom",
      preset: "ultrafast",
      binaries,
      timeoutMs: 60_000,
      layout: {
        type: "react_vertical",
        background: "#101916",
        zones: [
          { id: "creator_camera", heightRatio: 0.34 },
          { id: "hook", heightRatio: 0.12 },
          { id: "source_video", heightRatio: 0.54 },
        ],
      },
    });
    expect(rendered.dimensions).toEqual({ width: 1_080, height: 1_920 });
    expect(rendered.probe.videoStreams[0]).toMatchObject({ codecName: "h264", width: 1_080, height: 1_920 });
  }, 70_000);
});
