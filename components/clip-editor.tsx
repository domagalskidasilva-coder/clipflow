"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftIcon,
  CaptionsIcon,
  CropIcon,
  DownloadIcon,
  PlayIcon,
  SlidersIcon,
} from "@/components/icons";
import { formatDuration } from "@/lib/format";
import { buildEditorialTimeline } from "@/lib/editorial-timeline";
import type {
  CaptionFont,
  CaptionPosition,
  CaptionStyle,
  Clip,
  Project,
  ProjectResponse,
  TranscriptWord,
} from "@/lib/types";

type Tool = "captions" | "crop" | "style";

const captionFonts: Array<{ value: CaptionFont; label: string }> = [
  { value: "manrope", label: "Manrope" },
  { value: "montserrat", label: "Montserrat" },
  { value: "poppins", label: "Poppins" },
  { value: "bebas", label: "Bebas Neue" },
];

const captionPositions: Array<{ value: CaptionPosition; label: string }> = [
  { value: "top", label: "Topo" },
  { value: "center", label: "Centro" },
  { value: "bottom", label: "Base" },
];

const fontFamilies: Record<CaptionFont, string> = {
  manrope: '"Manrope", sans-serif',
  montserrat: '"Montserrat", "Arial Black", sans-serif',
  poppins: '"Poppins", "DM Sans", sans-serif',
  bebas: '"Bebas Neue", Impact, sans-serif',
};

const resolutions: Record<Project["aspectRatio"], string> = {
  "9:16": "1080x1920",
  "1:1": "1080x1080",
  "16:9": "1920x1080",
};

