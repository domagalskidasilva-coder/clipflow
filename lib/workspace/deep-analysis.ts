import crypto from "node:crypto";
import { removeProjectMedia } from "@/lib/artifacts";
import { analyzeAudioWithGemini, GoogleCapacityError, GoogleConfigurationError } from "@/lib/ai/gemini";
import { ingestProjectUrl } from "@/lib/ingest";
import { distributedKeyFrameTimestamps, extractAudioSegment, extractKeyFrames, getProjectMediaPaths, probeSourceMedia } from "@/lib/media";
import type { BrowserTranscriptCue, StoredBrowserCaptureInput, StoredBrowserScreenshot } from "@/lib/workspace/contracts";
import { analyzeCapture } from "@/lib/workspace/analysis";
import { generateBlueprint } from "@/lib/workspace/blueprints";
import { storeFileArtifact } from "@/lib/workspace/files";
import {
  audit,
  completeAnalysis,
  createAnalysis,
  createTask,
  ensureWorkspaceSession,
  failAnalysis,
  findTask,
  getCaptureForReference,
  getLatestAnalysisForReference,
  getBlueprintForAnalysis,
  getReference,
  listPatterns,
  registerArtifact,
  setAnalysisRunning,
  updateTask,
  type WorkspaceArtifact,
} from "@/lib/workspace/store";

