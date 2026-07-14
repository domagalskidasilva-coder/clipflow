const PROTOCOL_VERSION = "1.0";
const DEFAULT_BASE_URL = "http://127.0.0.1:3000";
const QUEUE_KEY = "clipflowCaptureQueue";
const CONFIG_KEY = "clipflowConfig";
const RECENT_KEY = "clipflowRecentCaptures";

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("clipflow-retry", { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "clipflow-retry") void flushQueue();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  void handleMessage(message).then(sendResponse).catch((error) => sendResponse({ ok: false, error: publicError(error) }));
  return true;
});

async function handleMessage(message) {
  if (!message || typeof message !== "object") throw new Error("Mensagem inválida.");
  if (message.type === "pair") {
    const config = normalizeConfig(message.config);
    const result = await bridgeFetch("/api/bridge/v1/pair", { method: "POST", config });
    await chrome.storage.local.set({ [CONFIG_KEY]: config });
    await flushQueue();
    return { ok: true, result };
  }
  if (message.type === "status") {
    const config = await getConfig();
    const result = await bridgeFetch("/api/bridge/v1/handshake", { config });
    return { ok: true, result, config: { ...config, token: config.token ? "configured" : "" } };
  }
  if (message.type === "projects") {
    const config = await getConfig();
    const result = await bridgeFetch("/api/bridge/v1/projects", { config });
    return { ok: true, result };
  }
  if (message.type === "save-project") {
    const config = await getConfig();
    config.projectId = String(message.projectId || "");
    await chrome.storage.local.set({ [CONFIG_KEY]: config });
    return { ok: true };
  }
  if (message.type === "capture") return captureAndSend(message);
  if (message.type === "recent") {
    const stored = await chrome.storage.local.get([RECENT_KEY, QUEUE_KEY]);
    return { ok: true, recent: stored[RECENT_KEY] || [], queued: (stored[QUEUE_KEY] || []).length };
  }
  if (message.type === "flush") return { ok: true, result: await flushQueue() };
  throw new Error("Ação desconhecida.");
}

async function captureAndSend(message) {
  const config = await getConfig();
  if (!config.projectId) throw new Error("Escolha um projeto no popup.");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:\/\//.test(tab.url || "")) throw new Error("Abra uma página HTTP ou HTTPS para capturar.");
  await ensureContentScript(tab.id);
  const captureType = String(message.captureType || "page");
  let selection;
  if (captureType === "element") selection = await chrome.tabs.sendMessage(tab.id, { type: "clipflow-select-element" });
  if (captureType === "region") selection = await chrome.tabs.sendMessage(tab.id, { type: "clipflow-select-region" });
  if (selection?.error) throw new Error(selection.error);
  const context = await chrome.tabs.sendMessage(tab.id, { type: "clipflow-collect", captureType, selection });
  const rawScreenshotDataUrl = await captureVisibleTabWithRetry(tab.windowId, { format: "jpeg", quality: 72 });
  const focusRect = captureType === "region" ? selection : captureType === "element" ? selection?.rect : captureType === "video" ? context.video?.rect : undefined;
  const screenshot = await cropScreenshot(rawScreenshotDataUrl, focusRect, context.viewport);
  const keyframes = captureType === "video" && message.desiredAction !== "save_reference" && context.video
    ? await sampleVideoFrames(tab, context).catch(() => [])
    : [];
  const payload = {
    protocolVersion: PROTOCOL_VERSION,
    requestId: crypto.randomUUID(),
    projectId: config.projectId,
    captureType,
    desiredAction: String(message.desiredAction || "save_reference"),
    instruction: String(message.instruction || "").slice(0, 1000),
    rightsConfirmed: message.rightsConfirmed === true,
    ...context,
    screenshot: {
      dataUrl: screenshot.dataUrl,
      width: screenshot.width,
      height: screenshot.height,
      rect: captureType === "region" ? selection : captureType === "element" ? selection?.rect : undefined
    },
    keyframes
  };
  delete payload.viewport;
  try {
    const result = await bridgeFetch("/api/bridge/v1/captures", { method: "POST", body: payload, config, requestId: payload.requestId });
    await recordRecent({ id: payload.requestId, title: payload.page.title, type: captureType, state: "sent", at: new Date().toISOString(), workspaceUrl: result.workspaceUrl });
    return { ok: true, result };
  } catch (error) {
    if (isOfflineError(error)) {
      await enqueueCapture(payload);
      await recordRecent({ id: payload.requestId, title: payload.page.title, type: captureType, state: "queued", at: new Date().toISOString() });
      return { ok: true, queued: true };
    }
    throw error;
  }
}

