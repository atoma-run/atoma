import { projectLearningResultSchema } from '../src/contracts/projectLearning.js';
import { appendLedger, withLedgerScope } from '../src/core/ledger.js';
import { openDb } from '../src/registry/db.js';
import { projectRetrievalResponseSchema } from '../src/contracts/projectRetrieval.js';
import { ProjectRetrievalLaunchStore } from '../src/projects/retrievalLaunch.js';
import { retrievalContext } from './helpers/projectRetrievalCorpus.js';
import { traceDetailPageSchema } from '../src/contracts/clientExperience.js';
import { clientQuestionViewSchema } from '../src/contracts/clientQuestion.js';
import Database from 'better-sqlite3';
import { ConnectorService } from '../src/connectors/service.js';
import { ConnectorStore } from '../src/connectors/store.js';
import { createServer, type Server } from 'node:http';
import { parseRunLog } from '../src/cli/burnin.js';
import { randomUUID } from 'node:crypto';
import { cpSync, readFileSync, mkdtempSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { ARTIFACT_MANIFEST_PATH_ENV } from '../src/run/runner.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Client as LegacyClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as LegacyTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { GetTaskResultSchema, CreateTaskResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { artifactFileResultSchema, artifactPageResultSchema, compactRunSchema, runViewSchema, serviceProblemSchema, runComparisonResultSchema, runReviewSchema } from '../src/contracts/clientExperience.js';
import { closeStoreHandles } from '../src/core/stores.js';
import { GitHubStore } from '../src/github/store.js';
import { McpHttpHost } from '../src/mcp/http.js';
import { mcpHostWiring } from '../src/mcp/server.js';
import { projectFileUri } from '../src/mcp/resources.js';
import { projectRunTaskId } from '../src/mcp/tasks.js';
import { ProjectRunCoordinator, type ProjectRunDriver, type ProjectRunPublisher } from '../src/projects/coordinator.js';
import { acquireRunLease } from '../src/mcp/runLock.js';
import { RunCheckpointStore, checkpointWorkspaceDigest } from '../src/run/checkpoint.js';
import type { RunCheckpoint } from '../src/contracts/runCheckpoint.js';
import { ProjectService } from '../src/projects/service.js';
import { ComputeDispatchStore } from '../src/projects/computeDispatch.js';
import { COMPUTE_RESULTS_WAITING_MESSAGE } from '../src/contracts/computeDevice.js';
import { COMPUTE_QUEUED_WAIT_MESSAGES, COMPUTE_TARGET_WAIT_MESSAGES } from '../src/contracts/computeQueuedWait.js';
import { ComputeDeviceStore } from '../src/projects/computeDevices.js';
import { projectRunHostLayout } from '../src/projects/coordinator.js';
import { POLLED_PROGRESS_REUSE_MS } from '../src/projects/runProgress.js';
import { parentTestRowSchema } from '../src/contracts/parentTestRecord.js';
import { projectRetrievalFixture } from './helpers/projectRetrievalLaunch.js';
import { haystackTestEnvironment } from './helpers/haystack.js';
import { ANTHROPIC_PINS } from './tier-pins.js';

// One switch, off by default: corrupts the parent-test projection the review
// reads, to prove that field can never fail the review it rides on.
const projection = vi.hoisted(() => ({ corrupt: false }));
vi.mock('../src/projects/runProgress.js', async (original) => {
  const actual = await original<typeof import('../src/projects/runProgress.js')>();
  return {
    ...actual,
    projectRunEvidence: (...args: Parameters<typeof actual.projectRunEvidence>) => {
      const value = actual.projectRunEvidence(...args);
      if (!projection.corrupt) return value;
      return { ...value, parentTests: { ...value.parentTests, observations: [{ suiteDigest: 7 }] } };
    },
  };
});

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { projection.corrupt = false; for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); closeStoreHandles(); });

async function fixture(legacy = false, publisherFor?: (f: ReturnType<typeof projectRetrievalFixture>) => ProjectRunPublisher, restrictHosted = false) {
  const root = mkdtempSync(join(tmpdir(), 'atoma-mcp-experience-'));
  cleanups.push(async () => { closeStoreHandles(); rmSync(root, { recursive: true, force: true }); });
  const f = projectRetrievalFixture(root);
  const driver = vi.fn<ProjectRunDriver>(async () => 'must not launch');
  const coordinator = new ProjectRunCoordinator({ store: f.projects, dbPath: f.dbPath, projectsRoot: root,
    hostEnv: { ...haystackTestEnvironment(root), ...ANTHROPIC_PINS, ANTHROPIC_API_KEY: 'private-test-key' }, driver,
    acquireLease: id => acquireRunLease(id, join(root, 'lease.db')),
    ...(restrictHosted ? { platformAdmins: (id: string) => f.auth.isPlatformAdmin(id) } : {}),
    ...(publisherFor ? { publisher: publisherFor(f) } : {}) });
  const github = GitHubStore.open(f.dbPath);
  github.linkInstallation({ installationId: '123', orgId: f.viewer.orgId, accountId: '123', accountLogin: 'owner',
    targetType: 'Organization', repositorySelection: 'all', permissions: { contents: 'write', administration: 'write' },
    connectedByPrincipalId: f.viewer.principalId });
  const connectors = new ConnectorService({ store: ConnectorStore.open(f.dbPath), encryption: null,
    fetch: () => { throw new Error('Unexpected connector request'); }, redirectUrl: 'https://atoma.example/callback',
    events: () => undefined, projectInOrg: (org, project) => !!f.projects.getProject(org, project) });
  const service = new ProjectService({ store: f.projects, coordinator, github, connectors });
  let currentViewer = f.viewer;
  const server: Server = createServer((req, res) => void host.handle(req, res));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('missing fixture port');
  const host = new McpHttpHost({ resolveCaller: () => ({ kind: 'principal', viewer: currentViewer, tokenId: 'test' }),
    ...mcpHostWiring({ projects: { store: f.projects, service }, auth: f.auth, journal: null, operatorRuns: false }),
    allowedHosts: [`127.0.0.1:${address.port}`] });
  cleanups.push(async () => { await host.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const url = new URL(`http://127.0.0.1:${address.port}/mcp`);
  const client = legacy ? new LegacyClient({ name: 'text-only', version: '1' })
    : new Client({ name: 'modern-text-only', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  if (client instanceof LegacyClient) await client.connect(new LegacyTransport(url));
  else await client.connect(new StreamableHTTPClientTransport(url));
  cleanups.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError, JSON.stringify(result)).not.toBe(true);
    expect(result.content).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'text' })]));
    return result;
  };
  return { ...f, service, coordinator, connectors, driver, client, call, url, setViewer: (v: typeof f.viewer) => { currentViewer = v; } };
}

it.each([false, true])('renders cards only for start/resume, keeping repeated readers data-only (legacy=%s)', async (legacy) => {
  const f = await fixture(legacy);
  const { run } = f.makeRun({ 'result.txt': 'Saved delivery' });
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  const tools = (await f.client.listTools()).tools;
  const rendersCard = (meta: Record<string, unknown> | undefined) => {
    const ui = meta?.['ui'] as { resourceUri?: string } | undefined;
    return ui?.resourceUri ?? meta?.['ui/resourceUri'] ?? meta?.['openai/outputTemplate'];
  };
  expect(tools.filter(tool => rendersCard(tool._meta)).map(tool => tool.name).sort())
    .toEqual(['atoma_run_resume', 'atoma_run_start']);
  for (const name of ['atoma_run_start', 'atoma_run_resume']) {
    expect(rendersCard(tools.find(tool => tool.name === name)?._meta)).toBe('ui://atoma/run.html');
  }
  for (let read = 0; read < 2; read++) {
    const status = await f.call('atoma_run_status', ref);
    expect(status.structuredContent).toMatchObject({ projectRunId: run.projectRunId });
    const review = await f.call('atoma_run_review', ref);
    expect(review.structuredContent).toMatchObject({ run: { projectRunId: run.projectRunId } });
    expect(rendersCard(status._meta)).toBeUndefined();
    expect(rendersCard(review._meta)).toBeUndefined();
  }
  expect(f.driver).not.toHaveBeenCalled();
});

