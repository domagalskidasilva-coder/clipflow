import type { CaptionFont, CaptionPosition, CaptionStyle, Clip, ClipLength, Project, TranscriptWord } from "@/lib/types";

const transcript =
  "A maioria das pessoas tenta publicar mais conteúdo, mas o verdadeiro ganho acontece quando você transforma uma única conversa em várias ideias completas. O segredo não é volume por si só. É encontrar o momento em que a mensagem faz sentido sem depender de todo o episódio e entregar uma conclusão que vale o tempo de quem está assistindo.";

export function wordsFor(text = transcript): TranscriptWord[] {
  let cursor = 0;
  return text.split(" ").map((word, index) => {
    const duration = Math.max(190, Math.min(420, word.length * 42));
    const current: TranscriptWord = {
      id: `word_${index}`,
      text: word,
      startMs: cursor,
      endMs: cursor + duration,
      emphasis: [3, 10, 18, 31, 43].includes(index),
    };
    cursor += duration + 55;
    return current;
  });
}

const clipSeeds = [
  {
    title: "O erro de quem tenta publicar mais",
    score: { overall: 94, hook: 96, coherence: 92, value: 95, payoff: 91 },
    reason: "Começa com uma tensão clara, entrega uma mudança de perspectiva e termina com uma conclusão independente.",
    theme: "coral" as const,
    startMs: 68_420,
    endMs: 111_180,
  },
  {
    title: "Uma conversa pode render uma semana",
    score: { overall: 89, hook: 88, coherence: 93, value: 90, payoff: 85 },
    reason: "A ideia é prática, específica e funciona sem o contexto do episódio completo.",
    theme: "teal" as const,
    startMs: 184_200,
    endMs: 229_500,
  },
  {
    title: "Volume não é estratégia de conteúdo",
    score: { overall: 86, hook: 91, coherence: 84, value: 87, payoff: 82 },
    reason: "Abre com uma afirmação contrária ao senso comum e mantém boa densidade de informação.",
    theme: "violet" as const,
    startMs: 302_110,
    endMs: 337_940,
  },
  {
    title: "Como saber se um corte está completo",
    score: { overall: 82, hook: 78, coherence: 90, value: 86, payoff: 75 },
    reason: "Tem forte valor educacional, mas o início pode ganhar um gancho mais direto.",
    theme: "amber" as const,
    startMs: 418_000,
    endMs: 472_650,
  },
  {
    title: "A atenção começa antes da legenda",
    score: { overall: 78, hook: 84, coherence: 77, value: 76, payoff: 74 },
    reason: "O tema é relevante, porém a conclusão depende um pouco do trecho seguinte.",
    theme: "blue" as const,
    startMs: 519_340,
    endMs: 548_860,
  },
  {
    title: "O corte precisa entregar uma ideia inteira",
    score: { overall: 76, hook: 75, coherence: 84, value: 80, payoff: 71 },
    reason: "O trecho tem começo, desenvolvimento e conclusão, com espaço para um gancho mais forte.",
    theme: "coral" as const,
    startMs: 612_000,
    endMs: 651_000,
  },
  {
    title: "Por que contexto demais derruba a retenção",
    score: { overall: 74, hook: 82, coherence: 73, value: 75, payoff: 68 },
    reason: "Apresenta uma dor reconhecível e uma recomendação direta para quem cria conteúdo.",
    theme: "teal" as const,
    startMs: 704_000,
    endMs: 746_000,
  },
  {
    title: "Uma conclusão forte vale mais que volume",
    score: { overall: 72, hook: 69, coherence: 81, value: 74, payoff: 76 },
    reason: "A conclusão é memorável e pode funcionar bem como trecho educacional independente.",
    theme: "violet" as const,
    startMs: 802_000,
    endMs: 842_000,
  },
  {
    title: "A pergunta que melhora qualquer roteiro",
    score: { overall: 70, hook: 77, coherence: 72, value: 73, payoff: 65 },
    reason: "Usa uma pergunta como gancho e conduz a uma aplicação prática.",
    theme: "amber" as const,
    startMs: 906_000,
    endMs: 940_000,
  },
  {
    title: "Como transformar conversa em conteúdo útil",
    score: { overall: 68, hook: 70, coherence: 76, value: 72, payoff: 63 },
    reason: "Resume o tema central de forma clara, embora tenha menor surpresa editorial.",
    theme: "blue" as const,
    startMs: 1_012_000,
    endMs: 1_058_000,
  },
];

