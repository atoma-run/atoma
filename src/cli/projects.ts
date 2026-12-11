#!/usr/bin/env tsx
/**
 * atoma projects CLI — start and inspect ORGANISATION-SCOPED runs.
 *
 * Why this exists: the operator runner (`npm run run:build`) writes to the
 * `./runs` corpus, which the gated visualizer deliberately never mixes with
 * an organisation's project traces (`src/projects/AGENTS.md`). So a run an
 * operator starts from a terminal was, until now, invisible to the account
 * that owns the instance. Browser launches lived only on the authenticated
 * project routes, and there was no way to start one on somebody's behalf
 * without a session.
 *
 * This CLI is that missing path. It is an OPERATOR tool, like `auth`: it
 * reads the store on disk, so possession of the machine is the credential.
 * The run is attributed to the principal named by `--as`, appears in that
 * organisation's project corpus, and shows up in the gated visualizer next
 * to browser-started runs.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { AuthStore } from '../auth/store.js';
import { planShowsAttribution } from '../contracts/accountPlan.js';
import { snapshotProviderRegistry } from '../auth/providers.js';
import { ConnectorService } from '../connectors/service.js';
import { ConnectorStore } from '../connectors/store.js';
import { connectorFetch } from '../connectors/guardedFetch.js';
import {
  resolveSecretEncryption,
  SECRET_ENCRYPTION_ENV,
} from '../auth/secretEncryption.js';
import { DEFAULT_PROJECT_RUN_TIMEOUT_MS, MAX_PROJECT_RUN_TIMEOUT_MS, hostSubscriptionPinsOf, ProjectRunCoordinator } from '../projects/coordinator.js';
import { backfillRunTitles, hostRunTitler } from '../projects/runTitle.js';
import { PreviewStore } from '../preview/store.js';
import { recordDeliveredPreview } from '../preview/service.js';
import { GitHubPublisher } from '../projects/publisher.js';
import { hasProjectTables, ProjectStateConflict, ProjectStore } from '../projects/store.js';
import { ProjectHttpError } from '../projects/service.js';
import { suiteDisputeReport } from '../projects/suiteDisputes.js';
import { hostSubscriptionSummary, runPayerDetail } from '../contracts/runPayers.js';
import { GitHubStore } from '../github/store.js';
import { GitHubAppClient } from '../github/client.js';
import { snapshotGitHubAppConfig } from '../github/config.js';
import { resolveGitHubUserAccessToken } from '../github/tokens.js';
import { PlatformEventLog } from '../platform/events.js';
import { PlatformSettingsStore } from '../platform/settings.js';
import { eventLabel } from '../contracts/platformEvents.js';
import {
  createProjectInputSchema,
  idempotencyKeySchema,
  DEFAULT_REPOSITORY_VISIBILITY,
  projectSlugFromName,
} from '../contracts/projects.js';
import { storeDbPath } from '../core/stores.js';
import { parseCliArgs } from './args.js';
import { parseChecklistLines, type ApprovedChecklistInput } from '../contracts/acceptanceChecklist.js';
import { applyCheckoutDotenvForSourceEntry } from './loadDotenv.js';
import { executorSocket } from '../projects/executorTransport.js';
import { computeConfiguration } from '../projects/computeConfiguration.js';
import { ComputeDeviceStore } from '../projects/computeDevices.js';

const USAGE = `atoma projects — organisation-scoped runs

usage:
  npm run projects -- list [--db path]
  npm run projects -- create --as <who> --name "<name>" [--repo <repo-name>]
                             [--visibility private|public] [--installation <id>]
                             [--slug <slug>] [--prompt "<text>"]
  npm run projects -- run --project <slug-or-id> --as <principal-id-or-email> "<goal>"
                          [--criteria <file>] [--db path]
  npm run projects -- publish --project <slug-or-id> --as <who> --run <run-id> [--db path]
  npm run projects -- titles [--apply] [--db path]
  npm run projects -- admit-compute <version> [--source <name>] [--db path]
  npm run projects -- withdraw-compute <version> [--db path]
  npm run projects -- disputes [--view rows|review] [--suite <digest>] [--since <iso>]
                               [--until <iso>] [--offset <n>] [--limit <n>] [--db path]

disputes:
  The suite-dispute report, the same body as the platform MCP tool
  atoma_suite_disputes: every counted suite dispute of every organisation, one
  unit per suite digest, ordered by first count, with its outcome as of now.
  READ-ONLY: the store is opened read-only, and no journal row is written
  (possession of the machine is the credential here; the MCP tool journals
  each organisation it reads). Prints JSON. --view rows (default) carries no
  text; --view review and --suite carry UNTRUSTED model-authored text.

admit-compute:
  Records an Atoma Compute application version as admitted, beside the
  deployment's ATOMA_COMPUTE_APP_VERSIONS list. The running server and every
  executor read the record on their next check: no restart, no deployment.
  Idempotent. The release workflow calls it through the host activator once
  it has published a version; --source names who did (default: operator).
  It admits the APPLICATION only: a computer also needs an admitted worker
  image, and ATOMA_COMPUTE_IMAGE_DIGESTS is still edited and deployed by hand.

withdraw-compute:
  Removes such a record. Operator-only: no workflow can ask for it. A version
  the deployment's own list names stays admitted, and the command says so.

titles:
  Names every ENDED run of every organisation that has no short title yet —
  the runs that ended before titles existed. Same call, same model (the
  host's api: ATOMA_MODEL_L1 and its credential) and same write-once store
  method as a run's own end. A DRY RUN until --apply: it lists the runs and
  spends nothing. One call at a time; a run naming gives up on stays untitled.

acceptance criteria:
  --criteria names a text file with ONE criterion per line, the grammar the
  console uses. "GET /api/notes/:id 404 — unknown id is refused" is an HTTP
  criterion (status optional; any 2xx without one); any other line is judged
  by review. The run is checked against exactly these instead of a list it
  drafts itself; one malformed line refuses the launch.

why not run:build:
  \`run:build\` writes the OPERATOR corpus (./runs). A project run is stored
  under the organisation, so it appears in the gated visualizer for the
  account that owns it. The two corpora are never mixed.

subscription transport:
  A project run normally pins every tier to an api:<vendor>:<model> selector
  with a per-run credential, because a sub: selector (claude-cli, codex)
  spends the HOST login session and cannot honour one. That is refused for a
  tenant and allowed for a PLATFORM ADMIN, whose own instance's subscription
  it is. The permission comes from the platform-admin flag, which only \`auth
  grant-admin\` can mint, and every such run is journaled as
  \`run.host_subscription\`.

create:
  Enforces the same rules as the browser route: the repository target must be
  an ACTIVE GitHub installation linked to the principal's organisation, the
  payload goes through the one create schema, and a duplicate slug is refused
  rather than suffixed. The repository itself is created at the first
  PUBLICATION, not here, so a fresh project sits at repository status
  \`pending\`.

  --visibility is chosen ONCE and cannot be changed afterwards: nothing in this
  product can move it, and changing it on GitHub breaks the project. It
  defaults to private, because nothing here reviews what a run publishes.

publish:
  A delivered run awaits client testing and acceptance through atoma_run_accept. \`publish\` re-drives one whose
  publication never reached GitHub — an App configured after the fact, a
  network failure, a name clash since cleared. The publication row is the
  idempotency boundary: 'published' returns as-is, a concurrent 'publishing'
  is left alone, and the manifest is revalidated byte-for-byte against the
  workspace, so a workspace that changed since delivery is refused.

flags:
  --db <path>                use this product store
  --name "<name>"            project name (create only)
  --slug <slug>              slug, derived from the name when omitted
  --repo <repo-name>         GitHub repository name, defaults to the slug
  --installation <id>        GitHub installation; required only if several
  --visibility <v>           private (default) or public — permanent
  --prompt "<text>"          the project's initial prompt, optional
  --project <slug-or-id>     target project (required for run and publish)
  --as <id-or-email>         principal the run is attributed to (required)
  --run <run-id>             the delivered run to publish (publish only)
  --timeout <seconds>        standalone run budget, 60..${MAX_PROJECT_RUN_TIMEOUT_MS / 1000}, default ${DEFAULT_PROJECT_RUN_TIMEOUT_MS / 1000}
  --idempotency-key <key>    reuse this exact run after a disconnected CLI (run only)
  --apply                    name the listed runs (titles only; otherwise a dry run)
  --view <rows|review>       the report's view (disputes only)
  --suite <digest>           one unit in full, by digest or a 16+ character prefix (disputes only)
  --since / --until <iso>    units first counted in this window (disputes only)
  --offset / --limit <n>     page the units, at most 20 a page (disputes only)
  --help                     show this help`;

function safeTerminal(value: string): string {
  return Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? '�' : character;
  })
    .join('')
    .slice(0, 300);
}

function fail(message: string): never {
  process.stderr.write(`atoma projects: ${message}\n`);
  process.exit(1);
}

/**
 * Create a project from the terminal, under the SAME rules as the browser
 * route (`ProjectService.createProject`): one create schema, an installation
 * that must be active and belong to the principal's organisation, and a
 * duplicate slug refused rather than suffixed.
 *
 * It exists because the CLI could list, run and publish — everything except
 * the step that starts it all — so an operator with no browser could not use
 * their own product end to end. The rules are restated here rather than
 * shared, because the service's method takes an HTTP request and a session
 * viewer; what IS shared is the schema and the store method that enforce them.
 */
