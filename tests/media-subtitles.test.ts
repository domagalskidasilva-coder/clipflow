import { describe, expect, it } from "vitest";
import { escapeAssText, formatAssTime, generateAssDocument, optimizeSubtitleSegments } from "@/lib/media/subtitles";

describe("ASS subtitles", () => {
  it("escapa tags, barras e quebras de linha fornecidas pelo usuário", () => {
    expect(escapeAssText("Olá {\\pos(1,2)}\nMundo")).toBe("Olá \\{\\\\pos(1,2)\\}\\NMundo");
  });

  it("formata timestamps em centésimos", () => {
    expect(formatAssTime(3_723_450)).toBe("1:02:03.45");
  });

  it("gera documento com fonte, estilo e posição enumerados", () => {
    const document = generateAssDocument([
      { startMs: 0, endMs: 1_200, text: "uma ideia", emphasizedWordIndexes: [1] },
      { startMs: 1_200, endMs: 2_000, text: "completa" },
    ], {
      width: 1_080,
      height: 1_920,
      style: "impact",
      font: "poppins",
      position: "top",
      maxDurationMs: 2_000,
    });

    expect(document).toContain("PlayResX: 1080");
    expect(document).toContain("Style: ClipFlow,Poppins");
    expect(document).toContain(",8,108,108,");
    expect(document).toContain("UMA {\\c&H003CFFB7&}IDEIA{\\rClipFlow}");
  });

  it("quebra blocos longos sem criar flashes de legenda abaixo de 830ms", () => {
    const optimized = optimizeSubtitleSegments([{ startMs: 0, endMs: 3_600, text: "Uma legenda moderna precisa ser curta legível sincronizada e natural" }]);
    expect(optimized).toHaveLength(2);
    expect(optimized.every((cue) => cue.endMs - cue.startMs >= 830)).toBe(true);
    expect(optimized.every((cue) => cue.text.split(" ").length <= 5)).toBe(true);
    expect(optimized.every((cue) => cue.text.length <= 42)).toBe(true);
  });

  it("limita blocos anormalmente longos a cinco segundos", () => {
    expect(optimizeSubtitleSegments([{ startMs: 0, endMs: 20_000, text: "Pausa longa" }])[0]).toMatchObject({ startMs: 0, endMs: 5_000 });
  });

  it("rejeita segmento fora do clip", () => {
    expect(() => generateAssDocument([{ startMs: 0, endMs: 2_001, text: "fora" }], {
      width: 1_080,
      height: 1_080,
      style: "clean",
      font: "manrope",
      position: "bottom",
      maxDurationMs: 2_000,
    })).toThrow("fora da duração");
  });
});
