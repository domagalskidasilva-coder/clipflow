import "server-only";
import { createPartFromUri, createUserContent, FileState, GoogleGenAI, type File as GeminiFile } from "@google/genai";
import crypto from "node:crypto";
import path from "node:path";
import {
  GoogleApiKeyPool,
  GoogleCapacityError,
  GoogleConfigurationError,
  googleKeysFromEnvironment,
  type GoogleKeyPoolStatus,
} from "@/lib/ai/google-key-pool";
import { readGoogleApiKeys } from "@/lib/ai/local-secret-vault";
import type { ClipLength } from "@/lib/types";

export interface EditorialCandidate {
  title: string;
  reason: string;
  hook: number;
  coherence: number;
  value: number;
  payoff: number;
  overall: number;
  confidence: "alta" | "média" | "baixa";
  quote: string;
}

export interface GeminiEditorialResult {
  model: string;
  candidates: EditorialCandidate[];
}

interface GeminiEditorialInput {
  transcript: string;
  editorialDirection?: string;
  maxCandidates?: number;
}

export interface TimedCaptionSegment {
  startSeconds: number;
  endSeconds: number;
  text: string;
}

export interface AudioEditorialCandidate extends EditorialCandidate {
  startSeconds: number;
  endSeconds: number;
  transcript: string;
  captionSegments: TimedCaptionSegment[];
}

export interface GeminiAudioResult {
  model: string;
  candidates: AudioEditorialCandidate[];
}

export interface GeminiAudioInput {
  audioPath: string;
  editorialDirection?: string;
  maxCandidates?: number;
  clipLength: ClipLength;
  language: "pt-BR" | "en";
  durationSeconds: number;
}

export interface GeminiAudioParseOptions {
  maxCandidates?: number;
  clipLength: ClipLength;
  durationSeconds: number;
}

interface NormalizedGeminiAudioInput extends Required<GeminiAudioInput> {
  mimeType: string;
}

const AUDIO_MIME_TYPES: Readonly<Record<string, string>> = {
  ".aac": "audio/aac",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
};

const CLIP_LENGTH_LIMITS: Readonly<Record<ClipLength, { min: number; max: number }>> = {
  "15-30": { min: 15, max: 30 },
  "30-60": { min: 30, max: 60 },
  "60-90": { min: 60, max: 90 },
};

const poolGlobal = globalThis as typeof globalThis & {
  __clipflowGooglePool?: GoogleApiKeyPool;
  __clipflowGooglePoolSignature?: string;
  __clipflowAudioSchemaSupported?: boolean;
};

function configuredPool(): GoogleApiKeyPool {
  const keys = [...new Set([...googleKeysFromEnvironment(), ...readGoogleApiKeys()])];
  if (!keys.length) {
    throw new GoogleConfigurationError("Configure GOOGLE_API_KEYS ou GOOGLE_API_KEY no servidor.");
  }
  const signature = crypto.createHash("sha256").update(keys.join("\u0000")).digest("hex");
  if (!poolGlobal.__clipflowGooglePool || poolGlobal.__clipflowGooglePoolSignature !== signature) {
    poolGlobal.__clipflowGooglePool = new GoogleApiKeyPool(keys, {
      quotaCooldownMs: positiveInteger(process.env.GOOGLE_API_QUOTA_COOLDOWN_MS, 60_000),
      transientCooldownMs: positiveInteger(process.env.GOOGLE_API_TRANSIENT_COOLDOWN_MS, 2_000),
    });
    poolGlobal.__clipflowGooglePoolSignature = signature;
  }
  return poolGlobal.__clipflowGooglePool;
}

export function googlePoolStatus(): GoogleKeyPoolStatus & { configured: boolean; model: string } {
  const model = process.env.GOOGLE_GEMINI_MODEL || "gemini-3.5-flash";
  try {
    return { configured: true, model, ...configuredPool().status() };
  } catch (error) {
    if (error instanceof GoogleConfigurationError) {
      return { configured: false, model, total: 0, available: 0, coolingDown: 0, disabled: 0, nextRetryAt: null };
    }
    throw error;
  }
}

