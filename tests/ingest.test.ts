import { describe, expect, it } from "vitest";
import { parseYtDlpProgress, preferredYtDlpFormat } from "@/lib/ingest";

describe("ingestão por yt-dlp", () => {
  it("prioriza H.264 e limita a fonte a 1080p", () => {
    const selector = preferredYtDlpFormat();
    expect(selector).toContain("[height<=1080][vcodec^=avc1]");
    expect(selector).toContain("[ext=mp4]+ba[ext=m4a]");
    expect(selector.split("/")).toHaveLength(4);
    expect(selector).not.toContain("bv*+ba/b");
  });

  it("normaliza alturas inválidas para o padrão seguro", () => {
    expect(preferredYtDlpFormat(9999)).toContain("height<=1080");
  });

  it("extrai o último progresso emitido pelo downloader", () => {
    expect(parseYtDlpProgress("[download]  12.3%\n[download]  47.8% of 1.00GiB")).toBe(47.8);
    expect(parseYtDlpProgress("sem progresso disponível")).toBeUndefined();
  });
});
