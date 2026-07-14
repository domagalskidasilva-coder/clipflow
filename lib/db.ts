import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const globalDatabase = globalThis as typeof globalThis & {
  __clipflowDatabase?: Database.Database;
};

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const migrations: Migration[] = [
  {
    version: 1,
    name: "project_and_media_jobs",
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        run_after INTEGER NOT NULL,
        lease_until INTEGER,
        locked_by TEXT,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS jobs_claim_idx
        ON jobs(status, run_after, lease_until, created_at);
    `,
  },
  {
    version: 2,
    name: "ai_workspace_foundation",
    sql: `
      CREATE TABLE IF NOT EXISTS workspace_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        active_reference_id TEXT,
        active_blueprint_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        intent TEXT,
        context_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES workspace_sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_references (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        source_url TEXT NOT NULL,
        platform TEXT,
        instruction TEXT NOT NULL,
        trusted_instructions INTEGER NOT NULL DEFAULT 0,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (session_id) REFERENCES workspace_sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_captures (
        id TEXT PRIMARY KEY,
        reference_id TEXT NOT NULL,
        capture_type TEXT NOT NULL,
        checksum TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (reference_id) REFERENCES workspace_references(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_analyses (
        id TEXT PRIMARY KEY,
        reference_id TEXT NOT NULL,
        status TEXT NOT NULL,
        provider TEXT NOT NULL,
        result_json TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (reference_id) REFERENCES workspace_references(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_blueprints (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        analysis_id TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        version INTEGER NOT NULL,
        schema_version TEXT NOT NULL,
        document_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (analysis_id) REFERENCES workspace_analyses(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_blueprint_revisions (
        id TEXT PRIMARY KEY,
        blueprint_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        document_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (blueprint_id, version),
        FOREIGN KEY (blueprint_id) REFERENCES workspace_blueprints(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_previews (
        id TEXT PRIMARY KEY,
        blueprint_id TEXT NOT NULL,
        blueprint_version INTEGER NOT NULL,
        artifact_id TEXT NOT NULL,
        status TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (blueprint_id) REFERENCES workspace_blueprints(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_approvals (
        id TEXT PRIMARY KEY,
        blueprint_id TEXT NOT NULL,
        blueprint_version INTEGER NOT NULL,
        decision TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (blueprint_id) REFERENCES workspace_blueprints(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_pipeline_versions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        blueprint_id TEXT NOT NULL,
        blueprint_version INTEGER NOT NULL,
        status TEXT NOT NULL,
        before_json TEXT NOT NULL,
        after_json TEXT NOT NULL,
        diff_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        applied_at TEXT,
        rolled_back_at TEXT,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (blueprint_id) REFERENCES workspace_blueprints(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        progress INTEGER NOT NULL,
        stage TEXT NOT NULL,
        target_id TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (session_id) REFERENCES workspace_sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_artifacts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        checksum TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_patterns (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        source_blueprint_id TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        status TEXT NOT NULL,
        version INTEGER NOT NULL,
        confidence REAL NOT NULL,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (source_blueprint_id) REFERENCES workspace_blueprints(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_memories (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        session_id TEXT,
        level TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        content_json TEXT NOT NULL,
        version INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (session_id) REFERENCES workspace_sessions(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS workspace_evaluations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        pipeline_version_id TEXT NOT NULL,
        artifact_id TEXT,
        status TEXT NOT NULL,
        scores_json TEXT NOT NULL,
        findings_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (pipeline_version_id) REFERENCES workspace_pipeline_versions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_audit_logs (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        session_id TEXT,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        summary TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bridge_origins (
        origin TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        paired_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS workspace_references_project_idx
        ON workspace_references(project_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS workspace_analyses_reference_idx
        ON workspace_analyses(reference_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS workspace_blueprints_project_idx
        ON workspace_blueprints(project_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS workspace_tasks_project_idx
        ON workspace_tasks(project_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS workspace_audit_project_idx
        ON workspace_audit_logs(project_id, created_at DESC);
    `,
  },
  {
    version: 3,
    name: "workspace_deep_analysis_jobs",
    sql: `
      ALTER TABLE jobs ADD COLUMN target_id TEXT;
      CREATE INDEX IF NOT EXISTS jobs_target_idx
        ON jobs(type, target_id, status, created_at);
    `,
  },
  {
    version: 4,
    name: "worker_heartbeats",
    sql: `
      CREATE TABLE IF NOT EXISTS worker_heartbeats (
        worker_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS worker_heartbeats_seen_idx
        ON worker_heartbeats(status, last_seen_at DESC);
    `,
  },
];

export function clipflowDataDirectory(): string {
  return process.env.CLIPFLOW_DATA_DIR ?? path.join(process.cwd(), ".clipflow-data");
}

export function database(): Database.Database {
  if (globalDatabase.__clipflowDatabase) return globalDatabase.__clipflowDatabase;

  const directory = clipflowDataDirectory();
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(directory, 0o700); } catch { /* POSIX permissions may be unavailable. */ }

  const target = path.join(directory, "clipflow.db");
  const db = new Database(target);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  applyMigrations(db);
  for (const databaseFile of [target, `${target}-wal`, `${target}-shm`]) {
    try { fs.chmodSync(databaseFile, 0o600); } catch { /* File may not exist or POSIX permissions may be unavailable. */ }
  }
  globalDatabase.__clipflowDatabase = db;
  return db;
}

function applyMigrations(db: Database.Database): void {
  const applied = db.prepare("SELECT 1 FROM schema_migrations WHERE version = ?");
  const record = db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)");

  for (const migration of migrations) {
    if (applied.get(migration.version)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      record.run(migration.version, migration.name, new Date().toISOString());
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Transaction may already be closed. */ }
      throw error;
    }
  }
}