export async function analyzeTranscriptWithGemini(input: GeminiEditorialInput): Promise<GeminiEditorialResult> {
  const transcript = input.transcript.trim();
  if (transcript.length < 80 || transcript.length > 60_000) {
    throw new RangeError("A transcrição deve ter entre 80 e 60.000 caracteres.");
  }
  const maxCandidates = Math.max(1, Math.min(10, Math.floor(input.maxCandidates ?? 5)));
  const model = process.env.GOOGLE_GEMINI_MODEL || "gemini-3.5-flash";
  const pool = configuredPool();

  const rawText = await pool.execute(async (apiKey) => {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: [
        `Direção editorial: ${input.editorialDirection?.trim() || "ideias úteis, completas e independentes"}`,
        `Quantidade máxima: ${maxCandidates}`,
        "Transcrição:",
        transcript,
      ].join("\n\n"),
      config: {
        systemInstruction: "Você é um editor brasileiro de vídeos curtos. Selecione apenas ideias que funcionam sem contexto externo. Não prometa viralidade. Responda estritamente no JSON solicitado.",
        temperature: 0.2,
        maxOutputTokens: 4_096,
        responseMimeType: "application/json",
        responseJsonSchema: editorialResponseSchema(maxCandidates),
        httpOptions: { timeout: 60_000, retryOptions: { attempts: 1 } },
      },
    });
    if (!response.text) throw new Error("O Gemini retornou uma resposta vazia.");
    return response.text;
  });

  return { model, candidates: parseEditorialCandidates(rawText, maxCandidates) };
}

export async function analyzeAudioWithGemini(input: GeminiAudioInput): Promise<GeminiAudioResult> {
  const normalized = normalizeAudioInput(input);
  const model = process.env.GOOGLE_GEMINI_MODEL || "gemini-3.5-flash";
  const pool = configuredPool();
  const pollIntervalMs = boundedPositiveInteger(process.env.GOOGLE_FILE_POLL_INTERVAL_MS, 5_000, 1, 60_000);
  const processingTimeoutMs = boundedPositiveInteger(process.env.GOOGLE_FILE_PROCESSING_TIMEOUT_MS, 300_000, 1_000, 1_800_000);

  const rawText = await pool.execute(async (apiKey) => {
    const ai = new GoogleGenAI({ apiKey });
    let uploadedFileName: string | undefined;

    try {
      const uploadedFile = await ai.files.upload({
        file: normalized.audioPath,
        config: { mimeType: normalized.mimeType },
      });
      uploadedFileName = uploadedFile.name;
      if (!uploadedFileName) throw new Error("O Gemini não retornou o identificador do áudio enviado.");

      const activeFile = await waitForActiveFile(ai, uploadedFileName, pollIntervalMs, processingTimeoutMs);
      if (!activeFile.uri || !activeFile.mimeType) {
        throw new Error("O Gemini não retornou uma referência válida para o áudio.");
      }

      const contents = createUserContent([
        createPartFromUri(activeFile.uri, activeFile.mimeType),
        audioEditorialPrompt(normalized),
      ]);
      const baseConfig = {
        systemInstruction: "Você é um editor brasileiro de vídeos curtos. Analise somente o áudio fornecido, preserve o sentido original, não invente falas e não prometa viralidade. Use segundos absolutos desde o início do áudio e responda estritamente no JSON solicitado.",
        temperature: 0.15,
        maxOutputTokens: 16_384,
        responseMimeType: "application/json",
        httpOptions: { timeout: 600_000, retryOptions: { attempts: 1 } },
      } as const;
      let response;
      if (process.env.GOOGLE_AUDIO_STRUCTURED_SCHEMA !== "1" || poolGlobal.__clipflowAudioSchemaSupported === false) {
        response = await ai.models.generateContent({ model, contents, config: baseConfig });
      } else {
        try {
          response = await ai.models.generateContent({
            model,
            contents,
            config: { ...baseConfig, responseJsonSchema: audioResponseSchema(normalized.maxCandidates, normalized.durationSeconds) },
          });
          poolGlobal.__clipflowAudioSchemaSupported = true;
        } catch (error) {
          if (!isInvalidArgument(error)) throw error;
          poolGlobal.__clipflowAudioSchemaSupported = false;
          response = await ai.models.generateContent({ model, contents, config: baseConfig });
        }
      }
      if (!response.text) throw new Error("O Gemini retornou uma resposta vazia para o áudio.");
      return response.text;
    } finally {
      if (uploadedFileName) {
        try {
          await ai.files.delete({ name: uploadedFileName });
        } catch {
          // Files API also expires uploaded files automatically; deletion was still attempted.
        }
      }
    }
  });

  return {
    model,
    candidates: parseGeminiAudioCandidates(rawText, {
      maxCandidates: normalized.maxCandidates,
      clipLength: normalized.clipLength,
      durationSeconds: normalized.durationSeconds,
    }),
  };
}

