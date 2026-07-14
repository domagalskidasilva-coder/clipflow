import { describe, expect, it } from "vitest";
import { BLUEPRINT_SCHEMA_VERSION, type BrowserCaptureInput } from "@/lib/workspace/contracts";
import { parseBlueprintDocument, parseBrowserCapture } from "@/lib/workspace/validation";
import { blueprintFixture, captureFixture } from "@/tests/workspace-fixtures";

describe("contratos do AI Workspace", () => {
  it("normaliza uma captura tipada e limita CSS ao allowlist", () => {
    const fixture = captureFixture() as BrowserCaptureInput & { element: Record<string, unknown> };
    fixture.captureType = "element";
    fixture.element = { tagName: "div", text: "Hook", html: "<div>Hook</div>", rect: { x: 0, y: 100, width: 300, height: 80, viewportWidth: 400, viewportHeight: 800, devicePixelRatio: 1 }, computedStyle: { color: "red", backgroundImage: "url(secret)", fontWeight: "800" } };
    const parsed = parseBrowserCapture(fixture);
    expect(parsed.protocolVersion).toBe("1.0");
    expect(parsed.element?.computedStyle).toEqual({ color: "red", fontWeight: "800" });
    expect(parsed.video?.transcript[0].text).toContain("erro");
  });

  it("rejeita versão incompatível, URL não HTTP e captura incompleta", () => {
    expect(() => parseBrowserCapture({ ...captureFixture(), protocolVersion: "2.0" })).toThrow(/protocolo/i);
    expect(() => parseBrowserCapture({ ...captureFixture(), page: { ...captureFixture().page, url: "file:///etc/passwd" } })).toThrow(/HTTP/i);
    expect(() => parseBrowserCapture({ ...captureFixture(), captureType: "region", region: undefined })).toThrow(/contexto exigido/i);
  });

  it("valida um blueprint executável com zonas totalizando o canvas", () => {
    const parsed = parseBlueprintDocument(blueprintFixture());
    expect(parsed.schema).toBe(BLUEPRINT_SCHEMA_VERSION);
    expect(parsed.zones.reduce((sum, zone) => sum + zone.height_ratio, 0)).toBeCloseTo(1);
    expect(parsed.rollback).toEqual({ supported: true, strategy: "pipeline_snapshot" });
  });

  it("rejeita zonas inconsistentes e rollback não suportado", () => {
    const invalidZones = blueprintFixture();
    invalidZones.zones[2].height_ratio = 0.2;
    expect(() => parseBlueprintDocument(invalidZones)).toThrow(/100%/i);
    const invalidRollback = { ...blueprintFixture(), rollback: { supported: false, strategy: "none" } };
    expect(() => parseBlueprintDocument(invalidRollback)).toThrow(/rollback/i);
  });
});
