import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ComputeDesktopCommand } from '../src/contracts/computeDesktop.js';
import { computeDesktopStateSchema } from '../src/contracts/computeDesktop.js';

const mocks = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events');
  const { pathToFileURL } = await import('node:url');
  const app = Object.assign(new EventEmitter(), {
    isPackaged: true, requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(), getLocale: () => 'en', getVersion: () => '0.4.41', quit: vi.fn(),
  });
  const worker = Object.assign(new EventEmitter(), { postMessage: vi.fn(), kill: vi.fn() });
  const web = Object.assign(new EventEmitter(), {
    send: vi.fn(), mainFrame: { url: 'file:///compute-test/index.html' }, setWindowOpenHandler: vi.fn(),
    session: { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() },
  });
  const window = Object.assign(new EventEmitter(), { webContents: web, show: vi.fn(), focus: vi.fn(), hide: vi.fn(), loadFile: vi.fn(async (path: string) => { web.mainFrame.url = pathToFileURL(path).href; }) });
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(async () => ({ isUpdateAvailable: true, updateInfo: { version: '0.4.42' } })),
    downloadUpdate: vi.fn(async () => []), quitAndInstall: vi.fn(),
    autoDownload: true, autoInstallOnAppQuit: true, allowDowngrade: true, channel: '',
  });
  const handlers = new Map<string, (event: unknown, input?: unknown) => unknown>();
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ version: '0.4.42' }), { status: 200, headers: { 'content-type': 'application/json' } }));
  return { app, worker, web, window, updater, handlers, fetch, power: new EventEmitter(), open: vi.fn(), trayImage: vi.fn(), trayTooltip: vi.fn() };
});
vi.mock('electron', () => ({
  app: mocks.app, BrowserWindow: class { constructor() { return mocks.window; } },
  dialog: { showMessageBox: vi.fn() }, ipcMain: { handle: (name: string, handler: (event: unknown, input?: unknown) => unknown) => mocks.handlers.set(name, handler) },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() },
  nativeImage: {
    createFromPath: () => ({ resize: ({ width }: { width: number }) => ({ kind: 'idle', toBitmap: () => Buffer.alloc(width * width * 4) }) }),
    createEmpty: () => ({
      kind: 'empty',
      addRepresentation({ buffer }: { buffer: Buffer }) {
        if (buffer.length === 20 * 20 * 4) this.kind = buffer[(16 * 20 + 16) * 4] === 94 ? 'ready' : 'idle';
      },
    }),
    createFromBitmap: (bitmap: Buffer) => ({ toPNG: () => bitmap }),
  }, net: { fetch: mocks.fetch }, powerMonitor: mocks.power, shell: { openExternal: mocks.open },
  Tray: class { setImage = mocks.trayImage; setToolTip = mocks.trayTooltip; setContextMenu() {} on() {} destroy() {} }, utilityProcess: { fork: () => mocks.worker },
}));
vi.mock('electron-updater', () => ({ autoUpdater: mocks.updater }));
const caller = () => ({ sender: mocks.web, senderFrame: mocks.web.mainFrame });
const invoke = (name: string, input?: unknown) => mocks.handlers.get(name)!(caller(), input);
beforeEach(() => {
  vi.useFakeTimers(); vi.resetModules(); vi.clearAllMocks();
  vi.stubGlobal('__dirname', '/compute-test'); vi.stubGlobal('DESKTOP_SIGNED', true);
  mocks.app.removeAllListeners(); mocks.worker.removeAllListeners(); mocks.updater.removeAllListeners(); mocks.power.removeAllListeners(); mocks.handlers.clear();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('connects the signed main-process updater to authenticated IPC and waits for runtime-confirmed idle teardown', async () => {
  const runtime = computeDesktopStateSchema.parse({ paired: true, connected: true, accepting: true, phase: 'connected', issue: null,
    deviceName: 'Computer', download: null, diagnostic: null, allocations: [], transfers: [], resources: [] });
  mocks.worker.postMessage.mockImplementation(({ id, command }: { id: number; command: ComputeDesktopCommand }) => {
    if (command.action === 'drain') runtime.accepting = false;
    void Promise.resolve().then(() => {
      mocks.worker.emit('message', { kind: 'state', state: runtime });
      mocks.worker.emit('message', { kind: 'reply', id, ok: true });
    });
  });
  await import('../src/launcher/desktopApp/main.js');
  await vi.waitFor(() => expect(mocks.updater.checkForUpdates).toHaveBeenCalledOnce());
  expect(invoke('compute:update-state')).toMatchObject({ phase: 'available', version: '0.4.42' });
  expect(mocks.updater.autoDownload).toBe(false); expect(mocks.updater.autoInstallOnAppQuit).toBe(false); expect(mocks.updater.allowDowngrade).toBe(false);
  expect(mocks.updater.downloadUpdate).not.toHaveBeenCalled();
  await expect(mocks.handlers.get('compute:update')!({ sender: {} }, 'install')).rejects.toThrow('Untrusted');
  await expect(invoke('compute:update', 'shell')).rejects.toThrow();
  mocks.worker.emit('message', { kind: 'state', state: runtime });
  await invoke('compute:update', 'install');
  expect(invoke('compute:update-state')).toMatchObject({ phase: 'waiting' });
  await expect(invoke('compute:command', { action: 'accept' })).rejects.toThrow('update');
  await expect(invoke('compute:command', { action: 'disconnect-idle' })).rejects.toThrow();
  mocks.worker.emit('message', { kind: 'state', state: runtime });
  await vi.waitFor(() => expect(mocks.updater.quitAndInstall).toHaveBeenCalledWith(false, true));
  expect(mocks.worker.postMessage.mock.calls.map(([request]) => (request as { command: ComputeDesktopCommand }).command.action)).toEqual(['drain', 'disconnect-idle']);
  expect(mocks.worker.kill).not.toHaveBeenCalled();
});

it('offers unsigned previews the newest version the server admits, opening that release, never installing', async () => {
  vi.stubGlobal('DESKTOP_SIGNED', false);
  await import('../src/launcher/desktopApp/main.js');
  await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce());
  expect(mocks.fetch.mock.calls[0]![0]).toBe('https://atoma.run/api/compute/desktop/version');
  expect(mocks.fetch.mock.calls[0]![1]).toMatchObject({ redirect: 'error', cache: 'no-store' });
  await vi.waitFor(() => expect(invoke('compute:update-state')).toEqual({ phase: 'available', manual: true, installed: '0.4.41', version: '0.4.42', percent: null }));
  await invoke('compute:open', 'updates');
  expect(mocks.open).toHaveBeenCalledWith('https://github.com/atoma-run/atoma/releases?q=0.4.42&expanded=true');
  await invoke('compute:update', 'install'); expect(invoke('compute:update-state')).toMatchObject({ phase: 'available' });
  await vi.advanceTimersByTimeAsync(4 * 60 * 60_000); expect(mocks.fetch).toHaveBeenCalledTimes(2);
  expect(mocks.updater.checkForUpdates).not.toHaveBeenCalled(); expect(mocks.updater.downloadUpdate).not.toHaveBeenCalled(); expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled();
  expect(mocks.worker.postMessage).not.toHaveBeenCalled();
});

it.each([
  ['the installed version', { status: 200, body: { version: '0.4.41' } }, 'current'],
  ['an older version', { status: 200, body: { version: '0.4.9' } }, 'current'],
  ['no admitted release', { status: 200, body: { version: null } }, 'current'],
  ['an unavailable server', { status: 503, body: { error: 'deployment in progress' } }, 'error'],
  ['a malformed reply', { status: 200, body: { version: 'https://example.com/installer' } }, 'error'],
] as const)('keeps an unsigned preview without an offer when the server answers %s', async (_label, reply, phase) => {
  vi.stubGlobal('DESKTOP_SIGNED', false);
  mocks.fetch.mockImplementationOnce(async () => new Response(JSON.stringify(reply.body), { status: reply.status }));
  await import('../src/launcher/desktopApp/main.js');
  await vi.waitFor(() => expect(invoke('compute:update-state')).toMatchObject({ phase, version: null, installed: '0.4.41', manual: true }));
  await invoke('compute:open', 'updates'); expect(mocks.open).toHaveBeenCalledWith('https://github.com/atoma-run/atoma/releases');
});

it('switches between green and gray tray badges as readiness changes, including runtime loss', async () => {
  vi.stubGlobal('DESKTOP_SIGNED', false);
  await import('../src/launcher/desktopApp/main.js');
  await vi.waitFor(() => expect(mocks.handlers.has('compute:state')).toBe(true));
  expect(mocks.trayImage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'idle' }));
  const ready = computeDesktopStateSchema.parse({ paired: true, connected: true, accepting: true, phase: 'connected', issue: null,
    deviceName: 'Computer', download: null, diagnostic: null, allocations: [], transfers: [], resources: [] });
  const emit = (patch = {}) => mocks.worker.emit('message', { kind: 'state', state: { ...ready, ...patch } });
  emit();
  expect(mocks.trayImage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'ready' }));
  expect(mocks.trayTooltip).toHaveBeenLastCalledWith('Atoma Compute — Your computer is ready');
  for (const patch of [{ connected: false }, { phase: 'connecting' }, { accepting: false }, { issue: 'stop-unconfirmed' }]) {
    emit(patch);
    expect(mocks.trayImage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'idle' }));
    emit();
    expect(mocks.trayImage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'ready' }));
  }
  mocks.worker.emit('exit');
  expect(mocks.trayImage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'idle' }));
  expect(mocks.trayTooltip).toHaveBeenLastCalledWith('Atoma Compute');
});