it('pages compact menus without full traces and preserves the legacy array text on both eras', async () => {
  const f = await fixture();
  const ids = [f.makeRun({ 'a.txt': 'a' }), f.makeRun({ 'b.txt': 'b' }), f.makeRun({ 'c.txt': 'c' })].map(item => item.run.projectRunId);
  const shape = z.object({ runs: z.array(compactRunSchema), nextCursor: z.string().nullable() });
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const result = await f.call('atoma_project_runs', { projectId: f.project.projectId, view: 'compact', limit: 1, ...(cursor ? { cursor } : {}) });
    const page = shape.parse(result.structuredContent);
    expect(page.runs).toHaveLength(1);
    expect(JSON.stringify(result)).not.toMatch(/artifactManifest|hostPaths|traceSummary/);
    seen.push(page.runs[0]!.projectRunId);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(seen.sort()).toEqual(ids.sort());
  const first = shape.parse((await f.call('atoma_project_runs', { projectId: f.project.projectId, limit: 1 })).structuredContent);
  const changed = await f.client.callTool({ name: 'atoma_project_runs', arguments: { projectId: f.project.projectId, cursor: first.nextCursor, search: 'different' } });
  expect(changed.isError).toBe(true);
  expect(z.object({ error: serviceProblemSchema }).parse(changed.structuredContent).error).toMatchObject({ code: 'invalid_input', fields: ['cursor'] });
  expect(shape.parse((await f.call('atoma_project_runs', { projectId: f.project.projectId, search: 'no matches' })).structuredContent).runs).toEqual([]);
  const projects = await f.call('atoma_projects_list', { view: 'compact', search: 'Docs', limit: 1 });
  expect(z.object({ projects: z.array(z.unknown()) }).parse(projects.structuredContent).projects).toEqual([expect.objectContaining({ projectId: f.project.projectId })]);
  for (const instance of [f, await fixture(true)]) {
    const result = await instance.call('atoma_project_runs', { projectId: instance.project.projectId });
    const content = result.content as Array<{ type: string; text?: string }>;
    expect(Array.isArray(JSON.parse(content[0]!.text!))).toBe(true);
    expect(z.object({ runs: z.array(z.unknown()) }).parse(result.structuredContent).runs).toEqual(JSON.parse(content[0]!.text!));
  }
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
  const denied = await f.client.callTool({ name: 'atoma_project_runs', arguments: { projectId: f.project.projectId, view: 'compact' } });
  expect(denied.isError).toBe(true);
});

it('reads manifest files through tools and resources, with honest text fallback, integrity and tenant isolation', async () => {
  const f = await fixture();
  const filename = 'design/été %23 #.md';
  const text = 'A model-authored <script>text</script> is data.';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLagAAAAASUVORK5CYII=', 'base64');
  const { run, layout } = f.makeRun({ [filename]: text, 'plot.png': png, 'design.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  const page = artifactPageResultSchema.parse((await f.call('atoma_run_artifacts', { ...ref, limit: 1 })).structuredContent);
  expect(page.total).toBe(3); expect(page.nextOffset).toBe(1);
  const read = artifactFileResultSchema.parse((await f.call('atoma_run_file', { ...ref, path: filename, limit: 9 })).structuredContent);
  const rest = artifactFileResultSchema.parse((await f.call('atoma_run_file', { ...ref, path: filename, offset: read.nextTextOffset, snapshot: read.snapshot })).structuredContent);
  expect(read.text! + rest.text!).toBe(text);
  expect(read.untrusted).toBe(true);
  const uri = projectFileUri(ref.projectId, ref.runId, filename);
  expect((await f.client.readResource({ uri })).contents[0]).toMatchObject({ text });
  const image = await f.call('atoma_run_file', { ...ref, path: 'plot.png', image: true });
  expect(image.content).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'image', mimeType: 'image/png', data: png.toString('base64') })]));
  expect(image.content).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'resource_link', mimeType: 'image/png' })]));
  const svg = await f.client.readResource({ uri: projectFileUri(ref.projectId, ref.runId, 'design.svg') });
  expect(svg.contents[0]?.mimeType).toBe('image/svg+xml');
  writeFileSync(join(layout.workspacePath, 'unlisted.txt'), 'private');
  for (const path of ['../atoma.db', 'unlisted.txt', '.env']) {
    const refused = await f.client.callTool({ name: 'atoma_run_file', arguments: { ...ref, path } });
    expect(refused.isError).toBe(true);
    expect(z.object({ error: serviceProblemSchema }).parse(refused.structuredContent).error.nextAction).toBeTruthy();
  }
  writeFileSync(join(layout.workspacePath, filename), 'modified bytes');
  expect((await f.client.callTool({ name: 'atoma_run_file', arguments: { ...ref, path: filename, snapshot: read.snapshot } })).isError).toBe(true);
  await expect(f.client.readResource({ uri })).rejects.toThrow(/differs/);
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
  await expect(f.client.readResource({ uri: projectFileUri(ref.projectId, ref.runId, 'plot.png') })).rejects.toThrow(/not found/);
});

it('projects recorded activity into status and durable tasks without inventing percentages or delivery', async () => {
  const f = await fixture(true);
  const { run, layout } = f.makeRun();
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  mkdirSync(layout.runsPath, { recursive: true });
  const file = join(layout.runsPath, `${run.projectRunId}.json`);
  const trace = { id: run.projectRunId, events: [{ kind: 'llm-start', ts: Date.now(), role: 'execute' }] };
  writeFileSync(file, JSON.stringify(trace));
  const result = runViewSchema.parse((await f.call('atoma_run_status', ref)).structuredContent);
  expect(result.progress).toMatchObject({ stage: 'building', evidence: 'available', source: 'trace' });
  expect(result.actions?.canCancel).toBe(true);
  const task = await (f.client as LegacyClient).request({ method: 'tasks/get', params: { taskId: projectRunTaskId(ref.projectId, ref.runId) } }, GetTaskResultSchema);
  expect(task.statusMessage).toContain('Carrying out the planned work.');
  writeFileSync(file, JSON.stringify({ ...trace, events: [...trace.events, { kind: 'acceptance', ts: Date.now(), attempt: 1, approved: false, reasoning: 'Recorded review',
    acceptor: { name: 'Root', tier: 3, role: 'root-acceptor' }, executor: { name: 'Cell', tier: 2, viaFallback: false },
    gates: [], probe: { requiresReview: false, contradiction: false }, floorCoverage: [], phaseCoverage: [], basis: 'validation-call',
    checklist: [{ id: 'c1', behaviour: 'Reads the file', kind: 'review', status: 'review', observationRefs: [], judgement: { met: false, reason: 'Still missing' } }] }] }));
  const checking = runViewSchema.parse((await f.call('atoma_run_status', ref)).structuredContent);
  expect(checking.progress).toMatchObject({ stage: 'checking', acceptanceApproved: false, criteria: [{ met: false, reason: 'Still missing' }] });
  expect((await f.call('atoma_run_review', ref)).structuredContent).toMatchObject({ verification: { acceptanceApproved: false, criteria: [{ met: false, reason: 'Still missing' }] }, canRequestAcceptance: false });
  f.projects.transitionProjectRun({ orgId: f.viewer.orgId, projectRunId: ref.runId, from: 'running', to: 'failed', error: 'Test failure' });
  expect(runViewSchema.parse((await f.call('atoma_run_status', ref)).structuredContent)).toMatchObject({ status: 'failed', progress: { stage: 'finished' }, actions: { canCancel: false } });
  writeFileSync(file, '{unfinished');
  expect(runViewSchema.parse((await f.call('atoma_run_status', ref)).structuredContent).progress).toMatchObject({ stage: 'finished', evidence: 'unavailable' });
});

it('says a Compute run whose results wait on the customer computer is finished, on status, task and review', async () => {
  vi.stubEnv('ATOMA_MCP_RUN_LOCK', join(mkdtempSync(join(tmpdir(), 'atoma-mcp-results-lock-')), 'lock.db'));
  try {
    const f = await fixture(true);
    const db = new Database(f.dbPath);
    db.prepare('UPDATE projects SET execution_target_json=? WHERE project_id=?')
      .run(JSON.stringify({ kind: 'customer-device', deviceId: randomUUID() }), f.project.projectId);
    db.close();
    const { run, layout } = f.makeRun();
    const ref = { projectId: f.project.projectId, runId: run.projectRunId };
    mkdirSync(layout.runsPath, { recursive: true });
    writeFileSync(join(layout.runsPath, `${run.projectRunId}.json`), JSON.stringify({ id: run.projectRunId,
      endedAt: new Date().toISOString(), events: [{ kind: 'tool', ts: Date.now() }] }));
    const journal = ComputeDispatchStore.open(f.dbPath);
    journal.begin(run.projectRunId, 1);
    journal.phase(run.projectRunId, 1, 'finalizing');
    const status = (await f.call('atoma_run_status', ref)).structuredContent as Record<string, unknown>;
    expect(runViewSchema.parse(status).progress).toMatchObject({ stage: 'awaiting-results', message: COMPUTE_RESULTS_WAITING_MESSAGE });
    expect(status['resultsWaiting']).toEqual({ since: expect.any(String), computerReady: false });
    const task = await (f.client as LegacyClient).request({ method: 'tasks/get', params: { taskId: projectRunTaskId(ref.projectId, ref.runId) } }, GetTaskResultSchema);
    expect(task.status).toBe('working');
    expect(task.statusMessage).toContain(COMPUTE_RESULTS_WAITING_MESSAGE);
    expect(runReviewSchema.parse((await f.call('atoma_run_review', ref)).structuredContent).verification.stage).toBe('awaiting-results');
  } finally { vi.unstubAllEnvs(); }
});

