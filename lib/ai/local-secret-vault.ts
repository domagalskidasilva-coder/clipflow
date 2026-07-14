import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

interface EncryptedSecretFile {
  version: 1;
  algorithm: "aes-256-gcm";
  iv: string;
  authTag: string;
  ciphertext: string;
}

const AAD = Buffer.from("clipflow:google-api-keys:v1", "utf8");

function dataDirectory(): string {
  return process.env.CLIPFLOW_DATA_DIR ?? path.join(process.cwd(), ".clipflow-data");
}

function masterKeyFile(): string {
  return path.join(dataDirectory(), ".master-key");
}

function googleKeysFile(): string {
  return path.join(dataDirectory(), "google-api-keys.enc.json");
}

function ensureDataDirectory(): void {
  fs.mkdirSync(dataDirectory(), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dataDirectory(), 0o700); } catch { /* Filesystem may not support POSIX permissions. */ }
}

function masterKey(): Buffer {
  ensureDataDirectory();
  const target = masterKeyFile();
  try {
    const decoded = Buffer.from(fs.readFileSync(target, "utf8").trim(), "base64");
    if (decoded.length !== 32) throw new Error("A chave mestra local possui formato inválido.");
    return decoded;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(target, generated.toString("base64"), { encoding: "utf8", flag: "wx", mode: 0o600 });
    return generated;
  }
}

export function normalizeGoogleApiKeys(keys: string[]): string[] {
  return [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
}

export function writeGoogleApiKeys(keys: string[]): void {
  const normalized = normalizeGoogleApiKeys(keys);
  if (!normalized.length) throw new Error("Informe pelo menos uma chave.");
  if (normalized.length > 20) throw new Error("O limite local é de 20 chaves.");
  if (normalized.some((key) => key.length < 20 || key.length > 512)) {
    throw new Error("Uma das chaves possui tamanho inválido.");
  }

  const key = masterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const plaintext = Buffer.from(JSON.stringify(normalized), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const payload: EncryptedSecretFile = {
    version: 1,
    algorithm: "aes-256-gcm",
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };

  ensureDataDirectory();
  const target = googleKeysFile();
  const temporary = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(payload), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(temporary, target);
    try { fs.chmodSync(target, 0o600); } catch { /* Filesystem may not support POSIX permissions. */ }
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

export function readGoogleApiKeys(): string[] {
  let payload: EncryptedSecretFile;
  try {
    payload = JSON.parse(fs.readFileSync(googleKeysFile(), "utf8")) as EncryptedSecretFile;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  if (payload.version !== 1 || payload.algorithm !== "aes-256-gcm") {
    throw new Error("O cofre local possui versão inválida.");
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(payload.iv, "base64"));
  decipher.setAAD(AAD);
  decipher.setAuthTag(Buffer.from(payload.authTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  const keys = JSON.parse(plaintext.toString("utf8")) as unknown;
  if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string")) {
    throw new Error("O conteúdo do cofre local é inválido.");
  }
  return normalizeGoogleApiKeys(keys);
}

export function deleteGoogleApiKeys(): boolean {
  try {
    fs.unlinkSync(googleKeysFile());
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

export function maskedGoogleApiKeys(): Array<{ id: string; masked: string }> {
  return readGoogleApiKeys().map((key) => ({
    id: crypto.createHash("sha256").update(key).digest("hex").slice(0, 12),
    masked: `••••••••${key.slice(-4)}`,
  }));
}
