import type { TranscriptWord } from "@/lib/types";

export interface EditorialKeepRange {
  startMs: number;
  endMs: number;
}

export interface EditorialTimeline {
  keepRanges: EditorialKeepRange[];
  durationMs: number;
  removedDurationMs: number;
  hasCuts: boolean;
}

const MERGE_REMOVAL_GAP_MS = 120;

export function buildEditorialTimeline(words: readonly TranscriptWord[], sourceDurationMs: number): EditorialTimeline {
  if (!Number.isFinite(sourceDurationMs) || sourceDurationMs <= 0) throw new RangeError("A duração original do clip é inválida.");
  const durationMs = Math.round(sourceDurationMs);
  const validWords = words
    .filter((word) => Number.isFinite(word.startMs) && Number.isFinite(word.endMs) && word.startMs >= 0 && word.endMs > word.startMs)
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  if (validWords.length > 0 && !validWords.some((word) => !word.removed)) {
    throw new RangeError("Mantenha pelo menos uma palavra para renderizar o clip.");
  }

  const removals: EditorialKeepRange[] = [];
  for (const word of validWords.filter((candidate) => candidate.removed)) {
    const startMs = clamp(Math.round(word.startMs), 0, durationMs);
    const endMs = clamp(Math.round(word.endMs), 0, durationMs);
    if (endMs <= startMs) continue;
    const current = removals.at(-1);
    if (current && startMs <= current.endMs + MERGE_REMOVAL_GAP_MS) current.endMs = Math.max(current.endMs, endMs);
    else removals.push({ startMs, endMs });
  }

  if (!removals.length) {
    return { keepRanges: [{ startMs: 0, endMs: durationMs }], durationMs, removedDurationMs: 0, hasCuts: false };
  }

  const keepRanges: EditorialKeepRange[] = [];
  let cursor = 0;
  for (const removal of removals) {
    if (removal.startMs > cursor) keepRanges.push({ startMs: cursor, endMs: removal.startMs });
    cursor = Math.max(cursor, removal.endMs);
  }
  if (cursor < durationMs) keepRanges.push({ startMs: cursor, endMs: durationMs });
  if (!keepRanges.length) throw new RangeError("Os cortes removem todo o conteúdo do clip.");

  const editedDurationMs = keepRanges.reduce((total, range) => total + range.endMs - range.startMs, 0);
  return {
    keepRanges,
    durationMs: editedDurationMs,
    removedDurationMs: durationMs - editedDurationMs,
    hasCuts: true,
  };
}

export function remapEditorialTimestamp(timestampMs: number, timeline: EditorialTimeline): number | null {
  if (!Number.isFinite(timestampMs)) return null;
  let offsetMs = 0;
  for (const range of timeline.keepRanges) {
    if (timestampMs >= range.startMs && timestampMs <= range.endMs) {
      return offsetMs + clamp(timestampMs, range.startMs, range.endMs) - range.startMs;
    }
    offsetMs += range.endMs - range.startMs;
  }
  return null;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