export async function deeplyAnalyzeReference(referenceId: string, signal?: AbortSignal) {
  const reference = getReference(referenceId);
  const capture = getCaptureForReference(referenceId);
  if (!reference || !capture) throw new Error("Referência ou captura não encontrada.");
  if (reference.metadata.rightsConfirmed !== true) throw new Error("A análise profunda exige confirmação de direitos sobre a mídia.");
  const session = ensureWorkspaceSession(reference.projectId);
  const task = findTask("DEEP_REFERENCE_ANALYSIS", referenceId) ?? createTask(reference.projectId, session.id, "DEEP_REFERENCE_ANALYSIS", referenceId);
  const analysis = getLatestAnalysisForReference(referenceId) ?? createAnalysis(referenceId, "gemini-audio+ffmpeg-v1");
  const previousResult = analysis.result;
  setAnalysisRunning(analysis.id, "gemini-audio+ffmpeg-v1");
  updateTask(task.id, { status: "RUNNING", progress: 8, stage: "Obtendo mídia autorizada" });
  try {
    const paths = getProjectMediaPaths(reference.id);
    const mediaUrl = capture.payload.video?.src ?? reference.sourceUrl;
    const downloaded = await ingestProjectUrl(reference.id, mediaUrl);
    updateTask(task.id, { progress: 25, stage: "Validando mídia e planejando amostragem" });
    const probe = await probeSourceMedia(downloaded.path, { maxDurationSeconds: 7_200, maxSizeBytes: 2 * 1024 * 1024 * 1024 }, { signal });
    const extractedFrames = await extractKeyFrames({ paths, sourcePath: downloaded.path, timestamps: distributedKeyFrameTimestamps(probe.durationSeconds, 5), signal });
    const storedFrames: StoredBrowserScreenshot[] = [];
    for (const [index, frame] of extractedFrames.entries()) {
      const artifactId = `artifact_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
      const stored = storeFileArtifact(reference.projectId, artifactId, frame.path, "image/jpeg", ".jpg");
      const artifact: WorkspaceArtifact = registerArtifact({ id: artifactId, projectId: reference.projectId, kind: "reference_keyframe", name: `${reference.title.slice(0, 70)} — keyframe ${index + 1}`, mimeType: stored.mimeType, relativePath: stored.relativePath, checksum: stored.checksum, sizeBytes: stored.sizeBytes, metadata: { referenceId, timestampSeconds: frame.timestampSeconds, source: "ffmpeg" }, createdAt: new Date().toISOString() });
      storedFrames.push({ dataUrl: "", artifactId: artifact.id, width: frame.widthLimit, height: frame.widthLimit, timestampSeconds: frame.timestampSeconds });
    }
    updateTask(task.id, { progress: 52, stage: "Extraindo e transcrevendo áudio" });
    let generatedCues: BrowserTranscriptCue[] = [];
    let transcriptLimitation: string | undefined;
    if (!(capture.payload.video?.transcript.length)) {
      try {
        if (!probe.audioStreams.length) throw new Error("A referência não possui faixa de áudio.");
        const analysisEnd = Math.min(probe.durationSeconds, 180);
        const audio = await extractAudioSegment({ paths, sourcePath: downloaded.path, startSeconds: 0, endSeconds: analysisEnd, signal, timeoutMs: 10 * 60_000 });
        const audioResult = await analyzeAudioWithGemini({ audioPath: audio.path, editorialDirection: "Transcreva fielmente o começo, identifique o hook e preserve timestamps. Não invente falas.", maxCandidates: 3, clipLength: "15-30", language: "pt-BR", durationSeconds: analysisEnd });
        generatedCues = dedupeCues(audioResult.candidates.flatMap((candidate) => candidate.captionSegments.map((segment) => ({ startSeconds: segment.startSeconds, endSeconds: segment.endSeconds, text: segment.text }))));
      } catch (error) {
        if (error instanceof GoogleConfigurationError) transcriptLimitation = "A mídia foi amostrada, mas não há credencial Gemini configurada para gerar a transcrição.";
        else throw error;
      }
    }
    updateTask(task.id, { progress: 82, stage: "Consolidando evidências multimodais" });
    const enriched: StoredBrowserCaptureInput = {
      ...capture.payload,
      video: capture.payload.video ? {
        ...capture.payload.video,
        duration: probe.durationSeconds,
        transcript: capture.payload.video.transcript.length ? capture.payload.video.transcript : generatedCues,
        transcriptSource: capture.payload.video.transcript.length ? capture.payload.video.transcriptSource : generatedCues.length ? "generated" : undefined,
      } : {
        currentTime: 0,
        duration: probe.durationSeconds,
        width: probe.videoStreams[0]?.width,
        height: probe.videoStreams[0]?.height,
        paused: true,
        muted: false,
        playbackRate: 1,
        transcript: generatedCues,
        transcriptSource: generatedCues.length ? "generated" : undefined,
      },
      keyframes: [...(capture.payload.keyframes ?? []), ...storedFrames].slice(-8),
    };
    const result = analyzeCapture(enriched, capture.id, listPatterns(reference.projectId));
    if (generatedCues.length) {
      result.transcript.status = "generated";
      result.transcript.source = "gemini_audio";
      result.evidence.push({ id: `evidence_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`, kind: "transcript", label: "Transcrição gerada", detail: `${generatedCues.length} segmentos gerados a partir do áudio autorizado.`, sourceId: referenceId, confidence: 0.86 });
    }
    if (transcriptLimitation) result.limitations.push(transcriptLimitation);
    result.limitations = result.limitations.filter((item) => !/único instante/i.test(item));
    const completed = completeAnalysis(analysis.id, result);
    if (getBlueprintForAnalysis(completed.id)) generateBlueprint(completed.id, { refreshDraft: true });
    updateTask(task.id, { status: "COMPLETED", progress: 100, stage: "Análise profunda concluída", targetId: completed.id });
    audit({ projectId: reference.projectId, sessionId: reference.sessionId, action: "analysis.deep_completed", targetType: "analysis", targetId: completed.id, summary: "Mídia autorizada analisada com keyframes FFmpeg e transcrição de áudio quando necessária.", metadata: { referenceId, frames: storedFrames.length, generatedTranscriptSegments: generatedCues.length } });
    return completed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha na análise profunda.";
    if (previousResult) completeAnalysis(analysis.id, previousResult);
    else failAnalysis(analysis.id, message);
    if (error instanceof GoogleCapacityError) updateTask(task.id, { status: "QUEUED", progress: 52, stage: "Aguardando capacidade do Gemini", error: message });
    else updateTask(task.id, { status: signal?.aborted ? "CANCELED" : "FAILED", progress: 100, stage: signal?.aborted ? "Análise cancelada" : "Análise profunda interrompida", error: message });
    throw error;
  } finally {
    // Reference ingestion is temporary; persisted keyframes are copied to the
    // workspace artifact store before this directory is removed.
    try { removeProjectMedia(reference.id); } catch { /* cleanup must not hide the analysis result */ }
  }
}

function dedupeCues(cues: BrowserTranscriptCue[]): BrowserTranscriptCue[] {
  return cues.filter((cue) => cue.text.trim() && cue.endSeconds > cue.startSeconds).sort((left, right) => left.startSeconds - right.startSeconds).filter((cue, index, all) => !all.slice(0, index).some((previous) => Math.abs(previous.startSeconds - cue.startSeconds) < 0.05 && previous.text === cue.text)).slice(0, 2_000);
}