// Run c2a237fd (2026-12-08): 69 minutes queued behind an Atoma Compute that
// was open but not connected, while every reader said "waiting for a slot".
it('tells an MCP client that a queued run waits for its computer, before the start and while it waits', async () => {
  const f = await fixture(true);
  const deviceId = randomUUID();
  ComputeDeviceStore.open(f.dbPath, { appVersions: new Set(), imageDigests: new Set() });
  const db = new Database(f.dbPath);
  db.prepare('UPDATE projects SET execution_target_json=? WHERE project_id=?')
    .run(JSON.stringify({ kind: 'customer-device', deviceId }), f.project.projectId);
  // Paired, never connected since: no session.
  db.prepare('INSERT INTO compute_devices (device_id, org_id, principal_id, name, credential_hash, accepting, lease_until) VALUES (?,?,?,?,?,1,0)')
    .run(deviceId, f.viewer.orgId, f.viewer.principalId, 'Laptop', randomUUID());
  db.close();
  const readiness = (await f.call('atoma_project_readiness', { projectId: f.project.projectId })).structuredContent as Record<string, unknown>;
  expect(readiness['execution']).toEqual({ target: 'customer-device', deviceId, state: 'disconnected', message: COMPUTE_TARGET_WAIT_MESSAGES.disconnected });
  const runId = randomUUID(), layout = projectRunHostLayout(f.root, f.viewer.orgId, f.project.projectId, runId);
  f.projects.createProjectRun({ orgId: f.viewer.orgId, projectId: f.project.projectId, principalId: f.viewer.principalId,
    request: { idempotencyKey: runId, goal: 'Consult project documents' }, projectRunId: runId,
    hostPaths: { workspacePath: layout.workspacePath, runsPath: layout.runsPath, logPath: layout.logPath } });
  const ref = { projectId: f.project.projectId, runId };
  const status = (await f.call('atoma_run_status', ref)).structuredContent as Record<string, unknown>;
  expect(status).toMatchObject({ status: 'queued', computeWaiting: { reason: 'disconnected' }, statusMessage: COMPUTE_QUEUED_WAIT_MESSAGES.disconnected });
  expect(runViewSchema.parse(status).progress).toMatchObject({ stage: 'queued', message: COMPUTE_QUEUED_WAIT_MESSAGES.disconnected });
  const task = await (f.client as LegacyClient).request({ method: 'tasks/get', params: { taskId: projectRunTaskId(ref.projectId, ref.runId) } }, GetTaskResultSchema);
  expect(task.status).toBe('working');
  expect(task.statusMessage).toContain(COMPUTE_QUEUED_WAIT_MESSAGES.disconnected);
});

it('parses a live trace at most once per window for a polled task, not at every rewrite (code review 2026-10-09 2.15)', async () => {
  // A live trace is rewritten every ~300 ms and a synchronous start polls its
  // task every 2 s: a stamp-keyed cache alone reparsed the trace at each poll.
  const f = await fixture(true);
  const { run, layout } = f.makeRun();
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  mkdirSync(layout.runsPath, { recursive: true });
  const file = join(layout.runsPath, `${run.projectRunId}.json`);
  const at = Date.now();
  writeFileSync(file, JSON.stringify({ id: run.projectRunId, events: [{ kind: 'llm-start', ts: at, role: 'execute' }] }));
  const taskId = projectRunTaskId(ref.projectId, ref.runId);
  const poll = async () => (await (f.client as LegacyClient).request({ method: 'tasks/get', params: { taskId } }, GetTaskResultSchema)).statusMessage;
  expect(await poll()).toContain('Carrying out the planned work.');
  // The trace moves on, as it does several times between two polls.
  writeFileSync(file, JSON.stringify({ id: run.projectRunId, events: [{ kind: 'llm-start', ts: at, role: 'execute' },
    { kind: 'llm-start', ts: at + 1, role: 'validate-result' }] }));
  expect(await poll()).toContain('Carrying out the planned work.');
  expect(f.service.projectRunState(f.viewer, ref.projectId, ref.runId).progress.stage).toBe('building');
  // A read on demand is never stale, and refreshes what the next poll sees.
  expect(runViewSchema.parse((await f.call('atoma_run_status', ref)).structuredContent).progress?.stage).toBe('checking');
  expect(await poll()).toContain('Checking the work against its requirements.');
  // Once the window has passed, a poll parses the changed trace again.
  writeFileSync(file, JSON.stringify({ id: run.projectRunId, events: [{ kind: 'llm-start', ts: at + 2, role: 'plan' }] }));
  expect(f.service.projectRunState(f.viewer, ref.projectId, ref.runId).progress.stage).toBe('checking');
  const later = vi.spyOn(Date, 'now').mockReturnValue(at + POLLED_PROGRESS_REUSE_MS + 1_000);
  try {
    expect(f.service.projectRunState(f.viewer, ref.projectId, ref.runId).progress.stage).toBe('planning');
  } finally { later.mockRestore(); }
});

it('distinguishes an organisation connection from a project-enabled server before launch', async () => {
  const f = await fixture();
  const admin = { ...f.viewer, platformAdmin: true };
  const ref = { projectId: f.project.projectId };
  const read = async () => (await f.call('atoma_project_readiness', ref)).structuredContent;
  expect(await read()).toMatchObject({ mcpServers: [] });
  const server = f.connectors.create(admin, { name: 'DVF', key: 'dvf', url: 'https://mcp.example/private-path', authKind: 'none' });
  const summary = { name: 'DVF', key: 'dvf', host: 'mcp.example' };
  expect(await read()).toMatchObject({ mcpServers: [{ ...summary, enabledForProject: false }] });
  f.connectors.setProjectServers(admin, ref.projectId, { expectedServerIds: [], serverIds: [server.id] });
  const enabled = await read();
  expect(enabled).toMatchObject({ mcpServers: [{ ...summary, enabledForProject: true }] });
  expect(JSON.stringify(enabled)).not.toContain('private-path');
  expect(f.driver).not.toHaveBeenCalled();
});

it('checks saved readiness without executing, reserving work or exposing credentials', async () => {
  const f = await fixture();
  const before = readdirSync(f.root).sort();
  const result = await f.call('atoma_project_readiness', { projectId: f.project.projectId });
  expect(result.structuredContent).toMatchObject({ configured: false, canRequest: true, liveChecks: 'not-performed',
    problems: [expect.objectContaining({ code: 'configuration_required', nextAction: expect.stringContaining('/compute/setup') })] });
  f.setViewer({ ...f.viewer, platformAdmin: true });
  expect((await f.call('atoma_project_readiness', { projectId: f.project.projectId })).structuredContent).toMatchObject({ configured: true, problems: [] });
  expect(JSON.stringify(result)).not.toContain('private-test-key');
  expect(readdirSync(f.root).sort()).toEqual(before);
  expect(f.projects.listProjectRuns(f.viewer.orgId, f.project.projectId)).toEqual([]);
  expect(f.driver).not.toHaveBeenCalled();
  f.setViewer({ ...f.viewer, role: 'org:viewer' });
  expect((await f.call('atoma_project_readiness', { projectId: f.project.projectId })).structuredContent).toMatchObject({ configured: false, canRequest: false, configuration: null,
    problems: expect.arrayContaining([expect.objectContaining({ code: 'permission_denied', retryable: false })]) });
});

it.each([false, true])('compares saved inventories through a real MCP client (legacy=%s), with bounded pages and isolation', async legacy => {
  const f = await fixture(legacy);
  const base = f.makeRun({ 'same.txt': 'same', 'edit.txt': 'old', 'gone.txt': 'gone' });
  const target = f.makeRun({ 'same.txt': 'same', 'edit.txt': 'new', 'added.txt': 'new' });
  const ref = { projectId: f.project.projectId, baseRunId: base.run.projectRunId, runId: target.run.projectRunId };
  const read = async (extra: Record<string, unknown> = {}) => runComparisonResultSchema.parse((await f.call('atoma_run_compare', { ...ref, ...extra })).structuredContent);
  const first = await read({ limit: 1 });
  expect(first).toMatchObject({ evidence: 'saved_manifests', untrusted: true, total: 3, nextOffset: 1,
    base: { status: 'delivered', coverage: 'declared' }, counts: { added: 1, removed: 1, modified: 1, unchanged: 1 } });
  const second = await read({ limit: 1, offset: first.nextOffset, snapshot: first.snapshot });
  const third = await read({ limit: 1, offset: second.nextOffset, snapshot: second.snapshot });
  expect([...first.files, ...second.files, ...third.files].map(file => [file.path, file.change])).toEqual([
    ['added.txt', 'added'], ['edit.txt', 'modified'], ['gone.txt', 'removed'],
  ]);
  expect(third.nextOffset).toBeNull();
  expect(second.files[0]!.before?.size).toBe(second.files[0]!.after?.size);
  expect(second.files[0]!.before?.sha256).not.toBe(second.files[0]!.after?.sha256);
  expect((await read({ search: 'EDIT' })).files).toHaveLength(1);
  expect((await read({ baseRunId: target.run.projectRunId })).total).toBe(0);
  for (const extra of [{ snapshot: first.snapshot, search: 'changed filter' }, { limit: 101 }, { baseRunId: randomUUID() }, { projectId: randomUUID() }]) {
    expect((await f.client.callTool({ name: 'atoma_run_compare', arguments: { ...ref, ...extra } })).isError).toBe(true);
  }
  // Inventory comparison never pretends to have re-read or validated live bytes.
  writeFileSync(join(target.layout.workspacePath, 'edit.txt'), 'tampered');
  expect((await read()).snapshot).toBe(first.snapshot);
  expect((await f.client.callTool({ name: 'atoma_run_file', arguments: { projectId: ref.projectId, runId: ref.runId, path: 'edit.txt' } })).isError).toBe(true);
  expect(f.driver).not.toHaveBeenCalled();
  expect(JSON.stringify(first)).not.toContain(f.root);
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
  if (legacy) await expect(f.client.callTool({ name: 'atoma_run_compare', arguments: ref })).rejects.toThrow('session does not belong');
  else expect((await f.client.callTool({ name: 'atoma_run_compare', arguments: ref })).isError).toBe(true);
});

