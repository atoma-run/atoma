import { validateComputeNext } from '../supervisor/computeValidation.js';
import { listAssays, showAssay } from '../supervisor/assayReaders.js';
import { chmodSync, unlinkSync, lstatSync } from 'node:fs';
import { recordComputeExecutor, computeResumeSocket } from '../projects/computeExecutor.js';
import { ExecutorComputePreview } from '../preview/executorCompute.js';
import { executorSocket, executorSelected } from '../projects/executorTransport.js';
import { callExecutor } from '../projects/executorTransport.js';
import { executorForOwner, executorSnapshot } from '../projects/executorDiscovery.js';
import { quiesceStoreMutexes, storeMutexesIdle } from '../platform/storeMutex.js';
import { startExecutorHost } from '../projects/executorHost.js';
import { ComputePreviewController, type RemotePreviewRuntime } from '../preview/computeController.js';
import { COMPUTE_RUN_RESOURCES } from '../contracts/computeProject.js';
import { ComputeDispatcher, ComputeDispatchStore } from '../projects/computeDispatch.js';
import { HostingClient } from '../launcher/hostingClient.js';
import { HOSTING_HEALTH, HostingService, probeHostedApplication } from '../projects/hostingService.js';
import { HostingStore } from '../projects/hostingStore.js';
import { hostingConfig } from '../projects/hostingConfig.js';
import { createHostingGateway } from '../projects/hostingGateway.js';
import { retryingStart } from './retryingStart.js';
import { SocketLauncher } from '../launcher/client.js';
import { sendTraceResponse } from './traceResponse.js';
import { traceDocumentChunks } from '../contracts/traceFields.js';
import { Conversations } from '../projects/conversations.js';
import { AssistantGrants } from '../auth/assistantGrants.js';
import { AssistantService } from './assistant.js';
import { ConnectedAssistantModels } from './assistantModels.js';
import { AssistantStore } from './assistantStore.js';
import { connectAssistantMcp } from './assistantMcp.js';
import { assistantHttp } from './assistantHttp.js';
import { HOSTING_ROUTE, hostingHttp } from './hostingHttp.js';
import { observeRepositoryPush } from '../projects/repositoryPush.js';
import { assertPersonalCodexModels, UNAVAILABLE_CODEX_MODELS } from '../contracts/codexModels.js';
import { openDb, unfoldedRegistryPredicate } from '../registry/db.js';
import { updateOrgModels } from '../auth/orgModels.js';
import { createServer, request as httpRequest } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, relative, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestWaitsForDeployment, deploymentPaused } from './deployment.js';
import Database from 'better-sqlite3';
import { SkillRegistry } from '../skills/registry.js';
import { decodeRunCursor, pageRunIndex, readBoundedRunFile, sortRunIndex, summarizeTraceFile } from './runIndex.js';
import type { VizRunIndexEntry, VizRunIndexPage } from './trace.js';
import { skillsDirPath, storeDbPath } from '../core/stores.js';
import { openLedgerHandle, readLedgerTail, type LedgerEvent } from '../core/ledger.js';
import { GOAL_GUIDANCE } from '../run/guidance.js';
import { assessShareability, type ShareAssessment } from '../skills/shareability.js';
import { taxonomyForTier, type AgentRank } from '../core/taxonomy.js';
import { describeJevAdmission } from '../core/jev.js';
import { elementForTool } from '../contracts/toolTaxonomy.js';
import { authPublicOrigin, openAuthGate, vizAuthEnabled } from '../auth/gate.js';
import { AUTH_COPY } from '../auth/copy.js';
import { snapshotProviderRegistry, type ProviderConfig } from '../auth/providers.js';
import { fetchAvatarImage } from '../auth/avatar.js';
import {
  HOST_SUBSCRIPTION_FAMILIES,
  HOST_SUBSCRIPTION_FAMILY,
  LLM_PROVIDER_CATALOG,
} from '../core/providerCatalog.js';
import {
  assertServedHostChatGptModels,
  hostSubscriptionSummary,
  isHostSubscriptionSelection,
  isPrincipalSubscriptionSelection,
  ledgerTouchesPrincipalSubscription,
  ledgerTouchesSubscription,
  principalSubscriptionSummary,
  runPayerDetail,
  selectionsMixSubscriptionOwners,
} from '../contracts/runPayers.js';
import { tryParseModelSelector } from '../contracts/modelSelector.js';
import { operatorTierDefaults } from '../contracts/tierModels.js';
import { armStarterChatGptPins, armStarterClaudePins } from '../auth/accountModels.js';
import {
  ORG_ROLES,
  sha256Hex,
  PROVIDER_KEY_PROVIDERS,
  TooManyPendingOauthStatesError,
  type AuthStore,
  type OrgRole,
  type ProviderKeyProvider,
  type Viewer,
} from '../auth/store.js';
import { resolveSecretEncryption, SECRET_ENCRYPTION_ENV } from '../auth/secretEncryption.js';
import {
  declaredHostSubscriptionOrg,
  mayManageSubscriptionDelegations,
  setSubscriptionDelegate,
  SubscriptionDelegationError,
} from '../auth/subscriptionDelegates.js';
import {
  AccountSubscriptionService,
  ACCOUNT_PROFILES_ROOT_ENV,
  ClaudeSubscriptionTokenError,
  ClaudeSubscriptionUnavailableError,
  CodexSubscriptionCapacityError,
  CodexSubscriptionConflictError,
  CodexSubscriptionUnavailableError,
} from '../auth/subscriptionProfiles.js';
import {
  buildAuthorizeUrl,
  exchangeCode,
  fetchProviderIdentity,
  newPkcePair,
  newState,
} from '../auth/oidc.js';
import {
  BoundedFixedWindowRateLimiter,
  loginClientAddress,
  snapshotTrustedProxies,
  type TrustedProxySnapshot,
} from '../auth/rate-limit.js';
import {
  authCookieName,
  OAUTH_TX_COOKIE,
  OAUTH_TX_TTL_MS,
  issueSession,
  logoutSessionCandidatesFromCookieHeader,
  sessionTokenFromCookieHeader,
  retireSessionCookie,
  serializeCookie,
  parseCookieHeader,
  SESSION_TTL_MS,
} from '../auth/sessions.js';
import {
  isAuthorizationCode,
  isInvitationToken,
  isOauthState,
} from '../auth/values.js';
import { snapshotGitHubAppConfig, type GitHubAppConfig } from '../github/config.js';
import { GitHubAppClient } from '../github/client.js';
import {
  completeGitHubSetup,
  completeGitHubUserCallback,
  GITHUB_COPY,
  handleGitHubWebhook,
  prepareGitHubConnect,
  startGitHubUserAuthorize,
  type GitHubHttpResult,
} from '../github/http.js';
import { GitHubStore, isGitHubConnectState } from '../github/store.js';
import { persistGitHubUserTokens, resolveGitHubUserAccessToken } from '../github/tokens.js';
import { ProjectStore } from '../projects/store.js';
import { ConnectorHttpError, ConnectorService } from '../connectors/service.js';
import { ConnectorStore } from '../connectors/store.js';
import { connectorFetch } from '../connectors/guardedFetch.js';
import type { ConnectorCreateInput, ConnectorUpdateInput, ProjectConnectorsInput } from '../contracts/mcpConnectors.js';
import {
  DEFAULT_PROJECTS_ROOT,
  ProjectRunCoordinator,
  resultsWaitingEventInput,
  startSelfExecutorControlPoll,
} from '../projects/coordinator.js';
import { hostRunEnglishWriter } from '../projects/runEnglish.js';
import { hostRunTitler } from '../projects/runTitle.js';
import { hostHostingSubdomainNamer } from '../projects/hostingSubdomain.js';
import { createShowcaseSource, keepShowcaseWritten, servesShowcaseHome, showcaseEnabled, type ShowcaseSource } from './showcase.js';
import {
  renderShowcaseEntry,
  renderShowcaseIndex,
  renderShowcaseNotFound,
  SHOWCASE_SECURITY_HEADERS,
  type ShowcaseAssets,
} from './showcasePage.js';
import { GitHubPublisher } from '../projects/publisher.js';
import { ProjectHttpError, ProjectService, roleAtLeast } from '../projects/service.js';
import { PreviewStore } from '../preview/store.js';
import { PreviewPolicyError } from '../preview/policy.js';
import { recordDeliveredPreview } from '../preview/service.js';
import { previewConfigPresent, previewEgressOpen, previewEnabled, snapshotPreviewConfig } from '../preview/config.js';
import { PreviewClaimRegistry } from '../preview/claims.js';
import {
  PreviewRouteTable,
  startPreviewGateway,
  type RunningPreviewGateway,
} from '../preview/gatewayServer.js';
import { PreviewManager } from '../preview/manager.js';
import { PreviewHttpService } from '../preview/httpService.js';
import { previewOpenOptionsSchema } from '../contracts/preview.js';
import { connectContainerLauncher } from '../launcher/connect.js';
import { DEFAULT_WORKER_IMAGE } from '../tools/containerExecutor.js';
import { PushStore } from './push/store.js';
import { PushNotifier } from './push/notifier.js';
import {
  NotificationRouter,
  cachedAudienceDirectory,
  type AudienceDirectory,
} from './push/router.js';
import { asPushLocale } from './push/routes.js';
import { clampTrayLimit, notificationTray } from './push/tray.js';
import { draftAnnouncementTranslations } from './push/translate.js';
import { organisationsForSegment } from './push/segments.js';
import {
  announcementDetailFits,
  announcementDraftSchema,
  announcementRequestSchema,
  type AnnouncementDetail,
} from '../contracts/announcements.js';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, isLocale } from '../contracts/locales.js';
import {
  PLATFORM_EVENT_DETAIL_MAX_CHARS,
  PLATFORM_EVENT_SUMMARY_MAX_CHARS,
} from '../contracts/platformEvents.js';
import {
  ceilingConflicts,
  PLATFORM_SETTING_KEYS,
  PLATFORM_SETTING_SPECS,
  platformSettingsUpdateSchema,
  resolvePlatformLimits,
  type PlatformLimits,
  type PlatformSettingSpec,
} from '../contracts/platformSettings.js';
import { accountPlan, planShowsAttribution } from '../contracts/accountPlan.js';
import {
  PlatformSettingsStore,
  type PlatformSettingRow,
} from '../platform/settings.js';
import { buildTierClients } from '../run/providers.js';
import { RoutingLlmClient } from '../core/llmRouting.js';
import type { LlmClient } from '../core/types.js';
import { eventsRetentionDays, PlatformEventLog } from '../platform/events.js';
import { readWitReport } from './witReport.js';
import { PlatformTrafficStore, observePlatformRequest } from '../platform/traffic.js';
import { platformStatsDaysSchema, platformStatsSince, type PlatformStats } from '../contracts/platformStats.js';
import { RUN_RETENTION_DAYS } from '../projects/retention.js';
import { HostPressureWatch } from '../platform/hostPressure.js';
import { readHostMemory } from '../core/hostMemory.js';
import { eventLabel } from '../contracts/platformEvents.js';
import { sentinelRuleTable } from '../sentinel/rules.js';
import { supervisorDirPath } from '../supervisor/paths.js';
import {
  operatorRunSource,
  projectRunSource,
  type SentinelDiscovery,
  type SentinelRunSource,
} from '../sentinel/sources.js';
import {
  operatorTrajectoryReferenceSource,
  projectTrajectoryReferenceSource,
  type TrajectoryReferenceSource,
} from '../sentinel/reference.js';
import { SentinelWatch, SENTINEL_DEFAULT_INTERVAL_MS } from '../sentinel/watch.js';
import {
  sentinelCostAlertFromEnv,
  sentinelIntervalFromEnv,
  sentinelTrajectoryMinScoreFromEnv,
  startResidentSentinel,
  sleepInhibitorHint,
  unarmedSentinelHealth,
  vizSentinelEnabled,
  type ResidentSentinel,
  type SentinelHealth,
} from '../sentinel/resident.js';
import { peekSentinelWatch } from '../sentinel/lease.js';
import { analyseTarget, pendingTargets, resolveTarget, type AnalystOptions } from '../supervisor/analyst.js';
import { anyRunActive } from '../supervisor/activity.js';
import { ASSAY_DEFAULT_TIMEOUT_MS, ASSAY_MAX_CASES, assayNext, type AssayerOptions } from '../supervisor/assayer.js';
import { executorAssayerHealth, startResidentAssayer, vizAssayerEnabled, type ResidentAssayer } from '../supervisor/residentAssayer.js';
import { readTierSelectors } from '../contracts/modelSelector.js';
import { dispatchConfigFromEnv } from '../supervisor/dispatch.js';
import {
  analystBudgetFromEnv,
  analystQuietMsFromEnv,
  startResidentAnalyst,
  vizAnalystEnabled,
  type ResidentAnalyst,
} from '../supervisor/resident.js';
import { analystProvider } from '../supervisor/session.js';
import { ComputeHttp } from './computeHttp.js';
import { ComputeDeviceStore } from '../projects/computeDevices.js';
import { computeConfiguration } from '../projects/computeConfiguration.js';
import { attachComputeGateway } from '../projects/computeGateway.js';
import { McpOAuth } from '../auth/mcpOAuth.js';
import { McpHttpHost, mcpMaxRequestMsFromEnv } from '../mcp/http.js';
import type { McpCaller } from '../mcp/identity.js';
import { mcpHostWiring } from '../mcp/server.js';
import { repoRoot, signalActiveRunOnExit } from '../mcp/run.js';
import type { McpToolDeps } from '../mcp/tools.js';
import { runPageInputSchema } from '../contracts/clientExperience.js';
import { retrievalCampaignHost } from '../cli/retrievalCampaignHost.js';
import { BenchmarkRuns } from './benchmarkRuns.js';
import { injectAppShellSeo, OPENAI_APPS_CHALLENGE_PATH, openAiAppsChallenge, robotsTxt, sitemapXml } from './seo.js';
import { isLegalPath, LEGAL_PATHS, LEGAL_SECURITY_HEADERS, renderLegalPage, servesLegalPages, type LegalFacts } from './legalPages.js';
// The MCP run lease, read for CONTEXT only (which pid holds the run slot) and
// never as a detector. `src/sentinel/watch.ts` already reaches for it, so this
// adds a name, not a dependency.
import { mcpRunLockPath, peekDeploymentPending, peekRunLeases } from '../mcp/runLock.js';

/**
 * Tiny read-only HTTP server that exposes runs/*.json produced by
 * `TraceRecorder` plus the Vite-built static client bundled under
 * `dist/viz/client`. The server remains framework-free and read-only:
 * `node:http` serves APIs plus hashed assets, while Vite is build/dev only.
 *
 * Also exposes a read-only view of any agent registry (SQLite DB) so the UI
 * can render a "Registry" screen independent of any particular run.
 *
 * Usage:  npm run viz -- --dir ./runs --port 4111 [--db ./atoma.db ...]
 */

interface Cli {
  dir: string;
  port: number;
  host: string;
  /** One or more DB paths to expose under /api/registry. */
  dbs: string[];
  /** Optional skills root dir (overrides ATOMA_SKILLS_DIR). */
  skillsDir?: string;
  /** Refuse to host the mechanical watch, whatever the environment says. */
  noSentinel: boolean;
  sentinelIntervalMs?: number;
  costAlertUsd?: number;
}

function parseArgs(argv: string[]): Cli {
  const out: Cli = {
    // `ATOMA_RUNS_DIR` is where the RUNNER writes, and `viz-dev.mjs` forwards
    // no `--dir`, so a hardcoded './runs' meant an operator who moved their
    // corpus had a permanently empty Runs tab and, now, a watch confidently
    // screening a directory nothing writes to.
    dir: process.env['ATOMA_RUNS_DIR'] ?? './runs',
    port: 4111,
    host: '127.0.0.1',
    dbs: [],
    noSentinel: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    const takeValue = (): string => {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`${flag} requires a non-empty value`);
      }
      i += 1;
      return value;
    };
    if (flag === '--dir') out.dir = takeValue();
    else if (flag === '--port') {
      const rawPort = takeValue();
      if (!/^\d+$/.test(rawPort)) throw new Error('--port must be an integer from 0 to 65535');
      const port = Number(rawPort);
      if (!Number.isSafeInteger(port) || port > 65_535) {
        throw new Error('--port must be an integer from 0 to 65535');
      }
      out.port = port;
    } else if (flag === '--host') out.host = takeValue();
    else if (flag === '--db') out.dbs.push(takeValue());
    else if (flag === '--skills-dir') out.skillsDir = takeValue();
    else if (flag === '--no-sentinel') out.noSentinel = true;
    else if (flag === '--sentinel-interval') {
      const raw = takeValue();
      if (!/^\d+$/.test(raw) || Number(raw) < 1_000) {
        throw new Error('--sentinel-interval must be at least 1000 (ms)');
      }
      out.sentinelIntervalMs = Number(raw);
    } else if (flag === '--cost-alert') {
      const raw = takeValue();
      const value = Number(raw);
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error('--cost-alert must be a positive number of USD');
      }
      out.costAlertUsd = value;
    } else throw new Error(`unknown viz argument: ${flag}`);
  }
  return out;
}

const cli = parseArgs(process.argv.slice(2));
const EXECUTOR_MODE = process.env['ATOMA_RUN_EXECUTOR'] === '1';
const EXECUTOR_SOCKET = executorSocket();
const EXECUTOR_OWN_SOCKET = process.env['ATOMA_EXECUTOR_OWN_SOCKET'];
if (EXECUTOR_MODE && (!EXECUTOR_SOCKET || !EXECUTOR_OWN_SOCKET)) throw new Error('Executor mode requires active and own sockets');
const RUNS_DIR = resolve(cli.dir);
const PROJECTS_ROOT = resolve(process.env['ATOMA_PROJECTS_ROOT'] ?? DEFAULT_PROJECTS_ROOT);
const BURNIN_CSV = resolve(process.env['ATOMA_BURNIN_CSV'] ?? './burnin/results.csv');

/**
 * Parse burnin/results.csv (written by `npm run burnin`) into typed rows.
 * The CSV is machine-written with simple cells (no quoting needed — task
 * goals are not in it), so a plain split is correct. Missing file → empty
 * list: the UI shows a "run a batch" hint instead of an error.
 */
function loadBurnin(): {
  rows: {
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
  }[];
  csvPath: string;
} {
  if (!existsSync(BURNIN_CSV)) return { rows: [], csvPath: BURNIN_CSV };
  const lines = readFileSync(BURNIN_CSV, 'utf8').split('\n').filter((l) => l.trim().length > 0);
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(',');
    if (c.length < 14) continue;
    const num = (s: string | undefined): number | null => {
      const n = Number(s);
      return s !== undefined && s !== '' && Number.isFinite(n) ? n : null;
    };
    const llmCalls = num(c[6]);
    const opusCalls = num(c[7]) ?? 0;
    const sonnetCalls = num(c[8]) ?? 0;
    const haikuCalls = num(c[9]) ?? 0;
    const otherCalls = num(c[19]) ?? 0;
    const explicitProvider = c[18]?.trim();
    const provider = explicitProvider || 'unknown';
    rows.push({
      ts: c[0]!,
      taskId: c[1]!,
      family: c[2]!,
      outcome: c[3]!,
      costUsd: num(c[4]),
      durationS: num(c[5]),
      llmCalls,
      opusCalls,
      sonnetCalls,
      haikuCalls,
      otherCalls,
      deterministicPhases: num(c[10]) ?? 0,
      escalations: num(c[11]) ?? 0,
      learnedSkills: num(c[12]) ?? 0,
      learnedEventSkills: num(c[20]) ?? 0,
      // Lifecycle columns appended later — older rows simply lack them.
      promotions: num(c[13]) ?? 0,
      refusals: num(c[14]) ?? 0,
      compileErrors: num(c[21]) ?? 0,
      demotions: num(c[15]) ?? 0,
      dispatchFallbacks: num(c[16]) ?? 0,
      trace: (c.length > 17 ? c[17] : c[13]) ?? '',
      provider,
    });
  }
  return { rows, csvPath: BURNIN_CSV };
}
const SKILLS_DIR = resolve(skillsDirPath(cli.skillsDir));

/**
 * Resolve the list of DB paths we'll serve: the explicit `--db` flags if any
 * (the flag repeats, so an archived store can be inspected alongside a live
 * one), otherwise the one store `storeDbPath()` resolves.
 *
 * IT USED TO GUESS TWO. The candidate list carried `./atoma.db` and
 * `./atoma-build.db` plus an `ATOMA_BUILD_DB_PATH` env branch, so the UI
 * rendered a store picker over one populated DB and one that had held zero
 * rows since `research-brief.ts` was deleted — presenting an artefact of a
 * dead split as a choice the operator had to understand. The list survives
 * because `--db` legitimately repeats; the guessing does not.
 *
 * Duplicates (same resolved path) are collapsed; a missing file is kept in the
 * list so the UI can still show it as empty rather than vanishing.
 */
function resolveDbs(): { id: string; label: string; path: string; exists: boolean }[] {
  const candidates: string[] = cli.dbs.length > 0 ? [...cli.dbs] : [storeDbPath()];
  const seen = new Set<string>();
  const out: { id: string; label: string; path: string; exists: boolean }[] = [];
  for (const c of candidates) {
    const abs = resolve(c);
    if (seen.has(abs)) continue;
    seen.add(abs);
    const label = basename(abs).replace(/\.db$/, '');
    out.push({ id: label, label, path: abs, exists: existsSync(abs) });
  }
  // Dedup by id: if two paths happen to share the basename, keep the first.
  const byId = new Map<string, typeof out[number]>();
  for (const d of out) if (!byId.has(d.id)) byId.set(d.id, d);
  return [...byId.values()];
}

const DBS = resolveDbs();
// The explicit --db flag is the primary store for default-path consumers too
// (operator receipts, credential mutexes and children), including executors.
process.env['ATOMA_DB_PATH'] = DBS[0]!.path;
// Skill bodies from `--skills-dir`, their trust from the primary store this
// server serves — the cached writable handle the admin ledger already uses,
// so the Skills tab and `/api/admin/ledger` read one file (W4).
const skillRegistry = new SkillRegistry(SKILLS_DIR, { db: openLedgerHandle(DBS[0]!.path) });

/**
 * FOLD BEFORE SERVING.
 *
 * `openDb` is what migrates a store still partitioned by the 2026-09-09 owner
 * key into the one platform registry (`docs/decisions/platform-trust-2026-09-15.md`).
 * This server never called it: every store access below is a READ-ONLY handle,
 * so on a deployed host — where the server is the only process that always
 * runs — the fold waited for the next run that never came, while the readers,
 * which no longer filter by owner, showed one row per owner.
 *
 * That shipped on 2026-09-15 and doubled every type in the production
 * Registry: 23 rows where the catalogue has 12. The fold belongs at startup,
 * before anything serves.
 *
 * Idempotent and cheap once folded. A store that cannot be folded is LOUD but
 * never fatal: the readers below fall back to the owner-filtered rows they
 * showed before the fold, so a failed migration degrades to the old view
 * instead of publishing duplicates.
 */
for (const entry of DBS) {
  if (!entry.exists) continue;
  try {
    openDb(entry.path).close();
  } catch (error) {
    console.error(
      `[viz] registry fold failed for ${entry.path} — serving owner-filtered rows: ${(error as Error).message}`
    );
  }
}

/**
 * THE AUTH GATE (SaaS A2). Opt-in via the HOST environment
 * (`ATOMA_VIZ_AUTH=1`), mirroring `ATOMA_REQUIRE_ISOLATION`: the developer
 * path without the flag is byte-for-byte unchanged, and a deployment that
 * wants the gate cannot get it silently disabled by a run's environment.
 * Fail-closed at startup: the flag with zero configured providers would
 * produce a server whose every /api/* answers 401 forever — refuse to boot
 * that instead, with a message naming the env vars to set.
 */
interface VizAuthRuntime {
  gate: NonNullable<ReturnType<typeof openAuthGate>>;
  providers: readonly ProviderConfig[];
  publicOrigin: URL;
  redirectUri: string;
  secureCookies: boolean;
  trustedProxies: TrustedProxySnapshot;
}

const AUTH_RUNTIME: VizAuthRuntime | null = (() => {
  if (!vizAuthEnabled()) return null;
  const registry = snapshotProviderRegistry(process.env);
  if (registry.diagnostics.length > 0) {
    throw new Error(
      `Invalid authentication provider configuration: ${registry.diagnostics.map((diagnostic) => diagnostic.message).join('; ')}`
    );
  }
  const providers = registry.providers;
  if (providers.length === 0) {
    throw new Error(
      'ATOMA_VIZ_AUTH is set but no complete login provider is configured. Set ATOMA_AUTH_<PROVIDER>_CLIENT_ID and CLIENT_SECRET (see .env.example).'
    );
  }
  const publicOrigin = authPublicOrigin(process.env);
  const trustedProxies = snapshotTrustedProxies(process.env);
  const gate = openAuthGate({ env: process.env, dbPath: DBS[0]!.path });
  if (!gate.store) throw new Error('authentication store did not open');
  gate.store.sweep();
  return {
    gate,
    providers,
    publicOrigin,
    redirectUri: new URL('/auth/callback', publicOrigin).href,
    secureCookies: publicOrigin.protocol === 'https:',
    trustedProxies,
  };
})();

const AUTH = AUTH_RUNTIME?.gate ?? null;

/**
 * Does what this organisation's runs produce carry the Atoma mark? Its plan
 * decides; a lookup that fails shows the mark, the default every
 * organisation starts from, rather than failing the page being served.
 */
function organisationShowsAttribution(orgId: string): boolean {
  try {
    const store = AUTH?.store;
    return store ? planShowsAttribution(store.organisationPlan(orgId)) : true;
  } catch {
    return true;
  }
}

/**
 * THE OPERATOR'S SECRET-ENCRYPTION CONTEXT for organisation provider keys.
 * Resolved ONCE at boot from host env — the same launch-time,
 * host-sourced-policy pattern as the auth gate itself. `context` is null
 * when `ATOMA_SECRET_ENCRYPTION_KEY` (or the GitHub token wrapping key) is
 * absent: key MANAGEMENT routes then refuse with an operator-facing message, and stored keys simply do not
 * decrypt (fail-open per run, never a crash).
 */
const SECRET_ENCRYPTION = (() => {
  try {
    return { context: resolveSecretEncryption(process.env) };
  } catch (error) {
    throw new Error(
      `Invalid ${SECRET_ENCRYPTION_ENV} configuration: ${String(
        error instanceof Error ? error.message : error
      )}`
    );
  }
})();

/**
 * PLATFORM EVENT LOG. Gated deployments only — every event it records is
 * scoped to a principal, an organisation or the instance operator, and none
 * of those exist on the ungated developer path. Declared before the sweep
 * timer below, which is its retention driver.
 */
const TRAFFIC: PlatformTrafficStore | null = (() => {
  if (!AUTH_RUNTIME) return null;
  try { return PlatformTrafficStore.open(DBS[0]!.path); }
  catch (error) { console.error('[viz traffic] collection unavailable', error); return null; }
})();

const EVENTS: PlatformEventLog | null = AUTH_RUNTIME
  ? PlatformEventLog.open(DBS[0]!.path)
  : null;

/**
 * PLATFORM SETTINGS — the run limits a platform admin may re-state.
 *
 * Gated only, on the same reasoning as `EVENTS`: the flag that authorises a
 * write does not exist on the ungated developer path, and opening the table
 * there would create a group in a store the viz may hold read-only. An
 * operator with no server still writes rows through `npm run settings`, and
 * the run path reads them from the store directly — this handle is the HTTP
 * surface's, not the run path's.
 */
const SETTINGS: PlatformSettingsStore | null = AUTH_RUNTIME
  ? PlatformSettingsStore.open(DBS[0]!.path)
  : null;

/**
 * Fail-open emit helper. `EVENTS` is null on the ungated path, and `append`
 * itself never throws, so no call site needs a guard or a try/catch.
 */
const emit: (input: Parameters<PlatformEventLog['append']>[0]) => void = (input) => {
  EVENTS?.append(input);
};

/**
 * THE ORGANISATION'S MCP SERVERS (src/connectors). Gated only: connections
 * belong to organisations. The OAuth redirect is built from the configured
 * public origin, never a request Host, like the login callback.
 */
const CONNECTORS: ConnectorService | null = AUTH_RUNTIME
  ? new ConnectorService({
      store: ConnectorStore.open(DBS[0]!.path),
      encryption: SECRET_ENCRYPTION.context,
      fetch: connectorFetch(),
      redirectUrl: new URL('/api/org/mcp-servers/oauth/callback', AUTH_RUNTIME.publicOrigin).href,
      events: emit,
      projectInOrg: (() => {
        let projects: ProjectStore | null = null;
        return (orgId: string, projectId: string): boolean => {
          // A malformed id names no project; the store refuses it by throwing.
          try { return (projects ??= ProjectStore.open(DBS[0]!.path)).getProject(orgId, projectId) !== null; }
          catch { return false; }
        };
      })(),
    })
  : null;

/**
 * PERSONAL PROVIDER PROFILES. Only authenticated deployments have principals,
 * so the profile authority follows the auth gate. Credential bytes stay in
 * provider-owned private directories; callbacks journal only provider names.
 */
