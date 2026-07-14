import fs from "node:fs";
import { projectSourcePath } from "@/lib/artifacts";
import { getProjectMediaPaths, renderClip, type TimedSubtitleSegment } from "@/lib/media";
import { getProject, updateClip } from "@/lib/store";
import type { Clip, TranscriptWord } from "@/lib/types";
import { getBlueprint } from "@/lib/workspace/store";
import { buildEditorialTimeline, remapEditorialTimestamp, type EditorialTimeline } from "@/lib/editorial-timeline";

export async function rerenderClip(projectId: string, clipId: string): Promise<Clip> {
  const project = getProject(projectId);
  const clip = project?.clips.find((candidate) => candidate.id === clipId);
  if (!project || !clip) throw new Error("Clip não encontrado.");
  if (project.pipelineMode !== "real" || !clip.real) throw new Error("Somente clips reais podem ser renderizados novamente.");
  const sourcePath = projectSourcePath(projectId);
  if (!project.sourceReady || !fs.existsSync(sourcePath)) throw new Error("A mídia de origem não está disponível para o novo render.");

  updateClip(projectId, clipId, { renderStatus: "RENDERING", renderError: undefined });
  try {
    const paths = getProjectMediaPaths(projectId);
    const timeline = buildEditorialTimeline(clip.transcript, clip.endMs - clip.startMs);
    await renderClip({
      paths,
      sourcePath,
      clipId,
      startSeconds: clip.startMs / 1_000,
      endSeconds: clip.endMs / 1_000,
      aspectRatio: project.aspectRatio,
      subtitles: subtitlesFromWords(clip.transcript, timeline),
      captionStyle: clip.captionStyle,
      captionFont: clip.captionFont,
      captionPosition: clip.captionPosition,
      cropX: clip.cropX,
      preset: "fast",
      crf: 20,
      timeoutMs: 20 * 60_000,
      layout: project.activeBlueprintId ? mediaLayoutFor(project.activeBlueprintId) : undefined,
      editRanges: timeline.hasCuts ? timeline.keepRanges : undefined,
    });
    const updated = updateClip(projectId, clipId, { outputReady: true, renderStatus: "READY", renderError: undefined });
    if (!updated) throw new Error("O clip foi removido durante a renderização.");
    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha inesperada ao renderizar o clip.";
    updateClip(projectId, clipId, { renderStatus: "FAILED", renderError: message.slice(0, 1_000) });
    throw error;
  }
}

export function subtitlesFromWords(words: TranscriptWord[], timeline?: EditorialTimeline): TimedSubtitleSegment[] {
  const active = words
    .filter((word) => !word.removed && word.text.trim() && word.endMs > word.startMs)
    .sort((a, b) => a.startMs - b.startMs)
    .flatMap((word) => {
      if (!timeline) return [word];
      const startMs = remapEditorialTimestamp(word.startMs, timeline);
      const endMs = remapEditorialTimestamp(word.endMs, timeline);
      return startMs !== null && endMs !== null && endMs > startMs ? [{ ...word, startMs, endMs }] : [];
    });
  const groups: TranscriptWord[][] = [];
  for (const word of active) {
    const current = groups.at(-1);
    const gap = current?.length ? word.startMs - current[current.length - 1].endMs : 0;
    const nextTextLength = current ? [...current, word].map((item) => item.text).join(" ").length : word.text.length;
    const nextDuration = current ? word.endMs - current[0].startMs : word.endMs - word.startMs;
    if (!current || current.length >= 5 || gap > 450 || nextTextLength > 42 || nextDuration > 3_500) groups.push([word]);
    else current.push(word);
  }
  const subtitles = groups.map((group) => ({
    startMs: group[0].startMs,
    endMs: group[group.length - 1].endMs,
    text: group.map((word) => word.text).join(" "),
    emphasizedWordIndexes: group.flatMap((word, index) => word.emphasis ? [index] : []),
  })).filter((segment) => segment.endMs > segment.startMs);
  if (!timeline) return subtitles;
  return subtitles.map((segment, index) => {
    const nextStartMs = subtitles[index + 1]?.startMs ?? timeline.durationMs;
    return { ...segment, endMs: Math.min(nextStartMs, Math.max(segment.endMs, Math.min(segment.startMs + 830, nextStartMs))) };
  }).filter((segment) => segment.endMs > segment.startMs);
}

function mediaLayoutFor(blueprintId: string) {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) return undefined;
  return {
    type: blueprint.document.type,
    background: blueprint.document.canvas.background,
    zones: blueprint.document.zones.map((zone) => ({ id: zone.id, heightRatio: zone.height_ratio })),
  };
}
