import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";

export interface RunMediaProcessOptions {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  killGraceMs?: number;
  maxStdoutBytes?: number;
  maxStderrBytes?: number;
  signal?: AbortSignal;
}

export interface MediaProcessResult {
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number;
}

export class MediaProcessError extends Error {
  readonly command: string;
  readonly exitCode: number | null;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly aborted: boolean;

  constructor(options: {
    message: string;
    command: string;
    exitCode: number | null;
    stderr: string;
    timedOut?: boolean;
    aborted?: boolean;
  }) {
    super(options.message);
    this.name = "MediaProcessError";
    this.command = options.command;
    this.exitCode = options.exitCode;
    this.stderr = options.stderr;
    this.timedOut = Boolean(options.timedOut);
    this.aborted = Boolean(options.aborted);
  }
}

interface LimitedCapture {
  chunks: Buffer[];
  bytes: number;
  truncated: boolean;
}

function captureChunk(capture: LimitedCapture, chunk: Buffer, limit: number): void {
  const remaining = Math.max(0, limit - capture.bytes);
  if (remaining > 0) {
    const part = chunk.byteLength <= remaining ? chunk : chunk.subarray(0, remaining);
    capture.chunks.push(part);
    capture.bytes += part.byteLength;
  }
  if (chunk.byteLength > remaining) capture.truncated = true;
}

function captureText(capture: LimitedCapture): string {
  const text = Buffer.concat(capture.chunks, capture.bytes).toString("utf8");
  return capture.truncated ? `${text}\n[saída truncada]` : text;
}

export function runMediaProcess(options: RunMediaProcessOptions): Promise<MediaProcessResult> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const killGraceMs = options.killGraceMs ?? 1_500;
  const maxStdoutBytes = options.maxStdoutBytes ?? 2 * 1024 * 1024;
  const maxStderrBytes = options.maxStderrBytes ?? 64 * 1024;

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("timeoutMs deve ser positivo.");
  if (options.signal?.aborted) {
    return Promise.reject(new MediaProcessError({
      message: "Processo de mídia cancelado antes de iniciar.",
      command: options.command,
      exitCode: null,
      stderr: "",
      aborted: true,
    }));
  }

  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    const stdoutCapture: LimitedCapture = { chunks: [], bytes: 0, truncated: false };
    const stderrCapture: LimitedCapture = { chunks: [], bytes: 0, truncated: false };
    let timedOut = false;
    let aborted = false;
    let spawnError: Error | undefined;
    let forceKillTimer: NodeJS.Timeout | undefined;

    const child = spawn(options.command, [...options.args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.on("data", (chunk: Buffer) => captureChunk(stdoutCapture, chunk, maxStdoutBytes));
    child.stderr.on("data", (chunk: Buffer) => captureChunk(stderrCapture, chunk, maxStderrBytes));

    const terminate = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      forceKillTimer = setTimeout(() => child.kill("SIGKILL"), killGraceMs);
      forceKillTimer.unref();
    };

    const timeout = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    timeout.unref();

    const abortHandler = () => {
      aborted = true;
      terminate();
    };
    options.signal?.addEventListener("abort", abortHandler, { once: true });

    child.once("error", (error) => {
      spawnError = error;
    });

    child.once("close", (exitCode) => {
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      options.signal?.removeEventListener("abort", abortHandler);
      const stderr = captureText(stderrCapture);

      if (spawnError || timedOut || aborted || exitCode !== 0) {
        const message = spawnError
          ? `Não foi possível iniciar ${options.command}.`
          : timedOut
            ? `${options.command} excedeu o tempo limite.`
            : aborted
              ? `${options.command} foi cancelado.`
              : `${options.command} terminou com código ${exitCode}.`;
        reject(new MediaProcessError({
          message,
          command: options.command,
          exitCode,
          stderr,
          timedOut,
          aborted,
        }));
        return;
      }

      resolve({
        command: options.command,
        exitCode: exitCode ?? 0,
        stdout: captureText(stdoutCapture),
        stderr,
        stdoutTruncated: stdoutCapture.truncated,
        stderrTruncated: stderrCapture.truncated,
        durationMs: Math.round(performance.now() - startedAt),
      });
    });
  });
}
