import { ComputeValidationQueue, ComputeValidationRetryConflict, computeValidationSourceForTrace, readComputeValidation } from '../core/computeValidation.js';
import type { ComputeValidationRetryInput, ComputeValidationRetryReceipt } from '../contracts/computeValidation.js';
import { RunInitialStateStore } from '../run/initialState.js';
import { deploymentSettingInputSchema, hostingAddressInputSchema, hostingSubdomainSchema, RESERVED_HOSTING_SUBDOMAINS } from '../contracts/projectDeployment.js';
import { readProjectLearning } from './learningRead.js';
import type { ProjectLearningInput, ProjectLearningCursor } from '../contracts/projectLearning.js';
import { initializeProjectContext, readProjectContext, projectContextHistory, updateProjectContext } from './context.js';
import { learningReceipt } from '../skills/learningReceipts.js';
import type { ProjectContextUpdate } from '../contracts/projectContext.js';
import { PlatformSettingsStore } from '../platform/settings.js';
import { repositorySyncSchema, type RepositorySync } from '../contracts/repositorySync.js';
import { randomUUID } from 'node:crypto';
import { compactRunSchema, type PageCursor, type ProjectPageInput, type RunPageInput } from '../contracts/clientExperience.js';
import { orgRunLimitSchema, type OrgRunCapacity } from '../contracts/projects.js';
import { RUN_ENGLISH_UNDETERMINED, runEnglishSchema, type RunEnglish } from '../contracts/runEnglish.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openStoreHandle, STORE_BUSY_TIMEOUT_MS } from '../core/stores.js';
import { runStatsSchema, type RunStats } from '../contracts/runStats.js';
import { ledgerRows, runPayerLedgerSchema, type RunPayerLedger } from '../contracts/runPayers.js';
import {
  artifactManifestSchema,
  acceptDeliveryInputSchema, deliveryAcceptanceSchema, type DeliveryAcceptance,
  commitShaSchema,
  createProjectInputSchema,
  createProjectRunInputSchema,
  rerunProjectRunInputSchema,
  runRequestedViaSchema,
  type RunRequestedVia,
  runSeedSchema,
  runTitleReceiptSchema,
  runTitleSchema,
  type RunTitleReceipt,
  startProjectRunInputSchema,
  idempotencyKeySchema,
  organisationIdSchema,
  principalIdSchema,
  projectIdSchema,
  projectRunHostPathsSchema,
  projectRunIdSchema,
  projectRunSchema, githubAccessRequiredSchema, type GitHubAccessRequired,
  projectRunStatusSchema,
  projectSchema,
  projectShowcaseSchema,
  publicationIdSchema,
  publicationReceiptSchema,
  publicationSchema,
  publicationStatusSchema,
  repositoryReceiptSchema,
  repositoryRunBaseSchema,
  type RepositoryRunBase,
  repositoryStatusSchema,
  type ArtifactManifest,
  type CreateProjectInput,
  type RunSeed,
  type StartProjectRunInput,
  type Project,
  type ProjectRun,
  type PlatformLiveRun,
  type ProjectRunHostPaths,
  type ProjectRunStatus,
  type Publication,
  type PublicationReceipt,
  type PublicationStatus,
  type RepositoryReceipt,
  type RepositoryStatus,
} from '../contracts/projects.js';
import { artifactManifestHash } from './artifacts.js';
import { captureAcceptanceSpec, parseAcceptanceSpec } from '../run/acceptanceSpec.js';
import type { AcceptanceSpec, ChecklistSource } from '../contracts/acceptanceChecklist.js';
import type { DepthMode } from '../contracts/depthRouting.js';
import { MAX_READ_RUN_BYTES, MAX_READ_RUN_FILES } from '../contracts/readRuns.js';

/** An acceptance list a run carries, and who wrote it. */
export interface RunAcceptance {
  readonly spec: AcceptanceSpec;
  readonly source: ChecklistSource;
}

/**
 * The `project_runs` table, parameterised by its NAME — the one table whose
 * definition is needed twice.
 *
 * It is a function rather than a literal because the status CHECK gained
 * `'partial'` on 2026-09-22 and SQLite cannot add or widen a CHECK by
 * `ALTER TABLE`. A store created before that date would refuse every landed
 * run, so `migrateProjectRunsForPartial` rebuilds it under a temporary name —
 * the documented SQLite table-rebuild procedure — and that rebuild must use
 * THIS definition, not a second copy of it that could drift from it.
 */
function projectRunsTable(name: string): string {
  return `
CREATE TABLE IF NOT EXISTS ${name} (
  project_run_id                TEXT PRIMARY KEY,
  project_id                    TEXT NOT NULL,
  org_id                        TEXT NOT NULL REFERENCES auth_organisations(org_id),
  requested_by_principal_id     TEXT NOT NULL REFERENCES auth_principals(principal_id),
  request_key                   TEXT NOT NULL,
  goal                          TEXT NOT NULL,
  status                        TEXT NOT NULL CHECK (status IN ('queued','running','delivered','partial','failed','cancelled')),
  workspace_path                TEXT NOT NULL,
  runs_path                     TEXT NOT NULL,
  log_path                      TEXT NOT NULL,
  skills_path                   TEXT,
  trace_id                      TEXT,
  stats_json                    TEXT CHECK (stats_json IS NULL OR json_valid(stats_json)),
  artifact_manifest_json        TEXT CHECK (artifact_manifest_json IS NULL OR json_valid(artifact_manifest_json)),
  artifact_manifest_hash        TEXT,
  error                         TEXT,
  created_at                    TEXT NOT NULL,
  started_at                    TEXT,
  ended_at                      TEXT,
  updated_at                    TEXT NOT NULL,
  UNIQUE (project_run_id, org_id),
  UNIQUE (project_id, request_key),
  FOREIGN KEY (project_id, org_id) REFERENCES projects(project_id, org_id),
  FOREIGN KEY (org_id, requested_by_principal_id)
    REFERENCES auth_memberships(org_id, principal_id),
  CHECK (
    (artifact_manifest_json IS NULL AND artifact_manifest_hash IS NULL) OR
    (artifact_manifest_json IS NOT NULL AND artifact_manifest_hash IS NOT NULL)
  )
);
`;
}

/**
 * The `project_run_payers` table, parameterised by its NAME for the same
 * reason as `projectRunsTable`: its `source` CHECK gained `'run'` on
 * 2026-09-25 (a comparison rerun's model override), and a CHECK is widened
 * only by a rebuild (`migrateRunPayersForRunSource`).
 */
function projectRunPayersTable(name: string): string {
  return `
CREATE TABLE IF NOT EXISTS ${name} (
  project_run_id TEXT NOT NULL REFERENCES project_runs(project_run_id),
  tier           TEXT NOT NULL CHECK (tier IN ('l1','l2','l3')),
  org_id         TEXT NOT NULL REFERENCES auth_organisations(org_id),
  selection      TEXT NOT NULL,
  provider       TEXT NOT NULL,
  payer          TEXT NOT NULL CHECK (payer IN ('host-subscription','principal-subscription','org-key','host-key','host-selfhosted')),
  source         TEXT NOT NULL CHECK (source IN ('run','account','org','host')),
  recorded_at    TEXT NOT NULL,
  PRIMARY KEY (project_run_id, tier)
);
`;
}

/**
 * Projects share the primary product SQLite store with identity, registry and
 * ledger state. The browser never chooses a workspace, runs directory or log
 * path: those host-owned values enter only through `createProjectRun` after a
 * control-plane UUID has been allocated.
 */
export const PROJECT_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS org_run_limits (
  org_id TEXT PRIMARY KEY REFERENCES auth_organisations(org_id),
  max_concurrent INTEGER NOT NULL CHECK (max_concurrent IN (0, 1))
);
CREATE TABLE IF NOT EXISTS projects (
  project_id                    TEXT PRIMARY KEY,
  org_id                        TEXT NOT NULL REFERENCES auth_organisations(org_id),
  created_by_principal_id       TEXT NOT NULL REFERENCES auth_principals(principal_id),
  name                          TEXT NOT NULL,
  slug                          TEXT NOT NULL,
  initial_prompt                TEXT NOT NULL,
  status                        TEXT NOT NULL CHECK (status IN ('active','archived')),
  github_installation_id        TEXT NOT NULL,
  repository_target_owner       TEXT NOT NULL,
  repository_target_name        TEXT NOT NULL,
  repository_visibility         TEXT NOT NULL CHECK (repository_visibility IN ('private','public')),
  repository_status             TEXT NOT NULL CHECK (repository_status IN ('pending','creating','ready','failed')),
  repository_id                 TEXT,
  repository_full_name          TEXT,
  repository_url                TEXT,
  repository_default_branch     TEXT,
  repository_error              TEXT,
  created_at                    TEXT NOT NULL,
  updated_at                    TEXT NOT NULL,
  UNIQUE (project_id, org_id),
  UNIQUE (org_id, slug),
  FOREIGN KEY (org_id, created_by_principal_id)
    REFERENCES auth_memberships(org_id, principal_id),
  CHECK (
    repository_status <> 'ready' OR
    (repository_id IS NOT NULL AND repository_full_name IS NOT NULL AND
     repository_url IS NOT NULL AND repository_default_branch IS NOT NULL)
  )
);

