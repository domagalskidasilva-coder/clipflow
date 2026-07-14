import { BLUEPRINT_SCHEMA_VERSION, BRIDGE_PROTOCOL_VERSION, type BrowserCaptureInput, type ReactVideoBlueprintDocument } from "@/lib/workspace/contracts";

export function captureFixture(): BrowserCaptureInput {
  return {
    protocolVersion: BRIDGE_PROTOCOL_VERSION,
    requestId: "request_test_1",
    projectId: "project_test_1",
    captureType: "video",
    desiredAction: "create_blueprint",
    instruction: "Use somente layout e ritmo.",
    rightsConfirmed: true,
    page: { url: "https://example.com/react", title: "React: por que esse hook funciona?", capturedAt: "2026-07-13T03:00:00.000Z" },
    video: { src: "https://cdn.example.com/video.mp4", currentTime: 1.2, duration: 60, width: 1080, height: 1920, paused: false, muted: false, playbackRate: 1, transcriptSource: "html5_text_track", transcript: [{ startSeconds: 0, endSeconds: 2.2, text: "Você está cometendo este erro sem perceber" }] },
    screenshot: { dataUrl: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64")}`, width: 1080, height: 1920 },
    pageText: "Criador reage a um vídeo e explica o erro.",
    links: [{ text: "fonte", url: "https://example.com/source" }],
  };
}

export function blueprintFixture(): ReactVideoBlueprintDocument {
  return {
    schema: BLUEPRINT_SCHEMA_VERSION,
    type: "react_vertical",
    version: 1,
    origin: { analysisId: "analysis_test", referenceId: "reference_test", capturedAt: "2026-07-13T03:00:00.000Z" },
    author: "clipflow",
    confidence: 0.8,
    canvas: { aspect_ratio: "9:16", safe_areas: true, background: "#101916" },
    zones: [
      { id: "creator_camera", position: "top", height_ratio: 0.34, fit: "cover", face_tracking: true },
      { id: "hook", position: "middle", height_ratio: 0.12, fit: "contain", max_lines: 2 },
      { id: "source_video", position: "bottom", height_ratio: 0.54, fit: "cover", smart_crop: true },
    ],
    captions: { position: "bottom", max_lines: 2, highlight_keywords: true, style: "clean", font: "manrope" },
    editing: { hook_max_seconds: 2, dynamic_reframes: true, cut_strategy: "semantic_and_rhythm", average_cut_seconds: 2.8 },
    rules: ["Preservar o sentido."],
    exceptions: ["Não copiar marca."],
    compatibility: { pipeline: "clipflow", minimumVersion: "0.1.0", requires: ["captions"] },
    preview: { status: "pending" },
    rollback: { supported: true, strategy: "pipeline_snapshot" },
  };
}