export async function testGeminiConnection(): Promise<{ model: string; response: string; pool: GoogleKeyPoolStatus }> {
  const model = process.env.GOOGLE_GEMINI_MODEL || "gemini-3.5-flash";
  const pool = configuredPool();
  const response = await pool.execute(async (apiKey) => {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model,
      contents: "Responda somente com a palavra OK.",
      config: {
        temperature: 0,
        maxOutputTokens: 8,
        httpOptions: { timeout: 30_000, retryOptions: { attempts: 1 } },
      },
    });
    return result.text?.trim() || "OK";
  });
  return { model, response, pool: pool.status() };
}

function normalizeAudioInput(input: GeminiAudioInput): NormalizedGeminiAudioInput {
  if (!input || typeof input !== "object") throw new TypeError("Os dados do áudio são obrigatórios.");

  const audioPath = typeof input.audioPath === "string" ? input.audioPath.trim() : "";
  if (!audioPath || audioPath.length > 4_096) throw new RangeError("O caminho do áudio é inválido.");
  const extension = path.extname(audioPath).toLowerCase();
  const mimeType = AUDIO_MIME_TYPES[extension];
  if (!mimeType) throw new RangeError("Formato de áudio não suportado. Use AAC, AIFF, FLAC, M4A, MP3, OGG ou WAV.");

  if (!(input.clipLength in CLIP_LENGTH_LIMITS)) throw new RangeError("A duração de corte solicitada é inválida.");
  if (input.language !== "pt-BR" && input.language !== "en") throw new RangeError("O idioma solicitado é inválido.");
  const durationSeconds = normalizedSourceDuration(input.durationSeconds);
  const maxCandidates = normalizedMaxCandidates(input.maxCandidates);
  const editorialDirection = input.editorialDirection?.trim() || "ideias úteis, completas e independentes";
  if (editorialDirection.length > 500) throw new RangeError("A direção editorial deve ter no máximo 500 caracteres.");

  return {
    audioPath,
    mimeType,
    clipLength: input.clipLength,
    language: input.language,
    durationSeconds,
    maxCandidates,
    editorialDirection,
  };
}

