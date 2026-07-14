import { isIP } from "node:net";
import type {
  AspectRatio,
  CaptionFont,
  CaptionPosition,
  CaptionStyle,
  ClipLength,
  CreateProjectInput,
  SourceType,
} from "@/lib/types";

const aspectRatios: AspectRatio[] = ["9:16", "1:1", "16:9"];
const clipLengths: ClipLength[] = ["15-30", "30-60", "60-90"];
const captionStyles: CaptionStyle[] = ["impact", "clean", "minimal"];
const captionFonts: CaptionFont[] = ["manrope", "montserrat", "poppins", "bebas"];
const captionPositions: CaptionPosition[] = ["top", "center", "bottom"];

function isNonPublicIpv4(address: string): boolean {
  const [first, second, third] = address.split(".").map(Number);

  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 0 && (third === 0 || third === 2)) ||
    (first === 192 && second === 168) ||
    (first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function expandIpv6(address: string): number[] | undefined {
  let normalized = address.toLowerCase();
  const ipv4Suffix = normalized.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/)?.[1];

  if (ipv4Suffix) {
    if (isIP(ipv4Suffix) !== 4) return undefined;
    const octets = ipv4Suffix.split(".").map(Number);
    const replacement = `${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
    normalized = `${normalized.slice(0, -ipv4Suffix.length)}${replacement}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return undefined;

  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return undefined;

  const parts = [
    ...left,
    ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => "0"),
    ...right,
  ].map((part) => Number.parseInt(part, 16));

  if (parts.length !== 8 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 0xffff)) {
    return undefined;
  }
  return parts;
}

function isNonPublicIpv6(address: string): boolean {
  const parts = expandIpv6(address);
  if (!parts) return true;

  const isUnspecified = parts.every((part) => part === 0);
  const isLoopback = parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1;
  const isUniqueLocal = (parts[0] & 0xfe00) === 0xfc00;
  const isLinkLocal = (parts[0] & 0xffc0) === 0xfe80;
  const isMulticast = (parts[0] & 0xff00) === 0xff00;
  const isDocumentation = parts[0] === 0x2001 && parts[1] === 0x0db8;
  const isIpv4Mapped = parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff;

  if (isIpv4Mapped) {
    const mapped = `${parts[6] >> 8}.${parts[6] & 0xff}.${parts[7] >> 8}.${parts[7] & 0xff}`;
    return isNonPublicIpv4(mapped);
  }

  return isUnspecified || isLoopback || isUniqueLocal || isLinkLocal || isMulticast || isDocumentation;
}

function isPrivateOrInternalHostname(value: string): boolean {
  const hostname = value.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  const ipVersion = isIP(hostname);

  if (ipVersion === 4) return isNonPublicIpv4(hostname);
  if (ipVersion === 6) return isNonPublicIpv6(hostname);

  if (!hostname.includes(".")) return true;
  return [
    ".localhost",
    ".local",
    ".localdomain",
    ".internal",
    ".intranet",
    ".lan",
    ".home",
    ".home.arpa",
    ".private",
    ".corp",
    ".svc",
    ".test",
    ".invalid",
  ].some((suffix) => hostname.endsWith(suffix));
}

