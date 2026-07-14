import { describe, expect, it } from "vitest";
import { readJsonBody } from "@/lib/http";

describe("readJsonBody", () => {
  it("lê JSON dentro do limite", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ok: true }),
    });
    await expect(readJsonBody(request, 1_024)).resolves.toEqual({ ok: true });
  });

  it("rejeita content type diferente", async () => {
    const request = new Request("http://localhost/api", { method: "POST", body: "{}" });
    await expect(readJsonBody(request, 1_024)).rejects.toMatchObject({ status: 415 });
  });

  it("rejeita JSON malformado", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid",
    });
    await expect(readJsonBody(request, 1_024)).rejects.toMatchObject({ status: 400 });
  });

  it("interrompe corpos acima do limite", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: "x".repeat(200) }),
    });
    await expect(readJsonBody(request, 32)).rejects.toMatchObject({ status: 413 });
  });
});