function createProject(
  auth: AuthStore,
  projects: ProjectStore,
  dbPath: string,
  flags: Record<string, string | undefined>
): void {
  const asRef = flags['as'];
  if (typeof asRef !== 'string' || asRef.length === 0) fail('--as <principal-id-or-email> is required');
  const name = (flags['name'] ?? '').trim();
  if (name.length === 0) fail('--name "<project name>" is required');

  let principal: { principalId: string; displayName: string };
  try {
    principal = auth.resolvePrincipalRef(asRef);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const memberships = auth.listOrganisationsForPrincipal(principal.principalId);
  if (memberships.length === 0) fail(`principal ${principal.principalId} belongs to no organisation`);
  if (memberships.length > 1) {
    fail(
      `${safeTerminal(principal.displayName)} belongs to ${memberships.length} organisations; ` +
        'this command creates in one, so it refuses to guess'
    );
  }
  const orgId = memberships[0]!.orgId;

  // The GitHub App is required, exactly as the route requires it: a project
  // with no repository target is a project that can never publish.
  const github = GitHubStore.open(dbPath);
  const active = github.listInstallations(orgId).filter((row) => row.status === 'active');
  const installationRef = flags['installation'];
  const installation =
    typeof installationRef === 'string' && installationRef.length > 0
      ? active.find((row) => row.installationId === installationRef)
      : active.length === 1
        ? active[0]
        : undefined;
  if (!installation) {
    if (active.length === 0) {
      fail(`organisation ${orgId} has no active GitHub installation — connect one in the visualizer`);
    }
    fail(
      `--installation <id> is required: ${active.length} active installations (` +
        `${active.map((row) => `${row.installationId}=${row.accountLogin}`).join(', ')})`
    );
  }

  const slug = (flags['slug'] ?? projectSlugFromName(name)).trim();
  const repository = (flags['repo'] ?? slug).trim();
  const rawVisibility = flags['visibility'];
  if (rawVisibility !== undefined && rawVisibility !== 'private' && rawVisibility !== 'public') {
    fail('--visibility must be private or public');
  }
  const visibility = rawVisibility ?? DEFAULT_REPOSITORY_VISIBILITY;

  const parsed = createProjectInputSchema.safeParse({
    name,
    slug,
    initialPrompt: flags['prompt'] ?? '',
    repositoryTarget: {
      installationId: installation.installationId,
      owner: installation.accountLogin,
      name: repository,
      visibility,
    },
  });
  if (!parsed.success) {
    fail(
      `invalid project: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`)
        .join('; ')}`
    );
  }

  const events = PlatformEventLog.open(dbPath);
  let project;
  try {
    project = projects.createProject({
      orgId,
      principalId: principal.principalId,
      project: parsed.data,
    });
  } catch (error) {
    // The store names the identity that collided — slug or repository — and
    // both are the same refusal here. It used to be recognised by matching the
    // driver's own UNIQUE prose for the slug alone, which said nothing about a
    // repository collision and, on the folded expression index, names the INDEX
    // rather than the columns (2026-08-27, 3.5). The typed conflict is the
    // contract; the prose match stays as a backstop for the slug index only.
    if (error instanceof ProjectStateConflict) fail(safeTerminal(error.message));
    if (
      error instanceof Error &&
      /UNIQUE constraint failed: projects\./.test(error.message)
    ) {
      fail(`a project identity in this organisation is already taken (${safeTerminal(slug)})`);
    }
    throw error;
  }
  // Same row the route writes, `cli` actor — because that is what asked.
  events.append({
    kind: 'project.created',
    actorType: 'cli',
    actorId: null,
    orgId,
    projectId: project.projectId,
    summary: `Project "${eventLabel(project.name)}" created from the CLI`,
    detail: {
      slug: project.slug,
      visibility: project.repositoryTarget.visibility,
    },
  });

  process.stdout.write(
    `created ${project.slug} (${project.projectId})\n` +
      `  org          ${orgId}\n` +
      `  as           ${safeTerminal(principal.displayName)}\n` +
      `  repository   ${project.repositoryTarget.owner}/${project.repositoryTarget.name}` +
      ` (${project.repositoryTarget.visibility}, permanent)\n` +
      `  installation ${installation.installationId} ${installation.accountLogin}` +
      ` (${installation.targetType})\n` +
      `  status       repository ${project.repositoryStatus} — created at the first publication\n` +
      `\nstart a run:\n` +
      `  npm run projects -- run --project ${project.slug} --as ${safeTerminal(asRef)} "<goal>"\n`
  );
}

/**
 * The project the operator meant, by slug or id, searched across every
 * organisation the principal belongs to. A slug is unique per organisation,
 * not per instance, so an ambiguous reference is refused rather than guessed.
 */
function resolveProject(
  projects: ProjectStore,
  auth: AuthStore,
  principalId: string,
  reference: string
): { orgId: string; projectId: string; name: string; slug: string } {
  const memberships = auth.listOrganisationsForPrincipal(principalId);
  if (memberships.length === 0) {
    fail(`principal ${principalId} belongs to no organisation`);
  }
  const matches: Array<{ orgId: string; projectId: string; name: string; slug: string }> = [];
  for (const membership of memberships) {
    for (const project of projects.listProjects(membership.orgId)) {
      if (project.slug === reference || project.projectId === reference) {
        matches.push({
          orgId: membership.orgId,
          projectId: project.projectId,
          name: project.name,
          slug: project.slug,
        });
      }
    }
  }
  if (matches.length === 0) fail(`no project "${safeTerminal(reference)}" for that principal`);
  if (matches.length > 1) {
    fail(
      `"${safeTerminal(reference)}" matches ${matches.length} projects across organisations; use the project id`
    );
  }
  return matches[0]!;
}

/**
 * The suite-dispute report (`src/projects/suiteDisputes.ts`), the body the
 * platform MCP tool `atoma_suite_disputes` mounts. READ-ONLY: a read-only
 * handle and no DDL, so it can run beside the live server. Possession of the
 * machine is the credential, as for every command here, so no receipt is
 * journaled; the MCP door journals each organisation it reads.
 */
async function printSuiteDisputes(dbPath: string, flags: Record<string, string | undefined>): Promise<void> {
  if (!hasProjectTables(dbPath)) fail(`no project control plane in ${dbPath}`);
  const whole = (name: string): number | undefined => {
    const raw = flags[name];
    if (raw === undefined) return undefined;
    const value = Number(raw);
    if (raw.trim() === '' || !Number.isSafeInteger(value)) fail(`--${name} must be a whole number`);
    return value;
  };
  const args = {
    ...(flags['since'] !== undefined ? { since: flags['since'] } : {}),
    ...(flags['until'] !== undefined ? { until: flags['until'] } : {}),
    ...(whole('offset') !== undefined ? { offset: whole('offset') } : {}),
    ...(whole('limit') !== undefined ? { limit: whole('limit') } : {}),
    ...(flags['view'] !== undefined ? { view: flags['view'] } : {}),
    ...(flags['suite'] !== undefined ? { suiteDigest: flags['suite'] } : {}),
  };
  const auth = AuthStore.openReadOnly(dbPath);
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const store = new ProjectStore(db, { initialize: false });
    const orgIds = (auth?.listOrganisations() ?? []).map((organisation) => organisation.orgId);
    const report = await suiteDisputeReport({ store, orgIds }, args);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    if (error instanceof ProjectHttpError) fail(error.message);
    throw error;
  } finally {
    db.close();
    auth?.close();
  }
}

async function main(): Promise<void> {
  applyCheckoutDotenvForSourceEntry();
  const args = parseCliArgs(process.argv, {
    booleanFlags: ['help', 'apply'],
    valueFlags: [
      'db',
      'source',
      'project',
      'as',
      'run',
      'criteria',
      'name',
      'slug',
      'repo',
      'installation',
      'visibility',
      'prompt',
      'timeout',
      'idempotency-key',
      'view',
      'suite',
      'since',
      'until',
      'offset',
      'limit',
    ],
    undeclared: 'discard',
  });
  const command = args.command ?? 'help';
  if (args.flags['help'] === 'true' || command === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (args.undeclaredFlags.length > 0) fail(`unknown flag: ${args.undeclaredFlags[0]!}`);
  const dbFlag = args.flags['db'];
  const dbPath = typeof dbFlag === 'string' && dbFlag.length > 0 ? dbFlag : storeDbPath();
  if (!existsSync(dbPath)) {
    fail(`no product store at ${dbPath} — start the visualizer once, or pass --db`);
  }
  // Before the writable opens below: this command reads, and nothing else.
  if (command === 'disputes') {
    await printSuiteDisputes(dbPath, args.flags);
    return;
  }
  const auth = AuthStore.open(dbPath);
  const projects = ProjectStore.open(dbPath);
  // Same host-sourced policy as the server: org provider keys decrypt when
  // ATOMA_SECRET_ENCRYPTION_KEY or ATOMA_GITHUB_TOKEN_ENCRYPTION_KEY is set.
  // A malformed value refuses at boot; absence degrades to null and each run
  // continues without org keys.
  let SECRET_ENCRYPTION: ReturnType<typeof resolveSecretEncryption>;
  try {
    SECRET_ENCRYPTION = resolveSecretEncryption(process.env);
  } catch (error) {
    fail(
      `${SECRET_ENCRYPTION_ENV} is invalid: ${String(
        error instanceof Error ? error.message : error
      )}`
    );
  }

  if (command === 'admit-compute') {
    const version = args.positional[0];
    if (typeof version !== 'string' || args.positional.length !== 1) fail('usage: admit-compute <version> [--source <name>]');
    // The deployment's own list when this shell carries it, so a version it
    // already names is not recorded twice; the record alone otherwise.
    const policy = computeConfiguration(process.env) ?? { appVersions: new Set<string>(), imageDigests: new Set<string>() };
    const source = args.flags['source'] ?? 'operator';
    let added: boolean;
    try {
      added = ComputeDeviceStore.open(dbPath, policy).admitAppVersion(version, source);
    } catch (error) {
      fail(`cannot admit Compute ${safeTerminal(version)}: ${error instanceof Error ? error.message : String(error)}`);
    }
    process.stdout.write(added ? `Compute ${version} admitted (${source})\n` : `Compute ${version} was already admitted\n`);
    return;
  }

  if (command === 'withdraw-compute') {
    const version = args.positional[0];
    if (typeof version !== 'string' || args.positional.length !== 1) fail('usage: withdraw-compute <version>');
    const policy = computeConfiguration(process.env) ?? { appVersions: new Set<string>(), imageDigests: new Set<string>() };
    let outcome: { withdrawn: boolean; stillAdmitted: boolean };
    try {
      outcome = ComputeDeviceStore.open(dbPath, policy).withdrawAppVersion(version);
    } catch (error) {
      fail(`cannot withdraw Compute ${safeTerminal(version)}: ${error instanceof Error ? error.message : String(error)}`);
    }
    process.stdout.write(`Compute ${version}: ${outcome.withdrawn ? 'record withdrawn' : 'no record'}${
      outcome.stillAdmitted ? '; still admitted by ATOMA_COMPUTE_APP_VERSIONS' : ''}\n`);
    return;
  }

  if (command === 'list') {
    for (const org of auth.listOrganisations()) {
      process.stdout.write(`${safeTerminal(org.name)}  (${org.orgId})\n`);
      const rows = projects.listProjects(org.orgId);
      if (rows.length === 0) process.stdout.write('  (no projects)\n');
      for (const project of rows) {
        const runs = projects.listProjectRuns(org.orgId, project.projectId) ?? [];
        process.stdout.write(
          `  ${project.slug.padEnd(28)} ${project.status.padEnd(10)} ${runs.length} run(s)  ${project.projectId}\n`
        );
        // HOW FAR BEHIND THE REPOSITORY IS. `repository_status = 'ready'` means
        // the repository EXISTS and never that it is current, so a project can
        // sit green over a repository several delivered runs old. This is a
        // COUNT over rows that already exist, not a stored pointer: a stored
        // head would be a cache of state only GitHub owns.
        const published = projects.lastPublishedCommitForProject(org.orgId, project.projectId);
        // A comparison rerun never publishes, so it is never "behind".
        const delivered = runs.filter((run) => run.status === 'delivered' && !run.rerunOf);
        const behind = published
          ? delivered.filter((run) => run.createdAt > published.runCreatedAt).length
          : delivered.length;
        if (behind > 0) {
          process.stdout.write(
            `  ${' '.repeat(28)} repository is ${behind} delivered run(s) behind` +
              `${published ? ` (published ${published.commitSha.slice(0, 7)})` : ' (never published)'}\n`
          );
        }
      }
    }
    return;
  }

  if (command === 'create') {
    createProject(auth, projects, dbPath, args.flags);
    return;
  }

  if (command === 'titles') {
    const apply = args.flags['apply'] === 'true';
    let named = 0;
    let costUsd = 0;
    const items = await backfillRunTitles({
      store: projects,
      titler: hostRunTitler(process.env),
      apply,
      onItem: (item) => {
        if (item.title) named += 1;
        // A paid call that named nothing is spent too.
        costUsd += item.costUsd ?? 0;
        process.stdout.write(
          `${item.projectRunId}  ${item.status.padEnd(9)}  ${
            item.title ? safeTerminal(item.title) : apply ? '(not named)' : '(would be named)'
          }\n`
        );
      },
    });
    process.stdout.write(
      apply
        ? `\nnamed ${named} of ${items.length} run(s), $${costUsd.toFixed(4)}\n`
        : `\n${items.length} run(s) without a title — dry run, nothing spent; pass --apply to name them\n`
    );
    if (apply && named < items.length) process.exitCode = 1;
    return;
  }

  if (command !== 'run' && command !== 'publish') {
    fail(`unknown command "${safeTerminal(String(command))}"`);
  }

  const goal = args.positional.join(' ').trim();
  if (command === 'run' && goal.length === 0) {
    fail('a goal is required: npm run projects -- run --project <slug> --as <who> "<goal>"');
  }
  const runRef = args.flags['run'];
  if (command === 'publish' && (typeof runRef !== 'string' || runRef.length === 0)) {
    fail('--run <run-id> is required: npm run projects -- publish --project <slug> --as <who> --run <id>');
  }
  const asRef = args.flags['as'];
  if (typeof asRef !== 'string' || asRef.length === 0) fail('--as <principal-id-or-email> is required');
  const projectRef = args.flags['project'];
  if (typeof projectRef !== 'string' || projectRef.length === 0) fail('--project <slug-or-id> is required');

  let principal: { principalId: string; displayName: string };
  try {
    principal = auth.resolvePrincipalRef(asRef);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const target = resolveProject(projects, auth, principal.principalId, projectRef);
  // The same two authorities the coordinator re-asks per run, asked once
  // here so a CLI launch fails with a sentence instead of mid-run.
  const admin = auth.isPlatformAdmin(principal.principalId);
  const subscriptionDelegate = auth.isSubscriptionDelegate(principal.principalId, target.orgId);
  const maySpendHostLogin = admin || subscriptionDelegate;
  const hostSubscriptionPins = hostSubscriptionPinsOf(process.env);
  if (hostSubscriptionPins.length > 0 && !maySpendHostLogin) {
    fail(
      `${hostSubscriptionPins.join(', ')} spends this machine's own login session, and ` +
        `${safeTerminal(principal.displayName)} is neither a platform admin nor a delegate of ` +
        'it in this organisation. Either pin the tier to an api: selector with a per-run ' +
        'credential, or hand out one of the two authorities: ' +
        'npm run auth -- grant-admin --principal <id-or-email>, or ' +
        'npm run auth -- grant-subscription --principal <id-or-email>'
    );
  }

  const events = PlatformEventLog.open(dbPath);
  // PUBLICATION, wired exactly as the viz server wires it — same publisher,
  // same token resolution, same journal sink. Without it this command could
  // start a run and deliver an artifact, and the artifact went nowhere: the
  // repository stayed `pending` for ever and no journal row said why. A CLI
  // that starts a project run must finish it the same way the browser does,
  // or "started from a terminal" quietly means "half a product".
  //
  // Absent App configuration it stays undefined and the run still delivers —
  // the same degradation the server accepts, and the same one `doctor`
  // reports.
  const githubStore = GitHubStore.open(dbPath);
  const githubProvider = snapshotProviderRegistry(process.env).providers.find(
    (provider) => provider.id === 'github'
  );
  // Same presence probe as the server, and the same fail-closed rule behind
  // it: `snapshotGitHubAppConfig` THROWS on a half-configured App rather than
  // degrading, so it is only called when at least one of its variables is set.
  const appConfigPresent = [
    'ATOMA_GITHUB_APP_ID',
    'ATOMA_GITHUB_APP_SLUG',
    'ATOMA_GITHUB_APP_PRIVATE_KEY',
    'ATOMA_GITHUB_APP_PRIVATE_KEY_PATH',
    'ATOMA_GITHUB_WEBHOOK_SECRET',
    'ATOMA_GITHUB_TOKEN_ENCRYPTION_KEY',
  ].some((name) => process.env[name] !== undefined);
  const appConfig = appConfigPresent
    ? snapshotGitHubAppConfig(process.env, {
        ...(githubProvider
          ? {
              oauth: {
                clientId: githubProvider.clientId,
                clientSecret: githubProvider.clientSecret ?? '',
              },
            }
          : {}),
      })
    : null;
  const publisher =
    appConfig
      ? new GitHubPublisher({
          client: new GitHubAppClient({
            appId: appConfig.appId,
            appSlug: appConfig.appSlug,
            privateKey: appConfig.privateKey,
            apiBaseUrl: appConfig.apiBaseUrl,
          }),
          github: githubStore,
          store: projects,
          events: (input) => events.append(input),
          attribution: (orgId) => planShowsAttribution(auth.organisationPlan(orgId)),
          ...(githubProvider
            ? {
                resolveUserAccessToken: (principalId: string) =>
                  resolveGitHubUserAccessToken({
                    github: githubStore,
                    config: appConfig,
                    provider: githubProvider,
                    principalId,
                  }),
              }
            : {}),
        })
      : undefined;

  // THE OPERATOR'S BUDGET, said out loud. Seconds on the command line because
  // that is how the runner prints it; milliseconds across the boundary because
  // that is what every deadline downstream is in. An unparsable value is a
  // refusal here rather than a silent default budget.
  // THE USER'S ACCEPTANCE CRITERIA, read and parsed BEFORE anything is
  // reserved: a line that does not parse is a refusal, never a dropped criterion.
  const criteriaFlag = args.flags['criteria'];
  let criteria: ApprovedChecklistInput | undefined;
  if (criteriaFlag !== undefined) {
    if (criteriaFlag.trim().length === 0) fail('--criteria <file> needs a path');
    let text: string;
    try { text = readFileSync(criteriaFlag, 'utf8'); }
    catch (error) { fail(`cannot read --criteria ${safeTerminal(criteriaFlag)}: ${(error as Error).message}`); }
    const parsed = parseChecklistLines(text);
    if (parsed.errors.length > 0) {
      fail(`invalid --criteria: ${parsed.errors.map((e) => e.line > 0 ? `line ${e.line}: ${e.message}` : e.message).join('; ')}`);
    }
    if (parsed.items.length === 0) fail('--criteria names a file with no criterion');
    criteria = parsed.items;
  }

  const timeoutFlag = args.flags['timeout'];
  let timeoutMs: number | undefined;
  if (typeof timeoutFlag === 'string' && timeoutFlag.trim().length > 0) {
    const seconds = Number(timeoutFlag.trim());
    if (!Number.isSafeInteger(seconds) || seconds < 1) {
      fail(`invalid --timeout "${timeoutFlag}" (expected whole seconds)`);
    }
    timeoutMs = seconds * 1_000;
  }

  const previewStore = PreviewStore.open(dbPath);
  const selectedExecutorSocket = executorSocket();
  if (selectedExecutorSocket && timeoutMs !== undefined) {
    fail('--timeout cannot override an independent executor budget; omit it to use the configured host budget');
  }
  const requestKey = idempotencyKeySchema.safeParse(args.flags['idempotency-key'] ?? randomUUID());
  if (!requestKey.success) fail('invalid --idempotency-key (expected an opaque ASCII token, 1..128 characters)');
  const coordinator = new ProjectRunCoordinator({
    store: projects,
    executorSocket: selectedExecutorSocket,
    queuedRunAllowed: (id, orgId) => auth.listOrganisationsForPrincipal(id).some(membership => membership.orgId === orgId && membership.role !== 'org:viewer'),
    dbPath,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(publisher ? { publisher } : {}),
    // Wired exactly as the viz server wires it, for the same reason
    // publication is: a run started from a terminal must leave the same
    // record behind as one started from the browser, or "started from a
    // terminal" quietly means half a product.
    describeDeliveredPreview: (subject) => {
      recordDeliveredPreview(previewStore, subject);
    },
    // Named like a browser run, so a terminal run is not the one row the
    // selector prints whole.
    runTitler: hostRunTitler(process.env),
    // BOTH authorities, or the guard above is a lie: it lets a delegate
    // through and the coordinator then refuses them, because an absent
    // resolver means no (fail-closed, by design).
    platformAdmins: (id) => auth.isPlatformAdmin(id),
    subscriptionDelegates: (id, orgId) => auth.isSubscriptionDelegate(id, orgId),
    tierModelsFor: (id) => auth.modelPins(id),
    // Same store, same limits. A run launched from a terminal must be bound
    // by the ceiling a platform admin stated in the browser — an operator
    // path that ignored it would make the ceiling advisory.
    platformLimits: () => PlatformSettingsStore.open(dbPath).limits(),
    // The org levels of the precedence chain, resolved against the SAME
    // store the browser path uses. The operator CLI passes `--as`, so the
    // run is attributed to a principal whose org carries these defaults;
    // key decryption rides the host's ATOMA_SECRET_ENCRYPTION_KEY.
    orgTierModelsFor: (orgId) => auth.orgTierModels(orgId),
    orgProviderKeyFor: (orgId, provider) =>
      auth.decryptOrgProviderKey(orgId, provider, SECRET_ENCRYPTION),
    // The project's MCP servers, as the browser path hands them over, but this
    // process never refreshes a token: the server is the one writer of a
    // rotating refresh token, so a terminal run gets a still-valid one or none.
    mcpConnectorsFor: (orgId, projectId, validUntil, signal) => new ConnectorService({
      store: ConnectorStore.open(dbPath), encryption: SECRET_ENCRYPTION, fetch: connectorFetch(),
      redirectUrl: 'https://invalid.invalid/', events: () => {}, projectInOrg: () => false, refreshTokens: false,
    }).launchFor(orgId, projectId, validUntil, signal),
    // The run's own outcome, journaled from the process that drove it — the
    // server's `onRunFinished` twin. A `run.finished` row is what makes the
    // publication attempt (and its failure) answerable after the fact.
    onRunFinished: (event) => {
      events.append({
        kind: 'run.finished',
        actorType: 'cli',
        actorId: null,
        orgId: event.orgId,
        projectId: event.projectId,
        runId: event.projectRunId,
        summary: `Run ${event.status} from the CLI`,
        detail: { status: event.status, goal: eventLabel(goal, 120) },
      });
    },
    // Same audit rule as the HTTP path: a run billed to the host subscription
    // leaves a journal row. `cli` actor, because that is what asked.
    onSubscriptionTransport: (use) => {
      events.append({
        kind: 'run.host_subscription',
        actorType: 'cli',
        actorId: null,
        orgId: use.orgId,
        projectId: use.projectId,
        runId: use.projectRunId,
        summary: hostSubscriptionSummary(use.payers),
        detail: runPayerDetail(use.payers),
      });
    },
  });

  process.stdout.write(
    `project ${target.slug} (${target.name})\n` +
      `as       ${safeTerminal(principal.displayName)}${
        admin ? ' [platform admin]' : subscriptionDelegate ? ' [host-subscription delegate]' : ''
      }\n` +
      `store    ${dbPath}\n` +
      (command === 'publish'
        ? `run      ${safeTerminal(String(runRef))}\n\n`
        : `goal     ${safeTerminal(goal)}\n\n`)
  );

  if (command === 'publish') {
    // The missing caller. `retryPublication` shipped with a route, a role
    // check and a test, and nothing in the product ever called it — so a
    // delivered run whose artifact never reached GitHub had no way back.
    if (!publisher) {
      fail(
        'no GitHub App in this process environment, so nothing can be published — ' +
          'the compiled CLI does not read checkout .env: use npm run projects:dev ' +
          'or export ATOMA_GITHUB_APP_*'
      );
    }
    let published;
    try {
      published = await coordinator.retryPublication(target.orgId, String(runRef));
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    if (!published) fail(`no run ${safeTerminal(String(runRef))} in this project's organisation`);
    const publication = projects.getPublicationForRun(target.orgId, String(runRef));
    process.stdout.write(`publication ${publication?.status ?? 'unknown'}\n`);
    if (publication?.repositoryUrl) {
      process.stdout.write(`  ${safeTerminal(publication.repositoryUrl)}\n`);
    }
    if (publication?.commitSha) process.stdout.write(`  commit ${publication.commitSha}\n`);
    if (publication?.error) process.stdout.write(`  ${safeTerminal(publication.error)}\n`);
    const project = projects.getProject(target.orgId, target.projectId);
    if (project) {
      process.stdout.write(
        `  repository ${project.repositoryStatus} (${project.repositoryTarget.visibility})` +
          `${project.repositoryFullName ? ` ${project.repositoryFullName}` : ''}\n`
      );
      if (project.repositoryError) {
        process.stdout.write(`  ${safeTerminal(project.repositoryError)}\n`);
      }
    }
    if (publication?.status !== 'published') process.exitCode = 1;
    return;
  }

  const { run, created, admissionJournaled } = await coordinator.startOutcome({
    orgId: target.orgId,
    principalId: principal.principalId,
    projectId: target.projectId,
    request: { goal, idempotencyKey: requestKey.data, ...(criteria ? { acceptanceChecklist: criteria } : {}) },
    requestedVia: { door: 'cli' },
  });
  if (created && !admissionJournaled) events.append({
    kind: 'run.started',
    actorType: 'cli',
    actorId: null,
    orgId: target.orgId,
    projectId: target.projectId,
    runId: run.projectRunId,
    summary: `Run started from the CLI: ${eventLabel(goal, 120)}`,
  });
  process.stdout.write(`run ${run.projectRunId} ${run.status}\n`);

  // The coordinator drives the run in the background; wait for it so the
  // command's exit code means something, and so the operator sees the end.
  if (selectedExecutorSocket) {
    // The independent host owns execution. Watch only this durable receipt;
    // unrelated queued work must neither block exit nor be driven by the CLI.
    while (['queued', 'running'].includes(projects.getProjectRun(target.orgId, run.projectRunId)?.status ?? '')) {
      await delay(250);
    }
  } else {
    await coordinator.waitForIdle();
  }
  const finished = projects.getProjectRun(target.orgId, run.projectRunId);
  const status = finished?.status ?? 'unknown';
  process.stdout.write(`\nrun ${run.projectRunId} ${status}\n`);
  if (finished?.error) process.stdout.write(`  ${safeTerminal(finished.error)}\n`);
  // THE OTHER HALF. A delivered run whose artifact never reached GitHub is
  // exactly the outcome this command used to report as success, so the
  // publication's own state is printed beside the run's.
  if (status === 'delivered' && finished?.artifactManifest?.delivery === 'text') {
    process.stdout.write('  text response delivered in the run trace; no repository publication required\n');
  } else if (status === 'delivered') {
    const publication = projects.getPublicationForRun(target.orgId, run.projectRunId);
    if (!publication) {
      process.stdout.write(
        publisher
          ? '  awaiting client testing and acceptance via atoma_run_accept before GitHub publication\n'
          : '  not published: no GitHub App in this process environment.\n' +
            '  The COMPILED cli does not read checkout .env by contract — run\n' +
            '  npm run projects:dev, or export ATOMA_GITHUB_APP_*.\n'
      );
    } else {
      process.stdout.write(`  publication ${publication.status}\n`);
      if (publication.repositoryUrl) {
        process.stdout.write(`  ${safeTerminal(publication.repositoryUrl)}\n`);
      }
      if (publication.error) process.stdout.write(`  ${safeTerminal(publication.error)}\n`);
      if (publication.commitSha) {
        process.stdout.write(
          `  commit ${publication.commitSha}` +
            (publication.baseSha === null
              ? ' (created the branch)\n'
              : publication.baseSha === publication.commitSha
                ? ' (already published — nothing to add)\n'
                : ` on ${publication.baseSha.slice(0, 7)}\n`)
        );
      }
      // A delivered run whose artifacts never reached GitHub is a FAILURE of
      // this command's job, and `projects publish` already exits non-zero for
      // exactly that. Only when a publisher is configured: without one, "not
      // published" is a configuration statement, not a failure.
      if (publisher && publication.status !== 'published') process.exitCode = 1;
      const project = projects.getProject(target.orgId, target.projectId);
      if (project) {
        process.stdout.write(
          `  repository ${project.repositoryStatus} (${project.repositoryTarget.visibility})\n`
        );
        if (project.repositoryError) {
          process.stdout.write(`  ${safeTerminal(project.repositoryError)}\n`);
        }
      }
    }
  }
  if (status === 'partial') {
    // Not a failure and not a delivery: the run landed on its budget with
    // phases already accepted, and the next run of this project seeds from
    // this workspace (`previousSeedRun`). It publishes nothing, which is why
    // the publication block above is skipped for it.
    process.stdout.write(
      '  landed on its budget: the completed phases are in the workspace and seed the next run\n' +
        '  not published — publication is reserved for a complete delivery\n'
    );
  }
  process.stdout.write('watch it in the visualizer: npm run viz:dev\n');
  // A landed run exits 0: it produced a real, inspectable deliverable, and an
  // operator script that treated it as a failure would discard exactly the
  // work this path exists to preserve.
  if (status !== 'delivered' && status !== 'partial') process.exitCode = 1;
}

await main();
