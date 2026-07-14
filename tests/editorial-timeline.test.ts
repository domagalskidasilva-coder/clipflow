import { describe, expect, it } from "vitest";
import { buildEditorialTimeline, remapEditorialTimestamp } from "@/lib/editorial-timeline";
import type { TranscriptWord } from "@/lib/types";

function word(id: string, startMs: number, endMs: number, removed = false): TranscriptWord {
  return { id, text: id, startMs, endMs, removed };
}

describe("editorial timeline", () => {
  it("transforma palavras removidas em intervalos de vídeo realmente excluídos", () => {
    const timeline = buildEditorialTimeline([
      word("primeira", 0, 500),
      word("cortar", 600, 1_000, true),
      word("tambem", 1_050, 1_400, true),
      word("ultima", 1_600, 2_000),
    ], 2_500);

    expect(timeline).toEqual({
      keepRanges: [{ startMs: 0, endMs: 600 }, { startMs: 1_400, endMs: 2_500 }],
      durationMs: 1_700,
      removedDurationMs: 800,
      hasCuts: true,
    });
    expect(remapEditorialTimestamp(1_600, timeline)).toBe(800);
    expect(remapEditorialTimestamp(800, timeline)).toBeNull();
  });

  it("mantém a timeline inteira quando não há remoções", () => {
    expect(buildEditorialTimeline([word("fala", 100, 400)], 1_000)).toEqual({
      keepRanges: [{ startMs: 0, endMs: 1_000 }],
      durationMs: 1_000,
      removedDurationMs: 0,
      hasCuts: false,
    });
  });

  it("impede um render vazio", () => {
    expect(() => buildEditorialTimeline([word("única", 0, 500, true)], 1_000)).toThrow("pelo menos uma palavra");
  });
});
