import {
  BLUEPRINT_SCHEMA_VERSION,
  BRIDGE_PROTOCOL_VERSION,
  type BrowserCaptureInput,
  type BrowserScreenshot,
  type BrowserTranscriptCue,
  type CaptureRect,
  type ReactVideoBlueprintDocument,
} from "@/lib/workspace/contracts";

export class WorkspaceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceValidationError";
  }
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkspaceValidationError(`${label} inválido.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number, required = true): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if ((required && !normalized) || normalized.length > max) {
    throw new WorkspaceValidationError(`${label} deve ter ${required ? `entre 1 e ${max}` : `no máximo ${max}`} caracteres.`);
  }
  return normalized;
}

function finite(value: unknown, label: string, min: number, max: number): number {
  const normalized = Number(value);
  if (!Number.isFinite(normalized) || normalized < min || normalized > max) {
    throw new WorkspaceValidationError(`${label} inválido.`);
  }
  return normalized;
}

function safeHttpUrl(value: unknown, label: string): string {
  const normalized = text(value, label, 4_096);
  let parsed: URL;
  try { parsed = new URL(normalized); } catch { throw new WorkspaceValidationError(`${label} inválida.`); }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new WorkspaceValidationError(`${label} deve usar HTTP ou HTTPS e não pode conter credenciais.`);
  }
  return parsed.toString();
}

function rect(value: unknown, label: string): CaptureRect {
  const item = record(value, label);
  return {
    x: finite(item.x, `${label}.x`, -100_000, 100_000),
    y: finite(item.y, `${label}.y`, -100_000, 100_000),
    width: finite(item.width, `${label}.width`, 0, 100_000),
    height: finite(item.height, `${label}.height`, 0, 100_000),
    viewportWidth: finite(item.viewportWidth, `${label}.viewportWidth`, 1, 100_000),
    viewportHeight: finite(item.viewportHeight, `${label}.viewportHeight`, 1, 100_000),
    devicePixelRatio: finite(item.devicePixelRatio, `${label}.devicePixelRatio`, 0.1, 10),
  };
}

function transcript(value: unknown): BrowserTranscriptCue[] {
  if (!Array.isArray(value) || value.length > 2_000) throw new WorkspaceValidationError("Transcrição inválida.");
  return value.map((entry, index) => {
    const cue = record(entry, `Trecho ${index + 1}`);
    const startSeconds = finite(cue.startSeconds, "Início da legenda", 0, 86_400);
    const endSeconds = finite(cue.endSeconds, "Fim da legenda", 0, 86_400);
    if (endSeconds <= startSeconds) throw new WorkspaceValidationError("Intervalo de legenda inválido.");
    return { startSeconds, endSeconds, text: text(cue.text, "Texto da legenda", 1_000) };
  });
}

export function parseBrowserCapture(value: unknown): BrowserCaptureInput {
  const input = record(value, "Captura");
  if (input.protocolVersion !== BRIDGE_PROTOCOL_VERSION) throw new WorkspaceValidationError("Versão de protocolo incompatível.");
  const captureType = input.captureType;
  if (!["page", "element", "region", "video"].includes(String(captureType))) throw new WorkspaceValidationError("Tipo de captura inválido.");
  const desiredAction = input.desiredAction;
  if (!["save_reference", "analyze", "create_blueprint"].includes(String(desiredAction))) throw new WorkspaceValidationError("Ação de captura inválida.");
  const page = record(input.page, "Página");
  const capturedAt = text(page.capturedAt, "Data da captura", 64);
  if (!Number.isFinite(Date.parse(capturedAt))) throw new WorkspaceValidationError("Data da captura inválida.");

  const parsed: BrowserCaptureInput = {
    protocolVersion: BRIDGE_PROTOCOL_VERSION,
    requestId: text(input.requestId, "Request ID", 100),
    projectId: text(input.projectId, "Projeto", 100),
    captureType: captureType as BrowserCaptureInput["captureType"],
    desiredAction: desiredAction as BrowserCaptureInput["desiredAction"],
    instruction: text(input.instruction, "Instrução", 1_000, false),
    rightsConfirmed: input.rightsConfirmed === true,
    page: {
      url: safeHttpUrl(page.url, "URL da página"),
      title: text(page.title, "Título da página", 500),
      description: text(page.description, "Descrição", 4_000, false) || undefined,
      language: text(page.language, "Idioma", 30, false) || undefined,
      siteName: text(page.siteName, "Site", 200, false) || undefined,
      canonicalUrl: page.canonicalUrl ? safeHttpUrl(page.canonicalUrl, "URL canônica") : undefined,
      capturedAt: new Date(capturedAt).toISOString(),
    },
    pageText: text(input.pageText, "Texto da página", 200_000, false),
    selectedText: text(input.selectedText, "Texto selecionado", 20_000, false) || undefined,
    links: [],
  };

  if (!Array.isArray(input.links) || input.links.length > 250) throw new WorkspaceValidationError("Lista de links inválida.");
  parsed.links = input.links.flatMap((raw) => {
    try {
      const link = record(raw, "Link");
      return [{ text: text(link.text, "Texto do link", 500, false), url: safeHttpUrl(link.url, "URL do link") }];
    } catch { return []; }
  });

  if (input.element !== undefined) {
    const element = record(input.element, "Elemento");
    const computed = record(element.computedStyle ?? {}, "CSS computado");
    const allowedStyles = ["color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "lineHeight", "textAlign", "display", "position", "zIndex", "borderRadius", "padding", "margin"];
    parsed.element = {
      selector: text(element.selector, "Seletor", 1_000, false) || undefined,
      tagName: text(element.tagName, "Tag", 50).toUpperCase(),
      text: text(element.text, "Texto do elemento", 20_000, false),
      html: text(element.html, "HTML do elemento", 100_000, false) || undefined,
      rect: rect(element.rect, "Retângulo do elemento"),
      computedStyle: Object.fromEntries(allowedStyles.flatMap((key) => typeof computed[key] === "string" ? [[key, String(computed[key]).slice(0, 500)]] : [])),
    };
  }
  if (input.region !== undefined) parsed.region = rect(input.region, "Região");
  if (input.video !== undefined) {
    const video = record(input.video, "Vídeo");
    parsed.video = {
      src: video.src ? safeHttpUrl(video.src, "URL do vídeo") : undefined,
      poster: video.poster ? safeHttpUrl(video.poster, "Poster") : undefined,
      currentTime: finite(video.currentTime ?? 0, "Tempo atual", 0, 86_400),
      duration: video.duration === undefined || video.duration === null ? undefined : finite(video.duration, "Duração", 0.01, 86_400),
      width: video.width === undefined ? undefined : finite(video.width, "Largura", 0, 100_000),
      height: video.height === undefined ? undefined : finite(video.height, "Altura", 0, 100_000),
      paused: video.paused !== false,
      muted: video.muted === true,
      playbackRate: finite(video.playbackRate ?? 1, "Velocidade", 0.1, 16),
      rect: video.rect ? rect(video.rect, "Retângulo do vídeo") : undefined,
      transcript: transcript(video.transcript ?? []),
      transcriptSource: ["html5_text_track", "page_dom", "user", "generated"].includes(String(video.transcriptSource)) ? video.transcriptSource as BrowserCaptureInput["video"] extends infer T ? T extends { transcriptSource?: infer S } ? S : never : never : undefined,
    };
  }
  if (input.screenshot !== undefined) {
    parsed.screenshot = parseScreenshot(input.screenshot, "Screenshot");
  }
  if (input.keyframes !== undefined) {
    if (!Array.isArray(input.keyframes) || input.keyframes.length > 3) throw new WorkspaceValidationError("A captura aceita no máximo três frames-chave adicionais.");
    parsed.keyframes = input.keyframes.map((frame, index) => parseScreenshot(frame, `Frame-chave ${index + 1}`));
  }

  if ((parsed.captureType === "element" && !parsed.element) || (parsed.captureType === "region" && !parsed.region) || (parsed.captureType === "video" && !parsed.video)) {
    throw new WorkspaceValidationError("A captura não contém o contexto exigido pelo tipo selecionado.");
  }
  return parsed;
}

function parseScreenshot(value: unknown, label: string): BrowserScreenshot {
  const screenshot = record(value, label);
  const dataUrl = text(screenshot.dataUrl, label, 7_000_000);
  if (!/^data:image\/(?:png|jpeg);base64,[a-zA-Z0-9+/=]+$/.test(dataUrl)) throw new WorkspaceValidationError(`${label} deve ser PNG ou JPEG em base64.`);
  return {
    dataUrl,
    width: finite(screenshot.width, `Largura de ${label}`, 1, 20_000),
    height: finite(screenshot.height, `Altura de ${label}`, 1, 20_000),
    rect: screenshot.rect ? rect(screenshot.rect, `Região de ${label}`) : undefined,
    timestampSeconds: screenshot.timestampSeconds === undefined ? undefined : finite(screenshot.timestampSeconds, `Timestamp de ${label}`, 0, 86_400),
  };
}

export function parseBlueprintDocument(value: unknown): ReactVideoBlueprintDocument {
  const input = record(value, "Blueprint");
  if (input.schema !== BLUEPRINT_SCHEMA_VERSION) throw new WorkspaceValidationError("Schema de blueprint incompatível.");
  if (!["react_vertical", "video_vertical", "caption_layout"].includes(String(input.type))) throw new WorkspaceValidationError("Tipo de blueprint inválido.");
  const version = finite(input.version, "Versão", 1, 100_000);
  if (!Number.isInteger(version)) throw new WorkspaceValidationError("A versão do blueprint deve ser inteira.");
  const origin = record(input.origin, "Origem");
  const canvas = record(input.canvas, "Canvas");
  const captions = record(input.captions, "Legendas");
  const editing = record(input.editing, "Edição");
  const compatibility = record(input.compatibility, "Compatibilidade");
  const preview = record(input.preview, "Preview");
  const rollback = record(input.rollback, "Rollback");
  if (rollback.supported !== true || rollback.strategy !== "pipeline_snapshot") throw new WorkspaceValidationError("Estratégia de rollback inválida.");
  if (!Array.isArray(input.zones) || input.zones.length < 1 || input.zones.length > 12) throw new WorkspaceValidationError("O blueprint deve possuir entre 1 e 12 zonas.");
  const zones = input.zones.map((raw, index) => {
    const zone = record(raw, `Zona ${index + 1}`);
    const position = String(zone.position);
    const fit = String(zone.fit);
    if (!["top", "middle", "bottom", "overlay"].includes(position) || !["cover", "contain"].includes(fit)) throw new WorkspaceValidationError(`Zona ${index + 1} inválida.`);
    return {
      id: text(zone.id, "ID da zona", 80),
      position: position as "top" | "middle" | "bottom" | "overlay",
      height_ratio: finite(zone.height_ratio, "Altura da zona", 0.01, 1),
      fit: fit as "cover" | "contain",
      face_tracking: zone.face_tracking === undefined ? undefined : zone.face_tracking === true,
      smart_crop: zone.smart_crop === undefined ? undefined : zone.smart_crop === true,
      max_lines: zone.max_lines === undefined ? undefined : Math.round(finite(zone.max_lines, "Linhas da zona", 1, 10)),
    };
  });
  if (new Set(zones.map((zone) => zone.id)).size !== zones.length) throw new WorkspaceValidationError("IDs de zona devem ser únicos.");
  const flowHeight = zones.filter((zone) => zone.position !== "overlay").reduce((sum, zone) => sum + zone.height_ratio, 0);
  if (Math.abs(flowHeight - 1) > 0.02) throw new WorkspaceValidationError("As zonas fora de overlay devem ocupar 100% da altura.");

  const aspectRatio = String(canvas.aspect_ratio);
  const captionPosition = String(captions.position);
  const captionStyle = String(captions.style);
  const captionFont = String(captions.font);
  const cutStrategy = String(editing.cut_strategy);
  if (!["9:16", "1:1", "16:9"].includes(aspectRatio)) throw new WorkspaceValidationError("Proporção do blueprint inválida.");
  if (!["top", "center", "bottom"].includes(captionPosition) || !["impact", "clean", "minimal"].includes(captionStyle) || !["manrope", "montserrat", "poppins", "bebas"].includes(captionFont)) throw new WorkspaceValidationError("Configuração de legenda inválida.");
  if (!["semantic", "rhythm", "semantic_and_rhythm"].includes(cutStrategy)) throw new WorkspaceValidationError("Estratégia de corte inválida.");
  if (!Array.isArray(input.rules) || !Array.isArray(input.exceptions) || !Array.isArray(compatibility.requires)) throw new WorkspaceValidationError("Regras ou compatibilidade inválidas.");
  const stringList = (items: unknown[], label: string) => items.map((item) => text(item, label, 500)).slice(0, 100);

  return {
    schema: BLUEPRINT_SCHEMA_VERSION,
    type: input.type as ReactVideoBlueprintDocument["type"],
    version,
    origin: {
      analysisId: text(origin.analysisId, "Análise de origem", 100),
      referenceId: text(origin.referenceId, "Referência de origem", 100),
      capturedAt: text(origin.capturedAt, "Data de origem", 64),
    },
    author: input.author === "user" ? "user" : "clipflow",
    confidence: finite(input.confidence, "Confiança", 0, 1),
    canvas: { aspect_ratio: aspectRatio as ReactVideoBlueprintDocument["canvas"]["aspect_ratio"], safe_areas: canvas.safe_areas !== false, background: text(canvas.background, "Fundo", 100) },
    zones,
    captions: {
      position: captionPosition as ReactVideoBlueprintDocument["captions"]["position"],
      max_lines: Math.round(finite(captions.max_lines, "Máximo de linhas", 1, 5)),
      highlight_keywords: captions.highlight_keywords === true,
      style: captionStyle as ReactVideoBlueprintDocument["captions"]["style"],
      font: captionFont as ReactVideoBlueprintDocument["captions"]["font"],
    },
    editing: {
      hook_max_seconds: finite(editing.hook_max_seconds, "Duração do hook", 0.2, 10),
      dynamic_reframes: editing.dynamic_reframes === true,
      cut_strategy: cutStrategy as ReactVideoBlueprintDocument["editing"]["cut_strategy"],
      average_cut_seconds: finite(editing.average_cut_seconds, "Ritmo de corte", 0.2, 30),
    },
    rules: stringList(input.rules, "Regra"),
    exceptions: stringList(input.exceptions, "Exceção"),
    compatibility: {
      pipeline: "clipflow",
      minimumVersion: text(compatibility.minimumVersion, "Versão mínima", 30),
      requires: stringList(compatibility.requires as unknown[], "Requisito"),
    },
    preview: {
      status: preview.status === "ready" ? "ready" : "pending",
      artifactId: text(preview.artifactId, "Artefato do preview", 100, false) || undefined,
    },
    rollback: { supported: true, strategy: "pipeline_snapshot" },
  };
}
