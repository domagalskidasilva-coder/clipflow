"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftIcon,
  CheckIcon,
  DownloadIcon,
  HeartIcon,
  PlayIcon,
  SlidersIcon,
  SparkIcon,
} from "@/components/icons";
import { formatDuration } from "@/lib/format";
import type { Clip, Project, ProjectResponse } from "@/lib/types";

type Filter = "all" | "strong" | "liked";

export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const loadProject = useCallback(async () => {
    try {
      const response = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
      const data = (await response.json()) as ProjectResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "Projeto não encontrado.");
      setError("");
      setProject(data.project);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao carregar projeto.");
    }
  }, [projectId]);

  useEffect(() => {
    const clipRendering = project?.clips.some((clip) => clip.renderStatus === "QUEUED" || clip.renderStatus === "RENDERING") ?? false;
    if (project?.status === "READY" && !clipRendering) return;
    const pollingInterval = project?.status === "FAILED" ? 5_000 : 1_000;
    const initial = window.setTimeout(() => void loadProject(), 0);
    const timer = window.setInterval(() => void loadProject(), pollingInterval);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [loadProject, project?.clips, project?.status]);

  const visibleClips = useMemo(() => {
    if (!project) return [];
    return project.clips.filter((clip) => {
      if (clip.hidden) return false;
      if (filter === "liked") return clip.liked;
      if (filter === "strong") return clip.score.overall >= 85;
      return true;
    });
  }, [filter, project]);

  async function toggleLike(clip: Clip) {
    if (!project) return;
    const previous = project;
    setProject({ ...project, clips: project.clips.map((item) => item.id === clip.id ? { ...item, liked: !item.liked } : item) });
    try {
      const response = await fetch(`/api/projects/${project.id}/clips/${clip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liked: !clip.liked }),
      });
      if (!response.ok) throw new Error("Falha ao salvar favorito.");
      setActionError("");
    } catch {
      setProject(previous);
      setActionError("Não foi possível salvar o favorito. Tente novamente.");
    }
  }

  async function retryProject() {
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "POST" });
      const data = (await response.json()) as ProjectResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível reprocessar.");
      setError("");
      setProject(data.project);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível reprocessar.");
    }
  }

  async function removeProject() {
    if (!project || !window.confirm(`Excluir “${project.name}” e toda a mídia local? Esta ação não pode ser desfeita.`)) return;
    setDeleting(true);
    setActionError("");
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "Não foi possível excluir o projeto.");
      }
      router.push("/");
      router.refresh();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Não foi possível excluir o projeto.");
      setDeleting(false);
    }
  }

  if (error) {
    return <div className="page-wrap"><div className="empty-state"><span className="upload-symbol"><SparkIcon /></span><h2>Não foi possível abrir este projeto</h2><p>{error}</p><Link className="secondary-button" href="/">Voltar ao início</Link></div></div>;
  }

  if (!project) {
    return <ProcessingScreen progress={4} stage="Carregando o projeto" real />;
  }

  if (project.status === "FAILED") {
    return <div className="page-wrap">{actionError && <div className="error-banner" role="alert">{actionError}</div>}<div className="empty-state"><span className="upload-symbol"><SparkIcon /></span><h2>O processamento não foi concluído</h2><p>{failureMessage(project)}</p><div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 8 }}><button className="primary-button" onClick={() => void retryProject()} type="button">Tentar novamente</button><Link className="secondary-button" href="/new">Criar outro projeto</Link><button className="secondary-button danger-button" disabled={deleting} onClick={() => void removeProject()} type="button">{deleting ? "Excluindo…" : "Excluir projeto"}</button></div></div></div>;
  }

  if (project.status !== "READY") {
    return <ProcessingScreen progress={project.progress} stage={project.currentStage} real={project.pipelineMode === "real"} />;
  }

  const averageScore = Math.round(project.clips.reduce((sum, clip) => sum + clip.score.overall, 0) / Math.max(1, project.clips.length));

  return (
    <div className="page-wrap">
      {actionError && <div className="error-banner" role="alert">{actionError}</div>}
      <div className="page-heading" style={{ marginBottom: 17 }}>
        <div>
          <p className="eyebrow">Análise concluída</p>
          <h1>{project.name}</h1>
          <p>{project.pipelineMode === "real" ? `Geramos ${project.clips.length} clips reais, legendados e prontos para baixar.` : `Geramos ${project.clips.length} exemplos fictícios para validar a triagem e o editor.`}</p>
        </div>
        <div className="project-heading-actions"><Link className="secondary-button" href="/"><ArrowLeftIcon />Projetos</Link><Link className="secondary-button" href={`/workspace?projectId=${encodeURIComponent(project.id)}`}>AI Workspace</Link>{project.pipelineMode === "real" && project.clips[0]?.outputReady ? <a className="primary-button" href={`/api/projects/${project.id}/clips/${project.clips[0].id}/output?download=1`}><DownloadIcon />Baixar primeiro clip</a> : <button className="primary-button" disabled type="button"><DownloadIcon />Demo sem exportação</button>}<button className="secondary-button danger-button" disabled={deleting} onClick={() => void removeProject()} type="button">{deleting ? "Excluindo…" : "Excluir"}</button></div>
      </div>

      <div className="project-summary-bar">
        <span className="project-thumb" />
        <span><strong>{project.sourceName}</strong><small>Trecho {project.processingStartMinutes}–{project.processingEndMinutes} min · {project.language === "pt-BR" ? "Português" : "English"}</small></span>
        <span className="project-summary-spacer" />
        <span className="summary-chip">{project.aspectRatio}</span>
        <span className="summary-chip">Score editorial médio {averageScore}</span>
        <span className="status-badge"><CheckIcon style={{ width: 11 }} />Pronto</span>
      </div>

      <div className="results-toolbar">
        <div className="filter-group">
          <button className={filter === "all" ? "filter-button active" : "filter-button"} onClick={() => setFilter("all")} type="button">Todos</button>
          <button className={filter === "strong" ? "filter-button active" : "filter-button"} onClick={() => setFilter("strong")} type="button">Editorial 85+</button>
          <button className={filter === "liked" ? "filter-button active" : "filter-button"} onClick={() => setFilter("liked")} type="button">Favoritos</button>
        </div>
        <span className="results-count"><SlidersIcon style={{ width: 14, verticalAlign: "middle", marginRight: 5 }} />{visibleClips.length} clips exibidos</span>
      </div>

      {visibleClips.length ? (
        <div className="clips-grid">
          {visibleClips.map((clip) => (
            <article className="clip-card" key={clip.id}>
              <div className={`clip-poster ${clip.theme} ratio-${project.aspectRatio.replace(":", "-")}`}>
                {clip.outputReady ? <video className="clip-video" controls muted playsInline preload="metadata" src={`/api/projects/${project.id}/clips/${clip.id}/output`} /> : <><span className="poster-noise" /><span className="poster-wave">{Array.from({ length: 7 }, (_, index) => <span key={index} />)}</span><span className="poster-person" style={{ left: `${Math.max(12, Math.min(36, clip.cropX - 27))}%` }} /></>}
                <span className="score-bubble">{clip.score.overall}</span>
                {!clip.outputReady && <><button className="play-button" disabled title="Demonstração sem mídia real" type="button" aria-label={`Prévia conceitual de ${clip.title}`}><PlayIcon /></button><p className={`poster-caption ${clip.captionStyle} font-${clip.captionFont} position-${clip.captionPosition}`}>Uma ideia pode virar <span>uma semana</span></p></>}
              </div>
              <div className="clip-card-body">
                <h2 className="clip-card-title">{clip.title}</h2>
                {clip.renderStatus && clip.renderStatus !== "READY" && <div className={`clip-render-badge ${clip.renderStatus.toLowerCase()}`}>{clip.renderStatus === "QUEUED" ? "Render na fila" : clip.renderStatus === "RENDERING" ? "Renderizando revisão" : "Falha no render"}</div>}
                <div className="clip-card-meta"><span>{formatDuration(clip.endMs - clip.startMs)}</span><span>confiança editorial {clip.confidence}</span></div>
                <div className="clip-card-actions">
                  <Link className="edit-clip-button" href={`/projects/${project.id}/clips/${clip.id}`}>Revisar clip</Link>
                  {clip.outputReady && <a className="like-button" href={`/api/projects/${project.id}/clips/${clip.id}/output?download=1`} aria-label={`Baixar ${clip.title}`}><DownloadIcon /></a>}
                  <button className={clip.liked ? "like-button active" : "like-button"} onClick={() => void toggleLike(clip)} type="button" aria-label={clip.liked ? "Remover dos favoritos" : "Adicionar aos favoritos"}><HeartIcon fill={clip.liked ? "currentColor" : "none"} /></button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state"><span className="upload-symbol"><HeartIcon /></span><h2>Nenhum clip neste filtro</h2><p>Favorite os melhores momentos ou volte a exibir todos.</p><button className="secondary-button" type="button" onClick={() => setFilter("all")}>Mostrar todos</button></div>
      )}
    </div>
  );
}

function failureMessage(project: Project): string {
  const reason = project.failureReason || project.currentStage || "Tente criar o projeto novamente.";
  if (/javascript runtime|youtube extraction without/i.test(reason)) {
    return "O download do vídeo foi interrompido antes de terminar. Tente novamente ou use o upload se a fonte não estiver pública.";
  }
  return reason;
}

function ProcessingScreen({ progress, stage, real = false }: { progress: number; stage: string; real?: boolean }) {
  const milestones = [18, 45, 72, 100];
  const labels = ["Preparar", "Transcrever", "Analisar", "Criar clips"];
  return (
    <div className="processing-wrap">
      <div className="processing-orbit"><span><SparkIcon /></span></div>
      <p className="eyebrow">Análise em andamento</p>
      <h1>Estamos procurando ideias completas.</h1>
      <p>{real ? "O worker está baixando ou lendo a mídia, analisando o áudio com Gemini e renderizando os MP4s com FFmpeg." : "A demonstração usa dados fictícios para apresentar a interface."}</p>
      <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
      <div className="progress-label"><span>{stage}</span><strong>{progress}%</strong></div>
      <div className="processing-stages">
        {labels.map((label, index) => <div className={progress >= milestones[index] ? "processing-stage done" : "processing-stage"} key={label}><strong>{progress >= milestones[index] ? "✓" : index + 1}</strong>{label}</div>)}
      </div>
      <Link className="ghost-button" style={{ marginTop: 22 }} href="/"><ArrowLeftIcon />Voltar ao dashboard</Link>
    </div>
  );
}