const ACCOUNT_SUBSCRIPTIONS: AccountSubscriptionService | null = AUTH?.store
  ? new AccountSubscriptionService({
      auth: AUTH.store,
      sourceEnv: process.env,
      canChangeProfile: principalId => !subscriptionInUse(principalId),
      ...(process.env[ACCOUNT_PROFILES_ROOT_ENV]?.trim()
        ? { profilesRoot: process.env[ACCOUNT_PROFILES_ROOT_ENV].trim() }
        : {}),
      onConnected: async ({ principalId, orgId, provider }) => {
        const label = provider === 'claude' ? 'Claude' : 'Codex';
        emit({
          kind: 'principal.subscription_connected',
          actorType: 'principal',
          actorId: principalId,
          orgId,
          summary: `Personal ${label} subscription connected`,
          detail: { provider },
        });
        try {
          if (provider === 'claude') {
            armStarterClaudePins(AUTH.store!, { principalId, orgId }, process.env, emit);
          } else {
            const inventory = await ACCOUNT_SUBSCRIPTIONS?.codexModels(principalId);
            const defaultModel = inventory?.state === 'ready'
              ? inventory.models.find((model) => model.isDefault)?.id : undefined;
            armStarterChatGptPins(AUTH.store!, { principalId, orgId }, process.env, emit, defaultModel);
          }
        } catch (error) {
          // A convenience, never a precondition: a failed write leaves the
          // member exactly where a connected subscription without pins
          // already leaves them, choosing their models in Settings.
          console.error(`[viz subscriptions] could not arm the starter ${label} pins`, error);
        }
      },
      onDisconnected: ({ principalId, orgId, provider }) => {
        emit({
          kind: 'principal.subscription_disconnected',
          actorType: 'principal',
          actorId: principalId,
          orgId,
          summary: `Personal ${provider === 'claude' ? 'Claude' : 'Codex'} subscription disconnected`,
          detail: { provider },
        });
      },
    })
  : null;

// Closing is synchronous at this boundary: pending profile app-servers receive
// SIGTERM before Node exits. A startup reconciliation handles hard crashes.
process.once('exit', () => ACCOUNT_SUBSCRIPTIONS?.close());

if (AUTH?.store) {
  const sweepTimer = setInterval(() => {
    try {
      AUTH.store?.sweep();
    } catch (error) {
      console.error('[viz auth] failed to sweep expired auth records', error);
    }
    // Retention rides the same tick: one timer, two bounded tables. The log
    // sweeps fail-open on its own, so it needs no try/catch here.
    EVENTS?.sweep();
    TRAFFIC?.sweep();
  }, 5 * 60 * 1000);
  sweepTimer.unref();
}

/**
 * WEB PUSH RUNTIME. Exists only behind the auth gate: subscriptions are
 * principal-scoped rows, meaningless without a viewer. The VAPID keypair is
 * generated once and persisted in the product store (rotating it silently
 * would orphan every browser subscription); `ATOMA_VIZ_VAPID_SUBJECT` may
 * override the JWT subject, defaulting to the deployment's public origin.
 */
interface PushRuntime {
  readonly store: PushStore;
  readonly notifier: PushNotifier;
  readonly publicKey: string;
}

const PUSH_RUNTIME: PushRuntime | null = (() => {
  if (!AUTH_RUNTIME) return null;
  const pushStore = PushStore.open(DBS[0]!.path);
  const vapid = pushStore.vapidKeys();
  const subject =
    process.env['ATOMA_VIZ_VAPID_SUBJECT']?.trim() || AUTH_RUNTIME.publicOrigin.origin;
  return {
    store: pushStore,
    notifier: new PushNotifier({ store: pushStore, vapid, subject }),
    publicKey: vapid.publicKey,
  };
})();

/**
 * THE VIZ SERVER'S OWN LLM CLIENT, and it exists for exactly one thing:
 * drafting announcement translations for an admin to review. (Run titles
 * are the coordinator's, on their own host-credential client: `runTitle.ts`.)
 *
 * Built on FIRST USE and never at boot. A control plane that constructed a
 * provider at startup would demand a credential from every deployment that
 * never sends an announcement, and would fail to start over a feature nobody
 * asked for. `undefined` means "not tried yet", `null` means "tried, none
 * available" — the distinction is what stops a missing provider from being
 * re-resolved on every request.
 */
let announcementLlm: LlmClient | null | undefined;
function announcementTranslator(): LlmClient | null {
  if (announcementLlm !== undefined) return announcementLlm;
  try {
    // The translation rides the L1 selector (`translate.ts` asks
    // `modelForTier(1)`), so the same tier clients the runner would build serve
    // it — one construction switch, no second copy.
    announcementLlm = new RoutingLlmClient(buildTierClients(process.env));
  } catch (error) {
    // No provider configured here is a normal deployment, not a fault: the
    // form falls back to the admin writing every language by hand. But the
    // REASON is written down: an unset tier pin used to be indistinguishable
    // on screen from a deployment that deliberately has no provider, with
    // nothing anywhere to tell the two apart (measured 2026-08-23).
    process.stderr.write(
      `[atoma viz] no announcement translator: ${error instanceof Error ? error.message : String(error)}\n`
    );
    announcementLlm = null;
  }
  return announcementLlm;
}

/**
 * The audience readers over the auth store — the push router's view of
 * identity, and the ONLY one. The notification-tray read (`/api/notifications`)
 * replays the same resolution over journal rows, so both consume this one
 * wiring: a tray that resolved audiences its own way would drift from what was
 * actually pushed.
 */
function audienceDirectory(authStore: AuthStore): AudienceDirectory {
  return {
    // Selected here rather than through a filtering argument so this
    // wiring does not depend on the reader's parameter list.
    ownersOf: (orgId) =>
      (
        authStore
          .listOrganisationsWithMembers()
          .find((organisation) => organisation.orgId === orgId)?.members ?? []
      )
        .filter((member) => member.role === 'org:owner')
        .map((member) => member.principalId),
    platformAdmins: () => authStore.listPlatformAdmins().map((admin) => admin.principalId),
    // Every principal, membership or not: an announcement addressed to the
    // whole instance must not silently skip someone who has yet to join an
    // organisation but has already subscribed a device.
    allPrincipals: () => authStore.listPrincipals().map((principal) => principal.principalId),
    membersOf: (orgIds) => {
      const wanted = new Set(orgIds);
      return authStore
        .listOrganisationsWithMembers()
        .filter((organisation) => wanted.has(organisation.orgId))
        .flatMap((organisation) => organisation.members.map((member) => member.principalId));
    },
  };
}

/**
 * A project-run id → its trace id, for the tray rows and the MCP. `runId` on a
 * journal row is a PROJECT-RUN id, which the Runs view cannot address, so the
 * trace is resolved against the org-scoped projects store — the same fact the
 * audience member would get by opening the project. A foreign or
 * operator-shaped id resolves to null, never to a crash.
 */
function projectRunTraceId(orgId: string | null, runId: string | null): string | null {
  if (!orgId || !runId || !PROJECTS_RUNTIME) return null;
  try {
    return PROJECTS_RUNTIME.store.getProjectRun(orgId, runId)?.traceId ?? null;
  } catch {
    return null;
  }
}

/**
 * THE ONE PATH FROM AN EVENT TO A DEVICE. Subscribing the router to the log
 * means no emitter can notify anybody directly: journal the fact, and the
 * routing table decides. The audience readers are the auth store's own
 * queries, wrapped so the router cannot reach anything else.
 */
if (EVENTS && PUSH_RUNTIME && AUTH?.store) {
  const router = new NotificationRouter({
    notifier: PUSH_RUNTIME.notifier,
    directory: audienceDirectory(AUTH.store),
    traceIdFor: (event) => projectRunTraceId(event.orgId, event.runId),
  });
  EVENTS.subscribe((event) => router.handle(event));
}

/**
 * PROJECTS + GITHUB APP RUNTIME.
 *
 * The project control plane exists only when the auth gate is on: projects
 * are organisation-owned, and an organisation is meaningless without a
 * viewer. The GitHub App layer is optional beyond that — the server runs
 * with projects read/run but no publication target when the App env vars
 * are absent, and refuses to boot when they are HALF-present (the same
 * fail-closed rule as the provider registry).
 */
interface ProjectsRuntime {
  readonly store: ProjectStore;
  readonly publisher: GitHubPublisher | null;
  readonly projects: ProjectService;
  readonly coordinator: ProjectRunCoordinator;
  readonly githubStore: GitHubStore;
  readonly githubConfig: GitHubAppConfig | null;
  readonly githubClient: GitHubAppClient | null;
  /**
   * ONE construction of the viewer-token resolver, shared by the publisher and
   * by the setup callback that must corroborate an untrusted `installation_id`
   * against the connecting user. Null only when there is no GitHub login
   * provider, in which case no user token can exist to resolve.
   */
  readonly resolveUserAccessToken: ((principalId: string) => Promise<string>) | null;
}

/** One namer for both doors that assign a hosting address: saving the destination, and deploying. */
const HOSTING_NAMER = hostHostingSubdomainNamer(process.env);
async function yieldLocalBackground(): Promise<boolean> {
  const [analyst, assayer] = await Promise.all([
    ANALYST?.yieldForRun() ?? Promise.resolve(false), ASSAYER?.yieldForRun() ?? Promise.resolve(false),
  ]);
  return analyst || assayer;
}
const computeDispatcher: { current?: ComputeDispatcher } = {};
const PROJECTS_RUNTIME: ProjectsRuntime | null = (() => {
  if (!AUTH_RUNTIME) return null;
  const dbPath = DBS[0]!.path;
  const projectStore = ProjectStore.open(dbPath);
  // openStoreHandle's cache returns the same better-sqlite3 handle for the
  // same path, so the GitHub tables join the one consolidated product store.
  const githubStore = GitHubStore.open(dbPath);
  const appConfigPresent = [
    'ATOMA_GITHUB_APP_ID',
    'ATOMA_GITHUB_APP_SLUG',
    'ATOMA_GITHUB_APP_PRIVATE_KEY',
    'ATOMA_GITHUB_APP_PRIVATE_KEY_PATH',
    'ATOMA_GITHUB_WEBHOOK_SECRET',
    'ATOMA_GITHUB_TOKEN_ENCRYPTION_KEY',
  ].some((name) => process.env[name] !== undefined);
  let githubConfig: GitHubAppConfig | null = null;
  if (appConfigPresent) {
    const githubProvider = AUTH_RUNTIME.providers.find((provider) => provider.id === 'github');
    githubConfig = snapshotGitHubAppConfig(process.env, {
      ...(githubProvider
        ? { oauth: { clientId: githubProvider.clientId, clientSecret: githubProvider.clientSecret ?? '' } }
        : {}),
    });
  }
  const githubClient = githubConfig
    ? new GitHubAppClient({
        appId: githubConfig.appId,
        appSlug: githubConfig.appSlug,
        privateKey: githubConfig.privateKey,
        apiBaseUrl: githubConfig.apiBaseUrl,
      })
    : null;
  const githubProvider = AUTH_RUNTIME.providers.find((provider) => provider.id === 'github');
  const appConfig = githubConfig;
  const resolveUserAccessToken =
    appConfig && githubProvider
      ? (principalId: string): Promise<string> =>
          resolveGitHubUserAccessToken({
            github: githubStore,
            config: appConfig,
            provider: githubProvider,
            principalId,
          })
      : null;
  const publisher = appConfig && githubClient
    ? new GitHubPublisher({
        client: githubClient,
        github: githubStore,
        store: projectStore,
        events: emit,
        ...(resolveUserAccessToken ? { resolveUserAccessToken } : {}),
        attribution: organisationShowsAttribution,
      })
    : undefined;
  // Same consolidated product store, opened through its own DDL constant.
  const previewStore = PreviewStore.open(dbPath);
  const coordinator = new ProjectRunCoordinator({
    ...(!EXECUTOR_MODE && EXECUTOR_SOCKET ? { executorSocket: EXECUTOR_SOCKET } : {}),
    ...(EXECUTOR_MODE ? { dispatchAllowed: () => executorSelected(EXECUTOR_SOCKET!, EXECUTOR_OWN_SOCKET!) } : {}),
    store: projectStore,
    compute: (): ComputeDispatcher | undefined => computeDispatcher.current,
    queuedRunAllowed: (id, orgId) => AUTH!.store!.listOrganisationsForPrincipal(id).some(membership => membership.orgId === orgId && membership.role !== 'org:viewer'),
    dbPath,
    projectsRoot: PROJECTS_ROOT,
    skillsDir: SKILLS_DIR,
    // A member's run preempts this host's post-run analysis (owner decision
    // 2026-09-27). Read at call time: the analyst is armed further down.
    yieldBackground: async () => {
      if (await yieldLocalBackground()) return true;
      if (!EXECUTOR_SOCKET) return false;
      const owner = peekRunLeases(undefined, true).find(owner => /^(analyst|assayer):/.test(owner.runId));
      if (!owner || owner.ownerPid === process.pid) return false;
      const socket = executorForOwner(EXECUTOR_SOCKET, owner.ownerPid);
      return socket ? await callExecutor<boolean>(socket, { method: 'yield-background' }) : false;
    },
    ...(publisher ? { publisher } : {}),
    // Describe the deliverable while the workspace is still this run's. The
    // adapter stays one call wide; `src/preview/service.ts` owns what a
    // preview is.
    describeDeliveredPreview: (subject) => {
      recordDeliveredPreview(previewStore, subject);
    },
    // Every ended run is named once, on the host's tier-1 model and credential
    // (`src/projects/runTitle.ts`): the run selector shows that line, not the goal.
    runTitler: hostRunTitler(process.env),
    // THE PLATFORM'S RUN LIMITS, asked per run rather than captured now: this
    // server outlives every save an admin makes in the Settings form, and a
    // limit that needed a restart would be a limit nobody trusts. Absent
    // without a gate, where no admin exists to have stated one.
    ...(SETTINGS ? { platformLimits: () => SETTINGS.limits() } : {}),
    // Accounts choose their own per-tier models in Settings; without a gate
    // there are no accounts and the operator's host pins are the only pins.
    ...(AUTH?.store
      ? { tierModelsFor: (principalId: string) => AUTH.store!.modelPins(principalId) }
      : {}),
    // The ORG level of the precedence chain, and the org's own provider
    // keys. Both ride the same fail-open resolver contract as
    // `tierModelsFor`; the encryption context is resolved ONCE from host
    // env at boot (launch-time host-sourced policy) — absent means org key
    // management is unavailable and decryption degrades to null per key.
    ...(AUTH?.store
      ? {
          orgTierModelsFor: (orgId: string) => AUTH.store!.orgTierModels(orgId),
          orgProviderKeyFor: (orgId: string, provider: ProviderKeyProvider) =>
            AUTH.store!.decryptOrgProviderKey(orgId, provider, SECRET_ENCRYPTION.context),
        }
      : {}),
    // The project's MCP servers, with credentials resolved HERE: this process
    // alone holds refresh tokens (docs/decisions/customer-mcp-servers-2026-10-16.md).
    ...(CONNECTORS
      ? { mcpConnectorsFor: (orgId: string, projectId: string, validUntil: number, signal: AbortSignal) => CONNECTORS.launchFor(orgId, projectId, validUntil, signal) }
      : {}),
    // The subscription-transport authority. Passed as the QUESTION, not the
    // answer — the coordinator asks it — and absent without a gate, where
    // there are no accounts to be admin of.
    ...(AUTH?.store
      ? {
          platformAdmins: (principalId: string) => AUTH.store!.isPlatformAdmin(principalId),
          subscriptionDelegates: (principalId: string, orgId: string) =>
            AUTH.store!.isSubscriptionDelegate(principalId, orgId),
        }
      : {}),
    ...(ACCOUNT_SUBSCRIPTIONS
      ? {
          principalCodexProfileFor: (principalId: string) =>
            ACCOUNT_SUBSCRIPTIONS.codexProfileForRun(principalId),
          principalCodexModelsFor: (principalId: string) => ACCOUNT_SUBSCRIPTIONS.codexModels(principalId, true),
          principalClaudeProfileFor: (principalId: string) =>
            ACCOUNT_SUBSCRIPTIONS.claudeProfileForRun(principalId),
        }
      : {}),
    // A run billed to a host or requester login is journaled, never pushed.
    // Same one-delivery-path rule as `onRunFinished`: no audit-free side
    // channel.
    onSubscriptionTransport: (use) => {
      if (ledgerTouchesSubscription(use.payers)) {
        emit({
          kind: 'run.host_subscription',
          actorType: 'principal',
          actorId: use.principalId,
          orgId: use.orgId,
          projectId: use.projectId,
          runId: use.projectRunId,
          // ONE summary and one detail shape, shared with the CLI emitter: the
          // two used to word the same fact differently, so the row read
          // differently depending on which surface started the run.
          summary: hostSubscriptionSummary(use.payers),
          detail: runPayerDetail(use.payers),
        });
      }
      if (ledgerTouchesPrincipalSubscription(use.payers)) {
        emit({
          kind: 'run.principal_subscription',
          actorType: 'principal',
          actorId: use.principalId,
          orgId: use.orgId,
          projectId: use.projectId,
          runId: use.projectRunId,
          summary: principalSubscriptionSummary(use.payers),
          detail: runPayerDetail(use.payers),
        });
      }
    },
    // The terminal-run hook JOURNALS; the router turns that row into pushes.
    // There is deliberately no direct notifier call here any more — one
    // delivery path, and no way to notify without an audit trail.
    // `run.cancelled` (requested, emitted by the service) and a
    // `run.finished` carrying status `cancelled` are DIFFERENT facts at
    // different times — the ask and the actual end — so both are journaled.
    onRunFinished: async (event) => {
      // Journal FIRST: the row, its push, MCP `resources/updated` and the
      // resident analyst must not queue behind a preview teardown, which is up
      // to seven serial launcher calls (2026-09-25 review, 2.12). Retiring the
      // in-flight snapshot after it is safe: every open, join and heartbeat
      // re-checks the run's status on its own.
      emit({
        kind: 'run.finished',
        actorType: 'principal',
        actorId: event.principalId,
        orgId: event.orgId,
        projectId: event.projectId,
        runId: event.projectRunId,
        summary: `Run ${event.status}: ${eventLabel(event.goal, 120)}`,
        // `goal` and `status` are what the localised push copy renders from:
        // `summary` is one English line and could never become French.
        detail: { status: event.status, goal: eventLabel(event.goal, 120) },
      });
      await PREVIEW_RUNTIME?.service.runFinished(event);
    },
    // Results waiting on the requester's computer: journaled once per run (the
    // coordinator claims it first); the router tells the requester.
    onComputeResultsWaiting: (event) => { emit(resultsWaitingEventInput(event)); },
  });
  // A process that is its own executor (no executor socket) has no executor
  // host: this is its control poll (automatic Compute finalization and the
  // results-waiting notice), throttled inside.
  if (!EXECUTOR_SOCKET) startSelfExecutorControlPoll(coordinator);
  // A previous process that died mid-run left rows only its in-memory
  // drivers could ever move. Recover them BEFORE any new run can start,
  // and say so — silent reaping hides the crash from the operator.
  const recovered = coordinator.reconcileInterrupted();
  // Previews die with the process that launched them, so a row left in a live
  // state describes containers that no longer exist. Same boot, same rule.
  const recoveredPreviews = EXECUTOR_MODE ? 0 : previewStore.reconcileInterrupted();
  if (recoveredPreviews > 0) {
    process.stderr.write(
      `[atoma viz] recovered ${recoveredPreviews} interrupted preview(s) after a restart\n`
    );
  }
  if (recovered.runs > 0 || recovered.publications > 0) {
    process.stderr.write(
      `[atoma viz] recovered interrupted project state: ${recovered.runs} run(s) and ${recovered.publications} publication(s) marked failed\n`
    );
    emit({
      kind: 'server.recovered',
      actorType: 'system',
      summary: `Recovered ${recovered.runs} interrupted run(s) and ${recovered.publications} publication(s) after a restart`,
      detail: { runs: recovered.runs, publications: recovered.publications },
    });
  }
  const projects = new ProjectService({
    connectors: CONNECTORS,
    store: projectStore,
    auditRead: (read) => {
      if (!EVENTS) throw new Error('Cross-organisation audit unavailable');
      return EVENTS.recordCrossOrgRead(read);
    },
    coordinator,
    github: githubStore,
    events: emit,
    showcaseEnabled: () => showcaseEnabled(),
    hostingNamer: HOSTING_NAMER,
    ...(publisher ? { publisher } : {}),
  });
  return {
    store: projectStore,
    publisher: publisher ?? null,
    projects,
    coordinator,
    githubStore,
    githubConfig,
    githubClient,
    resolveUserAccessToken,
  };
})();

/**
 * THE PUBLIC SHOWCASE (`showcase.ts`): for anyone, the delivered runs a
 * platform admin requested in an organisation they founded and still own,
 * minus hidden projects and comparison reruns. FAIL CLOSED three ways: the
 * host must opt in (`ATOMA_PUBLIC_SHOWCASE=1`), the gate must be on (an
 * ungated developer path has no notion of an admin), and a projects store
 * must exist. `null` means the routes answer 404, indistinguishable from a
 * path that was never there.
 */
// ONE writer per host: an executor generation runs this server too, over the same store, with the
// showcase enabled; it prints renditions and writes none, or two queues would pay for the same runs.
const SHOWCASE_WRITER = AUTH_RUNTIME && PROJECTS_RUNTIME && showcaseEnabled() && !EXECUTOR_MODE
  ? hostRunEnglishWriter(process.env) : null;
const SHOWCASE: ShowcaseSource | null =
  AUTH_RUNTIME && PROJECTS_RUNTIME && showcaseEnabled()
    ? createShowcaseSource(PROJECTS_RUNTIME.store, undefined, { store: PROJECTS_RUNTIME.store, writer: SHOWCASE_WRITER })
    : null;
// The writer does not wait for a visitor (`keepShowcaseWritten`).
if (SHOWCASE && SHOWCASE_WRITER) keepShowcaseWritten(SHOWCASE);


/**
 * THE PREVIEW RUNTIME, hosted here for the same reason the watch is.
 *
 * A preview needs four things that must agree: a launcher to build isolates, a
 * gateway serving its own origins, a claim registry deciding who may look, and
 * a route table joining the two. Splitting them across processes would give
 * four places for them to disagree; the gateway in particular holds its claims
 * and routes IN MEMORY on purpose, because both must die with a restart —
 * "on gateway restart all grants and hosts fail closed, users reopen
 * explicitly".
 *
 * NULL UNLESS THE DEPLOYMENT ASKED FOR IT. `previewEnabled` is a tri-state
 * that refuses a value it does not recognise, and `snapshotPreviewConfig`
 * refuses half a configuration — so a deployment either has previews or is
 * told exactly what is missing. It also needs the auth gate: a preview belongs
 * to an organisation, and an organisation is meaningless without a viewer.
 */
interface PreviewRuntime {
  readonly service: PreviewHttpService;
  readonly manager: PreviewManager;
  readonly gateway: RunningPreviewGateway;
  readonly claims: PreviewClaimRegistry;
}

/**
 * Why previews are off, in one sentence, or null when they are on.
 *
 * SEPARATE FROM THE CONSTRUCTION because silence was the whole defect: a
 * deployment missing `ATOMA_VIZ_AUTH` booted cleanly, printed nothing about
 * previews, and then answered a plain 404 on every preview route — the route
 * block lives inside the gated section, so there was not even the 503 the
 * design promises. An operator had no way to tell "I never asked for this"
 * from "I asked and it did not happen".
 */
function previewOffReason(): string | null {
  if (previewEnabled(process.env)) {
    if (!AUTH_RUNTIME) {
      return 'the visualizer auth gate is off, and a preview belongs to an organisation’s run — set ATOMA_VIZ_AUTH=1';
    }
    if (!PROJECTS_RUNTIME) return 'org-scoped project storage is unavailable';
    return null;
  }
  // Half a configuration must never read as "off": an operator who set the
  // domain and the image but not the switch wanted previews.
  return previewConfigPresent(process.env)
    ? 'ATOMA_PREVIEW is unset while other ATOMA_PREVIEW_* variables are set — set ATOMA_PREVIEW=1, or remove them'
    : 'ATOMA_PREVIEW is not set';
}

const computePreviewRuntime: { current?: RemotePreviewRuntime } = {};
const PREVIEW_RUNTIME_PROMISE: Promise<PreviewRuntime | null> = (async () => {
  if (EXECUTOR_MODE) return null;
  if (!PROJECTS_RUNTIME || !AUTH_RUNTIME) return null;
  if (!previewEnabled(process.env)) return null;
  const config = snapshotPreviewConfig(process.env, {
    visualizerOrigin: AUTH_RUNTIME.publicOrigin.origin,
  });
  const previewStore = PreviewStore.open(DBS[0]!.path);
  // No preview survives the process that started it, so a row left in a live
  // state describes containers that are gone.
  previewStore.reconcileInterrupted();
  const claims = new PreviewClaimRegistry();
  const routes = new PreviewRouteTable();
  const launcher = await connectContainerLauncher({
    image: process.env['ATOMA_WORKER_IMAGE'] ?? DEFAULT_WORKER_IMAGE,
    previewImage: config.image,
    previewRuntime: config.runtime,
  });
  const manager = new PreviewManager({
    remote: {
      owns: (orgId, projectId, runId) => {
        const run = PROJECTS_RUNTIME.store.getProjectRun(orgId, runId);
        return run?.projectId === projectId && run.executionTarget.kind === 'customer-device';
      },
      start: input => {
        if (!computePreviewRuntime.current) throw new Error('Compute preview unavailable');
        return computePreviewRuntime.current.start(input);
      },
      stop: (orgId, runId, generation) => {
        if (!computePreviewRuntime.current) throw new Error('Compute preview stop unconfirmed');
        return computePreviewRuntime.current.stop(orgId, runId, generation);
      },
    },
    store: previewStore,
    launcher,
    routes,
    claims,
    config,
    copyOwnership: launcher.previewOwnership(),
    /**
     * HOST-OWNED, never a caller's — and READ, not recomputed.
     *
     * The run row already carries the workspace the coordinator chose, behind
     * a `BEFORE UPDATE` trigger that refuses to let it move. Deriving a second
     * answer from `PROJECTS_ROOT` made that one row advisory and put three
     * derivations of one path in the codebase: this one honours
     * `ATOMA_PROJECTS_ROOT`, `src/cli/projects.ts` passes no root and always
     * writes the default, and `scripts/preview-demo.mjs` had guessed a third.
     * They agree only while every process shares one environment — so with the
     * variable unset the seeded workspace sat in a directory this line never
     * looked at, the Preview button appeared, and the click failed on an empty
     * copy with nothing saying which derivation had moved.
     *
     * The project is still checked: a run reached through another project's
     * path is the IDOR the route hierarchy exists to refuse, and the store
     * row is what settles it.
     */
    workspaceOf: (orgId, projectId, projectRunId) => {
      const run = PROJECTS_RUNTIME.store.getProjectRun(orgId, projectRunId);
      if (!run || run.projectId !== projectId) {
        throw new PreviewPolicyError('missing', 'no project run owns this preview');
      }
      return run.hostPaths.workspacePath;
    },
    probe: (hostPort) => probePreviewRelay(hostPort),
    // The same fact the run slot refuses on, read through the lock module's
    // read-only accessor: a deployment waiting for work to finish must not
    // watch a new preview start in front of it.
    deploymentPending: () => peekDeploymentPending(mcpRunLockPath()) !== null,
    attribution: organisationShowsAttribution,
    log: (line) => console.error(line),
  });
  const gateway = await startPreviewGateway({
    host: config.gatewayHost,
    port: config.gatewayPort,
    routes,
    claims,
    visualizerOrigin: AUTH_RUNTIME.publicOrigin.origin,
    // One resolution of the scheme, shared with the URL the claim is minted
    // into: two computations from the same environment could disagree.
    publicScheme: config.publicScheme,
    attribution: organisationShowsAttribution,
    log: (line) => console.error(line),
  });
  // Idle and hard bounds are enforced HERE rather than in the gateway, because
  // the gateway sees only traffic and traffic is exactly what must not keep a
  // preview alive.
  const sweep = setInterval(() => {
    void manager.sweepExpired().catch(() => undefined);
    claims.sweep();
  }, 30_000);
  sweep.unref?.();
  return {
    service: new PreviewHttpService({
      manager,
      store: previewStore,
      projects: PROJECTS_RUNTIME.store,
    }),
    manager,
    gateway,
    claims,
  };
})();

