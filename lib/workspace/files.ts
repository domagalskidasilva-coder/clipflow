import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { clipflowDataDirectory } from "@/lib/db";

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{1,98}$/;

export interface StoredWorkspaceFile {
  relativePath: string;
  checksum: string;
  sizeBytes: number;
  mimeType: string;
  extension: string;
}

export function workspaceFilesDirectory(): string {
  return path.join(/* turbopackIgnore: true */ clipflowDataDirectory(), "workspace");
}

export function removeWorkspaceProjectFiles(projectId: string): void {
  if (!SAFE_SEGMENT.test(projectId)) throw new Error("Identificador de projeto inválido.");
  const root = path.resolve(/* turbopackIgnore: true */ workspaceFilesDirectory());
  const target = path.resolve(/* turbopackIgnore: true */ root, projectId);
  if (!target.startsWith(`${root}${path.sep}`)) throw new Error("Caminho de projeto inválido.");
  fs.rmSync(/* turbopackIgnore: true */ target, { recursive: true, force: true });
}

export function storeDataUrl(projectId: string, artifactId: string, dataUrl: string): StoredWorkspaceFile {
  const match = dataUrl.match(/^data:image\/(png|jpeg);base64,([a-zA-Z0-9+/=]+)$/);
  if (!match) throw new Error("Screenshot inválido.");
  const mimeType = match[1] === "png" ? "image/png" : "image/jpeg";
  const extension = match[1] === "png" ? ".png" : ".jpg";
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) throw new Error("Screenshot vazio ou acima de 5 MB.");
  if (mimeType === "image/png" && !buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("Arquivo PNG inválido.");
  if (mimeType === "image/jpeg" && (buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer.at(-2) !== 0xff || buffer.at(-1) !== 0xd9)) throw new Error("Arquivo JPEG inválido.");
  return storeBuffer(projectId, artifactId, buffer, mimeType, extension);
}

export function storeTextArtifact(projectId: string, artifactId: string, content: string, mimeType: "image/svg+xml" | "application/json" | "text/plain", extension: ".svg" | ".json" | ".txt"): StoredWorkspaceFile {
  const buffer = Buffer.from(content, "utf8");
  if (!buffer.length || buffer.length > 2 * 1024 * 1024) throw new Error("Artefato vazio ou acima do limite.");
  return storeBuffer(projectId, artifactId, buffer, mimeType, extension);
}

export function storeFileArtifact(projectId: string, artifactId: string, sourcePath: string, mimeType: "video/mp4" | "image/jpeg", extension: ".mp4" | ".jpg"): StoredWorkspaceFile {
  const stat = fs.lstatSync(/* turbopackIgnore: true */ sourcePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > 200 * 1024 * 1024) throw new Error("Render de teste inválido ou acima de 200 MB.");
  const buffer = fs.readFileSync(/* turbopackIgnore: true */ sourcePath);
  return storeBuffer(projectId, artifactId, buffer, mimeType, extension);
}

export function resolveWorkspaceArtifact(relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes("\0")) throw new Error("Caminho de artefato inválido.");
  const root = path.resolve(/* turbopackIgnore: true */ clipflowDataDirectory());
  const target = path.resolve(/* turbopackIgnore: true */ root, relativePath);
  const expectedRoot = path.join(/* turbopackIgnore: true */ root, "workspace");
  if (target !== expectedRoot && !target.startsWith(`${expectedRoot}${path.sep}`)) throw new Error("Artefato fora do armazenamento permitido.");
  const stat = fs.lstatSync(/* turbopackIgnore: true */ target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Artefato inválido.");
  return target;
}

function storeBuffer(projectId: string, artifactId: string, buffer: Buffer, mimeType: string, extension: string): StoredWorkspaceFile {
  if (!SAFE_SEGMENT.test(projectId) || !SAFE_SEGMENT.test(artifactId)) throw new Error("Identificador de artefato inválido.");
  const dataRoot = path.resolve(/* turbopackIgnore: true */ clipflowDataDirectory());
  const directory = path.join(/* turbopackIgnore: true */ dataRoot, "workspace", projectId);
  fs.mkdirSync(/* turbopackIgnore: true */ directory, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(/* turbopackIgnore: true */ directory, 0o700); } catch { /* POSIX permissions may be unavailable. */ }
  const target = path.join(/* turbopackIgnore: true */ directory, `${artifactId}${extension}`);
  if (!target.startsWith(`${directory}${path.sep}`)) throw new Error("Caminho de artefato inválido.");
  fs.writeFileSync(/* turbopackIgnore: true */ target, buffer, { flag: "wx", mode: 0o600 });
  return {
    relativePath: path.relative(/* turbopackIgnore: true */ dataRoot, target),
    checksum: crypto.createHash("sha256").update(buffer).digest("hex"),
    sizeBytes: buffer.length,
    mimeType,
    extension,
  };
}