export function ClipEditor({ projectId, clipId }: { projectId: string; clipId: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [tool, setTool] = useState<Tool>("captions");
  const [saveState, setSaveState] = useState("Alterações salvas");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [demoPlaying, setDemoPlaying] = useState(false);
  const [previewTimeMs, setPreviewTimeMs] = useState(0);
  const [error, setError] = useState("");
  const revisionRef = useRef(0);
  const dirtyRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
      const data = (await response.json()) as ProjectResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "Projeto não encontrado.");
      const selected = data.project.clips.find((item) => item.id === clipId);
      if (!selected) throw new Error("Clip não encontrado.");
      setProject(data.project);
      const normalized = {
        ...selected,
        captionFont: selected.captionFont ?? data.project.captionFont ?? "manrope",
        captionPosition: selected.captionPosition ?? data.project.captionPosition ?? "bottom",
      };
      setClip((current) => dirtyRef.current && current ? {
        ...normalized,
        title: current.title,
        captionStyle: current.captionStyle,
        captionFont: current.captionFont,
        captionPosition: current.captionPosition,
        cropX: current.cropX,
        transcript: current.transcript,
      } : normalized);
      if (!dirtyRef.current) {
        setDirty(false);
        if (selected.renderStatus === "FAILED") setSaveState(`Render falhou: ${selected.renderError || "tente novamente"}`);
        else if (selected.renderStatus === "QUEUED") setSaveState("Alterações salvas · render na fila");
        else if (selected.renderStatus === "RENDERING") setSaveState("Alterações salvas · renderizando MP4");
        else setSaveState("Alterações salvas");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao abrir editor.");
    }
  }, [clipId, projectId]);

  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initial);
  }, [load]);

  const renderStatus = clip?.renderStatus;
  useEffect(() => {
    if (renderStatus !== "QUEUED" && renderStatus !== "RENDERING") return;
    const timer = window.setInterval(() => void load(), 2_000);
    return () => window.clearInterval(timer);
  }, [load, renderStatus]);

  useEffect(() => {
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirty && !dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!demoPlaying || !clip) return;
    const duration = Math.max(1, clip.endMs - clip.startMs);
    const timer = window.setInterval(() => setPreviewTimeMs((current) => {
      const next = current + 250;
      if (next < duration) return next;
      setDemoPlaying(false);
      return 0;
    }), 250);
    return () => window.clearInterval(timer);
  }, [clip, demoPlaying]);

  const activeWords = useMemo(() => {
    const words = clip?.transcript.filter((word) => !word.removed) ?? [];
    if (!words.length) return [];
    const exactIndex = words.findIndex((word) => previewTimeMs >= word.startMs && previewTimeMs < word.endMs);
    const nextIndex = words.findIndex((word) => word.startMs > previewTimeMs);
    const activeIndex = exactIndex >= 0 ? exactIndex : nextIndex >= 0 ? Math.max(0, nextIndex - 1) : Math.max(0, words.length - 1);
    return words.slice(activeIndex, activeIndex + 8);
  }, [clip, previewTimeMs]);

  function mutate(update: Partial<Clip>) {
    if (!clip) return;
    revisionRef.current += 1;
    dirtyRef.current = true;
    setClip({ ...clip, ...update });
    setSaveState("Alterações não salvas");
    setDirty(true);
  }

  function toggleWord(word: TranscriptWord) {
    if (!clip) return;
    if (!word.removed && clip.transcript.filter((item) => !item.removed && item.text.trim()).length <= 1) {
      setSaveState("Mantenha pelo menos uma palavra no clip");
      return;
    }
    mutate({ transcript: clip.transcript.map((item) => item.id === word.id ? { ...item, removed: !item.removed } : item) });
  }

  async function save() {
    if (!clip || (!dirty && !dirtyRef.current) || saving) return;
    const savedRevision = revisionRef.current;
    setSaving(true);
    setSaveState("Salvando...");
    try {
      const response = await fetch(`/api/projects/${projectId}/clips/${clipId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: clip.title,
          captionStyle: clip.captionStyle,
          captionFont: clip.captionFont,
          captionPosition: clip.captionPosition,
          cropX: clip.cropX,
          transcript: clip.transcript,
        }),
      });
      const data = await response.json() as { clip?: Clip; error?: string };
      if (!response.ok || !data.clip) throw new Error(data.error || "Falha ao salvar");
      if (revisionRef.current === savedRevision) {
        dirtyRef.current = false;
        setDirty(false);
      }
      setClip((current) => current && revisionRef.current !== savedRevision ? current : data.clip ?? current);
      if (project?.pipelineMode === "real" && clip.real) {
        setSaveState("Configuração salva · agendando MP4...");
        const render = await fetch(`/api/projects/${projectId}/clips/${clipId}/render`, { method: "POST" });
        const renderData = await render.json() as { clip?: Clip; error?: string };
        if (!render.ok) throw new Error(renderData.error || "Não foi possível agendar o novo MP4.");
        if (renderData.clip) setClip((current) => current && revisionRef.current !== savedRevision ? {
          ...renderData.clip!,
          title: current.title,
          captionStyle: current.captionStyle,
          captionFont: current.captionFont,
          captionPosition: current.captionPosition,
          cropX: current.cropX,
          transcript: current.transcript,
        } : renderData.clip!);
        setSaveState(revisionRef.current === savedRevision ? "Alterações salvas · render na fila" : "Novas alterações não salvas");
      } else {
        setSaveState(revisionRef.current === savedRevision ? "Alterações salvas" : "Novas alterações não salvas");
      }
    } catch (cause) {
      dirtyRef.current = true;
      setDirty(true);
      setSaveState(cause instanceof Error ? cause.message : "Falha ao salvar — tente novamente");
    } finally {
      setSaving(false);
    }
  }

  if (error) return <div className="page-wrap"><div className="empty-state"><h2>Editor indisponível</h2><p>{error}</p><Link className="secondary-button" href={`/projects/${projectId}`}>Voltar aos clips</Link></div></div>;
  if (!clip || !project) return <div className="processing-wrap"><p className="eyebrow">Editor</p><h1>Preparando seu clip...</h1></div>;

  const duration = clip.endMs - clip.startMs;
  const editorialDuration = (() => {
    try { return buildEditorialTimeline(clip.transcript, duration).durationMs; }
    catch { return duration; }
  })();
  const hasUnsavedChanges = dirty;
  const renderBusy = clip.renderStatus === "QUEUED" || clip.renderStatus === "RENDERING";
  const aspectClass = `aspect-${project.aspectRatio.replace(":", "-")}`;
  const canvasStyle = project.aspectRatio === "9:16"
    ? { aspectRatio: "9 / 16" }
    : project.aspectRatio === "1:1"
      ? { aspectRatio: "1 / 1", height: "min(55vh, 555px)", width: "min(100%, 555px)" }
      : { aspectRatio: "16 / 9", height: "auto", width: "min(100%, 800px)" };
  const captionPositionStyle = clip.captionPosition === "top"
    ? { top: "9%", bottom: "auto", transform: "none" }
    : clip.captionPosition === "center"
      ? { top: "50%", bottom: "auto", transform: "translateY(-50%)" }
      : { top: "auto", bottom: "9%", transform: "none" };
  return (
    <div className="editor-page">
      <header className="editor-header">
        <Link className="icon-button" href={`/projects/${project.id}`} aria-label="Voltar aos clips"><ArrowLeftIcon /></Link>
        <h1>{clip.title}</h1>
        <span className="editor-header-spacer" />
        <span className="save-state">{saveState}</span>
        <button className="secondary-button editor-save-button" disabled={!hasUnsavedChanges || saving || renderBusy} onClick={() => void save()} type="button">{saving ? "Salvando..." : project.pipelineMode === "real" ? "Salvar e renderizar" : "Salvar"}</button>
        {clip.outputReady ? <a className="primary-button" href={`/api/projects/${project.id}/clips/${clip.id}/output?download=1`}><DownloadIcon />Baixar MP4</a> : <button className="primary-button" disabled type="button"><DownloadIcon />Demo sem exportação</button>}
      </header>

      <div className="editor-content">
        <aside className="editor-tools">
          <div className="tool-tabs">
            <button className={tool === "captions" ? "tool-tab active" : "tool-tab"} onClick={() => setTool("captions")} type="button"><CaptionsIcon />Legenda</button>
            <button className={tool === "crop" ? "tool-tab active" : "tool-tab"} onClick={() => setTool("crop")} type="button"><CropIcon />Enquadrar</button>
            <button className={tool === "style" ? "tool-tab active" : "tool-tab"} onClick={() => setTool("style")} type="button"><SlidersIcon />Detalhes</button>
          </div>

          {tool === "captions" && (
            <div className="tool-panel">
              <h2>Estilo da legenda</h2>
              <div className="caption-style-list">
                {(["impact", "clean", "minimal"] as CaptionStyle[]).map((style) => <button className={`caption-style-item ${style}${clip.captionStyle === style ? " selected" : ""}`} type="button" key={style} onClick={() => mutate({ captionStyle: style })}>{style === "impact" ? <><strong>GRANDE</strong><span> IDEIA</span></> : style === "clean" ? "Legenda clara" : "Legenda minimal"}</button>)}
              </div>
              <div className="field-full">
                <label htmlFor="caption-font">Fonte</label>
                <select id="caption-font" value={clip.captionFont} onChange={(event) => mutate({ captionFont: event.target.value as CaptionFont })}>
                  {captionFonts.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}
                </select>
              </div>
              <div className="field-full">
                <label htmlFor="caption-position">Posição</label>
                <select id="caption-position" value={clip.captionPosition} onChange={(event) => mutate({ captionPosition: event.target.value as CaptionPosition })}>
                  {captionPositions.map((position) => <option key={position.value} value={position.value}>{position.label}</option>)}
                </select>
              </div>
              <div className="field-full"><label htmlFor="clip-title">Título interno</label><textarea id="clip-title" minLength={3} maxLength={100} value={clip.title} onChange={(event) => mutate({ title: event.target.value })} /></div>
            </div>
          )}

          {tool === "crop" && (
            <div className="tool-panel">
              <h2>Enquadramento</h2>
              <div className="range-head"><span>Posição horizontal</span><strong>{clip.cropX}%</strong></div>
              <input aria-label="Posição horizontal" type="range" min="0" max="100" value={clip.cropX} onChange={(event) => mutate({ cropX: Number(event.target.value) })} style={{ width: "100%" }} />
              <p className="score-reason">A posição horizontal será aplicada ao novo MP4 quando você salvar e renderizar.</p>
              <button className="secondary-button" style={{ width: "100%", marginTop: 12 }} type="button" onClick={() => mutate({ cropX: 50 })}>Centralizar novamente</button>
            </div>
          )}

          {tool === "style" && (
            <div className="tool-panel">
              <h2>Saída</h2>
              <div className="summary-row"><span>Formato</span><strong>{project.aspectRatio}</strong></div>
              <div className="summary-row"><span>Resolução</span><strong>{resolutions[project.aspectRatio]}</strong></div>
              <div className="summary-row"><span>Duração</span><strong>{formatDuration(duration)}</strong></div>
              <div className="summary-row"><span>Idioma</span><strong>{project.language}</strong></div>
              <p className="score-reason">{clip.outputReady ? "Este MP4 foi normalizado e renderizado com FFmpeg. O rastreamento automático de rosto ainda não faz parte deste MVP." : "Este é um clip demonstrativo sem arquivo de mídia."}</p>
            </div>
          )}
        </aside>

        <section className="editor-canvas">
          <div className={`canvas-video ${clip.theme} ${aspectClass}`} style={canvasStyle}>
            {clip.outputReady ? <video className="editor-real-video" controls playsInline preload="metadata" src={`/api/projects/${project.id}/clips/${clip.id}/output?v=${encodeURIComponent(project.updatedAt)}`} /> : <><span className="poster-noise" /><span className="poster-person" style={{ left: `${Math.max(8, Math.min(36, clip.cropX - 28))}%` }} /><p
              className={`canvas-caption ${clip.captionStyle} font-${clip.captionFont} caption-font-${clip.captionFont} position-${clip.captionPosition} caption-position-${clip.captionPosition}`}
              style={{ fontFamily: fontFamilies[clip.captionFont], ...captionPositionStyle }}
            >
              {activeWords.map((word, index) => <span className={index === 0 || word.emphasis ? "active-word" : ""} key={word.id}>{word.text}{" "}</span>)}
            </p></>}
          </div>
          {!clip.outputReady && <div className="canvas-controls"><button type="button" aria-label={demoPlaying ? "Pausar prévia" : "Reproduzir prévia"} onClick={() => setDemoPlaying((playing) => !playing)}>{demoPlaying ? <span aria-hidden>Ⅱ</span> : <PlayIcon />}</button><span>{formatDuration(previewTimeMs)} / {formatDuration(duration)}</span></div>}
          {renderBusy && <div className="editor-render-state" role="status"><span className="spinner" /><span>{clip.renderStatus === "QUEUED" ? "Novo MP4 aguardando o worker" : "Renderizando nova revisão"}</span></div>}
          {clip.renderStatus === "FAILED" && <div className="editor-render-state failed" role="alert">{clip.renderError || "O novo render falhou. Salve novamente para tentar outra vez."}</div>}
        </section>

        <aside className="transcript-panel">
          <h2>Revisão pelo texto</h2>
          <p>Palavras removidas viram jump cuts reais no próximo render; os destaques acompanham a nova timeline compactada.</p>
          <div className="transcript-words">
            {clip.transcript.map((word) => <button aria-pressed={Boolean(word.removed)} className={`transcript-word${word.emphasis ? " emphasis" : ""}${word.removed ? " removed" : ""}`} key={word.id} onClick={() => toggleWord(word)} type="button">{word.text}{" "}</button>)}
          </div>
          <div className="score-panel">
            <div className="score-panel-head"><h2>Score editorial</h2><strong>{clip.score.overall}</strong></div>
            {(["hook", "coherence", "value", "payoff"] as const).map((dimension) => {
              const labels = { hook: "Gancho", coherence: "Coerência", value: "Valor", payoff: "Conclusão" };
              return <div className="score-row" key={dimension}><span>{labels[dimension]}</span><span className="score-track"><span style={{ width: `${clip.score[dimension]}%` }} /></span><strong>{clip.score[dimension]}</strong></div>;
            })}
            <p className="score-reason">{clip.reason}</p>
          </div>
        </aside>
      </div>

      <section className="timeline">
        <div className="timeline-head"><strong>Timeline do clip</strong><span>{formatDuration(editorialDuration)} após cortes · {clip.transcript.filter((word) => word.removed).length} palavras removidas</span></div>
        <div className="timeline-ruler"><span>0:00</span><span>0:10</span><span>0:20</span><span>0:30</span><span>{formatDuration(duration)}</span></div>
        <div className="timeline-track">{Array.from({ length: 16 }, (_, index) => <span className="timeline-frame" key={index} />)}<span className="timeline-playhead" style={{ left: `${Math.min(100, Math.max(0, previewTimeMs / Math.max(1, duration) * 100))}%` }} /></div>
        <div className="timeline-captions">{clip.transcript.slice(0, 8).map((word) => <span className="caption-block" key={word.id}>{word.text}</span>)}</div>
      </section>
    </div>
  );
}