${projectRunsTable('project_runs')}
CREATE TABLE IF NOT EXISTS project_run_cancel_requests (
  project_run_id TEXT PRIMARY KEY REFERENCES project_runs(project_run_id),
  requested_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_publications (
  publication_id                TEXT PRIMARY KEY,
  project_run_id                TEXT NOT NULL UNIQUE,
  org_id                        TEXT NOT NULL REFERENCES auth_organisations(org_id),
  idempotency_key               TEXT NOT NULL,
  manifest_hash                 TEXT NOT NULL,
  status                        TEXT NOT NULL CHECK (status IN ('pending','publishing','published','failed')),
  repository_id                 TEXT,
  repository_full_name          TEXT,
  repository_url                TEXT,
  commit_sha                    TEXT,
  -- The branch head OBSERVED before this publication. NOT in the CHECK below:
  -- a first publication legitimately has no base, and SQLite cannot add a
  -- CHECK by ALTER TABLE, so constraining it would leave fresh and migrated
  -- stores with different constraints.
  base_sha                      TEXT,
  seed_commit_sha               TEXT,
  error                         TEXT,
  created_at                    TEXT NOT NULL,
  updated_at                    TEXT NOT NULL,
  published_at                  TEXT,
  UNIQUE (org_id, idempotency_key),
  FOREIGN KEY (project_run_id, org_id)
    REFERENCES project_runs(project_run_id, org_id),
  CHECK (
    status <> 'published' OR
    (repository_id IS NOT NULL AND repository_full_name IS NOT NULL AND
     repository_url IS NOT NULL AND commit_sha IS NOT NULL AND published_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS projects_org_updated_idx
  ON projects(org_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS project_runs_project_created_idx
  ON project_runs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS project_runs_org_status_idx
  ON project_runs(org_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS project_publications_org_status_idx
  ON project_publications(org_id, status, created_at DESC);

CREATE TRIGGER IF NOT EXISTS projects_org_immutable
BEFORE UPDATE OF org_id ON projects
WHEN NEW.org_id <> OLD.org_id
BEGIN
  SELECT RAISE(ABORT, 'projects.org_id is immutable');
END;

CREATE TRIGGER IF NOT EXISTS project_runs_identity_immutable
BEFORE UPDATE OF project_id, org_id, requested_by_principal_id, workspace_path, runs_path, log_path
ON project_runs
WHEN NEW.project_id <> OLD.project_id
  OR NEW.org_id <> OLD.org_id
  OR NEW.requested_by_principal_id <> OLD.requested_by_principal_id
  OR NEW.workspace_path <> OLD.workspace_path
  OR NEW.runs_path <> OLD.runs_path
  OR NEW.log_path <> OLD.log_path
BEGIN
  SELECT RAISE(ABORT, 'project run identity and host paths are immutable');
END;

/*
 * WHO PAID FOR THIS RUN, DURABLY, FOR EVERY RUN.
 *
 * The three-row RunPayerLedger is built for every run, but it only ever
 * survived the process when a run touched a CLI subscription: the
 * onSubscriptionTransport hook journals it, and nothing else did. A run
 * funded entirely by an organisation or host API key left no payer record at
 * all, so the one question a hosted platform must answer about a finished run
 * — who paid for it — had no answer for exactly the runs a bill depends on.
 *
 * Three rows per run, written in the SAME transaction as the queued->running
 * transition (startProjectRun), so a tenant run cannot be observed as running
 * while nobody knows who pays for it. NOT a universal invariant of the table:
 * the synthetic retrieval-benchmark harness in cli/retrievalProjectAttempt.ts
 * transitions its own rows directly, and its bookkeeping source run has no
 * payer because it spends nothing. Every run the coordinator starts has one.
 * The rows are immutable: the ledger describes a decision already taken, and
 * a payer that could be edited afterwards would be worth nothing as evidence.
 *
 * NO SECRETS. A row names a selector, a transport, a payer KIND and which
 * level chose it — never a credential, and never tenant-supplied text.
 */
${projectRunPayersTable('project_run_payers')}
CREATE INDEX IF NOT EXISTS project_run_payers_org_idx ON project_run_payers(org_id, payer);

CREATE TRIGGER IF NOT EXISTS project_run_payers_immutable
BEFORE UPDATE ON project_run_payers
BEGIN
  SELECT RAISE(ABORT, 'a recorded payer is immutable');
END;

/*
 * THE ACCEPTANCE CRITERIA A USER APPROVED for one run, captured by the host
 * before the run existed (docs/decisions/acceptance-contract-2026-09-14.md). One row
 * per run that carried a list, written in the SAME transaction as the run
 * reservation, so a queued run is never observable without the list it was
 * launched with. Immutable: it is what the run was asked to show, and a list
 * that could be edited afterwards would make every later reading of the
 * run's acceptance meaningless. Additive under decision gate 0 (hardened
 * SQLite, closed 2026-09-18); scoped to the run's organisation (R6). The
 * text is the user's, stored as data and never used as a key or path (R2).
 */
CREATE TABLE IF NOT EXISTS project_run_acceptance (
  project_run_id TEXT PRIMARY KEY REFERENCES project_runs(project_run_id),
  org_id         TEXT NOT NULL REFERENCES auth_organisations(org_id),
  spec_json      TEXT NOT NULL CHECK (json_valid(spec_json)),
  digest         TEXT NOT NULL,
  recorded_at    TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS project_run_acceptance_immutable
BEFORE UPDATE ON project_run_acceptance
BEGIN
  SELECT RAISE(ABORT, 'an approved acceptance list is immutable');
END;

CREATE TRIGGER IF NOT EXISTS project_publications_identity_immutable
BEFORE UPDATE OF project_run_id, org_id, idempotency_key, manifest_hash
ON project_publications
WHEN NEW.project_run_id <> OLD.project_run_id
  OR NEW.org_id <> OLD.org_id
  OR NEW.idempotency_key <> OLD.idempotency_key
  OR NEW.manifest_hash <> OLD.manifest_hash
BEGIN
  SELECT RAISE(ABORT, 'publication identity is immutable');
END;
`;

/**
 * Widen the `project_runs.status` CHECK to admit `'partial'`, by rebuilding the
 * table.
 *
 * WHY A REBUILD AND NOT AN `ALTER TABLE`. SQLite has no way to add or relax a
 * CHECK in place — the note on `project_publications.base_sha` in the DDL above
 * says so about the same limitation, and the case-folded projects index says it
 * again. There the answer was to express the constraint as an INDEX instead,
 * which a store can gain later. A column CHECK has no such equivalent, so a
 * store created before 2026-09-22 would reject every landed run with
 * `CHECK constraint failed` and the whole partial-delivery path would be dead
 * on exactly the deployment it was written for.
 *
 * The steps are SQLite's own documented table-rebuild procedure
 * (https://sqlite.org/lang_altertable.html): foreign keys off, one
 * transaction, copy into a new table, drop, rename, rebuild the indexes and
 * trigger the drop took with it. Two details are not boilerplate:
 *
 *   - the copy is driven by the OLD table's actual column list, and any column
 *     it holds that the fresh definition lacks is re-added before the insert.
 *     Every additive migration below (`repository_base_json`, `bytes_expired_at`
 *     and friends) lives in the live table and not in the DDL constant, so a
 *     copy driven by the constant would silently drop columns of real data.
 *   - it is a no-op the moment the stored schema already names `'partial'`, so
 *     it runs once per store and never on a fresh one.
 */
function migrateProjectRunsForPartial(db: Database.Database): void {
  rebuildTableUnlessSchemaNames(db, 'project_runs', `'partial'`, projectRunsTable);
}

/**
 * Widen `project_run_payers.source` to admit `'run'`, by the same rebuild. The
 * payer rows are immutable evidence, so the rebuild copies them verbatim and
 * the DDL re-run restores their immutability trigger with the index.
 */
function migrateRunPayersForRunSource(db: Database.Database): void {
  rebuildTableUnlessSchemaNames(db, 'project_run_payers', `'run'`, projectRunPayersTable);
}

/** The one rebuild procedure, documented on `migrateProjectRunsForPartial`. */
function rebuildTableUnlessSchemaNames(
  db: Database.Database,
  table: string,
  marker: string,
  definition: (name: string) => string
): void {
  const stored = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table) as { sql: string | null } | undefined;
  if (!stored?.sql || stored.sql.includes(marker)) return;
  const temporary = `${table}_rebuild`;
  const columnsOf = (table: string): string[] =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
      (column) => column.name
    );
  const oldColumns = columnsOf(table);
  const foreignKeysWereOn =
    (db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number } | undefined)
      ?.foreign_keys === 1;
  // Outside the transaction: SQLite ignores this pragma inside one.
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec('BEGIN');
    try {
      db.exec(`DROP TABLE IF EXISTS ${temporary}`);
      db.exec(definition(temporary));
      const fresh = columnsOf(temporary);
      for (const column of oldColumns) {
        if (!fresh.includes(column)) db.exec(`ALTER TABLE ${temporary} ADD COLUMN ${column} TEXT`);
      }
      const list = oldColumns.join(', ');
      db.exec(`INSERT INTO ${temporary} (${list}) SELECT ${list} FROM ${table}`);
      db.exec(`DROP TABLE ${table}`);
      db.exec(`ALTER TABLE ${temporary} RENAME TO ${table}`);
      // The drop took the table's indexes and its identity trigger with it.
      // Re-running the whole DDL is the honest way to restore them: every
      // statement in it is `IF NOT EXISTS`, so it recreates exactly what is
      // missing and cannot drift from a second hand-written copy.
      db.exec(PROJECT_TABLES_DDL);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    if (foreignKeysWereOn) db.exec('PRAGMA foreign_keys=ON');
  }
}

const RUN_TRANSITIONS: Readonly<Record<ProjectRunStatus, readonly ProjectRunStatus[]>> = {
  queued: ['running', 'failed', 'cancelled'],
  // 'partial' is terminal like its siblings, and reachable only from
  // 'running': a landed run is one that was in flight and stopped on its own
  // budget. It is NOT a step on the way to 'delivered' — the next attempt is
  // its own run, seeded from this one's workspace.
  running: ['delivered', 'partial', 'failed', 'cancelled'],
  delivered: [],
  partial: [],
  failed: [],
  cancelled: [],
};

const REPOSITORY_TRANSITIONS: Readonly<Record<RepositoryStatus, readonly RepositoryStatus[]>> = {
  pending: ['creating', 'failed'],
  creating: ['ready', 'failed'],
  ready: [],
  failed: ['creating'],
};

const PUBLICATION_TRANSITIONS: Readonly<Record<PublicationStatus, readonly PublicationStatus[]>> = {
  pending: ['publishing', 'failed'],
  publishing: ['published', 'failed'],
  published: [],
  failed: ['publishing'],
};

/** A requested hosting address outside the grammar, or reserved by the platform. */
export class HostingAddressInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HostingAddressInvalid';
  }
}

export class ProjectStateConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectStateConflict';
  }
}

interface ProjectRow {
  execution_target_json?: string | null;
  project_id: string;
  org_id: string;
  created_by_principal_id: string;
  name: string;
  slug: string;
  initial_prompt: string;
  status: string;
  /** NULL on a project created before 2026-10-06: listed, as it was. */
  showcase: string | null;
  follow_upstream: string | null;
  deployment_destination: string | null;
  hosting_subdomain?: string | null;
  github_installation_id: string;
  repository_source_json: string | null;
  repository_target_owner: string;
  repository_target_name: string;
  repository_visibility: string;
  repository_status: string;
  repository_id: string | null;
  repository_full_name: string | null;
  repository_url: string | null;
  repository_default_branch: string | null;
  repository_error: string | null;
  created_at: string;
  updated_at: string;
}

interface ProjectRunRow {
  execution_target_json?: string | null;
  github_access_json?: string | null;
  project_run_id: string;
  project_id: string;
  org_id: string;
  requested_by_principal_id: string;
  request_key: string;
  goal: string;
  status: string;
  repository_base_json: string | null;
  workspace_path: string;
  runs_path: string;
  log_path: string;
  skills_path?: string | null;
  bytes_expired_at?: string | null;
  rerun_of_run_id?: string | null;
  resume_of_run_id?: string | null;
  base_run_id?: string | null;
  read_run_ids_json?: string | null;
  requested_via_json?: string | null;
  context_version?: number | null;
  model_overrides_json?: string | null;
  requested_timeout_ms?: number | null;
  seed_json?: string | null;
  depth?: string | null;
  title?: string | null;
  title_receipt_json?: string | null;
  trace_id: string | null;
  stats_json: string | null;
  artifact_manifest_json: string | null;
  artifact_manifest_hash: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  updated_at: string;
}

interface PublicationRow {
  publication_id: string;
  project_run_id: string;
  org_id: string;
  idempotency_key: string;
  manifest_hash: string;
  status: string;
  repository_id: string | null;
  repository_full_name: string | null;
  repository_url: string | null;
  commit_sha: string | null;
  base_sha: string | null;
  pull_request_url: string | null;
  git_json: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

/** One spelling of a run's read runs: sorted, so two orders of one list are one request. */
function encodeReadRunIds(runIds: readonly string[] | undefined): string | null {
  return runIds?.length ? JSON.stringify([...runIds].sort()) : null;
}

function parseJson(value: string, label: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch (error) {
    throw new Error(`${label} is corrupt JSON: ${(error as Error).message}`);
  }
}

function projectFromRow(row: ProjectRow): Project {
  return projectSchema.parse({
    executionTarget: row.execution_target_json ? parseJson(row.execution_target_json, 'execution target') : { kind: 'hosted' },
    projectId: row.project_id,
    orgId: row.org_id,
    createdByPrincipalId: row.created_by_principal_id,
    name: row.name,
    slug: row.slug,
    initialPrompt: row.initial_prompt,
    status: row.status,
    showcase: row.showcase ?? 'listed',
    followUpstream: row.follow_upstream === '1',
    deploymentDestination: row.deployment_destination ?? 'none',
    hostingSubdomain: row.hosting_subdomain ?? null,
    repositoryTarget: {
      installationId: row.github_installation_id,
      owner: row.repository_target_owner,
      name: row.repository_target_name,
      visibility: row.repository_visibility,
      ...(row.repository_source_json ? { source: parseJson(row.repository_source_json, 'repository source') } : {}),
    },
    repositoryStatus: row.repository_status,
    repositoryId: row.repository_id,
    repositoryFullName: row.repository_full_name,
    repositoryUrl: row.repository_url,
    defaultBranch: row.repository_default_branch,
    repositoryError: row.repository_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

/**
 * Locate the JSON trace for a project run. The coordinator names the file
 * `{projectRunId}.json` under `runsPath`; a stored `traceId` may differ for
 * legacy rows. Missing files stay missing — queued runs have none.
 */
export function resolveProjectRunTraceFile(input: {
  readonly projectRunId: string;
  readonly runsPath: string;
  readonly traceId?: string | null;
}): string | null {
  const names = new Set([`${input.projectRunId}.json`]);
  if (input.traceId) names.add(`${input.traceId}.json`);
  for (const name of names) {
    const file = path.join(input.runsPath, name);
    if (existsSync(file)) return file;
  }
  return null;
}

/**
 * THE rule a run must meet for another run of its project to start from it
 * (`baseRunId`) or read it (`readRunIds`): this project's, delivered or
 * partial, not a comparison rerun, its bytes retained, with a saved manifest.
 * `iterationBase` refuses by it, and the runs readiness offers are filtered
 * by it.
 */
export function iterationEligible(run: ProjectRun, projectId: string): boolean {
  return run.projectId === projectId && !run.rerunOf && ['delivered', 'partial'].includes(run.status) &&
    !run.bytesExpiredAt && Boolean(run.artifactManifest) && Boolean(run.artifactManifestHash);
}

function isRunLookupId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,254}$/.test(value);
}

/**
 * A persisted door is attribution, not evidence anything decides from: one
 * that no longer parses reads as unknown rather than making its run, and
 * every reader of its project, unreadable.
 */
function requestedViaFromRow(json: string | null | undefined): { requestedVia?: RunRequestedVia } {
  if (!json) return {};
  try {
    const parsed = runRequestedViaSchema.safeParse(JSON.parse(json));
    return parsed.success ? { requestedVia: parsed.data } : {};
  } catch { return {}; }
}

function runFromRow(row: ProjectRunRow): ProjectRun {
  return projectRunSchema.parse({
    ...(row.github_access_json ? { githubAccess: parseJson(row.github_access_json, 'GitHub access') } : {}),
    projectRunId: row.project_run_id,
    executionTarget: row.execution_target_json ? parseJson(row.execution_target_json, 'execution target') : { kind: 'hosted' },
    projectId: row.project_id,
    orgId: row.org_id,
    requestedByPrincipalId: row.requested_by_principal_id,
    ...requestedViaFromRow(row.requested_via_json),
    requestKey: row.request_key,
    goal: row.goal,
    ...(row.title ? { title: row.title } : {}),
    bytesExpiredAt: row.bytes_expired_at ?? null,
    status: row.status,
    hostPaths: {
      workspacePath: row.workspace_path,
      runsPath: row.runs_path,
      logPath: row.log_path,
      ...(row.skills_path ? { skillsPath: row.skills_path } : {}),
    },
    ...(row.repository_base_json ? { repositoryBase: parseJson(row.repository_base_json, 'repository base') } : {}),
    ...(row.rerun_of_run_id ? { rerunOf: row.rerun_of_run_id } : {}),
    ...(row.resume_of_run_id ? { resumeOf: row.resume_of_run_id } : {}),
    ...(row.context_version != null ? { contextVersion: row.context_version } : {}),
    ...(row.base_run_id ? { baseRunId: row.base_run_id } : {}),
    ...(row.read_run_ids_json ? { readRunIds: parseJson(row.read_run_ids_json, 'read runs') } : {}),
    ...(row.model_overrides_json ? { modelOverrides: parseJson(row.model_overrides_json, 'model overrides') } : {}),
    ...(row.requested_timeout_ms != null ? { requestedTimeoutMs: row.requested_timeout_ms } : {}),
    ...(row.seed_json ? { seed: parseJson(row.seed_json, 'run seed') } : {}),
    ...(row.depth ? { depth: row.depth } : {}),
    traceId: row.trace_id,
    stats: row.stats_json === null ? null : runStatsSchema.parse(parseJson(row.stats_json, 'run stats')),
    artifactManifest:
      row.artifact_manifest_json === null
        ? null
        : artifactManifestSchema.parse(parseJson(row.artifact_manifest_json, 'artifact manifest')),
    artifactManifestHash: row.artifact_manifest_hash,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    updatedAt: row.updated_at,
  });
}

function publicationFromRow(row: PublicationRow): Publication {
  return publicationSchema.parse({
    publicationId: row.publication_id,
    projectRunId: row.project_run_id,
    orgId: row.org_id,
    idempotencyKey: row.idempotency_key,
    manifestHash: row.manifest_hash,
    status: row.status,
    repositoryId: row.repository_id,
    repositoryFullName: row.repository_full_name,
    repositoryUrl: row.repository_url,
    commitSha: row.commit_sha,
    // `?? null` deliberately: a store opened with `initialize: false` ran no
    // migration, so the column may be absent and better-sqlite3 yields
    // undefined. Degrade to null instead of failing the parse on every row.
    baseSha: row.base_sha ?? null,
    git: row.git_json ? parseJson(row.git_json, 'publication git receipt') : null,
    ...(row.pull_request_url ? { pullRequestUrl: row.pull_request_url } : {}),
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  });
}

function hostPaths(input: ProjectRunHostPaths): ProjectRunHostPaths {
  const parsed = projectRunHostPathsSchema.parse(input);
  for (const [name, value] of Object.entries(parsed)) {
    if (value.includes('\0') || !path.isAbsolute(value) || path.resolve(value) !== value) {
      throw new Error(`${name} must be a canonical absolute host path`);
    }
  }
  return parsed;
}

function boundedError(value: string | undefined): string | null {
  if (value === undefined) return null;
  if (value.length === 0 || value.length > 2_000) {
    throw new Error('error must contain 1..2000 characters');
  }
  return value;
}

function hasAsciiControl(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

function traceId(value: string | undefined): string | null {
  if (value === undefined) return null;
  if (
    value.length === 0 ||
    value.length > 255 ||
    value.includes('/') ||
    value.includes('\\') ||
    hasAsciiControl(value)
  ) {
    throw new Error('traceId must be a bounded path-safe identifier');
  }
  return value;
}

export interface ProjectStoreOptions {
  readonly initialize?: boolean;
  readonly closeOnClose?: boolean;
}

/**
 * Does this store already hold the project control plane?
 *
 * For READERS that must not bring it into being. `ProjectStore.open` applies
 * the DDL, which is right for the server that owns these tables and wrong for
 * an observer: a watcher pointed at a store that has never had a tenant would
 * otherwise CREATE the tenant tables as a side effect of looking. Read-only
 * connection, closed immediately.
 */
export function hasProjectTables(dbPath: string): boolean {
  let db: Database.Database;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
  } catch {
    return false;
  }
  try {
    return (
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_runs'")
        .get() !== undefined
    );
  } finally {
    db.close();
  }
}

/**
 * `CREATE INDEX` that REPORTS its refusal instead of throwing.
 *
 * Every index applied at open time is a constraint imposed on rows that
 * already exist, so "this store cannot satisfy it" is an expected answer, not
 * an exception: a deployment whose store predates the constraint must still
 * OPEN. The reason comes back so the caller can choose what to fall back to,
 * and tell the operator what it fell back from.
 */
function createIndexOrReason(db: Database.Database, sql: string): string | null {
  try {
    db.exec(sql);
    return null;
  } catch (error) {
    return String(error);
  }
}

/**
 * THE PLATFORM-ADMIN FOUNDERS: every (organisation, principal) pair where a
 * platform admin is the organisation's FIRST MEMBER (the login that created
 * it; on a store converged from pre-release invitations, its first owner) and
 * still holds `org:owner` there. The public showcase is defined over these
 * pairs and nothing else: a run is shown only when its requester and its
 * organisation form one (`listShowcaseRuns`), and a project can be eligible
 * only in an organisation that has one (`showcaseOrganisations`). One text for
 * both reads, so who is shown and what is eligible cannot drift.
 * Owning is not enough (owner decision 2026-10-09: never a client
 * organisation the admin was invited into): every invitation is minted by a
 * platform admin or the host CLI, at any role, so an admin who joined a
 * client's organisation as an owner would otherwise publish its work.
 * FIRST is ordered by wall-clock `created_at`, which a host clock stepping
 * back can misorder: a client founding while it ran fast, the admin admitted
 * after the step, and the admin would sort first. So the founder is anchored
 * to the organisation row, never written after any of its memberships (the
 * founding login stamps both from one clock reading, `AuthStore.completeLogin`;
 * a converged organisation exists before anyone joins it): a membership
 * stamped earlier than its organisation comes from such a step and founds
 * nothing. Such a step can still unseat a founder, which fails closed.
 * Product code never deletes or re-dates a membership; a tie fails closed too.
 */
const PLATFORM_ADMIN_FOUNDERS_SQL = `SELECT m.org_id, m.principal_id FROM auth_memberships m
  JOIN auth_organisations o ON o.org_id = m.org_id
  JOIN auth_platform_admins a ON a.principal_id = m.principal_id
  WHERE m.role = 'org:owner' AND m.created_at >= o.created_at
    AND NOT EXISTS (SELECT 1 FROM auth_memberships e
                     WHERE e.org_id = m.org_id AND e.principal_id <> m.principal_id
                       AND e.created_at <= m.created_at)`;

export class ProjectStore {
  /** Aggregate project work across the platform; the HTTP caller requires platform admin. */
  platformStats(since: string, now: string): import('../contracts/platformStats.js').PlatformProjectStats {
    const totals = this.db.prepare(`SELECT COUNT(*) AS projects, COALESCE(SUM(status = 'active'), 0) AS activeProjects FROM projects`)
      .get() as { projects: number; activeProjects: number };
    const runs = (this.db.prepare('SELECT COUNT(*) AS count FROM project_runs').get() as { count: number }).count;
    const live = this.db.prepare(`SELECT COALESCE(SUM(status = 'queued'), 0) AS queued,
      COALESCE(SUM(status = 'running'), 0) AS running FROM project_runs`).get() as { queued: number; running: number };
    const period = this.db.prepare(`SELECT COUNT(*) AS periodRuns,
      COALESCE(SUM(status = 'delivered'), 0) AS delivered, COALESCE(SUM(status = 'partial'), 0) AS partial,
      COALESCE(SUM(status = 'failed'), 0) AS failed, COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
      SUM(json_extract(stats_json, '$.costUsd')) AS recordedCostUsd,
      COALESCE(SUM(json_type(stats_json, '$.costUsd') IS NULL OR json_type(stats_json, '$.costUsd') = 'null'), 0) AS unmeteredRuns
      FROM project_runs WHERE created_at >= ? AND created_at <= ?`).get(since, now) as {
        periodRuns: number; delivered: number; partial: number; failed: number; cancelled: number;
        recordedCostUsd: number | null; unmeteredRuns: number;
      };
    const learningCost = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'skill_learning_jobs'").get()
      ? (this.db.prepare(`SELECT COALESCE(SUM(j.cost_usd), 0) AS cost FROM skill_learning_jobs j
        JOIN project_runs r ON r.project_run_id = j.run_id WHERE r.created_at >= ? AND r.created_at <= ?`)
        .get(since, now) as { cost: number }).cost : 0;
    return { ...totals, runs, ...live, ...period,
      recordedCostUsd: period.periodRuns === 0 ? 0 : period.recordedCostUsd === null ? null : period.recordedCostUsd + learningCost,
      daily: this.db.prepare(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count
        FROM project_runs WHERE created_at >= ? AND created_at <= ? GROUP BY day ORDER BY day`)
        .all(since, now) as Array<{ day: string; count: number }>,
    };
  }

  hasActiveLearningForPrincipal(principalId: string): boolean {
    if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'skill_learning_jobs'").get()) return false;
    return !!this.db.prepare("SELECT 1 FROM skill_learning_jobs WHERE status = 'running' AND json_extract(payload, '$.scope.principalId') = ? LIMIT 1").get(principalId);
  }
  private runWithLearning(row: ProjectRunRow): ProjectRun {
    const run = runFromRow(row);
    const learning = learningReceipt(this.db, run.projectRunId);
    return learning ? { ...run, learning } : run;
  }
  /** Long-running read revalidation; a captured Viewer is not a durable grant. */
  canReadProjectNow(principalId: string, orgId: string, projectId: string, activeOrgId = orgId): boolean {
    return !!this.db.prepare(`SELECT 1 FROM projects p WHERE p.org_id = ? AND p.project_id = ? AND p.status = 'active'
      AND (EXISTS (SELECT 1 FROM auth_memberships m WHERE m.org_id = p.org_id AND m.org_id = ? AND m.principal_id = ?)
        OR EXISTS (SELECT 1 FROM auth_platform_admins a WHERE a.principal_id = ?))`)
      .get(orgId, projectId, activeOrgId, principalId, principalId);
  }

  /** Saved validation provenance only; callers must authorise its source before opening evidence. */
  computeValidationSourceForTrace(validationRunId: string, orgId?: string) {
    return computeValidationSourceForTrace(this.db, validationRunId, orgId);
  }

  readComputeValidation(sourceRunId: string, orgId: string) {
    return readComputeValidation(this.db, sourceRunId, orgId);
  }

  /** Platform spending authority and active-org membership are re-read inside the write transaction. */
  retryComputeValidation(principalId: string, orgId: string, input: ComputeValidationRetryInput): ComputeValidationRetryReceipt {
    return this.db.transaction(() => {
      if (!this.db.prepare(`SELECT 1 FROM auth_platform_admins a JOIN auth_memberships m ON m.principal_id=a.principal_id
        WHERE a.principal_id=? AND m.org_id=? AND m.role IN ('org:member','org:admin','org:owner')`)
        .get(principalId, orgId)) throw new ComputeValidationRetryConflict('Current platform authority and org:member membership are required');
      const project = this.getProject(orgId, input.projectId);
      const source = this.getProjectRun(orgId, input.runId);
      if (!project || !source || source.projectId !== input.projectId) throw new ComputeValidationRetryConflict('Project run not found in the active organisation');
      const scope = { sourceRunId: input.runId, projectId: input.projectId, orgId };
      return new ComputeValidationQueue(this.db).retry(scope, principalId, input.idempotencyKey, () => {
        if (project.status !== 'active' || source.bytesExpiredAt || source.executionTarget.kind !== 'customer-device' ||
          !['delivered', 'partial', 'failed'].includes(source.status)) throw new ComputeValidationRetryConflict('Source must be a retained, ended Compute run in an active project');
        if (!this.db.prepare(`SELECT 1 FROM auth_memberships WHERE principal_id=? AND org_id=? AND role IN ('org:member','org:admin','org:owner')`)
          .get(source.requestedByPrincipalId, orgId)) throw new ComputeValidationRetryConflict('Source requester no longer has execution access');
        let initial;
        try { initial = new RunInitialStateStore(this.db).read(scope); }
        catch { throw new ComputeValidationRetryConflict('The captured initial state is unreadable'); }
        if (!initial || initial.externalConnectors || initial.principalId !== source.requestedByPrincipalId || initial.goal !== source.goal) {
          throw new ComputeValidationRetryConflict('A complete, matching initial state without external connectors is required');
        }
        const snapshot = this.db.prepare('SELECT digest FROM run_checkpoint_snapshots WHERE id=?').get(initial.snapshot.id) as { digest: string } | undefined;
        if (snapshot?.digest !== initial.snapshot.digest) throw new ComputeValidationRetryConflict('Initial workspace snapshot is unavailable');
        for (const reference of initial.readRuns?.readRuns ?? []) {
          const read = this.getProjectRun(orgId, reference.runId);
          if (!read || read.projectId !== input.projectId || read.bytesExpiredAt || read.artifactManifestHash !== reference.manifestHash) {
            throw new ComputeValidationRetryConflict('A referenced run is unavailable or expired');
          }
        }
        // Full byte integrity is checked by the existing materializer before any host launch.
        return initial.snapshot;
      });
    }).immediate();
  }

  private readonly db: Database.Database;
  private readonly closeOnClose: boolean;

  constructor(db: Database.Database, options: ProjectStoreOptions = {}) {
    this.db = db;
    this.closeOnClose = options.closeOnClose ?? false;
    this.db.pragma('foreign_keys = ON');
    this.db.pragma(`busy_timeout = ${STORE_BUSY_TIMEOUT_MS}`);
    if (options.initialize !== false) {
      this.db.exec(PROJECT_TABLES_DDL);
      // BEFORE the additive migration below, and before anything writes: a
      // store created prior to 2026-09-22 carries a status CHECK that refuses
      // `'partial'`, and the rebuild copies the table as it finds it.
      migrateProjectRunsForPartial(this.db);
      migrateRunPayersForRunSource(this.db);
      // The run family is gone (2026-10-03): the root agent is chosen from the
      // request, so a project no longer names one. `DROP COLUMN` is enough —
      // the column sits in no index, CHECK, trigger or foreign key — and it
      // runs once per store, never on a fresh one.
      if ((this.db.prepare('PRAGMA table_info(projects)').all() as { name: string }[]).some((column) => column.name === 'family')) {
        this.db.exec('ALTER TABLE projects DROP COLUMN family');
      }
      // ADDITIVE MIGRATION. `CREATE TABLE IF NOT EXISTS` does nothing to a
      // table that already exists, so a column added to the DDL above never
      // reaches a store created before it. Same guarded shape the auth store
      // uses. INSIDE this branch on purpose: `hasProjectTables` exists so a
      // reader may open a store with no control plane, and PRAGMA/ALTER there
      // would throw.
      //
      // No backfill and no guess: every publication that has ever succeeded in
      // this product was a first publish, so NULL — "this publication created
      // the branch" — is factually true for every pre-existing row.
      const publicationColumns = (
        this.db.prepare('PRAGMA table_info(project_publications)').all() as { name: string }[]
      ).map((column) => column.name);
      if (!publicationColumns.includes('base_sha')) {
        this.db.exec('ALTER TABLE project_publications ADD COLUMN base_sha TEXT');
      }
      if (!(this.db.pragma('table_info(project_runs)') as Array<{ name: string }>).some(column => column.name === 'requested_timeout_ms')) {
        this.db.exec('ALTER TABLE project_runs ADD COLUMN requested_timeout_ms INTEGER');
      }
      initializeProjectContext(this.db);
      if (!(this.db.pragma('table_info(project_runs)') as Array<{ name: string }>).some(column => column.name === 'context_version')) {
        this.db.exec('ALTER TABLE project_runs ADD COLUMN context_version INTEGER');
      }
      this.db.exec(`CREATE TRIGGER IF NOT EXISTS run_context_immutable BEFORE UPDATE OF context_version ON project_runs
        WHEN OLD.context_version IS NOT NEW.context_version
        BEGIN SELECT RAISE(ABORT, 'run context version is immutable'); END;`);
      for (const [table, column] of [
        ['projects', 'repository_source_json'],
        ['projects', 'showcase'],
        ['projects', 'follow_upstream'],
        ['projects', 'deployment_destination'],
        ['projects', 'execution_target_json'],
        ['project_runs', 'execution_target_json'],
        ['projects', 'hosting_subdomain'],
        ['projects', 'hosting_subdomain_receipt_json'],
        ['project_runs', 'repository_base_json'],
        ['project_runs', 'github_access_json'],
        ['project_runs', 'skills_path'],
        ['project_runs', 'bytes_expired_at'],
        ['project_runs', 'bytes_deleted_at'],
        ['project_runs', 'rerun_of_run_id'],
        ['project_runs', 'resume_of_run_id'],
        ['project_runs', 'base_run_id'],
        ['project_runs', 'read_run_ids_json'],
        ['project_runs', 'model_overrides_json'],
        ['project_runs', 'seed_json'],
        ['project_runs', 'depth'],
        ['project_runs', 'title'],
        ['project_runs', 'title_receipt_json'],
        ['project_runs', 'requested_via_json'],
        ['project_runs', 'english_json'],
        ['project_runs', 'english_receipt_json'],
        ['project_run_acceptance', 'source'],
        ['project_publications', 'pull_request_url'],
        ['project_publications', 'seed_commit_sha'],
        ['project_publications', 'git_json'],
      ]) {
        const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
        if (!columns.some(item => item.name === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
      }
      this.db.exec(`CREATE TRIGGER IF NOT EXISTS run_execution_target_immutable BEFORE UPDATE OF execution_target_json ON project_runs
        WHEN OLD.execution_target_json IS NOT NEW.execution_target_json
        BEGIN SELECT RAISE(ABORT, 'run execution target is immutable'); END;`);
      if (!publicationColumns.includes('kept_remote')) this.db.exec('ALTER TABLE project_publications ADD COLUMN kept_remote INTEGER');
      this.db.exec(`CREATE TABLE IF NOT EXISTS project_delivery_acceptance (
        project_run_id TEXT PRIMARY KEY REFERENCES project_runs(project_run_id) ON DELETE CASCADE,
        org_id TEXT NOT NULL REFERENCES auth_organisations(org_id),
        principal_id TEXT NOT NULL REFERENCES auth_principals(principal_id),
        manifest_hash TEXT NOT NULL, review TEXT NOT NULL, accepted_at TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS delivery_acceptance_immutable BEFORE UPDATE ON project_delivery_acceptance
        BEGIN SELECT RAISE(ABORT, 'client delivery acceptance is immutable'); END;`);
      this.db.exec(`CREATE TABLE IF NOT EXISTS project_run_repository_sync (
        project_run_id TEXT PRIMARY KEY REFERENCES project_runs(project_run_id) ON DELETE CASCADE,
        org_id TEXT NOT NULL, record_json TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS repository_sync_immutable BEFORE UPDATE ON project_run_repository_sync
        BEGIN SELECT RAISE(ABORT, 'repository sync is immutable'); END;
        CREATE INDEX IF NOT EXISTS projects_repository_idx ON projects(repository_id, repository_default_branch);`);
      // AFTER the ALTER loop and outside the DDL constant, because the columns
      // exist only once that loop ran; `IF NOT EXISTS` recreates them after a
      // rebuild, which restores only what the DDL declares. What a rerun
      // re-ran and on which models is fixed at reservation, and a seed once
      // recorded is a fact about the past.
      this.db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS projects_hosting_subdomain ON projects(hosting_subdomain) WHERE hosting_subdomain IS NOT NULL;
-- A renamed address keeps answering with a permanent redirect, forever: its
-- label is retained here and never given to anyone again, the owner included,
-- because browsers cache a permanent redirect without expiry.
CREATE TABLE IF NOT EXISTS project_hosting_aliases (
  subdomain   TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  project_id  TEXT NOT NULL REFERENCES projects(project_id),
  replaced_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS project_hosting_aliases_project ON project_hosting_aliases(project_id);
CREATE TRIGGER IF NOT EXISTS project_hosting_aliases_immutable BEFORE UPDATE ON project_hosting_aliases
BEGIN SELECT RAISE(ABORT, 'a retired hosting address is immutable'); END;
CREATE TRIGGER IF NOT EXISTS project_hosting_aliases_own BEFORE INSERT ON project_hosting_aliases
WHEN NOT EXISTS (SELECT 1 FROM projects WHERE project_id = NEW.project_id AND org_id = NEW.org_id AND hosting_subdomain = NEW.subdomain)
BEGIN SELECT RAISE(ABORT, 'only a project''s current hosting address can be retired'); END;
DROP TRIGGER IF EXISTS projects_hosting_subdomain_immutable;
CREATE TRIGGER IF NOT EXISTS projects_hosting_subdomain_retained
BEFORE UPDATE OF hosting_subdomain, hosting_subdomain_receipt_json ON projects
WHEN OLD.hosting_subdomain IS NOT NULL AND (
  NEW.hosting_subdomain IS NULL
  OR NEW.hosting_subdomain_receipt_json IS NOT OLD.hosting_subdomain_receipt_json
  OR (NEW.hosting_subdomain IS NOT OLD.hosting_subdomain AND NOT EXISTS (
    SELECT 1 FROM project_hosting_aliases WHERE subdomain = OLD.hosting_subdomain AND project_id = OLD.project_id)))
BEGIN SELECT RAISE(ABORT, 'a replaced hosting address must keep redirecting'); END;
CREATE TRIGGER IF NOT EXISTS projects_hosting_subdomain_unretired
BEFORE UPDATE OF hosting_subdomain ON projects
WHEN NEW.hosting_subdomain IS NOT OLD.hosting_subdomain
  AND EXISTS (SELECT 1 FROM project_hosting_aliases WHERE subdomain = NEW.hosting_subdomain)
BEGIN SELECT RAISE(ABORT, 'a retired hosting address is never reused'); END;
CREATE TRIGGER IF NOT EXISTS project_runs_base_immutable BEFORE UPDATE OF base_run_id ON project_runs
WHEN NEW.base_run_id IS NOT OLD.base_run_id
BEGIN SELECT RAISE(ABORT, 'iteration base is immutable'); END;
CREATE TRIGGER IF NOT EXISTS project_runs_read_runs_immutable BEFORE UPDATE OF read_run_ids_json ON project_runs
WHEN NEW.read_run_ids_json IS NOT OLD.read_run_ids_json
BEGIN SELECT RAISE(ABORT, 'the runs a run reads are immutable'); END;
CREATE TRIGGER IF NOT EXISTS project_runs_requested_via_immutable BEFORE UPDATE OF requested_via_json ON project_runs
WHEN NEW.requested_via_json IS NOT OLD.requested_via_json
BEGIN SELECT RAISE(ABORT, 'the door a run was started from is immutable'); END;
CREATE UNIQUE INDEX IF NOT EXISTS project_runs_resume_once ON project_runs(resume_of_run_id) WHERE resume_of_run_id IS NOT NULL AND status NOT IN ('failed','cancelled');
CREATE TRIGGER IF NOT EXISTS project_runs_resume_immutable BEFORE UPDATE OF resume_of_run_id ON project_runs
WHEN NEW.resume_of_run_id IS NOT OLD.resume_of_run_id
BEGIN SELECT RAISE(ABORT, 'run continuation is immutable'); END;
CREATE TRIGGER IF NOT EXISTS project_runs_rerun_immutable
BEFORE UPDATE OF rerun_of_run_id, model_overrides_json ON project_runs
WHEN NEW.rerun_of_run_id IS NOT OLD.rerun_of_run_id
  OR NEW.model_overrides_json IS NOT OLD.model_overrides_json
BEGIN
  SELECT RAISE(ABORT, 'what a comparison rerun re-ran is immutable');
END;
CREATE TRIGGER IF NOT EXISTS project_runs_seed_immutable
BEFORE UPDATE OF seed_json ON project_runs
WHEN OLD.seed_json IS NOT NULL AND NEW.seed_json IS NOT OLD.seed_json
BEGIN
  SELECT RAISE(ABORT, 'a recorded run seed is immutable');
END;
CREATE TRIGGER IF NOT EXISTS project_runs_title_immutable
BEFORE UPDATE OF title, title_receipt_json ON project_runs
WHEN OLD.title IS NOT NULL
  AND (NEW.title IS NOT OLD.title OR NEW.title_receipt_json IS NOT OLD.title_receipt_json)
BEGIN
  SELECT RAISE(ABORT, 'a recorded run title is immutable');
END;
`);
      // ONE PROJECT PER REPOSITORY, per organisation, COMPARED THE WAY GITHUB
      // COMPARES IT. Nothing forbade two
      // projects naming the same repository, and since publication became
      // incremental the second one only finds out AFTER it has run and spent:
      // its first publish reads a branch this project does not own and is
      // refused, permanently. A unique INDEX rather than a table constraint
      // because SQLite cannot add a CHECK or a UNIQUE by ALTER TABLE, and a
      // rebuild would leave fresh and migrated stores with different schemas.
      //
      // Guarded: a store that already holds a duplicate pair cannot create it,
      // and failing to OPEN would be far worse than failing to enforce. The
      // operator is told, loudly, which pair to resolve.
      //
      // FOLDED, and under a NEW NAME. The first version of this index compared
      // BINARY, so `acme/Site` and `acme/site` were two rows here and one
      // repository at GitHub: the collision walked straight back onto the
      // publish path this index exists to clear (2026-08-27, 2.5). The client
      // has always known better — `parseRepository` folds case before comparing
      // an identity — and the alphabet GitHub allows in an owner or a
      // repository name is ASCII, exactly what SQLite's `lower()` folds.
      //
      // The new name is load-bearing: `CREATE UNIQUE INDEX IF NOT EXISTS`
      // matches by NAME, so reusing the old one would leave every migrated
      // store on the binary index while claiming to have migrated. The binary
      // index is dropped only AFTER the folded one exists, so no step leaves a
      // store less protected than it opened, and a store already holding a
      // case-variant pair — the one that needs this most — keeps the binary
      // index and is told which pair to resolve.
      const folded = createIndexOrReason(
        this.db,
        `CREATE UNIQUE INDEX IF NOT EXISTS projects_org_repository_target_ci_idx
           ON projects(org_id, lower(repository_target_owner), lower(repository_target_name))`
      );
      if (folded === null) {
        this.db.exec('DROP INDEX IF EXISTS projects_org_repository_target_idx');
      } else {
        const binary = createIndexOrReason(
          this.db,
          `CREATE UNIQUE INDEX IF NOT EXISTS projects_org_repository_target_idx
             ON projects(org_id, repository_target_owner, repository_target_name)`
        );
        process.stderr.write(
          `[atoma projects] cannot enforce one project per repository case-insensitively: ${folded}\n` +
            '[atoma projects] two projects in one organisation name the same repository up to case; ' +
            'resolve the duplicate and reopen the store to enforce it\n' +
            (binary === null
              ? '[atoma projects] exact duplicates are still refused meanwhile\n'
              : `[atoma projects] exact duplicates are NOT refused either: ${binary}\n`)
        );
      }
    }
  }

  /** Open the explicitly selected primary product store. There is no default. */
  static open(dbPath: string): ProjectStore {
    if (!dbPath) throw new Error('ProjectStore.open requires the selected product DB path');
    return new ProjectStore(openStoreHandle(dbPath, PROJECT_TABLES_DDL));
  }

  saveRepositoryRunBase(orgId: string, runId: string, input: RepositoryRunBase): void {
    const base = repositoryRunBaseSchema.parse(input);
    const changed = this.db.prepare(`UPDATE project_runs SET repository_base_json = ?
      WHERE org_id = ? AND project_run_id = ? AND status = 'running' AND repository_base_json IS NULL`)
      .run(JSON.stringify(base), orgId, runId).changes;
    if (changed !== 1) throw new ProjectStateConflict('repository base already captured or run is not running');
  }

  createProject(input: {
    readonly orgId: string;
    readonly principalId: string;
    readonly project: CreateProjectInput;
    readonly projectId?: string;
  }): Project {
    const orgId = organisationIdSchema.parse(input.orgId);
    const principalId = principalIdSchema.parse(input.principalId);
    const projectId = projectIdSchema.parse(input.projectId ?? randomUUID());
    const project = createProjectInputSchema.parse(input.project);
    // ONE WRITE TRANSACTION, NOT THREE STATEMENTS (2026-08-27, 3.5). Both
    // checks below read rows the INSERT then depends on, and this store file
    // has more than one writer: `POST /api/projects` and `projects create` are
    // separate processes over one path. Outside a transaction the loser of that
    // race passed both checks and met the unique index only at INSERT time, so
    // the 409 that names the holder reached the caller as a driver's UNIQUE
    // prose instead — and on the folded EXPRESSION index that prose names the
    // INDEX, not the columns, which no backstop in this repo recognises.
    // `BEGIN IMMEDIATE` (better-sqlite3's `.immediate`) takes the write lock
    // BEFORE the first read, so the checks and the INSERT are one decision
    // against every other writer on the machine; `busy_timeout = 5000` above
    // makes the loser wait rather than fail.
    const transact = this.db.transaction((): Project => {
      // THE SLUG SPEAKS FIRST: it is the project's own identity, and a caller who
      // reused it wants to hear that, not a fact about a repository. Explicit
      // rather than caught from a UNIQUE violation's message, because parsing a
      // driver's prose to learn which constraint fired is the brittleness this
      // codebase keeps removing elsewhere.
      const slugTaken = this.db
        .prepare('SELECT project_id FROM projects WHERE org_id = ? AND slug = ? LIMIT 1')
        .get(orgId, project.slug) as { project_id: string } | undefined;
      if (slugTaken) {
        throw new ProjectStateConflict(
          `a project with the slug ${project.slug} already exists in this organisation`
        );
      }
      // Then the repository. The unique index below is the guarantee, but a raw
      // constraint violation says nothing an operator can act on, and the whole
      // point is to move this refusal off the publish path — where it costs a
      // run — and onto creation, where it costs a retyped flag.
      //
      // FOLDED, like the index and like GitHub: `acme/Site` and `acme/site` are
      // one repository, and comparing them binary here is what let the second
      // project be created and then fail permanently at its first publish.
      const taken = this.db
        .prepare(
          `SELECT slug, repository_target_owner AS owner, repository_target_name AS name
             FROM projects
            WHERE org_id = ?
              AND lower(repository_target_owner) = lower(?)
              AND lower(repository_target_name) = lower(?)
            LIMIT 1`
        )
        .get(orgId, project.repositoryTarget.owner, project.repositoryTarget.name) as
        | { slug: string; owner: string; name: string }
        | undefined;
      if (taken) {
        // The HOLDER's spelling, not the caller's. They differ now that the
        // comparison folds, and echoing the caller's back would name a
        // repository the holding project does not actually publish to.
        throw new ProjectStateConflict(
          `project ${taken.slug} already publishes to ${taken.owner}/${taken.name}; one repository belongs to one project`
        );
      }
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO projects (
             project_id, org_id, created_by_principal_id, name, slug, initial_prompt,
             status, showcase, follow_upstream, github_installation_id, repository_target_owner, repository_target_name,
             repository_visibility, repository_source_json, repository_status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
        )
        .run(
          projectId,
          orgId,
          principalId,
          project.name,
          project.slug,
          project.initialPrompt,
          project.showcase,
          project.followUpstream ? '1' : '0',
          project.repositoryTarget.installationId,
          project.repositoryTarget.owner,
          project.repositoryTarget.name,
          project.repositoryTarget.visibility,
          project.repositoryTarget.source ? JSON.stringify(project.repositoryTarget.source) : null,
          now,
          now
        );
        return this.getProject(orgId, projectId)!;
    });
    // `.immediate` and not the default deferred transaction: a deferred one
    // takes the write lock at the INSERT, which is after both reads and
    // therefore exactly the window this closes.
    return transact.immediate();
  }

  getProject(orgIdInput: string, projectIdInput: string): Project | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const row = this.db
      .prepare('SELECT * FROM projects WHERE project_id = ? AND org_id = ?')
      .get(projectId, orgId) as ProjectRow | undefined;
    return row ? projectFromRow(row) : null;
  }

  listProjects(orgIdInput: string): Project[] {
    const orgId = organisationIdSchema.parse(orgIdInput);
    return (
      this.db
        .prepare('SELECT * FROM projects WHERE org_id = ? ORDER BY updated_at DESC, project_id ASC')
        .all(orgId) as ProjectRow[]
    ).map(projectFromRow);
  }

  /** Bounded activity-ordered menu. Undefined organisation is a platform-admin read. */
  projectPage(orgId: string | undefined, input: ProjectPageInput, cursor: PageCursor | null) {
    const rows = this.db.prepare(`
      WITH cards AS (
        SELECT p.*, o.name AS org_name,
          COALESCE((SELECT MAX(r.created_at) FROM project_runs r WHERE r.project_id=p.project_id AND r.org_id=p.org_id), p.created_at) AS activity_at
        FROM projects p LEFT JOIN auth_organisations o ON o.org_id=p.org_id
        WHERE (@org IS NULL OR p.org_id=@org)
          AND (@search='' OR instr(lower(p.name || ' ' || p.slug), lower(@search))>0)
      ) SELECT * FROM cards WHERE @at IS NULL OR activity_at<@at OR (activity_at=@at AND project_id>@id)
        ORDER BY activity_at DESC, project_id ASC LIMIT @limit
    `).all({ org: orgId ?? null, search: input.search ?? '', at: cursor?.at ?? null,
      id: cursor?.id ?? '', limit: (input.limit ?? 20) + 1 }) as Array<ProjectRow & { org_name: string | null; activity_at: string }>;
    return rows.map(row => ({ project: projectFromRow(row), orgName: row.org_name, activityAt: row.activity_at }));
  }

  projectLearning(orgId: string, projectId: string, input: ProjectLearningInput, cursor: ProjectLearningCursor | null, redact: (run: ProjectRun, text: string) => string) {
    return readProjectLearning(this.db, orgId, projectId, input, cursor, id => this.getProjectRun(orgId, id), redact);
  }

  /** Select only menu fields: manifests, goals in full and traces stay behind detail reads. */
  projectRunPage(orgId: string, projectId: string, input: RunPageInput, cursor: PageCursor | null) {
    const rows = this.db.prepare(`
      SELECT r.project_run_id AS projectRunId, r.project_id AS projectId, r.title,
        substr(r.goal, 1, 240) AS goalExcerpt, r.status, r.created_at AS createdAt,
        r.started_at AS startedAt, r.ended_at AS endedAt, json_extract(r.stats_json, '$.costUsd') AS costUsd,
        p.status AS publicationStatus, p.repository_url AS repositoryUrl, p.pull_request_url AS pullRequestUrl,
        r.requested_by_principal_id AS requestedByPrincipalId, who.display_name AS requestedByName,
        r.requested_via_json AS requestedViaJson, r.resume_of_run_id AS resumeOf, r.rerun_of_run_id AS rerunOf, r.trace_id AS traceId,
        accepted.accepted_at AS acceptedAt
      FROM project_runs r LEFT JOIN project_publications p ON p.project_run_id=r.project_run_id AND p.org_id=r.org_id
        LEFT JOIN auth_principals who ON who.principal_id=r.requested_by_principal_id
        LEFT JOIN project_delivery_acceptance accepted ON accepted.project_run_id=r.project_run_id AND accepted.org_id=r.org_id
      WHERE r.org_id=@org AND r.project_id=@project
        AND (@status IS NULL OR r.status=@status)
        AND (@search='' OR instr(lower(COALESCE(r.title,'') || ' ' || r.goal), lower(@search))>0)
        AND (@at IS NULL OR r.created_at<@at OR (r.created_at=@at AND r.project_run_id>@id))
      ORDER BY r.created_at DESC, r.project_run_id ASC LIMIT @limit
    `).all({ org: orgId, project: projectId, status: input.status ?? null, search: input.search ?? '',
      at: cursor?.at ?? null, id: cursor?.id ?? '', limit: (input.limit ?? 20) + 1 }) as Array<Record<string, unknown> & { requestedViaJson: string | null }>;
    return rows.map(({ requestedViaJson, ...row }) => compactRunSchema.parse({ ...row, ...requestedViaFromRow(requestedViaJson) }));
  }

  /**
   * PLATFORM-ADMIN READS. Every method below deliberately drops the org
   * filter; callers must gate them on `viewer.platformAdmin`. They exist so
   * the admin surface reuses the exact same row shapes as the org-scoped
   * reads instead of growing a parallel projection.
   */
  listAllProjects(): Array<Project & { orgName: string | null }> {
    return (
      this.db
        .prepare(
          `SELECT p.*, o.name AS org_name
           FROM projects p
           LEFT JOIN auth_organisations o ON o.org_id = p.org_id
           ORDER BY p.updated_at DESC, p.project_id ASC`
        )
        .all() as Array<ProjectRow & { org_name: string | null }>
    ).map((row) => ({ ...projectFromRow(row), orgName: row.org_name }));
  }

  /**
   * Whether this organisation's project may appear on the public showcase
   * (`listShowcaseRuns`). The value matters only in an organisation a platform
   * admin founded and still owns, the only kind that read shows; the service
   * refuses the write anywhere else (409), because policy lives there, as the
   * role check does.
   * The ONE write of the column after creation; bound to the organisation, so
   * it never reaches another tenant's row. Null when the project is not this
   * organisation's.
   */
  setProjectShowcase(orgIdInput: string, projectIdInput: string, showcaseInput: unknown): Project | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const showcase = projectShowcaseSchema.parse(showcaseInput);
    const changed = this.db
      .prepare('UPDATE projects SET showcase = ?, updated_at = ? WHERE org_id = ? AND project_id = ?')
      .run(showcase, new Date().toISOString(), orgId, projectId);
    return changed.changes === 1 ? this.getProject(orgId, projectId) : null;
  }

  /** Resolve a project by id across ALL organisations (admin reads only). */
  getProjectAnyOrg(projectIdInput: string): Project | null {
    const projectId = projectIdSchema.parse(projectIdInput);
    const row = this.db
      .prepare('SELECT * FROM projects WHERE project_id = ?')
      .get(projectId) as ProjectRow | undefined;
    return row ? projectFromRow(row) : null;
  }

  listAllRunTraces(): Array<{
    id: string;
    orgId: string;
    file: string;
    projectId: string;
    projectName: string;
    projectSlug: string;
    rerunOf?: string;
    title?: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT r.org_id, r.project_run_id, r.trace_id, r.runs_path, r.project_id, p.name AS project_name, p.slug AS project_slug, r.rerun_of_run_id, r.title
         FROM project_runs r
         JOIN projects p ON p.project_id = r.project_id AND p.org_id = r.org_id
         ORDER BY r.created_at DESC, r.project_run_id ASC`
      )
      .all() as Array<{
      org_id: string;
      project_run_id: string;
      trace_id: string | null;
      runs_path: string;
      project_id: string;
      project_name: string;
      project_slug: string;
      rerun_of_run_id?: string | null;
      title?: string | null;
    }>;
    const out: Array<{
      id: string;
      orgId: string;
      file: string;
      projectId: string;
      projectName: string;
      projectSlug: string;
      rerunOf?: string;
      title?: string;
    }> = [];
    for (const row of rows) {
      const file = resolveProjectRunTraceFile({
        projectRunId: row.project_run_id,
        runsPath: row.runs_path,
        traceId: row.trace_id,
      });
      if (!file) continue;
      out.push({
        id: row.project_run_id,
        orgId: row.org_id,
        file,
        projectId: row.project_id,
        projectName: row.project_name,
        projectSlug: row.project_slug,
        ...(row.rerun_of_run_id ? { rerunOf: row.rerun_of_run_id } : {}),
        ...(row.title ? { title: row.title } : {}),
      });
    }
    return out;
  }

  /**
   * Runs the control plane says are executing RIGHT NOW, with the trace file
   * to read and the scope a finding about them belongs to.
   *
   * `status = 'running'` is a TRANSACTIONAL fact, which is why a live watch
   * over this corpus needs no heuristic — unlike the operator corpus, where
   * `isIndexEntryLive` has to INFER liveness from event timestamps because
   * nothing records it. Two caveats belong to the caller, not here: a run is
   * `running` before its recorder has persisted anything, so `file` is null
   * for the first seconds; and a row can outlive its process (SIGKILL between
   * two transitions) until boot's `reconcileInterrupted` fails it.
   *
   * Cross-org by construction — the same scope `listAllRunTraces` already
   * serves, and for the same reason: the caller is the platform-wide sentinel,
   * reachable only by a platform admin.
   */
  listLiveRunTraces(): Array<PlatformLiveRun & { file: string | null }> {
    const rows = this.db
      .prepare(
        `SELECT r.project_run_id, r.trace_id, r.runs_path, r.org_id, r.project_id,
                r.goal, r.started_at, p.slug AS project_slug, p.name AS project_name,
                o.name AS org_name
         FROM project_runs r
         JOIN projects p ON p.project_id = r.project_id AND p.org_id = r.org_id
         LEFT JOIN auth_organisations o ON o.org_id = r.org_id
         WHERE r.status = 'running'
         ORDER BY r.started_at ASC, r.project_run_id ASC`
      )
      .all() as Array<{
      project_run_id: string;
      trace_id: string | null;
      runs_path: string;
      org_id: string;
      project_id: string;
      project_slug: string;
      project_name: string;
      org_name: string | null;
      goal: string;
      started_at: string | null;
    }>;
    return rows.map((row) => {
      const file = resolveProjectRunTraceFile({
        projectRunId: row.project_run_id,
        runsPath: row.runs_path,
        traceId: row.trace_id,
      });
      return {
        projectRunId: row.project_run_id,
        orgId: row.org_id,
        orgName: row.org_name,
        projectId: row.project_id,
        projectName: row.project_name,
        projectSlug: row.project_slug,
        goal: row.goal,
        startedAt: row.started_at,
        traceId: file ? row.trace_id ?? row.project_run_id : null,
        file,
      };
    });
  }

  /**
   * Runs the control plane says have ENDED, with the trace to analyse and the
   * scope a verdict about them belongs to — the analyst's corpus, symmetric to
   * `listLiveRunTraces` for the sentinel. `ended_at` is the transactional
   * terminal fact, so no quiet-period inference is needed here; the caller
   * still waits for the machine to be idle before spending on one.
   *
   * Cross-org by construction, for the same reason as the two listings above:
   * the caller is the platform-wide supervisor, never a tenant surface.
   */
  listFinishedRunTraces(): Array<{
    projectRunId: string;
    orgId: string;
    projectId: string;
    projectSlug: string;
    status: 'delivered' | 'partial' | 'failed' | 'cancelled';
    endedAt: string;
    file: string | null;
  }> {
    const rows = this.db
      .prepare(
        `SELECT r.project_run_id, r.trace_id, r.runs_path, r.org_id, r.project_id, r.status, r.ended_at,
                p.slug AS project_slug
         FROM project_runs r
         JOIN projects p ON p.project_id = r.project_id AND p.org_id = r.org_id
         WHERE r.status IN ('delivered', 'partial', 'failed', 'cancelled') AND r.ended_at IS NOT NULL
         ORDER BY r.ended_at ASC, r.project_run_id ASC`
      )
      .all() as Array<{
      project_run_id: string;
      trace_id: string | null;
      runs_path: string;
      org_id: string;
      project_id: string;
      status: 'delivered' | 'partial' | 'failed' | 'cancelled';
      ended_at: string;
      project_slug: string;
    }>;
    return rows.map((row) => ({
      projectRunId: row.project_run_id,
      orgId: row.org_id,
      projectId: row.project_id,
      projectSlug: row.project_slug,
      status: row.status,
      endedAt: row.ended_at,
      file: resolveProjectRunTraceFile({
        projectRunId: row.project_run_id,
        runsPath: row.runs_path,
        traceId: row.trace_id,
      }),
    }));
  }

  findAnyRunTraceFile(idInput: string, onRead?: (orgId: string) => void): string | null {
    if (!isRunLookupId(idInput)) return null;
    const asUuid = projectRunIdSchema.safeParse(idInput);
    const row = (
      asUuid.success
        ? this.db
            .prepare(
              `SELECT org_id, project_run_id, trace_id, runs_path FROM project_runs
               WHERE project_run_id = ? OR trace_id = ?`
            )
            .get(asUuid.data, asUuid.data)
        : this.db
            .prepare(
              `SELECT org_id, project_run_id, trace_id, runs_path FROM project_runs WHERE trace_id = ?`
            )
            .get(idInput)
    ) as { org_id: string; project_run_id: string; trace_id: string | null; runs_path: string } | undefined;
    if (!row) return null;
    onRead?.(row.org_id);
    return resolveProjectRunTraceFile({
      projectRunId: row.project_run_id,
      runsPath: row.runs_path,
      traceId: row.trace_id,
    });
  }

  transitionRepository(input: {
    readonly orgId: string;
    readonly projectId: string;
    readonly from: RepositoryStatus;
    readonly to: RepositoryStatus;
    readonly receipt?: RepositoryReceipt;
    readonly error?: string;
  }): Project | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectId = projectIdSchema.parse(input.projectId);
    const from = repositoryStatusSchema.parse(input.from);
    const to = repositoryStatusSchema.parse(input.to);
    const receipt = input.receipt ? repositoryReceiptSchema.parse(input.receipt) : null;
    const error = boundedError(input.error);
    if (to === 'ready' && !receipt) throw new Error('repository ready requires a receipt');
    if (to === 'failed' && !error) throw new Error('repository failure requires an error');
    if (to !== 'ready' && receipt) throw new Error('repository receipt is valid only for ready');
    if (to !== 'failed' && error) throw new Error('repository error is valid only for failed');

    const current = this.getProject(orgId, projectId);
    if (!current) return null;
    if (current.repositoryStatus === to) {
      if (
        receipt &&
        (current.repositoryId !== receipt.repositoryId ||
          current.repositoryFullName !== receipt.fullName ||
          current.repositoryUrl !== receipt.url ||
          current.defaultBranch !== receipt.defaultBranch)
      ) {
        throw new ProjectStateConflict('repository transition replay carries a different receipt');
      }
      if (error && current.repositoryError !== error) {
        throw new ProjectStateConflict('repository transition replay carries a different error');
      }
      return current;
    }
    if (current.repositoryStatus !== from) {
      throw new ProjectStateConflict(
        `repository is ${current.repositoryStatus}, expected ${from} before ${to}`
      );
    }
    if (!REPOSITORY_TRANSITIONS[from].includes(to)) {
      throw new ProjectStateConflict(`repository transition ${from} -> ${to} is not allowed`);
    }
    const now = new Date().toISOString();
    const changed = this.db
      .prepare(
        `UPDATE projects
         SET repository_status = ?, repository_id = ?, repository_full_name = ?,
             repository_url = ?, repository_default_branch = ?, repository_error = ?, updated_at = ?
         WHERE project_id = ? AND org_id = ? AND repository_status = ?`
      )
      .run(
        to,
        receipt?.repositoryId ?? null,
        receipt?.fullName ?? null,
        receipt?.url ?? null,
        receipt?.defaultBranch ?? null,
        error,
        now,
        projectId,
        orgId,
        from
      ).changes;
    if (changed !== 1) throw new ProjectStateConflict('repository CAS lost to a concurrent transition');
    return this.getProject(orgId, projectId)!;
  }

  /**
   * Move a project from an installation GitHub no longer knows to its
   * organisation's replacement installation of the SAME account. Compare-and-
   * set on the old id, so two publishers racing to rebind converge on one row.
   * The caller decides eligibility (see `GitHubPublisher`); this only writes.
   */
  rebindInstallation(input: {
    readonly orgId: string;
    readonly projectId: string;
    readonly from: string;
    readonly to: string;
  }): Project | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectId = projectIdSchema.parse(input.projectId);
    const current = this.getProject(orgId, projectId);
    if (!current) return null;
    if (current.repositoryTarget.installationId === input.to) return current;
    const changed = this.db
      .prepare(
        `UPDATE projects SET github_installation_id = ?, updated_at = ?
         WHERE project_id = ? AND org_id = ? AND github_installation_id = ?`
      )
      .run(input.to, new Date().toISOString(), projectId, orgId, input.from).changes;
    if (changed !== 1) throw new ProjectStateConflict('installation rebind lost to a concurrent change');
    return this.getProject(orgId, projectId)!;
  }

  /** Read an exact retry without reserving another run or taking its lease. */
  findProjectRunForRequest(
    orgIdInput: string,
    projectIdInput: string,
    principalIdInput: string,
    requestInput: StartProjectRunInput
  ): ProjectRun | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const principalId = principalIdSchema.parse(principalIdInput);
    const parsed = startProjectRunInputSchema.parse(requestInput);
    const project = this.getProject(orgId, projectId);
    if (!project) return null;
    if (project.status !== 'active') throw new ProjectStateConflict('cannot run an archived project');
    const existing = this.db
      .prepare('SELECT * FROM project_runs WHERE project_id = ? AND request_key = ? AND org_id = ?')
      .get(projectId, parsed.idempotencyKey, orgId) as ProjectRunRow | undefined;
    if (!existing) return null;
    if ('rerunOf' in parsed) {
      // A rerun's identity is WHAT it re-ran and ON WHICH MODELS; its goal and
      // list are copies of the origin's, which is immutable, so comparing them
      // again would compare a row with itself.
      if (existing.requested_by_principal_id !== principalId ||
          existing.rerun_of_run_id !== parsed.rerunOf ||
          existing.model_overrides_json !== JSON.stringify(parsed.models) ||
          (parsed.depth !== undefined && (existing.depth ?? null) !== parsed.depth)) {
        throw new ProjectStateConflict('run idempotency key was already used for different input');
      }
      return this.runWithLearning(existing);
    }
    const request = createProjectRunInputSchema.parse(requestInput);
    if (existing.rerun_of_run_id) {
      throw new ProjectStateConflict('run idempotency key was already used for different input');
    }
    // The approved list is part of the request: the same key and goal with a
    // different list is a different request, never a retry of the old run.
    const wantedDigest = request.acceptanceChecklist ? captureAcceptanceSpec(request.acceptanceChecklist).digest : null;
    const storedDigest = this.getRunAcceptanceSpec(orgId, existing.project_run_id)?.digest ?? null;
    if (existing.requested_by_principal_id !== principalId || existing.goal !== request.goal ||
        (existing.base_run_id ?? null) !== (request.baseRunId ?? null) ||
        (existing.read_run_ids_json ?? null) !== this.requestedReadRuns(orgId, request) ||
        (existing.resume_of_run_id ?? null) !== (request.resumeOf ?? null) || wantedDigest !== storedDigest || (existing.depth ?? null) !== (request.depth ?? null)) {
      throw new ProjectStateConflict('run idempotency key was already used for different input');
    }
    return this.runWithLearning(existing);
  }

  /**
   * The caller's own LIVE run of this very request, whatever key it carried.
   * A start re-sent after its call was cut (the 2026-07-28 transport drops a
   * broken stream and has the client send it again, and a start without a
   * key gets a fresh one) must re-attach to the run it already started, never
   * reserve a second one or read as refused. The window is the run's own
   * lifetime: an identical request after the run ended is a new run.
   * Identity is the request's content — goal, approved items (the digest,
   * never their provenance) and depth; for a rerun, origin, models and depth.
   */
  findLiveRunForSameRequest(
    orgIdInput: string,
    projectIdInput: string,
    principalIdInput: string,
    requestInput: StartProjectRunInput
  ): ProjectRun | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const principalId = principalIdSchema.parse(principalIdInput);
    const parsed = startProjectRunInputSchema.parse(requestInput);
    const live = this.db
      .prepare(`SELECT * FROM project_runs WHERE org_id = ? AND project_id = ? AND requested_by_principal_id = ?
        AND status IN ('queued','running') ORDER BY created_at DESC`)
      .all(orgId, projectId, principalId) as ProjectRunRow[];
    if ('rerunOf' in parsed) {
      const match = live.find((row) => row.rerun_of_run_id === parsed.rerunOf &&
        row.model_overrides_json === JSON.stringify(parsed.models) &&
        (parsed.depth === undefined || (row.depth ?? null) === parsed.depth));
      return match ? this.runWithLearning(match) : null;
    }
    const request = createProjectRunInputSchema.parse(requestInput);
    const wantedDigest = request.acceptanceChecklist ? captureAcceptanceSpec(request.acceptanceChecklist).digest : null;
    const wantedReadRuns = this.requestedReadRuns(orgId, request);
    const match = live.find((row) => !row.rerun_of_run_id && (row.base_run_id ?? null) === (request.baseRunId ?? null) && (row.resume_of_run_id ?? null) === (request.resumeOf ?? null) && row.goal === request.goal &&
      (row.read_run_ids_json ?? null) === wantedReadRuns &&
      (row.depth ?? null) === (request.depth ?? null) &&
      (this.getRunAcceptanceSpec(orgId, row.project_run_id)?.digest ?? null) === wantedDigest);
    return match ? this.runWithLearning(match) : null;
  }

  /** The caller's own live run in the organisation, to name it in a refusal. */
  liveRunOf(orgIdInput: string, principalIdInput: string): ProjectRun | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const principalId = principalIdSchema.parse(principalIdInput);
    const row = this.db
      .prepare(`SELECT * FROM project_runs WHERE org_id = ? AND requested_by_principal_id = ?
        AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1`)
      .get(orgId, principalId) as ProjectRunRow | undefined;
    return row ? this.runWithLearning(row) : null;
  }

  /** Persistent FIFO; insertion order breaks timestamp ties. No credentials are stored. */
  listQueuedRuns(): ProjectRun[] {
    const rows = this.db.prepare("SELECT org_id, project_run_id FROM project_runs WHERE status = 'queued' ORDER BY created_at, rowid")
      .all() as Array<{ org_id: string; project_run_id: string }>;
    return rows.map(row => this.getProjectRun(row.org_id, row.project_run_id)!);
  }

  runCapacity(orgIdInput: string): OrgRunCapacity {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const limit = this.db.prepare('SELECT max_concurrent AS value FROM org_run_limits WHERE org_id = ?')
      .get(orgId) as { value: number } | undefined;
    const count = this.db.prepare("SELECT COUNT(*) AS value FROM project_runs WHERE org_id = ? AND status IN ('queued','running')")
      .get(orgId) as { value: number };
    return { maxConcurrent: orgRunLimitSchema.parse(limit?.value ?? 1), active: count.value, globalMaxConcurrent: PlatformSettingsStore.limitsFrom(this.db)['run.concurrentMax'] };
  }

  setRunLimit(orgIdInput: string, value: number): void {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const limit = orgRunLimitSchema.parse(value);
    this.db.prepare(`INSERT INTO org_run_limits (org_id, max_concurrent) VALUES (?, ?)
      ON CONFLICT(org_id) DO UPDATE SET max_concurrent = excluded.max_concurrent`).run(orgId, limit);
  }

  assertRunCapacity(orgId: string): void {
    const capacity = this.runCapacity(orgId);
    if (capacity.active >= capacity.maxConcurrent) {
      throw new ProjectStateConflict(capacity.maxConcurrent === 0
        ? 'New runs are suspended for this organisation'
        : 'Organisation concurrent run limit reached');
    }
  }

  latestContinuation(orgId: string, sourceRunId: string): ProjectRun | null {
    const row = this.db.prepare('SELECT * FROM project_runs WHERE org_id = ? AND resume_of_run_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get(orgId, sourceRunId) as ProjectRunRow | undefined;
    return row ? this.runWithLearning(row) : null;
  }

  getProjectContext(orgId: string, projectId: string, version?: number) {
    if (!this.getProject(orgId, projectId)) return null;
    return readProjectContext(this.db, orgId, projectId, version);
  }

  projectContextHistory(orgId: string, projectId: string, before: number | undefined, limit: number) {
    return projectContextHistory(this.db, orgId, projectId, before, limit);
  }

  updateProjectContext(orgId: string, projectId: string, principalId: string, input: ProjectContextUpdate) {
    return updateProjectContext(this.db, orgId, projectId, principalId, input);
  }

  createProjectRun(input: {
    readonly orgId: string;
    readonly projectId: string;
    readonly principalId: string;
    readonly request: StartProjectRunInput;
    /**
     * Required with a rerun request, refused without one: what the host
     * copied from the origin run. The goal is the origin's; the acceptance
     * list is the one the origin ran against, with who wrote it.
     */
    readonly origin?: {
      readonly goal: string;
      readonly acceptance: RunAcceptance | null;
      /** The origin's depth, which a rerun keeps unless it names its own. */
      readonly depth?: DepthMode;
    };
    readonly hostPaths: ProjectRunHostPaths;
    readonly projectRunId?: string;
    readonly enforceCapacity?: boolean;
    readonly requestedTimeoutMs?: number;
    /** The door, stamped by the host; an idempotent retry keeps the first one. */
    readonly requestedVia?: RunRequestedVia;
  }): { readonly run: ProjectRun; readonly created: boolean } | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectId = projectIdSchema.parse(input.projectId);
    const principalId = principalIdSchema.parse(input.principalId);
    const parsed = startProjectRunInputSchema.parse(input.request);
    const rerun = 'rerunOf' in parsed ? rerunProjectRunInputSchema.parse(parsed) : null;
    if (Boolean(rerun) !== Boolean(input.origin)) {
      throw new Error('a rerun request and its origin are supplied together or not at all');
    }
    const request = rerun
      ? createProjectRunInputSchema.parse({ goal: input.origin!.goal, idempotencyKey: rerun.idempotencyKey })
      : createProjectRunInputSchema.parse(parsed);
    const requestedTimeoutMs = projectRunSchema.shape.requestedTimeoutMs.parse(input.requestedTimeoutMs);
    const paths = hostPaths(input.hostPaths);
    const requestedRunId = projectRunIdSchema.parse(input.projectRunId ?? randomUUID());
    const requestedVia = input.requestedVia ? runRequestedViaSchema.parse(input.requestedVia) : null;
    let acceptance: RunAcceptance | null = null;
    if (rerun && input.origin!.acceptance) {
      acceptance = { spec: parseAcceptanceSpec(input.origin!.acceptance.spec), source: input.origin!.acceptance.source };
    } else if (!rerun && request.acceptanceChecklist) {
      acceptance = { spec: captureAcceptanceSpec(request.acceptanceChecklist), source: 'user' };
    }
    const transact = this.db.transaction(() => {
      const project = this.getProject(orgId, projectId);
      if (!project) return null;
      if (project.status !== 'active') throw new ProjectStateConflict('cannot run an archived project');
      const goal = request.goal;
      const existing = this.findProjectRunForRequest(orgId, projectId, principalId, parsed);
      if (existing) {
        return { run: existing, created: false } as const;
      }
      // Pin inside admission's write transaction. Legacy continuations inherit absence.
      const contextOriginId = rerun?.rerunOf ?? request.resumeOf;
      const contextOrigin = contextOriginId ? this.getProjectRun(orgId, contextOriginId) : null;
      if (contextOriginId && (!contextOrigin || contextOrigin.projectId !== projectId)) throw new ProjectStateConflict('Context origin must belong to this project');
      const contextVersion = contextOriginId ? contextOrigin?.contextVersion : readProjectContext(this.db, orgId, projectId)!.version;
      if (request.baseRunId) this.iterationBase(orgId, projectId, request.baseRunId);
      // THE RUNS THIS ONE READS: the request's own, or what its origin read. A
      // rerun copies them again and is checked as a new request is; a
      // continuation keeps the copies in its sealed workspace, so it needs
      // their stored manifests only, whatever their bytes became.
      const readRunIds = contextOriginId ? contextOrigin?.readRunIds : request.readRunIds;
      if (readRunIds && !request.resumeOf) this.readRuns(orgId, projectId, readRunIds);
      if (input.enforceCapacity) this.assertRunCapacity(orgId);
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO project_runs (
             project_run_id, project_id, org_id, requested_by_principal_id, request_key,
             goal, status, workspace_path, runs_path, log_path, skills_path,
             rerun_of_run_id, model_overrides_json, depth, created_at, updated_at, requested_timeout_ms, resume_of_run_id, base_run_id, context_version,
             read_run_ids_json, execution_target_json, requested_via_json
           ) VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          requestedRunId,
          projectId,
          orgId,
          principalId,
          request.idempotencyKey,
          goal,
          paths.workspacePath,
          paths.runsPath,
          paths.logPath,
          paths.skillsPath ?? null,
          rerun?.rerunOf ?? null,
          rerun ? JSON.stringify(rerun.models) : null,
          (rerun ? rerun.depth ?? input.origin?.depth : request.depth) ?? null,
          now,
          now,
          requestedTimeoutMs ?? null,
          request.resumeOf ?? null,
          request.baseRunId ?? null,
          contextVersion ?? null,
          encodeReadRunIds(readRunIds),
          JSON.stringify(request.resumeOf ? contextOrigin!.executionTarget : project.executionTarget),
          requestedVia ? JSON.stringify(requestedVia) : null
        );
      if (acceptance) {
        // `source` NULL is a user list, which is every row written before
        // 2026-09-25; only a rerun of a run that drafted its own list writes
        // 'drafted' here.
        this.db
          .prepare(
            `INSERT INTO project_run_acceptance (project_run_id, org_id, spec_json, digest, recorded_at, source)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(requestedRunId, orgId, JSON.stringify(acceptance.spec), acceptance.spec.digest, now,
            acceptance.source === 'user' ? null : acceptance.source);
      }
      return { run: this.getProjectRun(orgId, requestedRunId)!, created: true } as const;
    });
    return transact.immediate();
  }

  getProjectRun(orgIdInput: string, projectRunIdInput: string): ProjectRun | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const row = this.db
      .prepare('SELECT * FROM project_runs WHERE project_run_id = ? AND org_id = ?')
      .get(projectRunId, orgId) as ProjectRunRow | undefined;
    return row ? this.runWithLearning(row) : null;
  }

  /**
   * The acceptance list the user approved for a run, re-parsed and
   * re-digested on read; null when the run was launched without one. A row
   * that no longer matches its digest THROWS: a corrupted list is not "none".
   */
  getRunAcceptanceSpec(orgIdInput: string, projectRunIdInput: string): AcceptanceSpec | null {
    return this.getRunAcceptance(orgIdInput, projectRunIdInput)?.spec ?? null;
  }

  /**
   * The same row with WHO WROTE IT: `user` for a list a person approved,
   * `drafted` for the list a comparison rerun inherited from an origin that
   * drafted its own. The child is told which, because the two are judged
   * differently (`withAcceptanceChecklist`).
   */
  getRunAcceptance(orgIdInput: string, projectRunIdInput: string): RunAcceptance | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    // A store opened with `initialize: false` ran no DDL and may predate the
    // table; no table means no run of that store was launched with a list.
    const table = this.db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_run_acceptance'")
      .get();
    if (!table) return null;
    const row = this.db
      .prepare('SELECT * FROM project_run_acceptance WHERE project_run_id = ? AND org_id = ?')
      .get(projectRunId, orgId) as { spec_json: string; digest: string; source?: string | null } | undefined;
    if (!row) return null;
    const spec = parseAcceptanceSpec(parseJson(row.spec_json, 'acceptance specification'));
    if (spec.digest !== row.digest) throw new Error('acceptance specification row digest does not match its content');
    if (row.source !== undefined && row.source !== null && row.source !== 'drafted') {
      throw new Error('acceptance specification row names an unknown source');
    }
    return { spec, source: row.source === 'drafted' ? 'drafted' : 'user' };
  }

  /**
   * Record where a running run's workspace came from, once. A compare-and-set
   * like `saveRepositoryRunBase`: only a `running` row with no seed yet, so a
   * second resolution cannot rewrite what the first one copied.
   */
  recordRunSeed(orgIdInput: string, projectRunIdInput: string, seedInput: RunSeed): void {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const seed = runSeedSchema.parse(seedInput);
    const changed = this.db
      .prepare(`UPDATE project_runs SET seed_json = ?
        WHERE org_id = ? AND project_run_id = ? AND status = 'running' AND seed_json IS NULL`)
      .run(JSON.stringify(seed), orgId, projectRunId).changes;
    if (changed !== 1) throw new ProjectStateConflict('run seed already recorded or run is not running');
  }

  /**
   * Name an ENDED run, once. A compare-and-set like `recordRunSeed`, and the
   * trigger refuses any later rewrite: a second naming attempt (a retry, a
   * second process) changes nothing and answers false. `updated_at` is left
   * alone on purpose — the run did not change, only its display copy arrived.
   * A null title records a PAID call that named nothing: its receipt is kept,
   * and the run is not named again, by its end or by the backfill.
   */
  recordRunTitle(input: {
    readonly orgId: string;
    readonly projectRunId: string;
    readonly title: string | null;
    readonly receipt: RunTitleReceipt;
  }): boolean {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectRunId = projectRunIdSchema.parse(input.projectRunId);
    const title = input.title === null ? null : runTitleSchema.parse(input.title);
    const receipt = runTitleReceiptSchema.parse(input.receipt);
    return this.db
      .prepare(`UPDATE project_runs SET title = ?, title_receipt_json = ?
        WHERE org_id = ? AND project_run_id = ? AND title IS NULL AND title_receipt_json IS NULL
          AND status IN ('delivered','partial','failed','cancelled')`)
      .run(title, JSON.stringify(receipt), orgId, projectRunId).changes === 1;
  }

  /**
   * Ended runs of EVERY organisation that carry no title yet, newest first:
   * the operator backfill's work list (`projects titles`). Read-only. A run
   * whose paid naming call named nothing carries a receipt and is not listed:
   * a backfill pays for a run once, never at every `--apply`.
   */
  listUntitledEndedRuns(): Array<{ orgId: string; projectRunId: string; goal: string; status: string }> {
    return (
      this.db
        .prepare(`SELECT org_id, project_run_id, goal, status FROM project_runs
          WHERE title IS NULL AND title_receipt_json IS NULL AND status IN ('delivered','partial','failed','cancelled')
            AND COALESCE(json_extract(github_access_json, '$.phase'), '') <> 'run'
          ORDER BY created_at DESC, project_run_id ASC`)
        .all() as Array<{ org_id: string; project_run_id: string; goal: string; status: string }>
    ).map((row) => ({ orgId: row.org_id, projectRunId: row.project_run_id, goal: row.goal, status: row.status }));
  }

  /** What naming this run cost, a paid call that named nothing included; null when no call was recorded. */
  getRunTitleReceipt(orgIdInput: string, projectRunIdInput: string): RunTitleReceipt | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const row = this.db
      .prepare('SELECT title_receipt_json FROM project_runs WHERE org_id = ? AND project_run_id = ?')
      .get(orgId, projectRunId) as { title_receipt_json: string | null } | undefined;
    return row?.title_receipt_json
      ? runTitleReceiptSchema.parse(parseJson(row.title_receipt_json, 'run title receipt'))
      : null;
  }

  /**
   * Keep a delivered run's English rendition for the showcase
   * (`src/contracts/runEnglish.ts`), with what writing it cost. Written once
   * per `version`: a second writer of the same version changes nothing and
   * answers false. Replaced only by a later version of the writer, or while
   * the record is undetermined (a paid reply that wrote nothing) or unreadable.
   * `updated_at` is left alone, like a title's: the run did not change.
   */
  recordRunEnglish(input: {
    readonly orgId: string;
    readonly projectRunId: string;
    readonly english: RunEnglish;
    readonly receipt: RunTitleReceipt;
  }): boolean {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectRunId = projectRunIdSchema.parse(input.projectRunId);
    const english = runEnglishSchema.parse(input.english);
    const receipt = runTitleReceiptSchema.parse(input.receipt);
    return this.db
      .prepare(`UPDATE project_runs SET english_json = ?, english_receipt_json = ?
        WHERE org_id = ? AND project_run_id = ? AND status = 'delivered'
          AND CASE WHEN english_json IS NULL OR NOT json_valid(english_json) THEN 1
            ELSE COALESCE(json_extract(english_json, '$.version'), 0) < ?
              OR json_extract(english_json, '$.language') = ? END`)
      .run(JSON.stringify(english), JSON.stringify(receipt), orgId, projectRunId, english.version, RUN_ENGLISH_UNDETERMINED)
      .changes === 1;
  }

  /**
   * The English renditions recorded for these runs, by run id; a run without
   * one is absent. `null` is a record this release cannot read (a later
   * release wrote it): present, so nobody pays for it again. Read-only.
   */
  runEnglishOf(projectRunIds: readonly string[]): Map<string, RunEnglish | null> {
    const found = new Map<string, RunEnglish | null>();
    for (let offset = 0; offset < projectRunIds.length; offset += 200) {
      const ids = projectRunIds.slice(offset, offset + 200).map((id) => projectRunIdSchema.parse(id));
      const rows = this.db
        .prepare(`SELECT project_run_id, english_json FROM project_runs
          WHERE english_json IS NOT NULL AND project_run_id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids) as Array<{ project_run_id: string; english_json: string }>;
      for (const row of rows) {
        let stored: unknown;
        try { stored = JSON.parse(row.english_json) as unknown; } catch { stored = undefined; }
        const parsed = runEnglishSchema.safeParse(stored);
        found.set(row.project_run_id, parsed.success ? parsed.data : null);
      }
    }
    return found;
  }

  /**
   * THE RUNS THE PUBLIC SHOWCASE MAY SHOW: delivered, not a comparison rerun,
   * in a project not marked `hidden` (a value other than `listed` or NULL
   * hides too), and REQUESTED BY THE PLATFORM ADMIN WHO FOUNDED THE RUN'S
   * ORGANISATION (its first member) AND STILL OWNS IT (`org:owner`): never a
   * client organisation the admin joined, at any role, owner included (owner
   * decision 2026-10-09). The flag and the role are read here, per query, so
   * revoking either removes the runs. All of it is decided here, in one query,
   * so no caller can widen the set: the page receives only these rows and
   * projects them again (`src/viz/showcase.ts`). Oldest first, the newest
   * `limit` kept. A store missing any of the three auth tables read here has
   * no such founder, so the answer is empty rather than "everyone". Read-only.
   */
  listShowcaseRuns(limit = 500): ProjectRun[] {
    if (!this.hasShowcaseAuthTables()) return [];
    const rows = this.db
      .prepare(
        `SELECT r.* FROM project_runs r
           JOIN (${PLATFORM_ADMIN_FOUNDERS_SQL}) f
             ON f.org_id = r.org_id AND f.principal_id = r.requested_by_principal_id
           JOIN projects p ON p.project_id = r.project_id AND p.org_id = r.org_id
          WHERE r.status = 'delivered' AND r.rerun_of_run_id IS NULL
            AND COALESCE(p.showcase, 'listed') = 'listed'
          ORDER BY r.created_at DESC, r.project_run_id ASC LIMIT ?`
      )
      .all(Math.max(1, Math.min(2_000, Math.floor(limit)))) as ProjectRunRow[];
    return rows.map(row => this.runWithLearning(row)).reverse();
  }

  /**
   * THE ORGANISATIONS WHOSE PROJECTS CAN BE ON THE PUBLIC SHOWCASE: those a
   * platform admin founded and still owns, from the same pairs
   * `listShowcaseRuns` joins on. Anywhere else no project is eligible,
   * whatever its `showcase` value (owner decision 2026-10-09). Read per call;
   * empty without the three auth tables. Read-only.
   */
  showcaseOrganisations(): ReadonlySet<string> {
    if (!this.hasShowcaseAuthTables()) return new Set();
    const rows = this.db
      .prepare(`SELECT DISTINCT org_id FROM (${PLATFORM_ADMIN_FOUNDERS_SQL})`)
      .all() as Array<{ org_id: string }>;
    return new Set(rows.map((row) => row.org_id));
  }

  /** The three tables the showcase is defined over: without any one, nobody founded or owns anything here. */
  private hasShowcaseAuthTables(): boolean {
    const found = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM sqlite_master
          WHERE type = 'table' AND name IN ('auth_platform_admins', 'auth_memberships', 'auth_organisations')`
      )
      .get() as { n: number };
    return found.n === 3;
  }

  /** A platform admin's READ across organisations; never a write path. */
  getProjectRunAnyOrg(projectRunIdInput: string): ProjectRun | null {
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const row = this.db
      .prepare('SELECT * FROM project_runs WHERE project_run_id = ?')
      .get(projectRunId) as ProjectRunRow | undefined;
    return row ? this.runWithLearning(row) : null;
  }

  /** The organisation's newest runs across its projects, the scan bounded by `limit`. */
  recentProjectRuns(orgIdInput: string, limit: number): ProjectRun[] {
    const orgId = organisationIdSchema.parse(orgIdInput);
    return (
      this.db
        .prepare('SELECT * FROM project_runs WHERE org_id = ? ORDER BY created_at DESC, project_run_id ASC LIMIT ?')
        .all(orgId, Math.max(0, Math.floor(limit))) as ProjectRunRow[]
    ).map(row => this.runWithLearning(row));
  }

  listProjectRuns(orgIdInput: string, projectIdInput: string): ProjectRun[] | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    if (!this.getProject(orgId, projectId)) return null;
    return (
      this.db
        .prepare(
          'SELECT * FROM project_runs WHERE project_id = ? AND org_id = ? ORDER BY created_at DESC, project_run_id ASC'
        )
        .all(projectId, orgId) as ProjectRunRow[]
    ).map(row => this.runWithLearning(row));
  }

  /** A project's running runs only (a project card asks what they are doing); bounded. */
  listRunningProjectRuns(orgIdInput: string, projectIdInput: string): ProjectRun[] {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    return (this.db.prepare(`SELECT * FROM project_runs WHERE project_id = ? AND org_id = ? AND status = 'running'
      ORDER BY created_at DESC, project_run_id ASC LIMIT 100`).all(projectId, orgId) as ProjectRunRow[])
      .map(row => this.runWithLearning(row));
  }

  /**
   * One principal's runs in one organisation that are still queued or
   * running, or that ended at or after `endedSince`, newest first: what the
   * MCP lists as that principal's tasks. A terminal row without `ended_at`
   * counts from its last update. Timestamps are `toISOString()` everywhere,
   * so the comparison is lexical.
   */
  listRunsRequestedBy(orgIdInput: string, principalIdInput: string, endedSinceInput: string, limit: number): ProjectRun[] {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const principalId = principalIdSchema.parse(principalIdInput);
    const endedSince = new Date(endedSinceInput).toISOString();
    return (
      this.db
        .prepare(
          `SELECT * FROM project_runs WHERE org_id = ? AND requested_by_principal_id = ?
             AND (status IN ('queued','running') OR COALESCE(ended_at, updated_at) >= ?)
           ORDER BY created_at DESC, project_run_id ASC LIMIT ?`
        )
        .all(orgId, principalId, endedSince, limit) as ProjectRunRow[]
    ).map(row => this.runWithLearning(row));
  }

  projectRunSummary(
    orgIdInput: string,
    projectIdInput: string
  ): { runCount: number; lastRunAt: string | null; costUsd: number | null; hasRunningRun: boolean } {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS run_count, MAX(created_at) AS last_run_at,
           SUM(json_extract(stats_json, '$.costUsd')) AS cost_usd,
           MAX(status = 'running') AS has_running_run
         FROM project_runs WHERE project_id = ? AND org_id = ?`
      )
      .get(projectId, orgId) as { run_count: number; last_run_at: string | null; cost_usd: number | null; has_running_run: number | null };
    const learningCost = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'skill_learning_jobs'").get()
      ? (this.db.prepare(`SELECT COALESCE(SUM(j.cost_usd), 0) AS cost FROM skill_learning_jobs j
          JOIN project_runs r ON r.project_run_id = j.run_id WHERE r.project_id = ? AND r.org_id = ?`)
        .get(projectId, orgId) as { cost: number }).cost : 0;
    return {
      runCount: row.run_count,
      lastRunAt: row.last_run_at,
      costUsd: row.run_count === 0 ? 0 : row.cost_usd === null ? null : row.cost_usd + learningCost,
      hasRunningRun: row.has_running_run === 1,
    };
  }

  /**
   * Trace files for one organisation. A run belongs to exactly one project;
   * `/api/runs` lists this set and never a shared instance directory.
   */
  listOrgRunTraces(orgIdInput: string): Array<{
    id: string;
    file: string;
    projectId: string;
    projectName: string;
    projectSlug: string;
    rerunOf?: string;
    title?: string;
  }> {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const rows = this.db
      .prepare(
        `SELECT r.project_run_id, r.trace_id, r.runs_path, r.project_id, p.name AS project_name, p.slug AS project_slug, r.rerun_of_run_id, r.title
         FROM project_runs r
         JOIN projects p ON p.project_id = r.project_id AND p.org_id = r.org_id
         WHERE r.org_id = ?
         ORDER BY r.created_at DESC, r.project_run_id ASC`
      )
      .all(orgId) as Array<{
      project_run_id: string;
      trace_id: string | null;
      runs_path: string;
      project_id: string;
      project_name: string;
      project_slug: string;
      rerun_of_run_id?: string | null;
      title?: string | null;
    }>;
    const out: Array<{
      id: string;
      file: string;
      projectId: string;
      projectName: string;
      projectSlug: string;
      rerunOf?: string;
      title?: string;
    }> = [];
    for (const row of rows) {
      const file = resolveProjectRunTraceFile({
        projectRunId: row.project_run_id,
        runsPath: row.runs_path,
        traceId: row.trace_id,
      });
      if (!file) continue;
      out.push({
        id: row.project_run_id,
        file,
        projectId: row.project_id,
        projectName: row.project_name,
        projectSlug: row.project_slug,
        ...(row.rerun_of_run_id ? { rerunOf: row.rerun_of_run_id } : {}),
        ...(row.title ? { title: row.title } : {}),
      });
    }
    return out;
  }

  findOrgRunTraceFile(orgIdInput: string, idInput: string): string | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    if (!isRunLookupId(idInput)) return null;
    const asUuid = projectRunIdSchema.safeParse(idInput);
    const row = (
      asUuid.success
        ? this.db
            .prepare(
              `SELECT project_run_id, trace_id, runs_path FROM project_runs
               WHERE org_id = ? AND (project_run_id = ? OR trace_id = ?)`
            )
            .get(orgId, asUuid.data, asUuid.data)
        : this.db
            .prepare(
              `SELECT project_run_id, trace_id, runs_path FROM project_runs
               WHERE org_id = ? AND trace_id = ?`
            )
            .get(orgId, idInput)
    ) as { project_run_id: string; trace_id: string | null; runs_path: string } | undefined;
    if (!row) return null;
    return resolveProjectRunTraceFile({
      projectRunId: row.project_run_id,
      runsPath: row.runs_path,
      traceId: row.trace_id,
    });
  }

  setGitHubAccess(orgId: string, projectRunId: string, access: GitHubAccessRequired | null): void {
    const parsed = access ? githubAccessRequiredSchema.parse(access) : null;
    this.db.prepare('UPDATE project_runs SET github_access_json = ? WHERE org_id = ? AND project_run_id = ?')
      .run(parsed ? JSON.stringify(parsed) : null, organisationIdSchema.parse(orgId), projectRunIdSchema.parse(projectRunId));
  }

  transitionProjectRun(input: {
    readonly orgId: string;
    readonly projectRunId: string;
    readonly from: ProjectRunStatus;
    readonly to: ProjectRunStatus;
    readonly traceId?: string;
    readonly stats?: RunStats;
    readonly error?: string;
    readonly githubAccess?: GitHubAccessRequired;
  }): ProjectRun | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectRunId = projectRunIdSchema.parse(input.projectRunId);
    const from = projectRunStatusSchema.parse(input.from);
    const to = projectRunStatusSchema.parse(input.to);
    const nextTraceId = traceId(input.traceId);
    const stats = input.stats ? runStatsSchema.parse(input.stats) : null;
    const error = boundedError(input.error);
    const githubAccess = input.githubAccess ? githubAccessRequiredSchema.parse(input.githubAccess) : null;
    if ((to === 'queued' || to === 'running') && (nextTraceId || stats || error)) {
      throw new Error(`transition to ${to} cannot carry completion fields`);
    }
    if (to === 'delivered') {
      if (!nextTraceId || !stats || stats.outcome !== 'delivered') {
        throw new Error('delivered requires traceId and delivered run stats');
      }
      if (error) throw new Error('delivered cannot carry an error');
    }
    // Same evidence bar as 'delivered', and deliberately so: a landed run is a
    // real deliverable, just an incomplete one, so it owes the same trace and
    // the same self-consistent stats. It differs on one point — it may carry an
    // error string, because the phases it never ran are worth naming and there
    // is no other field that says so.
    if (to === 'partial') {
      if (!nextTraceId || !stats || stats.outcome !== 'partial') {
        throw new Error('partial requires traceId and partial run stats');
      }
    }
    if (to === 'failed') {
      if (!error) throw new Error('failed requires an error');
      if (stats?.outcome === 'delivered' || stats?.outcome === 'partial' || stats?.outcome === 'cancelled') {
        throw new Error('failed status contradicts the supplied run stats');
      }
    }
    if (to === 'cancelled' && stats && stats.outcome !== 'cancelled' && stats.outcome !== 'error') {
      throw new Error('cancelled status contradicts the supplied run stats');
    }

    const current = this.getProjectRun(orgId, projectRunId);
    if (!current) return null;
    if (current.status === to) {
      const sameStats = stats === null || JSON.stringify(current.stats) === JSON.stringify(stats);
      if (
        (nextTraceId !== null && current.traceId !== nextTraceId) ||
        !sameStats ||
        (error !== null && current.error !== error)
      ) {
        throw new ProjectStateConflict('run transition replay carries different completion data');
      }
      return current;
    }
    if (current.status !== from) {
      throw new ProjectStateConflict(`run is ${current.status}, expected ${from} before ${to}`);
    }
    if (!RUN_TRANSITIONS[from].includes(to)) {
      throw new ProjectStateConflict(`run transition ${from} -> ${to} is not allowed`);
    }
    const now = new Date().toISOString();
    const terminal = to === 'delivered' || to === 'partial' || to === 'failed' || to === 'cancelled';
    const changed = this.db
      .prepare(
        `UPDATE project_runs
         SET status = ?, trace_id = ?, stats_json = ?, error = ?, github_access_json = ?,
             started_at = CASE WHEN ? = 'running' THEN ? ELSE started_at END,
             ended_at = CASE WHEN ? = 1 THEN ? ELSE ended_at END,
             updated_at = ?
         WHERE project_run_id = ? AND org_id = ? AND status = ?`
      )
      .run(
        to,
        nextTraceId,
        stats ? JSON.stringify(stats) : null,
        error,
        githubAccess ? JSON.stringify(githubAccess) : null,
        to,
        now,
        terminal ? 1 : 0,
        now,
        now,
        projectRunId,
        orgId,
        from
      ).changes;
    if (changed !== 1) throw new ProjectStateConflict('run CAS lost to a concurrent transition');
    return this.getProjectRun(orgId, projectRunId)!;
  }

  /**
   * A run starts and its payer ledger become visible together — the mirror of
   * `completeProjectRun`. Anything that reads `running` can therefore read
   * who pays for it, and a crash between the two is not a reachable state.
   */
  startProjectRun(input: {
    readonly orgId: string;
    readonly projectRunId: string;
    readonly payers: RunPayerLedger;
  }): ProjectRun | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectRunId = projectRunIdSchema.parse(input.projectRunId);
    const payers = runPayerLedgerSchema.parse(input.payers);
    return this.db.transaction(() => {
      const started = this.transitionProjectRun({
        orgId,
        projectRunId,
        from: 'queued',
        to: 'running',
      });
      if (!started) return null;
      // `transitionProjectRun` treats a same-status transition as an
      // idempotent replay, so a second start must be one here too — but only
      // a replay that says the same thing. A start that renamed the payer
      // would rewrite evidence through the back door the immutability trigger
      // exists to close.
      const existing = this.getRunPayers(orgId, projectRunId);
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(payers)) {
          throw new ProjectStateConflict('run start replay carries different payers');
        }
        return started;
      }
      const now = new Date().toISOString();
      const insert = this.db.prepare(
        `INSERT INTO project_run_payers
           (project_run_id, tier, org_id, selection, provider, payer, source, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const [tier, row] of ledgerRows(payers)) {
        insert.run(projectRunId, tier, orgId, row.selection, row.provider, row.payer, row.source, now);
      }
      return started;
    }).immediate();
  }

  /**
   * The payer rows of one run, in tier order. A per-run read, deliberately
   * NOT an org-wide cost surface: what a tenant may be shown about spend is
   * an open product decision, and this is the evidence underneath it.
   */
  /** Display names of these principals, for readers that list who did what. */
  principalDisplayNames(principalIds: readonly string[]): Map<string, string> {
    const unique = [...new Set(principalIds)];
    if (unique.length === 0) return new Map();
    const rows = this.db
      .prepare(`SELECT principal_id, display_name FROM auth_principals WHERE principal_id IN (${unique.map(() => '?').join(', ')})`)
      .all(...unique) as Array<{ principal_id: string; display_name: string }>;
    return new Map(rows.map(row => [row.principal_id, row.display_name]));
  }

  getRunPayers(orgIdInput: string, projectRunIdInput: string): RunPayerLedger | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const rows = this.db
      .prepare(
        `SELECT tier, selection, provider, payer, source
         FROM project_run_payers WHERE project_run_id = ? AND org_id = ?`
      )
      .all(projectRunId, orgId) as Array<{
      tier: string;
      selection: string;
      provider: string;
      payer: string;
      source: string;
    }>;
    if (rows.length === 0) return null;
    const byTier = Object.fromEntries(
      rows.map((row) => [row.tier, { selection: row.selection, provider: row.provider, payer: row.payer, source: row.source }])
    );
    const parsed = runPayerLedgerSchema.safeParse(byTier);
    return parsed.success ? parsed.data : null;
  }

  /**
   * Delivery and its immutable file inventory become visible together.
   *
   * `to` carries the two outcomes that HAVE an inventory. A landed run takes
   * the same path as a delivered one — same transaction, same manifest, same
   * atomicity — because its files are equally real; the difference is the
   * status it lands in and the fact that publication will not touch it.
   */
  completeProjectRun(input: {
    readonly orgId: string;
    readonly projectRunId: string;
    readonly traceId: string;
    readonly stats: RunStats;
    readonly manifest: ArtifactManifest;
    readonly to?: 'delivered' | 'partial';
    readonly error?: string;
  }): ProjectRun | null {
    return this.db.transaction(() => {
      const completed = this.transitionProjectRun({
        orgId: input.orgId, projectRunId: input.projectRunId,
        from: 'running', to: input.to ?? 'delivered', traceId: input.traceId, stats: input.stats,
        ...(input.error !== undefined ? { error: input.error } : {}),
      });
      if (!completed) return null;
      const saved = this.saveArtifactManifest(input.orgId, input.projectRunId, input.manifest);
      if (!saved) throw new ProjectStateConflict('project run disappeared before artifact persistence');
      return saved;
    }).immediate();
  }

  saveArtifactManifest(
    orgIdInput: string,
    projectRunIdInput: string,
    manifestInput: ArtifactManifest
  ): ProjectRun | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const manifest = artifactManifestSchema.parse(manifestInput);
    const hash = artifactManifestHash(manifest);
    const current = this.getProjectRun(orgId, projectRunId);
    if (!current) return null;
    if (current.status !== 'delivered' && current.status !== 'partial') {
      throw new ProjectStateConflict('artifacts can be attached only to a delivered or partial run');
    }
    if (current.artifactManifestHash !== null) {
      if (
        current.artifactManifestHash !== hash ||
        JSON.stringify(current.artifactManifest) !== JSON.stringify(manifest)
      ) {
        throw new ProjectStateConflict('run already carries a different artifact manifest');
      }
      return current;
    }
    const changed = this.db
      .prepare(
        `UPDATE project_runs
         SET artifact_manifest_json = ?, artifact_manifest_hash = ?, updated_at = ?
         WHERE project_run_id = ? AND org_id = ? AND status IN ('delivered', 'partial')
           AND artifact_manifest_json IS NULL AND artifact_manifest_hash IS NULL`
      )
      .run(JSON.stringify(manifest), hash, new Date().toISOString(), projectRunId, orgId).changes;
    if (changed !== 1) throw new ProjectStateConflict('artifact manifest CAS lost to a concurrent writer');
    return this.getProjectRun(orgId, projectRunId)!;
  }

  /** A requested iteration base is never replaced by a newer or foreign run. */
  iterationBase(orgId: string, projectId: string, runId: string): ProjectRun {
    const run = this.getProjectRun(orgId, runId);
    if (!run || !iterationEligible(run, projectId)) {
      throw new ProjectStateConflict('Iteration base requires a retained delivered or partial run of this project');
    }
    return run;
  }

  /**
   * The runs another run of this project may start from or read, newest
   * first: at most `limit` of its newest `scan` runs, by `iterationEligible`.
   * The scan bounds the work, so a project whose recent runs failed offers
   * fewer, never older ones; a row is parsed, manifest included, only until
   * `limit` are found.
   */
  iterationRuns(orgId: string, projectId: string, limit: number, scan: number): ProjectRun[] {
    const runs: ProjectRun[] = [];
    for (const row of this.db.prepare(`SELECT * FROM project_runs WHERE org_id = ? AND project_id = ?
      ORDER BY created_at DESC, project_run_id DESC LIMIT ?`).all(orgId, projectId, scan) as ProjectRunRow[]) {
      if (runs.length === limit) break;
      const run = runFromRow(row);
      if (iterationEligible(run, projectId)) runs.push(run);
    }
    return runs;
  }

  /**
   * The runs a new run may READ (src/contracts/readRuns.ts): each one what an
   * iteration base must be, and their saved bytes and files together within
   * the caps, refused over either and never trimmed. Both caps read the saved
   * manifests, so a refusal hashes nothing; the bytes themselves are checked
   * by the coordinator, at admission and again at launch.
   */
  readRuns(orgId: string, projectId: string, runIds: readonly string[]): ProjectRun[] {
    const runs = runIds.map((runId) => {
      try { return this.iterationBase(orgId, projectId, runId); }
      catch (error) {
        if (!(error instanceof ProjectStateConflict)) throw error;
        throw new ProjectStateConflict(`A read run must be a retained delivered or partial run of this project that is not a comparison rerun: ${runId}`);
      }
    });
    const bytes = runs.reduce((total, run) => total + run.artifactManifest!.totalBytes, 0);
    if (bytes > MAX_READ_RUN_BYTES) {
      throw new ProjectStateConflict(`The read runs hold ${bytes} saved bytes together; at most ${MAX_READ_RUN_BYTES} can be read`);
    }
    const files = runs.reduce((total, run) => total + run.artifactManifest!.files.length, 0);
    if (files > MAX_READ_RUN_FILES) {
      throw new ProjectStateConflict(`The read runs hold ${files} saved files together; at most ${MAX_READ_RUN_FILES} can be read`);
    }
    return runs;
  }

  /**
   * The read runs a request stands for, as stored: its own list, sorted, or a
   * continuation's source's, which the host copies (a continuation names none).
   */
  private requestedReadRuns(orgId: string, request: ReturnType<typeof createProjectRunInputSchema.parse>): string | null {
    if (!request.resumeOf) return encodeReadRunIds(request.readRunIds);
    const source = this.db.prepare('SELECT read_run_ids_json FROM project_runs WHERE project_run_id = ? AND org_id = ?')
      .get(request.resumeOf, orgId) as { read_run_ids_json?: string | null } | undefined;
    return source?.read_run_ids_json ?? null;
  }

  /** Reference is derived from approvals, never advanced by an unaccepted candidate. */
  acceptedReference(orgId: string, projectId: string): ProjectRun | null {
    const row = this.db.prepare(`SELECT r.* FROM project_runs r
      JOIN project_delivery_acceptance a ON a.project_run_id = r.project_run_id AND a.org_id = r.org_id
      WHERE r.org_id = ? AND r.project_id = ? AND r.status = 'delivered'
        AND r.rerun_of_run_id IS NULL AND a.manifest_hash = r.artifact_manifest_hash
      ORDER BY r.created_at DESC, r.project_run_id DESC LIMIT 1`).get(orgId, projectId) as ProjectRunRow | undefined;
    return row ? this.runWithLearning(row) : null;
  }

  getDeliveryAcceptance(orgId: string, projectRunId: string): DeliveryAcceptance | null {
    const row = this.db.prepare(`SELECT principal_id AS principalId, manifest_hash AS manifestHash,
      review, accepted_at AS acceptedAt FROM project_delivery_acceptance WHERE org_id=? AND project_run_id=?`)
      .get(orgId, projectRunId);
    return row ? deliveryAcceptanceSchema.parse(row) : null;
  }

  acceptDelivery(orgId: string, projectRunId: string, principalId: string, raw: unknown): { acceptance: DeliveryAcceptance; created: boolean } {
    const input = acceptDeliveryInputSchema.parse(raw);
    principalIdSchema.parse(principalId);
    return this.db.transaction(() => {
      const run = this.getProjectRun(orgId, projectRunId);
      if (!run || run.status !== 'delivered' || run.rerunOf || !run.artifactManifestHash || run.bytesExpiredAt) {
        throw new ProjectStateConflict('Client acceptance requires a retained delivered non-comparison run');
      }
      if (run.artifactManifestHash !== input.manifestHash) throw new ProjectStateConflict('The reviewed manifest does not match this delivery');
      const existing = this.getDeliveryAcceptance(orgId, projectRunId);
      if (existing) return { acceptance: existing, created: false };
      const acceptance = { ...input, principalId, acceptedAt: new Date().toISOString() };
      this.db.prepare(`INSERT INTO project_delivery_acceptance
        (project_run_id, org_id, principal_id, manifest_hash, review, accepted_at) VALUES (?,?,?,?,?,?)`)
        .run(projectRunId, orgId, principalId, input.manifestHash, input.review, acceptance.acceptedAt);
      return { acceptance, created: true };
    }).immediate();
  }

  assertPublicationAccepted(run: ProjectRun): void {
    // Historical successful publications remain receipts, never fabricated client approvals.
    if (this.getPublicationForRun(run.orgId, run.projectRunId)?.status === 'published') return;
    const acceptance = this.getDeliveryAcceptance(run.orgId, run.projectRunId);
    if (!acceptance || acceptance.manifestHash !== run.artifactManifestHash) {
      throw new ProjectStateConflict('Client acceptance is required before GitHub publication; review the delivery and call atoma_run_accept');
    }
  }

  reservePublication(input: {
    readonly orgId: string;
    readonly projectRunId: string;
    readonly idempotencyKey: string;
    readonly publicationId?: string;
  }): { readonly publication: Publication; readonly created: boolean } | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const projectRunId = projectRunIdSchema.parse(input.projectRunId);
    const idempotencyKey = idempotencyKeySchema.parse(input.idempotencyKey);
    const publicationId = publicationIdSchema.parse(input.publicationId ?? randomUUID());
    const transact = this.db.transaction(() => {
      const run = this.getProjectRun(orgId, projectRunId);
      if (!run) return null;
      // 'delivered' ONLY, and 'partial' is excluded on purpose rather than by
      // omission: the customer's repository is the one surface where an
      // incomplete artefact set would be indistinguishable from a finished
      // one once it landed, so a landed run is offered for download and seeds
      // the next run (of a project created in atoma), but never publishes and,
      // since 159ab36, is not previewed either.
      if (run.status !== 'delivered' || !run.artifactManifestHash ||
          run.artifactManifest?.delivery === 'text' || !run.artifactManifest?.files.length) {
        throw new ProjectStateConflict('publication requires a delivered run with artifacts');
      }
      // THE CHOKE POINT for every publication path: a comparison rerun is a
      // measurement beside the project's line, and the project's repository
      // is that line.
      if (run.rerunOf) {
        throw new ProjectStateConflict('a comparison rerun is never published');
      }
      this.assertPublicationAccepted(run);
      const byKey = this.db
        .prepare('SELECT * FROM project_publications WHERE org_id = ? AND idempotency_key = ?')
        .get(orgId, idempotencyKey) as PublicationRow | undefined;
      if (byKey) {
        if (byKey.project_run_id !== projectRunId) {
          throw new ProjectStateConflict('publication idempotency key belongs to another run');
        }
        return { publication: publicationFromRow(byKey), created: false } as const;
      }
      const byRun = this.db
        .prepare('SELECT * FROM project_publications WHERE project_run_id = ? AND org_id = ?')
        .get(projectRunId, orgId) as PublicationRow | undefined;
      if (byRun) return { publication: publicationFromRow(byRun), created: false } as const;
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO project_publications (
             publication_id, project_run_id, org_id, idempotency_key, manifest_hash,
             status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
        )
        .run(
          publicationId,
          projectRunId,
          orgId,
          idempotencyKey,
          run.artifactManifestHash,
          now,
          now
        );
      return { publication: this.getPublication(orgId, publicationId)!, created: true } as const;
    });
    return transact.immediate();
  }

  getPublication(orgIdInput: string, publicationIdInput: string): Publication | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const publicationId = publicationIdSchema.parse(publicationIdInput);
    const row = this.db
      .prepare('SELECT * FROM project_publications WHERE publication_id = ? AND org_id = ?')
      .get(publicationId, orgId) as PublicationRow | undefined;
    return row ? publicationFromRow(row) : null;
  }

  /** Save a preference only. No runner, publication or deployment side effects. */
  setDeploymentDestination(orgIdInput: string, projectIdInput: string, input: unknown): Project | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const { destination, expectedDestination } = deploymentSettingInputSchema.parse(input);
    return this.db.transaction(() => {
      const before = this.getProject(orgId, projectId);
      if (!before) return null;
      if (before.deploymentDestination !== expectedDestination) {
        throw new ProjectStateConflict('deployment preference changed; reload before saving');
      }
      if (destination !== expectedDestination) this.db.prepare(
        'UPDATE projects SET deployment_destination = ?, updated_at = ? WHERE org_id = ? AND project_id = ?'
      ).run(destination, new Date().toISOString(), orgId, projectId);
      return this.getProject(orgId, projectId);
    }).immediate();
  }

  /**
   * Give a project its hosting label, ONCE: the first candidate no other
   * project holds wins, in one transaction, and the unique index is the
   * backstop across processes. A project that already has one keeps it and
   * nothing is written, so a second assigner (a retry, a racing deploy) is
   * harmless. Answers the stored label, or null when the project is gone or
   * every candidate was taken. `updated_at` is left alone: no one edited the
   * project, the platform addressed it.
   */
  assignHostingSubdomain(orgIdInput: string, projectIdInput: string, candidates: readonly string[],
    receipt: RunTitleReceipt | null): { subdomain: string; assigned: boolean } | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const stored = receipt ? JSON.stringify(runTitleReceiptSchema.parse(receipt)) : null;
    return this.db.transaction(() => {
      const before = this.getProject(orgId, projectId);
      if (!before) return null;
      if (before.hostingSubdomain) return { subdomain: before.hostingSubdomain, assigned: false };
      for (const candidate of candidates) {
        const parsed = hostingSubdomainSchema.safeParse(candidate);
        if (!parsed.success || RESERVED_HOSTING_SUBDOMAINS.has(parsed.data) || this.hostingLabelTaken(parsed.data)) continue;
        this.db.prepare(`UPDATE projects SET hosting_subdomain = ?, hosting_subdomain_receipt_json = ?
          WHERE org_id = ? AND project_id = ? AND hosting_subdomain IS NULL`).run(parsed.data, stored, orgId, projectId);
        return { subdomain: parsed.data, assigned: true };
      }
      return null;
    }).immediate();
  }

  /** Held now as a current address, or once held and still redirecting. */
  private hostingLabelTaken(label: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM projects WHERE hosting_subdomain = ?
      UNION ALL SELECT 1 FROM project_hosting_aliases WHERE subdomain = ? LIMIT 1`).get(label, label);
  }

  /**
   * An administrator's choice of address. Compare-and-set on the address the
   * client saw. The address it replaces is retired, not freed: it redirects to
   * the project's current address for good, and no project may take it again.
   * Throws `ProjectStateConflict` for a stale write or a taken label, and
   * `HostingAddressInvalid` for a label outside the grammar or reserved.
   */
  renameHostingSubdomain(orgIdInput: string, projectIdInput: string, input: unknown): { project: Project; previous: string | null } | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const { subdomain, expectedSubdomain } = hostingAddressInputSchema.parse(input);
    return this.db.transaction(() => {
      const before = this.getProject(orgId, projectId);
      if (!before) return null;
      if (before.hostingSubdomain !== expectedSubdomain) throw new ProjectStateConflict('hosting address changed; reload before saving');
      if (subdomain === before.hostingSubdomain) return { project: before, previous: before.hostingSubdomain };
      if (RESERVED_HOSTING_SUBDOMAINS.has(subdomain)) throw new HostingAddressInvalid('this address is reserved');
      if (this.hostingLabelTaken(subdomain)) throw new ProjectStateConflict('this address is taken');
      const now = new Date().toISOString();
      if (before.hostingSubdomain) {
        this.db.prepare('INSERT INTO project_hosting_aliases (subdomain, org_id, project_id, replaced_at) VALUES (?, ?, ?, ?)')
          .run(before.hostingSubdomain, orgId, projectId, now);
      }
      this.db.prepare('UPDATE projects SET hosting_subdomain = ?, updated_at = ? WHERE org_id = ? AND project_id = ?')
        .run(subdomain, now, orgId, projectId);
      return { project: this.getProject(orgId, projectId)!, previous: before.hostingSubdomain };
    }).immediate();
  }

  /** The current address of the project that once held `label`; null when no project ever retired it. */
  hostingAliasTarget(label: string): string | null {
    const row = this.db.prepare(`SELECT p.hosting_subdomain AS current FROM project_hosting_aliases a
      JOIN projects p ON p.project_id = a.project_id AND p.org_id = a.org_id WHERE a.subdomain = ?`).get(label) as { current: string | null } | undefined;
    return row?.current ?? null;
  }

  /** The project answering at `label` now: its assigned label, or `p-<id>` while it has none. */
  projectAtHostingLabel(label: string): { orgId: string; projectId: string } | null {
    const legacy = /^p-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(label)?.[1];
    const row = (legacy
      ? this.db.prepare('SELECT org_id, project_id FROM projects WHERE project_id = ? AND hosting_subdomain IS NULL').get(legacy)
      : this.db.prepare('SELECT org_id, project_id FROM projects WHERE hosting_subdomain = ?').get(label)) as { org_id: string; project_id: string } | undefined;
    return row ? { orgId: row.org_id, projectId: row.project_id } : null;
  }

  /** What choosing this project's hosting label cost; null when no model was paid. */
  getHostingSubdomainReceipt(orgIdInput: string, projectIdInput: string): RunTitleReceipt | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const row = this.db.prepare('SELECT hosting_subdomain_receipt_json FROM projects WHERE org_id = ? AND project_id = ?')
      .get(orgId, projectId) as { hosting_subdomain_receipt_json: string | null } | undefined;
    return row?.hosting_subdomain_receipt_json
      ? runTitleReceiptSchema.parse(parseJson(row.hosting_subdomain_receipt_json, 'hosting address receipt'))
      : null;
  }

  setFollowUpstream(orgId: string, projectId: string, enabled: boolean): Project | null {
    const project = this.getProject(orgId, projectId);
    if (!project) return null;
    if (project.repositoryTarget.source?.mode !== 'fork') throw new ProjectStateConflict('followUpstream requires a fork');
    this.db.prepare('UPDATE projects SET follow_upstream = ?, updated_at = ? WHERE org_id = ? AND project_id = ?')
      .run(enabled ? '1' : '0', new Date().toISOString(), orgId, projectId);
    return this.getProject(orgId, projectId);
  }

  projectsTrackingRepository(orgId: string, repositoryId: string, branch: string): Project[] {
    return (this.db.prepare(`SELECT * FROM projects WHERE org_id = ? AND repository_id = ? AND repository_default_branch = ?`)
      .all(orgId, repositoryId, branch) as ProjectRow[]).map(projectFromRow)
      .filter(p => p.repositoryTarget.source?.mode !== 'pull-request');
  }

  saveRepositorySync(orgId: string, runId: string, input: RepositorySync): void {
    const record = repositorySyncSchema.parse(input);
    const run = this.getProjectRun(orgId, runId);
    if (!run || run.status !== 'running') throw new ProjectStateConflict('repository sync requires a running run');
    this.db.prepare('INSERT INTO project_run_repository_sync (project_run_id, org_id, record_json) VALUES (?, ?, ?)')
      .run(runId, orgId, JSON.stringify(record));
  }

  getRepositorySync(orgId: string, runId: string): RepositorySync | null {
    const row = this.db.prepare('SELECT record_json FROM project_run_repository_sync WHERE org_id = ? AND project_run_id = ?')
      .get(orgId, runId) as { record_json: string } | undefined;
    return row ? repositorySyncSchema.parse(JSON.parse(row.record_json)) : null;
  }

  recordPublicationConflicts(orgId: string, publicationId: string, count: number): void {
    this.db.prepare("UPDATE project_publications SET kept_remote = ? WHERE org_id = ? AND publication_id = ? AND status = 'publishing'")
      .run(count, orgId, publicationId);
  }

  /** Durable ownership receipt for an interrupted first publication. */
  recordPublicationSeed(orgIdInput: string, publicationIdInput: string, shaInput: string): void {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const publicationId = publicationIdSchema.parse(publicationIdInput);
    const seed = commitShaSchema.parse(shaInput);
    const result = this.db.prepare(`UPDATE project_publications SET seed_commit_sha = ?
      WHERE org_id = ? AND publication_id = ? AND status = 'publishing'
      AND (seed_commit_sha IS NULL OR seed_commit_sha = ?)`).run(seed, orgId, publicationId, seed);
    if (result.changes !== 1) throw new Error('Publication seed receipt could not be recorded');
  }

  publicationSeed(orgIdInput: string, publicationIdInput: string): string | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const publicationId = publicationIdSchema.parse(publicationIdInput);
    const row = this.db.prepare(`SELECT seed_commit_sha FROM project_publications
      WHERE org_id = ? AND publication_id = ?`).get(orgId, publicationId) as
      { seed_commit_sha: string | null } | undefined;
    return row?.seed_commit_sha ? commitShaSchema.parse(row.seed_commit_sha) : null;
  }

  getPublicationForRun(orgIdInput: string, projectRunIdInput: string): Publication | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectRunId = projectRunIdSchema.parse(projectRunIdInput);
    const row = this.db
      .prepare('SELECT * FROM project_publications WHERE project_run_id = ? AND org_id = ?')
      .get(projectRunId, orgId) as PublicationRow | undefined;
    return row ? publicationFromRow(row) : null;
  }

  /**
   * What this PROJECT last published, and which run's artifacts those are.
   *
   * Publication is per-run and there is no per-project pointer — deliberately:
   * "is the branch still where we left it" is answerable only by GitHub, and a
   * stored head would be a cache of state GitHub owns, which is exactly how a
   * wrong divergence verdict gets manufactured. This answers the two questions
   * that ARE local: which commit is this project's own (the authority to
   * publish onto an existing branch), and how far behind the repository is.
   *
   * Ordered by the RUN's creation, not by `published_at`, because publication
   * order can differ from run order after a retry; ties break on the run id
   * rather than the publication UUID, since a UUID tiebreak can select the
   * older row and then report a head this project does not own.
   */
  lastPublishedCommitForProject(
    orgIdInput: string,
    projectIdInput: string
  ): { publicationId: string; projectRunId: string; runCreatedAt: string; commitSha: string } | null {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const row = this.db
      .prepare(
        `SELECT pub.publication_id, pub.project_run_id, pub.commit_sha, r.created_at
           FROM project_publications pub
           JOIN project_runs r
             ON r.project_run_id = pub.project_run_id AND r.org_id = pub.org_id
          WHERE pub.org_id = ? AND r.project_id = ? AND pub.status = 'published'
          ORDER BY r.created_at DESC, pub.project_run_id DESC
          LIMIT 1`
      )
      .get(orgId, projectId) as
      | { publication_id: string; project_run_id: string; commit_sha: string | null; created_at: string }
      | undefined;
    if (!row || !row.commit_sha) return null;
    return {
      publicationId: row.publication_id,
      projectRunId: row.project_run_id,
      runCreatedAt: row.created_at,
      commitSha: row.commit_sha,
    };
  }

  /**
   * This project's own commits published AFTER `since`, oldest first. A run's
   * repository base is the head it synchronised from; an older lineage run
   * accepted and published after that is Atoma's write, not the person's, and
   * the later run's publication must not read it as an edit to keep.
   */
  publishedCommitsSince(
    orgIdInput: string,
    projectIdInput: string,
    since: string
  ): { projectRunId: string; commitSha: string; baseSha: string | null }[] {
    const orgId = organisationIdSchema.parse(orgIdInput);
    const projectId = projectIdSchema.parse(projectIdInput);
    const rows = this.db.prepare(
      `SELECT pub.project_run_id, pub.commit_sha, pub.base_sha
         FROM project_publications pub
         JOIN project_runs r ON r.project_run_id = pub.project_run_id AND r.org_id = pub.org_id
        WHERE pub.org_id = ? AND r.project_id = ? AND pub.status = 'published'
          AND pub.commit_sha IS NOT NULL AND pub.published_at > ?
        ORDER BY pub.published_at ASC, pub.project_run_id ASC`
    ).all(orgId, projectId, since) as { project_run_id: string; commit_sha: string; base_sha: string | null }[];
    return rows.map(row => ({ projectRunId: row.project_run_id, commitSha: row.commit_sha, baseSha: row.base_sha }));
  }

  transitionPublication(input: {
    readonly orgId: string;
    readonly publicationId: string;
    readonly from: PublicationStatus;
    readonly to: PublicationStatus;
    readonly receipt?: PublicationReceipt;
    readonly error?: string;
  }): Publication | null {
    const orgId = organisationIdSchema.parse(input.orgId);
    const publicationId = publicationIdSchema.parse(input.publicationId);
    const from = publicationStatusSchema.parse(input.from);
    const to = publicationStatusSchema.parse(input.to);
    const receipt = input.receipt ? publicationReceiptSchema.parse(input.receipt) : null;
    const error = boundedError(input.error);
    if (to === 'published' && !receipt) throw new Error('published requires a receipt');
    if (to === 'failed' && !error) throw new Error('publication failure requires an error');
    if (to !== 'published' && receipt) throw new Error('publication receipt is valid only for published');
    if (to !== 'failed' && error) throw new Error('publication error is valid only for failed');
    const current = this.getPublication(orgId, publicationId);
    if (!current) return null;
    if (current.status === to) {
      if (
        receipt &&
        (current.repositoryId !== receipt.repositoryId ||
          current.repositoryFullName !== receipt.fullName ||
          current.repositoryUrl !== receipt.url ||
          current.commitSha !== receipt.commitSha ||
          current.baseSha !== receipt.baseSha ||
          JSON.stringify(current.git ?? null) !== JSON.stringify(receipt.git ?? null) ||
          (current.pullRequestUrl ?? null) !== (receipt.pullRequestUrl ?? null))
      ) {
        throw new ProjectStateConflict('publication replay carries a different receipt');
      }
      if (error && current.error !== error) {
        throw new ProjectStateConflict('publication replay carries a different error');
      }
      return current;
    }
    if (current.status !== from) {
      throw new ProjectStateConflict(`publication is ${current.status}, expected ${from} before ${to}`);
    }
    if (!PUBLICATION_TRANSITIONS[from].includes(to)) {
      throw new ProjectStateConflict(`publication transition ${from} -> ${to} is not allowed`);
    }
    const now = new Date().toISOString();
    const changed = this.db
      .prepare(
        `UPDATE project_publications
         SET status = ?, repository_id = ?, repository_full_name = ?, repository_url = ?,
             commit_sha = ?, base_sha = ?, pull_request_url = ?, git_json = ?, error = ?, published_at = ?, updated_at = ?
         WHERE publication_id = ? AND org_id = ? AND status = ?`
      )
      .run(
        to,
        receipt?.repositoryId ?? null,
        receipt?.fullName ?? null,
        receipt?.url ?? null,
        receipt?.commitSha ?? null,
        receipt?.baseSha ?? null,
        receipt?.pullRequestUrl ?? null,
        receipt?.git ? JSON.stringify(receipt.git) : null,
        error,
        to === 'published' ? now : null,
        now,
        publicationId,
        orgId,
        from
      ).changes;
    if (changed !== 1) throw new ProjectStateConflict('publication CAS lost to a concurrent transition');
    return this.getPublication(orgId, publicationId)!;
  }

  /**
   * Boot-time crash recovery. The only writers that move a run out of
   * `running` or a publication out of `publishing` are in-memory
   * drivers inside the viz server process (`ProjectRunCoordinator.finish`,
   * `GitHubPublisher.publish`). After a crash no such driver exists, so those
   * rows can never move again on their own — and the publisher short-circuits
   * on `publishing`, which would block even a future retry forever. Fails
   * each orphan through the normal CAS transitions so triggers, timestamps
   * and validation all apply; a row that races a concurrent transition is
   * skipped, not fatal. Queued rows remain durable and are dispatched after boot.
   */
  reconcileInterrupted(errorInput: string, protectedRunIds: ReadonlySet<string> = new Set()): { runs: number; publications: number } {
    const error = boundedError(errorInput) ?? 'interrupted';
    let runs = 0;
    const orphanRuns = this.db
      .prepare(
        `SELECT org_id, project_run_id, status FROM project_runs
         WHERE status = 'running' AND COALESCE(json_extract(execution_target_json, '$.kind'), 'hosted') = 'hosted'`
      )
      .all() as { org_id: string; project_run_id: string; status: string }[];
    for (const row of orphanRuns) {
      if (protectedRunIds.has(row.project_run_id)) continue;
      try {
        this.transitionProjectRun({
          orgId: row.org_id,
          projectRunId: row.project_run_id,
          from: projectRunStatusSchema.parse(row.status),
          to: 'failed',
          error,
        });
        runs += 1;
      } catch (transitionError) {
        if (!(transitionError instanceof ProjectStateConflict)) throw transitionError;
      }
    }
    let publications = 0;
    const orphanPublications = this.db
      .prepare(
        `SELECT org_id, publication_id, project_run_id FROM project_publications WHERE status = 'publishing'`
      )
      .all() as { org_id: string; publication_id: string; project_run_id: string }[];
    for (const row of orphanPublications) {
      if (protectedRunIds.has(row.project_run_id)) continue;
      try {
        this.transitionPublication({
          orgId: row.org_id,
          publicationId: row.publication_id,
          from: 'publishing',
          to: 'failed',
          error,
        });
        publications += 1;
      } catch (transitionError) {
        if (!(transitionError instanceof ProjectStateConflict)) throw transitionError;
      }
    }
    return { runs, publications };
  }

  requestRunCancellation(orgId: string, runId: string): void {
    this.db.prepare(`INSERT OR IGNORE INTO project_run_cancel_requests
      SELECT project_run_id, ? FROM project_runs WHERE org_id = ? AND project_run_id = ? AND status = 'running'`)
      .run(new Date().toISOString(), orgId, runId);
  }

  runCancellationRequested(orgId: string, runId: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM project_run_cancel_requests c JOIN project_runs r USING(project_run_id)
      WHERE r.org_id = ? AND r.project_run_id = ?`).get(orgId, runId);
  }

  hasRunningRunForPrincipal(principalId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM project_runs WHERE requested_by_principal_id = ? AND status = 'running' LIMIT 1").get(principalId);
  }

  close(): void {
    if (this.closeOnClose) this.db.close();
  }
}
