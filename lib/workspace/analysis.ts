import crypto from "node:crypto";
import type { BrowserCaptureInput, EvidenceItem, LayoutZone, ReferenceAnalysisResult, StoredBrowserCaptureInput } from "@/lib/workspace/contracts";
import {
  audit,
  completeAnalysis,
  createAnalysis,
  createMemory,
  createTask,
  failAnalysis,
  getCaptureForReference,
  getReference,
  listPatterns,
  updateTask,
  type WorkspacePattern,
} from "@/lib/workspace/store";

export function analyzeReference(referenceId: string) {
  const reference = getReference(referenceId);
  const capture = getCaptureForReference(referenceId);
  if (!reference || !capture) throw new Error("Referência ou captura não encontrada.");
  const analysis = createAnalysis(referenceId);
  if (analysis.status === "COMPLETED") return analysis;
  const task = createTask(reference.projectId, reference.sessionId, "ANALYZE_REFERENCE", referenceId);
  try {
    updateTask(task.id, { progress: 25, stage: "Organizando evidências não confiáveis" });
    const result = analyzeCapture(capture.payload, capture.id, listPatterns(reference.projectId));
    updateTask(task.id, { progress: 85, stage: "Consolidando composição e ritmo" });
    const completed = completeAnalysis(analysis.id, result);
    updateTask(task.id, { status: "COMPLETED", progress: 100, stage: "Análise estruturada pronta", targetId: completed.id });
    createMemory({
      projectId: reference.projectId,
      sessionId: reference.sessionId,
      level: "SESSION",
      kind: "reference_analysis",
      status: "ACTIVE",
      title: `Análise: ${reference.title}`,
      content: { referenceId, analysisId: completed.id, classification: result.classification, confidence: result.confidence, limitations: result.limitations },
    });
    audit({ projectId: reference.projectId, sessionId: reference.sessionId, action: "analysis.completed", targetType: "analysis", targetId: completed.id, summary: "Layout, hook, legendas e ritmo consolidados em uma análise estruturada.", metadata: { referenceId, confidence: result.confidence, provider: completed.provider } });
    return completed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao analisar a referência.";
    failAnalysis(analysis.id, message);
    updateTask(task.id, { status: "FAILED", progress: 100, stage: "Análise interrompida", error: message });
    throw error;
  }
}