// Run c2a237fd (2026-12-08): the Mac slept once, Atoma Compute stayed
// disconnected after it woke, and a run waited 69 minutes for it.
it('reconnects after sleep a computer that was connected and accepting work, and leaves a paused one as it was', async () => {
  const base = { paired: true, issue: null, deviceName: 'Computer', download: null, diagnostic: null, allocations: [], transfers: [], resources: [] };
  let runtime = computeDesktopStateSchema.parse({ ...base, connected: true, accepting: true, phase: 'connected' });
  const sent: string[] = [];
  let failPrepare = 1;
  mocks.worker.postMessage.mockImplementation(({ id, command }: { id: number; command: ComputeDesktopCommand }) => {
    sent.push(command.action);
    if (command.action === 'disconnect') runtime = computeDesktopStateSchema.parse({ ...base, connected: false, accepting: true, phase: 'idle' });
    // The first start after waking finds no network yet.
    if (command.action === 'prepare') runtime = failPrepare-- > 0
      ? computeDesktopStateSchema.parse({ ...base, connected: false, accepting: true, phase: 'error', issue: 'connection' })
      : computeDesktopStateSchema.parse({ ...base, connected: true, accepting: true, phase: 'connected' });
    void Promise.resolve().then(() => {
      mocks.worker.emit('message', { kind: 'state', state: runtime });
      mocks.worker.emit('message', { kind: 'reply', id, ok: true });
    });
  });
  await import('../src/launcher/desktopApp/main.js');
  await vi.waitFor(() => expect(mocks.power.listenerCount('resume')).toBe(1));
  mocks.worker.emit('message', { kind: 'state', state: runtime });
  mocks.power.emit('suspend');
  await vi.waitFor(() => expect(sent).toContain('disconnect'));
  // Two wake events in a row start one reconnect, not two.
  mocks.power.emit('resume'); mocks.power.emit('resume');
  await vi.waitFor(() => expect(sent.filter(action => action === 'prepare')).toHaveLength(1));
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(sent.filter(action => action === 'prepare')).toHaveLength(2));
  // Connected again: nothing more is sent, however long it stays awake.
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(sent.filter(action => action === 'prepare')).toHaveLength(2);

  // Paused by its person (connected, not accepting): sleep disconnects it and waking leaves it alone.
  runtime = computeDesktopStateSchema.parse({ ...base, connected: true, accepting: false, phase: 'connected' });
  mocks.worker.emit('message', { kind: 'state', state: runtime });
  sent.length = 0;
  mocks.power.emit('suspend');
  await vi.waitFor(() => expect(sent).toContain('disconnect'));
  mocks.power.emit('resume');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).not.toContain('prepare');

  // Anything the person does in the window after waking wins over the automatic reconnect.
  runtime = computeDesktopStateSchema.parse({ ...base, connected: true, accepting: true, phase: 'connected' });
  mocks.worker.emit('message', { kind: 'state', state: runtime });
  sent.length = 0; failPrepare = 99;
  mocks.power.emit('suspend');
  await vi.waitFor(() => expect(sent).toContain('disconnect'));
  mocks.power.emit('resume');
  await vi.waitFor(() => expect(sent.filter(action => action === 'prepare')).toHaveLength(1));
  await invoke('compute:command', { action: 'disconnect' });
  const before = sent.filter(action => action === 'prepare').length;
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(sent.filter(action => action === 'prepare')).toHaveLength(before);
});