async function waitForActiveFile(
  ai: GoogleGenAI,
  name: string,
  pollIntervalMs: number,
  processingTimeoutMs: number,
): Promise<GeminiFile> {
  const deadline = Date.now() + processingTimeoutMs;
  let file = await ai.files.get({ name });

  while (file.state !== FileState.ACTIVE) {
    if (file.state === FileState.FAILED) {
      throw new Error(`O Gemini não conseguiu processar o áudio${file.error?.message ? `: ${file.error.message}` : "."}`);
    }
    if (file.state !== undefined && file.state !== FileState.STATE_UNSPECIFIED && file.state !== FileState.PROCESSING) {
      throw new Error("O Gemini retornou um estado inesperado ao processar o áudio.");
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new Error("O Gemini excedeu o tempo limite para processar o áudio.");
    await sleep(Math.min(pollIntervalMs, remainingMs));
    file = await ai.files.get({ name });
  }

  return file;
}

function audioEditorialPrompt(input: NormalizedGeminiAudioInput): string {
  const limits = CLIP_LENGTH_LIMITS[input.clipLength];
  const outputLanguage = input.language === "pt-BR" ? "português do Brasil" : "inglês";
  return [
    `Analise o áudio completo, cuja duração informada é ${input.durationSeconds} segundos.`,
    `Selecione de 1 a ${input.maxCandidates} trechos independentes, cada um entre ${limits.min} e ${limits.max} segundos quando houver conteúdo suficiente.`,
    `Direção editorial: ${input.editorialDirection}`,
    `Idioma do conteúdo e dos textos de saída: ${outputLanguage}.`,
    "Comece diretamente pela fala que entrega tensão, surpresa, problema ou benefício: a proposta precisa ficar clara nos primeiros 3 segundos e o hook deve se sustentar nos primeiros 6 segundos.",
    "Elimine saudações, apresentações, hesitações, repetições e contexto que não seja necessário para compreender a ideia; termine somente depois da conclusão ou payoff, sem cortar palavras.",
    "Escolha intervalos distintos, com no máximo 20% de sobreposição entre candidatos, e prefira a menor duração que preserve uma ideia completa.",
    "startSeconds, endSeconds e todos os captionSegments devem usar segundos absolutos desde o início do arquivo.",
    "quote deve ser uma fala literal curta; transcript deve conter somente o que é realmente dito no intervalo selecionado.",
    "captionSegments deve cobrir toda a fala do corte, sem sobreposição, em blocos naturais de 2 a 6 palavras; use pontuação correta, evite mais de 42 caracteres por bloco e mantenha cada bloco visível por pelo menos 0,83 segundo quando o ritmo da fala permitir.",
    "Não crie candidatos sem uma ideia completa e não invente palavras ausentes do áudio.",
    "Retorne um objeto JSON com a chave candidates. Cada candidato deve conter exatamente: title, reason, startSeconds, endSeconds, quote, transcript, hook, coherence, value, payoff, overall, confidence e captionSegments. Cada captionSegment deve conter exatamente startSeconds, endSeconds e text. Scores são inteiros de 0 a 100 e confidence é alta, média ou baixa.",
  ].join("\n");
}

function audioResponseSchema(maxCandidates: number, durationSeconds: number) {
  const score = { type: "integer", minimum: 0, maximum: 100 } as const;
  const seconds = { type: "number", minimum: 0, maximum: durationSeconds } as const;
  return {
    type: "object",
    additionalProperties: false,
    required: ["candidates"],
    properties: {
      candidates: {
        type: "array",
        minItems: 1,
        maxItems: maxCandidates,
        items: {
          type: "object",
          additionalProperties: false,
          required: [
            "title", "reason", "startSeconds", "endSeconds", "quote", "transcript",
            "hook", "coherence", "value", "payoff", "overall", "confidence", "captionSegments",
          ],
          properties: {
            title: { type: "string" },
            reason: { type: "string" },
            startSeconds: seconds,
            endSeconds: seconds,
            quote: { type: "string" },
            transcript: { type: "string" },
            hook: score,
            coherence: score,
            value: score,
            payoff: score,
            overall: score,
            confidence: { type: "string", enum: ["alta", "média", "baixa"] },
            captionSegments: {
              type: "array",
              minItems: 1,
              maxItems: 80,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["startSeconds", "endSeconds", "text"],
                properties: {
                  startSeconds: seconds,
                  endSeconds: seconds,
                  text: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  };
}

export function parseGeminiAudioCandidates(
  rawText: string,
  options: GeminiAudioParseOptions,
): AudioEditorialCandidate[] {
  const durationSeconds = normalizedSourceDuration(options.durationSeconds);
  const maxCandidates = normalizedMaxCandidates(options.maxCandidates);
  if (!(options.clipLength in CLIP_LENGTH_LIMITS)) throw new RangeError("A duração de corte solicitada é inválida.");

  let parsed: unknown;
  try {
    const normalizedJson = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const firstBrace = normalizedJson.indexOf("{");
    const lastBrace = normalizedJson.lastIndexOf("}");
    const json = firstBrace >= 0 && lastBrace > firstBrace ? normalizedJson.slice(firstBrace, lastBrace + 1) : normalizedJson;
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new Error("O Gemini retornou JSON inválido para o áudio.");
  }
  if (!isPlainRecord(parsed) || !hasExactKeys(parsed, ["candidates"]) || !Array.isArray(parsed.candidates)) {
    throw new Error("O Gemini retornou candidatos de áudio em formato inválido.");
  }
  if (parsed.candidates.length < 1 || parsed.candidates.length > maxCandidates) {
    throw new Error("O Gemini retornou uma quantidade inválida de candidatos de áudio.");
  }

  const candidates: AudioEditorialCandidate[] = [];
  const errors: Error[] = [];
  parsed.candidates.forEach((candidate, index) => {
    try {
      candidates.push(parseAudioCandidate(candidate, index, options.clipLength, durationSeconds));
    } catch (error) {
      errors.push(error instanceof Error ? error : new Error(`O candidato de áudio ${index + 1} é inválido.`));
    }
  });
  if (!candidates.length) throw errors[0] ?? new Error("O Gemini não retornou candidatos de áudio válidos.");
  return distinctCandidates(candidates);
}

function parseAudioCandidate(
  value: unknown,
  index: number,
  clipLength: ClipLength,
  durationSeconds: number,
): AudioEditorialCandidate {
  const candidateKeys = [
    "title", "reason", "startSeconds", "endSeconds", "quote", "transcript",
    "hook", "coherence", "value", "payoff", "overall", "confidence", "captionSegments",
  ];
  if (!isPlainRecord(value) || !hasExactKeys(value, candidateKeys)) {
    throw new Error(`O Gemini retornou o candidato de áudio ${index + 1} em formato inválido.`);
  }

  const title = boundedText(value.title, "title", 120);
  const reason = boundedText(value.reason, "reason", 500);
  const quote = boundedText(value.quote, "quote", 1_000);
  const transcript = boundedText(value.transcript, "transcript", 8_000);
  const hook = scoreValue(value.hook, "hook");
  const coherence = scoreValue(value.coherence, "coherence");
  const contentValue = scoreValue(value.value, "value");
  const payoff = scoreValue(value.payoff, "payoff");
  const overall = scoreValue(value.overall, "overall");
  const confidence = normalizedConfidence(value.confidence);
  if (!confidence) {
    throw new Error(`O campo confidence do candidato ${index + 1} é inválido.`);
  }

  const startSeconds = finiteSecond(value.startSeconds, "startSeconds");
  const endSeconds = finiteSecond(value.endSeconds, "endSeconds");
  if (startSeconds < 0 || startSeconds >= durationSeconds || endSeconds <= startSeconds) {
    throw new Error(`O intervalo do candidato ${index + 1} é inválido.`);
  }
  const normalizedWindow = normalizeCandidateWindow(startSeconds, endSeconds, clipLength, durationSeconds);
  let captionSegments = parseCaptionSegments(
    value.captionSegments,
    index,
    normalizedWindow.startSeconds,
    normalizedWindow.endSeconds,
    durationSeconds,
  );
  const refinedWindow = refineCandidateWindow(normalizedWindow, captionSegments, clipLength, durationSeconds);
  captionSegments = captionSegments.map((segment) => ({
    ...segment,
    startSeconds: Math.max(refinedWindow.startSeconds, segment.startSeconds),
    endSeconds: Math.min(refinedWindow.endSeconds, segment.endSeconds),
  })).filter((segment) => segment.endSeconds > segment.startSeconds);

  return {
    title,
    reason,
    startSeconds: refinedWindow.startSeconds,
    endSeconds: refinedWindow.endSeconds,
    quote,
    transcript,
    hook,
    coherence,
    value: contentValue,
    payoff,
    overall,
    confidence,
    captionSegments,
  };
}

function normalizeCandidateWindow(
  rawStart: number,
  rawEnd: number,
  clipLength: ClipLength,
  durationSeconds: number,
): { startSeconds: number; endSeconds: number } {
  const limits = CLIP_LENGTH_LIMITS[clipLength];
  const startSeconds = clamp(Math.floor(rawStart * 1_000) / 1_000, 0, durationSeconds);
  let endSeconds = clamp(Math.ceil(rawEnd * 1_000) / 1_000, 0, durationSeconds);
  if (endSeconds <= startSeconds) throw new Error("O intervalo do candidato não existe dentro do áudio.");

  if (durationSeconds < limits.min) return { startSeconds: 0, endSeconds: durationSeconds };
  if (endSeconds - startSeconds > limits.max) endSeconds = startSeconds + limits.max;
  const minimumUsefulDuration = Math.max(6, limits.min * 0.6);
  if (endSeconds - startSeconds < minimumUsefulDuration) throw new Error("O intervalo do candidato é curto demais para a duração solicitada.");

  return { startSeconds: roundMilliseconds(startSeconds), endSeconds: roundMilliseconds(endSeconds) };
}

function refineCandidateWindow(
  window: { startSeconds: number; endSeconds: number },
  captions: readonly TimedCaptionSegment[],
  clipLength: ClipLength,
  durationSeconds: number,
): { startSeconds: number; endSeconds: number } {
  const firstCaption = captions[0];
  const lastCaption = captions.at(-1);
  if (!firstCaption || !lastCaption) return window;
  const leadingSilence = firstCaption.startSeconds - window.startSeconds;
  const trailingSilence = window.endSeconds - lastCaption.endSeconds;
  let startSeconds = leadingSilence > 1.2 ? Math.max(window.startSeconds, firstCaption.startSeconds - 0.16) : window.startSeconds;
  let endSeconds = trailingSilence > 1.2 ? Math.min(window.endSeconds, lastCaption.endSeconds + 0.32) : window.endSeconds;
  const limits = CLIP_LENGTH_LIMITS[clipLength];
  const minimumUsefulDuration = durationSeconds < limits.min ? durationSeconds : Math.max(6, limits.min * 0.6);
  if (endSeconds - startSeconds < minimumUsefulDuration) return window;
  startSeconds = roundMilliseconds(startSeconds);
  endSeconds = roundMilliseconds(endSeconds);
  return { startSeconds, endSeconds };
}

function distinctCandidates(candidates: readonly AudioEditorialCandidate[]): AudioEditorialCandidate[] {
  const selected: AudioEditorialCandidate[] = [];
  for (const candidate of [...candidates].sort((left, right) => right.overall - left.overall)) {
    const duplicatesExisting = selected.some((existing) => {
      const overlap = Math.max(0, Math.min(existing.endSeconds, candidate.endSeconds) - Math.max(existing.startSeconds, candidate.startSeconds));
      const shorterDuration = Math.min(existing.endSeconds - existing.startSeconds, candidate.endSeconds - candidate.startSeconds);
      return shorterDuration > 0 && overlap / shorterDuration > 0.35;
    });
    if (!duplicatesExisting) selected.push(candidate);
  }
  return selected;
}

function parseCaptionSegments(
  value: unknown,
  candidateIndex: number,
  candidateStart: number,
  candidateEnd: number,
  durationSeconds: number,
): TimedCaptionSegment[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 80) {
    throw new Error(`As legendas do candidato ${candidateIndex + 1} são inválidas.`);
  }

  const segments = value.map((segment, segmentIndex): TimedCaptionSegment | null => {
    if (!isPlainRecord(segment) || !hasExactKeys(segment, ["startSeconds", "endSeconds", "text"])) {
      throw new Error(`O segmento ${segmentIndex + 1} do candidato ${candidateIndex + 1} é inválido.`);
    }
    const rawStart = finiteSecond(segment.startSeconds, "captionSegments.startSeconds");
    const rawEnd = finiteSecond(segment.endSeconds, "captionSegments.endSeconds");
    if (rawStart < 0 || rawStart >= durationSeconds || rawEnd <= rawStart) {
      throw new Error(`O intervalo do segmento ${segmentIndex + 1} é inválido.`);
    }
    const startSeconds = Math.max(candidateStart, roundMilliseconds(rawStart));
    const endSeconds = Math.min(candidateEnd, durationSeconds, roundMilliseconds(rawEnd));
    if (endSeconds <= startSeconds) {
      return null;
    }
    return {
      startSeconds,
      endSeconds,
      text: boundedText(segment.text, "captionSegments.text", 240),
    };
  }).filter((segment): segment is TimedCaptionSegment => segment !== null)
    .sort((left, right) => left.startSeconds - right.startSeconds || left.endSeconds - right.endSeconds);

  if (!segments.length) {
    throw new Error(`As legendas do candidato ${candidateIndex + 1} não coincidem com o intervalo selecionado.`);
  }

  for (let index = 1; index < segments.length; index += 1) {
    if (segments[index].startSeconds < segments[index - 1].endSeconds) {
      throw new Error(`As legendas do candidato ${candidateIndex + 1} têm intervalos sobrepostos.`);
    }
  }
  return segments;
}

function normalizedSourceDuration(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 34_200) {
    throw new RangeError("A duração do áudio deve estar entre 0 e 34.200 segundos.");
  }
  return roundMilliseconds(value);
}

function normalizedMaxCandidates(value: number | undefined): number {
  if (value === undefined) return 5;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new RangeError("A quantidade de candidatos é inválida.");
  return clamp(Math.floor(value), 1, 10);
}

function boundedText(value: unknown, field: string, maximumLength: number): string {
  if (typeof value !== "string") throw new Error(`O campo ${field} é inválido.`);
  const normalized = value.trim();
  if (!normalized || normalized.length > maximumLength) throw new Error(`O campo ${field} é inválido.`);
  return normalized;
}

function scoreValue(value: unknown, field: string): number {
  const originalValue = value;
  if (isPlainRecord(value)) {
    const scoreKeys = ["score", "value", "rating", "pontuacao", "pontuação"];
    const nestedKey = scoreKeys.find((key) => Object.prototype.hasOwnProperty.call(value, key));
    if (nestedKey) value = value[nestedKey];
  }

  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string") {
    const match = value.trim().match(/^([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+))\s*(?:(?:%|\/\s*100|(?:de|out\s+of)\s+100)\s*)?(?:pontos?|points?|score)?$/i);
    parsed = match ? Number(match[1].replace(",", ".")) : Number.NaN;
  } else {
    parsed = Number.NaN;
  }

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw new Error(`A pontuação ${field} é inválida (${scoreDiagnostic(originalValue)}).`);
  }
  return Math.round(parsed);
}

function scoreDiagnostic(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (isPlainRecord(value)) return `objeto com campos: ${Object.keys(value).slice(0, 8).join(", ") || "nenhum"}`;
  if (typeof value === "string") return `texto: ${value.slice(0, 40)}`;
  return `tipo: ${typeof value}`;
}

function finiteSecond(value: unknown, field: string): number {
  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string") {
    const normalized = value.trim().replace(",", ".");
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) {
      parsed = Number(normalized);
    } else {
      const parts = normalized.split(":");
      const validTimestamp = (parts.length === 2 || parts.length === 3)
        && parts.every((part) => /^\d+(?:\.\d+)?$/.test(part));
      if (!validTimestamp) {
        parsed = Number.NaN;
      } else {
        const units = parts.map(Number);
        const seconds = units.at(-1) ?? 0;
        const minutes = units.at(-2) ?? 0;
        const hours = units.length === 3 ? units[0] : 0;
        const validMinutes = units.length === 2 || minutes < 60;
        parsed = seconds < 60 && validMinutes
          ? hours * 3_600 + minutes * 60 + seconds
          : Number.NaN;
      }
    }
  } else {
    parsed = Number.NaN;
  }

  if (!Number.isFinite(parsed)) throw new Error(`O campo ${field} é inválido.`);
  return parsed;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && expected.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function roundMilliseconds(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function editorialResponseSchema(maxCandidates: number) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["candidates"],
    properties: {
      candidates: {
        type: "array",
        minItems: 1,
        maxItems: maxCandidates,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "reason", "hook", "coherence", "value", "payoff", "overall", "confidence", "quote"],
          properties: {
            title: { type: "string" },
            reason: { type: "string" },
            hook: { type: "integer", minimum: 0, maximum: 100 },
            coherence: { type: "integer", minimum: 0, maximum: 100 },
            value: { type: "integer", minimum: 0, maximum: 100 },
            payoff: { type: "integer", minimum: 0, maximum: 100 },
            overall: { type: "integer", minimum: 0, maximum: 100 },
            confidence: { type: "string", enum: ["alta", "média", "baixa"] },
            quote: { type: "string" },
          },
        },
      },
    },
  };
}

