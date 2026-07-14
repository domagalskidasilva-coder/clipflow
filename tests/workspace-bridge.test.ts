import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.sequential("ponte local extensão-app", () => {
  let directory: string;
  let originalDirectory: string | undefined;
  let dbModule: typeof import("@/lib/db");
  let bridge: typeof import("@/lib/workspace/bridge");
  const origin = `chrome-extension://${"a".repeat(32)}`;

  beforeAll(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipflow-bridge-"));
    originalDirectory = process.env.CLIPFLOW_DATA_DIR;
    process.env.CLIPFLOW_DATA_DIR = directory;
    dbModule = await import("@/lib/db");
    bridge = await import("@/lib/workspace/bridge");
  });

  afterAll(() => {
    dbModule.database().close();
    fs.rmSync(directory, { recursive: true, force: true });
    if (originalDirectory === undefined) delete process.env.CLIPFLOW_DATA_DIR; else process.env.CLIPFLOW_DATA_DIR = originalDirectory;
  });

  function request(token: string, requestOrigin = origin): Request {
    return new Request("http://127.0.0.1:3000/api/bridge/v1/handshake", { headers: { Origin: requestOrigin, Authorization: `Bearer ${token}`, "X-ClipFlow-Protocol": "1.0" } });
  }

  function serviceWorkerRequest(token: string, extensionId: string, requestOrigin?: string): Request {
    const headers = new Headers({ Authorization: `Bearer ${token}`, "X-ClipFlow-Protocol": "1.0", "X-ClipFlow-Extension-Id": extensionId });
    if (requestOrigin !== undefined) headers.set("Origin", requestOrigin);
    return new Request("http://127.0.0.1:3000/api/bridge/v1/handshake", { headers });
  }

  it("gera token privado, exige pareamento e reflete somente a origem exata", () => {
    const token = bridge.bridgeToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.statSync(path.join(directory, "extension-token")).mode & 0o077).toBe(0);
    expect(() => bridge.authorizeBridgeRequest(request(token))).toThrow(/pareada/i);
    expect(bridge.authorizeBridgeRequest(request(token), { pairing: true })).toMatchObject({ origin, protocolVersion: "1.0" });
    expect(bridge.authorizeBridgeRequest(request(token))).toMatchObject({ origin });
    expect(bridge.bridgeCorsHeaders(origin)).toMatchObject({ "Access-Control-Allow-Origin": origin, Vary: "Origin" });
    expect(bridge.bridgeFailureHeaders(origin)).toMatchObject({ "Access-Control-Allow-Origin": origin });
    expect(bridge.bridgeFailureHeaders("https://evil.example", true)).not.toHaveProperty("Access-Control-Allow-Origin");
    expect(bridge.listBridgeOrigins()).toHaveLength(1);
  });

  it("rejeita token, protocolo, origem e destino não locais", () => {
    const token = bridge.bridgeToken();
    expect(() => bridge.authorizeBridgeRequest(request("0".repeat(64)))).toThrow(/token/i);
    const wrongProtocol = new Request("http://127.0.0.1:3000/api/bridge/v1/handshake", { headers: { Origin: origin, Authorization: `Bearer ${token}`, "X-ClipFlow-Protocol": "9.0" } });
    expect(() => bridge.authorizeBridgeRequest(wrongProtocol)).toThrow(/protocolo/i);
    expect(() => bridge.authorizeBridgeRequest(request(token, "https://evil.example"))).toThrow(/origem/i);
    expect(() => bridge.authorizeBridgeRequest(serviceWorkerRequest(token, "z".repeat(32)))).toThrow(/origem/i);
    expect(() => bridge.authorizeBridgeRequest(serviceWorkerRequest(token, "b".repeat(32), "https://evil.example"))).toThrow(/origem/i);
    const remote = new Request("http://192.168.1.10:3000/api/bridge/v1/handshake", { headers: { Origin: origin, Authorization: `Bearer ${token}`, "X-ClipFlow-Protocol": "1.0" } });
    expect(() => bridge.authorizeBridgeRequest(remote)).toThrow(/locais/i);
  });

  it("usa o runtime ID quando o Chrome omite ou neutraliza o Origin", () => {
    const token = bridge.bridgeToken();
    const extensionId = "b".repeat(32);
    const derivedOrigin = `chrome-extension://${extensionId}`;
    expect(bridge.authorizeBridgeRequest(serviceWorkerRequest(token, extensionId), { pairing: true })).toMatchObject({ origin: derivedOrigin });
    expect(bridge.authorizeBridgeRequest(serviceWorkerRequest(token, extensionId, "null"))).toMatchObject({ origin: derivedOrigin });
  });

  it("aceita aliases equivalentes de loopback no app e rejeita origens externas", () => {
    const localAliases = [
      new Request("http://localhost:3000/api/workspace/commands", { headers: { Origin: "http://127.0.0.1:3000" } }),
      new Request("http://127.0.0.1:3000/api/workspace/commands", { headers: { Origin: "http://localhost:3000" } }),
      new Request("http://[::1]:3000/api/workspace/commands", { headers: { Origin: "http://localhost:3000" } }),
    ];
    for (const localRequest of localAliases) expect(() => bridge.assertSameOriginAppRequest(localRequest)).not.toThrow();

    const wrongPort = new Request("http://localhost:3000/api/workspace/commands", { headers: { Origin: "http://127.0.0.1:3001" } });
    const wrongProtocol = new Request("http://localhost:3000/api/workspace/commands", { headers: { Origin: "https://localhost:3000" } });
    const external = new Request("http://localhost:3000/api/workspace/commands", { headers: { Origin: "https://evil.example" } });
    expect(() => bridge.assertSameOriginAppRequest(wrongPort)).toThrow(/origem/i);
    expect(() => bridge.assertSameOriginAppRequest(wrongProtocol)).toThrow(/origem/i);
    expect(() => bridge.assertSameOriginAppRequest(external)).toThrow(/origem/i);
  });

  it("aplica rate limit por origem e permite revogação", () => {
    const token = bridge.bridgeToken();
    bridge.authorizeBridgeRequest(request(token), { rateLimit: 100 });
    expect(() => bridge.authorizeBridgeRequest(request(token), { rateLimit: 1 })).toThrow(/limite/i);
    expect(bridge.revokeBridgeOrigin(origin)).toBe(true);
    expect(bridge.bridgeFailureHeaders(origin)).not.toHaveProperty("Access-Control-Allow-Origin");
    expect(bridge.bridgeFailureHeaders(origin, true)).toMatchObject({ "Access-Control-Allow-Origin": origin });
    expect(() => bridge.authorizeBridgeRequest(request(token))).toThrow(/pareada/i);
  });
});
