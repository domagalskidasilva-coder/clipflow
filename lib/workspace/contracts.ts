export const BRIDGE_PROTOCOL_VERSION = "1.0" as const;
export const BLUEPRINT_SCHEMA_VERSION = "clipflow.blueprint/1" as const;

export type BridgeProtocolVersion = typeof BRIDGE_PROTOCOL_VERSION;
export type CaptureType = "page" | "element" | "region" | "video";
export type CaptureAction = "save_reference" | "analyze" | "create_blueprint";
export type ReferenceStatus = "CAPTURED" | "ANALYZING" | "ANALYZED" | "FAILED" | "ARCHIVED";
export type BlueprintStatus = "DRAFT" | "APPROVED" | "APPLIED" | "ARCHIVED";

export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
}

export interface BrowserPageContext {
  url: string;
  title: string;
  description?: string;
  language?: string;
  siteName?: string;
  canonicalUrl?: string;
  capturedAt: string;
}

export interface BrowserElementContext {
  selector?: string;
  tagName: string;
  text: string;
  html?: string;
  rect: CaptureRect;
  computedStyle: Record<string, string>;
}

export interface BrowserTranscriptCue {
  startSeconds: number;
  endSeconds: number;
  text: string;
}

export interface BrowserVideoContext {
  src?: string;
  poster?: string;
  currentTime: number;
  duration?: number;
  width?: number;
  height?: number;
  paused: boolean;
  muted: boolean;
  playbackRate: number;
  rect?: CaptureRect;
  transcript: BrowserTranscriptCue[];
  transcriptSource?: "html5_text_track" | "page_dom" | "user" | "generated";
}

export interface BrowserScreenshot {
  dataUrl: string;
  width: number;
  height: number;
  rect?: CaptureRect;
  timestampSeconds?: number;
}

export interface BrowserCaptureInput {
  protocolVersion: BridgeProtocolVersion;
  requestId: string;
  projectId: string;
  captureType: CaptureType;
  desiredAction: CaptureAction;
  instruction: string;
  rightsConfirmed: boolean;
  page: BrowserPageContext;
  element?: BrowserElementContext;
  region?: CaptureRect;
  video?: BrowserVideoContext;
  screenshot?: BrowserScreenshot;
  keyframes?: BrowserScreenshot[];
  pageText: string;
  selectedText?: string;
  links: Array<{ text: string; url: string }>;
}

export interface StoredBrowserScreenshot extends BrowserScreenshot {
  dataUrl: "";
  artifactId: string;
}

export type StoredBrowserCaptureInput = Omit<BrowserCaptureInput, "screenshot" | "keyframes"> & {
  screenshot?: StoredBrowserScreenshot;
  keyframes?: StoredBrowserScreenshot[];
};

export interface EvidenceItem {
  id: string;
  kind: "capture" | "screenshot" | "transcript" | "metadata" | "pattern" | "inference";
  label: string;
  detail: string;
  sourceId?: string;
  confidence: number;
}

export interface LayoutZone {
  id: string;
  role: "creator_camera" | "hook" | "source_video" | "captions" | "content";
  position: "top" | "middle" | "bottom" | "overlay";
  heightRatio: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  evidenceIds: string[];
}

export interface ReferenceAnalysisResult {
  classification: {
    type: "react" | "podcast" | "interview" | "gameplay" | "tutorial" | "storytelling" | "opinion" | "news" | "review" | "list" | "meme" | "before_after" | "talking_head" | "compilation";
    confidence: number;
    reasons: string[];
  };
  transcript: {
    status: "captured" | "generated" | "context_only" | "unavailable";
    source: string;
    text: string;
    cues: BrowserTranscriptCue[];
  };
  keyframes: Array<{ artifactId: string; timestampSeconds?: number; label: string }>;
  composition: {
    aspectRatio: string;
    zones: LayoutZone[];
    summary: string;
  };
  hook: {
    text: string;
    durationSeconds: number;
    score: number;
    reasons: string[];
  };
  captions: {
    detected: boolean;
    position: "top" | "center" | "bottom";
    averageWords: number;
    maxLines: number;
    style: string;
  };
  rhythm: {
    estimatedCutSeconds: number;
    speechWordsPerMinute?: number;
    intensity: "low" | "medium" | "high";
    measuredFrom: string[];
  };
  patternMatches: Array<{ patternId: string; name: string; score: number }>;
  evidence: EvidenceItem[];
  confidence: number;
  limitations: string[];
  generatedAt: string;
}

export interface BlueprintZone {
  id: string;
  position: "top" | "middle" | "bottom" | "overlay";
  height_ratio: number;
  fit: "cover" | "contain";
  face_tracking?: boolean;
  smart_crop?: boolean;
  max_lines?: number;
}

export interface ReactVideoBlueprintDocument {
  schema: typeof BLUEPRINT_SCHEMA_VERSION;
  type: "react_vertical" | "video_vertical" | "caption_layout";
  version: number;
  origin: {
    analysisId: string;
    referenceId: string;
    capturedAt: string;
  };
  author: "user" | "clipflow";
  confidence: number;
  canvas: {
    aspect_ratio: "9:16" | "1:1" | "16:9";
    safe_areas: boolean;
    background: string;
  };
  zones: BlueprintZone[];
  captions: {
    position: "top" | "center" | "bottom";
    max_lines: number;
    highlight_keywords: boolean;
    style: "impact" | "clean" | "minimal";
    font: "manrope" | "montserrat" | "poppins" | "bebas";
  };
  editing: {
    hook_max_seconds: number;
    dynamic_reframes: boolean;
    cut_strategy: "semantic" | "rhythm" | "semantic_and_rhythm";
    average_cut_seconds: number;
  };
  rules: string[];
  exceptions: string[];
  compatibility: {
    pipeline: "clipflow";
    minimumVersion: string;
    requires: string[];
  };
  preview: {
    status: "pending" | "ready";
    artifactId?: string;
  };
  rollback: {
    supported: true;
    strategy: "pipeline_snapshot";
  };
}

export interface WorkspaceReference {
  id: string;
  projectId: string;
  sessionId: string;
  kind: CaptureType;
  status: ReferenceStatus;
  title: string;
  sourceUrl: string;
  platform?: string;
  instruction: string;
  trustedInstructions: false;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceAnalysis {
  id: string;
  referenceId: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  provider: string;
  result: ReferenceAnalysisResult | null;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceBlueprint {
  id: string;
  projectId: string;
  analysisId: string;
  name: string;
  type: ReactVideoBlueprintDocument["type"];
  status: BlueprintStatus;
  version: number;
  schemaVersion: typeof BLUEPRINT_SCHEMA_VERSION;
  document: ReactVideoBlueprintDocument;
  createdAt: string;
  updatedAt: string;
}