async function sampleVideoFrames(tab, context) {
  const state = await chrome.tabs.sendMessage(tab.id, { type: "clipflow-video-sampling-start" });
  if (!state?.ok || !Number.isFinite(state.duration) || state.duration < 4) return [];
  const minimumDistance = Math.min(1.25, state.duration * 0.12);
  const candidates = [state.duration * 0.12, state.duration * 0.36, state.duration * 0.6, state.duration * 0.84]
    .map((time) => Math.max(0.2, Math.min(state.duration - 0.2, time)))
    .filter((time) => Math.abs(time - state.currentTime) > minimumDistance)
    .slice(0, 3);
  const frames = [];
  try {
    for (const timestampSeconds of candidates) {
      const sampled = await chrome.tabs.sendMessage(tab.id, { type: "clipflow-video-sample", timestampSeconds });
      if (!sampled?.ok) continue;
      // Chrome limits captureVisibleTab to two calls per second. The primary
      // screenshot immediately precedes this loop, so pace temporal samples
      // and retry a transient quota hit instead of discarding every frame.
      await delay(800);
      try {
        const rawDataUrl = await captureVisibleTabWithRetry(tab.windowId, { format: "jpeg", quality: 55 });
        const frame = await cropScreenshot(rawDataUrl, context.video?.rect, context.viewport);
        frames.push({ ...frame, timestampSeconds });
      } catch { /* Keep any frames already sampled. */ }
    }
  } finally {
    await chrome.tabs.sendMessage(tab.id, { type: "clipflow-video-sampling-end", state }).catch(() => undefined);
  }
  return frames;
}

async function captureVisibleTabWithRetry(windowId, options) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { return await chrome.tabs.captureVisibleTab(windowId, options); }
    catch (error) {
      lastError = error;
      if (attempt < 2) await delay(800);
    }
  }
  throw lastError;
}

function delay(milliseconds) { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }

async function cropScreenshot(dataUrl, rect, viewport) {
  const fullWidth = Math.max(1, Math.round(viewport.width * viewport.devicePixelRatio));
  const fullHeight = Math.max(1, Math.round(viewport.height * viewport.devicePixelRatio));
  if (!rect || typeof OffscreenCanvas === "undefined") return { dataUrl, width: fullWidth, height: fullHeight };
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const bitmap = await createImageBitmap(blob);
    const ratioX = bitmap.width / Math.max(1, rect.viewportWidth);
    const ratioY = bitmap.height / Math.max(1, rect.viewportHeight);
    const sourceX = Math.max(0, Math.round(rect.x * ratioX));
    const sourceY = Math.max(0, Math.round(rect.y * ratioY));
    const width = Math.max(1, Math.min(bitmap.width - sourceX, Math.round(rect.width * ratioX)));
    const height = Math.max(1, Math.min(bitmap.height - sourceY, Math.round(rect.height * ratioY)));
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d").drawImage(bitmap, sourceX, sourceY, width, height, 0, 0, width, height);
    bitmap.close();
    const output = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.78 });
    return { dataUrl: `data:image/jpeg;base64,${arrayBufferToBase64(await output.arrayBuffer())}`, width, height };
  } catch { return { dataUrl, width: fullWidth, height: fullHeight }; }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

async function ensureContentScript(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: "clipflow-ping" });
    if (response?.ready) return;
  } catch { /* Inject below. */ }
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content-script.js"] });
}

