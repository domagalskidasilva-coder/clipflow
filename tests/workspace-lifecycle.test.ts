import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { captureFixture } from "@/tests/workspace-fixtures";

describe.sequential("ciclo vertical do AI Workspace", () => {
  let directory: string;
  let originalData: string | undefined;
  let originalMedia: string | undefined;
  let dbModule: typeof import("@/lib/db");
  let store: typeof import("@/lib/store");
  let workspace: typeof import("@/lib/workspace/store");

  beforeAll(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipflow-workspace-"));
    originalData = process.env.CLIPFLOW_DATA_DIR;
    originalMedia = process.env.CLIPFLOW_MEDIA_DIR;
    process.env.CLIPFLOW_DATA_DIR = path.join(directory, "data");
    process.env.CLIPFLOW_MEDIA_DIR = path.join(directory, "media");
    dbModule = await import("@/lib/db");
    store = await import("@/lib/store");
    workspace = await import("@/lib/workspace/store");
  });

  afterAll(() => {
    dbModule.database().close();
    fs.rmSync(directory, { recursive: true, force: true });
    if (originalData === undefined) delete process.env.CLIPFLOW_DATA_DIR; else process.env.CLIPFLOW_DATA_DIR = originalData;
    if (originalMedia === undefined) delete process.env.CLIPFLOW_MEDIA_DIR; else process.env.CLIPFLOW_MEDIA_DIR = originalMedia;
  });

  it("captura, analisa, cria/revisa, prevê, aprova, aplica, memoriza, salva padrão e desfaz", async () => {
    const project = store.createProject({ name: "Projeto react", sourceName: "demo.mp4", sourceType: "demo", durationMinutes: 10, processingStartMinutes: 0, processingEndMinutes: 10, language: "pt-BR", aspectRatio: "1:1", clipLength: "30-60", captionStyle: "impact", captionFont: "poppins", captionPosition: "top", maxClips: 3, rightsConfirmed: true });
    const capture = captureFixture();
    capture.projectId = project.id;
    capture.keyframes = [
      { dataUrl: capture.screenshot!.dataUrl, width: 1080, height: 1920, timestampSeconds: 12 },
      { dataUrl: capture.screenshot!.dataUrl, width: 1080, height: 1920, timestampSeconds: 24 },
    ];
    const created = workspace.createReferenceFromCapture(capture);
    const duplicate = workspace.createReferenceFromCapture(capture);
    expect(duplicate).toMatchObject({ captureId: created.captureId, duplicate: true });
    const secondProject = store.createProject({ name: "Outro projeto", sourceName: "demo-2.mp4", sourceType: "demo", durationMinutes: 4, processingStartMinutes: 0, processingEndMinutes: 4, language: "pt-BR", aspectRatio: "9:16", clipLength: "15-30", captionStyle: "clean", captionFont: "manrope", captionPosition: "bottom", maxClips: 2, rightsConfirmed: true });
    const sameRequestInAnotherProject = workspace.createReferenceFromCapture({ ...capture, projectId: secondProject.id });
    expect(sameRequestInAnotherProject.duplicate).toBe(false);
    expect(sameRequestInAnotherProject.reference.projectId).toBe(secondProject.id);

    const { analyzeReference } = await import("@/lib/workspace/analysis");
    const analysis = analyzeReference(created.reference.id);
    expect(analysis).toMatchObject({ status: "COMPLETED", referenceId: created.reference.id });
    expect(analysis.result?.keyframes).toHaveLength(3);

    const { generateBlueprint, generateBlueprintPreview } = await import("@/lib/workspace/blueprints");
    const blueprint = generateBlueprint(analysis.id);
    const preview = generateBlueprintPreview(blueprint.id);
    expect(fs.existsSync(path.join(process.env.CLIPFLOW_DATA_DIR!, workspace.getArtifact(preview.artifactId)!.relativePath))).toBe(true);
    const approved = workspace.approveBlueprint(blueprint.id, "Preview conferido");
    expect(approved.status).toBe("APPROVED");

    const { applyBlueprint, rollbackPipeline } = await import("@/lib/workspace/pipeline");
    const version = applyBlueprint(blueprint.id);
    expect(store.getProject(project.id)).toMatchObject({ aspectRatio: "9:16", captionStyle: "clean", captionFont: "manrope", captionPosition: "bottom", activeBlueprintId: blueprint.id, activePipelineVersionId: version.id });
    expect(version.diff.map((item) => item.path)).toEqual(expect.arrayContaining(["project.aspectRatio", "project.captionStyle", "project.captionFont", "project.captionPosition", "project.activeBlueprintId"]));

    const pattern = workspace.createPattern(blueprint.id);
    expect(pattern).toMatchObject({ status: "CANDIDATE", sourceBlueprintId: blueprint.id });
    const rolledBack = rollbackPipeline(version.id);
    expect(rolledBack.status).toBe("ROLLED_BACK");
    expect(store.getProject(project.id)).toMatchObject({ aspectRatio: "1:1", captionStyle: "impact", captionFont: "poppins", captionPosition: "top" });
    expect(store.getProject(project.id)?.activePipelineVersionId).toBeUndefined();

    const state = workspace.workspaceState(project.id);
    expect(state).toMatchObject({ references: [{ id: created.reference.id }], analyses: [{ id: analysis.id }], blueprints: [{ id: blueprint.id, status: "APPROVED" }], patterns: [{ id: pattern.id }] });
    expect(state.memories.map((memory) => memory.kind)).toEqual(expect.arrayContaining(["reference_analysis", "pipeline_decision", "pipeline_rollback"]));
    expect(state.audit.map((entry) => entry.action)).toEqual(expect.arrayContaining(["reference.captured", "analysis.completed", "blueprint.created", "preview.generated", "blueprint.approved", "pipeline.applied", "pipeline.rolled_back"]));
    expect(state.artifacts.filter((artifact) => artifact.kind === "capture_keyframe")).toHaveLength(2);

    const workspaceDirectory = path.join(process.env.CLIPFLOW_DATA_DIR!, "workspace", project.id);
    expect(fs.existsSync(workspaceDirectory)).toBe(true);
    const { removeWorkspaceProjectFiles } = await import("@/lib/workspace/files");
    removeWorkspaceProjectFiles(project.id);
    expect(fs.existsSync(workspaceDirectory)).toBe(false);
    expect(store.deleteProject(project.id)).toBe(true);
    const remainingAudit = dbModule.database().prepare("SELECT COUNT(*) AS count FROM workspace_audit_logs WHERE project_id = ?").get(project.id) as { count: number };
    expect(Number(remainingAudit.count)).toBe(0);
  });

  it("cria, alterna e recupera sessões com conversas independentes", () => {
    const project = store.createProject({ name: "Projeto com sessões", sourceName: "sessions.mp4", sourceType: "demo", durationMinutes: 5, processingStartMinutes: 0, processingEndMinutes: 5, language: "pt-BR", aspectRatio: "9:16", clipLength: "15-30", captionStyle: "clean", captionFont: "manrope", captionPosition: "bottom", maxClips: 2, rightsConfirmed: true });
    const original = workspace.ensureWorkspaceSession(project.id);
    workspace.addMessage(original.id, "user", "Contexto da primeira sessão", "unknown", {});

    const second = workspace.createWorkspaceSession(project.id, "Exploração de referências");
    workspace.addMessage(second.id, "assistant", "Contexto da segunda sessão", "compare", {});
    expect(workspace.listWorkspaceSessions(project.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: original.id, status: "ARCHIVED" }),
      expect.objectContaining({ id: second.id, status: "ACTIVE" }),
    ]));
    expect(workspace.workspaceState(project.id).messages.map((message) => message.content)).toEqual(["Contexto da segunda sessão"]);

    const reactivated = workspace.activateWorkspaceSession(original.id);
    expect(reactivated.status).toBe("ACTIVE");
    expect(workspace.workspaceState(project.id, original.id).messages.map((message) => message.content)).toEqual(["Contexto da primeira sessão"]);
    expect(workspace.listWorkspaceSessions(project.id).find((session) => session.id === second.id)?.status).toBe("ARCHIVED");
  });
});