it.each([false, true])('pauses and resumes through MCP tasks (legacy=%s), reattaching across requests without a second launch', async legacy => {
  const f = await fixture(legacy);
  const { run, layout } = f.makeRun();
  mkdirSync(layout.workspacePath, { recursive: true });
  writeFileSync(join(layout.workspacePath, 'saved.txt'), 'validated work');
  // Production captures the starting corpus before any checkpoint can be written.
  await ProjectRetrievalLaunchStore.open(f.dbPath).prepare(run.projectRunId, null, retrievalContext());
  const checkpoints = new RunCheckpointStore(f.dbPath);
  const data: RunCheckpoint = { version: 1, id: run.projectRunId, goal: run.goal,
    workspace: realpathSync(layout.workspacePath), policy: '{}',
    scope: { orgId: f.viewer.orgId, projectId: f.project.projectId, principalId: f.viewer.principalId, runId: run.projectRunId },
    actor: { name: 'Meristem', atomId: 'actor', version: 1 }, checklist: [],
    root: { plan: { subtasks: [{}, {}] }, strategy: {}, plannedPhases: 2 },
    completed: [{ output: {}, summary: 'Saved phase', producedBy: { tier: 2, name: 'Cell', viaFallback: false } }],
    workspaceDigest: checkpointWorkspaceDigest(realpathSync(layout.workspacePath)), processes: [],
    consumed: { tokens: 20, costUsd: 0.01 }, remainingMs: 300000, lastRunId: run.projectRunId };
  const owner = checkpoints.claim(data, true);
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  const pause = await f.call('atoma_run_pause', ref);
  expect(pause.structuredContent).toMatchObject({ checkpoint: { state: 'pause_requested' } });
  await f.call('atoma_run_pause', ref);
  checkpoints.write(data, owner, 'ready', true);
  f.projects.transitionProjectRun({ orgId: f.viewer.orgId, projectRunId: run.projectRunId, from: 'running', to: 'partial', traceId: run.projectRunId, stats: { ...parseRunLog('✓ build finished'), outcome: 'partial' } });
  let finish = (_value: string) => {};
  f.driver.mockImplementation(options => new Promise<string>(resolve => {
    expect(options.extraArgs).toContain('--resume');
    finish = resolve;
    options.signal?.addEventListener('abort', () => resolve('--- run cancelled ---\n'), { once: true });
  }));
  const start = async () => {
    if (f.client instanceof LegacyClient) return (await f.client.request({ method: 'tools/call', params: {
      name: 'atoma_run_resume', arguments: ref,
    } }, CreateTaskResultSchema, { task: { ttl: 60000 } })).task;
    // The modern SDK has no tasks client yet; speak its extension on the same HTTP endpoint.
    const response = await fetch(f.url, { method: 'POST', headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'atoma_run_resume',
    }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'atoma_run_resume', arguments: ref, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'checkpoint-test', version: '1' },
      'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/tasks': {} } },
    } } }) });
    const text = await response.text();
    const frame = text.startsWith('{') ? text : text.split('\n').find(line => line.startsWith('data:') && line.includes('"id"'))!.slice(5);
    const payload = JSON.parse(frame) as { result: { taskId: string; status: string } };
    return payload.result;
  };
  try {
    const first = await start();
    expect(first.status).toBe('working');
    expect((await start()).taskId).toBe(first.taskId);
    await vi.waitFor(() => expect(f.driver).toHaveBeenCalledTimes(1));
    expect(f.projects.listProjectRuns(f.viewer.orgId, f.project.projectId)).toHaveLength(2);
    const successor = f.projects.latestContinuation(f.viewer.orgId, run.projectRunId)!;
    expect((await f.call('atoma_run_status', { ...ref, runId: successor.projectRunId })).structuredContent)
      .toMatchObject({ resumeOf: run.projectRunId });
    finish('--- run failed ---\n');
    await f.coordinator.waitForIdle();
    expect((await f.call('atoma_run_status', { ...ref, runId: successor.projectRunId })).structuredContent)
      .toMatchObject({ status: 'failed' });
  } finally {
    finish('--- run failed ---\n');
    const successor = f.projects.latestContinuation(f.viewer.orgId, run.projectRunId);
    if (successor && ['running', 'queued'].includes(successor.status)) f.coordinator.cancel(f.viewer.orgId, successor.projectRunId);
    await f.coordinator.waitForIdle();
  }
});

it('refuses checkpoint mutations across requester, project, organisation and role boundaries through MCP', async () => {
  const f = await fixture();
  const { run } = f.makeRun();
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  for (const identity of [
    { ...f.viewer, principalId: randomUUID() },
    { ...f.viewer, orgId: randomUUID(), platformAdmin: false },
    { ...f.viewer, role: 'org:viewer' as const, platformAdmin: false },
  ]) {
    f.setViewer(identity);
    for (const name of ['atoma_run_pause', 'atoma_run_resume']) {
      if (identity.role === 'org:viewer') {
        expect((await f.client.listTools()).tools.map(tool => tool.name)).not.toContain(name);
        await expect(f.client.callTool({ name, arguments: ref })).rejects.toThrow('not found');
        continue;
      }
      const result = await f.client.callTool({ name, arguments: ref });
      expect(result.isError).toBe(true);
    }
  }
  f.setViewer(f.viewer);
  for (const name of ['atoma_run_pause', 'atoma_run_resume']) {
    expect((await f.client.callTool({ name, arguments: { ...ref, projectId: randomUUID() } })).isError).toBe(true);
    // No saved boundary: expose a structured service refusal, never start another run.
    const refused = await f.client.callTool({ name, arguments: ref });
    expect(refused.isError).toBe(true);
    expect(serviceProblemSchema.parse((refused.structuredContent as { error: unknown }).error).nextAction).toBeTruthy();
  }
  expect(f.driver).not.toHaveBeenCalled();
  expect(f.projects.listProjectRuns(f.viewer.orgId, f.project.projectId)).toHaveLength(1);
});

it.each([false, true])('requires exact client acceptance before publication and retains it across retries (legacy=%s)', async legacy => {
  let attempts = 0, remoteWrites = 0;
  const f = await fixture(legacy, state => ({ publish: async ({ run }) => {
    const reserved = state.projects.reservePublication({ orgId: run.orgId, projectRunId: run.projectRunId, idempotencyKey: `publish:${run.projectRunId}` })!;
    if (reserved.publication.status === 'published') return;
    if (++attempts === 1) throw new Error('Simulated remote outage');
    remoteWrites++;
    state.projects.transitionPublication({ orgId: run.orgId, publicationId: reserved.publication.publicationId, from: 'pending', to: 'publishing' });
    state.projects.transitionPublication({ orgId: run.orgId, publicationId: reserved.publication.publicationId, from: 'publishing', to: 'published',
      receipt: { repositoryId: '123', fullName: 'owner/docs', url: 'https://github.com/owner/docs', defaultBranch: 'main', commitSha: 'a'.repeat(40), baseSha: null } });
  } }));
  const { run } = f.makeRun({ 'index.html': '<h1>Review me</h1>' });
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  const input = { ...ref, manifestHash: run.artifactManifestHash!, review: 'Client opened the preview, checked the heading and accepted publication.' };
  expect((await f.call('atoma_run_status', ref)).structuredContent).toMatchObject({ awaitingClientAcceptance: true, clientAcceptance: null, publication: null });
  expect((await f.client.callTool({ name: 'atoma_publication_retry', arguments: ref })).isError).toBe(true);
  expect((await f.client.callTool({ name: 'atoma_run_accept', arguments: { ...input, manifestHash: 'f'.repeat(64) } })).isError).toBe(true);
  expect(attempts).toBe(0);
  expect(f.projects.getDeliveryAcceptance(f.viewer.orgId, run.projectRunId)).toBeNull();
  expect((await f.client.callTool({ name: 'atoma_run_accept', arguments: input })).isError).toBe(true);
  const acceptance = f.projects.getDeliveryAcceptance(f.viewer.orgId, run.projectRunId)!;
  expect(acceptance).toMatchObject({ principalId: f.viewer.principalId, manifestHash: input.manifestHash, review: input.review });
  expect((await f.call('atoma_run_status', ref)).structuredContent).toMatchObject({ awaitingClientAcceptance: false, clientAcceptance: acceptance });
  expect((await f.call('atoma_run_review', ref)).structuredContent).toMatchObject({ canRequestAcceptance: false, canRetryPublication: true });
  f.setViewer({ ...f.viewer, role: 'org:viewer', platformAdmin: false });
  // A legacy session is identity-bound: the viewer needs its own connection.
  const reader = new LegacyClient({ name: 'review-only', version: '1' });
  try {
    await reader.connect(new LegacyTransport(f.url));
    expect((await reader.callTool({ name: 'atoma_run_review', arguments: ref })).structuredContent)
      .toMatchObject({ canRequestAcceptance: false, canRetryPublication: false });
  } finally { await reader.close(); f.setViewer(f.viewer); }
  await f.call('atoma_publication_retry', ref);
  expect((await f.call('atoma_run_review', ref)).structuredContent).toMatchObject({ canRetryPublication: false });
  await f.call('atoma_run_accept', { ...input, review: 'A retry must not overwrite the original acceptance.' });
  expect(f.projects.getDeliveryAcceptance(f.viewer.orgId, run.projectRunId)).toEqual(acceptance);
  expect(remoteWrites).toBe(1);
  expect((await f.call('atoma_run_status', ref)).structuredContent).toMatchObject({ publication: { status: 'published' } });
});

