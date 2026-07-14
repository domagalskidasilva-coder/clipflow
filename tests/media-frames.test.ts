import { describe, expect, it } from "vitest";
import { distributedKeyFrameTimestamps } from "@/lib/media/frames";

describe("amostragem de keyframes", () => {
  it("distribui timestamps dentro da duração e sem duplicatas", () => {
    const timestamps = distributedKeyFrameTimestamps(60, 5);
    expect(timestamps).toHaveLength(5);
    expect(timestamps[0]).toBeGreaterThanOrEqual(0);
    expect(timestamps.at(-1)).toBeLessThan(60);
    expect(new Set(timestamps).size).toBe(timestamps.length);
    expect(timestamps).toEqual([...timestamps].sort((a, b) => a - b));
  });

  it("limita quantidade e rejeita duração inválida", () => {
    expect(distributedKeyFrameTimestamps(3, 50).length).toBeLessThanOrEqual(12);
    expect(() => distributedKeyFrameTimestamps(0)).toThrow(/duração/i);
  });
});
