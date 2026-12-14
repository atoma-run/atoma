import { verifyNativeScrollShadows, verifyPanelEdges, verifyAdminRailEnd } from './viz-scroll-shadows-smoke.mjs';
/* global document, DOMMatrixReadOnly, DOMPoint, getComputedStyle, HTMLButtonElement, HTMLElement, HTMLInputElement, HTMLTextAreaElement, matchMedia, requestAnimationFrame, MutationObserver, WheelEvent, window, location, Worker */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer';
import { assertLiveRuns } from './viz-live-runs-probe.mjs';
import { assertLiveMarkBead, assertPointerLitMark } from './viz-mark-bead-probe.mjs';
import { assertMobileProjects } from './viz-mobile-probe.mjs';
import { assertTimelineMinimap, assertLiveTimelineAnchoring } from './viz-timeline-probe.mjs';
import { fileViewerFixtures } from './file-viewer-fixtures.mjs';
import { DEFAULT_PLATFORM_LIMITS, PLATFORM_SETTING_SPECS } from '../dist/contracts/platformSettings.js';

// `/api/runs` is paged since 2026-10-14; the fixtures stay plain lists.
function runIndexPageStub(runs, params) {
  const projectId = params.get('projectId');
  const scoped = projectId ? runs.filter((run) => run.projectId === projectId) : runs;
  return { runs: scoped, total: scoped.length, nextBefore: null };
}

const packageMetadata = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8')
);
const releaseVersion = packageMetadata.version;
/** The English catalog the account scenario reads its expected copy from. */
const enCatalog = JSON.parse(await readFile(new URL('../src/viz/client/locales/en.json', import.meta.url), 'utf8'));
const extraPreviewFixtures = await fileViewerFixtures();
if (typeof releaseVersion !== 'string' || releaseVersion.length === 0) {
  throw new Error('package.json must declare a non-empty version');
}

// The preview deliberately blocks scripts. Drive its assertions from the host
// with fresh evaluations instead of installing a RAF poller in its realm.
async function waitForPreview(page, predicate, input) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  do {
    if (await page.evaluate(predicate, input)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  throw new Error('File preview did not satisfy its rendered-content assertion');
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

/**
 * Two console lines describe the MACHINE, not the app, and CI is the machine
 * that emits them: with no GPU, Chrome has no WebGPU adapter to offer (which is
 * exactly why the WebGL fallback arm at the bottom exists) and ANGLE reports its
 * own software-raster stalls. Everything else the page says still counts —
 * this is an allowlist of two anchored strings, not a mute button on warnings.
 */
const ENVIRONMENT_CONSOLE = [
  'No available adapters.',
  'GL Driver Message (OpenGL, Performance',
  // Chrome on WINDOWS, warning that it ignores the `powerPreference` Pixi
  // passes to `requestAdapter()` — a documented Chromium limitation
  // (crbug.com/369219127), not anything this application does or can stop
  // doing. Measured 2026-09-02: on a real Windows GPU every substantive
  // assertion passed (1 canvas, webgpu backend, no uncaptured device errors,
  // 16.7ms mean frame, zero missed scroll frames, graphics contexts and
  // buffers identical before and after) and the run failed on this line
  // alone (its OWN timing budget then failed separately, at 19.2ms scroll P95
  // against a 12ms bar calibrated on the author's Metal machine — a
  // calibration fact, deliberately left untouched). It arrives twice, as the
  // message and then as its own stack, which is why the stack prefix is listed
  // beside it. REMOVE BOTH when the Chromium bug closes.
  'powerPreference option is currently ignored',
  'at visit (pptr:evaluate;readTimelineCardMaterials',
];

function isEnvironmentNoise(text) {
  return ENVIRONMENT_CONSOLE.some((fragment) => text.includes(fragment));
}

/**
 * Frames are only worth timing where they are real. `UNMASKED_RENDERER_WEBGL`
 * names the rasteriser — "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro)"
 * against "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device ...))" — and it must
 * be read on the app's own 127.0.0.1 page, since `navigator.gpu` and the
 * debug-renderer extension both need a secure context.
 */
async function readRasteriser(page) {
  return await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = info && gl ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    // Hand the context straight back: the app itself holds two, and Chrome caps
    // how many one page may keep alive.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  });
}

const SOFTWARE_RASTERISERS = /swiftshader|llvmpipe|software|basic render/i;

/**
 * Browser-generated WebGPU validation errors do not travel through
 * `page.on('console')`: Chrome writes them to DevTools and dispatches an
 * `uncapturederror` event on the GPUDevice. Install the listener before any
 * application module can request the device, or an invalid WGSL module can
 * render nothing while this smoke reports a clean console and a WebGPU
 * backend.
 */
async function captureWebGpuErrors(page) {
  await page.evaluateOnNewDocument(() => {
    const errors = [];
    Object.defineProperty(window, '__ATOMA_WEBGPU_ERRORS__', {
      value: errors,
      configurable: false,
      enumerable: false,
      writable: false,
    });
    const gpu = navigator.gpu;
    if (!gpu) return;
    const requestAdapter = gpu.requestAdapter.bind(gpu);
    gpu.requestAdapter = async (...args) => {
      const adapter = await requestAdapter(...args);
      if (!adapter) return adapter;
      const requestDevice = adapter.requestDevice.bind(adapter);
      adapter.requestDevice = async (...deviceArgs) => {
        const device = await requestDevice(...deviceArgs);
        device.addEventListener('uncapturederror', (event) => {
          if (errors.length < 20) {
            errors.push(event.error?.message ?? String(event.error));
          }
        });
        return device;
      };
      return adapter;
    };
  });
}

async function newWebGpuPage(browser) {
  const page = await browser.newPage();
  await captureWebGpuErrors(page);
  return page;
}

async function readWebGpuErrors(page) {
  return await page.evaluate(() => window.__ATOMA_WEBGPU_ERRORS__ ?? []);
}

/**
 * Every wait in this file is sized for a runner that paints in SECONDS, because
 * CI does. Measured on the GitHub runner: 33s from `page.goto` to the app's
 * readiness attribute, against Puppeteer's 30s default for a selector — and one
 * frame there is slow enough that 120 unbounded frame samples ran past the 180s
 * protocol timeout and killed the job with `Runtime.callFunctionOn timed out`.
 *
 * The frame sampler is BOUNDED BY WALL CLOCK as well as by count: on a software
 * rasteriser its number is not asserted anyway, so spending three minutes
 * collecting it was pure cost. `protocolTimeout` is raised because the work does
 * complete there, just slowly — unlike `networkidle0`, which no timeout reaches.
 */
const READY_TIMEOUT_MS = 60_000;
const PROTOCOL_TIMEOUT_MS = 300_000;
const FRAME_SAMPLES = 120;
const FRAME_SAMPLE_BUDGET_MS = 10_000;
const HARDWARE_FRAME_P95_MAX_MS = 35;

async function sampleFrames(page) {
  return await page.evaluate(
    (target, budgetMs) => new Promise((resolve) => {
      const samples = [];
      let previous;
      const started = performance.now();
      const frame = (now) => {
        if (previous !== undefined) samples.push(now - previous);
        previous = now;
        if (samples.length < target && performance.now() - started < budgetMs) {
          requestAnimationFrame(frame);
        } else {
          const sorted = [...samples].sort((left, right) => left - right);
          resolve({
            samples: samples.length,
            meanMs: samples.reduce((sum, value) => sum + value, 0) / Math.max(1, samples.length),
            p95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
          });
        }
      };
      requestAnimationFrame(frame);
    }),
    FRAME_SAMPLES,
    FRAME_SAMPLE_BUDGET_MS
  );
}

/**
 * Reach the entered app, passing the ARRIVAL GATE when one is shown.
 *
 * The gate is NOT per-page: `enter()` persists `atoma.viz.entered` in
 * localStorage, which is per ORIGIN, so it is shared by every page of this
 * browser. The first arm that clicks Continue admits every LATER arm
 * automatically, and those pages boot straight into the tablist with no gate
 * and no version span to read. This helper therefore treats the gate as
 * OPTIONAL and asserts on whichever state it actually finds — it used to wait
 * on `.gpu-a11y-bridge button`, a selector that matches the entered app's
 * tablist too, so an already-entered page slipped past the wait and then died
 * on the gate-only span with a bare "failed to find element".
 *
 * The version assertion still runs on every page that DOES show a gate, which
 * is the one that matters: the first arm of a fresh browser profile.
 */
async function passArrivalGate(page) {
  // Either the gate (its version span) or the entered app (its tablist).
  await page.waitForFunction(
    () =>
      document.querySelector('.gpu-a11y-bridge [data-release-version]') !== null ||
      document.querySelector('[role="tab"]') !== null,
    { timeout: READY_TIMEOUT_MS }
  );

  const gate = await page.$('.gpu-a11y-bridge [data-release-version]');
  if (!gate) {
    // Already admitted by an earlier arm's persisted entry. Nothing to click.
    await page.waitForSelector('[role="tab"]', { timeout: READY_TIMEOUT_MS });
    return;
  }

  const arrivalVersion = await page.$eval(
    '.gpu-a11y-bridge [data-release-version]',
    (element) => ({
      value: element.getAttribute('data-release-version'),
      label: element.textContent?.trim() ?? '',
    })
  );
  if (arrivalVersion.value !== releaseVersion || arrivalVersion.label !== `v${releaseVersion}`) {
    throw new Error(
      `arrival gate release version mismatch: expected v${releaseVersion}, got ${arrivalVersion.label}`
    );
  }
  await page.evaluate(() => {
    if (document.querySelector('[role="tab"]')) return;
    // Scoped to the GATE's own bridge: the entered app has buttons too, and a
    // document-wide lookup would be a coin toss between the two branches.
    const bridge = document
      .querySelector('.gpu-a11y-bridge [data-release-version]')
      ?.closest('.gpu-a11y-bridge');
    const control = bridge?.querySelector('button');
    if (!(control instanceof HTMLButtonElement)) {
      // A GATED instance renders provider anchors instead of Continue, so this
      // means the fixture failed to stub whoami, not that the app is broken.
      throw new Error(
        bridge?.querySelector('a')
          ? 'arrival gate is a login: whoami is not stubbed as authenticated'
          : 'arrival gate control missing'
      );
    }
    control.click();
  });
  await page.waitForSelector('[role="tab"]', { timeout: READY_TIMEOUT_MS });
}

/**
 * Open a view by its nav label, and let the 560ms view transition finish.
 *
 * The app now OPENS ON PROJECTS, so every arm that exercises the RUNS view —
 * the tuning panel, the filter rows, the live trace poll — has to navigate
 * there first. They used to simply arrive on it.
 *
 * The arrival is OBSERVED, not slept through. A fixed settle was sized against
 * a machine that paints in milliseconds; on the CI runner a frame is ~3s, so
 * 700ms after the click the view had not rendered once and the arms that read
 * hit targets right after it reported the app's contents as missing (`tuning
 * row never rendered`, on every run since 2026-08-23). The live region is the
 * same signal the main arm already waits on for its six-view sweep, and it
 * names the view the surface actually rendered. The settle after it is for the
 * 560ms view transition, which the live region does not cover.
 */
async function openView(page, label) {
  await page.evaluate((name) => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find(
      (candidate) => candidate.textContent === name
    );
    if (!tab) throw new Error(`nav tab missing: ${name}`);
    // This helper opens a destination; re-activating an already-selected row
    // is a different product action now — it toggles the camera overview.
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
  }, label);
  await page.waitForFunction(
    (expected) => document.querySelector('[data-viz-live]')?.textContent?.includes(expected),
    { timeout: READY_TIMEOUT_MS },
    label
  );
  await page.waitForFunction(
    () => document.querySelector('.gpu-scene-camera')?.getAttribute('data-scene-camera-motion') === 'settled',
    { timeout: READY_TIMEOUT_MS }
  );
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
}

async function waitForSceneCamera(page, mode) {
  await page.waitForFunction(
    (expected) => {
      const plane = document.querySelector('.gpu-scene-camera');
      return plane?.getAttribute('data-scene-camera-mode') === expected &&
        plane.getAttribute('data-scene-camera-motion') === 'settled';
    },
    { timeout: READY_TIMEOUT_MS },
    mode
  );
}

/** Compare the rAF-published projection with the matrix actually painted. */
async function sampleMovingCameraAlignment(page) {
  return await page.evaluate(async () => {
    const plane = document.querySelector('.gpu-scene-camera');
    const handle = globalThis.__ATOMA_GPU__;
    const target = handle?.hitTargets().find((entry) => entry.id === 'nav.runs');
    if (!(plane instanceof HTMLElement) || !handle?.projectRendererPoint || !target) {
      throw new Error('camera alignment diagnostics did not arm');
    }
    const rendererWidth = handle.app.screen.width;
    const rendererHeight = handle.app.screen.height;
    const rendererPoint = {
      x: target.x + target.width / 2,
      y: target.y + target.height / 2,
    };
    for (let frame = 0; frame < 90; frame += 1) {
      const progress = Number(plane.dataset.sceneCameraProgress ?? '1');
      if (plane.dataset.sceneCameraMotion === 'moving' && progress > 0 && progress < 1) {
        const projected = handle.projectRendererPoint(rendererPoint.x, rendererPoint.y);
        const matrix = new DOMMatrixReadOnly(getComputedStyle(plane).transform);
        const painted = matrix.transformPoint(new DOMPoint(
          rendererPoint.x * plane.clientWidth / rendererWidth,
          rendererPoint.y * plane.clientHeight / rendererHeight
        ));
        const paintedX = painted.x / painted.w;
        const paintedY = painted.y / painted.w;
        const native = handle.cameraRenderTransform();
        const nativeX = (native.a * rendererPoint.x + native.c * rendererPoint.y + native.tx)
          * plane.clientWidth / rendererWidth;
        const nativeY = (native.b * rendererPoint.x + native.d * rendererPoint.y + native.ty)
          * plane.clientHeight / rendererHeight;
        return {
          sampled: true,
          progress,
          error: Math.max(
            Math.hypot(projected.x - paintedX, projected.y - paintedY),
            Math.hypot(projected.x - nativeX, projected.y - nativeY)
          ),
        };
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    // A software rasteriser can spend longer than the full travelling shot on
    // one frame. Endpoint clicks below still prove both published poses; unit
    // tests cover every mathematical intermediate on such a runner.
    return { sampled: false, progress: 1, error: 0 };
  });
}

/**
 * Arm BEFORE a camera click and observe the retained Pixi frame against the
 * exact inverse of every painted CSS pose. This includes the stable samples
 * on either side, so a jump at motion start or settle cannot hide between two
 * `moving` samples.
 */
function beginMovingViewFrameRecorder(page) {
  const recording = page.evaluate(async () => {
    const plane = document.querySelector('.gpu-scene-camera');
    const handle = globalThis.__ATOMA_GPU__;
    if (!(plane instanceof HTMLElement) || !handle?.projectRendererPoint) {
      throw new Error('camera frame diagnostics did not arm');
    }
    const host = document.querySelector('.gpu-ui-host');
    const rendererHeight = handle.app.screen.height;
    const samples = [];
    let minimum = Number.POSITIVE_INFINITY;
    let maximum = Number.NEGATIVE_INFINITY;
    const startRenderCount = Number(host?.getAttribute('data-gpu-render-count') ?? '0');
    const read = () => {
      let primary = null;
      const walk = (node) => {
        if (node.label === 'view-frame-primary') primary = node;
        for (const child of node.children ?? []) walk(child);
      };
      walk(handle.app.stage);
      if (!primary) throw new Error('primary view frame missing during camera travel');
      const bounds = primary.getBounds();
      const sourceBottom = (bounds.y + bounds.height) *
        plane.clientHeight / Math.max(1, rendererHeight);
      const matrix = new DOMMatrixReadOnly(getComputedStyle(plane).transform);
      const inverse = matrix.inverse();
      const foot = (x) => {
        const point = inverse.transformPoint(new DOMPoint(x, window.innerHeight));
        return point.y / point.w;
      };
      const visibleFoot = Math.min(foot(0), foot(window.innerWidth));
      const bottom = handle.projectRendererPoint(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height
      ).y;
      minimum = Math.min(minimum, bottom);
      maximum = Math.max(maximum, bottom);
      samples.push({
        motion: plane.dataset.sceneCameraMotion ?? null,
        progress: Number(plane.dataset.sceneCameraProgress ?? '1'),
        sourceBottom,
        visibleFoot,
        bottom,
        at: performance.now(),
      });
    };
    read();
    globalThis.__ATOMA_CAMERA_FRAME_RECORDER_ARMED__ = true;
    let moving = false;
    for (let frame = 0; frame < 180; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      read();
      if (plane.dataset.sceneCameraMotion === 'moving') moving = true;
      if (moving && plane.dataset.sceneCameraMotion === 'settled') {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        read();
        break;
      }
    }
    delete globalThis.__ATOMA_CAMERA_FRAME_RECORDER_ARMED__;
    const inset = samples[0].visibleFoot - samples[0].sourceBottom;
    const errors = samples.map((sample) =>
      Math.abs(sample.sourceBottom - (sample.visibleFoot - inset))
    );
    const endRenderCount = Number(host?.getAttribute('data-gpu-render-count') ?? '0');
    return {
      samples,
      movingSamples: samples.filter((sample) => sample.motion === 'moving').length,
      minimum,
      maximum,
      maxTrackingError: Math.max(...errors),
      renderDelta: endRenderCount - startRenderCount,
      viewportHeight: window.innerHeight,
    };
  });
  const armed = page.waitForFunction(
    () => globalThis.__ATOMA_CAMERA_FRAME_RECORDER_ARMED__ === true,
    { timeout: READY_TIMEOUT_MS }
  );
  return { armed, recording };
}

function assertMovingViewFrame(stats, direction, softwareRastered) {
  if (stats.movingSamples === 0 && softwareRastered) return;
  if (stats.movingSamples < 2) {
    throw new Error(`camera frame travel did not arm: ${JSON.stringify(stats)}`);
  }
  const tolerance = 0.75;
  for (let index = 1; index < stats.samples.length; index += 1) {
    const previous = stats.samples[index - 1].sourceBottom;
    const current = stats.samples[index].sourceBottom;
    if (
      (direction === 'zoom' && current > previous + tolerance) ||
      (direction === 'dezoom' && current < previous - tolerance)
    ) {
      throw new Error(
        `camera frame height reversed during ${direction}: ${JSON.stringify(stats)}`
      );
    }
  }
  if (
    stats.maxTrackingError > 1 ||
    stats.minimum < stats.viewportHeight - 16 ||
    stats.maximum > stats.viewportHeight - 0.5 ||
    stats.renderDelta < 1 ||
    stats.renderDelta > 2
  ) {
    throw new Error(
      `camera frame did not resize continuously during ${direction}: ${JSON.stringify(stats)}`
    );
  }
}

/**
 * Read one canvas hit target, waiting for it to exist. Same reason as
 * `openView`: a target the renderer has not drawn yet is indistinguishable
 * from one it will never draw, and only the clock tells them apart.
 */
async function waitForHitTarget(page, id, describe) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    const found = await page.evaluate(
      (targetId) =>
        globalThis.__ATOMA_GPU__?.hitTargets().some((entry) => entry.id === targetId) ?? false,
      id
    );
    if (found) return;
    if (Date.now() > deadline) throw new Error(describe);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
  }
}

/**
 * Read the real Pixi scene, not a source-code proxy. Every visible RUNS event
 * must own one chrome face and appear in the ONE shared diffuse + normal mesh,
 * with no local filter that would split it into a render-to-texture pass.
 */
async function readTimelineCardMaterials(page) {
  return await page.evaluate(() => {
    const handle = globalThis.__ATOMA_GPU__;
    if (!handle?.app?.stage || !handle.hitTargets) {
      throw new Error('timeline card material diagnostics did not arm');
    }
    const eventIds = [...new Set(handle.hitTargets()
      .map((entry) => entry.id)
      .filter((id) => id.startsWith('event.'))
      .map((id) => id.slice('event.'.length)))].sort();
    const cardIds = [];
    const faceIds = [];
    const underlayIds = [];
    const legacyGrainIds = [];
    const filtered = [];
    const batches = [];
    const visit = (node) => {
      const label = String(node.label ?? '');
      if (label.startsWith('timeline-card') && (node.filters?.length ?? 0) > 0) {
        filtered.push(label);
      }
      if (label.startsWith('timeline-card:')) {
        cardIds.push(label.slice('timeline-card:'.length));
      }
      if (label.startsWith('timeline-card-face:')) {
        faceIds.push(label.slice('timeline-card-face:'.length));
      }
      if (label.startsWith('timeline-card-underlay:')) {
        underlayIds.push(label.slice('timeline-card-underlay:'.length));
      }
      if (label.startsWith('timeline-card-grain:')) {
        legacyGrainIds.push(label.slice('timeline-card-grain:'.length));
      }
      if (label === 'timeline-card-material-batch') {
        const shader = node.shader;
        const resources = shader?.resources ?? {};
        const diffuse = resources.uSandDiffuse;
        const normal = resources.uSandNormal;
        const geometry = node.geometry;
        const cardCount = Number(node.timelineCardCount ?? -1);
        const colorAttribute = geometry?.attributes?.aBaseColor;
        const colorData = colorAttribute?.buffer?.data;
        const colorStride = Number(colorAttribute?.stride ?? 16) / 4;
        const colorOffset = Number(colorAttribute?.offset ?? 0) / 4;
        const baseColors = [];
        for (let face = 0; face < cardCount; face += 1) {
          const offset = face * 9 * colorStride + colorOffset;
          baseColors.push([
            Number(colorData?.[offset] ?? -1),
            Number(colorData?.[offset + 1] ?? -1),
            Number(colorData?.[offset + 2] ?? -1),
          ]);
        }
        batches.push({
          cardIds: [...(node.timelineCardIds ?? [])].sort(),
          cardCount,
          shaderUid: Number(shader?.uid ?? -1),
          compatibleRenderers: Number(shader?.compatibleRenderers ?? -1),
          diffuseLabel: String(diffuse?.label ?? ''),
          normalLabel: String(normal?.label ?? ''),
          diffuseUid: Number(diffuse?.uid ?? -1),
          normalUid: Number(normal?.uid ?? -1),
          diffuseAlive: diffuse?.destroyed === false,
          normalAlive: normal?.destroyed === false,
          diffuseWidth: Number(diffuse?.width ?? 0),
          diffuseHeight: Number(diffuse?.height ?? 0),
          normalWidth: Number(normal?.width ?? 0),
          normalHeight: Number(normal?.height ?? 0),
          diffuseRepeat: diffuse?.style?.addressMode === 'repeat',
          normalRepeat: normal?.style?.addressMode === 'repeat',
          diffuseSamplerBound: resources.uSandDiffuseSampler === diffuse?.style,
          normalSamplerBound: resources.uSandNormalSampler === normal?.style,
          geometrySize: Number(geometry?.getSize?.() ?? 0),
          geometryAttributes: Object.keys(geometry?.attributes ?? {}).sort(),
          baseColors,
        });
      }
      for (const child of node.children ?? []) visit(child);
    };
    visit(handle.app.stage);
    return {
      eventIds,
      cardIds: cardIds.sort(),
      faceIds: faceIds.sort(),
      underlayIds: underlayIds.sort(),
      legacyGrainIds: legacyGrainIds.sort(),
      filtered: filtered.sort(),
      batches,
    };
  });
}

function timelineCardsUseSharedMaterial(state) {
  const eventKey = state.cardIds.join('\0');
  const batch = state.batches[0];
  return state.eventIds.length > 0 &&
    state.eventIds.every((id) => state.cardIds.includes(id)) &&
    state.cardIds.length <= state.eventIds.length * 3 + 4 &&
    state.faceIds.join('\0') === eventKey &&
    state.underlayIds.join('\0') === eventKey &&
    state.legacyGrainIds.length === 0 &&
    state.filtered.length === 0 &&
    state.batches.length === 1 &&
    batch.cardIds.join('\0') === eventKey &&
    batch.cardCount === state.cardIds.length &&
    batch.shaderUid > 0 &&
    batch.compatibleRenderers === 3 &&
    batch.diffuseLabel === 'timeline-sand-diffuse' &&
    batch.normalLabel === 'timeline-sand-normal' &&
    batch.diffuseUid > 0 &&
    batch.normalUid > 0 &&
    batch.diffuseUid !== batch.normalUid &&
    batch.diffuseAlive &&
    batch.normalAlive &&
    batch.diffuseWidth > 1 &&
    batch.diffuseHeight > 1 &&
    batch.normalWidth > 1 &&
    batch.normalHeight > 1 &&
    batch.diffuseRepeat &&
    batch.normalRepeat &&
    batch.diffuseSamplerBound &&
    batch.normalSamplerBound &&
    batch.geometrySize >= state.cardIds.length * 9 &&
    batch.geometryAttributes.join(',') === 'aBaseColor,aMaterialPx,aPosition' &&
    batch.baseColors.length === state.cardIds.length &&
    batch.baseColors.every((color) =>
      color.every((channel) => channel >= 0 && channel < 0.55) &&
      color.some((channel) => channel > 0));
}

/**
 * The custom cursor is ENVIRONMENT-GATED by design: `AtomaCursor` enables it
 * only while `(any-hover: hover) and (any-pointer: fine)` matches with motion
 * allowed and forced colours off. A headless runner with no pointing device to
 * report does not match it, so on CI the page was RIGHT to keep the cursor
 * hidden and this smoke waited 30s for something that was never coming.
 *
 * The gate reads the same media queries the component reads, never the
 * component's own `data-enabled` — a cursor that breaks on a machine that does
 * have a fine pointer must still fail here. Neither Puppeteer's
 * `emulateMediaFeatures` (rejects `any-pointer`) nor raw
 * `Emulation.setEmulatedMedia` nor `--blink-settings=availablePointerTypes`
 * moves these queries; all three were measured doing nothing.
 */
async function readCursorEnvironment(page) {
  const media = await page.evaluate(() => ({
    finePointer: matchMedia('(any-hover: hover) and (any-pointer: fine)').matches,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    forcedColors: matchMedia('(forced-colors: active)').matches,
  }));
  return {
    ...media,
    expected: media.finePointer && !media.reducedMotion && !media.forcedColors,
  };
}

/**
 * The cast-shadow arm hunts a ~40px class of defect: shadows anchored while a
 * layer sits lifted, never re-aimed as the layer eases down. Mid-flight is the
 * sharp sample and is asserted everywhere, at 0.5px.
 *
 * The RESTING sample is only observable where a frame lands near the end of the
 * hover-out ease, because the residual IS the staleness of the last paint:
 * measured 0.000px at 16.7ms frames, 0.871px at 344ms, and 11.87px on the CI
 * runner at 3433ms. It never converges, and that is the arm's own subject —
 * nothing re-anchors at rest, so forcing a render before the sample would mask
 * exactly the defect it looks for. Where frames are further apart than the ease
 * is long, the arm says so instead of pretending to measure it.
 */
const ANCHOR_DRIFT_MAX = 0.5;
const RESTING_FRAME_CEILING_MS = 50;

/**
 * The scroll rebuild budget catches a COLLAPSE — a rebuild that lost label
 * retention and went back through the canvas text path — not a drift. 12ms is
 * calibrated against 2.2-3.3ms measured on hardware here, with one frame at
 * 16.7ms.
 *
 * It is a CPU measurement, and a software rasteriser is competing for the same
 * thread: the same build measured 1.6ms P95 idle and 8.1ms P95 under load on this
 * machine, so a shared runner several times slower has no headroom under 12ms.
 * 40ms keeps a collapse bound there — losing label reuse costs an order of
 * magnitude, not a factor of three — while the reuse RATIO below stays the sharp
 * detector, and it needs no clock at all.
 */
const SCROLL_REBUILD_P95_MAX = 12;
const SOFTWARE_SCROLL_REBUILD_P95_MAX = 40;

/**
 * The main arm serves its OWN synthetic trace from a temp dir. It used to read
 * the repository's ambient `runs/`, which made the scroll scenario depend on
 * whatever traces happened to be on the machine: a fresh checkout has none, the
 * RUNS list then has nothing to scroll, every wheel tick is a no-op, and
 * `missed: 24` reports the fixture's absence as a renderer regression.
 *
 * THE ROW COUNT IS LOAD-BEARING. The scroll arm dispatches 16 ticks of 140px
 * before reversing, and `views/runs.ts` sets
 * `scrollMax = rows * rowHeight + 38 - listHeight` with `rowHeight` 46 and the
 * list pane never taller than the 800px viewport — so the list needs ~62 rows
 * before the sixteenth tick still moves it. The arm then reverses all sixteen
 * ticks to compare resources at the exact same scroll offset. 80 keeps margin
 * without inflating the per-rebuild layout that the same arm is timing.
 */
const FIXTURE_EVENT_ROWS = 80;

async function writeRunFixture(dir) {
  // Fixed clock. Timestamps that follow the wall clock would sit inside
  // `isRunLive`'s 12-minute window and start the trace poll that the live arm
  // at the bottom of this file owns and measures.
  const t0 = Date.parse('2026-01-02T03:04:05.000Z');
  // The anchor scenario needs a second row: short inline role strips leave the
  // timeline at the same height and correctly have no collapse animation.
  const roles = ['plan', 'execute', 'prefilter', 'validate-plan', 'validate-result',
    'verdict-repair', 'fallback-plan', 'fallback-execute', 'draft-checklist', 'jev-audit', 'skill'];
  const tools = ['read_file', 'write_file', 'shell', 'validate_html'];
  const events = [];
  const diffContext = Array.from({ length: 80 }, (_, i) => `export const retainedLine${i} = "complete recorded context";`).join('\n');
  for (let i = 0; i < FIXTURE_EVENT_ROWS; i++) {
    const ts = t0 + i * 1_500;
    const latestEdit = i === 77;
    events.push(i % 3 === 2
      ? {
        id: `fx-tool-${i}`,
        ts,
        kind: 'tool',
        name: latestEdit ? 'edit_file' : tools[i % tools.length],
        actor: { name: 'Water', tier: 1 },
        durationMs: 40 + (i % 7) * 5,
        args: latestEdit
          ? { path: 'src/activity.ts', old_string: `export const version = 65;\n${diffContext}\nexport const ready = false;`, new_string: `export const version = 77;\n${diffContext}\nexport const ready = true;` }
          : tools[i % tools.length] === 'write_file'
          ? { path: 'src/activity.ts', content: `export const version = ${i};` }
          : { path: `src/fixture-${i}.ts` },
        result: tools[i % tools.length] === 'write_file' ? { ok: true } : `read src/fixture-${i}.ts`,
      }
      : {
        id: `fx-llm-${i}`,
        ts,
        kind: 'llm',
        role: roles[i % roles.length],
        model: i % 2 === 0 ? 'claude-sonnet-5' : 'claude-haiku-4-5-20251001',
        actor: { name: i % 2 === 0 ? 'Tracheid' : 'Water', tier: i % 2 === 0 ? 2 : 1 },
        stopReason: 'end_turn',
        durationMs: 300 + (i % 11) * 20,
        costUsd: 0.0004,
        usage: { inputTokens: 900 + i, outputTokens: 120 + i },
        subject: `fixture step ${i}`,
      });
  }
  const startedAt = new Date(t0 - 1_000).toISOString();
  const endedAt = new Date(t0 + FIXTURE_EVENT_ROWS * 1_500).toISOString();
  const durationMs = FIXTURE_EVENT_ROWS * 1_500 + 1_000;
  const id = 'smoke-fixture-run';
  const label = 'smoke: scroll fixture';
  await writeFile(join(dir, `${id}.json`), JSON.stringify({
    id,
    label,
    task: { description: 'GPU smoke fixture — a trace long enough to scroll. ' + 'Read the complete request before working. '.repeat(180) + 'END OF REQUEST.' },
    startedAt,
    endedAt,
    durationMs,
    events,
    result: {
      summary: 'fixture complete',
      output: 'fixture',
      producedBy: { tier: 3, name: 'Meristem' },
    },
    totals: { calls: events.length, costUsd: 0.032 },
  }));
  await writeFile(join(dir, 'index.json'), JSON.stringify([{
    id,
    label,
    startedAt,
    endedAt,
    durationMs,
    hasError: false,
    costUsd: 0.032,
    calls: events.length,
  }]));
}

const fixtureDir = await mkdtemp(join(tmpdir(), 'viz-gpu-smoke-'));
await writeRunFixture(fixtureDir);
const port = await freePort();
const server = spawn(
  process.execPath,
  [
    'dist/viz/server.js',
    '--host', '127.0.0.1',
    '--port', String(port),
    '--dir', fixtureDir,
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] }
);