export function analyzeCapture(input: StoredBrowserCaptureInput, captureId: string, patterns: WorkspacePattern[] = []): ReferenceAnalysisResult {
  const evidence: EvidenceItem[] = [];
  const evidenceId = (kind: EvidenceItem["kind"], label: string, detail: string, confidence: number, sourceId?: string) => {
    const item: EvidenceItem = { id: `evidence_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`, kind, label, detail, confidence, sourceId };
    evidence.push(item);
    return item.id;
  };
  const pageEvidence = evidenceId("metadata", "Metadados da página", `${input.page.title} — ${new URL(input.page.url).hostname}`, 0.95, captureId);
  const textCorpus = [input.page.title, input.page.description, input.selectedText, input.element?.text, input.pageText.slice(0, 30_000)].filter(Boolean).join("\n");
  const lower = textCorpus.toLocaleLowerCase("pt-BR");
  const video = input.video;
  const isReact = /\b(react|reaction|reagindo|reage|comentando|respondendo a)\b/i.test(lower)
    || (Boolean(video) && /\breact\b/i.test(input.instruction));
  const classificationType = isReact ? "react" : classifyOther(lower, Boolean(video));
  const classificationConfidence = isReact ? 0.82 : 0.66;

  const transcriptCues = video?.transcript ?? [];
  const transcriptText = transcriptCues.map((cue) => cue.text).join(" ").trim();
  const contextFallback = [input.selectedText, input.element?.text, input.page.description].filter(Boolean).join(" ").trim();
  const transcriptStatus = transcriptText ? "captured" as const : contextFallback ? "context_only" as const : "unavailable" as const;
  const transcriptEvidence = transcriptText
    ? evidenceId("transcript", "Legendas capturadas", `${transcriptCues.length} trechos obtidos do player/DOM.`, 0.9, captureId)
    : evidenceId("inference", "Transcrição indisponível", "A página não expôs uma faixa de legendas; texto contextual não foi tratado como fala literal.", 0.35, captureId);

  const screenshotArtifactId = input.screenshot?.artifactId;
  const keyframes = [
    ...(screenshotArtifactId ? [{ artifactId: screenshotArtifactId, timestampSeconds: input.screenshot?.timestampSeconds ?? video?.currentTime, label: "Frame observado no navegador" }] : []),
    ...(input.keyframes ?? []).map((frame, index) => ({ artifactId: frame.artifactId, timestampSeconds: frame.timestampSeconds, label: `Frame-chave ${index + 1} amostrado no player` })),
  ].filter((frame, index, all) => all.findIndex((candidate) => candidate.artifactId === frame.artifactId) === index);
  const screenshotEvidence = screenshotArtifactId
    ? evidenceId("screenshot", "Frame da captura", `${input.screenshot?.width}×${input.screenshot?.height}px`, 0.92, screenshotArtifactId)
    : evidenceId("inference", "Sem frame visual", "A composição usa metadados e tipo de conteúdo; confirme no preview.", 0.3, captureId);

  const composition = compositionFor(input, isReact, [pageEvidence, screenshotEvidence]);
  const firstCue = transcriptCues.find((cue) => cue.startSeconds <= 3.5) ?? transcriptCues[0];
  const hookText = (firstCue?.text || input.page.title).trim().slice(0, 240);
  const hookDuration = firstCue ? Math.min(10, Math.max(0.5, firstCue.endSeconds - firstCue.startSeconds)) : 2;
  const hookScore = hookStrength(hookText, firstCue !== undefined);
  const hookEvidence = evidenceId(firstCue ? "transcript" : "metadata", "Hook provável", firstCue ? `Primeira fala observada em ${firstCue.startSeconds.toFixed(1)}s.` : "Estimado pelo título porque não há fala temporizada.", firstCue ? 0.82 : 0.45, firstCue ? transcriptEvidence : pageEvidence);

  const words = transcriptText.split(/\s+/).filter(Boolean);
  const transcriptDuration = transcriptCues.length ? Math.max(...transcriptCues.map((cue) => cue.endSeconds)) - Math.min(...transcriptCues.map((cue) => cue.startSeconds)) : 0;
  const wordsPerMinute = transcriptDuration > 0 ? Math.round((words.length / transcriptDuration) * 60) : undefined;
  const averageWords = transcriptCues.length ? Math.round(words.length / transcriptCues.length) : 0;
  const estimatedCutSeconds = estimateCutSeconds(wordsPerMinute, isReact);
  const patternMatches = patterns.map((pattern) => ({ patternId: pattern.id, name: pattern.name, score: patternScore(pattern, classificationType, composition.aspectRatio) })).filter((match) => match.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 5);
  for (const match of patternMatches) evidenceId("pattern", `Padrão comparado: ${match.name}`, `Similaridade estrutural ${(match.score * 100).toFixed(0)}%.`, Math.min(0.85, match.score), match.patternId);

  const limitations: string[] = [];
  if (!transcriptText) limitations.push("Nenhuma fala literal foi exposta pela página; o texto contextual não substitui uma transcrição.");
  if (!screenshotArtifactId) limitations.push("Nenhum screenshot foi recebido; as zonas visuais são uma hipótese editável.");
  if (keyframes.length < 2) limitations.push("A captura contém um único instante e não prova mudanças de enquadramento ao longo do vídeo.");
  else evidenceId("screenshot", "Amostragem temporal", `${keyframes.length} instantes observados no player e preservados como artefatos.`, 0.86, captureId);
  if (!video?.duration) limitations.push("A duração completa do vídeo não estava disponível no player.");
  const confidence = clamp((classificationConfidence + (transcriptText ? 0.9 : 0.35) + (screenshotArtifactId ? 0.88 : 0.3)) / 3, 0.25, 0.92);

  evidenceId("inference", "Ritmo editorial", `Cortes estimados a cada ${estimatedCutSeconds.toFixed(1)}s${wordsPerMinute ? ` com ${wordsPerMinute} palavras/min` : ""}.`, wordsPerMinute ? 0.7 : 0.42, transcriptEvidence);
  evidenceId("inference", "Zonas de layout", `${composition.zones.length} zonas normalizadas para ${composition.aspectRatio}.`, screenshotArtifactId ? 0.75 : 0.48, hookEvidence);

  return {
    classification: { type: classificationType, confidence: classificationConfidence, reasons: [isReact ? "Título, contexto ou instrução contém sinais de vídeo de reação." : "Classificação conservadora baseada em título e metadados.", video ? "Um player HTML5 foi detectado." : "Nenhum player HTML5 acessível foi detectado."] },
    transcript: { status: transcriptStatus, source: transcriptText ? video?.transcriptSource ?? "browser_capture" : contextFallback ? "page_context_not_literal" : "none", text: transcriptText || contextFallback.slice(0, 20_000), cues: transcriptCues },
    keyframes,
    composition,
    hook: { text: hookText, durationSeconds: hookDuration, score: hookScore, reasons: [firstCue ? "A fala aparece no início do material capturado." : "O título foi usado como hipótese de abertura.", hookText.length <= 110 ? "Comprimento compatível com leitura rápida." : "Texto longo; considere condensar."] },
    captions: { detected: transcriptCues.length > 0, position: inferCaptionPosition(input), averageWords, maxLines: averageWords > 9 ? 2 : 1, style: input.element?.computedStyle.fontWeight && Number(input.element.computedStyle.fontWeight) >= 700 ? "bold" : "clean" },
    rhythm: { estimatedCutSeconds, speechWordsPerMinute: wordsPerMinute, intensity: estimatedCutSeconds <= 2.5 ? "high" : estimatedCutSeconds <= 4 ? "medium" : "low", measuredFrom: [transcriptText ? "caption_timing" : "content_type_prior", video?.playbackRate !== undefined ? "player_metadata" : ""].filter(Boolean) },
    patternMatches,
    evidence,
    confidence,
    limitations,
    generatedAt: new Date().toISOString(),
  };
}

