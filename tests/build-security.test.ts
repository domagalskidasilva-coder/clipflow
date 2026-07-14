import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("production build privacy", () => {
  it("never traces local data or media into deployable route artifacts", () => {
    const excluded = nextConfig.outputFileTracingExcludes?.["/*"] ?? [];

    expect(excluded).toEqual(expect.arrayContaining([
      ".clipflow-data/**/*",
      ".clipflow-media/**/*",
    ]));
  });
});
