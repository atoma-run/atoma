import type { CodexModelInventory } from '../../contracts/codexModels.js';
import type { AccountSubscriptionsResponse } from '../../contracts/accountSubscriptions.js';
import type { AcceptanceInfo, TopologyInfo } from '../../contracts/depthRouting.js';
import type { ArtifactManifest } from '../../contracts/projects.js';

/** One page of `/api/runs`: `nextBefore` is opaque, null at the end. */
export interface RunIndexPage {
  runs: RunIndexEntry[];
  total: number;
  nextBefore: string | null;
}

export interface RunIndexEntry {
  id: string;
  label: string;
  /** The run's goal in full, where the label is the compact form. */
  goal?: string;
  /** Fresh tokens spent: input plus output, never cache reads. */
  tokens?: number;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  hasError?: boolean;
  degraded?: boolean;
  inFlight?: boolean;
  lastEventAt?: number;
  cancelled?: boolean;
  /** The run's result landed (`isLanded`): it delivered part of its plan, or was refused at delivery. */
  landed?: boolean;
  costUsd?: number;
  calls?: number;
  projectId?: string;
  projectRunId?: string;
  projectName?: string;
  projectSlug?: string;
  /** Set on a comparison rerun: the run it re-ran. It never continues the project. */
  rerunOf?: string;
  /** The run's short title once it ended and was named; lists fall back to the goal. */
  title?: string;
}

export interface VizEvent extends Partial<AcceptanceInfo>, Partial<TopologyInfo> {
  id: string;
  ts: number;
  kind: string;
  role?: string;
  name?: string;
  model?: string;
  /**
   * What the transport ACTUALLY served. claude-cli, codex and ollama rewrite
   * the tier pin, and cost is priced from this rather than from `model` — so a
   * surface that shows one and prices the other is lying about the bill.
   */
  servedModel?: string;
  /** `end_turn` is a finished answer; `max_tokens` is a truncated one. */
  stopReason?: string;
  subject?: string;
  reasoning?: string;
  branchId?: string;
  error?: string;
  durationMs?: number;
  costUsd?: number;
  actor?: { name?: string; tier?: number };
  child?: { name?: string; tier?: number };
  usage?: Record<string, number>;
  args?: Record<string, unknown>;
  result?: unknown;
  response?: string;
  systemPrompt?: string;
  userContent?: string;
  op?: string;
  /** Registry type version credited, blamed or produced by this event. */
  version?: number;
  l1Name?: string;
  /** Stored skill-namespace key (atom id). Address `/api/skills` with this, not `l1Name`. */
  l1AtomId?: string;
  /** The molecule that RAN the recipe, when a donor match made it not the owner. */
  executorName?: string;
  /** Identity of that executing molecule — never an address into `/api/skills`. */
  executorAtomId?: string;
  skillId?: string;
  snapshot?: RegistryType;
  modifications?: unknown;
  llmEventId?: string;
  toolNames?: string[];
  context?: Array<{
    id: string;
    source: string;
    chars: number;
    preview: string;
    skillId?: string;
  }>;
  source?: string;
  chars?: number;
  preview?: string;
  [key: string]: unknown;
}

export interface VizRun {
  id: string;
  label: string;
  task?: { description?: string };
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  events: VizEvent[];
  eventsFrom?: number;
  eventsTotal?: number;
  degraded?: boolean;
  cancelled?: boolean;
  error?: string;
  initialTypes?: RegistryType[];
  /** The three tier pins the run launched with. Absent on older traces. */
  tierModels?: { l1: string; l2: string; l3: string };
  result?: {
    summary?: string;
    output?: unknown;
    producedBy?: { tier?: number; name?: string; viaFallback?: boolean };
    /** Non-empty on a run that landed on its budget. See VizRun in src/viz/trace.ts. */
    unfinishedPhases?: readonly string[];
    /** The subset of the above a failed prerequisite held back. See VizRun in src/viz/trace.ts. */
    blockedPhases?: readonly string[];
    /** Set when root delivery acceptance refused the result. Composes with the above. */
    refusal?: string;
    /** Persisted parent-test records; read only through `summarizeParentTests`, which takes any value. */
    parentTests?: unknown;
  };
  totals?: {
    calls?: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadInputTokens?: number;
    costUsd?: number;
    perModel?: Array<{
      model: string;
      /** Models the transport served under this pin, when any differs from it. */
      servedModels?: string[];
      calls: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
    }>;
  };
}