it('binds client acceptance to member authority and accepts text-only delivery without publishing', async () => {
  const f = await fixture();
  const { run } = f.makeRun({ 'result.txt': 'Reviewable' });
  const input = { projectId: f.project.projectId, runId: run.projectRunId, manifestHash: run.artifactManifestHash!, review: 'Reviewed.' };
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
  expect((await f.client.callTool({ name: 'atoma_run_accept', arguments: input })).isError).toBe(true);
  f.setViewer({ ...f.viewer, role: 'org:viewer', platformAdmin: false });
  await expect(f.client.callTool({ name: 'atoma_run_accept', arguments: input })).rejects.toThrow('not found');
  f.setViewer(f.viewer);
  expect((await f.client.callTool({ name: 'atoma_run_accept', arguments: { ...input, projectId: randomUUID() } })).isError).toBe(true);
  expect(f.projects.getDeliveryAcceptance(f.viewer.orgId, run.projectRunId)).toBeNull();
  const text = f.makeRun().run;
  f.projects.transitionProjectRun({ orgId: text.orgId, projectRunId: text.projectRunId, from: 'running', to: 'delivered', traceId: text.projectRunId, stats: parseRunLog('✓ build finished') });
  const delivered = f.projects.saveArtifactManifest(text.orgId, text.projectRunId, { version: 1, source: 'workspace', delivery: 'text', files: [], totalBytes: 0 })!;
  const accepted = await f.call('atoma_run_accept', { ...input, runId: text.projectRunId, manifestHash: delivered.artifactManifestHash! });
  expect(accepted.structuredContent).toMatchObject({ awaitingClientAcceptance: false, publication: null, clientAcceptance: { manifestHash: delivered.artifactManifestHash } });
  const review = runReviewSchema.parse((await f.call('atoma_run_review', { projectId: f.project.projectId, runId: text.projectRunId })).structuredContent);
  expect(review).toMatchObject({ delivery: 'text', comparisonState: 'text_only', canRequestAcceptance: false, canRetryPublication: false,
    files: { total: 0 }, clientAcceptance: { manifestHash: delivered.artifactManifestHash } });
  expect(review.nextSteps.map(step => step.tool)).not.toContain('atoma_run_preview');
  expect(review.nextSteps.map(step => step.tool)).toContain('atoma_run_trace');
  expect(f.driver).not.toHaveBeenCalled();
});


it.each([false, true])('starts an exact selected iteration through MCP and keeps the accepted reference (legacy=%s)', async legacy => {
  const syncRun = vi.fn(async () => { throw new Error('must not refresh the selected version'); });
  const f = await fixture(legacy, () => ({ publish: vi.fn(), syncRun }));
  const base = f.makeRun({ 'app.txt': 'reviewed version' }).run;
  f.projects.acceptDelivery(f.viewer.orgId, base.projectRunId, f.viewer.principalId,
    { manifestHash: base.artifactManifestHash!, review: 'Client checked this version.' });
  const newer = f.makeRun({ 'app.txt': 'unaccepted experiment' }).run;
  f.driver.mockImplementation(async options => {
    const seed = options.extraArgs![options.extraArgs!.indexOf('--seed') + 1]!;
    expect(seed).toBe(base.hostPaths.workspacePath);
    expect(readFileSync(join(seed, 'app.txt'), 'utf8')).toBe('reviewed version');
    const workspace = options.env!['ATOMA_BUILD_WORKSPACE']!;
    cpSync(seed, workspace, { recursive: true });
    writeFileSync(join(workspace, 'app.txt'), 'iteration from reviewed version');
    const id = options.env!['ATOMA_RUN_ID']!;
    writeFileSync(options.env![ARTIFACT_MANIFEST_PATH_ENV]!, JSON.stringify({
      version: 1, runId: id, generatedAt: new Date().toISOString(), outputs: ['app.txt'],
    }));
    const traces = options.env!['ATOMA_RUNS_DIR']!;
    mkdirSync(traces, { recursive: true });
    writeFileSync(join(traces, `${id}.json`), JSON.stringify({ id, endedAt: new Date().toISOString(), result: { summary: 'Verified' } }));
    return '✓ build finished';
  });
  const args = { projectId: f.project.projectId, baseRunId: base.projectRunId,
    goal: 'Improve the reviewed version', idempotencyKey: 'selected-version' };
  const result = await f.call('atoma_run_start', args);
  expect(result.structuredContent).toMatchObject({ status: 'delivered', baseRunId: base.projectRunId,
    seed: { kind: 'run', runId: base.projectRunId }, acceptedReferenceRunId: base.projectRunId,
    awaitingClientAcceptance: true });
  await f.call('atoma_run_start', args);
  expect(f.driver).toHaveBeenCalledTimes(1);
  expect(syncRun).not.toHaveBeenCalled();
  expect(readFileSync(join(base.hostPaths.workspacePath, 'app.txt'), 'utf8')).toBe('reviewed version');
  expect(readFileSync(join(newer.hostPaths.workspacePath, 'app.txt'), 'utf8')).toBe('unaccepted experiment');
  expect((await f.call('atoma_project_readiness', { projectId: f.project.projectId })).structuredContent)
    .toMatchObject({ acceptedReferenceRunId: base.projectRunId });
  expect((await f.client.callTool({ name: 'atoma_run_start', arguments: { ...args, baseRunId: newer.projectRunId } })).isError).toBe(true);
  expect(f.driver).toHaveBeenCalledTimes(1);
});

it('refuses a foreign, missing or changed iteration base before launching or reserving work', async () => {
  const f = await fixture();
  const base = f.makeRun({ 'app.txt': 'saved' }).run;
  const foreign = projectRetrievalFixture(f.root, { subject: 'foreign-iteration', slug: 'foreign-iteration' });
  const foreignRun = foreign.makeRun({ 'app.txt': 'foreign' }).run;
  const otherProject = projectRetrievalFixture(f.root, { slug: 'same-org-other' });
  const otherRun = otherProject.makeRun({ 'app.txt': 'other project' }).run;
  const args = { projectId: f.project.projectId, goal: 'Improve this version', idempotencyKey: 'invalid-base' };
  for (const baseRunId of [randomUUID(), foreignRun.projectRunId, otherRun.projectRunId]) {
    expect((await f.client.callTool({ name: 'atoma_run_start', arguments: { ...args, baseRunId } })).isError).toBe(true);
  }
  writeFileSync(join(base.hostPaths.workspacePath, 'app.txt'), 'tampered');
  expect((await f.client.callTool({ name: 'atoma_run_start', arguments: { ...args, baseRunId: base.projectRunId } })).isError).toBe(true);
  writeFileSync(join(base.hostPaths.workspacePath, 'app.txt'), 'saved');
  const db = new Database(f.dbPath);
  try { db.prepare('UPDATE project_runs SET bytes_expired_at=? WHERE project_run_id=?').run(new Date().toISOString(), base.projectRunId); }
  finally { db.close(); }
  expect((await f.client.callTool({ name: 'atoma_run_start', arguments: { ...args, baseRunId: base.projectRunId } })).isError).toBe(true);
  await expect(f.service.startProjectRunFromInput(f.viewer, f.project.projectId, {
    goal: args.goal, idempotencyKey: args.idempotencyKey, baseRunId: base.projectRunId, resumeOf: base.projectRunId,
  })).rejects.toThrow('invalid run payload');
  expect((await f.client.callTool({ name: 'atoma_run_start', arguments: {
    projectId: args.projectId, idempotencyKey: args.idempotencyKey, rerunOf: base.projectRunId,
    baseRunId: base.projectRunId, models: { l1: ANTHROPIC_PINS.ATOMA_MODEL_L1, l2: ANTHROPIC_PINS.ATOMA_MODEL_L2, l3: ANTHROPIC_PINS.ATOMA_MODEL_L3 },
  } })).isError).toBe(true);
  expect(f.driver).not.toHaveBeenCalled();
  expect(f.projects.listProjectRuns(f.viewer.orgId, f.project.projectId)).toHaveLength(1);
});


