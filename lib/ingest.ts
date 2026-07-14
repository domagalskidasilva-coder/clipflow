import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { clipflowDataDirectory } from "@/lib/db";
import { projectSourcePath } from "@/lib/artifacts";
import { isPublicIp, isSupportedExtractorUrl, resolvePublicUrl } from "@/lib/security/outbound-url";

const MAX_SOURCE_BYTES = Number(process.env.CLIPFLOW_MAX_SOURCE_BYTES) || 2 * 1024 * 1024 * 1024;
const DEFAULT_MAX_SOURCE_HEIGHT = 1080;

interface IngestOptions {
  onProgress?: (percent: number) => void;
}

export async function ingestProjectUrl(projectId: string, sourceUrl: string, options: IngestOptions = {}): Promise<{ path: string; size: number }> {
  await resolvePublicUrl(sourceUrl);
  return isSupportedExtractorUrl(sourceUrl)
    ? downloadWithYtDlp(projectId, sourceUrl, options)
    : downloadDirect(projectId, sourceUrl, options);
}

export function preferredYtDlpFormat(maxHeight = configuredMaxSourceHeight()): string {
  const height = Number.isInteger(maxHeight) && maxHeight >= 360 && maxHeight <= 2160 ? maxHeight : DEFAULT_MAX_SOURCE_HEIGHT;
  return [
    `bv*[height<=${height}][vcodec^=avc1][ext=mp4]+ba[ext=m4a]`,
    `b[height<=${height}][vcodec^=avc1][ext=mp4]`,
    `bv*[height<=${height}]+ba`,
    `b[height<=${height}]`,
  ].join("/");
}

export function parseYtDlpProgress(output: string): number | undefined {
  const matches = [...output.matchAll(/\[download\]\s+(\d+(?:\.\d+)?)%/g)];
  if (!matches.length) return undefined;
  const percent = Number(matches.at(-1)?.[1]);
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : undefined;
}

function configuredMaxSourceHeight(): number {
  const value = Number(process.env.CLIPFLOW_MAX_SOURCE_HEIGHT);
  return Number.isInteger(value) && value >= 360 && value <= 2160 ? value : DEFAULT_MAX_SOURCE_HEIGHT;
}

function ytDlpPath(): string {
  const candidates = [
    process.env.YT_DLP_PATH,
    path.join(clipflowDataDirectory(), "bin", "yt-dlp"),
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
  ].filter((candidate): candidate is string => Boolean(candidate));
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error("yt-dlp não está instalado. Configure YT_DLP_PATH.");
  return found;
}

async function downloadWithYtDlp(projectId: string, sourceUrl: string, options: IngestOptions): Promise<{ path: string; size: number }> {
  const target = projectSourcePath(projectId);
  if (fs.existsSync(target)) {
    options.onProgress?.(100);
    return { path: target, size: fs.statSync(target).size };
  }
  const outputTemplate = `${target}.download.%(ext)s`;
  const args = [
    "--ignore-config", "--no-playlist", "--no-live-from-start", "--match-filter", "!is_live & duration <= 7200", "--max-filesize", String(MAX_SOURCE_BYTES),
    "--socket-timeout", "10", "--retries", "2", "--fragment-retries", "2", "--concurrent-fragments", "4", "--newline",
    "--js-runtimes", `node:${process.execPath}`,
    "--restrict-filenames", "--format", preferredYtDlpFormat(), "--merge-output-format", "mp4",
    "--ffmpeg-location", path.dirname(ffmpegPath || ""), "--output", outputTemplate, sourceUrl,
  ];
  let progressOutput = "";
  await runProcess(ytDlpPath(), args, 30 * 60_000, (chunk) => {
    progressOutput = `${progressOutput}${chunk}`.slice(-2_000);
    const percent = parseYtDlpProgress(progressOutput);
    if (percent !== undefined) options.onProgress?.(percent);
  });
  const prefix = `${target}.download.`;
  const candidates = fs.readdirSync(path.dirname(target)).map((name) => path.join(path.dirname(target), name)).filter((candidate) => candidate.startsWith(prefix));
  const output = candidates.find((candidate) => !candidate.endsWith(".part") && !candidate.endsWith(".ytdl"));
  if (!output) throw new Error("O provedor não entregou um arquivo de vídeo compatível.");
  const size = fs.statSync(output).size;
  if (size <= 0 || size > MAX_SOURCE_BYTES) {
    fs.rmSync(output, { force: true });
    throw new Error("O vídeo excede o limite de 2 GB ou está vazio.");
  }
  fs.renameSync(output, target);
  for (const candidate of candidates) {
    if (candidate !== output) fs.rmSync(candidate, { force: true });
  }
  try { fs.chmodSync(target, 0o600); } catch { /* POSIX permissions may be unavailable. */ }
  return { path: target, size };
}

