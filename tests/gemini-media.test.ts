import { describe, expect, it } from "vitest";
import { parseGeminiAudioCandidates } from "@/lib/ai/gemini";

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    title: "Uma ideia completa",
    reason: "O trecho começa com uma pergunta e termina com uma resposta prática.",
    startSeconds: 10.1234,
    endSeconds: 100.0001,
    quote: "Você precisa começar pela pergunta certa.",
    transcript: "Você precisa começar pela pergunta certa e então validar a resposta.",
    hook: 92,
    coherence: 90,
    value: 88,
    payoff: 86,
    overall: 89,
    confidence: "alta",
    captionSegments: [
      { startSeconds: 10.2, endSeconds: 20, text: "Você precisa começar" },
      { startSeconds: 20, endSeconds: 69.9, text: "pela pergunta certa." },
    ],
    ...overrides,
  };
}

function payload(...candidates: unknown[]) {
  return JSON.stringify({ candidates });
}

describe("parseGeminiAudioCandidates", () => {
  it("valida e limita o corte à duração máxima solicitada", () => {
    const result = parseGeminiAudioCandidates(payload(candidate()), {
      clipLength: "30-60",
      durationSeconds: 120,
      maxCandidates: 3,
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      title: "Uma ideia completa",
      startSeconds: 10.123,
      endSeconds: 70.123,
      confidence: "alta",
    });
    expect(result[0].captionSegments).toEqual([
      { startSeconds: 10.2, endSeconds: 20, text: "Você precisa começar" },
      { startSeconds: 20, endSeconds: 69.9, text: "pela pergunta certa." },
    ]);
  });

  it("rejeita um intervalo curto em vez de preencher o corte com contexto irrelevante", () => {
    expect(() => parseGeminiAudioCandidates(payload(candidate({
      startSeconds: 95,
      endSeconds: 100,
      captionSegments: [{ startSeconds: 96, endSeconds: 99, text: "Fechamento da ideia." }],
    })), {
      clipLength: "30-60",
      durationSeconds: 100,
      maxCandidates: 1,
    })).toThrow("curto demais");
  });

  it("aceita o áudio inteiro quando a fonte é menor que a duração mínima do corte", () => {
    const result = parseGeminiAudioCandidates(payload(candidate({
      startSeconds: 2,
      endSeconds: 8,
      captionSegments: [{ startSeconds: 2, endSeconds: 8, text: "Trecho curto." }],
    })), {
      clipLength: "30-60",
      durationSeconds: 12,
    });

    expect(result[0]).toMatchObject({ startSeconds: 0, endSeconds: 12 });
  });

  it("aceita pontuações decimais, textuais e percentuais", () => {
    const result = parseGeminiAudioCandidates(payload(candidate({
      startSeconds: "00:10.1234",
      endSeconds: "70.0001",
      hook: 91.5,
      coherence: "90.4",
      value: "88%",
      payoff: "86,6/100",
      overall: { score: "89 pontos", explanation: "Boa retenção." },
      captionSegments: [
        { startSeconds: "10.2", endSeconds: "00:20", text: "Você precisa começar" },
        { startSeconds: "00:20", endSeconds: "01:09.9", text: "pela pergunta certa." },
      ],
    })), {
      clipLength: "30-60",
      durationSeconds: 120,
    });

    expect(result[0]).toMatchObject({
      hook: 92,
      coherence: 90,
      value: 88,
      payoff: 87,
      overall: 89,
      startSeconds: 10.123,
      endSeconds: 70.001,
    });
  });

  it("descarta legendas que ficam fora do corte após limitar sua duração", () => {
    const result = parseGeminiAudioCandidates(payload(candidate({
      startSeconds: 10,
      endSeconds: 100,
      captionSegments: [
        { startSeconds: 10, endSeconds: 20, text: "Dentro do corte." },
        { startSeconds: 75, endSeconds: 80, text: "Depois do limite de sessenta segundos." },
      ],
    })), {
      clipLength: "30-60",
      durationSeconds: 120,
    });

    expect(result[0].captionSegments).toEqual([
      { startSeconds: 10, endSeconds: 20, text: "Dentro do corte." },
    ]);
  });

  it("mantém candidatos válidos quando outro candidato tem intervalo impossível", () => {
    const result = parseGeminiAudioCandidates(payload(
      candidate(),
      candidate({ startSeconds: 130, endSeconds: 140 }),
    ), {
      clipLength: "30-60",
      durationSeconds: 120,
      maxCandidates: 2,
    });

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("Uma ideia completa");
  });

  it("remove silêncio excessivo das bordas sem cortar a fala", () => {
    const result = parseGeminiAudioCandidates(payload(candidate({
      startSeconds: 10,
      endSeconds: 40,
      captionSegments: [
        { startSeconds: 13, endSeconds: 20, text: "O hook começa aqui." },
        { startSeconds: 30, endSeconds: 38, text: "E termina com payoff." },
      ],
    })), { clipLength: "30-60", durationSeconds: 120 });
    expect(result[0]).toMatchObject({ startSeconds: 12.84, endSeconds: 38.32 });
  });

  it("mantém o candidato mais forte quando o Gemini devolve cortes duplicados", () => {
    const stronger = candidate({ title: "Mais forte", overall: 95, startSeconds: 10, endSeconds: 40, captionSegments: [{ startSeconds: 10, endSeconds: 39, text: "Ideia principal completa." }] });
    const duplicate = candidate({ title: "Duplicado", overall: 80, startSeconds: 12, endSeconds: 38, captionSegments: [{ startSeconds: 12, endSeconds: 37, text: "A mesma ideia principal." }] });
    const result = parseGeminiAudioCandidates(payload(duplicate, stronger), { clipLength: "30-60", durationSeconds: 120, maxCandidates: 2 });
    expect(result.map((item) => item.title)).toEqual(["Mais forte"]);
  });

  it("rejeita campos extras, pontuações fora do intervalo e legendas sobrepostas", () => {
    expect(() => parseGeminiAudioCandidates(payload(candidate({ extra: true })), {
      clipLength: "30-60",
      durationSeconds: 120,
    })).toThrow("formato inválido");

    expect(() => parseGeminiAudioCandidates(payload(candidate({ hook: "100.1%" })), {
      clipLength: "30-60",
      durationSeconds: 120,
    })).toThrow("hook");

    expect(() => parseGeminiAudioCandidates(payload(candidate({ hook: "noventa" })), {
      clipLength: "30-60",
      durationSeconds: 120,
    })).toThrow("hook");

    expect(() => parseGeminiAudioCandidates(payload(candidate({ hook: { explanation: "Sem nota." } })), {
      clipLength: "30-60",
      durationSeconds: 120,
    })).toThrow("objeto com campos: explanation");

    expect(() => parseGeminiAudioCandidates(payload(candidate({
      captionSegments: [
        { startSeconds: 12, endSeconds: 20, text: "Primeira" },
        { startSeconds: 19, endSeconds: 22, text: "Segunda" },
      ],
    })), {
      clipLength: "30-60",
      durationSeconds: 120,
    })).toThrow("sobrepostos");
  });

  it("rejeita JSON inválido e mais candidatos que o permitido", () => {
    expect(() => parseGeminiAudioCandidates("{", {
      clipLength: "15-30",
      durationSeconds: 120,
    })).toThrow("JSON inválido");

    expect(() => parseGeminiAudioCandidates(payload(candidate(), candidate()), {
      clipLength: "15-30",
      durationSeconds: 120,
      maxCandidates: 1,
    })).toThrow("quantidade inválida");
  });
});