export interface RegistryHistory {
  version: number;
  systemPrompt: string;
  tools: string[];
  params: Record<string, unknown>;
  modifiedBy: string;
  modifiedAt: string;
  reason?: string | null;
}

export interface RegistryType {
  tier: number;
  rank?: 'molecule' | 'cell' | 'tissue';
  ordinal: number;
  name: string;
  description: string;
  systemPrompt: string;
  tools: string[];
  elements?: Array<{
    tool: string;
    number: number;
    name: string;
    symbol: string;
  }>;
  params: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
  version: number;
  successes: number;
  failures: number;
  history?: RegistryHistory[];
}

export interface RegistrySummary {
  id: string;
  label: string;
  path: string;
  exists: boolean;
  counts: { 1: number; 2: number; 3: number; total: number };
}

export interface SkillSummary {
  id: string;
  description: string;
  whenToUse: string;
  kind: 'llm' | 'script';
  language?: string;
  successes: number;
  failures: number;
  updatedAt: string;
  body?: string;
  shareability?: {
    verdict: 'blocked' | 'review-required' | 'not-shareable';
    blockers: Array<{ code: string; detail: string }>;
    warnings: Array<{ code: string; detail: string }>;
    humanMustCheck?: string;
  };
}

export interface SkillNamespace {
  /** Stored namespace key (an atom id) — what /api/skills/:l1Name expects. */
  l1Name: string;
  /** Display label for that key — what the molecule is called. */
  l1Label: string;
  count: number;
}

export interface BurninRow {
  ts: string;
  taskId: string;
  family: string;
  outcome: string;
  costUsd: number | null;
  durationS: number | null;
  llmCalls: number | null;
  opusCalls: number;
  sonnetCalls: number;
  haikuCalls: number;
  otherCalls: number;
  deterministicPhases: number;
  escalations: number;
  learnedSkills: number;
  learnedEventSkills: number;
  promotions: number;
  refusals: number;
  compileErrors: number;
  demotions: number;
  dispatchFallbacks: number;
  trace: string;
  provider: string;
}

/** How to phrase a goal, and the shell command that starts a run (`/api/goal-guidance`). */
export interface GoalGuidance {
  npmScript: string;
  help: string;
  examples: string[];
}

/**
 * Projects view projections. Server-owned slice of the contracts in
 * `src/contracts/projects.ts`: host paths never cross this boundary.
 */