async function downloadDirect(projectId: string, sourceUrl: string, options: IngestOptions): Promise<{ path: string; size: number }> {
  const target = projectSourcePath(projectId);
  if (fs.existsSync(target)) {
    options.onProgress?.(100);
    return { path: target, size: fs.statSync(target).size };
  }
  const part = `${target}.${crypto.randomUUID()}.part`;
  try {
    const size = await downloadRedirect(sourceUrl, part, 0, options);
    fs.renameSync(part, target);
    try { fs.chmodSync(target, 0o600); } catch { /* POSIX permissions may be unavailable. */ }
    return { path: target, size };
  } finally {
    fs.rmSync(part, { force: true });
  }
}

async function downloadRedirect(rawUrl: string, target: string, redirects: number, options: IngestOptions): Promise<number> {
  if (redirects > 4) throw new Error("A URL excedeu o limite de redirecionamentos.");
  const resolved = await resolvePublicUrl(rawUrl);
  const response = await requestPinned(resolved.url, resolved.address, resolved.family);
  const status = response.statusCode ?? 0;
  if ([301, 302, 303, 307, 308].includes(status)) {
    const location = response.headers.location;
    response.resume();
    if (!location) throw new Error("Redirecionamento sem destino.");
    return downloadRedirect(new URL(location, resolved.url).toString(), target, redirects + 1, options);
  }
  if (status < 200 || status >= 300) {
    response.resume();
    throw new Error(`O servidor do vídeo respondeu HTTP ${status}.`);
  }
  const contentType = String(response.headers["content-type"] ?? "").split(";", 1)[0].trim();
  if (contentType && !contentType.startsWith("video/") && contentType !== "application/octet-stream") {
    response.resume();
    throw new Error("A URL direta não retornou um arquivo de vídeo.");
  }
  const declared = Number(response.headers["content-length"] ?? 0);
  if (declared > MAX_SOURCE_BYTES) {
    response.resume();
    throw new Error("O vídeo excede o limite de 2 GB.");
  }
  return new Promise<number>((resolve, reject) => {
    const output = fs.createWriteStream(target, { flags: "wx", mode: 0o600 });
    let total = 0;
    const fail = (error: Error) => {
      response.destroy();
      output.destroy();
      reject(error);
    };
    response.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_SOURCE_BYTES) fail(new Error("O vídeo excede o limite de 2 GB."));
      if (declared > 0) options.onProgress?.(Math.min(99, (total / declared) * 100));
    });
    response.on("error", fail);
    output.on("error", fail);
    output.on("finish", () => { options.onProgress?.(100); resolve(total); });
    response.pipe(output);
  });
}

function requestPinned(url: URL, address: string, family: 4 | 6): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const request = client.request(url, {
      method: "GET",
      headers: { "User-Agent": "ClipFlow/0.2", Accept: "video/*,application/octet-stream" },
      lookup: ((_hostname: string, options: { all?: boolean } | number, callback: (error: Error | null, result: string | Array<{ address: string; family: number }>, family?: number) => void) => {
        if (typeof options === "object" && options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      }) as never,
      ...(url.protocol === "https:" ? { servername: url.hostname } : {}),
    }, (response) => resolve(response));
    request.setTimeout(15 * 60_000, () => request.destroy(new Error("Tempo limite do download excedido.")));
    request.on("socket", (socket) => {
      socket.setTimeout(15 * 60_000);
      socket.once("connect", () => {
        if (!socket.remoteAddress || !isPublicIp(socket.remoteAddress)) request.destroy(new Error("A conexão tentou acessar uma rede não pública."));
      });
    });
    request.on("error", reject);
    request.end();
  });
}

function runProcess(command: string, args: string[], timeoutMs: number, onStdout?: (chunk: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "" } });
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => onStdout?.(chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => { stderr = `${stderr}${chunk.toString()}`.slice(-8_000); });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.once("error", (error: Error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code: number | null) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `O processo de download terminou com código ${code}.`));
    });
  });
}