async function startHostingRuntime() {
  if (EXECUTOR_MODE) return null;
  if (!PROJECTS_RUNTIME || !AUTH_RUNTIME) return null;
  const config = hostingConfig(process.env, AUTH_RUNTIME.publicOrigin.origin);
  if (!config) return null;
  const socket = process.env['ATOMA_HOSTING_SOCKET'] ?? process.env['ATOMA_LAUNCHER_SOCKET'];
  if (!socket) throw new Error('Hosting requires the separate launcher service');
  const launcher = await SocketLauncher.connect(socket);
  const ownership = launcher.previewOwnership(); launcher.close();
  const publisher = PROJECTS_RUNTIME.publisher;
  const service = new HostingService({ store: HostingStore.open(DBS[0]!.path), projects: PROJECTS_RUNTIME.store,
    materializePublishedSource: async (row, destinationRoot) => {
      if (!publisher) throw new Error('GitHub publication reader is unavailable');
      await publisher.materializePublishedSource(row, destinationRoot);
    },
    previews: PreviewStore.open(DBS[0]!.path), launcher: new HostingClient(socket), domain: config.domain, maxDeployments: config.maxDeployments,
    events: emit, namer: HOSTING_NAMER, copyOwnership: ownership, probe: (port, path) => probeHostedApplication(port, undefined, path),
    healthProbe: (port, path) => probeHostedApplication(port, HOSTING_HEALTH.timeoutMs, path) });
  await service.recover();
  const gateway = createHostingGateway(service, AUTH_RUNTIME.publicOrigin.origin,
    (org, principal) => AUTH!.store!.listOrganisationsForPrincipal(principal).some(m => m.orgId === org),
    organisationShowsAttribution, undefined, previewEgressOpen(process.env));
  await new Promise<void>((resolve, reject) => { gateway.server.once('error', reject); gateway.server.listen(config.port, '127.0.0.1', resolve); });
  const health = setInterval(() => { void service.refreshHealth().catch(() => undefined); }, HOSTING_HEALTH.intervalMs); health.unref();
  gateway.server.once('close', () => clearInterval(health));
  return { service, gateway };
}
// Retried in the background: a launcher restarting at web startup (it now
// restarts on a release change) must not disable hosting for this process.
const HOSTING_START = retryingStart(startHostingRuntime, {
  onFailure: (_error, attempt) => { if (attempt === 1) console.error('[atoma viz] project hosting unavailable; retrying every 10 s (check launcher and hosting configuration)'); },
});
/** The started runtime, or the first attempt's outcome while none has succeeded. */
const hostingRuntime = async (): Promise<Awaited<ReturnType<typeof startHostingRuntime>>> =>
  HOSTING_START.current() ?? await HOSTING_START.first.catch(() => null);
/**
 * Each listed project carries where its application is online now
 * (`hostedUrl`), so every project surface can link to it. The list is
 * already authorised for the viewer; hosting adds no project to it.
 */
function withHostedUrls<T>(payload: T): T {
  const rows = Array.isArray(payload) ? payload : (payload as { projects?: unknown } | null)?.projects;
  const hosting = HOSTING_START.current();
  if (!hosting || !Array.isArray(rows)) return payload;
  const list = rows as Array<{ projectId: string; hostedUrl?: string | null }>;
  const urls = hosting.service.onlineUrls(list.map(row => row.projectId));
  for (const row of list) row.hostedUrl = urls.get(row.projectId) ?? null;
  return payload;
}
// A hosting outage must not take away project editing or the existing preview.

let PREVIEW_RUNTIME: PreviewRuntime | null = null;
void PREVIEW_RUNTIME_PROMISE.then((runtime) => {
  PREVIEW_RUNTIME = runtime;
  if (runtime) {
    console.error(`[atoma viz] preview gateway on ${runtime.gateway.port}`);
    return;
  }
  // `previewEnabled` throws on a value it does not recognise, and this line
  // must not be the thing that takes the server down.
  let reason: string;
  try {
    reason = previewOffReason() ?? 'unknown';
  } catch (error) {
    reason = String(error);
  }
  console.error(`[atoma viz] previews are off: ${reason}`);
}).catch((error: unknown) => {
  // A configuration this deployment asked for and cannot have is a hard fact,
  // not a degraded mode: previews stay off and the reason is printed once.
  console.error(`[atoma viz] previews are unavailable: ${String(error)}`);
});

/**
 * One request through the relay, which is what turns "a process bound a port"
 * into "a member will find something there".
 */
function probePreviewRelay(hostPort: number): Promise<boolean> {
  return new Promise((resolve) => {
    const request = httpRequest(
      { host: '127.0.0.1', port: hostPort, path: '/', method: 'GET', timeout: 2_000 },
      (response) => {
        response.resume();
        resolve((response.statusCode ?? 0) > 0);
      }
    );
    request.on('error', () => resolve(false));
    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
    request.end();
  });
}

/**
 * THE MECHANICAL WATCH, hosted here.
 *
 * `npm run viz`, `npm run viz:dev` and `npm run viz:serve` all start it,
 * because they are all this file: the launcher supervises the source server and
 * Vite, and the release entry IS this process. A watch spawned beside the
 * launcher would have armed the development path and left the release contract
 * with nothing.
 *
 * It exists exactly where the journal does — behind the gate — for a reason
 * that is not merely mechanical: de-duplication is against the journal, and a
 * watch with nowhere to write is theatre. The Sentinel screen is gated too, so
 * an ungated instance would have had a watch nobody could read. The ungated
 * path says so in the boot banner rather than arming silently, and
 * `npm run sentinel` is its watch.
 *
 * ONE source builder, shared with `/api/admin/sentinel`: the screen must
 * describe the corpora the watch actually covers, and two builders would drift
 * the day one of them gains a corpus.
 */
function sentinelSources(): SentinelRunSource[] {
  return [
    operatorRunSource({ runsDir: RUNS_DIR }),
    ...(PROJECTS_RUNTIME ? [projectRunSource({ reader: PROJECTS_RUNTIME.store })] : []),
  ];
}

/**
 * One trajectory reference per corpus watched, because a live execution is
 * scored against FINISHED runs of its own corpus and the two never mix.
 */
function sentinelReferences(): TrajectoryReferenceSource[] {
  return [
    operatorTrajectoryReferenceSource({ runsDir: RUNS_DIR }),
    ...(PROJECTS_RUNTIME
      ? [projectTrajectoryReferenceSource({ reader: PROJECTS_RUNTIME.store })]
      : []),
  ];
}

/**
 * THE HOST-PRESSURE WATCH (`src/platform/hostPressure.ts`): store lock
 * contention every writer process records beside the store, and host memory
 * while project runs are in flight, journaled as `server.pressure`. Gated
 * only, like the sentinel: the journal is the channel it speaks on.
 */
const HOST_PRESSURE: HostPressureWatch | null = EVENTS && !EXECUTOR_MODE
  ? new HostPressureWatch({
      storePath: DBS[0]!.path,
      emit,
      recentAlerts: () => EVENTS.list({ kind: 'server.pressure', limit: 20 }).events,
      memoryProbe: () => readHostMemory(),
      admission: () => PROJECTS_RUNTIME?.coordinator.memoryAdmission() ?? null,
    })
  : null;
HOST_PRESSURE?.start();

const SENTINEL_BOOTED_AT = new Date().toISOString();

const SENTINEL: ResidentSentinel | null = (() => {
  if (EXECUTOR_MODE) return null;
  if (!EVENTS) return null;
  if (cli.noSentinel) return null;
  if (!vizSentinelEnabled()) return null;
  return startResidentSentinel({
    watch: new SentinelWatch({
      journal: EVENTS,
      sources: sentinelSources(),
      costAlertUsd: cli.costAlertUsd ?? sentinelCostAlertFromEnv(),
      trajectoryMinScore: sentinelTrajectoryMinScoreFromEnv(),
      trajectoryReferences: sentinelReferences(),
      leasePath: mcpRunLockPath(),
      source: 'viz-server',
      logger: (line) => console.error(`[sentinel] ${line}`),
    }),
    dbPath: DBS[0]!.path,
    source: 'viz-server',
    intervalMs:
      cli.sentinelIntervalMs ?? sentinelIntervalFromEnv() ?? SENTINEL_DEFAULT_INTERVAL_MS,
    label: `viz ${cli.host}:${cli.port}`,
    logger: (line) => console.error(`[sentinel] ${line}`),
  });
})();

/**
 * THE RESIDENT ANALYST — stage 2 of `docs/supervisor-design.md`, hosted here
 * for the same reason the sentinel is: the gated server is the one process a
 * production deployment always runs, and the journal it writes into is the
 * bus the coordinator already announces finished runs on.
 *
 * OPT-IN, unlike the sentinel, because it spends the operator's quota:
 * `ATOMA_VIZ_ANALYST=1` plus the `ATOMA_ANALYST_*` provider set, and a
 * `claude` binary on the host's PATH. Quiet period, idle gate and one session
 * at a time are the resident shell's promises (`src/supervisor/resident.ts`).
 * With `ATOMA_MENDER_DISPATCH_REPO`/`_TOKEN` set, a verdict's cited defects
 * are handed to the repository's mender workflow — the mender itself never
 * runs on this host (`src/supervisor/AGENTS.md`).
 */
/** Why the analyst is off although `ATOMA_VIZ_ANALYST` asked for it, when that is the case. */
let ANALYST_REFUSED: string | null = null;
const ANALYST: ResidentAnalyst | null = (() => {
  if (EXECUTOR_SOCKET && !EXECUTOR_MODE) return null;
  if (!EVENTS || !PROJECTS_RUNTIME) return null;
  if (!vizAnalystEnabled()) return null;
  const journal = EVENTS;
  const log = (line: string): void => console.error(`[analyst] ${line}`);
  // THE ANALYST NEVER TAKES THE CONTROL PLANE DOWN. Its selector is required
  // and has no default (`src/supervisor/AGENTS.md`), so a missing or stale
  // `ATOMA_ANALYST_MODEL` is a refusal of THIS stage, written down at boot and
  // in the banner — not a crash loop of the server every tenant is using.
  let provider;
  try {
    provider = analystProvider();
  } catch (error) {
    ANALYST_REFUSED = error instanceof Error ? error.message : String(error);
    log(`${ANALYST_REFUSED} — analyst OFF`);
    return null;
  }
  let dispatch = null;
  try {
    dispatch = dispatchConfigFromEnv();
  } catch (error) {
    console.error(`[analyst] ${error instanceof Error ? error.message : String(error)} — dispatch OFF`);
  }
  const options: AnalystOptions = {
    repoRoot: process.cwd(),
    runsDir: RUNS_DIR,
    projectReader: PROJECTS_RUNTIME.store,
    dispatch,
    supervisorDir: supervisorDirPath(),
    leasePath: mcpRunLockPath(),
    provider,
    claudeCommand: process.env['ATOMA_SUPERVISOR_CMD_CLAUDE'] ?? 'claude',
    budgetUsd: analystBudgetFromEnv() ?? 2,
    timeoutMs: 900_000,
    dryRun: false,
    force: false,
    journal: (input) => void journal.append(input),
    log,
    warn: log,
  };
  const resident = startResidentAnalyst({
    subscribe: (listener) => EXECUTOR_SOCKET ? journal.subscribePersisted(listener) : journal.subscribe(listener),
    analyse: (runId, signal) => analyseTarget(resolveTarget(runId, options), { ...options, signal }),
    isActive: () => (EXECUTOR_MODE && !executorSelected(EXECUTOR_SOCKET!, EXECUTOR_OWN_SOCKET!)) || anyRunActive({ runsDir: RUNS_DIR, leasePath: mcpRunLockPath() }),
    quietMs: analystQuietMsFromEnv() ?? undefined,
    logger: log,
  });
  // Runs that ended while no analyst was listening: the store remembers them.
  for (const target of pendingTargets(options)) {
    resident.enqueue(target.runId, Date.parse(target.endedAt ?? '') || Date.now());
  }
  return resident;
})();

/**
 * THE RESIDENT ASSAYER — stage 4 (`src/supervisor/assayer.ts`): recipes
 * judged by execution, two ordinary runs per credited task, hosted here
 * because this is the one process a deployment always runs. On by default
 * wherever this server could launch a run at all (the three `ATOMA_MODEL_L*`
 * pins in its environment), since the owner asked for the mechanism to need
 * no configuration (2026-10-15); `ATOMA_VIZ_ASSAYER=0` turns it off. Idle
 * gate, lease and preemption are the analyst's.
 */
let ASSAYER_REFUSED: string | null = null;
const ASSAYER: ResidentAssayer | null = (() => {
  if (EXECUTOR_SOCKET && !EXECUTOR_MODE) return null;
  if (!EVENTS || !PROJECTS_RUNTIME) return null;
  if (!vizAssayerEnabled()) return null;
  try {
    readTierSelectors(process.env);
  } catch (error) {
    ASSAYER_REFUSED = error instanceof Error ? error.message : String(error);
    console.error(`[assayer] ${ASSAYER_REFUSED} — assayer OFF`);
    return null;
  }
  const journal = EVENTS;
  const projects = PROJECTS_RUNTIME.store;
  const log = (line: string): void => console.error(`[assayer] ${line}`);
  const options: AssayerOptions = {
    repoRoot: process.cwd(),
    dbPath: DBS[0]!.path,
    skillsDir: SKILLS_DIR,
    skills: skillRegistry,
    runsDir: RUNS_DIR,
    supervisorDir: supervisorDirPath(),
    leasePath: mcpRunLockPath(),
    timeoutMs: ASSAY_DEFAULT_TIMEOUT_MS,
    maxCases: ASSAY_MAX_CASES,
    // The host's own filesystem is not an arm's sandbox: what a project run
    // gets on this host, an assay arm gets.
    isolation: 'container-egress',
    dryRun: false,
    journal: (input) => void journal.append(input),
    log,
    warn: log,
  };
  return startResidentAssayer({
    assay: async (signal, onProgress) => await validateComputeNext({ ...options, signal, onProgress, store: projects,
      allowed: (principalId, orgId) => AUTH?.store?.listOrganisationsForPrincipal(principalId)
        .some(membership => membership.orgId === orgId && membership.role !== 'org:viewer') ?? false,
    }) ?? await assayNext({ ...options, signal, onProgress }),
    isActive: () => (EXECUTOR_MODE && !executorSelected(EXECUTOR_SOCKET!, EXECUTOR_OWN_SOCKET!)) || anyRunActive({ runsDir: RUNS_DIR, leasePath: mcpRunLockPath() }),
    logger: log,
  });
})();

/**
 * THE MCP — one surface for everyone, on this server's `/mcp` route
 * (`src/mcp/AGENTS.md`). Gated, a caller is a bearer API token a principal
 * minted (`/api/tokens`), and the tools it sees are its tier's. Ungated, the
 * caller is the operator on loopback, as for the CLI. Host is pinned either
 * way so a page in a browser cannot address this port through DNS rebinding,
 * and Origin is pinned beside it — checked only when a client sends one, so
 * the CLI clients that send none are untouched (`src/mcp/http.ts`).
 */
const BENCHMARK_RUNS = new BenchmarkRuns(join(RUNS_DIR, 'benchmarks'));
const CONVERSATION_STORE = PROJECTS_RUNTIME && AUTH_RUNTIME && AUTH?.store ? AssistantStore.open(DBS[0]!.path) : null;
const CONVERSATIONS = CONVERSATION_STORE && PROJECTS_RUNTIME ? new Conversations(CONVERSATION_STORE, PROJECTS_RUNTIME.projects) : null;
const MCP_DEPS: McpToolDeps = {
  conversations: CONVERSATIONS,
  benchmarkStart: retrievalCampaignHost(repoRoot(), BENCHMARK_RUNS.root),
  projects: PROJECTS_RUNTIME ? { service: PROJECTS_RUNTIME.projects, store: PROJECTS_RUNTIME.store } : null,
  auth: AUTH?.store ?? null,
  journal: EXECUTOR_MODE ? null : EVENTS && EXECUTOR_SOCKET ? {
    list: query => EVENTS.list(query), subscribe: listener => EVENTS.subscribePersisted(listener),
  } : EVENTS,
  operatorRuns: true,
  emit,
  // Read at call time: the preview runtime comes up after the bind.
  preview: () => PREVIEW_RUNTIME?.service ?? null,
  sentinel: () => sentinelHealth(),
  assayer: () => assayerHealth(),
  analyst: () => ANALYST?.health() ?? (EXECUTOR_SOCKET
    ? executorSnapshot<{ analyst: ReturnType<ResidentAnalyst['health']> | null }>(EXECUTOR_SOCKET)?.analyst ?? null : null),
  // Read at call time, after MCP_HOST below exists: no tool runs before the bind.
  mcpHealth: () => MCP_HOST.health(),
  hostPressure: () => HOST_PRESSURE?.health() ?? null,
  ...(EVENTS && AUTH?.store
    ? {
        notifications: (input) =>
          notificationTray({
            journal: EVENTS,
            principalId: input.principalId,
            directory: cachedAudienceDirectory(audienceDirectory(AUTH.store!)),
            locale: input.locale,
            ...(input.before !== undefined ? { before: input.before } : {}),
            ...(input.limit !== undefined ? { limit: input.limit } : {}),
            traceIdFor: (event) => projectRunTraceId(event.orgId, event.runId),
          }),
      }
    : {}),
};
const COMPUTE = (() => {
  const policy = computeConfiguration(process.env);
  if (!policy) return null;
  if (!AUTH_RUNTIME || !AUTH?.store || !PROJECTS_RUNTIME || AUTH_RUNTIME.publicOrigin.protocol !== 'https:') {
    throw new Error('Atoma Compute requires authenticated HTTPS project hosting');
  }
  const devices = ComputeDeviceStore.open(DBS[0]!.path, policy);
  return { devices, http: new ComputeHttp({ devices, gate: AUTH, origin: AUTH_RUNTIME.publicOrigin,
    proxies: AUTH_RUNTIME.trustedProxies, emit,
    pendingRuns: (orgId, projectId, principalId) => PROJECTS_RUNTIME.coordinator.pendingComputeRuns(orgId, projectId, principalId),
    finalize: (orgId, runId, principalId): Promise<unknown> => PROJECTS_RUNTIME.coordinator.getComputeResults(orgId, runId, principalId) }) };
})();
const MCP_OAUTH = AUTH_RUNTIME && AUTH?.store ? new McpOAuth({
  gate: AUTH,
  origin: AUTH_RUNTIME.publicOrigin,
  clientAddress: (req) => loginClientAddress(req, AUTH_RUNTIME.trustedProxies),
  emit,
}) : null;
const ASSISTANT_GRANTS = new AssistantGrants();
const ASSISTANT = CONVERSATION_STORE && AUTH?.store
  ? new AssistantService(CONVERSATION_STORE, new ConnectedAssistantModels({
    host: process.env, auth: AUTH.store, subscriptions: ACCOUNT_SUBSCRIPTIONS,
    orgKey: (orgId, vendor) => AUTH.store!.decryptOrgProviderKey(orgId, vendor, SECRET_ENCRYPTION.context),
    active: principalId => Boolean(PROJECTS_RUNTIME?.coordinator.hasActiveRunForPrincipal(principalId) || CONVERSATION_STORE.hasActiveRequestForPrincipal(principalId)),
  })) : null;
function subscriptionInUse(principalId: string): boolean {
  return Boolean(PROJECTS_RUNTIME?.coordinator.hasActiveRunForPrincipal(principalId) || CONVERSATION_STORE?.hasActiveRequestForPrincipal(principalId));
}
const MCP_HOST = new McpHttpHost({
  ...(MCP_OAUTH ? { resourceMetadataUrl: MCP_OAUTH.metadataUrl } : {}),
  resolveCaller: (req): McpCaller | null => {
    if (!AUTH_RUNTIME || !AUTH?.store) return { kind: 'operator' };
    const header = req.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
    if (!match) return null;
    const assistant = ASSISTANT_GRANTS.resolve(match[1]!);
    if (assistant) return { kind: 'principal', ...assistant };
    const resolved = AUTH.store.resolveApiToken(match[1]!);
    if (!resolved) return null;
    const { tokenId, ...viewer } = resolved;
    return { kind: 'principal', viewer, tokenId };
  },
  ...mcpHostWiring(MCP_DEPS),
  allowedHosts: AUTH_RUNTIME
    ? [AUTH_RUNTIME.publicOrigin.host]
    : [`127.0.0.1:${cli.port}`, `localhost:${cli.port}`, `[::1]:${cli.port}`],
  allowedOrigins: AUTH_RUNTIME
    ? [AUTH_RUNTIME.publicOrigin.origin]
    : [`http://127.0.0.1:${cli.port}`, `http://localhost:${cli.port}`, `http://[::1]:${cli.port}`],
  logger: (line) => console.error(`[mcp] ${line}`),
  maxRequestMs: mcpMaxRequestMsFromEnv(),
});
// An operator run started through the MCP is a child of THIS process; a
// generic exit signals it (SIGTERM only, never SIGKILL) so it can close its
// trace. Same handler the stdio server registered.
process.once('exit', signalActiveRunOnExit);

/** What this process can honestly say about watching. Never an aggregate. */
function assayerHealth(): ReturnType<ResidentAssayer['health']> | null {
  return ASSAYER?.health() ?? (EXECUTOR_SOCKET ? executorAssayerHealth(EXECUTOR_SOCKET) : null);
}

function sentinelHealth(): SentinelHealth {
  if (SENTINEL) return SENTINEL.health();
  const reason = !EVENTS ? 'ungated' : 'disabled';
  // Even disarmed, the store can name the watch that IS holding it — a fact,
  // read fresh, not a claim about the world.
  return unarmedSentinelHealth(
    reason,
    'viz-server',
    SENTINEL_BOOTED_AT,
    EVENTS ? peekSentinelWatch(DBS[0]!.path) : null
  );
}


/** Set-Cookie that removes the oauth transaction cookie. */
function clearCookie(name: string, secure: boolean, path = '/'): string {
  return serializeCookie(name, '', { secure, path, maxAgeSeconds: 0 });
}

/**
 * The same-origin avatar URL for a principal, or null when there is none.
 *
 * `?v=` is the content hash, not a timestamp: an unchanged picture keeps the
 * browser cache warm across logins, and a new one changes the URL so the
 * five-minute cache above cannot serve a stale face.
 */
function avatarUrlFor(store: AuthStore, principalId: string): string | null {
  const meta = store.avatarMeta(principalId);
  if (!meta) return null;
  return `/auth/avatar/${encodeURIComponent(principalId)}?v=${meta.etag.slice(0, 16)}`;
}

/**
 * Minimal login page served when the gate is on. The GL client gets a real
 * login view later; this exists so the flow is testable and usable today
 * without shipping an unauthenticated app shell to an unauthenticated
 * browser. English, no external assets, no scripts.
 */
function loginPage(message?: string, invitationToken?: string, selectAccount = false): string {
  const inviteParam = invitationToken ? `&amp;invite=${encodeURIComponent(invitationToken)}` : '';
  const providers = (AUTH_RUNTIME?.providers ?? [])
    .map((p) => `<a class="btn" href="/auth/login?provider=${p.id}${inviteParam}${selectAccount ? '&amp;select_account=1' : ''}">${escapeHtml(p.label)}</a>`)
    .join('');
  const notice = message ? `<p class="msg">${escapeHtml(message)}</p>` : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(AUTH_COPY.pageTitle)}</title>
