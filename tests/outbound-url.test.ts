import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type OutboundUrlModule = typeof import("@/lib/security/outbound-url");

describe("outbound URL security", () => {
  let directory: string;
  let originalDirectory: string | undefined;
  let security: OutboundUrlModule;

  beforeAll(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipflow-outbound-url-"));
    originalDirectory = process.env.CLIPFLOW_DATA_DIR;
    process.env.CLIPFLOW_DATA_DIR = directory;
    security = await import("@/lib/security/outbound-url");
  });

  afterAll(() => {
    fs.rmSync(directory, { recursive: true, force: true });
    if (originalDirectory === undefined) delete process.env.CLIPFLOW_DATA_DIR;
    else process.env.CLIPFLOW_DATA_DIR = originalDirectory;
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "2001:4860:4860::8888",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
  ])("aceita endereço público: %s", (address) => {
    expect(security.isPublicIp(address)).toBe(true);
  });

  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "fc00::1",
    "fd00::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
  ])("rejeita endereço privado, local ou reservado: %s", (address) => {
    expect(security.isPublicIp(address)).toBe(false);
  });

  it("rejeita texto que não é endereço IP", () => {
    expect(security.isPublicIp("localhost")).toBe(false);
    expect(security.isPublicIp("example.com")).toBe(false);
  });

  it.each([
    "https://youtube.com/watch?v=video-id",
    "https://www.youtube.com/watch?v=video-id",
    "https://music.youtube.com/watch?v=video-id",
    "https://youtu.be/video-id",
    "https://vimeo.com/123456",
    "https://player.vimeo.com/video/123456",
  ])("reconhece extractor permitido: %s", (url) => {
    expect(security.isSupportedExtractorUrl(url)).toBe(true);
  });

  it.each([
    "https://youtube.com.evil.example/watch?v=video-id",
    "https://evilyoutube.com/watch?v=video-id",
    "https://youtu.be.evil.example/video-id",
    "https://vimeo.com.evil.example/123456",
    "https://evilvimeo.com/123456",
    "https://example.com/video.mp4",
  ])("não confunde domínio semelhante com extractor permitido: %s", (url) => {
    expect(security.isSupportedExtractorUrl(url)).toBe(false);
  });

  it("rejeita entrada que não é URL ao classificar extractor", () => {
    expect(() => security.isSupportedExtractorUrl("não-é-url")).toThrow();
  });
});