it.each([false, true])('reviews a delivery with bounded evidence without accepting or executing it (legacy=%s)', async legacy => {
  const publish = vi.fn();
  const f = await fixture(legacy, () => ({ publish }));
  const base = f.makeRun({ 'old.txt': 'old' }).run;
  const target = f.makeRun(Object.fromEntries(Array.from({ length: 35 }, (_, n) => [`file-${n}.txt`, 'new']))).run;
  // Fixtures are completed without a runner; record the lineage it would have saved at launch.
  const db = new Database(f.dbPath);
  try { db.prepare('UPDATE project_runs SET seed_json=? WHERE project_run_id=?').run(JSON.stringify({ kind: 'run', runId: base.projectRunId }), target.projectRunId); }
  finally { db.close(); }
  f.projects.acceptDelivery(f.viewer.orgId, base.projectRunId, f.viewer.principalId,
    { manifestHash: base.artifactManifestHash!, review: 'Client accepted this reference.' });
  const reference = f.makeRun({ 'reference.txt': 'accepted separately after this iteration started' }).run;
  f.projects.acceptDelivery(f.viewer.orgId, reference.projectRunId, f.viewer.principalId,
    { manifestHash: reference.artifactManifestHash!, review: 'Another reviewed version.' });
  const ref = { projectId: f.project.projectId, runId: target.projectRunId };
  const result = await f.call('atoma_run_review', ref);
  const review = runReviewSchema.parse(result.structuredContent);
  expect(review).toMatchObject({
    run: { projectRunId: target.projectRunId, artifactManifestHash: target.artifactManifestHash },
    acceptedReferenceRunId: reference.projectRunId, delivery: 'files', filesState: 'available',
    comparisonState: 'available', canRequestAcceptance: true, canRetryPublication: false, clientAcceptance: null,
    verification: { evidence: 'unavailable', acceptanceApproved: null }, bytes: 'not-revalidated',
    files: { total: 35, nextOffset: 30 }, comparison: { baseRunId: base.projectRunId, total: 36, nextOffset: 30 },
  });
  expect(review.files!.files).toHaveLength(30);
  expect(review.comparison!.files).toHaveLength(30);
  expect(JSON.stringify(result)).not.toContain(f.root);
  expect(result.content).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'resource_link' })]));
  expect(f.driver).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(f.projects.getDeliveryAcceptance(f.viewer.orgId, target.projectRunId)).toBeNull();
  expect(f.projects.getPublicationForRun(f.viewer.orgId, target.projectRunId)).toBeNull();
  // The legacy session is caller/tier-bound; role changes are exercised by the stateless client.
  if (legacy) return;
  f.setViewer({ ...f.viewer, role: 'org:viewer', platformAdmin: false });
  const viewerReview = runReviewSchema.parse((await f.call('atoma_run_review', ref)).structuredContent);
  expect(viewerReview.canRequestAcceptance).toBe(false);
  expect(viewerReview.nextSteps.map(step => step.tool)).not.toContain('atoma_run_accept');
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
  expect((await f.client.callTool({ name: 'atoma_run_review', arguments: ref })).isError).toBe(true);
});

const persisted = (overrides: Record<string, unknown>) => ({
  suiteDigest: 'a'.repeat(64), workspaceDigest: 'b'.repeat(64), status: 'failed', cause: 'ran',
  passed: 1, failed: 1, skipped: 0, requirement: 'the total is computed', details: '[{"title":"totals","status":"failed"}]',
  ...overrides,
});

it.each([false, true])('serves host-observed parent acceptance tests in the review only, bounded and isolated (legacy=%s)', async legacy => {
  const f = await fixture(legacy);
  const writeTrace = (runId: string, trace: Record<string, unknown>) => {
    const run = f.projects.getProjectRun(f.viewer.orgId, runId)!;
    mkdirSync(run.hostPaths.runsPath, { recursive: true });
    writeFileSync(join(run.hostPaths.runsPath, `${runId}.json`), typeof trace['raw'] === 'string' ? trace['raw'] : JSON.stringify(trace));
  };
  const review = async (runId: string) => {
    const result = await f.call('atoma_run_review', { projectId: f.project.projectId, runId });
    return { structured: result.structuredContent as Record<string, unknown>, parsed: runReviewSchema.parse(result.structuredContent) };
  };

  const mixed = f.makeRun({ 'app.ts': 'export {}' }).run;
  writeTrace(mixed.projectRunId, { id: mixed.projectRunId, endedAt: new Date().toISOString(), events: [], result: { summary: 'Done', parentTests: [
    persisted({ suiteDigest: 'c'.repeat(64), requirement: 'superseded failure' }),
    persisted({ suiteDigest: 'c'.repeat(64), status: 'passed', failed: 0, requirement: 'superseded failure, passing later' }),
    persisted({ suiteDigest: 'd'.repeat(64), status: 'unavailable', cause: 'worker-missing', passed: 0, failed: 0, judged: true,
      requirement: 'the host could not run it', details: 'worker missing' }),
    persisted({ suiteDigest: 'e'.repeat(64), status: 'passed', failed: 0, requirement: 'passing suite' }),
    { suiteDigest: 'broken' },
    persisted({ requirement: 'the open failure' }),
  ] } });
  const { structured, parsed } = await review(mixed.projectRunId);
  const tests = parsed.parentTests!;
  expect(tests.state).toBe('recorded');
  expect(tests.suites).toEqual({ total: 4, passed: 2, failed: 1, unavailable: 1 });
  expect(tests.records).toMatchObject({ total: 6, invalid: 1, distinct: 5, listed: 5, omitted: 0, supersededFailures: 1 });
  expect(tests.observations.map(row => row.requirement)).toEqual(['the open failure', 'the host could not run it',
    'superseded failure', 'passing suite', 'superseded failure, passing later']);
  expect(tests.observations[1]).toMatchObject({ status: 'unavailable', cause: 'worker-missing', judged: true });
  expect(tests.observations[0]!.details).toContain('totals');
  expect(tests.observations[3]!.details).toBeNull();
  for (const row of tests.observations) expect(parentTestRowSchema.strict().safeParse(row).success).toBe(true);
  expect(tests.note).toContain('UNTRUSTED');
  expect(JSON.stringify(structured['parentTests'])).not.toContain('import ');
  expect(parsed.note).toContain('not a fresh test');

  // The status payload is also every run start's final task result: it stays out of it.
  const status = (await f.call('atoma_run_status', { projectId: f.project.projectId, runId: mixed.projectRunId })).structuredContent as Record<string, unknown>;
  expect(status).not.toHaveProperty('parentTests');
  expect(status['progress']).not.toHaveProperty('parentTests');

  // Thirty escape-heavy records stay under the serialised bound: quotes are
  // the worst case (each serialises as two), the mix covers the rest.
  const heavy = f.makeRun({ 'app.ts': 'export {}' }).run;
  const quotes = '"'.repeat(1500);
  const noisy = '"\\\u0001\u0007😀\ud800<b>{{count}}</b>'.repeat(200);
  writeTrace(heavy.projectRunId, { id: heavy.projectRunId, endedAt: new Date().toISOString(), events: [], result: {
    parentTests: Array.from({ length: 30 }, (_, n) => persisted({ suiteDigest: n.toString(16).padStart(64, '0'),
      requirement: (n % 2 ? noisy : quotes).slice(0, 600), details: (n % 2 ? noisy : quotes).slice(0, 1500) })) } });
  const bounded = (await review(heavy.projectRunId)).parsed.parentTests!;
  expect(bounded.observations).toHaveLength(12);
  expect(bounded.records.omitted).toBe(bounded.records.distinct - 12);
  expect(bounded.observations.filter(row => row.details !== null).length).toBeLessThanOrEqual(6);
  expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(16_384);

  // Every other state is explicit, never a pass.
  const unended = f.makeRun({ 'app.ts': 'export {}' }).run;
  writeTrace(unended.projectRunId, { id: unended.projectRunId, events: [] });
  expect((await review(unended.projectRunId)).parsed.parentTests!.state).toBe('not_recorded');
  const historical = f.makeRun({ 'app.ts': 'export {}' }).run;
  writeTrace(historical.projectRunId, { id: historical.projectRunId, events: [], result: { summary: 'PARENT ACCEPTANCE TESTS (1 failed)' } });
  expect((await review(historical.projectRunId)).parsed.parentTests!.state).toBe('none');
  const unreadable = f.makeRun({ 'app.ts': 'export {}' }).run;
  writeTrace(unreadable.projectRunId, { raw: '{unfinished' });
  expect((await review(unreadable.projectRunId)).parsed.parentTests!.state).toBe('unavailable');

  // A projection fault reads as unavailable; the rest of the review stands.
  projection.corrupt = true;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const isolated = (await review(mixed.projectRunId)).parsed;
  expect(isolated.parentTests!.state).toBe('unavailable');
  expect(isolated.files!.total).toBe(1);
  expect(isolated.verification.evidence).toBe('available');
});

it('keeps missing bases, partial results and expired evidence explicit in delivery review', async () => {
  const f = await fixture();
  const target = f.makeRun({ 'saved.txt': 'saved' }).run;
  const ref = { projectId: f.project.projectId, runId: target.projectRunId };
  const read = async () => runReviewSchema.parse((await f.call('atoma_run_review', ref)).structuredContent);
  expect((await read()).comparisonState).toBe('no_recorded_base');
  const db = new Database(f.dbPath);
  try {
    db.prepare('UPDATE project_runs SET seed_json=? WHERE project_run_id=?').run(JSON.stringify({ kind: 'run', runId: randomUUID() }), target.projectRunId);
    expect((await read()).comparisonState).toBe('base_unavailable');
    db.prepare("UPDATE project_runs SET status='partial', stats_json=NULL WHERE project_run_id=?").run(target.projectRunId);
    expect(await read()).toMatchObject({ run: { status: 'partial' }, filesState: 'available', canRequestAcceptance: false });
    db.prepare('UPDATE project_runs SET bytes_expired_at=? WHERE project_run_id=?').run(new Date().toISOString(), target.projectRunId);
    expect(await read()).toMatchObject({ filesState: 'expired', files: null, comparisonState: 'delivery_unavailable', canRequestAcceptance: false });
  } finally { db.close(); }
  expect((await f.client.callTool({ name: 'atoma_run_review', arguments: { ...ref, projectId: randomUUID() } })).isError).toBe(true);
  expect(f.driver).not.toHaveBeenCalled();
});

