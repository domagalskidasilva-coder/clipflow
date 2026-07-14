import fs from "node:fs";
import path from "node:path";
import { clipflowDataDirectory, database } from "@/lib/db";
import { clipsFor, demoProjects } from "@/lib/mock-data";
import type { Clip, CreateProjectInput, Project } from "@/lib/types";

interface ProjectRow {
  id: string;
  data: string;
}

let migrationChecked = false;

function ensureProjectsMigrated(): void {
  if (migrationChecked) return;
  const db = database();
  const row = db.prepare("SELECT COUNT(*) AS count FROM projects").get() as unknown as { count: number };
  if (Number(row.count) === 0) {
    const legacy = path.join(clipflowDataDirectory(), "projects.json");
    let projects: Project[];
    try {
      const parsed = JSON.parse(fs.readFileSync(legacy, "utf8")) as unknown;
      projects = Array.isArray(parsed) ? parsed.map((item) => normalizeProject(item as Project)) : demoProjects();
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      projects = demoProjects();
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      const insert = db.prepare(`
        INSERT OR IGNORE INTO projects (id, data, created_at, updated_at)
        VALUES (?, ?, ?, ?)
      `);
      for (const project of projects) {
        insert.run(project.id, JSON.stringify(project), project.createdAt, project.updatedAt);
      }
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
      throw error;
    }
  }
  migrationChecked = true;
}

function normalizeProject(project: Project): Project {
  const pipelineMode = project.pipelineMode ?? "demo";
  const normalized: Project = {
    ...project,
    pipelineMode,
    sourceReady: project.sourceReady ?? project.sourceType !== "upload",
    processingStartMinutes: project.processingStartMinutes ?? 0,
    processingEndMinutes: project.processingEndMinutes ?? project.durationMinutes,
    captionFont: project.captionFont ?? "manrope",
    captionPosition: project.captionPosition ?? "bottom",
    maxClips: project.maxClips ?? project.clips?.length ?? 5,
    rightsConfirmed: project.rightsConfirmed ?? project.sourceType === "demo",
    clips: (project.clips ?? []).map((clip) => ({
      ...clip,
      captionFont: clip.captionFont ?? project.captionFont ?? "manrope",
      captionPosition: clip.captionPosition ?? project.captionPosition ?? "bottom",
      outputReady: clip.outputReady ?? false,
      renderStatus: clip.renderStatus ?? (clip.outputReady ? "READY" : undefined),
      real: clip.real ?? false,
    })),
  };

  if (normalized.pipelineMode === "demo" && !["READY", "FAILED"].includes(normalized.status)) {
    normalized.status = "READY";
    normalized.progress = 100;
    normalized.currentStage = `${normalized.maxClips} exemplos prontos para revisar`;
    normalized.clips = clipsFor(normalized.id, normalized);
  }
  return normalized;
}

function readProjectRow(row: ProjectRow | undefined): Project | undefined {
  if (!row) return undefined;
  return normalizeProject(JSON.parse(row.data) as Project);
}

function persistProject(project: Project): Project {
  ensureProjectsMigrated();
  database().prepare(`
    INSERT INTO projects (id, data, created_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
  `).run(project.id, JSON.stringify(project), project.createdAt, project.updatedAt);
  return project;
}

export function listProjects(): Project[] {
  ensureProjectsMigrated();
  const rows = database().prepare("SELECT id, data FROM projects ORDER BY created_at DESC").all() as unknown as ProjectRow[];
  return rows.map((row) => readProjectRow(row)).filter((project): project is Project => Boolean(project));
}

export function getProject(id: string): Project | undefined {
  ensureProjectsMigrated();
  const row = database().prepare("SELECT id, data FROM projects WHERE id = ?").get(id) as unknown as ProjectRow | undefined;
  return readProjectRow(row);
}

export function deleteProject(id: string): boolean {
  ensureProjectsMigrated();
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM workspace_audit_logs WHERE project_id = ?").run(id);
    const result = db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    db.exec("COMMIT");
    return Number(result.changes) === 1;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* transaction may already be closed */ }
    throw error;
  }
}

export function createProject(input: CreateProjectInput): Project {
  const id = `project_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const now = new Date().toISOString();
  const isDemo = input.sourceType === "demo";
  const project: Project = {
    id,
    ...input,
    prompt: input.prompt ?? "",
    pipelineMode: isDemo ? "demo" : "real",
    sourceReady: input.sourceType !== "upload",
    status: isDemo ? "READY" : "QUEUED",
    progress: isDemo ? 100 : 3,
    currentStage: isDemo ? `${input.maxClips} exemplos prontos para revisar` : input.sourceType === "upload" ? "Aguardando o envio do vídeo" : "Aguardando o worker de mídia",
    creditsUsed: Math.ceil(input.processingEndMinutes - input.processingStartMinutes),
    createdAt: now,
    updatedAt: now,
    clips: isDemo ? clipsFor(id, input) : [],
  };
  return persistProject(project);
}

export function updateProject(
  projectId: string,
  updates: Partial<Omit<Project, "id" | "createdAt">>,
): Project | undefined {
  const current = getProject(projectId);
  if (!current) return undefined;
  return persistProject({
    ...current,
    ...updates,
    id: current.id,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  });
}

export function setProjectSourceReady(projectId: string, sourceSize: number): Project | undefined {
  return updateProject(projectId, {
    sourceReady: true,
    sourceSize,
    currentStage: "Upload concluído; aguardando processamento",
    progress: 5,
  });
}

export function updateClip(
  projectId: string,
  clipId: string,
  updates: Partial<Pick<Clip, "title" | "captionStyle" | "captionFont" | "captionPosition" | "cropX" | "liked" | "hidden" | "transcript" | "outputReady" | "renderStatus" | "renderError">>,
): Clip | undefined {
  const project = getProject(projectId);
  if (!project) return undefined;
  const index = project.clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) return undefined;
  const clip = { ...project.clips[index], ...updates };
  updateProject(projectId, {
    clips: project.clips.map((current, currentIndex) => currentIndex === index ? clip : current),
  });
  return clip;
}
