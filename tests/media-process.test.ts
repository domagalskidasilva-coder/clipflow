import { describe, expect, it } from "vitest";
import { resolveMediaBinaries } from "@/lib/media/binaries";
import { runMediaProcess } from "@/lib/media/process";

describe("runMediaProcess", () => {
  it("executa sem shell e captura a saída", async () => {
    const { ffmpegPath } = resolveMediaBinaries();
    const result = await runMediaProcess({ command: ffmpegPath, args: ["-version"] });
    expect(result.stdout).toContain("ffmpeg version");
    expect(result.exitCode).toBe(0);
  });

  it("limita stderr capturado", async () => {
    const { ffmpegPath } = resolveMediaBinaries();
    const result = await runMediaProcess({
      command: ffmpegPath,
      args: ["-hide_banner", "-loglevel", "verbose", "-f", "lavfi", "-i", "color=d=0.1", "-f", "null", "-"],
      maxStderrBytes: 32,
    });
    expect(result.stderrTruncated).toBe(true);
    expect(result.stderr).toContain("saída truncada");
  });

  it("encerra um processo após o timeout", async () => {
    await expect(runMediaProcess({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 10000)"],
      timeoutMs: 50,
      killGraceMs: 20,
    })).rejects.toMatchObject({ timedOut: true });
  });
});
