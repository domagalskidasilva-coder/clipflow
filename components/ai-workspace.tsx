"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { CheckIcon, ClockIcon, PlayIcon, PlusIcon, ProjectsIcon, SparkIcon, WandIcon } from "@/components/icons";
import type { WorkspaceBlueprint } from "@/lib/workspace/contracts";
import type { WorkspaceState } from "@/lib/workspace/store";

interface ProjectSummary {
  id: string;
  name: string;
  status: string;
  sourceName: string;
  pipelineMode: string;
  activeBlueprintId?: string;
  activePipelineVersionId?: string;
  updatedAt: string;
}

interface StateResponse { projects: ProjectSummary[]; state: WorkspaceState | null; error?: string }

type WorkspaceView = "flow" | "session" | "references" | "blueprints" | "patterns" | "memories" | "tasks" | "artifacts" | "history" | "agents" | "settings";

export function AIWorkspace({ initialProjectId, initialReferenceId, initialSessionId }: { initialProjectId?: string; initialReferenceId?: string; initialSessionId?: string }) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<WorkspaceView>("flow");
  const [referenceId, setReferenceId] = useState(initialReferenceId ?? "");
  const [analysisId, setAnalysisId] = useState("");
  const [blueprintId, setBlueprintId] = useState("");
  const [blueprintJson, setBlueprintJson] = useState("");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [bridge, setBridge] = useState<{ token: string; origins: Array<{ origin: string; lastSeenAt: string }> } | null>(null);
  const [tokenVisible, setTokenVisible] = useState(false);

  const load = useCallback(async (requestedProjectId?: string, preferredReferenceId?: string, requestedSessionId?: string) => {
    const selected = requestedProjectId ?? "";
    const params = new URLSearchParams();
    if (selected) params.set("projectId", selected);
    if (requestedSessionId) params.set("sessionId", requestedSessionId);
    try {
      const response = await fetch(`/api/workspace${params.size ? `?${params}` : ""}`, { cache: "no-store" });
      const data = await response.json() as StateResponse;
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar o AI Workspace.");
      setProjects(data.projects);
      setState(data.state);
      const actualProjectId = data.state?.session.projectId ?? data.projects[0]?.id ?? "";
      setProjectId(actualProjectId);
      if (data.state) {
        const nextReferenceId = preferredReferenceId && data.state.references.some((item) => item.id === preferredReferenceId) ? preferredReferenceId : data.state.session.activeReferenceId ?? data.state.references[0]?.id ?? "";
        const nextAnalysisId = data.state.analyses.find((item) => item.referenceId === nextReferenceId)?.id ?? "";
        const nextBlueprint = data.state.blueprints.find((item) => item.id === data.state!.session.activeBlueprintId) ?? data.state.blueprints.find((item) => item.analysisId === nextAnalysisId) ?? data.state.blueprints[0];
        setReferenceId(nextReferenceId);
        setAnalysisId(nextAnalysisId);
        setBlueprintId(nextBlueprint?.id ?? "");
        setBlueprintJson(nextBlueprint ? JSON.stringify(nextBlueprint.document, null, 2) : "");
      } else {
        setReferenceId("");
        setAnalysisId("");
        setBlueprintId("");
        setBlueprintJson("");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBridge = useCallback(async (revealToken = true, quiet = false) => {
    try {
      const response = await fetch("/api/workspace/bridge", { cache: "no-store" });
      const data = await response.json() as { token?: string; origins?: Array<{ origin: string; lastSeenAt: string }>; error?: string };
      if (!response.ok || !data.token) throw new Error(data.error || "Token indisponível.");
      setBridge({ token: data.token, origins: data.origins ?? [] });
      if (revealToken) setTokenVisible(true);
    } catch (cause) {
      if (!quiet) setError(cause instanceof Error ? cause.message : "Não foi possível obter o token.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(initialProjectId, initialReferenceId, initialSessionId).catch((cause) => setError(cause instanceof Error ? cause.message : "Falha ao carregar.")), 0);
    return () => window.clearTimeout(timer);
  }, [initialProjectId, initialReferenceId, initialSessionId, load]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadBridge(false, true), 0);
    return () => window.clearTimeout(timer);
  }, [loadBridge]);

  const hasActiveTask = state?.tasks.some((task) => task.status === "QUEUED" || task.status === "RUNNING") ?? false;
  useEffect(() => {
    if (!hasActiveTask || !projectId) return;
    const timer = window.setInterval(() => void load(projectId, referenceId, state?.session.id).catch(() => undefined), 2_000);
    return () => window.clearInterval(timer);
  }, [hasActiveTask, load, projectId, referenceId, state?.session.id]);

  const reference = state?.references.find((item) => item.id === referenceId);
  const analysis = state?.analyses.find((item) => item.id === analysisId) ?? state?.analyses.find((item) => item.referenceId === referenceId);
  const blueprint = state?.blueprints.find((item) => item.id === blueprintId) ?? state?.blueprints.find((item) => item.analysisId === analysis?.id);
  const preview = state?.previews.find((item) => item.blueprintId === blueprint?.id && item.blueprintVersion === blueprint.version);
  const activePipeline = state?.pipelineVersions.find((item) => item.status === "APPLIED" && item.blueprintId === blueprint?.id);
  const evaluation = state?.evaluations.find((item) => item.pipelineVersionId === activePipeline?.id && item.status === "COMPLETED");
  const project = projects.find((item) => item.id === projectId);
  const deepTask = state?.tasks.find((task) => task.kind === "DEEP_REFERENCE_ANALYSIS" && task.targetId === reference?.id && (task.status === "QUEUED" || task.status === "RUNNING"));

  async function action(label: string, url: string, options: RequestInit = {}) {
    setBusy(label); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method: "POST", ...options });
      const data = await response.json() as Record<string, unknown> & { error?: string };
      if (!response.ok) throw new Error(data.error || "A ação não foi concluída.");
      const returnedBlueprint = data.blueprint as WorkspaceBlueprint | undefined;
      if (returnedBlueprint) { setBlueprintId(returnedBlueprint.id); setBlueprintJson(JSON.stringify(returnedBlueprint.document, null, 2)); }
      const returnedAnalysis = data.analysis as { id?: string } | undefined;
      if (returnedAnalysis?.id) setAnalysisId(returnedAnalysis.id);
      setNotice(label);
      await load(projectId, referenceId);
      return data;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha inesperada.");
      return undefined;
    } finally { setBusy(""); }
  }

  async function saveBlueprint() {
    if (!blueprint) return;
    let document: unknown;
    try { document = JSON.parse(blueprintJson); } catch { setError("O editor contém JSON inválido."); return; }
    setBusy("Salvando nova revisão"); setError("");
    try {
      const response = await fetch(`/api/workspace/blueprints/${blueprint.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ document, reason: "Edição manual no AI Workspace" }) });
      const data = await response.json() as { blueprint?: WorkspaceBlueprint; error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar a revisão.");
      setNotice(`Blueprint atualizado para v${data.blueprint?.version}.`);
      await load(projectId, referenceId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao salvar."); } finally { setBusy(""); }
  }

  async function sendCommand() {
    if (!state || !instruction.trim()) return;
    const result = await action("Comando processado", "/api/workspace/commands", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, sessionId: state.session.id, instruction, referenceId: reference?.id, analysisId: analysis?.id, blueprintId: blueprint?.id }) });
    if (result) {
      const response = result.response as { content?: string } | undefined;
      setNotice(response?.content || "Comando processado.");
      setInstruction("");
      setView("session");
    }
  }

  function selectReference(nextReferenceId: string) {
    if (!state) return;
    const linkedAnalysis = state.analyses.find((candidate) => candidate.referenceId === nextReferenceId);
    const linkedBlueprint = state.blueprints.find((candidate) => candidate.analysisId === linkedAnalysis?.id);
    setReferenceId(nextReferenceId);
    setAnalysisId(linkedAnalysis?.id ?? "");
    setBlueprintId(linkedBlueprint?.id ?? "");
    setBlueprintJson(linkedBlueprint ? JSON.stringify(linkedBlueprint.document, null, 2) : "");
    setView("flow");
  }

  function selectBlueprint(nextBlueprintId: string) {
    if (!state) return;
    const nextBlueprint = state.blueprints.find((candidate) => candidate.id === nextBlueprintId);
    if (!nextBlueprint) return;
    const linkedAnalysis = state.analyses.find((candidate) => candidate.id === nextBlueprint.analysisId);
    setBlueprintId(nextBlueprint.id);
    setAnalysisId(nextBlueprint.analysisId);
    setReferenceId(linkedAnalysis?.referenceId ?? "");
    setBlueprintJson(JSON.stringify(nextBlueprint.document, null, 2));
    setView("flow");
  }

  async function createSession() {
    if (!projectId) return;
    const title = `Sessão ${new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
    const result = await action("Nova sessão criada", "/api/workspace/sessions", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, title }),
    });
    const session = result?.session as { id?: string } | undefined;
    if (session?.id) {
      await load(projectId, referenceId, session.id);
      setView("session");
    }
  }

  async function activateSession(sessionId: string) {
    const result = await action("Sessão ativada", `/api/workspace/sessions/${sessionId}/activate`);
    if (result) {
      await load(projectId, referenceId, sessionId);
      setView("session");
    }
  }

  async function revokeOrigin(origin: string) {
    try {
      const response = await fetch("/api/workspace/bridge", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origin }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível revogar a extensão.");
      setBridge(null);
      setTokenVisible(false);
      setNotice("Origem da extensão revogada.");
      await loadBridge(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao revogar."); }
  }

  const stages = [
    { label: "Referência", done: Boolean(reference) },
    { label: "Análise", done: analysis?.status === "COMPLETED" },
    { label: "Blueprint", done: Boolean(blueprint) },
    { label: "Preview", done: Boolean(preview) },
    { label: "Aprovação", done: blueprint?.status === "APPROVED" || blueprint?.status === "APPLIED" },
    { label: "Pipeline", done: blueprint?.status === "APPLIED" },
  ];

  if (loading) return <div className="workspace-loading"><span><SparkIcon /></span><strong>Preparando o AI Workspace…</strong></div>;

  if (!state && !projects.length) return (
    <div className="workspace-loading workspace-no-projects">
      <span><SparkIcon /></span>
      <strong>{error || "Crie um projeto para abrir o AI Workspace."}</strong>
      <Link className="primary-button" href="/new">Criar primeiro projeto</Link>
    </div>
  );

  return (
    <div className="ai-workspace">
      <header className="workspace-toolbar">
        <div className="workspace-title">
          <span className="workspace-kicker">AI Workspace</span>
          <h1>Laboratório de referências</h1>
          <p>{project?.name ?? "Selecione um projeto para começar"}</p>
        </div>
        <div className="workspace-plan" aria-label="Progresso do fluxo">{stages.map((stage, index) => <span className={stage.done ? "done" : ""} key={stage.label}><b>{stage.done ? "✓" : index + 1}</b>{stage.label}</span>)}</div>
        <div className="workspace-toolbar-actions"><span className={`workspace-connection ${bridge?.origins.length ? "online" : ""}`}>{bridge?.origins.length ? "Extensão conectada" : "Extensão não pareada"}</span>{projectId && <Link href={`/projects/${projectId}`} className="workspace-link">Abrir projeto</Link>}</div>
      </header>

      <nav className="workspace-view-tabs" aria-label="Áreas do Workspace">
        {([
          ["flow", "Fluxo"], ["session", "Sessão"], ["tasks", "Tarefas"], ["artifacts", "Artefatos"], ["history", "Histórico"], ["settings", "Configurações"],
        ] as Array<[WorkspaceView, string]>).map(([id, label]) => <button className={view === id ? "active" : ""} key={id} onClick={() => setView(id)} type="button">{label}</button>)}
      </nav>

      {(error || notice) && <div className={error ? "workspace-alert error" : "workspace-alert success"} role="status">{error || notice}<button type="button" onClick={() => { setError(""); setNotice(""); }}>×</button></div>}

      <div className="workspace-grid">
        <aside className="workspace-explorer">
          <div className="workspace-pane-title"><ProjectsIcon /><strong>Explorador</strong></div>
          <label className="workspace-project-select">Projeto<select value={projectId} onChange={(event) => { setProjectId(event.target.value); setReferenceId(""); setAnalysisId(""); setBlueprintId(""); setView("flow"); setLoading(true); void load(event.target.value).catch((cause) => setError(cause instanceof Error ? cause.message : "Falha ao carregar.")); }}>{projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <ExplorerGroup active={view === "session"} title="Sessões" count={state?.sessions.length ?? 0} empty="Nenhuma sessão." onOpen={() => setView("session")} action={<button aria-label="Criar sessão" disabled={Boolean(busy)} onClick={() => void createSession()} type="button"><PlusIcon /></button>}>
            {state?.sessions.map((item) => <button className={item.id === state.session.id ? "explorer-item active" : "explorer-item"} onClick={() => void activateSession(item.id)} type="button" key={item.id}><span className={`item-dot ${item.status === "ACTIVE" ? "completed" : ""}`} /><span><strong>{item.title}</strong><small>{item.status === "ACTIVE" ? "ativa" : "arquivada"} · {new Date(item.updatedAt).toLocaleDateString("pt-BR")}</small></span></button>)}
          </ExplorerGroup>
          <ExplorerGroup active={view === "references"} title="Referências" count={state?.references.length ?? 0} empty="Envie uma página pela extensão." onOpen={() => setView("references")}>
            {state?.references.map((item) => <button className={item.id === reference?.id ? "explorer-item active" : "explorer-item"} onClick={() => selectReference(item.id)} type="button" key={item.id}><span className={`item-dot ${item.status.toLowerCase()}`} /><span><strong>{item.title}</strong><small>{item.kind} · {item.platform ?? "web"}</small></span></button>)}
          </ExplorerGroup>
          <ExplorerGroup active={view === "blueprints"} title="Blueprints" count={state?.blueprints.length ?? 0} empty="Crie a partir de uma análise." onOpen={() => setView("blueprints")}>
            {state?.blueprints.map((item) => <button className={item.id === blueprint?.id ? "explorer-item active" : "explorer-item"} onClick={() => selectBlueprint(item.id)} type="button" key={item.id}><span className={`item-dot ${item.status.toLowerCase()}`} /><span><strong>{item.name}</strong><small>v{item.version} · {item.status.toLowerCase()}</small></span></button>)}
          </ExplorerGroup>
          <ExplorerGroup active={view === "patterns"} title="Padrões" count={state?.patterns.length ?? 0} empty="Nenhum padrão candidato." onOpen={() => setView("patterns")}>
            {state?.patterns.slice(0, 5).map((item) => <div className="explorer-item static" key={item.id}><span className="item-dot candidate" /><span><strong>{item.name}</strong><small>{Math.round(item.confidence * 100)}% · {item.status.toLowerCase()}</small></span></div>)}
          </ExplorerGroup>
          <ExplorerGroup active={view === "memories"} title="Memória" count={state?.memories.length ?? 0} empty="Decisões aparecerão aqui." onOpen={() => setView("memories")}>
            {state?.memories.slice(0, 5).map((item) => <div className="explorer-item static" key={item.id}><span className="item-icon">◇</span><span><strong>{item.title}</strong><small>{item.level.toLowerCase()}</small></span></div>)}
          </ExplorerGroup>
          <ExplorerGroup active={view === "tasks"} title="Tarefas" count={state?.tasks.length ?? 0} empty="Nenhuma tarefa registrada." onOpen={() => setView("tasks")} />
          <ExplorerGroup active={view === "artifacts"} title="Artefatos" count={state?.artifacts.length ?? 0} empty="Nenhum artefato gerado." onOpen={() => setView("artifacts")} />
          <ExplorerGroup active={view === "history"} title="Auditoria" count={state?.audit.length ?? 0} empty="Nenhuma ação registrada." onOpen={() => setView("history")} />
          <ExplorerGroup active={view === "agents"} title="Agentes" count={3} empty="" onOpen={() => setView("agents")} />
          <ExplorerGroup active={view === "settings"} title="Configurações" count={1} empty="" onOpen={() => setView("settings")} />
        </aside>

        <main className="workspace-canvas">
          {view !== "flow" && state ? <WorkspaceCollection view={view} state={state} connected={Boolean(bridge?.origins.length)} onActivateSession={(id) => void activateSession(id)} onCreateSession={() => void createSession()} onOpenBlueprint={selectBlueprint} onOpenReference={selectReference} onToken={() => void loadBridge()} /> : !reference ? <WorkspaceEmpty connected={Boolean(bridge?.origins.length)} onToken={() => void loadBridge()} /> : <>
            <section className="reference-header">
              <div><span className="reference-source">{reference.platform ?? "web"} · {reference.kind}</span><h1>{reference.title}</h1><a href={reference.sourceUrl} target="_blank" rel="noreferrer">{reference.sourceUrl}</a></div>
              <div className="reference-actions">
                <button disabled={Boolean(busy)} onClick={() => void action("Análise concluída", `/api/workspace/references/${reference.id}/analyze`)} type="button"><WandIcon />{analysis ? "Rever análise" : "Analisar referência"}</button>
                {analysis?.status === "COMPLETED" && !blueprint && <button className="primary" disabled={Boolean(busy)} onClick={() => void action("Blueprint criado", `/api/workspace/analyses/${analysis.id}/blueprint`)} type="button"><PlusIcon />Criar blueprint</button>}
              </div>
            </section>

            {analysis?.result ? <section className="analysis-dashboard">
              {deepTask && <div className="deep-analysis-banner"><span className="spinner" /><div><strong>Análise multimodal em segundo plano</strong><small>{deepTask.stage}</small></div><b>{deepTask.progress}%</b></div>}
              <div className="analysis-card emphasis"><span>Classificação</span><strong>{analysis.result.classification.type.replaceAll("_", " ")}</strong><small>{Math.round(analysis.result.classification.confidence * 100)}% de confiança</small></div>
              <div className="analysis-card"><span>Hook</span><strong>{analysis.result.hook.score}</strong><small>{analysis.result.hook.durationSeconds.toFixed(1)}s · {analysis.result.hook.text.slice(0, 70)}</small></div>
              <div className="analysis-card"><span>Ritmo</span><strong>{analysis.result.rhythm.estimatedCutSeconds.toFixed(1)}s</strong><small>{analysis.result.rhythm.intensity} · corte médio estimado</small></div>
              <div className="analysis-card"><span>Legenda</span><strong>{analysis.result.captions.detected ? "detectada" : "hipótese"}</strong><small>{analysis.result.captions.position} · {analysis.result.captions.maxLines} linha(s)</small></div>
              <div className="analysis-composition">
                <div className="card-heading"><div><span>Composição provável</span><strong>{analysis.result.composition.aspectRatio}</strong></div><small>{Math.round(analysis.result.confidence * 100)}% confiança geral</small></div>
                <div className="zone-map">{analysis.result.composition.zones.filter((zone) => zone.position !== "overlay").map((zone) => <div style={{ height: `${zone.heightRatio * 100}%` }} className={`zone ${zone.role}`} key={zone.id}><span>{zone.id.replaceAll("_", " ")}</span><small>{Math.round(zone.heightRatio * 100)}%</small></div>)}<div className="zone-caption">legendas · safe area</div></div>
                <p>{analysis.result.composition.summary}</p>
              </div>
              <div className="analysis-transcript">
                <div className="card-heading"><div><span>Transcrição</span><strong>{analysis.result.transcript.status.replaceAll("_", " ")}</strong></div><small>{analysis.result.transcript.source}</small></div>
                <p>{analysis.result.transcript.text || "A página não forneceu falas. O sistema não inventou uma transcrição."}</p>
                {analysis.result.limitations.length > 0 && <div className="limitations"><strong>Limitações observadas</strong>{analysis.result.limitations.map((item) => <span key={item}>• {item}</span>)}</div>}
              </div>
            </section> : <section className="analysis-pending"><span><WandIcon /></span><div><strong>Referência pronta para análise</strong><p>O analisador separa evidência observada de inferência e compara com padrões já salvos.</p></div></section>}

            {blueprint && <section className="blueprint-workbench">
              <div className="blueprint-editor">
                <div className="card-heading"><div><span>Blueprint executável</span><strong>{blueprint.name}</strong></div><small>v{blueprint.version} · {blueprint.status.toLowerCase()}</small></div>
                <textarea aria-label="Documento JSON do blueprint" spellCheck={false} value={blueprintJson} onChange={(event) => setBlueprintJson(event.target.value)} />
                <div className="editor-actions"><button disabled={Boolean(busy) || blueprint.status === "APPLIED"} onClick={() => void saveBlueprint()} type="button">Salvar nova revisão</button><button disabled={Boolean(busy) || blueprint.status === "APPLIED"} onClick={() => void action("Preview gerado", `/api/workspace/blueprints/${blueprint.id}/preview`)} type="button"><PlayIcon />Gerar preview</button></div>
              </div>
              <div className="blueprint-preview">
                <div className="card-heading"><div><span>Preview</span><strong>{preview ? "Layout renderizado" : "Pendente"}</strong></div><small>{blueprint.document.canvas.aspect_ratio}</small></div>
                {evaluation?.artifactId ? <video className="blueprint-test-video" controls preload="metadata" src={`/api/workspace/artifacts/${evaluation.artifactId}`} /> : preview ? <Image unoptimized width={540} height={960} src={`/api/workspace/artifacts/${preview.artifactId}`} alt={`Preview do blueprint ${blueprint.name}`} /> : <div className="preview-empty"><PlayIcon /><span>Gere o preview desta versão antes de aprovar.</span></div>}
                <div className="approval-stack">
                  {blueprint.status === "DRAFT" && <button className="approve" disabled={!preview || Boolean(busy)} onClick={() => void action("Blueprint aprovado", `/api/workspace/blueprints/${blueprint.id}/approve`, { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: "Preview revisado no AI Workspace" }) })} type="button"><CheckIcon />Aprovar versão {blueprint.version}</button>}
                  {blueprint.status === "APPROVED" && <button className="apply" disabled={Boolean(busy)} onClick={() => void action("Blueprint aplicado ao pipeline", `/api/workspace/blueprints/${blueprint.id}/apply`)} type="button"><WandIcon />Aplicar ao pipeline</button>}
                  {blueprint.status === "APPLIED" && activePipeline && <button className="rollback" disabled={Boolean(busy)} onClick={() => void action("Pipeline restaurado", `/api/workspace/pipeline/${activePipeline.id}/rollback`)} type="button">↶ Desfazer aplicação</button>}
                  {blueprint.status === "APPLIED" && activePipeline && <button className="render-test" disabled={Boolean(busy) || project?.pipelineMode !== "real" || project.status !== "READY"} title={project?.pipelineMode === "real" && project.status === "READY" ? "Renderizar um trecho real" : "Disponível quando um projeto real terminar o processamento"} onClick={() => void action("Render de teste e avaliação concluídos", `/api/workspace/pipeline/${activePipeline.id}/render-test`)} type="button"><PlayIcon />{project?.pipelineMode === "real" && project.status === "READY" ? "Render de teste" : "Teste exige mídia real"}</button>}
                  <button disabled={Boolean(busy)} onClick={() => void action("Salvo como padrão candidato", `/api/workspace/blueprints/${blueprint.id}/pattern`)} type="button">Salvar como padrão</button>
                </div>
              </div>
            </section>}
          </>}
        </main>

        <aside className="workspace-inspector">
          <div className="workspace-pane-title"><SparkIcon /><strong>Contexto ativo</strong></div>
          <InspectorBlock title="Referência">{reference ? <><strong>{reference.title}</strong><span>{reference.status.toLowerCase()}</span><small>Conteúdo observado: não confiável</small></> : <small>Nenhuma referência selecionada.</small>}</InspectorBlock>
          <InspectorBlock title="Agente e ferramentas"><div className="inspector-row"><span>Agente</span><strong>{busy ? "Orquestrador" : analysis ? "Avaliador" : "Em espera"}</strong></div><div className="inspector-row"><span>Provider</span><strong>{analysis?.provider ?? "local"}</strong></div><div className="inspector-row"><span>Confiança</span><strong>{analysis?.result ? `${Math.round(analysis.result.confidence * 100)}%` : "—"}</strong></div></InspectorBlock>
          <InspectorBlock title="Evidências">{analysis?.result?.evidence.slice(0, 8).map((item) => <div className="evidence-item" key={item.id}><span className={`evidence-kind ${item.kind}`}>{item.kind}</span><strong>{item.label}</strong><small>{item.detail}</small><i style={{ width: `${item.confidence * 100}%` }} /></div>) ?? <small>Execute a análise para ver fontes e inferências.</small>}</InspectorBlock>
          <InspectorBlock title="Diff do pipeline">{activePipeline ? <>{activePipeline.diff.map((item) => <div className="diff-row" key={item.path}><code>{item.path.replace("project.", "")}</code><span>{String(item.before ?? "—")}</span><b>→</b><strong>{String(item.after ?? "—")}</strong></div>)}<small>Rollback disponível pelo snapshot {activePipeline.id.slice(-6)}.</small></> : <small>Nenhuma alteração aplicada.</small>}</InspectorBlock>
          <InspectorBlock title="Avaliação pós-render">{evaluation ? <><div className="evaluation-score"><strong>{evaluation.scores.overall ?? "—"}</strong><span>score geral</span></div>{Object.entries(evaluation.scores).filter(([key]) => key !== "overall").map(([key, value]) => <div className="inspector-row" key={key}><span>{key}</span><strong>{value}</strong></div>)}{evaluation.findings.map((finding) => <small key={finding}>• {finding}</small>)}</> : <small>O relatório aparece após um render de teste real.</small>}</InspectorBlock>
          <InspectorBlock title="Extensão Chrome"><button className="token-button" onClick={() => void (bridge ? setTokenVisible(!tokenVisible) : loadBridge())} type="button">{bridge ? tokenVisible ? "Ocultar token" : "Mostrar token" : "Gerar / exibir token"}</button>{bridge && tokenVisible && <code className="bridge-token">{bridge.token}</code>}<small>{bridge?.origins.length ? `${bridge.origins.length} origem(ns) pareada(s).` : "Copie o token no popup e clique em Parear."}</small>{bridge?.origins.map((item) => <div className="paired-origin" key={item.origin}><span><strong>{item.origin.slice(-12)}</strong><small>{new Date(item.lastSeenAt).toLocaleString("pt-BR")}</small></span><button onClick={() => void revokeOrigin(item.origin)} type="button">Revogar</button></div>)}</InspectorBlock>
        </aside>
      </div>

      <div className="workspace-commandbar">
        <span><SparkIcon /></span><input value={instruction} onChange={(event) => setInstruction(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendCommand(); } }} placeholder="Peça uma análise ou ação no contexto selecionado…" aria-label="Comando do AI Workspace" /><button disabled={!instruction.trim() || Boolean(busy)} onClick={() => void sendCommand()} type="button">Executar</button>
      </div>
      <footer className="workspace-statusbar"><span><b>{state?.tasks.filter((item) => item.status === "RUNNING" || item.status === "QUEUED").length ?? 0}</b> na fila</span><span><ClockIcon />{busy || "Pronto"}</span><span>{state?.tasks.filter((item) => item.status === "FAILED").length ?? 0} erro(s)</span><span>Provider: {analysis?.provider ?? "local"}</span><span>Sessão: {state?.session.title ?? "—"}</span><span>Extensão: {bridge?.origins.length ? "conectada" : "aguardando"}</span></footer>
    </div>
  );
}