interface ClipPreferences {
  captionStyle?: CaptionStyle;
  captionFont?: CaptionFont;
  captionPosition?: CaptionPosition;
  clipLength?: ClipLength;
  maxClips?: number;
  processingStartMinutes?: number;
  processingEndMinutes?: number;
}

const preferredSeconds: Record<ClipLength, number> = {
  "15-30": 24,
  "30-60": 45,
  "60-90": 75,
};

export function clipsFor(projectId: string, preferences: ClipPreferences = {}): Clip[] {
  const count = Math.max(1, Math.min(10, preferences.maxClips ?? 5));
  const rangeStartMs = (preferences.processingStartMinutes ?? 0) * 60_000;
  const rangeEndMs = (preferences.processingEndMinutes ?? 20) * 60_000;
  const rangeMs = Math.max(1_000, rangeEndMs - rangeStartMs);
  const requestedDurationMs = preferredSeconds[preferences.clipLength ?? "15-30"] * 1_000;
  const clipDurationMs = Math.min(requestedDurationMs, rangeMs);
  const availableStartMs = Math.max(0, rangeMs - clipDurationMs);

  return clipSeeds.slice(0, count).map((seed, index) => {
    const progress = count === 1 ? 0.5 : index / (count - 1);
    const startMs = rangeStartMs + Math.round(availableStartMs * progress);
    return {
      id: `clip_${projectId}_${index + 1}`,
      projectId,
      ...seed,
      startMs,
      endMs: startMs + clipDurationMs,
      confidence: index < 3 ? "alta" : "média",
      transcript: wordsFor(),
      captionStyle: preferences.captionStyle ?? "clean",
      captionFont: preferences.captionFont ?? "poppins",
      captionPosition: preferences.captionPosition ?? "bottom",
      cropX: 50,
      liked: index === 0,
      hidden: false,
      outputReady: false,
      real: false,
    };
  });
}

export function demoProjects(): Project[] {
  const now = Date.now();
  const readyId = "demo_podcast_growth";
  return [
    {
      id: readyId,
      name: "Podcast — Estratégia de conteúdo",
      sourceName: "episodio-12.mp4",
      sourceType: "demo",
      pipelineMode: "demo",
      sourceReady: true,
      durationMinutes: 58,
      processingStartMinutes: 0,
      processingEndMinutes: 58,
      language: "pt-BR",
      aspectRatio: "9:16",
      clipLength: "30-60",
      prompt: "Encontre ideias práticas e opiniões fortes sobre criação de conteúdo.",
      captionStyle: "impact",
      captionFont: "manrope",
      captionPosition: "bottom",
      maxClips: 5,
      rightsConfirmed: true,
      status: "READY",
      progress: 100,
      currentStage: "5 clips prontos para revisar",
      creditsUsed: 58,
      createdAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(now - 97 * 60 * 1000).toISOString(),
      clips: clipsFor(readyId),
    },
    {
      id: "demo_masterclass",
      name: "Masterclass — Marca pessoal",
      sourceName: "masterclass-marca.mov",
      sourceType: "demo",
      pipelineMode: "demo",
      sourceReady: true,
      durationMinutes: 42,
      processingStartMinutes: 0,
      processingEndMinutes: 42,
      language: "pt-BR",
      aspectRatio: "9:16",
      clipLength: "30-60",
      prompt: "",
      captionStyle: "clean",
      captionFont: "poppins",
      captionPosition: "bottom",
      maxClips: 5,
      rightsConfirmed: true,
      status: "READY",
      progress: 100,
      currentStage: "5 clips prontos para revisar",
      creditsUsed: 42,
      createdAt: new Date(now - 25 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
      clips: clipsFor("demo_masterclass", { captionStyle: "clean", captionFont: "poppins", processingEndMinutes: 42 }).map((clip, index) => ({
        ...clip,
        score: { ...clip.score, overall: clip.score.overall - 4 },
        liked: index === 1,
      })),
    },
  ];
}