export interface VizProject {
  /** Present when a platform admin reads projects across organisations. */
  orgId?: string;
  projectId: string;
  name: string;
  slug: string;
  status: 'active' | 'archived';
  family: string;
  repositoryTarget: import('../../contracts/projects.js').RepositoryTarget;
  repositoryStatus: 'pending' | 'creating' | 'ready' | 'failed';
  repositoryFullName: string | null;
  repositoryUrl: string | null;
  repositoryError: string | null;
  costUsd?: number | null;
  runCount?: number;
  lastRunAt?: string | null;
  /** A persisted project run is executing. Absent on an older server. */
  hasRunningRun?: boolean;
  /** Every running run is finished work whose results wait on a computer (server host facts). */
  runningRunsAwaitResults?: boolean;
  /**
   * Kept on, or off, the public showcase. Absent on an older server, and for a
   * project of an organisation no platform admin founded and still owns, which
   * cannot be on it.
   */
  showcase?: 'listed' | 'hidden';
  /** A showcase visitor sees one of its runs now. Absent whenever `showcase` is. */
  showcaseShown?: boolean;
  followUpstream?: boolean;
  deploymentDestination?: import('../../contracts/projectDeployment.js').DeploymentDestination;
  /** The label under the hosting namespace, once assigned. Absent on an older server. */
  hostingSubdomain?: string | null;
  /** Where the project's application is online now; null or absent when it is not. */
  hostedUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * What the browser learns about a run's preview — the server's
 * `previewSummarySchema`, restated here as a wire shape like every other type
 * in this file. It carries no host path, container id, image digest, runtime
 * or token: the server's projection is an ALLOWLIST for exactly that reason,
 * and mirroring more here would invite a future field to cross by accident.
 */
export type VizPreviewSummary = import('../../contracts/preview.js').PreviewSummary;

/** What an open returns: the summary, and a claim URL only when one is ready. */
export interface VizPreviewOpen {
  summary: VizPreviewSummary;
  /** Carries a one-time claim in its fragment. Never store or log it. */
  url?: string;
  retryAfterSeconds?: number;
}

export interface VizProjectRun {
  awaitingClientAcceptance?: boolean;
  clientAcceptance?: import('../../contracts/projects.js').DeliveryAcceptance | null;
  resumeOf?: string;
  checkpoint?: import('../../contracts/runCheckpoint.js').ProjectCheckpointStatus;
  /** A Compute run whose work ended while its files wait on the requester's computer (server host facts). */
  resultsWaiting?: import('../../contracts/computeDevice.js').ComputeResultsWaiting | null;
  /** A queued Compute run kept waiting by its own computer, and why (server host facts). */
  computeWaiting?: import('../../contracts/computeQueuedWait.js').ComputeQueuedWait | null;
  orgId?: string;
  githubAccess?: import('../../contracts/projects.js').GitHubAccessRequired;
  requestedByPrincipalId?: string;
  /** Who launched it, by display name; on the project's run list only. */
  requestedByName?: string | null;
  /** Spend by L1/L2/L3 pin and Jev; on the project's run list only, null without a readable trace. */
  costBreakdown?: import('../../contracts/runCostBreakdown.js').RunCostBreakdown | null;
  artifactManifest?: ArtifactManifest | null;
  bytesExpiredAt?: string | null;
  projectRunId: string;
  projectId: string;
  goal: string;
  /** The run's short title once it ended and was named; the goal stays the record. */
  title?: string;
  status: 'queued' | 'running' | 'delivered' | 'partial' | 'failed' | 'cancelled';
  /** Set on a comparison rerun: the run it re-ran. It never continues the project. */
  rerunOf?: string;
  traceId: string | null;
  costUsd: number | null;
  /** The per-tier selectors the run was resolved to; null before it started. */
  models?: Record<'l1' | 'l2' | 'l3', { selection: string; provider: string; payer: string; source: string }> | null;
  tokens?: number | null;
  llmCalls?: number | null;
  jevCalls?: number | null;
  jevCallsLowerBound?: boolean;
  durationS: number | null;
  error: string | null;
  createdAt: string;
  endedAt: string | null;
  publication: {
    status: 'pending' | 'publishing' | 'published' | 'failed';
    repositoryUrl: string | null;
    commitSha: string | null;
    pullRequestUrl?: string | null;
  } | null;
}

export interface VizGitHubInstallation {
  installationId: string;
  accountLogin: string;
  targetType: 'User' | 'Organization';
  status: 'active' | 'suspended' | 'deleted';
  repositorySelection: 'all' | 'selected';
}

/** Admin plane (platform admin only): one organisation with its members. */
export interface VizAdminOrganisation {
  orgId: string;
  name: string;
  createdAt: string;
  members: VizOrganisationMember[];
}

export interface VizOrganisationMember {
  principalId: string;
  displayName: string;
  role: string;
  joinedAt?: string;
  platformAdmin?: boolean;
  /**
   * May spend the host's own login session in THIS organisation without
   * holding the operator flag. Absent on an older server.
   */
  subscriptionDelegate?: boolean;
  /** Same-origin avatar URL, versioned by content hash; null when there is none. */
  avatarUrl?: string | null;
}

/**
 * The VIEWER'S OWN organisation (`GET /api/org`) — org-scoped, unlike the
 * admin inventory above. No emails by design: provider emails are display
 * attributes and GitHub's is not a verified-email assertion.
 */
export interface VizOrganisation {
  runCapacity?: import('../../contracts/projects.js').OrgRunCapacity | null;
  /**
   * The plan this organisation is on and the limits it experiences, decided
   * server-side from the instance's enforced settings. Absent on an older
   * server; the plan screen then shows the catalogue without numbers.
   */
  plan?: import('../../contracts/accountPlan.js').AccountPlan | null;
  id: string;
  name: string;
  createdAt: string;
  viewerRole: string;
  members: VizOrganisationMember[];
  projectCount: number;
  /** Null unless the viewer is an owner or admin — only they can mint them. */
  pendingInvitations: number | null;
  /**
   * The host-subscription delegation control, decided server-side: whether
   * this organisation is the one the deployment declares for its own login
   * session, and whether the viewer may hand that spend out. Absent on an
   * older server, which is the same as "not available".
   */
  subscriptionDelegation?: { available: boolean; mayManage: boolean };
}

/** Picker capabilities only; detailed connection state comes from its own endpoint. */
export interface VizPersonalSubscriptionCapabilities {
  claude: boolean;
  codex: boolean;
}

/** Per-tier model pins plus the labels the account page needs to show. */
export interface VizAccountModels {
  personalCodexModels?: CodexModelInventory;
  pins: { l1: string | null; l2: string | null; l3: string | null };
  /** The host's own selector per tier, or null where the host pinned none. */
  defaults: { l1: string | null; l2: string | null; l3: string | null };
  catalog: VizLlmCatalogEntry[];
  /**
   * Legacy singular offer for the operator's Claude login. ABSENT MEANS NOT
   * OFFERED — the inverse of `ollamaAvailable`'s tolerant default, and
   * deliberately so: an unknown endpoint is a dormant choice, an unknown
   * PAYER is somebody's money. `reason` present means offered-but-unusable,
   * so the picker can say why instead of hiding the family and leaving an
   * armed pin invisible in the select that must be used to clear it.
   */
  hostSubscription?: {
    family: VizLlmCatalogEntry;
    reason?: 'undeclared' | 'other-organisation';
  };
  /** All Claude/ChatGPT machine-bound subscriptions offered to this requester. */
  hostSubscriptions?: Array<{
    family: VizLlmCatalogEntry;
    reason?: 'undeclared' | 'other-organisation';
  }>;
  /**
   * Personal provider logins currently usable by this account. Detailed
   * connection/device-code state lives on `/api/account/subscriptions`; this
   * compact capability only decides whether a personal family may be picked.
   * Optional so an older server remains a safe "not connected".
   */
  personalSubscriptions?: VizPersonalSubscriptionCapabilities;
  /**
   * Whether the deployment declared an Ollama endpoint (OLLAMA_BASE_URL).
   * Ollama runs on the OPERATOR's infrastructure — orgs pick its models,
   * never its destination — so absent declaration the picker greys the
   * family. Optional so an older server payload reads as "unknown", which
   * renders as available rather than falsely refusing.
   */
  ollamaAvailable?: boolean;
}

/** The secret-free self-care projection from `/api/account/subscriptions`. */
export type VizAccountSubscriptions = AccountSubscriptionsResponse;

/** One provider family the server offers for tier/model selection. */
export interface VizLlmCatalogEntry {
  id: string;
  label: string;
  /** What the picker prepends to a model id to form the stored selector, e.g. `api:anthropic`. */
  selectorPrefix: string;
  /** Null when self-hosted; otherwise the env var whose absence degrades the provider. */
  credentialEnvVar: string | null;
  /** True when the model list reflects an inventory we cannot enumerate statically. */
  suggestive: boolean;
  models: Array<{ id: string; label: string; tiers?: Array<1 | 2 | 3> }>;
}

/** One configured org provider key: presence and timestamp, never material. */
export interface VizOrgProviderKeyStatus {
  provider: string;
  configuredAt: string;
}

/** The organisation-level tier defaults and BYO-key state. */
/** One of the viewer's own MCP bearer tokens, secret-free. */
export interface VizApiToken {
  tokenId: string;
  orgId: string;
  orgName: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface VizApiTokens {
  /** Older gated servers omit this field. Local operators need no token. */
  mode?: 'bearer' | 'operator';
  tokens: VizApiToken[];
  /** The MCP address to register, on this deployment's public origin. */
  mcpUrl: string;
}

export interface VizOrgModels {
  models: { l1: string | null; l2: string | null; l3: string | null };
  keys: VizOrgProviderKeyStatus[];
  /** False when the deployment lacks ATOMA_SECRET_ENCRYPTION_KEY: key management is refused server-side. */
  encryptionReady: boolean;
  catalog: VizLlmCatalogEntry[];
  operatorDefaults: { l1: string | null; l2: string | null; l3: string | null };
  /** See VizAccountModels.ollamaAvailable. */
  ollamaAvailable?: boolean;
}

/**
 * ONE PLATFORM RUN LIMIT, as the admin surface receives it.
 *
 * `key`, `unit` and `kind` are plain strings for the same reason
 * `VizPlatformEvent` keeps its unions off the wire: a viewer may be running
 * an older bundle than the server, and a settings form that hid every row it
 * could not type would hide exactly the limit that was just added. The form
 * renders an unknown unit as a bare number and an unknown kind without a
 * chip, and the bounds the server sent still constrain the input.
 *
 * The server is the authority on bounds. The form mirrors them onto the
 * `<input>` so a typo is caught before the round trip, never so the client
 * decides what is allowed.
 */
export interface VizPlatformSettingSpec {
  key: string;
  unit: string;
  kind: string;
  min: number;
  max: number;
  fallback: number;
  zeroMeansUnlimited: boolean;
  /** The env var a launcher uses for this entry, or null. */
  env: string | null;
  /** Where the number is read in the source, for an operator tracing a change. */
  readAt: string;
  /** Operator-facing English from the contract, rendered as sent. */
  summary: string;
}

/** One limit a platform admin has actually stated. */
export interface VizPlatformSettingRow {
  key: string;
  value: number;
  updatedAt: string;
  /** Principal id, or null for a row written by the operator CLI. */
  updatedBy: string | null;
}

/** The platform run limits: the catalog, what is stated, and what is in force. */
export interface VizPlatformSettings {
  catalog: VizPlatformSettingSpec[];
  rows: VizPlatformSettingRow[];
  /** Effective value per key — what the run path will use. */
  limits: Record<string, number>;
  /** The value currently exported for each entry that names an env var. */
  env: Record<string, string | null>;
}

/**
 * One row of the platform audit journal.
 *
 * `kind` and `severity` are DELIBERATELY plain strings, not the server's
 * unions: a viewer may be running an older bundle than the server, and the
 * journal must render an unfamiliar label rather than hide the rows around
 * it. Same tolerance the server reader applies.
 */
export interface VizPlatformEvent {
  seq: number;
  at: string;
  kind: string;
  severity: string;
  actorType: string;
  actorId: string | null;
  orgId: string | null;
  projectId: string | null;
  runId: string | null;
  summary: string;
  detail?: Record<string, unknown>;
}

export interface VizPlatformEventPage {
  events: VizPlatformEvent[];
  /** Exclusive `seq` cursor for the next (older) page, or null at the end. */
  nextBefore: number | null;
}

/**
 * One row of the viewer's notification tray: a journal event the push routing
 * table addresses to them, with its copy already rendered server-side in the
 * language the request asked for. `kind` and `severity` stay plain strings for
 * the same newer-server tolerance as the journal rows above.
 */
export interface VizNotification {
  seq: number;
  at: string;
  kind: string;
  severity: string;
  title: string;
  body: string;
  /**
   * The event's own scope ids, so a row can LINK to its subject when the app
   * has a surface for it. `traceId` is resolved server-side from the project
   * run the event names (`runId` is a project-run id, which the Runs view
   * cannot address); all four are null when the event carried no such scope.
   */
  orgId: string | null;
  projectId: string | null;
  runId: string | null;
  traceId: string | null;
}

export interface VizNotificationPage {
  notifications: VizNotification[];
  /** Exclusive `seq` cursor for the next (older) page, or null at the end. */
  nextBefore: number | null;
}

/**
 * One watch's own account of itself. Facts about a TIMER IN A PROCESS — which
 * is the only reason they may be reported: the viz server hosts the tick, so
 * it knows its own. Never an aggregate over every watch that might exist.
 */
export interface VizSentinelWatchHealth {
  armed: boolean;
  /** `armed` | `disabled` | `lease-held` | `lease-lost` | `failing` | … */
  reason: string;
  source: string;
  intervalMs: number;
  startedAt: string;
  armedSince: string | null;
  lastTickAt: string | null;
  lastTickMs: number | null;
  ticks: number;
  runsScreenedLastTick: number;
  skippedLastTick: number;
  emittedSinceBoot: number;
  consecutiveFailures: number;
  lastError: string | null;
  /** The watch holding this store when this server is not it. */
  incumbent: {
    source: string;
    ownerPid: number;
    label: string | null;
    intervalMs: number;
    startedAt: string;
    heartbeatAt: string;
  } | null;
}

/**
 * WHAT THE SENTINEL SEES. This server's own watch, the rule table, the runs it
 * would screen right now across both corpora, the candidates it had to skip,
 * and the findings in the journal.
 *
 * `watch` is scoped to THIS PROCESS and says so on screen. It became reportable
 * when the server started hosting the tick; before that the honest answer was
 * silence, because a watch in another process is not something a server can
 * see — and that is still true of any watch but its own.
 */
export interface VizSentinelSnapshot {
  watch: VizSentinelWatchHealth | null;
  rules: { id: string; kind: string }[];
  live: {
    runId: string;
    corpus: 'operator' | 'project';
    orgId: string | null;
    projectId: string | null;
    label: string | null;
  }[];
  skipped: { runId: string | null; reason: string }[];
  findings: VizPlatformEvent[];
}

/** The product ledger's tail — a separate journal, never merged with the above. */
export interface VizLedgerEvent {
  at: string;
  kind: string;
  /** The raw label: `Water` for a type, `<atom-id>/<skill-id>` for a skill. */
  entity: string;
  /** The stable key, when the row carries one. */
  entityId?: string;
  detail?: Record<string, unknown>;
  /** Where the event arose and who caused it; absent for a platform event. */
  scope?: {
    orgId?: string;
    projectId?: string;
    runId?: string;
    actorType?: string;
    actorId?: string;
  };
  /**
   * The owning molecule's display name, resolved by the server from a skill
   * entity's atom-id namespace. Absent when the namespace is already a name
   * or no registry knows it.
   */
  owner?: string;
}

/** Admin plane: a freshly minted one-use invitation. Shown once, never stored. */
/**
 * An announcement's approved text, one entry per supported language. Keyed by
 * a plain string rather than the Locale union so a client built against an
 * older language list still renders a payload from a newer server.
 */
export type VizAnnouncementTexts = Record<string, { title: string; body: string }>;

export interface VizAdminInvitation {
  token: string;
  url: string;
  orgId: string;
  orgName: string;
  role: string;
  expiresAt: string;
}
