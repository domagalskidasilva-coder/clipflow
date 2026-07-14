import { describe, expect, it } from "vitest";
import { clipsFor } from "@/lib/mock-data";

describe("clipsFor", () => {
  it("respeita quantidade, trecho e preferências visuais", () => {
    const clips = clipsFor("project_test", {
      maxClips: 8,
      processingStartMinutes: 2,
      processingEndMinutes: 12,
      clipLength: "15-30",
      captionStyle: "clean",
      captionFont: "poppins",
      captionPosition: "top",
    });

    expect(clips).toHaveLength(8);
    expect(clips.every((clip) => clip.startMs >= 120_000 && clip.endMs <= 720_000)).toBe(true);
    expect(clips.every((clip) => clip.endMs - clip.startMs === 24_000)).toBe(true);
    expect(clips[0]).toMatchObject({
      captionStyle: "clean",
      captionFont: "poppins",
      captionPosition: "top",
    });
  });
});
