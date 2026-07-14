import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { clipflowDataDirectory, database } from "@/lib/db";
import { BRIDGE_PROTOCOL_VERSION } from "@/lib/workspace/contracts";

const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const EXTENSION_ID = /^[a-p]{32}$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const TOKEN_HEADER = "authorization";
const PROTOCOL_HEADER = "x-clipflow-protocol";
const EXTENSION_ID_HEADER = "x-clipflow-extension-id";
const globalRateLimits = globalThis as typeof globalThis & { __clipflowBridgeLimits?: Map<string, number[]> };

export class BridgeRequestError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "BridgeRequestError";
  }
}

export interface BridgeClient {
  origin: string;
  protocolVersion: typeof BRIDGE_PROTOCOL_VERSION;
}

export function bridgeToken(): string {
  database();
  const target = path.join(/* turbopackIgnore: true */ clipflowDataDirectory(), "extension-token");
  try {
    const token = fs.readFileSync(/* turbopackIgnore: true */ target, "utf8").trim();
    if (/^[a-f0-9]{64}$/.test(token)) {
      try { fs.chmodSync(/* turbopackIgnore: true */ target, 0o600); } catch { /* POSIX permissions may be unavailable. */ }
      return token;
    }
    throw new Error("Token local da extensão corrompido.");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const token = crypto.randomBytes(32).toString("hex");
  try {
    fs.writeFileSync(/* turbopackIgnore: true */ target, `${token}\n`, { flag: "wx", mode: 0o600 });
    return token;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      const existing = fs.readFileSync(/* turbopackIgnore: true */ target, "utf8").trim();
      if (/^[a-f0-9]{64}$/.test(existing)) return existing;
    }
    throw error;
  }
}

export function authorizeBridgeRequest(request: Request, options: { pairing?: boolean; rateLimit?: number } = {}): BridgeClient {
  assertLoopbackTarget(request);
  const origin = bridgeRequestOrigin(request);
  const protocol = request.headers.get(PROTOCOL_HEADER);
  if (protocol !== BRIDGE_PROTOCOL_VERSION) throw new BridgeRequestError("Versão de protocolo incompatível.", 426);
  const authorization = request.headers.get(TOKEN_HEADER) ?? "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!secureEqual(supplied, bridgeToken())) throw new BridgeRequestError("Token local inválido.", 401);
  if (options.pairing) pairBridgeOrigin(origin);
  else if (!isPairedBridgeOrigin(origin)) throw new BridgeRequestError("Extensão ainda não pareada.", 403);
  enforceRateLimit(origin, options.rateLimit ?? 60);
  touchBridgeOrigin(origin);
  return { origin, protocolVersion: BRIDGE_PROTOCOL_VERSION };
}

export function validateBridgePreflight(request: Request, pairing = false): string {
  assertLoopbackTarget(request);
  const origin = request.headers.get("origin") ?? "";
  if (!EXTENSION_ORIGIN.test(origin) || (!pairing && !isPairedBridgeOrigin(origin))) throw new BridgeRequestError("Origem não pareada.", 403);
  return origin;
}

export function bridgeCorsHeaders(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-ClipFlow-Protocol, X-ClipFlow-Request-Id, X-ClipFlow-Extension-Id",
    "Access-Control-Max-Age": "600",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  };
}

