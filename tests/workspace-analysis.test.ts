import { describe, expect, it } from "vitest";
import { analyzeCapture } from "@/lib/workspace/analysis";
import type { StoredBrowserCaptureInput } from "@/lib/workspace/contracts";
import { captureFixture } from "@/tests/workspace-fixtures";

describe("análise baseada em evidências", () => {
  it("identifica react, zonas, hook, legenda e ritmo sem afirmar causalidade", () => {
    const raw = captureFixture();
    const capture: StoredBrowserCaptureInput = {
      ...raw,
      screenshot: { ...raw.screenshot!, dataUrl: "", artifactId: "artifact_frame" },
      keyframes: [
        { dataUrl: "", artifactId: "artifact_frame_2", width: 1080, height: 1920, timestampSeconds: 12 },
        { dataUrl: "", artifactId: "artifact_frame_3", width: 1080, height: 1920, timestampSeconds: 24 },
      ],
    };
    const result = analyzeCapture(capture, "capture_test");
    expect(result.classification.type).toBe("react");
    expect(result.composition.zones.map((zone) => zone.role)).toEqual(expect.arrayContaining(["creator_camera", "hook", "source_video", "captions"]));
    expect(result.transcript).toMatchObject({ status: "captured", source: "html5_text_track" });
    expect(result.keyframes).toHaveLength(3);
    expect(result.keyframes[0]).toEqual({ artifactId: "artifact_frame", timestampSeconds: 1.2, label: "Frame observado no navegador" });
    expect(result.hook.score).toBeGreaterThan(70);
    expect(result.rhythm.measuredFrom).toContain("caption_timing");
    expect(result.evidence.some((item) => item.kind === "inference")).toBe(true);
    expect(result.limitations.join(" ")).not.toMatch(/único instante/i);
    expect(result.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Amostragem temporal" })]));
  });

  it("não transforma texto da página em transcrição literal", () => {
    const capture = captureFixture();
    capture.video!.transcript = [];
    capture.video!.transcriptSource = undefined;
    capture.screenshot = undefined;
    capture.page.description = "Contexto editorial da página";
    const result = analyzeCapture(capture as unknown as StoredBrowserCaptureInput, "capture_no_cues");
    expect(result.transcript.status).toBe("context_only");
    expect(result.transcript.source).toBe("page_context_not_literal");
    expect(result.limitations).toEqual(expect.arrayContaining([expect.stringMatching(/fala literal/i), expect.stringMatching(/screenshot/i)]));
    expect(result.confidence).toBeLessThan(0.7);
  });
});
