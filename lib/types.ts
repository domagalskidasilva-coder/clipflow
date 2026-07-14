export type ProjectStatus =
  | "QUEUED"
  | "TRANSCRIBING"
  | "ANALYZING"
  | "GENERATING"
  | "READY"
  | "FAILED";

export type AspectRatio = "9:16" | "1:1" | "16:9";
export type ClipLength = "15-30" | "30-60" | "60-90";
export type CaptionStyle = "impact" | "clean" | "minimal";
export type CaptionFont = "manrope" | "montserrat" | "poppins" | "bebas";
export type CaptionPosition = "top" | "center" | "bottom";
export type SourceType = "url" | "upload" | "demo";
export type PipelineMode = "demo" | "real";

export interface ScoreBreakdown {
  overall: number;
  hook: number;
  coherence: number;
  value: number;
  payoff: number;
}

export interface TranscriptWord {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  removed?: boolean;
  emphasis?: boolean;
}

export interface Clip {
  id: string;
  projectId: string;
  title: string;
  startMs: number;
  endMs: number;
  score: ScoreBreakdown;
  confidence: "alta" | "média" | "baixa";
  reason: string;
  transcript: TranscriptWord[];
  captionStyle: CaptionStyle;
  captionFont: CaptionFont;
  captionPosition: CaptionPosition;
  cropX: number;
  liked: boolean;
  hidden: boolean;
  outputReady: boolean;
  renderStatus?: "READY" | "QUEUED" | "RENDERING" | "FAILED";
  renderError?: string;
  real: boolean;
  theme: "coral" | "teal" | "violet" | "amber" | "blue";
}

export interface Project {
  id: string;
  name: string;
  sourceName: string;
  sourceType: SourceType;
  pipelineMode: PipelineMode;
  sourceUrl?: string;
  sourceSize?: number;
  sourceReady: boolean;
  actualDurationSeconds?: number;
  durationMinutes: number;
  processingStartMinutes: number;
  processingEndMinutes: number;
  language: "pt-BR" | "en";
  aspectRatio: AspectRatio;
  clipLength: ClipLength;
  prompt: string;
  captionStyle: CaptionStyle;
  captionFont: CaptionFont;
  captionPosition: CaptionPosition;
  maxClips: number;
  rightsConfirmed: boolean;
  status: ProjectStatus;
  progress: number;
  currentStage: string;
  failureReason?: string;
  creditsUsed: number;
  createdAt: string;
  updatedAt: string;
  clips: Clip[];
  activeBlueprintId?: string;
  activePipelineVersionId?: string;
}

export interface CreateProjectInput {
  name: string;
  sourceName: string;
  sourceType: SourceType;
  sourceUrl?: string;
  sourceSize?: number;
  durationMinutes: number;
  processingStartMinutes: number;
  processingEndMinutes: number;
  language: "pt-BR" | "en";
  aspectRatio: AspectRatio;
  clipLength: ClipLength;
  prompt?: string;
  captionStyle: CaptionStyle;
  captionFont: CaptionFont;
  captionPosition: CaptionPosition;
  maxClips: number;
  rightsConfirmed: boolean;
}

export interface ProjectListResponse {
  projects: Project[];
}

export interface ProjectResponse {
  project: Project;
}
