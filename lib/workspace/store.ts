import crypto from "node:crypto";
import fs from "node:fs";
import { database } from "@/lib/db";
import { getProject } from "@/lib/store";
import type {
  BrowserCaptureInput,
  ReactVideoBlueprintDocument,
  ReferenceAnalysisResult,
  StoredBrowserCaptureInput,
  WorkspaceAnalysis,
  WorkspaceBlueprint,
  WorkspaceReference,
} from "@/lib/workspace/contracts";
import { resolveWorkspaceArtifact, storeDataUrl, storeTextArtifact } from "@/lib/workspace/files";

interface JsonRow { [key: string]: unknown }

export interface WorkspaceSession {
  id: string;
  projectId: string;
  title: string;
  status: "ACTIVE" | "ARCHIVED";
  activeReferenceId?: string;
  activeBlueprintId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  intent?: string;
  context: Record<string, unknown>;
  createdAt: string;
}

export interface WorkspaceTask {
  id: string;
  projectId: string;
  sessionId: string;
  kind: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELED";
  progress: number;
  stage: string;
  targetId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceArtifact {
  id: string;
  projectId: string;
  kind: string;
  name: string;
  mimeType: string;
  relativePath: string;
  checksum: string;
  sizeBytes: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface WorkspacePreview {
  id: string;
  blueprintId: string;
  blueprintVersion: number;
  artifactId: string;
  status: "READY" | "FAILED";
  summary: Record<string, unknown>;
  createdAt: string;
}

export interface WorkspacePipelineVersion {
  id: string;
  projectId: string;
  blueprintId: string;
  blueprintVersion: number;
  status: "PREPARED" | "APPLIED" | "ROLLED_BACK";
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  diff: Array<{ path: string; before: unknown; after: unknown }>;
  createdAt: string;
  appliedAt?: string;
  rolledBackAt?: string;
}

export interface WorkspaceEvaluation {
  id: string;
  projectId: string;
  pipelineVersionId: string;
  artifactId?: string;
  status: "COMPLETED" | "FAILED";
  scores: Record<string, number>;
  findings: string[];
  createdAt: string;
}

export interface WorkspacePattern {
  id: string;
  projectId: string;
  sourceBlueprintId: string;
  name: string;
  category: string;
  status: "CANDIDATE" | "EXPERIMENTAL" | "APPROVED" | "REJECTED" | "OBSOLETE";
  version: number;
  confidence: number;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMemory {
  id: string;
  projectId: string;
  sessionId?: string;
  level: "TEMPORARY" | "SESSION" | "PROJECT" | "PATTERN_CANDIDATE" | "VALIDATED_KNOWLEDGE";
  kind: string;
  status: "ACTIVE" | "ARCHIVED" | "REJECTED";
  title: string;
  content: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceAuditEntry {
  id: string;
  projectId?: string;
  sessionId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface WorkspaceState {
  session: WorkspaceSession;
  sessions: WorkspaceSession[];
  references: WorkspaceReference[];
  analyses: WorkspaceAnalysis[];
  blueprints: WorkspaceBlueprint[];
  previews: WorkspacePreview[];
  tasks: WorkspaceTask[];
  artifacts: WorkspaceArtifact[];
  pipelineVersions: WorkspacePipelineVersion[];
  patterns: WorkspacePattern[];
  memories: WorkspaceMemory[];
  evaluations: WorkspaceEvaluation[];
  messages: WorkspaceMessage[];
  audit: WorkspaceAuditEntry[];
}

function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

function json(value: unknown): string { return JSON.stringify(value ?? {}); }
function parseJson<T>(value: unknown, fallback: T): T {
  try { return JSON.parse(String(value)) as T; } catch { return fallback; }
}

export function ensureWorkspaceSession(projectId: string): WorkspaceSession {
  if (!getProject(projectId)) throw new Error("Projeto não encontrado.");
  const existing = database().prepare(`
    SELECT * FROM workspace_sessions WHERE project_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1
  `).get(projectId) as JsonRow | undefined;
  if (existing) return sessionFromRow(existing);
  const now = new Date().toISOString();
  const session: WorkspaceSession = { id: id("session"), projectId, title: "Sessão principal", status: "ACTIVE", createdAt: now, updatedAt: now };
  database().prepare(`INSERT INTO workspace_sessions (id, project_id, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(session.id, session.projectId, session.title, session.status, now, now);
  audit({ projectId, sessionId: session.id, action: "session.created", targetType: "session", targetId: session.id, summary: "Sessão do AI Workspace criada." });
  return session;
}

export function listWorkspaceSessions(projectId: string): WorkspaceSession[] {
  return (database().prepare("SELECT * FROM workspace_sessions WHERE project_id = ? ORDER BY updated_at DESC").all(projectId) as JsonRow[]).map(sessionFromRow);
}

export function createWorkspaceSession(projectId: string, rawTitle: string): WorkspaceSession {
  if (!getProject(projectId)) throw new Error("Projeto não encontrado.");
  const title = rawTitle.trim();
  if (title.length < 3 || title.length > 80) throw new Error("O título da sessão deve ter entre 3 e 80 caracteres.");
  const now = new Date().toISOString();
  const session: WorkspaceSession = { id: id("session"), projectId, title, status: "ACTIVE", createdAt: now, updatedAt: now };
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE workspace_sessions SET status = 'ARCHIVED', updated_at = ? WHERE project_id = ? AND status = 'ACTIVE'").run(now, projectId);
    db.prepare("INSERT INTO workspace_sessions (id, project_id, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(session.id, projectId, session.title, session.status, now, now);
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  audit({ projectId, sessionId: session.id, action: "session.created", targetType: "session", targetId: session.id, summary: `Sessão “${title}” criada e ativada.` });
  return session;
}

export function activateWorkspaceSession(sessionId: string): WorkspaceSession {
  const row = database().prepare("SELECT * FROM workspace_sessions WHERE id = ?").get(sessionId) as JsonRow | undefined;
  if (!row) throw new Error("Sessão não encontrada.");
  const session = sessionFromRow(row);
  if (!getProject(session.projectId)) throw new Error("Projeto não encontrado.");
  const now = new Date().toISOString();
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE workspace_sessions SET status = 'ARCHIVED', updated_at = ? WHERE project_id = ? AND status = 'ACTIVE' AND id <> ?").run(now, session.projectId, session.id);
    db.prepare("UPDATE workspace_sessions SET status = 'ACTIVE', updated_at = ? WHERE id = ?").run(now, session.id);
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  audit({ projectId: session.projectId, sessionId: session.id, action: "session.activated", targetType: "session", targetId: session.id, summary: `Sessão “${session.title}” ativada.` });
  const active = database().prepare("SELECT * FROM workspace_sessions WHERE id = ?").get(session.id) as JsonRow;
  return sessionFromRow(active);
}

export function createReferenceFromCapture(input: BrowserCaptureInput): { reference: WorkspaceReference; captureId: string; duplicate: boolean } {
  const project = getProject(input.projectId);
  if (!project) throw new Error("Projeto não encontrado.");
  const session = ensureWorkspaceSession(input.projectId);
  const duplicate = database().prepare(`
    SELECT c.id AS capture_id, r.* FROM workspace_captures c
    JOIN workspace_references r ON r.id = c.reference_id
    WHERE json_extract(c.payload_json, '$.requestId') = ? AND r.project_id = ? LIMIT 1
  `).get(input.requestId, input.projectId) as JsonRow | undefined;
  if (duplicate) return { reference: referenceFromRow(duplicate), captureId: String(duplicate.capture_id), duplicate: true };

  const now = new Date().toISOString();
  const referenceId = id("reference");
  const captureId = id("capture");
  const reference: WorkspaceReference = {
    id: referenceId,
    projectId: input.projectId,
    sessionId: session.id,
    kind: input.captureType,
    status: "CAPTURED",
    title: input.page.title,
    sourceUrl: input.page.canonicalUrl ?? input.page.url,
    platform: platformFor(input.page.url),
    instruction: input.instruction,
    trustedInstructions: false,
    metadata: {
      capturedAt: input.page.capturedAt,
      language: input.page.language,
      siteName: input.page.siteName,
      desiredAction: input.desiredAction,
      rightsConfirmed: input.rightsConfirmed,
      contentTrust: "untrusted_observation",
    },
    createdAt: now,
    updatedAt: now,
  };
  const payload = structuredClone(input) as unknown as StoredBrowserCaptureInput;
  const artifacts: WorkspaceArtifact[] = [];
  const externalize = (screenshot: NonNullable<BrowserCaptureInput["screenshot"]>, kind: "capture_screenshot" | "capture_keyframe", index = 0) => {
    const artifactId = id("artifact");
    const stored = storeDataUrl(input.projectId, artifactId, screenshot.dataUrl);
    const artifact: WorkspaceArtifact = {
      id: artifactId,
      projectId: input.projectId,
      kind,
      name: `${input.page.title.slice(0, 70)} — ${kind === "capture_screenshot" ? "captura" : `frame ${index + 1}`}`,
      mimeType: stored.mimeType,
      relativePath: stored.relativePath,
      checksum: stored.checksum,
      sizeBytes: stored.sizeBytes,
      metadata: { referenceId, captureId, width: screenshot.width, height: screenshot.height, rect: screenshot.rect, timestampSeconds: screenshot.timestampSeconds },
      createdAt: now,
    };
    artifacts.push(artifact);
    return { ...screenshot, dataUrl: "" as const, artifactId };
  };
  if (input.screenshot) payload.screenshot = externalize(input.screenshot, "capture_screenshot");
  if (input.keyframes?.length) payload.keyframes = input.keyframes.map((frame, index) => externalize(frame, "capture_keyframe", index));
  const payloadJson = json(payload);
  const checksum = crypto.createHash("sha256").update(payloadJson).digest("hex");
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`INSERT INTO workspace_references (id, project_id, session_id, kind, status, title, source_url, platform, instruction, trusted_instructions, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`)
      .run(reference.id, reference.projectId, reference.sessionId, reference.kind, reference.status, reference.title, reference.sourceUrl, reference.platform ?? null, reference.instruction, json(reference.metadata), now, now);
    db.prepare(`INSERT INTO workspace_captures (id, reference_id, capture_type, checksum, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(captureId, referenceId, input.captureType, checksum, payloadJson, now);
    for (const artifact of artifacts) insertArtifact(artifact);
    db.prepare(`UPDATE workspace_sessions SET active_reference_id = ?, updated_at = ? WHERE id = ?`).run(referenceId, now, session.id);
    db.exec("COMMIT");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
    for (const artifact of artifacts) try { fs.rmSync(/* turbopackIgnore: true */ resolveWorkspaceArtifact(artifact.relativePath), { force: true }); } catch { /* Best effort cleanup. */ }
    throw error;
  }
  audit({ projectId: input.projectId, sessionId: session.id, action: "reference.captured", targetType: "reference", targetId: referenceId, summary: `${input.captureType} recebido da extensão e tratado como conteúdo não confiável.`, metadata: { captureId, desiredAction: input.desiredAction } });
  return { reference, captureId, duplicate: false };
}

export function getReference(referenceId: string): WorkspaceReference | undefined {
  const row = database().prepare("SELECT * FROM workspace_references WHERE id = ?").get(referenceId) as JsonRow | undefined;
  return row ? referenceFromRow(row) : undefined;
}

export function getCaptureForReference(referenceId: string): { id: string; payload: StoredBrowserCaptureInput } | undefined {
  const row = database().prepare("SELECT id, payload_json FROM workspace_captures WHERE reference_id = ? ORDER BY created_at DESC LIMIT 1").get(referenceId) as JsonRow | undefined;
  return row ? { id: String(row.id), payload: parseJson(row.payload_json, {} as StoredBrowserCaptureInput) } : undefined;
}

export function setReferenceStatus(referenceId: string, status: WorkspaceReference["status"]): void {
  database().prepare("UPDATE workspace_references SET status = ?, updated_at = ? WHERE id = ?").run(status, new Date().toISOString(), referenceId);
}

export function createAnalysis(referenceId: string, provider = "local-heuristic-v1"): WorkspaceAnalysis {
  const reference = getReference(referenceId);
  if (!reference) throw new Error("Referência não encontrada.");
  const existing = database().prepare("SELECT * FROM workspace_analyses WHERE reference_id = ? AND status = 'COMPLETED' ORDER BY created_at DESC LIMIT 1").get(referenceId) as JsonRow | undefined;
  if (existing) return analysisFromRow(existing);
  const now = new Date().toISOString();
  const analysis: WorkspaceAnalysis = { id: id("analysis"), referenceId, status: "RUNNING", provider, result: null, createdAt: now, updatedAt: now };
  database().prepare(`INSERT INTO workspace_analyses (id, reference_id, status, provider, result_json, created_at, updated_at) VALUES (?, ?, ?, ?, '{}', ?, ?)`)
    .run(analysis.id, referenceId, analysis.status, provider, now, now);
  setReferenceStatus(referenceId, "ANALYZING");
  return analysis;
}

export function completeAnalysis(analysisId: string, result: ReferenceAnalysisResult): WorkspaceAnalysis {
  const now = new Date().toISOString();
  database().prepare("UPDATE workspace_analyses SET status = 'COMPLETED', result_json = ?, error = NULL, updated_at = ? WHERE id = ?").run(json(result), now, analysisId);
  const analysis = getAnalysis(analysisId);
  if (!analysis) throw new Error("Análise não encontrada.");
  setReferenceStatus(analysis.referenceId, "ANALYZED");
  return analysis;
}

export function failAnalysis(analysisId: string, message: string): void {
  const now = new Date().toISOString();
  database().prepare("UPDATE workspace_analyses SET status = 'FAILED', error = ?, updated_at = ? WHERE id = ?").run(message.slice(0, 2_000), now, analysisId);
  const analysis = getAnalysis(analysisId);
  if (analysis) setReferenceStatus(analysis.referenceId, "FAILED");
}

export function getAnalysis(analysisId: string): WorkspaceAnalysis | undefined {
  const row = database().prepare("SELECT * FROM workspace_analyses WHERE id = ?").get(analysisId) as JsonRow | undefined;
  return row ? analysisFromRow(row) : undefined;
}

export function getLatestAnalysisForReference(referenceId: string): WorkspaceAnalysis | undefined {
  const row = database().prepare("SELECT * FROM workspace_analyses WHERE reference_id = ? ORDER BY created_at DESC LIMIT 1").get(referenceId) as JsonRow | undefined;
  return row ? analysisFromRow(row) : undefined;
}

export function setAnalysisRunning(analysisId: string, provider: string): void {
  const analysis = getAnalysis(analysisId);
  if (!analysis) throw new Error("Análise não encontrada.");
  database().prepare("UPDATE workspace_analyses SET status = 'RUNNING', provider = ?, error = NULL, updated_at = ? WHERE id = ?").run(provider, new Date().toISOString(), analysisId);
  setReferenceStatus(analysis.referenceId, "ANALYZING");
}

export function createBlueprint(projectId: string, analysisId: string, name: string, document: ReactVideoBlueprintDocument): WorkspaceBlueprint {
  const existing = database().prepare("SELECT * FROM workspace_blueprints WHERE analysis_id = ? ORDER BY version DESC LIMIT 1").get(analysisId) as JsonRow | undefined;
  if (existing) return blueprintFromRow(existing);
  const analysis = getAnalysis(analysisId);
  if (!analysis?.result) throw new Error("A análise precisa estar concluída antes do blueprint.");
  const now = new Date().toISOString();
  const blueprint: WorkspaceBlueprint = { id: id("blueprint"), projectId, analysisId, name, type: document.type, status: "DRAFT", version: 1, schemaVersion: document.schema, document: { ...document, version: 1 }, createdAt: now, updatedAt: now };
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`INSERT INTO workspace_blueprints (id, project_id, analysis_id, name, type, status, version, schema_version, document_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(blueprint.id, projectId, analysisId, blueprint.name, blueprint.type, blueprint.status, 1, blueprint.schemaVersion, json(blueprint.document), now, now);
    db.prepare(`INSERT INTO workspace_blueprint_revisions (id, blueprint_id, version, document_json, reason, created_at) VALUES (?, ?, 1, ?, ?, ?)`)
      .run(id("revision"), blueprint.id, json(blueprint.document), "Blueprint criado a partir da análise.", now);
    db.prepare(`UPDATE workspace_sessions SET active_blueprint_id = ?, updated_at = ? WHERE project_id = ? AND status = 'ACTIVE'`).run(blueprint.id, now, projectId);
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  audit({ projectId, action: "blueprint.created", targetType: "blueprint", targetId: blueprint.id, summary: "Blueprint executável criado a partir da análise.", metadata: { analysisId, version: 1 } });
  return blueprint;
}

export function getBlueprint(blueprintId: string): WorkspaceBlueprint | undefined {
  const row = database().prepare("SELECT * FROM workspace_blueprints WHERE id = ?").get(blueprintId) as JsonRow | undefined;
  return row ? blueprintFromRow(row) : undefined;
}

export function getBlueprintForAnalysis(analysisId: string): WorkspaceBlueprint | undefined {
  const row = database().prepare("SELECT * FROM workspace_blueprints WHERE analysis_id = ? ORDER BY updated_at DESC LIMIT 1").get(analysisId) as JsonRow | undefined;
  return row ? blueprintFromRow(row) : undefined;
}

export function reviseBlueprint(blueprintId: string, document: ReactVideoBlueprintDocument, reason: string): WorkspaceBlueprint {
  const current = getBlueprint(blueprintId);
  if (!current) throw new Error("Blueprint não encontrado.");
  if (current.status === "APPLIED") throw new Error("Desfaça a aplicação antes de editar este blueprint.");
  const version = current.version + 1;
  const now = new Date().toISOString();
  const revised = { ...document, version, preview: { status: "pending" as const } };
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE workspace_blueprints SET status = 'DRAFT', version = ?, document_json = ?, updated_at = ? WHERE id = ?").run(version, json(revised), now, blueprintId);
    db.prepare(`INSERT INTO workspace_blueprint_revisions (id, blueprint_id, version, document_json, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id("revision"), blueprintId, version, json(revised), reason.slice(0, 500), now);
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  audit({ projectId: current.projectId, action: "blueprint.revised", targetType: "blueprint", targetId: blueprintId, summary: `Blueprint atualizado para a versão ${version}.`, metadata: { version, reason } });
  return getBlueprint(blueprintId)!;
}

export function createPreview(blueprint: WorkspaceBlueprint, svg: string, summary: Record<string, unknown>): WorkspacePreview {
  const artifactId = id("artifact");
  const stored = storeTextArtifact(blueprint.projectId, artifactId, svg, "image/svg+xml", ".svg");
  const now = new Date().toISOString();
  const artifact: WorkspaceArtifact = { id: artifactId, projectId: blueprint.projectId, kind: "blueprint_preview", name: `${blueprint.name} v${blueprint.version}`, mimeType: stored.mimeType, relativePath: stored.relativePath, checksum: stored.checksum, sizeBytes: stored.sizeBytes, metadata: { blueprintId: blueprint.id, version: blueprint.version }, createdAt: now };
  const preview: WorkspacePreview = { id: id("preview"), blueprintId: blueprint.id, blueprintVersion: blueprint.version, artifactId, status: "READY", summary, createdAt: now };
  const document = { ...blueprint.document, preview: { status: "ready" as const, artifactId } };
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    insertArtifact(artifact);
    db.prepare(`INSERT INTO workspace_previews (id, blueprint_id, blueprint_version, artifact_id, status, summary_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(preview.id, blueprint.id, blueprint.version, artifactId, preview.status, json(summary), now);
    db.prepare("UPDATE workspace_blueprints SET document_json = ?, updated_at = ? WHERE id = ?").run(json(document), now, blueprint.id);
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  audit({ projectId: blueprint.projectId, action: "preview.generated", targetType: "blueprint", targetId: blueprint.id, summary: `Preview visual gerado para a versão ${blueprint.version}.`, metadata: { previewId: preview.id, artifactId } });
  return preview;
}

export function approveBlueprint(blueprintId: string, note: string): WorkspaceBlueprint {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) throw new Error("Blueprint não encontrado.");
  const preview = database().prepare("SELECT id FROM workspace_previews WHERE blueprint_id = ? AND blueprint_version = ? AND status = 'READY' LIMIT 1").get(blueprint.id, blueprint.version);
  if (!preview) throw new Error("Gere o preview desta versão antes de aprovar.");
  const now = new Date().toISOString();
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE workspace_blueprints SET status = 'APPROVED', updated_at = ? WHERE id = ?").run(now, blueprintId);
    db.prepare(`INSERT INTO workspace_approvals (id, blueprint_id, blueprint_version, decision, note, created_at) VALUES (?, ?, ?, 'APPROVED', ?, ?)`)
      .run(id("approval"), blueprintId, blueprint.version, note.slice(0, 1_000), now);
    db.exec("COMMIT");
  } catch (error) { try { db.exec("ROLLBACK"); } catch { /* noop */ } throw error; }
  audit({ projectId: blueprint.projectId, action: "blueprint.approved", targetType: "blueprint", targetId: blueprintId, summary: `Versão ${blueprint.version} aprovada pelo usuário.`, metadata: { note } });
  return getBlueprint(blueprintId)!;
}

export function recordPipelineVersion(input: Omit<WorkspacePipelineVersion, "id" | "createdAt">): WorkspacePipelineVersion {
  const version: WorkspacePipelineVersion = { ...input, id: id("pipeline"), createdAt: new Date().toISOString() };
  database().prepare(`INSERT INTO workspace_pipeline_versions (id, project_id, blueprint_id, blueprint_version, status, before_json, after_json, diff_json, created_at, applied_at, rolled_back_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(version.id, version.projectId, version.blueprintId, version.blueprintVersion, version.status, json(version.before), json(version.after), json(version.diff), version.createdAt, version.appliedAt ?? null, version.rolledBackAt ?? null);
  return version;
}

export function updatePipelineVersionStatus(versionId: string, status: WorkspacePipelineVersion["status"]): void {
  const now = new Date().toISOString();
  database().prepare(`UPDATE workspace_pipeline_versions SET status = ?, applied_at = CASE WHEN ? = 'APPLIED' THEN COALESCE(applied_at, ?) ELSE applied_at END, rolled_back_at = CASE WHEN ? = 'ROLLED_BACK' THEN ? ELSE rolled_back_at END WHERE id = ?`)
    .run(status, status, now, status, now, versionId);
}

export function getPipelineVersion(versionId: string): WorkspacePipelineVersion | undefined {
  const row = database().prepare("SELECT * FROM workspace_pipeline_versions WHERE id = ?").get(versionId) as JsonRow | undefined;
  return row ? pipelineFromRow(row) : undefined;
}

export function setBlueprintStatus(blueprintId: string, status: WorkspaceBlueprint["status"]): void {
  database().prepare("UPDATE workspace_blueprints SET status = ?, updated_at = ? WHERE id = ?").run(status, new Date().toISOString(), blueprintId);
}

export function createPattern(blueprintId: string): WorkspacePattern {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) throw new Error("Blueprint não encontrado.");
  const existing = database().prepare("SELECT * FROM workspace_patterns WHERE source_blueprint_id = ? ORDER BY version DESC LIMIT 1").get(blueprintId) as JsonRow | undefined;
  if (existing) return patternFromRow(existing);
  const now = new Date().toISOString();
  const pattern: WorkspacePattern = { id: id("pattern"), projectId: blueprint.projectId, sourceBlueprintId: blueprint.id, name: blueprint.name, category: blueprint.type, status: "CANDIDATE", version: 1, confidence: blueprint.document.confidence, data: { blueprint: blueprint.document, tags: [blueprint.type, "vertical", "react"], evidenceAnalysisId: blueprint.analysisId }, createdAt: now, updatedAt: now };
  database().prepare(`INSERT INTO workspace_patterns (id, project_id, source_blueprint_id, name, category, status, version, confidence, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(pattern.id, pattern.projectId, pattern.sourceBlueprintId, pattern.name, pattern.category, pattern.status, pattern.version, pattern.confidence, json(pattern.data), now, now);
  audit({ projectId: blueprint.projectId, action: "pattern.created", targetType: "pattern", targetId: pattern.id, summary: "Blueprint salvo como padrão candidato; ainda requer validação.", metadata: { blueprintId } });
  return pattern;
}

export function createMemory(input: Omit<WorkspaceMemory, "id" | "version" | "createdAt" | "updatedAt">): WorkspaceMemory {
  const now = new Date().toISOString();
  const memory: WorkspaceMemory = { ...input, id: id("memory"), version: 1, createdAt: now, updatedAt: now };
  database().prepare(`INSERT INTO workspace_memories (id, project_id, session_id, level, kind, status, title, content_json, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
    .run(memory.id, memory.projectId, memory.sessionId ?? null, memory.level, memory.kind, memory.status, memory.title, json(memory.content), now, now);
  return memory;
}

export function createTask(projectId: string, sessionId: string, kind: string, targetId?: string, initial: Partial<Pick<WorkspaceTask, "status" | "progress" | "stage">> = {}): WorkspaceTask {
  const now = new Date().toISOString();
  const task: WorkspaceTask = { id: id("task"), projectId, sessionId, kind, status: initial.status ?? "RUNNING", progress: initial.progress ?? 5, stage: initial.stage ?? "Preparando", targetId, createdAt: now, updatedAt: now };
  database().prepare(`INSERT INTO workspace_tasks (id, project_id, session_id, kind, status, progress, stage, target_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(task.id, projectId, sessionId, kind, task.status, task.progress, task.stage, targetId ?? null, now, now);
  return task;
}

export function findTask(kind: string, targetId: string): WorkspaceTask | undefined {
  const row = database().prepare("SELECT * FROM workspace_tasks WHERE kind = ? AND target_id = ? ORDER BY created_at DESC LIMIT 1").get(kind, targetId) as JsonRow | undefined;
  return row ? taskFromRow(row) : undefined;
}

export function updateTask(taskId: string, updates: Partial<Pick<WorkspaceTask, "status" | "progress" | "stage" | "targetId" | "error">>): void {
  const current = database().prepare("SELECT * FROM workspace_tasks WHERE id = ?").get(taskId) as JsonRow | undefined;
  if (!current) return;
  database().prepare("UPDATE workspace_tasks SET status = ?, progress = ?, stage = ?, target_id = ?, error = ?, updated_at = ? WHERE id = ?")
    .run(updates.status ?? current.status, updates.progress ?? current.progress, updates.stage ?? current.stage, updates.targetId ?? current.target_id ?? null, updates.error ?? current.error ?? null, new Date().toISOString(), taskId);
}

export function addMessage(sessionId: string, role: WorkspaceMessage["role"], content: string, intent?: string, context: Record<string, unknown> = {}): WorkspaceMessage {
  const message: WorkspaceMessage = { id: id("message"), sessionId, role, content: content.slice(0, 20_000), intent, context, createdAt: new Date().toISOString() };
  database().prepare(`INSERT INTO workspace_messages (id, session_id, role, content, intent, context_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(message.id, sessionId, role, message.content, intent ?? null, json(context), message.createdAt);
  return message;
}

export function getArtifact(artifactId: string): WorkspaceArtifact | undefined {
  const row = database().prepare("SELECT * FROM workspace_artifacts WHERE id = ?").get(artifactId) as JsonRow | undefined;
  return row ? artifactFromRow(row) : undefined;
}

export function registerArtifact(artifact: WorkspaceArtifact): WorkspaceArtifact {
  insertArtifact(artifact);
  return artifact;
}

export function createEvaluation(input: Omit<WorkspaceEvaluation, "id" | "createdAt">): WorkspaceEvaluation {
  const evaluation: WorkspaceEvaluation = { ...input, id: id("evaluation"), createdAt: new Date().toISOString() };
  database().prepare(`INSERT INTO workspace_evaluations (id, project_id, pipeline_version_id, artifact_id, status, scores_json, findings_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(evaluation.id, evaluation.projectId, evaluation.pipelineVersionId, evaluation.artifactId ?? null, evaluation.status, json(evaluation.scores), json(evaluation.findings), evaluation.createdAt);
  return evaluation;
}

export function workspaceState(projectId: string, requestedSessionId?: string): WorkspaceState {
  const activeSession = ensureWorkspaceSession(projectId);
  const sessions = listWorkspaceSessions(projectId);
  const session = requestedSessionId ? sessions.find((candidate) => candidate.id === requestedSessionId) ?? activeSession : activeSession;
  const rows = <T>(sql: string, mapper: (row: JsonRow) => T, ...params: unknown[]): T[] => (database().prepare(sql).all(...params) as JsonRow[]).map(mapper);
  return {
    session,
    sessions,
    references: rows("SELECT * FROM workspace_references WHERE project_id = ? ORDER BY created_at DESC LIMIT 100", referenceFromRow, projectId),
    analyses: rows("SELECT a.* FROM workspace_analyses a JOIN workspace_references r ON r.id = a.reference_id WHERE r.project_id = ? ORDER BY a.created_at DESC LIMIT 100", analysisFromRow, projectId),
    blueprints: rows("SELECT * FROM workspace_blueprints WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", blueprintFromRow, projectId),
    previews: rows("SELECT p.* FROM workspace_previews p JOIN workspace_blueprints b ON b.id = p.blueprint_id WHERE b.project_id = ? ORDER BY p.created_at DESC LIMIT 100", previewFromRow, projectId),
    tasks: rows("SELECT * FROM workspace_tasks WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", taskFromRow, projectId),
    artifacts: rows("SELECT * FROM workspace_artifacts WHERE project_id = ? ORDER BY created_at DESC LIMIT 200", artifactFromRow, projectId),
    pipelineVersions: rows("SELECT * FROM workspace_pipeline_versions WHERE project_id = ? ORDER BY created_at DESC LIMIT 100", pipelineFromRow, projectId),
    patterns: rows("SELECT * FROM workspace_patterns WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", patternFromRow, projectId),
    memories: rows("SELECT * FROM workspace_memories WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", memoryFromRow, projectId),
    evaluations: rows("SELECT * FROM workspace_evaluations WHERE project_id = ? ORDER BY created_at DESC LIMIT 100", evaluationFromRow, projectId),
    messages: rows("SELECT * FROM workspace_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT 200", messageFromRow, session.id),
    audit: rows("SELECT * FROM workspace_audit_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 100", auditFromRow, projectId),
  };
}

export function listPatterns(projectId: string): WorkspacePattern[] {
  return (database().prepare("SELECT * FROM workspace_patterns WHERE project_id = ? AND status NOT IN ('REJECTED', 'OBSOLETE') ORDER BY updated_at DESC").all(projectId) as JsonRow[]).map(patternFromRow);
}

export function audit(input: Omit<WorkspaceAuditEntry, "id" | "createdAt" | "metadata"> & { metadata?: Record<string, unknown> }): void {
  database().prepare(`INSERT INTO workspace_audit_logs (id, project_id, session_id, action, target_type, target_id, summary, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id("audit"), input.projectId ?? null, input.sessionId ?? null, input.action, input.targetType, input.targetId ?? null, input.summary.slice(0, 1_000), json(redactMetadata(input.metadata ?? {})), new Date().toISOString());
}

function insertArtifact(artifact: WorkspaceArtifact): void {
  database().prepare(`INSERT INTO workspace_artifacts (id, project_id, kind, name, mime_type, relative_path, checksum, size_bytes, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(artifact.id, artifact.projectId, artifact.kind, artifact.name, artifact.mimeType, artifact.relativePath, artifact.checksum, artifact.sizeBytes, json(artifact.metadata), artifact.createdAt);
}

function redactMetadata(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/(token|secret|credential|api.?key)/i.test(key)).map(([key, item]) => [key, typeof item === "string" ? item.slice(0, 2_000) : item]));
}

function platformFor(rawUrl: string): string | undefined {
  const host = new URL(rawUrl).hostname.replace(/^www\./, "");
  if (host.includes("youtube") || host === "youtu.be") return "youtube";
  if (host.includes("tiktok")) return "tiktok";
  if (host.includes("instagram")) return "instagram";
  if (host.includes("vimeo")) return "vimeo";
  return host.slice(0, 100) || undefined;
}

function sessionFromRow(row: JsonRow): WorkspaceSession { return { id: String(row.id), projectId: String(row.project_id), title: String(row.title), status: row.status as WorkspaceSession["status"], activeReferenceId: row.active_reference_id ? String(row.active_reference_id) : undefined, activeBlueprintId: row.active_blueprint_id ? String(row.active_blueprint_id) : undefined, createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function referenceFromRow(row: JsonRow): WorkspaceReference { return { id: String(row.id), projectId: String(row.project_id), sessionId: String(row.session_id), kind: row.kind as WorkspaceReference["kind"], status: row.status as WorkspaceReference["status"], title: String(row.title), sourceUrl: String(row.source_url), platform: row.platform ? String(row.platform) : undefined, instruction: String(row.instruction), trustedInstructions: false, metadata: parseJson(row.metadata_json, {}), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function analysisFromRow(row: JsonRow): WorkspaceAnalysis { const result = parseJson<ReferenceAnalysisResult | null>(row.result_json, null); return { id: String(row.id), referenceId: String(row.reference_id), status: row.status as WorkspaceAnalysis["status"], provider: String(row.provider), result: row.status === "COMPLETED" ? result : null, error: row.error ? String(row.error) : undefined, createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function blueprintFromRow(row: JsonRow): WorkspaceBlueprint { return { id: String(row.id), projectId: String(row.project_id), analysisId: String(row.analysis_id), name: String(row.name), type: row.type as WorkspaceBlueprint["type"], status: row.status as WorkspaceBlueprint["status"], version: Number(row.version), schemaVersion: row.schema_version as WorkspaceBlueprint["schemaVersion"], document: parseJson(row.document_json, {} as ReactVideoBlueprintDocument), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function previewFromRow(row: JsonRow): WorkspacePreview { return { id: String(row.id), blueprintId: String(row.blueprint_id), blueprintVersion: Number(row.blueprint_version), artifactId: String(row.artifact_id), status: row.status as WorkspacePreview["status"], summary: parseJson(row.summary_json, {}), createdAt: String(row.created_at) }; }
function taskFromRow(row: JsonRow): WorkspaceTask { return { id: String(row.id), projectId: String(row.project_id), sessionId: String(row.session_id), kind: String(row.kind), status: row.status as WorkspaceTask["status"], progress: Number(row.progress), stage: String(row.stage), targetId: row.target_id ? String(row.target_id) : undefined, error: row.error ? String(row.error) : undefined, createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function artifactFromRow(row: JsonRow): WorkspaceArtifact { return { id: String(row.id), projectId: String(row.project_id), kind: String(row.kind), name: String(row.name), mimeType: String(row.mime_type), relativePath: String(row.relative_path), checksum: String(row.checksum), sizeBytes: Number(row.size_bytes), metadata: parseJson(row.metadata_json, {}), createdAt: String(row.created_at) }; }
function pipelineFromRow(row: JsonRow): WorkspacePipelineVersion { return { id: String(row.id), projectId: String(row.project_id), blueprintId: String(row.blueprint_id), blueprintVersion: Number(row.blueprint_version), status: row.status as WorkspacePipelineVersion["status"], before: parseJson(row.before_json, {}), after: parseJson(row.after_json, {}), diff: parseJson(row.diff_json, []), createdAt: String(row.created_at), appliedAt: row.applied_at ? String(row.applied_at) : undefined, rolledBackAt: row.rolled_back_at ? String(row.rolled_back_at) : undefined }; }
function patternFromRow(row: JsonRow): WorkspacePattern { return { id: String(row.id), projectId: String(row.project_id), sourceBlueprintId: String(row.source_blueprint_id), name: String(row.name), category: String(row.category), status: row.status as WorkspacePattern["status"], version: Number(row.version), confidence: Number(row.confidence), data: parseJson(row.data_json, {}), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function memoryFromRow(row: JsonRow): WorkspaceMemory { return { id: String(row.id), projectId: String(row.project_id), sessionId: row.session_id ? String(row.session_id) : undefined, level: row.level as WorkspaceMemory["level"], kind: String(row.kind), status: row.status as WorkspaceMemory["status"], title: String(row.title), content: parseJson(row.content_json, {}), version: Number(row.version), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }; }
function messageFromRow(row: JsonRow): WorkspaceMessage { return { id: String(row.id), sessionId: String(row.session_id), role: row.role as WorkspaceMessage["role"], content: String(row.content), intent: row.intent ? String(row.intent) : undefined, context: parseJson(row.context_json, {}), createdAt: String(row.created_at) }; }
function auditFromRow(row: JsonRow): WorkspaceAuditEntry { return { id: String(row.id), projectId: row.project_id ? String(row.project_id) : undefined, sessionId: row.session_id ? String(row.session_id) : undefined, action: String(row.action), targetType: String(row.target_type), targetId: row.target_id ? String(row.target_id) : undefined, summary: String(row.summary), metadata: parseJson(row.metadata_json, {}), createdAt: String(row.created_at) }; }
function evaluationFromRow(row: JsonRow): WorkspaceEvaluation { return { id: String(row.id), projectId: String(row.project_id), pipelineVersionId: String(row.pipeline_version_id), artifactId: row.artifact_id ? String(row.artifact_id) : undefined, status: row.status as WorkspaceEvaluation["status"], scores: parseJson(row.scores_json, {}), findings: parseJson(row.findings_json, []), createdAt: String(row.created_at) }; }