function parseSourceUrl(value: unknown): string {
  const sourceUrl = String(value ?? "").trim();
  if (!sourceUrl) throw new ValidationError("Informe a URL do vídeo.");

  let parsed: URL;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    throw new ValidationError("Informe uma URL válida.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ValidationError("A URL deve usar HTTP ou HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError("A URL não pode conter credenciais.");
  }
  if (isPrivateOrInternalHostname(parsed.hostname)) {
    throw new ValidationError("A URL não pode apontar para localhost ou uma rede privada/interna.");
  }

  // O downloader ainda deve resolver e revalidar todos os IPs para impedir DNS rebinding.
  return parsed.toString();
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function parseCreateProject(value: unknown): CreateProjectInput {
  if (!value || typeof value !== "object") {
    throw new ValidationError("Dados do projeto ausentes.");
  }

  const input = value as Record<string, unknown>;
  const name = String(input.name ?? "").trim();
  const sourceName = String(input.sourceName ?? "").trim();
  const durationMinutes = Number(input.durationMinutes);
  const processingStartMinutes = Number(input.processingStartMinutes);
  const processingEndMinutes = Number(input.processingEndMinutes);
  const sourceType = input.sourceType as SourceType;
  const language = input.language;
  const aspectRatio = input.aspectRatio;
  const clipLength = input.clipLength;
  const captionStyle = input.captionStyle;
  const captionFont = input.captionFont;
  const captionPosition = input.captionPosition;
  const maxClips = Number(input.maxClips);
  const rightsConfirmed = input.rightsConfirmed === true;

  if (name.length < 3 || name.length > 80) {
    throw new ValidationError("O nome deve ter entre 3 e 80 caracteres.");
  }
  if (!sourceName) throw new ValidationError("Selecione um vídeo.");
  if (sourceType !== "url" && sourceType !== "upload" && sourceType !== "demo") {
    throw new ValidationError("Tipo de fonte inválido.");
  }
  const sourceUrl = sourceType === "url" ? parseSourceUrl(input.sourceUrl) : undefined;
  if ((sourceType === "url" || sourceType === "upload") && !rightsConfirmed) {
    throw new ValidationError("Confirme que você possui os direitos necessários sobre o vídeo.");
  }
  if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 120) {
    throw new ValidationError("O MVP aceita vídeos entre 1 e 120 minutos.");
  }
  if (!Number.isFinite(processingStartMinutes) || processingStartMinutes < 0) {
    throw new ValidationError("O início do processamento deve ser maior ou igual a zero.");
  }
  if (!Number.isFinite(processingEndMinutes) || processingEndMinutes <= processingStartMinutes) {
    throw new ValidationError("O fim do processamento deve ser maior que o início.");
  }
  if (processingEndMinutes > durationMinutes) {
    throw new ValidationError("A faixa de processamento não pode ultrapassar a duração do vídeo.");
  }
  if (processingEndMinutes - processingStartMinutes > 120) {
    throw new ValidationError("A faixa de processamento não pode exceder 120 minutos.");
  }
  if (language !== "pt-BR" && language !== "en") {
    throw new ValidationError("Idioma inválido.");
  }
  if (!aspectRatios.includes(aspectRatio as AspectRatio)) throw new ValidationError("Formato de saída inválido.");
  if (!clipLengths.includes(clipLength as ClipLength)) {
    throw new ValidationError("Duração de clip inválida.");
  }
  if (!captionStyles.includes(captionStyle as CaptionStyle)) {
    throw new ValidationError("Estilo de legenda inválido.");
  }
  if (!captionFonts.includes(captionFont as CaptionFont)) {
    throw new ValidationError("Fonte da legenda inválida.");
  }
  if (!captionPositions.includes(captionPosition as CaptionPosition)) {
    throw new ValidationError("Posição da legenda inválida.");
  }
  if (!Number.isInteger(maxClips) || maxClips < 1 || maxClips > 10) {
    throw new ValidationError("A quantidade máxima de clips deve ser um inteiro entre 1 e 10.");
  }

  return {
    name,
    sourceName,
    sourceType,
    sourceUrl,
    sourceSize: typeof input.sourceSize === "number" ? input.sourceSize : undefined,
    durationMinutes,
    processingStartMinutes,
    processingEndMinutes,
    language,
    aspectRatio: aspectRatio as AspectRatio,
    clipLength: clipLength as ClipLength,
    prompt: String(input.prompt ?? "").trim().slice(0, 300),
    captionStyle: captionStyle as CaptionStyle,
    captionFont: captionFont as CaptionFont,
    captionPosition: captionPosition as CaptionPosition,
    maxClips,
    rightsConfirmed,
  };
}
