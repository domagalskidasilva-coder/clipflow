import fs from "node:fs";
import { analyzeAudioWithGemini, GoogleCapacityError, type AudioEditorialCandidate, type TimedCaptionSegment } from "@/lib/ai/gemini";
import { projectSourcePath } from "@/lib/artifacts";
import { ingestProjectUrl } from "@/lib/ingest";
import {
  extractAudioSegment,
  getProjectMediaPaths,
  optimizeSubtitleSegments,
  probeSourceMedia,
  renderClip,
  type TimedSubtitleSegment,
} from "@/lib/media";
import { getProject, updateProject } from "@/lib/store";
import type { Clip, Project, TranscriptWord } from "@/lib/types";
import { getBlueprint } from "@/lib/workspace/store";

const themes: Clip["theme"][] = ["coral", "teal", "violet", "amber", "blue"];

export async function processProject(projectId: string): Promise<void> {
  let project = requiredProject(projectId);
  if (project.pipelineMode !== "real") throw new Error("O worker recebeu um projeto demonstrativo.");
  if (project.status === "READY") return;

  const paths = getProjectMediaPaths(projectId);
  let sourcePath = projectSourcePath(projectId);
  if (project.sourceType === "url" && !fs.existsSync(sourcePath)) {
    project = requiredUpdate(projectId, { status: "QUEUED", progress: 8, currentStage: "Baixando o vídeo autorizado" });
    if (!project.sourceUrl) throw new Error("A URL do vídeo não está disponível.");
    let lastDownloadBucket = 0;
    const downloaded = await ingestProjectUrl(projectId, project.sourceUrl, {
      onProgress: (percent) => {
        const bucket = Math.min(100, Math.floor(percent / 5) * 5);
        if (bucket < 5 || bucket <= lastDownloadBucket) return;
        lastDownloadBucket = bucket;
        updateProject(projectId, {
          status: "QUEUED",
          progress: Math.min(16, 8 + Math.round(bucket * 0.08)),
          currentStage: `Baixando o vídeo autorizado · ${bucket}%`,
        });
      },
    });
    sourcePath = downloaded.path;
    project = requiredUpdate(projectId, { sourceReady: true, sourceSize: downloaded.size, sourceUrl: undefined });
  }
  if (!project.sourceReady || !fs.existsSync(sourcePath)) throw new Error("O arquivo de origem ainda não foi enviado.");

  project = requiredUpdate(projectId, { status: "TRANSCRIBING", progress: 18, currentStage: "Validando a mídia com FFprobe" });
  const probe = await probeSourceMedia(sourcePath, { maxDurationSeconds: 7_200, maxSizeBytes: 2 * 1024 * 1024 * 1024 });
  const requestedStart = project.processingStartMinutes * 60;
  const requestedEnd = project.processingEndMinutes * 60;
  if (requestedStart >= probe.durationSeconds - 1) throw new Error("O início escolhido está depois do fim real do vídeo.");
  const endSeconds = Math.min(requestedEnd, probe.durationSeconds);
  if (endSeconds <= requestedStart) throw new Error("O trecho escolhido não existe dentro do vídeo.");
  const analysisDuration = endSeconds - requestedStart;
  project = requiredUpdate(projectId, {
    actualDurationSeconds: probe.durationSeconds,
    durationMinutes: Math.round((probe.durationSeconds / 60) * 100) / 100,
    processingEndMinutes: Math.round((endSeconds / 60) * 100) / 100,
    creditsUsed: Math.max(1, Math.ceil(analysisDuration / 60)),
    progress: 27,
    currentStage: "Extraindo o áudio do trecho selecionado",
  });

  const extracted = await extractAudioSegment({
    paths,
    sourcePath,
    startSeconds: requestedStart,
    endSeconds,
    timeoutMs: 15 * 60_000,
  });

  project = requiredUpdate(projectId, { status: "ANALYZING", progress: 42, currentStage: "Gemini está transcrevendo e escolhendo momentos" });
  const analysis = await analyzeAudioWithGemini({
    audioPath: extracted.path,
    editorialDirection: project.prompt,
    maxCandidates: project.maxClips,
    clipLength: project.clipLength,
    language: project.language,
    durationSeconds: analysisDuration,
  });
  if (!analysis.candidates.length) throw new Error("O Gemini não encontrou momentos completos neste trecho.");

  const renderInputs = analysis.candidates.map((candidate, index) => toRenderInput(project, candidate, index, requestedStart));
  project = requiredUpdate(projectId, {
    status: "GENERATING",
    progress: 62,
    currentStage: `Renderizando 1 de ${renderInputs.length} clips`,
    clips: renderInputs.map((input) => input.clip),
  });

  for (let index = 0; index < renderInputs.length; index += 1) {
    requiredProject(projectId);
    const input = renderInputs[index];
    await renderClip({
      paths,
      sourcePath,
      clipId: input.clip.id,
      startSeconds: input.clip.startMs / 1_000,
      endSeconds: input.clip.endMs / 1_000,
      aspectRatio: project.aspectRatio,
      subtitles: input.subtitles,
      captionStyle: project.captionStyle,
      captionFont: project.captionFont,
      captionPosition: project.captionPosition,
      cropX: input.clip.cropX,
      preset: "fast",
      crf: 20,
      timeoutMs: 20 * 60_000,
      layout: project.activeBlueprintId ? mediaLayoutFor(project.activeBlueprintId) : undefined,
    });
    project = requiredProject(projectId);
    const completed = project.clips.map((clip) => clip.id === input.clip.id ? { ...clip, outputReady: true, renderStatus: "READY" as const, renderError: undefined } : clip);
    const progress = 62 + Math.round(((index + 1) / renderInputs.length) * 37);
    project = requiredUpdate(projectId, {
      clips: completed,
      progress,
      currentStage: index + 1 === renderInputs.length ? "Finalizando os arquivos" : `Renderizando ${index + 2} de ${renderInputs.length} clips`,
    });
  }

  requiredUpdate(projectId, {
    status: "READY",
    progress: 100,
    currentStage: `${renderInputs.length} clips reais prontos para baixar`,
    failureReason: undefined,
  });
  fs.rmSync(extracted.path, { force: true });
}