try {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/runs`);
      if (response.ok) break;
    } catch {
      // Compiled server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const browser = await puppeteer.launch({
    headless: true,
    // Do not let Chrome conceal a scrollbar that the product forgot to remove.
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
    protocolTimeout: PROTOCOL_TIMEOUT_MS,
  });
  try {
    await verifyNativeScrollShadows(browser);
    const page = await newWebGpuPage(browser);
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
    const diagnostics = [];
    page.on('console', (message) => {
      if (
        (message.type() === 'error' || message.type() === 'warn') &&
        !isEnvironmentNoise(message.text())
      ) {
        diagnostics.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => diagnostics.push(`pageerror: ${error.message}`));
    page.on('error', (error) => diagnostics.push(`page-crash: ${error.message}`));
    page.on('requestfailed', (request) => {
      diagnostics.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 400) {
        diagnostics.push(`http ${response.status()}: ${response.url()}`);
      }
    });
    // `load`, never `networkidle0`. The client polls /api/runs for as long as
    // it is open, and on a SOFTWARE renderer — CI has no GPU, so
    // `--enable-unsafe-swiftshader` serves every frame on the CPU — Blink never
    // emits the `networkIdle` lifecycle signal Puppeteer waits for. Measured
    // under those flags: the page's own `load` fires at ~75ms and page-visible
    // in-flight requests sit at zero for ~2.8s at a stretch, yet networkidle0
    // does not resolve in 120 SECONDS. A bigger timeout cannot reach it, so
    // every arm here gates on `load` plus the app's own readiness attribute.
    await page.goto(`http://127.0.0.1:${port}/?atomaDiag=1`, { waitUntil: 'load' });
    await page.waitForSelector('.gpu-ui-host[data-gpu-backend]', { timeout: READY_TIMEOUT_MS });
    await page.bringToFront();
    await page.waitForFunction(() => globalThis.__ATOMA_GPU__?.app.ticker.started);
    await page.evaluate(() => {
      const { app } = globalThis.__ATOMA_GPU__;
      globalThis.__ATOMA_ACTIVITY_PROBE__ = { ticks: 0, draws: 0 };
      app.ticker.add(() => { globalThis.__ATOMA_ACTIVITY_PROBE__.ticks++; });
      const render = app.renderer.render.bind(app.renderer);
      app.renderer.render = (...args) => {
        globalThis.__ATOMA_ACTIVITY_PROBE__.draws++;
        return render(...args);
      };
    });
    await page.waitForFunction(() => globalThis.__ATOMA_ACTIVITY_PROBE__.draws > 2);
    const backgroundCover = await browser.newPage();
    try {
      await backgroundCover.bringToFront();
      await page.waitForFunction(
        () => !document.hasFocus() && !globalThis.__ATOMA_GPU__.app.ticker.started,
        { polling: 50 }
      );
      const before = await page.evaluate(() => ({ ...globalThis.__ATOMA_ACTIVITY_PROBE__ }));
      await new Promise((resolve) => setTimeout(resolve, 500));
      const after = await page.evaluate(() => ({ ...globalThis.__ATOMA_ACTIVITY_PROBE__ }));
      if (before.ticks !== after.ticks || before.draws !== after.draws) {
        throw new Error(`inactive GPU work continued: ${JSON.stringify({ before, after })}`);
      }
      await page.bringToFront();
      await page.waitForFunction(
        (draws) => globalThis.__ATOMA_GPU__.app.ticker.started &&
          globalThis.__ATOMA_ACTIVITY_PROBE__.draws > draws,
        {}, after.draws
      );
      console.log('viz GPU background suspension: zero ticks/draws; foreground resumed');
    } finally {
      await backgroundCover.close();
      await page.bringToFront();
    }
    const rasteriser = await readRasteriser(page);
    const softwareRastered = SOFTWARE_RASTERISERS.test(rasteriser);
    await assertLiveMarkBead(page);
    // The gate GATES: nothing navigable exists behind it until it is passed.
    if (await page.$('[role="tab"]')) {
      throw new Error('arrival gate did not hold: nav tabs rendered before Continue');
    }
    let welcomeCrystalFrameStats = null;
    let welcomeRecoveryFrameStats = null;
    if (softwareRastered) {
      console.log(
        `viz GPU welcome crystal performance NOT CHECKED: software rasteriser (${rasteriser})`
      );
    } else {
      // THE CAUSTIC HOT PATH. The ordinary frame sample below runs only after
      // Continue, where the hero crystal is gone. Drive its real centre and
      // arm on the published production cast before measuring, or a missed
      // pointer would flatter the shader through its intensity early-out.
      await page.mouse.move(640, 400);
      await page.waitForFunction(
        () => Math.max(
          0,
          ...(globalThis.__ATOMA_MARK_CAUSTIC__?.optics ?? [])
            .map((optical) => optical.intensity)
        ) > 0.001,
        { polling: 'raf', timeout: READY_TIMEOUT_MS }
      );
      welcomeCrystalFrameStats = await sampleFrames(page);
      await page.mouse.move(1200, 750);
      await page.waitForFunction(
        () => Math.max(
          0,
          ...(globalThis.__ATOMA_MARK_CAUSTIC__?.optics ?? [])
            .map((optical) => optical.intensity)
        ) < 0.001,
        { polling: 'raf', timeout: READY_TIMEOUT_MS }
      );
      welcomeRecoveryFrameStats = await sampleFrames(page);
      console.log(
        `viz GPU welcome crystal probe: ${welcomeCrystalFrameStats.meanMs.toFixed(2)}ms mean/` +
          `${welcomeCrystalFrameStats.p95Ms.toFixed(2)}ms P95; recovered to ` +
          `${welcomeRecoveryFrameStats.p95Ms.toFixed(2)}ms P95`
      );
    }
    await passArrivalGate(page);
    const arrivalView = await page.evaluate(() =>
      [...document.querySelectorAll('[role="tab"]')]
        .find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent ?? null
    );
    if (arrivalView !== 'Projects') {
      throw new Error(`GPU arrival view must be Projects, got ${String(arrivalView)}`);
    }
    await page.waitForFunction(
      () => !document.querySelector('.gpu-entry-veil')?.hasAttribute('data-phase'),
      { timeout: READY_TIMEOUT_MS }
    );
    const arrivalCamera = await page.evaluate(() => {
      const plane = document.querySelector('.gpu-scene-camera');
      const matrix = plane instanceof HTMLElement
        ? new DOMMatrixReadOnly(getComputedStyle(plane).transform)
        : null;
      const identity = matrix
        ? [
            matrix.m11 - 1, matrix.m12, matrix.m13, matrix.m14,
            matrix.m21, matrix.m22 - 1, matrix.m23, matrix.m24,
            matrix.m31, matrix.m32, matrix.m33 - 1, matrix.m34,
            matrix.m41, matrix.m42, matrix.m43, matrix.m44 - 1,
          ]
        : [Number.POSITIVE_INFINITY];
      let headerBands = 0;
      const walk = (node) => {
        if (node.label === 'header-band') headerBands += 1;
        for (const child of node.children ?? []) walk(child);
      };
      walk(globalThis.__ATOMA_GPU__.app.stage);
      return {
        mode: plane?.getAttribute('data-scene-camera-mode') ?? null,
        motion: plane?.getAttribute('data-scene-camera-motion') ?? null,
        transform: plane instanceof HTMLElement ? plane.style.transform : '',
        identityError: Math.max(...identity.map((value) => Math.abs(value))),
        headerBands,
      };
    });
    if (arrivalCamera.mode !== 'overview' || arrivalCamera.motion !== 'settled') {
      throw new Error(`arrival camera must frame the whole scene: ${JSON.stringify(arrivalCamera)}`);
    }
    if (arrivalCamera.identityError > 1e-9) {
      throw new Error(
        `arrival camera must not deform the authored scene: ${JSON.stringify(arrivalCamera)}`
      );
    }
    await assertPointerLitMark(page, softwareRastered ? null : sampleFrames);
    // Inspect real, rendered Text instances: the mocked suite cannot prove
    // that small glyphs avoid a 1x texture or fractional pixel placement.
    const textRaster = await page.evaluate(() => {
      let count = 0;
      const invalid = [];
      const walk = (node) => {
        if (node.renderPipeId === 'text' && node.text?.trim()) {
          count += 1;
          if (node.resolution < 2 || !node.roundPixels) invalid.push(node.text);
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(globalThis.__ATOMA_GPU__.app.stage);
      return { count, invalid };
    });
    if (textRaster.count === 0 || textRaster.invalid.length > 0) {
      throw new Error(`GPU text raster quality regressed: ${JSON.stringify(textRaster)}`);
    }
    if (arrivalCamera.headerBands !== 1) {
      throw new Error(`overview header band missing: ${JSON.stringify(arrivalCamera)}`);
    }

    // Camera navigation through the REAL Pixi rail. First activation advances
    // from the establishing overview to the content column; re-activation of
    // that same destination returns. Both clicks are projected through the
    // live pose, so this also proves endpoint inverse hit-testing.
    await waitForHitTarget(page, 'nav.projects', 'Projects camera target never rendered');
    const projectNavPoint = async () => await page.evaluate(() => {
      const handle = globalThis.__ATOMA_GPU__;
      const target = handle?.hitTargets().find((entry) => entry.id === 'nav.projects');
      if (!target || !handle.projectRendererPoint) return null;
      const point = handle.projectRendererPoint(
        target.x + target.width / 2,
        target.y + target.height / 2
      );
      return point.x >= 1 && point.x <= window.innerWidth - 1 &&
        point.y >= 1 && point.y <= window.innerHeight - 1
        ? point
        : null;
    });
    const assertNavHoverUnclipped = async (camera, ids = ['nav.projects', 'nav.runs']) => {
      for (const id of ids) {
        const point = await page.evaluate((id) => {
          const handle = globalThis.__ATOMA_GPU__;
          const target = handle.hitTargets().find(entry => entry.id === id);
          if (!target) throw new Error(`Missing hover target ${id}`);
          return handle.projectRendererPoint(target.x + target.width / 2, target.y + target.height / 2);
        }, id);
        await page.mouse.move(point.x, point.y);
        // Require the actual native hover animation, not a resting tile whose
        // bounds hide the defect. The recording renderer cannot prove this.
        await page.waitForFunction((id) => {
          const tile = globalThis.__ATOMA_GPU__.app.stage.getChildByLabel(`nav-button:${id}`, true);
          return tile?.scale.x > 1.04;
        }, { timeout: READY_TIMEOUT_MS }, id);
        const bounds = await page.evaluate((id) => {
          const stage = globalThis.__ATOMA_GPU__.app.stage;
          const tile = stage.getChildByLabel(`nav-button:${id}`, true);
          const glow = tile.getChildByLabel('nav-button-glow').getBounds();
          const pane = stage.getChildByLabel('sidebar-scroll-content', true);
          // A stencil mask is non-renderable: global bounds intentionally
          // omit it. Project its real local geometry through the same scene.
          const mask = pane.parent.mask;
          const clip = mask.getLocalBounds();
          const left = mask.toGlobal({ x: clip.left, y: clip.top });
          const right = mask.toGlobal({ x: clip.right, y: clip.top });
          return { glowLeft: glow.left, glowRight: glow.right, clipLeft: left.x, clipRight: right.x };
        }, id);
        assert.ok(bounds.glowLeft >= bounds.clipLeft && bounds.glowRight <= bounds.clipRight,
          `${camera} hovered ${id} glow is clipped: ${JSON.stringify(bounds)}`);
        await page.screenshot({ path: join(tmpdir(), `atoma-rail-hover-${camera}-${id}.png`) });
      }
      await page.mouse.move(640, 400);
    };
    await assertNavHoverUnclipped('overview');
    const overviewNavPoint = await projectNavPoint();
    if (!overviewNavPoint) throw new Error('overview camera could not project Projects menu');
    const focusFrameRecorder = beginMovingViewFrameRecorder(page);
    await focusFrameRecorder.armed;
    await page.mouse.click(overviewNavPoint.x, overviewNavPoint.y);
    const movingCamera = await sampleMovingCameraAlignment(page);
    const focusFrameTravel = await focusFrameRecorder.recording;
    assertMovingViewFrame(focusFrameTravel, 'zoom', softwareRastered);
    await waitForSceneCamera(page, 'focus');
    await assertNavHoverUnclipped('focus');
    const focusCamera = await page.evaluate(() => {
      const plane = document.querySelector('.gpu-scene-camera');
      if (!(plane instanceof HTMLElement)) return null;
      const matrix = new DOMMatrixReadOnly(getComputedStyle(plane).transform);
      const sourceTop = Number(plane.dataset.sceneCameraSourceTop ?? '0');
      const project = (x, y) => {
        const point = matrix.transformPoint(new DOMPoint(x, y));
        return { x: point.x / point.w, y: point.y / point.w };
      };
      return {
        transform: plane.style.transform,
        sourceTop,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        topLeft: project(0, sourceTop),
        topMiddle: project(plane.clientWidth / 2, sourceTop),
        topRight: project(plane.clientWidth, sourceTop),
        middleRight: project(plane.clientWidth, plane.clientHeight / 2),
        bottomRight: project(plane.clientWidth, plane.clientHeight),
      };
    });
    if (!focusCamera || focusCamera.transform === arrivalCamera.transform) {
      throw new Error('camera focus did not change the scene projection');
    }
    const nativeCanvas = await page.evaluate(() => {
      const { app } = globalThis.__ATOMA_GPU__;
      const bounds = app.canvas.getBoundingClientRect();
      const plane = document.querySelector('.gpu-scene-camera');
      const camera = new DOMMatrixReadOnly(getComputedStyle(plane).transform);
      return {
        edgeError: Math.max(Math.abs(bounds.left), Math.abs(bounds.top),
          Math.abs(bounds.right - window.innerWidth), Math.abs(bounds.bottom - window.innerHeight)),
        width: app.canvas.width, height: app.canvas.height,
        expectedWidth: Math.round(app.screen.width * app.renderer.resolution),
        expectedHeight: Math.round(app.screen.height * app.renderer.resolution),
        perspective: Math.abs(camera.m14) + Math.abs(camera.m24),
      };
    });
    if (nativeCanvas.edgeError > 0.01 || nativeCanvas.perspective > 1e-9 ||
      nativeCanvas.width !== nativeCanvas.expectedWidth ||
      nativeCanvas.height !== nativeCanvas.expectedHeight) {
      throw new Error(`camera must preserve native canvas pixels: ${JSON.stringify(nativeCanvas)}`);
    }
    const topEdgeError = Math.max(
      Math.abs(focusCamera.topLeft.y),
      Math.abs(focusCamera.topMiddle.y),
      Math.abs(focusCamera.topRight.y)
    );
    const rightCornerError = Math.abs(
      focusCamera.viewport.width - focusCamera.topRight.x
    );
    if (
      topEdgeError > 0.75 ||
      rightCornerError > 0.75 ||
      focusCamera.middleRight.x < focusCamera.viewport.width - 0.75 ||
      focusCamera.bottomRight.x < focusCamera.viewport.width - 0.75
    ) {
      throw new Error(
        `focused camera exposed the page background: ${JSON.stringify(focusCamera)}`
      );
    }
    if (movingCamera.sampled && movingCamera.error > 0.75) {
      throw new Error(
        `camera projection drifted ${movingCamera.error.toFixed(3)}px at ` +
        `${(movingCamera.progress * 100).toFixed(1)}% travel`
      );
    }
    await page.waitForFunction(
      () => {
        const targets = globalThis.__ATOMA_GPU__?.hitTargets()
          .filter((entry) => entry.id.startsWith('nav.')) ?? [];
        return targets.length > 0 && targets.every((entry) => entry.width <= 44.01);
      },
      { timeout: READY_TIMEOUT_MS }
    );
    await assertPointerLitMark(page, softwareRastered ? null : sampleFrames);
    const compactRail = await page.evaluate(() => {
      const handle = globalThis.__ATOMA_GPU__;
      const targets = handle.hitTargets().filter((entry) => entry.id.startsWith('nav.'));
      return targets.map((entry) => {
        const centre = handle.projectRendererPoint(
          entry.x + entry.width / 2,
          entry.y + entry.height / 2
        );
        return {
          id: entry.id,
          width: entry.width,
          centre,
          visible: centre.x >= 1 && centre.x <= window.innerWidth - 1 &&
            centre.y >= 1 && centre.y <= window.innerHeight - 1,
        };
      });
    });
    const hiddenCompactTarget = compactRail.find(({ visible }) => !visible);
    if (hiddenCompactTarget) {
      throw new Error(`focused icon rail left a destination off-screen: ${JSON.stringify(hiddenCompactTarget)}`);
    }
    const focusRailChrome = await page.evaluate(() => {
      const handle = globalThis.__ATOMA_GPU__;
      const targets = handle.hitTargets();
      const nav = targets.filter((entry) => entry.id.startsWith('nav.'));
      const control = (id) => {
        const entry = targets.find((candidate) => candidate.id === id);
        if (!entry) return null;
        const centre = handle.projectRendererPoint(
          entry.x + entry.width / 2,
          entry.y + entry.height / 2
        );
        return {
          id,
          source: entry,
          centre,
          visible: centre.x >= 0 && centre.x <= window.innerWidth &&
            centre.y >= 0 && centre.y <= window.innerHeight,
        };
      };
      let headerBands = 0;
      let mark = null;
      let fps = null;
      const walk = (node) => {
        if (node.label === 'header-band') headerBands += 1;
        if (node.label === 'atoma-mark') {
          const origin = node.getGlobalPosition();
          mark = handle.projectRendererPoint(origin.x + 14, origin.y + 14);
        }
        if (node.label === 'fps-readout') {
          const bounds = node.getBounds();
          const topLeft = handle.projectRendererPoint(bounds.x, bounds.y);
          const bottomRight = handle.projectRendererPoint(
            bounds.x + bounds.width,
            bounds.y + bounds.height
          );
          fps = {
            centre: {
              x: (topLeft.x + bottomRight.x) / 2,
              y: (topLeft.y + bottomRight.y) / 2,
            },
            height: Math.abs(bottomRight.y - topLeft.y),
          };
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(handle.app.stage);
      const firstNav = nav.length > 0
        ? handle.projectRendererPoint(
            nav[0].x + nav[0].width / 2,
            nav[0].y + nav[0].height / 2
          )
        : null;
      const lastNavEntry = nav.at(-1);
      const lastNav = lastNavEntry
        ? handle.projectRendererPoint(
            lastNavEntry.x + lastNavEntry.width / 2,
            lastNavEntry.y + lastNavEntry.height / 2
          )
        : null;
      return {
        viewportHeight: window.innerHeight,
        headerBands,
        mark,
        fps,
        firstNav,
        lastNav,
        profile: control('account.menu.toggle'),
        // `locale.menu.toggle`, matching `account.menu.toggle` beside it. It was
        // `locale.toggle` until the i18n commit renamed the control on
        // 2026-08-27 and left this asking for a name nothing records — a
        // failure that could only ever surface here, since the browser smoke
        // left CI on 2026-08-24. `tests/viz-gpu-smoke-contract.test.ts` now
        // fails on the mismatch inside `npm run check` instead.
        locale: control('locale.menu.toggle'),
      };
    });
    if (
      focusRailChrome.headerBands !== 0 ||
      !focusRailChrome.mark ||
      !focusRailChrome.fps ||
      !focusRailChrome.firstNav ||
      !focusRailChrome.lastNav ||
      !focusRailChrome.locale?.visible ||
      focusRailChrome.mark.y >= focusRailChrome.firstNav.y ||
      focusRailChrome.locale.centre.y <= focusRailChrome.lastNav.y ||
      focusRailChrome.fps.centre.y <= focusRailChrome.locale.centre.y ||
      // The readout is drawn at the 12px text floor (its line box is about
      // 16px on screen); it must stay one line and end inside the viewport.
      focusRailChrome.fps.centre.y + focusRailChrome.fps.height / 2 > focusRailChrome.viewportHeight ||
      focusRailChrome.fps.height > 18 ||
      (focusRailChrome.profile !== null && !focusRailChrome.profile.visible)
    ) {
      throw new Error(`focused rail chrome is misplaced: ${JSON.stringify(focusRailChrome)}`);
    }
    const focusDomEdges = await page.evaluate(() => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const bounds = (element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };
      };
      const bridge = document.querySelector('.gpu-a11y-bridge');
      const firstBridgeButton = bridge?.querySelector('button');
      if (!(bridge instanceof HTMLElement) || !(firstBridgeButton instanceof HTMLElement)) {
        return { viewport, palette: null, push: null, announce: null };
      }
      firstBridgeButton.focus();
      const palette = bounds(bridge);
      firstBridgeButton.blur();

      const plane = document.querySelector('.gpu-scene-camera');
      if (!(plane instanceof HTMLElement)) {
        return { viewport, palette, push: null, announce: null };
      }
      const probe = (className, text) => {
        const element = document.createElement('div');
        element.className = className;
        element.textContent = text;
        plane.append(element);
        const rect = bounds(element);
        element.remove();
        return rect;
      };
      return {
        viewport,
        palette,
        push: probe('gpu-push-prompt', 'Notification permission probe'),
        announce: probe('gpu-panel-skin gpu-announce-form', 'Announcement composer probe'),
      };
    });
    const outsideViewport = (rect) => !rect ||
      rect.left < -0.75 || rect.top < -0.75 ||
      rect.right > focusDomEdges.viewport.width + 0.75 ||
      rect.bottom > focusDomEdges.viewport.height + 0.75;
    if (
      outsideViewport(focusDomEdges.palette) ||
      outsideViewport(focusDomEdges.push) ||
      outsideViewport(focusDomEdges.announce)
    ) {
      throw new Error(
        `focused DOM overlay escaped the camera viewport: ${JSON.stringify(focusDomEdges)}`
      );
    }
    const focusNavPoint = await projectNavPoint();
    if (!focusNavPoint) throw new Error('focus camera could not project Projects menu');
    await page.mouse.move(focusNavPoint.x, focusNavPoint.y);
    await page.waitForFunction(
      () => {
        const tooltip = globalThis.__ATOMA_GPU__?.tooltip?.();
        return tooltip?.visible === true && tooltip.text === 'Projects';
      },
      { timeout: READY_TIMEOUT_MS }
    );
    const focusClickSurface = await page.evaluate(({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      return {
        x,
        y,
        tag: element?.tagName ?? null,
        className: element instanceof HTMLElement ? element.className : null,
      };
    }, focusNavPoint);
    const returnFrameRecorder = beginMovingViewFrameRecorder(page);
    await returnFrameRecorder.armed;
    await page.mouse.click(focusNavPoint.x, focusNavPoint.y);
    const returnFrameTravel = await returnFrameRecorder.recording;
    assertMovingViewFrame(returnFrameTravel, 'dezoom', softwareRastered);
    const focusClickMode = await page.evaluate(() =>
      document.querySelector('.gpu-scene-camera')?.getAttribute('data-scene-camera-mode'));
    if (focusClickMode !== 'overview') {
      throw new Error(`focus camera return click missed: ${JSON.stringify(focusClickSurface)}`);
    }
    await waitForSceneCamera(page, 'overview');
    const returnedCamera = await page.evaluate(() => {
      const plane = document.querySelector('.gpu-scene-camera');
      return {
        transform: plane instanceof HTMLElement ? plane.style.transform : '',
        tooltip: globalThis.__ATOMA_GPU__?.tooltip?.() ?? null,
      };
    });
    if (returnedCamera.transform !== arrivalCamera.transform || returnedCamera.tooltip?.visible) {
      throw new Error(`camera did not restore the neutral overview cleanly: ${JSON.stringify(returnedCamera)}`);
    }
    console.log(
      `viz GPU camera probe: overview -> focus -> overview through Pixi; ` +
      (movingCamera.sampled
        ? `${movingCamera.error.toFixed(3)}px projection error at ${(movingCamera.progress * 100).toFixed(1)}%`
        : 'mid-travel sample skipped by slow frame') +
      (returnFrameTravel.movingSamples > 0
        ? `; frame tracked within ${Math.max(
            focusFrameTravel.maxTrackingError,
            returnFrameTravel.maxTrackingError
          ).toFixed(3)}px across ${focusFrameTravel.movingSamples + returnFrameTravel.movingSamples} travel samples`
        : '; frame travel sample skipped by slow frame')
    );
    const cursorEnv = await readCursorEnvironment(page);
    await page.mouse.move(640, 400);
    if (cursorEnv.expected) {
      await page.waitForSelector('.atoma-pointer-cursor[data-visible="true"]', {
        timeout: READY_TIMEOUT_MS,
      });
    } else {
      console.log(
        `viz GPU pointer cursor NOT CHECKED: this environment reports no usable ` +
          `pointer (${JSON.stringify(cursorEnv)})`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 180));
    const frameStats = await sampleFrames(page);

    const scrollRebuildMax = softwareRastered
      ? SOFTWARE_SCROLL_REBUILD_P95_MAX
      : SCROLL_REBUILD_P95_MAX;
    // Six tabs, matching `visibleViews(null)` on the ungated developer path
    // plus the return to Runs. There is no Launch tab: Projects routes
    // customers to their connected MCP agent.
    const views = ['Projects', 'Registry', 'Skills', 'Burn-in', 'Docs', 'Runs'];
    for (const label of views) {
      await page.evaluate((name) => {
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const tab = tabs.find((candidate) => candidate.textContent === name);
        if (!(tab instanceof HTMLButtonElement)) throw new Error(`missing tab ${name}`);
        tab.click();
      }, label);
      await page.waitForFunction(
        (expected) => document.querySelector('[data-viz-live]')?.textContent?.includes(expected),
        { timeout: READY_TIMEOUT_MS },
        label
      );
      if (label === 'Docs') {
        await waitForSceneCamera(page, 'focus');
        await page.waitForFunction(() => globalThis.__ATOMA_GPU__.hitTargets().some(target => target.id.startsWith('docs.theme.')));
        const point = await page.evaluate(() => {
          const h = globalThis.__ATOMA_GPU__;
          const content = h.app.stage.getChildByLabel('scroll-pane-content', true);
          const p = content.parent.toGlobal({ x: 80, y: 60 });
          return h.projectRendererPoint(p.x, p.y);
        });
        await page.mouse.move(point.x, point.y);
        await page.mouse.wheel({ deltaY: 10000 });
        await page.waitForFunction(() => {
          const root = globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('scroll-pane-content', true).parent.parent;
          return root.getChildByLabel('scroll-shadow-top')?.visible && !root.getChildByLabel('scroll-shadow-bottom')?.visible;
        });
        await page.mouse.wheel({ deltaY: -10000 });
        await page.waitForFunction(() =>
          Math.abs(globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('scroll-pane-content', true)?.y ?? Infinity) < 0.5);
        console.log('viz Docs: native wheel reaches both ends, paired shadows, no scrollbar');
      }
    }
    await waitForSceneCamera(page, 'focus');

    // The rail retains full-size targets on short windows. Reach its last
    // destination through native wheel input without selecting another view.
    const railViewport = page.viewport();
    await page.setViewport({ width: 390, height: 320, deviceScaleFactor: 1 });
    await waitForSceneCamera(page, 'focus');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const camera of ['overview', 'focus']) {
      await page.evaluate(() => {
        const tab = [...document.querySelectorAll('[role="tab"]')]
          .find(candidate => candidate.textContent === 'Runs');
        if (!(tab instanceof HTMLButtonElement)) throw new Error('Missing Runs tab');
        tab.click();
      });
      await waitForSceneCamera(page, camera);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const railPoint = await page.evaluate(() => {
        const handle = globalThis.__ATOMA_GPU__;
        const content = handle.app.stage.getChildByLabel('sidebar-scroll-content', true);
        const point = content.parent.toGlobal({ x: 24, y: 20 });
        return handle.projectRendererPoint(point.x, point.y);
      });
      const expectRailEdges = async (top, bottom) => {
        await page.waitForFunction(({ top, bottom }) => {
          const content = globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('sidebar-scroll-content', true);
          const root = content.parent.parent;
          return !root.getChildByLabel('scrollbar-thumb') &&
            !!root.getChildByLabel('scroll-shadow-top')?.visible === top &&
            !!root.getChildByLabel('scroll-shadow-bottom')?.visible === bottom;
        }, {}, { top, bottom });
      };
      await expectRailEdges(false, true);
      await assertNavHoverUnclipped(`compact-${camera}`, ['nav.projects']);
      await page.screenshot({ path: `/tmp/atoma-rail-cues-${camera}-top.png` });
      await page.mouse.move(railPoint.x, railPoint.y);
      await page.mouse.wheel({ deltaY: 40 });
      await expectRailEdges(true, true);
      await page.screenshot({ path: `/tmp/atoma-rail-cues-${camera}-middle.png` });
      await page.mouse.wheel({ deltaY: 10000 });
      await expectRailEdges(true, false);
      await page.screenshot({ path: `/tmp/atoma-rail-cues-${camera}-end.png` });
      await page.waitForFunction(() => globalThis.__ATOMA_GPU__.hitTargets()
        .some(row => row.id === 'nav.burnin'));
      await page.mouse.wheel({ deltaY: -10000 });
      await expectRailEdges(false, true);
    }
    await page.setViewport(railViewport);
    await waitForSceneCamera(page, 'focus');
    console.log('viz short rail: native wheel, both camera modes, top/middle/end shadows, no scrollbar');

    // A real long request must remain inside the summary and reach its last
    // line through the same native wheel path as ordinary panes.
    await page.waitForFunction(() => globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('run-goal-content', true));
    const goalPoint = async (fraction) => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return await page.evaluate((fraction) => {
        const h = globalThis.__ATOMA_GPU__;
        const content = h.app.stage.getChildByLabel('run-goal-content', true);
        const bottom = content.parent.parent.getChildByLabel('scroll-shadow-bottom');
        if (!bottom) throw new Error('Long request has no edge cues');
        const p = content.parent.toGlobal({ x: 80, y: (bottom.y - content.parent.y) * fraction });
        return h.projectRendererPoint(p.x, p.y);
      }, fraction);
    };
    const goalOffset = () => page.evaluate(() =>
      globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('run-goal-content', true).y);
    const readingPoint = await goalPoint(0.5);
    await page.mouse.move(readingPoint.x, readingPoint.y);
    await page.mouse.wheel({ deltaY: 100_000 });
    await page.waitForFunction(() => globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('run-goal-content', true).y < -1000);
    const goalEnd = await goalOffset();
    const endVisible = await page.evaluate(() => {
      const content = globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('run-goal-content', true);
      const bar = content.parent.parent.getChildByLabel('scroll-shadow-bottom');
      const text = content.children[0].children[0];
      return text.text.endsWith('END OF REQUEST.') && Math.abs(content.y + text.height - (bar.y - content.parent.y)) < 1;
    });
    assert(endVisible, 'The final request line must be reachable inside its viewport');
    await page.screenshot({ path: join(tmpdir(), 'atoma-run-goal-scrolled.png') });
    await page.mouse.wheel({ deltaY: -100_000 });
    await page.waitForFunction(() => Math.abs(globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('run-goal-content', true).y) < 0.5);
    await page.screenshot({ path: join(tmpdir(), 'atoma-run-goal-top.png') });
    await page.mouse.move(640, 400);
    console.log(`viz long run request: wheel reached ${goalEnd}px; final line and both edge cues verified`);

    // The camera crops the source plane to remove the old header. The view
    // must reflow to the inverse-projected viewport foot too: retaining raw
    // canvas height leaves the lower frame border below the screen, exactly
    // the defect a still screenshot exposed. Runs labels both real panels so
    // this probe observes rendered production geometry, not camera math alone.
    const focusedViewFrames = await page.evaluate(() => {
      const handle = globalThis.__ATOMA_GPU__;
      const frames = [];
      let frameLayer = null;
      let gutter = null;
      const walk = (node) => {
        if (node.label === 'camera-view-frames') frameLayer = node;
        if (node.label === 'camera-view-gutter') gutter = node;
        if (node.label === 'view-frame-primary' || node.label === 'view-frame-secondary') {
          const bounds = node.getBounds();
          const bottom = handle.projectRendererPoint(
            bounds.x + bounds.width / 2,
            bounds.y + bounds.height
          );
          frames.push({
            label: node.label,
            parentLabel: node.parent?.label ?? null,
            bottom,
            sourceBounds: bounds,
          });
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(handle.app.stage);
      const frameLayerChildren = frameLayer?.children ?? [];
      return {
        viewportHeight: window.innerHeight,
        frames,
        frameLayerShadows: frameLayerChildren.filter(
          (node) => node.label === 'cast-shadow'
        ).length,
        frameLayerFilledGraphics: frameLayerChildren.filter(
          (node) => node.context?.instructions?.some(
            (instruction) => instruction.action === 'fill'
          )
        ).length,
        // FOCUS HAS NO GUTTER, and that is the contract, not an omission:
        // `viewFrameGutterRects` returns none there because focus has no
        // horizontal header seam to wash over, and painting one would put a
        // second frame edge under the real one's rounded corner
        // (`renderer/view-frame.ts`, 831654e). This probe asserted the
        // OVERVIEW shape here and was left behind by that change; nothing
        // caught it because the smoke had already left CI two days earlier.
        gutterPresent: gutter !== null,
      };
    });
    if (
      focusedViewFrames.frames.length !== 2 ||
      focusedViewFrames.frameLayerShadows !== 0 ||
      focusedViewFrames.frameLayerFilledGraphics !== focusedViewFrames.frames.length ||
      focusedViewFrames.gutterPresent ||
      focusedViewFrames.frames.some(({ parentLabel }) =>
        parentLabel !== 'camera-view-frames'
      ) ||
      focusedViewFrames.frames.some(({ bottom }) =>
        bottom.y > focusedViewFrames.viewportHeight - 0.5 ||
        bottom.y < focusedViewFrames.viewportHeight - 32
      )
    ) {
      throw new Error(
        `focused view frame composite is invalid: ${JSON.stringify(focusedViewFrames)}`
      );
    }

    // Scroll rebuild cost. The rAF interval sampled above saturates at vsync
    // and can only detect dropped frames, never the margin a rebuild eats —
    // and it never scrolls, which is the one interaction that tears the scene
    // down and rebuilds it. Wheel ticks are dispatched on the UI canvas and
    // every resulting render is observed through the host's data attributes,
    // which the surface rewrites on each pass.

    // ── VIEW-TRANSITION CRASH ────────────────────────────────────────────────
    // Navigating RUNS↔SKILLS used to kill the renderer with "Cannot read
    // properties of null (reading 'set')": the 560ms view-transition sweep
    // borrows its label from the retained-label cache, then ended in
    // `layer.destroy({ children: true })`, destroying that label behind the
    // cache's back. A later render was handed the corpse and died on
    // `label.position.set`.
    //
    // The settle MUST exceed the transition's 560ms — every faster cadence
    // passes because the transition never completes, which is exactly how this
    // was missed by hand. And the scenario has to ARM: if the click misses and
    // the view never changes, the loop proves nothing.
    const navStats = await (async () => {
      const seen = new Set();
      const before = diagnostics.length;
      for (let i = 0; i < 6; i++) {
        for (const name of ['Skills', 'Runs']) {
          await page.evaluate((target) => {
            [...document.querySelectorAll('[role="tab"]')]
              .find((tab) => tab.textContent === target)?.click();
          }, name);
          await new Promise((resolve) => setTimeout(resolve, 700));
          seen.add(await page.evaluate(() =>
            [...document.querySelectorAll('[role="tab"]')]
              .find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent ?? '?'));
        }
      }
      return { views: [...seen].sort(), newDiagnostics: diagnostics.length - before };
    })();

    const scrollStats = await page.evaluate(async () => {
      const host = document.querySelector('.gpu-ui-host');
      const canvas = host?.querySelector('canvas');
      if (!host || !canvas) throw new Error('no gpu host or UI canvas to scroll');
      const handle = globalThis.__ATOMA_GPU__;
      if (!handle?.projectRendererPoint) {
        throw new Error('scene camera projection diagnostics did not arm');
      }
      const samples = [];
      const observer = new MutationObserver(() => {
        samples.push({
          ms: Number(host.dataset.gpuRenderMs),
          created: Number(host.dataset.gpuLabelsCreated),
          reused: Number(host.dataset.gpuLabelsReused),
        });
      });
      // setAttribute always records a mutation, even when the value repeats,
      // so this counts renders rather than distinct values.
      observer.observe(host, { attributes: true, attributeFilter: ['data-gpu-render-ms'] });
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      // WAIT for the render, never a fixed number of frames. A wheel tick
      // reaches the renderer through the store and React's scheduler, so a
      // fixed settle silently drops ticks — and drops MORE of them on a slower
      // build, which would flatter exactly the arm that is doing worse.
      // Still waits FOR THE RENDER — never a fixed number of frames, which
      // would drop more ticks the slower the build is and flatter exactly the
      // arm doing worse. The cap is only a backstop, and it is expressed in
      // frames because that is the unit the render arrives in: a 500ms window
      // is 30 frames of a real display and less than one of a software
      // rasteriser, where it would report the runner's speed as a dropped tick.
      const awaitRender = async () => {
        const before = samples.length;
        const deadline = performance.now() + 4_000;
        let waited = 0;
        while (samples.length === before && waited < 4 && performance.now() < deadline) {
          await frame();
          waited += 1;
        }
        return samples.length > before;
      };
      // Left third: the event list, clear of the detail pane, whose wheel path
      // re-renders synchronously instead of going through the store.
      const wheelPoint = handle.projectRendererPoint(
        handle.app.screen.width * 0.2,
        handle.app.screen.height * 0.6
      );
      const clientX = wheelPoint.x;
      const clientY = wheelPoint.y;
      const managedResources = () => {
        const renderer = window.__ATOMA_GPU__?.app?.renderer;
        const graphics = renderer?.graphicsContext?._managedContexts?.items;
        const buffers = renderer?.buffer?._managedBuffers?.items;
        if (!graphics || !buffers) {
          throw new Error('GPU managed-resource diagnostics did not arm');
        }
        const live = (items) => Object.values(items).filter(Boolean).length;
        return {
          graphicsContexts: live(graphics),
          buffers: live(buffers),
        };
      };
      let retainedTicks = 0;
      const scrollContent = () => handle.app.stage.getChildByLabel('timeline-scroll-content', true);
      const runCycle = async (onMiss) => {
        for (let tick = 0; tick < 32; tick++) {
          const beforeContent = scrollContent();
          canvas.dispatchEvent(new WheelEvent('wheel', {
            deltaY: tick < 16 ? 140 : -140,
            clientX,
            clientY,
            bubbles: true,
            cancelable: true,
          }));
          if (!(await awaitRender())) onMiss();
          if (beforeContent === scrollContent()) retainedTicks += 1;
        }
      };

      // First cycle warms the bounded label cache and material batches across
      // the complete viewport range. The second takes the exact same route and
      // returns to scroll=0, so resource equality is a deterministic lifetime
      // contract — no heap threshold and no timing heuristic. Before the fix,
      // this leaked ~400 GraphicsContexts and ~100 buffers PER rebuild.
      let warmupMissed = 0;
      let missed = 0;
      await runCycle(() => { warmupMissed += 1; });
      await frame();
      const resourcesBefore = managedResources();
      samples.length = 0;
      retainedTicks = 0;
      await runCycle(() => { missed += 1; });
      await frame();
      const resourcesAfter = managedResources();
      observer.disconnect();
      const durations = samples.map((sample) => sample.ms).sort((a, b) => a - b);
      const at = (quantile) => durations[Math.min(durations.length - 1, Math.floor(durations.length * quantile))] ?? 0;
      return {
        renders: samples.length,
        warmupMissed,
        missed,
        p50Ms: at(0.5),
        p95Ms: at(0.95),
        maxMs: durations[durations.length - 1] ?? 0,
        created: samples.reduce((sum, sample) => sum + sample.created, 0),
        reused: samples.reduce((sum, sample) => sum + sample.reused, 0),
        resourcesBefore,
        resourcesAfter,
        retainedTicks,
      };
    });
    const cardMaterialStats = await readTimelineCardMaterials(page);

    const result = await page.evaluate(() => ({
      canvases: document.querySelectorAll('canvas').length,
      backend: document.querySelector('.gpu-ui-host')?.getAttribute('data-gpu-backend'),
      objects: Number(document.querySelector('.gpu-ui-host')?.getAttribute('data-gpu-objects')),
      cursorX: document.querySelector('.atoma-pointer-cursor')?.getAttribute('data-x'),
      cursorY: document.querySelector('.atoma-pointer-cursor')?.getAttribute('data-y'),
      webgpuErrors: window.__ATOMA_WEBGPU_ERRORS__ ?? [],
    }));
    if (
      result.canvases !== 1 ||
      !['webgpu', 'webgl'].includes(result.backend ?? '') ||
      result.objects < 20 ||
      (cursorEnv.expected && result.cursorX !== '640') ||
      (cursorEnv.expected && result.cursorY !== '400') ||
      // The pointer-light budget is a claim about the PRODUCT's animation
      // cost, so it is asserted where frames are real. Measured on the same
      // build: 17.5ms P95 on this machine's Metal-backed WebGPU against 357ms
      // under `--use-angle=swiftshader`, which times the rasteriser and nothing
      // else. Skipped loudly below rather than silently relaxed.
      (!softwareRastered && (
        frameStats.samples < FRAME_SAMPLES ||
        welcomeCrystalFrameStats.samples < FRAME_SAMPLES ||
        welcomeRecoveryFrameStats.samples < FRAME_SAMPLES
      )) ||
      (!softwareRastered && frameStats.p95Ms > HARDWARE_FRAME_P95_MAX_MS) ||
      (!softwareRastered &&
        welcomeCrystalFrameStats.p95Ms > HARDWARE_FRAME_P95_MAX_MS) ||
      // The scroll scenario must ARM before its numbers mean anything: every
      // tick in BOTH complete cycles has to have produced a rebuild, and there
      // have to be rebuilds.
      scrollStats.warmupMissed !== 0 ||
      scrollStats.missed !== 0 ||
      scrollStats.renders < 30 ||
      scrollStats.retainedTicks < 1 ||
      scrollStats.p95Ms > scrollRebuildMax ||
      scrollStats.resourcesBefore.graphicsContexts <= 0 ||
      scrollStats.resourcesBefore.buffers <= 0 ||
      scrollStats.resourcesAfter.graphicsContexts !==
        scrollStats.resourcesBefore.graphicsContexts ||
      scrollStats.resourcesAfter.buffers !== scrollStats.resourcesBefore.buffers ||
      // A filter or one material draw per visible card makes ALL slower than
      // TRUST. Exact scene labels and public Shader/Geometry resources prove
      // the scroll scenario used one direct diffuse + normal mesh instead.
      !timelineCardsUseSharedMaterial(cardMaterialStats) ||
      // The sharp one. Label retention is what keeps a rebuild off the canvas
      // text path; losing it drops this straight to zero, where the timing
      // budget above would still pass.
      scrollStats.reused / Math.max(1, scrollStats.reused + scrollStats.created) < 0.8 ||
      // Armed: both views actually rendered. Silent: the round-trips raised
      // nothing new in the console.
      navStats.views.join(',') !== 'Runs,Skills' ||
      navStats.newDiagnostics !== 0 ||
      result.webgpuErrors.length > 0 ||
      diagnostics.length > 0
    ) {
      throw new Error(
        `GPU smoke failed: ${JSON.stringify({
          ...result,
          frameStats,
          welcomeCrystalFrameStats,
          welcomeRecoveryFrameStats,
          scrollStats,
          cardMaterialStats,
          navStats,
          diagnostics,
        })}`
      );
    }
    console.log(
      `viz GPU smoke ok: ${result.canvases} canvases, ${result.backend}, ${result.objects} objects, six views, pointer light ${frameStats.meanMs.toFixed(2)}ms mean/${frameStats.p95Ms.toFixed(2)}ms P95 over ${frameStats.samples} frames`
    );
    if (softwareRastered) {
      console.log(
        `viz GPU frame budget NOT CHECKED: software rasteriser (${rasteriser}) — ` +
          `${frameStats.p95Ms.toFixed(2)}ms P95 measures the rasteriser, not the scene`
      );
    }
    console.log(
      `viz GPU nav ok: 6 RUNS<->SKILLS round-trips past the 560ms view transition, views ${navStats.views.join('/')}, no render error`
    );
    console.log(
      `viz GPU scroll ok: ${scrollStats.renders} measured scroll updates after a full warm-up ` +
        `(${scrollStats.retainedTicks} retained, ${scrollStats.warmupMissed + scrollStats.missed} ticks missed), ` +
        `${scrollStats.p50Ms.toFixed(2)}ms P50/${scrollStats.p95Ms.toFixed(2)}ms P95/` +
        `${scrollStats.maxMs.toFixed(2)}ms max against a ${scrollRebuildMax}ms ceiling, ` +
        `labels ${scrollStats.reused} reused vs ${scrollStats.created} built, resources stable at ` +
        `${scrollStats.resourcesAfter.graphicsContexts} graphics contexts/` +
        `${scrollStats.resourcesAfter.buffers} buffers, ` +
        `${cardMaterialStats.eventIds.length} cards in one shared diffuse + normal mesh`
    );

    await assertTimelineMinimap(page);

    // Select through the real moved Pixi row, not its accessibility mirror.
    const retainedPick = await page.evaluate(async () => {
      const handle = globalThis.__ATOMA_GPU__;
      const content = handle.app.stage.getChildByLabel('timeline-scroll-content', true);
      const wheel = handle.projectRendererPoint(handle.app.screen.width * 0.2, handle.app.screen.height * 0.6);
      handle.app.canvas.dispatchEvent(new WheelEvent('wheel', {
        deltaY: 20, clientX: wheel.x, clientY: wheel.y, bubbles: true, cancelable: true,
      }));
      for (let i = 0; i < 4; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
      if (content !== handle.app.stage.getChildByLabel('timeline-scroll-content', true) || content.y !== -20) {
        throw new Error('retained selection did not arm a translated timeline');
      }
      const target = handle.hitTargets().find((entry) => entry.id.startsWith('event.'));
      if (!target) throw new Error('translated timeline has no visible event target');
      return { id: target.id.slice(6), ...handle.projectRendererPoint(target.x + target.width / 2, target.y + target.height / 2) };
    });
    await page.mouse.click(retainedPick.x, retainedPick.y);
    await page.waitForFunction((id) =>
      !!globalThis.__ATOMA_GPU__.app.stage.getChildByLabel(`event-detail:${id}`, true),
    { timeout: READY_TIMEOUT_MS }, retainedPick.id);
    console.log('viz GPU retained selection ok: translated canvas row opened its own event detail');

    // Progress and file details must work through Pixi, including returning to the recorded source.
    const clickProgressTarget = async id => {
      await waitForHitTarget(page, id, `progress target missing: ${id}`);
      const point = await page.evaluate(async targetId => {
        // Hit targets are published during layout; Pixi updates the event boundary's
        // world transforms on the next draw. Click the painted scene, not that gap.
        for (let frame = 0; frame < 2; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
        const handle = globalThis.__ATOMA_GPU__;
        const target = handle.hitTargets().find(entry => entry.id === targetId);
        return handle.projectRendererPoint(target.x + target.width / 2, target.y + target.height / 2);
      }, id);
      await page.mouse.click(point.x, point.y);
    };
    await clickProgressTarget('activity.open');
    await clickProgressTarget('activity.file.src%2Factivity.ts');
    await waitForHitTarget(page, 'activity.files', 'file change reader never opened');
    const splitDiff = await page.evaluate(() => {
      const labels = [];
      const walk = node => { if (typeof node.text === 'string') labels.push(node); for (const child of node.children ?? []) walk(child); };
      walk(globalThis.__ATOMA_GPU__.app.stage);
      const before = labels.find(node => node.text === 'export const version = 65;');
      const after = labels.find(node => node.text === 'export const version = 77;');
      return before && after ? { before: before.toGlobal({ x: 0, y: 0 }), after: after.toGlobal({ x: 0, y: 0 }),
        font: String(after.style.fontFamily) } : null;
    });
    if (!splitDiff || splitDiff.before.x >= splitDiff.after.x || Math.abs(splitDiff.before.y - splitDiff.after.y) > 1 ||
      !splitDiff.font.includes('SFMono-Regular')) throw new Error(`split diff columns did not align: ${JSON.stringify(splitDiff)}`);
    await clickProgressTarget('activity.collapse.fx-tool-77');
    await waitForHitTarget(page, 'activity.expand.fx-tool-77', 'collapsed diff has no expand control');
    const hidden = await page.evaluate(() => !globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('split-diff', true));
    if (!hidden) throw new Error('collapsed change still draws code');
    await clickProgressTarget('activity.expand.fx-tool-77');
    await waitForHitTarget(page, 'activity.collapse.fx-tool-77', 'expanded diff has no collapse control');
    // Scroll through the actual canvas, beyond both the former 32-line and 2400-character limits.
    await page.mouse.move(900, 650);
    for (let step = 0; step < 12; step++) {
      const sourceVisible = await page.evaluate(() => globalThis.__ATOMA_GPU__.hitTargets()
        .some(entry => entry.id === 'event.fx-tool-77'));
      if (sourceVisible) break;
      await page.mouse.wheel({ deltaY: 350 });
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));
    }
    await waitForHitTarget(page, 'event.fx-tool-77', 'full diff never reached its source control');
    const tailVisible = await page.evaluate(() => {
      let found = false;
      const walk = node => {
        if (node.text === 'export const ready = true;') found = true;
        for (const child of node.children ?? []) walk(child);
      };
      walk(globalThis.__ATOMA_GPU__.app.stage);
      return found;
    });
    if (!tailVisible) throw new Error('full diff lost the recorded text after the former excerpt cap');
    const source = 'event.fx-tool-77';
    if (!source) throw new Error('recorded file change has no source control');
    await clickProgressTarget(source);
    await page.waitForFunction(id => !!globalThis.__ATOMA_GPU__.app.stage.getChildByLabel(`event-detail:${id}`, true),
      { timeout: READY_TIMEOUT_MS }, source.slice('event.'.length));
    console.log('viz GPU progress ok: split diff -> collapse/reopen -> complete last line -> source event through Pixi');

    // THE REGRESSION SCENARIO. Scene Tuning is DOM chrome so it can sit above
    // DOM project/settings forms; its sliders still write the mutable sample
    // the Pixi ticker reads. A real browser proves both stacking/drag geometry
    // and that slider motion changes the scene without rebuilding the canvas.
    const tunePage = await newWebGpuPage(browser);
    const tuneDiagnostics = [];
    tunePage.on('console', (message) => {
      if (
        (message.type() === 'error' || message.type() === 'warn') &&
        !isEnvironmentNoise(message.text())
      ) {
        tuneDiagnostics.push(`${message.type()}: ${message.text()}`);
      }
    });
    tunePage.on('pageerror', (error) => tuneDiagnostics.push(`pageerror: ${error.message}`));
    let tuneStats;
    try {
      await tunePage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
      await tunePage.goto(`http://127.0.0.1:${port}/?atomaDiag=1&atomaTune=1`, {
        waitUntil: 'load',
      });
      await tunePage.waitForSelector('.gpu-ui-host[data-gpu-backend]', { timeout: READY_TIMEOUT_MS });
      await passArrivalGate(tunePage);
      await tunePage.waitForSelector('.gpu-scene-tuning', { timeout: READY_TIMEOUT_MS });

      const panelBefore = await tunePage.$eval('.gpu-scene-tuning', (node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y };
      });
      const moveHandle = await tunePage.$eval('.gpu-scene-tuning__header', (node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      await tunePage.mouse.move(moveHandle.x, moveHandle.y);
      await tunePage.mouse.down();
      await tunePage.mouse.move(moveHandle.x - 90, moveHandle.y + 45, { steps: 6 });
      await tunePage.mouse.up();
      const panelAfter = await tunePage.$eval('.gpu-scene-tuning', (node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y };
      });
      const panelDelta = {
        x: panelAfter.x - panelBefore.x,
        y: panelAfter.y - panelBefore.y,
      };

      const target = await tunePage.$eval('input[name="lightHue"]', (node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, y: rect.y + rect.height / 2 };
      });

      const readValue = () =>
        tunePage.evaluate(() => globalThis.__ATOMA_GPU__.tuning().lightHue);
      const renderCount = () =>
        tunePage.evaluate(() =>
          Number(document.querySelector('.gpu-ui-host').dataset.gpuRenderCount ?? 0));

      // DOM range input writes the mutable sample directly: the scene changes,
      // but React never asks the GPU renderer to tear down and rebuild.
      const beforeDrag = await readValue();
      const rendersBefore = await renderCount();
      await tunePage.mouse.move(target.left + 6, target.y);
      await tunePage.mouse.down();
      const span = target.right - target.left;
      await tunePage.mouse.move(target.left + span * 0.75, target.y, { steps: 8 });
      await tunePage.mouse.up();
      const afterDrag = await readValue();
      const rendersAfter = await renderCount();
      await tunePage.mouse.move(target.left + span * 0.1, target.y, { steps: 4 });
      const afterRelease = await readValue();

      tuneStats = {
        beforeDrag,
        afterDrag,
        afterRelease,
        panelDelta,
        rendersDuringSlider: rendersAfter - rendersBefore,
        diagnostics: [
          ...tuneDiagnostics,
          ...(await readWebGpuErrors(tunePage)).map((error) => `webgpu: ${error}`),
        ],
      };
    } finally {
      await tunePage.close();
    }

    if (
      tuneStats.panelDelta.x > -70 ||
      tuneStats.panelDelta.y < 30 ||
      tuneStats.afterDrag === tuneStats.beforeDrag ||
      tuneStats.rendersDuringSlider !== 0 ||
      tuneStats.afterRelease !== tuneStats.afterDrag ||
      tuneStats.diagnostics.length > 0
    ) {
      throw new Error(`GPU tuning drag failed: ${JSON.stringify(tuneStats)}`);
    }
    console.log(
      `viz GPU tuning ok: DOM panel moved ${tuneStats.panelDelta.x.toFixed(0)}×${tuneStats.panelDelta.y.toFixed(0)}px above view overlays; slider changed ${tuneStats.beforeDrag}° -> ${tuneStats.afterDrag}° with 0 GPU rebuilds`
    );

    // Cast-shadow anchors must follow the role-row enter animation. The
    // render anchors every shadow while the entering layer sits lifted; the
    // expand ticker then eases the layer down between renders, and pointer
    // moves never re-render — so without per-tick re-anchoring, every shadow
    // under that layer stays aimed ~40px above its surface until some
    // unrelated render. Only observable here: the mocked suite has no ticker
    // and no stage transforms.
    // The frame period comes from the main page's sampler: same browser, same
    // machine, same rasteriser, so it describes this page's cadence too.
    const restingObservable = frameStats.meanMs < RESTING_FRAME_CEILING_MS;
    const anchorPage = await newWebGpuPage(browser);
    let anchorStats;
    try {
      await anchorPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
      // This arm's whole point is CLICKING the GL arrival control, so it needs
      // a gate to click — and `enter()` persists `atoma.viz.entered`, which is
      // per ORIGIN and therefore shared with every page opened before it. An
      // earlier arm's Continue would admit this one silently, leaving no
      // control on the canvas and no coverage of the thing being proved.
      //
      // Clearing the flag BEFORE the app's scripts run is what a fresh visitor
      // is; `evaluateOnNewDocument` runs on every navigation, ahead of the
      // store's `initialEntered()` read. A separate browser context also gives
      // a clean origin, but its page is never the front page, and headless
      // Chrome does not deliver synthesized clicks into Pixi's hit-testing
      // there — the gate rendered and then swallowed six clicks in a row.
      await anchorPage.evaluateOnNewDocument(() => {
        try {
          localStorage.removeItem('atoma.viz.entered');
        } catch {
          // Storage is optional; the gate simply shows.
        }
      });
      await anchorPage.goto(`http://127.0.0.1:${port}/?atomaDiag=1`, {
        waitUntil: 'load',
      });
      await anchorPage.waitForSelector('.gpu-ui-host[data-gpu-backend]', { timeout: READY_TIMEOUT_MS });
      // The splash has to be BUILT before its control can be hit: same
      // observed-not-slept rule as `openView`.
      await waitForHitTarget(
        anchorPage,
        'welcome.continue',
        'anchor scenario: arrival control never rendered'
      );

      const clickTarget = async (id) => {
        const spot = await anchorPage.evaluate((targetId) => {
          const handle = globalThis.__ATOMA_GPU__;
          const row = handle?.hitTargets().find((entry) => entry.id === targetId);
          if (!row || !handle.projectRendererPoint) return null;
          return handle.projectRendererPoint(
            row.x + row.width / 2,
            row.y + row.height / 2
          );
        }, id);
        if (!spot) throw new Error(`anchor scenario: hit target ${id} not found`);
        await anchorPage.mouse.click(spot.x, spot.y);
      };
      // This arm has the diagnostic handle, so it passes the gate through the
      // PIXI control itself: proof that the arrival button is hit-testable on
      // the canvas, not only that the a11y bridge mirrors it.
      //
      // RETRIED, because one click is not a guarantee here. The hit target is
      // published by a render, but the Pixi listener that answers it is
      // attached on the frame that draws the control; on a software rasteriser
      // in a cold storage partition those can be far enough apart that the
      // first synthetic click lands on a button which is drawn but not yet
      // listening, and it is silently swallowed. The ASSERTION is unchanged —
      // the GL control must admit us — this only stops a lost first click from
      // being reported as "the gate never opened".
      //
      // A retry is attempted ONLY while the control is still on the canvas. A
      // landed click removes it, and the runner draws one frame every ~2s, so
      // a fixed short wait between attempts expired while entry was already in
      // flight — the next `clickTarget` then threw "hit target not found" on
      // the gate it had just successfully dismissed. Absence of the control is
      // therefore progress, not an error: wait it out rather than re-click.
      const gateDeadline = Date.now() + READY_TIMEOUT_MS;
      for (;;) {
        if (await anchorPage.$('[role="tab"]')) break;
        if (Date.now() > gateDeadline) {
          throw new Error('anchor scenario: GL arrival control never admitted the visitor');
        }
        const stillOffered = await anchorPage.evaluate(
          () =>
            globalThis.__ATOMA_GPU__
              ?.hitTargets()
              .some((entry) => entry.id === 'welcome.continue') ?? false
        );
        if (stillOffered) await clickTarget('welcome.continue');
        // Long enough for several frames on a ~2s/frame CPU rasteriser, so a
        // click in flight is never mistaken for one that was swallowed.
        await anchorPage
          .waitForSelector('[role="tab"]', { timeout: 10_000 })
          .catch(() => {});
      }
      // The filter rows this arm animates are the RUNS view's.
      await openView(anchorPage, 'Runs');
      // Settle AFTER the gate as well as before it: the 600ms above only buys a
      // built splash, and this arm has to catch ONE animation mid-flight — the
      // view's own entry transition running underneath would arm it on the
      // wrong displacement, or hand the enter animation a layer already moving.
      await anchorPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1_200)));
      const probe = () =>
        anchorPage.evaluate(() => ({
          drift: globalThis.__ATOMA_GPU__.castShadowAnchorDrift(),
          offset: globalThis.__ATOMA_GPU__.collapseOffset(),
          roleRow: globalThis.__ATOMA_GPU__
            .hitTargets()
            .some((entry) => entry.id.startsWith('run.filter.role.')),
        }));

      await clickTarget('run.compact.filters');
      const initial = await probe();
      const stacked = await anchorPage.evaluate(() => {
        const targets = globalThis.__ATOMA_GPU__.hitTargets();
        const kinds = targets.filter(target => target.id.startsWith('run.filter.kind.'));
        const roles = targets.filter(target => target.id.startsWith('run.filter.role.'));
        return kinds.length > 0 && roles.length > 0 &&
          Math.min(...roles.map(target => target.y)) >= Math.max(...kinds.map(target => target.y + target.height));
      });
      assert.ok(stacked, 'anchor fixture must place the role filters below the kind filters');
      // The filter panel is still sliding open here (`initial.offset` is the
      // proof): its chips are drawn displaced from their recorded targets, so
      // a click sent now lands beside the chip. Observe the panel at rest.
      await anchorPage.waitForFunction(() => globalThis.__ATOMA_GPU__.collapseOffset() === 0, { timeout: READY_TIMEOUT_MS });
      // Hide the role row (kind: tool), let the exit settle and re-render.
      await clickTarget('run.filter.kind.tool');
      await anchorPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 900)));
      const hidden = await probe();
      // Bring it back (kind: llm) and catch the layer MID-FLIGHT: a zero
      // drift is only evidence while the layer is actually displaced.
      await clickTarget('run.filter.kind.llm');
      let midFlight = null;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const sample = await probe();
        if (sample.offset !== 0) { midFlight = sample; break; }
        await anchorPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 15)));
      }
      // Off the chips before the settled sample: hover scales a chip ±3.5%
      // with centre compensation, which moves the shadow's parent ~1.4px
      // while the pointer sits on it — real, bounded, and not the drift this
      // arm hunts. The animation ticker re-anchors through it mid-flight; at
      // rest nothing does, so the sample must be taken with nothing hovered.
      await anchorPage.mouse.move(10, 780);
      await anchorPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
      const settled = await probe();
      anchorStats = {
        initial,
        hidden,
        midFlight,
        settled,
        webgpuErrors: await readWebGpuErrors(anchorPage),
      };
    } finally {
      await anchorPage.close();
    }

    if (
      // ARMED: the role row was there, left, came back, and the enter
      // animation was actually caught displacing the layer.
      !anchorStats.initial.roleRow ||
      anchorStats.hidden.roleRow ||
      !anchorStats.settled.roleRow ||
      anchorStats.midFlight === null ||
      anchorStats.webgpuErrors.length > 0 ||
      // THE ASSERTION: anchors track the moving layer and its resting place.
      !(anchorStats.midFlight.drift < ANCHOR_DRIFT_MAX) ||
      (restingObservable && !(anchorStats.settled.drift < ANCHOR_DRIFT_MAX))
    ) {
      throw new Error(`GPU shadow anchors drifted: ${JSON.stringify(anchorStats)}`);
    }
    console.log(
      `viz GPU shadow anchors ok: drift ${anchorStats.midFlight.drift.toFixed(3)}px mid-flight (layer at ${anchorStats.midFlight.offset.toFixed(1)}px), ${anchorStats.settled.drift.toFixed(3)}px settled`
    );
    if (!restingObservable) {
      console.log(
        `viz GPU resting anchor NOT CHECKED: ${frameStats.meanMs.toFixed(0)}ms frames ` +
          `outlast the hover-out ease, so the resting sample measures paint staleness`
      );
    }


    // THE ACCOUNT ORB AND ITS MENU, on a real device.
    //
    // The orb is a Mesh with its OWN program (AVATAR_ORB_WGSL / _GLSL). A
    // shader that fails to compile is invisible to the mocked suite — no
    // device, no compiler — and the ungated developer path never draws one,
    // because the orb only exists where an account does. So this arm STANDS
    // THE GATE UP IN THE BROWSER: whoami is answered as authenticated and the
    // org-scoped reads are stubbed, which is the smallest fixture that gets
    // the real renderer to compile and draw the program.
    const accountPage = await newWebGpuPage(browser);
    let accountStats;
    const accountDiagnostics = [];
    let accountStage = 'arrival';
    let mobileResizeCleanupWarnings = 0;
    try {
      await accountPage.bringToFront();
      await accountPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
      accountPage.on('console', (message) => {
        // The synthetic desktop→phone WebGPU resize destroys Pixi bind-group
        // resources while its old frame is still retiring. The mobile probe
        // below proves the new frame renders and accepts touch, and the GPU
        // validation-error check remains armed. Count this exact Pixi warning
        // only during that resize; any other warning still fails the smoke.
        if (accountStage === 'mobile-probe' && message.type() === 'warn' &&
          /PixiJS Warning:\s+\[BindGroup\] a '(?:bufferResource|textureSource|textureSampler)' was destroyed while still bound to a shader/.test(message.text())) {
          mobileResizeCleanupWarnings += 1;
          return;
        }
        if (
          (message.type() === 'error' || message.type() === 'warn') &&
          !isEnvironmentNoise(message.text()) &&
          // Open File Viewer's PDF blank-page check samples Canvas2D pixels.
          // Chrome's CPU-readback hint is advisory; the PDF pixel assertion
          // below still requires real rendered content, and errors stay fatal.
          !(accountStage === 'project-selection' && message.type() === 'warn' &&
            (message.text().startsWith('Canvas2D: Multiple readback operations using getImageData') ||
              // Canvas composition needs these sandbox flags. The iframe CSP
              // forbids scripts; viz:smoke:files proves execution is rejected.
              message.text() === 'An iframe which has both allow-scripts and allow-same-origin for its sandbox attribute can escape its sandboxing.'))
        ) {
          accountDiagnostics.push(`${accountStage}: ${message.type()}: ${message.text()}`);
        }
      });
      accountPage.on('response', (response) => {
        if (response.status() >= 400) accountDiagnostics.push(`http ${response.status()}: ${response.url()}`);
      });
      accountPage.on('pageerror', (error) => {
        accountDiagnostics.push(`pageerror: ${error.message}`);
      });
      await accountPage.setRequestInterception(true);
      const principalId = '11111111-2222-3333-4444-555555555555';
      const projectId = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
      const computeDeviceId = 'cccccccc-1111-4222-8333-dddddddddddd';
      // The hosted application's status, as the hosting route answers it. A
      // complete summary: the client parses it strictly, so a partial stub
      // read as an error rather than as "not configured".
      const unconfiguredHosting = {
        available: false, state: 'not-deployed', deploymentId: null, runId: null, commitSha: null,
        url: null, error: null, address: null, candidate: null, version: null, previous: null, updateStops: false, failed: null,
      };
      let hostingSummary = unconfiguredHosting;
      /** Hosting POSTs as sent; the response waits for `releaseHostingPost` so the progress is observable. */
      const hostingPosts = [];
      let releaseHostingPost = null;
      let holdWit = false;
      let releaseWit = null;
      const stubs = {
        '/auth/whoami': {
          enabled: true,
          authenticated: true,
          principalId,
          displayName: 'Ada Lovelace',
          displayNameSource: 'provider',
          // No avatar: the procedural interior is the path every account has
          // before its provider picture arrives, so it is the one to prove.
          avatarUrl: null,
          role: 'org:owner',
          platformAdmin: true,
          activeOrganisation: { id: 'org-a', name: 'Analytical Engines', role: 'org:owner' },
          organisations: [
            { id: 'org-a', name: 'Analytical Engines', role: 'org:owner' },
            { id: 'org-b', name: 'Difference Engines', role: 'org:member' },
          ],
          providers: [{ id: 'github', label: 'GitHub' }],
        },
        // Organisation MCP connectors (8c094613): none connected. Unstubbed,
        // Settings and the project page each logged a 404 the account
        // diagnostics count as a failure.
        '/api/compute/onboarding': { hostedAllowed: true, devices: [] },
        [`/api/compute/projects/${projectId}`]: { projectId, target: { kind: 'hosted' }, hostedAllowed: true, canEdit: true, devices: [
          { deviceId: computeDeviceId, name: 'Ada’s computer', allowed: false, revoked: false, availability: 'disconnected' } ] },
        '/api/org/mcp-servers': { servers: [], encryptionReady: true, canManage: true },
        [`/api/projects/${projectId}/mcp-servers`]: { servers: [], enabled: [], canEdit: true },
        '/api/org': {
          id: 'org-a',
          name: 'Analytical Engines',
          createdAt: '2026-08-01T10:00:00.000Z',
          viewerRole: 'org:owner',
          members: [
            {
              principalId,
              displayName: 'Ada Lovelace',
              role: 'org:owner',
              joinedAt: '2026-08-01T10:00:00.000Z',
              platformAdmin: true,
              avatarUrl: null,
            },
          ],
          projectCount: 0,
          pendingInvitations: 0,
        },
        '/api/tokens': { mode: 'bearer', mcpUrl: 'https://atoma.example.com/mcp', tokens: [] },
        // The Projects guide now hosts the assistant for members. Keep its
        // read deterministic so this account scenario exercises a usable
        // conversation, without making a provider call or falling through to 404.
        '/api/assistant': {
          available: true, busy: false, nextBefore: null, model: 'api:openai:smoke', run: null,
          choices: [{ id: 'api:openai:smoke', model: 'api:openai:smoke', label: 'Smoke model', payer: 'org-key' }],
          conversation: {
            id: null, projectId: null, version: 0, messages: [], proposal: null, lastRun: null,
            costUsd: 0, inputTokens: 0, outputTokens: 0, lastRequestId: null, modelChoice: 'api:openai:smoke',
          },
        },
        '/api/admin/wit': {
          generatedAt: '2026-11-10T10:00:00Z', runsScanned: 10, totalRuns: 20, unreadableRuns: 1, omittedEvents: 2, nextBefore: 'older',
          receipts: [{ runId: 'trace-delivered', projectId, runLabel: 'Witnessed report', eventId: 'wit-event', at: 1794304800000,
            actor: 'Molecule', mode: 'check', command: 'wit check report.md', status: 'failed', exitCode: 1, durationMs: 100,
            output: 'STALE report.md', outputTruncated: false }],
        },
        '/api/admin/live-runs': [
          { projectRunId: 'eeeeeeee-1111-4222-8333-ffffffffffff', projectId,
            projectName: 'App', projectSlug: 'app',
            orgId: '11111111-2222-4333-8444-555555555555', orgName: 'Analytical Engines',
            goal: 'A live cross-organisation run', startedAt: '2026-10-09T10:00:00.000Z', traceId: 'trace-delivered' },
          { projectRunId: 'eeeeeeee-1111-4222-8333-fffffffffff1', projectId,
            projectName: 'Portal', projectSlug: 'portal',
            orgId: '11111111-2222-4333-8444-666666666666', orgName: 'Difference Engines',
            goal: 'Preparing another organisation', startedAt: '2026-10-09T10:00:01.000Z', traceId: null },
        ],
        '/api/admin/settings': {
          catalog: PLATFORM_SETTING_SPECS, limits: DEFAULT_PLATFORM_LIMITS, rows: [], env: {},
        },
        // Settings mounts the subscription reader even on its General tab.
        '/api/account/subscriptions': {
          claude: { provider: 'claude', state: 'disconnected', connectedAt: null, lastVerifiedAt: null, reason: null },
          codex: { provider: 'codex', state: 'disconnected', connectedAt: null, lastVerifiedAt: null, reason: null },
          codexAttempt: null,
        },
        '/api/account/models': {
          pins: { l1: null, l2: null, l3: null },
          defaults: {
            l1: 'api:anthropic:claude-haiku-4-5-20251001',
            l2: 'api:anthropic:claude-sonnet-5',
            l3: 'api:anthropic:claude-opus-5',
          },
          catalog: [],
        },
        '/api/projects': [
          {
            projectId,
            name: 'Wide Glyph Project',
            followUpstream: false,
            slug: 'm'.repeat(48),
            status: 'active',
            repositoryTarget: {
              installationId: '501',
              owner: 'm'.repeat(48),
              name: 'm'.repeat(48),
              visibility: 'private',
              source: { mode: 'fork', owner: 'upstream', name: 'fixture', repositoryId: '502' },
            },
            repositoryStatus: 'ready',
            repositoryFullName: `${'m'.repeat(48)}/${'m'.repeat(48)}`,
            repositoryUrl: `https://github.com/${'m'.repeat(48)}/${'m'.repeat(48)}`,
            repositoryError: null,
            createdAt: '2026-08-20T00:00:00.000Z',
            updatedAt: '2026-08-20T00:00:00.000Z',
          },
        ],
        [`/api/projects/${projectId}/runs`]: [
          {
            projectRunId: 'cccccccc-1111-4222-8333-dddddddddddd',
            projectId,
            goal: 'Exercise the bounded project row copy.',
            status: 'failed',
            traceId: null,
            costUsd: null,
            durationS: 1,
            error: 'W'.repeat(240),
            createdAt: '2026-08-20T00:01:00.000Z',
            endedAt: '2026-08-20T00:01:01.000Z',
            publication: null,
          },
          {
            projectRunId: 'eeeeeeee-1111-4222-8333-ffffffffffff', projectId,
            goal: 'A delivered change ready for review.', status: 'delivered', traceId: 'trace-delivered',
            costUsd: 0.1, durationS: 1, error: null,
            createdAt: '2026-08-20T00:00:00.000Z', endedAt: '2026-08-20T00:00:01.000Z',
            artifactManifest: { files: [{ path: 'README.md', size: 12 }] },
            publication: { status: 'published', commitSha: 'a'.repeat(40),
              repositoryUrl: 'https://github.com/acme/app', pullRequestUrl: 'https://github.com/acme/app/pull/1' },
          },
        ],
        '/api/runs/trace-delivered': {
          id: 'trace-delivered', label: 'A delivered change ready for review.',
          task: { description: 'A delivered change ready for review.' },
          startedAt: '2026-08-20T00:00:00.000Z', endedAt: '2026-08-20T00:00:01.000Z',
          events: [], result: { output: { answer: 'Delivered smoke result', files: ['README.md'],
            probes: [{ cmd: 'recorded-result-probe', exitCode: 0 }] }, summary: 'Project result is ready.' },
        },
        '/api/github/installations': [],
        '/api/admin/announce/draft': {
          translated: true,
          reason: null,
          texts: {
            en: { title: 'Smoke announcement', body: 'Exercise the active rail reset.' },
            fr: { title: 'Annonce smoke', body: 'Exercer le reset du rail actif.' },
          },
        },
        '/api/admin/announce': { segment: 'all', orgCount: null },
        // Settings gained this fetch when BYO provider keys and per-tier org
        // defaults landed (e05c7b8). Unstubbed it fell through to the fixture
        // server, which has no auth store, and the 404 landed in the page
        // diagnostics — failing this arm on a missing stub rather than on
        // anything the renderer did.
        '/api/org/models': {
          models: { l1: null, l2: null, l3: null },
          keys: [{ provider: 'anthropic', configuredAt: '2026-08-27T00:00:00.000Z' }],
          encryptionReady: true,
          catalog: [
            {
              id: 'anthropic',
              label: 'Anthropic',
              selectorPrefix: 'api:anthropic',
              credentialEnvVar: 'ANTHROPIC_API_KEY',
              suggestive: false,
              models: [
                { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5' },
                { id: 'claude-sonnet-5', label: 'Sonnet 5' },
                { id: 'claude-opus-5', label: 'Opus 5' },
              ],
            },
          ],
          operatorDefaults: {
            l1: 'api:anthropic:claude-haiku-4-5-20251001',
            l2: 'api:anthropic:claude-sonnet-5',
            l3: 'api:anthropic:claude-opus-5',
          },
          ollamaAvailable: false,
        },
      };
      const terminalPreviewPath = `/api/projects/${projectId}/runs/eeeeeeee-1111-4222-8333-ffffffffffff/preview`;
      stubs[terminalPreviewPath] = {
        availability: 'available', kind: 'node', reason: null, terminalAvailable: true,
        state: 'stopped', generation: 0, source: 'delivered', snapshotAt: null, readyAt: null,
        expiresAt: null, errorCode: null, requestedHosts: [], allowedHosts: [], blockedHosts: [],
      };
      let terminalOpenMode = null;
      let updateBuildAvailable = false;
      let updateProbes = 0;
      const accountSwitchRequests = [];
      const githubContinueRequests = [];
      const checkpointRequests = [];
      const assistantPosts = [];
      const updateShell = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      accountPage.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        // Recorded, then answered by the stub below like any other read.
        if (path === '/api/assistant' && request.method() === 'POST') assistantPosts.push(JSON.parse(request.postData() ?? 'null'));
        if (path === `${terminalPreviewPath}/open` || path === `${terminalPreviewPath}/restart`) {
          terminalOpenMode = JSON.parse(request.postData()).mode;
          stubs[terminalPreviewPath] = { ...stubs[terminalPreviewPath],
            mode: terminalOpenMode, state: 'ready', generation: 1 };
          void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
            summary: stubs[terminalPreviewPath], url: 'http://terminal-preview.localhost/fixture',
          }) });
          return;
        }
        if (new URL(request.url()).hostname === 'terminal-preview.localhost') {
          void request.respond({ status: 200, contentType: 'text/html', body: '<h1>Terminal fixture</h1>' });
          return;
        }
        if (/\/(pause|resume)$/.test(path) && request.method() === 'POST') {
          const action = path.split('/').at(-1);
          checkpointRequests.push(action);
          const original = stubs[`/api/projects/${projectId}/runs`][0];
          original.status = 'partial';
          original.checkpoint = { state: action === 'pause' ? 'paused' : 'unavailable', completed: 1, total: 2 };
          void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(original) });
          return;
        }
        if (path.endsWith('/github-access') && request.method() === 'POST') {
          githubContinueRequests.push(JSON.parse(request.postData()));
          const original = stubs[`/api/projects/${projectId}/runs`][0];
          original.githubAccess.resumedRunId = 'eeeeeeee-1111-4222-8333-ffffffffffff';
          void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(original) });
          return;
        }
        if (path === '/auth/logout' || path === '/auth/login') {
          accountSwitchRequests.push({ path, method: request.method(), search: new URL(request.url()).search });
          void request.respond({ status: 200, contentType: 'text/html', body: '<h1>Choose an account</h1>' });
          return;
        }
        if (updateBuildAvailable && path === '/' && !request.isNavigationRequest()) {
          updateProbes += 1;
          void request.respond({ status: 200, contentType: 'text/html', headers: { 'cache-control': 'no-store' },
            body: updateShell.replace(/\/assets\/index-[\w-]+\.js/, '/assets/index-update-smoke.js') });
          return;
        }
        if (/^\/api\/projects\/[^/]+\/hosting$/.test(path) && request.method() === 'GET') {
          void request.respond({ status: 200, contentType: 'application/json', headers: { 'cache-control': 'no-store' },
            body: JSON.stringify(hostingSummary) });
          return;
        }
        const hostingPost = /^\/api\/projects\/([^/]+)\/hosting\/(deploy|update|restore|stop|open)$/.exec(path);
        if (hostingPost && request.method() === 'POST') {
          hostingPosts.push({ projectId: hostingPost[1], action: hostingPost[2], body: JSON.parse(request.postData() ?? '{}') });
          releaseHostingPost = () => {
            releaseHostingPost = null;
            void request.respond({ status: 202, contentType: 'application/json', body: '{}' });
          };
          return;
        }
        if (path === `/api/compute/devices/${computeDeviceId}/projects` && request.method() === 'POST') {
          const body = JSON.parse(request.postData());
          if (body.projectId !== projectId) throw new Error('Wrong compute project grant');
          stubs[`/api/compute/projects/${projectId}`].devices[0].allowed = body.allowed;
          void request.respond({ status: 200, contentType: 'application/json', body: '{}' }); return;
        }
        if (path === `/api/compute/projects/${projectId}/target` && request.method() === 'PUT') {
          const body = JSON.parse(request.postData());
          const current = stubs[`/api/compute/projects/${projectId}`];
          if (JSON.stringify(body.expected) !== JSON.stringify(current.target)) throw new Error('Missing compute target CAS');
          current.target = body.target;
          void request.respond({ status: 200, contentType: 'application/json', body: '{}' }); return;
        }
        if (path === `/api/projects/${projectId}/deployment` && request.method() === 'PUT') {
          stubs['/api/projects'][0].deploymentDestination = JSON.parse(request.postData()).destination;
          void request.respond({ status: 200, contentType: 'application/json', body: '{}' });
          return;
        }
        if (path === `/api/projects/${projectId}/upstream` && request.method() === 'PUT') {
          stubs['/api/projects'][0].followUpstream = JSON.parse(request.postData()).followUpstream;
          void request.respond({ status: 200, contentType: 'application/json', body: '{}' });
          return;
        }
        if (path === `/api/projects/${projectId}/runs/eeeeeeee-1111-4222-8333-ffffffffffff/workspace`) {
          const file = new URL(request.url()).searchParams.get('path');
          const samples = {
            ...Object.fromEntries(Object.entries(extraPreviewFixtures).map(([path, fixture]) => [path, fixture.bytes])),
            'src/app.ts': 'export const greeting = "hello";',
            'README.md': '# Preview heading\n\n<script>parent.__previewInjected = true</script>\n\n**Rendered Markdown**',
            'table.csv': 'name,value\nAtoma,42\n',
            'document.pdf': (() => {
              const stream = '1 0 0 rg 20 20 80 80 re f';
              const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>',
                `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
              let pdf = '%PDF-1.4\n'; const offsets = [0];
              objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
              const xref = pdf.length;
              pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
              return pdf;
            })(),
            'drawing.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><script>parent.__previewInjected = true</script><rect width="40" height="40" fill="red"/></svg>',
            'sound.wav': (() => {
              const wav = Buffer.alloc(2044);
              wav.write('RIFF'); wav.writeUInt32LE(2036, 4); wav.write('WAVEfmt ', 8);
              wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
              wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32);
              wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2000, 40);
              return wav;
            })(),
            'photo.jpg': Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJgA/9k=', 'base64'),
          };
          if (file) {
            void request.respond({ status: 200, contentType: 'application/octet-stream', body: samples[file] ?? 'unknown' });
          } else void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
            runId: 'eeeeeeee-1111-4222-8333-ffffffffffff', createdAt: '2026-08-20T00:00:00.000Z', status: 'delivered',
            files: Object.entries(samples).map(([path, bytes]) => ({ path, size: Buffer.byteLength(bytes) })),
          }) });
          return;
        }
        let stub = stubs[path];
        if (path === '/api/admin/wit' && new URL(request.url()).searchParams.get('before') === 'older') {
          stub = { ...stub, nextBefore: null, receipts: [], runsScanned: 3 };
        }
        if (path === '/api/admin/wit' && holdWit) {
          releaseWit = () => {
            holdWit = false;
            releaseWit = null;
            void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(stub) });
          };
          return;
        }
        if (path === '/api/runs' && Array.isArray(stub)) stub = runIndexPageStub(stub, new URL(request.url()).searchParams);
        if (path === '/api/assistant' && stub?.conversation.projectId && !new URL(request.url()).searchParams.has('projectId')) {
          stub = { ...stub, run: null, conversation: { ...stub.conversation, projectId: null, lastRun: null, messages: [] } };
        }
        if (stub !== undefined) {
          void request.respond({
            status: 200,
            contentType: 'application/json',
            headers: { 'cache-control': 'no-store' },
            body: JSON.stringify(stub),
          });
          return;
        }
        void request.continue();
      });

      await accountPage.goto(`http://127.0.0.1:${port}/?atomaDiag=1`, { waitUntil: 'load' });
      await accountPage.waitForSelector('.gpu-ui-host[data-gpu-backend]', {
        timeout: READY_TIMEOUT_MS,
      });
      const clickAccountTarget = async (id) => {
        // Admin destinations can be below the fold now that the rail keeps
        // full-size targets. Reveal them with real wheel input before clicking.
        if (id.startsWith('nav.')) {
          for (let attempt = 0; attempt < 24; attempt++) {
            const navigation = await accountPage.evaluate((targetId) => {
              const handle = globalThis.__ATOMA_GPU__;
              const content = handle.app.stage.getChildByLabel('sidebar-scroll-content', true);
              const mask = content.parent.mask;
              // Pixi masks are non-measurable: use local geometry, as the
              // workspace-row probe does, rather than empty getBounds().
              const bounds = mask.getLocalBounds();
              const top = mask.toGlobal({ x: bounds.minX, y: bounds.minY }).y;
              const bottom = mask.toGlobal({ x: bounds.maxX, y: bounds.maxY }).y;
              // Scroll panes retain a culling margin; a recorded target can
              // still be entirely behind the mask. Require the full tile.
              const rows = handle.hitTargets().filter(row => row.id.startsWith('nav.') &&
                row.y >= top && row.y + row.height <= bottom);
              if (rows.some(row => row.id === targetId)) return { found: true };
              const row = rows[Math.floor(rows.length / 2)];
              if (!row) throw new Error('Scrollable rail has no visible destination');
              return { found: false, point: handle.projectRendererPoint(
                row.x + row.width / 2, row.y + row.height / 2) };
            }, id);
            if (navigation.found) break;
            await accountPage.mouse.move(navigation.point.x, navigation.point.y);
            await accountPage.mouse.wheel({ deltaY: attempt === 0 ? -5000 : 120 });
            await accountPage.evaluate(() => new Promise(resolve =>
              requestAnimationFrame(() => requestAnimationFrame(resolve))));
          }
        }
        // Scene assembly publishes hit targets before Pixi paints them and
        // updates the world transforms used by its event boundary. In that
        // gap a menu-row click can hit the scrim and close the menu instead.
        // Wait for an actual screen render, not a delay or an offscreen pass.
        await accountPage.evaluate((timeout) => new Promise((resolve, reject) => {
          const { app } = globalThis.__ATOMA_GPU__;
          const runner = app.renderer.runners.postrender;
          const observer = {
            postrender(options) {
              if (options.container !== app.stage || options.target !== app.renderer.view.renderTarget) return;
              runner.remove(observer);
              clearTimeout(timer);
              resolve();
            },
          };
          const timer = setTimeout(() => {
            runner.remove(observer);
            reject(new Error('account scenario: screen render never completed before click'));
          }, timeout);
          runner.add(observer);
        }), READY_TIMEOUT_MS);
        // A rendered Pixi target may still be covered by the departing cube
        // snapshot. Wait for the actual interactive canvas at the click point.
        const spotHandle = await accountPage.waitForFunction((targetId) => {
          const handle = globalThis.__ATOMA_GPU__;
          const row = handle?.hitTargets().find((entry) => entry.id === targetId);
          if (!row || !handle.projectRendererPoint) return null;
          // A project row is opened by its NAME line: stacked on a narrow
          // panel, its centre is the repository link's own line.
          const rowY = targetId.startsWith('project.select.') ? Math.min(row.height / 2, 14) : row.height / 2;
          for (const fraction of [0.5, 0.7, 0.85, 0.95]) {
            const projected = handle.projectRendererPoint(
              row.x + row.width * fraction,
              row.y + rowY
            );
            if (
              projected.x < 1 || projected.x > window.innerWidth - 1 ||
              projected.y < 1 || projected.y > window.innerHeight - 1
            ) continue;
            const top = document.elementFromPoint(projected.x, projected.y);
            if (!top?.classList.contains('gpu-ui-canvas')) continue;

            return {
              ...projected,
              target: row,
              screen: { width: handle.app.screen.width, height: handle.app.screen.height },
              dom: { tag: top.tagName, className: String(top.className ?? '') },
            };
          }
          return null;
        }, { timeout: READY_TIMEOUT_MS }, id).catch(async (error) => {
          const diagnostic = await accountPage.evaluate((targetId) => {
            const handle = globalThis.__ATOMA_GPU__;
            const row = handle?.hitTargets().find(entry => entry.id === targetId);
            if (!row) return { targetId, missing: true };
            const point = handle.projectRendererPoint(row.x + row.width / 2, row.y + row.height / 2);
            const top = document.elementFromPoint(point.x, point.y);
            return { row, point, viewport: [window.innerWidth, window.innerHeight],
              top: top ? { tag: top.tagName, className: String(top.className ?? '') } : null };
          }, id);
          throw new Error(`account target not clickable: ${JSON.stringify(diagnostic)}`, { cause: error });
        });
        const spot = await spotHandle.jsonValue();
        await spotHandle.dispose();
        if (!spot) throw new Error(`account scenario: hit target ${id} not found`);
        await accountPage.mouse.move(spot.x, spot.y);
        await accountPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await accountPage.mouse.click(spot.x, spot.y);
        return spot;
      };
      // A reload lands where the fragment says. Once a project is open, the
      // deep link reopens it directly: there is no row to click, and the
      // project's own tabs are what the page must show.
      const reopenProjectByDeepLink = async (describe) => {
        const expectedHash = new URL(accountPage.url()).hash;
        await accountPage.reload({ waitUntil: 'load' });
        await passArrivalGate(accountPage);
        const hash = new URL(accountPage.url()).hash;
        if (hash !== expectedHash) {
          throw new Error(`${describe}: reload lost the project deep link (${hash || 'no fragment'})`);
        }
        await waitForHitTarget(accountPage, 'project.section.preview', `${describe}: not reopened by its deep link`);
        // These scenarios continue in the guide; reload preserves the tab,
        // so returning to the conversation is now an explicit navigation.
        await clickAccountTarget('project.section.conversation');
      };
      const targetIds = () =>
        accountPage.evaluate(() =>
          globalThis.__ATOMA_GPU__.hitTargets().map((entry) => entry.id)
        );

      // The welcome scene needs to be built before its control can be hit;
      // the GL path through `welcome.continue` is already proven by the anchor
      // arm above, so this one goes through the a11y bridge and spends its
      // budget on the account surface instead.
      await accountPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 900)));
      await passArrivalGate(accountPage);
      await accountPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 900)));

      // An organisation that already has projects opens Projects with the
      // creation card folded (owner, 2026-10-25): its heading toggle is the
      // one way in, so the scenario opens it as a person would.
      const openCreationCard = async () => {
        await accountPage.waitForSelector('.gpu-project-mcp-toggle', { visible: true });
        if (await accountPage.$('.gpu-project-mcp-toggle[aria-expanded="true"]')) return;
        // A view change paints a departing cube snapshot over the page for a
        // moment: click only once the toggle itself is under the pointer.
        await accountPage.waitForFunction(() => {
          const node = document.querySelector('.gpu-project-mcp-toggle'); const box = node?.getBoundingClientRect();
          if (!node || !box?.width) return null;
          const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          const top = document.elementFromPoint(point.x, point.y);
          return top === node || node.contains(top) ? point : null;
        }, { timeout: READY_TIMEOUT_MS });
        await accountPage.locator('.gpu-project-mcp-toggle').click();
        await accountPage.waitForSelector('.gpu-project-mcp-toggle[aria-expanded="true"]');
      };
      const clickExternalAgent = async () => {
        await waitForSceneCamera(accountPage, 'focus');
        await accountPage.waitForSelector('.gpu-project-mcp-own-agent > summary', { visible: true });
        const point = await accountPage.evaluate(() => {
          const panel = document.querySelector('.gpu-project-mcp');
          const box = panel.getBoundingClientRect();
          const summary = panel.querySelector('.gpu-project-mcp-own-agent > summary').getBoundingClientRect();
          return summary.bottom <= box.bottom && summary.top >= box.top ? null
            : { x: box.x + box.width / 2, y: box.bottom - 24 };
        });
        if (point) {
          await accountPage.mouse.move(point.x, point.y);
          await accountPage.mouse.wheel({ deltaY: 10000 });
          await accountPage.waitForFunction(() => {
            const panel = document.querySelector('.gpu-project-mcp').getBoundingClientRect();
            const summary = document.querySelector('.gpu-project-mcp-own-agent > summary').getBoundingClientRect();
            return summary.top >= panel.top && summary.bottom <= panel.bottom;
          });
        }
        await accountPage.locator('.gpu-project-mcp-own-agent > summary').click();
      };
      // An owner starts in the conversation. The external-agent disclosure
      // opens the MCP connection panel, then the reader can return to the list.
      await openCreationCard();
      await accountPage.waitForSelector('.gpu-assistant textarea:not([disabled])', { visible: true });
      await accountPage.click('.gpu-project-mcp-own-agent > summary');
      await accountPage.waitForSelector('.gpu-project-mcp-own-agent[open] .gpu-project-mcp-actions button', { visible: true });
      if (await accountPage.$('input[aria-label="Project name"], textarea[aria-label="Run prompt"]')) {
        throw new Error('Projects still exposes direct Web project or run fields');
      }
      accountStage = 'mcp-guide';
      await accountPage.evaluate(() => {
        const button = [...document.querySelectorAll('.gpu-project-mcp-actions button')]
          .find(node => node.textContent === 'Connect your agent');
        if (!(button instanceof HTMLButtonElement)) throw new Error('MCP connection action missing');
        button.click();
      });
      await accountPage.waitForSelector('#settings-tab-mcp[aria-selected="true"]');
      await accountPage.evaluate(() => {
        const tab = [...document.querySelectorAll('[role="tab"]')]
          .find(node => node.textContent === 'Projects');
        if (!(tab instanceof HTMLButtonElement)) throw new Error('Projects tab missing after MCP setup');
        tab.click();
      });
      await accountPage.waitForSelector('.gpu-project-mcp');
      console.log('Projects MCP guide ok: direct forms absent, setup tab opened');
      // An authorization for this principal and organisation must remove the
      // setup action when the browser regains focus, then stay removed after
      // reload. It must leave the owner's conversation open and usable.
      stubs['/api/tokens'].tokens = [{
        tokenId: 'mcp-connected-org-a',
        orgId: 'org-a',
        orgName: 'Analytical Engines',
        label: 'OAuth: Codex',
        createdAt: '2026-08-20T00:00:00.000Z',
        lastUsedAt: '2026-08-20T00:01:00.000Z',
        revokedAt: null,
      }];
      const otherTab = await browser.newPage();
      await otherTab.bringToFront();
      await accountPage.bringToFront();
      await otherTab.close();
      const connectedGuideState = (assistantExpected) => {
        const guide = document.querySelector('.gpu-project-mcp');
        const content = guide?.querySelector('#project-mcp-content');
        const assistant = guide?.querySelector('.gpu-assistant');
        const composer = assistant?.querySelector('textarea');
        const correctLayout = assistantExpected
          ? assistant && content && !content.hidden && composer instanceof HTMLTextAreaElement &&
            !composer.disabled && composer.getClientRects().length > 0
          : !assistant && content?.hidden;
        return guide && correctLayout &&
          guide.querySelector('.gpu-project-mcp-toggle')?.getAttribute('aria-expanded') === String(assistantExpected) &&
          [...guide.querySelectorAll('button')].some((button) => button.textContent === 'Copy request') &&
          ![...guide.querySelectorAll('button')].some((button) => button.textContent === 'Connect your agent') &&
          guide.querySelector('.gpu-project-mcp-connection')?.textContent ===
            'Atoma MCP connected for this organisation. Your agent is ready to work.';
      };
      // With projects, the creation card is folded on arrival and folds again
      // when the organisation's agent connection changes (owner, 2026-10-25).
      // Wait for the connection to be read, then open the card the person's
      // way and prove the conversation in it is usable.
      const openConnectedGuide = async () => {
        await accountPage.waitForFunction(() => document.querySelector('.gpu-project-mcp .gpu-project-mcp-connection')?.textContent ===
          'Atoma MCP connected for this organisation. Your agent is ready to work.', { timeout: READY_TIMEOUT_MS });
        await openCreationCard();
        await accountPage.waitForFunction(connectedGuideState, { timeout: READY_TIMEOUT_MS }, true);
      };
      await openConnectedGuide();
      await accountPage.reload({ waitUntil: 'load' });
      await passArrivalGate(accountPage);
      await openConnectedGuide();
      await accountPage.click('.gpu-project-mcp-own-agent > summary');
      await accountPage.waitForSelector('.gpu-project-mcp-own-agent[open] .gpu-project-mcp-connection', { visible: true });
      await accountPage.click('.gpu-project-mcp-own-agent > summary');
      await openConnectedGuide();
      console.log('Projects connected MCP access ok: owner conversation reopens usable after focus and reload; external guide remains reachable');

      // A viewer has no assistant: its standalone guide still folds once
      // connected. Restore the owner before continuing the account scenario.
      const ownerAuth = stubs['/auth/whoami'];
      const ownerOrg = stubs['/api/org'];
      stubs['/auth/whoami'] = {
        ...ownerAuth, role: 'org:viewer',
        activeOrganisation: { ...ownerAuth.activeOrganisation, role: 'org:viewer' },
        organisations: ownerAuth.organisations.map(org => org.id === 'org-a' ? { ...org, role: 'org:viewer' } : org),
      };
      stubs['/api/org'] = {
        ...ownerOrg, viewerRole: 'org:viewer',
        members: ownerOrg.members.map(member => member.principalId === principalId ? { ...member, role: 'org:viewer' } : member),
      };
      await accountPage.reload({ waitUntil: 'load' });
      await passArrivalGate(accountPage);
      await accountPage.waitForFunction(connectedGuideState, { timeout: READY_TIMEOUT_MS }, false);
      console.log('Projects connected MCP access ok: viewer guide without assistant remains collapsed');
      stubs['/auth/whoami'] = ownerAuth;
      stubs['/api/org'] = ownerOrg;
      await accountPage.reload({ waitUntil: 'load' });
      await passArrivalGate(accountPage);
      await openConnectedGuide();
      // Return to the project list with the creation form folded. The form
      // keeps its natural height and can occupy the narrow viewport by itself.
      await accountPage.locator('.gpu-project-mcp-toggle').click();
      await accountPage.waitForSelector('.gpu-project-mcp-toggle[aria-expanded="false"]');
      accountStage = 'project-selection';

      // Real Pixi metrics, at the width that exposed the regression: a
      // character-count estimate is not enough for wide proportional glyphs.
      // Project metadata and a long run error must be one line AND fit their
      // declared column after Pixi has measured the actual font.
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await accountPage.waitForFunction(
        (targetId) => {
          const handle = globalThis.__ATOMA_GPU__;
          const row = handle?.hitTargets().find((entry) => entry.id === targetId);
          return Math.abs((handle?.app.screen.width ?? 0) - window.innerWidth) < 1 &&
            row !== undefined && row.x + row.width <= handle.app.screen.width;
        },
        { timeout: READY_TIMEOUT_MS },
        `project.select.${projectId}`
      );
      await waitForHitTarget(
        accountPage,
        `project.select.${projectId}`,
        `account scenario: project row ${projectId} never rendered`
      );
      // A row click is a store navigation: the document must stay, and the
      // deep link (the fragment) must name the project it opened.
      const accountUrlBeforeProjectClick = new URL(accountPage.url());
      await clickAccountTarget(`project.select.${projectId}`);
      await new Promise((resolve) => setTimeout(resolve, 900));
      const accountUrlAfterProjectClick = new URL(accountPage.url());
      accountUrlBeforeProjectClick.hash = '';
      const expectedProjectHash = `#/projects/${encodeURIComponent(projectId)}`;
      if (
        accountUrlAfterProjectClick.hash !== expectedProjectHash ||
        `${accountUrlAfterProjectClick.origin}${accountUrlAfterProjectClick.pathname}${accountUrlAfterProjectClick.search}` !==
          accountUrlBeforeProjectClick.href
      ) {
        throw new Error(
          `account scenario: project-row click navigated ${accountUrlBeforeProjectClick.href} -> ${accountUrlAfterProjectClick.href}; expected ${accountUrlBeforeProjectClick.href}${expectedProjectHash}`
        );
      }
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await accountPage.waitForFunction(() => Math.abs(globalThis.__ATOMA_GPU__.app.screen.width - window.innerWidth) < 1);
      await waitForHitTarget(accountPage, 'project.section.preview', 'Project preview tab missing');
      const assertProjectRepository = async section => {
        const targetId = `project.repository.${projectId}`;
        await waitForHitTarget(accountPage, targetId, `Repository missing from ${section}`);
        await accountPage.evaluate(() => {
          window.__projectRepositoryOpened = null;
          window.__projectRepositoryOriginalOpen = window.open;
          window.open = (url, target, features) => {
            window.__projectRepositoryOpened = { url, target, features };
            return null;
          };
        });
        try {
          await clickAccountTarget(targetId);
          const opened = await accountPage.evaluate(() => window.__projectRepositoryOpened);
          if (opened?.url !== stubs['/api/projects'][0].repositoryUrl || opened.features !== 'noopener,noreferrer') {
            throw new Error(`Repository click failed in ${section}: ${JSON.stringify(opened)}`);
          }
        } finally {
          await accountPage.evaluate(() => { window.open = window.__projectRepositoryOriginalOpen; });
        }
      };
      await assertProjectRepository('Continue this project');
      // Returning to a project after completion must expose delivery and the
      // explicit GitHub action, without another chat/model request.
      const originalAssistant = stubs['/api/assistant'];
      const deliveryRunId = 'eeeeeeee-1111-4222-8333-ffffffffffff';
      const reviewPath = `/api/projects/${projectId}/runs/${deliveryRunId}/review`;
      const deliveredRun = { projectId, runId: deliveryRunId, status: 'delivered', costUsd: 0.22, traceId: 'trace-delivered', error: null,
        endedAt: '2026-10-12T03:40:00.000Z' };
      stubs['/api/assistant'] = { ...originalAssistant,
        run: deliveredRun, awaiting: deliveredRun,
        // The project's runs told in the log: one from an agent, one from a teammate's terminal (2026-10-26).
        activity: [
          { runId: deliveryRunId, projectId, title: 'Deliver the app', goalExcerpt: 'Deliver the app', status: 'delivered',
            createdAt: '2026-10-12T03:19:18.000Z', endedAt: '2026-10-12T03:40:00.000Z', costUsd: 0.22, requestedByName: 'Owner', mine: true,
            requestedVia: { door: 'conversation' }, continuation: false, comparison: false, acceptedAt: null, publicationStatus: null, traceId: 'trace-delivered' },
          { runId: '0f3c1b2a-4d5e-4f60-8a7b-9c0d1e2f3a4b', projectId, title: 'First version of the board', goalExcerpt: 'Build a first version of the board with columns and cards that can be moved between them',
            status: 'failed', createdAt: '2026-10-11T08:00:00.000Z', endedAt: '2026-10-11T08:25:00.000Z', costUsd: 0.31, requestedByName: 'Sam Rivera', mine: false,
            requestedVia: { door: 'mcp', client: 'claude-code' }, continuation: false, comparison: false, acceptedAt: null, publicationStatus: null, traceId: null },
        ],
        conversation: { ...originalAssistant.conversation, projectId,
          lastRun: { projectId, runId: deliveryRunId }, messages: [
            { role: 'user', text: 'Please deliver the app with a readable activity history.', at: '2026-10-12T03:19:16.000Z' },
            { role: 'assistant', text: 'The **delivery** and its verification will appear here.', at: '2026-10-12T03:19:17.000Z' },
            { role: 'receipt', text: 'assistant.runStarted', at: '2026-10-12T03:19:18.000Z', run: { projectId, runId: deliveryRunId } },
          ] },
      };
      stubs[reviewPath] = {
        run: { projectId, projectRunId: deliveryRunId, goal: 'Deliver the app', status: 'delivered', artifactManifestHash: 'a'.repeat(64) },
        acceptedReferenceRunId: null, delivery: 'files', filesState: 'available',
        files: { projectId, runId: deliveryRunId, status: 'delivered', files: [{ path: 'index.html', size: 10 }], total: 1, nextOffset: null },
        comparison: null, comparisonState: 'no_recorded_base',
        verification: { stage: 'finished', message: 'Run delivered.', source: 'trace', evidence: 'available',
          lastActivityAt: null, criteria: [], criteriaTruncated: false, acceptanceApproved: true },
        clientAcceptance: null, publicationStatus: null, canRequestAcceptance: true, canRetryPublication: false,
        untrusted: true, bytes: 'not-revalidated', nextSteps: [], note: 'Saved evidence only.',
      };
      // At desktop width the repository link occupies the row centre; use
      // the same stacked project target as the selection arm above.
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await reopenProjectByDeepLink('Delivery project missing after reload');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await accountPage.waitForSelector('.gpu-assistant-result', { visible: true }).catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-assistant-delivery-failure.png' });
        throw new Error(JSON.stringify({ diagnostics: accountDiagnostics,
          state: await accountPage.evaluate(() => ({ text: document.body.innerText.slice(-5000),
            requests: performance.getEntriesByType('resource').filter(entry => entry.name.includes('/api/assistant')).map(entry => entry.name) })) }), { cause: error });
      });
      // Resize animates the camera and changes the log's available height.
      // Native endpoint checks must start after its final layout is painted.
      await waitForSceneCamera(accountPage, 'focus');
      await accountPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await accountPage.waitForFunction(() => [...document.querySelectorAll('.gpu-assistant-result button')]
        .some(button => button.textContent === 'Accept this result'));
      await accountPage.evaluate(() => [...document.querySelectorAll('.gpu-assistant-result button')]
        .find(button => button.textContent === 'Accept this result').click());
      await accountPage.waitForSelector('#assistant-delivery-review', { visible: true });
      await accountPage.type('#assistant-delivery-review', 'Tested the delivered app.');
      await accountPage.screenshot({ path: '/tmp/atoma-assistant-delivery-review.png' });
      const reviewLayout = await accountPage.$eval('.gpu-assistant-result', element => {
        const log = element.closest('.gpu-assistant-log');
        return { fits: element.scrollWidth <= element.clientWidth, logFits: log.scrollWidth <= log.clientWidth };
      });
      if (!reviewLayout.fits || !reviewLayout.logFits) throw new Error('Delivery review overflows the conversation');
      const chatStyles = await accountPage.evaluate(() => {
        const sizes = [...document.querySelectorAll('.gpu-assistant-message p')]
          .map(node => ({ text: node.textContent.slice(0,60), size: getComputedStyle(node).fontSize,
            lineHeight: getComputedStyle(node).lineHeight }));
        const log = document.querySelector('.gpu-assistant-log');
        const frame = log.closest('.gpu-assistant-log-frame');
        const shadow = getComputedStyle(frame, '::before');
        const bar = getComputedStyle(log, '::-webkit-scrollbar');
        return { sizes, scrollbar: getComputedStyle(log).scrollbarWidth, barDisplay: bar.display,
          gradient: shadow.backgroundImage, shadowEvents: shadow.pointerEvents,
          overflowing: log.scrollHeight > log.clientHeight };
      });
      if (!chatStyles.sizes.length || chatStyles.sizes.some(row => row.size !== '16px' || row.lineHeight !== '24px') ||
          chatStyles.scrollbar !== 'none' || chatStyles.barDisplay !== 'none' ||
          !chatStyles.gradient.startsWith('radial-gradient(') || chatStyles.shadowEvents !== 'none' || !chatStyles.overflowing) {
        throw new Error(`Inconsistent conversation typography or scroll cues: ${JSON.stringify(chatStyles)}`);
      }
      const expectChatEdges = async (top, bottom) => {
        await accountPage.waitForFunction(({ top, bottom }) => {
          const frame = document.querySelector('.gpu-assistant-log-frame');
          return getComputedStyle(frame, '::before').opacity === (top ? '1' : '0') &&
            getComputedStyle(frame, '::after').opacity === (bottom ? '1' : '0');
        }, {}, { top, bottom }).catch(async error => {
          const state = await accountPage.evaluate(() => {
            const log = document.querySelector('.gpu-assistant-log');
            const frame = log.closest('.gpu-assistant-log-frame');
            return { top: log.scrollTop, height: log.clientHeight, total: log.scrollHeight,
              cueTop: getComputedStyle(frame, '::before').opacity, cueBottom: getComputedStyle(frame, '::after').opacity };
          });
          await accountPage.screenshot({ path: '/tmp/atoma-chat-edge-failure.png' });
          throw new Error(`Conversation edge cues expected ${top}/${bottom}: ${JSON.stringify(state)}`, { cause: error });
        });
        // Chrome can report the endpoint before its native key-scroll
        // animation has finished. Paint it before sending the opposite key.
        await accountPage.evaluate(() => new Promise(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))));
      };
      const maximum = await accountPage.$eval('.gpu-assistant-log', log => log.scrollHeight - log.clientHeight);
      for (const [deltaY, top, bottom, state] of [
        [-10000, false, true, 'top'], [maximum / 2, true, true, 'middle'], [10000, true, false, 'bottom'],
      ]) {
        await accountPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const chatPoint = await accountPage.$eval('.gpu-assistant-log', log => {
          const rect = log.getBoundingClientRect();
          // Stay in the log's padding rather than a nested textarea or code pane.
          return { x: rect.right - 24, y: rect.y + rect.height / 2 };
        });
        await accountPage.mouse.move(chatPoint.x, chatPoint.y);
        await accountPage.mouse.wheel({ deltaY });
        await accountPage.waitForFunction(direction => {
          const log = document.querySelector('.gpu-assistant-log');
          return direction < 0 ? log.scrollTop <= 1 : direction >= 10000
            ? Math.abs(log.scrollHeight - log.clientHeight - log.scrollTop) < 1
            : log.scrollTop > 1 && log.scrollTop < log.scrollHeight - log.clientHeight - 1;
        }, {}, deltaY).catch(async error => {
          await accountPage.screenshot({ path: '/tmp/atoma-chat-scroll-failure.png' });
          const state = await accountPage.evaluate(point => {
            const log = document.querySelector('.gpu-assistant-log');
            return { top: log.scrollTop, height: log.clientHeight, scrollHeight: log.scrollHeight,
              target: document.elementFromPoint(point.x, point.y)?.outerHTML.slice(0,500), point };
          }, chatPoint);
          throw new Error(`Chat native scroll failed: ${JSON.stringify(state)}`, { cause: error });
        });
        await expectChatEdges(top, bottom);
        await accountPage.screenshot({ path: `/tmp/atoma-chat-shadows-${state}.png` });
      }
      await accountPage.focus('.gpu-assistant-log');
      await accountPage.keyboard.press('Home');
      await expectChatEdges(false, true);
      await accountPage.keyboard.press('End');
      await expectChatEdges(true, false);
      // Resize the real layout until this conversation fits. ResizeObserver
      // must remove both cues without a wheel event, then restore them.
      const chatViewport = accountPage.viewport();
      await accountPage.setViewport({ width: 1280, height: 2000, deviceScaleFactor: 1 });
      await waitForSceneCamera(accountPage, 'focus');
      await accountPage.waitForFunction(() => {
        const log = document.querySelector('.gpu-assistant-log');
        return log.clientHeight > 0 && log.scrollHeight - log.clientHeight <= 1;
      });
      await expectChatEdges(false, false);
      await accountPage.screenshot({ path: '/tmp/atoma-chat-shadows-fitting.png' });
      await accountPage.setViewport(chatViewport);
      await waitForSceneCamera(accountPage, 'focus');
      await accountPage.waitForFunction(() => {
        const log = document.querySelector('.gpu-assistant-log');
        return log.clientHeight > 0 && log.scrollHeight - log.clientHeight > 1;
      });
      await accountPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await accountPage.focus('.gpu-assistant-log');
      await accountPage.keyboard.press('End');
      await expectChatEdges(true, false);
      console.log('Assistant scroll cues: hidden scrollbar; native wheel and keyboard; top/middle/bottom shadows; none when content fits');
      const narration = await accountPage.$$eval('.gpu-assistant-message--activity', nodes => nodes.map(node => node.textContent));
      if (!narration.some(text => text.includes('Sam Rivera, from Claude Code')) || !narration.some(text => text.includes('The work did not complete'))) {
        throw new Error(`Project runs are not narrated in the conversation: ${JSON.stringify(narration)}`);
      }
      if (!await accountPage.$('.gpu-assistant-run--review')) throw new Error('The result awaiting acceptance has no banner');
      // Its receipt already tells the run this conversation started: never a second line.
      if (narration.some(text => text.includes('from this conversation'))) throw new Error('A run started here is told twice');
      await clickAccountTarget('project.section.runs');
      await clickAccountTarget('project.section.conversation');
      if (await accountPage.$eval('#assistant-delivery-review', element => element.value) !== 'Tested the delivered app.') {
        throw new Error('Switching project tabs lost the delivery review');
      }
      stubs['/api/assistant'] = originalAssistant;
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await reopenProjectByDeepLink('Project missing after delivery review');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      console.log('Assistant delivery ok: completion and explicit GitHub review survive project re-entry');
      // A proposal that reads earlier runs lists them on its card, inside the
      // guide's frame, and Approve echoes back exactly the list it displayed.
      const readRunIds = ['eeeeeeee-1111-4222-8333-ffffffffffff', 'ffffffff-1111-4222-8333-000000000000'];
      const projectRunsPath = `/api/projects/${projectId}/runs`;
      stubs[projectRunsPath][1].title = 'Deliver the smoke app';
      stubs['/api/assistant'] = { ...originalAssistant,
        conversation: { ...originalAssistant.conversation, id: '7019a7f7-680f-4725-9a9b-5edca21730ec', projectId, version: 7,
          messages: [{ role: 'assistant', text: 'Restore README.md from the delivered run.', at: '2026-10-17T10:00:00.000Z' }],
          proposal: { id: '6019a7f7-680f-4725-9a9b-5edca21730eb', state: 'pending', projectName: 'Wide Glyph Project',
            action: { kind: 'start_run', projectId, goal: 'Restore README.md to the bytes of the delivered run.',
              acceptanceCriteria: ['README.md matches the delivered run byte for byte'], readRunIds } } },
      };
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await reopenProjectByDeepLink('Read-runs proposal missing after reload');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await accountPage.waitForFunction(() => document.querySelector('.gpu-assistant-read-runs li')?.textContent?.includes('Deliver the smoke app'),
        { timeout: READY_TIMEOUT_MS }).catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-assistant-read-runs-failure.png' });
        throw new Error(await accountPage.evaluate(() => document.body.innerText.slice(-4000)), { cause: error });
      });
      const readRunsCard = await accountPage.evaluate(() => {
        const card = document.querySelector('.gpu-assistant-proposal');
        const log = card.closest('.gpu-assistant-log');
        const guide = card.closest('.gpu-project-mcp');
        log.scrollTop = log.scrollHeight;
        const button = [...card.querySelectorAll('button')].find(node => node.textContent === 'Approve and start run');
        const [logBox, guideBox, buttonBox] = [log, guide, button].map(node => node.getBoundingClientRect());
        return { items: [...card.querySelectorAll('.gpu-assistant-read-runs li')].map(item => item.textContent),
          fits: card.scrollWidth <= card.clientWidth && log.scrollWidth <= log.clientWidth,
          // The guide's measured height holds the log, and the log scrolls the whole card, Approve included, into view.
          inGuide: logBox.top >= guideBox.top - 1 && logBox.bottom <= guideBox.bottom + 1,
          reachable: buttonBox.top >= logBox.top - 1 && buttonBox.bottom <= logBox.bottom + 1 };
      });
      // The host's facts first, the model-written title last in quotes; a run the list does not hold shows by its id alone.
      if (readRunsCard.items.length !== 2 || !/^Run #1 eeeeeeee · delivered · .+ · “Deliver the smoke app”$/.test(readRunsCard.items[0])
        || readRunsCard.items[1] !== 'ffffffff') throw new Error(`Read-runs card lists ${JSON.stringify(readRunsCard.items)}`);
      // Review 2026-12-10: a read run the client can only see as an id is not approvable.
      const unnamed = await accountPage.evaluate(() => {
        const card = document.querySelector('.gpu-assistant-proposal');
        const button = [...card.querySelectorAll('button')].find(node => node.textContent === 'Approve and start run');
        return { disabled: button.disabled, said: card.textContent.includes('could not be loaded') };
      });
      if (!unnamed.disabled || !unnamed.said) throw new Error(`An unnamed read run was approvable: ${JSON.stringify(unnamed)}`);
      stubs[projectRunsPath].push({ ...stubs[projectRunsPath][1], projectRunId: readRunIds[1], title: 'Second delivered run' });
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await reopenProjectByDeepLink('Read-runs proposal missing after its runs were listed');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await accountPage.waitForFunction(() => [...document.querySelectorAll('.gpu-assistant-proposal button')]
        .some(button => button.textContent === 'Approve and start run' && !button.disabled), { timeout: READY_TIMEOUT_MS });
      if (!readRunsCard.fits || !readRunsCard.inGuide || !readRunsCard.reachable) {
        await accountPage.screenshot({ path: '/tmp/atoma-assistant-read-runs-failure.png' });
        throw new Error(`Read-runs card layout: ${JSON.stringify(readRunsCard)}`);
      }
      await accountPage.screenshot({ path: '/tmp/atoma-assistant-read-runs.png' });
      assistantPosts.length = 0;
      await accountPage.evaluate(() => [...document.querySelectorAll('.gpu-assistant-proposal button')]
        .find(button => button.textContent === 'Approve and start run').click());
      const deadline = Date.now() + READY_TIMEOUT_MS;
      while (!assistantPosts.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      const confirmation = assistantPosts[0];
      if (confirmation?.kind !== 'confirm' || JSON.stringify(confirmation.readRunIds) !== JSON.stringify(readRunIds)) {
        throw new Error(`Approve did not echo the displayed read runs: ${JSON.stringify(assistantPosts)}`);
      }
      stubs[projectRunsPath].pop();
      delete stubs[projectRunsPath][1].title;
      stubs['/api/assistant'] = originalAssistant;
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await reopenProjectByDeepLink('Project missing after the read-runs proposal');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      console.log('Assistant read runs ok: the card lists titled and unknown runs inside the guide, and Approve echoes them');
      await clickAccountTarget('project.section.runs');
      await assertProjectRepository('Runs');
      await clickAccountTarget('project.section.preview');
      await accountPage.waitForSelector('.gpu-project-preview iframe').catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-preview-tab-failure.png' });
        throw new Error(await accountPage.evaluate(() => document.body.innerText.slice(-4000)), { cause: error });
      });
      if (terminalOpenMode !== 'app') throw new Error('Project tab did not open the latest delivered app');
      if (await accountPage.$('.gpu-preview-backdrop')) throw new Error('Project preview opened as a modal');
      if (await accountPage.$eval('.gpu-scene-host', node => node.inert)) throw new Error('Preview tab made its sibling tabs inert');
      await assertProjectRepository('Preview app');
      await accountPage.screenshot({ path: '/tmp/atoma-project-preview-tab.png' });
      const terminalChoice = await accountPage.$('.gpu-project-preview .gpu-preview-actions button');
      if (!terminalChoice || await terminalChoice.evaluate(node => node.textContent.trim()) !== 'Test in terminal') throw new Error('Application preview has no separate terminal action');
      await terminalChoice.click();
      await accountPage.waitForFunction(() => document.querySelector('.gpu-preview-warning')?.textContent.includes('temporary copy'));
      if (terminalOpenMode !== 'terminal') throw new Error('Explicit terminal action did not request terminal mode');
      const appChoice = await accountPage.$('.gpu-project-preview .gpu-preview-actions button');
      if (!appChoice || await appChoice.evaluate(node => node.textContent.trim()) !== 'Preview app') throw new Error('Terminal has no separate application action');
      await appChoice.click();
      await accountPage.waitForFunction(() => !document.querySelector('.gpu-preview-warning')?.textContent.includes('temporary copy'));
      if (terminalOpenMode !== 'app') throw new Error('Explicit application action reopened the terminal');

      await clickAccountTarget('project.section.files');
      await accountPage.waitForFunction(() => !document.querySelector('.gpu-preview-frame'));
      await waitForHitTarget(accountPage, 'workspace.path.README.md', 'Files scene did not replace the preview');
      await assertProjectRepository('Files');
      await clickAccountTarget('project.section.preview');
      await accountPage.waitForSelector('.gpu-project-preview iframe').catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-preview-tab-reopen-failure.png' });
        throw new Error(await accountPage.evaluate(() => JSON.stringify({ text: document.body.innerText.slice(-4000),
          tabs: [...document.querySelectorAll('[role=tab]')].map(tab => [tab.textContent, tab.getAttribute('aria-selected')]) })), { cause: error });
      });
      await clickAccountTarget('project.section.result');
      await accountPage.waitForFunction(() => !document.querySelector('.gpu-preview-frame'));
      await waitForHitTarget(accountPage, 'result.details', 'Latest result scene did not replace the preview');
      await assertProjectRepository('Latest delivered results');
      await clickAccountTarget('project.section.conversation');
      // The departing cube face contains an inert copy of the guide. Wait
      // until it is removed before querying and clicking native controls.
      await accountPage.waitForFunction(() => document.querySelector('.gpu-cube')?.dataset.cubeTurn === 'idle');
      await accountPage.waitForSelector('.gpu-project-mcp-own-agent > summary', { visible: true });
      await accountPage.click('.gpu-project-mcp-own-agent > summary').catch(async error => {
        const state = await accountPage.evaluate(() => {
          const box = node => {
            if (!node) return null;
            const rect = node.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
              hidden: node.hidden, display: getComputedStyle(node).display };
          };
          return { viewport: [window.innerWidth, window.innerHeight], cube: document.querySelector('.gpu-cube')?.dataset.cubeTurn,
            summaries: [...document.querySelectorAll('.gpu-project-mcp-own-agent > summary')].map(box),
            guide: box(document.querySelector('.gpu-project-mcp')), assistant: box(document.querySelector('.gpu-assistant')),
            log: box(document.querySelector('.gpu-assistant-log')), frame: box(document.querySelector('.gpu-assistant-log-frame')) };
        });
        await accountPage.screenshot({ path: '/tmp/atoma-chat-guide-click-failure.png' });
        throw new Error(`Conversation guide unreachable: ${JSON.stringify(state)}`, { cause: error });
      });
      await accountPage.waitForSelector('.gpu-project-mcp-own-agent[open] .gpu-project-mcp-actions input[type="checkbox"]', { visible: true });
      console.log('Project repository ok: real canvas link remains clickable in all five tabs');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      const settingsNotification = await accountPage.$('.gpu-push-prompt-actions button:last-child');
      if (settingsNotification) await settingsNotification.click();
      console.log('Project Preview tab ok: hosted preview -> Files; inline frame closes and reopens with a fresh claim');
      await clickAccountTarget('project.section.settings');
      await waitForHitTarget(accountPage, 'deployment.choose.atoma', 'Deployment settings did not render').catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-deployment-settings-failure.png' });
        throw new Error(await accountPage.evaluate(() => JSON.stringify({ text: document.body.innerText.slice(-4500), targets: globalThis.__ATOMA_GPU__?.hitTargets().map(row => row.id) })), { cause: error });
      });
      // Project tabs are destinations: drive their real Pixi controls and
      // verify the URL, browser traversal, and a fresh page on the deep link.
      for (const section of ['runs', 'preview', 'files', 'result', 'settings', 'conversation']) {
        await clickAccountTarget(`project.section.${section}`);
        const expectedHash = `${expectedProjectHash}${section === 'conversation' ? '' : `/${section}`}`;
        await accountPage.waitForFunction(hash => location.hash === hash, {}, expectedHash);
        await accountPage.waitForFunction(tab =>
          document.querySelector(`#project-tab-${tab}`)?.getAttribute('aria-selected') === 'true', {}, section);
      }
      await accountPage.goBack();
      await accountPage.waitForFunction(() =>
        location.hash.endsWith('/settings') && document.querySelector('#project-tab-settings')?.getAttribute('aria-selected') === 'true');
      await accountPage.goForward();
      await accountPage.waitForFunction(() =>
        document.querySelector('#project-tab-conversation')?.getAttribute('aria-selected') === 'true');
      await clickAccountTarget('project.section.settings');
      await accountPage.reload({ waitUntil: 'load' });
      await passArrivalGate(accountPage);
      await waitForHitTarget(accountPage, 'deployment.choose.atoma', 'Project settings deep link did not survive reload');
      await accountPage.waitForFunction(() =>
        location.hash.endsWith('/settings') && document.querySelector('#project-tab-settings')?.getAttribute('aria-selected') === 'true');
      console.log('Project tab routes ok: all six Pixi controls, Back/Forward and reload');
      await clickAccountTarget('deployment.choose.atoma');
      await accountPage.waitForFunction(() => document.querySelector('input[name="deployment-destination"][aria-describedby="deployment-description-atoma"]')?.checked);
      if (stubs['/api/projects'][0].deploymentDestination) throw new Error('Selecting a destination saved without confirmation');
      await accountPage.screenshot({ path: '/tmp/atoma-project-deployment-settings.png' });
      await waitForHitTarget(accountPage, 'deployment.save', 'Save preference cannot be reached');
      await clickAccountTarget('deployment.save');
      await accountPage.waitForFunction(() => document.body.textContent.includes('Preference saved.'));
      if (stubs['/api/projects'][0].deploymentDestination !== 'atoma') throw new Error('Deployment preference did not persist');
      await clickAccountTarget('project.section.runs');
      await clickAccountTarget('project.section.settings');
      await accountPage.waitForFunction(() => document.querySelector('input[name="deployment-destination"][aria-describedby="deployment-description-atoma"]')?.checked);
      await accountPage.setViewport({ width: 900, height: 900, deviceScaleFactor: 1 });
      await waitForHitTarget(accountPage, 'deployment.choose.atoma', 'Settings missing at 900px');
      await accountPage.screenshot({ path: '/tmp/atoma-project-deployment-settings-900.png' });
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await clickAccountTarget('project.section.conversation');
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      console.log('Deployment preference ok: explicit save, retained selection, desktop and narrow settings');
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });

      // "Update the application" (owner decision 2026-10-25): an explicit
      // click and a plain Confirm, through the real canvas hit targets of
      // Project settings and of the accepted run's result page, then its
      // progress in words; a member is told whom to ask and gets no button.
      accountStage = 'hosting-update';
      const acceptedRun = stubs[`/api/projects/${projectId}/runs`]
        .filter(row => row.status === 'delivered' && !row.rerunOf && row.traceId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
      if (!acceptedRun) throw new Error('hosting arm: the scenario has no delivered run to offer');
      const onlineDeployment = '99999999-1111-4222-8333-444444444444';
      const updatedDeployment = '99999999-1111-4222-8333-555555555555';
      const onlineRun = '99999999-2222-4222-8333-444444444444';
      const onlineVersion = { runId: onlineRun, commitSha: 'a'.repeat(40), title: 'First smoke version', acceptedAt: '2026-10-24T09:00:00.000Z' };
      const acceptedVersion = { runId: acceptedRun.projectRunId, commitSha: 'b'.repeat(40), title: 'Smoke update', acceptedAt: '2026-10-25T09:00:00.000Z' };
      const olderOnline = () => ({
        available: true, state: 'ready', deploymentId: onlineDeployment, runId: onlineRun, commitSha: onlineVersion.commitSha,
        url: 'https://smoke.app.atoma.run/', error: null, address: 'https://smoke.app.atoma.run/',
        version: onlineVersion, candidate: { ...acceptedVersion, manifestHash: 'f'.repeat(64) }, previous: null, updateStops: true, failed: null,
      });
      // Each surface's DOM twin carries the copy the canvas draws; the scope
      // keeps one surface's text from proving another's.
      const settingsRegion = `section[aria-label="${enCatalog['hosting.title']}"]`;
      const resultRegion = `section[aria-label="${enCatalog['hosting.offer.region']}"]`;
      const bodyHas = (key, scope) => accountPage.waitForFunction((text, selector) =>
        [...document.querySelectorAll(selector)].some(node => node.textContent.includes(text)),
      { timeout: READY_TIMEOUT_MS }, enCatalog[key], scope).catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-hosting-update-failure.png' });
        throw new Error(`hosting arm: "${key}" never shown: ${JSON.stringify(await accountPage.evaluate(() => ({
          text: document.body.innerText.slice(-3000), targets: globalThis.__ATOMA_GPU__.hitTargets().map(row => row.id).filter(id => id.startsWith('hosting.')) })))}`, { cause: error });
      });
      const hostingTargets = () => accountPage.evaluate(() => globalThis.__ATOMA_GPU__.hitTargets()
        .map(row => row.id).filter(id => id.startsWith('hosting.')));
      const updateThroughCanvas = async (surface, scope) => {
        hostingPosts.length = 0;
        await waitForHitTarget(accountPage, 'hosting.update', `${surface}: no "Update the application" for a newer accepted version`);
        await clickAccountTarget('hosting.update');
        await waitForHitTarget(accountPage, 'hosting.confirm', `${surface}: the update asked no confirmation`);
        await bodyHas('hosting.confirm.update', scope);
        if ((await hostingTargets()).includes('hosting.update')) throw new Error(`${surface}: the update button stayed beside its confirmation`);
        if (hostingPosts.length) throw new Error(`${surface}: the update was requested before Confirm`);
        await clickAccountTarget('hosting.confirm');
        // Still in flight: the new version is prepared before the old one stops.
        await bodyHas('hosting.progress.stopping', scope);
        const post = hostingPosts[0];
        const expected = { runId: acceptedVersion.runId, manifestHash: 'f'.repeat(64), expectedDeploymentId: onlineDeployment };
        if (hostingPosts.length !== 1 || post.action !== 'update' || post.projectId !== projectId || JSON.stringify(post.body) !== JSON.stringify(expected)) {
          throw new Error(`${surface}: unexpected hosting requests ${JSON.stringify(hostingPosts)}`);
        }
        hostingSummary = { ...olderOnline(), state: 'starting', deploymentId: updatedDeployment, runId: acceptedVersion.runId,
          commitSha: acceptedVersion.commitSha, url: null, version: acceptedVersion };
        releaseHostingPost();
        await bodyHas('hosting.progress.starting', scope);
        hostingSummary = { ...hostingSummary, state: 'ready', url: 'https://smoke.app.atoma.run/' };
        await bodyHas('hosting.outcome.updated', scope);
      };
      hostingSummary = olderOnline();
      await clickAccountTarget('project.section.settings');
      await updateThroughCanvas('Project settings', settingsRegion);
      console.log('Hosted update ok: Project settings canvas Update -> Confirm -> prepared, starting, updated');
      hostingSummary = olderOnline();
      await clickAccountTarget('project.section.result');
      await waitForHitTarget(accountPage, 'result.details', 'hosting arm: the result page did not open');
      await bodyHas('hosting.offer.outdated', resultRegion);
      await updateThroughCanvas('Result page', resultRegion);
      console.log('Hosted update ok: accepted run result page canvas Update -> Confirm -> prepared, starting, updated');
      // A stopped application remains restartable when the newer accepted
      // delivery has no published candidate (the production Attica incident).
      hostingPosts.length = 0;
      hostingSummary = { ...olderOnline(), state: 'stopped', url: null, candidate: null, updateStops: false,
        previous: { ...onlineVersion, manifestHash: 'e'.repeat(64) } };
      await clickAccountTarget('project.section.settings');
      await waitForHitTarget(accountPage, 'hosting.restore', 'hosting restart: no restart for the retained stopped version');
      await bodyHas('hosting.restart', settingsRegion);
      await clickAccountTarget('hosting.restore');
      await bodyHas('hosting.confirm.restart', settingsRegion);
      if (hostingPosts.length) throw new Error('hosting restart: requested before confirmation');
      await clickAccountTarget('hosting.confirm');
      await bodyHas('hosting.progress.starting', settingsRegion);
      const restartPost = hostingPosts[0];
      if (hostingPosts.length !== 1 || restartPost.action !== 'restore' || restartPost.body.runId !== onlineRun ||
        restartPost.body.manifestHash !== 'e'.repeat(64) || restartPost.body.expectedDeploymentId !== onlineDeployment) {
        throw new Error(`hosting restart: unexpected request ${JSON.stringify(hostingPosts)}`);
      }
      hostingSummary = { ...hostingSummary, state: 'starting', deploymentId: updatedDeployment, previous: null };
      releaseHostingPost();
      await bodyHas('hosting.progress.starting', settingsRegion);
      hostingSummary = { ...hostingSummary, state: 'ready', url: 'https://smoke.app.atoma.run/' };
      await bodyHas('hosting.outcome.restored', settingsRegion);
      console.log('Hosted restart ok: stopped version, no candidate, real canvas Restart -> Confirm -> online');
      await clickAccountTarget('project.section.result');
      await waitForHitTarget(accountPage, 'result.details', 'hosting restart: result page did not reopen');
      // A member reads the same offer and is told whom to ask, with no button.
      hostingSummary = olderOnline();
      const hostingOwnerAuth = stubs['/auth/whoami'];
      stubs['/auth/whoami'] = {
        ...hostingOwnerAuth, role: 'org:member',
        activeOrganisation: { ...hostingOwnerAuth.activeOrganisation, role: 'org:member' },
        organisations: hostingOwnerAuth.organisations.map(org => org.id === 'org-a' ? { ...org, role: 'org:member' } : org),
      };
      await accountPage.reload({ waitUntil: 'load' });
      await passArrivalGate(accountPage);
      await waitForHitTarget(accountPage, 'result.details', 'hosting arm: the member result page did not reopen');
      await bodyHas('hosting.offer.outdated', resultRegion);
      await bodyHas('hosting.offer.askAdmin', resultRegion);
      await clickAccountTarget('project.section.settings');
      await bodyHas('hosting.update.available', settingsRegion);
      await bodyHas('hosting.offer.askAdmin', settingsRegion);
      // Opening the application (its button or its address) is every member's.
      const memberControls = (await hostingTargets()).filter(id => id !== 'hosting.open' && id !== 'hosting.open.address');
      const memberButtons = await accountPage.evaluate(labels => [...document.querySelectorAll('button')]
        .filter(button => labels.includes(button.textContent.trim())).map(button => button.textContent.trim()),
      [enCatalog['hosting.update'], enCatalog['hosting.confirm'], enCatalog['hosting.stop']]);
      if (memberControls.length || memberButtons.length) {
        throw new Error(`hosting arm: a member was offered ${JSON.stringify({ memberControls, memberButtons })}`);
      }
      stubs['/auth/whoami'] = hostingOwnerAuth;
      hostingSummary = unconfiguredHosting;
      await accountPage.reload({ waitUntil: 'load' });
      await passArrivalGate(accountPage);
      await waitForHitTarget(accountPage, 'deployment.choose.atoma', 'hosting arm: owner settings did not reopen');
      await clickAccountTarget('project.section.conversation');
      console.log('Hosted update ok: a member reads the offer and whom to ask, with no hosting control');
      // The project arms that follow run under the stage whose known preview warnings are scoped to it.
      accountStage = 'project-selection';
      await clickAccountTarget('project.section.settings');
      await accountPage.waitForSelector('section[aria-label="Run execution"]');
      await accountPage.evaluate(() => {
        const section = document.querySelector('section[aria-label="Run execution"]');
        const radio = section.querySelectorAll('input[type="radio"]')[1];
        if (!radio.disabled) throw new Error('Unapproved compute device selectable');
        [...section.querySelectorAll('button')].find(button => button.textContent.includes('Allow this project')).focus();
      });
      await accountPage.keyboard.press('Space');
      await accountPage.waitForFunction(() => !document.querySelectorAll('input[name="compute-target"]')[1]?.disabled);
      await accountPage.evaluate(() => document.querySelectorAll('input[name="compute-target"]')[1].focus());
      await accountPage.keyboard.press('Space');
      if (stubs[`/api/compute/projects/${projectId}`].target.kind !== 'hosted') throw new Error('Compute selection saved without confirmation');
      await accountPage.waitForFunction(() => [...document.querySelectorAll('section[aria-label="Run execution"] button')].some(button => button.textContent.includes('Save execution target')));
      await accountPage.evaluate(() => [...document.querySelectorAll('section[aria-label="Run execution"] button')].find(button => button.textContent.includes('Save execution target')).focus());
      await accountPage.keyboard.press('Space');
      await accountPage.waitForFunction(() => ![...document.querySelectorAll('section[aria-label="Run execution"] button')].some(button => button.textContent.includes('Save execution target')));
      if (stubs[`/api/compute/projects/${projectId}`].target.deviceId !== computeDeviceId) throw new Error('Compute target did not persist');
      const showComputeCard = async () => {
        await accountPage.evaluate(() => document.activeElement?.blur());
        const viewport = accountPage.viewport();
        await accountPage.mouse.move(viewport.width * .75, viewport.height * .75);
        for (let attempt = 0; attempt < 18; attempt++) {
          const visible = await accountPage.evaluate(() => {
            const handle = globalThis.__ATOMA_GPU__;
            const target = handle.hitTargets().find(row => row.id === 'compute.choose.hosted');
            if (!target) return false;
            const point = handle.projectRendererPoint(target.x, target.y);
            return point.y > 160 && point.y < window.innerHeight - 260;
          });
          if (visible) return;
          await accountPage.mouse.wheel({ deltaY: 120 });
          await accountPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        }
        throw new Error('Compute settings card cannot be reached by scrolling');
      };
      await showComputeCard();
      await accountPage.screenshot({ path: '/tmp/atoma-compute-project-settings.png' });
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await showComputeCard();
      await accountPage.screenshot({ path: '/tmp/atoma-compute-project-settings-mobile.png' });
      await accountPage.evaluate(() => document.activeElement?.blur());
      await clickAccountTarget('project.section.conversation');
      console.log('Compute settings ok: explicit project grant, keyboard selection, CAS save, disconnected status');
      stubs['/auth/whoami'].platformAdmin = false;
      stubs['/api/compute/onboarding'].hostedAllowed = false;
      stubs[`/api/compute/projects/${projectId}`].hostedAllowed = false;
      await accountPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
      await reopenProjectByDeepLink('Customer compute onboarding');
      await accountPage.waitForFunction(() => [...document.querySelectorAll('h3')].some(node => node.textContent === 'Connect your computer before your first run'));
      await accountPage.screenshot({ path: '/tmp/atoma-compute-customer-onboarding.png' });
      await clickAccountTarget('project.section.settings');
      await accountPage.waitForSelector('section[aria-label="Run execution"]');
      assert.deepEqual(await accountPage.evaluate(() => {
        const section = document.querySelector('section[aria-label="Run execution"]');
        const hosted = [...section.querySelectorAll('label')].find(node => node.textContent.includes('Atoma servers'));
        return { hostedVisible: Boolean(hosted), hostedDisabled: hosted?.querySelector('input')?.disabled,
          betaExplained: section.textContent.includes('Unavailable during the beta'),
          contact: section.querySelector('a[href^="mailto:"]')?.textContent,
          setupVisible: [...section.querySelectorAll('a')].some(node => node.textContent.includes('Connect a computer')) };
      }), { hostedVisible: true, hostedDisabled: true, betaExplained: true, contact: 'Contact Atoma', setupVisible: false },
      'Ordinary owners see the disabled beta option and contact path without redundant setup');
      stubs['/auth/whoami'].platformAdmin = true;
      stubs['/api/compute/onboarding'].hostedAllowed = true;
      stubs[`/api/compute/projects/${projectId}`].hostedAllowed = true;
      await reopenProjectByDeepLink('Restored administrator');
      await accountPage.setViewport({ width: 528, height: 800, deviceScaleFactor: 2 });
      await waitForSceneCamera(accountPage, 'focus');
      await accountPage.waitForFunction(() => {
        const panel = document.querySelector('.gpu-project-mcp');
        const box = panel.getBoundingClientRect();
        return box.bottom <= window.innerHeight + 1 && panel.scrollHeight > panel.clientHeight;
      });
      const emptyPanelPoint = await accountPage.$eval('.gpu-project-mcp', panel => {
        const box = panel.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.bottom - 24 };
      });
      await accountPage.mouse.move(emptyPanelPoint.x, emptyPanelPoint.y);
      await accountPage.mouse.wheel({ deltaY: 10000 });
      await accountPage.waitForFunction(() => {
        const panel = document.querySelector('.gpu-project-mcp');
        const summary = panel.querySelector('.gpu-project-mcp-own-agent > summary').getBoundingClientRect();
        return panel.scrollTop > 0 && summary.bottom <= window.innerHeight;
      });
      console.log('Empty conversation: bounded GPU/DOM frame, native wheel reaches composer and external-agent action');
      await clickExternalAgent();
      await accountPage.waitForSelector('.gpu-project-mcp-own-agent[open] .gpu-project-mcp-actions input[type="checkbox"]', { visible: true });
      console.log('Compute onboarding ok: ordinary owner sees disabled hosted beta option and contact path');



      // The notification invitation can cover the upstream checkbox after
      // narrowing the window. Dismiss it through its real customer control.
      const upstreamNotification = await accountPage.$('.gpu-push-prompt-actions button:last-child');
      if (upstreamNotification) await upstreamNotification.click();
      stubs[terminalPreviewPath] = { ...stubs[terminalPreviewPath], availability: 'unavailable',
        kind: null, reason: 'unsupported-deliverable', mode: undefined, state: 'stopped', generation: 0 };
      await accountPage.waitForSelector('.gpu-project-mcp-actions input[type="checkbox"]', { visible: true });
      await accountPage.click('.gpu-project-mcp-actions input[type="checkbox"]');
      await accountPage.waitForFunction(() => document.querySelector('.gpu-project-mcp-actions input[type="checkbox"]')?.checked);
      await reopenProjectByDeepLink('fork project missing after reload');
      await clickExternalAgent();
      await accountPage.waitForSelector('.gpu-project-mcp-own-agent[open] .gpu-project-mcp-actions input[type="checkbox"]', { visible: true });
      await accountPage.waitForFunction(() => document.querySelector('.gpu-project-mcp-actions input[type="checkbox"]')?.checked);
      console.log('Fork upstream setting ok: saved toggle survives reload');
      const blocked = stubs[`/api/projects/${projectId}/runs`][0];
      blocked.requestedByPrincipalId = principalId;
      const originalStatus = blocked.status;
      blocked.orgId = 'org-a';
      blocked.status = 'running';
      blocked.checkpoint = { state: 'running', completed: 0, total: 2 };
      await reopenProjectByDeepLink('checkpoint project missing');
      await clickAccountTarget('project.section.runs');
      const checkpointTarget = `project.checkpoint.${blocked.projectRunId}`;
      await waitForHitTarget(accountPage, checkpointTarget, 'pause control missing');
      await new Promise(resolve => setTimeout(resolve, 900));
      const checkpointNotification = await accountPage.$('.gpu-push-prompt-actions button:last-child');
      if (checkpointNotification) await checkpointNotification.click();
      for (let attempt = 0; attempt < 5; attempt++) {
        const point = await accountPage.evaluate(id => {
          const handle = globalThis.__ATOMA_GPU__;
          const target = handle.hitTargets().find(entry => entry.id === id);
          return { ...handle.projectRendererPoint(target.x + target.width / 2, target.y + target.height / 2), height: window.innerHeight };
        }, checkpointTarget);
        if (point.y < point.height - 50) break;
        await accountPage.mouse.move(point.x, point.height - 100);
        // Follow the measured target: wrapped copy changes the card's height.
        await accountPage.mouse.wheel({ deltaY: Math.max(180, point.y - (point.height - 120)) });
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      await clickAccountTarget(checkpointTarget);
      await accountPage.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.includes('Resume saved work') && !button.disabled));
      await clickAccountTarget(checkpointTarget);
      await accountPage.waitForFunction(id => !globalThis.__ATOMA_GPU__.hitTargets().some(target => target.id === id), {}, checkpointTarget);
      if (checkpointRequests.join(',') !== 'pause,resume') throw new Error('Checkpoint controls must pause then resume exactly once');
      console.log('Project checkpoints ok: real canvas pause, saved phase and resume actions');
      blocked.status = 'failed';
      blocked.checkpoint = { state: 'recoverable', completed: 1, total: 2 };
      await reopenProjectByDeepLink('crash recovery project missing');
      await clickAccountTarget('project.section.runs');
      await accountPage.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.includes('Recover validated work') && !button.disabled));
      // The keyboard mirror must dispatch the same resume action as Pixi.
      const recoveryButton = await accountPage.evaluateHandle(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('Recover validated work')));
      await recoveryButton.asElement().focus();
      await accountPage.keyboard.press('Enter');
      await accountPage.waitForFunction(id => !globalThis.__ATOMA_GPU__.hitTargets().some(target => target.id === id), {}, checkpointTarget);
      if (checkpointRequests.join(',') !== 'pause,resume,resume') throw new Error('Crash recovery must resume exactly once');
      console.log('Project crash recovery ok: failed run, saved phases, keyboard resume action');
      blocked.status = originalStatus;
      delete blocked.checkpoint;
      blocked.githubAccess = { phase: 'run', repositoryId: '501', fullName: 'acme/app',
        settingsUrl: 'https://github.com/settings/installations/501' };
      await reopenProjectByDeepLink('GitHub recovery project missing');
      await clickAccountTarget('project.section.runs');
      const continueId = `project.githubContinue.${blocked.projectRunId}`;
      await waitForHitTarget(accountPage, continueId, 'GitHub continuation missing');
      // Arrival and project entry animate; let the canvas receive wheel input.
      await new Promise(resolve => setTimeout(resolve, 900));
      await accountPage.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.includes('Verify and continue') && !button.disabled));
      // The admin login offers notifications over this narrow viewport's
      // lower canvas. Dismiss that unrelated offer before scrolling the run.
      const notificationOffer = await accountPage.$('.gpu-push-prompt-actions button:last-child');
      if (notificationOffer) await notificationOffer.click();
      // The run card's height follows its content: on 2026-10-12 the action
      // started ~580px below the fold at this width, past four wheel ticks.
      for (let attempt = 0; attempt < 10; attempt++) {
        const point = await accountPage.evaluate(id => {
          const handle = globalThis.__ATOMA_GPU__;
          const target = handle.hitTargets().find(entry => entry.id === id);
          return { ...handle.projectRendererPoint(target.x + target.width / 2, target.y + target.height / 2), height: window.innerHeight };
        }, continueId);
        if (point.y < point.height - 50) break;
        await accountPage.mouse.move(point.x, point.height - 100);
        await accountPage.mouse.wheel({ deltaY: 180 });
        await accountPage.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)));
      }
      await clickAccountTarget(continueId);
      await accountPage.waitForFunction(id => !globalThis.__ATOMA_GPU__.hitTargets().some(target => target.id === id), { timeout: READY_TIMEOUT_MS }, continueId);
      if (githubContinueRequests.length !== 1 || Object.keys(githubContinueRequests[0]).length !== 0) throw new Error('GitHub recovery must resume the saved request exactly once');
      console.log('GitHub recovery ok: persisted interruption, accessible action and real canvas continuation');
      // The later reload checks long generic failure copy, a different case.
      delete blocked.githubAccess;
      delete blocked.requestedByPrincipalId;
      await accountPage.waitForSelector('.gpu-project-mcp--selected');
      await waitForHitTarget(accountPage, 'project.section.files', 'project files tab missing');
      await clickAccountTarget('project.section.files');
      await accountPage.waitForFunction(() => document.querySelector('.gpu-project-mcp')?.hidden);
      await waitForHitTarget(accountPage, 'workspace.path.src', 'workspace folder missing').catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-workspace-failure.png' });
        const diagnostic = await accountPage.evaluate(() => ({ text: document.body.innerText.slice(-6000), targets: globalThis.__ATOMA_GPU__.hitTargets().map(t => t.id) }));
        throw new Error(JSON.stringify(diagnostic), { cause: error });
      });
      await clickAccountTarget('workspace.path.src');
      await waitForHitTarget(accountPage, 'workspace.path.src/app.ts', 'workspace file missing');
      await accountPage.evaluate(async () => {
        const wasm = await fetch('/vendor/file-viewer/libredwg/wasm/libredwg-web.wasm');
        if (!wasm.ok || wasm.headers.get('content-type') !== 'application/wasm') throw new Error('DWG WASM missing or incorrect MIME');
        const bytes = new Uint8Array(await wasm.arrayBuffer());
        if (bytes[0] !== 0 || bytes[1] !== 97 || bytes[2] !== 115 || bytes[3] !== 109) throw new Error('DWG asset is not WASM');
        const root = `${location.origin}/vendor/file-viewer/libredwg`;
        const script = `import { LibreDwg } from ${JSON.stringify(`${root}/dist/libredwg-web.js`)};\nawait LibreDwg.create(${JSON.stringify(`${root}/wasm`)});\npostMessage('ready');`;
        const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
        const worker = new Worker(url, { type: 'module' });
        try {
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('DWG worker did not initialize')), 30000);
            worker.onmessage = () => { clearTimeout(timeout); resolve(); };
            worker.onerror = event => { clearTimeout(timeout); reject(new Error(event.message)); };
          });
        } finally { worker.terminate(); URL.revokeObjectURL(url); }
      });
      await clickAccountTarget('workspace.path.src/app.ts');
      await waitForPreview(accountPage, () => document.querySelector('iframe[title="src/app.ts"]')?.contentDocument?.body?.textContent?.includes('export const greeting')).catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-checkpoint-file-preview-failure.png' });
        const diagnostic = await accountPage.evaluate(() => ({ text: document.body.innerText.slice(-3000),
          frames: [...document.querySelectorAll('iframe')].map(frame => ({ title: frame.title, text: frame.contentDocument?.body?.textContent?.slice(0, 1000) })) }));
        throw new Error(JSON.stringify(diagnostic), { cause: error });
      });
      await accountPage.screenshot({ path: '/tmp/atoma-workspace-browser.png' });
      await accountPage.click('.gpu-preview-actions button');
      await waitForHitTarget(accountPage, 'workspace.path.', 'workspace parent missing');
      await clickAccountTarget('workspace.path.');
      await clickAccountTarget('project.section.result');
      // File buttons can appear before the trace loads. Its arrival adds the
      // details toolbar and moves the preview control, so await both first.
      await waitForHitTarget(accountPage, 'result.file.README.md', 'Latest result did not replace Files');
      await waitForHitTarget(accountPage, 'result.details', 'Latest result trace has not loaded');
      await waitForHitTarget(accountPage, 'run.preview.terminal', 'CLI preview control missing from latest result');
      await clickAccountTarget('run.preview.terminal');
      await accountPage.waitForSelector('.gpu-preview-plane iframe').catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-preview-result-failure.png' });
        throw new Error(await accountPage.evaluate(() => JSON.stringify({ text: document.body.innerText.slice(-5000),
          tabs: [...document.querySelectorAll('[role=tab]')].map(tab => [tab.textContent, tab.getAttribute('aria-selected')]),
          targets: globalThis.__ATOMA_GPU__.hitTargets().filter(target => target.id.includes('preview')) })), { cause: error });
      });
      if (terminalOpenMode !== 'terminal') throw new Error('CLI canvas control did not request terminal mode');
      if (!await accountPage.$eval('.gpu-preview-warning', node => node.textContent.includes('temporary copy'))) {
        throw new Error('Terminal chrome lost its temporary-workspace notice');
      }
      await accountPage.screenshot({ path: '/tmp/atoma-cli-preview-plane.png' });
      await accountPage.click('.gpu-preview-actions button');
      await waitForHitTarget(accountPage, 'run.preview.terminal', 'Result preview control lost after closing');
      await clickAccountTarget('project.section.files');
      // The first folder proves the workspace returned; README may be below
      // the fold and is opened through native scrolling by the checks below.
      await waitForHitTarget(accountPage, 'workspace.path.src', 'workspace not restored after terminal');
      console.log('CLI preview control ok: real canvas click from Latest delivered results opens terminal mode');
      // The workspace list scrolls inside its pane, and at this narrow width
      // the fixture folders push most files below its fold. A row partly
      // under the pane's mask keeps a hit target whose centre is inside the
      // window, so a click there reached nothing and README.md's preview never
      // opened (60s wait, 2026-10-09); a row wholly outside the pane is not
      // drawn and has no hit target at all. Find each row by scrolling the
      // pane, click it, and check the click did what it should, scrolling
      // toward the row again when it did not.
      const workspaceRows = () => accountPage.evaluate(() => {
        const handle = globalThis.__ATOMA_GPU__;
        return handle.hitTargets().filter(entry => entry.id.startsWith('workspace.path.')).map(entry => {
          // Read the row's actual mask. At narrow widths the tab/header band
          // can push the pane below half the window; a viewport midpoint made
          // the old retry oscillate across a partly masked PDF row forever.
          const find = node => {
            if (node.eventMode === 'static') {
              const origin = node.toGlobal({x:0,y:0});
              if (Math.abs(origin.x-entry.x)<1 && Math.abs(origin.y-entry.y)<1) return node;
            }
            for (const child of node.children ?? []) { const found=find(child); if (found) return found; }
            return null;
          };
          let node=find(handle.app.stage), top=0, bottom=handle.app.screen.height;
          if (!node) throw new Error(`No canvas container for ${entry.id}`);
          for (;node;node=node.parent) {
            const mask=node.mask, bounds=mask?.getLocalBounds?.();
            if (bounds) {
              // Pixi marks masks non-measurable, so getBounds() is empty.
              const ys=[bounds.minX,bounds.maxX].flatMap(x => [bounds.minY,bounds.maxY].map(y => mask.toGlobal({x,y}).y));
              top=Math.max(top,Math.min(...ys));bottom=Math.min(bottom,Math.max(...ys));
            }
          }
          const x=entry.x+entry.width/2;
          return {id:entry.id,...handle.projectRendererPoint(x,entry.y+entry.height/2),
            top:handle.projectRendererPoint(x,top).y,bottom:handle.projectRendererPoint(x,bottom).y};
        });
      });
      const scrollWorkspace = async deltaY => {
        await accountPage.mouse.move(await accountPage.evaluate(() => window.innerWidth / 2),
          await accountPage.evaluate(() => window.innerHeight - 150));
        await accountPage.mouse.wheel({ deltaY });
        await accountPage.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)));
      };
      const findWorkspaceRow = async id => {
        let sweep = -180;
        for (let attempt = 0; attempt < 40; attempt++) {
          const rows = await workspaceRows();
          const point = rows.find(row => row.id === id);
          if (point) {
            if (point.y >= point.top + 18 && point.y <= point.bottom - 18) return;
            await scrollWorkspace(point.y > (point.top + point.bottom) / 2 ? 180 : -180);
            // The list's last rows cannot rise further: stop where it stopped.
            const moved = (await workspaceRows()).find(row => row.id === id);
            if (moved && Math.abs(moved.y - point.y) < 1) return;
            continue;
          }
          // Not drawn: sweep the pane up to its top, then down to its end.
          const before = rows.map(row => `${row.id}@${Math.round(row.y)}`).join();
          await scrollWorkspace(sweep);
          const after = (await workspaceRows()).map(row => `${row.id}@${Math.round(row.y)}`).join();
          if (after === before) {
            if (sweep > 0) break;
            sweep = 180;
          }
        }
        throw new Error(`workspace row ${id} is not in the list`);
      };
      const clickWorkspaceRow = async (id, landed, describe) => {
        for (let attempt = 0; attempt < 6; attempt++) {
          await findWorkspaceRow(id);
          await clickAccountTarget(id);
          if (await accountPage.waitForFunction(landed, { timeout: 3_000 }, id).then(() => true, () => false)) return;
          // Still under a mask of the pane, upper or lower: scroll toward the row.
          const point = (await workspaceRows()).find(row => row.id === id);
          if (point) await scrollWorkspace(point.y > (point.top + point.bottom) / 2 ? 180 : -180);
        }
        await accountPage.screenshot({path:'/tmp/atoma-workspace-click-failure.png'});
        throw new Error(`${describe}: ${JSON.stringify(await workspaceRows())}`);
      };
      for (const [path, selector, text] of [
        ['README.md', 'h1', 'Preview heading'], ['table.csv', 'td', 'Atoma'], ['document.pdf', 'canvas.ofv-pdf-page', ''],
        ['drawing.svg', 'img', ''], ['photo.jpg', 'img', ''], ['sound.wav', 'audio', ''],
        ...Object.entries(extraPreviewFixtures).map(([path, fixture]) => [path, fixture.selector, fixture.text]),
      ]) {
        const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        if (folder) {
          await clickWorkspaceRow(`workspace.path.${folder}`, id => globalThis.__ATOMA_GPU__.hitTargets()
            .some(entry => entry.id.startsWith(`${id}/`)), `folder ${folder} never opened`);
        }
        await clickWorkspaceRow(`workspace.path.${path}`, id => Boolean(
          document.querySelector(`iframe[title="${id.slice('workspace.path.'.length)}"]`)), `file preview for ${path} never opened`);
        // Removing the loading status changes the iframe height. Let its
        // ResizeObserver settle before checking the active rendered page.
        await accountPage.waitForFunction(path => document.querySelector(`iframe[title="${path}"]`) &&
          !document.querySelector('.gpu-preview-status'), { timeout: READY_TIMEOUT_MS }, path);
        await accountPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await waitForPreview(accountPage, ({ path, selector, text }) => {
          const doc = document.querySelector(`iframe[title="${path}"]`)?.contentDocument;
          const nodes = [...(doc?.querySelectorAll(selector) ?? [])];
          return nodes.some(el => selector === 'img' ? el.complete && el.naturalWidth > 0
            : selector === 'audio' ? el.readyState >= 1
              // Its pixels are read from the composited page below.
              : selector === '.ofv-model-stage canvas' ? el.width >= 100 && el.height >= 100
              : selector === 'canvas.ofv-pdf-page' ? (() => {
                if (!el.width || !el.height) return false;
                const pixel = el.getContext('2d').getImageData(Math.floor(el.width * .3), Math.floor(el.height * .7), 1, 1).data;
                return pixel[0] > 200 && pixel[1] < 30 && pixel[2] < 30 && pixel[3] === 255;
              })() : el.textContent.includes(text));
        }, { path, selector, text }).catch(async error => {
          const diagnostic = await accountPage.evaluate(path => {
            const doc = document.querySelector(`iframe[title="${path}"]`)?.contentDocument;
            return { text: doc?.body.innerText, canvases: [...(doc?.querySelectorAll('canvas') ?? [])].map(c => ({
              width: c.width, height: c.height, rect: c.getBoundingClientRect().toJSON(),
            })) };
          }, path);
          throw new Error(`File preview ${path}: ${JSON.stringify(diagnostic)}`, { cause: error });
        });
        if (selector === '.ofv-model-stage canvas') {
          // As viz:smoke:files does: read the composited page, never the WebGL
          // buffer, which drawImage reads back blank once the frame has been
          // presented (engineering/triangle.obj failed so, 2026-10-09). Counted
          // in a blank page: the console's CSP forbids fetching a data: URL.
          // The stage is light; a canvas left uncomposited shows the frame's
          // dark body instead, so most of its rectangle must read bright.
          // Read it once the loading notice has left and the frame faded in
          // (`useLoadingReveal`, 320ms): mid-fade the frame is still dim.
          await accountPage.waitForFunction(path => {
            const frame = document.querySelector(`iframe[title="${path}"]`);
            return frame !== null && !document.querySelector('.gpu-preview-loading') &&
              !frame.classList.contains('gpu-loading-wait') && !frame.classList.contains('gpu-loading-enter');
          }, { timeout: READY_TIMEOUT_MS }, path);
          const box = await accountPage.$eval(`iframe[title="${path}"]`, frame => {
            const outer = frame.getBoundingClientRect();
            const stage = frame.contentDocument.querySelector('.ofv-model-stage canvas').getBoundingClientRect();
            return { x: outer.x + stage.x, y: outer.y + stage.y, width: stage.width, height: stage.height };
          });
          const png = await accountPage.screenshot({ encoding: 'base64', clip: box });
          const counter = await accountPage.browser().newPage();
          const lit = await counter.evaluate(async png => {
            const bitmap = await globalThis.createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
            const copy = document.createElement('canvas'); copy.width = bitmap.width; copy.height = bitmap.height;
            const context = copy.getContext('2d'); context.drawImage(bitmap, 0, 0);
            const pixels = context.getImageData(0, 0, copy.width, copy.height).data;
            bitmap.close();
            let bright = 0;
            for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 200 && pixels[i + 1] > 200 && pixels[i + 2] > 200) bright++;
            return { bright, total: pixels.length / 4 };
          }, png).finally(() => counter.close());
          if (lit.bright < lit.total / 2) throw new Error(`3D preview ${path} is not composited: ${JSON.stringify(lit)}`);
          console.log(`3D preview composited: ${path}, ${lit.bright} of ${lit.total} stage pixels lit`);
        }
        if (await accountPage.evaluate(() => globalThis.__previewInjected === true)) throw new Error('Preview executed file-authored script');
        await accountPage.screenshot({ path: `/tmp/atoma-file-preview-${path.replaceAll(/[/.]/g, '-')}.png` });
        await accountPage.click('.gpu-preview-actions button');
        if (folder) {
          await clickWorkspaceRow('workspace.path.', () => globalThis.__ATOMA_GPU__.hitTargets()
            .some(entry => /^workspace\.path\.[^/]+$/.test(entry.id)), `workspace parent of ${folder} never reopened the root`);
        }
      }
      await clickAccountTarget('project.section.runs');
      await accountPage.waitForSelector('.gpu-project-mcp--selected');
      console.log('Project workspace explorer ok: canvas project entry, folder, file, parent and back');
      await clickAccountTarget('project.section.result');
      await waitForHitTarget(accountPage, 'result.file.README.md', 'result file missing');
      const resultHasText = value => accountPage.evaluate(value => {
        const contains = node => typeof node.text === 'string' && node.text.includes(value) ||
          (node.children ?? []).some(contains);
        return contains(globalThis.__ATOMA_GPU__.app.stage);
      }, value);
      if (await resultHasText('recorded-result-probe')) throw new Error('Result exposes technical probes by default');
      // Result rebuilds the scene once more after its first targets appear
      // (measured 2026-10-12), and a click whose press and release straddle
      // that rebuild is lost. Click once the hit targets have held still.
      await accountPage.waitForFunction(() => new Promise(resolve => {
        const handle = globalThis.__ATOMA_GPU__;
        const first = handle.hitTargets();
        setTimeout(() => resolve(handle.hitTargets() === first), 400);
      }), { timeout: READY_TIMEOUT_MS, polling: 50 });
      await clickAccountTarget('result.details');
      await waitForHitTarget(accountPage, 'result.download', 'result export missing in technical details');
      if (!await resultHasText('recorded-result-probe')) throw new Error('Result details lost recorded evidence');
      await accountPage.mouse.move(400, 600);
      await accountPage.mouse.wheel({ deltaY: 900 });
      await clickAccountTarget('result.details');
      await waitForHitTarget(accountPage, 'result.file.README.md', 'result files not restored after collapsing details');
      if (await resultHasText('recorded-result-probe')) throw new Error('Result details did not collapse');
      await accountPage.screenshot({ path: '/tmp/atoma-result-before-file.png' });
      await clickAccountTarget('result.file.README.md');
      await waitForPreview(accountPage, () => document.querySelector('iframe[title="README.md"]')?.contentDocument?.querySelector('h1')?.textContent === 'Preview heading').catch(async error => {
        await accountPage.screenshot({ path: '/tmp/atoma-result-preview-failure.png' });
        throw error;
      });
      await accountPage.click('.gpu-preview-actions button');

      await accountPage.waitForFunction(() => document.querySelector('.gpu-project-mcp')?.hidden);
      await accountPage.waitForFunction(() => {
        const contains = node => typeof node.text === 'string' && node.text.includes('Delivered smoke result') ||
          (node.children ?? []).some(contains);
        return contains(globalThis.__ATOMA_GPU__.app.stage);
      });
      await accountPage.screenshot({ path: '/tmp/atoma-project-result-section.png' });
      await clickAccountTarget('project.section.runs');
      await accountPage.waitForSelector('.gpu-project-mcp--selected');
      await accountPage.waitForFunction(() => document.querySelector('.gpu-project-mcp')?.hidden);
      console.log('Project sections ok: conversation, runs, files and latest result are separate');

      const prTarget = 'project.pullRequest.eeeeeeee-1111-4222-8333-ffffffffffff';
      await waitForHitTarget(accountPage, prTarget, 'delivered PR link did not render');
      // Compact run cards can place this older run below the viewport. Scroll
      // the real project list before asking for an on-screen pointer target.
      const prPosition = await accountPage.evaluate((id) => {
        const handle = globalThis.__ATOMA_GPU__;
        const row = handle.hitTargets().find(entry => entry.id === id);
        const point = handle.projectRendererPoint(row.x + row.width / 2, row.y + row.height / 2);
        return { ...point, visibleY: window.innerHeight * 0.7 };
      }, prTarget);
      if (prPosition.y > prPosition.visibleY) {
        await accountPage.evaluate(({ x, y, visibleY }) => {
          globalThis.__ATOMA_GPU__.app.canvas.dispatchEvent(new WheelEvent('wheel', {
            deltaY: y - visibleY, clientX: x, clientY: visibleY,
            bubbles: true, cancelable: true,
          }));
        }, prPosition);
      }
      await accountPage.evaluate(() => {
        window.__githubOpened = null;
        window.__githubOriginalOpen = window.open;
        window.open = (url, target, features) => { window.__githubOpened = { url, target, features }; return null; };
      });
      await clickAccountTarget(prTarget);
      const openedPr = await accountPage.evaluate(() => {
        window.open = window.__githubOriginalOpen;
        return window.__githubOpened;
      });
      if (openedPr?.url !== 'https://github.com/acme/app/pull/1' || openedPr.features !== 'noopener,noreferrer') {
        throw new Error(`canvas PR link did not open the run receipt: ${JSON.stringify(openedPr)}`);
      }
      console.log('GitHub PR canvas link ok: receipt opened in an isolated tab');
      accountStage = 'update-reload';

      // A real production page detects a new bundle without a service-worker
      // change and restores the selected project after its idle reload.
      await new Promise((resolve) => setTimeout(resolve, 5500));
      const probesBefore = updateProbes;
      updateBuildAvailable = true;
      const updated = accountPage.waitForNavigation({ waitUntil: 'load', timeout: 15_000 });
      await accountPage.evaluate(() => window.dispatchEvent(new Event('focus')));
      await updated.catch(async (error) => {
        const diagnostic = await accountPage.evaluate(() => ({
          view: document.querySelector('[data-viz-live]')?.textContent,
          editable: [...document.querySelectorAll('input, textarea')].filter(node => node.value !== '').map(node => ({ tag: node.tagName, label: node.getAttribute('aria-label') })),
          active: document.activeElement?.outerHTML.slice(0, 160),
          guide: !!document.querySelector('.gpu-project-mcp'),
        }));
        throw new Error(`automatic update did not reload: ${JSON.stringify({ updateProbes, diagnostic })}`, { cause: error });
      });
      await accountPage.waitForSelector('.gpu-ui-host[data-gpu-backend]', { timeout: READY_TIMEOUT_MS });
      updateBuildAvailable = false;
      // The selected project's identity survives reload; its guide heading is
      // now the generic "Continue this project", not a copy of its name.
      const selectedProjectRestored = (id) => Boolean(
        document.querySelector('.gpu-project-mcp--selected') &&
        globalThis.__ATOMA_GPU__?.hitTargets().some(target => target.id === `project.repository.${id}`)
      );
      await accountPage.waitForFunction(selectedProjectRestored, { timeout: READY_TIMEOUT_MS }, projectId);
      await clickAccountTarget('project.section.runs');
      await waitForHitTarget(accountPage, prTarget, 'automatic update did not restore project runs');
      const restoredUpdate = {
        selectedProject: await accountPage.evaluate(selectedProjectRestored, projectId),
        projectRunsVisible: await accountPage.evaluate(() =>
          globalThis.__ATOMA_GPU__?.hitTargets().some(t => t.id === 'project.pullRequest.eeeeeeee-1111-4222-8333-ffffffffffff')
        ),
      };
      if (updateProbes <= probesBefore || !restoredUpdate.selectedProject || !restoredUpdate.projectRunsVisible) {
        throw new Error(`automatic update did not restore project navigation: ${JSON.stringify(restoredUpdate)}`);
      }
      console.log('viz automatic update ok: idle reload, project restored');
      accountStage = 'project-copy';

      // SETTLED, not merely present. The remaining project-row label is measured off the live
      // Pixi text nodes, and a node that has been created but not yet laid out
      // reports width 0 — which reads as a bounding failure rather than as a
      // frame not drawn yet. Poll until the adversarial label has a real
      // width, then measure once.
      const readProjectCopy = () => accountPage.evaluate(() => {
        const rows = [];
        const walk = (node) => {
          // CONTAINS, not starts-with. The adversarial runs are what identify
          // these labels, and the metadata line now leads with the
          // repository's audience ("private · <slug> · <owner>/<name>"), which
          // an anchored pattern stopped seeing — reporting one label where
          // there are two, and failing on the count rather than on any real
          // geometry.
          if (typeof node.text === 'string' && /(m{4}|W{4})/.test(node.text)) {
            rows.push({
              text: node.text,
              width: node.width,
              height: node.height,
              scaleX: node.scale.x,
              wordWrap: node.style.wordWrap,
              wordWrapWidth: node.style.wordWrapWidth,
              lineHeight: node.style.lineHeight,
            });
          }
          for (const child of node.children ?? []) walk(child);
        };
        walk(globalThis.__ATOMA_GPU__.app.stage);
        return rows;
      });
      let boundedProjectCopy = [];
      const copySettleBy = Date.now() + READY_TIMEOUT_MS;
      while (Date.now() < copySettleBy) {
        boundedProjectCopy = await readProjectCopy();
        if (
          boundedProjectCopy.length >= 1 &&
          boundedProjectCopy.every((label) => label.width > 0)
        ) {
          break;
        }
        await accountPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
      }
      accountStage = 'mobile-probe';
      await assertMobileProjects(accountPage, projectId);
      if (mobileResizeCleanupWarnings > 0) {
        console.log(`viz mobile resize: ${mobileResizeCleanupWarnings} Pixi bind-group cleanup warnings; touch and WebGPU validation checks continued`);
      }
      accountStage = 'settings-return';
      await accountPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
      // The orb only exists at this width, and the re-render that brings it
      // back is one frame — which on a software rasteriser is seconds.
      await waitForHitTarget(
        accountPage,
        'account.menu.toggle',
        'account scenario: orb never returned at full width'
      );
      const withOrb = await targetIds();

      // Drive the GL controls — the orb, then the menu row — and OBSERVE the
      // result rather than sleeping on it. The fixed 500ms/900ms waits this
      // replaces were bets on a rasteriser's frame time, and losing one
      // surfaced two clicks later as "account.settings not found".
      //
      // Each click waits for a screen render through clickAccountTarget.
      // Retry only while the source control remains, and wait for the outcome
      // on slower rasterisers too. The assertions are unchanged:
      // the GL orb must open the menu, and the menu must reach Settings.
      // `reached` is a PREDICATE, not an id, because the two things this drives
      // to no longer land in the same layer: the menu publishes a Pixi hit
      // target, while Settings' model pickers became real DOM when per-tier
      // defaults and BYO keys landed (`OrgModelsForm`, e05c7b8). Asking for a
      // hit target there waited for a control the renderer had stopped
      // drawing — and nothing said so, because this file had already left CI.
      const clickUntil = async (clickId, reached, describe) => {
        const attempts = [];
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (await reached()) return;
          // Re-click ONLY while the control is still offered. A landed click
          // removes it (the menu toggles, Settings navigates), so its absence
          // is progress to wait out — and re-clicking a toggle that already
          // worked would undo it.
          if ((await targetIds()).includes(clickId)) {
            attempts.push(await clickAccountTarget(clickId));
          }
          const settleBy = Date.now() + 20_000;
          while (Date.now() < settleBy) {
            if (await reached()) return;
            await accountPage.evaluate(
              () => new Promise((resolve) => setTimeout(resolve, 250))
            );
          }
        }
        const state = await accountPage.evaluate(() => ({
          selectedView: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
          targets: globalThis.__ATOMA_GPU__.hitTargets().map((entry) => entry.id),
          settingsBody: document.querySelector('.gpu-org-models-form') !== null,
        }));
        throw new Error(`${describe}: ${JSON.stringify({ attempts, state, accountDiagnostics })}`);
      };
      const hasTarget = (id) => async () => (await targetIds()).includes(id);

      await clickUntil(
        'account.menu.toggle',
        hasTarget('account.settings'),
        'account scenario: menu never opened from the orb'
      );
      const opened = await targetIds();

      // ...and through the menu into Settings, where the orb is drawn again at
      // a different size — a second retain of the same program.
      await clickUntil(
        'account.settings',
        // The Settings body is DOM: the account form plus, for a viewer with an
        // organisation, the models/keys panel. Its presence is what proves the
        // view rendered, and it is the layer the controls actually live in now.
        () => accountPage.evaluate(
          () => document.querySelector('.gpu-settings-rename') !== null
        ),
        'account scenario: Settings never opened from the menu'
      );
      // The DOM form proves the VIEW switched; the account control proves the
      // SCENE finished drawing. Both, before observing either — asking only
      // for the form caught the page one render early and read an empty hit
      // target list.
      // SETTLED, for the same reason: a view change clears the hit-target list
      // and republishes it on the next render, so a single read can land in
      // the gap and report nothing at all.
      const settledTargetIds = async (id, describe) => {
        const settleBy = Date.now() + READY_TIMEOUT_MS;
        while (Date.now() < settleBy) {
          const ids = await targetIds();
          if (ids.includes(id)) return ids;
          await accountPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
        }
        throw new Error(describe);
      };
      const settings = await settledTargetIds(
        'account.menu.toggle',
        'account scenario: Settings never republished its account control'
      );
      const settingsDom = await accountPage.evaluate(() => ({
        accountForm: document.querySelectorAll('.gpu-settings-rename').length,
        // The per-tier pickers: one row per tier for the account, and one per
        // tier for the organisation when the viewer may manage it.
        // `select`: each picker's `-origin` note shares its id prefix.
        accountPickers: document.querySelectorAll('select[id^="accountmodel-"]').length,
        orgPickers: document.querySelectorAll('select[id^="orgmodel-"]').length,
      }));
      // Admin limits share the settings scroll body; a second fixed overlay
      // used to paint all its fields over General and the tab bar.
      await accountPage.waitForSelector('[id^="platform-limit-"]');
      const limitsHidden = await accountPage.$eval('[id^="platform-limit-"]', input => !input.checkVisibility());
      if (!limitsHidden) throw new Error('Platform limits overlap General');
      await accountPage.click('#settings-tab-limits');
      await accountPage.waitForSelector('#settings-tab-limits[aria-selected="true"]');
      // The Settings column follows the camera after the mobile-width probe.
      // Measure only when that transition has placed the panel beside navigation.
      await accountPage.waitForFunction(() => {
        const panel = document.querySelector('#settings-panel-limits');
        const tabs = document.querySelector('.gpu-settings-tabs');
        if (!panel || !tabs) return false;
        const p = panel.getBoundingClientRect(), n = tabs.getBoundingClientRect();
        return p.left >= n.right || p.right <= n.left || p.top >= n.bottom;
      }, { timeout: 20_000 }).catch(async (error) => {
        const geometry = await accountPage.evaluate(() => ({
          panelTop: document.querySelector('#settings-panel-limits')?.getBoundingClientRect().top,
          tabsBottom: document.querySelector('.gpu-settings-tabs')?.getBoundingClientRect().bottom,
          camera: document.querySelector('.gpu-scene-camera')?.getAttribute('data-scene-camera-motion'),
        }));
        throw new Error(`Settings limits never cleared navigation: ${JSON.stringify(geometry)}`, { cause: error });
      });
      const limitsLayout = await accountPage.evaluate(() => {
        const panel = document.querySelector('#settings-panel-limits');
        const tabs = document.querySelector('.gpu-settings-tabs');
        const p = panel.getBoundingClientRect(), n = tabs.getBoundingClientRect();
        return {
          bodies: document.querySelectorAll('.gpu-org-models-form').length,
          panels: [...document.querySelectorAll('[role="tabpanel"]')].filter(p => p.checkVisibility()).length,
          navigationClear: p.left >= n.right || p.right <= n.left || p.top >= n.bottom,
          fields: [...panel.querySelectorAll('input')].every(input => input.checkVisibility()),
          panelTop: panel.getBoundingClientRect().top,
          tabsBottom: tabs.getBoundingClientRect().bottom,
          scrollTop: panel.scrollTop,
        };
      });
      if (limitsLayout.bodies !== 1 || limitsLayout.panels !== 1 || !limitsLayout.navigationClear || !limitsLayout.fields) {
        throw new Error(`Settings limits overlap: ${JSON.stringify(limitsLayout)}`);
      }
      await verifyPanelEdges(accountPage, '#settings-panel-limits', 'settings');
      await verifyAdminRailEnd(accountPage);
      // MCP is a DOM settings tab. Native disclosures must actually hide the
      // manual-token form, while remaining usable when explicitly opened.
      await accountPage.click('#settings-tab-mcp');
      await accountPage.waitForSelector('[data-testid="mcp-url"]', { visible: true });
      const mcpCompact = await accountPage.evaluate(() => ({
        open: document.querySelectorAll('.gpu-mcp-access details[open]').length,
        manualVisible: document.querySelector('.gpu-mcp-create input')?.checkVisibility(),
        url: document.querySelector('[data-testid="mcp-url"]')?.textContent,
      }));
      if (mcpCompact.open !== 0 || mcpCompact.manualVisible || mcpCompact.url !== 'https://atoma.example.com/mcp') {
        throw new Error(`MCP default view is not the browser-sign-in path: ${JSON.stringify(mcpCompact)}`);
      }
      if (process.env.ATOMA_VIZ_MCP_SCREENSHOT) {
        await accountPage.screenshot({ path: process.env.ATOMA_VIZ_MCP_SCREENSHOT });
      }
      await accountPage.click('[data-testid="mcp-manual-access"] summary');
      await accountPage.waitForSelector('.gpu-mcp-create input', { visible: true });
      await accountPage.type('.gpu-mcp-create input', 'script access');
      await accountPage.click('[data-testid="mcp-manual-access"] summary');
      if (await accountPage.$eval('.gpu-mcp-create input', input => input.checkVisibility())) {
        throw new Error('MCP manual-token form remained visible after closing its disclosure');
      }
      await accountPage.click('#settings-tab-general');
      console.log('viz MCP settings ok: URL visible, optional setup collapsed, manual access opens and closes');
      accountStage = 'account-switch';

      const countScene = () => accountPage.evaluate(() => {
        let orbs = 0;
        const walk = (node) => {
          if (node.label === 'avatar-orb') orbs += 1;
          for (const child of node.children ?? []) walk(child);
        };
        walk(globalThis.__ATOMA_GPU__.app.stage);
        return { orbs, canvases: document.querySelectorAll('canvas').length };
      });
      // Returning from MCP to General briefly overlaps the outgoing scene
      // during the camera transition. The one-canvas assertion is for the
      // settled screen, as is the retained two-orb assertion beside it.
      await accountPage.waitForFunction(() =>
        document.querySelectorAll('canvas').length === 1 &&
        document.querySelector('.gpu-scene-camera')?.getAttribute('data-scene-camera-motion') === 'settled',
        { timeout: 20_000 });
      const meshes = await countScene();

      // THE TAB-CHANGE REPRO. A view change rebuilds the scene under the SAME
      // account-control retain key, which is precisely the path a fresh-attach cannot
      // cover: the first version of the orb was destroyed by the markRoot
      // teardown and its key-matched resume() re-attached a dead mesh —
      // invisible account avatar on every tab switch, while every arm that
      // CHANGED the key (menu, Settings) still passed.
      await clickAccountTarget('nav.runs');
      await accountPage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 900)));
      const afterTab = await targetIds();
      const meshesAfterTab = await countScene();

      // The platform live list is entered and followed through the actual canvas targets.
      accountStage = 'live-runs';
      stubs['/api/runs'] = [{ id: 'trace-delivered', label: 'A delivered change ready for review.',
        startedAt: '2026-08-20T00:00:00.000Z', endedAt: '2026-08-20T00:00:01.000Z',
        projectId, projectRunId: 'eeeeeeee-1111-4222-8333-ffffffffffff' }];
      await assertLiveRuns(accountPage, {
        runs: stubs['/api/admin/live-runs'],
        updateRuns: runs => { stubs['/api/admin/live-runs'] = runs; },
        followLabel: 'A delivered change ready for review.',
      });

      accountStage = 'wit-report';
      await clickAccountTarget('nav.wit');
      await accountPage.waitForFunction(() => document.querySelector('[aria-label="Wit"]')?.textContent?.includes('STALE report.md'));
      await accountPage.waitForFunction(() => document.querySelector('.gpu-scene-camera')?.dataset.sceneCameraMotion === 'settled' &&
        document.querySelector('.gpu-cube')?.dataset.cubeTurn === 'idle');
      await clickAccountTarget('wit.open.0');
      await accountPage.waitForFunction(() => location.hash.startsWith('#/runs/trace-delivered'));
      await clickAccountTarget('nav.wit');
      await accountPage.waitForFunction(() => document.querySelector('.gpu-scene-camera')?.dataset.sceneCameraMotion === 'settled' &&
        document.querySelector('.gpu-cube')?.dataset.cubeTurn === 'idle');
      await clickAccountTarget('wit.next');
      await accountPage.waitForFunction(() => document.querySelector('section[aria-label="Wit"]')?.textContent?.includes('This page: 3 runs'));
      await clickAccountTarget('wit.latest');
      await accountPage.waitForFunction(() => document.querySelector('section[aria-label="Wit"]')?.textContent?.includes('STALE report.md'));
      // A cached refresh can wait on a slow corpus read. Keep the old receipts
      // readable and the one loading crystal visible until the request settles.
      await accountPage.waitForFunction(() => !document.querySelector('section[aria-label="Wit"] .gpu-loader'));
      holdWit = true;
      await clickAccountTarget('wit.latest');
      await accountPage.waitForFunction(() => {
        const region = document.querySelector('section[aria-label="Wit"]');
        return region?.querySelector('.gpu-loader[aria-busy="true"]') && region.textContent.includes('STALE report.md') &&
          globalThis.__ATOMA_GPU__.app.stage.getChildByLabel('loading-atoma-crystal', true);
      });
      await accountPage.screenshot({ path: join(tmpdir(), 'atoma-wit-loading.png') });
      if (!releaseWit) throw new Error('Wit refresh request was not held');
      releaseWit();
      await accountPage.waitForFunction(() => !document.querySelector('section[aria-label="Wit"] .gpu-loader'));
      console.log('viz Wit reporting ok: canvas navigation, paging, retained receipts and loading crystal during refresh');

      // THE ACTIVE ADMIN-NAV REPRO. After a send, Announcements is already the
      // selected rail destination; clicking it again must reset the receipt to
      // the empty composer. A DOM-tab test cannot prove the Pixi pointertap
      // path the user actually clicks, so drive the real hit target here.
      await clickAccountTarget('nav.announce');
      await accountPage.waitForSelector('.gpu-announce-form input[aria-label="Title — English"]', {
        timeout: READY_TIMEOUT_MS,
      });
      await verifyPanelEdges(accountPage, '.gpu-announce-form', 'announcements');
      await accountPage.type(
        '.gpu-announce-form input[aria-label="Title — English"]',
        'Smoke announcement'
      );
      await accountPage.type(
        '.gpu-announce-form textarea[aria-label="Message — English"]',
        'Exercise the active rail reset.'
      );
      const clickAnnouncementButton = async (label) => {
        const clicked = await accountPage.evaluate((wanted) => {
          const button = [...document.querySelectorAll('.gpu-announce-form button')]
            .find((candidate) => candidate.textContent?.trim() === wanted);
          if (!(button instanceof HTMLButtonElement)) return 'missing';
          // A DISABLED button swallows `click()` in silence. That silence used
          // to surface sixty seconds later as "the next label never appeared",
          // pointing at the wrong step entirely — say which button refused.
          if (button.disabled) return 'disabled';
          button.click();
          return 'clicked';
        }, label);
        if (clicked !== 'clicked') {
          throw new Error(`account scenario: announcement button ${label} is ${clicked}`);
        }
      };
      /**
       * Fill every language the translator did not.
       *
       * THIS ARM MUST NOT NEED A PROVIDER. `Send` is gated on all thirteen
       * languages carrying a title and a body, and the draft step fills them
       * from an LLM — so on a deployment with no provider (or a dead key) the
       * button stayed disabled and this arm could only pass by spending a
       * subscription on twelve translations, every single run. The form
       * already documents the way out: "an unavailable translator is not a
       * failure: the admin fills the other languages in the same fields".
       * That is what this does, through the very inputs the review phase
       * renders — so the arm exercises the same production path either way,
       * and proves the fallback works as a side effect.
       */
      const fillMissingLanguages = () =>
        accountPage.evaluate(() => {
          // React tracks a controlled input's value on the node, so assigning
          // `.value` is invisible to it. The native setter plus a bubbling
          // `input` event is what an actual keystroke looks like from React's
          // side.
          const nativeSetter = (element) =>
            Object.getOwnPropertyDescriptor(
              element instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype,
              'value'
            )?.set;
          let filled = 0;
          const fields = document.querySelectorAll(
            '.gpu-announce-form input[aria-label], .gpu-announce-form textarea[aria-label]'
          );
          for (const field of fields) {
            if (field.value.trim().length > 0) continue;
            const setter = nativeSetter(field);
            if (!setter) continue;
            setter.call(field, `[${field.getAttribute('aria-label')}]`);
            field.dispatchEvent(new Event('input', { bubbles: true }));
            filled += 1;
          }
          return filled;
        });
      const waitForAnnouncementButton = (label) =>
        accountPage.waitForFunction(
          (wanted) => [...document.querySelectorAll('.gpu-announce-form button')]
            .some((candidate) => candidate.textContent?.trim() === wanted),
          { timeout: READY_TIMEOUT_MS },
          label
        );
      await clickAnnouncementButton('Translate');
      await waitForAnnouncementButton('Send');
      // Whatever the translator managed — everything, nothing, or a deployment
      // that has no provider at all — the composer is complete after this.
      const filledByHand = await fillMissingLanguages();
      await clickAnnouncementButton('Send');
      await waitForAnnouncementButton('Confirm — this cannot be recalled');
      await clickAnnouncementButton('Confirm — this cannot be recalled');
      await accountPage.waitForSelector('.gpu-announce-form [role="status"]', {
        timeout: READY_TIMEOUT_MS,
      });
      await clickAccountTarget('nav.announce');
      await waitForAnnouncementButton('Translate');
      const announcementReset = await accountPage.evaluate(() => ({
        receipt: document.querySelector('.gpu-announce-form [role="status"]')?.textContent ?? null,
        title: document.querySelector('.gpu-announce-form input')?.value ?? null,
      }));
      accountStats = {
        boundedProjectCopy,
        withOrb,
        opened,
        settings,
        settingsDom,
        meshes,
        afterTab,
        meshesAfterTab,
        announcementReset,
        filledByHand,
        webgpuErrors: await readWebGpuErrors(accountPage),
      };
      // Exercise the actual canvas row after a full bundle reload above.
      await clickUntil('account.menu.toggle', hasTarget('auth.switchAccount'), 'account switch menu did not open');
      await Promise.all([
        accountPage.waitForNavigation({ waitUntil: 'load', timeout: READY_TIMEOUT_MS }),
        clickAccountTarget('auth.switchAccount'),
      ]);
      if (JSON.stringify(accountSwitchRequests) !== JSON.stringify([
        { path: '/auth/logout', method: 'POST', search: '' },
        { path: '/auth/login', method: 'GET', search: '?select_account=1' },
      ])) {
        throw new Error(`canvas account switch did not log out before selecting: ${JSON.stringify(accountSwitchRequests)}`);
      }
      console.log('viz account switch ok: canvas action logs out then requests account selection');
    } catch (error) {
      await accountPage.screenshot({ path: join(tmpdir(), 'atoma-account-smoke-failure.png') });
      console.error('Account smoke failure geometry:', await accountPage.evaluate(() =>
        [...document.querySelectorAll('.gpu-project-mcp, .gpu-assistant-header, .gpu-project-mcp-toggle, .gpu-project-mcp-own-agent > summary')]
          .map(node => ({ element: node.className || node.tagName, box: node.getBoundingClientRect().toJSON(),
            hidden: node.closest('[hidden]') !== null, expanded: node.getAttribute('aria-expanded'),
            scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight }))));
      throw error;
    } finally {
      await accountPage.close();
    }

    const accountHas = (ids, id) => ids.includes(id);
    if (
      // ARMED: the adversarial project-row label reached the real renderer, stayed one
      // line, and fitted the measured Pixi width rather than a character-count
      // approximation.
      accountStats.boundedProjectCopy.length < 1 ||
      accountStats.boundedProjectCopy.some((label) =>
        label.wordWrap !== false ||
        label.height > label.lineHeight + 1 ||
        label.width > label.wordWrapWidth + 0.5
      ) ||
      // ARMED, on the OUTCOME rather than the mechanism: at least one label
      // had to give something up, or these `mmmm`/`WWWW` fixtures stopped
      // being adversarial and the wide-glyph failure is no longer exercised.
      // It used to require `scaleX < 0.99`, i.e. that the x-squeeze backstop
      // fired — but copy is now ellipsised to a MEASURED width before it is
      // drawn, so a correctly bounded label reaches the stage at scale 1 and
      // that clause failed on the fix rather than on any real overflow.
      !accountStats.boundedProjectCopy.some(
        (label) => label.scaleX < 0.99 || /…$/.test(label.text)
      ) ||
      // ARMED: the gated chrome actually drew the account orb.
      !accountHas(accountStats.withOrb, 'account.menu.toggle') ||
      // Closed, the menu contributes nothing.
      accountHas(accountStats.withOrb, 'auth.signOut') ||
      // Open, it carries its actions and the other organisation.
      !accountHas(accountStats.opened, 'auth.signOut') ||
      !accountHas(accountStats.opened, 'account.settings') ||
      !accountHas(accountStats.opened, 'org.switch.org-b') ||
      // Settings is reachable from the menu, drew its chrome, and offers a
      // picker per tier — in DOM since BYO keys and org defaults moved them
      // out of the GL scene (e05c7b8). This asked for the retired Pixi cells
      // `settings.model.1.default` / `settings.model.3.2` until 2026-08-28.
      !accountHas(accountStats.settings, 'account.menu.toggle') ||
      accountStats.settingsDom.accountForm !== 1 ||
      accountStats.settingsDom.accountPickers !== 3 ||
      accountStats.settingsDom.orgPickers !== 3 ||
      // Settings draws TWO orbs — the global account control and profile — in
      // their own slots. One meant the slots were evicting each other.
      accountStats.meshes.orbs !== 2 ||
      accountStats.meshes.canvases !== 1 ||
      // After a tab change the account orb SURVIVES the same-key rebuild and
      // the Settings one is swept: exactly one mesh, and the control with it.
      !accountHas(accountStats.afterTab, 'account.menu.toggle') ||
      accountStats.meshesAfterTab.orbs !== 1 ||
      // The ACTIVE canvas destination itself returned the sent receipt to a
      // fresh composer; neither stale success copy nor stale title survived.
      accountStats.announcementReset.receipt !== null ||
      accountStats.announcementReset.title !== '' ||
      // This page is the one that compiles the account orb's own shader.
      accountStats.webgpuErrors.length > 0 ||
      accountDiagnostics.length > 0
    ) {
      throw new Error(`GPU account smoke failed: ${JSON.stringify({
        boundedProjectCopy: accountStats.boundedProjectCopy,
        withOrb: accountStats.withOrb.filter((id) => id.startsWith('account.')),
        opened: accountStats.opened.filter((id) => id.startsWith('auth.') || id.startsWith('org.') || id.startsWith('account.')),
        settings: accountStats.settings.filter((id) => id.startsWith('settings.')),
        settingsDom: accountStats.settingsDom,
        meshes: accountStats.meshes,
        afterTab: accountStats.afterTab.filter((id) => id.startsWith('account.')),
        meshesAfterTab: accountStats.meshesAfterTab,
        announcementReset: accountStats.announcementReset,
        webgpuErrors: accountStats.webgpuErrors,
        accountDiagnostics,
      })}`);
    }
    console.log(
      `viz GPU account ok: menu opened with ${accountStats.opened.filter((id) => id.startsWith('org.switch.')).length} org switch, settings reached with 2 orbs, account orb survived the tab change, active Announcements reset its receipt` +
        (accountStats.filledByHand > 0
          ? `; ${accountStats.filledByHand} announcement field(s) typed by hand — no translator on this deployment, which is the documented fallback and costs nothing`
          : '; announcement translated by the configured provider')
    );

    // A LIVE run's polling must not rebuild the GPU scene when nothing
    // changed. The trace polls every 1s and the index every 2s; before the
    // reference-stability fixes (spinner flag in the snapshot, per-render
    // byNamespace object, mergeRunDelta returning a copy for an empty delta)
    // that was ~2.5 full scene rebuilds per second — measured as the frame
    // drops on live runs. The repo's own runs/ are all ended (polling stops),
    // so this arm serves its OWN synthetic live run from a temp dir.
    const liveDir = await mkdtemp(join(tmpdir(), 'viz-live-smoke-'));
    const livePort = await freePort();
    let liveServer = null;
    let liveStats;
    const livePage = await newWebGpuPage(browser);
    try {
      const now = Date.now();
      const liveRun = {
        id: 'smoke-live-run',
        label: 'smoke: synthetic live run',
        startedAt: new Date(now - 60_000).toISOString(),
        events: [
          { id: 'ev1', kind: 'llm', role: 'plan', ts: now - 50_000, title: 'plan' },
          { id: 'ev2', kind: 'tool', ts: now - 40_000, title: 'write_file' },
          { id: 'ev3', kind: 'llm', role: 'execute', ts: now - 5_000, title: 'execute' },
        ],
      };
      const runPath = join(liveDir, 'smoke-live-run.json');
      const writeRun = async () => {
        // Atomic: the server reads this file on every poll, and a torn JSON
        // would surface as a spurious 500 in the diagnostics.
        await writeFile(`${runPath}.tmp`, JSON.stringify(liveRun));
        await rename(`${runPath}.tmp`, runPath);
      };
      await writeRun();
      await writeFile(
        join(liveDir, 'index.json'),
        JSON.stringify([{
          id: liveRun.id,
          label: liveRun.label,
          startedAt: liveRun.startedAt,
          hasError: false,
        }])
      );
      liveServer = spawn(
        process.execPath,
        ['dist/viz/server.js', '--host', '127.0.0.1', '--port', String(livePort), '--dir', liveDir],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      const liveDeadline = Date.now() + 10_000;
      while (Date.now() < liveDeadline) {
        try {
          const response = await fetch(`http://127.0.0.1:${livePort}/api/runs`);
          if (response.ok) break;
        } catch {
          // Server still starting.
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      await livePage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
      let tracePolls = 0;
      livePage.on('request', (request) => {
        if (request.url().includes('/api/runs/')) tracePolls += 1;
      });
      await livePage.goto(`http://127.0.0.1:${livePort}/?atomaDiag=1`, { waitUntil: 'load' });
      await livePage.waitForSelector('.gpu-ui-host[data-gpu-backend]', { timeout: READY_TIMEOUT_MS });
      await passArrivalGate(livePage);
      // The trace poll under test only runs while the RUNS view is open.
      await openView(livePage, 'Runs');
      await livePage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1500)));

      const readCount = () =>
        livePage.evaluate(() =>
          Number(document.querySelector('.gpu-ui-host').dataset.gpuRenderCount ?? 0));
      const pollsBefore = tracePolls;
      const idleStart = await readCount();
      // ARM ON THE POLLS, NOT ON THE CLOCK. The trace poll fires every 1s, but a
      // saturated main thread stretches that: under a software rasteriser a
      // fixed 5s window observed exactly 3 polls — the floor this arm asserts,
      // with nothing left for a slower runner. Waiting for the fourth poll keeps
      // the same window on a fast machine and cannot under-arm on a slow one.
      const pollDeadline = Date.now() + 90_000;
      while (tracePolls - pollsBefore < 4 && Date.now() < pollDeadline) {
        await livePage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
      }
      const idleEnd = await readCount();
      const idlePolls = tracePolls - pollsBefore;

      // A real event lands: the very next delta must rebuild the scene, or
      // "no rebuilds" above would also pass on a UI that stopped updating.
      liveRun.events.push({ id: 'ev4', kind: 'tool', ts: Date.now(), title: 'read_file' });
      await writeRun();
      // Same reason: wait for the rebuild rather than for a duration that has to
      // contain one. A miss still fails the assertion below — it just fails on
      // the renderer's behaviour instead of on the runner's speed.
      const rebuildDeadline = Date.now() + 90_000;
      let afterEvent = await readCount();
      while (afterEvent <= idleEnd && Date.now() < rebuildDeadline) {
        await livePage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
        afterEvent = await readCount();
      }

      // Enough distinct rows to browse both panes before the next real delta.
      for (let index = 0; index < 200; index++) liveRun.events.push({
        id: `anchor-seed-${index}`, kind: 'llm', role: 'execute', ts: Date.now() - 200 + index,
      });
      await writeRun();
      await livePage.waitForFunction(() => globalThis.__ATOMA_GPU__.hitTargets()
        .some(target => target.id === 'event.anchor-seed-199'), { timeout: READY_TIMEOUT_MS }).catch(async error => {
          console.error('Live anchor setup:', await livePage.evaluate(() => ({
            visible: document.visibilityState, focus: document.hasFocus(),
            targets: globalThis.__ATOMA_GPU__?.hitTargets().map(target => target.id),
            text: document.querySelector('.gpu-a11y-bridge')?.textContent?.slice(-2000),
          })));
          throw error;
        });
      await assertLiveTimelineAnchoring(livePage, async () => {
        liveRun.events.push(
          { id: 'anchor-new-1', kind: 'llm', role: 'execute', ts: Date.now() },
          { id: 'anchor-new-2', kind: 'llm', role: 'execute', ts: Date.now() + 1 }
        );
        await writeRun();
      });

      liveStats = {
        idlePolls,
        idleRebuilds: idleEnd - idleStart,
        rebuildsAfterEvent: afterEvent - idleEnd,
        webgpuErrors: await readWebGpuErrors(livePage),
      };
      await livePage.evaluate(() => {
        const button = [...document.querySelectorAll('.gpu-a11y-bridge button')]
          .find(element => element.textContent.startsWith('Progress'));
        if (!button) throw new Error('live run has no progress control');
        button.click();
      });
      liveRun.events.push({ id: 'progress-write', kind: 'tool', ts: Date.now(), name: 'write_file',
        args: { path: 'live-progress.txt', content: 'A newly confirmed file' }, result: { ok: true } });
      await writeRun();
      await livePage.waitForFunction(() => [...document.querySelectorAll('.gpu-a11y-bridge button')]
        .some(element => element.textContent === 'live-progress.txt'), { timeout: READY_TIMEOUT_MS });
      console.log('viz GPU live progress ok: newly confirmed file appeared without reopening the run');
    } finally {
      await livePage.close();
      if (liveServer) liveServer.kill('SIGTERM');
      await rm(liveDir, { recursive: true, force: true });
    }

    if (
      // ARMED: the 1s live poll was actually running — with no polls, zero
      // rebuilds would be a scenario that never tested anything.
      liveStats.idlePolls < 3 ||
      // THE ASSERTION: empty polls leave the scene alone...
      liveStats.idleRebuilds !== 0 ||
      // ...and a real delta still reaches it.
      liveStats.rebuildsAfterEvent < 1 ||
      liveStats.webgpuErrors.length > 0
    ) {
      throw new Error(`GPU live-poll stability failed: ${JSON.stringify(liveStats)}`);
    }
    console.log(
      `viz GPU live poll ok: ${liveStats.idlePolls} empty polls, 0 rebuilds; real event rebuilt ${liveStats.rebuildsAfterEvent}x`
    );
  } finally {
    await browser.close();
  }

  const fallbackBrowser = await puppeteer.launch({
    headless: true,
    // Do not let Chrome conceal a scrollbar that the product forgot to remove.
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
    protocolTimeout: PROTOCOL_TIMEOUT_MS,
  });
  try {
    const page = await fallbackBrowser.newPage();
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
    const diagnostics = [];
    page.on('console', (message) => {
      if (
        (message.type() === 'error' || message.type() === 'warn') &&
        !isEnvironmentNoise(message.text())
      ) {
        diagnostics.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => diagnostics.push(`pageerror: ${error.message}`));
    page.on('requestfailed', (request) => {
      diagnostics.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 400) {
        diagnostics.push(`http ${response.status()}: ${response.url()}`);
      }
    });
    await page.goto(`http://127.0.0.1:${port}/?renderer=webgl&atomaDiag=1`, {
      waitUntil: 'load',
    });
    await page.waitForSelector('.gpu-ui-host[data-gpu-backend="webgl"]', { timeout: READY_TIMEOUT_MS });
    await assertLiveMarkBead(page);
    await passArrivalGate(page);
    await openView(page, 'Runs');
    await assertPointerLitMark(page);
    const fallbackCursorEnv = await readCursorEnvironment(page);
    await page.mouse.move(640, 400);
    if (fallbackCursorEnv.expected) {
      await page.waitForSelector('.atoma-pointer-cursor[data-visible="true"]', {
        timeout: READY_TIMEOUT_MS,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 180));
    const fallbackResult = await page.evaluate(() => ({
      canvases: document.querySelectorAll('canvas').length,
      cursorX: document.querySelector('.atoma-pointer-cursor')?.getAttribute('data-x'),
      cursorY: document.querySelector('.atoma-pointer-cursor')?.getAttribute('data-y'),
    }));
    const fallbackCardMaterialStats = await readTimelineCardMaterials(page);
    if (
      fallbackResult.canvases !== 1 ||
      (fallbackCursorEnv.expected && fallbackResult.cursorX !== '640') ||
      (fallbackCursorEnv.expected && fallbackResult.cursorY !== '400') ||
      !timelineCardsUseSharedMaterial(fallbackCardMaterialStats) ||
      diagnostics.length > 0
    ) {
      throw new Error(`GPU fallback diagnostics: ${JSON.stringify({
        fallbackResult,
        fallbackCardMaterialStats,
        diagnostics,
      })}`);
    }
    console.log(
      `viz GPU fallback ok: WebGL, ${fallbackCardMaterialStats.eventIds.length} cards in one ` +
        `shared diffuse + normal mesh${fallbackCursorEnv.expected ? '' : ' (pointer cursor not checked)'}`
    );
  } finally {
    await fallbackBrowser.close();
  }
} finally {
  server.kill('SIGTERM');
  await rm(fixtureDir, { recursive: true, force: true });
}