<meta name="robots" content="noindex, nofollow">
<style>
body{font-family:ui-monospace,monospace;background:#0b0f14;color:#d8e2ec;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#11161d;border:1px solid #223041;border-radius:12px;padding:32px 40px;max-width:420px}
h1{font-size:18px;margin:0 0 4px;color:#7ee0c8}
p.sub{color:#8fa3b8;margin:0 0 20px;font-size:13px}
.btn{display:block;margin:8px 0;padding:10px 14px;border:1px solid #2d4157;border-radius:8px;color:#d8e2ec;text-decoration:none;font-size:14px}
.btn:hover{background:#182230}
.msg{color:#e8b84b;font-size:13px}
</style></head>
<body><div class="card">
<h1>${escapeHtml(AUTH_COPY.brand)}</h1>
<p class="sub">${escapeHtml(AUTH_COPY.signInSubtitle)}</p>
${notice}
${providers}
</div></body></html>`;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const HERE = fileURLToPath(new URL('.', import.meta.url));
const CLIENT_DIR = join(HERE, 'client');

/** What the legal pages state about retention, read from the code and this host's environment. */
const LEGAL_FACTS: LegalFacts = {
  runRetentionDays: RUN_RETENTION_DAYS,
  journalRetentionDays: eventsRetentionDays(),
  sessionDays: SESSION_TTL_MS / 86_400_000,
};

/**
 * The showcase's real crystal (`vite.showcase.config.ts`), versioned by its
 * own content so a deploy never serves a cached old one. Absent in a source
 * checkout and in tests: the pages then keep their static crystal.
 */
const SHOWCASE_ASSETS: ShowcaseAssets = (() => {
  const file = join(CLIENT_DIR, 'showcase-assets', 'atoma-mark.js');
  try {
    const digest = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
    return { markScript: `/showcase-assets/atoma-mark.js?v=${digest}` };
  } catch {
    return { markScript: null };
  }
})();
// Compiled, the shell is the GPU build beside the server. From source (tsx)
// there is no build there: the GPU client's own source shell stands in, as
// the removed MUI client's did until 2026-10-14.
const UI_HTML_PATH = [join(CLIENT_DIR, 'index.html'), join(HERE, 'client-gl', 'index.html')]
  .find((file) => existsSync(file)) ?? join(CLIENT_DIR, 'index.html');
const DEV_UI_URL = (() => {
  const configured = process.env['ATOMA_VIZ_DEV_URL']?.trim();
  if (!configured) return null;
  const parsed = new URL(configured);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('ATOMA_VIZ_DEV_URL must use http or https');
  }
  return parsed;
})();

function assetContentType(file: string): string {
  switch (extname(file)) {
    case '.js':
    case '.mjs':
      return 'text/javascript; charset=utf-8';
    case '.wasm':
      return 'application/wasm';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.webmanifest':
      return 'application/manifest+json; charset=utf-8';
    case '.ico':
      return 'image/x-icon';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

/**
 * A showcase page: its own CSP, and `no-store` on purpose. The service worker
 * keeps every navigation response as its offline copy of `/` unless the
 * response forbids it, and a visitor's story must not become a signed-in
 * member's offline app shell. The data, answers included, is cached on the
 * server for `SHOWCASE_TTL_MS` (a minute).
 */
function sendShowcase(res: import('node:http').ServerResponse, code: number, html: string): void {
  res.writeHead(code, {
    ...SHOWCASE_SECURITY_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    'cache-control': 'no-store',
  });
  res.end(html);
}

function send(
  res: import('node:http').ServerResponse,
  code: number,
  body: string | Buffer,
  type: string,
  cacheControl = 'no-store'
): void {
  res.writeHead(code, {
    'content-type': type,
    'content-length': Buffer.byteLength(body),
    'cache-control': cacheControl,
  });
  res.end(body);
}

function staticCacheControl(path: string): string {
  const name = basename(path);
  if (name === 'sw.js') return 'no-cache';
  if (/[-.][A-Za-z0-9_-]{8,}\.(?:m?js|css)$/.test(name)) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function acceptsBrotli(header: string | undefined): boolean {
  return Boolean(header?.split(',').some((item) => {
    const [encoding, ...parameters] = item.trim().split(';');
    if (encoding?.trim() !== 'br') return false;
    const quality = parameters.find((parameter) => parameter.trim().startsWith('q='));
    return !quality || Number(quality.trim().slice(2)) > 0;
  }));
}

const AUTH_SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
} as const;

/**
 * Headers for the APP SHELL when the gate is on. Unlike the auth pages the
 * shell must run its own scripts, so the CSP pins only what the login-capable
 * page needs pinned: it cannot be framed. Script/style policy stays with the
 * shell itself.
 */
const SHELL_SECURITY_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
} as const;

/**
 * Bounded notice vocabulary the callback may bounce back to the shell.
 * The GL client maps each code to its catalogs; an unknown code renders the
 * generic failure line, so the query parameter is display steering, never
 * markup or free text.
 */
type AuthNoticeCode =
  | 'invalidInvitation'
  | 'invalidState'
  | 'replayedState'
  | 'expiredState'
  | 'providerRefused'
  | 'invalidAuthorizationCode'
  | 'invitationRequired'
  | 'providerFailure'
  | 'githubConnectExpired';

function sendAuthHtml(
  res: import('node:http').ServerResponse,
  code: number,
  body: string,
  headers: import('node:http').OutgoingHttpHeaders = {}
): void {
  res.writeHead(code, {
    ...AUTH_SECURITY_HEADERS,
    ...headers,
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function writeAuthRedirect(
  res: import('node:http').ServerResponse,
  location: string,
  cookies: string | string[]
): void {
  res.writeHead(302, {
    ...AUTH_SECURITY_HEADERS,
    location,
    'set-cookie': cookies,
    'content-length': '0',
    'cache-control': 'no-store',
  });
  res.end();
}

function githubNoticePage(message: string, actions = ''): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Atoma — GitHub</title>
<style>
body{font-family:ui-monospace,monospace;background:#0b0f14;color:#d8e2ec;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#11161d;border:1px solid #223041;border-radius:12px;padding:32px 40px;max-width:420px}
h1{font-size:18px;margin:0 0 12px;color:#7ee0c8}
p{color:#e8b84b;font-size:13px}
a{color:#7ee0c8}
</style></head>
<body><div class="card">
<h1>Atoma</h1>
<p>${escapeHtml(message)}</p>
${actions}
<p><a href="/">Back to Atoma</a></p>
</div></body></html>`;
}

function applyGitHubResult(
  res: import('node:http').ServerResponse,
  result: GitHubHttpResult,
  extraCookies: string[] = []
): void {
  const cookies = [...(result.kind === 'redirect' || result.kind === 'html' ? result.cookies ?? [] : []), ...extraCookies];
  if (result.kind === 'redirect') {
    writeAuthRedirect(res, result.location, cookies);
    return;
  }
  if (result.kind === 'installations') {
    const actions = result.accounts.map(account => {
      const query = new URLSearchParams({ state: result.state, installation_id: account.installationId });
      return `<p><a href="/auth/github/setup?${escapeHtml(query.toString())}">Connect ${escapeHtml(account.accountLogin)}</a></p>`;
    }).join('') + `<p><a href="${escapeHtml(result.installUrl)}">Install on another GitHub account</a></p>`;
    sendAuthHtml(res, 200, githubNoticePage('Choose the GitHub account to connect to this organisation.', actions));
    return;
  }
  if (result.kind === 'html') {
    sendAuthHtml(
      res,
      result.status,
      githubNoticePage(result.body),
      cookies.length > 0 ? { 'set-cookie': cookies } : {}
    );
    return;
  }
  sendJson(res, result.status, result.body);
}

function sameOrigin(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse
): boolean {
  if (!AUTH_RUNTIME) return false;
  if (req.headers.origin === AUTH_RUNTIME.publicOrigin.origin) return true;
  sendJson(res, 403, { error: 'origin mismatch' });
  return false;
}

/** Read a request body, refusing anything past `maxBytes` (413 is the caller's job). */
async function readBodyBounded(
  req: import('node:http').IncomingMessage,
  maxBytes: number
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk as Buffer);
    length += bytes.length;
    if (length > maxBytes) throw new Error('request body too large');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

function sendJson(res: import('node:http').ServerResponse, code: number, obj: unknown): void {
  send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8');
}

/**
 * A POLLED list, answered 304 when the client already holds these exact bytes.
 * The run and project lists are re-fetched every few seconds and rarely change
 * (3 of 84 project-list polls did on 2026-10-14). The validator is a hash of
 * the body, so it can only match the same representation; it is WEAK because
 * the reverse proxy compresses the body and weakens a strong one anyway. The
 * response stays `no-store`: the browser never caches it, the client keeps the
 * validator itself (`client/data-api.ts`), and the service worker still never
 * sees `/api/*`.
 */
function sendJsonRevalidated(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
  obj: unknown
): void {
  const body = JSON.stringify(obj);
  const etag = `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 32)}"`;
  if (ifNoneMatch(req.headers['if-none-match'], etag)) {
    res.writeHead(304, { etag, 'cache-control': 'no-store' });
    res.end();
    return;
  }
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    etag,
  });
  res.end(body);
}

/** RFC 9110 weak comparison of an If-None-Match list against one entity tag. */
function ifNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const opaque = (tag: string) => tag.trim().replace(/^W\//, '');
  return header.split(',').some((tag) => tag.trim() === '*' || opaque(tag) === opaque(etag));
}

function projectReaderQuery(params: URLSearchParams) {
  const raw = Object.fromEntries([...params].filter(([key]) => ['view', 'search', 'limit', 'cursor', 'status'].includes(key)));
  const parsed = runPageInputSchema.safeParse({ ...raw, ...(params.has('limit') ? { limit: Number(params.get('limit')) } : {}) });
  if (!parsed.success) throw new ProjectHttpError(400, 'invalid project reader query', {
    fields: [...new Set(parsed.error.issues.map(issue => issue.path.join('.')))],
  });
  return parsed.data;
}

/** Does a submitted pins body name the host subscription anywhere? */
function namesHostSubscription(pins: unknown): boolean {
  if (!pins || typeof pins !== 'object') return false;
  return Object.values(pins as Record<string, unknown>).some(
    (value) => typeof value === 'string' && isHostSubscriptionSelection(value)
  );
}

/** Does a submitted account pin set name the requester's own subscription? */
function namesPrincipalSubscription(pins: unknown): boolean {
  if (!pins || typeof pins !== 'object') return false;
  return Object.values(pins as Record<string, unknown>).some(
    (value) => typeof value === 'string' && isPrincipalSubscriptionSelection(value)
  );
}

function isAnyAccountSubscriptionSelection(value: string): boolean {
  return isHostSubscriptionSelection(value) || isPrincipalSubscriptionSelection(value);
}

/** The vendors whose personal login a submitted pin set names, so each is checked against its own profile. */
function principalSubscriptionVendors(pins: unknown): Set<string> {
  const vendors = new Set<string>();
  if (!pins || typeof pins !== 'object') return vendors;
  for (const value of Object.values(pins as Record<string, unknown>)) {
    if (typeof value !== 'string') continue;
    const selector = tryParseModelSelector(value);
    if (selector?.mode === 'own') vendors.add(selector.vendor);
  }
  return vendors;
}

/** The tiers a saved pin set arms the subscription on, in tier order. */
function subscriptionTiersOf(pins: { l1: string | null; l2: string | null; l3: string | null }): string[] {
  return (['l1', 'l2', 'l3'] as const).filter((tier) => {
    const value = pins[tier];
    return typeof value === 'string' && isAnyAccountSubscriptionSelection(value);
  });
}

/** Non-secret stored choices, used so switching Claude ↔ ChatGPT is journaled too. */
function subscriptionSelectionsOf(
  pins: { l1: string | null; l2: string | null; l3: string | null }
): Record<string, string> {
  return Object.fromEntries(
    (['l1', 'l2', 'l3'] as const).flatMap((tier) => {
      const value = pins[tier];
      return typeof value === 'string' && isAnyAccountSubscriptionSelection(value)
        ? [[tier, value] as const]
        : [];
    })
  );
}

function listOperatorRunIndex(): VizRunIndexEntry[] {
  if (!existsSync(RUNS_DIR)) return [];
  const indexFile = join(RUNS_DIR, 'index.json');
  // The index is read under the SAME ceiling as the traces it points at
  // (2026-08-27 review, 3.9): nothing prunes it — one row per run for the life
  // of the checkout — so this was the last operator path able to materialise an
  // unbounded document per request.
  //
  // Over the ceiling falls through to the directory scan below, the fallback
  // this code already had for a torn index. That trade is stated rather than
  // pretended away: the scan reads far MORE bytes in total, but one bounded
  // file at a time, so the peak this fix exists to bound is the one that
  // improves. An index that large also means a run corpus that large, where a
  // wrong-but-cheap empty list would be the worse answer.
  const index = readBoundedRunFile(indexFile);
  if (index.ok) {
    try {
      const parsed: unknown = JSON.parse(index.bytes.toString('utf8'));
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (entry): entry is VizRunIndexEntry =>
            Boolean(entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string')
        );
      }
    } catch {
      // fall through to scanning directly
    }
  }
  const files = readdirSync(RUNS_DIR).filter((f) => f.endsWith('.json') && f !== 'index.json');
  const entries: VizRunIndexEntry[] = [];
  for (const f of files) {
    const entry = summarizeTraceFile(join(RUNS_DIR, f));
    if (entry) entries.push(entry);
  }
  return sortRunIndex(entries);
}

function listOrganisationRunIndex(orgId: string, projectId: string | null): VizRunIndexEntry[] {
  if (!PROJECTS_RUNTIME) return [];
  const entries: VizRunIndexEntry[] = [];
  for (const row of PROJECTS_RUNTIME.store.listOrgRunTraces(orgId)) {
    if (projectId !== null && row.projectId !== projectId) continue;
    const summary = summarizeTraceFile(row.file);
    if (!summary) continue;
    entries.push({
      ...summary,
      projectId: row.projectId,
      projectRunId: row.id,
      projectName: row.projectName,
      projectSlug: row.projectSlug,
      ...(row.rerunOf ? { rerunOf: row.rerunOf } : {}),
      ...(row.title ? { title: row.title } : {}),
    });
  }
  return sortRunIndex(entries);
}

function listAllRunIndex(viewer: Viewer, projectId: string | null): VizRunIndexEntry[] {
  if (!PROJECTS_RUNTIME) return [];
  const entries: VizRunIndexEntry[] = [];
  // One receipt per organisation and listing, as the project service audits:
  // per ROW it re-checked the journal hundreds of times for the same answer.
  const audited = new Set<string>();
  for (const row of PROJECTS_RUNTIME.store.listAllRunTraces()) {
    // Filtered BEFORE the audit: one project's list reads one organisation.
    if (projectId !== null && row.projectId !== projectId) continue;
    if (!audited.has(row.orgId)) {
      PROJECTS_RUNTIME.projects.auditRead(viewer, row.orgId, 'runs.index');
      audited.add(row.orgId);
    }
    const summary = summarizeTraceFile(row.file);
    if (!summary) continue;
    entries.push({
      ...summary,
      projectId: row.projectId,
      projectRunId: row.id,
      projectName: row.projectName,
      projectSlug: row.projectSlug,
      ...(row.rerunOf ? { rerunOf: row.rerunOf } : {}),
      ...(row.title ? { title: row.title } : {}),
    });
  }
  return sortRunIndex(entries);
}

/** Every run the viewer may read, newest first; `projectId` keeps one project's. */
function listIndex(viewer: Viewer | null, projectId: string | null = null): VizRunIndexEntry[] {
  // Benchmark and operator runs belong to no project.
  const unassigned = (entries: VizRunIndexEntry[]) =>
    projectId === null ? entries : entries.filter((entry) => entry.projectId === projectId);
  if (AUTH) {
    if (!PROJECTS_RUNTIME || !viewer) return [];
    // The platform admin reads every organisation's project traces.
    return viewer.platformAdmin
      ? sortRunIndex([...listAllRunIndex(viewer, projectId), ...unassigned(BENCHMARK_RUNS.list(true))])
      : listOrganisationRunIndex(viewer.orgId, projectId);
  }
  return sortRunIndex(unassigned([...listOperatorRunIndex(), ...BENCHMARK_RUNS.list(true)]));
}

/**
 * `/api/runs` is PAGED, newest first. The platform admin's unpaged list carried
 * every organisation's runs on every poll (326 runs, 260 KB on 2026-10-14).
 * `projectId` keeps one project's runs, which the run picker shows in full.
 */
const RUN_PAGE_DEFAULT = 50;
const RUN_PAGE_MAX = 200;
function runIndexPage(viewer: Viewer | null, params: URLSearchParams): VizRunIndexPage {
  for (const key of params.keys()) {
    if (key !== 'limit' && key !== 'before' && key !== 'projectId') throw new ProjectHttpError(400, `unknown query parameter ${key}`);
  }
  const limit = params.has('limit') ? Number(params.get('limit')) : RUN_PAGE_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1 || limit > RUN_PAGE_MAX) {
    throw new ProjectHttpError(400, `limit must be an integer from 1 to ${RUN_PAGE_MAX}`);
  }
  const rawBefore = params.get('before');
  const before = rawBefore === null ? null : decodeRunCursor(rawBefore);
  if (rawBefore !== null && !before) throw new ProjectHttpError(400, 'bad cursor');
  const projectId = params.get('projectId');
  if (projectId !== null && (projectId.length === 0 || projectId.length > 200)) throw new ProjectHttpError(400, 'bad project id');
  return pageRunIndex(listIndex(viewer, projectId), limit, before);
}

function resolveRunFile(id: string, viewer: Viewer | null): string | null {
  if (AUTH) {
    if (!PROJECTS_RUNTIME || !viewer) return null;
    return viewer.platformAdmin
      ? PROJECTS_RUNTIME.store.findAnyRunTraceFile(id, (orgId) => PROJECTS_RUNTIME.projects.auditRead(viewer, orgId, 'runs.trace')) ?? BENCHMARK_RUNS.resolve(id, true)
      : PROJECTS_RUNTIME.store.findOrgRunTraceFile(viewer.orgId, id);
  }
  const primary = join(RUNS_DIR, `${id}.json`);
  return existsSync(primary) ? primary : BENCHMARK_RUNS.resolve(id, true);
}

interface RegistryHistoryEntry {
  version: number;
  systemPrompt: string;
  tools: string[];
  params: Record<string, unknown>;
  modifiedBy: string;
  modifiedAt: string;
  reason: string | null;
}

interface RegistryType {
  tier: 1 | 2 | 3;
  rank: AgentRank;
  ordinal: number;
  name: string;
  description: string;
  systemPrompt: string;
  tools: string[];
  elements: Array<{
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
  /** Archived versions, oldest first. Does NOT include the current version. */
  history: RegistryHistoryEntry[];
}

interface RegistrySummary {
  id: string;
  label: string;
  path: string;
  exists: boolean;
  counts: { 1: number; 2: number; 3: number; total: number };
}

function safeParseJson<T>(s: string, fallback: T): T {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function toolNames(toolsJson: string): string[] {
  const parsed = safeParseJson<Array<{ name?: string }>>(toolsJson, []);
  return parsed.map((t) => (typeof t?.name === 'string' ? t.name : '?'));
}

function toolElements(toolsJson: string): RegistryType['elements'] {
  return toolNames(toolsJson).flatMap((tool) => {
    const element = elementForTool(tool);
    return element
      ? [{ tool, number: element.number, name: element.name, symbol: element.symbol }]
      : [];
  });
}

function openReadOnly(path: string): Database.Database {
  return new Database(path, { readonly: true, fileMustExist: true });
}

function countsOf(path: string): { 1: number; 2: number; 3: number; total: number } {
  const zero = { 1: 0, 2: 0, 3: 0, total: 0 };
  if (!existsSync(path)) return zero;
  let db: Database.Database | null = null;
  try {
    db = openReadOnly(path);
    const rows = db
      .prepare(`SELECT tier, COUNT(*) as n FROM atom_types WHERE ${unfoldedRegistryPredicate(db)} GROUP BY tier`)
      .all() as { tier: number; n: number }[];
    const out = { ...zero };
    for (const r of rows) {
      if (r.tier === 1 || r.tier === 2 || r.tier === 3) out[r.tier] = r.n;
    }
    out.total = out[1] + out[2] + out[3];
    return out;
  } catch {
    return zero;
  } finally {
    db?.close();
  }
}

function listRegistries(): RegistrySummary[] {
  return DBS.map((d) => ({
    id: d.id,
    label: d.label,
    path: d.path,
    exists: d.exists && existsSync(d.path),
    counts: countsOf(d.path),
  }));
}

/**
 * Shape a registry summary for its REQUESTER. The store's host path is
 * operator information: the ungated developer and the platform admin read it
 * whole; an organisation member gets the basename only — enough to label the
 * store, nothing about the host's filesystem layout.
 */
function registrySummaryFor(registry: RegistrySummary, viewer: Viewer | null): RegistrySummary {
  if (!AUTH || viewer?.platformAdmin) return registry;
  return { ...registry, path: basename(registry.path) };
}

function dumpRegistry(id: string): { registry: RegistrySummary; types: RegistryType[] } | null {
  const entry = DBS.find((d) => d.id === id);
  if (!entry) return null;
  if (!existsSync(entry.path)) {
    return {
      registry: { id: entry.id, label: entry.label, path: entry.path, exists: false, counts: { 1: 0, 2: 0, 3: 0, total: 0 } },
      types: [],
    };
  }
  const db = openReadOnly(entry.path);
  try {
    // The server creates the product store at startup for skill trust and the
    // ledger; `atom_types` arrives with the first run's bootstrap. Until then
    // the registry is EMPTY, not broken — a 500 here became the client's
    // global error over every view. Any other failure still answers 500.
    if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'atom_types'`).get()) {
      return {
        registry: { id: entry.id, label: entry.label, path: entry.path, exists: true, counts: { 1: 0, 2: 0, 3: 0, total: 0 } },
        types: [],
      };
    }
    const rows = db
      .prepare(`SELECT * FROM atom_types WHERE ${unfoldedRegistryPredicate(db)} ORDER BY tier ASC, ordinal ASC`)
      .all() as Array<{
        tier: number;
        ordinal: number;
        name: string;
        description: string;
        system_prompt: string;
        tools_json: string;
        params_json: string;
        created_by: string;
        created_at: string;
        version: number;
        successes: number;
        failures: number;
      }>;

    const versions = db
      .prepare(
        `SELECT tier, ordinal, version, system_prompt, tools_json, params_json, modified_by, modified_at, reason FROM atom_type_versions WHERE ${unfoldedRegistryPredicate(db)} ORDER BY version ASC`
      )
      .all() as Array<{
        tier: number;
        ordinal: number;
        version: number;
        system_prompt: string;
        tools_json: string;
        params_json: string;
        modified_by: string;
        modified_at: string;
        reason: string | null;
      }>;

    const histByKey = new Map<string, RegistryHistoryEntry[]>();
    for (const v of versions) {
      const key = `${v.tier}:${v.ordinal}`;
      const arr = histByKey.get(key) ?? [];
      arr.push({
        version: v.version,
        systemPrompt: v.system_prompt,
        tools: toolNames(v.tools_json),
        params: safeParseJson<Record<string, unknown>>(v.params_json, {}),
        modifiedBy: v.modified_by,
        modifiedAt: v.modified_at,
        reason: v.reason,
      });
      histByKey.set(key, arr);
    }

    const types: RegistryType[] = rows.map((r) => ({
      tier: r.tier as 1 | 2 | 3,
      rank: taxonomyForTier(r.tier as 1 | 2 | 3).rank,
      ordinal: r.ordinal,
      name: r.name,
      description: r.description,
      systemPrompt: r.system_prompt,
      tools: toolNames(r.tools_json),
      elements: toolElements(r.tools_json),
      params: safeParseJson<Record<string, unknown>>(r.params_json, {}),
      createdBy: r.created_by,
      createdAt: r.created_at,
      version: r.version,
      successes: r.successes ?? 0,
      failures: r.failures ?? 0,
      history: histByKey.get(`${r.tier}:${r.ordinal}`) ?? [],
    }));

    const counts = { 1: 0, 2: 0, 3: 0, total: types.length };
    for (const t of types) counts[t.tier]++;
    return {
      registry: { id: entry.id, label: entry.label, path: entry.path, exists: true, counts },
      types,
    };
  } finally {
    db.close();
  }
}

interface SkillNamespaceSummary {
  /**
   * The stored namespace key — an atom id since T4. Clients pass it back on
   * /api/skills/:l1Name, so it must stay the key and not the label.
   */
  l1Name: string;
  /**
   * Display label for that key, resolved from the atom store. Falls back to
   * the key itself when the atom is gone, which is what an orphaned namespace
   * should look like rather than a crash.
   */
  l1Label: string;
  count: number;
}

interface SkillSummary {
  id: string;
  description: string;
  whenToUse: string;
  kind: 'llm' | 'script';
  language?: 'node' | 'python' | 'bash';
  successes: number;
  failures: number;
  updatedAt: string;
}

/**
 * List the L1 namespaces that have at least one skill on disk. The viz UI
 * uses this for the top-level "Skills" tab to render a per-L1 breakdown
 * before drilling into individual recipes. Returns an empty array if the
 * skills root doesn't exist (fresh repo / skills feature off).
 */
function listSkillNamespaces(): SkillNamespaceSummary[] {
  if (!existsSync(SKILLS_DIR)) return [];
  const out: SkillNamespaceSummary[] = [];
  for (const entry of readdirSync(SKILLS_DIR)) {
    const p = join(SKILLS_DIR, entry);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    if (!/^[A-Za-z0-9._-]+$/.test(entry)) continue;
    let count = 0;
    try {
      count = skillRegistry.loadFor(entry).length;
    } catch {
      count = 0;
    }
    if (count > 0) out.push({ l1Name: entry, l1Label: displayNameForAtomId(entry) ?? entry, count });
  }
  // Sorted by the LABEL: the list is read by humans, and sorting by an
  // opaque id would shuffle the Skills tab into an arbitrary order.
  out.sort((a, b) => a.l1Label.localeCompare(b.l1Label));
  return out;
}

function listSkillsForL1(l1Name: string): SkillSummary[] {
  const skills = skillRegistry.loadFor(resolveSkillNamespace(l1Name));
  return skills.map((s) => ({
    id: s.id,
    description: s.description,
    whenToUse: s.whenToUse,
    kind: s.kind,
    ...(s.language ? { language: s.language } : {}),
    successes: s.successes,
    failures: s.failures,
    updatedAt: s.updatedAt,
  }));
}

/**
 * The kept identity an absorbed atom id folded into, from whichever exposed
 * registry records the merge. Null when no registry knows the fold.
 */
function keptNamespaceFor(absorbedAtomId: string): string | null {
  for (const reg of listRegistries()) {
    if (!reg.exists) continue;
    let db: Database.Database | null = null;
    try {
      db = new Database(reg.path, { readonly: true, fileMustExist: true });
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='atom_id_merges'").get()) continue;
      const row = db.prepare('SELECT kept_atom_id FROM atom_id_merges WHERE absorbed_atom_id = ?').get(absorbedAtomId) as
        | { kept_atom_id: string }
        | undefined;
      if (row) return row.kept_atom_id;
    } catch {
      /* unreadable registry — try the next one */
    } finally {
      db?.close();
    }
  }
  return null;
}

/**
 * Follow atom_id_merges to the namespace a request's identity reads under NOW.
 * A trace or bookmark carries the identity an atom HAD when the skill was
 * learned; once the registry fold absorbed that identity, the recipes moved
 * under the kept one and the historical URL dangles. Traces stay byte-honest,
 * so the typed viz boundary resolves the alias rather than asking history to
 * be rewritten. Chain-follows (A→B→C) behind a seen-set; an id with no folder
 * and no merge row is returned unchanged so the caller answers its ordinary
 * not-found.
 */
function resolveSkillNamespace(requested: string): string {
  if (existsSync(join(SKILLS_DIR, requested))) return requested;
  const seen = new Set([requested]);
  let current = requested;
  for (;;) {
    const kept = keptNamespaceFor(current);
    if (!kept || seen.has(kept)) return current;
    seen.add(kept);
    if (existsSync(join(SKILLS_DIR, kept))) return kept;
    current = kept;
  }
}

/**
 * Tools the named atom declares, read from whichever exposed registry holds
 * it. Needed to judge a skill body's scope; absent DB → empty, which makes
 * the shareability check skip its tool findings rather than invent them.
 */
/** Resolve a namespace key back to the molecule's display name. */
function displayNameForAtomId(atomId: string): string | null {
  const published = skillRegistry.namespaceInfo(atomId);
  if (published) return published.name;
  for (const reg of listRegistries()) {
    if (!reg.exists) continue;
    let db: Database.Database | null = null;
    try {
      db = new Database(reg.path, { readonly: true, fileMustExist: true });
      const row = db.prepare(`SELECT name FROM atom_types WHERE ${unfoldedRegistryPredicate(db)} AND atom_id = ?`).get(atomId) as
        | { name: string }
        | undefined;
      if (row) return row.name;
    } catch {
      /* unreadable registry — try the next one */
    } finally {
      db?.close();
    }
  }
  return null;
}

/**
 * A skill's ledger entity is `<atom-id>/<skill-id>`: its namespace is the
 * owning molecule's STABLE id, which no reader recognises on sight. The
 * display name rides BESIDE it as `owner`, resolved here at the typed
 * boundary and never written back — ledger rows stay byte-honest, and
 * `ledger check` keys on them. One lookup per distinct namespace; an id no
 * registry knows keeps its raw entity alone.
 */
function labelLedgerOwners(events: readonly LedgerEvent[]): (LedgerEvent & { owner?: string })[] {
  const names = new Map<string, string | null>();
  return events.map((event) => {
    const slash = event.entity.indexOf('/');
    // A namespace-wide `skill-drop` names the namespace alone.
    const namespace =
      slash > 0 ? event.entity.slice(0, slash) : event.kind.startsWith('skill-') ? event.entity : null;
    if (!namespace) return event;
    if (!names.has(namespace)) names.set(namespace, displayNameForAtomId(namespace));
    const owner = names.get(namespace);
    return owner && owner !== namespace ? { ...event, owner } : event;
  });
}

function toolNamesForAtomId(atomName: string): string[] {
  const published = skillRegistry.namespaceInfo(atomName);
  if (published) return published.tools;
  for (const reg of listRegistries()) {
    if (!reg.exists) continue;
    let db: Database.Database | null = null;
    try {
      db = new Database(reg.path, { readonly: true, fileMustExist: true });
      const row = db.prepare(`SELECT tools_json FROM atom_types WHERE ${unfoldedRegistryPredicate(db)} AND atom_id = ?`).get(atomName) as
        | { tools_json: string }
        | undefined;
      if (row) return (JSON.parse(row.tools_json) as { name: string }[]).map((t) => t.name);
    } catch {
      /* unreadable registry — try the next one */
    } finally {
      db?.close();
    }
  }
  return [];
}

function getSkillById(
  l1Name: string,
  skillId: string
): (SkillSummary & { body: string; shareability: ShareAssessment }) | null {
  // The namespace is resolved ONCE and drives every lookup below: the body
  // lives under the kept identity, and so do the declared tools the
  // shareability check judges the body against — an absorbed id has neither
  // its folder nor its registry row anymore.
  const namespace = resolveSkillNamespace(l1Name);
  const skills = skillRegistry.loadFor(namespace);
  const found = skills.find((s) => s.id === skillId);
  if (!found) return null;
  return {
    id: found.id,
    description: found.description,
    whenToUse: found.whenToUse,
    kind: found.kind,
    ...(found.language ? { language: found.language } : {}),
    successes: found.successes,
    failures: found.failures,
    updatedAt: found.updatedAt,
    body: found.body,
    // The cross-org review criterion, at the point where a human actually
    // reads a skill. Same data as `npm run skills -- review`; surfacing the
    // verdict here follows the viz's own rule that a card should show the
    // DECISION, not just the artefact.
    shareability: assessShareability({ skill: found, ownerToolNames: toolNamesForAtomId(namespace) }),
  };
}

/** Decode an untrusted URL path component without letting a malformed `%`
 * escape the request handler and terminate the whole viz process. */
function decodePathComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

const server = createServer((req, res) => {
  if (TRAFFIC) observePlatformRequest(TRAFFIC, req, res);
  void handle(req, res).catch((error: unknown) => {
    console.error('[viz] request failed', error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'internal server error' });
    } else if (!res.writableEnded) {
      res.destroy();
    }
  });
});

if (!EXECUTOR_MODE) process.once('SIGTERM', () => {
  // Rotating credentials must commit before this web process disappears.
  // New exchanges are refused; already-running exchanges finish in place.
  server.close();
  void quiesceStoreMutexes().finally(() => process.exit(0));
});

let COMPUTE_GATEWAY: ReturnType<typeof attachComputeGateway> | null = null;
function attachComputeRuntime(target: import('node:http').Server, privateUnix = false): void {
COMPUTE_GATEWAY = COMPUTE ? attachComputeGateway(target, COMPUTE.devices, () => {},
  AUTH_RUNTIME!.trustedProxies, () => !deploymentPaused(process.env) && !peekDeploymentPending() &&
    (!EXECUTOR_MODE || executorSelected(EXECUTOR_SOCKET!, EXECUTOR_OWN_SOCKET!)), (orgId, execution, action) => {
    const run = PROJECTS_RUNTIME!.store.getProjectRun(orgId, execution.runId);
    if (!run || run.executionTarget.kind !== 'customer-device') throw new Error('Compute run unavailable');
    if (action === 'pause') PROJECTS_RUNTIME!.coordinator.pause(run);
    else PROJECTS_RUNTIME!.coordinator.cancel(orgId, run.projectRunId);
  }, privateUnix ? { trustedUnixProxy: true,
    connected: session => recordComputeExecutor(DBS[0]!.path, session, EXECUTOR_OWN_SOCKET!),
    resumeSocket: request => computeResumeSocket(DBS[0]!.path, request.session, EXECUTOR_OWN_SOCKET!, process.env['ATOMA_EXECUTOR_COMPUTE_SOCKET']),
  } : undefined) : null;
computeDispatcher.current = COMPUTE && COMPUTE_GATEWAY ? new ComputeDispatcher({
  devices: COMPUTE.devices, journal: ComputeDispatchStore.open(DBS[0]!.path),
  connectionFor: session => COMPUTE_GATEWAY!.connectionFor(session),
  resources: COMPUTE_RUN_RESOURCES,
}) : undefined;
computePreviewRuntime.current = COMPUTE && COMPUTE_GATEWAY && PROJECTS_RUNTIME ? new ComputePreviewController({
  devices: COMPUTE.devices, projects: PROJECTS_RUNTIME.store,
  connectionFor: session => COMPUTE_GATEWAY!.connectionFor(session),
  unavailable: (orgId, runId, generation) => PREVIEW_RUNTIME?.manager.remoteUnavailable(orgId, runId, generation),
  openEgress: previewEgressOpen(process.env),
}) : undefined;
}
if (!EXECUTOR_SOCKET) attachComputeRuntime(server);
else if (!EXECUTOR_MODE && COMPUTE && PROJECTS_RUNTIME) {
  computePreviewRuntime.current = new ExecutorComputePreview(DBS[0]!.path, PROJECTS_RUNTIME.store, COMPUTE.devices);
}
server.once('close', () => COMPUTE_GATEWAY?.close());
process.once('exit', () => COMPUTE_GATEWAY?.close());

const LOGIN_RATE_WINDOW_MS = 60_000;
const LOGIN_RATE_MAX = 20;
const LOGIN_RATE_MAX_BUCKETS = 1_024;
const loginRate = new BoundedFixedWindowRateLimiter(
  LOGIN_RATE_MAX,
  LOGIN_RATE_WINDOW_MS,
  LOGIN_RATE_MAX_BUCKETS
);

function acceptLoginAttempt(
  req: import('node:http').IncomingMessage,
  trustedProxies: TrustedProxySnapshot
): { accepted: boolean; retryAfterSeconds: number } {
  return loginRate.attempt(loginClientAddress(req, trustedProxies));
}

function authProvider(id: string): ProviderConfig | null {
  return AUTH_RUNTIME?.providers.find((provider) => provider.id === id) ?? null;
}

function invitationTokenFrom(value: string | null): string | null {
  return isInvitationToken(value) ? value : null;
}

function methodAllowed(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
): boolean {
  if (req.method === method) return true;
  res.writeHead(405, { allow: method, 'content-length': '0', 'cache-control': 'no-store' });
  res.end();
  return false;
}

async function handle(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
  let url: URL;
  try {
    // Host and the request-target are both untrusted wire input. A fixed base
    // prevents an invalid Host header from becoming URL syntax; the catch
    // contains invalid absolute/network-path request targets.
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    sendJson(res, 400, { error: 'bad request URL' });
    return;
  }
  const pathname = url.pathname;

  // The host creates this marker before taking the run lease. Reads stay up
  // while a deployment drains, but no new durable write, run or preview may
  // enter the gap between the preflight and systemd stopping this generation.
  // `/mcp` is the exception: every MCP message is a POST, and the host serves
  // the ones that start nothing (a read, a listing, a task's status) and
  // answers the rest with this same 503 (`src/mcp/frozen.ts`).
  const frozen = requestWaitsForDeployment(req.method, pathname);
  if (frozen && pathname !== '/mcp') {
    res.setHeader('retry-after', '30');
    // An OAuth endpoint answers in RFC 6749's vocabulary: a client parsed the
    // free-text body as a server_error, and the v1 SDK then fell back to a
    // fresh interactive authorization, itself frozen. temporarily_unavailable
    // is retried with the refresh token kept.
    sendJson(res, 503, pathname.startsWith('/oauth/')
      ? { error: 'temporarily_unavailable', error_description: 'deployment in progress; retry shortly' }
      : { error: 'deployment in progress; retry this request shortly' });
    return;
  }

  if (COMPUTE && await COMPUTE.http.handle(req, res, url)) return;
  if (MCP_OAUTH && await MCP_OAUTH.handle(req, res, url)) return;

  if (pathname === '/mcp') {
    await MCP_HOST.handle(req, res, { frozen });
    return;
  }

  if (pathname === '/webhooks/github') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!PROJECTS_RUNTIME?.githubConfig) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    applyGitHubResult(
      res,
      await handleGitHubWebhook({
        req,
        store: PROJECTS_RUNTIME.githubStore,
        config: PROJECTS_RUNTIME.githubConfig,
        events: emit,
        onPush: push => observeRepositoryPush(push, {
          appSlug: PROJECTS_RUNTIME.githubConfig!.appSlug, store: PROJECTS_RUNTIME.store, events: emit,
          installationOrg: id => PROJECTS_RUNTIME.githubStore.getInstallation(id)?.orgId ?? null,
          movedSince: (org, project, since) => EVENTS?.repositoryMovedSince(org, project, since) ?? false,
        }),
      })
    );
    return;
  }

  // ------------------------------------------------------------- auth flow
  // The read-only capability probe stays available when the gate is off so
  // the shared GPU client can distinguish that normal state without causing
  // a browser-console 404. Every mutating/authentication route remains absent.
  if (!AUTH && pathname === '/auth/whoami') {
    if (!methodAllowed(req, res, 'GET')) return;
    sendJson(res, 200, { enabled: false, authenticated: false });
    return;
  }

  if (AUTH) {
    const authStore = AUTH.store;
    if (!authStore || !AUTH_RUNTIME) throw new Error('authentication runtime is incomplete');

    if (pathname === '/auth/login') {
      if (!methodAllowed(req, res, 'GET')) return;
      const selectAccount = url.searchParams.get('select_account') === '1';
      // An account switch already knows what it wants: it has just dropped a
      // session and asks the provider to offer its accounts. With a single
      // provider configured the selector below would be one button and one
      // pointless click, so the switch goes straight through. The plain
      // arrival keeps the page: the GL shell is the login for a browser with
      // JavaScript, and this is the no-JS fallback that must stay readable.
      const soleProvider =
        selectAccount && AUTH_RUNTIME.providers.length === 1 ? AUTH_RUNTIME.providers[0]!.id : '';
      const providerId = url.searchParams.get('provider') ?? soleProvider;
      const rawInvitation = url.searchParams.get('invite');
      const invitationToken = invitationTokenFrom(rawInvitation);
      if (rawInvitation && !invitationToken) {
        writeAuthRedirect(res, '/?authNotice=invalidInvitation', []);
        return;
      }
      if (!providerId) {
        sendAuthHtml(res, 200, loginPage(undefined, invitationToken ?? undefined, selectAccount));
        return;
      }
      const provider = authProvider(providerId);
      if (!provider) {
        sendJson(res, 400, { error: 'unknown provider', provider: providerId });
        return;
      }
      const rate = acceptLoginAttempt(req, AUTH_RUNTIME.trustedProxies);
      if (!rate.accepted) {
        // The refusal itself is the event. The client address is the limiter's
        // bucket key and stays OUT of the journal: it is a network identifier
        // for a request nobody has authenticated, and the audit surface is
        // read by an operator, not by an abuse pipeline.
        emit({
          kind: 'auth.rate_limited',
          actorType: 'system',
          summary: `Login attempts rate-limited for provider ${provider.id}`,
          detail: { provider: provider.id, retryAfterSeconds: rate.retryAfterSeconds },
        });
        res.writeHead(429, {
          ...AUTH_SECURITY_HEADERS,
          'retry-after': String(rate.retryAfterSeconds),
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify({ error: 'too many login attempts' }));
        return;
      }

      const state = newState();
      const pkce = newPkcePair();
      try {
        authStore.createOauthState({
          state,
          provider: provider.id,
          codeVerifier: pkce.verifier,
          invitationHash: invitationToken ? sha256Hex(invitationToken) : null,
          ttlMs: OAUTH_TX_TTL_MS,
        });
      } catch (error) {
        if (error instanceof TooManyPendingOauthStatesError) {
          emit({
            kind: 'auth.state_flood',
            actorType: 'system',
            summary: 'Pending OAuth transaction ceiling reached; login refused',
            detail: { provider: provider.id },
          });
          sendJson(res, 429, { error: 'too many pending login transactions' });
          return;
        }
        throw error;
      }
      const target = buildAuthorizeUrl({
        provider,
        redirectUri: AUTH_RUNTIME.redirectUri,
        state,
        codeChallenge: pkce.challenge,
        selectAccount,
      });
      writeAuthRedirect(
        res,
        target,
        serializeCookie(OAUTH_TX_COOKIE, state, {
          secure: AUTH_RUNTIME.secureCookies,
          path: '/auth',
          maxAgeSeconds: OAUTH_TX_TTL_MS / 1000,
        })
      );
      return;
    }

    if (pathname === '/auth/callback') {
      if (!methodAllowed(req, res, 'GET')) return;
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const errorParam = url.searchParams.get('error');
      const txCookies = parseCookieHeader(req.headers.cookie).filter((cookie) => cookie.name === authCookieName(OAUTH_TX_COOKIE, AUTH_RUNTIME.secureCookies));
      const txCookie = txCookies.length === 1 ? txCookies[0]!.value : null;
      // Login failures land back on the APP SHELL's arrival gate with a
      // bounded notice code — the GL welcome renders the message from its
      // catalogs. The old-school server HTML page is reserved for the no-JS
      // fallback at /auth/login; a redirected browser flow never sees it.
      const fail = (notice: AuthNoticeCode): void => {
        writeAuthRedirect(res, `/?authNotice=${notice}`, [
          clearCookie(OAUTH_TX_COOKIE, AUTH_RUNTIME.secureCookies, '/auth'),
        ]);
      };

      const viewer = AUTH.resolve(req);
      if (
        viewer &&
        PROJECTS_RUNTIME?.githubConfig &&
        PROJECTS_RUNTIME.githubClient &&
        isGitHubConnectState(state) &&
        PROJECTS_RUNTIME.githubStore.hasPendingConnectState(state)
      ) {
        if (!txCookie || txCookie !== state) {
          fail('githubConnectExpired');
          return;
        }
        const tx = authStore.consumeOauthState(state);
        const provider = tx ? authProvider(tx.provider) : null;
        if (!tx || !provider || provider.id !== 'github') {
          fail('githubConnectExpired');
          return;
        }
        if (errorParam) {
          fail('providerRefused');
          return;
        }
        if (!isAuthorizationCode(code)) {
          fail('invalidAuthorizationCode');
          return;
        }
        applyGitHubResult(
          res,
          await completeGitHubUserCallback({
            viewer,
            github: PROJECTS_RUNTIME.githubStore,
            config: PROJECTS_RUNTIME.githubConfig,
            provider,
            redirectUri: AUTH_RUNTIME.redirectUri,
            state,
            code,
            codeVerifier: tx.codeVerifier,
            installationId: url.searchParams.get('installation_id'),
            client: PROJECTS_RUNTIME.githubClient,
            homePath: url.searchParams.get('installation_id') ? '/' : '/auth/github/connect',
            events: emit,
          }),
          [clearCookie(OAUTH_TX_COOKIE, AUTH_RUNTIME.secureCookies, '/auth')]
        );
        return;
      }

      if (!isOauthState(state)) {
        fail('invalidState');
        return;
      }
      if (!txCookie || txCookie !== state) {
        fail('replayedState');
        return;
      }
      const tx = authStore.consumeOauthState(state);
      const provider = tx ? authProvider(tx.provider) : null;
      if (!tx || !provider) {
        fail('expiredState');
        return;
      }
      if (errorParam) {
        fail('providerRefused');
        return;
      }
      if (!isAuthorizationCode(code)) {
        fail('invalidAuthorizationCode');
        return;
      }

      try {
        const tokens = await exchangeCode({
          provider,
          redirectUri: AUTH_RUNTIME.redirectUri,
          code,
          codeVerifier: tx.codeVerifier,
        });
        const identity = await fetchProviderIdentity({ provider, accessToken: tokens.accessToken });
        const outcome = authStore.completeLogin(
          {
            provider: provider.id,
            subject: identity.subject,
            displayName: identity.displayName,
            email: identity.email,
            emailVerified: identity.emailVerified,
          },
          tx.invitationHash
        );
        if (!outcome) {
          fail('invitationRequired');
          return;
        }
        // The two admission facts, journaled where the outcome is known and
        // nowhere else. `createdOrganisation` and `joinedOrganisation` are
        // exclusive by construction in `completeLogin`, so at most one of
        // these fires per login.
        if (outcome.createdOrganisation) {
          emit({
            kind: 'org.created',
            actorType: 'principal',
            actorId: outcome.viewer.principalId,
            orgId: outcome.viewer.orgId,
            summary: `New organisation "${eventLabel(outcome.viewer.orgName)}" founded by its first login`,
            detail: {
              provider: provider.id,
              role: outcome.viewer.role,
              orgName: eventLabel(outcome.viewer.orgName),
            },
          });
        } else if (outcome.joinedOrganisation) {
          emit({
            kind: 'org.member_joined',
            actorType: 'principal',
            actorId: outcome.viewer.principalId,
            orgId: outcome.viewer.orgId,
            summary: `${eventLabel(outcome.viewer.displayName)} joined "${eventLabel(outcome.viewer.orgName)}" by invitation`,
            detail: {
              provider: provider.id,
              role: outcome.viewer.role,
              member: eventLabel(outcome.viewer.displayName),
              orgName: eventLabel(outcome.viewer.orgName),
            },
          });
        }
        // Provider picture, downloaded ONCE per source URL and stored as
        // bytes. Fail-open in every direction: a refused, oversized or
        // non-image response leaves the account on its procedural orb and the
        // login continues. Re-downloading only when the URL changed keeps
        // every subsequent sign-in free of an outbound request.
        if (identity.avatarUrl) {
          try {
            const existing = authStore.avatarMeta(outcome.viewer.principalId);
            if (existing?.sourceUrl !== identity.avatarUrl) {
              const image = await fetchAvatarImage(identity.avatarUrl);
              if (image) {
                authStore.saveAvatar({
                  principalId: outcome.viewer.principalId,
                  mime: image.mime,
                  bytes: image.bytes,
                  sourceUrl: identity.avatarUrl,
                });
              }
            }
          } catch (error) {
            console.error('[viz auth] avatar import failed', error);
          }
        }
        if (
          provider.id === 'github' &&
          PROJECTS_RUNTIME?.githubConfig &&
          tokens.accessTokenExpiresInSeconds
        ) {
          try {
            const runtime = PROJECTS_RUNTIME;
            await runtime.githubStore.serializeUserToken(outcome.viewer.principalId, async () => persistGitHubUserTokens({
              github: runtime.githubStore,
              config: runtime.githubConfig!,
              principalId: outcome.viewer.principalId,
              githubSubject: identity.subject,
              tokens,
            }));
          } catch (error) {
            console.error('[viz github] failed to persist login tokens', error);
          }
        }
        const issued = issueSession(authStore, outcome.viewer, { secure: AUTH_RUNTIME.secureCookies });
        const mcpReturn = MCP_OAUTH?.loginReturn(req);
        const computeReturn = COMPUTE?.http.loginReturn(req);
        writeAuthRedirect(res, computeReturn?.location ?? mcpReturn?.location ?? '/', [
          issued.setCookie,
          ...(mcpReturn ? [mcpReturn.cookie] : []),
          ...(computeReturn ? [computeReturn.cookie] : []),
          clearCookie(OAUTH_TX_COOKIE, AUTH_RUNTIME.secureCookies, '/auth'),
        ]);
      } catch (error) {
        console.error('[viz auth] provider login failed', error);
        fail('providerFailure');
      }
      return;
    }

    if (pathname === '/auth/logout') {
      if (!methodAllowed(req, res, 'POST')) return;
      if (req.headers.origin !== AUTH_RUNTIME.publicOrigin.origin) {
        sendJson(res, 403, { error: 'origin mismatch' });
        return;
      }
      const candidates = logoutSessionCandidatesFromCookieHeader(req.headers.cookie, AUTH_RUNTIME.secureCookies);
      if (candidates.overflow) {
        sendJson(res, 431, { error: 'too many session cookie candidates' });
        return;
      }
      if (candidates.tokens.length > 0) {
        const principals = candidates.tokens.map(token => authStore.resolveSession(token)?.principalId).filter(Boolean);
        const hosting = await hostingRuntime();
        for (const principal of principals) hosting?.gateway.claims.revokePrincipal(principal!);
        authStore.revokeSessions(candidates.tokens);
      }
      writeAuthRedirect(res, '/', [
        retireSessionCookie({ secure: AUTH_RUNTIME.secureCookies }),
        clearCookie(OAUTH_TX_COOKIE, AUTH_RUNTIME.secureCookies, '/auth'),
      ]);
      return;
    }

    if (pathname === '/auth/whoami') {
      if (!methodAllowed(req, res, 'GET')) return;
      const viewer = AUTH.resolve(req);
      if (!viewer) {
        // 200, not 401: the app shell IS the login surface now, and this
        // capability probe tells it which providers to offer on the arrival
        // gate. A 401 here would bounce the client into a redirect loop.
        sendJson(res, 200, {
          enabled: true,
          authenticated: false,
          providers: AUTH_RUNTIME.providers.map((provider) => ({
            id: provider.id,
            label: provider.label,
          })),
          // The arrival gate links the operator's legal pages only where
          // they are served, so no other deployment shows a dead link.
          legal: servesLegalPages(AUTH_RUNTIME.publicOrigin),
        });
        return;
      }
      const organisations = authStore.listOrganisationsForPrincipal(viewer.principalId);
      sendJson(res, 200, {
        enabled: true,
        authenticated: true,
        // Already visible to this browser through the avatar URL and the org
        // member list; the client needs it as the seed for the fallback orb so
        // an account without a picture still gets colours of its own.
        principalId: viewer.principalId,
        displayName: viewer.displayName,
        // Whether the name still belongs to the provider. The account page
        // labels an imported name; a user-owned one is never re-synchronised.
        displayNameSource: viewer.displayNameSource,
        orgName: viewer.orgName,
        role: viewer.role,
        platformAdmin: viewer.platformAdmin,
        // Same-origin URL, versioned by the content hash so a changed picture
        // busts the browser cache and an unchanged one stays cached.
        avatarUrl: avatarUrlFor(authStore, viewer.principalId),
        activeOrganisation: {
          id: viewer.orgId,
          name: viewer.orgName,
          role: viewer.role,
        },
        organisations: organisations.map((organisation) => ({
          id: organisation.orgId,
          name: organisation.orgName,
          role: organisation.role,
        })),
        providers: AUTH_RUNTIME.providers.map((provider) => ({ id: provider.id, label: provider.label })),
      });
      return;
    }

    const organisationActivation = pathname.match(
      /^\/auth\/organisations\/([^/]+)\/activate$/
    );
    if (organisationActivation) {
      if (!methodAllowed(req, res, 'POST')) return;
      if (req.headers.origin !== AUTH_RUNTIME.publicOrigin.origin) {
        sendJson(res, 403, { error: 'origin mismatch' });
        return;
      }
      const orgId = decodePathComponent(organisationActivation[1]!);
      if (!orgId || !/^[A-Za-z0-9-]{1,128}$/.test(orgId)) {
        sendJson(res, 400, { error: 'invalid organisation id' });
        return;
      }
      const token = sessionTokenFromCookieHeader(req.headers.cookie, AUTH_RUNTIME.secureCookies);
      if (!token) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      const activated = authStore.setSessionOrganisation(token, orgId);
      if (!activated) {
        sendJson(res, 403, { error: 'organisation membership required' });
        return;
      }
      sendJson(res, 200, {
        activeOrganisation: {
          id: activated.orgId,
          name: activated.orgName,
          role: activated.role,
        },
      });
      return;
    }

    if (pathname === '/auth/github/connect') {
      if (!methodAllowed(req, res, 'GET')) return;
      const viewer = AUTH.resolve(req);
      if (!viewer) {
        sendJson(res, 401, { error: GITHUB_COPY.authenticationRequired });
        return;
      }
      if (!PROJECTS_RUNTIME?.githubConfig || !PROJECTS_RUNTIME.githubClient || !PROJECTS_RUNTIME.resolveUserAccessToken) {
        sendJson(res, 503, { error: GITHUB_COPY.notConfigured });
        return;
      }
      applyGitHubResult(
        res,
        await prepareGitHubConnect({
          viewer,
          github: PROJECTS_RUNTIME.githubStore,
          config: PROJECTS_RUNTIME.githubConfig,
          // Send an admin with no stored GitHub authorization to acquire one
          // first: the setup callback cannot verify the installation without
          // their token, and a flow whose callback cannot verify must not
          // start. Passing the path is what arms that hop.
          authorizePath: '/auth/github/authorize',
          client: PROJECTS_RUNTIME.githubClient,
          resolveUserAccessToken: PROJECTS_RUNTIME.resolveUserAccessToken,
        })
      );
      return;
    }

    if (pathname === '/auth/github/setup') {
      if (!methodAllowed(req, res, 'GET')) return;
      const viewer = AUTH.resolve(req);
      if (!viewer) {
        sendAuthHtml(res, 401, githubNoticePage(GITHUB_COPY.authenticationRequired));
        return;
      }
      if (
        !PROJECTS_RUNTIME?.githubConfig ||
        !PROJECTS_RUNTIME.githubClient ||
        !PROJECTS_RUNTIME.resolveUserAccessToken
      ) {
        sendAuthHtml(res, 503, githubNoticePage(GITHUB_COPY.notConfigured));
        return;
      }
      applyGitHubResult(
        res,
        await completeGitHubSetup({
          viewer,
          github: PROJECTS_RUNTIME.githubStore,
          client: PROJECTS_RUNTIME.githubClient,
          state: url.searchParams.get('state'),
          installationId: url.searchParams.get('installation_id'),
          setupAction: url.searchParams.get('setup_action'),
          resolveUserAccessToken: PROJECTS_RUNTIME.resolveUserAccessToken,
          homePath: '/',
          events: emit,
        })
      );
      return;
    }

    if (pathname === '/auth/github/authorize') {
      if (!methodAllowed(req, res, 'GET')) return;
      const viewer = AUTH.resolve(req);
      if (!viewer) {
        sendJson(res, 401, { error: GITHUB_COPY.authenticationRequired });
        return;
      }
      const githubProvider = authProvider('github');
      if (!PROJECTS_RUNTIME?.githubConfig || !githubProvider) {
        sendJson(res, 503, { error: GITHUB_COPY.notConfigured });
        return;
      }
      try {
        applyGitHubResult(
          res,
          startGitHubUserAuthorize({
            viewer,
            github: PROJECTS_RUNTIME.githubStore,
            provider: githubProvider,
            redirectUri: AUTH_RUNTIME.redirectUri,
            createOauthState: (state, codeVerifier) => {
              authStore.createOauthState({
                state,
                provider: githubProvider.id,
                codeVerifier,
                invitationHash: null,
                ttlMs: OAUTH_TX_TTL_MS,
              });
            },
            serializeOauthCookie: (state) =>
              serializeCookie(OAUTH_TX_COOKIE, state, {
                secure: AUTH_RUNTIME.secureCookies,
                path: '/auth',
                maxAgeSeconds: OAUTH_TX_TTL_MS / 1000,
              }),
          })
        );
      } catch (error) {
        if (error instanceof TooManyPendingOauthStatesError) {
          sendJson(res, 429, { error: 'too many pending login transactions' });
          return;
        }
        throw error;
      }
      return;
    }

    // AVATAR BYTES — same-origin, so rendering the app shell never talks to a
    // provider CDN and no viewer IP leaks to GitHub or Google on page load.
    // Readable by a viewer who shares an organisation with the subject: the
    // org card and the member list show faces. Anything else is a 404, not a
    // 403 — an outsider learns nothing about which principals exist.
    const avatarRoute = pathname.match(/^\/auth\/avatar\/([^/]+)$/);
    if (avatarRoute) {
      if (!methodAllowed(req, res, 'GET')) return;
      const viewer = AUTH.resolve(req);
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      const principalId = decodePathComponent(avatarRoute[1]!);
      if (!principalId || !authStore.sharesOrganisation(viewer.principalId, principalId)) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      const avatar = authStore.readAvatar(principalId);
      if (!avatar) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      const etag = `"${avatar.etag}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { etag, 'cache-control': 'private, max-age=300' });
        res.end();
        return;
      }
      res.writeHead(200, {
        // The stored mime came from sniffing the bytes, not from the
        // provider's header; nosniff keeps the browser on that verdict.
        'content-type': avatar.mime,
        'content-length': avatar.bytes.byteLength,
        'cache-control': 'private, max-age=300',
        etag,
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      });
      res.end(avatar.bytes);
      return;
    }

    if (pathname.startsWith('/auth/')) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
  }

  // ------------------------------------------------------------------- gate
  if (AUTH && pathname.startsWith('/api/')) {
    const viewer = AUTH.resolve(req);
    if (!viewer) {
      sendJson(res, 401, { error: 'authentication required' });
      return;
    }

    // OPERATOR SURFACES. Burn-in is instance-global operator state; behind the
    // org gate it belongs to the PLATFORM ADMIN alone — an invitation must not
    // grant read access to operator-level state (review 2026-08-20 §2.2).
    // The registry readers left this list on 2026-09-15, as the skill readers
    // did: there is ONE registry and ONE trust for every run on the platform
    // (`docs/decisions/platform-trust-2026-09-15.md`), so what a member reads here is
    // exactly what their own runs read and earn on. `registrySummaryFor`
    // redacts the store's host path for non-admins.
    const operatorApi = pathname === '/api/burnin';
    if (operatorApi && !viewer.platformAdmin) {
      sendJson(res, 403, { error: 'platform admin required' });
      return;
    }

    // MAY THIS VIEWER SPEND THE OPERATOR'S OWN LOGIN, AND WHERE? Shaped per
    // REQUESTER, not served to everyone and filtered in the browser: an offer
    // a viewer cannot use is a payer they should never see named. Three
    // declared facts, all read server-side — the platform-admin flag on the
    // resolved session, the deployment's declaration, and whether the
    // viewer's ACTIVE organisation is the declared one. The picker greys the
    // family when it is offered-but-unusable and hides it entirely otherwise.
    const hostSubscriptionOffers = (): Array<{ family: unknown; reason?: string }> | undefined => {
      const declared = declaredHostSubscriptionOrg(process.env);
      // A DELEGATE IS NOT A SHRUNKEN ADMIN. The flag is instance-wide, so an
      // admin is told WHY the family is unusable here (undeclared, wrong
      // organisation) and the picker greys it. A delegation only ever exists
      // inside the declared organisation, so for a delegate the family is
      // either usable or not theirs to see at all — an offer they cannot use
      // would name a payer that is none of their business.
      if (!viewer.platformAdmin) {
        if (!declared || viewer.orgId !== declared) return undefined;
        return AUTH.store?.isSubscriptionDelegate(viewer.principalId, viewer.orgId)
          ? HOST_SUBSCRIPTION_FAMILIES.map((family) => ({ family }))
          : undefined;
      }
      if (!declared) {
        return HOST_SUBSCRIPTION_FAMILIES.map((family) => ({ family, reason: 'undeclared' }));
      }
      if (viewer.orgId !== declared) {
        return HOST_SUBSCRIPTION_FAMILIES.map((family) => ({
          family,
          reason: 'other-organisation',
        }));
      }
      return HOST_SUBSCRIPTION_FAMILIES.map((family) => ({ family }));
    };

    const subscriptionPayload = async (): Promise<Record<string, unknown>> => {
      const offers = hostSubscriptionOffers();
      return {
        personalCodexModels: roleAtLeast(viewer.role, 'org:member')
          ? await ACCOUNT_SUBSCRIPTIONS?.codexModels(
              viewer.principalId, url.searchParams.get('refresh') === '1',
              subscriptionInUse(viewer.principalId)
            ) ?? UNAVAILABLE_CODEX_MODELS
          : UNAVAILABLE_CODEX_MODELS,
        personalSubscriptions: {
          codex:
            roleAtLeast(viewer.role, 'org:member') &&
            Boolean(ACCOUNT_SUBSCRIPTIONS?.codexProfileForRun(viewer.principalId)),
          // BETA (owner decision 2026-10-08): a pasted Claude Code token,
          // offered without the provider approval Anthropic's terms ask for.
          // Server-owned: true only while a usable generation exists.
          claude:
            roleAtLeast(viewer.role, 'org:member') &&
            Boolean(ACCOUNT_SUBSCRIPTIONS?.claudeProfileForRun(viewer.principalId)),
        },
        ...(offers ? { hostSubscriptions: offers } : {}),
        // Compatibility for a cached pre-upgrade client: it can still show
        // and clear the Claude family while the new bundle loads.
        ...(offers
          ? {
              hostSubscription: offers.find(
                (offer) =>
                  (offer.family as { id?: string }).id === HOST_SUBSCRIPTION_FAMILY.id
              ),
            }
          : {}),
      };
    };

    // PERSONAL SUBSCRIPTIONS — every route is self-scoped by the resolved
    // session. Device material is short-lived and memory-only; provider
    // credential bytes never cross this HTTP surface.
    if (pathname === '/api/account/subscriptions') {
      if (!methodAllowed(req, res, 'GET')) return;
      if (!roleAtLeast(viewer.role, 'org:member')) {
        // A viewer downgraded during an in-flight login must not keep reading
        // its short-lived device code.
        sendJson(res, 403, { error: 'org:member role or above is required' });
        return;
      }
      if (!ACCOUNT_SUBSCRIPTIONS) {
        sendJson(res, 503, { error: 'personal subscriptions are unavailable' });
        return;
      }
      sendJson(
        res,
        200,
        await ACCOUNT_SUBSCRIPTIONS.status(viewer.principalId, {
          // A run child owns this exact auth.json generation. Return the
          // persisted receipt while it is live instead of starting a second
          // provider process that could rotate the same credentials.
          verify: !subscriptionInUse(viewer.principalId),
        })
      );
      return;
    }

    if (pathname === '/api/account/subscriptions/codex/login') {
      if (!roleAtLeast(viewer.role, 'org:member')) {
        sendJson(res, 403, { error: 'org:member role or above is required' });
        return;
      }
      if (!ACCOUNT_SUBSCRIPTIONS) {
        sendJson(res, 503, { error: 'personal subscriptions are unavailable' });
        return;
      }
      if (req.method === 'POST') {
        if (!sameOrigin(req, res)) return;
        const rate = acceptLoginAttempt(req, AUTH_RUNTIME!.trustedProxies);
        if (!rate.accepted) {
          res.setHeader('retry-after', String(rate.retryAfterSeconds));
          sendJson(res, 429, { error: 'too many login attempts' });
          return;
        }
        try {
          sendJson(
            res,
            200,
            await ACCOUNT_SUBSCRIPTIONS.startCodexLogin(
              viewer.principalId,
              viewer.orgId
            )
          );
        } catch (error) {
          if (error instanceof CodexSubscriptionConflictError) {
            sendJson(res, 409, { error: error.message });
          } else if (error instanceof CodexSubscriptionCapacityError) {
            sendJson(res, 429, { error: 'too many pending Codex logins' });
          } else if (error instanceof CodexSubscriptionUnavailableError) {
            sendJson(res, 503, { error: 'Codex CLI is unavailable on this deployment' });
          } else {
            console.error('[viz subscriptions] Codex login start failed', error);
            sendJson(res, 502, { error: 'Codex login could not start' });
          }
        }
        return;
      }
      if (!methodAllowed(req, res, 'DELETE')) return;
      if (!sameOrigin(req, res)) return;
      sendJson(res, 200, {
        cancelled: await ACCOUNT_SUBSCRIPTIONS.cancelCodexLogin(viewer.principalId),
      });
      return;
    }

    if (pathname === '/api/account/subscriptions/claude') {
      if (!roleAtLeast(viewer.role, 'org:member')) {
        sendJson(res, 403, { error: 'org:member role or above is required' });
        return;
      }
      if (!ACCOUNT_SUBSCRIPTIONS) {
        sendJson(res, 503, { error: 'personal subscriptions are unavailable' });
        return;
      }
      if (req.method !== 'POST' && !methodAllowed(req, res, 'DELETE')) return;
      if (!sameOrigin(req, res)) return;
      // A run child already holds this principal's token in its environment
      // and its config dir on disk: neither may be replaced or removed under
      // it. The same rule as the Codex disconnect, applied to both verbs.
      if (subscriptionInUse(viewer.principalId)) {
        sendJson(res, 409, {
          error: 'wait for the assistant or cancel the active run before changing the Claude subscription',
        });
        return;
      }
      if (req.method === 'POST') {
        // Rate-limited like a login: a pasted token spawns a CLI probe.
        const rate = acceptLoginAttempt(req, AUTH_RUNTIME!.trustedProxies);
        if (!rate.accepted) {
          res.setHeader('retry-after', String(rate.retryAfterSeconds));
          sendJson(res, 429, { error: 'too many login attempts' });
          return;
        }
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        try {
          sendJson(
            res,
            200,
            await ACCOUNT_SUBSCRIPTIONS.connectClaude(
              viewer.principalId,
              viewer.orgId,
              (body as { token?: unknown })?.token
            )
          );
        } catch (error) {
          if (error instanceof CodexSubscriptionConflictError) {
            sendJson(res, 409, { error: error.message });
          } else if (error instanceof ClaudeSubscriptionTokenError) {
            sendJson(res, 400, { error: error.message });
          } else if (error instanceof ClaudeSubscriptionUnavailableError) {
            sendJson(res, 503, { error: 'Claude Code CLI is unavailable on this deployment' });
          } else {
            console.error('[viz subscriptions] Claude connect failed', error);
            sendJson(res, 502, { error: 'Claude connection could not be completed' });
          }
        }
        return;
      }
      sendJson(res, 200, {
        disconnected: await ACCOUNT_SUBSCRIPTIONS.disconnectClaude(
          viewer.principalId,
          viewer.orgId
        ),
      });
      return;
    }

    if (pathname === '/api/account/subscriptions/codex') {
      if (!roleAtLeast(viewer.role, 'org:member')) {
        sendJson(res, 403, { error: 'org:member role or above is required' });
        return;
      }
      if (!methodAllowed(req, res, 'DELETE')) return;
      if (!sameOrigin(req, res)) return;
      if (!ACCOUNT_SUBSCRIPTIONS) {
        sendJson(res, 503, { error: 'personal subscriptions are unavailable' });
        return;
      }
      if (subscriptionInUse(viewer.principalId)) {
        sendJson(res, 409, {
          error: 'wait for the assistant or cancel the active run before disconnecting the Codex subscription',
        });
        return;
      }
      sendJson(res, 200, {
        disconnected: await ACCOUNT_SUBSCRIPTIONS.disconnectCodex(
          viewer.principalId,
          viewer.orgId
        ),
      });
      return;
    }

    // ACCOUNT SELF-CARE — the viewer's own name and per-tier model pins.
    // Self-scoped by construction: the principal id comes from the resolved
    // session, never from the request, so there is no object to authorise.
    if (pathname === '/api/account' || pathname === '/api/account/models') {
      const authStore = AUTH.store!;
      if (pathname === '/api/account/models' && req.method === 'GET') {
        sendJson(res, 200, {
          pins: authStore.modelPins(viewer.principalId),
          // Labels for the "operator default" choice, resolved from the HOST
          // environment rather than a second copy of the tier defaults.
          defaults: operatorTierDefaults(process.env),
          catalog: LLM_PROVIDER_CATALOG,
          // Whether THIS deployment declared an Ollama endpoint. An ollama
          // pin without one falls through at run time, so the picker greys
          // the family instead of offering a dormant choice.
          ollamaAvailable: Boolean(process.env['OLLAMA_BASE_URL']?.trim()),
          ...await subscriptionPayload(),
        });
        return;
      }
      const method = pathname === '/api/account' ? 'PATCH' : 'PUT';
      if (!methodAllowed(req, res, method)) return;
      if (!sameOrigin(req, res)) return;
      let body: unknown;
      try {
        body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
      } catch {
        sendJson(res, 400, { error: 'request body is not valid JSON' });
        return;
      }
      if (pathname === '/api/account') {
        const input = body as { displayName?: unknown };
        if (typeof input.displayName !== 'string') {
          sendJson(res, 400, { error: 'displayName is required' });
          return;
        }
        try {
          const displayName = authStore.setDisplayName(viewer.principalId, input.displayName);
          emit({
            kind: 'principal.renamed',
            actorType: 'principal',
            actorId: viewer.principalId,
            orgId: viewer.orgId,
            summary: `Account renamed to "${eventLabel(displayName)}"`,
          });
          sendJson(res, 200, { displayName, displayNameSource: 'user' });
        } catch (error) {
          sendJson(res, 400, {
            error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          });
        }
        return;
      }
      try {
        const requested = (body as { pins?: unknown }).pins;
        // AUTHORITY IS THE ROUTE'S QUESTION. The store validates the SHAPE and
        // its account-level space admits the sentinel; whether THIS principal
        // may name it is decided here, from the resolved session, and again at
        // every run by the coordinator. A stored pin is data, never permission.
        if (namesHostSubscription(requested) && !hostSubscriptionOffers()) {
          sendJson(res, 403, {
            error: 'the host subscription is not offered to this account on this deployment',
          });
          return;
        }
        if (namesPrincipalSubscription(requested)) {
          if (!roleAtLeast(viewer.role, 'org:member')) {
            sendJson(res, 403, {
              error: 'org:member role or above is required to use a personal subscription',
            });
            return;
          }
          const vendors = principalSubscriptionVendors(requested);
          if (vendors.has('openai') && !ACCOUNT_SUBSCRIPTIONS?.codexProfileForRun(viewer.principalId)) {
            sendJson(res, 409, {
              error: 'connect your Codex subscription before selecting it for a tier',
            });
            return;
          }
          if (vendors.has('anthropic') && !ACCOUNT_SUBSCRIPTIONS?.claudeProfileForRun(viewer.principalId)) {
            sendJson(res, 409, {
              error: 'connect your Claude subscription before selecting it for a tier',
            });
            return;
          }
        }
        if (requested && typeof requested === 'object') {
          const values = Object.values(requested as Record<string, unknown>).map(
            (value) => typeof value === 'string' ? value : null
          );
          if (selectionsMixSubscriptionOwners(values, 'openai')) {
            sendJson(res, 409, {
              error: 'one account pin set cannot mix host and personal ChatGPT subscriptions',
            });
            return;
          }
          if (selectionsMixSubscriptionOwners(values, 'anthropic')) {
            sendJson(res, 409, {
              error: 'one account pin set cannot mix host and personal Claude subscriptions',
            });
            return;
          }
        }
        const before = authStore.modelPins(viewer.principalId);
        if (requested && typeof requested === 'object') {
          const changes = Object.entries(requested).filter(([tier, value]) =>
            value !== before[tier as keyof typeof before]
          ).map(([, value]) => typeof value === 'string' ? value : null);
          // A NEW pin only: an unchanged retired one stays readable while
          // another tier is edited, as personal pins do.
          try { assertServedHostChatGptModels(changes); } catch (error) {
            sendJson(res, 409, { error: error instanceof Error ? error.message : 'ChatGPT model not served' });
            return;
          }
          if (changes.some((value) => value && isPrincipalSubscriptionSelection(value))) {
            const inventory = await ACCOUNT_SUBSCRIPTIONS?.codexModels(viewer.principalId) ?? UNAVAILABLE_CODEX_MODELS;
            try { assertPersonalCodexModels(changes, inventory); } catch (error) {
              sendJson(res, 409, { error: error instanceof Error ? error.message : 'ChatGPT models unavailable' });
              return;
            }
          }
        }
        const pins = authStore.setModelPins(viewer.principalId, requested);
        // Journaled at the moment of the CHOICE. The run rows that follow are
        // written by whoever launches, which may be someone else entirely, so
        // they cannot answer "who decided the operator's login was spendable".
        const armedAfter = subscriptionTiersOf(pins);
        const selectionsBefore = subscriptionSelectionsOf(before);
        const selectionsAfter = subscriptionSelectionsOf(pins);
        if (JSON.stringify(selectionsBefore) !== JSON.stringify(selectionsAfter)) {
          emit({
            kind: 'principal.subscription_pin',
            actorType: 'principal',
            actorId: viewer.principalId,
            orgId: viewer.orgId,
            summary:
              armedAfter.length > 0
                ? `Account subscription armed on ${armedAfter.join(', ')}`
                : 'Account subscription cleared from every tier',
            detail: { tiers: armedAfter, selections: selectionsAfter },
          });
        }
        sendJson(res, 200, {
          pins,
          defaults: operatorTierDefaults(process.env),
          catalog: LLM_PROVIDER_CATALOG,
          ollamaAvailable: Boolean(process.env['OLLAMA_BASE_URL']?.trim()),
          ...await subscriptionPayload(),
        });
      } catch {
        sendJson(res, 400, { error: 'each tier must be null or one of the offered models' });
      }
      return;
    }

    // ORGANISATION MODEL SETTINGS — org default tiers and provider keys.
    // Authority rides the VIEWER's ACTIVE organisation (never a body field)
    // and the role ladder: admin and owner write; members read the defaults
    // so their own Settings can show what they inherit.
    if (pathname === '/api/org/models' || pathname.startsWith('/api/org/provider-keys')) {
      const authStore = AUTH.store!;
      const mayRead = roleAtLeast(viewer.role, 'org:viewer') || viewer.platformAdmin;
      const mayWrite = roleAtLeast(viewer.role, 'org:admin') || viewer.platformAdmin;
      if (!mayRead) {
        sendJson(res, 403, { error: 'organisation membership required' });
        return;
      }

      if (pathname === '/api/org/models') {
        if (req.method === 'GET') {
          sendJson(res, 200, {
            models: authStore.orgTierModels(viewer.orgId),
            keys: authStore.listOrgProviderKeys(viewer.orgId),
            encryptionReady: SECRET_ENCRYPTION.context !== null,
            catalog: LLM_PROVIDER_CATALOG,
            operatorDefaults: operatorTierDefaults(process.env),
            ollamaAvailable: Boolean(process.env['OLLAMA_BASE_URL']?.trim()),
          });
          return;
        }
        if (!mayWrite) {
          sendJson(res, 403, { error: 'org admin required' });
          return;
        }
        if (!methodAllowed(req, res, 'PUT')) return;
        if (!sameOrigin(req, res)) return;
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        // The ORG level's value space never admits the sentinel: an org
        // default is inherited by every member by construction, so a
        // payer-bearing value there would need a fail-closed re-ask on every
        // tenant run. `setOrgTierModels` refuses it through the narrower
        // schema; this says WHICH rule refused, instead of "not a model".
        if (
          namesHostSubscription((body as { models?: unknown }).models) ||
          namesPrincipalSubscription((body as { models?: unknown }).models)
        ) {
          sendJson(res, 400, {
            error:
              'a subscription cannot be an organisation default; it is an account pin chosen ' +
              'by the account that will spend it',
          });
          return;
        }
        try {
          const models = updateOrgModels(authStore, viewer, (body as { models?: unknown }).models, emit);
          sendJson(res, 200, { models });
        } catch (error) {
          sendJson(res, 400, {
            error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          });
        }
        return;
      }

      // /api/org/provider-keys[/:provider]
      const providerMatch = /^\/api\/org\/provider-keys\/([a-z-]+)$/.exec(pathname);
      if (!providerMatch) {
        if (!methodAllowed(req, res, 'GET')) return;
        sendJson(res, 200, {
          keys: authStore.listOrgProviderKeys(viewer.orgId),
          encryptionReady: SECRET_ENCRYPTION.context !== null,
          catalog: LLM_PROVIDER_CATALOG,
        });
        return;
      }
      const provider = providerMatch[1] as ProviderKeyProvider;
      if (!PROVIDER_KEY_PROVIDERS.includes(provider)) {
        sendJson(res, 404, { error: 'unknown provider' });
        return;
      }
      if (req.method === 'DELETE') {
        if (!mayWrite) {
          sendJson(res, 403, { error: 'org admin required' });
          return;
        }
        if (!sameOrigin(req, res)) return;
        if (authStore.deleteOrgProviderKey(viewer.orgId, provider)) {
          emit({
            kind: 'org.provider_key_removed',
            actorType: 'principal',
            actorId: viewer.principalId,
            orgId: viewer.orgId,
            summary: `Provider key removed for ${provider}`,
            detail: { provider },
          });
        }
        sendJson(res, 200, { keys: authStore.listOrgProviderKeys(viewer.orgId) });
        return;
      }
      if (!mayWrite) {
        sendJson(res, 403, { error: 'org admin required' });
        return;
      }
      if (!methodAllowed(req, res, 'PUT')) return;
      if (!sameOrigin(req, res)) return;
      let body: unknown;
      try {
        body = JSON.parse((await readBodyBounded(req, 65_536)).toString('utf8') || '{}');
      } catch {
        sendJson(res, 400, { error: 'request body is not valid JSON' });
        return;
      }
      if (!SECRET_ENCRYPTION.context) {
        sendJson(res, 503, {
          error:
            'provider keys are unavailable: ask the operator to configure ATOMA_SECRET_ENCRYPTION_KEY on this deployment',
        });
        return;
      }
      try {
        authStore.setOrgProviderKey({
          orgId: viewer.orgId,
          provider,
          plaintext: (body as { key?: unknown }).key as string,
          encryption: SECRET_ENCRYPTION.context,
        });
        emit({
          kind: 'org.provider_key_set',
          actorType: 'principal',
          actorId: viewer.principalId,
          orgId: viewer.orgId,
          summary: `Provider key stored for ${provider}`,
          detail: { provider },
        });
        sendJson(res, 200, { keys: authStore.listOrgProviderKeys(viewer.orgId) });
      } catch (error) {
        sendJson(res, 400, {
          error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        });
      }
      return;
    }

    // THE VIEWER'S OWN ORGANISATION. Org-scoped, not operator-scoped: every
    // member sees who else is in the organisation they belong to. Emails are
    // deliberately absent — provider emails are display attributes and
    // GitHub's is not even a verified-email assertion.
    // THE ORGANISATION'S MCP SERVERS (src/connectors). Every rule — who may
    // read or manage, which organisation, what is journaled — lives in
    // `ConnectorService`; these routes resolve the actor and translate.
    // Writes ride the viewer's ACTIVE organisation, never a body field.
    if (CONNECTORS && (pathname.startsWith('/api/org/mcp-servers') || /^\/api\/projects\/[^/]+\/mcp-servers$/.test(pathname))) {
      const actor = { principalId: viewer.principalId, orgId: viewer.orgId, role: viewer.role, platformAdmin: viewer.platformAdmin };
      // The pending authorization is bound to this browser session: a digest of
      // its token, never the token itself.
      const connectorSessionKey = (): string => {
        const token = sessionTokenFromCookieHeader(req.headers.cookie, AUTH_RUNTIME!.secureCookies);
        return token ? createHash('sha256').update(token).digest('base64url') : '';
      };
      const readJson = async (limit: number): Promise<unknown> => {
        try { return JSON.parse((await readBodyBounded(req, limit)).toString('utf8') || '{}'); }
        catch { throw new ConnectorHttpError(400, 'request body is not valid JSON'); }
      };
      try {
        if (pathname === '/api/org/mcp-servers/oauth/callback') {
          if (!methodAllowed(req, res, 'GET')) return;
          const query = url.searchParams;
          const state = query.get('state') ?? '';
          const back = (outcome: string): void => {
            const target = new URL('/', AUTH_RUNTIME!.publicOrigin);
            target.searchParams.set('mcpServer', outcome.slice(0, 300));
            target.hash = '#/settings';
            res.writeHead(302, { location: target.href, 'cache-control': 'no-store' });
            res.end();
          };
          if (!state) { back('error:The server returned no authorization state.'); return; }
          if (query.get('error')) {
            // The authorization server refused; the pending entry expires on its own.
            back(`error:${(query.get('error_description') ?? query.get('error') ?? '').replace(/[\r\n]+/g, ' ')}`);
            return;
          }
          const sessionKey = connectorSessionKey();
          try {
            await CONNECTORS.finishAuthorization({ state, code: query.get('code') ?? '', sessionKey }, (orgId) => {
              if (orgId === viewer.orgId) return actor;
              const membership = AUTH.store!.listOrganisationsForPrincipal(viewer.principalId).find((entry) => entry.orgId === orgId);
              return membership ? { ...actor, orgId, role: membership.role } : null;
            });
            back('connected');
          } catch (error) {
            back(`error:${error instanceof Error ? error.message : 'authorization failed'}`);
          }
          return;
        }
        const projectMatch = /^\/api\/projects\/([^/]+)\/mcp-servers$/.exec(pathname);
        if (projectMatch) {
          const projectId = decodeURIComponent(projectMatch[1]!);
          if (req.method === 'GET') { sendJson(res, 200, CONNECTORS.projectServers(actor, projectId)); return; }
          if (!methodAllowed(req, res, 'PUT')) return;
          if (!sameOrigin(req, res)) return;
          const enabled = CONNECTORS.setProjectServers(actor, projectId, await readJson(8_192) as ProjectConnectorsInput);
          sendJson(res, 200, { enabled });
          return;
        }
        if (pathname === '/api/org/mcp-servers') {
          if (req.method === 'GET') {
            sendJson(res, 200, { servers: CONNECTORS.list(actor), encryptionReady: CONNECTORS.encryptionReady, canManage: CONNECTORS.canManage(actor) });
            return;
          }
          if (!methodAllowed(req, res, 'POST')) return;
          if (!sameOrigin(req, res)) return;
          const created = CONNECTORS.create(actor, await readJson(65_536) as ConnectorCreateInput);
          // A connection that needs no browser step is listed at once.
          const server = created.authKind === 'oauth' ? created : await CONNECTORS.refreshTools(actor, created.id);
          sendJson(res, 201, { server });
          return;
        }
        const itemMatch = /^\/api\/org\/mcp-servers\/([0-9a-f-]{36})(?:\/(refresh|authorize))?$/.exec(pathname);
        if (!itemMatch) { sendJson(res, 404, { error: 'not found' }); return; }
        const serverId = itemMatch[1]!;
        const action = itemMatch[2];
        if (action === 'refresh') {
          if (!methodAllowed(req, res, 'POST')) return;
          if (!sameOrigin(req, res)) return;
          sendJson(res, 200, { server: await CONNECTORS.refreshTools(actor, serverId) });
          return;
        }
        if (action === 'authorize') {
          if (!methodAllowed(req, res, 'POST')) return;
          if (!sameOrigin(req, res)) return;
          const sessionKey = connectorSessionKey();
          if (!sessionKey) throw new ConnectorHttpError(401, 'sign in again before authorizing a server');
          sendJson(res, 200, { authorizationUrl: await CONNECTORS.startAuthorization(actor, serverId, sessionKey) });
          return;
        }
        if (req.method === 'DELETE') {
          if (!sameOrigin(req, res)) return;
          CONNECTORS.remove(actor, serverId);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (!methodAllowed(req, res, 'PUT')) return;
        if (!sameOrigin(req, res)) return;
        sendJson(res, 200, { server: CONNECTORS.update(actor, serverId, await readJson(65_536) as ConnectorUpdateInput) });
      } catch (error) {
        if (error instanceof ConnectorHttpError) { sendJson(res, error.status, { error: error.message.slice(0, 500) }); return; }
        throw error;
      }
      return;
    }

    // WHO ELSE MAY SPEND THE MACHINE'S OWN LOGIN. The second door onto
    // `setSubscriptionDelegate`; the CLI is the first and the MCP the third,
    // and all three share that body so the rule has one spelling. PUT grants,
    // DELETE withdraws, both scoped to the viewer's ACTIVE organisation — a
    // platform admin writes only where they are, exactly as the other routes.
    const subscriptionDelegateMatch = /^\/api\/org\/subscription-delegates\/([^/]+)$/.exec(pathname);
    if (subscriptionDelegateMatch) {
      const authStore = AUTH.store!;
      if (!mayManageSubscriptionDelegations(viewer)) {
        sendJson(res, 403, { error: 'platform admin required' });
        return;
      }
      if (req.method !== 'PUT' && req.method !== 'DELETE') {
        res.writeHead(405, { allow: 'PUT, DELETE', 'content-length': '0', 'cache-control': 'no-store' });
        res.end();
        return;
      }
      if (!sameOrigin(req, res)) return;
      const principalId = decodePathComponent(subscriptionDelegateMatch[1]!);
      if (!principalId || principalId.length > 128) {
        sendJson(res, 400, { error: 'invalid principal id' });
        return;
      }
      try {
        const result = setSubscriptionDelegate({
          auth: authStore,
          actor: { kind: 'principal', viewer },
          principalRef: principalId,
          orgId: viewer.orgId,
          declaredOrg: declaredHostSubscriptionOrg(process.env),
          delegated: req.method === 'PUT',
          emit,
        });
        sendJson(res, 200, {
          principalId: result.principalId,
          delegated: result.delegated,
          already: result.already,
        });
      } catch (error) {
        sendJson(res, error instanceof SubscriptionDelegationError ? 400 : 500, {
          error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        });
      }
      return;
    }

    if (pathname === '/api/org') {
      if (!methodAllowed(req, res, 'GET')) return;
      const authStore = AUTH.store!;
      const organisation = authStore.getOrganisationWithMembers(viewer.orgId);
      if (!organisation) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      const canSeeInvitations = viewer.role === 'org:owner' || viewer.role === 'org:admin';
      const runCapacity = PROJECTS_RUNTIME?.store.runCapacity(viewer.orgId) ?? null;
      sendJson(res, 200, {
        id: organisation.orgId,
        name: organisation.name,
        createdAt: organisation.createdAt,
        viewerRole: viewer.role,
        runCapacity,
        // BETA: the organisation's plan (free unless the operator placed it on
        // another), with THIS instance's enforced limits — never a brochure
        // number the run path would refuse.
        plan: accountPlan(
          SETTINGS?.limits() ?? resolvePlatformLimits(),
          runCapacity?.maxConcurrent ?? 1,
          authStore.organisationPlan(viewer.orgId)
        ),
        members: organisation.members.map((member) => ({
          principalId: member.principalId,
          displayName: member.displayName,
          role: member.role,
          joinedAt: member.joinedAt,
          platformAdmin: member.platformAdmin,
          subscriptionDelegate: member.subscriptionDelegate,
          avatarUrl: member.avatarEtag
            ? `/auth/avatar/${encodeURIComponent(member.principalId)}?v=${member.avatarEtag.slice(0, 16)}`
            : null,
        })),
        projectCount: PROJECTS_RUNTIME
          ? PROJECTS_RUNTIME.store.listProjects(viewer.orgId).length
          : 0,
        // Whether the delegation control belongs on this screen at all: the
        // deployment declared an organisation for its own login AND this is
        // that organisation. `mayManage` is the platform-admin flag, decided
        // here rather than inferred in the browser from a chip.
        subscriptionDelegation: {
          available: declaredHostSubscriptionOrg(process.env) === viewer.orgId,
          mayManage: mayManageSubscriptionDelegations(viewer),
        },
        // Only owners and admins can mint invitations, so only they are told
        // how many are outstanding.
        pendingInvitations: canSeeInvitations
          ? authStore.countLiveInvitations(viewer.orgId)
          : null,
      });
      return;
    }

    // THE VIEWER'S NOTIFICATION TRAY — one builder shared with the MCP's
    // `atoma_notifications` (`src/viz/push/tray.ts`); this route only reads
    // the query string. The trace id is resolved against the org-scoped
    // projects store, tolerant like every journal reader.
    if (pathname === '/api/notifications') {
      if (!methodAllowed(req, res, 'GET')) return;
      if (!EVENTS) {
        sendJson(res, 200, { notifications: [], nextBefore: null });
        return;
      }
      const rawBefore = url.searchParams.get('before');
      const before = rawBefore === null ? undefined : Number(rawBefore);
      const locale = asPushLocale(url.searchParams.get('locale')) ?? DEFAULT_LOCALE;
      sendJson(
        res,
        200,
        notificationTray({
          journal: EVENTS,
          principalId: viewer.principalId,
          // One request, one directory: the cache keeps a page scan from
          // listing every organisation once per row, and dies with the
          // response so a membership change is visible on the next read.
          directory: cachedAudienceDirectory(audienceDirectory(AUTH.store!)),
          locale,
          ...(before !== undefined ? { before } : {}),
          limit: clampTrayLimit(url.searchParams.get('limit')),
          traceIdFor: (event) => projectRunTraceId(event.orgId, event.runId),
        })
      );
      return;
    }

    // ADMIN CONTROL PLANE — organisations and invitations, admin-only.
    if (pathname.startsWith('/api/admin/')) {
      if (!viewer.platformAdmin) {
        sendJson(res, 403, { error: 'platform admin required' });
        return;
      }
      if (pathname === '/api/admin/live-runs') {
        if (!methodAllowed(req, res, 'GET')) return;
        try {
          sendJson(res, 200, PROJECTS_RUNTIME?.projects.listLiveRuns(viewer) ?? []);
        } catch (error) {
          if (!(error instanceof ProjectHttpError)) throw error;
          sendJson(res, error.status, error.problem);
        }
        return;
      }
      const authStore = AUTH.store!;
      if (pathname === '/api/admin/wit') {
        if (!methodAllowed(req, res, 'GET')) return;
        const params = new URLSearchParams(url.searchParams);
        params.set('limit', '10');
        try {
          sendJson(res, 200, readWitReport(runIndexPage(viewer, params), id => resolveRunFile(id, viewer)));
        } catch (error) {
          if (!(error instanceof ProjectHttpError)) throw error;
          sendJson(res, error.status, error.problem);
        }
        return;
      }
      if (pathname === '/api/admin/stats') {
        if (!methodAllowed(req, res, 'GET')) return;
        const days = platformStatsDaysSchema.safeParse(Number(url.searchParams.get('days') ?? 30));
        if (!days.success) { sendJson(res, 400, { error: 'days must be 7, 30 or 90' }); return; }
        const now = new Date();
        const generatedAt = now.toISOString();
        const since = platformStatsSince(days.data, now);
        let traffic: PlatformStats['traffic'] = null;
        try { traffic = TRAFFIC?.snapshot(since, generatedAt) ?? null; }
        catch (error) { console.error('[viz traffic] snapshot unavailable', error); }
        const snapshot: PlatformStats = {
          generatedAt, since, days: days.data, uptimeSeconds: process.uptime(),
          accounts: authStore.platformStats(since, generatedAt),
          projects: PROJECTS_RUNTIME?.store.platformStats(since, generatedAt) ?? null, traffic,
        };
        sendJson(res, 200, snapshot);
        return;
      }
      // THE AUDIT JOURNAL. Newest-first, cursor-paged on `seq` — the same
      // reading direction as the runs timeline. `before` is exclusive so a
      // page boundary can neither repeat nor skip a row, which ordering by
      // `at` could not guarantee (one login burst shares a millisecond).
      if (pathname === '/api/admin/events') {
        if (!methodAllowed(req, res, 'GET')) return;
        if (!EVENTS) {
          sendJson(res, 200, { events: [], nextBefore: null });
          return;
        }
        // `Number(null)` is 0, not NaN, so an ABSENT parameter must be tested
        // for presence before it is converted — otherwise a plain
        // `/api/admin/events` asks for a zero-length page (clamped to one
        // row) and the journal looks almost empty.
        const rawBefore = url.searchParams.get('before');
        const rawLimit = url.searchParams.get('limit');
        const before = rawBefore === null ? Number.NaN : Number(rawBefore);
        const limit = rawLimit === null ? Number.NaN : Number(rawLimit);
        sendJson(
          res,
          200,
          // Out-of-range values CLAMP inside `list` rather than 400: an
          // operator typing limit=5000 gets the maximum page, not an error.
          EVENTS.list({
            ...(Number.isFinite(before) && before > 0 ? { before } : {}),
            ...(Number.isFinite(limit) ? { limit } : {}),
            ...(url.searchParams.get('kind') ? { kind: url.searchParams.get('kind')! } : {}),
            ...(url.searchParams.get('severity')
              ? { severity: url.searchParams.get('severity')! }
              : {}),
            ...(url.searchParams.get('orgId') ? { orgId: url.searchParams.get('orgId')! } : {}),
            // FAMILY, not kind: 28 kinds is not a filter row, and the family
            // list is derived from the kind vocabulary rather than written a
            // second time. An unknown family is dropped by `list`, which
            // checks it against that closed set before it reaches SQL.
            ...(url.searchParams.get('family')
              ? { kindFamily: url.searchParams.get('family')! }
              : {}),
          })
        );
        return;
      }
      // WHAT THE SENTINEL SEES — this server's own watch, the rule table, the
      // runs it would screen right now, and the findings in the journal.
      // Read-only and quota-free, like the watch itself.
      //
      // `watch` is a fact about THIS PROCESS, which is the only reason it may
      // be reported at all: the server hosts the tick, so it knows its own
      // timer. It is never an aggregate — a `npm run sentinel` on another
      // machine, or against another store, is invisible here — and when this
      // server is not watching, `incumbent` names the watch holding the store
      // from the lease row, which is a read, not a claim.
      //
      // `live` and `skipped` are discovered FRESH on every request rather than
      // replayed from the last tick: it is one file read plus one indexed
      // query, and a screen that showed a 20-second-old list while calling it
      // "in flight now" would need a disclaimer nobody would read.
      if (pathname === '/api/admin/assayer/health') {
        if (!methodAllowed(req, res, 'GET')) return;
        sendJson(res, 200, { health: assayerHealth() });
        return;
      }
      if (pathname === '/api/admin/assayer') {
        if (!methodAllowed(req, res, 'GET')) return;
        sendJson(res, 200, { health: assayerHealth(), ...listAssays(supervisorDirPath(), {
          ...(url.searchParams.get('before') ? { before: url.searchParams.get('before')! } : {}),
        }) });
        return;
      }
      if (pathname.startsWith('/api/admin/assays/')) {
        if (!methodAllowed(req, res, 'GET')) return;
        try { sendJson(res, 200, showAssay(supervisorDirPath(), { id: decodeURIComponent(pathname.slice('/api/admin/assays/'.length)) })); }
        catch { sendJson(res, 404, { error: 'Assay evidence unavailable' }); }
        return;
      }
      if (pathname === '/api/admin/sentinel') {
        if (!methodAllowed(req, res, 'GET')) return;
        const discovery: SentinelDiscovery[] = [];
        const now = Date.now();
        for (const source of [
          operatorRunSource({ runsDir: RUNS_DIR }),
          ...(PROJECTS_RUNTIME
            ? [projectRunSource({ reader: PROJECTS_RUNTIME.store })]
            : []),
        ]) {
          try {
            discovery.push(source.discover(now));
          } catch {
            // One unreadable corpus must not empty the whole screen.
            discovery.push({ runs: [], skipped: [{ runId: null, reason: `${source.corpus} source unreadable` }] });
          }
        }
        // Two kinds, two queries, merged newest-first: `list` filters one
        // kind or one family, and these two share neither.
        const findings = EVENTS
          ? [
              ...EVENTS.list({ kind: 'run.anomaly', limit: 40 }).events,
              ...EVENTS.list({ kind: 'security.flagged', limit: 40 }).events,
            ]
              .sort((left, right) => right.seq - left.seq)
              .slice(0, 60)
          : [];
        sendJson(res, 200, {
          watch: sentinelHealth(),
          rules: sentinelRuleTable(),
          live: discovery.flatMap((entry) =>
            entry.runs.map((run) => ({
              runId: run.runId,
              corpus: run.corpus,
              orgId: run.orgId,
              projectId: run.projectId,
              label: run.label,
            }))
          ),
          skipped: discovery.flatMap((entry) => entry.skipped),
          findings,
        });
        return;
      }
      // The PRODUCT ledger's tail, as a SEPARATE read (decision 4). The two
      // journals answer different questions — what happened on the platform
      // versus what the catalogue learned — and are never joined or merged;
      // `lifecycle_events` keeps its counter-checking semantics and its own
      // `ledger check` consumer.
      if (pathname === '/api/admin/ledger') {
        if (!methodAllowed(req, res, 'GET')) return;
        const requested = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(requested) ? requested : 50;
        // `readLedgerTail` is bounded, newest-first and fail-open: a store
        // without the table reads empty rather than 500-ing the admin surface.
        sendJson(res, 200, {
          events: labelLedgerOwners(readLedgerTail(limit, openLedgerHandle(DBS[0]!.path))),
        });
        return;
      }
      // THE RUN LIMITS OF THIS INSTANCE — read by any platform admin,
      // written by any platform admin, journaled either way.
      //
      // The response carries FOUR things, and the fourth is why the screen is
      // honest: the catalog (bounds and units, so the form validates the same
      // way the server does), what an admin has STATED, what the run path
      // will therefore USE, and the ENVIRONMENT value currently exported for
      // each entry that names a variable. Without that last field the form
      // would show a default of 15 minutes on a deployment whose
      // `ATOMA_PROJECT_TIMEOUT_MS` says 40 — the same omission the org-models
      // screen fixed with `operatorDefaults`.
      if (pathname === '/api/admin/settings') {
        if (!SETTINGS) {
          sendJson(res, 404, { error: 'platform settings require the auth gate' });
          return;
        }
        const snapshot = (): {
          catalog: readonly PlatformSettingSpec[];
          rows: PlatformSettingRow[];
          limits: PlatformLimits;
          env: Record<string, string | null>;
        } => ({
          catalog: PLATFORM_SETTING_SPECS,
          rows: SETTINGS.rows(),
          limits: SETTINGS.limits(),
          env: Object.fromEntries(
            PLATFORM_SETTING_SPECS.map((spec) => [
              spec.key,
              spec.env ? (process.env[spec.env]?.trim() || null) : null,
            ])
          ),
        });
        if (req.method === 'GET') {
          sendJson(res, 200, snapshot());
          return;
        }
        if (!methodAllowed(req, res, 'PUT')) return;
        if (!sameOrigin(req, res)) return;
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        const request = platformSettingsUpdateSchema.safeParse(body);
        if (!request.success) {
          sendJson(res, 400, {
            error: request.error.issues[0]?.message ?? 'invalid platform settings',
          });
          return;
        }
        const { set, clear } = request.data;
        if (Object.keys(set).length === 0 && clear.length === 0) {
          sendJson(res, 400, { error: 'nothing to set or clear' });
          return;
        }
        // A CEILING BELOW AN EXPORTED REQUEST IS REFUSED before anything is
        // written: from that moment every run asking for it would be refused
        // (2026-09-30 review — a saved ceiling below ATOMA_PROJECT_TIMEOUT_MS
        // failed every project run). The admin raises the ceiling or has the
        // variable unset first.
        const conflicts = ceilingConflicts(SETTINGS.proposed(set, clear).limits, process.env);
        if (conflicts.length > 0) {
          sendJson(res, 400, { error: conflicts.join('; ').slice(0, 500) });
          return;
        }
        // BEFORE, so the journal names what actually moved — in the STATED
        // rows, not only in the effective numbers: stating a value equal to
        // today's default still pins the key against a later default change,
        // and that decision needs its audit row. An admin who re-saves an
        // unchanged form produces none.
        const before = SETTINGS.limits();
        const statedBefore = SETTINGS.overrides();
        try {
          if (clear.length > 0) SETTINGS.clear(clear);
          if (Object.keys(set).length > 0) SETTINGS.set(set, viewer.principalId);
        } catch (error) {
          sendJson(res, 400, {
            error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          });
          return;
        }
        const after = SETTINGS.limits();
        const statedAfter = SETTINGS.overrides();
        const changed = PLATFORM_SETTING_KEYS.filter((key) => before[key] !== after[key] || statedBefore[key] !== statedAfter[key]);
        if (changed.length > 0) {
          // BOUNDED BEFORE IT IS EMITTED. Eight moved keys spell ~290
          // characters and the summary column holds 200, and the journal is
          // fail-open — an oversized row is DROPPED, so an unbounded summary
          // would lose the audit trail for exactly the largest change. The
          // count leads so a truncated line still says how much moved, and
          // `detail` carries every key either way.
          const listed = changed.map((key) => `${key} ${before[key]}→${after[key]}`).join(', ');
          const prefix = `Platform run limits updated (${changed.length}): `;
          const room = PLATFORM_EVENT_SUMMARY_MAX_CHARS - prefix.length;
          emit({
            kind: 'platform.settings_updated',
            actorType: 'principal',
            actorId: viewer.principalId,
            summary:
              prefix + (listed.length <= room ? listed : `${listed.slice(0, room - 1)}…`),
            detail: {
              changed: Object.fromEntries(
                changed.map((key) => [key, { from: before[key], to: after[key], stated: statedAfter[key] !== undefined }])
              ),
              cleared: clear.filter((key) => !(key in set)),
            },
          });
        }
        sendJson(res, 200, snapshot());
        return;
      }
      if (pathname === '/api/admin/organisations') {
        if (!methodAllowed(req, res, 'GET')) return;
        sendJson(res, 200, authStore.listOrganisationsWithMembers());
        return;
      }
      if (pathname === '/api/admin/invitations') {
        if (!methodAllowed(req, res, 'POST')) return;
        if (!sameOrigin(req, res)) return;
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        const input = body as { orgId?: unknown; role?: unknown; ttlHours?: unknown };
        const orgId = typeof input.orgId === 'string' ? input.orgId.trim() : '';
        const role = typeof input.role === 'string' ? input.role : 'org:member';
        const ttlHours = input.ttlHours === undefined ? 24 : Number(input.ttlHours);
        if (!orgId || !ORG_ROLES.includes(role as OrgRole)) {
          sendJson(res, 400, { error: 'orgId and a valid role are required' });
          return;
        }
        if (!Number.isFinite(ttlHours) || ttlHours <= 0 || ttlHours > 24 * 30) {
          sendJson(res, 400, { error: 'ttlHours must be within (0, 720]' });
          return;
        }
        if (!authStore.listOrganisations().some((organisation) => organisation.orgId === orgId)) {
          sendJson(res, 404, { error: 'unknown organisation' });
          return;
        }
        const token = randomBytes(32).toString('base64url');
        try {
          const invitation = authStore.createInvitation({
            orgId,
            token,
            role: role as OrgRole,
            ttlMs: ttlHours * 60 * 60 * 1_000,
          });
          // The TOKEN never enters the journal, not even hashed: an audit row
          // must not be a bearer credential. Who minted it, for which org and
          // at which role is the auditable part.
          emit({
            kind: 'invitation.created',
            actorType: 'principal',
            actorId: viewer.principalId,
            orgId: invitation.orgId,
            summary: `Invitation minted for "${eventLabel(invitation.orgName)}" at role ${role}`,
            detail: { role, ttlHours, expiresAt: invitation.expiresAt },
          });
          sendJson(res, 200, {
            token,
            url: AUTH_RUNTIME
              ? new URL(`/?invite=${encodeURIComponent(token)}`, AUTH_RUNTIME.publicOrigin).href
              : `/?invite=${encodeURIComponent(token)}`,
            orgId: invitation.orgId,
            orgName: invitation.orgName,
            role,
            expiresAt: invitation.expiresAt,
          });
        } catch (error) {
          sendJson(res, 400, {
            error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          });
        }
        return;
      }
      // OPERATOR ANNOUNCEMENTS — the one push a human writes, in two steps.
      //
      // The split is the safety property, not an interaction detail. `/draft`
      // proposes translations and sends NOTHING; `/announce` delivers text the
      // admin has read in every language. That is what keeps model prose out
      // of the audit row and out of subscribers' pockets, on a message no one
      // can recall.
      if (pathname === '/api/admin/announce/draft') {
        if (!methodAllowed(req, res, 'POST')) return;
        if (!sameOrigin(req, res)) return;
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        const draft = announcementDraftSchema.safeParse(body);
        if (!draft.success) {
          sendJson(res, 400, { error: draft.error.issues[0]?.message ?? 'invalid draft' });
          return;
        }
        const llm = announcementTranslator();
        const translations = await draftAnnouncementTranslations(draft.data, { llm });
        if (!translations) {
          // 200, not an error: no provider is a normal state of this server,
          // and the form's answer is "write the other languages yourself",
          // not "something broke". But WHICH of the two is said out loud —
          // "nothing is configured" and "the configured provider refused" ask
          // the operator for different actions, and they reached the screen as
          // one sentence until an unset tier pin was mistaken for the first.
          // The reason itself stays on stderr: a provider's error text is not
          // for a broadcast form.
          sendJson(res, 200, {
            translated: false,
            reason: llm ? 'failed' : 'unavailable',
            texts: null,
          });
          return;
        }
        sendJson(res, 200, { translated: true, reason: null, texts: translations });
        return;
      }
      if (pathname === '/api/admin/announce') {
        if (!methodAllowed(req, res, 'POST')) return;
        if (!sameOrigin(req, res)) return;
        if (!PUSH_RUNTIME || !EVENTS) {
          sendJson(res, 404, { error: 'push notifications are not enabled' });
          return;
        }
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 8_192)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        const parsed = announcementRequestSchema.safeParse(body);
        if (!parsed.success) {
          sendJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'invalid announcement' });
          return;
        }
        const { segment, texts } = parsed.data;
        const orgIds = PROJECTS_RUNTIME
          ? organisationsForSegment(segment, PROJECTS_RUNTIME.store.listAllProjects())
          : organisationsForSegment(segment, []);
        if (orgIds !== null && orgIds.length === 0) {
          // Refused rather than sent: a segment matching nothing is far more
          // likely a mistaken pick than an intent to notify no one.
          sendJson(res, 409, { error: 'no organisation matches this segment' });
          return;
        }
        const detail: AnnouncementDetail = {
          segment,
          ...(orgIds ? { orgIds } : {}),
          orgCount: orgIds ? orgIds.length : null,
          texts,
        };
        // BEFORE emitting, because the journal is fail-open: an oversized row
        // would be dropped silently and the push would vanish with it, since
        // the router only ever sees events that were journaled.
        if (!announcementDetailFits(detail, PLATFORM_EVENT_DETAIL_MAX_CHARS)) {
          sendJson(res, 400, {
            error: `the announcement does not fit one audit row (${PLATFORM_EVENT_DETAIL_MAX_CHARS} characters across ${SUPPORTED_LOCALES.length} languages)`,
          });
          return;
        }
        emit({
          kind: 'platform.announcement',
          actorType: 'principal',
          actorId: viewer.principalId,
          summary: `Announcement to ${segment}: ${eventLabel(texts[DEFAULT_LOCALE].title)}`,
          detail: { ...detail },
        });
        sendJson(res, 200, { segment, orgCount: detail.orgCount });
        return;
      }
      sendJson(res, 404, { error: 'not found' });
      return;
    }

    // WEB PUSH — principal-scoped self-service. Members are asked during their
    // first live run (where the value shows); platform admins are asked at
    // login because curated platform alerts do not depend on them launching a
    // run. These routes only store what the browser's PushManager minted.
    // Same-origin POSTs, bounded bodies, and validated key material.
    if (pathname === '/api/push/config') {
      if (!methodAllowed(req, res, 'GET')) return;
      sendJson(
        res,
        200,
        PUSH_RUNTIME
          ? { enabled: true, publicKey: PUSH_RUNTIME.publicKey }
          : { enabled: false }
      );
      return;
    }
    if (pathname === '/api/push/subscribe' || pathname === '/api/push/unsubscribe') {
      if (!methodAllowed(req, res, 'POST')) return;
      if (!sameOrigin(req, res)) return;
      if (!PUSH_RUNTIME) {
        sendJson(res, 404, { error: 'push notifications are not enabled' });
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse((await readBodyBounded(req, 8_192)).toString('utf8') || '{}');
      } catch {
        sendJson(res, 400, { error: 'request body is not valid JSON' });
        return;
      }
      const input = body as {
        endpoint?: unknown;
        keys?: { p256dh?: unknown; auth?: unknown };
        locale?: unknown;
      };
      const endpoint = typeof input.endpoint === 'string' ? input.endpoint : '';
      if (pathname === '/api/push/unsubscribe') {
        const removed = PUSH_RUNTIME.store.deleteSubscription(viewer.principalId, endpoint);
        // The endpoint is a per-browser bearer URL: journal THAT a device was
        // detached, never which one.
        if (removed) {
          emit({
            kind: 'push.unsubscribed',
            actorType: 'principal',
            actorId: viewer.principalId,
            orgId: viewer.orgId,
            summary: 'Notification subscription removed for one browser',
          });
        }
        sendJson(res, 200, { removed });
        return;
      }
      const p256dh = typeof input.keys?.p256dh === 'string' ? input.keys.p256dh : '';
      const auth = typeof input.keys?.auth === 'string' ? input.keys.auth : '';
      let saved: 'created' | 'refreshed';
      try {
        saved = PUSH_RUNTIME.store.saveSubscription({
          principalId: viewer.principalId,
          endpoint,
          p256dh,
          auth,
          // The browser's language, captured now because a push is generated
          // later with no request to read a header off. Anything unrecognised
          // becomes `en` rather than a 400: a wrong language is a far smaller
          // failure than a refused subscription.
          locale: asPushLocale(typeof input.locale === 'string' ? input.locale : null),
        });
      } catch (error) {
        sendJson(res, 400, {
          error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        });
        return;
      }
      // Only a NEW device is a fact worth an audit row. The same browser
      // re-saving its endpoint is repair, not an event: an admin's page load
      // does it unprompted, and journaling that buries the real rows under
      // one line per reload. The unsubscribe branch above already reads this
      // way — `if (removed)`.
      if (saved === 'created') {
        emit({
          kind: 'push.subscribed',
          actorType: 'principal',
          actorId: viewer.principalId,
          orgId: viewer.orgId,
          summary: 'Notification subscription added for one browser',
        });
      }
      sendJson(res, 200, { subscribed: true });
      return;
    }
  }

  // THE HOME PAGE. With the showcase published, a visitor with no session who
  // asks for a bare `/` gets the showcase; everyone else gets the app shell.
  // The test is `servesShowcaseHome`: a query string always means the shell,
  // because `?authNotice=`, `?invite=` and the rehearsal flags are read by it.
  if (
    SHOWCASE &&
    req.method === 'GET' &&
    servesShowcaseHome({
      pathname,
      search: url.search,
      hasSession: Boolean(AUTH?.resolve(req)),
      enabled: true,
    })
  ) {
    sendShowcase(res, 200, renderShowcaseIndex(SHOWCASE.entries(), AUTH_RUNTIME?.publicOrigin ?? null, SHOWCASE_ASSETS));
    return;
  }

  // `/app` is the same shell under a name the showcase can link to: the
  // arrival gate (crystal, handheld notice, sign-in) for a visitor who wants
  // in. It is not a second page to index, and a dev server sees `/`.
  if (pathname === '/' || pathname === '/index.html' || pathname === '/app') {
    // The app shell goes to EVERY browser, authenticated or not: the arrival
    // gate (crystal, tagline) IS the login surface — a new visitor's first
    // touch is the product, not a bare server form. The shell contains no
    // identity or run data, /api/* stays 401 without a session, and whoami
    // only names the configured providers; the no-JS fallback keeps the
    // plain selector at /auth/login.
    if (DEV_UI_URL) {
      const target = new URL(`${pathname === '/app' ? '/' : pathname}${url.search}`, DEV_UI_URL);
      res.writeHead(307, {
        location: target.href,
        'content-length': '0',
        'cache-control': 'no-store',
      });
      res.end();
      return;
    }
    if (!existsSync(UI_HTML_PATH)) {
      send(res, 500, 'viz client missing at ' + UI_HTML_PATH, 'text/plain; charset=utf-8');
      return;
    }
    const requestedLocale = url.searchParams.get('lang');
    const html = injectAppShellSeo(
      readFileSync(UI_HTML_PATH, 'utf8'),
      // `/app` carries the no-origin block: noindex and no canonical.
      pathname === '/app' ? null : (AUTH_RUNTIME?.publicOrigin ?? null),
      {
        locale: isLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE,
        showcaseHome: Boolean(SHOWCASE),
      }
    );
    // `no-cache` permits the service worker's offline copy while requiring
    // normal HTTP caches to revalidate. With the gate on, the login-capable
    // shell also pins that it cannot be framed.
    if (AUTH) {
      res.writeHead(200, {
        ...SHELL_SECURITY_HEADERS,
        'content-type': 'text/html; charset=utf-8',
        'content-length': Buffer.byteLength(html),
        'cache-control': 'no-cache',
      });
      res.end(html);
      return;
    }
    send(res, 200, html, 'text/html; charset=utf-8', 'no-cache');
    return;
  }

  // THE SHOWCASE'S STORY PAGES. No session is read, and none is needed: the
  // pages carry only the allow-listed projection of the delivered runs a
  // platform admin requested in an organisation they founded and still own
  // (`showcase.ts`). GET only and its own CSP. `/showcase` itself is the home
  // page now, so it answers with a redirect to `/`.
  if (pathname === '/showcase' || pathname.startsWith('/showcase/')) {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!SHOWCASE) {
      send(res, 404, 'not found', 'text/plain; charset=utf-8');
      return;
    }
    if (pathname === '/showcase' || pathname === '/showcase/') {
      res.writeHead(301, { location: '/', 'content-length': '0', 'cache-control': 'public, max-age=3600' });
      res.end();
      return;
    }
    const entry = SHOWCASE.entry(pathname.slice('/showcase/'.length));
    if (!entry) {
      sendShowcase(res, 404, renderShowcaseNotFound(SHOWCASE_ASSETS, AUTH_RUNTIME?.publicOrigin ?? null));
      return;
    }
    const answers = new Map(
      entry.episodes.map((episode) => [episode.id, SHOWCASE.answer(entry.id, episode.id)] as const)
    );
    sendShowcase(res, 200, renderShowcaseEntry(entry, answers, AUTH_RUNTIME?.publicOrigin ?? null, SHOWCASE_ASSETS));
    return;
  }

  // THE OPERATOR'S LEGAL PAGES. Static, sessionless and served only by the
  // deployment they describe (`servesLegalPages`): a self-hosted instance
  // must not publish atoma.run's operator as its own.
  if (isLegalPath(pathname)) {
    if (!methodAllowed(req, res, 'GET')) return;
    const origin = AUTH_RUNTIME?.publicOrigin ?? null;
    if (!origin || !servesLegalPages(origin)) {
      send(res, 404, 'not found', 'text/plain; charset=utf-8');
      return;
    }
    const html = renderLegalPage(pathname, origin, LEGAL_FACTS);
    res.writeHead(200, {
      ...LEGAL_SECURITY_HEADERS,
      'content-type': 'text/html; charset=utf-8',
      'content-length': Buffer.byteLength(html),
      // `no-store` for the showcase's reason: the service worker would
      // otherwise keep this navigation as its offline `/`.
      'cache-control': 'no-store',
    });
    res.end(html);
    return;
  }

  if (pathname === OPENAI_APPS_CHALLENGE_PATH) {
    if (!methodAllowed(req, res, 'GET')) return;
    const token = openAiAppsChallenge();
    if (!token) {
      send(res, 404, 'not found', 'text/plain; charset=utf-8');
      return;
    }
    send(res, 200, token, 'text/plain; charset=utf-8');
    return;
  }

  if (pathname === '/robots.txt') {
    if (!methodAllowed(req, res, 'GET')) return;
    send(
      res,
      200,
      robotsTxt(AUTH_RUNTIME?.publicOrigin ?? null),
      'text/plain; charset=utf-8',
      'public, max-age=3600'
    );
    return;
  }

  if (pathname === '/sitemap.xml') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!AUTH_RUNTIME) {
      send(res, 404, 'not found', 'text/plain; charset=utf-8');
      return;
    }
    send(
      res,
      200,
      sitemapXml(AUTH_RUNTIME.publicOrigin, {
        paths: [
          ...(servesLegalPages(AUTH_RUNTIME.publicOrigin) ? LEGAL_PATHS : []),
          ...(SHOWCASE ? SHOWCASE.entries().slice(0, 200).map((entry) => `/showcase/${entry.id}`) : []),
        ],
        showcaseHome: Boolean(SHOWCASE),
      }),
      'application/xml; charset=utf-8',
      'public, max-age=3600'
    );
    return;
  }

  // API TOKENS — a principal's bearer for the MCP, self-scoped from the
  // session, bound to the ACTIVE organisation, revocable, journaled at both
  // ends. The plaintext is returned once by the POST and never again.
  if (pathname === '/api/tokens' || pathname.startsWith('/api/tokens/')) {
    if (!AUTH_RUNTIME || !AUTH?.store) {
      if (pathname === '/api/tokens' && req.method === 'GET') {
        sendJson(res, 200, {
          mode: 'operator', tokens: [], mcpUrl: `http://127.0.0.1:${cli.port}/mcp`,
        });
      } else {
        sendJson(res, 409, { error: 'API tokens require an authenticated deployment' });
      }
      return;
    }
    const viewer = AUTH.resolve(req);
    if (!viewer) {
      sendJson(res, 401, { error: 'authentication required' });
      return;
    }
    const authStore = AUTH.store;
    if (pathname === '/api/tokens' && req.method === 'GET') {
      sendJson(res, 200, { mode: 'bearer', tokens: authStore.listApiTokens(viewer.principalId), mcpUrl: new URL('/mcp', AUTH_RUNTIME.publicOrigin).href });
      return;
    }
    if (pathname === '/api/tokens' && req.method === 'POST') {
      if (!sameOrigin(req, res)) return;
      if (!roleAtLeast(viewer.role, 'org:viewer')) {
        sendJson(res, 403, { error: 'organisation membership required' });
        return;
      }
      let body: { label?: unknown } = {};
      try {
        body = JSON.parse((await readBodyBounded(req, 2_048)).toString('utf8') || '{}') as { label?: unknown };
      } catch {
        sendJson(res, 400, { error: 'request body is not valid JSON' });
        return;
      }
      const minted = authStore.createApiToken({
        principalId: viewer.principalId,
        orgId: viewer.orgId,
        label: typeof body.label === 'string' ? body.label : 'MCP token',
      });
      emit({
        kind: 'token.created',
        actorType: 'principal',
        actorId: viewer.principalId,
        orgId: viewer.orgId,
        summary: `API token created for the MCP (${eventLabel(typeof body.label === 'string' ? body.label : 'MCP token')})`,
        detail: { tokenId: minted.tokenId },
      });
      sendJson(res, 201, { ...minted, mcpUrl: new URL('/mcp', AUTH_RUNTIME.publicOrigin).href });
      return;
    }
    const revoke = pathname.match(/^\/api\/tokens\/([^/]+)$/);
    if (revoke && req.method === 'DELETE') {
      if (!sameOrigin(req, res)) return;
      const tokenId = decodePathComponent(revoke[1]!);
      const revoked = tokenId ? authStore.revokeApiToken(viewer.principalId, tokenId) : false;
      if (revoked) {
        emit({
          kind: 'token.revoked',
          actorType: 'principal',
          actorId: viewer.principalId,
          orgId: viewer.orgId,
          summary: 'API token revoked',
          detail: { tokenId },
        });
      }
      sendJson(res, revoked ? 200 : 404, { revoked });
      return;
    }
    res.writeHead(405, { allow: 'GET, POST, DELETE', 'content-length': '0', 'cache-control': 'no-store' });
    res.end();
    return;
  }

  if (PROJECTS_RUNTIME && AUTH) {
    const viewer = AUTH.resolve(req);
    if (pathname === '/api/assistant' && ASSISTANT && AUTH_RUNTIME) {
      await assistantHttp(req, res, {
        resolve: () => AUTH.resolve(req), sameOrigin: () => sameOrigin(req, res),
        readBody: () => readBodyBounded(req, 24_000), service: ASSISTANT,
        connect: async () => {
          const grant = ASSISTANT_GRANTS.issue(() => AUTH.resolve(req));
          try {
            const client = await connectAssistantMcp(new URL(`http://127.0.0.1:${cli.port}/mcp`), AUTH_RUNTIME.publicOrigin.host, grant.token);
            return { signal: client.signal, call: (name, args, task) => client.call(name, args, task),
              close: async () => { try { await client.close(); } finally { grant.release(); } } };
          } catch (error) { grant.release(); throw error; }
        },
      });
      return;
    }
    if (pathname === '/api/github/installations') {
      if (!methodAllowed(req, res, 'GET')) return;
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      sendJson(res, 200, PROJECTS_RUNTIME.projects.listInstallations(viewer));
      return;
    }

    if (pathname === '/api/projects') {
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      if (req.method === 'GET') {
        try {
          const params = new URL(req.url!, 'http://localhost').searchParams;
          const query = projectReaderQuery(params);
          sendJsonRevalidated(req, res, withHostedUrls(Object.keys(query).length ? PROJECTS_RUNTIME.projects.projectPage(viewer, query)
            : PROJECTS_RUNTIME.projects.listProjects(viewer)));
        } catch (error) {
          if (!(error instanceof ProjectHttpError)) throw error;
          sendJson(res, error.status, { error: error.message });
        }
        return;
      }
      if (req.method === 'POST') {
        if (!sameOrigin(req, res)) return;
        try {
          sendJson(res, 201, await PROJECTS_RUNTIME.projects.createProject(req, viewer));
        } catch (error) {
          if (error instanceof ProjectHttpError) {
            sendJson(res, error.status, { error: error.message });
            return;
          }
          throw error;
        }
        return;
      }
      res.writeHead(405, { allow: 'GET, POST', 'content-length': '0', 'cache-control': 'no-store' });
      res.end();
      return;
    }

    const workspaceRead = pathname.match(/^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/workspace$/);
    if (workspaceRead) {
      if (!methodAllowed(req, res, 'GET')) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        const params = new URL(req.url!, 'http://localhost').searchParams;
        const filePath = params.get('path') ?? undefined;
        if (params.get('format') === 'bytes' && filePath !== undefined) {
          const bytes = PROJECTS_RUNTIME.projects.workspace(viewer, workspaceRead[1]!, workspaceRead[2]!, filePath, 'bytes');
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': 'attachment',
            'Content-Length': bytes.length,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
          });
          res.end(bytes);
        } else sendJson(res, 200, PROJECTS_RUNTIME.projects.workspace(viewer, workspaceRead[1]!, workspaceRead[2]!, filePath));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message });
      }
      return;
    }

    const clientQuestionRoute = pathname.match(/^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/question$/);
    if (clientQuestionRoute) {
      if (req.method !== 'GET' && req.method !== 'POST') { res.writeHead(405, { allow: 'GET, POST', 'content-length': '0' }); res.end(); return; }
      if (req.method === 'POST' && !sameOrigin(req, res)) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        const service = PROJECTS_RUNTIME.projects;
        sendJson(res, 200, req.method === 'POST'
          ? await service.answerRunQuestion(req, viewer, clientQuestionRoute[1]!, clientQuestionRoute[2]!)
          : service.runQuestion(viewer, clientQuestionRoute[1]!, clientQuestionRoute[2]!));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message, problem: error.problem });
      }
      return;
    }

    const contextRoute = pathname.match(/^\/api\/projects\/([^/]+)\/context$/);
    if (contextRoute) {
      if (req.method !== 'GET' && req.method !== 'PUT') {
        res.writeHead(405, { allow: 'GET, PUT', 'content-length': '0' }); res.end(); return;
      }
      if (req.method === 'PUT' && !sameOrigin(req, res)) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        const query: Record<string, unknown> = Object.fromEntries(new URL(req.url!, 'http://localhost').searchParams);
        for (const key of ['version', 'beforeVersion', 'limit']) if (key in query) query[key] = Number(query[key]);
        const service = PROJECTS_RUNTIME.projects;
        sendJson(res, 200, req.method === 'PUT'
          ? await service.updateProjectContext(req, viewer, contextRoute[1]!)
          : service.projectContext(viewer, contextRoute[1]!, query));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message, problem: error.problem });
      }
      return;
    }

    const readinessRead = pathname.match(/^\/api\/projects\/([^/]+)\/readiness$/);
    const clientRunRead = pathname.match(/^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/(status|artifacts|file|compare|review|search)$/);
    if (readinessRead || clientRunRead) {
      if (!methodAllowed(req, res, 'GET')) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        const params = new URL(req.url!, 'http://localhost').searchParams;
        const service = PROJECTS_RUNTIME.projects;
        const query: Record<string, unknown> = Object.fromEntries(params);
        for (const key of ['offset', 'limit', 'maxExcerptBytes']) if (params.has(key)) query[key] = Number(params.get(key));
        if (clientRunRead?.[3] === 'search') {
          if (params.has('includeRelated')) {
            if (!['true', 'false'].includes(params.get('includeRelated')!)) throw new ProjectHttpError(400, 'invalid includeRelated');
            query['includeRelated'] = params.get('includeRelated') === 'true';
          }
          if (params.has('filters')) { try { query['filters'] = JSON.parse(params.get('filters')!); } catch { throw new ProjectHttpError(400, 'invalid filters'); } }
          sendJson(res, 200, await service.searchCode(viewer, clientRunRead[1]!, clientRunRead[2]!, query));
          return;
        }
        const payload = readinessRead ? service.projectReadiness(viewer, readinessRead[1]!)
          : clientRunRead![3] === 'status' ? service.projectRunStatus(viewer, clientRunRead![1]!, clientRunRead![2]!)
            : clientRunRead![3] === 'review' ? service.reviewRun(viewer, clientRunRead![1]!, clientRunRead![2]!)
            : clientRunRead![3] === 'compare' ? service.compareRuns(viewer, clientRunRead![1]!, clientRunRead![2]!, query)
            : clientRunRead![3] === 'artifacts' ? service.artifacts(viewer, clientRunRead![1]!, clientRunRead![2]!, query)
              : service.artifactFile(viewer, clientRunRead![1]!, clientRunRead![2]!, query);
        // The receipt card polls the review every 5 s while a run is delivered:
        // an unchanged review answers an empty 304, like the polled lists.
        if (clientRunRead?.[3] === 'review') sendJsonRevalidated(req, res, payload);
        else sendJson(res, 200, payload);
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message, problem: error.problem });
      }
      return;
    }

    const hostedProject = pathname.match(HOSTING_ROUTE);
    if (hostedProject) {
      await hostingHttp(hostedProject, {
        viewer,
        methodAllowed: method => methodAllowed(req, res, method),
        sameOrigin: () => sameOrigin(req, res),
        readBody: () => readBodyBounded(req, 4096),
        runtime: hostingRuntime,
        send: (status, body) => sendJson(res, status, body),
        history: url.searchParams.get('history') === '1',
      });
      return;
    }

    const deploymentSetting = pathname.match(/^\/api\/projects\/([^/]+)\/deployment$/);
    if (deploymentSetting) {
      if (!methodAllowed(req, res, 'PUT') || !sameOrigin(req, res)) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        sendJson(res, 200, await PROJECTS_RUNTIME.projects.setDeploymentDestination(req, viewer, deploymentSetting[1]!));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message });
      }
      return;
    }

    const hostingAddress = pathname.match(/^\/api\/projects\/([^/]+)\/hosting-address$/);
    if (hostingAddress) {
      if (!methodAllowed(req, res, 'PUT') || !sameOrigin(req, res)) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        sendJson(res, 200, await PROJECTS_RUNTIME.projects.setHostingSubdomain(req, viewer, hostingAddress[1]!));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message });
      }
      return;
    }

    const upstreamSetting = pathname.match(/^\/api\/projects\/([^/]+)\/upstream$/);
    if (upstreamSetting) {
      if (!methodAllowed(req, res, 'PUT') || !sameOrigin(req, res)) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      try {
        sendJson(res, 200, await PROJECTS_RUNTIME.projects.setFollowUpstream(req, viewer, upstreamSetting[1]!));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message });
      }
      return;
    }

    const projectLearning = pathname.match(/^\/api\/projects\/([^/]+)\/learning$/);
    if (projectLearning && req.method === 'GET') {
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      const projectId = decodePathComponent(projectLearning[1]!);
      if (!projectId) { sendJson(res, 400, { error: 'bad project id' }); return; }
      try {
        const params = new URL(req.url!, 'http://localhost').searchParams;
        const input = { ...Object.fromEntries(params), ...(params.has('limit') ? { limit: Number(params.get('limit')) } : {}) };
        sendJson(res, 200, PROJECTS_RUNTIME.projects.projectLearning(viewer, projectId, input));
      } catch (error) {
        if (!(error instanceof ProjectHttpError)) throw error;
        sendJson(res, error.status, { error: error.message });
      }
      return;
    }

    const projectRuns = pathname.match(/^\/api\/projects\/([^/]+)\/runs$/);
    if (projectRuns) {
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      const projectId = decodePathComponent(projectRuns[1]!);
      if (!projectId) {
        sendJson(res, 400, { error: 'bad project id' });
        return;
      }
      if (req.method === 'GET') {
        try {
          const query = projectReaderQuery(new URL(req.url!, 'http://localhost').searchParams);
          sendJsonRevalidated(req, res, Object.keys(query).length ? PROJECTS_RUNTIME.projects.projectRunsPage(viewer, projectId, query)
            : PROJECTS_RUNTIME.projects.listProjectRuns(viewer, projectId));
        } catch (error) {
          if (error instanceof ProjectHttpError) {
            sendJson(res, error.status, { error: error.message });
            return;
          }
          throw error;
        }
        return;
      }
      if (req.method === 'POST') {
        if (!sameOrigin(req, res)) return;
        try {
          sendJson(res, 201, await PROJECTS_RUNTIME.projects.startProjectRun(req, viewer, projectId));
        } catch (error) {
          if (error instanceof ProjectHttpError) {
            sendJson(res, error.status, { error: error.message });
            return;
          }
          throw error;
        }
        return;
      }
      res.writeHead(405, { allow: 'GET, POST', 'content-length': '0', 'cache-control': 'no-store' });
      res.end();
      return;
    }

    const checkpointControl = pathname.match(/^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/(pause|resume)$/);
    if (checkpointControl) {
      if (!methodAllowed(req, res, 'POST')) return;
      if (!viewer) { sendJson(res, 401, { error: 'authentication required' }); return; }
      if (!sameOrigin(req, res)) return;
      const projectId = decodePathComponent(checkpointControl[1]!);
      const runId = decodePathComponent(checkpointControl[2]!);
      if (!projectId || !runId) { sendJson(res, 400, { error: 'bad project run id' }); return; }
      try {
        sendJson(res, 200, await PROJECTS_RUNTIME.projects.controlCheckpoint(viewer, projectId, runId,
          checkpointControl[3] as 'pause' | 'resume', { door: 'web' }));
      } catch (error) {
        if (error instanceof ProjectHttpError) { sendJson(res, error.status, { error: error.message }); return; }
        throw error;
      }
      return;
    }

    const cancelRun = pathname.match(/^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/cancel$/);
    if (cancelRun) {
      if (!methodAllowed(req, res, 'POST')) return;
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      if (!sameOrigin(req, res)) return;
      const projectId = decodePathComponent(cancelRun[1]!);
      const projectRunId = decodePathComponent(cancelRun[2]!);
      if (!projectId || !projectRunId) {
        sendJson(res, 400, { error: 'bad project run id' });
        return;
      }
      try {
        sendJson(
          res,
          200,
          await PROJECTS_RUNTIME.projects.cancelProjectRun(viewer, projectId, projectRunId)
        );
      } catch (error) {
        if (error instanceof ProjectHttpError) {
          sendJson(res, error.status, { error: error.message });
          return;
        }
        throw error;
      }
      return;
    }

    // PREVIEW. Five thin blocks: authenticate, check same-origin on a
    // mutation, and call the service. Every decision — roles, org binding,
    // which status a failure maps to — lives in `src/preview/httpService.ts`,
    // because a decision made here would be a decision the CLI cannot reach.
    const previewRoute = pathname.match(
      /^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/preview(?:\/(open|heartbeat|stop|restart))?$/
    );
    if (previewRoute) {
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      const preview = PREVIEW_RUNTIME;
      if (!preview) {
        // A deployment that has not configured previews, or could not start
        // the gateway. An operator's problem, and never the member's fault.
        sendJson(res, 503, { error: 'previews are not available on this deployment' });
        return;
      }
      const projectId = decodePathComponent(previewRoute[1]!);
      const projectRunId = decodePathComponent(previewRoute[2]!);
      const action = previewRoute[3];
      if (!projectId || !projectRunId) {
        sendJson(res, 400, { error: 'bad project run id' });
        return;
      }
      try {
        if (!action) {
          if (!methodAllowed(req, res, 'GET')) return;
          sendJson(res, 200, preview.service.status(viewer, projectId, projectRunId));
          return;
        }
        if (!methodAllowed(req, res, 'POST')) return;
        if (!sameOrigin(req, res)) return;
        let body: unknown;
        try {
          body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, { error: 'request body is not valid JSON' });
          return;
        }
        if (action === 'open' || action === 'restart') {
          const options = previewOpenOptionsSchema.safeParse(body);
          if (!options.success) {
            sendJson(res, 400, { error: 'invalid preview open options' });
            return;
          }
          const answered =
            action === 'open'
              ? await preview.service.open(viewer, projectId, projectRunId, options.data)
              : await preview.service.restart(viewer, projectId, projectRunId, options.data);
          if (answered.body.retryAfterSeconds !== undefined) {
            res.setHeader('retry-after', String(answered.body.retryAfterSeconds));
          }
          sendJson(res, answered.status, answered.body);
          return;
        }
        if (action === 'heartbeat') {
          const generation = Number((body as { generation?: unknown }).generation);
          if (!Number.isInteger(generation) || generation <= 0) {
            sendJson(res, 400, { error: 'a heartbeat names the generation it is for' });
            return;
          }
          sendJson(
            res,
            200,
            preview.service.heartbeat(viewer, projectId, projectRunId, generation)
          );
          return;
        }
        sendJson(res, 200, await preview.service.stop(viewer, projectId, projectRunId));
      } catch (error) {
        if (error instanceof ProjectHttpError) {
          // A capacity refusal carries the delay: a caller that retried
          // immediately would spend the quota it is waiting for.
          if (error.status === 429) res.setHeader('retry-after', '30');
          sendJson(res, error.status, { error: error.message });
          return;
        }
        throw error;
      }
      return;
    }

    const previewEgress = pathname.match(/^\/api\/projects\/([^/]+)\/preview-egress$/);
    if (previewEgress) {
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      const preview = PREVIEW_RUNTIME;
      if (!preview) {
        sendJson(res, 503, { error: 'previews are not available on this deployment' });
        return;
      }
      const projectId = decodePathComponent(previewEgress[1]!);
      if (!projectId) {
        sendJson(res, 400, { error: 'bad project id' });
        return;
      }
      try {
        if (req.method === 'GET') {
          sendJson(res, 200, preview.service.listEgress(viewer, projectId));
          return;
        }
        if (req.method === 'PUT') {
          if (!sameOrigin(req, res)) return;
          let body: unknown;
          try {
            body = JSON.parse((await readBodyBounded(req, 4_096)).toString('utf8') || '{}');
          } catch {
            sendJson(res, 400, { error: 'request body is not valid JSON' });
            return;
          }
          const hosts = (body as { hosts?: unknown }).hosts;
          if (!Array.isArray(hosts)) {
            sendJson(res, 400, { error: 'expected a hosts array' });
            return;
          }
          sendJson(res, 200, await preview.service.replaceEgress(viewer, projectId, hosts));
          return;
        }
        res.writeHead(405, {
          allow: 'GET, PUT',
          'content-length': '0',
          'cache-control': 'no-store',
        });
        res.end();
      } catch (error) {
        if (error instanceof ProjectHttpError) {
          sendJson(res, error.status, { error: error.message });
          return;
        }
        throw error;
      }
      return;
    }

    const retryPublish = pathname.match(/^\/api\/projects\/([^/]+)\/runs\/([^/]+)\/(publish|github-access|accept)$/);
    if (retryPublish) {
      if (!methodAllowed(req, res, 'POST')) return;
      if (!viewer) {
        sendJson(res, 401, { error: 'authentication required' });
        return;
      }
      if (!sameOrigin(req, res)) return;
      const projectId = decodePathComponent(retryPublish[1]!);
      const projectRunId = decodePathComponent(retryPublish[2]!);
      if (!projectId || !projectRunId) {
        sendJson(res, 400, { error: 'bad project run id' });
        return;
      }
      try {
        sendJson(
          res,
          200,
          await (retryPublish[3] === 'accept'
            ? PROJECTS_RUNTIME.projects.acceptDeliveryRequest(req, viewer, projectId, projectRunId)
            : retryPublish[3] === 'github-access'
            ? PROJECTS_RUNTIME.projects.continueGitHubAccess(viewer, projectId, projectRunId, { door: 'web' })
            : PROJECTS_RUNTIME.projects.retryPublication(viewer, projectId, projectRunId))
        );
      } catch (error) {
        if (error instanceof ProjectHttpError) {
          sendJson(res, error.status, { error: error.message });
          return;
        }
        throw error;
      }
      return;
    }
  }

  if (pathname === '/api/runs') {
    try {
      const viewer = AUTH?.resolve(req) ?? null;
      sendJsonRevalidated(req, res, runIndexPage(viewer, url.searchParams));
    }
    catch (error) {
      if (!(error instanceof ProjectHttpError)) throw error;
      sendJson(res, error.status, { error: error.message });
    }
    return;
  }

  if (pathname.startsWith('/api/runs/')) {
    const id = decodePathComponent(pathname.slice('/api/runs/'.length));
    if (id === null || !/^[A-Za-z0-9_.:-]+$/.test(id)) {
      sendJson(res, 400, { error: 'bad id' });
      return;
    }
    let file: string | null;
    try { file = resolveRunFile(id, AUTH?.resolve(req) ?? null); }
    catch (error) {
      if (!(error instanceof ProjectHttpError)) throw error;
      sendJson(res, error.status, { error: error.message });
      return;
    }
    if (!file) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    const afterRaw = url.searchParams.get('after');
    const after = afterRaw === null ? undefined : Number(afterRaw);
    if (after !== undefined && (!Number.isInteger(after) || after < 0)) {
      sendJson(res, 400, { error: 'bad after' });
      return;
    }
    // Large traces use the same delta wire, streamed from one recorder snapshot.
    const read = readBoundedRunFile(file);
    if (!read.ok) {
      if (read.reason === 'overCeiling') {
        await sendTraceResponse(req, res, traceDocumentChunks(file, after));
        return;
      }
      // Unlinked, replaced, or no longer a regular file since it resolved.
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    const body = read.bytes;
    // DELTA MODE (?after=<n>): the live poll re-fetched the WHOLE run every
    // second, so a long run re-shipped a growing payload ~60×/minute to
    // learn about a handful of new events. With `after`, the response
    // carries the run header (totals, endedAt, result…) plus ONLY the
    // events past index n, and `eventsFrom` tells the client where the
    // slice starts. Absent the param the full run is served byte-for-byte
    // as before — first load, non-live runs, and any other consumer are
    // untouched.
    //
    if (after !== undefined) {
      const run = safeParseJson<{ events?: unknown[]; attestations?: unknown } | null>(body.toString('utf8'), null);
      if (!run || !Array.isArray(run.events)) {
        // Unparseable or shapeless on disk (a torn partial write): fall
        // back to the full body rather than inventing a delta.
        await sendTraceResponse(req, res, body);
        return;
      }
      const total = run.events.length;
      // A shrunken event list means this is a DIFFERENT run than the one
      // the client is diffing against (id reuse / rewritten trace) — send
      // everything and let the client resync from scratch.
      const from = after <= total ? after : 0;
      const { attestations: _archives, ...delta } = run;
      await sendTraceResponse(req, res, JSON.stringify({ ...delta, events: run.events.slice(from), eventsFrom: from, eventsTotal: total }));
      return;
    }
    await sendTraceResponse(req, res, body);
    return;
  }

  if (pathname === '/api/registries') {
    const viewer = AUTH?.resolve(req) ?? null;
    sendJson(res, 200, listRegistries().map((registry) => registrySummaryFor(registry, viewer)));
    return;
  }

  if (pathname === '/api/burnin') {
    sendJson(res, 200, loadBurnin());
    return;
  }

  if (pathname === '/api/skills') {
    sendJson(res, 200, listSkillNamespaces());
    return;
  }

  if (pathname.startsWith('/api/skills/')) {
    const rest = decodePathComponent(pathname.slice('/api/skills/'.length));
    if (rest === null) {
      sendJson(res, 400, { error: 'bad skill path' });
      return;
    }
    const parts = rest.split('/').filter(Boolean);
    // Validate every component up-front so a malformed segment can't
    // slip past the SkillRegistry path-component check (which throws
    // on unsafe chars but produces a less friendly HTTP response).
    if (parts.length === 0 || parts.some((p) => !/^[A-Za-z0-9._-]+$/.test(p))) {
      sendJson(res, 400, { error: 'bad skill path' });
      return;
    }
    if (parts.length === 1) {
      try {
        sendJson(res, 200, listSkillsForL1(parts[0]!));
      } catch (err) {
        sendJson(res, 500, { error: (err as Error).message });
      }
      return;
    }
    if (parts.length === 2) {
      try {
        const skill = getSkillById(parts[0]!, parts[1]!);
        if (!skill) {
          sendJson(res, 404, { error: 'skill not found', l1: parts[0], id: parts[1] });
          return;
        }
        sendJson(res, 200, skill);
      } catch (err) {
        sendJson(res, 500, { error: (err as Error).message });
      }
      return;
    }
    sendJson(res, 400, { error: 'bad skill path' });
    return;
  }

  if (pathname.startsWith('/api/registry/')) {
    const id = decodePathComponent(pathname.slice('/api/registry/'.length));
    if (id === null || !/^[A-Za-z0-9_.-]+$/.test(id)) {
      sendJson(res, 400, { error: 'bad id' });
      return;
    }
    try {
      const dump = dumpRegistry(id);
      if (!dump) {
        sendJson(res, 404, { error: 'unknown registry id', id });
        return;
      }
      sendJson(res, 200, { ...dump, registry: registrySummaryFor(dump.registry, AUTH?.resolve(req) ?? null) });
    } catch (err) {
      sendJson(res, 500, { error: (err as Error).message });
    }
    return;
  }

  if (pathname === '/api/goal-guidance') {
    // READ-ONLY, and deliberately so: it returns compile-time constants — the
    // goal guidance for the shell and frozen MUI fallback — NOT a way to start
    // anything. The GPU Projects view now directs customers to MCP. This
    // route is UNGATED, which is exactly why it stays a reader: a run can call
    // BACK into this server (`fetch_url` has no URL allowlist by design, and
    // run_shell's is "STEERING, not a boundary"), so an ungated launcher here
    // would be reachable by the very code it would have to gate, and any
    // secret served over HTTP would be readable by it too. Project mutations
    // remain on authenticated routes, where a session the run does not hold
    // is the boundary.
    //
    // The run's default db path and workspace are NOT exposed: the run
    // resolves `process.env[...] ?? default` against ITS OWN environment, so
    // publishing the static default would state a fact that may be false.
    sendJson(res, 200, {
      launchEnabled: false,
      guidance: {
        npmScript: GOAL_GUIDANCE.npmScript,
        help: GOAL_GUIDANCE.help,
        examples: [...GOAL_GUIDANCE.examples],
      },
    });
    return;
  }

  const assetPath = resolve(CLIENT_DIR, `.${pathname}`);
  const assetRelative = relative(CLIENT_DIR, assetPath);
  if (
    assetRelative !== '' &&
    !assetRelative.startsWith('..') &&
    !assetRelative.startsWith('/') &&
    existsSync(assetPath) &&
    statSync(assetPath).isFile()
  ) {
    // `scripts/viz-precompress.mjs` decides which assets get a Brotli sibling;
    // its presence is the whole rule here, so the two can never disagree.
    const brotliPath = `${assetPath}.br`;
    const compressible = existsSync(brotliPath) && statSync(brotliPath).isFile();
    const compressed = compressible && acceptsBrotli(req.headers['accept-encoding']);
    const body = readFileSync(compressed ? brotliPath : assetPath);
    const versionedShowcase = `${pathname}${url.search}` === SHOWCASE_ASSETS.markScript;
    res.writeHead(200, {
      'content-type': assetContentType(assetPath),
      'content-length': body.length,
      'cache-control': versionedShowcase ? 'public, max-age=31536000, immutable' : staticCacheControl(assetPath),
      ...(compressible ? { vary: 'Accept-Encoding' } : {}),
      ...(compressed ? { 'content-encoding': 'br' } : {}),
    });
    res.end(body);
    return;
  }

  send(res, 404, 'not found', 'text/plain; charset=utf-8');
}

