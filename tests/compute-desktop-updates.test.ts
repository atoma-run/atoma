import { expect, it, vi } from 'vitest';
import { DesktopUpdates } from '../src/launcher/desktopApp/updates.js';
import { computeDesktopReleaseSchema, computeDesktopStateSchema, newerComputeVersion, newestComputeVersion, type ComputeDesktopCommand } from '../src/contracts/computeDesktop.js';
import { randomUUID } from 'node:crypto';

function fixture(mode: 'automatic' | 'manual' = 'automatic') {
  const runtime = computeDesktopStateSchema.parse({ paired: true, connected: true, accepting: true, phase: 'connected', issue: null,
    deviceName: 'Computer', download: null, diagnostic: null, allocations: [], transfers: [], resources: [] });
  const hooks = {
    check: vi.fn(async (): Promise<string | null> => '0.4.42'), download: vi.fn(async () => {}),
    runtime: () => runtime, install: vi.fn(), changed: vi.fn(),
    command: vi.fn(async (command: ComputeDesktopCommand) => { if (command.action === 'drain') runtime.accepting = false; }),
  };
  return { runtime, hooks, updates: new DesktopUpdates(mode, '0.4.41', hooks) };
}
it('discovers an update without downloading, then one click drains and installs after idle confirmation', async () => {
  const { updates, hooks } = fixture();
  await updates.action('check'); expect(updates.snapshot()).toMatchObject({ phase: 'available', version: '0.4.42' });
  expect(hooks.download).not.toHaveBeenCalled(); expect(hooks.command).not.toHaveBeenCalled();
  await updates.action('install');
  expect(updates.snapshot().phase).toBe('waiting'); expect(hooks.command).toHaveBeenCalledWith({ action: 'drain' });
  expect(hooks.install).not.toHaveBeenCalled();
  await updates.advance();
  expect(hooks.command).toHaveBeenLastCalledWith({ action: 'disconnect-idle' }); expect(hooks.install).toHaveBeenCalledOnce();
  await updates.advance(); expect(hooks.install).toHaveBeenCalledOnce();
});
it('lets unsigned previews learn of a newer version, but never download, drain or install', async () => {
  const { updates, hooks } = fixture('manual');
  expect(updates.snapshot()).toEqual({ phase: 'idle', manual: true, installed: '0.4.41', version: null, percent: null });
  await updates.action('check'); expect(updates.snapshot()).toMatchObject({ phase: 'available', version: '0.4.42', installed: '0.4.41' });
  await updates.action('install'); await updates.action('cancel'); await updates.advance();
  expect(updates.snapshot().phase).toBe('available'); expect(updates.pending).toBe(false);
  expect(hooks.download).not.toHaveBeenCalled(); expect(hooks.command).not.toHaveBeenCalled(); expect(hooks.install).not.toHaveBeenCalled();
  hooks.check.mockResolvedValueOnce(null); await updates.action('check'); expect(updates.snapshot()).toMatchObject({ phase: 'current', version: null });
  hooks.check.mockRejectedValueOnce(new Error('offline')); await updates.action('check'); expect(updates.snapshot().phase).toBe('error');
  await updates.action('check'); expect(updates.snapshot().phase).toBe('available'); expect(hooks.check).toHaveBeenCalledTimes(4);
});
it('compares release versions numerically and ignores identities that are not releases', () => {
  expect(newerComputeVersion('0.5.322', '0.5.312')).toBe(true);
  expect(newerComputeVersion('0.5.312', '0.5.312')).toBe(false);
  expect(newerComputeVersion('0.5.99', '0.5.312')).toBe(false);
  expect(newerComputeVersion('0.6.0', '0.5.312')).toBe(true);
  expect(newerComputeVersion('1.0.0', '0.99.99')).toBe(true);
  for (const [candidate, installed] of [['test', '0.5.1'], ['0.5.400', 'dev'], ['0.5.400-beta', '0.5.1'], ['0.5', '0.4.0']]) expect(newerComputeVersion(candidate!, installed!)).toBe(false);
  // Production's admission list at the time of writing: string order would pick 0.5.294.
  expect(newestComputeVersion(['0.4.0', '0.4.66', '0.5.200', '0.5.294', '0.5.312', '0.5.1', 'test'])).toBe('0.5.312');
  expect(newestComputeVersion(['test'])).toBeNull(); expect(newestComputeVersion([])).toBeNull();
  expect(() => computeDesktopReleaseSchema.parse({ version: 'https://example.com' })).toThrow();
  expect(() => computeDesktopReleaseSchema.parse({ version: '0.5.312', url: 'https://example.com' })).toThrow();
});
it.each(['allocating', 'active', 'unconfirmed'] as const)('waits for %s allocations without interrupting them', async state => {
  const { updates, hooks, runtime } = fixture();
  runtime.allocations = [{ allocationId: randomUUID(), execution: { runId: randomUUID(), generation: 1 }, state, createdAt: 1 }];
  await updates.action('check'); await updates.action('install'); await updates.advance();
  expect(updates.pending).toBe(true); expect(hooks.command).toHaveBeenCalledTimes(1); expect(hooks.install).not.toHaveBeenCalled();
  runtime.allocations[0]!.state = 'stopped'; await updates.advance(); expect(hooks.install).toHaveBeenCalledOnce();
});
it('waits for transfers and preparation to finish', async () => {
  const { updates, hooks, runtime } = fixture();
  runtime.phase = 'downloading';
  await updates.action('check'); await updates.action('install'); expect(hooks.command).not.toHaveBeenCalled();
  runtime.phase = 'connected'; await updates.advance();
  runtime.transfers = [{ id: 'transfer', direction: 'upload', kind: 'delivery', bytes: 1, files: 1, state: 'transferring' }];
  await updates.advance(); expect(hooks.install).not.toHaveBeenCalled();
  runtime.transfers[0]!.state = 'transferred'; await updates.advance(); expect(hooks.install).toHaveBeenCalledOnce();
});
it('does not install on a failed drain or unconfirmed teardown, and retries the cached download', async () => {
  const { updates, hooks } = fixture();
  hooks.command.mockRejectedValueOnce(new Error('drain failed'));
  await updates.action('check'); await updates.action('install'); expect(updates.snapshot().phase).toBe('error');
  expect(hooks.install).not.toHaveBeenCalled(); expect(updates.pending).toBe(false);
  await updates.action('install');
  hooks.command.mockRejectedValueOnce(new Error('Docker unavailable'));
  await updates.advance(); expect(updates.snapshot().phase).toBe('error'); expect(hooks.install).not.toHaveBeenCalled();
  await updates.action('install'); expect(hooks.install).toHaveBeenCalledOnce(); expect(hooks.download).toHaveBeenCalledOnce();
});
it('postpones installation without re-enabling admission, checking again or downloading twice', async () => {
  const { updates, hooks, runtime } = fixture();
  await updates.action('check'); await updates.action('install'); await updates.action('cancel');
  await updates.advance(); expect(hooks.install).not.toHaveBeenCalled(); expect(runtime.accepting).toBe(false);
  await updates.action('check'); expect(hooks.check).toHaveBeenCalledOnce();
  await updates.action('install'); expect(hooks.install).toHaveBeenCalledOnce(); expect(hooks.download).toHaveBeenCalledOnce();
});
it('serializes checks, clicks and polls, and reports bounded download progress', async () => {
  const { updates, hooks } = fixture();
  let finish!: () => void;
  hooks.download.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  await updates.action('check'); const click = updates.action('install');
  await updates.action('install'); await updates.action('check'); await updates.advance();
  updates.progress(140); expect(updates.snapshot().percent).toBe(100);
  updates.progress(Number.NaN); expect(updates.snapshot().percent).toBe(100);
  expect(hooks.download).toHaveBeenCalledOnce(); expect(hooks.command).not.toHaveBeenCalled();
  finish(); await click; await updates.advance(); expect(hooks.install).toHaveBeenCalledOnce();
});
it('recovers from offline checks and download failures without stopping work', async () => {
  const { updates, hooks } = fixture();
  hooks.check.mockRejectedValueOnce(new Error('offline'));
  await updates.action('check'); expect(updates.snapshot().phase).toBe('error');
  await updates.action('check'); hooks.download.mockRejectedValueOnce(new Error('invalid signature'));
  await updates.action('install'); expect(updates.snapshot().phase).toBe('error');
  expect(hooks.command).not.toHaveBeenCalled(); expect(hooks.install).not.toHaveBeenCalled();
  await updates.action('install'); await updates.advance(); expect(hooks.install).toHaveBeenCalledOnce();
});
it('reports current versions and refuses installation after runtime loss', async () => {
  const { updates, hooks, runtime } = fixture();
  hooks.check.mockResolvedValueOnce(null); await updates.action('check'); expect(updates.snapshot().phase).toBe('current');
  await updates.action('install'); expect(hooks.download).not.toHaveBeenCalled();
  await updates.action('check'); runtime.issue = 'stop-unconfirmed'; await updates.action('install');
  expect(updates.snapshot().phase).toBe('error'); expect(hooks.install).not.toHaveBeenCalled();
});