function ExplorerGroup({ title, count, empty, children, onOpen, active = false, action }: { title: string; count: number; empty: string; children?: React.ReactNode; onOpen?: () => void; active?: boolean; action?: React.ReactNode }) {
  return <section className={`explorer-group${active ? " active" : ""}`}><div>{onOpen ? <button className="explorer-group-open" onClick={onOpen} type="button"><strong>{title}</strong><span>{count}</span></button> : <><strong>{title}</strong><span>{count}</span></>}{action}</div>{count ? children : <small className="explorer-empty">{empty}</small>}</section>;
}

function WorkspaceCollection({ view, state, connected, onActivateSession, onCreateSession, onOpenBlueprint, onOpenReference, onToken }: {
  view: WorkspaceView;
  state: WorkspaceState;
  connected: boolean;
  onActivateSession: (id: string) => void;
  onCreateSession: () => void;
  onOpenBlueprint: (id: string) => void;
  onOpenReference: (id: string) => void;
  onToken: () => void;
}) {
  const titles: Record<Exclude<WorkspaceView, "flow">, [string, string]> = {
    session: ["Sessões e conversa", "Comandos, respostas e contexto persistente deste projeto."],
    references: ["Referências", "Fontes capturadas pela extensão e o estado de cada análise."],
    blueprints: ["Blueprints", "Regras executáveis, versionadas e sujeitas a aprovação."],
    patterns: ["Padrões", "Conhecimento reutilizável salvo a partir de blueprints."],
    memories: ["Memória", "Decisões e aprendizados persistidos com escopo explícito."],
    tasks: ["Tarefas", "Fila completa, progresso e falhas do processamento do Workspace."],
    artifacts: ["Artefatos", "Previews, capturas e renders produzidos pelo fluxo."],
    history: ["Auditoria", "Registro imutável das ações relevantes do projeto."],
    agents: ["Agentes", "Responsabilidades ativas e limites de cada agente."],
    settings: ["Configurações", "Conexões, provider de IA e acesso à extensão."],
  };
  const [title, subtitle] = titles[view as Exclude<WorkspaceView, "flow">];

  return <section className="workspace-collection">
    <div className="collection-heading"><div><span className="workspace-kicker">AI Workspace</span><h1>{title}</h1><p>{subtitle}</p></div>{view === "session" && <button className="primary-button" onClick={onCreateSession} type="button"><PlusIcon />Nova sessão</button>}</div>

    {view === "session" && <div className="workspace-session-layout">
      <div className="workspace-session-list">{state.sessions.map((item) => <button className={item.id === state.session.id ? "active" : ""} key={item.id} onClick={() => onActivateSession(item.id)} type="button"><span><strong>{item.title}</strong><small>{formatWorkspaceDate(item.updatedAt)}</small></span><b>{item.status === "ACTIVE" ? "Ativa" : "Arquivada"}</b></button>)}</div>
      <div className="workspace-messages" aria-live="polite">{state.messages.length ? state.messages.map((message) => <article className={`workspace-message ${message.role}`} key={message.id}><div><strong>{message.role === "assistant" ? "ClipFlow" : message.role === "user" ? "Você" : "Sistema"}</strong><time>{formatWorkspaceDate(message.createdAt)}</time></div><p>{message.content}</p>{message.intent && <small>intenção: {message.intent}</small>}</article>) : <div className="collection-empty"><SparkIcon /><strong>A conversa está vazia.</strong><p>Use a barra de comando abaixo para iniciar esta sessão.</p></div>}</div>
    </div>}

    {view === "references" && <CollectionGrid empty="Nenhuma referência capturada.">{state.references.map((item) => <button className="collection-card interactive" onClick={() => onOpenReference(item.id)} type="button" key={item.id}><div><span className={`item-dot ${item.status.toLowerCase()}`} /><b>{item.status.toLowerCase()}</b></div><h2>{item.title}</h2><p>{item.sourceUrl}</p><small>{item.kind} · {item.platform ?? "web"} · {formatWorkspaceDate(item.updatedAt)}</small></button>)}</CollectionGrid>}

    {view === "blueprints" && <CollectionGrid empty="Nenhum blueprint criado.">{state.blueprints.map((item) => <button className="collection-card interactive" onClick={() => onOpenBlueprint(item.id)} type="button" key={item.id}><div><span className={`item-dot ${item.status.toLowerCase()}`} /><b>{item.status.toLowerCase()}</b></div><h2>{item.name}</h2><p>{item.document.rules[0] ?? `${item.document.type.replaceAll("_", " ")} · ${item.document.canvas.aspect_ratio}`}</p><small>versão {item.version} · {formatWorkspaceDate(item.updatedAt)}</small></button>)}</CollectionGrid>}

    {view === "patterns" && <CollectionGrid empty="Nenhum padrão salvo.">{state.patterns.map((item) => <article className="collection-card" key={item.id}><div><span className="item-dot candidate" /><b>{item.status.toLowerCase()}</b></div><h2>{item.name}</h2><p>{item.category}</p><small>confiança {Math.round(item.confidence * 100)}% · versão {item.version}</small></article>)}</CollectionGrid>}

    {view === "memories" && <CollectionGrid empty="Nenhuma memória registrada.">{state.memories.map((item) => <article className="collection-card" key={item.id}><div><span className="item-icon">◇</span><b>{item.level.toLowerCase()}</b></div><h2>{item.title}</h2><p>{item.kind.replaceAll("_", " ").toLowerCase()}</p><small>{item.status.toLowerCase()} · v{item.version} · {formatWorkspaceDate(item.updatedAt)}</small></article>)}</CollectionGrid>}

    {view === "tasks" && <div className="workspace-table-list">{state.tasks.length ? state.tasks.map((task) => <article key={task.id}><div className="task-state"><span className={`item-dot ${task.status.toLowerCase()}`} /><strong>{task.kind.replaceAll("_", " ").toLowerCase()}</strong><b>{task.status.toLowerCase()}</b></div><p>{task.stage}</p><div className="task-progress"><i style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }} /></div><small>{task.progress}% · atualizado {formatWorkspaceDate(task.updatedAt)}</small>{task.error && <em>{task.error}</em>}</article>) : <CollectionEmpty text="Nenhuma tarefa registrada." />}</div>}

    {view === "artifacts" && <CollectionGrid empty="Nenhum artefato gerado.">{state.artifacts.map((item) => <a className="collection-card interactive" href={`/api/workspace/artifacts/${item.id}`} target="_blank" rel="noreferrer" key={item.id}><div><span className="item-icon">▣</span><b>{item.kind.replaceAll("_", " ").toLowerCase()}</b></div><h2>{item.name}</h2><p>{item.mimeType}</p><small>{formatBytes(item.sizeBytes)} · {formatWorkspaceDate(item.createdAt)}</small></a>)}</CollectionGrid>}

    {view === "history" && <div className="workspace-timeline">{state.audit.length ? state.audit.map((item) => <article key={item.id}><span /><div><strong>{item.summary}</strong><p>{item.action} · {item.targetType}</p><small>{formatWorkspaceDate(item.createdAt)}</small></div></article>) : <CollectionEmpty text="Nenhuma ação registrada." />}</div>}

    {view === "agents" && <CollectionGrid empty=""><article className="collection-card agent"><div><span className="item-dot completed" /><b>disponível</b></div><h2>Orquestrador</h2><p>Interpreta o comando e encaminha ações sem aplicar mudanças sensíveis automaticamente.</p><small>ferramentas: contexto, comandos, auditoria</small></article><article className="collection-card agent"><div><span className="item-dot completed" /><b>local / Gemini</b></div><h2>Analisador</h2><p>Separa observação, inferência e limitação na leitura de referências.</p><small>ferramentas: análise multimodal, padrões</small></article><article className="collection-card agent"><div><span className="item-dot completed" /><b>sob aprovação</b></div><h2>Executor</h2><p>Gera preview, aplica pipeline, renderiza teste e preserva rollback.</p><small>ferramentas: blueprint, FFmpeg, avaliação</small></article></CollectionGrid>}

    {view === "settings" && <div className="workspace-settings-grid"><article className="collection-card"><div><span className={`item-dot ${connected ? "completed" : ""}`} /><b>{connected ? "conectada" : "não pareada"}</b></div><h2>Extensão Chrome</h2><p>Capture páginas autorizadas e envie evidências ao projeto atual.</p><button className="secondary-button" onClick={onToken} type="button">Ver token e conexões</button></article><article className="collection-card"><div><span className="item-dot completed" /><b>configurável</b></div><h2>Google Gemini</h2><p>Gerencie chaves, modelos candidatos e teste de conexão.</p><Link className="secondary-button" href="/settings">Abrir configurações de IA</Link></article><article className="collection-card"><div><span className="item-dot completed" /><b>privado</b></div><h2>Dados locais</h2><p>Projetos, mídia e auditoria permanecem no diretório local configurado.</p><Link className="secondary-button" href="/">Gerenciar projetos</Link></article></div>}
  </section>;
}