function classifyOther(text: string, hasVideo: boolean): ReferenceAnalysisResult["classification"]["type"] {
  const rules: Array<[RegExp, ReferenceAnalysisResult["classification"]["type"]]> = [
    [/podcast|epis[oó]dio/, "podcast"], [/entrevista|interview/, "interview"], [/gameplay|jogando/, "gameplay"], [/tutorial|como fazer|passo a passo/, "tutorial"], [/not[ií]cia|news/, "news"], [/review|an[aá]lise de produto/, "review"], [/meme/, "meme"], [/antes e depois|before.{0,4}after/, "before_after"], [/compila[cç][aã]o/, "compilation"], [/hist[oó]ria|story/, "storytelling"], [/opini[aã]o/, "opinion"], [/\b\d+ (dicas|erros|formas|motivos)\b/, "list"],
  ];
  return rules.find(([pattern]) => pattern.test(text))?.[1] ?? (hasVideo ? "talking_head" : "opinion");
}

function compositionFor(input: BrowserCaptureInput, isReact: boolean, evidenceIds: string[]): ReferenceAnalysisResult["composition"] {
  const width = input.video?.width || input.screenshot?.width || input.region?.width || input.element?.rect.width || 9;
  const height = input.video?.height || input.screenshot?.height || input.region?.height || input.element?.rect.height || 16;
  const ratio = width / Math.max(1, height);
  const aspectRatio = ratio < 0.8 ? "9:16" : ratio > 1.3 ? "16:9" : "1:1";
  const zone = (id: string, role: LayoutZone["role"], position: LayoutZone["position"], heightRatio: number, yRatio: number): LayoutZone => ({ id, role, position, heightRatio, xRatio: 0, yRatio, widthRatio: 1, evidenceIds });
  const zones = isReact
    ? [zone("creator_camera", "creator_camera", "top", 0.34, 0), zone("hook", "hook", "middle", 0.12, 0.34), zone("source_video", "source_video", "bottom", 0.54, 0.46), zone("captions", "captions", "overlay", 0.16, 0.78)]
    : [zone("content", "content", "top", 1, 0), zone("captions", "captions", "overlay", 0.16, 0.78)];
  return { aspectRatio, zones, summary: isReact ? "Composição vertical de react: criador no topo, hook intermediário, fonte na base e legenda em safe area." : "Composição de conteúdo único com legenda sobreposta em área segura." };
}

function inferCaptionPosition(input: BrowserCaptureInput): "top" | "center" | "bottom" {
  const rect = input.element?.rect;
  if (!rect) return "bottom";
  const center = (rect.y + rect.height / 2) / rect.viewportHeight;
  return center < 0.34 ? "top" : center < 0.67 ? "center" : "bottom";
}

function hookStrength(text: string, timed: boolean): number {
  let score = timed ? 68 : 48;
  if (/\?|!|como|por que|ningu[eé]m|erro|segredo|pare|olha|voc[eê]/i.test(text)) score += 12;
  if (text.length >= 12 && text.length <= 110) score += 8;
  if (text.split(/\s+/).length <= 16) score += 5;
  return Math.round(clamp(score, 0, 96));
}

function estimateCutSeconds(wordsPerMinute: number | undefined, isReact: boolean): number {
  if (!wordsPerMinute) return isReact ? 2.8 : 4.2;
  return Math.round(clamp(720 / Math.max(80, wordsPerMinute), isReact ? 1.8 : 2.2, 6) * 10) / 10;
}

function patternScore(pattern: WorkspacePattern, type: string, aspectRatio: string): number {
  const blueprint = pattern.data.blueprint as { type?: string; canvas?: { aspect_ratio?: string } } | undefined;
  let score = 0.15;
  if (pattern.category.includes(type) || blueprint?.type?.includes(type)) score += 0.55;
  if (blueprint?.canvas?.aspect_ratio === aspectRatio) score += 0.25;
  return clamp(score * pattern.confidence, 0, 1);
}

function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }
