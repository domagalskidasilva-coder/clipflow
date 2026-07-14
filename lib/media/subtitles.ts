import { open, rename, unlink } from "node:fs/promises";
import type { ProjectMediaPaths } from "@/lib/media/paths";
import { PRIVATE_FILE_MODE, getClipAssPath } from "@/lib/media/paths";

export const MEDIA_CAPTION_STYLES = ["impact", "clean", "minimal"] as const;
export const MEDIA_CAPTION_FONTS = ["manrope", "montserrat", "poppins", "bebas"] as const;
export const MEDIA_CAPTION_POSITIONS = ["top", "center", "bottom"] as const;

export type MediaCaptionStyle = (typeof MEDIA_CAPTION_STYLES)[number];
export type MediaCaptionFont = (typeof MEDIA_CAPTION_FONTS)[number];
export type MediaCaptionPosition = (typeof MEDIA_CAPTION_POSITIONS)[number];

export interface TimedSubtitleSegment {
  startMs: number;
  endMs: number;
  text: string;
  emphasizedWordIndexes?: readonly number[];
}

export interface AssDocumentOptions {
  width: number;
  height: number;
  style: MediaCaptionStyle;
  font: MediaCaptionFont;
  position: MediaCaptionPosition;
  maxDurationMs?: number;
}

const fontNames: Record<MediaCaptionFont, string> = {
  manrope: "Manrope",
  montserrat: "Montserrat",
  poppins: "Poppins",
  bebas: "Bebas Neue",
};

const positionAlignment: Record<MediaCaptionPosition, number> = {
  top: 8,
  center: 5,
  bottom: 2,
};

const MINIMUM_CUE_DURATION_MS = 830;
const MAXIMUM_CUE_DURATION_MS = 5_000;
const MAXIMUM_WORDS_PER_CUE = 5;
const MAXIMUM_CHARACTERS_PER_CUE = 42;
const EMPHASIS_STOP_WORDS = new Set([
  "a", "ao", "aos", "as", "o", "os", "de", "da", "das", "do", "dos", "e", "em", "no", "nos", "na", "nas", "por", "para", "com", "sem", "que", "se", "um", "uma", "uns", "umas", "é", "ser", "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "that", "this", "is", "are",
]);

export class SubtitleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubtitleValidationError";
  }
}

export function escapeAssText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replaceAll("\\", "\\\\")
    .replaceAll("{", "\\{")
    .replaceAll("}", "\\}")
    .replace(/\r\n|\r|\n/g, "\\N");
}

export function formatAssTime(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    throw new SubtitleValidationError("Timestamp de legenda inválido.");
  }
  const centiseconds = Math.round(milliseconds / 10);
  const hours = Math.floor(centiseconds / 360_000);
  const minutes = Math.floor((centiseconds % 360_000) / 6_000);
  const seconds = Math.floor((centiseconds % 6_000) / 100);
  const fraction = centiseconds % 100;
  return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}.${fraction.toString().padStart(2, "0")}`;
}

export function optimizeSubtitleSegments(segments: readonly TimedSubtitleSegment[]): TimedSubtitleSegment[] {
  return [...segments]
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs)
    .flatMap((segment) => optimizeSubtitleSegment(segment));
}

function optimizeSubtitleSegment(segment: TimedSubtitleSegment): TimedSubtitleSegment[] {
  const text = segment.text.trim().replace(/\s+/g, " ");
  if (!text || !Number.isFinite(segment.startMs) || !Number.isFinite(segment.endMs) || segment.endMs <= segment.startMs) return [];
  const words = text.split(" ");
  const greedyGroups: string[][] = [];
  for (const word of words) {
    const current = greedyGroups.at(-1);
    const nextLength = current ? [...current, word].join(" ").length : word.length;
    if (!current || current.length >= MAXIMUM_WORDS_PER_CUE || nextLength > MAXIMUM_CHARACTERS_PER_CUE) greedyGroups.push([word]);
    else current.push(word);
  }

  const totalDurationMs = segment.endMs - segment.startMs;
  const maximumGroupsForTiming = Math.max(1, Math.floor(totalDurationMs / MINIMUM_CUE_DURATION_MS));
  const groupCount = Math.min(greedyGroups.length, maximumGroupsForTiming);
  const groups = greedyGroups.length <= groupCount ? greedyGroups : balancedWordGroups(words, groupCount);
  const sliceDurationMs = totalDurationMs / groups.length;
  return groups.map((group, index) => {
    const startMs = Math.round(segment.startMs + sliceDurationMs * index);
    const allocatedEndMs = index === groups.length - 1 ? segment.endMs : Math.round(segment.startMs + sliceDurationMs * (index + 1));
    const endMs = Math.min(allocatedEndMs, startMs + MAXIMUM_CUE_DURATION_MS);
    return {
      startMs,
      endMs,
      text: group.join(" "),
      emphasizedWordIndexes: emphasisIndexes(group),
    };
  }).filter((cue) => cue.endMs > cue.startMs);
}

function balancedWordGroups(words: readonly string[], groupCount: number): string[][] {
  const groups: string[][] = [];
  let cursor = 0;
  for (let index = 0; index < groupCount; index += 1) {
    const remainingWords = words.length - cursor;
    const remainingGroups = groupCount - index;
    const take = Math.ceil(remainingWords / remainingGroups);
    groups.push(words.slice(cursor, cursor + take));
    cursor += take;
  }
  return groups;
}

function emphasisIndexes(words: readonly string[]): number[] | undefined {
  let selected = -1;
  let selectedLength = 0;
  words.forEach((word, index) => {
    const normalized = word.toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]/gu, "");
    if (normalized.length < 4 || EMPHASIS_STOP_WORDS.has(normalized) || normalized.length <= selectedLength) return;
    selected = index;
    selectedLength = normalized.length;
  });
  return selected >= 0 ? [selected] : undefined;
}

function validateOptions(options: AssDocumentOptions): void {
  if (!Number.isInteger(options.width) || options.width < 16 || !Number.isInteger(options.height) || options.height < 16) {
    throw new SubtitleValidationError("Dimensões ASS inválidas.");
  }
  if (!MEDIA_CAPTION_STYLES.includes(options.style)) throw new SubtitleValidationError("Estilo de legenda inválido.");
  if (!MEDIA_CAPTION_FONTS.includes(options.font)) throw new SubtitleValidationError("Fonte de legenda inválida.");
  if (!MEDIA_CAPTION_POSITIONS.includes(options.position)) throw new SubtitleValidationError("Posição de legenda inválida.");
}

export function generateAssDocument(segments: readonly TimedSubtitleSegment[], options: AssDocumentOptions): string {
  validateOptions(options);
  const maximum = options.maxDurationMs;
  const normalized = [...segments].sort((left, right) => left.startMs - right.startMs);

  for (const segment of normalized) {
    if (!Number.isFinite(segment.startMs) || !Number.isFinite(segment.endMs) || segment.startMs < 0 || segment.endMs <= segment.startMs) {
      throw new SubtitleValidationError("Segmento de legenda com faixa inválida.");
    }
    if (maximum !== undefined && segment.endMs > maximum) {
      throw new SubtitleValidationError("Segmento de legenda fora da duração do clip.");
    }
    if (!segment.text.trim()) throw new SubtitleValidationError("Segmento de legenda vazio.");
    const wordCount = segment.text.trim().split(/\s+/).length;
    if (segment.emphasizedWordIndexes?.some((index) => !Number.isInteger(index) || index < 0 || index >= wordCount)) {
      throw new SubtitleValidationError("Destaque de legenda inválido.");
    }
  }

  const scale = Math.min(options.width, options.height) / 1_080;
  const styleSettings = {
    impact: { size: Math.round(78 * scale), bold: -1, borderStyle: 1, outline: Math.max(3, Math.round(6 * scale)), shadow: 0, backColor: "&H80000000", spacing: 1 },
    clean: { size: Math.round(70 * scale), bold: -1, borderStyle: 3, outline: Math.max(7, Math.round(11 * scale)), shadow: 0, backColor: "&H70000000", spacing: 0 },
    minimal: { size: Math.round(62 * scale), bold: -1, borderStyle: 1, outline: Math.max(2, Math.round(3 * scale)), shadow: 0, backColor: "&H80000000", spacing: 0 },
  }[options.style];
  const marginVertical = options.position === "center" ? 0 : Math.round(options.height * (options.position === "bottom" ? 0.145 : 0.11));
  const marginHorizontal = Math.max(64, Math.round(options.width * 0.1));
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${options.width}`,
    `PlayResY: ${options.height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    `Style: ClipFlow,${fontNames[options.font]},${styleSettings.size},&H00FFFFFF,&H003CFFB7,&H00101010,${styleSettings.backColor},${styleSettings.bold},0,0,0,100,100,${styleSettings.spacing},0,${styleSettings.borderStyle},${styleSettings.outline},${styleSettings.shadow},${positionAlignment[options.position]},${marginHorizontal},${marginHorizontal},${marginVertical},1`,
    "",
    "[Events]",
    "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text",
  ];
  const events = normalized.map((segment) => {
    const text = styledCaptionText(segment, options.style === "impact");
    return `Dialogue: 0,${formatAssTime(segment.startMs)},${formatAssTime(segment.endMs)},ClipFlow,,0,0,0,,${text}`;
  });
  return [...header, ...events, ""].join("\n");
}

function styledCaptionText(segment: TimedSubtitleSegment, uppercase: boolean): string {
  const words = segment.text.trim().replace(/\s+/g, " ").split(" ");
  const lineBreakIndex = captionLineBreakIndex(words);
  const emphasized = new Set(segment.emphasizedWordIndexes ?? []);
  return words.map((rawWord, index) => {
    const separator = index === 0 ? "" : index === lineBreakIndex ? "\\N" : " ";
    const word = escapeAssText(uppercase ? rawWord.toLocaleUpperCase("pt-BR") : rawWord);
    return `${separator}${emphasized.has(index) ? `{\\c&H003CFFB7&}${word}{\\rClipFlow}` : word}`;
  }).join("");
}

function captionLineBreakIndex(words: readonly string[]): number {
  const totalLength = words.join(" ").length;
  if (words.length < 3 || totalLength <= 28) return -1;
  let bestIndex = -1;
  let bestDifference = Number.POSITIVE_INFINITY;
  for (let index = 1; index < words.length; index += 1) {
    const left = words.slice(0, index).join(" ").length;
    const right = words.slice(index).join(" ").length;
    const difference = Math.abs(left - right);
    if (difference < bestDifference) {
      bestDifference = difference;
      bestIndex = index;
    }
  }
  return bestIndex;
}

export async function writeAssFile(
  paths: ProjectMediaPaths,
  clipId: string,
  segments: readonly TimedSubtitleSegment[],
  options: AssDocumentOptions,
): Promise<string> {
  const target = getClipAssPath(paths, clipId);
  const temporary = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const document = generateAssDocument(segments, options);
  try {
    const handle = await open(temporary, "wx", PRIVATE_FILE_MODE);
    try {
      await handle.writeFile(document, "utf8");
    } finally {
      await handle.close();
    }
    await rename(temporary, target);
    return target;
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}
