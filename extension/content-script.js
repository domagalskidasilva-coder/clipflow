(() => {
  if (window.__clipflowContextBridgeLoaded) return;
  window.__clipflowContextBridgeLoaded = true;
  let samplingState;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "clipflow-ping") { sendResponse({ ready: true }); return; }
    if (message?.type === "clipflow-collect") { sendResponse(collectContext(message.captureType, message.selection)); return; }
    if (message?.type === "clipflow-select-element") {
      void selectElement().then(sendResponse).catch((error) => sendResponse({ error: error.message }));
      return true;
    }
    if (message?.type === "clipflow-select-region") {
      void selectRegion().then(sendResponse).catch((error) => sendResponse({ error: error.message }));
      return true;
    }
    if (message?.type === "clipflow-video-sampling-start") {
      const video = primaryVideo();
      if (!video || !Number.isFinite(video.duration)) { sendResponse({ ok: false }); return; }
      samplingState = { ok: true, currentTime: video.currentTime, duration: video.duration, paused: video.paused, playbackRate: video.playbackRate };
      video.pause();
      showSamplingIndicator("ClipFlow está amostrando frames do vídeo…");
      sendResponse(samplingState);
      return;
    }
    if (message?.type === "clipflow-video-sample") {
      void seekPrimaryVideo(Number(message.timestampSeconds)).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: error.message }));
      return true;
    }
    if (message?.type === "clipflow-video-sampling-end") {
      void restorePrimaryVideo(message.state || samplingState).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
      return true;
    }
  });

  function collectContext(captureType, selection) {
    const page = {
      url: location.href,
      title: document.title || location.hostname,
      description: meta("description") || meta("og:description"),
      language: document.documentElement.lang || undefined,
      siteName: meta("og:site_name"),
      canonicalUrl: document.querySelector('link[rel="canonical"]')?.href || undefined,
      capturedAt: new Date().toISOString()
    };
    const links = Array.from(document.links).slice(0, 250).flatMap((link) => {
      try {
        const url = new URL(link.href, location.href);
        return /^https?:$/.test(url.protocol) ? [{ text: cleanText(link.textContent, 500), url: url.href }] : [];
      } catch { return []; }
    });
    const video = collectVideo();
    const selectedText = cleanText(window.getSelection()?.toString(), 20000) || undefined;
    return {
      page,
      pageText: cleanText(document.body?.innerText, 200000),
      selectedText,
      links,
      element: captureType === "element" ? selection : undefined,
      region: captureType === "region" ? selection : undefined,
      video: captureType === "video" || video ? video : undefined,
      viewport: { width: window.innerWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio || 1 }
    };
  }

  function collectVideo() {
    const video = primaryVideo();
    if (!video) return undefined;
    const transcript = [];
    for (const track of Array.from(video.textTracks || [])) {
      for (const cue of Array.from(track.cues || [])) {
        if (transcript.length >= 2000) break;
        transcript.push({ startSeconds: cue.startTime, endSeconds: cue.endTime, text: cleanText(cue.text, 1000) });
      }
    }
    let transcriptSource = transcript.length ? "html5_text_track" : undefined;
    if (!transcript.length) {
      const captions = Array.from(document.querySelectorAll(".ytp-caption-segment, [class*='caption' i], [data-testid*='caption' i]"))
        .map((item) => cleanText(item.textContent, 1000)).filter(Boolean).slice(0, 30);
      captions.forEach((text, index) => transcript.push({ startSeconds: video.currentTime + index * 2, endSeconds: video.currentTime + (index + 1) * 2, text }));
      if (captions.length) transcriptSource = "page_dom";
    }
    const source = safeHttpUrl(video.currentSrc || video.src);
    return {
      src: source,
      poster: safeHttpUrl(video.poster),
      currentTime: finite(video.currentTime, 0),
      duration: Number.isFinite(video.duration) ? video.duration : undefined,
      width: video.videoWidth || video.clientWidth || undefined,
      height: video.videoHeight || video.clientHeight || undefined,
      paused: video.paused,
      muted: video.muted,
      playbackRate: finite(video.playbackRate, 1),
      rect: rectContext(video.getBoundingClientRect()),
      transcript,
      transcriptSource
    };
  }

  function primaryVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    return videos.find((item) => !item.paused) || videos.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  }

  function seekPrimaryVideo(timestampSeconds) {
    return new Promise((resolve, reject) => {
      const video = primaryVideo();
      if (!video || !Number.isFinite(timestampSeconds)) { reject(new Error("Player não disponível.")); return; }
      const done = () => { clearTimeout(timer); video.removeEventListener("seeked", done); requestAnimationFrame(() => requestAnimationFrame(resolve)); };
      const timer = setTimeout(done, 1800);
      video.addEventListener("seeked", done, { once: true });
      try { video.currentTime = Math.max(0, Math.min(video.duration - 0.1, timestampSeconds)); } catch (error) { clearTimeout(timer); reject(error); }
    });
  }

  async function restorePrimaryVideo(state) {
    const video = primaryVideo();
    if (video && state) {
      await seekPrimaryVideo(Number(state.currentTime || 0)).catch(() => undefined);
      video.playbackRate = Number.isFinite(state.playbackRate) ? state.playbackRate : 1;
      if (!state.paused) await video.play().catch(() => undefined);
    }
    document.querySelector("#clipflow-sampling-indicator")?.remove();
    samplingState = undefined;
  }

  function showSamplingIndicator(text) {
    document.querySelector("#clipflow-sampling-indicator")?.remove();
    const indicator = document.createElement("div");
    indicator.id = "clipflow-sampling-indicator";
    indicator.textContent = text;
    Object.assign(indicator.style, { position: "fixed", zIndex: "2147483647", right: "12px", top: "12px", padding: "10px 13px", color: "#17211d", background: "#d9ef78", borderRadius: "9px", font: "700 12px Arial", boxShadow: "0 8px 28px #0005" });
    document.documentElement.append(indicator);
  }

  function selectElement() {
    return new Promise((resolve, reject) => {
      const overlay = document.createElement("div");
      const label = document.createElement("div");
      Object.assign(overlay.style, { position: "fixed", zIndex: "2147483646", pointerEvents: "none", border: "2px solid #d9ef78", background: "rgba(217,239,120,.12)", borderRadius: "4px", display: "none" });
      Object.assign(label.style, { position: "fixed", zIndex: "2147483647", left: "12px", top: "12px", padding: "9px 12px", color: "#fff", background: "#14211d", borderRadius: "8px", font: "600 12px Arial", boxShadow: "0 8px 24px #0005" });
      label.textContent = "ClipFlow: clique em um elemento · Esc cancela";
      document.documentElement.append(overlay, label);
      let current;
      const move = (event) => {
        current = event.target instanceof Element ? event.target : undefined;
        if (!current || current === overlay || current === label) return;
        const rect = current.getBoundingClientRect();
        Object.assign(overlay.style, { display: "block", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      };
      const click = (event) => {
        event.preventDefault(); event.stopPropagation();
        if (!current) return;
        const style = getComputedStyle(current);
        const rect = rectContext(current.getBoundingClientRect());
        cleanup();
        resolve({ selector: selectorFor(current), tagName: current.tagName, text: cleanText(current.textContent, 20000), html: cleanText(current.outerHTML, 100000), rect, computedStyle: pickStyle(style) });
      };
      const key = (event) => { if (event.key === "Escape") { cleanup(); reject(new Error("Seleção cancelada.")); } };
      const cleanup = () => { overlay.remove(); label.remove(); document.removeEventListener("mousemove", move, true); document.removeEventListener("click", click, true); document.removeEventListener("keydown", key, true); };
      document.addEventListener("mousemove", move, true); document.addEventListener("click", click, true); document.addEventListener("keydown", key, true);
    });
  }

  function selectRegion() {
    return new Promise((resolve, reject) => {
      const veil = document.createElement("div");
      const box = document.createElement("div");
      const label = document.createElement("div");
      Object.assign(veil.style, { position: "fixed", inset: "0", zIndex: "2147483645", cursor: "crosshair", background: "rgba(8,15,12,.18)" });
      Object.assign(box.style, { position: "fixed", zIndex: "2147483646", pointerEvents: "none", border: "2px solid #d9ef78", background: "rgba(217,239,120,.12)", display: "none" });
      Object.assign(label.style, { position: "fixed", zIndex: "2147483647", left: "12px", top: "12px", padding: "9px 12px", color: "#fff", background: "#14211d", borderRadius: "8px", font: "600 12px Arial" });
      label.textContent = "ClipFlow: arraste para selecionar · Esc cancela";
      document.documentElement.append(veil, box, label);
      let start;
      const down = (event) => { start = { x: event.clientX, y: event.clientY }; box.style.display = "block"; };
      const move = (event) => { if (!start) return; draw(start.x, start.y, event.clientX, event.clientY); };
      const up = (event) => {
        if (!start) return;
        const x = Math.min(start.x, event.clientX); const y = Math.min(start.y, event.clientY);
        const width = Math.abs(event.clientX - start.x); const height = Math.abs(event.clientY - start.y);
        if (width < 12 || height < 12) { cleanup(); reject(new Error("Selecione uma região maior.")); return; }
        cleanup(); resolve(rectContext({ x, y, width, height }));
      };
      const key = (event) => { if (event.key === "Escape") { cleanup(); reject(new Error("Seleção cancelada.")); } };
      const draw = (x1, y1, x2, y2) => Object.assign(box.style, { left: `${Math.min(x1, x2)}px`, top: `${Math.min(y1, y2)}px`, width: `${Math.abs(x2 - x1)}px`, height: `${Math.abs(y2 - y1)}px` });
      const cleanup = () => { veil.remove(); box.remove(); label.remove(); document.removeEventListener("keydown", key, true); };
      veil.addEventListener("mousedown", down); veil.addEventListener("mousemove", move); veil.addEventListener("mouseup", up); document.addEventListener("keydown", key, true);
    });
  }

  function rectContext(rect) { return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, devicePixelRatio: window.devicePixelRatio || 1 }; }
  function meta(name) { return document.querySelector(`meta[name="${CSS.escape(name)}"], meta[property="${CSS.escape(name)}"]`)?.content || undefined; }
  function cleanText(value, max) { return String(value || "").replace(/\0/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max); }
  function finite(value, fallback) { return Number.isFinite(value) ? value : fallback; }
  function safeHttpUrl(value) { try { const url = new URL(value, location.href); return /^https?:$/.test(url.protocol) ? url.href : undefined; } catch { return undefined; } }
  function selectorFor(element) { if (element.id) return `#${CSS.escape(element.id)}`; const classes = Array.from(element.classList).slice(0, 3).map((item) => `.${CSS.escape(item)}`).join(""); return `${element.tagName.toLowerCase()}${classes}`.slice(0, 1000); }
  function pickStyle(style) { return Object.fromEntries(["color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "lineHeight", "textAlign", "display", "position", "zIndex", "borderRadius", "padding", "margin"].map((key) => [key, style[key]])); }
})();