function parseEditorialCandidates(rawText: string, maxCandidates: number): EditorialCandidate[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    throw new Error("O Gemini retornou JSON inválido.");
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { candidates?: unknown }).candidates)) {
    throw new Error("O Gemini retornou candidatos em formato inválido.");
  }
  const candidates = (parsed as { candidates: unknown[] }).candidates.slice(0, maxCandidates);
  if (!candidates.length || !candidates.every(isEditorialCandidate)) {
    throw new Error("O Gemini retornou um candidato inválido.");
  }
  return candidates;
}

function isEditorialCandidate(value: unknown): value is EditorialCandidate {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const scores = [item.hook, item.coherence, item.value, item.payoff, item.overall];
  return typeof item.title === "string" && item.title.length <= 120
    && typeof item.reason === "string" && item.reason.length <= 500
    && typeof item.quote === "string" && item.quote.length <= 1_000
    && scores.every((score) => typeof score === "number" && Number.isInteger(score) && score >= 0 && score <= 100)
    && ["alta", "média", "baixa"].includes(String(item.confidence));
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function isInvalidArgument(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = (error as { status?: unknown }).status;
  const message = String((error as { message?: unknown }).message ?? "");
  return status === 400 || message.includes("INVALID_ARGUMENT") || message.includes("invalid argument");
}

function normalizedConfidence(value: unknown): "alta" | "média" | "baixa" | undefined {
  const normalized = String(value ?? "").trim().toLocaleLowerCase("pt-BR");
  if (["alta", "high"].includes(normalized)) return "alta";
  if (["média", "media", "medium"].includes(normalized)) return "média";
  if (["baixa", "low"].includes(normalized)) return "baixa";
  return undefined;
}

function boundedPositiveInteger(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? clamp(parsed, minimum, maximum) : fallback;
}

export { GoogleCapacityError, GoogleConfigurationError };
