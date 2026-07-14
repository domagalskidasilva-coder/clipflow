import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Chrome Context Bridge", () => {
  it("usa Manifest V3 e permissões locais mínimas", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "extension", "manifest.json"), "utf8")) as { manifest_version: number; version: string; permissions: string[]; host_permissions: string[]; background: { service_worker: string }; commands: Record<string, { suggested_key: { default: string } }> };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.version).toBe("0.1.2");
    expect(manifest.background.service_worker).toBe("service-worker.js");
    expect(manifest.commands._execute_action.suggested_key.default).toBe("Ctrl+Shift+Y");
    expect(manifest.permissions).toEqual(expect.arrayContaining(["activeTab", "scripting", "storage", "alarms"]));
    expect(manifest.permissions).not.toContain("downloads");
    expect(manifest.host_permissions).toEqual(["http://127.0.0.1:3000/*", "http://localhost:3000/*"]);
    expect(manifest.host_permissions).not.toContain("<all_urls>");
  });

  it("diferencia análise de página, persistência simples e só salva um pareamento válido", () => {
    const popup = fs.readFileSync(path.join(process.cwd(), "extension", "popup.html"), "utf8");
    const worker = fs.readFileSync(path.join(process.cwd(), "extension", "service-worker.js"), "utf8");
    expect(popup).toContain('data-capture="page" data-action="analyze"');
    expect(popup).toContain('data-capture="page" data-action="save_reference"');
    expect(worker.indexOf('bridgeFetch("/api/bridge/v1/pair"')).toBeLessThan(worker.indexOf("chrome.storage.local.set({ [CONFIG_KEY]: config })"));
  });

  it("persiste o projeto padrão e respeita o limite de screenshots do Chrome", () => {
    const popup = fs.readFileSync(path.join(process.cwd(), "extension", "popup.js"), "utf8");
    const worker = fs.readFileSync(path.join(process.cwd(), "extension", "service-worker.js"), "utf8");
    expect(popup).toContain("selected !== configuredProjectId");
    expect(popup).toContain('send({ type: "save-project", projectId: selected })');
    expect(worker).toContain("captureVisibleTabWithRetry(tab.windowId, { format: \"jpeg\", quality: 72 })");
    expect(worker).toContain("state.duration * 0.84");
    expect(worker).toContain("await delay(800)");
  });
});