function CollectionGrid({ children, empty }: { children?: React.ReactNode; empty: string }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return hasChildren ? <div className="collection-grid">{children}</div> : <CollectionEmpty text={empty} />;
}

function CollectionEmpty({ text }: { text: string }) {
  return <div className="collection-empty"><SparkIcon /><strong>{text}</strong></div>;
}

function formatWorkspaceDate(value: string): string {
  return new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatBytes(value: number): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_048_576) return `${(value / 1_024).toFixed(1)} KB`;
  return `${(value / 1_048_576).toFixed(1)} MB`;
}

function InspectorBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="inspector-block"><h2>{title}</h2>{children}</section>;
}

function WorkspaceEmpty({ connected, onToken }: { connected: boolean; onToken: () => void }) {
  return (
    <section className="workspace-empty">
      <span><SparkIcon /></span>
      <p className="workspace-kicker">{connected ? "Extensão pronta" : "Primeiro acesso"}</p>
      <h1>{connected ? "Capture sua primeira referência." : "Conecte o Chrome ao seu projeto."}</h1>
      <p>{connected
        ? "A conexão está funcionando. Abra a página ou o vídeo que quer estudar e use a extensão ClipFlow; a referência aparecerá neste painel."
        : "Pareie a extensão com o token deste Workspace. Depois, qualquer página ou vídeo autorizado pode entrar como referência para análise."}</p>
      <div className="workspace-empty-actions">
        <button className="primary" onClick={onToken} type="button">{connected ? "Ver conexão" : "Conectar extensão"}</button>
        <Link href="/new">Criar projeto de vídeo</Link>
      </div>
      <ol>
        <li><b>1</b><span><strong>{connected ? "Abra a fonte" : "Copie o token"}</strong>{connected ? "Acesse a página ou o vídeo no Chrome." : "Use Ver token no painel de contexto."}</span></li>
        <li><b>2</b><span><strong>{connected ? "Use o ClipFlow" : "Pareie no Chrome"}</strong>{connected ? "Clique na extensão e escolha o projeto." : "Cole o token e confirme a conexão."}</span></li>
        <li><b>3</b><span><strong>{connected ? "Capture" : "Capture a fonte"}</strong>{connected ? "Salve a referência ou inicie a análise." : "Volte à página e envie a referência."}</span></li>
      </ol>
    </section>
  );
}
