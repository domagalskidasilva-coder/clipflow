import { describe, expect, it } from "vitest";
import { subtitlesFromWords } from "@/lib/rerender-clip";
import { buildEditorialTimeline } from "@/lib/editorial-timeline";
import type { TranscriptWord } from "@/lib/types";

function word(id: string, text: string, startMs: number, endMs: number, updates: Partial<TranscriptWord> = {}): TranscriptWord {
  return { id, text, startMs, endMs, ...updates };
}

describe("revisão de clip", () => {
  it("remove palavras, preserva destaque e separa pausas longas", () => {
    expect(subtitlesFromWords([
      word("w1", "Uma", 0, 250),
      word("w2", "ideia", 260, 620, { emphasis: true }),
      word("w3", "descartada", 630, 900, { removed: true }),
      word("w4", "muda", 1_700, 2_000),
      word("w5", "tudo", 2_010, 2_300),
    ])).toEqual([
      { startMs: 0, endMs: 620, text: "Uma ideia", emphasizedWordIndexes: [1] },
      { startMs: 1_700, endMs: 2_300, text: "muda tudo", emphasizedWordIndexes: [] },
    ]);
  });

  it("limita cada legenda a cinco palavras e ignora segmentos sem duração", () => {
    const words = Array.from({ length: 7 }, (_, index) => word(`w${index}`, `palavra${index}`, index * 100, index * 100 + 80));
    words.push(word("invalid", "inválida", 900, 900));
    expect(subtitlesFromWords(words)).toEqual([
      { startMs: 0, endMs: 380, text: "palavra0 palavra1 palavra2 palavra3", emphasizedWordIndexes: [] },
      { startMs: 400, endMs: 680, text: "palavra4 palavra5 palavra6", emphasizedWordIndexes: [] },
    ]);
  });

  it("remapeia legendas para a duração compactada após jump cuts", () => {
    const words = [
      word("w1", "começo", 0, 500),
      word("w2", "remover", 600, 1_000, { removed: true }),
      word("w3", "final", 1_200, 1_600, { emphasis: true }),
    ];
    const timeline = buildEditorialTimeline(words, 2_000);
    expect(subtitlesFromWords(words, timeline)).toEqual([
      { startMs: 0, endMs: 1_200, text: "começo final", emphasizedWordIndexes: [1] },
    ]);
  });
});