if (EXECUTOR_MODE) {
  if (!PROJECTS_RUNTIME) throw new Error('Executor requires the authenticated project runtime');
  let computeServer: import('node:http').Server | undefined;
  await startExecutorHost({ socket: EXECUTOR_OWN_SOCKET!, activeSocket: EXECUTOR_SOCKET!,
    release: resolve(HERE, '../..'), coordinator: PROJECTS_RUNTIME.coordinator,
    preview: () => computePreviewRuntime.current,
    onRunAdmitted: run => PROJECTS_RUNTIME.projects.journalRunStarted(run),
    workIdle: () => !ANALYST?.health().inFlight && !ASSAYER?.health().inFlight && (EVENTS?.listenersIdle() ?? true) && storeMutexesIdle(),
    yieldBackground: yieldLocalBackground,
    snapshot: () => ({ analyst: ANALYST?.health() ?? null, assayer: ASSAYER?.health() ?? null }),
    initialize: async () => {
      if (!COMPUTE) return;
      const socket = process.env['ATOMA_EXECUTOR_COMPUTE_SOCKET'];
      if (!socket || !socket.startsWith('/') || Buffer.byteLength(socket) > 100) throw new Error('Compute executor requires its public Unix socket');
      // The private RPC listener is already owned by this process. Only now
      // may a stale public socket from that same dead generation be removed.
      if (existsSync(socket)) {
        if (!lstatSync(socket).isSocket()) throw new Error('Compute gateway path is not a socket');
        unlinkSync(socket);
      }
      computeServer = createServer((_req, res) => res.writeHead(404).end());
      attachComputeRuntime(computeServer, true);
      await new Promise<void>((done, reject) => { computeServer!.once('error', reject); computeServer!.listen(socket, done); });
      // This is the authenticated device protocol only, as on loopback TCP.
      // It never exposes the host-private execution RPC listener.
      chmodSync(socket, 0o666);
      computeServer.once('close', () => { try { unlinkSync(socket); } catch { /* A prior cleanup may already have removed it. */ } });
    },
    onDemoted: () => COMPUTE_GATEWAY?.closeIdle(session => PROJECTS_RUNTIME.coordinator.hasActiveComputeDevice(session.deviceId)),
    retirementConfirmed: () => existsSync(`${EXECUTOR_OWN_SOCKET}.retire`),
    onIdle: () => {
      COMPUTE_GATEWAY?.close();
      if (computeServer) computeServer.close(() => process.exit(0));
      else process.exit(0);
    },
  });
  console.log(`Atoma run executor — ${EXECUTOR_OWN_SOCKET}`);
} else server.listen(cli.port, cli.host, () => {
  console.log(`Atoma viz server — http://${cli.host}:${cli.port}/`);
  if (AUTH) {
    console.log(
      `auth: REQUIRED (providers: ${AUTH_RUNTIME!.providers.map((provider) => provider.id).join(', ')}; origin: ${AUTH_RUNTIME!.publicOrigin.origin})`
    );
    console.log(
      `project runs: ${join(PROJECTS_ROOT, 'orgs', '<orgId>', 'projects', '<projectId>', 'runs', '<runId>')}`
    );
  } else {
    console.log('auth: none (set ATOMA_VIZ_AUTH=1 to require login)');
    console.log(`serving runs from: ${RUNS_DIR}`);
    if (!existsSync(RUNS_DIR)) {
      console.log(`(directory does not exist yet — it will be created when a run is recorded)`);
    }
  }
  // THE WATCH, in the banner beside auth and the registries — the honest
  // substitute for a whole-stack command. `npm run viz` starts the API, the UI
  // and this; there is nothing else to launch, so there is nothing to name.
  const health = sentinelHealth();
  if (health.armed) {
    console.log(
      `sentinel: watching every ${Math.round(health.intervalMs / 1000)}s ` +
        `(${sentinelRuleTable().length} rules, zero tokens, flagging only)`
    );
    // The same obligation the CLI banner carries: a laptop that sleeps stops
    // watching exactly while the run it was watching keeps spending. The
    // command is the HOST's own, and on a platform that cannot start a run
    // there is nothing to say — see `sleepInhibitorHint`.
    const inhibitor = sleepInhibitorHint();
    if (inhibitor) {
      console.log(`  keep this machine awake alongside long runs: ${inhibitor}`);
    }
  } else if (health.reason === 'ungated') {
    console.log('sentinel: off (no platform journal on this path — npm run sentinel writes its own)');
  } else if (health.reason === 'lease-held' && health.incumbent) {
    console.log(
      `sentinel: off — ${health.incumbent.source} pid ${health.incumbent.ownerPid} holds the watch on this store`
    );
  } else {
    console.log(`sentinel: off (${health.reason})`);
  }
  if (ANALYST) {
    const analyst = ANALYST.health();
    console.log(
      `analyst: on (quiet ${Math.round(analyst.quietMs / 1000)}s, ${analyst.queued} finished run(s) queued; ` +
        `spends ${analystProvider().selector} — see src/supervisor/AGENTS.md)`
    );
  } else if (ANALYST_REFUSED) {
    console.log(`analyst: off (${ANALYST_REFUSED})`);
  } else if (EVENTS && PROJECTS_RUNTIME) {
    console.log('analyst: off (ATOMA_VIZ_ANALYST=1 to analyse finished runs on this host)');
  }
  // docs/decisions/jev-decisions-2026-09-28.md: Jev is on by default for every run, so
  // without this line a missing key would turn it off with nothing saying so.
  console.log(describeJevAdmission(process.env));
  console.log(
    AUTH_RUNTIME
      ? `mcp: ${new URL('/mcp', AUTH_RUNTIME.publicOrigin).href} (bearer API token from /api/tokens or npm run auth -- token)`
      : `mcp: http://${cli.host}:${cli.port}/mcp (operator, loopback, no token)`
  );
  if (ASSAYER) {
    console.log('assayer: on (recipes judged by execution when the machine is idle; ATOMA_VIZ_ASSAYER=0 to disable)');
  } else if (ASSAYER_REFUSED) {
    console.log(`assayer: off (${ASSAYER_REFUSED})`);
  }
  if (PROJECTS_RUNTIME?.githubConfig) {
    console.log(`github app: ${PROJECTS_RUNTIME.githubConfig.appSlug}`);
  } else if (PROJECTS_RUNTIME) {
    console.log('github app: not configured');
  }
  console.log('registries exposed:');
  for (const d of DBS) {
    const mark = existsSync(d.path) ? '✓' : '✗';
    console.log(`  [${mark}] ${d.id}  ${d.path}`);
  }
  const skillsMark = existsSync(SKILLS_DIR) ? '✓' : '✗';
  console.log(`skills root: [${skillsMark}] ${SKILLS_DIR}`);
});