it.each([false, true])('reads and updates durable project context through MCP (legacy=%s)', async legacy => {
  const f = await fixture(legacy);
  const projectId = f.project.projectId;
  const empty = await f.call('atoma_project_context', { projectId });
  expect(empty.structuredContent).toMatchObject({ context: { version: 0, brief: null, decisions: [] }, history: [] });
  const request = { projectId, expectedVersion: 0, idempotencyKey: randomUUID(), change: {
    kind: 'set_brief', text: 'An accessible offline editor.', source: { kind: 'client', summary: 'Client specification.' }, confirmation: 'Client approved the brief.' } };
  const saved = await f.call('atoma_project_context_update', request);
  expect(saved.structuredContent).toMatchObject({ created: true, context: { version: 1, brief: { text: 'An accessible offline editor.', confirmedBy: { principalId: f.viewer.principalId } } } });
  expect((await f.call('atoma_project_context_update', request)).structuredContent).toMatchObject({ created: false });
  const stale = await f.client.callTool({ name: 'atoma_project_context_update', arguments: { ...request, idempotencyKey: randomUUID() } });
  expect(stale.isError).toBe(true);
  const proposal = await f.call('atoma_project_context_update', { projectId, expectedVersion: 1, idempotencyKey: randomUUID(),
    change: { kind: 'propose_decision', text: 'Use IndexedDB.', source: { kind: 'model', summary: 'Suggested storage.' } } });
  expect(proposal.structuredContent).toMatchObject({ context: { version: 2, decisions: [{ status: 'proposed' }] } });
  const historical = await f.call('atoma_project_context', { projectId, version: 1, limit: 1 });
  expect(historical.structuredContent).toMatchObject({ context: { version: 1, decisions: [] }, history: [{ version: 2 }], nextBeforeVersion: 2 });
  const next = await f.call('atoma_project_context', { projectId, beforeVersion: 2, limit: 1 });
  expect(next.structuredContent).toMatchObject({ history: [{ version: 1 }], nextBeforeVersion: null });
  expect(f.driver).not.toHaveBeenCalled();
});

it('keeps context updates member-only and scoped to the active organisation', async () => {
  const f = await fixture();
  const projectId = f.project.projectId;
  const args = { projectId, expectedVersion: 0, idempotencyKey: randomUUID(), change: { kind: 'propose_decision', text: 'A choice', source: { kind: 'model', summary: 'Suggestion' } } };
  f.setViewer({ ...f.viewer, role: 'org:viewer', platformAdmin: false });
  const tools = (await f.client.listTools()).tools.map(tool => tool.name);
  expect(tools).toContain('atoma_project_context');
  expect(tools).not.toContain('atoma_project_context_update');
  await f.call('atoma_project_context', { projectId });
  await expect(f.client.callTool({ name: 'atoma_project_context_update', arguments: args })).rejects.toThrow(/not found/);
  expect(() => f.service.updateProjectContextFromInput({ ...f.viewer, role: 'org:viewer' }, projectId, args)).toThrow(/member/);
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: true });
  expect((await f.client.callTool({ name: 'atoma_project_context_update', arguments: args })).isError).toBe(true);
  f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
  expect((await f.client.callTool({ name: 'atoma_project_context', arguments: { projectId } })).isError).toBe(true);
});

it.each([false, true])('persists client questions and answers through both MCP eras without implicit execution (legacy=%s)', async legacy => {
  const f = await fixture(legacy);
  const { clientQuestionFixture } = await import('./helpers/clientQuestion.js');
  const { run, layout } = f.makeRun();
  mkdirSync(layout.workspacePath, { recursive: true });
  writeFileSync(join(layout.workspacePath, 'saved.txt'), 'approved phase');
  const checkpoints = new RunCheckpointStore(f.dbPath);
  const data: RunCheckpoint = { version: 1, id: run.projectRunId, goal: run.goal, workspace: realpathSync(layout.workspacePath), policy: '{}',
    scope: { orgId: f.viewer.orgId, projectId: f.project.projectId, principalId: f.viewer.principalId, runId: run.projectRunId },
    actor: { name: 'Meristem', atomId: 'actor', version: 1 }, checklist: [],
    root: { plan: { subtasks: [{}, {}] }, strategy: {}, plannedPhases: 2 }, completed: [{ output: {}, summary: 'Approved first phase', producedBy: { tier: 2, name: 'Cell', viaFallback: false } }],
    workspaceDigest: null, processes: [], consumed: { tokens: 20, costUsd: 0.01 }, remainingMs: 300000, lastRunId: run.projectRunId };
  const owner = checkpoints.claim(data, true);
  checkpoints.beginSegment(data, Date.now() + 300000);
  checkpoints.boundary(data, owner, clientQuestionFixture());
  const ref = { projectId: f.project.projectId, runId: run.projectRunId };
  const id = data.clientQuestionId!;
  const args = { ...ref, questionId: id, idempotencyKey: randomUUID(), answer: { optionId: 'keep_both' } };
  expect((await f.client.callTool({ name: 'atoma_run_answer', arguments: args })).isError).toBe(true); // Still draining.
  checkpoints.write(data, owner, 'ready', true);
  f.projects.transitionProjectRun({ orgId: f.viewer.orgId, projectRunId: run.projectRunId, from: 'running', to: 'partial', traceId: run.projectRunId,
    stats: { ...parseRunLog('✓ build finished'), outcome: 'partial' } });
  const read = await f.call('atoma_run_question', ref);
  expect(clientQuestionViewSchema.parse(read.structuredContent).continuation).toBeNull();
  expect(read.structuredContent).toMatchObject({ question: { questionId: id, answer: null }, waitingForClient: true, canAnswer: true, nextAction: 'answer' });
  expect((await f.call('atoma_run_status', ref)).structuredContent).toMatchObject({ awaitingClientAnswer: true });
  await expect(f.service.controlCheckpoint(f.viewer, ref.projectId, ref.runId, 'resume')).rejects.toThrow(/pending client question/);
  expect((await f.client.callTool({ name: 'atoma_run_answer', arguments: { ...args, answer: { optionId: 'invented' } } })).isError).toBe(true);
  expect((await f.call('atoma_run_answer', args)).structuredContent).toMatchObject({ created: true, nextAction: 'atoma_run_resume',
    question: { answer: { principalId: f.viewer.principalId, value: { optionId: 'keep_both' } } } });
  expect((await f.call('atoma_run_answer', args)).structuredContent).toMatchObject({ created: false });
  expect((await f.client.callTool({ name: 'atoma_run_answer', arguments: { ...args, answer: { text: 'A changed answer' } } })).isError).toBe(true);
  expect((await f.call('atoma_run_question', ref)).structuredContent).toMatchObject({ waitingForClient: false, canAnswer: false, canResume: true, nextAction: 'resume' });
  const db = new Database(f.dbPath);
  try {
    expect(() => db.prepare('UPDATE run_client_questions SET question_json = ? WHERE id = ?').run('{}', id)).toThrow(/immutable/);
    expect(() => db.prepare('UPDATE run_client_questions SET answer_json = NULL WHERE id = ?').run(id)).toThrow(/immutable/);
  } finally { db.close(); }
  expect(f.driver).not.toHaveBeenCalled();
  expect(f.projects.getProjectContext(f.viewer.orgId, ref.projectId)?.version).toBe(0);
  const body = { questionId: id, idempotencyKey: args.idempotencyKey, answer: args.answer };
  expect(() => f.service.answerRunQuestionFromInput({ ...f.viewer, role: 'org:viewer' }, ref.projectId, ref.runId, body)).toThrow(/member/);
  expect(() => f.service.answerRunQuestionFromInput({ ...f.viewer, principalId: randomUUID() }, ref.projectId, ref.runId, body)).toThrow(/original requester/);
  expect(() => f.service.answerRunQuestionFromInput({ ...f.viewer, orgId: randomUUID(), platformAdmin: true }, ref.projectId, ref.runId, body)).toThrow(/not found/);
  expect(() => f.service.runQuestion({ ...f.viewer, orgId: randomUUID(), platformAdmin: false }, ref.projectId, ref.runId)).toThrow(/not found/);
  const restartedReader = new RunCheckpointStore(f.dbPath);
  expect(restartedReader.read(ref.runId).root?.inputs?.['clientAnswers']).toEqual([expect.objectContaining({ questionId: id, selectedOption: { label: 'Keep both login methods', consequence: 'Existing local accounts keep working.' } })]);
  const continuationId = randomUUID();
  f.projects.createProjectRun({ orgId: f.viewer.orgId, projectId: ref.projectId, principalId: f.viewer.principalId,
    projectRunId: continuationId, request: { goal: run.goal, idempotencyKey: continuationId, resumeOf: run.projectRunId },
    hostPaths: { workspacePath: join(f.root, continuationId, 'workspace'), runsPath: join(f.root, continuationId, 'runs'), logPath: join(f.root, continuationId, 'run.log') } });
  f.setViewer(f.viewer);
  expect(clientQuestionViewSchema.parse((await f.call('atoma_run_question', ref)).structuredContent).continuation)
    .toEqual({ runId: continuationId, status: 'queued' });
  expect(f.driver).not.toHaveBeenCalled();

});