async function bridgeFetch(path, options = {}) {
  const config = options.config || await getConfig();
  if (!config.token) throw new Error("Cole o token local e faça o pareamento.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: options.method || "GET",
      headers: {
        "Authorization": `Bearer ${config.token}`,
        "X-ClipFlow-Protocol": PROTOCOL_VERSION,
        "X-ClipFlow-Extension-Id": chrome.runtime.id,
        ...(options.requestId ? { "X-ClipFlow-Request-Id": options.requestId } : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `ClipFlow respondeu HTTP ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally { clearTimeout(timer); }
}

async function flushQueue() {
  const config = await getConfig();
  if (!config.token) return { sent: 0, remaining: 0 };
  const stored = await chrome.storage.local.get(QUEUE_KEY);
  const queue = Array.isArray(stored[QUEUE_KEY]) ? stored[QUEUE_KEY] : [];
  const remaining = [];
  let sent = 0;
  for (const entry of queue) {
    if (entry.nextAttemptAt > Date.now()) { remaining.push(entry); continue; }
    try {
      const result = await bridgeFetch("/api/bridge/v1/captures", { method: "POST", body: entry.payload, config, requestId: entry.payload.requestId });
      sent += 1;
      await recordRecent({ id: entry.payload.requestId, title: entry.payload.page.title, type: entry.payload.captureType, state: "sent", at: new Date().toISOString(), workspaceUrl: result.workspaceUrl });
    } catch (error) {
      if (!isOfflineError(error) || entry.attempts >= 5) {
        await recordRecent({ id: entry.payload.requestId, title: entry.payload.page.title, type: entry.payload.captureType, state: "failed", at: new Date().toISOString() });
        continue;
      }
      remaining.push({ ...entry, attempts: entry.attempts + 1, nextAttemptAt: Date.now() + Math.min(15 * 60_000, 2 ** entry.attempts * 30_000) });
    }
  }
  await chrome.storage.local.set({ [QUEUE_KEY]: fitOfflineQueue(remaining) });
  return { sent, remaining: remaining.length };
}

async function enqueueCapture(payload) {
  const stored = await chrome.storage.local.get(QUEUE_KEY);
  const queue = Array.isArray(stored[QUEUE_KEY]) ? stored[QUEUE_KEY] : [];
  if (!queue.some((entry) => entry.payload.requestId === payload.requestId)) queue.push({ payload: compactOfflinePayload(payload), attempts: 1, nextAttemptAt: Date.now() + 30_000 });
  await chrome.storage.local.set({ [QUEUE_KEY]: fitOfflineQueue(queue) });
}

function compactOfflinePayload(payload) {
  const copy = structuredClone(payload);
  while ((copy.keyframes?.length || 0) > 0 && JSON.stringify(copy).length > 5_000_000) copy.keyframes.pop();
  if (JSON.stringify(copy).length > 5_000_000 && copy.screenshot) delete copy.screenshot;
  return copy;
}

function fitOfflineQueue(entries) {
  const queue = entries.slice(-3);
  while (queue.length > 1 && JSON.stringify(queue).length > 8_000_000) queue.shift();
  return queue;
}

async function recordRecent(item) {
  const stored = await chrome.storage.local.get(RECENT_KEY);
  const recent = Array.isArray(stored[RECENT_KEY]) ? stored[RECENT_KEY] : [];
  const merged = [item, ...recent.filter((entry) => entry.id !== item.id)].slice(0, 8);
  await chrome.storage.local.set({ [RECENT_KEY]: merged });
}

async function getConfig() {
  const stored = await chrome.storage.local.get(CONFIG_KEY);
  return normalizeConfig(stored[CONFIG_KEY] || {});
}

function normalizeConfig(value) {
  const baseUrl = String(value?.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, "");
  if (!["http://127.0.0.1:3000", "http://localhost:3000"].includes(baseUrl)) throw new Error("Use o endereço local do ClipFlow na porta 3000.");
  return { baseUrl, token: String(value?.token || "").trim(), projectId: String(value?.projectId || "") };
}

function isOfflineError(error) {
  return error?.name === "AbortError" || !Number.isInteger(error?.status) || error.status >= 500;
}

function publicError(error) {
  return error instanceof Error ? error.message.slice(0, 500) : "Falha inesperada na extensão.";
}
