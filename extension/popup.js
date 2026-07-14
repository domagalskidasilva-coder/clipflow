const elements = {
  status: document.querySelector("#status"), token: document.querySelector("#token"), pair: document.querySelector("#pair"), project: document.querySelector("#project"), instruction: document.querySelector("#instruction"), rights: document.querySelector("#rights"), message: document.querySelector("#message"), recent: document.querySelector("#recent"), queue: document.querySelector("#queue"), open: document.querySelector("#open-workspace")
};

void initialize();

elements.pair.addEventListener("click", async () => {
  await busy(async () => {
    const response = await send({ type: "pair", config: { baseUrl: "http://127.0.0.1:3000", token: elements.token.value } });
    if (!response.ok) throw new Error(response.error);
    show("Extensão pareada com o app local.");
    await refreshConnection();
  });
});

elements.project.addEventListener("change", () => void send({ type: "save-project", projectId: elements.project.value }));

document.querySelectorAll("[data-capture]").forEach((button) => button.addEventListener("click", async () => {
  if (button.dataset.capture === "video" && !elements.rights.checked) { show("Confirme que você pode analisar esta mídia.", true); return; }
  await busy(async () => {
    show(button.dataset.capture === "element" || button.dataset.capture === "region" ? "Faça a seleção na página…" : "Capturando contexto…");
    const response = await send({ type: "capture", captureType: button.dataset.capture, desiredAction: button.dataset.action, instruction: elements.instruction.value, rightsConfirmed: elements.rights.checked });
    if (!response.ok) throw new Error(response.error);
    show(response.queued ? "App offline: captura protegida na fila local." : "Captura enviada ao Workspace.");
    await loadRecent();
  });
}));

elements.open.addEventListener("click", async () => {
  const projectId = elements.project.value;
  await chrome.tabs.create({ url: `http://127.0.0.1:3000/workspace${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}` });
});

async function initialize() {
  await loadRecent();
  await refreshConnection().catch(() => setStatus(false));
}

async function refreshConnection() {
  const status = await send({ type: "status" });
  if (!status.ok) { setStatus(false); throw new Error(status.error); }
  setStatus(true);
  const projects = await send({ type: "projects" });
  if (!projects.ok) throw new Error(projects.error);
  const configuredProjectId = status.config?.projectId || "";
  const selected = projects.result.projects.some((project) => project.id === configuredProjectId)
    ? configuredProjectId
    : projects.result.projects[0]?.id || "";
  const items = projects.result.projects.length
    ? projects.result.projects.map((project) => option(project.id, project.name, project.id === selected))
    : [option("", "Crie um projeto no ClipFlow", true)];
  elements.project.replaceChildren(...items);
  elements.project.disabled = projects.result.projects.length === 0;
  if (selected && selected !== configuredProjectId) await send({ type: "save-project", projectId: selected });
}

async function loadRecent() {
  const response = await send({ type: "recent" });
  if (!response.ok) return;
  elements.queue.textContent = response.queued ? `${response.queued} na fila` : "";
  elements.recent.replaceChildren(...(response.recent.length ? response.recent.map((item) => {
    const li = document.createElement("li"); const title = document.createElement(item.workspaceUrl ? "button" : "span"); const state = document.createElement("small");
    title.textContent = item.title; title.title = item.title; state.textContent = item.state;
    if (item.workspaceUrl) { title.className = "recent-link"; title.addEventListener("click", () => void chrome.tabs.create({ url: item.workspaceUrl })); }
    li.append(title, state); return li;
  }) : [emptyItem()]));
}

async function busy(action) {
  const buttons = Array.from(document.querySelectorAll("button"));
  buttons.forEach((button) => { button.disabled = true; });
  try { await action(); } catch (error) { show(error.message || "Falha inesperada.", true); } finally { buttons.forEach((button) => { button.disabled = false; }); }
}

function send(message) { return chrome.runtime.sendMessage(message); }
function setStatus(online) { elements.status.textContent = online ? "conectado" : "offline"; elements.status.className = `status ${online ? "online" : "offline"}`; }
function show(message, error = false) { elements.message.textContent = message; elements.message.className = error ? "error" : ""; }
function option(value, label, selected) { const item = document.createElement("option"); item.value = value; item.textContent = label; item.selected = selected; return item; }
function emptyItem() { const item = document.createElement("li"); item.className = "empty"; item.textContent = "Nenhuma captura ainda"; return item; }