export function bridgeFailureHeaders(origin: string, pairing = false): HeadersInit {
  if (EXTENSION_ORIGIN.test(origin) && (pairing || isPairedBridgeOrigin(origin))) return bridgeCorsHeaders(origin);
  return { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
}

export function bridgeOptionsResponse(request: Request, options: { pairing?: boolean } = {}): Response {
  try {
    const origin = validateBridgePreflight(request, options.pairing);
    return new Response(null, { status: 204, headers: bridgeCorsHeaders(origin) });
  } catch (error) {
    const status = error instanceof BridgeRequestError ? error.status : 403;
    const origin = request.headers.get("origin") ?? "";
    return Response.json({ error: error instanceof Error ? error.message : "Preflight rejeitado." }, { status, headers: bridgeFailureHeaders(origin, options.pairing) });
  }
}

export function listBridgeOrigins(): Array<{ origin: string; label: string; pairedAt: string; lastSeenAt: string }> {
  const rows = database().prepare("SELECT origin, label, paired_at, last_seen_at FROM bridge_origins ORDER BY paired_at DESC").all() as Array<{ origin: string; label: string; paired_at: string; last_seen_at: string }>;
  return rows.map((row) => ({ origin: row.origin, label: row.label, pairedAt: row.paired_at, lastSeenAt: row.last_seen_at }));
}

export function revokeBridgeOrigin(origin: string): boolean {
  return Number(database().prepare("DELETE FROM bridge_origins WHERE origin = ?").run(origin).changes) === 1;
}

export function assertSameOriginAppRequest(request: Request): void {
  assertLoopbackTarget(request);
  const origin = request.headers.get("origin");
  if (!origin) return;
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw new BridgeRequestError("Origem inválida.", 403); }
  const target = new URL(request.url);
  const exactOrigin = parsed.protocol === target.protocol && parsed.host === target.host;
  const equivalentLoopback = parsed.protocol === target.protocol
    && parsed.port === target.port
    && LOOPBACK_HOSTS.has(parsed.hostname)
    && LOOPBACK_HOSTS.has(target.hostname);
  if ((!exactOrigin && !equivalentLoopback) || parsed.username || parsed.password) {
    throw new BridgeRequestError("Origem não autorizada.", 403);
  }
}

function pairBridgeOrigin(origin: string): void {
  const now = new Date().toISOString();
  database().prepare(`INSERT INTO bridge_origins (origin, label, paired_at, last_seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(origin) DO UPDATE SET last_seen_at = excluded.last_seen_at`)
    .run(origin, `Chrome ${origin.slice(-8)}`, now, now);
}

function bridgeRequestOrigin(request: Request): string {
  const browserOrigin = request.headers.get("origin") ?? "";
  if (EXTENSION_ORIGIN.test(browserOrigin)) return browserOrigin;

  // Extension service-worker fetches with host_permissions may serialize the
  // origin as `null` or omit it. The explicit runtime ID preserves the same
  // stable identity; the bearer token remains the authentication secret.
  if (browserOrigin && browserOrigin !== "null") throw new BridgeRequestError("Origem da extensão inválida.", 403);
  const extensionId = (request.headers.get(EXTENSION_ID_HEADER) ?? "").trim();
  if (!EXTENSION_ID.test(extensionId)) throw new BridgeRequestError("Origem da extensão inválida.", 403);
  return `chrome-extension://${extensionId}`;
}

function isPairedBridgeOrigin(origin: string): boolean {
  return Boolean(database().prepare("SELECT 1 FROM bridge_origins WHERE origin = ?").get(origin));
}

function touchBridgeOrigin(origin: string): void {
  database().prepare("UPDATE bridge_origins SET last_seen_at = ? WHERE origin = ?").run(new Date().toISOString(), origin);
}

function assertLoopbackTarget(request: Request): void {
  const url = new URL(request.url);
  if (!LOOPBACK_HOSTS.has(url.hostname) || !["http:", "https:"].includes(url.protocol)) throw new BridgeRequestError("A ponte aceita somente conexões locais.", 403);
}

function secureEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function enforceRateLimit(origin: string, maximum: number): void {
  const limits = globalRateLimits.__clipflowBridgeLimits ??= new Map<string, number[]>();
  const now = Date.now();
  const recent = (limits.get(origin) ?? []).filter((timestamp) => timestamp > now - 60_000);
  if (recent.length >= maximum) throw new BridgeRequestError("Limite local de requisições excedido; tente novamente em instantes.", 429);
  recent.push(now);
  limits.set(origin, recent);
}