it.each([false, true])('pages the literal result without unrelated trace metadata (legacy=%s)', async legacy => {
  const f = await fixture(legacy);
  const { run, layout } = f.makeRun({ 'notes.md': 'Saved file' });
  mkdirSync(layout.runsPath, { recursive: true });
  const path = join(layout.runsPath, `${run.projectRunId}.json`);
  const result = { output: '<script>untrusted</script>😀'.repeat(1400) };
  writeFileSync(path, JSON.stringify({ id: run.projectRunId, result, error: null, events: [], registry: 'unrelated metadata' }));
  let text = '', offset = 0, snapshot: string | undefined;
  for (;;) {
    const raw = await f.call('atoma_run_trace', { runId: run.projectRunId, section: 'result', textOffset: offset, textLimit: 9000, ...(snapshot ? { snapshot } : {}) });
    const page = traceDetailPageSchema.parse(raw.structuredContent);
    expect(page.text.length).toBeLessThanOrEqual(9000);
    text += page.text; snapshot = page.snapshot;
    if (page.nextTextOffset === null) break;
    offset = page.nextTextOffset;
  }
  expect(JSON.parse(text)).toEqual({ result, error: null });
  writeFileSync(path, JSON.stringify({ id: run.projectRunId, result: { output: 'changed' }, events: [] }));
  expect((await f.call('atoma_run_trace', { runId: run.projectRunId, section: 'result', snapshot })).structuredContent).toMatchObject({ changed: true });
  expect(f.driver).not.toHaveBeenCalled();
});


it.each([false, true])('searches saved code through Haystack on both MCP eras (legacy=%s)', async legacy => {
  const f = await fixture(legacy);
  const { run } = f.makeRun({ 'refund.ts': 'export function refundAmount(hours: number) { return hours >= 24 ? 100 : 0; }\n' });
  const environment = haystackTestEnvironment(f.root);
  vi.stubEnv('ATOMA_HAYSTACK_CONFIG', environment['ATOMA_HAYSTACK_CONFIG']);
  try {
    const result = projectRetrievalResponseSchema.parse((await f.call('atoma_run_search', {
      projectId: f.project.projectId, runId: run.projectRunId, query: 'refund amount', includeRelated: true,
    })).structuredContent);
    expect(result).toMatchObject({ ok: true, coverage: { indexed: 1 }, passages: [{ code: { symbol: 'refundAmount' },
      citation: { path: 'refund.ts', startLine: 1 } }] });
    expect(f.driver).not.toHaveBeenCalled();
  } finally { vi.unstubAllEnvs(); }
});


it.each([false, true])('reads all project learning through the MCP with bounded stable pages (legacy=%s)', async legacy => {
  const f = await fixture(legacy);
  const items = [f.makeRun({ 'a.txt': 'a' }), f.makeRun({ 'b.txt': 'b' }), f.makeRun({ 'c.txt': 'c' })];
  const db = openDb(f.dbPath);
  try {
    db.prepare('UPDATE project_runs SET created_at=? WHERE project_id=?').run('2026-10-10T00:00:00.000Z', f.project.projectId);
    for (const item of items) {
      mkdirSync(item.layout.runsPath, { recursive: true });
      writeFileSync(join(item.layout.runsPath, item.run.projectRunId + '.json'), JSON.stringify({ id: item.run.projectRunId,
        events: [{ id: 'credit', kind: 'registry', op: 'recordSuccess', name: 'Water', tier: 1 },
          { id: 'patch', kind: 'registry', op: 'patch', name: 'Water', tier: 1, version: 2, modifications: { systemPromptAppend: 'method' }, reason: item.layout.workspacePath },
          { id: 'root', kind: 'acceptance', approved: false, reasoning: 'Missing proof' }] }));
      withLedgerScope({ orgId: f.viewer.orgId, projectId: f.project.projectId, runId: item.run.projectRunId }, () =>
        appendLedger({ kind: 'prompt-learning', entity: 'Water', detail: { outcome: 'applied', toVersion: 2 } }, db));
    }
    const first = projectLearningResultSchema.parse((await f.call('atoma_project_learning', { projectId: f.project.projectId, limit: 1 })).structuredContent);
    expect(first.coverage.totalRuns).toBe(3);
    expect(first.runs[0]!.counts).toMatchObject({ 'registry:recordSuccess': 1, 'registry:patch': 1, 'acceptance:refused': 1, 'ledger:prompt-learning': 1 });
    expect(first.runs[0]!.trace.status).toBe('complete');
    expect(JSON.stringify(first)).not.toContain(f.root);
    f.makeRun({ 'new.txt': 'new' });
    withLedgerScope({ orgId: f.viewer.orgId, projectId: f.project.projectId, runId: items[0]!.run.projectRunId }, () =>
      appendLedger({ kind: 'type-success', entity: 'Water' }, db));
    const seen = first.runs.map(run => run.projectRunId);
    let cursor = first.nextCursor;
    while (cursor) {
      const page = projectLearningResultSchema.parse((await f.call('atoma_project_learning', { projectId: f.project.projectId, limit: 1, cursor })).structuredContent);
      expect(page.snapshot).toEqual(first.snapshot); expect(page.coverage.totalRuns).toBe(3);
      expect(page.runs[0]!.ledger.events).toBe(1);
      seen.push(...page.runs.map(run => run.projectRunId)); cursor = page.nextCursor;
    }
    expect(seen.sort()).toEqual(items.map(item => item.run.projectRunId).sort());
    expect((await f.client.callTool({ name: 'atoma_project_learning', arguments: { projectId: f.project.projectId, cursor: first.nextCursor, since: '2026-10-11T00:00:00.000Z' } })).isError).toBe(true);
    expect((await f.client.callTool({ name: 'atoma_project_learning', arguments: { projectId: f.project.projectId, limit: 6 } })).isError).toBe(true);
    const full = projectLearningResultSchema.parse((await f.call('atoma_project_learning', { projectId: f.project.projectId })).structuredContent);
    expect(full.runs[0]!.trace.status).toBe('missing');
    f.setViewer({ ...f.viewer, orgId: randomUUID(), platformAdmin: false });
    const denied = f.client.callTool({ name: 'atoma_project_learning', arguments: { projectId: f.project.projectId } });
    if (legacy) await expect(denied).rejects.toThrow('session does not belong');
    else expect((await denied).isError).toBe(true);
    f.setViewer(f.viewer);
    expect(f.driver).not.toHaveBeenCalled();
  } finally { db.close(); }
});


it('reports omitted, invalid, oversized and absent learning evidence without hiding the project runs', async () => {
  const f = await fixture();
  const first = f.makeRun({ 'a.txt': 'a' });
  const corrupt = f.makeRun({ 'b.txt': 'b' });
  const oversized = f.makeRun({ 'c.txt': 'c' });
  for (const item of [first, corrupt, oversized]) mkdirSync(item.layout.runsPath, { recursive: true });
  writeFileSync(join(first.layout.runsPath, first.run.projectRunId + '.json'), JSON.stringify({ id: first.run.projectRunId,
    events: Array.from({ length: 105 }, (_, i) => ({ id: String(i), kind: 'skill', op: 'learn', l1Name: 'Water',
      l1AtomId: 'owner', skillId: 'recipe', executorName: 'Methane', reasoning: 'Reason '.repeat(400) })) }));
  writeFileSync(join(corrupt.layout.runsPath, corrupt.run.projectRunId + '.json'), '{broken');
  writeFileSync(join(oversized.layout.runsPath, oversized.run.projectRunId + '.json'), ' '.repeat(32 * 1024 * 1024 + 1));
  const page = projectLearningResultSchema.parse((await f.call('atoma_project_learning', { projectId: f.project.projectId })).structuredContent);
  const good = page.runs.find(run => run.projectRunId === first.run.projectRunId)!;
  expect(good.trace).toMatchObject({ status: 'complete', events: 105, omitted: 5 });
  expect(good.counts['skill:learn']).toBe(105);
  expect(good.evidence[0]).toMatchObject({ atom: 'Water', ownerId: 'owner', skillId: 'recipe', executor: 'Methane' });
  expect(good.evidence[0]!.detail).toContain('[truncated]');
  expect(page.runs.find(run => run.projectRunId === corrupt.run.projectRunId)!.trace.status).toBe('invalid');
  expect(page.runs.find(run => run.projectRunId === oversized.run.projectRunId)!.trace.status).toBe('overCeiling');
});

it.each([false, true])('refuses hosted starts through the actual MCP wire for an organisation owner (legacy=%s)', async legacy => {
  const f = await fixture(legacy, undefined, true);
  const result = await f.client.callTool({ name: 'atoma_run_start', arguments: {
    projectId: f.project.projectId, goal: 'Run only on my computer', idempotencyKey: 'hosted-policy-wire',
  } });
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).toContain('Connect a computer');
  expect(f.projects.listProjectRuns(f.viewer.orgId, f.project.projectId)).toEqual([]);
  expect(f.driver).not.toHaveBeenCalled();
});
