import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deleteGoogleApiKeys,
  maskedGoogleApiKeys,
  readGoogleApiKeys,
  writeGoogleApiKeys,
} from "@/lib/ai/local-secret-vault";

describe.sequential("local secret vault", () => {
  let directory: string;
  const originalDirectory = process.env.CLIPFLOW_DATA_DIR;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipflow-vault-"));
    process.env.CLIPFLOW_DATA_DIR = directory;
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
    if (originalDirectory === undefined) delete process.env.CLIPFLOW_DATA_DIR;
    else process.env.CLIPFLOW_DATA_DIR = originalDirectory;
  });

  it("persiste chaves criptografadas sem texto puro", () => {
    const first = "google-auth-key-1234567890-secret-a";
    const second = "google-auth-key-1234567890-secret-b";
    writeGoogleApiKeys([first, second]);
    expect(readGoogleApiKeys()).toEqual([first, second]);
    const encrypted = fs.readFileSync(path.join(directory, "google-api-keys.enc.json"), "utf8");
    expect(encrypted).not.toContain(first);
    expect(encrypted).not.toContain(second);
    expect(encrypted).toContain("aes-256-gcm");
  });

  it("retorna apenas valores mascarados", () => {
    writeGoogleApiKeys(["google-auth-key-1234567890-abcd"]);
    expect(maskedGoogleApiKeys()).toEqual([{ id: expect.any(String), masked: "••••••••abcd" }]);
  });

  it("remove somente o arquivo de credenciais", () => {
    writeGoogleApiKeys(["google-auth-key-1234567890-abcd"]);
    expect(deleteGoogleApiKeys()).toBe(true);
    expect(readGoogleApiKeys()).toEqual([]);
    expect(fs.existsSync(path.join(directory, ".master-key"))).toBe(true);
  });
});