function mediaLayoutFor(blueprintId: string) {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) return undefined;
  return { type: blueprint.document.type, background: blueprint.document.canvas.background, zones: blueprint.document.zones.map((zone) => ({ id: zone.id, heightRatio: zone.height_ratio })) };
}

export { GoogleCapacityError };

function toRenderInput(project: Project, candidate: AudioEditorialCandidate, index: number, sourceOffsetSeconds: number): { clip: Clip; subtitles: TimedSubtitleSegment[] } {
  const id = `clip_${project.id}_${index + 1}`;
  const absoluteStartSeconds = sourceOffsetSeconds + candidate.startSeconds;
  const absoluteEndSeconds = sourceOffsetSeconds + candidate.endSeconds;
  const subtitles = normalizeSubtitles(candidate.captionSegments, candidate.startSeconds, candidate.endSeconds);
  return {
    clip: {
      id,
      projectId: project.id,
      title: candidate.title,
      startMs: Math.round(absoluteStartSeconds * 1_000),
      endMs: Math.round(absoluteEndSeconds * 1_000),
      score: { overall: candidate.overall, hook: candidate.hook, coherence: candidate.coherence, value: candidate.value, payoff: candidate.payoff },
      confidence: candidate.confidence,
      reason: candidate.reason,
      transcript: transcriptWords(id, candidate.captionSegments, candidate.startSeconds, candidate.endSeconds),
      captionStyle: project.captionStyle,
      captionFont: project.captionFont,
      captionPosition: project.captionPosition,
      cropX: 50,
      liked: index === 0,
      hidden: false,
      outputReady: false,
      renderStatus: "QUEUED",
      real: true,
      theme: themes[index % themes.length],
    },
    subtitles,
  };
}

function normalizeSubtitles(segments: TimedCaptionSegment[], clipStart: number, clipEnd: number): TimedSubtitleSegment[] {
  return optimizeSubtitleSegments(segments.map((segment) => ({
    startMs: Math.max(0, Math.round((segment.startSeconds - clipStart) * 1_000)),
    endMs: Math.min(Math.round((clipEnd - clipStart) * 1_000), Math.round((segment.endSeconds - clipStart) * 1_000)),
    text: segment.text,
  })).filter((segment) => segment.endMs > segment.startMs && segment.text.trim()));
}

function transcriptWords(clipId: string, segments: TimedCaptionSegment[], clipStart: number, clipEnd: number): TranscriptWord[] {
  const words: TranscriptWord[] = [];
  for (const segment of segments) {
    const parts = segment.text.trim().split(/\s+/).filter(Boolean);
    const startMs = Math.max(0, (segment.startSeconds - clipStart) * 1_000);
    const endMs = Math.min((clipEnd - clipStart) * 1_000, (segment.endSeconds - clipStart) * 1_000);
    const step = Math.max(1, (endMs - startMs) / Math.max(1, parts.length));
    const emphasizedIndex = emphasisIndex(parts);
    for (const [partIndex, text] of parts.entries()) {
      const index = words.length;
      words.push({ id: `${clipId}_word_${index}`, text, startMs: Math.round(startMs + step * partIndex), endMs: Math.round(startMs + step * (partIndex + 1)), emphasis: partIndex === emphasizedIndex });
    }
  }
  return words;
}

function emphasisIndex(words: readonly string[]): number {
  const stopWords = new Set(["a", "ao", "as", "o", "os", "de", "da", "do", "e", "em", "no", "na", "por", "para", "com", "sem", "que", "se", "um", "uma", "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "that", "is"]);
  let selected = -1;
  let length = 0;
  words.forEach((word, index) => {
    const normalized = word.toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]/gu, "");
    if (normalized.length >= 4 && !stopWords.has(normalized) && normalized.length > length) {
      selected = index;
      length = normalized.length;
    }
  });
  return selected;
}

function requiredProject(projectId: string): Project {
  const project = getProject(projectId);
  if (!project) throw new Error("O projeto foi removido durante o processamento.");
  return project;
}

function requiredUpdate(projectId: string, updates: Parameters<typeof updateProject>[1]): Project {
  const project = updateProject(projectId, updates);
  if (!project) throw new Error("O projeto foi removido durante o processamento.");
  return project;
}
