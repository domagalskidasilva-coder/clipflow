import { database } from "@/lib/db";
import { getProject, updateProject } from "@/lib/store";
import type { CaptionFont, CaptionPosition, CaptionStyle, Project } from "@/lib/types";
import {
  audit,
  createMemory,
  getBlueprint,
  getPipelineVersion,
  recordPipelineVersion,
  setBlueprintStatus,
  updatePipelineVersionStatus,
  type WorkspacePipelineVersion,
} from "@/lib/workspace/store";

type PipelineSnapshot = Pick<Project, "aspectRatio" | "captionStyle" | "captionFont" | "captionPosition" | "activeBlueprintId" | "activePipelineVersionId">;

export function blueprintDiff(blueprintId: string): { before: PipelineSnapshot; after: PipelineSnapshot; diff: WorkspacePipelineVersion["diff"] } {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) throw new Error("Blueprint não encontrado.");
  const project = getProject(blueprint.projectId);
  if (!project) throw new Error("Projeto não encontrado.");
  const before = snapshot(project);
  const after: PipelineSnapshot = {
    aspectRatio: blueprint.document.canvas.aspect_ratio,
    captionStyle: blueprint.document.captions.style as CaptionStyle,
    captionFont: blueprint.document.captions.font as CaptionFont,
    captionPosition: blueprint.document.captions.position as CaptionPosition,
    activeBlueprintId: blueprint.id,
    activePipelineVersionId: undefined,
  };
  const diff = (Object.keys(after) as Array<keyof PipelineSnapshot>).flatMap((key) => before[key] === after[key] ? [] : [{ path: `project.${key}`, before: before[key], after: after[key] }]);
  return { before, after, diff };
}

export function applyBlueprint(blueprintId: string): WorkspacePipelineVersion {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) throw new Error("Blueprint não encontrado.");
  if (blueprint.status !== "APPROVED") throw new Error("O blueprint precisa estar aprovado antes da aplicação.");
  const project = getProject(blueprint.projectId);
  if (!project) throw new Error("Projeto não encontrado.");
  if (project.activePipelineVersionId) throw new Error("Desfaça a versão ativa antes de aplicar outro blueprint.");
  const { before, after, diff } = blueprintDiff(blueprintId);
  const now = new Date().toISOString();
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  let version: WorkspacePipelineVersion;
  try {
    version = recordPipelineVersion({ projectId: project.id, blueprintId, blueprintVersion: blueprint.version, status: "APPLIED", before, after, diff, appliedAt: now });
    const updated = updateProject(project.id, { ...after, activePipelineVersionId: version.id });
    if (!updated) throw new Error("Não foi possível atualizar o projeto.");
    setBlueprintStatus(blueprintId, "APPLIED");
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  createMemory({ projectId: project.id, level: "PROJECT", kind: "pipeline_decision", status: "ACTIVE", title: `Blueprint aplicado: ${blueprint.name}`, content: { pipelineVersionId: version.id, blueprintId, blueprintVersion: blueprint.version, diff, rollbackAvailable: true } });
  audit({ projectId: project.id, action: "pipeline.applied", targetType: "pipeline_version", targetId: version.id, summary: `Blueprint ${blueprint.name} v${blueprint.version} aplicado com snapshot de rollback.`, metadata: { blueprintId, changedFields: diff.map((item) => item.path) } });
  return version;
}

export function rollbackPipeline(versionId: string): WorkspacePipelineVersion {
  const version = getPipelineVersion(versionId);
  if (!version) throw new Error("Versão de pipeline não encontrada.");
  if (version.status !== "APPLIED") throw new Error("Esta versão não está aplicada.");
  const project = getProject(version.projectId);
  if (!project || project.activePipelineVersionId !== version.id) throw new Error("Esta versão não é mais a versão ativa do projeto.");
  const before = version.before as unknown as PipelineSnapshot;
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const updated = updateProject(project.id, { ...before, activePipelineVersionId: before.activePipelineVersionId });
    if (!updated) throw new Error("Não foi possível restaurar o projeto.");
    updatePipelineVersionStatus(version.id, "ROLLED_BACK");
    setBlueprintStatus(version.blueprintId, "APPROVED");
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  createMemory({ projectId: project.id, level: "PROJECT", kind: "pipeline_rollback", status: "ACTIVE", title: "Alteração de pipeline desfeita", content: { pipelineVersionId: version.id, blueprintId: version.blueprintId, restored: before } });
  audit({ projectId: project.id, action: "pipeline.rolled_back", targetType: "pipeline_version", targetId: version.id, summary: "Snapshot anterior restaurado com sucesso.", metadata: { blueprintId: version.blueprintId } });
  return getPipelineVersion(versionId)!;
}

function snapshot(project: Project): PipelineSnapshot {
  return { aspectRatio: project.aspectRatio, captionStyle: project.captionStyle, captionFont: project.captionFont, captionPosition: project.captionPosition, activeBlueprintId: project.activeBlueprintId, activePipelineVersionId: project.activePipelineVersionId };
}
