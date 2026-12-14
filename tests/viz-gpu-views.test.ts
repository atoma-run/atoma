import { drawWit } from '../src/viz/client-gl/renderer/views/wit.js';
import { UI_CSS_VARS, UI_SPACE } from '../src/viz/client-gl/ui-layout.js';
import { RUN_SHUTDOWN_MESSAGE } from '../src/contracts/runShutdown.js';
import { relativeTime } from '../src/viz/client-gl/renderer/relative-time.js';
import { drawPlatform } from '../src/viz/client-gl/renderer/views/platform.js';
import { platformStatsFixture } from './helpers/platformStats.js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { CanvasTextMetrics, Container, Graphics, Rectangle } from 'pixi.js';
import type { FederatedPointerEvent, Text, Ticker } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_TABLES_DDL, type Viewer } from '../src/auth/store.js';
import { ProjectService } from '../src/projects/service.js';
import { ProjectStore } from '../src/projects/store.js';
import { I18N_CATALOGS, translate } from '../src/viz/client/i18n-catalog.js';
import type {
  BurninRow,
  GoalGuidance,
  RegistrySummary,
  RegistryType,
  RunIndexEntry,
  SkillSummary,
  VizEvent,
  VizNotification,
  VizProject,
  VizProjectRun,
  VizRun,
} from '../src/viz/client/types.js';
import {
  BACKGROUND_SETTLE_MS,
  BUTTON_LABEL_INSET,
  GpuRenderer,
  NAV_HOVER_SCALE,
  TOUCH_SCROLL_SLOP_PX,
  emptyRenderMetrics,
} from '../src/viz/client-gl/gpu-renderer.js';
import type {
  GpuDataSnapshot,
  GpuRenderSnapshot,
  RendererCtx,
} from '../src/viz/client-gl/gpu-renderer.js';
import {
  prefersReducedMotion,
  setReducedMotionOverrideForTests,
} from '../src/viz/client-gl/renderer/motion.js';
import { drawBurnin } from '../src/viz/client-gl/renderer/views/burnin.js';
import { workspaceReaderHeight } from '../src/viz/client-gl/renderer/views/workspace.js';
import { workspaceSplit, workspaceSplitForViewport } from '../src/viz/client-gl/workspace-browser.js';
import { drawResultPanel } from '../src/viz/client-gl/renderer/views/result.js';
import { modelShade, projectAsideLayout, projectAsideReserve, PROJECT_ASIDE_COLLAPSED_WIDTH, PROJECT_ASIDE_GAP } from '../src/viz/client-gl/renderer/views/project-overview.js';
import { runCostBreakdown } from '../src/contracts/runCostBreakdown.js';
import { drawRunActivity } from '../src/viz/client-gl/renderer/views/run-activity.js';
import {
  COMPACT_VALUE_MAX_CHARS,
  DETAIL_CARD_MIN_WIDTH,
  DETAIL_PAIR_GAP,
  detailColumnWidth,
  detailNodeWidth,
} from '../src/viz/client-gl/renderer/detail-layout.js';
import {
  drawProjects,
  PROJECTS_COLUMN_INSET,
  PROJECTS_MCP_GUIDE_HEIGHT,
  PROJECTS_MCP_GUIDE_NARROW_HEIGHT,
  PROJECTS_MCP_GUIDE_ASSISTANT_HEIGHT,
  PROJECTS_MCP_GUIDE_ASSISTANT_NARROW_HEIGHT,
  PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_HEIGHT,
  PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_NARROW_HEIGHT,
  PROJECTS_MCP_GUIDE_TOP,
  PROJECTS_SELECTED_MCP_GUIDE_TOP,
  PROJECTS_NARROW_CONTENT_WIDTH,
  PROJECTS_ROW_PAD,
  REPOSITORY_ICON_GAP,
  REPOSITORY_ICON_SIZE,
  projectsColumn,
  projectsGuideHeight,
  projectsGuideLayoutHeight,
  projectSectionLayout,
  projectsGpuContentTop,
} from '../src/viz/client-gl/renderer/views/projects.js';
import {
  drawSidebar,
  FOCUS_SIDEBAR_BUTTON_WIDTH,
  focusRailChromeLayout,
  focusRailFpsScale,
  overviewRailChromeLayout,
  sidebarLayout,
  utilityDockOpacity,
} from '../src/viz/client-gl/renderer/views/sidebar.js';
import { clampSceneTuningPosition } from '../src/viz/client-gl/tuning.js';
import {
  drawViewFrame,
  viewFrame,
  viewFrameGutterRects,
  VIEW_FRAME_CONTENT_TOP,
  VIEW_FRAME_PAD,
  VIEW_FRAME_TITLE_Y,
} from '../src/viz/client-gl/renderer/view-frame.js';
import { overlayMenuClip } from '../src/viz/client-gl/renderer/overlay-menu-clip.js';
import { PARTIAL_CONTINUE_PREFIX, landingCause, partialCauseKeys } from '../src/viz/client-gl/partial-run.js';
import {
  accountMenuLayout,
  drawAccountMenu,
} from '../src/viz/client-gl/renderer/views/account-menu.js';
import {
  drawLocaleMenu,
  localeMenuLayout,
} from '../src/viz/client-gl/renderer/views/locale-menu.js';
import {
  drawNotificationsBell,
  drawNotificationsMenu,
  notificationsMenuLayout,
  notificationTarget,
  wrapNotificationBody,
  NOTIFICATION_BODY_MAX_LINES,
} from '../src/viz/client-gl/renderer/views/notifications-menu.js';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '../src/contracts/locales.js';
import {
  drawSettings,
  MEMBER_ROW_HEIGHT,
  organisationPanelLayout,
  SETTINGS_BODY_TOP,
} from '../src/viz/client-gl/renderer/views/settings.js';
import {
  attachAtomaMark,
  ATOMA_MARK_ENV_MIN_SCALE,
  ATOMA_MARK_HEADER_SCALE,
  ATOMA_MARK_LOCAL_CENTER,
  ATOMA_MARK_OVERVIEW_RAIL_SCALE,
  interpolateAtomaMarkPlacement,
} from '../src/viz/client-gl/renderer/atoma-mark.js';
import { drawWelcome, welcomeLayout, WELCOME_SHOW_INSPECT } from '../src/viz/client-gl/renderer/views/welcome.js';
import { WELCOME_LEGAL_LINKS } from '../src/viz/client-gl/legal-links.js';
import {
  pinMarkElapsedMs,
  setMarkBeadVisible,
} from '../src/viz/client-gl/renderer/mark-clock.js';
import { MARK_SURGE, setMarkCoreSurge } from '../src/viz/client-gl/renderer/mark-surge.js';
import { drawRegistry } from '../src/viz/client-gl/renderer/views/registry.js';
import { BUTTON_ICON_SPACE } from '../src/viz/client-gl/button-icons.js';
import {
  drawRuns,
  eventDecisionLeft,
  layoutRunActions,
  RUN_PICKER_CONTROL_HEIGHT,
  RUN_PICKER_CONTROL_TOP,
  RUN_PICKER_HORIZONTAL_INSET,
  RUNS_TWO_PANE_MIN_WIDTH,
  runsPaneLayout,
  runsPickerControlLayout,
  RUNS_FACTS_SIZE,
  RUNS_PROJECT_TITLE_HEIGHT,
} from '../src/viz/client-gl/renderer/views/runs.js';
import { drawSkills } from '../src/viz/client-gl/renderer/views/skills.js';
import { drawRunPicker } from '../src/viz/client-gl/renderer/views/run-picker.js';
import { formatFileSize, RUN_STATUS_GLYPH } from '../src/viz/client/run-utils.js';
import { COMPUTE_RESULTS_WAITING_GLYPH } from '../src/viz/client-gl/compute-results.js';
import { timelineConnectorGeometry } from '../src/viz/client-gl/renderer/timeline-rails.js';
import {
  ADMIN_VIEWS,
  DOC_THEMES,
  isRoutableView,
  visibleViews,
  type GpuUiState,
  SIDEBAR_GROUPS,
} from '../src/viz/client-gl/store.js';
import {
  docsViewLayout,
  drawDocs,
} from '../src/viz/client-gl/renderer/views/docs.js';
import {
  DOC_PAGES,
  docsCatalogKeys,
} from '../src/viz/client-gl/docs-content.js';
import type { AuthUiSnapshot } from '../src/viz/client-gl/AuthControls.js';
import {
  DETAIL_MEASURE,
  GPU_COLORS,
  GPU_LAYOUT,
  SIDEBAR_COMPACT_MAX_VIEWPORT,
  sidebarIsCompactForViewport,
  sidebarWidthForViewport,
} from '../src/viz/client-gl/theme.js';
import { buildAtomaMarkFrame } from '../src/viz/client-gl/brand-mark.js';
import { drawAdmin } from '../src/viz/client-gl/renderer/views/admin.js';
import { drawJournal } from '../src/viz/client-gl/renderer/views/journal.js';
import { drawLedger } from '../src/viz/client-gl/renderer/views/ledger.js';
import { drawLiveRuns } from '../src/viz/client-gl/renderer/views/live-runs.js';
import { drawSentinel } from '../src/viz/client-gl/renderer/views/sentinel.js';

// ---------------------------------------------------------------------------
// Recording context: implements RendererCtx without a GPU. Pixi Container /
// Graphics / Rectangle construct headless; Text does not (canvas measurement),
// so text() returns a stub whose height estimate lets views size scroll panes.
// ---------------------------------------------------------------------------

interface RecordedText {
  parent: Container;
  value: string;
  x: number;
  y: number;
  /** The style fields assertions read; anything else stays opaque. */
  options?: { size?: number; width?: number; color?: number; alpha?: number; mono?: boolean; singleLine?: boolean };
  node: Text;
}

interface RecordedButton {
  parent: Container;
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  active: boolean;
  spinning?: boolean;
  disabled?: boolean;
  /** The colour the button wears (its outcome, on a run picker row). */
  accent?: number;
  /** A row title's own label size and colour. */
  labelStyle?: { size?: number; color?: number };
  onActivate?: (id: string) => void;
}

interface RecordedLink {
  parent: Container;
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  onActivate: (id: string) => void;
}

interface RecordedEventCard {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  selected: boolean;
  /** The card's content container, so a test can group its labels. */
  content: Container;
}

interface RecordingCtx extends RendererCtx {
  texts: RecordedText[];
  buttons: RecordedButton[];
  filterButtons: RecordedButton[];
  /** Hover bubbles the view declared, in renderer space. */
  tooltips: { x: number; y: number; width: number; height: number; text: string; lane?: { x: number; width: number } }[];
  /** Panel frames, with the layer each was drawn into. */
  panels: { parent: Container; x: number; y: number; width: number; height: number }[];
  /** Account orbs the view asked the renderer to retain, in draw order. */
  retainedOrbs: {
    slot: string;
    x: number;
    y: number;
    size: number;
    photoUrl: string | null;
    seed: string;
    interactive: boolean;
  }[];
  repositoryIcons: { parent: Container; x: number; y: number; size: number }[];
  privateRepositoryIcons: { parent: Container; x: number; y: number; size: number }[];
  links: RecordedLink[];
  statCards: { parent: Container; id: string; label: string; value: string }[];
  atomButtons: RecordedButton[];
  eventCards: RecordedEventCard[];
  tickers: ((ticker: Ticker) => void)[];
  exitCalls: number;
  tuningRows: { key: string; x: number; y: number; width: number }[];
}

function textStub(value: string, options?: { size?: number }): Text {
  const lines = value.length === 0 ? 1 : Math.ceil(value.length / 80);
  const anchor = {
    x: 0,
    y: 0,
    set(x: number, y = 0) {
      this.x = x;
      this.y = y;
    },
  };
  return {
    height: lines * 16,
    // Layout that reads a label back — the event card places its actor column
    // after the title's MEASURED width — needs a width here, or it computes
    // NaN and the test proves nothing.
    width: value.length * ((options?.size ?? 12) * 0.58),
    text: value,
    anchor,
    position: { set() {} },
    style: {},
    alpha: 1,
    eventMode: 'none',
  } as unknown as Text;
}

/**
 * The ellipsis fit `GpuRenderer.fitText` performs, over `textStub`'s advance
 * model — so a recorded button label is the copy a viewer would actually read.
 */
function fitStub(value: string, maxWidth: number, options?: { size?: number }): string {
  if (maxWidth <= 0) return '';
  if (textStub(value, options).width <= maxWidth) return value;
  if (textStub('…', options).width > maxWidth) return '';
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (textStub(`${value.slice(0, mid)}…`, options).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return low === 0 ? '…' : `${value.slice(0, low)}…`;
}

function createRecordingCtx(): RecordingCtx {
  const ctx: RecordingCtx = {
    sidebarScrollY: 0, sidebarScrollMax: 0, sidebarBounds: null,
    relativeTime,
    // No renderer here, on purpose. The crystal's refraction pass needs one and
    // must SKIP itself without one — these tests are the standing proof that the
    // mark still builds and lays out in a context that cannot render off-screen.
    pixiRenderer: undefined as unknown as RecordingCtx['pixiRenderer'],
    root: new Container(),
    markRoot: new Container(),
    texts: [],
    tooltips: [],
    buttons: [],
    filterButtons: [],
    tuningRows: [],
    statCards: [],
    atomButtons: [],
    eventCards: [],
    tickers: [],
    exitCalls: 0,
    panels: [],
    retainedOrbs: [],
    repositoryIcons: [],
    privateRepositoryIcons: [],
    links: [],
    metrics: emptyRenderMetrics(),
    runsScroll: null,
    timelineMinimapScroll: null,
    timelineMinimapMotion: null,
    timelineMinimapPosition: null,
    // Headless retention stub: no renderer, so no textures to retain — every
    // call attaches a fresh mark, which is what the layout assertions read.
    // The orb is a Mesh with a shader and a decoded texture: recording the
    // retain call is what a headless context can honestly observe.
    retainAvatarOrb(slot, x, y, size, photoUrl, seed, interactive) {
      ctx.retainedOrbs.push({ slot, x, y, size, photoUrl, seed, interactive });
    },
    retainAtomaMark(x, y, visualScale, options) {
      attachAtomaMark(
        ctx.markRoot,
        (callback) => ctx.tickers.push(callback),
        x,
        y,
        visualScale,
        undefined,
        options
      );
    },
    scrollMax: {},
    scrollReveal: null,
    runGoalBounds: null,
    runGoalScrollY: 0,
    runGoalScrollMax: 0,
    detailScrollY: 0,
    detailScrollMax: 0,
    detailBounds: null,
    roleRowTransition: null,
    seenAnimatedControls: new Set<string>(),
    previousFilterBounds: new Map(),
    text(parent, value, x, y, options) {
      const node = textStub(value, options);
      ctx.texts.push({ parent, value, x, y, options, node });
      ctx.metrics.visibleLabels.push(value);
      return node;
    },
    repositoryIcon(parent, x, y, size) {
      ctx.repositoryIcons.push({ parent, x, y, size });
      return null;
    },
    privateRepositoryIcon(parent, x, y, size) {
      ctx.privateRepositoryIcons.push({ parent, x, y, size });
      const container = new Container();
      parent.addChild(container);
      return container;
    },
    linkRegion(parent, id, label, x, y, width, height, onActivate) {
      ctx.links.push({ parent, id, label, x, y, width, height, onActivate });
      ctx.recordHitTarget(parent, { id, role: 'link', label, x, y, width, height });
      const container = new Container();
      container.position.set(x, y);
      parent.addChild(container);
      return container;
    },
    // The SAME advance model `textStub` reports as a label's width, so a view
    // that measures copy and then reads the drawn label back sees one
    // consistent geometry. jsdom has no font metrics to offer either way.
    measureText(value, options) {
      return textStub(value, options).width;
    },
    fitText(value, maxWidth, options) {
      return fitStub(value, maxWidth, options);
    },
    panel(parent, x, y, width, height) {
      ctx.panels.push({ parent, x, y, width, height });
      const graphics = new Graphics();
      graphics.rect(x, y, Math.max(0, width), Math.max(0, height));
      parent.addChild(graphics);
      return graphics;
    },
    tooltip(parent, region) {
      const start = parent.toGlobal({ x: region.x, y: region.y });
      // Projected like the renderer's: a lane local to a scrolled pane is not the column's x.
      const projected = { ...region, x: start.x, y: start.y,
        ...(region.lane ? { lane: { x: parent.toGlobal({ x: region.lane.x, y: 0 }).x, width: region.lane.width } } : {}) };
      ctx.tooltips.push(projected);
      return projected;
    },
    recordHitTarget(parent, target) {
      const start = parent.toGlobal({ x: target.x, y: target.y });
      const end = parent.toGlobal({
        x: target.x + target.width,
        y: target.y + target.height,
      });
      const projected = {
        ...target,
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
      };
      ctx.metrics.hitTargets.push(projected);
      return projected;
    },
    tuningRow(parent, key, x, y, width) {
      ctx.tuningRows.push({ key, x, y, width });
      ctx.recordHitTarget(parent, {
        id: `tuning:${key}`,
        role: 'slider',
        label: key,
        x,
        y,
        width,
        height: 22,
      });
      return { trackLocalX: x, trackWidth: width };
    },
    turnSlider(parent, x, y, width, label, liveLabel) {
      ctx.text(parent, label, x, y);
      ctx.text(parent, liveLabel, x + width - 40, y);
      ctx.recordHitTarget(parent, {
        id: 'welcome.turn',
        role: 'slider',
        label,
        x,
        y,
        width,
        height: 28,
      });
      ctx.recordHitTarget(parent, {
        id: 'welcome.turnLive',
        role: 'button',
        label: liveLabel,
        x: x + width - 40,
        y,
        width: 40,
        height: 28,
      });
    },
    markBeadCheck(parent, id, x, y, width, label) {
      ctx.text(parent, label, x, y);
      ctx.recordHitTarget(parent, {
        id,
        role: 'checkbox',
        label,
        x,
        y,
        width,
        height: 28,
      });
    },
    filterBlockFrame(parent, block) {
      const graphics = new Graphics();
      graphics.rect(block.x, block.y, block.width, block.height);
      parent.addChild(graphics);
      return graphics;
    },
    // Mirrors the renderer: a labelled render group at the parent's origin,
    // so the tests below can assert which band each animated control joined.
    animatedLayer(parent, label) {
      const layer = new Container({ isRenderGroup: true });
      layer.label = label;
      parent.addChild(layer);
      return layer;
    },
    collapseCaret(parent) {
      const graphics = new Graphics();
      parent.addChild(graphics);
      return graphics;
    },
    detailMask(x, y, width, height) {
      const mask = new Graphics();
      mask.rect(x, y, width, height);
      mask.eventMode = 'none';
      ctx.root.addChild(mask);
      return mask;
    },
    button(
      parent,
      id,
      role,
      label,
      x,
      y,
      width,
      height,
      active,
      onActivate,
      accent,
      _centerLabel,
      spinning,
      labelMaxWidth,
      _labelY,
      accessibleLabel,
      disabled,
      _iconKind,
      labelStyle
    ) {
      // The real `button()` FITS its label to its own width against measured
      // glyphs, so views hand it unbounded copy on purpose. Recording the raw
      // string would let a row that visibly overflows pass a bounded-copy
      // assertion. The hit target keeps the FULL label: that is the
      // accessible name, and it is not what the button clips.
      ctx.buttons.push({
        parent,
        id,
        label: fitStub(
          label,
          Math.max(0, Math.min(width - 20, labelMaxWidth ?? Number.POSITIVE_INFINITY)),
          { size: labelStyle?.size ?? 11 }
        ),
        x,
        y,
        width,
        height,
        active,
        spinning: spinning === true,
        disabled: disabled === true,
        ...(typeof accent === 'number' ? { accent } : {}),
        ...(labelStyle ? { labelStyle } : {}),
        onActivate,
      });
      ctx.recordHitTarget(parent, {
        id,
        role,
        label: accessibleLabel ?? label,
        x,
        y,
        width,
        height,
      });
      const container = new Container();
      parent.addChild(container);
      return container;
    },
    navButton(parent, id, label, x, y, width, height, active, onActivate, options) {
      ctx.buttons.push({ parent, id, label, x, y, width, height, active, onActivate });
      ctx.recordHitTarget(parent, { id, role: 'tab', label, x, y, width, height });
      if (options?.tooltip) {
        ctx.tooltip(parent, { x, y, width, height, text: options.tooltip,
          ...(options.tooltipLane ? { lane: options.tooltipLane } : {}) });
      }
      const container = new Container();
      parent.addChild(container);
      return container;
    },
    filterButton(parent, id, label, x, y, width, height, active) {
      ctx.filterButtons.push({ parent, id, label, x, y, width, height, active });
      ctx.recordHitTarget(parent, {
        id,
        role: 'button',
        label,
        x,
        y,
        width,
        height,
      });
      const container = new Container();
      parent.addChild(container);
      return container;
    },
    statCard(parent, id, label, value) {
      ctx.statCards.push({ parent, id, label, value });
      const container = new Container();
      parent.addChild(container);
      return container;
    },
    atomButton(parent, id, label, _tier, x, y, width, height, active) {
      ctx.atomButtons.push({ parent, id, label, x, y, width, height, active });
      ctx.recordHitTarget(parent, {
        id,
        role: 'button',
        label,
        x,
        y,
        width,
        height,
      });
      const container = new Container();
      parent.addChild(container);
      return container;
    },
    eventCard(parent, id, x, y, width, height, _accent, selected, onActivate) {
      const content = new Container();
      content.on('pointertap', () => onActivate(`event.${id}`));
      ctx.eventCards.push({ id, x, y, width, height, selected, content });
      ctx.recordHitTarget(parent, {
        id,
        role: 'button',
        label: id,
        x,
        y,
        width,
        height,
      });
      parent.addChild(content);
      return content;
    },
    addTicker(callback) {
      ctx.tickers.push(callback);
    },
    drawExitingFilterButtons() {
      ctx.exitCalls += 1;
    },
    animateEnteringFilterSpace() {},
  };
  return ctx;
}

// ---------------------------------------------------------------------------
// Snapshot factories. `t` resolves through the REAL English catalog so any
// hardcoded label diverging from i18n fails these tests.
// ---------------------------------------------------------------------------

const t = (key: string, vars?: Record<string, unknown>): string =>
  translate('en', key, vars);

function makeState(overrides: Partial<GpuUiState> = {}): GpuUiState {
  const noop = () => {};
  return {
    compactDetailView: null, docsArticleScrollY: 0, docsIndexScrollY: 0, compactRunSummaryOpen: false, compactRunFiltersOpen: false,
    view: 'runs',
    sceneCameraMode: 'overview',
    locale: 'en',
    focusedProjectRunId: null,
    projectRunFocusRequest: 0,
    selectedRunId: null,
    resultRunId: null,
    resultActionStatus: null,
    resultDetailsOpen: false,
    selectedEventId: null,
    contextRawOpen: false,
    // Existing geometry fixtures exercise the full technical pane. Readable
    // pane tests below explicitly use the product's default (false).
    eventTechnicalOpen: true,
    selectedAtomName: null,
    selectedRegistryId: null,
    selectedRegistryAtom: null,
    selectedSkill: null,
    selectedProjectId: null,
    projectMcpCollapsed: false,
    sentinelSection: 'watch',
    projectOverviewCollapsed: false, projectOverviewManual: false, hostingConfirm: null,
    projectAssistantCompact: false,
    projectAssistantCompactHeight: null,
    workspaceRunId: null, workspacePath: '', filePreview: null, previewFile: () => {},
    githubRecovery: null, setGitHubRecovery: vi.fn(),
    openWorkspace: vi.fn(), openProjectRuns: vi.fn(), selectProjectSection: vi.fn(), selectSentinelSection: vi.fn(), toggleProjectOverview: vi.fn(), setHostingConfirm: vi.fn(), selectWorkspacePath: vi.fn(),
    runFilters: { kind: 'all', role: 'all', branchId: 'all' },
    branchHeadingExpanded: true,
    runSummaryExpanded: true,
    runActivityOpen: false,
    runActivityFile: null,
    runActivityPage: 0,
    runActivityExpandedChanges: {},
    search: {
      run: '',
      registry: '',
      skills: '',
      displayName: '',
    },
    focusedInput: null,
    runPickerScrollY: 0,
    runPickerActiveIndex: 0,
    burninFamily: 'all',
    burninOutcome: 'all',
    burninPreset: 'all',
    burninPage: 1,
    journalSeverity: 'all',
    journalFamily: 'all',
    witBefore: null,
    platformDays: 30,
    selectedDocsTheme: 'quick',
    appearanceTheme: 'nocturne',
    appearanceTransitionTarget: null,
    themeDropdownOpen: false,
    scrollY: { wit: 0, platform: 0, projects: 0, runs: 0, registry: 0, skills: 0, burnin: 0, docs: 0, admin: 0, journal: 0, ledger: 0, sentinel: 0, liveRuns: 0, announce: 0, settings: 0 },
    entered: true,
    handheld: false,
    handheldAccepted: false,
    acceptHandheld: noop,
    handheldBlocked: false,
    accountMenuOpen: false,
    settingsTab: 'general',
    localeMenuOpen: false,
    notificationsMenuOpen: false,
    tuningPanelOpen: false,
    announcementResetSignal: 0,
    enter: noop,
    showWelcome: noop,
    activateCrystal: noop,
    setHandheld: noop,
    blockHandheld: noop,
    toggleAccountMenu: noop,
    closeAccountMenu: noop,
    toggleThemeDropdown: noop,
    setAppearanceTheme: noop,
    commitAppearanceTheme: noop,
    finishAppearanceTransition: noop,
    toggleLocaleMenu: noop,
    closeLocaleMenu: noop,
    toggleNotificationsMenu: noop,
    closeNotificationsMenu: noop,
    toggleTuningPanel: noop,
    activateView: noop,
    setView: noop,
    openSettings: noop,
    setLocale: noop,
    selectRun: noop,
    selectResult: noop,
    setResultActionStatus: noop,
    toggleResultDetails: noop,
    selectEvent: noop,
    selectAtom: noop,
    selectRegistry: noop,
    selectRegistryAtom: noop,
    selectSkill: noop,
    selectProject: noop,
    setRunFilters: noop,
    toggleBranchHeading: noop,
    toggleContextRaw: noop,
    toggleEventTechnical: noop,
    toggleRunSummary: noop,
    showRunActivity: noop,
    selectActivityFile: noop,
    pageActivity: noop,
    setActivityChangeExpanded: noop,
    setSearch: noop,
    setFocusedInput: noop,
    setRunPickerScrollY: noop,
    setRunPickerActiveIndex: noop,
    setBurninFilter: noop,
    setBurninPage: noop,
    setJournalFilter: noop,
    selectDocsTheme: noop,
    setScrollY: noop,
    ...overrides,
    projectSection: overrides.projectSection ?? 'runs',
  };
}

function makeData(overrides: Partial<GpuDataSnapshot> = {}): GpuDataSnapshot {
  return {
    auth: null,
    runs: [],
    run: null,
    registries: [],
    registry: null,
    skillNamespaces: [],
    skillsByNamespace: {},
    skillDetail: null,
    skillDetailFailed: false,
    burnin: null,
    guidance: null,
    projects: [],
    projectRuns: {},
    githubInstallations: [],
    adminOrganisations: [],
    adminEvents: [],
    adminEventsHasMore: false,
    adminEventsLoading: false,
    notifications: [],
    notificationsHasMore: false,
    notificationsLoading: false,
    notificationsError: false,
    adminLedger: [],
    adminSentinel: null,
    adminLiveRuns: [],
    adminInvitation: null,
    adminError: null,
    organisation: null,
    accountModels: null,
    accountError: null,
    preview: null,
    login: null,
    loading: false,
    error: null,
    ...overrides,
  };
}

/**
 * One authenticated-viewer fixture. The three account fields (`principalId`,
 * `avatarUrl`, `displayNameSource`) are what the orb and the profile panel read,
 * so they belong in the shared factory rather than in every call site.
 */
function makeAuth(
  viewer: Partial<AuthUiSnapshot['viewer']> = {},
  rest: Partial<Omit<AuthUiSnapshot, 'viewer'>> = {}
): AuthUiSnapshot {
  return {
    viewer: {
      displayName: 'Root',
      role: 'org:owner',
      activeOrganisation: { id: 'org-1', name: 'Org One', role: 'org:owner' },
      organisations: [],
      platformAdmin: false,
      principalId: 'principal-1',
      avatarUrl: null,
      displayNameSource: 'provider',
      ...viewer,
    },
    failure: false,
    signingOut: false,
    switchingOrganisationId: null,
    ...rest,
  };
}

function makeSnapshot(
  state: Partial<GpuUiState> = {},
  data: Partial<GpuDataSnapshot> = {}
): GpuRenderSnapshot {
  return {
    state: makeState(state),
    data: makeData(data),
    releaseVersion: '9.8.7',
    t,
    onActivate: () => {},
    onScroll: () => {},
    onRunPickerScroll: () => {},
  };
}

function makeRegistryType(name: string, overrides: Partial<RegistryType> = {}): RegistryType {
  return {
    tier: 1,
    ordinal: 1,
    name,
    description: `${name} capability`,
    systemPrompt: 'You are a helper.',
    tools: ['read_file'],
    params: {},
    createdBy: 'seed',
    createdAt: '2026-08-14T00:00:00.000Z',
    version: 1,
    successes: 2,
    failures: 0,
    ...overrides,
  };
}

const REGISTRY_SUMMARY: RegistrySummary = {
  id: 'main',
  label: 'Main',
  path: 'store.db',
  exists: true,
  counts: { 1: 10, 2: 2, 3: 1, total: 13 },
};

function makeSkill(id: string, overrides: Partial<SkillSummary> = {}): SkillSummary {
  return {
    id,
    description: `${id} description`,
    whenToUse: 'when asked to do the thing',
    kind: 'llm',
    successes: 1,
    failures: 0,
    updatedAt: '2026-08-14T00:00:00.000Z',
    ...overrides,
  };
}

function makeBurninRow(index: number, overrides: Partial<BurninRow> = {}): BurninRow {
  return {
    ts: new Date(Date.UTC(2026, 7, 1 + (index % 12), 8, index % 50)).toISOString(),
    taskId: `task-${index}`,
    family: index % 2 ? 'cli' : 'web',
    outcome: index % 3 ? 'delivered' : 'failed',
    costUsd: 0.1 + index * 0.01,
    durationS: 30 + index,
    llmCalls: 5,
    opusCalls: 1,
    sonnetCalls: 2,
    haikuCalls: 2,
    otherCalls: 0,
    deterministicPhases: 0,
    escalations: 0,
    learnedSkills: 0,
    learnedEventSkills: 0,
    promotions: 0,
    refusals: 0,
    compileErrors: 0,
    demotions: 0,
    dispatchFallbacks: 0,
    trace: `trace-${index}.json`,
    provider: 'claude-cli',
    ...overrides,
  };
}

const LAUNCH_GUIDANCE: GoalGuidance = {
  npmScript: 'run:build',
  help: 'Long help text describing the guidance.',
  examples: Array.from({ length: 8 }, (_, index) => `Example goal number ${index + 1}`),
};

function makeLlmEvent(id: string, overrides: Partial<VizEvent> = {}): VizEvent {
  return {
    id,
    ts: Date.parse('2026-08-14T10:00:00.000Z'),
    kind: 'llm',
    role: 'plan',
    actor: { tier: 3, name: 'Meristem' },
    model: 'claude-x',
    response: 'ok',
    durationMs: 900,
    costUsd: 0.01,
    ...overrides,
  };
}

function makeRun(events: VizEvent[], overrides: Partial<VizRun> = {}): VizRun {
  return {
    id: 'run-1',
    label: 'build-app: GPU dashboard',
    task: { description: 'Build a dashboard' },
    startedAt: '2026-08-14T10:00:00.000Z',
    endedAt: '2026-08-14T10:30:00.000Z',
    durationMs: 1_800_000,
    events,
    totals: { calls: events.length, inputTokens: 10, outputTokens: 20, costUsd: 0.5 },
    ...overrides,
  };
}

function containersWithMask(root: Container): Container[] {
  const found: Container[] = [];
  const walk = (node: Container) => {
    if (node.mask) found.push(node);
    for (const child of node.children) {
      if (child instanceof Container) walk(child);
    }
  };
  walk(root);
  return found;
}

/** Each overflowing pane owns one pair of non-interactive directional cues. */
function overflowPanes(root: Container): Container[] {
  const found: Container[] = [];
  const walk = (node: Container) => {
    expect(node.label).not.toBe('scrollbar-thumb');
    if (node.label === 'scroll-shadow-bottom') found.push(node);
    for (const child of node.children) {
      if (child instanceof Container) walk(child);
    }
  };
  walk(root);
  return found;
}

function findByLabel(root: Container, label: string): Container | undefined {
  const walk = (node: Container): Container | undefined => {
    if (node.label === label) return node;
    for (const child of node.children) {
      if (child instanceof Container) {
        const hit = walk(child);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  return walk(root);
}

/**
 * Read a Graphics back as drawn paths. Pixi keeps one path per stroke/fill
 * instruction, so a vertical rail comes back as moveTo+lineTo and a connector
 * as moveTo+bezierCurveTo — enough to assert that every connector endpoint
 * actually touches a rail.
 */
interface PathCommand {
  action: string;
  data: readonly (number | null)[];
}

function strokedPaths(graphics: Graphics): PathCommand[][] {
  const instructions = graphics.context.instructions as readonly {
    action: string;
    data?: { path?: { instructions?: PathCommand[] } };
  }[];
  return instructions
    .filter((entry) => entry.action === 'stroke')
    .map((entry) => entry.data?.path?.instructions ?? []);
}

function findByCursor(root: Container, cursor: string): Container | undefined {
  const walk = (node: Container): Container | undefined => {
    if (node.cursor === cursor) return node;
    for (const child of node.children) {
      if (child instanceof Container) {
        const hit = walk(child);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  return walk(root);
}

afterEach(() => {
  setReducedMotionOverrideForTests(null);
  pinMarkElapsedMs(null);
  setMarkBeadVisible(true);
});

// ---------------------------------------------------------------------------
// Motion override
// ---------------------------------------------------------------------------

describe('reduced-motion override', () => {
  it('forces the preference for tests and resets to the media query', () => {
    setReducedMotionOverrideForTests(true);
    expect(prefersReducedMotion()).toBe(true);
    setReducedMotionOverrideForTests(false);
    expect(prefersReducedMotion()).toBe(false);
  });
});

describe('drawWelcome as the login gate', () => {
  const WIDTH = 1280;
  const HEIGHT = 800;

  it('offers one provider button per configured provider instead of Continue', () => {
    const ctx = createRecordingCtx();
    drawWelcome(
      ctx,
      makeSnapshot(
        { entered: false },
        {
          login: {
            providers: [
              { id: 'github', label: 'GitHub' },
              { id: 'google', label: 'Google' },
            ],
            notice: null,
          },
        }
      ),
      WIDTH,
      HEIGHT
    );
    const ids = ctx.buttons.map((button) => button.id);
    expect(ids).toContain('login.provider.github');
    expect(ids).toContain('login.provider.google');
    expect(ids).not.toContain('welcome.continue');
    // The crystal and the tagline stay: the login IS the arrival gate.
    expect(ctx.markRoot.children.length).toBe(1);
    expect(ctx.texts.some((text) => text.value === I18N_CATALOGS.en['welcome.tagline'])).toBe(true);
  });

  it('replaces the provider label with a spinner while that login is in flight', () => {
    const ctx = createRecordingCtx();
    drawWelcome(
      ctx,
      makeSnapshot(
        { entered: false },
        {
          login: {
            providers: [
              { id: 'github', label: 'GitHub' },
              { id: 'google', label: 'Google' },
            ],
            notice: null,
            pendingProvider: 'github',
          },
        }
      ),
      WIDTH,
      HEIGHT
    );
    const github = ctx.buttons.find((button) => button.id === 'login.provider.github');
    const google = ctx.buttons.find((button) => button.id === 'login.provider.google');
    expect(github?.label).toBe('⟳');
    expect(github?.spinning).toBe(true);
    expect(github?.active).toBe(true);
    expect(google?.label).toBe('Continue with Google');
    expect(google?.spinning).toBe(false);
    expect(
      ctx.metrics.hitTargets.find((target) => target.id === 'login.provider.github')?.label
    ).toBe('Signing in with GitHub');
  });

  it('renders a bounced auth notice from the catalogs, falling back to the generic line', () => {
    const known = createRecordingCtx();
    drawWelcome(
      known,
      makeSnapshot(
        { entered: false },
        { login: { providers: [{ id: 'github', label: 'GitHub' }], notice: 'providerRefused' } }
      ),
      WIDTH,
      HEIGHT
    );
    expect(
      known.texts.some((text) => text.value === I18N_CATALOGS.en['login.notice.providerRefused'])
    ).toBe(true);

    const unknown = createRecordingCtx();
    drawWelcome(
      unknown,
      makeSnapshot(
        { entered: false },
        { login: { providers: [{ id: 'github', label: 'GitHub' }], notice: 'madeUpCode' } }
      ),
      WIDTH,
      HEIGHT
    );
    expect(
      unknown.texts.some((text) => text.value === I18N_CATALOGS.en['login.notice.generic'])
    ).toBe(true);
    expect(unknown.texts.some((text) => text.value.includes('madeUpCode'))).toBe(false);
  });

  it('says so when the gate is on but no provider is configured', () => {
    const ctx = createRecordingCtx();
    drawWelcome(
      ctx,
      makeSnapshot({ entered: false }, { login: { providers: [], notice: null } }),
      WIDTH,
      HEIGHT
    );
    expect(ctx.buttons.map((button) => button.id)).not.toContain('welcome.continue');
    expect(
      ctx.texts.some((text) => text.value === I18N_CATALOGS.en['login.noProviders'])
    ).toBe(true);
  });
});

describe('drawWelcome legal links', () => {
  const LOGIN = { providers: [{ id: 'github', label: 'GitHub' }], notice: null };

  it('draws Privacy, Terms and Support as centred links above the version, below the login', () => {
    for (const [width, height, handheld] of [[1280, 800, false], [390, 844, true], [1280, 560, false]] as const) {
      const ctx = createRecordingCtx();
      drawWelcome(ctx, makeSnapshot({ entered: false, handheld }, { login: { ...LOGIN, legal: true } }), width, height);
      const links = ctx.links.filter((link) => link.id.startsWith('welcome.legal.'));
      expect(links.map((link) => link.id)).toEqual(WELCOME_LEGAL_LINKS.map((link) => link.id));
      expect(links.map((link) => link.label)).toEqual(['Privacy', 'Terms', 'Support']);
      const layout = welcomeLayout(width, height, handheld, true);
      const left = links[0]!.x;
      const right = links[2]!.x + links[2]!.width;
      expect(Math.abs((left + right) / 2 - width / 2)).toBeLessThanOrEqual(1);
      expect(left).toBeGreaterThan(0);
      expect(right).toBeLessThan(width);
      for (const link of links) {
        expect(link.y).toBe(layout.legalY);
        expect(link.y + link.height).toBeLessThan(layout.versionY - layout.versionHeight);
      }
      const lowestControl = Math.max(...ctx.buttons.map((button) => button.y + button.height));
      expect(lowestControl).toBeLessThan(layout.legalY);
    }
  });

  it('draws none where the server does not serve the pages', () => {
    const ctx = createRecordingCtx();
    drawWelcome(ctx, makeSnapshot({ entered: false }, { login: LOGIN }), 1280, 800);
    expect(ctx.links.filter((link) => link.id.startsWith('welcome.legal.'))).toEqual([]);
  });
});

describe('drawWelcome on a handheld device', () => {
  const WIDTH = 390;
  const HEIGHT = 844;
  const GATED = {
    login: { providers: [{ id: 'github', label: 'GitHub' }], notice: null },
  };

  afterEach(() => {
    setMarkCoreSurge(0);
    pinMarkElapsedMs(null);
  });

  it('offers ONE wide Continue instead of the provider buttons, even behind the auth gate', () => {
    const ctx = createRecordingCtx();
    drawWelcome(ctx, makeSnapshot({ entered: false, handheld: true }, GATED), WIDTH, HEIGHT);
    expect(ctx.buttons.map((button) => button.id)).toEqual(['welcome.continue']);
    const button = ctx.buttons[0]!;
    expect(button.label).toBe(I18N_CATALOGS.en['welcome.continue']);
    expect(button.disabled).toBe(false);
    expect(button.active).toBe(false);
    const layout = welcomeLayout(WIDTH, HEIGHT, true);
    expect(button.width).toBe(layout.buttonWidth);
    expect(button.x).toBe(layout.buttonX);
    expect(button.x + button.width / 2).toBe(WIDTH / 2);
    // Wider than the desktop Continue, inside the phone's side margins.
    expect(layout.buttonWidth).toBeGreaterThan(welcomeLayout(WIDTH, HEIGHT).buttonWidth);
    expect(layout.buttonX).toBeGreaterThan(0);
    // The crystal and the tagline stay: the gate is the arrival, not an error page.
    expect(ctx.markRoot.children.length).toBe(1);
    expect(ctx.texts.some((text) => text.value === I18N_CATALOGS.en['welcome.tagline'])).toBe(true);
    expect(ctx.texts.some((text) => text.value === I18N_CATALOGS.en['welcome.handheld.hint'])).toBe(false);
  });

  it('re-labels and disables the control once pressed, and says why beneath it', () => {
    const ctx = createRecordingCtx();
    drawWelcome(
      ctx,
      makeSnapshot({ entered: false, handheld: true, handheldBlocked: true }, GATED),
      WIDTH,
      HEIGHT
    );
    const button = ctx.buttons.find((item) => item.id === 'welcome.continue');
    expect(button).toBeTruthy();
    // The full sentence fits the widened control: no ellipsis.
    expect(button!.label).toBe(I18N_CATALOGS.en['welcome.handheld.blocked']);
    expect(button!.disabled).toBe(true);
    expect(button!.active).toBe(false);
    expect(button!.spinning).toBe(false);
    expect(
      ctx.metrics.hitTargets.find((target) => target.id === 'welcome.continue')?.label
    ).toBe(I18N_CATALOGS.en['welcome.handheld.blocked']);
    const hint = ctx.texts.find((text) => text.value === I18N_CATALOGS.en['welcome.handheld.hint']);
    expect(hint).toBeTruthy();
    expect(hint!.y).toBeGreaterThan(button!.y + button!.height);
    expect(hint!.x).toBe(WIDTH / 2);
    expect(ctx.buttons.map((item) => item.id)).not.toContain('login.provider.github');
  });

  it('keeps the widened control inside a narrow phone and unchanged on the desktop', () => {
    const narrow = welcomeLayout(320, 640, true);
    expect(narrow.buttonX).toBeGreaterThanOrEqual(28);
    expect(narrow.buttonX + narrow.buttonWidth).toBeLessThanOrEqual(320 - 28);
    expect(narrow.buttonWidth).toBeGreaterThanOrEqual(200);
    const desktop = welcomeLayout(1280, 800);
    expect(welcomeLayout(1280, 800, false)).toEqual(desktop);
    expect(desktop.buttonWidth).toBe(200);
  });

  it('swells the bead with the surge and leaves it untouched at rest', () => {
    // Pin the clock so both attaches share one pose; only the surge differs.
    pinMarkElapsedMs(1_000);
    const findByLabel = (node: Container, label: string): Container | null => {
      if (node.label === label) return node;
      for (const child of node.children) {
        const found = findByLabel(child, label);
        if (found) return found;
      }
      return null;
    };
    const coreScaleAt = (surge: number) => {
      setMarkCoreSurge(surge);
      const ctx = createRecordingCtx();
      drawWelcome(ctx, makeSnapshot({ entered: false, handheld: true }), WIDTH, HEIGHT);
      const core = findByLabel(ctx.markRoot, 'mark-core');
      expect(core).not.toBeNull();
      return { scale: core!.scale.x, bloomAlpha: core!.children[0]!.alpha };
    };
    const rest = coreScaleAt(0);
    const restAgain = coreScaleAt(0);
    expect(restAgain).toEqual(rest);
    const flare = coreScaleAt(1);
    expect(flare.scale).toBeCloseTo(rest.scale * (1 + MARK_SURGE.coreScale), 6);
    expect(flare.bloomAlpha).toBeGreaterThanOrEqual(rest.bloomAlpha);
    expect(flare.bloomAlpha).toBeLessThanOrEqual(1);
  });
});

describe('drawDocs', () => {
  it('renders every end-user topic and opens on the quick-start guide', () => {
    const ctx = createRecordingCtx();
    drawDocs(ctx, makeSnapshot({ view: 'docs' }), 1000, 700);
    for (const theme of DOC_THEMES) {
      const button = ctx.buttons.find((candidate) => candidate.id === `docs.theme.${theme.key}`);
      expect(button).toBeDefined();
      expect(button!.active).toBe(theme.key === 'quick');
    }
    expect(ctx.texts.some((text) => text.value === I18N_CATALOGS.en['docs.user.quick.title'])).toBe(
      true
    );
    expect(
      ctx.texts.some(
        (text) => text.value === I18N_CATALOGS.en['docs.user.quick.flow.handoff.title']
      )
    ).toBe(
      true
    );
  });

  it('switches the right-hand content to whichever theme is selected', () => {
    const ctx = createRecordingCtx();
    drawDocs(ctx, makeSnapshot({ view: 'docs', selectedDocsTheme: 'playbooks' }), 1000, 700);
    const playbooksButton = ctx.buttons.find(
      (candidate) => candidate.id === 'docs.theme.playbooks'
    );
    expect(playbooksButton!.active).toBe(true);
    const quickButton = ctx.buttons.find((candidate) => candidate.id === 'docs.theme.quick');
    expect(quickButton!.active).toBe(false);
    expect(
      ctx.texts.some((text) => text.value === I18N_CATALOGS.en['docs.user.playbooks.title'])
    ).toBe(
      true
    );
    expect(
      ctx.texts.some(
        (text) => text.value === I18N_CATALOGS.en['docs.user.playbooks.industry.title']
      )
    ).toBe(true);
  });

  it('keeps internal/operator copy out and resolves every structured key', () => {
    for (const key of docsCatalogKeys()) {
      expect(I18N_CATALOGS.en[key], key).toBeTruthy();
    }
    expect(DOC_THEMES.map((theme) => theme.key)).toEqual([
      'quick', 'projects', 'goals', 'runs', 'review', 'playbooks', 'trust',
    ]);
    const copy = docsCatalogKeys().map((key) => I18N_CATALOGS.en[key]).join('\n');
    expect(copy).not.toMatch(/AGENTS\.md|src\/|\bBurn-in\b|platform-admin flag/i);
    expect(Object.keys(DOC_PAGES)).toEqual(DOC_THEMES.map((theme) => theme.key));
  });

  it('stacks the topic index above a full-width article on narrow viewports', () => {
    const wide = docsViewLayout(1000, 700, 250);
    expect(wide.stacked).toBe(false);
    expect(wide.content.x).toBeGreaterThan(wide.navigation.x + wide.navigation.width);

    const compact = docsViewLayout(416, 800, 250);
    expect(compact.stacked).toBe(true);
    expect(compact.navigation.width).toBe(compact.content.width);
    expect(compact.content.y).toBeGreaterThan(
      compact.navigation.y + compact.navigation.height
    );
    expect(compact.content.height).toBeGreaterThan(0);
  });

  it('keeps compact topics at full size and scrolls them in a short viewport', () => {
    const ctx = createRecordingCtx();
    drawDocs(ctx, makeSnapshot({ view: 'docs' }), 416, 480);
    const topicTargets = ctx.metrics.hitTargets.filter((target) =>
      target.id.startsWith('docs.theme.')
    );
    expect(topicTargets).toHaveLength(DOC_THEMES.length);
    const navigationPanel = ctx.panels
      .filter((panel) => panel.x === GPU_LAYOUT.gap && panel.y === GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap)
      .sort((a, b) => a.height - b.height)[0]!;
    for (const target of topicTargets) {
      expect(target.x).toBeGreaterThanOrEqual(navigationPanel.x);
      expect(target.y).toBeGreaterThanOrEqual(navigationPanel.y);
      expect(target.x + target.width).toBeLessThanOrEqual(
        navigationPanel.x + navigationPanel.width
      );
      expect(target.height).toBeGreaterThanOrEqual(40);
      expect(target.y + target.height - (ctx.scrollMax.docs ?? 0)).toBeLessThanOrEqual(
        navigationPanel.y + navigationPanel.height
      );
    }
  });

  it('reports a real scroll max for the long-form guide', () => {
    const ctx = createRecordingCtx();
    drawDocs(ctx, makeSnapshot({ view: 'docs' }), 1000, 700);
    expect(ctx.scrollMax.docs).toBeGreaterThan(0);
  });

  it('keeps prose to a reading measure and cards wide enough to read', () => {
    const en = I18N_CATALOGS.en;
    for (const width of [1000, 1400, 1900]) {
      const ctx = createRecordingCtx();
      drawDocs(ctx, makeSnapshot({ view: 'docs' }), width, 900);
      const find = (key: keyof typeof en) => {
        const text = ctx.texts.find((candidate) => candidate.value === en[key]);
        expect(text, key).toBeDefined();
        return text!;
      };
      // The lede no longer spans the whole article column.
      expect(find('docs.user.quick.lede').options?.width).toBeLessThanOrEqual(720);
      // Five steps never sit five across in cards too narrow for a sentence,
      // and a card title is not smaller than the body it heads.
      const title = find('docs.user.quick.flow.handoff.title');
      const body = find('docs.user.quick.flow.handoff.body');
      expect(title.options?.width).toBeGreaterThanOrEqual(268);
      expect(title.options?.size).toBeGreaterThanOrEqual(body.options?.size ?? 0);
    }
  });
});

describe('the nav rail', () => {
  const viewer = {
    displayName: 'A',
    role: 'org:member',
    activeOrganisation: null,
    organisations: [],
    platformAdmin: false,
  };
  const base = { failure: false, signingOut: false, switchingOrganisationId: null };

  it('groups every view visibleViews can offer', () => {
    // A view that reaches the nav without a group here would simply not be
    // drawn — the rail would swallow a whole surface silently. Hold the two
    // lists to each other instead of trusting a reader to notice.
    const grouped = new Set(SIDEBAR_GROUPS.flatMap((group) => group.views));
    const offered = new Set([
      ...visibleViews(null),
      ...visibleViews({ ...base, viewer }),
      ...visibleViews({ ...base, viewer: { ...viewer, platformAdmin: true } }),
    ]);
    for (const view of offered) expect(grouped, `ungrouped view: ${view}`).toContain(view);
    // And nothing is grouped that the nav never offers.
    for (const view of grouped) expect(offered, `grouped but never shown: ${view}`).toContain(view);
  });

  it('drops an empty group whole rather than leaving a bare heading', () => {
    // A gated member gets the workspace group only.
    const rows = sidebarLayout(visibleViews({ ...base, viewer }));
    const groups = rows.filter((row) => row.kind === 'group');
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ group: 'workspace' });
    expect(rows.filter((row) => row.kind === 'item').map((row) => row.view)).toEqual([
      'projects', 'runs', 'registry', 'skills', 'docs',
    ]);
  });

  it('stacks rows in order, and clears its own hover scale', () => {
    const rows = sidebarLayout(visibleViews(null));
    for (let index = 1; index < rows.length; index++) {
      const previous = rows[index - 1]!;
      const row = rows[index]!;
      expect(row.y).toBeGreaterThanOrEqual(previous.y + previous.height);
      // navButton grows by its production hover scale, centred: half the overflow must
      // still fit in the gap or a hovered row would climb over its neighbour.
      if (previous.kind !== 'item' || row.kind !== 'item') continue;
      const overflow = (previous.height * NAV_HOVER_SCALE - previous.height) / 2;
      expect(row.y - (previous.y + previous.height)).toBeGreaterThan(overflow);
    }
  });

  it('centres each heading above its first navigation button with breathing room', () => {
    const rows = sidebarLayout(visibleViews(null));
    for (const [index, row] of rows.entries()) {
      if (row.kind !== 'group') continue;
      const firstButton = rows[index + 1]!;
      expect(firstButton.kind).toBe('item');
      expect(firstButton.y - (row.y + row.height)).toBe(6);
      expect(firstButton.y - (row.y + row.height / 2)).toBeGreaterThanOrEqual(14);
    }
    const ctx = createRecordingCtx();
    drawSidebar(ctx, makeSnapshot({ view: 'projects' }), 720);
    const heading = ctx.texts.find((entry) => entry.value === 'WORKSPACE');
    expect(heading!.parent.toGlobal({ x: heading!.x, y: heading!.y }).y).toBe(rows[0]!.y + rows[0]!.height / 2);
    expect(heading?.node.anchor.x).toBe(0.5);
    expect(heading?.node.anchor.y).toBe(0.5);
  });

  // A tile's name opened beside the pointer, past a narrow rail, where the
  // view's DOM fields begin and paint over the canvas (2026-10-30: "Burn-in"
  // cut by the project chat). Its bubble stays on the canvas left of them.
  it('keeps a rail tile\'s hover bubble left of the view\'s DOM fields', () => {
    const railWidth = GPU_LAYOUT.sidebarMinWidth;
    const domLeft = railWidth + GPU_LAYOUT.gap + UI_SPACE.card;
    const ctx = createRecordingCtx();
    drawSidebar(ctx, makeSnapshot({ view: 'projects', sceneCameraMode: 'focus' }), 720, railWidth, 720, 80);
    const regions = ctx.tooltips.filter(region => ['Projects', 'Runs', 'Burn-in'].includes(region.text));
    expect(regions.map(region => region.text)).toEqual(['Projects', 'Runs', 'Burn-in']);
    // The layer keeps a bubble inside its lane (tests/viz-tooltip.test.ts).
    for (const region of regions) {
      expect(region.lane).toBeDefined();
      expect(region.lane!.x).toBeGreaterThanOrEqual(0);
      expect(region.lane!.x + region.lane!.width).toBeLessThanOrEqual(domLeft);
      // Wide enough for the longest rail name on one line, at the layer's 7px advance.
      expect(region.lane!.width).toBeGreaterThanOrEqual('Announcements'.length * 7.3 + 18);
    }
  });

  it('draws one nav button per view, marking the current one', () => {
    const ctx = createRecordingCtx();
    drawSidebar(ctx, makeSnapshot({ view: 'skills' }), 720);
    expect(ctx.root.children.some((child) => child.label === 'sidebar-band')).toBe(true);
    const nav = ctx.buttons.filter((button) => button.id.startsWith('nav.'));
    expect(nav.map((button) => button.id)).toEqual([
      'nav.projects', 'nav.runs', 'nav.registry', 'nav.skills', 'nav.docs', 'nav.burnin',
    ]);
    expect(nav.filter((button) => button.active).map((button) => button.id)).toEqual([
      'nav.skills',
    ]);
    // Every row sits inside the rail, and the headings are drawn as copy.
    for (const button of nav) {
      expect(button.x).toBeGreaterThanOrEqual(0);
      expect(button.x + button.width).toBeLessThanOrEqual(GPU_LAYOUT.sidebarWidth);
    }
    expect(ctx.texts.map((text) => text.value)).toContain('WORKSPACE');
    expect(ctx.texts.map((text) => text.value)).toContain('OPERATE');
    const headings = ctx.texts.filter((text) => ['WORKSPACE', 'OPERATE'].includes(text.value));
    for (const heading of headings) {
      expect(heading.x).toBe(GPU_LAYOUT.sidebarWidth / 2);
      expect(heading.node.anchor.x).toBe(0.5);
    }

    const project = nav.find((button) => button.id === 'nav.projects')!;
    const runs = nav.find((button) => button.id === 'nav.runs')!;
    expect(runs.y - (project.y + project.height)).toBe(12);
  });

  it.each([56, 112, 208].flatMap(width =>
    (['overview', 'focus'] as const).map(mode => ({ width, mode }))))(
    'shows only the scrollable rail edges without a scrollbar ($width / $mode)',
    ({ width, mode }) => {
      const auth = makeAuth({ platformAdmin: true });
      const snapshot = makeSnapshot({ view: 'runs', sceneCameraMode: mode }, { auth });
      const initial = createRecordingCtx();
      drawSidebar(initial, snapshot, 600, width, 400, 80);
      expect(initial.sidebarScrollMax).toBeGreaterThan(0);
      for (const [offset, top, bottom] of [
        [0, false, true], [initial.sidebarScrollMax / 2, true, true],
        [initial.sidebarScrollMax, true, false],
      ] as const) {
        const ctx = createRecordingCtx();
        ctx.sidebarScrollY = offset;
        drawSidebar(ctx, snapshot, 600, width, 400, 80);
        expect(overflowPanes(ctx.root)).toHaveLength(1);
        for (const [edge, visible] of [['top', top], ['bottom', bottom]] as const) {
          const shadow = ctx.root.getChildByLabel(`scroll-shadow-${edge}`);
          expect(shadow?.visible ?? false).toBe(visible);
          if (shadow?.visible) {
            expect(shadow.eventMode).toBe('none');
            const bounds = shadow.getBounds();
            if (mode === 'focus' || width < GPU_LAYOUT.sidebarMinWidth) {
              const tileWidth = GPU_LAYOUT.sidebarFocusButtonWidth;
              const tileX = mode === 'focus' ? width - tileWidth : Math.max(8, (width - tileWidth) / 2);
              expect(bounds.width).toBeCloseTo(60);
              expect(bounds.x + bounds.width / 2).toBeCloseTo(tileX + tileWidth / 2);
            } else {
              expect(bounds.width).toBeCloseTo(width);
            }
          }
        }
        expect(ctx.sidebarBounds!.width).toBe(width);
        const content = ctx.root.getChildByLabel('sidebar-scroll-content', true)!;
        const mask = content.parent!.mask as Graphics;
        const clip = mask.getLocalBounds();
        // Hover scales the tile and its outer glow beyond the resting hit box.
        // Keep horizontal air up to the content frame, with vertical clipping intact.
        expect(clip.right).toBe(width + GPU_LAYOUT.gap);
        expect(clip.y).toBe(ctx.sidebarBounds!.y);
        expect(clip.height).toBe(ctx.sidebarBounds!.height);
      }
      const fitting = createRecordingCtx();
      drawSidebar(fitting, snapshot, 2000, width, 2000, 80);
      expect(fitting.sidebarScrollMax).toBe(0);
      expect(fitting.root.getChildByLabel('scroll-shadow-top')).toBeNull();
      expect(fitting.root.getChildByLabel('scroll-shadow-bottom')).toBeNull();
    }
  );

  it('collapses focus to icon tiles with one translated tooltip per destination', () => {
    const ctx = createRecordingCtx();
    const chrome = focusRailChromeLayout(GPU_LAYOUT.sidebarWidth, 720, false);
    drawSidebar(
      ctx,
      makeSnapshot({ view: 'skills', sceneCameraMode: 'focus' }),
      720,
      GPU_LAYOUT.sidebarWidth,
      chrome.navigationBottom,
      chrome.navigationTop
    );
    expect(ctx.root.children.some((child) => child.label === 'sidebar-band')).toBe(false);
    const nav = ctx.buttons.filter((button) => button.id.startsWith('nav.'));
    expect(nav.map((button) => button.id)).toEqual([
      'nav.projects', 'nav.runs', 'nav.registry', 'nav.skills', 'nav.docs', 'nav.burnin',
    ]);
    expect(ctx.texts.some((text) => ['WORKSPACE', 'OPERATE'].includes(text.value))).toBe(false);
    expect(ctx.tooltips.map((tooltip) => tooltip.text)).toEqual([
      'Projects', 'Runs', 'Registry', 'Skills', 'Docs', 'Burn-in',
    ]);
    for (const button of nav) {
      expect(button.x).toBe(GPU_LAYOUT.sidebarWidth - FOCUS_SIDEBAR_BUTTON_WIDTH);
      expect(button.width).toBe(FOCUS_SIDEBAR_BUTTON_WIDTH);
      expect(button.x + button.width).toBeLessThanOrEqual(GPU_LAYOUT.sidebarWidth);
      const point = button.parent.toGlobal({ x: button.x, y: button.y });
      const tooltip = ctx.tooltips.find((candidate) => candidate.y === point.y);
      expect(tooltip).toMatchObject({
        x: point.x,
        y: point.y,
        width: button.width,
        height: button.height,
      });
    }
    expect(nav[0]!.parent.toGlobal({ x: nav[0]!.x, y: nav[0]!.y }).y - (chrome.crystal.y + chrome.crystal.height)).toBe(12);
  });

  it('reserves a top crystal and a profile-language-FPS dock in focus', () => {
    const views = visibleViews({ ...base, viewer: { ...viewer, platformAdmin: true } });
    const visibleBottom = 640;
    const layout = focusRailChromeLayout(
      GPU_LAYOUT.sidebarWidth,
      visibleBottom,
      true
    );
    const rows = sidebarLayout(
      views,
      layout.navigationBottom,
      layout.navigationTop,
      true
    )
      .filter((row) => row.kind !== 'group');
    const first = rows[0]!;
    const last = rows.at(-1)!;

    expect(layout.crystal).toEqual({ x: 164, y: 65, width: 44, height: 51 });
    expect(layout.navigationTop).toBe(116);
    expect(first.y - (layout.crystal.y + layout.crystal.height)).toBe(12);
    expect(layout.crystal.y + layout.crystal.height).toBeLessThan(first.y);
    expect(last.y + last.height).toBeGreaterThan(layout.navigationBottom);
    expect(layout.navigationBottom).toBeLessThan(layout.profile!.y);
    expect(layout.profile!.y + layout.profile!.height).toBeLessThan(layout.locale.y);
    expect(layout.locale.y + layout.locale.height).toBeLessThan(layout.fps.y);
    expect(layout.fps.y + layout.fps.height).toBeLessThanOrEqual(visibleBottom);
    // The readout is drawn at the 12px text floor, in a slot as tall as its glyphs.
    expect(layout.fps.height).toBeGreaterThanOrEqual(12);
    // A two-digit rate (6 glyphs of ~7.2px) is drawn unscaled; only a wider
    // line is fitted to the slot, and stays near the floor.
    expect(focusRailFpsScale(6 * 7.2, layout.fps.width)).toBe(1);
    expect(focusRailFpsScale(7 * 7.2, layout.fps.width)).toBeGreaterThan(0.85);
    expect(focusRailFpsScale(7 * 7.2, layout.fps.width)).toBeLessThan(1);
    for (const rect of [layout.crystal, layout.profile!, layout.locale, layout.fps]) {
      expect(rect.x).toBeGreaterThanOrEqual(
        GPU_LAYOUT.sidebarWidth - FOCUS_SIDEBAR_BUTTON_WIDTH
      );
      expect(rect.x + rect.width).toBeLessThanOrEqual(GPU_LAYOUT.sidebarWidth);
    }

    const signedOut = focusRailChromeLayout(
      GPU_LAYOUT.sidebarWidth,
      visibleBottom,
      false
    );
    expect(signedOut.profile).toBeNull();
    expect(signedOut.navigationBottom).toBeGreaterThan(layout.navigationBottom);
  });

  it.each([320, 360, 384, 480, 800])('fully reveals the final admin tile above the dock at %ipx', height => {
    const auth = makeAuth({ platformAdmin: true });
    const chrome = focusRailChromeLayout(GPU_LAYOUT.sidebarWidth, height, true);
    for (const handheld of [false, true]) {
      const snapshot = makeSnapshot({ view: 'settings', sceneCameraMode: 'focus', handheld }, { auth });
      const initial = createRecordingCtx();
      drawSidebar(initial, snapshot, height, GPU_LAYOUT.sidebarWidth, chrome.navigationBottom, chrome.navigationTop);
      const end = createRecordingCtx();
      end.sidebarScrollY = initial.sidebarScrollMax;
      drawSidebar(end, snapshot, height, GPU_LAYOUT.sidebarWidth, chrome.navigationBottom, chrome.navigationTop);
      const last = end.buttons.find(button => button.id === 'tuning.toggle')!;
      expect(last).toBeDefined();
      const top = last.parent.toGlobal({ x: last.x, y: last.y }).y;
      expect(top).toBeGreaterThanOrEqual(end.sidebarBounds!.y);
      expect(top + last.height).toBeLessThanOrEqual(end.sidebarBounds!.bottom);
      expect(end.sidebarBounds!.bottom).toBeLessThan(chrome.theme!.y);
      expect(last.height).toBe(handheld ? 48 : 40);
      expect(end.root.getChildByLabel('scroll-shadow-bottom')?.visible ?? false).toBe(false);
    }
  });

  it('cross-fades utility docks without popping at either camera endpoint', () => {
    expect(utilityDockOpacity('enter', 0)).toBe(0);
    expect(utilityDockOpacity('leave', 0)).toBe(1);
    expect(utilityDockOpacity('enter', 0.4)).toBeCloseTo(0.4);
    expect(utilityDockOpacity('leave', 0.4)).toBeCloseTo(0.6);
    expect(utilityDockOpacity('enter', 1)).toBe(1);
    expect(utilityDockOpacity('leave', 1)).toBe(0);
    expect(utilityDockOpacity('enter', -1)).toBe(0);
    expect(utilityDockOpacity('leave', 2)).toBe(0);
  });

  it('has no Settings row: the account menu owns that entrance', () => {
    const ctx = createRecordingCtx();
    drawSidebar(ctx, makeSnapshot({ view: 'projects' }), 720);
    expect(ctx.buttons.some((button) => button.id === 'nav.settings')).toBe(false);
  });

  it('puts the Scene Tuning toggle at the foot of ADMIN and reflects its state', () => {
    const auth = makeAuth({ platformAdmin: true });
    const ctx = createRecordingCtx();
    drawSidebar(ctx, makeSnapshot({ tuningPanelOpen: true }, { auth }), 1200);
    const adminIds = ctx.buttons
      .map((button) => button.id)
      .filter((id) => id === 'tuning.toggle' || ADMIN_VIEWS.some((view) => id === `nav.${view}`));
    expect(adminIds.at(-1)).toBe('tuning.toggle');
    expect(ctx.buttons.find((button) => button.id === 'tuning.toggle')?.active).toBe(true);

    const focused = createRecordingCtx();
    drawSidebar(
      focused,
      makeSnapshot({ tuningPanelOpen: true, sceneCameraMode: 'focus' }, { auth }),
      1200,
      GPU_LAYOUT.sidebarWidth
    );
    const tuning = focused.buttons.find((button) => button.id === 'tuning.toggle');
    expect(tuning).toMatchObject({
      x: GPU_LAYOUT.sidebarWidth - FOCUS_SIDEBAR_BUTTON_WIDTH,
      width: FOCUS_SIDEBAR_BUTTON_WIDTH,
      active: true,
    });
    expect(focused.tooltips.at(-1)?.text).toBe(I18N_CATALOGS.en['nav.sceneTuning']);
  });

  it('keeps every admin target at 40px and scrolls a short landscape rail', () => {
    const height = 300;
    const views = visibleViews({ ...base, viewer: { ...viewer, platformAdmin: true } });
    const rows = sidebarLayout(views, height);
    expect(new Set(rows.filter((row) => row.kind === 'item').map((row) => row.view)))
      .toEqual(new Set(views));
    expect(rows.filter(row => row.kind !== 'group').every(row => row.height >= 40)).toBe(true);
    const ctx = createRecordingCtx();
    drawSidebar(ctx, makeSnapshot({}, { auth: makeAuth({ platformAdmin: true }) }), height);
    expect(ctx.sidebarScrollMax).toBeGreaterThan(0);
    const end = createRecordingCtx();
    end.sidebarScrollY = ctx.sidebarScrollMax;
    drawSidebar(end, makeSnapshot({}, { auth: makeAuth({ platformAdmin: true }) }), height);
    expect(end.buttons.some(button => button.id === 'tuning.toggle')).toBe(true);
  });

  it('shrinks the rail before it can push the content floor off-screen', () => {
    expect(sidebarWidthForViewport(1280)).toBe(GPU_LAYOUT.sidebarWidth);
    expect(sidebarWidthForViewport(528)).toBe(GPU_LAYOUT.sidebarWidth);
    expect(sidebarWidthForViewport(500)).toBe(180);
    expect(sidebarWidthForViewport(432)).toBe(GPU_LAYOUT.sidebarMinWidth);
    // 432 is the last viewport that holds the labelled floor AND the content
    // minimum together. One pixel narrower is a phone: icon tiles, no labels.
    expect(SIDEBAR_COMPACT_MAX_VIEWPORT).toBe(431);
    expect(sidebarIsCompactForViewport(432)).toBe(false);
    expect(sidebarIsCompactForViewport(431)).toBe(true);
    for (const width of [431, 390, 375, 320]) {
      expect(sidebarWidthForViewport(width)).toBe(GPU_LAYOUT.sidebarCompactWidth);
    }
    expect(GPU_LAYOUT.sidebarCompactWidth).toBeLessThan(GPU_LAYOUT.sidebarMinWidth);
    expect(GPU_LAYOUT.sidebarCompactWidth).toBeGreaterThanOrEqual(GPU_LAYOUT.sidebarFocusButtonWidth);
  });

  it('draws a phone-width overview rail as icon tiles, never as clipped labels', () => {
    const ctx = createRecordingCtx();
    const width = sidebarWidthForViewport(390);
    const crystal = overviewRailChromeLayout(width);
    drawSidebar(ctx, makeSnapshot({ view: 'skills' }), 844, width, 844, crystal.navigationTop);
    // Overview keeps its wash; only the labels go.
    expect(ctx.root.children.some((child) => child.label === 'sidebar-band')).toBe(true);
    const nav = ctx.buttons.filter((button) => button.id.startsWith('nav.'));
    expect(nav.map((button) => button.id)).toEqual([
      'nav.projects', 'nav.runs', 'nav.registry', 'nav.skills', 'nav.docs', 'nav.burnin',
    ]);
    expect(ctx.texts.some((text) => ['WORKSPACE', 'OPERATE'].includes(text.value))).toBe(false);
    expect(ctx.tooltips.map((tooltip) => tooltip.text)).toEqual([
      'Projects', 'Runs', 'Registry', 'Skills', 'Docs', 'Burn-in',
    ]);
    for (const button of nav) {
      // Preserve an 8px screen-edge inset for the scaled hover glow; the
      // compact overview rail is on screen edge to edge.
      expect(button.width).toBe(GPU_LAYOUT.sidebarFocusButtonWidth);
      expect(button.x).toBe(8);
      expect(button.x + button.width).toBeLessThanOrEqual(width);
    }
    expect(crystal.crystal.y).toBe(28);
    expect(crystal.crystal.x + crystal.crystal.width).toBeLessThanOrEqual(width);
    expect(nav[0]!.parent.toGlobal({ x: nav[0]!.x, y: nav[0]!.y }).y).toBeGreaterThanOrEqual(crystal.navigationTop);
  });

  it('keeps the CSS content offset equal to the rail it must clear', () => {
    // The DOM overlays that sit over a VIEW are positioned in the content
    // viewport. Two numbers, one truth: drift here puts an input under the
    // rail with nothing failing.
    const css = readFileSync('src/viz/client-gl/styles.css', 'utf8');
    // Same contract for the run selector's TOP. The canvas draws the project
    // title above it and the panel's chrome below it, so a literal that drifts
    // from `RUN_PICKER_CONTROL_TOP` puts the native control over the title —
    // which is exactly what the first version of that title did.
    expect(css).toMatch(new RegExp(
      `\\.gpu-run-input\\s*\\{[\\s\\S]*?--gpu-overlay-top:\\s*${RUN_PICKER_CONTROL_TOP}px[\\s\\S]*?` +
      `top:\\s*${RUN_PICKER_CONTROL_TOP}px`
    ));
    expect(css).toMatch(new RegExp(
      `--gpu-sidebar:\\s*min\\(100vw, clamp\\(${GPU_LAYOUT.sidebarMinWidth}px,` +
      `[\\s\\S]*?100vw - ${GPU_LAYOUT.contentMinWidth}px[\\s\\S]*?${GPU_LAYOUT.sidebarWidth}px`
    ));
    // The phone rail: the CSS media boundary and the compact width are the
    // same two numbers the renderer derives, or a DOM field sits under a tile.
    expect(css).toMatch(new RegExp(
      `@media \\(max-width: ${SIDEBAR_COMPACT_MAX_VIEWPORT}px\\)\\s*\\{\\s*:root\\s*\\{\\s*` +
      `--gpu-sidebar:\\s*min\\(100vw, ${GPU_LAYOUT.sidebarCompactWidth}px\\)`
    ));
    for (const selector of [
      'gpu-run-input', 'gpu-project-mcp', 'gpu-view-search',
      'gpu-announce-form', 'gpu-org-models-form',
    ]) {
      expect(css).toMatch(
        new RegExp(`\\.${selector}\\s*\\{[\\s\\S]*?var\\(--gpu-sidebar\\)`)
      );
    }
  });

  it('keeps DOM overlays aligned with their GPU surfaces', () => {
    const css = readFileSync('src/viz/client-gl/styles.css', 'utf8');
    for (const [selector, top] of [
      ['gpu-run-input', RUN_PICKER_CONTROL_TOP],
      ['gpu-view-search', 102],
      ['gpu-project-mcp', PROJECTS_MCP_GUIDE_TOP],
      ['gpu-org-models-form', 172],
      ['gpu-announce-form', 104],
    ] as const) {
      expect(css).toMatch(
        new RegExp(`\\.${selector}\\s*\\{[\\s\\S]*?top:\\s*${top}px`)
      );
    }
    expect(css).toMatch(/\.gpu-a11y-bridge:focus-within\s*\{[\s\S]*?top:\s*56px/);
  });

  it('layers Scene Tuning above DOM overlays and gives every select one geometry', () => {
    const css = readFileSync('src/viz/client-gl/styles.css', 'utf8');
    const projectGuide = css.slice(css.indexOf('.gpu-project-mcp {'), css.indexOf('/* Scene Tuning'));
    const tuning = css.slice(css.indexOf('.gpu-scene-tuning {'), css.indexOf('.gpu-scene-tuning__header'));
    expect(projectGuide).toContain('z-index: 4');
    expect(tuning).toContain('z-index: 8');
    expect(css).toMatch(/\.gpu-dom-select\s*\{[\s\S]*?appearance:\s*none/);
    expect(css).toContain('background-position: right 12px center');
    // DOM overlays paint above the canvas. The veil stays translucent so the
    // guide remains on screen; clip-path punches the Pixi menu so controls cannot
    // paint through it.
    expect(css).toMatch(/\.gpu-overlays-veiled\s*\{[\s\S]*?opacity:\s*\.35/);
    expect(css).toMatch(/\.gpu-overlays-veiled\s*\{[\s\S]*?clip-path:\s*polygon\(\s*evenodd/);
    expect(css).toMatch(/\.gpu-project-mcp\s*\{[\s\S]*?--gpu-overlay-top:\s*104px/);
  });

  it('stops a hidden document and rebuilds only the latest snapshot on return', () => {
    let hidden = false;
    vi.stubGlobal('document', { get hidden() { return hidden; }, hasFocus: () => !hidden,
      addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const renderer = new GpuRenderer();
    const start = vi.fn();
    const stop = vi.fn();
    const internals = renderer as unknown as {
      initialized: boolean;
      app: unknown;
      syncRenderActivity: () => void;
      renderCameraFrame: () => void;
      renderScene: (snapshot: GpuRenderSnapshot) => void;
    };
    internals.app = { start, stop };
    internals.initialized = true;
    const rebuild = vi.spyOn(internals, 'renderScene').mockImplementation(() => {});
    try {
      hidden = true;
      internals.syncRenderActivity();
      expect(stop).toHaveBeenCalledOnce();
      renderer.render(makeSnapshot({ view: 'runs' }));
      const latest = makeSnapshot({ view: 'skills' });
      renderer.render(latest);
      // A camera callback must not reach the absent GPU renderer either.
      expect(() => internals.renderCameraFrame()).not.toThrow();
      expect(rebuild).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
      hidden = false;
      internals.syncRenderActivity();
      expect(rebuild).toHaveBeenCalledExactlyOnceWith(latest);
      expect(start).toHaveBeenCalledOnce();
    } finally {
      hidden = true;
      internals.syncRenderActivity();
      vi.unstubAllGlobals();
    }
  });

  it('draws new data in a visible unfocused window, then lets the ticker idle', () => {
    // 2026-10-26: a run started over MCP from the editor beside the browser
    // did not appear in the project's run list until the page was reloaded,
    // because blur suspended every rebuild until focus returned.
    vi.useFakeTimers();
    let focused = true;
    let hidden = false;
    vi.stubGlobal('document', { get hidden() { return hidden; }, hasFocus: () => focused,
      addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const renderer = new GpuRenderer();
    const start = vi.fn();
    const stop = vi.fn();
    const internals = renderer as unknown as {
      initialized: boolean;
      app: unknown;
      syncRenderActivity: () => void;
      renderScene: (snapshot: GpuRenderSnapshot) => void;
    };
    internals.app = { start, stop };
    internals.initialized = true;
    const rebuild = vi.spyOn(internals, 'renderScene').mockImplementation(() => {});
    try {
      internals.syncRenderActivity();
      focused = false;
      internals.syncRenderActivity();
      vi.advanceTimersByTime(BACKGROUND_SETTLE_MS);
      expect(stop).toHaveBeenCalledOnce();
      start.mockClear();
      const arrived = makeSnapshot({ view: 'projects' });
      expect(renderer.render(arrived)).toBe(true);
      expect(rebuild).toHaveBeenCalledExactlyOnceWith(arrived);
      // The fresh scene animates in, then the window idles again.
      expect(start).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(BACKGROUND_SETTLE_MS - 1);
      expect(stop).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1);
      expect(stop).toHaveBeenCalledTimes(2);
      // Focus returning mid-settle keeps the ticker running for good.
      renderer.render(makeSnapshot({ view: 'runs' }));
      focused = true;
      internals.syncRenderActivity();
      vi.advanceTimersByTime(BACKGROUND_SETTLE_MS);
      expect(stop).toHaveBeenCalledTimes(2);
    } finally {
      hidden = true;
      internals.syncRenderActivity();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('refreshes relative dates without new data and catches up after being hidden', () => {
    vi.useFakeTimers();
    const at = Date.parse('2026-10-20T12:00:00Z');
    vi.setSystemTime(at);
    let hidden = false;
    vi.stubGlobal('document', { get hidden() { return hidden; }, hasFocus: () => !hidden,
      addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const renderer = new GpuRenderer();
    const snapshot = makeSnapshot({ view: 'runs' });
    const internals = renderer as unknown as {
      initialized: boolean; app: unknown; snapshot: GpuRenderSnapshot;
      relativeTimes: { clear: () => void }; syncRenderActivity: () => void;
    };
    internals.initialized = true;
    internals.app = { start: vi.fn(), stop: vi.fn() };
    internals.snapshot = snapshot;
    let label = renderer.relativeTime(at, snapshot.t, 'en');
    const redraw = vi.spyOn(renderer, 'render').mockImplementation(() => {
      internals.relativeTimes.clear();
      label = renderer.relativeTime(at, snapshot.t, 'en');
      return true;
    });
    renderer.onDeferredRender = vi.fn();
    try {
      internals.syncRenderActivity();
      vi.advanceTimersByTime(44_000);
      expect(redraw).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(redraw).toHaveBeenCalledExactlyOnceWith(snapshot, true);
      expect(label).toBe('a minute ago');
      expect(renderer.onDeferredRender).toHaveBeenCalledOnce();
      hidden = true;
      internals.syncRenderActivity();
      vi.advanceTimersByTime(60_000);
      expect(redraw).toHaveBeenCalledOnce();
      hidden = false;
      internals.syncRenderActivity();
      expect(label).toBe('a few minutes ago');
      expect(redraw).toHaveBeenCalledTimes(2);
    } finally {
      hidden = true;
      internals.syncRenderActivity();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('holds a live run\'s own refresh while the reader moves, never past the maximum', () => {
    // 2026-09-30: every poll of a live run rebuilt the whole scene (22-60ms on
    // an integrated GPU, about once a second), so watching a run in flight was
    // the one screen that stuttered under the pointer.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'],
    });
    vi.stubGlobal('document', { hidden: false, hasFocus: () => true });
    const renderer = new GpuRenderer();
    const internals = renderer as unknown as {
      initialized: boolean;
      app: unknown;
      snapshot: GpuRenderSnapshot | null;
      lastInteractionAt: number;
      lastRebuildAt: number;
      renderScene: (snapshot: GpuRenderSnapshot) => void;
    };
    internals.app = { canvas: { closest: () => null } };
    internals.initialized = true;
    const drawn: GpuRenderSnapshot[] = [];
    vi.spyOn(internals, 'renderScene').mockImplementation((snapshot) => {
      internals.snapshot = snapshot;
      internals.lastRebuildAt = performance.now();
      drawn.push(snapshot);
    });
    const landed = vi.fn();
    renderer.onDeferredRender = landed;
    const run = (events: number): VizRun => ({
      id: 'run-live',
      label: 'live',
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      events: Array.from({ length: events }, (_, index) => ({
        id: `event-${index}`,
        ts: Date.now() - 50_000 + index * 1_000,
        kind: 'llm',
      })),
    });
    try {
      vi.advanceTimersByTime(5_000);
      const first = makeSnapshot({ view: 'runs' }, { run: run(3) });
      expect(renderer.render(first)).toBe(true);
      vi.advanceTimersByTime(2_000);
      // The reader moves; the trace grows. Nothing is drawn yet.
      internals.lastInteractionAt = performance.now();
      const grown = { ...first, data: { ...first.data, run: run(4) } };
      expect(renderer.render(grown)).toBe(false);
      expect(drawn).toEqual([first]);
      // Still for the quiet window: the newest refresh lands, and is published.
      const newest = { ...first, data: { ...first.data, run: run(5) } };
      expect(renderer.render(newest)).toBe(false);
      vi.advanceTimersByTime(400);
      expect(drawn).toEqual([first, newest]);
      expect(landed).toHaveBeenCalledOnce();

      // A reader who never stops still sees the run move within the maximum.
      const moving = setInterval(() => { internals.lastInteractionAt = performance.now(); }, 50);
      const later = { ...newest, data: { ...newest.data, run: run(6) } };
      renderer.render(later);
      vi.advanceTimersByTime(2_950);
      expect(drawn).toHaveLength(2);
      vi.advanceTimersByTime(100);
      expect(drawn).toEqual([first, newest, later]);
      clearInterval(moving);

      // What the reader causes is drawn at once, fresh data included.
      internals.lastInteractionAt = performance.now();
      const waiting = { ...later, data: { ...later.data, run: run(7) } };
      expect(renderer.render(waiting)).toBe(false);
      const selected = makeSnapshot({ view: 'runs', selectedEventId: 'event-1' }, { run: run(7) });
      expect(renderer.render(selected)).toBe(true);
      expect(drawn.at(-1)).toBe(selected);
      vi.advanceTimersByTime(5_000);
      expect(drawn.at(-1)).toBe(selected);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('breaks the end-of-transition identity guard BEFORE tearing the app down', () => {
    // 2026-08-27, 3.14. Two transition completions re-render from a
    // `requestAnimationFrame` guarded only by `this.snapshot === <the snapshot
    // they started with>`. `destroy()` never touched that field, so a frame
    // scheduled just before teardown ran `renderScene` on a destroyed
    // Application — one frame wide, and reachable on every HMR reload.
    const renderer = new GpuRenderer();
    const internals = renderer as unknown as {
      initialized: boolean;
      snapshot: unknown;
    };
    internals.initialized = true;
    internals.snapshot = { marker: 'the snapshot a pending frame is holding' };
    // The rest of teardown needs a real Application, which this renderer has
    // no business owning in a unit test — so it throws, and that is the point:
    // the guard must already be false by then, whatever happens after.
    expect(() => renderer.destroy()).toThrow();
    expect(internals.snapshot).toBeNull();
  });

  it('projects nested hit targets through the rail, pane and scroll transforms', () => {
    const renderer = new GpuRenderer();
    const stage = new Container();
    const viewport = new Container();
    const pane = new Container();
    const content = new Container();
    viewport.position.set(GPU_LAYOUT.sidebarWidth, 0);
    pane.position.set(150, 108);
    content.position.set(0, -40);
    stage.addChild(viewport);
    viewport.addChild(pane);
    pane.addChild(content);

    const local = {
      id: 'nested.target',
      role: 'button',
      label: 'Nested target',
      x: 16,
      y: 12,
      width: 90,
      height: 28,
    };
    const expectedStart = content.toGlobal({ x: local.x, y: local.y });
    const expectedEnd = content.toGlobal({
      x: local.x + local.width,
      y: local.y + local.height,
    });

    renderer.recordHitTarget(content, local);
    expect(renderer.metrics.hitTargets).toEqual([{
      ...local,
      x: expectedStart.x,
      y: expectedStart.y,
      width: expectedEnd.x - expectedStart.x,
      height: expectedEnd.y - expectedStart.y,
    }]);
  });

  it('keeps retained outer frames free of a second cast silhouette', () => {
    const renderer = new GpuRenderer();
    const root = new Container();
    const frameLayer = new Container();
    renderer.root = root;
    const internals = renderer as unknown as {
      activeViewLayoutHeight: number | null;
      cameraFrameLayer: Container | null;
      cameraFramePanels: Array<{ surface: Graphics }>;
      castShadows: unknown[];
    };
    internals.activeViewLayoutHeight = 720;
    internals.cameraFrameLayer = frameLayer;

    const surface = renderer.panel(
      root,
      10,
      58,
      1000,
      652,
      GPU_COLORS.panel,
      GPU_COLORS.border,
      GPU_LAYOUT.radius,
      2
    );
    expect(surface.parent).toBe(frameLayer);
    expect(internals.cameraFramePanels).toEqual([
      expect.objectContaining({ surface }),
    ]);
    expect(internals.castShadows).toHaveLength(0);
    expect(frameLayer.children[0]).toBe(surface);

    // Smaller raised surfaces still use the shared depth system; only the
    // giant retained column loses the outline that looked like another frame.
    const cardRoot = new Container();
    renderer.root = cardRoot;
    internals.activeViewLayoutHeight = null;
    internals.cameraFrameLayer = null;
    renderer.panel(cardRoot, 0, 0, 200, 80);
    expect(internals.castShadows).toHaveLength(1);
  });

  it('keeps the overview seam wash out of focused rounded corners', () => {
    expect(viewFrameGutterRects(true, 1072, 720)).toEqual([]);
    expect(viewFrameGutterRects(false, 1072, 720)).toEqual([
      {
        x: 0,
        y: GPU_LAYOUT.headerHeight,
        width: 1072,
        height: GPU_LAYOUT.gap,
      },
      {
        x: 0,
        y: GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap,
        width: GPU_LAYOUT.gap,
        height: 720 - GPU_LAYOUT.headerHeight - GPU_LAYOUT.gap,
      },
    ]);
  });

  it('projects each non-container viewport escape exactly once', () => {
    const renderer = new GpuRenderer();
    // Headless test: retained paint tickers are irrelevant to coordinate
    // ownership, and Application has no live ticker before init().
    renderer.addTicker = () => {};
    const internals = renderer as unknown as {
      translateViewBounds(offsetX: number): void;
      drawRemovedFilterEffects(): void;
      avatarOrbs: Map<string, {
        key: string;
        handle: {
          container: Container;
          resume(parent: Container, addTicker: (callback: (ticker: Ticker) => void) => void): void;
          setHover(on: boolean): void;
          destroy(): void;
        };
      }>;
    };

    // Wheel routing reads a plain Rectangle, so it receives the rail once.
    renderer.detailBounds = new Rectangle(40, 70, 300, 200);
    internals.translateViewBounds(GPU_LAYOUT.sidebarWidth);
    expect(renderer.detailBounds).toEqual(
      new Rectangle(40 + GPU_LAYOUT.sidebarWidth, 70, 300, 200)
    );

    // Settings asks from view-local space, while the retained orb is attached
    // to markRoot. The renderer resolves that point through the live viewport.
    const viewport = new Container();
    viewport.x = GPU_LAYOUT.sidebarWidth;
    renderer.root = viewport;
    const expectedOrbKey = [GPU_LAYOUT.sidebarWidth + 16, 104, 34, '', 'principal', '0'].join('|');
    let orbResumed = false;
    internals.avatarOrbs.set('settings', {
      key: expectedOrbKey,
      handle: {
        container: new Container(),
        resume: () => { orbResumed = true; },
        setHover: () => {},
        destroy: () => {},
      },
    });
    renderer.retainAvatarOrb('settings', 16, 104, 34, null, 'principal', false);
    const orb = internals.avatarOrbs.get('settings');
    expect(orb?.key).toBe(expectedOrbKey);
    expect(orbResumed).toBe(true);

    // Exit particles outlive the view and draw on stage. They must use the
    // captured renderer projection, never the stale local chip rectangle.
    renderer.root = new Container();
    renderer.previousFilterBounds.set('filter.gone', {
      id: 'filter.gone',
      role: 'button',
      label: 'Gone',
      x: 12,
      y: 20,
      width: 80,
      height: 28,
      active: false,
      accent: 0x6ea8ff,
      rendererX: 220,
      rendererY: 90,
      rendererWidth: 80,
      rendererHeight: 28,
    });
    setReducedMotionOverrideForTests(false);
    internals.drawRemovedFilterEffects();
    const particles = renderer.root.children[0] as Container;
    const firstParticle = particles.children[0]!;
    expect(firstParticle.position.x).toBe(260);
    expect(firstParticle.position.y).toBe(104);
  });
});

describe('visibleViews', () => {
  it('is one nav definition: dev path, gated member, platform admin', () => {
    const viewer = {
      displayName: 'A',
      role: 'org:member',
      activeOrganisation: null,
      organisations: [],
      platformAdmin: false,
    };
    const base = { failure: false, signingOut: false, switchingOrganisationId: null };
    // Gate off: classic operator surfaces, no admin plane.
    expect(visibleViews(null)).toEqual([
      'projects', 'runs', 'registry', 'skills', 'docs', 'burnin',
    ]);
    // No `launch` tab anywhere: describing how to phrase a goal is not a view
    // of its own, it is part of the form that starts the run.
    expect(visibleViews(null)).not.toContain('launch');
    // Gated member: the org surfaces plus the two platform commons, Registry
    // and Skills. Burn-in stays out — the server 403s it, so its tab must not
    // exist to poison the global data error. Docs stays: it is static prose,
    // not a fetch of gated data.
    expect(visibleViews({ ...base, viewer })).toEqual(['projects', 'runs', 'registry', 'skills', 'docs']);
    // Platform-only surfaces each have their own destination, one per job, not one tab holding
    // organisations, the journal, the ledger and the sentinel at once — and
    // the composer that used to ride at the foot of the organisation list is
    // one of them, not a form bolted onto a screen about something else.
    expect(
      visibleViews({ ...base, viewer: { ...viewer, platformAdmin: true } })
    ).toEqual([
      'projects', 'runs', 'registry', 'skills', 'docs',
      'liveRuns', 'burnin', 'journal', 'ledger', 'sentinel', 'platform', 'wit', 'admin', 'announce',
    ]);
  });

  it('routes Settings without giving it a tab', () => {
    const auth = makeAuth();
    // A tab-less view must still be routable, or the "unknown view" guard in
    // GpuApp bounces it back to Projects on the render right after it opened.
    expect(visibleViews(auth)).not.toContain('settings');
    expect(isRoutableView('settings', auth)).toBe(true);
    // ...and only where an account exists at all.
    expect(isRoutableView('settings', null)).toBe(false);
    expect(isRoutableView('admin', auth)).toBe(false);
    expect(isRoutableView('runs', null)).toBe(true);
  });
});

describe('drawAdmin', () => {
  const auth = makeAuth({ platformAdmin: true });
  const organisations = [
    {
      orgId: 'org-1',
      name: 'Org One',
      createdAt: '2026-08-20T00:00:00.000Z',
      members: [
        { principalId: 'p-1', displayName: 'Root', role: 'org:owner' },
        { principalId: 'p-2', displayName: 'Worker', role: 'org:member' },
      ],
    },
    {
      orgId: 'org-2',
      name: 'Org Two',
      createdAt: '2026-08-20T01:00:00.000Z',
      members: [{ principalId: 'p-3', displayName: 'Other', role: 'org:owner' }],
    },
  ];

  it('lists every organisation with members and mints per-org owner/user invitations', () => {
    const ctx = createRecordingCtx();
    drawAdmin(ctx, makeSnapshot({ view: 'admin' }, { auth, adminOrganisations: organisations }), 1280, 720);
    for (const name of ['Org One', 'Org Two', 'Root', 'Worker', 'Other']) {
      expect(ctx.texts.some((text) => text.value === name)).toBe(true);
    }
    const buttonIds = ctx.buttons.map((button) => button.id);
    expect(buttonIds).toContain('admin.invite.org:member.org-1');
    expect(buttonIds).toContain('admin.invite.org:owner.org-1');
    expect(buttonIds).toContain('admin.invite.org:member.org-2');
    expect(buttonIds).toContain('admin.invite.org:owner.org-2');
    expect(ctx.scrollMax.admin).not.toBeUndefined();
    const organisationPanel = ctx.panels.find((panel) => panel.parent !== ctx.root);
    expect(organisationPanel).toBeTruthy();
    expect(
      organisationPanel!.parent.toGlobal({
        x: organisationPanel!.x,
        y: organisationPanel!.y,
      }).x
    ).toBe(viewFrame(1280, 720).innerX);
  });

  it('keeps each role beside its member name on a wide frame, in one column per organisation', () => {
    const ctx = createRecordingCtx();
    drawAdmin(ctx, makeSnapshot({ view: 'admin' }, { auth, adminOrganisations: organisations }), 1600, 900);
    const worker = ctx.texts.find((text) => text.value === 'Worker')!;
    const root = ctx.texts.find((text) => text.value === 'Root')!;
    const roles = ctx.texts.filter((text) => text.value.startsWith('org:') && Math.abs(text.y - worker.y) < 1 || text.y === root.y && text.value.startsWith('org:'));
    expect(roles).toHaveLength(2);
    expect(new Set(roles.map((role) => role.x)).size).toBe(1);
    // 24px after the longest measured name, not a column at the far edge.
    expect(roles[0]!.x).toBe(worker.x + Math.ceil(ctx.measureText('Worker', { size: 14 })) + 24);
    expect(worker.options?.singleLine).toBe(true);
  });

  it('stacks invitation controls and identity copy inside a narrow admin frame', () => {
    const width = 248;
    const ctx = createRecordingCtx();
    drawAdmin(
      ctx,
      makeSnapshot({ view: 'admin' }, { auth, adminOrganisations: [organisations[0]!] }),
      width,
      720
    );
    const frame = viewFrame(width, 720);
    const invites = ctx.buttons.filter((button) => button.id.startsWith('admin.invite.'));
    expect(invites).toHaveLength(2);
    for (const button of invites) {
      const origin = button.parent.toGlobal({ x: button.x, y: button.y });
      expect(origin.x).toBeGreaterThanOrEqual(frame.innerX);
      expect(origin.x + button.width).toBeLessThanOrEqual(frame.innerX + frame.innerWidth);
    }
    expect(invites[1]!.y).toBeGreaterThan(invites[0]!.y + invites[0]!.height);
    const orgId = ctx.texts.find((text) => text.value === 'org-1');
    expect(orgId).toBeTruthy();
    expect(orgId!.parent.toGlobal({ x: orgId!.x, y: orgId!.y }).x)
      .toBeGreaterThanOrEqual(frame.innerX);
    const firstMember = ctx.texts.find((text) => text.value === 'Root');
    expect(firstMember!.y).toBeGreaterThan(orgId!.y + 10);
  });

  it('shows a minted invitation once, URL visible for manual transcription', () => {
    const ctx = createRecordingCtx();
    const invitation = {
      token: 'tok',
      url: 'https://viz.example/?invite=tok',
      orgId: 'org-2',
      orgName: 'Org Two',
      role: 'org:member',
      expiresAt: '2026-08-21T00:00:00.000Z',
    };
    drawAdmin(
      ctx,
      makeSnapshot(
        { view: 'admin' },
        { auth, adminOrganisations: organisations, adminInvitation: invitation }
      ),
      1280,
      720
    );
    expect(ctx.texts.some((text) => text.value === invitation.url)).toBe(true);
    expect(ctx.texts.some((text) => text.value.includes('Org Two'))).toBe(true);
  });

  it('measures a wrapped bearer URL before sizing the narrow invitation panel', () => {
    const ctx = createRecordingCtx();
    const url = `https://viz.example/?invite=${'token'.repeat(60)}`;
    drawAdmin(
      ctx,
      makeSnapshot(
        { view: 'admin' },
        {
          auth,
          adminOrganisations: [],
          adminInvitation: {
            token: 'tok',
            url,
            orgId: 'org-2',
            orgName: 'Org Two',
            role: 'org:member',
            expiresAt: '2026-08-21T00:00:00.000Z',
          },
        }
      ),
      248,
      720
    );
    const invitePanel = ctx.panels.find((panel) => panel.parent !== ctx.root)!;
    expect(invitePanel.height).toBeGreaterThan(84);
    const copied = ctx.texts.find((text) => text.value.includes('copied to your clipboard'))!;
    const panelTop = invitePanel.parent.toGlobal({ x: 0, y: invitePanel.y }).y;
    const copiedTop = copied.parent.toGlobal({ x: copied.x, y: copied.y }).y;
    expect(copiedTop + copied.node.height).toBeLessThanOrEqual(panelTop + invitePanel.height);
  });
});

/**
 * The admin plane is FOUR views, not one tab with four sections. What these
 * hold: each screen answers its own question and owns its own scroll max; the
 * journal pages and filters SERVER-SIDE; and the sentinel screen offers no
 * control over a run, because a finding flags and never judges.
 */
function journalEvent(
  seq: number,
  overrides: Partial<import('../src/viz/client/types.js').VizPlatformEvent> = {}
): import('../src/viz/client/types.js').VizPlatformEvent {
  return {
    seq,
    at: '2026-08-21T10:30:00.000Z',
    kind: 'publication.failed',
    severity: 'error',
    actorType: 'principal',
    actorId: 'p-1',
    orgId: 'org-1',
    projectId: 'proj-1',
    runId: 'run-1',
    summary: 'Publication failed: repository unreachable',
    ...overrides,
  };
}

describe('drawJournal', () => {
  const auth = makeAuth({ platformAdmin: true });

  it.each([360, 1864])('fits complete event copy to the available columns at %ipx', (width) => {
    const ctx = createRecordingCtx();
    const event = journalEvent(9, {
      kind: 'project.upstream_follow_changed',
      summary: 'Publication failed: the GitHub App installation does not include mgtf/atoma-fastify: add it under the installation repository settings.',
    });
    drawJournal(ctx, makeSnapshot({ view: 'journal' }, { auth, adminEvents: [event] }), width, 920);

    const kind = ctx.texts.find((text) => text.value === event.kind)!;
    const summary = ctx.texts.find((text) => text.value === event.summary)!;
    const actor = ctx.texts.find((text) => text.value === event.actorType)!;
    for (const label of [kind, summary, actor]) {
      expect(label).toBeDefined();
      const options = label.options as { singleLine: boolean; width: number };
      expect(options.singleLine).toBe(true);
      expect(options.width).toBeGreaterThan(0);
    }
    const summaryOptions = summary.options as { width: number; size: number };
    const kindOptions = kind.options as { width: number; size: number; mono: boolean };
    const fittedSummary = ctx.fitText(summary.value, summaryOptions.width, summaryOptions);
    if (width > 1000) {
      expect(fittedSummary).toBe(event.summary);
      expect(ctx.fitText(kind.value, kindOptions.width, kindOptions)).toBe(event.kind);
      expect(kind.x + kindOptions.width).toBeLessThan(actor.x);
    } else {
      expect(fittedSummary).not.toBe(event.summary);
      expect(ctx.measureText(fittedSummary, summaryOptions)).toBeLessThanOrEqual(summaryOptions.width);
      expect(actor.y).toBeLessThan(summary.y);
      // Narrow: the kind owns a full line under the stamp and the short actor word.
      expect(actor.y).toBeLessThan(kind.y);
      expect(kindOptions.width).toBe(summaryOptions.width);
      expect(ctx.tooltips.some((tooltip) => tooltip.text === event.kind)).toBe(true);
    }
    // A summary cut to one line stays readable in full through its bubble.
    expect(ctx.tooltips.some((tooltip) => tooltip.text === event.summary)).toBe(true);
  });

  it('lists events newest-first with its own scroll max', () => {
    const ctx = createRecordingCtx();
    drawJournal(
      ctx,
      makeSnapshot(
        { view: 'journal' },
        {
          auth,
          adminEvents: [
            journalEvent(9),
            journalEvent(8, {
              at: '2026-08-21T10:00:00.000Z',
              kind: 'org.created',
              severity: 'info',
              summary: 'New organisation "Org Two" founded by its first login',
            }),
          ],
        }
      ),
      1280,
      720
    );
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain('publication.failed');
    expect(values).toContain('org.created');
    const failed = ctx.texts.find((text) => text.value === 'publication.failed')!;
    const created = ctx.texts.find((text) => text.value === 'org.created')!;
    expect(failed.y).toBeLessThan(created.y);
    // The stamp is now an AGE, so the fixture's own timestamp decides which
    // bucket it lands in. Both events above are stamped at a FIXED 2026-08
    // date, which slides through every bucket as the calendar moves, so the
    // assertion is only that the wall clock is gone and that the exact instant
    // stayed reachable in a bubble — the buckets themselves are pinned against
    // a frozen `now` in tests/viz-relative-time.test.ts.
    expect(values).not.toContain('2026-08-21 10:30:00');
    expect(ctx.tooltips.map((tip) => tip.text)).toContain(
      new Date('2026-08-21T10:30:00.000Z').toLocaleString('en', {
        dateStyle: 'full',
        timeStyle: 'medium',
      })
    );
    expect(ctx.scrollMax.journal).not.toBeUndefined();
  });

  it('renders a kind and severity this bundle does not know, rather than hiding the row', () => {
    // The server's vocabulary can be newer than the client's. Blinding the
    // audit surface is a worse failure than an unfamiliar label.
    const ctx = createRecordingCtx();
    drawJournal(
      ctx,
      makeSnapshot(
        { view: 'journal' },
        {
          auth,
          adminEvents: [
            journalEvent(1, {
              at: 'not-an-instant',
              kind: 'quota.exceeded',
              severity: 'critical',
              actorType: 'system',
              summary: 'from a newer build',
            }),
          ],
        }
      ),
      1280,
      720
    );
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain('quota.exceeded');
    expect(values).toContain('from a newer build');
    expect(values.some((value) => value.includes('Invalid'))).toBe(false);
    expect(values).toContain('not-an-instant');
  });

  it('reserves a fixed band for native journal filters independently of vocabulary length', () => {
    const ctx = createRecordingCtx();
    drawJournal(ctx, makeSnapshot({ view: 'journal' }, { auth, adminEvents: [journalEvent(9)] }), 390, 844);
    expect(ctx.filterButtons).toHaveLength(0);
    const summary = ctx.texts.find(text => text.value === journalEvent(9).summary)!;
    expect(summary.parent.toGlobal({ x: summary.x, y: summary.y }).y).toBeGreaterThanOrEqual(viewFrame(390, 844).contentTop + 80);
  });

  it('offers the next page only while the server says there is one', () => {
    const withMore = createRecordingCtx();
    drawJournal(
      withMore,
      makeSnapshot(
        { view: 'journal' },
        { auth, adminEvents: [journalEvent(1)], adminEventsHasMore: true }
      ),
      1280,
      720
    );
    expect(withMore.buttons.map((button) => button.id)).toContain('journal.more');

    const atEnd = createRecordingCtx();
    drawJournal(
      atEnd,
      makeSnapshot(
        { view: 'journal' },
        { auth, adminEvents: [journalEvent(1)], adminEventsHasMore: false }
      ),
      1280,
      720
    );
    expect(atEnd.buttons.map((button) => button.id)).not.toContain('journal.more');
    expect(atEnd.texts.some((text) => text.value.includes('whole journal'))).toBe(true);

    // A page in flight says so instead of offering the same page again.
    const loading = createRecordingCtx();
    drawJournal(
      loading,
      makeSnapshot(
        { view: 'journal' },
        {
          auth,
          adminEvents: [journalEvent(1)],
          adminEventsHasMore: true,
          adminEventsLoading: true,
        }
      ),
      1280,
      720
    );
    expect(loading.buttons.map((button) => button.id)).not.toContain('journal.more');
  });

  it('says a filter found nothing rather than "nothing recorded yet"', () => {
    // Two different facts. An empty journal and an empty filter would read
    // the same way, and one of them is a filter the viewer can undo.
    const filtered = createRecordingCtx();
    drawJournal(
      filtered,
      makeSnapshot({ view: 'journal', journalFamily: 'webhook' }, { auth }),
      1280,
      720
    );
    expect(filtered.texts.some((text) => text.value.includes('matches this filter'))).toBe(true);

    const empty = createRecordingCtx();
    drawJournal(empty, makeSnapshot({ view: 'journal' }, { auth }), 1280, 720);
    expect(empty.texts.some((text) => text.value.includes('Nothing recorded yet'))).toBe(true);
  });
});

describe('drawLedger', () => {
  const auth = makeAuth({ platformAdmin: true });

  it.each(['success', 'failure', 'direct-failure', 'revision'].flatMap(operation =>
    [1280, 528].map(width => [operation, width] as const)))('explains withheld %s at width %s without hiding the technical receipt', (operation, width) => {
    const ctx = createRecordingCtx();
    drawLedger(ctx, makeSnapshot({ view: 'ledger' }, { auth, adminLedger: [{
      at: '2026-10-27T00:00:00.000Z', kind: 'skill-credit-withheld', entity: 'owner/the-recipe', owner: 'Water',
      detail: { operation, provenance: 'customer-device', by: 'Tracheid',
        reason: 'Customer execution requires independent hosted validation' },
      scope: { runId: 'run-compute-123' },
    }] }), width, 1400);
    const text = ctx.texts.map(row => row.value).join('\n');
    expect(text).toContain('Learning withheld');
    expect(text.replace(/\s+/g, ' ')).toContain('Counters unchanged.');
    expect(text.replace(/\s+/g, ' ')).toContain('does not change the saved method');
    expect(text.replace(/\s+/g, ' ')).toContain('Automatic verification is tracked separately');
    expect(text).toContain(`operation: ${operation}`);
    expect(ctx.tooltips.some(tooltip => tooltip.text.includes('skill-credit-withheld'))).toBe(true);
    expect(text).toContain('Customer execution requires independent hosted validation');
    expect(text).toContain('run-comp');
  });

  it.each(['queued','budget-wait','running','completed','inconclusive','blocked','interrupted'])('explains automatic validation state %s', status => {
    const ctx = createRecordingCtx();
    drawLedger(ctx, makeSnapshot({ view: 'ledger' }, { auth, adminLedger: [{
      at: '2026-10-27T00:00:00.000Z', kind: 'compute-validation', entity: 'source-run',
      detail: { status, countersChanged: status === 'completed', recipesChanged: status === 'completed' },
    }] }), 528, 1800);
    const text = ctx.texts.map(row => row.value).join(' ').replace(/\s+/g,' ');
    expect(text).toContain('Automatic Compute verification');
    expect(text).toContain('One attempt per source run');
    expect(text).toContain('30 minutes each');
      expect(text).not.toContain('attempts in 24 hours');
    expect(text).toContain('Calls already in progress may exceed');
    if (status === 'completed') {
      expect(text).toContain('original Compute observation remains withheld');
      expect(text).toContain('changed reliability counters');
      expect(text).toContain('changed a shared recipe');
    }
    if (status === 'blocked') expect(text).toContain('counters unchanged');
  });

  it('is its own screen, and says what it is not', () => {
    const ctx = createRecordingCtx();
    drawLedger(
      ctx,
      makeSnapshot(
        { view: 'ledger' },
        {
          auth,
          adminLedger: [
            { at: '2026-08-21T09:00:00.000Z', kind: 'promote', entity: 'Water/web-build-loop' },
          ],
        }
      ),
      1280,
      720
    );
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain('Water/web-build-loop');
    expect(values).toContain('promote');
    expect(values.some((value) => value.includes('separate record'))).toBe(true);
    expect(ctx.scrollMax.ledger).not.toBeUndefined();
  });

  it('names a skill by its owner, whole, and says what each event meant', () => {
    const ctx = createRecordingCtx();
    const atomId = '4c1ec502-f4f1-4e44-bc09-822d5f717d0c';
    const runId = '8e01387c-7c3b-4f4b-8419-ac91acebf565';
    drawLedger(
      ctx,
      makeSnapshot(
        { view: 'ledger' },
        {
          auth,
          adminLedger: [
            {
              at: '2026-09-27T09:00:00.000Z',
              kind: 'skill-success',
              entity: `${atomId}/build-responsive-landing-page-with-live-browser-proof`,
              owner: 'Water',
              detail: { via: 'Methane' },
              scope: { runId, actorType: 'principal', actorId: 'p-123456789' },
            },
            {
              at: '2026-09-27T08:59:30.000Z',
              kind: 'skill-save',
              entity: `${atomId}/own-recipe`,
              owner: 'Water',
              detail: { via: 'Water', kind: 'llm', created: true },
            },
            {
              at: '2026-09-27T08:59:00.000Z',
              kind: 'type-success',
              entity: 'Serotonin',
              detail: { by: 'Glucose', expectedVersion: 3, novelKey: 'kept' },
            },
          ],
        }
      ),
      1280,
      720
    );
    const values = ctx.texts.map((text) => text.value);
    // The atom id is gone from the row, and the recipe name is not cut.
    expect(values).toContain('Water · build-responsive-landing-page-with-live-browser-proof');
    expect(values.some((value) => value.includes(atomId))).toBe(false);
    expect(values).toContain('executed by Methane · run 8e01387c… · principal p-123456…');
    // A recipe run by its own owner does not repeat the owner.
    expect(values).toContain('llm recipe · new');
    // An unknown detail key from a newer writer shows raw rather than vanishing.
    expect(values).toContain('credited by Glucose · version 3 · novelKey: kept');
    // The bubble keeps everything the row shortened.
    const bubble = ctx.tooltips.find((tooltip) => tooltip.text.includes(runId));
    expect(bubble?.text).toContain(`${atomId}/build-responsive-landing-page-with-live-browser-proof`);
  });

  it('says the catalogue has learned nothing yet', () => {
    const ctx = createRecordingCtx();
    drawLedger(ctx, makeSnapshot({ view: 'ledger' }, { auth }), 1280, 720);
    expect(ctx.texts.some((text) => text.value.includes('learned nothing'))).toBe(true);
  });
});

describe('drawSentinel', () => {
  const auth = makeAuth({ platformAdmin: true });
  const armedWatch = {
    armed: true,
    reason: 'armed',
    source: 'viz-server',
    intervalMs: 20_000,
    startedAt: '2026-08-23T08:00:00.000Z',
    armedSince: '2026-08-23T08:00:00.000Z',
    lastTickAt: '2026-08-23T08:00:20.000Z',
    lastTickMs: 4,
    ticks: 3,
    runsScreenedLastTick: 2,
    skippedLastTick: 1,
    emittedSinceBoot: 1,
    consecutiveFailures: 0,
    lastError: null,
    incumbent: null,
  };

  const snapshotPayload = {
    watch: armedWatch,
    rules: [
      { id: 'cost-alert', kind: 'run.anomaly' },
      { id: 'injection-signature', kind: 'security.flagged' },
    ],
    live: [
      {
        runId: 'run-op-1',
        corpus: 'operator' as const,
        orgId: null,
        projectId: null,
        label: 'build-app: a stopwatch',
      },
      {
        runId: 'run-proj-1',
        corpus: 'project' as const,
        orgId: 'org-1',
        projectId: 'proj-1',
        label: 'weather-lab',
      },
    ],
    skipped: [{ runId: 'run-proj-2', reason: 'trace not persisted yet' }],
    findings: [
      journalEvent(12, {
        kind: 'run.anomaly',
        severity: 'warning',
        actorType: 'system',
        actorId: null,
        runId: 'run-op-1',
        summary: 'validate_html failed 3x with the same error',
        detail: { ruleId: 'recurring-tool-error', corpus: 'operator', dedupeKey: 'x' },
      }),
    ],
  };

  const draw = (section: GpuUiState['sentinelSection'], data: Partial<GpuDataSnapshot> = {}) => {
    const ctx = createRecordingCtx();
    drawSentinel(ctx, makeSnapshot({ view: 'sentinel', sentinelSection: section }, { auth, adminSentinel: snapshotPayload, ...data }), 1280, 720);
    return { ctx, values: ctx.texts.map((text) => text.value) };
  };

  it('offers five tabs whose names carry their counts, and draws one of them', () => {
    // One question per tab, and the strip answers "anything to see?" before
    // a click: In flight · 2, Rules · 2, Findings · 1.
    const { ctx, values } = draw('watch');
    const tabs = ctx.buttons.filter((button) => button.id.startsWith('sentinel.section.'));
    expect(tabs.map((button) => button.id.slice('sentinel.section.'.length))).toEqual(['watch', 'assayer', 'coverage', 'rules', 'findings']);
    expect(tabs.map((button) => button.label)).toEqual(['Watch', 'Assayer', 'In flight · 2', 'Rules · 2', 'Findings · 1']);
    expect(tabs.find((button) => button.id === 'sentinel.section.watch')?.active).toBe(true);
    // The watch tab is drawn alone: no rule prose, no finding, no run row.
    expect(values).not.toContain('cost-alert');
    expect(values).not.toContain('run-op-1');
    expect(values.some((value) => value.includes('recurring-tool-error'))).toBe(false);
    expect(ctx.scrollMax.sentinel).not.toBeUndefined();
  });

  it('In flight shows both corpora, Rules the table, Findings the flags', () => {
    const coverage = draw('coverage').values;
    // Both corpora: an operator run and a tenant run, on one screen.
    expect(coverage).toContain('OPERATOR');
    expect(coverage).toContain('PROJECT');
    expect(coverage).toContain('run-op-1');
    expect(coverage).toContain('run-proj-1');
    // A candidate seen and skipped is reported, never silently dropped.
    expect(coverage.some((value) => value.includes('trace not persisted yet'))).toBe(true);

    const rules = draw('rules').values;
    expect(rules).toContain('cost-alert');
    expect(rules.some((value) => value.includes('not a budget'))).toBe(true);

    const findings = draw('findings').values;
    expect(findings.some((value) => value.includes('recurring-tool-error'))).toBe(true);
    expect(findings.some((value) => value.includes('never a judgment'))).toBe(true);
  });

  it('claims only what this process can back, and offers no power over a run', () => {
    // The server hosts the watch now, so it may report ITS OWN timer — which
    // is exactly why the scope sentence is mandatory in every state: a watch on
    // another machine or another store is still invisible here. And the
    // sentinel's only possible power is an unsettled design decision, so no
    // control may exercise it: every button is a navigation — a tab, a run,
    // an evaluation to read.
    const { ctx, values } = draw('watch');
    expect(values).toContain('Watching');
    expect(values.some((value) => value.includes('Watching, one pass every 20s'))).toBe(true);
    // The counters are tiles now, not a sentence.
    expect(ctx.statCards.map((card) => [card.label, card.value])).toEqual([
      ['Passes', '3'], ['Last pass duration', '4 ms'], ['Screened, last pass', '2'], ['Skipped, last pass', '1'], ['Findings since start', '1'],
    ]);
    // The scope, and no aggregate claim anywhere.
    expect(values.some((value) => value.includes('and only its own'))).toBe(true);
    expect(values.some((value) => value.includes('invisible here'))).toBe(true);
    for (const section of ['watch', 'assayer', 'coverage', 'rules', 'findings'] as const) {
      for (const button of draw(section).ctx.buttons) {
        expect(button.id).toMatch(/^(sentinel\.section\.|sentinel\.run\.|assayer\.open\.|assayer\.more$)/);
      }
    }
  });

  it('gives a rule the height of its wrapped prose, and keeps an in-flight row on one line', () => {
    // A constant row height printed a wrapped description through the next
    // rule's name; a wrapping run id landed on the row below.
    const rules = draw('rules').ctx;
    const prose = rules.texts.filter((text) => text.options?.color === GPU_COLORS.muted && text.options?.size === 10 && text.value.length > 80);
    expect(prose.length).toBeGreaterThan(0);
    const ids = rules.texts.filter((text) => ['cost-alert', 'injection-signature'].includes(text.value));
    expect(ids.map((text) => text.value)).toEqual(['cost-alert', 'injection-signature']);
    const first = rules.texts.find((text) => text.y > ids[0]!.y && text.y < ids[1]!.y && text.value.length > 80)!;
    expect(first.node.height).toBeGreaterThan(16);
    expect(ids[1]!.y).toBeGreaterThanOrEqual(first.y + first.node.height);
    const last = prose[prose.length - 1]!;
    const card = rules.panels[rules.panels.length - 1]!;
    expect(card.y + card.height).toBeGreaterThanOrEqual(last.y + last.node.height);

    const coverage = draw('coverage').ctx;
    for (const value of ['OPERATOR', 'build-app: a stopwatch', 'run-op-1']) {
      const drawn = coverage.texts.filter((text) => text.value === value);
      expect(drawn.length).toBeGreaterThan(0);
      for (const text of drawn) expect(text.options?.singleLine).toBe(true);
    }
  });

  it('reports a yielded watch as a fact about the other one, not as a failure', () => {
    // One appending watch per store. A server that yielded to an operator's
    // `npm run sentinel` is not broken, and the screen must name the incumbent
    // rather than render a red light — the reader concludes, the screen
    // reports.
    const { values } = draw('watch', {
      adminSentinel: {
        ...snapshotPayload,
        watch: {
          ...armedWatch,
          armed: false,
          reason: 'lease-held',
          armedSince: null,
          incumbent: {
            source: 'cli',
            ownerPid: 4242,
            label: 'npm run sentinel',
            intervalMs: 20_000,
            startedAt: '2026-08-23T07:55:00.000Z',
            heartbeatAt: '2026-08-23T08:00:10.000Z',
          },
        },
      },
    });
    expect(values).toContain('Yielded');
    expect(values.some((value) => value.includes('cli pid 4242'))).toBe(true);
    expect(values.some((value) => value.includes('this server yielded'))).toBe(true);
    // Still no aggregate.
    expect(values.some((value) => value.includes('invisible here'))).toBe(true);
  });

  it('says a pass ran long, because that pass shares the HTTP loop', () => {
    const { values } = draw('watch', { adminSentinel: { ...snapshotPayload, watch: { ...armedWatch, lastTickMs: 900 } } });
    expect(values.some((value) => value.includes('runs on the HTTP loop'))).toBe(true);
  });

  it('says nothing is in flight and nothing has been flagged, without an error', () => {
    const empty = { watch: armedWatch, rules: [], live: [], skipped: [], findings: [] };
    expect(draw('coverage', { adminSentinel: empty }).values.some((value) => value.includes('No run in flight'))).toBe(true);
    expect(draw('findings', { adminSentinel: empty }).values.some((value) => value.includes('No finding recorded'))).toBe(true);
  });

  it('lays findings out as one line per row in measured columns where the width allows, and tiles them by rule', () => {
    // A wide column held three muted lines per finding and half a screen of
    // nothing (owner, 2026-10-23). Now: a tile per rule, a header row, and
    // one line per finding; the bubble keeps the exact instant and the kind.
    const { ctx, values } = draw('findings');
    expect(ctx.statCards.map((card) => [card.label, card.value])).toEqual([['recurring-tool-error', '1']]);
    expect(values).toContain('When');
    expect(values).toContain('What was seen');
    expect(values).toContain('recurring-tool-error');
    expect(values).toContain('OPERATOR');
    expect(values).toContain('run-op-1');
    expect(values).toContain('validate_html failed 3x with the same error');
    expect(values.some((value) => value.includes('recurring-tool-error · operator'))).toBe(false);

    // A narrow column keeps the journal row and its extra line.
    const narrow = createRecordingCtx();
    drawSentinel(narrow, makeSnapshot({ view: 'sentinel', sentinelSection: 'findings' }, { auth, adminSentinel: snapshotPayload }), 700, 720);
    const narrowValues = narrow.texts.map((text) => text.value);
    expect(narrowValues).not.toContain('When');
    expect(narrowValues.some((value) => value.includes('recurring-tool-error · operator · run-op-1'))).toBe(true);
  });

  it('lists recipe evaluations as rows that open their evidence in place', () => {
    const summary = {
      id: 'assay-1', namespace: 'Water', skillId: 'verify-clean-copy-node-tests', surfaceDigest: 'a'.repeat(64),
      startedAt: '2026-10-23T15:00:00.000Z', endedAt: '2026-10-23T15:22:00.000Z', totalCostUsd: 0.4,
      status: 'completed' as const, failure: null, cases: 1,
      judgement: { verdict: 'harmful' as const, decision: 'retire' as const, matchedCases: 1,
        deliveries: { with: 0, without: 1 }, costUsd: { with: 0.2, without: 0.2 } },
      arms: [],
    };
    const record = {
      schema: 'atoma.supervisor.assay/v1' as const, namespace: 'Water', skillId: summary.skillId, surfaceDigest: summary.surfaceDigest,
      kind: 'llm' as const, startedAt: summary.startedAt, endedAt: summary.endedAt, status: 'completed' as const, failure: null,
      judgement: summary.judgement, applied: true, totalCostUsd: 0.4,
      cases: [{ task: 'Verify the clean copy', sampledAt: summary.startedAt,
        with: { arm: 'with' as const, outcome: 'failed' as const, costUsd: 0.2, durationS: 60, llmCalls: 5, matched: true, traceId: 't1', logPath: 'with.log' },
        without: { arm: 'without' as const, outcome: 'delivered' as const, costUsd: 0.2, durationS: 50, llmCalls: 4, matched: false, traceId: 't2', logPath: 'without.log' } }],
    };
    const health = { armed: true, inFlight: 'Water/other-recipe', assayed: 1, failed: 0, deferred: 29, preempted: 0, pausedUntil: null, lastResult: null, lastError: null, executorRelease: '22067885962fabc' };
    const base = { health, assays: [summary], hasMore: true, loading: false, error: false, selectedLoading: false, selectedError: false };
    const closed = draw('assayer', { assayer: { ...base, selected: null } });
    expect(closed.values).toContain('Enabled');
    expect(closed.ctx.statCards.map((card) => [card.label, card.value])).toEqual([
      ['Completed', '1'], ['Technical failures', '0'], ['Deferred', '29'], ['Interrupted', '0'],
    ]);
    // The tab counts the loaded page and says more is behind it.
    expect(closed.ctx.buttons.find((button) => button.id === 'sentinel.section.assayer')?.label).toBe('Assayer · 1+');
    // The row carries the verdict as its own column, and the row IS the control.
    expect(closed.values).toContain('verify-clean-copy-node-tests');
    expect(closed.values).toContain('Harmful');
    expect(closed.values.some((value) => value.includes('Verify the clean copy'))).toBe(false);
    expect(closed.ctx.buttons.some((button) => button.id === 'assayer.open.assay-1')).toBe(true);
    expect(closed.ctx.buttons.some((button) => button.id === 'assayer.more')).toBe(true);

    const open = draw('assayer', { assayer: { ...base, selected: { summary, record } } });
    expect(open.values.some((value) => value.includes('Verify the clean copy'))).toBe(true);
    expect(open.values.some((value) => value.includes('Decision: Retire'))).toBe(true);
  });

  it('survives a payload that never arrived', () => {
    const ctx = createRecordingCtx();
    drawSentinel(ctx, makeSnapshot({ view: 'sentinel' }, { auth }), 1280, 720);
    expect(ctx.scrollMax.sentinel).not.toBeUndefined();
  });
});

describe('drawViewFrame on a narrow column', () => {
  it('fits a long project title inside the phone frame without wrapping into the form', () => {
    const ctx = createRecordingCtx();
    const frame = viewFrame(320 - GPU_LAYOUT.sidebarCompactWidth, 700);
    drawViewFrame(ctx, frame, 'Project: a project name much wider than this phone', '5 runs');
    const title = ctx.texts[0]!;
    expect(title.value.endsWith('…')).toBe(true);
    expect(ctx.measureText(title.value, { size: 16, weight: '700' })).toBeLessThanOrEqual(frame.innerWidth);
    expect(title.options).toMatchObject({ singleLine: true, width: frame.innerWidth });
  });

  it('keeps the subtitle on the title line, clear of the content top the DOM form sits at', () => {
    // A phone's content column: the compact rail leaves 334px of a 390px
    // viewport. The subtitle used to stack under the title and land under
    // the project form, which starts at VIEW_FRAME_CONTENT_TOP.
    const ctx = createRecordingCtx();
    const frame = viewFrame(390 - GPU_LAYOUT.sidebarCompactWidth, 844);
    drawViewFrame(ctx, frame, 'Projects', '1 project in this organisation');
    const title = ctx.texts.find((text) => text.value === 'Projects')!;
    const subtitle = ctx.texts.find((text) => text.value !== 'Projects')!;
    expect(subtitle.y).toBe(frame.y + VIEW_FRAME_TITLE_Y + 5);
    expect(subtitle.y + 11).toBeLessThan(frame.y + VIEW_FRAME_CONTENT_TOP);
    // Measured from the title, never over it, and inside the frame.
    expect(subtitle.x).toBeGreaterThan(title.x + ctx.measureText('Projects', { size: 16, weight: '700' }));
    const options = subtitle.options as { singleLine?: boolean; width?: number };
    expect(options.singleLine).toBe(true);
    expect(subtitle.x + (options.width ?? 0)).toBeLessThanOrEqual(frame.innerX + frame.innerWidth);
  });

  it('ellipsises a subtitle that cannot share the line rather than wrapping it under the form', () => {
    const ctx = createRecordingCtx();
    const frame = viewFrame(390 - GPU_LAYOUT.sidebarCompactWidth, 844);
    const long = 'a very long subtitle that has no hope of fitting beside a long title on a phone';
    drawViewFrame(ctx, frame, 'Projects', long);
    const subtitle = ctx.texts.find((text) => text.value !== 'Projects')!;
    expect(subtitle.value).not.toBe(long);
    expect(subtitle.value.endsWith('…')).toBe(true);
    expect(subtitle.value.length).toBeGreaterThan(1);
    expect(ctx.texts.filter((text) => text.y >= frame.y + VIEW_FRAME_CONTENT_TOP)).toHaveLength(0);
  });
});

describe('drawProjects', () => {
  it('shares the tabs row with a fully measured repository link only when it fits', () => {
    const project = guidanceProject();
    const snapshot = makeSnapshot({ selectedProjectId: project.projectId }, { projects: [project] });
    const ctx = createRecordingCtx();
    const wide = projectSectionLayout(ctx, snapshot, 1920);
    const last = wide.tabs.at(-1)!;
    expect(wide.repository.inline).toBe(true);
    expect(wide.repository.y).toBe(last.y);
    expect(wide.repository.x).toBeGreaterThan(last.x + last.width);
    const narrow = projectSectionLayout(ctx, snapshot, 528);
    expect(narrow.repository.inline).toBe(false);
    expect(narrow.repository.y).toBeGreaterThan(narrow.tabs.at(-1)!.y);
    const long = { ...project, repositoryFullName: `owner/${'long-repository-'.repeat(60)}` };
    expect(projectSectionLayout(ctx, makeSnapshot({ selectedProjectId: project.projectId }, { projects: [long] }), 1920).repository.inline).toBe(false);
  });
  it.each([1280, 360])('offers crash recovery and explains blocked replay at width %s', width => {
    const project: VizProject = { projectId: 'p-1', name: 'App', slug: 'app', status: 'active', family: 'build',
      repositoryTarget: { installationId: '501', owner: 'acme', name: 'app', visibility: 'private' },
      repositoryStatus: 'pending', repositoryFullName: null, repositoryUrl: null, repositoryError: null,
      createdAt: '2026-08-20T00:00:00.000Z', updatedAt: '2026-08-20T00:00:00.000Z' };
    const auth = makeAuth({ principalId: 'person', activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:member' } });
    const run: VizProjectRun = { projectRunId: 'run-1', projectId: 'p-1', orgId: 'org-1', goal: 'Saved request', status: 'failed',
      requestedByPrincipalId: 'person', traceId: null, costUsd: null, durationS: null, error: null, publication: null,
      createdAt: '2026-08-20T00:00:00.000Z', endedAt: '2026-08-20T00:00:01.000Z',
      checkpoint: { state: 'recoverable', completed: 1, total: 3 } };
    for (const blocked of [false, true]) {
      const ctx = createRecordingCtx();
      const shown = blocked ? { ...run, checkpoint: { state: 'blocked' as const, completed: 1, total: 3, reason: 'external_effect' as const } } : run;
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: 'p-1' }, {
        auth, projects: [project], projectRuns: { 'p-1': [shown] },
      }), width, 1000);
      const button = ctx.buttons.find(b => b.id === 'project.checkpoint.run-1');
      const copy = ctx.texts.map(text => text.value).join(' ');
      if (blocked) {
        // Nothing to press: one sentence says so, never a dimmed button.
        expect(button).toBeUndefined();
        expect(copy).toContain(t('projects.checkpoint.blocked'));
        expect(copy).toContain(t('projects.checkpoint.reason.external_effect'));
      } else {
        expect(button).toBeDefined();
        expect(!!button!.disabled).toBe(false);
        expect(button!.width).toBeLessThan(width);
      }
    }
  });

  it.each([1280, 360])('shows a finished Compute run waiting for its results, with "Get the results", at width %s', width => {
    const project: VizProject = { projectId: 'p-1', name: 'App', slug: 'app', status: 'active', family: 'build',
      repositoryTarget: { installationId: '501', owner: 'acme', name: 'app', visibility: 'private' },
      repositoryStatus: 'pending', repositoryFullName: null, repositoryUrl: null, repositoryError: null,
      createdAt: '2026-08-20T00:00:00.000Z', updatedAt: '2026-08-20T00:00:00.000Z' };
    const run: VizProjectRun = { projectRunId: 'run-1', projectId: 'p-1', orgId: 'org-1', goal: 'Saved request', status: 'running',
      requestedByPrincipalId: 'person', traceId: 'run-1', costUsd: 0.4, durationS: null, error: null, publication: null,
      createdAt: '2026-08-20T00:00:00.000Z', endedAt: null, resultsWaiting: { since: '2026-08-20T00:30:00.000Z' } };
    for (const principalId of ['person', 'colleague']) {
      const ctx = createRecordingCtx();
      const auth = makeAuth({ principalId, activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:member' } });
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: 'p-1' }, {
        auth, projects: [project], projectRuns: { 'p-1': [run] },
      }), width, 1400);
      const copy = ctx.texts.map(text => text.value).join(' ');
      const requester = principalId === 'person';
      expect(copy).toContain(t('projects.resultsWaiting.status'));
      expect(copy).not.toContain(t('runs.status.live'));
      // Wrapped over measured lines: every word of the sentence is drawn.
      expect(copy.replace(/\s+/g, ' ')).toContain(t(requester ? 'projects.resultsWaiting.message' : 'projects.resultsWaiting.messageOther'));
      const button = ctx.buttons.find(b => b.id === 'project.computeResults.run-1')!;
      expect(button).toBeDefined();
      expect(button.label).toBe(t('projects.resultsWaiting.get'));
      expect(!!button.disabled).toBe(!requester);
      expect(button.width).toBeLessThan(width);
      if (!requester) expect(copy).toContain(t('projects.resultsWaiting.requesterOnly'));
    }
    // A running run without the server's fact is simply live: nothing is inferred.
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: 'p-1' }, {
      auth: makeAuth({ principalId: 'person', activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:member' } }),
      projects: [project], projectRuns: { 'p-1': [{ ...run, resultsWaiting: null }] },
    }), width, 1400);
    expect(ctx.buttons.some(b => b.id.startsWith('project.computeResults.'))).toBe(false);
  });

  // Review 2026-10-25: the results-waiting notification opened the Runs but
  // left the run it named somewhere in the list.
  it('highlights the run a notification named and asks the renderer to bring it into view, once per request', () => {
    const project: VizProject = { projectId: 'p-1', name: 'App', slug: 'app', status: 'active', family: 'build',
      repositoryTarget: { installationId: '501', owner: 'acme', name: 'app', visibility: 'private' },
      repositoryStatus: 'pending', repositoryFullName: null, repositoryUrl: null, repositoryError: null,
      createdAt: '2026-08-20T00:00:00.000Z', updatedAt: '2026-08-20T00:00:00.000Z' };
    const runs: VizProjectRun[] = Array.from({ length: 8 }, (_, index) => ({ projectRunId: `run-${index}`, projectId: 'p-1', orgId: 'org-1',
      goal: `Change ${index}`, status: 'delivered', requestedByPrincipalId: 'person', traceId: `run-${index}`, costUsd: 0.4, durationS: 60,
      error: null, publication: null, createdAt: '2026-08-20T00:00:00.000Z', endedAt: '2026-08-20T00:01:00.000Z' }));
    const draw = (focusedProjectRunId: string | null) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: 'p-1', projectSection: 'runs', focusedProjectRunId, projectRunFocusRequest: 4 }, {
        auth: makeAuth(), projects: [project], projectRuns: { 'p-1': runs },
      }), 1280, 720);
      return ctx;
    };
    const focused = draw('run-6');
    const card = focused.buttons.find(button => button.id === 'project.run.run-6')!;
    expect(card.active).toBe(true);
    expect(focused.buttons.filter(button => button.id.startsWith('project.run.') && button.active).map(button => button.id)).toEqual(['project.run.run-6']);
    expect(focused.scrollReveal).toMatchObject({ view: 'projects', request: 4 });
    // Content-space: the card's own top and bottom inside the scroll pane, below the earlier cards.
    expect(focused.scrollReveal!.bottom - focused.scrollReveal!.top).toBe(card.height);
    expect(focused.scrollReveal!.top).toBeGreaterThan(focused.buttons.find(button => button.id === 'project.run.run-5')!.y - 1);
    const plain = draw(null);
    expect(plain.scrollReveal).toBeNull();
    expect(plain.buttons.some(button => button.id.startsWith('project.run.') && button.active)).toBe(false);
  });

  it.each([1280, 360])('offers bounded GitHub recovery controls at width %s and disables repeat checks', width => {
    const project: VizProject = { projectId: 'p-1', name: 'App', slug: 'app', status: 'active', family: 'build',
      repositoryTarget: { installationId: '501', owner: 'acme', name: 'app', visibility: 'public' },
      repositoryStatus: 'pending', repositoryFullName: null, repositoryUrl: null, repositoryError: null,
      createdAt: '2026-08-20T00:00:00.000Z', updatedAt: '2026-08-20T00:00:00.000Z' };
    const auth = makeAuth({ principalId: 'person', activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:member' } });
    const run: VizProjectRun = { projectRunId: 'run-1', projectId: 'p-1', goal: 'Saved request', status: 'failed',
      requestedByPrincipalId: 'person', traceId: null, costUsd: null, durationS: null, error: 'technical error', publication: null,
      createdAt: '2026-08-20T00:00:00.000Z', endedAt: '2026-08-20T00:00:01.000Z',
      githubAccess: { phase: 'run', fullName: 'acme/app', repositoryId: '123', settingsUrl: 'https://github.com/settings/installations/501' } };
    const ctx = createRecordingCtx();
    const snapshot = makeSnapshot({ view: 'projects', selectedProjectId: 'p-1' }, {
      auth, projects: [project], projectRuns: { 'p-1': [run] }, githubRecovery: { runId: 'run-1', busy: true },
    });
    drawProjects(ctx, snapshot, width, 1000);
    const authorize = ctx.buttons.find(button => button.id === 'project.githubAuthorize.run-1')!;
    const resume = ctx.buttons.find(button => button.id === 'project.githubContinue.run-1')!;
    expect(authorize).toBeDefined();
    expect(resume.disabled).toBe(true);
    expect(resume.y).toBeGreaterThanOrEqual(authorize.y + authorize.height);
    expect(resume.width).toBeLessThan(width);
    expect(ctx.texts.some(text => text.value === t('projects.githubAccess.title'))).toBe(true);
    expect(ctx.texts.some(text => text.value === 'technical error')).toBe(false);
    // The whole instruction where the card holds it; the repository and the reminder otherwise.
    const instructions = t('projects.githubAccess.instructions', { repository: 'acme/app' });
    const values = ctx.texts.map(text => text.value);
    if (width === 1280) {
      expect(values).toContain(instructions);
      expect(values).not.toContain(t('projects.githubAccess.selection'));
    } else {
      expect(values).not.toContain(instructions);
      expect(values).toContain('acme/app');
      expect(values).toContain(t('projects.githubAccess.selection'));
    }
    expect(ctx.tooltips.some(tip => tip.text === instructions)).toBe(true);
    const unsafe = createRecordingCtx();
    drawProjects(unsafe, makeSnapshot({ view: 'projects', selectedProjectId: 'p-1' }, {
      auth, projects: [project], projectRuns: { 'p-1': [{ ...run, githubAccess: { ...run.githubAccess!, settingsUrl: 'https://foreign.example/install' } }] },
    }), width, 1000);
    expect(unsafe.buttons.some(button => button.id.startsWith('project.githubAuthorize.'))).toBe(false);
  });

  it('tells the people who decide it where each project stands on the public showcase', () => {
    const base = {
      projectId: 'p-1', name: 'Weather Lab', slug: 'weather-lab', status: 'active' as const, family: 'build',
      repositoryTarget: { installationId: '501', owner: 'atoma-org', name: 'weather-lab', visibility: 'private' as const },
      repositoryStatus: 'pending' as const, repositoryFullName: null, repositoryUrl: null, repositoryError: null,
      runCount: 3, costUsd: 1.23, createdAt: '2026-08-20T00:00:00.000Z', updatedAt: '2026-08-20T00:00:00.000Z',
    };
    const metadataFor = (project: VizProject, viewer: Partial<AuthUiSnapshot['viewer']>) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects' }, { auth: makeAuth(viewer), projects: [project] }), 1280, 720);
      return ctx.texts.map((text) => String(text.value)).find((value) => value.includes('3 runs'));
    };
    // First on the line, so a narrow card truncates the dates rather than this.
    expect(metadataFor({ ...base, showcase: 'listed', showcaseShown: true }, {})).toMatch(/^On the showcase · 3 runs/);
    expect(metadataFor({ ...base, showcase: 'listed', showcaseShown: false }, { role: 'org:admin' }))
      .toMatch(/^Eligible for the showcase · /);
    expect(metadataFor({ ...base, showcase: 'hidden', showcaseShown: false }, { role: 'org:member', platformAdmin: true }))
      .toMatch(/^Hidden from the showcase · /);
    // A member cannot change it; an older server, or a project of an
    // organisation no platform admin founded and still owns, carries no
    // showcase field at all.
    expect(metadataFor({ ...base, showcase: 'listed', showcaseShown: true }, { role: 'org:member' })).toMatch(/^3 runs/);
    for (const viewer of [{}, { role: 'org:admin' as const }, { role: 'org:member' as const, platformAdmin: true }]) {
      expect(metadataFor(base, viewer)).toMatch(/^3 runs/);
    }
  });

  it('shows nobody a showcase state on a client organisation\'s project, from the row the server sends', () => {
    // The real service through JSON, as `/api/projects` delivers it: the badge
    // stays silent on what the server omits (owner decision 2026-10-09).
    const db = new Database(':memory:');
    try {
      db.pragma('foreign_keys = ON');
      db.exec(AUTH_TABLES_DDL);
      const now = new Date().toISOString();
      const [admin, client, ownOrg, clientOrg] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      for (const orgId of [ownOrg, clientOrg]) {
        db.prepare('INSERT INTO auth_organisations (org_id, name, created_at) VALUES (?, ?, ?)').run(orgId, 'Org', now);
      }
      for (const principalId of [admin, client]) {
        db.prepare("INSERT INTO auth_principals (principal_id, kind, display_name, created_at) VALUES (?, 'human', 'P', ?)")
          .run(principalId, now);
      }
      const membership = db.prepare('INSERT INTO auth_memberships (org_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)');
      membership.run(ownOrg, admin, 'org:owner', now);
      membership.run(clientOrg, client, 'org:owner', now);
      // The platform admin was invited into the client's organisation after
      // the client founded it: an owner there too, never its founder.
      membership.run(clientOrg, admin, 'org:owner', new Date(Date.parse(now) + 1_000).toISOString());
      db.prepare("INSERT INTO auth_platform_admins (principal_id, granted_at, granted_by) VALUES (?, ?, 'test')").run(admin, now);
      const store = new ProjectStore(db);
      const create = (orgId: string, principalId: string, slug: string, showcase: 'listed' | 'hidden' = 'listed') =>
        store.createProject({ orgId, principalId, project: { name: slug, slug, showcase,
          repositoryTarget: { installationId: '501', owner: 'atoma-org', name: slug, visibility: 'private' } } }).projectId;
      const own = create(ownOrg, admin, 'own-work');
      const theirs = create(clientOrg, client, 'client-work');
      // Created hidden: still no badge, not even "Hidden".
      const theirsHidden = create(clientOrg, client, 'client-hidden', 'hidden');
      const service = new ProjectService({ store, github: null, coordinator: {} as never, auditRead: () => true });
      const platformAdmin: Viewer = { principalId: admin, displayName: 'Admin', kind: 'human', orgId: ownOrg, orgName: 'Org',
        role: 'org:owner', platformAdmin: true, displayNameSource: 'provider' };
      const rows = JSON.parse(JSON.stringify(service.listProjects(platformAdmin))) as VizProject[];
      const metadataOf = (projectId: string, viewer: Partial<AuthUiSnapshot['viewer']>) => {
        const project = rows.find((row) => row.projectId === projectId)!;
        const ctx = createRecordingCtx();
        drawProjects(ctx, makeSnapshot({ view: 'projects' }, { auth: makeAuth(viewer), projects: [project] }), 1280, 720);
        return ctx.texts.map((text) => String(text.value)).find((value) => value.includes('0 runs'));
      };
      for (const projectId of [theirs, theirsHidden]) {
        const row = rows.find((candidate) => candidate.projectId === projectId);
        expect(row).toBeDefined();
        expect(row).not.toHaveProperty('showcase');
        expect(row).not.toHaveProperty('showcaseShown');
        for (const viewer of [{}, { role: 'org:admin' as const }, { role: 'org:member' as const, platformAdmin: true }]) {
          expect(metadataOf(projectId, viewer)).toMatch(/^0 runs/);
        }
      }
      // The same list still tells the deciders where the admin's own project stands.
      expect(metadataOf(own, {})).toMatch(/^Eligible for the showcase · 0 runs/);
    } finally {
      db.close();
    }
  });

  it('tells an ungated viewer the gate is off instead of coaching a 404 connect flow', () => {
    const ctx = createRecordingCtx();
    // Default snapshot: `auth` is null, which in-app means the server runs
    // ungated — project routes do not exist there.
    drawProjects(ctx, makeSnapshot({ view: 'projects' }), 1280, 720);
    expect(ctx.texts.some((text) => text.value.includes('ATOMA_VIZ_AUTH=1'))).toBe(true);
    expect(ctx.texts.some((text) => text.value.includes('connect a GitHub App'))).toBe(false);
  });

  it('reserves the MCP guide band only for an authenticated session', () => {
    const ungated = createRecordingCtx();
    drawProjects(ungated, makeSnapshot({ view: 'projects' }), 1280, 720);
    const frame = viewFrame(1280, 720);
    const hint = ungated.texts.find((text) => text.value.includes('ATOMA_VIZ_AUTH=1'));
    expect(hint?.y).toBe(frame.contentTop);

    const gated = createRecordingCtx();
    drawProjects(
      gated,
      makeSnapshot({ view: 'projects' }, { auth: makeAuth({ displayName: 'Alice' }) }),
      1280,
      720
    );
    const gatedHint = gated.texts.find(
      (text) => text.value === t('projects.emptyNoInstallation')
    );
    // A member of an organisation gets the guide hosting the assistant
    // conversation, which makes the card taller.
    expect(gatedHint?.y).toBe(PROJECTS_MCP_GUIDE_TOP + projectsGuideLayoutHeight(makeSnapshot({ view: 'projects' }, { auth: makeAuth() }), 1280, 720) + 16);
    expect(gatedHint?.y).toBeGreaterThan(frame.contentTop);
  });

  it('keeps GPU empty-state copy below the DOM MCP guide', () => {
    const ctx = createRecordingCtx();
    const auth = makeAuth({
      displayName: 'Alice',
      activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:owner' },
    });
    drawProjects(ctx, makeSnapshot({ view: 'projects' }, { auth }), 1280, 720);
    const title = ctx.texts.find((text) => text.value === 'Projects');
    const empty = ctx.texts.find(
      (text) => text.value === t('projects.emptyNoInstallation')
    );
    expect(title?.y).toBeLessThan(PROJECTS_MCP_GUIDE_TOP);
    expect(PROJECTS_MCP_GUIDE_TOP - (title?.y ?? 0)).toBeGreaterThanOrEqual(24);
    expect(empty?.y).toBe(PROJECTS_MCP_GUIDE_TOP + projectsGuideLayoutHeight(makeSnapshot({ view: 'projects' }, { auth }), 1280, 720) + 16);
    expect(empty?.y).toBeGreaterThanOrEqual(
      PROJECTS_MCP_GUIDE_TOP + PROJECTS_MCP_GUIDE_HEIGHT
    );
    expect(readFileSync('src/viz/client-gl/styles.css', 'utf8')).toMatch(
      new RegExp(`\\.gpu-project-mcp\\s*\\{[\\s\\S]*?top:\\s*${PROJECTS_MCP_GUIDE_TOP}px`)
    );
  });

  it('gives the DOM guide and the GL project list one shared column', () => {
    const wide = viewFrame(1072, 800);
    expect(projectsColumn(1072)).toEqual({ x: wide.innerX, width: wide.innerWidth });
    expect(wide.width).toBe(1072 - PROJECTS_COLUMN_INSET);
    const narrow = viewFrame(600, 800);
    expect(narrow.width).toBe(600 - PROJECTS_COLUMN_INSET);
    expect(projectsColumn(600)).toEqual({ x: narrow.innerX, width: narrow.innerWidth });

    const css = readFileSync('src/viz/client-gl/styles.css', 'utf8');
    const guide = css.slice(
      css.indexOf('.gpu-project-mcp {'),
      css.indexOf('/* The GPU view draws the card')
    );
    expect(guide).toContain(
      '--gpu-frame: calc(var(--gpu-content) - var(--ui-frame-gap) * 2)'
    );
    expect(guide).toContain(
      'left: calc(var(--gpu-sidebar) + (var(--gpu-content) - var(--gpu-frame)) / 2 + var(--ui-frame-pad))'
    );
    expect(guide).toContain('width: calc(var(--gpu-frame) - var(--ui-frame-pad) * 2)');
    expect(UI_CSS_VARS['--ui-frame-pad']).toBe(`${VIEW_FRAME_PAD}px`);
    expect(UI_CSS_VARS['--ui-frame-content-top']).toBe(`${PROJECTS_MCP_GUIDE_TOP}px`);
    expect(guide).toContain('top: var(--ui-frame-content-top)');
    expect(guide).toContain(`height: ${PROJECTS_MCP_GUIDE_HEIGHT}px`);
    expect(projectsGpuContentTop(PROJECTS_NARROW_CONTENT_WIDTH - 1)).toBe(
      PROJECTS_MCP_GUIDE_TOP + PROJECTS_MCP_GUIDE_NARROW_HEIGHT + 16
    );
    expect(projectsGpuContentTop(1072, true, true)).toBe(PROJECTS_SELECTED_MCP_GUIDE_TOP + 48 + 16);
    expect(projectsGpuContentTop(320, false, true)).toBe(PROJECTS_MCP_GUIDE_TOP + 48 + 16);
    expect(projectsGpuContentTop(1072, true)).toBe(
      PROJECTS_SELECTED_MCP_GUIDE_TOP + PROJECTS_MCP_GUIDE_HEIGHT + 16
    );
    expect(projectsGpuContentTop(PROJECTS_NARROW_CONTENT_WIDTH - 1, true)).toBe(
      PROJECTS_SELECTED_MCP_GUIDE_TOP + PROJECTS_MCP_GUIDE_NARROW_HEIGHT + 16
    );
    expect(css).toContain('top: var(--gpu-project-guide-top, 148px)');
    // The assistant reserves a compact band, with room for wrapped controls
    // on narrow columns; collapsed still wins.
    expect(css).toContain(`.gpu-project-mcp.gpu-project-mcp--assistant { height: var(--gpu-project-guide-height, ${PROJECTS_MCP_GUIDE_ASSISTANT_HEIGHT}px); }`);
    expect(css).toContain(`.gpu-project-mcp.gpu-project-mcp--assistant { height: var(--gpu-project-guide-height, ${PROJECTS_MCP_GUIDE_ASSISTANT_NARROW_HEIGHT}px); }`);
    expect(css).toContain(`@media (max-width: ${PROJECTS_NARROW_CONTENT_WIDTH + GPU_LAYOUT.sidebarWidth + PROJECTS_COLUMN_INSET + VIEW_FRAME_PAD * 2 - 1}px)`);
    expect(projectsGuideHeight(320, false, true)).toBe(PROJECTS_MCP_GUIDE_ASSISTANT_NARROW_HEIGHT);
    expect(css).toContain(`.gpu-project-mcp.gpu-project-mcp--assistant-compact { height: var(--gpu-project-guide-height, ${PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_HEIGHT}px); }`);
    expect(css).toContain(`.gpu-project-mcp.gpu-project-mcp--assistant-compact { height: var(--gpu-project-guide-height, ${PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_NARROW_HEIGHT}px); }`);
    expect(projectsGuideHeight(1072, false, true, true)).toBe(PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_HEIGHT);
    expect(projectsGuideHeight(320, false, true, true)).toBe(PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_NARROW_HEIGHT);
    expect(projectsGpuContentTop(1072, true, false, true, true)).toBe(PROJECTS_SELECTED_MCP_GUIDE_TOP + PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_HEIGHT + 16);
    expect(projectsGuideHeight(320, true, true, true)).toBe(48);
    expect(projectsGpuContentTop(1072, true, false, true)).toBe(PROJECTS_SELECTED_MCP_GUIDE_TOP + PROJECTS_MCP_GUIDE_ASSISTANT_HEIGHT + 16);
    expect(projectsGpuContentTop(1072, false, true, true)).toBe(PROJECTS_MCP_GUIDE_TOP + 48 + 16);
    const narrowWindowMax = PROJECTS_NARROW_CONTENT_WIDTH + GPU_LAYOUT.sidebarWidth - 1;
    expect(css).toContain(`@media (max-width: ${narrowWindowMax}px)`);
    expect(css).toContain(`height: ${PROJECTS_MCP_GUIDE_NARROW_HEIGHT}px`);
  });

  it('draws the guide frame through the same GPU panel path as the list', () => {
    const ctx = createRecordingCtx();
    const auth = makeAuth();
    const viewportWidth = 1280;
    drawProjects(ctx, makeSnapshot({ view: 'projects' }, { auth }), viewportWidth, 720);
    const frame = viewFrame(viewportWidth, 720);
    // ONE card: the guide hosts the assistant for this member, and its frame
    // is drawn through the same panel path at the hosting height.
    expect(ctx.panels).toContainEqual({
      parent: ctx.root,
      x: frame.innerX,
      y: PROJECTS_MCP_GUIDE_TOP,
      width: frame.innerWidth,
      height: projectsGuideLayoutHeight(makeSnapshot({ view: 'projects' }, { auth }), viewportWidth, 720),
    });
    const css = readFileSync('src/viz/client-gl/styles.css', 'utf8');
    const domSkin = css.slice(
      css.indexOf('.gpu-project-mcp.gpu-panel-skin'),
      css.indexOf('/* Scene Tuning')
    );
    expect(domSkin).toContain('background: transparent');
    expect(domSkin).toContain('border-color: transparent');
    expect(domSkin).toContain('box-shadow: none');
  });

  it('moves the GPU project list up with the empty conversation card', () => {
    const ctx = createRecordingCtx();
    const width = 1072;
    const frame = viewFrame(width, 720);
    const measuredHeight = 218;
    drawProjects(ctx, makeSnapshot({ view: 'projects', projectAssistantCompact: true,
      projectAssistantCompactHeight: measuredHeight }, { auth: makeAuth() }), width, 720);
    expect(ctx.panels).toContainEqual({ parent: ctx.root, x: frame.innerX, y: PROJECTS_MCP_GUIDE_TOP,
      width: frame.innerWidth, height: measuredHeight });
    const empty = ctx.texts.find(text => text.value === t('projects.emptyNoInstallation'));
    expect(empty?.y).toBe(PROJECTS_MCP_GUIDE_TOP + measuredHeight + 16);
  });

  it('gives the conversation its own full-height panel without a run list below it', () => {
    const project = guidanceProject();
    const snapshot = makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'conversation' },
      { auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [] } });
    const width = 1102;
    const height = 888;
    const guideHeight = projectsGuideLayoutHeight(snapshot, width, height);
    expect(guideHeight).toBeGreaterThan(PROJECTS_MCP_GUIDE_ASSISTANT_HEIGHT + 200);
    expect(PROJECTS_SELECTED_MCP_GUIDE_TOP + guideHeight + VIEW_FRAME_PAD).toBe(viewFrame(width, height).bottom);
    const ctx = createRecordingCtx();
    drawProjects(ctx, snapshot, width, height);
    expect(ctx.scrollMax.projects).toBe(0);
    expect(projectsGuideLayoutHeight(snapshot, width, height + 100)).toBe(guideHeight + 100);
    const compact = { ...snapshot, state: { ...snapshot.state, projectAssistantCompact: true } };
    expect(projectsGuideLayoutHeight(compact, width, height)).toBe(PROJECTS_MCP_GUIDE_ASSISTANT_COMPACT_HEIGHT);
    const collapsed = { ...snapshot, state: { ...snapshot.state, projectMcpCollapsed: true } };
    expect(projectsGuideLayoutHeight(collapsed, width, height)).toBe(guideHeight);
  });

  it.each([390, 528, 768])('bounds an empty selected conversation and its GPU frame at width %s', width => {
    const project = guidanceProject();
    const height = 720;
    const frame = viewFrame(width, height);
    const snapshot = makeSnapshot({ view: 'projects', selectedProjectId: project.projectId,
      projectSection: 'conversation', projectAssistantCompact: true, projectAssistantCompactHeight: 1000 },
      { auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [] } });
    const ctx = createRecordingCtx();
    const guideTop = projectSectionLayout(ctx, snapshot, width).contentTop;
    const guideHeight = projectsGuideLayoutHeight(snapshot, width, height, guideTop);
    expect(guideHeight).toBeLessThan(1000);
    expect(guideTop + guideHeight + VIEW_FRAME_PAD).toBe(frame.bottom);
    drawProjects(ctx, snapshot, width, height);
    expect(ctx.panels).toContainEqual({ parent: ctx.root, x: frame.innerX, y: guideTop,
      width: frame.innerWidth, height: guideHeight });
    const short = { ...snapshot, state: { ...snapshot.state, projectAssistantCompactHeight: 120 } };
    expect(projectsGuideLayoutHeight(short, width, height, guideTop)).toBe(120);
  });

  it.each([390, 528, 1280])('numbers every run and identifies the serving version, not the latest candidate, at width %s', width => {
    const project = { ...guidanceProject(), hostedUrl: 'https://weather.app.atoma.run/' };
    const rows: VizProjectRun[] = Array.from({ length: 183 }, (_, index) => ({
      projectRunId: index === 0 ? HOSTED_RUN_B : index === 1 ? HOSTED_RUN_A : `run-${index}`,
      projectId: project.projectId, goal: 'Build the application', status: 'delivered',
      traceId: `trace-${index}`, costUsd: 0.1, durationS: 10, error: null, publication: null,
      createdAt: '2026-10-26T10:00:00.000Z', endedAt: '2026-10-26T10:00:10.000Z',
    }));
    const draw = (state: 'ready' | 'failed', projectId = project.projectId) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'runs' }, {
        auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: rows },
        deploymentSettings: { projectId, hosting: { ...hostedSummary(project.projectId), state },
          saved: 'atoma', destination: 'atoma', canEdit: true, busy: false, status: 'idle' },
      }), width, 1000);
      return ctx;
    };
    const ctx = draw('ready');
    const badges = ctx.texts.filter(text => /^\d+$/.test(text.value) && text.node.anchor.x === 0.5 && text.node.anchor.y === 0.5);
    expect(badges.map(text => text.value)).toEqual(rows.map((_, index) => String(183 - index)));
    for (const badge of badges) {
      expect(badge.node.anchor.x).toBe(0.5);
      expect(badge.node.anchor.y).toBe(0.5);
      const card = ctx.buttons.find(button => button.id === `project.run.trace-${183 - Number(badge.value)}`)!;
      const badgeRight = card.parent.toLocal(badge.parent.toGlobal({ x: badge.x + badge.node.width / 2, y: badge.y })).x;
      expect(badgeRight).toBeLessThan(card.x);
      expect(badge.options).toMatchObject({ backgroundColor: GPU_COLORS.success });
      const fill = badge.parent.children.find(child => child instanceof Graphics && child.label !== 'hosted-run-halo') as Graphics;
      expect(fill.context.instructions.some(instruction => instruction.action === 'fill')).toBe(true);
    }
    const deployed = ctx.texts.find(text => text.value === t('projects.hostedRun', { number: 182 }))!;
    expect(deployed).toBeDefined();
    const host = ctx.links.find(link => link.id === `project.hosted.${project.projectId}`)!;
    const runLink = ctx.links.find(link => link.id === `project.hostedRun.${project.projectId}`)!;
    expect(runLink.x).toBeGreaterThanOrEqual(host.x + host.width + 8 - 0.001);
    expect(runLink.height).toBeGreaterThanOrEqual(40);
    expect(deployed.x).toBe(0);
    const hostedBadge = badges.find(badge => badge.value === '182')!.parent;
    expect(hostedBadge.label).toBe('hosted-run-badge');
    expect(badges.filter(badge => badge.parent.label === 'hosted-run-badge')).toHaveLength(1);
    const halo = hostedBadge.getChildByLabel('hosted-run-halo')!;
    setReducedMotionOverrideForTests(false);
    ctx.tickers.forEach(tick => tick({ deltaMS: 1100 } as Ticker));
    expect(hostedBadge.scale.x).toBeGreaterThan(1);
    expect(halo.alpha).toBeGreaterThan(0.18);
    setReducedMotionOverrideForTests(true);
    ctx.tickers.forEach(tick => tick({ deltaMS: 1100 } as Ticker));
    expect(hostedBadge.scale.x).toBe(1);
    expect(halo.alpha).toBe(0.18);
    expect(draw('failed').texts.some(text => text.value === deployed.value)).toBe(false);
    expect(draw('ready', 'another-project').texts.some(text => text.value === deployed.value)).toBe(false);
  });

  it('stacks a narrow project row: full-width name and metadata, repository on its own line', () => {
    const project = { ...guidanceProject(), hostedUrl: 'https://weather.app.atoma.run/' };
    const draw = (width: number) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects' }, { auth: makeAuth(), projects: [project] }), width, 800);
      const row = ctx.buttons.find(button => button.id === `project.select.${project.projectId}`)!;
      const repo = ctx.links.find(link => link.id === `project.repository.${project.projectId}`)!;
      const metadata = ctx.texts.find(text => String(text.value).includes('Created'))!;
      return { ctx, row, repo, metadata };
    };
    const wide = draw(1280);
    const narrow = draw(528 - GPU_LAYOUT.sidebarCompactWidth);
    // The name is the row's identifier, not one more muted fact.
    expect(wide.row.labelStyle).toEqual({ size: 14, color: GPU_COLORS.text });
    expect(narrow.row.label).toBe(project.name);
    expect(narrow.row.height).toBeGreaterThan(wide.row.height);
    expect((narrow.metadata.options as { width: number }).width).toBe(narrow.row.width - 20);
    // The repository line sits below the metadata, inside the row, from its left inset.
    expect(narrow.repo.y).toBeGreaterThanOrEqual(narrow.metadata.y + 12);
    expect(narrow.repo.y + narrow.repo.height).toBeLessThanOrEqual(narrow.row.y + narrow.row.height);
    expect(wide.repo.y + wide.repo.height).toBeLessThanOrEqual(wide.row.y + wide.row.height);
    // Lock, mesh and hosted link still share one centre on that line.
    const centerY = narrow.repo.y + narrow.repo.height / 2;
    const lock = narrow.ctx.privateRepositoryIcons[0]!;
    const hosted = narrow.ctx.links.find(link => link.id === `project.hosted.${project.projectId}`)!;
    expect(lock.y + lock.size / 2).toBe(centerY);
    expect(hosted.y + hosted.height / 2).toBe(centerY);
    expect(lock.x).toBe(narrow.row.x + 10);
    // The title line keeps a whole sentence instead of a word cut by an ellipsis.
    expect(wide.ctx.texts.some(text => String(text.value).includes('Most recently active first'))).toBe(true);
    const subtitle = narrow.ctx.texts.find(text => String(text.value).startsWith('1 project'))!;
    expect(String(subtitle.value)).not.toContain('…');
    expect([t('projects.summary', { count: 1 }), t('projects.summaryShort', { count: 1 })]).toContain(subtitle.value);
  });

  it.each([false, true])('centres project repository metadata with hosted links (selected=%s)', selected => {
    const project = { ...guidanceProject(), hostedUrl: 'https://weather.app.atoma.run/' };
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: selected ? project.projectId : null },
      { auth: makeAuth(), projects: [project] }), 1280, 720);
    const repo = ctx.links.find(link => link.id === `project.repository.${project.projectId}`)!;
    const hosted = ctx.links.find(link => link.id === `project.hosted.${project.projectId}`)!;
    const centerY = repo.parent.toGlobal({ x: repo.x, y: repo.y + repo.height / 2 }).y;
    const lock = ctx.privateRepositoryIcons[0]!;
    expect(lock.parent.toGlobal({ x: lock.x, y: lock.y + lock.size / 2 }).y).toBe(centerY);
    expect(hosted.parent.toGlobal({ x: hosted.x, y: hosted.y + hosted.height / 2 }).y).toBe(centerY);
    const labels = ctx.texts.filter(text => text.value === project.repositoryFullName ||
      text.value === '● weather.app.atoma.run');
    expect(labels).toHaveLength(2);
    expect(ctx.texts.some(text => text.value === '·')).toBe(false);
    for (const label of labels) {
      expect(label.node.anchor.y).toBe(0.5);
      expect(label.parent.toGlobal({ x: label.x, y: label.y }).y).toBe(centerY);
    }
    expect(ctx.texts.some(text => text.value === 'repo ready')).toBe(false);
  });

  it('shows the private lock only for private repositories', () => {
    const projectId = '3c584a3c-933d-4488-ac44-4cdcc8e66f31';
    const project = {
      projectId,
      name: 'Weather Lab',
      slug: 'weather-lab',
      status: 'active' as const,
      family: 'build',
      repositoryTarget: {
        installationId: '501',
        owner: 'atoma-org',
        name: 'weather-lab',
        visibility: 'private' as const,
      },
      repositoryStatus: 'pending' as const,
      repositoryFullName: null,
      repositoryUrl: null,
      repositoryError: null,
      runCount: 3,
      costUsd: 1.23,
      lastRunAt: '2026-08-26T12:00:00.000Z',
      createdAt: '2026-08-20T00:00:00.000Z',
      updatedAt: '2026-08-20T00:00:00.000Z',
    };

    const privateCtx = createRecordingCtx();
    drawProjects(
      privateCtx,
      makeSnapshot({ view: 'projects' }, { auth: makeAuth(), projects: [project] }),
      1280,
      720
    );
    expect(privateCtx.texts.some((text) => text.value === 'repo pending')).toBe(true);
    expect(privateCtx.texts.some((text) => text.value === '·')).toBe(true);
    expect(privateCtx.texts.some((text) => text.value === 'atoma-org/weather-lab')).toBe(true);
    expect(privateCtx.texts.some((text) => String(text.value).includes('Created'))).toBe(true);
    expect(privateCtx.texts.some((text) => String(text.value).includes('3 runs'))).toBe(true);
    expect(privateCtx.texts.some((text) => String(text.value).startsWith('3 runs · $1.23'))).toBe(true);
    expect(privateCtx.texts.some((text) => String(text.value).includes('Last run'))).toBe(true);
    expect(privateCtx.texts.some((text) => String(text.value).includes('Most recently active first'))).toBe(true);
    expect(privateCtx.tooltips.some((tooltip) => tooltip.text.includes('August 26, 2026'))).toBe(true);
    expect(privateCtx.privateRepositoryIcons).toHaveLength(1);

    const publicCtx = createRecordingCtx();
    drawProjects(
      publicCtx,
      makeSnapshot(
        { view: 'projects' },
        {
          auth: makeAuth(),
          projects: [
            { ...project, repositoryTarget: { ...project.repositoryTarget, visibility: 'public' } },
          ],
        }
      ),
      1280,
      720
    );
    expect(publicCtx.texts.some((text) => text.value === 'repo pending')).toBe(true);
    expect(publicCtx.texts.some((text) => text.value === 'atoma-org/weather-lab')).toBe(true);
    expect(publicCtx.privateRepositoryIcons).toHaveLength(0);

    // Visible BEFORE the repository exists, which is when it still matters:
    // the repository is created at publication, not at project creation.
    expect(publicCtx.texts.some((text) => String(text.value).includes('github.com'))).toBe(false);
  });

  it('says a project whose only running runs wait for results on a computer is not "in progress"', () => {
    for (const runningRunsAwaitResults of [true, false]) {
      const project: VizProject = { ...guidanceProject(), runCount: 1, lastRunAt: new Date().toISOString(), hasRunningRun: true, runningRunsAwaitResults };
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects' }, { auth: makeAuth(), projects: [project], projectRuns: {}, runs: [] }), 1280, 720);
      const metadata = String(ctx.texts.find(text => String(text.value).includes('Created'))!.value);
      expect(metadata.includes(t('projects.resultsWaiting.projectStatus'))).toBe(runningRunsAwaitResults);
      expect(metadata.includes(t('projects.runInProgress'))).toBe(!runningRunsAwaitResults);
    }
  });

  it.each([true, false, undefined])('labels project activity from its summary without loading run history (running: %s)', (hasRunningRun) => {
    const project: VizProject = {
      ...guidanceProject(),
      runCount: 1,
      lastRunAt: new Date().toISOString(),
      ...(hasRunningRun === undefined ? {} : { hasRunningRun }),
    };
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects' }, {
      auth: makeAuth(), projects: [project], projectRuns: {}, runs: [],
    }), 1280, 720);
    const metadata = ctx.texts.find(text => String(text.value).includes('Created'));
    expect(metadata).toBeDefined();
    expect(String(metadata!.value).includes(t('projects.runInProgress'))).toBe(hasRunningRun === true);
    expect(String(metadata!.value).includes('Last run')).toBe(hasRunningRun !== true);
    // The repository link's own bubble (its full URL) is not the last-run stamp.
    expect(ctx.tooltips.some(tip => tip.text !== project.repositoryUrl)).toBe(hasRunningRun !== true);
  });

  it('renders a project row and expands its runs when selected', () => {
    const ctx = createRecordingCtx();
    const projectId = '3c584a3c-933d-4488-ac44-4cdcc8e66f31';
    const snapshot = makeSnapshot(
        { view: 'projects', selectedProjectId: projectId },
        {
          // Projects only exist behind the gate, and the run form only renders
          // for a session — so this state carries one.
          auth: makeAuth({
            displayName: 'Alice',
            activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:owner' },
          }),
          projects: [
            {
              projectId,
              name: 'Weather Lab',
              slug: 'weather-lab',
              status: 'active',
              family: 'build',
              repositoryTarget: {
                installationId: '501',
                owner: 'atoma-org',
                name: 'weather-lab',
                visibility: 'private',
              },
              repositoryStatus: 'ready',
              repositoryFullName: 'atoma-org/weather-lab',
              repositoryUrl: 'https://github.com/atoma-org/weather-lab',
              repositoryError: null,
              createdAt: '2026-08-20T00:00:00.000Z',
              updatedAt: '2026-08-20T00:00:00.000Z',
            },
          ],
          projectRuns: {
            [projectId]: [
              {
                projectRunId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
                projectId,
                goal: 'Build a weather dashboard.',
                status: 'delivered',
                traceId: 'trace-1',
                costUsd: 0.12,
                durationS: 12,
                error: null,
                createdAt: '2026-08-20T00:01:00.000Z',
                endedAt: '2026-08-20T00:02:00.000Z',
                publication: {
                  status: 'published',
                  repositoryUrl: 'https://github.com/atoma-org/weather-lab',
                  commitSha: 'a'.repeat(40),
                },
              },
              {
                projectRunId: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',
                projectId,
                goal: 'Broken scene.',
                status: 'failed',
                traceId: null,
                costUsd: null,
                durationS: null,
                error: '401 API key is invalid.',
                createdAt: '2026-08-20T00:03:00.000Z',
                endedAt: '2026-08-20T00:03:02.000Z',
                publication: null,
              },
            ],
          },
        }
      );
    const activated: string[] = [];
    snapshot.onActivate = (id) => activated.push(id);
    drawProjects(ctx, snapshot, 1280, 720);
    expect(ctx.metrics.visibleLabels).toContain('All projects');
    expect(ctx.metrics.visibleLabels).toContain('Weather Lab');
    expect(ctx.links.some((link) => link.id === 'project.all' && link.label === 'All projects')).toBe(true);
    ctx.links.find((link) => link.id === 'project.all')?.onActivate('project.all');
    expect(activated).toContain('project.all');
    expect(ctx.metrics.visibleLabels.some((label) => label.includes('project(s)'))).toBe(false);
    expect(ctx.buttons.some((button) => button.id === `project.select.${projectId}`)).toBe(false);
    expect(ctx.buttons.some((button) => button.id === 'project.run.trace-1')).toBe(true);
    expect(
      ctx.buttons.some((button) => button.id === 'project.run.bbbbbbbb-cccc-dddd-eeee-ffffffffffff')
    ).toBe(false);
    expect(ctx.buttons.some((button) => button.id === 'result.open.bbbbbbbb-cccc-dddd-eeee-ffffffffffff')).toBe(false);
    expect(ctx.texts.some((text) => text.value === 'Broken scene.')).toBe(true);
    expect(ctx.texts.some((text) => String(text.value).includes('401 API key is invalid'))).toBe(true);
    const boundedRowCopy = ctx.texts.filter((text) =>
      text.value === 'repo ready' ||
      text.value === 'atoma-org/weather-lab' ||
      String(text.value).startsWith('delivered') ||
      String(text.value).includes('401 API key is invalid')
    );
    expect(boundedRowCopy.length).toBeGreaterThanOrEqual(3);
    for (const label of boundedRowCopy) {
      expect(label.options).toMatchObject({ singleLine: true });
    }
    expect(ctx.scrollMax.projects).toBeGreaterThanOrEqual(0);
    // An open conversation still leaves the first complete run visible.
    const firstRun = ctx.buttons.find(button => button.id === 'project.run.trace-1')!;
    const firstRunBottom = firstRun.parent.toGlobal({ x: firstRun.x, y: firstRun.y + firstRun.height }).y;
    expect(firstRunBottom).toBeLessThanOrEqual(viewFrame(1280, 720).bottom);
    expect(ctx.scrollMax.projects).toBeLessThan(200 + PROJECTS_MCP_GUIDE_ASSISTANT_HEIGHT - PROJECTS_MCP_GUIDE_HEIGHT);

    // The project list lives in a centred scroll pane. Its draw coordinates
    // are pane-local, so applying the real Pixi ancestry must land on the same
    // left edge as the DOM form. Absolute coordinates here would add frame.x
    // twice while every raw-number assertion still passed.
    const listPanel = ctx.panels.find((panel) => panel.parent !== ctx.root);
    expect(listPanel).toBeTruthy();
    const listGlobal = listPanel!.parent.toGlobal({ x: listPanel!.x, y: listPanel!.y });
    expect(listGlobal.x).toBe(projectsColumn(1280).x);
    expect(listPanel!.parent.toGlobal({ x: 0, y: 0 }).y).toBe(
      projectSectionLayout(ctx, makeSnapshot({}), 1280).contentTop
    );

    // Project metadata forms one sequence inside the framed row. In detail,
    // the name is already the page title, so the sequence starts at the
    // frame's left inset: lock, then destination.
    const column = projectsColumn(1280);
    // The repository sits inside the panel border, while the label surface gives
    // that right-hand column its own horizontal space.
    const rowRight = column.x + column.width - 18;
    const rightEdge = rowRight - PROJECTS_ROW_PAD;
    const staleCap = column.x + 18 + 560;
    // The mark says GitHub; the row prints owner/name and the link keeps the URL.
    const repositoryUrl = ctx.texts.find((text) => text.value === 'atoma-org/weather-lab');
    expect(repositoryUrl).toBeDefined();
    expect(ctx.texts.some((text) => String(text.value).startsWith('https://github.com/atoma-org/'))).toBe(false);
    const repoUrlColumn = (repositoryUrl!.options)?.width;
    expect(repoUrlColumn).toBeGreaterThan(0);
    expect(repositoryUrl!.node.width).toBeLessThanOrEqual(repoUrlColumn! + 0.001);
    const repositoryLink = ctx.links.find((link) =>
      link.id.startsWith('project.repository.')
    )!;
    const linkOrigin = repositoryLink.parent.toGlobal({
      x: repositoryLink.x,
      y: repositoryLink.y,
    });
    expect(repositoryLink).toMatchObject({
      label: 'https://github.com/atoma-org/weather-lab',
      height: REPOSITORY_ICON_SIZE,
    });
    repositoryLink.onActivate(repositoryLink.id);
    expect(activated).toEqual(['project.all', `project.repository.${projectId}`]);
    expect(ctx.texts.some(text => text.value === 'repo ready')).toBe(false);
    expect(ctx.texts.some(text => text.value === '·')).toBe(false);
    const lock = ctx.privateRepositoryIcons[0]!;
    const lockOrigin = lock.parent.toGlobal({ x: lock.x, y: lock.y });
    const runsTab = ctx.buttons.find(button => button.id === 'project.section.runs')!;
    const tabBottom = runsTab.parent.toGlobal({ x: runsTab.x, y: runsTab.y + runsTab.height }).y;
    expect(repositoryLink.parent).toBe(ctx.root);
    expect(linkOrigin.y).toBeGreaterThan(tabBottom);
    expect(linkOrigin.y + repositoryLink.height / 2).toBeGreaterThan(runsTab.y);
    const resultTab = ctx.buttons.find(button => button.id === 'project.section.result')!;
    expect(linkOrigin.y).toBeGreaterThan(resultTab.y + resultTab.height);
    expect(linkOrigin.y).toBeGreaterThan(PROJECTS_SELECTED_MCP_GUIDE_TOP - 12);
    expect(lockOrigin.x).toBeGreaterThanOrEqual(column.x);
    expect(lockOrigin.x).toBeLessThan(linkOrigin.x);
    expect(linkOrigin.x + repositoryLink.width).toBeLessThanOrEqual(rightEdge);
    const verdict = ctx.texts.find((text) => String(text.value).startsWith('delivered'));
    expect(verdict!.parent.toGlobal({ x: verdict!.x, y: verdict!.y }).x).toBe(column.x + 52 + 16);
    expect(verdict!.node.anchor.x).toBe(0);
    expect(rightEdge).toBeGreaterThan(staleCap);
    expect(ctx.tooltips.some(tip => tip.text === 'https://github.com/atoma-org/weather-lab')).toBe(true);
    expect(ctx.privateRepositoryIcons).toHaveLength(1);
    expect(ctx.repositoryIcons).toHaveLength(1);
    const repositoryIcon = ctx.repositoryIcons[0]!;
    expect(repositoryIcon.x + repositoryIcon.size + REPOSITORY_ICON_GAP).toBe(
      repositoryUrl!.x
    );
    expect(repositoryIcon.y + repositoryIcon.size / 2).toBe(
      repositoryUrl!.y
    );

    // The run goal gives way before the status column on a narrow pane; no
    // forced minimum may push its button through the frame edge.
    const narrowWidth = 248;
    const narrow = createRecordingCtx();
    drawProjects(narrow, snapshot, narrowWidth, 720);
    const narrowFrame = viewFrame(narrowWidth, 720);
    const narrowMetadataIcon = narrow.repositoryIcons[0]!;
    const narrowUrl = narrow.texts.find(text => text.value === repositoryUrl!.value)!;
    expect(narrowUrl.parent.toGlobal({ x: narrowUrl.x, y: narrowUrl.y }).y)
      .toBe(narrowMetadataIcon.parent.toGlobal({
        x: narrowMetadataIcon.x, y: narrowMetadataIcon.y + narrowMetadataIcon.size / 2,
      }).y);
    for (const button of narrow.buttons.filter((candidate) => candidate.id.startsWith('project.run.'))) {
      const origin = button.parent.toGlobal({ x: button.x, y: button.y });
      expect(button.width).toBeGreaterThanOrEqual(100);
      expect(origin.x).toBeGreaterThanOrEqual(narrowFrame.innerX);
      expect(origin.x + button.width).toBeLessThanOrEqual(
        narrowFrame.innerX + narrowFrame.innerWidth
      );
    }
  });

  it('puts the project overview in a right column beside Conversation and Runs, and heads Runs when narrow', () => {
    const project = guidanceProject();
    const costBreakdown = runCostBreakdown({ tierModels: { l1: 'api:anthropic:small', l2: 'api:anthropic:mid', l3: 'api:anthropic:big' }, events: [
      { kind: 'llm', role: 'execute', model: 'small', actor: { tier: 1 }, usage: { inputTokens: 10, outputTokens: 2 }, costUsd: 0.25 },
      { kind: 'llm', role: 'plan', model: 'big', actor: { tier: 3 }, usage: { inputTokens: 10, outputTokens: 2 }, costUsd: 0.75 },
      { kind: 'jev', role: 'prefilter', evaluator: 'jev', usage: { inputTokens: 1, outputTokens: 1 }, costUsd: 0.05, requestCount: 1 },
    ] });
    const projectRun = {
      projectId: project.projectId, projectRunId: 'saved-run', traceId: 'saved-trace',
      goal: 'Build a dashboard', status: 'delivered' as const, costUsd: 1, durationS: 8,
      error: null, createdAt: '2026-08-20T00:01:00.000Z', endedAt: '2026-08-20T00:02:00.000Z',
      publication: null, requestedByPrincipalId: 'p-1', requestedByName: 'Ada Lovelace', costBreakdown,
    };
    const data = { auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [projectRun] } };
    const draw = (projectSection: GpuUiState['projectSection'], width: number) => {
      const ctx = createRecordingCtx();
      const snapshot = makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection }, data);
      drawProjects(ctx, snapshot, width, 900);
      return { ctx, snapshot };
    };
    const wide = 1400;
    const aside = projectAsideLayout(wide)!;
    expect(aside).not.toBeNull();
    for (const section of ['conversation', 'runs'] as const) {
      const { ctx, snapshot } = draw(section, wide);
      expect(projectAsideReserve(snapshot, wide)).toBe(aside.asideWidth + PROJECT_ASIDE_GAP);
      expect(ctx.panels.some(panel => panel.x === aside.asideX && panel.width === aside.asideWidth)).toBe(true);
      expect(ctx.detailBounds).not.toBeNull();
      // One wedge per model, then the tier's rim, for each tier.
      const slices = ctx.tooltips.filter(tip => (tip as { wedge?: unknown }).wedge);
      expect(slices.map(tip => tip.text.split('\n')[0])).toEqual([
        'L1 · Molecules › small', 'L1 · Molecules — $0.25 (23.8%)',
        'L3 · Tissues › big', 'L3 · Tissues — $0.75 (71.4%)',
        'Decision › jev', 'Decision — $0.05 (4.8%)',
      ]);
      expect(ctx.tooltips.some(tip => tip.text.startsWith('Ada Lovelace'))).toBe(true);
      expect(ctx.texts.some(text => text.value === '$1.05')).toBe(true);
    }
    const conversation = draw('conversation', wide).ctx;
    const guideTop = projectSectionLayout(conversation, makeSnapshot({ selectedProjectId: project.projectId }, data), wide).contentTop;
    expect(conversation.panels.find(panel => panel.y === guideTop && panel.x !== aside.asideX)?.width).toBe(aside.mainWidth);
    const runs = draw('runs', wide).ctx;
    for (const button of runs.buttons.filter(candidate => candidate.id.startsWith('project.run.'))) {
      expect(button.parent.toGlobal({ x: button.x + button.width, y: 0 }).x).toBeLessThanOrEqual(aside.asideX);
    }
    // Full height even beside an empty (compact) conversation, and every bubble kept in the column.
    const compact = createRecordingCtx();
    drawProjects(compact, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId,
      projectSection: 'conversation', projectAssistantCompact: true, projectAssistantCompactHeight: 120 }, data), wide, 900);
    const column = compact.panels.find(panel => panel.x === aside.asideX)!;
    expect(column.y + column.height).toBe(viewFrame(wide, 900).bottom - VIEW_FRAME_PAD);
    const columnTips = compact.tooltips.filter(tip => tip.x >= aside.asideX);
    expect(columnTips.length).toBeGreaterThan(5);
    // Projected, every lane is the column itself, whichever parent declared the bubble.
    expect(columnTips.every(tip => {
      const lane = (tip as { lane?: { x: number; width: number } }).lane;
      return lane?.x === aside.asideX && lane.width === aside.asideWidth;
    })).toBe(true);
    // Content keeps clear of the pane's right edge.
    const columnTexts = compact.texts.filter(text => text.parent !== compact.root &&
      text.parent.toGlobal({ x: text.x, y: 0 }).x >= aside.asideX);
    for (const text of columnTexts) {
      const width = (text.options)?.width ?? 0;
      expect(text.parent.toGlobal({ x: text.x + width, y: 0 }).x).toBeLessThanOrEqual(aside.asideX + aside.asideWidth - 20);
    }
    expect(compact.buttons.some(button => button.id === 'project.overview.toggle')).toBe(true);

    // Folded: a strip with the toggle, and the conversation takes the width back.
    const folded = createRecordingCtx();
    const foldedSnapshot = makeSnapshot({ view: 'projects', selectedProjectId: project.projectId,
      projectSection: 'conversation', projectOverviewCollapsed: true }, data);
    drawProjects(folded, foldedSnapshot, wide, 900);
    const strip = projectAsideLayout(wide, true)!;
    expect(strip.asideWidth).toBe(PROJECT_ASIDE_COLLAPSED_WIDTH);
    expect(projectAsideReserve(foldedSnapshot, wide)).toBe(PROJECT_ASIDE_COLLAPSED_WIDTH + PROJECT_ASIDE_GAP);
    expect(folded.panels.some(panel => panel.x === strip.asideX && panel.width === strip.asideWidth)).toBe(true);
    expect(folded.buttons.some(button => button.id === 'project.overview.toggle')).toBe(true);
    expect(folded.tooltips.some(tip => tip.text.startsWith('Ada Lovelace'))).toBe(false);
    expect(folded.detailBounds).toBeNull();

    const files = draw('files', wide);
    expect(files.ctx.panels.some(panel => panel.x === aside.asideX)).toBe(false);
    expect(projectAsideReserve(files.snapshot, wide)).toBe(0);

    // Narrow: no column, no reserve; the overview card heads the Runs list.
    expect(projectAsideLayout(1000)).toBeNull();
    const narrowConversation = draw('conversation', 1000);
    expect(projectAsideReserve(narrowConversation.snapshot, 1000)).toBe(0);
    expect(narrowConversation.ctx.tooltips.some(tip => tip.text.startsWith('Ada Lovelace'))).toBe(false);
    const narrowRuns = draw('runs', 1000).ctx;
    const launcher = narrowRuns.tooltips.find(tip => tip.text.startsWith('Ada Lovelace'))!;
    const runButton = narrowRuns.buttons.find(button => button.id === 'project.run.saved-trace')!;
    expect(runButton.parent.toGlobal({ x: 0, y: runButton.y }).y).toBeGreaterThan(launcher.y);
    expect(narrowRuns.scrollMax.projects).toBeGreaterThan(0);
  });

  it('keeps the project title, the overview rows and a run error readable on a narrow frame', () => {
    const project = { ...guidanceProject(), name: 'Stopwatch application' };
    const run = (id: string, status: VizProjectRun['status'], error: string | null = null) => ({
      projectId: project.projectId, projectRunId: id, traceId: `trace-${id}`,
      goal: `Goal ${id}`, status, costUsd: 0.2, durationS: 8, error,
      createdAt: '2026-08-20T00:01:00.000Z', endedAt: '2026-08-20T00:02:00.000Z',
      publication: null, requestedByPrincipalId: 'p-1', requestedByName: 'Ada Lovelace',
    });
    const longError = 'control-plane JSON is not a bounded regular file: /tmp/example/trace.json';
    const data = { auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [
      run('a', 'delivered'), run('b', 'partial'), run('c', 'failed', longError), run('d', 'cancelled'),
    ] } };
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'runs' }, data), 528, 800);
    // The link folds to a back target with its whole accessible name; the title is whole.
    const back = ctx.links.find(link => link.id === 'project.all')!;
    expect(back.label).toBe('All projects');
    expect(back.width).toBeGreaterThanOrEqual(28);
    expect(ctx.metrics.visibleLabels).toContain('Stopwatch application');
    expect(ctx.metrics.visibleLabels).not.toContain('All projects');
    const fits = (value: string) => {
      const drawn = ctx.texts.find(text => text.value === value)!;
      expect(drawn, value).toBeDefined();
      const options = drawn.options as { size?: number; width: number };
      expect(ctx.measureText(value, options), value).toBeLessThanOrEqual(options.width);
      return drawn;
    };
    // Every overview label is whole, the long one included.
    for (const key of ['created', 'runCount', 'outcomes', 'deliveryRate', 'published', 'firstRun', 'lastRun',
      'runTime', 'llmCost', 'tokens', 'llmCalls', 'jevCalls']) fits(t(`projects.overview.${key}`));
    // Four outcomes do not fit one row: one per line, each whole, under one bubble.
    const outcomes = ['delivered', 'partial', 'failed', 'cancelled'].map(status => `1 ${t(`projects.runStatus.${status}`)}`);
    const lines = outcomes.map(fits);
    expect(new Set(lines.map(line => line.y)).size).toBe(4);
    expect(new Set(lines.map(line => line.x)).size).toBe(1);
    expect(ctx.tooltips.filter(tip => tip.text === outcomes.join('\n'))).toHaveLength(1);
    // A failed run WITH a trace keeps its whole error reachable.
    expect(ctx.tooltips.some(tip => tip.text === longError)).toBe(true);
  });

  it('shades a tier by the models that served it, and lists each one under it', () => {
    const project = guidanceProject();
    const onL1 = (model: string, costUsd: number) => runCostBreakdown({
      tierModels: { l1: `api:openai:${model}`, l2: 'api:openai:mid', l3: 'api:openai:big' },
      events: [{ kind: 'llm', role: 'execute', model, actor: { tier: 1 }, usage: { inputTokens: 1, outputTokens: 1 }, costUsd }],
    });
    const projectRun = (id: string, createdAt: string, model: string, costUsd: number) => ({
      projectId: project.projectId, projectRunId: id, traceId: id, goal: 'Build', status: 'delivered' as const,
      costUsd, durationS: 8, error: null, createdAt, endedAt: createdAt, publication: null,
      requestedByPrincipalId: 'p-1', requestedByName: 'Ada', costBreakdown: onL1(model, costUsd),
    });
    const data = { auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [
      projectRun('new', '2026-10-02T00:00:00.000Z', 'luna', 0.75),
      projectRun('old', '2026-10-01T00:00:00.000Z', 'haiku', 0.25),
    ] } };
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'runs' }, data), 1400, 900);
    const wedges = ctx.tooltips.filter(tip => (tip as { wedge?: unknown }).wedge) as Array<{ text: string; accent?: number }>;
    // First use orders the shades: haiku keeps the tier colour, luna takes the next shade.
    expect(wedges.map(tip => tip.text.split('\n')[0])).toEqual([
      'L1 · Molecules › haiku', 'L1 · Molecules › luna', 'L1 · Molecules — $1.00 (100%)',
    ]);
    expect(wedges[0]!.accent).toBe(GPU_COLORS.tiers[1]);
    expect(wedges[1]!.accent).toBe(modelShade(GPU_COLORS.tiers[1], 1));
    expect(wedges[1]!.text.split('\n')[1]).toBe('$0.75: 75% of the project, 75% of L1 · Molecules');
    expect(ctx.texts.some(text => text.value === 'L1 · Molecules · 2 models')).toBe(true);
    expect(ctx.texts.filter(text => text.value === 'haiku' || text.value === 'luna').map(text => text.value)).toEqual(['haiku', 'luna']);
  });

  it('switches one selected project between aligned Runs, Files, and latest-result sections', () => {
    const project = guidanceProject();
    const projectRun = {
      projectId: project.projectId, projectRunId: 'saved-run', traceId: 'saved-trace',
      goal: 'Build a dashboard', status: 'delivered' as const, costUsd: 0.12, durationS: 8,
      error: null, createdAt: '2026-08-20T00:01:00.000Z', endedAt: '2026-08-20T00:02:00.000Z',
      publication: null,
    };
    const resultRun = makeRun([], { id: 'saved-trace', result: { output: 'Delivered answer' } });
    const data = {
      auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [projectRun] }, resultRun,
      preview: { availability: 'available' as const, kind: 'node' as const, reason: null,
        state: 'stopped' as const, generation: 0, source: 'delivered' as const, snapshotAt: null,
        readyAt: null, expiresAt: null, errorCode: null, requestedHosts: [], allowedHosts: [], blockedHosts: [] },
      workspace: { index: { runId: 'saved-run', createdAt: projectRun.createdAt,
        status: 'delivered' as const, files: [{ path: 'src/app.ts', size: 12 }] },
      file: null, loading: false, failed: false },
    };
    const draw = (projectSection: GpuUiState['projectSection'], width = 1000) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId,
        projectSection, workspaceRunId: projectSection === 'files' ? 'saved-run' : null,
        resultRunId: projectSection === 'result' ? 'saved-trace' : null }, data), width, 900);
      return ctx;
    };
    // The Files caption names the run as the run list does; the bare id only for a run not in the list.
    expect(draw('files').texts.some(text => text.value.startsWith(`${t('runs.number', { number: 1 })} · Build a dashboard\n`))).toBe(true);
    const strayCtx = createRecordingCtx();
    drawProjects(strayCtx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'files',
      workspaceRunId: 'elsewhere' }, { ...data, workspace: { ...data.workspace, index: { ...data.workspace.index, runId: 'elsewhere-run' } } }), 1000, 900);
    expect(strayCtx.texts.some(text => text.value.startsWith('elsewher · '))).toBe(true);
    const runs = draw('runs');
    const repositoryPositions = (['conversation', 'runs', 'preview', 'files', 'result'] as const).map(section => {
      const sectionCtx = draw(section);
      const links = sectionCtx.links.filter(link => link.id === `project.repository.${project.projectId}`);
      expect(links).toHaveLength(1);
      expect(links[0]!.label).toBe(project.repositoryUrl);
      expect(links[0]!.parent).toBe(sectionCtx.root);
      expect(sectionCtx.privateRepositoryIcons).toHaveLength(1);
      expect(sectionCtx.texts.filter(text => text.value === 'repo ready')).toHaveLength(0);
      const lastTab = sectionCtx.buttons.find(button => button.id === 'project.section.result')!;
      expect(links[0]!.y > lastTab.y + 32 || links[0]!.x > lastTab.x + lastTab.width).toBe(true);
      return { x: links[0]!.x, y: links[0]!.y, width: links[0]!.width };
    });
    expect(repositoryPositions.every(position => JSON.stringify(position) === JSON.stringify(repositoryPositions[0]))).toBe(true);
    const tabs = runs.buttons.filter(button => button.id.startsWith('project.section.'));
    expect(tabs.map(button => button.id)).toEqual([
      'project.section.conversation', 'project.section.runs', 'project.section.preview', 'project.section.files', 'project.section.result', 'project.section.settings',
    ]);
    expect(new Set(tabs.map(button => button.y)).size).toBe(1);
    expect(tabs.map(button => button.active)).toEqual([false, true, false, false, false, false]);
    expect(tabs[0]?.y).toBe(viewFrame(1000, 900).contentTop);
    const conversation = draw('conversation');
    expect(conversation.buttons.some(button => button.id === 'project.run.saved-trace')).toBe(false);
    expect(conversation.scrollMax.projects).toBe(0);
    expect(conversation.panels.some(panel => panel.parent === conversation.root &&
      panel.y === projectSectionLayout(conversation, makeSnapshot({}, data), 1000).contentTop)).toBe(true);
    expect(runs.buttons.some(button => button.id === 'project.run.saved-trace')).toBe(true);
    expect(runs.buttons.some(button => button.id === 'workspace.path.src')).toBe(false);

    expect(runs.buttons.some(button => button.id === 'run.preview.open')).toBe(false);
    const preview = draw('preview');
    expect(preview.buttons.filter(button => button.id.startsWith('project.section.')).map(button => button.active))
      .toEqual([false, false, true, false, false, false]);
    expect(preview.buttons.some(button => button.id === 'project.run.saved-trace')).toBe(false);
    expect(preview.panels.some(panel => panel.y === PROJECTS_SELECTED_MCP_GUIDE_TOP)).toBe(false);
    const files = draw('files');
    expect(files.buttons.filter(button => button.id.startsWith('project.section.')).map(button => button.active))
      .toEqual([false, false, false, true, false, false]);
    expect(files.buttons.some(button => button.id === 'workspace.path.src')).toBe(true);
    expect(files.buttons.some(button => button.id === 'project.run.saved-trace')).toBe(false);
    expect(files.panels.some(panel => panel.parent === files.root && panel.y === PROJECTS_SELECTED_MCP_GUIDE_TOP
      && panel.height === PROJECTS_MCP_GUIDE_HEIGHT)).toBe(false);

    const result = draw('result');
    expect(result.buttons.filter(button => button.id.startsWith('project.section.')).map(button => button.active))
      .toEqual([false, false, false, false, true, false]);
    expect(result.texts.some(text => text.value === 'Delivered answer')).toBe(true);
    expect(result.buttons.some(button => button.id === 'project.run.saved-trace')).toBe(false);
    expect(result.buttons.some(button => button.id === 'result.close')).toBe(false);
    expect(result.panels.some(panel => panel.parent === result.root && panel.y === PROJECTS_SELECTED_MCP_GUIDE_TOP
      && panel.height === PROJECTS_MCP_GUIDE_HEIGHT)).toBe(false);

    const narrow = draw('runs', 320);
    const frame = viewFrame(320, 900);
    const narrowTabs = narrow.buttons.filter(button => button.id.startsWith('project.section.'));
    expect(new Set(narrowTabs.map(button => button.y)).size).toBeGreaterThan(1);
    for (const tab of narrowTabs) {
      expect(tab.width).toBeGreaterThan(40);
      expect(tab.x + tab.width).toBeLessThanOrEqual(frame.innerX + frame.innerWidth);
    }
    expect(narrowTabs.at(-1)!.x + narrowTabs.at(-1)!.width)
      .toBeLessThanOrEqual(frame.innerX + frame.innerWidth);
    expect(narrow.buttons.some(button => button.id === 'project.run.saved-trace')).toBe(true);
  });

  // Reading file after file without closing a modal each time: on a column
  // that holds both, the open file docks beside a narrowed list. GpuApp makes
  // the same call from the viewport width alone, so the two must agree.
  it('docks the open file beside a narrowed Files list only when the column holds both', () => {
    const project = guidanceProject();
    const projectRun = {
      projectId: project.projectId, projectRunId: 'saved-run', traceId: 'saved-trace',
      goal: 'Build a dashboard', status: 'delivered' as const, costUsd: 0.12, durationS: 8,
      error: null, createdAt: '2026-08-20T00:01:00.000Z', endedAt: '2026-08-20T00:02:00.000Z',
      publication: null,
    };
    const data = {
      auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [projectRun] },
      workspace: { index: { runId: 'saved-run', createdAt: projectRun.createdAt, status: 'delivered' as const,
        files: [{ path: 'src/app.ts', size: 12 }, { path: 'README.md', size: 5 }] },
      file: null, loading: false, failed: false },
    };
    const reading = { projectId: project.projectId, runId: 'saved-run', path: 'README.md' };
    const state = (filePreview: typeof reading | null) => ({ view: 'projects' as const,
      selectedProjectId: project.projectId, projectSection: 'files' as const, workspaceRunId: 'saved-run', filePreview });
    const draw = (viewport: number, filePreview: typeof reading | null) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot(state(filePreview), data), viewport - sidebarWidthForViewport(viewport), 900);
      return ctx;
    };
    const row = (ctx: RecordingCtx, path: string) => ctx.metrics.hitTargets.find(target => target.id === `workspace.path.${path}`)!;

    const wide = 1280 - sidebarWidthForViewport(1280);
    const frame = viewFrame(wide, 900);
    const split = workspaceSplitForViewport(1280)!;
    expect(split).toEqual(workspaceSplit(frame.innerWidth));
    const docked = draw(1280, reading);
    const top = projectSectionLayout(docked, makeSnapshot(state(reading), data), wide).contentTop;
    // The reader's frame is a GPU panel the DOM wrapper fills, edge to edge
    // with the column's right edge and one pad above the frame's foot.
    const reader = docked.panels.find(panel => panel.x === frame.innerX + split.readerX);
    expect(reader).toMatchObject({ parent: docked.root, y: top, width: split.readerWidth,
      height: workspaceReaderHeight(frame.bottom, top) });
    expect(reader!.x + reader!.width).toBe(frame.innerX + frame.innerWidth);
    expect(reader!.y + reader!.height).toBe(frame.bottom - VIEW_FRAME_PAD);
    expect(row(docked, 'README.md').x + row(docked, 'README.md').width).toBeLessThanOrEqual(frame.innerX + split.listWidth);
    expect(docked.buttons.find(button => button.id === 'workspace.path.README.md')!.active).toBe(true);
    expect(docked.buttons.find(button => button.id === 'workspace.path.src')!.active).toBe(false);

    // Closed, the list takes the whole column back.
    const closed = draw(1280, null);
    expect(closed.panels).toHaveLength(docked.panels.length - 1);
    expect(row(closed, 'README.md').width).toBeGreaterThan(split.listWidth);

    // Too narrow for both: no reader frame, a full-width list, and the modal.
    expect(workspaceSplitForViewport(900)).toBeNull();
    const single = draw(900, reading);
    expect(single.panels).toHaveLength(draw(900, null).panels.length);
    expect(row(single, 'README.md').width).toBe(row(draw(900, null), 'README.md').width);
  });

  // Result belongs to its run: inside the card, centred at its right edge
  // beside the two lines, never a free-standing row under the card. A plain
  // card is two lines tall (owner, 2026-10-25).
  it('keeps Result inside a two-line card, beside its lines or on its own row when narrow', () => {
    const project = guidanceProject();
    const run = (index: number, traceId: string | null) => ({
      projectId: project.projectId, projectRunId: `run-${index}`, traceId,
      goal: 'Extend the existing expenses service without rewriting it and keep both endpoints working exactly as they do now',
      status: traceId ? 'delivered' as const : 'failed' as const, costUsd: 0.21, durationS: 121, tokens: 11972, llmCalls: 4, jevCalls: 0,
      error: null, createdAt: `2026-09-2${index}T00:00:00.000Z`, endedAt: `2026-09-2${index}T00:02:00.000Z`, publication: null,
    });
    const runs = [run(5, 'trace-a'), run(4, 'trace-b'), run(3, null)];
    const data = { auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: runs } };
    expect(t('projects.runsHeading', { count: 1 })).toBe('1 run so far in this project');
    for (const width of [1000, 360]) {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'runs' }, data), width, 900);
      expect(ctx.texts.some(text => text.value === '3 runs so far in this project')).toBe(true);
      const cards = runs.filter(entry => entry.traceId).map(entry => ctx.buttons.find(button => button.id === `project.run.${entry.traceId}`)!);
      for (const card of cards) {
        const result = ctx.buttons.find(button => button.id === `result.open.${card.id.slice('project.run.'.length)}`)!;
        expect(result.parent).toBe(card.parent);
        expect(result.x).toBeGreaterThan(card.x);
        expect(result.x + result.width).toBeLessThanOrEqual(card.x + card.width);
        expect(result.y + result.height).toBeLessThanOrEqual(card.y + card.height);
        // The verdict and the facts share one line and stop short of Result.
        const line = ctx.texts.filter(text => text.parent === card.parent && text.y === card.y + 36);
        // Narrow, the facts wrap whole onto the lines below the verdict.
        expect(line.map(text => text.value).join(' ')).toMatch(width > 440 ? /^delivered · \$0\.21 · {2}Sep 2\d, 2026 · 2m 1s · Tokens/ : /^delivered · \$0\.21$/);
        for (const text of line) {
          if (width > 440) expect(text.x + (text.options as { width: number }).width).toBeLessThan(result.x);
          else expect(text.y + 18).toBeLessThan(result.y);
        }
        if (width > 440) {
          expect(card.height).toBe(64);
          // Centred on the card's height.
          expect(result.y - card.y).toBe(card.y + card.height - result.y - result.height);
        }
      }
      // No row is reserved under a card any more: the next card follows the gap.
      expect(cards[1]!.y).toBe(cards[0]!.y + cards[0]!.height + 10);
      expect(ctx.buttons.some(button => button.id === 'result.open.null')).toBe(false);
    }
  });

  it.each([360, 1280])('uses readable duration and token units on project run cards at width %s', width => {
    const project = guidanceProject();
    const run: VizProjectRun = {
      projectId: project.projectId, projectRunId: 'readable-metrics', traceId: 'readable-metrics-trace',
      goal: 'Validate the application offline', status: 'partial', costUsd: 7.45,
      durationS: 5118.30, tokens: 8_616_288, llmCalls: 228, jevCalls: 167,
      error: null, createdAt: '2026-10-20T00:00:00.000Z', endedAt: '2026-10-20T01:25:18.300Z', publication: null,
    };
    const draw = (value: VizProjectRun) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', projectSection: 'runs', selectedProjectId: project.projectId }, {
        auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: [value] },
      }), width, 900);
      return ctx.texts.map(text => text.value).join('\n');
    };
    const text = draw(run);
    expect(text).toContain('1h 25m');
    expect(text).toContain('Tokens: 8.6M');
    expect(text).not.toContain('5118.30s');
    expect(text).not.toContain('8,616,288');
    const unknown = draw({ ...run, durationS: null, tokens: null });
    expect(unknown).toContain('Tokens: —');
    expect(unknown).not.toMatch(/ago · —/);
    expect(draw({ ...run, durationS: 0, tokens: 0 })).toContain('Tokens: 0');
  });

  it.each([320, 528, 1000, 1600])('contains checkpoint copy and actions in each measured card at width %s', width => {
    const project = guidanceProject();
    const runs: VizProjectRun[] = ['running', 'paused', 'blocked', 'recoverable'].map((state, index) => ({
      projectId: project.projectId, projectRunId: `checkpoint-${index}`, traceId: `checkpoint-trace-${index}`,
      goal: 'Finish the existing collector, preserving its data and all working behaviour. '.repeat(4),
      status: index === 0 ? 'running' : 'partial', costUsd: 0.17, durationS: null,
      tokens: 51580, llmCalls: 5, jevCalls: 6, error: null,
      createdAt: '2026-10-13T00:00:00.000Z', endedAt: null, publication: null,
      checkpoint: { state: state as 'running' | 'paused' | 'blocked' | 'recoverable', completed: index, total: 4,
        ...(state === 'blocked' ? { reason: 'external_effect' as const } : {}) },
    }));
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'runs' }, {
      auth: makeAuth(), projects: [project], projectRuns: { [project.projectId]: runs },
      githubRecovery: { runId: 'checkpoint-3', busy: false, message: 'The saved checkpoint is available. '.repeat(12) },
    }), width, 900);
    const cards = runs.map(run => ctx.buttons.find(button => button.id === `project.run.${run.traceId}`)!);
    cards.forEach((card, index) => {
      const action = ctx.buttons.find(button => button.id === `project.checkpoint.checkpoint-${index}`);
      const copy = ctx.texts.filter(text => text.parent === card.parent && text.x >= card.x && text.y >= card.y && text.y < card.y + card.height);
      if (runs[index]!.checkpoint!.state === 'blocked') {
        expect(action).toBeUndefined();
        expect(copy.map(text => text.value).join(' ')).toContain(t('projects.checkpoint.blocked'));
      } else {
        expect(action!.x).toBeGreaterThanOrEqual(card.x + 16);
        expect(action!.x + action!.width).toBeLessThanOrEqual(card.x + card.width - 16);
        expect(action!.y + action!.height).toBeLessThanOrEqual(card.y + card.height - 16);
      }
      expect(copy.map(text => text.value).join(' ')).toContain(t('projects.checkpoint.progress', { completed: index, total: 4 }));
      for (const line of copy) {
        const options = line.options as { width: number; size: number };
        expect(line.x + options.width).toBeLessThanOrEqual(card.x + card.width - 16);
        expect(line.y + options.size * 1.35).toBeLessThanOrEqual(card.y + card.height - 8);
      }
      if (index > 0) expect(card.y).toBe(cards[index - 1]!.y + cards[index - 1]!.height + 10);
    });
    // Wrapped recovery text participates in scrolling; the last card is reachable.
    const last = cards.at(-1)!;
    const lastBottom = last.parent.toGlobal({ x: last.x, y: last.y + last.height }).y;
    expect(ctx.scrollMax.projects).toBeGreaterThanOrEqual(lastBottom - viewFrame(width, 900).bottom);
  });

  it('renders the deployment settings and keeps the save action reachable by scrolling', () => {
    const project = guidanceProject();
    for (const width of [900, 1280]) {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'settings' }, {
        auth: makeAuth(), projects: [project], deploymentSettings: { saved: 'none', destination: 'atoma', canEdit: true, busy: false, status: 'idle' },
      }), width, 900);
      expect(ctx.buttons.some(button => button.id === 'deployment.choose.atoma')).toBe(true);
      expect(ctx.texts.some(text => text.value === t('deployment.unavailable'))).toBe(true);
      expect(ctx.scrollMax.projects).toBeGreaterThanOrEqual(0);
    }
  });

  it('draws one "Update the application" step, its confirmation, and versions in words', () => {
    const project = guidanceProject();
    const hosting = hostedSummary(project.projectId);
    const settings = (overrides: Partial<NonNullable<GpuDataSnapshot['deploymentSettings']>> = {}) => ({
      projectId: project.projectId, hosting, saved: 'atoma' as const, destination: 'atoma' as const, canEdit: true, busy: false, status: 'idle' as const, ...overrides });
    const draw = (deploymentSettings: NonNullable<GpuDataSnapshot['deploymentSettings']>) => {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'settings' }, {
        auth: makeAuth(), projects: [{ ...project, deploymentDestination: 'atoma' }], deploymentSettings }), 1280, 1600);
      return ctx;
    };
    const ctx = draw(settings());
    const update = ctx.buttons.find(button => button.id === 'hosting.update');
    expect(update?.label).toBe(t('hosting.update'));
    expect(ctx.buttons.some(button => button.id === 'hosting.deploy')).toBe(false);
    expect(ctx.buttons.some(button => button.id === 'hosting.stop')).toBe(true);
    const values = ctx.texts.map(text => String(text.value));
    expect(values.some(value => value.startsWith('Online: First control page, accepted'))).toBe(true);
    expect(values.some(value => value.startsWith('Newer: Finish Attica control page repair, accepted'))).toBe(true);
    // The hash is secondary: a tooltip, never drawn copy.
    expect(values.some(value => /aaaaaaaa|bbbbbbbb/.test(value))).toBe(false);
    expect(ctx.tooltips.map(tip => tip.text)).toEqual(expect.arrayContaining([t('hosting.versionShort', { version: 'aaaaaaaa' }),
      t('hosting.versionShort', { version: 'bbbbbbbb' })]));
    const confirming = draw(settings({ confirming: { action: 'update', runId: HOSTED_RUN_B, deploymentId: '22222222-2222-4222-8222-222222222222' } }));
    expect(confirming.texts.some(text => text.value === t('hosting.confirm.update'))).toBe(true);
    expect(confirming.buttons.map(button => button.id)).toEqual(expect.arrayContaining(['hosting.confirm', 'hosting.cancel']));
    expect(confirming.buttons.some(button => button.id === 'hosting.update' || button.id === 'hosting.stop')).toBe(false);
    const member = draw(settings({ canEdit: false }));
    expect(member.texts.some(text => text.value === t('hosting.offer.askAdmin'))).toBe(true);
    expect(member.buttons.some(button => button.id.startsWith('hosting.') && button.id !== 'hosting.open')).toBe(false);
  });

  it('draws the project\'s MCP servers as canvas toggles named as the organisation wrote them', () => {
    const project = guidanceProject();
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, projectSection: 'settings' }, {
      auth: makeAuth(), projects: [project],
      deploymentSettings: { saved: 'none', destination: 'none', canEdit: true, busy: false, status: 'idle' },
      connectorSettings: {
        loading: false, loadFailed: false, canEdit: true, busy: false, status: 'idle', saved: [], selected: ['a'],
        servers: [
          { id: 'a', key: 'notes', name: 'notes.app: Team', host: 'notes.example', status: 'ready', enabledTools: 2, totalTools: 3 },
          { id: 'b', key: 'crm', name: 'CRM', host: 'crm.example', status: 'authorization_required', enabledTools: 0, totalTools: 0 },
        ],
      },
    }), 1280, 2400);
    const toggles = ctx.buttons.filter(button => button.id.startsWith('connectors.toggle.'));
    // A name with a dot and a colon is not a catalogue key: drawn as is.
    expect(toggles.map(button => [button.id, button.label, button.active])).toEqual([
      ['connectors.toggle.a', 'notes.app: Team', true], ['connectors.toggle.b', 'CRM', false]]);
    expect(ctx.buttons.some(button => button.id === 'connectors.save' && !button.disabled)).toBe(true);
    expect(ctx.texts.some(text => String(text.value).includes(t('settings.mcpServers.status.authorization_required')))).toBe(true);
  });

  it('keeps all six project sections available when files or delivered results are absent', () => {
    const project = guidanceProject();
    for (const [section, messageKey] of [
      ['preview', 'projects.section.noDeliveredResult'],
      ['files', 'projects.section.noFiles'],
      ['result', 'projects.section.noDeliveredResult'],
    ] as const) {
      const ctx = createRecordingCtx();
      drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId,
        projectSection: section }, { projects: [project], projectRuns: { [project.projectId]: [] } }), 1000, 700);
      expect(ctx.buttons.filter(button => button.id.startsWith('project.section.'))).toHaveLength(6);
      expect(ctx.texts.some(text => text.value === t(messageKey))).toBe(true);
      expect(ctx.scrollMax.projects).toBe(0);
    }
  });

  // A SELECTION IS A FILTER. The run form at the top of the column acts on one
  // project, and the other cards under it were competing for the same reading.
  it('shows only the selected project, and every project with no selection', () => {
    const other = {
      ...guidanceProject(),
      projectId: '7f0a1b2c-3d4e-4f50-8617-2839405162a7',
      name: 'Other Lab',
      slug: 'other-lab',
    };
    const draw = (selectedProjectId: string | null) => {
      const ctx = createRecordingCtx();
      drawProjects(
        ctx,
        makeSnapshot(
          { view: 'projects', selectedProjectId },
          { projects: [guidanceProject(), other], guidance: LAUNCH_GUIDANCE }
        ),
        1000,
        720
      );
      return ctx.buttons
        .filter((button) => button.id.startsWith('project.select.'))
        .map((button) => button.id);
    };

    expect(draw(null)).toEqual([
      `project.select.${GUIDANCE_PROJECT_ID}`,
      `project.select.${other.projectId}`,
    ]);
    // Selected: its own detail card, alone, with no duplicate name button.
    // Re-clicking Projects in the rail returns to the full list.
    expect(draw(GUIDANCE_PROJECT_ID)).toEqual([]);
    expect(draw(other.projectId)).toEqual([]);
  });

  // The status column was a FIXED 108px reservation, so a row surrendered the
  // same width to `queued` as to `delivered · $12.34` and truncated the label a
  // reader actually came for to pay for space nothing drew in.
  it('keeps the full run card width regardless of status length', () => {
    const runWith = (
      status: VizProjectRun['status'],
      costUsd: number | null
    ): VizProjectRun => ({
      projectRunId: `aaaaaaaa-bbbb-cccc-dddd-${status.padEnd(12, '0').slice(0, 12)}`,
      projectId: GUIDANCE_PROJECT_ID,
      goal: 'Build a weather dashboard with a seven day forecast and alerts.',
      status,
      traceId: `trace-${status}`,
      costUsd,
      durationS: 12,
      error: null,
      createdAt: '2026-08-20T00:01:00.000Z',
      endedAt: '2026-08-20T00:02:00.000Z',
      publication: null,
    });
    const goalWidthFor = (runs: VizProjectRun[]) => {
      const ctx = createRecordingCtx();
      drawProjects(
        ctx,
        makeSnapshot(
          { view: 'projects', selectedProjectId: GUIDANCE_PROJECT_ID },
          {
            projects: [guidanceProject()],
            guidance: LAUNCH_GUIDANCE,
            projectRuns: { [GUIDANCE_PROJECT_ID]: runs },
          }
        ),
        1000,
        720
      );
      if (runs.some(run => run.status === 'queued')) {
        expect(ctx.texts.map(entry => entry.value)).toContain(t('projects.runWaiting'));
      }
      return ctx.buttons.find((button) => button.id.startsWith('project.run.'))!.width;
    };

    // Status is inside the card, so it never takes width from the goal.
    const short = goalWidthFor([runWith('queued', null)]);
    const long = goalWidthFor([runWith('delivered', 12.34)]);
    expect(short).toBe(long);

    // Mixed verdicts keep the same full-width cards.
    const mixed = goalWidthFor([runWith('queued', null), runWith('delivered', 12.34)]);
    expect(mixed).toBe(long);
  });

  // A run TOTAL is money. `fmtCost` is four decimals because it prices one LLM
  // call; rendering `$1.0200` on a run row reads as a defect, and it was
  // invisible only while the status column truncated the cost away entirely.
  it('prices a run in whole cents, and never rounds a real cost to free', () => {
    const verdictFor = (costUsd: number | null, lowerBound = false) => {
      const ctx = createRecordingCtx();
      drawProjects(
        ctx,
        makeSnapshot(
          { view: 'projects', selectedProjectId: GUIDANCE_PROJECT_ID },
          {
            projects: [guidanceProject()],
            guidance: LAUNCH_GUIDANCE,
            projectRuns: {
              [GUIDANCE_PROJECT_ID]: [
                {
                  projectRunId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
                  projectId: GUIDANCE_PROJECT_ID,
                  goal: 'Build a weather dashboard.',
                  status: 'delivered',
                  traceId: 'trace-1',
                  costUsd,
                  durationS: 12,
                  tokens: 12500,
                  llmCalls: 7,
                  jevCalls: 9,
                  jevCallsLowerBound: lowerBound,
                  error: null,
                  createdAt: '2026-08-20T00:01:00.000Z',
                  endedAt: '2026-08-20T00:02:00.000Z',
                  publication: null,
                },
              ],
            },
          }
        ),
        1000,
        720
      );
      const card = ctx.buttons.find(button => button.id === 'project.run.trace-1')!;
      const metrics = ctx.texts.find(text => String(text.value).includes('Decision API calls:'))!;
      expect(metrics.value).toContain(lowerBound ? 'Decision API calls: ≥ 9' : 'Decision API calls: 9');
      if (lowerBound) expect(ctx.tooltips.some(tooltip => tooltip.text.includes('Minimum confirmed'))).toBe(true);
      expect(metrics.value).toContain('Tokens: 12.5k');
      expect(metrics.value).toContain('LLM calls: 7');
      // The facts follow the verdict on its line.
      const verdict = ctx.texts.find((text) => String(text.value).startsWith('delivered'))!;
      expect(metrics.y).toBe(verdict.y);
      expect(metrics.x).toBeGreaterThan(verdict.x);
      expect(metrics.y).toBeGreaterThan(card.y + 30);
      expect(metrics.y + 12).toBeLessThan(card.y + card.height);
      expect(ctx.tooltips.length).toBeGreaterThanOrEqual(2);
      return String(
        ctx.texts.find((text) => String(text.value).startsWith('delivered'))!.value
      );
    };

    expect(verdictFor(1.02)).toBe('delivered · $1.02');
    expect(verdictFor(1.02, true)).toBe('delivered · $1.02');
    expect(verdictFor(12.3456)).toBe('delivered · $12.35');
    // Sub-cent spend is not free, and must not print as `$0.00`.
    expect(verdictFor(0.0004)).toBe('delivered · <$0.01');
    expect(verdictFor(0)).toBe('delivered · $0.00');
    // No cost recorded at all: the verdict stands alone.
    expect(verdictFor(null)).toBe('delivered');
  });

  // Screen-2 defect: the run title's button height grew with the row whenever a
  // second line existed, so its own vertically-centred label drifted down onto
  // the commit hash / error text underneath.
  it('keeps a run title clear of the second line stacked under it', () => {
    const withSecondLine = (extra: Partial<VizProjectRun>): VizProjectRun => ({
      projectRunId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      projectId: GUIDANCE_PROJECT_ID,
      goal: 'Build an expense tracker: server.js with plain node:http.',
      status: 'failed',
      traceId: 'trace-1',
      costUsd: 0.95,
      durationS: 12,
      error: null,
      createdAt: '2026-08-20T00:01:00.000Z',
      endedAt: '2026-08-20T00:02:00.000Z',
      publication: null,
      ...extra,
    });
    for (const [description, run] of [
      ['an error line', withSecondLine({ error: 'runner finished with outcome failed' })],
      [
        'a pull request receipt',
        withSecondLine({
          status: 'delivered',
          publication: {
            status: 'published',
            commitSha: '0123456789abcdef',
            pullRequestUrl: 'https://github.com/atoma-org/weather-lab/pull/1',
            repositoryUrl: 'https://github.com/atoma-org/weather-lab',
          },
        }),
      ],
    ] as const) {
      const ctx = createRecordingCtx();
      drawProjects(
        ctx,
        makeSnapshot(
          { view: 'projects', selectedProjectId: GUIDANCE_PROJECT_ID },
          {
            projects: [guidanceProject()],
            guidance: LAUNCH_GUIDANCE,
            projectRuns: { [GUIDANCE_PROJECT_ID]: [run] },
          }
        ),
        1000,
        720
      );
      const title = ctx.buttons.find((button) => button.id.startsWith('project.run.'))!;
      const titleTop = title.parent.toGlobal({ x: title.x, y: title.y }).y;
      const secondLine = ctx.texts.find(
        (text) =>
          String(text.value).includes('runner finished') ||
          String(text.value) === t('projects.pullRequest')
      );
      expect(secondLine, `missing second line: ${description}`).toBeTruthy();
      const secondLineTop = secondLine!.parent.toGlobal({
        x: secondLine!.x,
        y: secondLine!.y,
      }).y;
      // Secondary information stays below metrics, inside the card.
      expect(secondLineTop).toBeGreaterThan(titleTop + 52);
      expect(secondLineTop + 12).toBeLessThanOrEqual(titleTop + title.height);
      expect(ctx.texts.some(text => String(text.value).includes('0123456789'))).toBe(false);

      // ...and on the LABEL's vertical, not the button's border. The error
      // used to start at the button's x while the goal it explains started
      // `BUTTON_LABEL_INSET` further in, so it hung out to the left of the
      // row. An ERROR line only: the commit receipt is right-anchored into
      // the status column and has no label to line up with.
      if (String(secondLine!.value).includes('runner finished')) {
        const titleLeft = title.parent.toGlobal({ x: title.x, y: title.y }).x;
        const secondLineLeft = secondLine!.parent.toGlobal({
          x: secondLine!.x,
          y: secondLine!.y,
        }).x;
        expect(secondLineLeft).toBe(titleLeft + 16);
      }
    }
  });

  it('does not show a GitHub mesh until the repository has a real URL', () => {
    const ctx = createRecordingCtx();
    drawProjects(
      ctx,
      makeSnapshot(
        { view: 'projects', selectedProjectId: null },
        {
          projects: [{
            ...guidanceProject(),
            repositoryStatus: 'pending',
            repositoryFullName: null,
            repositoryUrl: null,
          }],
          guidance: LAUNCH_GUIDANCE,
        }
      ),
      1000,
      720
    );
    const nameButton = ctx.buttons.find((button) =>
      button.id.startsWith('project.select.')
    )!;
    const path = ctx.texts.find((text) => text.value === 'atoma-org/weather-lab')!;
    const buttonLeft = nameButton.parent.toGlobal({
      x: nameButton.x,
      y: nameButton.y,
    }).x;
    const privateIcon = ctx.privateRepositoryIcons[0]!;
    const privateIconLeft = privateIcon.parent.toGlobal({
      x: privateIcon.x,
      y: privateIcon.y,
    }).x;
    const buttonRight = buttonLeft + nameButton.width;
    const pathLeft = path.parent.toGlobal({ x: path.x, y: path.y }).x;
    expect(privateIconLeft).toBeGreaterThan(buttonLeft + BUTTON_LABEL_INSET);
    expect(pathLeft + path.node.width).toBeLessThanOrEqual(buttonRight - PROJECTS_ROW_PAD);
    expect(ctx.repositoryIcons).toHaveLength(0);
    expect(ctx.links).toHaveLength(0);
  });

  it('shows the target path in project detail until GitHub creates the repository', () => {
    const pending = {
      ...guidanceProject(),
      repositoryStatus: 'pending' as const,
      repositoryFullName: null,
      repositoryUrl: null,
    };
    const ctx = createRecordingCtx();
    drawProjects(
      ctx,
      makeSnapshot(
        { view: 'projects', selectedProjectId: pending.projectId },
        { projects: [pending], guidance: LAUNCH_GUIDANCE }
      ),
      1000,
      720
    );
    expect(ctx.texts.some((text) =>
      String(text.value).includes(
        `${pending.repositoryTarget.owner}/${pending.repositoryTarget.name}`
      )
    )).toBe(true);
    expect(ctx.repositoryIcons).toHaveLength(0);
    expect(ctx.links.filter((link) => link.id !== 'project.all')).toHaveLength(0);
    expect(ctx.privateRepositoryIcons).toHaveLength(1);
  });
});

describe('GPU account menu', () => {
  const auth = makeAuth({
    displayName: 'Ada Lovelace',
    activeOrganisation: { id: 'org-a', name: 'Analytical Engines', role: 'org:owner' },
    organisations: [
      { id: 'org-a', name: 'Analytical Engines', role: 'org:owner' },
      { id: 'org-b', name: 'Difference Engines', role: 'org:member' },
    ],
  });

  it('stays closed until the profile orb asks for it', () => {
    const closed = createRecordingCtx();
    drawAccountMenu(closed, makeSnapshot({ accountMenuOpen: false }, { auth }), 1280, 720);
    expect(closed.buttons).toHaveLength(0);

    const noViewer = createRecordingCtx();
    drawAccountMenu(noViewer, makeSnapshot({ accountMenuOpen: true }), 1280, 720);
    expect(noViewer.buttons).toHaveLength(0);
  });

  it('carries identity, role, the other organisations, settings and sign out', () => {
    const ctx = createRecordingCtx();
    const activated: string[] = [];
    const snapshot = makeSnapshot({ accountMenuOpen: true }, { auth });
    snapshot.onActivate = (id) => activated.push(id);

    drawAccountMenu(ctx, snapshot, 1280, 720);

    expect(ctx.metrics.visibleLabels).toContain('Ada Lovelace');
    expect(ctx.metrics.visibleLabels).toContain('OWNER');
    expect(ctx.metrics.visibleLabels).toContain('Analytical Engines');
    const ids = ctx.buttons.map((button) => button.id);
    // The ACTIVE organisation is not offered as a switch target.
    expect(ids).toContain('org.switch.org-b');
    expect(ids).not.toContain('org.switch.org-a');
    expect(ids).toContain('account.settings');
    // Where the account stands commercially is one row under its settings.
    expect(ids).toContain('account.plan');
    expect(ids.indexOf('account.plan')).toBe(ids.indexOf('account.settings') + 1);
    expect(ids).toContain('auth.switchAccount');
    const switchAccount = ctx.buttons.find((button) => button.id === 'auth.switchAccount');
    switchAccount?.onActivate?.(switchAccount.id);
    expect(ids).toContain('auth.signOut');
    const signOut = ctx.buttons.find((button) => button.id === 'auth.signOut');
    signOut?.onActivate?.(signOut.id);
    expect(activated).toEqual(['auth.switchAccount', 'auth.signOut']);
  });

  it('expands every appearance choice inside the clipped account menu', () => {
    const state = { accountMenuOpen: true, themeDropdownOpen: true, appearanceTheme: 'amethyst' as const };
    const ctx = createRecordingCtx();
    const snapshot = makeSnapshot(state, { auth });
    drawAccountMenu(ctx, snapshot, 1280, 720);
    const ids = ctx.buttons.map((button) => button.id);
    expect(ids).not.toContain('appearance.identity.toggle');
    expect(ids).toContain('appearance.dropdown.toggle');
    for (const theme of ['nocturne', 'aurora', 'amethyst', 'copper', 'snow']) {
      expect(ids).toContain(`appearance.select.${theme}`);
    }
    expect(ctx.buttons.find((button) => button.id === 'appearance.select.amethyst')?.active).toBe(true);
    const measure = (value: string, options?: { size?: number }) => textStub(value, options).width;
    expect(overlayMenuClip(snapshot, 1280, 720, { locale: { x: 1200, y: 8, width: 42, height: 32 } }, measure))
      .toEqual(accountMenuLayout(1280, auth, undefined, true));
  });

  it('clips DOM overlays to the same panel rect the account menu draws', () => {
    const localeAnchor = { x: 1200, y: 8, width: 42, height: 32 };
    const measure = (value: string, options?: { size?: number }) =>
      textStub(value, options).width;
    expect(
      overlayMenuClip(
        makeSnapshot({ accountMenuOpen: true }, { auth }),
        1280,
        720,
        { locale: localeAnchor },
        measure
      )
    ).toEqual(accountMenuLayout(1280, auth));
    expect(
      overlayMenuClip(
        makeSnapshot({ accountMenuOpen: false, localeMenuOpen: false }, { auth }),
        1280,
        720,
        { locale: localeAnchor },
        measure
      )
    ).toBeNull();
  });

  it('marks the platform admin and keeps the failure line', () => {
    const ctx = createRecordingCtx();
    drawAccountMenu(
      ctx,
      makeSnapshot(
        { accountMenuOpen: true },
        { auth: makeAuth({ platformAdmin: true }, { failure: true }) }
      ),
      1280,
      720
    );
    expect(ctx.metrics.visibleLabels).toContain('PLATFORM ADMIN');
    expect(ctx.metrics.visibleLabels).toContain('Account action failed');
  });

  it('stays inside a narrow viewport and hangs under the header', () => {
    const layout = accountMenuLayout(360, makeAuth({}, { failure: true }));
    expect(layout.x).toBeGreaterThanOrEqual(0);
    expect(layout.x + layout.width).toBeLessThanOrEqual(360);
    expect(layout.y).toBeGreaterThanOrEqual(GPU_LAYOUT.headerHeight);
    // Ordering is the contract: identity first, actions last.
    expect(layout.items[0]?.kind).toBe('identity');
    expect(layout.items.map((item) => item.kind)).toContain('failure');
    const kinds = layout.items.map((item) => item.kind);
    expect(kinds.indexOf('settings')).toBeLessThan(kinds.indexOf('signOut'));
  });

  it('opens beside and above the profile control in the focus rail', () => {
    const profile = { x: 174, y: 620, width: 30, height: 30 };
    const layout = accountMenuLayout(1280, auth, profile);
    expect(layout.x).toBeGreaterThan(profile.x + profile.width);
    expect(layout.y + layout.height).toBeLessThan(profile.y);
    expect(layout.x + layout.width).toBeLessThanOrEqual(1280);
  });
});

describe('GPU locale menu', () => {
  const headerAnchor = { x: 1200, y: 16, width: 42, height: 32 };
  const railAnchor = { x: 20, y: 650, width: 42, height: 32 };

  it('opens down from the header and up beside the focus rail', () => {
    const header = localeMenuLayout(1280, 720, headerAnchor);
    const rail = localeMenuLayout(1280, 720, railAnchor);
    expect(header.y).toBeGreaterThan(headerAnchor.y);
    expect(header.x + header.width).toBeLessThanOrEqual(1280);
    expect(rail.y + rail.height).toBeLessThan(railAnchor.y);
    expect(rail.x).toBeGreaterThan(railAnchor.x);
  });

  it('stays beside a rail control in a narrow viewport instead of covering the rail', () => {
    const narrowRail = { x: 8, y: 520, width: 40, height: 32 };
    const layout = localeMenuLayout(260, 600, narrowRail);
    expect(layout.x).toBeGreaterThanOrEqual(narrowRail.x + narrowRail.width);
    expect(layout.x + layout.width).toBeLessThanOrEqual(260);
    expect(layout.width).toBeLessThan(224);
  });

  it('lists every endonym and marks the active locale', () => {
    const closed = createRecordingCtx();
    drawLocaleMenu(closed, makeSnapshot({ localeMenuOpen: false }), 1280, 720, headerAnchor);
    expect(closed.buttons).toHaveLength(0);

    const open = createRecordingCtx();
    drawLocaleMenu(
      open,
      makeSnapshot({ locale: 'fr', localeMenuOpen: true }),
      1280,
      720,
      headerAnchor
    );
    expect(open.buttons.map((button) => button.id)).toEqual(
      SUPPORTED_LOCALES.map((locale) => `locale.select.${locale}`)
    );
    expect(open.buttons.map((button) => button.label)).toEqual(
      SUPPORTED_LOCALES.map((locale) => LOCALE_NAMES[locale])
    );
    expect(open.buttons.find((button) => button.id === 'locale.select.fr')?.active).toBe(true);
  });
});

describe('GPU notifications menu', () => {
  const auth = makeAuth();
  const headerAnchor = { x: 1188, y: 16, width: 36, height: 32 };
  const railAnchor = { x: 16, y: 590, width: 42, height: 26 };
  // The recording ctx's own advance model, so pure-layout assertions and the
  // drawn labels read one geometry.
  const measure = (value: string, options?: { size?: number }) =>
    textStub(value, options).width;

  function makeNotification(seq: number, overrides: Partial<VizNotification> = {}): VizNotification {
    return {
      seq,
      at: '2026-08-14T10:00:00.000Z',
      kind: 'run.finished',
      severity: 'info',
      title: `Atoma — run delivered ${seq}`,
      body: `Goal number ${seq}`,
      orgId: null,
      projectId: null,
      runId: null,
      traceId: null,
      ...overrides,
    };
  }

  describe('wrapNotificationBody', () => {
    // ~50 chars of size-10 copy per 300px line under the stub's advance model.
    const width = 300;

    it('keeps short copy on one line and honours an authored newline', () => {
      expect(wrapNotificationBody('All good around ?', width, measure)).toEqual([
        'All good around ?',
      ]);
      expect(
        wrapNotificationBody('All good around ?\nI hope everyone is going well !', width, measure)
      ).toEqual(['All good around ?', 'I hope everyone is going well !']);
    });

    it('wraps long prose by measure and ends over-long copy with an ellipsis', () => {
      const words = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');
      const lines = wrapNotificationBody(words, width, measure);
      expect(lines).toHaveLength(NOTIFICATION_BODY_MAX_LINES);
      for (const line of lines) expect(measure(line, { size: 11 })).toBeLessThanOrEqual(width);
      expect(lines[lines.length - 1]!.endsWith('…')).toBe(true);
      // Nothing invented: every rendered word came from the body.
      for (const word of lines.join(' ').replace('…', '').split(/\s+/)) {
        if (word) expect(words).toContain(word.replace('…', ''));
      }
    });

    it('breaks a word wider than the whole column instead of overflowing it', () => {
      const token = 'x'.repeat(200);
      const lines = wrapNotificationBody(token, width, measure);
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(measure(line, { size: 11 })).toBeLessThanOrEqual(width);
    });

    it('adds no ellipsis when everything fits inside the cap', () => {
      const lines = wrapNotificationBody('one\ntwo\nthree', width, measure);
      expect(lines).toEqual(['one', 'two', 'three']);
    });
  });

  it('stays closed until the bell asks for it, and needs an account', () => {
    const closed = createRecordingCtx();
    expect(
      drawNotificationsMenu(
        closed,
        makeSnapshot({ notificationsMenuOpen: false }, { auth }),
        1280,
        720,
        headerAnchor,
        0
      )
    ).toBeNull();
    expect(closed.panels).toHaveLength(0);

    const noViewer = createRecordingCtx();
    expect(
      drawNotificationsMenu(
        noViewer,
        makeSnapshot({ notificationsMenuOpen: true }),
        1280,
        720,
        headerAnchor,
        0
      )
    ).toBeNull();
    expect(noViewer.panels).toHaveLength(0);
  });

  it('renders rendered copy newest first, with the exact instant in a bubble', () => {
    const ctx = createRecordingCtx();
    const rows = [makeNotification(9), makeNotification(8, { severity: 'warning' })];
    const region = drawNotificationsMenu(
      ctx,
      makeSnapshot(
        { notificationsMenuOpen: true },
        { auth, notifications: rows }
      ),
      1280,
      720,
      headerAnchor,
      0
    );
    expect(region).not.toBeNull();
    expect(ctx.metrics.visibleLabels).toContain('NOTIFICATIONS');
    // Inside the product the push title's "Atoma — " prefix is dropped.
    expect(ctx.metrics.visibleLabels).toContain('Run delivered 9');
    expect(ctx.metrics.visibleLabels).not.toContain('Atoma — run delivered 9');
    expect(ctx.metrics.visibleLabels).toContain('Goal number 8');
    // The relative stamp is lossy by design: the exact instant rides a bubble.
    expect(ctx.tooltips.length).toBe(2);
    // No foot: nothing older to offer, nothing loading, no failure.
    expect(ctx.buttons.map((button) => button.id)).not.toContain('notifications.more');
    // Everything fits: the wheel has nowhere to go.
    expect(region!.scrollMax).toBe(0);
  });

  it('grows a row with its wrapped body and draws every wrapped line', () => {
    const twoLine = 'All good around ?\nI hope everyone is going well !';
    const data = {
      notifications: [makeNotification(9, { body: twoLine }), makeNotification(8)],
      notificationsHasMore: false,
      notificationsLoading: false,
      notificationsError: false,
    };
    const layout = notificationsMenuLayout(1280, 720, headerAnchor, data, measure);
    expect(layout.rows[0]!.lines).toHaveLength(2);
    expect(layout.rows[1]!.lines).toHaveLength(1);
    expect(layout.rows[0]!.height).toBeGreaterThan(layout.rows[1]!.height);
    // Offsets stack: the second row starts exactly where the first ends.
    expect(layout.rows[1]!.y).toBe(layout.rows[0]!.height);
    expect(layout.contentHeight).toBe(layout.rows[0]!.height + layout.rows[1]!.height);

    const ctx = createRecordingCtx();
    drawNotificationsMenu(
      ctx,
      makeSnapshot({ notificationsMenuOpen: true }, { auth, ...data }),
      1280,
      720,
      headerAnchor,
      0
    );
    expect(ctx.metrics.visibleLabels).toContain('All good around ?');
    expect(ctx.metrics.visibleLabels).toContain('I hope everyone is going well !');
  });

  it('says when the tray is empty, and when it could not be read', () => {
    const empty = createRecordingCtx();
    drawNotificationsMenu(
      empty,
      makeSnapshot({ notificationsMenuOpen: true }, { auth }),
      1280,
      720,
      headerAnchor,
      0
    );
    expect(empty.metrics.visibleLabels).toContain('Nothing has been sent to you yet.');

    const failed = createRecordingCtx();
    drawNotificationsMenu(
      failed,
      makeSnapshot(
        { notificationsMenuOpen: true },
        { auth, notificationsError: true }
      ),
      1280,
      720,
      headerAnchor,
      0
    );
    expect(failed.metrics.visibleLabels).toContain('Notifications could not be loaded.');
  });

  it('offers the older page by button and declares a scroll max past the viewport', () => {
    const ctx = createRecordingCtx();
    const activated: string[] = [];
    const rows = Array.from({ length: 40 }, (_, index) => makeNotification(100 - index));
    const snapshot = makeSnapshot(
      { notificationsMenuOpen: true },
      { auth, notifications: rows, notificationsHasMore: true }
    );
    snapshot.onActivate = (id) => activated.push(id);
    const region = drawNotificationsMenu(ctx, snapshot, 1280, 720, headerAnchor, 0);
    // 40 rows exceed the bounded list viewport, so the wheel has real range.
    expect(region!.scrollMax).toBeGreaterThan(0);
    const more = ctx.buttons.find((button) => button.id === 'notifications.more');
    expect(more).toBeDefined();
    more?.onActivate?.(more.id);
    expect(activated).toEqual(['notifications.more']);
    // A fetch in flight replaces the button with the loading line.
    const loading = createRecordingCtx();
    drawNotificationsMenu(
      loading,
      makeSnapshot(
        { notificationsMenuOpen: true },
        { auth, notifications: rows, notificationsHasMore: true, notificationsLoading: true }
      ),
      1280,
      720,
      headerAnchor,
      0
    );
    expect(loading.buttons.map((button) => button.id)).not.toContain('notifications.more');
    expect(loading.metrics.visibleLabels).toContain('Loading notifications…');
  });

  describe('notificationTarget', () => {
    // makeAuth's active organisation is org-1.
    const member = { platformAdmin: false, activeOrgId: 'org-1' };
    const admin = { platformAdmin: true, activeOrgId: 'org-1' };

    it('links a run to its trace, scoped to the active organisation', () => {
      const run = makeNotification(9, { orgId: 'org-1', projectId: 'p1', traceId: 'trace-9' });
      expect(notificationTarget(run, member)).toBe('notifications.go.run.trace-9');
      // Another organisation's trace is unreachable for a member…
      const foreign = makeNotification(9, { orgId: 'org-2', projectId: 'p1', traceId: 'trace-9' });
      expect(notificationTarget(foreign, member)).toBeNull();
      // …while the platform admin's run corpus spans every organisation.
      expect(notificationTarget(foreign, admin)).toBe('notifications.go.run.trace-9');
    });

    it('takes a results-waiting notice to the project\'s Runs, where "Get the results" is', () => {
      const notice = makeNotification(5, { kind: 'run.results_waiting', orgId: 'org-1', projectId: 'proj-7' });
      expect(notificationTarget(notice, member)).toBe('notifications.go.projectRuns.proj-7');
      expect(notificationTarget({ ...notice, orgId: 'org-2' }, member)).toBeNull();
    });

    it('falls back to the project, then to the role-scoped surfaces', () => {
      const publication = makeNotification(8, {
        kind: 'publication.failed',
        orgId: 'org-1',
        projectId: 'proj-7',
      });
      expect(notificationTarget(publication, member)).toBe('notifications.go.project.proj-7');
      const joined = makeNotification(7, { kind: 'org.member_joined', orgId: 'org-1' });
      expect(notificationTarget(joined, member)).toBe('notifications.go.view.settings');
      const installation = makeNotification(6, {
        kind: 'github.installation_status',
        orgId: 'org-1',
      });
      expect(notificationTarget(installation, member)).toBe('notifications.go.view.projects');
    });

    it('gives an announcement no destination for members, and the journal to admins', () => {
      const announcement = makeNotification(5, { kind: 'platform.announcement' });
      expect(notificationTarget(announcement, member)).toBeNull();
      expect(notificationTarget(announcement, admin)).toBe('notifications.go.view.journal');
      const granted = makeNotification(4, { kind: 'admin.granted' });
      expect(notificationTarget(granted, admin)).toBe('notifications.go.view.journal');
    });
  });

  it('draws a link region over exactly the rows that lead somewhere', () => {
    const ctx = createRecordingCtx();
    const activated: string[] = [];
    const rows = [
      makeNotification(9, { orgId: 'org-1', projectId: 'p1', traceId: 'trace-9' }),
      makeNotification(8, { kind: 'platform.announcement', title: 'Hello world!' }),
    ];
    const snapshot = makeSnapshot(
      { notificationsMenuOpen: true },
      { auth, notifications: rows }
    );
    snapshot.onActivate = (id) => activated.push(id);
    drawNotificationsMenu(ctx, snapshot, 1280, 720, headerAnchor, 0);
    expect(ctx.links.map((link) => link.id)).toEqual(['notifications.go.run.trace-9']);
    // The accessible name is the title the push carried.
    expect(ctx.links[0]!.label).toBe('Atoma — run delivered 9');
    ctx.links[0]!.onActivate(ctx.links[0]!.id);
    expect(activated).toEqual(['notifications.go.run.trace-9']);
  });

  it('offers a cut body whole in a bubble, and only a cut one', () => {
    const long = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');
    const ctx = createRecordingCtx();
    drawNotificationsMenu(
      ctx,
      makeSnapshot(
        { notificationsMenuOpen: true },
        { auth, notifications: [makeNotification(9, { body: long }), makeNotification(8)] }
      ),
      1280,
      720,
      headerAnchor,
      0
    );
    const texts = ctx.tooltips.map((tooltip) => tooltip.text);
    expect(texts.filter((text) => text === long)).toHaveLength(1);
    expect(texts).not.toContain('Goal number 8');
  });

  it('stays beside a rail bell in a narrow viewport instead of covering the rail', () => {
    const data = {
      notifications: [makeNotification(3)],
      notificationsHasMore: true,
      notificationsLoading: false,
      notificationsError: false,
    };
    const narrowRail = { x: 8, y: 520, width: 40, height: 32 };
    const layout = notificationsMenuLayout(360, 600, narrowRail, data, measure);
    expect(layout.x).toBeGreaterThanOrEqual(narrowRail.x + narrowRail.width);
    expect(layout.x + layout.width).toBeLessThanOrEqual(360);
    expect(layout.width).toBeLessThan(356);
  });

  it('opens down from the header bell and up beside the focus rail bell', () => {
    const data = {
      notifications: [makeNotification(3), makeNotification(2), makeNotification(1)],
      notificationsHasMore: false,
      notificationsLoading: false,
      notificationsError: false,
    };
    const header = notificationsMenuLayout(1280, 720, headerAnchor, data, measure);
    const rail = notificationsMenuLayout(1280, 720, railAnchor, data, measure);
    expect(header.y).toBeGreaterThan(headerAnchor.y);
    expect(header.x + header.width).toBeLessThanOrEqual(1280);
    expect(rail.y + rail.height).toBeLessThan(railAnchor.y);
    expect(rail.x).toBeGreaterThan(railAnchor.x);
  });

  it('clips DOM overlays to the same panel rect the tray draws', () => {
    const localeAnchor = { x: 1140, y: 8, width: 42, height: 32 };
    const snapshot = makeSnapshot(
      { notificationsMenuOpen: true },
      { auth, notifications: [makeNotification(3)] }
    );
    const clip = overlayMenuClip(
      snapshot,
      1280,
      720,
      { locale: localeAnchor, notifications: headerAnchor },
      measure
    );
    const layout = notificationsMenuLayout(1280, 720, headerAnchor, snapshot.data, measure);
    expect(clip).toMatchObject({
      x: layout.x,
      y: layout.y,
      width: layout.width,
      height: layout.height,
    });
    // Without the anchor (signed out: no bell) the open flag clips nothing.
    expect(
      overlayMenuClip(snapshot, 1280, 720, { locale: localeAnchor }, measure)
    ).toBeNull();
  });

  it('draws the bell as one button whose accessible name is translated', () => {
    const ctx = createRecordingCtx();
    const snapshot = makeSnapshot({ notificationsMenuOpen: true }, { auth });
    drawNotificationsBell(ctx, snapshot, 1188, 16, 36, 32);
    const bell = ctx.metrics.hitTargets.find(
      (target) => target.id === 'notifications.menu.toggle'
    );
    expect(bell).toBeDefined();
    expect(bell!.label).toBe('Notifications');
    expect(ctx.buttons.find((b) => b.id === 'notifications.menu.toggle')?.active).toBe(true);
  });

  it('stacks the focus rail bell between the locale control and the profile orb', () => {
    const layout = focusRailChromeLayout(GPU_LAYOUT.sidebarWidth, 720, true);
    expect(layout.bell).not.toBeNull();
    expect(layout.profile).not.toBeNull();
    // Bottom-up: fps, locale, bell, profile — the header order turned vertical.
    expect(layout.bell!.y + layout.bell!.height).toBeLessThanOrEqual(layout.locale.y);
    expect(layout.profile!.y + layout.profile!.height).toBeLessThanOrEqual(layout.bell!.y);
    // Signed out there is no account and no tray to open.
    expect(focusRailChromeLayout(GPU_LAYOUT.sidebarWidth, 720, false).bell).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Settings view
// ---------------------------------------------------------------------------

describe('drawSettings', () => {
  const auth = makeAuth({ displayName: 'Ada Lovelace', principalId: 'principal-9' });
  const accountModels = {
    pins: { l1: 'claude-haiku-4-5-20251001', l2: null, l3: null },
    defaults: {
      l1: 'claude-haiku-4-5-20251001',
      l2: 'claude-sonnet-5',
      l3: 'claude-opus-5',
    },
    choices: ['claude-haiku-4-5-20251001', 'claude-sonnet-5', 'claude-opus-5'],
    catalog: [],
  };
  const organisation = {
    id: 'org-1',
    name: 'Analytical Engines',
    createdAt: '2026-08-01T10:00:00.000Z',
    viewerRole: 'org:owner',
    members: [
      {
        principalId: 'principal-9',
        displayName: 'Ada Lovelace',
        role: 'org:owner',
        joinedAt: '2026-08-01T10:00:00.000Z',
        platformAdmin: true,
        avatarUrl: null,
      },
      {
        principalId: 'principal-2',
        displayName: 'Charles Babbage',
        role: 'org:member',
        joinedAt: '2026-08-03T10:00:00.000Z',
        platformAdmin: false,
        avatarUrl: null,
      },
    ],
    projectCount: 3,
    pendingInvitations: 1,
  };

  it('does not paint the organisation directory on the GPU', () => {
    // The directory lives in the DOM body form. A GPU copy in the same
    // rectangle is what showed through the form (2026-08-27).
    const ctx = createRecordingCtx();
    drawSettings(
      ctx,
      makeSnapshot({ view: 'settings' }, { auth, accountModels, organisation }),
      1280,
      720
    );
    expect(ctx.filterButtons).toHaveLength(0);
    const labels = ctx.texts.map((text) => text.value);
    expect(labels).not.toContain('Analytical Engines');
    expect(labels).not.toContain('Charles Babbage');
    expect(ctx.scrollMax.settings).toBe(0);
  });

  it('names the name source and retains one orb for the account', () => {
    const imported = createRecordingCtx();
    drawSettings(imported, makeSnapshot({ view: 'settings' }, { auth }), 1280, 720);
    expect(
      imported.texts.some((text) => text.value.includes('Username imported from your provider'))
    ).toBe(true);
    expect(imported.retainedOrbs).toHaveLength(1);
    expect(imported.retainedOrbs[0]?.seed).toBe('principal-9');
    // Its OWN slot: the header claims 'header' in the same frame, and a shared
    // slot had the two orbs destroying each other on every render.
    expect(imported.retainedOrbs[0]?.slot).toBe('settings');

    const owned = createRecordingCtx();
    drawSettings(
      owned,
      makeSnapshot(
        { view: 'settings' },
        { auth: makeAuth({ displayNameSource: 'user' }) }
      ),
      1280,
      720
    );
    expect(owned.texts.some((text) => text.value.includes('Username chosen here'))).toBe(true);
  });

  it('sizes the organisation panel around the rows it must hold', () => {
    // THE REGRESSION: an owner sees one extra fact (pending invitations), which
    // pushed the fact block onto a third line and the member list past a
    // hand-tuned panel height — the last row was clipped. Every offset now
    // comes from this one function, so the frame cannot be shorter than its
    // content.
    const ownerFacts = 5;
    const memberFacts = 4;
    for (const facts of [memberFacts, ownerFacts]) {
      for (const members of [1, 3, 9]) {
        const layout = organisationPanelLayout(facts, members);
        const lastRowBottom = layout.firstMemberY + members * MEMBER_ROW_HEIGHT;
        expect(layout.height, `${facts} facts / ${members} members`)
          .toBeGreaterThanOrEqual(lastRowBottom);
        // The members header must clear the fact lines it sits under.
        expect(layout.membersHeaderY).toBeGreaterThan(38 + layout.factLines * 26);
        expect(layout.firstMemberY).toBeGreaterThan(layout.membersHeaderY);
      }
    }
    // One extra fact costs exactly one line of height, not zero.
    expect(organisationPanelLayout(ownerFacts, 1).height).toBeGreaterThan(
      organisationPanelLayout(memberFacts, 1).height
    );
    expect(organisationPanelLayout(memberFacts, 2).height).toBe(
      organisationPanelLayout(memberFacts, 1).height + MEMBER_ROW_HEIGHT
    );
  });

  it('draws the column frame on the GPU and leaves the body to DOM', () => {
    const ctx = createRecordingCtx();
    drawSettings(
      ctx,
      makeSnapshot({ view: 'settings' }, { auth, accountModels, organisation }),
      1280,
      720
    );
    const inner = ctx.panels.filter((panel) => panel.parent !== ctx.root);
    expect(inner).toHaveLength(0);
    expect(ctx.panels.some((panel) => panel.parent === ctx.root)).toBe(true);
  });

  it('lays the tabbed Settings body under the account orb', () => {
    // The body is `position: fixed` DOM over the canvas, starting where the
    // orb ends; the former fixed rename form is gone — the display name is an
    // in-flow block inside the General tab.
    const css = readFileSync('src/viz/client-gl/styles.css', 'utf8');
    expect(css).not.toContain('.gpu-settings-form');
    expect(css).toContain('.gpu-settings-rename {');
    expect(css).toContain('.gpu-settings-username');
    expect(css).toContain('.gpu-settings-tabs {');
    expect(css).toContain(".gpu-settings-tab[aria-selected='true']");
    expect(css).toContain('.gpu-settings-panel[hidden]');
    const llmForm = css.slice(css.indexOf('.gpu-org-models-form {'));
    expect(llmForm).toContain(`top: ${SETTINGS_BODY_TOP}px`);
    expect(llmForm).toContain('bottom: 26px');
    expect(llmForm).toContain('border-radius: 8px');
    expect(css).toContain('.gpu-org-models-form::after');
    expect(css).toContain('.gpu-org-keys-form');
    const nested = css.slice(css.indexOf('.gpu-org-models-form .gpu-dom-input {'));
    expect(nested).toContain('position: relative');
    expect(nested).toContain('min-width: 0');
    const bodySkin = css.slice(
      css.indexOf('.gpu-org-models-form.gpu-panel-skin'),
      css.indexOf('.gpu-org-models-title')
    );
    expect(bodySkin).toContain('border-color: transparent');
    expect(bodySkin).toContain('box-shadow: none');
    expect(css).toContain('.gpu-scene-camera .gpu-org-models-form');
    expect(css).toContain('.gpu-org-models-row:has(.gpu-settings-actions)');
    expect(css.slice(css.lastIndexOf('@media (max-width: 687px)'))).toContain(
      '.gpu-org-models-row'
    );
  });

  it('no longer offers Pixi cells for the tier pickers — they are DOM now', () => {
    // The per-tier pickers moved out of the GL scene when BYO provider keys and
    // org defaults landed (e05c7b8): they are real DOM in `OrgModelsForm`, laid
    // out under `SETTINGS_BODY_TOP`. `settingsModelId`, its parser and
    // `modelChipLabel` outlived their last caller and were kept alive by this
    // test alone — an id vocabulary the renderer had stopped publishing, which
    // is exactly what left the browser smoke waiting on
    // `settings.model.1.default` for three weeks (2026-08-28).
    //
    // A source scan because the property is an ABSENCE, and nothing that runs
    // from source can observe a control that is not drawn.
    const view = readFileSync(
      resolve(import.meta.dirname, '../src/viz/client-gl/renderer/views/settings.ts'),
      'utf8'
    );
    expect(view).not.toContain('settings.model.');
    expect(view).not.toContain('modelChipLabel');
    // The DOM form is where that vocabulary lives now.
    expect(view).toContain('SETTINGS_BODY_TOP');
  });
});

// ---------------------------------------------------------------------------
// Registry view
// ---------------------------------------------------------------------------

describe('drawRegistry scrolling honesty', () => {
  const WIDTH = 1280;
  const HEIGHT = 420;
  const ATOM_COUNT = 30;
  const types = Array.from({ length: ATOM_COUNT }, (_, index) =>
    makeRegistryType(`Molecule${index}`)
  );
  const data = {
    registries: [REGISTRY_SUMMARY],
    registry: { registry: REGISTRY_SUMMARY, types },
  };

  it('reports the true content bottom for a pane the window cannot fit', () => {
    const ctx = createRecordingCtx();
    drawRegistry(ctx, makeSnapshot({ view: 'registry' }, data), WIDTH, HEIGHT);
    // Pane math mirrors the view: the split views start below the header band
    // plus the standard gap, so this reads the band rather than restating it.
    const paneTop = GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap + 92;
    const paneHeight = HEIGHT - 10 - paneTop;
    const finalCursor = 28 + ATOM_COUNT * 37 + 8;
    expect(ctx.scrollMax.registry).toBe(Math.max(0, finalCursor + 12 - paneHeight));
    expect(ctx.scrollMax.registry).toBeGreaterThan(0);
  });

  it('culls rows beyond the margin but keeps them reachable by scrolling', () => {
    const unscrolled = createRecordingCtx();
    drawRegistry(unscrolled, makeSnapshot({ view: 'registry' }, data), WIDTH, HEIGHT);
    const last = `registry.atom.Molecule${ATOM_COUNT - 1}`;
    expect(unscrolled.buttons.some((button) => button.id === 'registry.atom.Molecule0')).toBe(
      true
    );
    expect(unscrolled.buttons.some((button) => button.id === last)).toBe(false);

    const scrolled = createRecordingCtx();
    drawRegistry(
      scrolled,
      makeSnapshot(
        {
          view: 'registry',
          scrollY: {
            wit: 0,
      platform: 0, projects: 0,
            runs: 0,
            registry: unscrolled.scrollMax.registry!,
            skills: 0,
            burnin: 0,
            docs: 0,
            admin: 0,
            journal: 0,
            ledger: 0,
            sentinel: 0,
            liveRuns: 0,
            announce: 0,
            settings: 0,
          },
        },
        data
      ),
      WIDTH,
      HEIGHT
    );
    expect(scrolled.buttons.some((button) => button.id === last)).toBe(true);
    expect(scrolled.buttons.some((button) => button.id === 'registry.atom.Molecule0')).toBe(
      false
    );
  });

  it('masks the scrolling tier list to its pane', () => {
    const ctx = createRecordingCtx();
    drawRegistry(ctx, makeSnapshot({ view: 'registry' }, data), WIDTH, HEIGHT);
    expect(containersWithMask(ctx.root).length).toBeGreaterThan(0);
  });

  it('draws paired edge cues only when a pane overflows', () => {
    const overflowing = createRecordingCtx();
    drawRegistry(overflowing, makeSnapshot({ view: 'registry' }, data), WIDTH, HEIGHT);
    // BOTH panes overflow at this height: the tier list, and the detail pane —
    // which carries elements, parameters, provenance and the system prompt,
    // not the prompt alone.
    expect(overflowing.scrollMax.registry).toBeGreaterThan(0);
    expect(overflowing.detailScrollMax).toBeGreaterThan(0);
    expect(overflowPanes(overflowing.root).length).toBe(2);

    const fitting = createRecordingCtx();
    drawRegistry(
      fitting,
      makeSnapshot(
        { view: 'registry' },
        {
          registries: [REGISTRY_SUMMARY],
          registry: { registry: REGISTRY_SUMMARY, types: [makeRegistryType('Sole')] },
        }
      ),
      WIDTH,
      900
    );
    expect(fitting.scrollMax.registry).toBe(0);
    expect(overflowPanes(fitting.root).length).toBe(0);
  });

  it('names every section of the agent detail, not just its prompt', () => {
    // The pane rendered the system prompt as one unlabelled monospace block
    // and nothing else. Elements, parameters and provenance were payload the
    // view already had and never showed.
    const ctx = createRecordingCtx();
    const detailTypes = [
      makeRegistryType('Molecule0', {
        ordinal: 7,
        version: 2,
        history: [{
          version: 1,
          systemPrompt: 'Old prompt.',
          tools: ['read_file'],
          params: {},
          modifiedBy: 'curriculum',
          modifiedAt: '2026-08-15T10:00:00.000Z',
          reason: 'Tighten the evidence contract',
        }],
      }),
      ...types.slice(1),
    ];
    drawRegistry(
      ctx,
      makeSnapshot(
        { view: 'registry', selectedRegistryAtom: 'Molecule0' },
        {
          registries: [REGISTRY_SUMMARY],
          registry: { registry: REGISTRY_SUMMARY, types: detailTypes },
        }
      ),
      WIDTH,
      900
    );
    const values = ctx.texts.map((text) => text.value);
    for (const heading of ['ELEMENTS', 'PARAMETERS', 'PROVENANCE', 'SYSTEM PROMPT', 'USER INSTRUCTION']) {
      expect(values, `missing ${heading}`).toContain(heading);
    }
    // The user instruction is NAMED and not shown: it is composed per call, so
    // it belongs to a run. It must come before the potentially huge system
    // prompt instead of being buried after an excerpt nobody can scroll past.
    expect(values.some((value) => value.includes('Open an LLM event in Runs'))).toBe(true);
    expect(values.indexOf('USER INSTRUCTION')).toBeLessThan(values.indexOf('SYSTEM PROMPT'));
    expect(values).toContain('You are a helper.');
    expect(values).toContain('L1 Molecule · #7 · v2 · 2 successes · 0 failures');
    // Elements and provenance are facts, not stored prompt text: only the
    // prompt keeps the code face.
    expect(ctx.texts.find((text) => text.value === 'Read file')!.options?.mono).toBeUndefined();
    expect(ctx.texts.find((text) => text.value === 'You are a helper.')!.options?.mono).toBe(true);
    expect(values).toContain('Read file');

    // Empty type-level parameters say what their emptiness MEANS; a raw `{}`
    // made an ordinary default look like missing or broken data.
    expect(values).toContain(I18N_CATALOGS.en['registry.detailNoParams']);
    expect(values).not.toContain('{}');

    // Provenance carries the latest archived change, not creation alone.
    expect(values).toContain([
      `Created · seed · ${new Date('2026-08-14T00:00:00.000Z').toLocaleString('en', { dateStyle: 'long', timeStyle: 'short' })}`,
      `Last changed · curriculum · ${new Date('2026-08-15T10:00:00.000Z').toLocaleString('en', { dateStyle: 'long', timeStyle: 'short' })}`,
      'Reason · Tighten the evidence contract',
      '1 archived version',
    ].join('\n'));
  });

  it('shows non-empty parameters as readable values', () => {
    const ctx = createRecordingCtx();
    const configured = makeRegistryType('Configured', {
      params: { maxTokens: 2048, temperature: 0.2 },
    });
    drawRegistry(
      ctx,
      makeSnapshot(
        { view: 'registry', selectedRegistryAtom: configured.name },
        {
          registries: [REGISTRY_SUMMARY],
          registry: { registry: REGISTRY_SUMMARY, types: [configured] },
        }
      ),
      WIDTH,
      900
    );
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain('Max tokens  ·  2,048');
    expect(values).toContain('Temperature  ·  0.2');
    expect(values).not.toContain(JSON.stringify(configured.params, null, 2));
  });

  it('scrolls a long system prompt inside the detail pane', () => {
    const ctx = createRecordingCtx();
    const longTypes = [
      makeRegistryType('Verbose', { systemPrompt: 'x'.repeat(5001) }),
    ];
    drawRegistry(
      ctx,
      makeSnapshot(
        { view: 'registry', selectedRegistryAtom: 'Verbose' },
        { registries: [REGISTRY_SUMMARY], registry: { registry: REGISTRY_SUMMARY, types: longTypes } }
      ),
      WIDTH,
      HEIGHT
    );
    expect(ctx.detailScrollMax).toBeGreaterThan(0);
    // The detail bounds cover the right panel rect the wheel router checks.
    const leftWidth = Math.min(560, WIDTH * 0.45);
    const rightX = 10 + leftWidth + 10;
    expect(ctx.detailBounds).not.toBeNull();
    expect(ctx.detailBounds!.x).toBe(rightX);
    const paneTop = GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap;
    expect(ctx.detailBounds!.y).toBe(paneTop);
    expect(ctx.detailBounds!.width).toBe(WIDTH - rightX - 10);
    expect(ctx.detailBounds!.height).toBe(HEIGHT - paneTop - 10);
    expect(ctx.texts.map((text) => text.value)).toContain(
      'Preview limited to 5000 of 5001 characters.'
    );
    // One atom fits the list, so the only edge-cue pair is the detail pane's.
    expect(overflowPanes(ctx.root).length).toBe(1);
  });

  it('shows the ordinary single store as named information, not an action', () => {
    const ctx = createRecordingCtx();
    drawRegistry(ctx, makeSnapshot({ view: 'registry' }, data), WIDTH, 900);
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain('REGISTRY STORE');
    expect(values).toContain('store.db · 13 agents');
    expect(ctx.buttons.some((button) => button.id.startsWith('registry.select.'))).toBe(false);
    expect(ctx.tooltips.map((tip) => tip.text)).toContain('store.db');
  });

  it('wraps every store choice and measures the complete visible label', () => {
    const registries = Array.from({ length: 5 }, (_, index): RegistrySummary => ({
      id: `archive-${index}`,
      label: `archive-${index}`,
      path: `/stores/archive-${index}.db`,
      exists: true,
      counts: { 1: index + 1, 2: 0, 3: 0, total: index + 1 },
    }));
    const ctx = createRecordingCtx();
    drawRegistry(
      ctx,
      makeSnapshot(
        { view: 'registry', selectedRegistryId: registries[0]!.id },
        { registries, registry: { registry: registries[0]!, types: [types[0]!] } }
      ),
      WIDTH,
      900
    );
    const selectors = ctx.buttons.filter((button) => button.id.startsWith('registry.select.'));
    expect(selectors).toHaveLength(registries.length);
    expect(selectors.every((button) => !button.label.includes('…'))).toBe(true);
    expect(selectors[0]!.label).toBe('archive-0.db · 1 agent');
    expect(ctx.tooltips.map((tip) => tip.text)).toEqual(
      expect.arrayContaining(registries.map((registry) => registry.path))
    );
  });

  it('keeps an unbounded list of long store choices reachable in the shared pane', () => {
    const registries = Array.from({ length: 20 }, (_, index): RegistrySummary => ({
      id: `regional-archive-${index}`,
      label: `regional-archive-${index}`,
      path: `/stores/region-with-a-deliberately-long-name-${index}.db`,
      exists: true,
      counts: { 1: 1, 2: 0, 3: 0, total: 1 },
    }));
    const dataWithManyStores = {
      registries,
      registry: { registry: registries[0]!, types: [types[0]!] },
    };
    const lastSelector = `registry.select.${registries.at(-1)!.id}`;
    const unscrolled = createRecordingCtx();
    drawRegistry(
      unscrolled,
      makeSnapshot(
        { view: 'registry', selectedRegistryId: registries[0]!.id },
        dataWithManyStores
      ),
      WIDTH,
      HEIGHT
    );
    expect(unscrolled.scrollMax.registry).toBeGreaterThan(0);
    expect(unscrolled.buttons.some((button) => button.id === lastSelector)).toBe(false);

    const scrolled = createRecordingCtx();
    drawRegistry(
      scrolled,
      makeSnapshot(
        {
          view: 'registry',
          selectedRegistryId: registries[0]!.id,
          scrollY: { ...makeState().scrollY, registry: unscrolled.scrollMax.registry! },
        },
        dataWithManyStores
      ),
      WIDTH,
      HEIGHT
    );
    expect(scrolled.buttons.some((button) => button.id === lastSelector)).toBe(true);
    expect(scrolled.buttons.some((button) => button.id === 'registry.atom.Molecule0')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Skills view
// ---------------------------------------------------------------------------

describe('drawSkills scrolling honesty and search', () => {
  const WIDTH = 1280;
  const HEIGHT = 420;
  const skills = Array.from({ length: 24 }, (_, index) => makeSkill(`skill-${index}`));
  const data = {
    skillNamespaces: [{ l1Name: 'ammonia-atom-id', l1Label: 'Ammonia', count: skills.length }],
    skillsByNamespace: { 'ammonia-atom-id': skills },
  };

  it('identifies both execution kinds with an icon tooltip and accessible row name', () => {
    const ctx = createRecordingCtx();
    const pair = [makeSkill('guided', { kind: 'llm' }), makeSkill('compiled', { kind: 'script' })];
    drawSkills(ctx, makeSnapshot({ view: 'skills' }, {
      ...data, skillsByNamespace: { 'ammonia-atom-id': pair },
    }), WIDTH, HEIGHT);
    expect(ctx.tooltips.map(tip => tip.text)).toEqual([
      I18N_CATALOGS.en['skill.kind.llm'], I18N_CATALOGS.en['skill.kind.script'],
    ]);
    for (const [index, skill] of pair.entries()) {
      const row = ctx.metrics.hitTargets.find(target => target.id.endsWith(`::${skill.id}`))!;
      expect(row.label).toContain(ctx.tooltips[index]!.text);
      const tip = ctx.tooltips[index]!;
      expect(tip.x).toBeGreaterThan(row.x);
      expect(tip.x + tip.width).toBeLessThanOrEqual(row.x + row.width);
    }
  });

  it('names the kind and counters in words and keeps detail text inside one reading measure', () => {
    const ctx = createRecordingCtx();
    const selected = makeSkill('guided', { kind: 'llm', successes: 1, failures: 2, body: 'word '.repeat(400) });
    drawSkills(ctx, makeSnapshot({ view: 'skills' }, { ...data, skillDetail: selected }), 2400, HEIGHT);
    const values = ctx.texts.map(text => text.value);
    expect(values).toContain(`${I18N_CATALOGS.en['skill.kind.llm']} · 1 success · 2 failures`);
    expect(values.some(value => value.startsWith('llm ·'))).toBe(false);
    // The body is named, like every section of the agent pane.
    expect(values).toContain(I18N_CATALOGS.en['skill.body.recipe']!.toUpperCase());
    for (const value of [selected.description, selected.body!, `${I18N_CATALOGS.en['skill.kind.llm']} · 1 success · 2 failures`]) {
      expect(ctx.texts.find(text => text.value === value)?.options?.width).toBe(DETAIL_MEASURE);
    }
    // The row keeps the shorthand; its accessible name spells it out.
    const row = ctx.metrics.hitTargets.find(target => target.id.endsWith('::skill-0'))!;
    expect(row.label).toContain('1 success · 0 failures');
  });

  it('reports list overflow through scrollMax.skills', () => {
    const ctx = createRecordingCtx();
    drawSkills(ctx, makeSnapshot({ view: 'skills' }, data), WIDTH, HEIGHT);
    expect(ctx.scrollMax.skills).toBeGreaterThan(0);
    expect(containersWithMask(ctx.root).length).toBeGreaterThan(0);
    // The overflowing namespace list advertises itself with the shared edge cues.
    expect(overflowPanes(ctx.root).length).toBe(1);
  });

  it('scrolls a long skill body inside the masked detail pane', () => {
    const ctx = createRecordingCtx();
    drawSkills(
      ctx,
      makeSnapshot(
        { view: 'skills' },
        { ...data, skillDetail: makeSkill('verbose', { body: 'y'.repeat(6000) }) }
      ),
      WIDTH,
      HEIGHT
    );
    expect(ctx.detailScrollMax).toBeGreaterThan(0);
    const leftWidth = Math.min(560, WIDTH * 0.45);
    const rightX = leftWidth + 20;
    expect(ctx.detailBounds).not.toBeNull();
    expect(ctx.detailBounds!.x).toBe(rightX);
    expect(ctx.detailBounds!.width).toBe(WIDTH - rightX - 10);
    // Both the overflowing list and the long body get the shared edge cues.
    expect(overflowPanes(ctx.root).length).toBe(2);
  });

  it('says a selected recipe could not be read, instead of "select a skill"', () => {
    // A dangling skill reference — a recipe dropped, merged, or asked for
    // under an identity the registry fold has moved — is one pane's problem.
    // It is deliberately absent from the global error, so this pane is the
    // only place that can report it; showing the unselected prompt there
    // would read as "nothing is selected".
    const failed = createRecordingCtx();
    drawSkills(
      failed,
      makeSnapshot({ view: 'skills' }, { ...data, skillDetailFailed: true }),
      WIDTH,
      HEIGHT
    );
    const values = failed.texts.map((text) => text.value);
    expect(values).toContain(I18N_CATALOGS.en['pane.skillUnavailable']);
    expect(values).not.toContain(I18N_CATALOGS.en['pane.selectSkill']);

    const idle = createRecordingCtx();
    drawSkills(idle, makeSnapshot({ view: 'skills' }, data), WIDTH, HEIGHT);
    expect(idle.texts.map((text) => text.value)).toContain(
      I18N_CATALOGS.en['pane.selectSkill']
    );
  });

  it('filters on visible identity, never on hidden when_to_use text', () => {
    const ctx = createRecordingCtx();
    const pair = [
      makeSkill('replay-recorded-shell-probes'),
      makeSkill('recover-manifest-run', {
        whenToUse: 'replay the recorded probes when stdout varies',
      }),
    ];
    drawSkills(
      ctx,
      makeSnapshot(
        {
          view: 'skills',
          search: {
            run: '',
            registry: '',
            skills: 'replay',
            displayName: '',
          },
        },
        {
          skillNamespaces: [{ l1Name: 'ammonia-atom-id', l1Label: 'Ammonia', count: pair.length }],
          skillsByNamespace: { 'ammonia-atom-id': pair },
        }
      ),
      WIDTH,
      800
    );
    const ids = ctx.buttons.map((button) => button.id);
    expect(ids).toContain('skill.select.ammonia-atom-id::replay-recorded-shell-probes');
    expect(ids).not.toContain('skill.select.ammonia-atom-id::recover-manifest-run');
  });
});

// ---------------------------------------------------------------------------
// Burn-in view
// ---------------------------------------------------------------------------

describe('drawBurnin scroll, pagination and lifecycle columns', () => {
  const WIDTH = 1400;
  const rows = Array.from({ length: 120 }, (_, index) => makeBurninRow(index));
  const data = { burnin: { rows, csvPath: 'burnin.csv' } };

  it('reports no scroll in a tall window and a positive max in a short one', () => {
    setReducedMotionOverrideForTests(true);
    const tall = createRecordingCtx();
    drawBurnin(tall, makeSnapshot({ view: 'burnin' }, data), WIDTH, 1400);
    expect(tall.scrollMax.burnin).toBe(0);
    const firstFilter = tall.filterButtons[0];
    expect(firstFilter).toBeTruthy();
    expect(
      firstFilter!.parent.toGlobal({ x: firstFilter!.x, y: firstFilter!.y }).x
    ).toBe(viewFrame(WIDTH, 1400).innerX);

    // The table shrinks with the window (availableRows), so overflow starts
    // only once the fixed filter/stat/chart stack itself exceeds the height.
    const short = createRecordingCtx();
    drawBurnin(short, makeSnapshot({ view: 'burnin' }, data), WIDTH, 360);
    expect(short.scrollMax.burnin).toBeGreaterThan(0);
  });

  it('keeps pagination independent of wheel scroll', () => {
    setReducedMotionOverrideForTests(true);
    const HEIGHT = 420;
    const rowIds = (ctx: RecordingCtx) =>
      ctx.metrics.hitTargets
        .filter((target) => target.id.startsWith('burnin.trace.'))
        .map((target) => target.id);

    const unscrolled = createRecordingCtx();
    drawBurnin(unscrolled, makeSnapshot({ view: 'burnin', burninPage: 2 }, data), WIDTH, HEIGHT);
    const scrolled = createRecordingCtx();
    drawBurnin(
      scrolled,
      makeSnapshot(
        {
          view: 'burnin',
          burninPage: 2,
          scrollY: { wit: 0, platform: 0, projects: 0, runs: 0, registry: 0, skills: 0, burnin: 500, docs: 0, admin: 0, journal: 0, ledger: 0, sentinel: 0, liveRuns: 0, announce: 0, settings: 0 },
        },
        data
      ),
      WIDTH,
      HEIGHT
    );
    expect(rowIds(unscrolled).length).toBeGreaterThan(0);
    expect(rowIds(scrolled)).toEqual(rowIds(unscrolled));
    const pageLabel = unscrolled.texts.find((text) => /^Page \d+ \/ \d+$/.test(text.value));
    expect(pageLabel?.value.startsWith('Page 2 /')).toBe(true);
  });

  it('renders compiler refusals and transport errors present in the rows', () => {
    setReducedMotionOverrideForTests(true);
    const lifecycleRows = [
      makeBurninRow(0, { refusals: 2, compileErrors: 3, taskId: 'lifecycle-task' }),
    ];
    const ctx = createRecordingCtx();
    drawBurnin(
      ctx,
      makeSnapshot({ view: 'burnin' }, { burnin: { rows: lifecycleRows, csvPath: 'b.csv' } }),
      WIDTH,
      1200
    );
    const lifecycle = ctx.texts.find((text) => text.value.includes('⛔2'));
    expect(lifecycle).toBeDefined();
    expect(lifecycle!.value).toContain('⚠3');
    // The table names its columns, and the symbols are spelled out on hover.
    const values = ctx.texts.map((text) => text.value);
    expect(values).toEqual(expect.arrayContaining([
      I18N_CATALOGS.en['burnin.rowsTitle'], I18N_CATALOGS.en['burnin.costDuration'], I18N_CATALOGS.en['burnin.lifecycle'],
    ]));
    const legend = ctx.tooltips.find((tooltip) => tooltip.text.includes('⛔2'));
    expect(legend?.text).toContain(I18N_CATALOGS.en['burnin.metric.refusals']);
    expect(legend?.text).toContain(I18N_CATALOGS.en['burnin.metric.compileErrors']);
    const taskId = ctx.texts.find((text) => text.value === 'lifecycle-task')!;
    expect((taskId.options as { singleLine: boolean }).singleLine).toBe(true);
    expect(ctx.tooltips.some((tooltip) => tooltip.text === 'lifecycle-task')).toBe(true);
  });

  it('exposes the chart and every plotted run to hit testing', () => {
    setReducedMotionOverrideForTests(true);
    const ctx = createRecordingCtx();
    drawBurnin(ctx, makeSnapshot({ view: 'burnin' }, data), WIDTH, 1400);
    const ids = ctx.metrics.hitTargets.map((target) => target.id);
    expect(ids).toContain('burnin.chart');
    expect(ids.filter((id) => id.startsWith('burnin.point.')).length).toBe(rows.length);
    // The interactive chart now lives inside the masked scroll pane.
    expect(findByCursor(ctx.root, 'crosshair')).toBeDefined();
  });

  it('masks the scrolled content under one pane and pins the pager to the viewport', () => {
    setReducedMotionOverrideForTests(true);
    const HEIGHT = 420;
    const SCROLL = 13;
    const ctx = createRecordingCtx();
    drawBurnin(
      ctx,
      makeSnapshot(
        {
          view: 'burnin',
          scrollY: { wit: 0, platform: 0, projects: 0, runs: 0, registry: 0, skills: 0, burnin: SCROLL, docs: 0, admin: 0, journal: 0, ledger: 0, sentinel: 0, liveRuns: 0, announce: 0, settings: 0 },
        },
        data
      ),
      WIDTH,
      HEIGHT
    );
    // One masked pane owns filters, stats, chart and table rows; the pane
    // applies the wheel offset to its content layer so scrolled rows clip at
    // the pane rect instead of sliding over the header or under the pager.
    const masked = containersWithMask(ctx.root);
    expect(masked.length).toBe(1);
    const content = masked[0]!.children[0] as Container;
    expect(content.position.y).toBe(-SCROLL);
    expect(ctx.scrollMax.burnin).toBeGreaterThan(0);
    expect(overflowPanes(ctx.root).length).toBe(1);
    // The pager never scrolls: viewport coordinates regardless of the wheel.
    const next = ctx.buttons.find((button) => button.id === 'burnin.page.next');
    expect(next).toBeDefined();
    expect(next!.y).toBe(HEIGHT - 34);
    const pageLabel = ctx.texts.find((text) => /^Page \d+ \/ \d+$/.test(text.value));
    expect(pageLabel).toBeDefined();
    expect(pageLabel!.y).toBe(HEIGHT - 26);
    // A tall window has nothing to scroll and therefore no edge cues.
    const tall = createRecordingCtx();
    drawBurnin(tall, makeSnapshot({ view: 'burnin' }, data), WIDTH, 1400);
    expect(overflowPanes(tall.root).length).toBe(0);
  });

  it('draws the same widgets under reduced motion', () => {
    setReducedMotionOverrideForTests(false);
    const animated = createRecordingCtx();
    drawBurnin(animated, makeSnapshot({ view: 'burnin' }, data), WIDTH, 1400);
    setReducedMotionOverrideForTests(true);
    const reduced = createRecordingCtx();
    drawBurnin(reduced, makeSnapshot({ view: 'burnin' }, data), WIDTH, 1400);
    // Tiles record the band they were drawn into; two contexts build two
    // bands, so compare what the tiles SAY, not where they hang.
    const tileCopy = (tiles: typeof reduced.statCards) =>
      tiles.map((tile) => ({ id: tile.id, label: tile.label, value: tile.value }));
    expect(tileCopy(reduced.statCards)).toEqual(tileCopy(animated.statCards));
    expect(reduced.metrics.hitTargets.map((target) => target.id)).toEqual(
      animated.metrics.hitTargets.map((target) => target.id)
    );
  });
});

// ---------------------------------------------------------------------------
// Arrival gate
// ---------------------------------------------------------------------------

describe('drawWelcome gate', () => {
  it('centers a catalog Continue control below the viewport midpoint', () => {
    const WIDTH = 1280;
    const HEIGHT = 800;
    const ctx = createRecordingCtx();
    drawWelcome(ctx, makeSnapshot(), WIDTH, HEIGHT);
    const button = ctx.buttons.find((item) => item.id === 'welcome.continue');
    expect(button).toBeTruthy();
    expect(button!.label).toBe(I18N_CATALOGS.en['welcome.continue']);
    const layout = welcomeLayout(WIDTH, HEIGHT);
    expect(button!.x).toBe(layout.buttonX);
    expect(button!.y).toBe(layout.buttonY);
    expect(button!.y).toBeGreaterThan(HEIGHT / 2);
    expect(button!.x + button!.width / 2).toBe(WIDTH / 2);
    expect(ctx.tickers.length).toBeGreaterThan(0);
    expect(ctx.markRoot.children.length).toBe(1);
    expect(ctx.root.children.length).toBeGreaterThan(0);
    const tagline = ctx.texts.find((text) => text.value === I18N_CATALOGS.en['welcome.tagline']);
    expect(tagline).toBeTruthy();
    expect(tagline!.x).toBe(layout.copyX);
    expect(tagline!.y).toBe(layout.copyY);
    expect(layout.copyY).toBe(layout.sliderY);
    expect(layout.buttonY).toBeGreaterThan(layout.copyY + layout.copyHeight);
    expect(layout.sliderY).toBeGreaterThan(HEIGHT / 2);
    expect(WELCOME_SHOW_INSPECT).toBe(false);
    const version = ctx.texts.find((text) => text.value === 'v9.8.7');
    expect(version).toBeTruthy();
    expect(version!.x).toBe(layout.versionX);
    expect(version!.y).toBe(layout.versionY);
    expect(version!.options).toMatchObject({ size: 11, mono: true, alpha: 0.8 });
    // The pitch sentence is full-strength text, not a muted caption.
    expect(tagline!.options).toMatchObject({ size: 14, color: GPU_COLORS.text });
    expect(tagline!.options?.alpha).toBeUndefined();
    // Inspect knobs stay implemented, but the public gate does not mount them.
    expect(ctx.metrics.hitTargets.find((target) => target.id === 'welcome.turn')).toBeUndefined();
    expect(ctx.metrics.hitTargets.find((target) => target.id === 'welcome.bead')).toBeUndefined();
  });

  it('keeps the button on-screen while the mark grows with the viewport', () => {
    const short = welcomeLayout(800, 480);
    const compact = welcomeLayout(800, 600);
    const wide = welcomeLayout(1920, 1080);
    expect(wide.scale).toBeGreaterThan(compact.scale);
    expect(compact.scale).toBeGreaterThan(short.scale);
    expect(compact.buttonY + compact.buttonHeight).toBeLessThan(600);
    expect(wide.buttonY + wide.buttonHeight).toBeLessThan(1080);
    expect(compact.copyY + compact.copyHeight).toBeLessThan(compact.buttonY);
    expect(compact.buttonY + compact.buttonHeight)
      .toBeLessThan(compact.versionY - compact.versionHeight);
    expect(
      compact.versionY - compact.versionHeight - compact.buttonY - compact.buttonHeight
    ).toBeGreaterThanOrEqual(10);
    expect(compact.versionY).toBeLessThan(600);
    expect(wide.buttonY + wide.buttonHeight)
      .toBeLessThan(wide.versionY - wide.versionHeight);
    expect(wide.versionY).toBeLessThan(1080);
    expect(short.buttonY + short.buttonHeight)
      .toBeLessThan(short.versionY - short.versionHeight);
    expect(short.versionY).toBeLessThan(480);
    expect(compact.beadY).toBe(compact.sliderY);
    expect(compact.markX + 14).toBe(400);
    expect(compact.markY + 14).toBe(300);
  });
});

// ---------------------------------------------------------------------------
// Brand mark layering
// ---------------------------------------------------------------------------

describe('attachAtomaMark glass layering', () => {
  it('moves and scales one retained crystal through an interpolated placement', () => {
    expect(interpolateAtomaMarkPlacement(
      { x: 20, y: 30, visualScale: 3.2 },
      { x: 80, y: 70, visualScale: 1.8 },
      0.5
    )).toEqual({ x: 50, y: 50, visualScale: 2.5 });

    const parent = new Container();
    const mark = attachAtomaMark(parent, () => {}, 20, 30, 3.2);
    const crystal = mark.container.children[0] as Container;
    const initialCrystalScale = crystal.scale.x;
    mark.setPlacement(50, 50, 2.5);

    expect(mark.container.position).toMatchObject({ x: 50, y: 50 });
    expect(crystal.scale.x).toBeCloseTo(initialCrystalScale * 2.5 / 3.2, 8);
    expect(parent.children).toContain(mark.container);
    mark.destroy();
  });

  it('paints the bead between the far walls and the near glass, clipped to the crystal', () => {
    // The defect this pins: with the bead painted LAST it sat on top of the
    // near faces at any size, and blown up to the arrival gate it read as a
    // sticker on the outside of the crystal rather than a light inside it.
    // The shell is a MESH; in the headless test environment its shader cannot
    // compile (no canvas to probe), so the shell layers sit as EMPTY
    // placeholders — the layer ORDER is the structure this test pins, and it
    // holds whether or not a real adapter dropped the meshes into them.
    const parent = new Container();
    const tickers: ((ticker: Ticker) => void)[] = [];
    const mark = attachAtomaMark(parent, (callback) => tickers.push(callback), 0, 0, 8);
    const crystal = mark.container.children[0] as Container;
    // The far shell and the bead now live inside 'mark-behind-glass', which the
    // refraction pass renders into its own texture. Grouping them changed the
    // DEPTH of these nodes, never their order — so the order is still what this
    // asserts, flattened so the structure may keep evolving under it.
    const flatten = (node: Container): string[] =>
      node.children.flatMap((child) => [
        child.label,
        ...(child instanceof Container ? flatten(child) : []),
      ]);
    const labels = flatten(crystal);
    const layer = (label: string) => labels.indexOf(label);

    expect(layer('mark-behind-glass')).toBeGreaterThanOrEqual(0);
    expect(layer('mark-shell-back-layer')).toBeGreaterThanOrEqual(0);
    expect(layer('mark-interior')).toBeGreaterThan(layer('mark-shell-back-layer'));
    expect(layer('mark-shell-mid-layer')).toBeGreaterThan(layer('mark-interior'));
    expect(layer('mark-shell-front-layer')).toBeGreaterThan(layer('mark-shell-mid-layer'));
    // No 'mark-edges' layer: facet outlines were removed — a stroke around
    // every triangle read as a wireframe border on the crystal.
    expect(layer('mark-edges')).toBe(-1);
    expect(layer('mark-glass-glow')).toBeGreaterThan(layer('mark-shell-front-layer'));
    // No Pixi floor disc: lantern light is written to the far-field sample
    // the aurora mesh reads. A coloured ellipse under the gem read as
    // a ground plane, which is the opposite of a wall facing the camera.
    expect(layer('mark-rear-light')).toBe(-1);

    const behind = crystal.children.find(
      (child) => child.label === 'mark-behind-glass'
    ) as Container;
    const interior = behind.children.find(
      (child) => child.label === 'mark-interior'
    ) as Container;
    // Masked, so the bead and its light pool cannot spill past the outline.
    expect(interior.mask).toBeTruthy();
    // The offscreen capture scales `behind` independently of the page. Its
    // silhouette must inherit that same transform, including during motion.
    expect((interior.mask as Container).parent).toBe(behind);
    expect(interior.children.map((child) => child.label))
      .toEqual(['mark-core']);
    const glassGlow = crystal.children.find(
      (child) => child.label === 'mark-glass-glow'
    ) as Container;
    expect(glassGlow.mask).toBeTruthy();
    expect(glassGlow.children.map((child) => child.label))
      .toEqual(['mark-transmitted-light', 'mark-transmitted-core']);
  });

  it('centres one enlarged crystal across the overview rail above navigation', () => {
    // The nominal 28px box is NOT the visible bound: the projected hull reaches
    // further at some turns, so measure a full turn before asserting clearance.
    let halfWidth = 0;
    let halfHeight = 0;
    for (let step = 0; step < 360; step += 1) {
      for (const point of buildAtomaMarkFrame(step * 40).silhouette) {
        halfWidth = Math.max(halfWidth, Math.abs(point.x - ATOMA_MARK_LOCAL_CENTER));
        halfHeight = Math.max(halfHeight, Math.abs(point.y - ATOMA_MARK_LOCAL_CENTER));
      }
    }
    expect(GPU_LAYOUT.headerHeight).toBe(48);
    expect(ATOMA_MARK_OVERVIEW_RAIL_SCALE).toBeGreaterThan(ATOMA_MARK_HEADER_SCALE);
    expect(ATOMA_MARK_OVERVIEW_RAIL_SCALE).toBeLessThan(ATOMA_MARK_ENV_MIN_SCALE);
    expect(ATOMA_MARK_OVERVIEW_RAIL_SCALE).toBeGreaterThanOrEqual(5.5);

    for (const width of [GPU_LAYOUT.sidebarMinWidth, 180, GPU_LAYOUT.sidebarWidth]) {
      const layout = overviewRailChromeLayout(width);
      const centreX = layout.crystal.x + layout.crystal.width / 2;
      const centreY = layout.crystal.y + layout.crystal.height / 2;
      expect(centreX).toBe(width / 2);
      expect(centreX - halfWidth * layout.crystalScale).toBeGreaterThanOrEqual(8);
      expect(centreX + halfWidth * layout.crystalScale).toBeLessThanOrEqual(width - 8);
      expect(centreY - halfHeight * layout.crystalScale).toBeGreaterThanOrEqual(0);
      const rows = sidebarLayout(visibleViews(null), Number.POSITIVE_INFINITY, layout.navigationTop);
      expect(layout.crystal.y + layout.crystal.height + 8).toBeLessThanOrEqual(rows[0]!.y);
      if (width === GPU_LAYOUT.sidebarWidth) {
        // Keep a visible ring of empty rail throughout the full turn.
        expect(centreX - halfWidth * layout.crystalScale).toBeGreaterThanOrEqual(24);
        expect(centreY - halfHeight * layout.crystalScale).toBeGreaterThanOrEqual(12);
        expect(rows[0]!.y - (centreY + halfHeight * layout.crystalScale)).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('captures scene reflections only on the hero mark, never by redrawing in-app cards', () => {
    expect(ATOMA_MARK_ENV_MIN_SCALE).toBeGreaterThan(ATOMA_MARK_HEADER_SCALE);
    const source = readFileSync(
      resolve('src/viz/client-gl/renderer/atoma-mark.ts'),
      'utf8'
    );
    expect(source).toContain('container.visible = false');
    expect(source).toContain('visualScale < ATOMA_MARK_ENV_MIN_SCALE');
    expect(source).toContain('shell.setEnv');
    expect(source).toContain('mark-cursor-echo');
    expect(source).toContain('paintCursorEcho');
    expect(source).toContain('pointerClip');
    expect(source.match(/getBoundingClientRect\(/g)).toHaveLength(1);
    expect(source).toContain('const projection = renderer && (pointer?.active ||');
  });

  it('does not overlay a transmitted disc once the shell can draw it', () => {
    // The turn film showed a circular sticker on every pose. The front glass
    // already samples the bead out of the backdrop; an additive disc after it
    // is a second copy on the OUTSIDE of the crystal. Hidden when a mesh
    // compiled; kept for the headless fallback that has no shader.
    const source = readFileSync(
      resolve(import.meta.dirname, '../src/viz/client-gl/renderer/atoma-mark.ts'),
      'utf8'
    );
    expect(source).toContain('if (shell) glassGlow.visible = false');
    expect(source).toContain('behind.visible = false');
    expect(source).toContain(
      'shell?.update(frame, { beadVisible, lamp, pointerClip, coreGain: shellGain })'
    );
    expect(source).toContain('pointerLampForLocal');
    expect(source).toContain('bobPx');
    const paintStart = source.indexOf('const paint = ');
    const paint = source.slice(
      paintStart,
      source.indexOf('const elapsedForPaint', paintStart)
    );
    expect(paint.indexOf('container.y')).toBeGreaterThan(-1);
    expect(paint.indexOf('container.y')).toBeLessThan(paint.indexOf('pointerLampForLocal'));
    expect(source).toContain('writeMarkFieldLight');
    expect(source).toContain('clearMarkFieldLight');
    expect(source).toContain('collectPointerFieldSpills');
    expect(source).toContain('readPointerLight');
    expect(source).toContain('markHaloMinPx');
    expect(source).not.toContain('mark-rear-light');
    // A Pixi ellipse under the gem is a floor. Lantern light lives on the
    // aurora field; this file must not paint a disc in the foreground.
    expect(source).not.toMatch(/\.ellipse\(/);
  });

  it('animates one crystal per attach and still ticks under reduced motion', () => {
    const parent = new Container();
    const moving: ((ticker: Ticker) => void)[] = [];
    attachAtomaMark(parent, (callback) => moving.push(callback), 0, 0);
    expect(moving).toHaveLength(1);

    setReducedMotionOverrideForTests(true);
    const still: ((ticker: Ticker) => void)[] = [];
    attachAtomaMark(parent, (callback) => still.push(callback), 0, 0);
    // Reduced motion freezes the turn at t=0 but must keep ticking so the
    // welcome inspect knobs (pinned pose, bead checkbox) can still drive it.
    expect(still).toHaveLength(1);
    expect(parent.children).toHaveLength(2);
  });

  it('returns a retainable handle: resume re-parents and re-ticks, destroy is terminal', () => {
    // The leak this pins: renderScene rebuilds the scene on every render, and
    // an attach-per-render mark leaked its render textures, geometries and
    // shader (Mesh.destroy only NULLS those references; WebGPU GC is pinned
    // off). The renderer now retains ONE handle and resumes it across
    // rebuilds, destroying it properly only when the attach key changes.
    const parent = new Container();
    const tickers: ((ticker: Ticker) => void)[] = [];
    const mark = attachAtomaMark(parent, (callback) => tickers.push(callback), 0, 0);
    expect(mark.retained).toContain(mark.container);
    expect(parent.children).toContain(mark.container);

    // A scene rebuild detaches children and clears every ticker.
    parent.removeChildren();
    const resumed: ((ticker: Ticker) => void)[] = [];
    mark.resume(parent, (callback) => resumed.push(callback));
    expect(parent.children).toContain(mark.container);
    expect(resumed).toHaveLength(1);
    // Same paint callback, not a second animation on the same crystal.
    expect(resumed[0]).toBe(tickers[0]);

    mark.destroy();
    expect(mark.container.destroyed).toBe(true);
    mark.destroy();
    mark.resume(parent, (callback) => resumed.push(callback));
    expect(resumed).toHaveLength(1);
  });

  it('hides the interior bead when the inspect flag is off', () => {
    const parent = new Container();
    const tickers: ((ticker: Ticker) => void)[] = [];
    attachAtomaMark(parent, (callback) => tickers.push(callback), 0, 0);
    const flatten = (node: Container): Container[] =>
      node.children.flatMap((child) =>
        child instanceof Container ? [child, ...flatten(child)] : []
      );
    const core = flatten(parent).find((child) => child.label === 'mark-core');
    expect(core).toBeTruthy();
    expect(core!.visible).toBe(true);
    setMarkBeadVisible(false);
    tickers[0]!({ deltaMS: 16 } as Ticker);
    expect(core!.visible).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The run prompt's guidance, inside Projects
//
// There is no Launch view any more: a tab that could only DESCRIBE how to
// phrase a goal, beside a Projects tab that actually starts runs, split one
// job over two places. These tests hold the guidance to the properties the
// Launch view was measured against — measured (not estimated) layout, honest
// scroll, a backdrop drawn into a reserved z-slot — now that it renders in
// the form that owns the input.
// ---------------------------------------------------------------------------

const GUIDANCE_PROJECT_ID = '3c584a3c-933d-4488-ac44-4cdcc8e66f31';

describe('the run progress panel', () => {
  it.each([350, 1120])('keeps split diff rows aligned when one side wraps at width %i', width => {
    const run = makeRun([makeLlmEvent('edit', { kind: 'tool', name: 'edit_file', args: {
      path: 'app.js', old_string: `const label = "${'long code '.repeat(12)}";\nreturn shared;`,
      new_string: 'const label = "short";\nreturn shared;',
    }, result: { ok: true } })]);
    const ctx = createRecordingCtx();
    drawRunActivity(ctx, makeSnapshot({ runActivityOpen: true, runActivityFile: 'app.js' }, { run }), 0, 0, width, 3000);
    const code = ctx.texts.filter(text => (text.options as { mono?: boolean }).mono);
    expect(code.every(text => !text.value.includes('…'))).toBe(true);
    const tail = code.filter(text => text.value.startsWith('return'));
    expect(tail).toHaveLength(2);
    expect(tail[0]!.y).toBe(tail[1]!.y);
    expect(tail[0]!.x).toBeLessThan(tail[1]!.x);
    expect(ctx.texts.filter(text => text.value === 'Before' || text.value === 'After')).toHaveLength(2);
  });

  it('keeps the last line of a full diff reachable while drawing only visible rows, and collapses it', () => {
    const content = Array.from({ length: 2000 }, (_, i) => `const line${i} = ${i};`).join('\n');
    const run = makeRun([makeLlmEvent('long-edit', { kind: 'tool', name: 'edit_file', args: {
      path: 'app.js', old_string: `${content}\nold final line`, new_string: `${content}\nnew final line`,
    }, result: { ok: true } })]);
    const snapshot = makeSnapshot({ runActivityOpen: true, runActivityFile: 'app.js' }, { run });
    const start = createRecordingCtx();
    drawRunActivity(start, snapshot, 0, 0, 1200, 600);
    expect(start.texts.length).toBeLessThan(150);
    expect(start.texts.some(text => text.value === 'new final line')).toBe(false);
    const end = createRecordingCtx();
    end.detailScrollY = start.detailScrollMax;
    drawRunActivity(end, snapshot, 0, 0, 1200, 600);
    expect(end.texts.some(text => text.value === 'new final line')).toBe(true);
    expect(end.texts.some(text => text.value === 'old final line')).toBe(true);
    expect(end.texts.length).toBeLessThan(150);
    const closed = createRecordingCtx();
    drawRunActivity(closed, makeSnapshot({ runActivityOpen: true, runActivityFile: 'app.js',
      runActivityExpandedChanges: { 'long-edit': false } }, { run }), 0, 0, 1200, 600);
    expect(closed.texts.some(text => (text.options as { mono?: boolean }).mono)).toBe(false);
    expect(closed.buttons.some(button => button.id === 'activity.expand.long-edit')).toBe(true);
    expect(closed.detailScrollMax).toBe(0);
  });

  it('puts actionable files first and summarizes nested work without repeating the full brief', () => {
    const brief = 'Build a zero-dependency feature-flag service with persistent storage and a web interface.';
    const run = makeRun([
      makeLlmEvent('plan', { role: 'plan' }),
      makeLlmEvent('phase', { kind: 'branch', op: 'start', branchId: 'p1', label: brief }),
      makeLlmEvent('write', { kind: 'tool', name: 'write_file', branchId: 'p1', args: { path: 'server.js' }, result: { ok: true } }),
      makeLlmEvent('review', { role: 'validate-result', branchId: 'p1' }),
    ], { endedAt: '2026-01-01T00:10:00.000Z' });
    const ctx = createRecordingCtx();
    drawRunActivity(ctx, makeSnapshot({ runActivityOpen: true }, { run }), 0, 0, 1800, 600);
    expect(ctx.texts.some(text => text.value === '1 file updated')).toBe(true);
    expect(ctx.texts.some(text => text.value === brief || text.value === 'Overall run' || text.value === 'Phase ended')).toBe(false);
    const file = ctx.buttons.find(button => button.id === 'activity.file.server.js')!;
    const process = ctx.texts.find(text => text.value === 'What happened')!;
    expect(file.width).toBeGreaterThan(500);
    expect(file.x + file.width).toBeLessThan(process.x);
    expect(ctx.texts.some(text => text.value === 'View changes')).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'activity.close')).toBe(true);
  });

  it('keeps the narrow header and file cards whole instead of cutting their last words', () => {
    const run = makeRun([
      makeLlmEvent('write', { kind: 'tool', name: 'write_file', args: { path: 'server.js', content: 'x' }, result: { ok: true } }),
    ], { endedAt: '2026-01-01T00:10:00.000Z' });
    for (const width of [390, 1200]) {
      const ctx = createRecordingCtx();
      drawRunActivity(ctx, makeSnapshot({ runActivityOpen: true }, { run }), 0, 0, width, 600);
      const close = ctx.buttons.find(button => button.id === 'activity.close')!;
      expect(close.label).toBe(t('activity.fullTrace'));
      expect(close.width).toBeGreaterThanOrEqual(
        ctx.measureText(t('activity.fullTrace'), { size: 11, weight: '600' }) + 24 + BUTTON_ICON_SPACE);
      expect(close.x + close.width).toBeLessThanOrEqual(width - 16);
      expect(ctx.texts.some(text => text.value === 'View changes')).toBe(true);
    }
    const narrow = createRecordingCtx();
    drawRunActivity(narrow, makeSnapshot({ runActivityOpen: true }, { run }), 0, 0, 390, 600);
    const facts = narrow.texts.find(text => text.value.startsWith(t('activity.confirmedCount', { count: 1 })))!;
    expect(facts.value).not.toContain('…');
    expect((facts.options as { width?: number; singleLine?: boolean })).toMatchObject({ width: 390 - 32 });
    expect((facts.options as { singleLine?: boolean }).singleLine).toBeUndefined();
  });

  it('moves a change date under its button when narrow, and drops the page line and the event id line', () => {
    const run = makeRun([makeLlmEvent('edit', { kind: 'tool', name: 'edit_file',
      args: { path: 'app.js', old_string: 'a', new_string: 'b' }, result: { ok: true } })]);
    const draw = (width: number) => {
      const ctx = createRecordingCtx();
      drawRunActivity(ctx, makeSnapshot({ runActivityOpen: true, runActivityFile: 'app.js' }, { run }), 0, 0, width, 900);
      return ctx;
    };
    const wide = draw(1200);
    const wideHeader = wide.buttons.find(button => button.id === 'activity.collapse.edit')!;
    expect(wideHeader.label.endsWith(t('activity.diff.hide'))).toBe(true);
    const when = wideHeader.label.split(' · ')[1]!;
    const narrow = draw(300);
    const header = narrow.buttons.find(button => button.id === 'activity.collapse.edit')!;
    expect(header.label).not.toContain('…');
    expect(header.label).not.toContain(when);
    expect(header.label.endsWith(t('activity.diff.hide'))).toBe(true);
    const date = narrow.texts.find(text => text.value === when)!;
    expect(date.y).toBeGreaterThan(header.y);
    for (const ctx of [wide, narrow]) {
      expect(ctx.texts.some(text => text.value === t('activity.page', { page: 1, pages: 1 }))).toBe(false);
      expect(ctx.texts.some(text => text.value === t('activity.source', { id: 'edit' }))).toBe(false);
      expect(ctx.tooltips.some(tip => tip.text === t('activity.source', { id: 'edit' }))).toBe(true);
    }
  });

  it('prints file sizes in the unit a reader would use', () => {
    expect(formatFileSize(512, 'en')).toBe('512 B');
    expect(formatFileSize(3200, 'en')).toBe('3.1 KB');
    expect(formatFileSize(1284331, 'en')).toBe('1.2 MB');
    expect(formatFileSize(1024 * 1024 - 1, 'en')).toBe('1 MB');
  });

  it.each([390, 1200])('bounds the file list and keeps its last row reachable at width %i', width => {
    const run = makeRun(Array.from({ length: 300 }, (_, i) => makeLlmEvent(`write-${i}`, {
      kind: 'tool', name: 'write_file', args: { path: `src/file-${i}.ts`, content: 'export {};' }, result: { ok: true },
    })));
    const ctx = createRecordingCtx();
    const snapshot = makeSnapshot({ runActivityOpen: true }, { run });
    drawRunActivity(ctx, snapshot, 10, 100, width - 20, 500);
    expect(ctx.detailScrollMax).toBeGreaterThan(1000);
    expect(ctx.buttons.filter(button => button.id.startsWith('activity.file.')).length).toBeLessThan(15);
    expect(containersWithMask(ctx.root).length).toBeGreaterThan(0);
    const end = createRecordingCtx();
    end.detailScrollY = ctx.detailScrollMax;
    drawRunActivity(end, snapshot, 10, 100, width - 20, 500);
    expect(end.buttons.some(button => button.id === 'activity.file.src%2Ffile-0.ts')).toBe(true);
  });

  it('renders complete before/after changes from only the selected page and can return to the trace', () => {
    const run = makeRun(Array.from({ length: 12 }, (_, i) => makeLlmEvent(`edit-${i}`, {
      kind: 'tool', name: 'edit_file', args: { path: 'app.js', old_string: `before-${i}`, new_string: `after-${i}` }, result: { ok: true },
    })));
    const ctx = createRecordingCtx();
    drawRunActivity(ctx, makeSnapshot({ runActivityOpen: true, runActivityFile: 'app.js', runActivityPage: 1 }, { run }), 0, 0, 600, 2000);
    const before = ctx.texts.find(text => text.value === 'before-7')!;
    const after = ctx.texts.find(text => text.value === 'after-7')!;
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(before.y).toBe(after.y);
    expect(before.x).toBeLessThan(after.x);
    expect(before.options).toMatchObject({ mono: true, weight: '400' });
    expect(ctx.texts.some(text => text.value.includes('before-11'))).toBe(false);
    expect(ctx.buttons.some(button => button.id === 'event.edit-7')).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'activity.older')).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'activity.newer')).toBe(true);
  });
});

describe('the shared final result panel', () => {
  it.each([390, 1200])('offers a terminal on the result canvas at width %i', width => {
    const run = makeRun([], { result: { output: { answer: 'CLI delivered' } } });
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, {
      resultRun: run,
      preview: { availability: 'unavailable', reason: 'unsupported-deliverable', kind: null,
        state: 'stopped', generation: 0, source: 'delivered', snapshotAt: null,
        readyAt: null, expiresAt: null, errorCode: null, requestedHosts: [], allowedHosts: [], blockedHosts: [],
        terminalAvailable: true },
    }), 10, 100, width - 20, 600);
    const button = ctx.buttons.find(button => button.id === 'run.preview.terminal');
    expect(button).toBeDefined();
    expect(button!.x + button!.width).toBeLessThanOrEqual(width - 10);
  });
  it.each([390, 1200])('puts real files and the summary before optional technical evidence at width %i', width => {
    const run = makeRun([], { task: { description: 'LONG ORIGINAL REQUEST '.repeat(150) },
      result: { output: { files: ['claimed-only.svg'], probes: [{ cmd: 'python3 verify.py', exitCode: 0 }] },
        summary: 'Four original illustrations and production notes are ready.' } });
    const projectRun: VizProjectRun = { projectId: 'project', projectRunId: 'row', traceId: run.id,
      goal: run.task!.description!, status: 'delivered', costUsd: 0, durationS: 1, error: null,
      createdAt: run.startedAt, endedAt: run.endedAt!, publication: null,
      artifactManifest: { version: 1, source: 'workspace', totalBytes: 60,
        files: ['coastal_plate.svg', 'marsh_icon.svg', 'seagrass_icon.svg', 'reef_icon.svg', 'production_notes.md']
          .map(path => ({ path, size: 12, mode: '100644' as const, sha256: 'b'.repeat(64) })) } };
    const data = { resultRun: run, projectRuns: { project: [projectRun] } };
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, data), 10, 100, width - 20, 600);
    const fileButtons = ctx.buttons.filter(button => button.id.startsWith('result.file.'));
    expect(fileButtons).toHaveLength(5);
    expect(fileButtons.every(button => button.y < ctx.texts.find(text => text.value === run.result!.summary)!.y)).toBe(true);
    expect(fileButtons.every(button => button.x + button.width <= width - 44)).toBe(true);
    expect(ctx.texts.some(text => text.value.includes('LONG ORIGINAL REQUEST') || text.value.includes('verify.py'))).toBe(false);
    expect(ctx.buttons.some(button => button.id.includes('claimed-only'))).toBe(false);
    expect(ctx.buttons.some(button => button.id === 'result.download')).toBe(false);
    const expanded = createRecordingCtx();
    drawResultPanel(expanded, makeSnapshot({ resultRunId: run.id, resultDetailsOpen: true }, data), 10, 100, width - 20, 600);
    expect(expanded.texts.some(text => text.value.includes('LONG ORIGINAL REQUEST'))).toBe(true);
    expect(expanded.texts.some(text => text.value.includes('verify.py'))).toBe(true);
    expect(expanded.buttons.some(button => button.id === 'result.download')).toBe(true);
    expect(expanded.buttons.find(button => button.id === 'result.details')!.active).toBe(true);
  });

  describe('host-observed acceptance tests', () => {
    const observation = (overrides: Record<string, unknown>) => ({
      suiteDigest: 'a'.repeat(64), workspaceDigest: 'b'.repeat(64), status: 'failed', cause: 'ran',
      passed: 2, failed: 1, skipped: 0, requirement: 'requirement', details: 'details', ...overrides,
    });
    // Plan prose a model wrote, with Markdown, HTML and i18next syntax in it.
    const failedRequirement = 'refunds **x** <b> {{count}} $t(result.title)';
    const parentTests = [
      observation({ status: 'passed', failed: 0, requirement: 'PASSED REQUIREMENT', details: 'PASSED DETAILS' }),
      observation({ suiteDigest: 'c'.repeat(64), status: 'unavailable', cause: 'worker-missing', passed: 0, failed: 0,
        workspaceDigest: '', requirement: 'host could not run it', details: 'WORKER DETAILS' }),
      observation({ suiteDigest: 'd'.repeat(64), requirement: failedRequirement, details: '[{"title":"refunds","status":"fail' }),
    ];
    const run = makeRun([], { result: { output: 'The refund module is ready.', summary: 'Done.', parentTests } });

    it.each([390, 1200])('draws counts and open records verbatim below the answer at width %i', width => {
      const ctx = createRecordingCtx();
      drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run }), 10, 100, width - 20, 600);
      const values = ctx.texts.map(text => text.value);
      const heading = ctx.texts.find(text => text.value === t('result.tests.title'))!;
      expect(heading).toBeDefined();
      expect(heading.y).toBeGreaterThan(ctx.texts.find(text => text.value === 'The refund module is ready.')!.y);
      const counts = [t('result.tests.suitesFailed', { count: 1 }), t('result.tests.suitesUnavailable', { count: 1 }),
        t('result.tests.suitesPassed', { count: 1 })].join(' · ');
      expect(values).toContain(counts);
      expect(values).toContain(`${t('result.tests.status.failed')} · ${failedRequirement}`);
      expect(values).toContain(`${t('result.tests.status.unavailable')} · host could not run it`);
      expect(values).toContain(t('result.tests.cause.worker-missing'));
      expect(values.some(value => value.includes('PASSED REQUIREMENT'))).toBe(false);
      expect(values.some(value => value.includes('DETAILS') || value.includes('"title"'))).toBe(false);
      const contentWidth = Math.min(960, width - 20 - 44);
      const block = ctx.texts.filter(text => text.y >= heading.y);
      const drawnWidth = (text: RecordedText) => (text.options)?.width ?? Infinity;
      expect(block.every(text => text.x === 4 && drawnWidth(text) <= contentWidth)).toBe(true);
    });

    it('lists every record with digests and raw details in the technical details', () => {
      const ctx = createRecordingCtx();
      drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id, resultDetailsOpen: true }, { resultRun: run }), 10, 100, 1180, 600);
      const values = ctx.texts.map(text => text.value);
      expect(values).toContain(t('result.tests.records'));
      expect(values).toContain(`${t('result.tests.status.passed')} · PASSED REQUIREMENT`);
      expect(values).toContain(t('result.tests.digests', { suite: 'd'.repeat(12), workspace: 'b'.repeat(12) }));
      expect(values).toContain(t('result.tests.digests', { suite: 'c'.repeat(12), workspace: t('result.tests.notRecorded') }));
      expect(values).toContain('[{"title":"refunds","status":"fail');
      expect(values).toContain('WORKER DETAILS');
      expect(values.some(value => value.includes('PASSED DETAILS'))).toBe(false);
    });

    it('draws nothing for a result without records, and an unreadable line for a malformed field', () => {
      const none = createRecordingCtx();
      drawResultPanel(none, makeSnapshot({ resultRunId: run.id }, { resultRun: makeRun([], { result: { output: 'ok' } }) }), 10, 100, 1180, 600);
      expect(none.texts.some(text => text.value === t('result.tests.title'))).toBe(false);
      const malformed = createRecordingCtx();
      const broken = makeRun([], { result: { output: 'ok', parentTests: 'x' } });
      expect(() => drawResultPanel(malformed, makeSnapshot({ resultRunId: broken.id }, { resultRun: broken }), 10, 100, 1180, 600)).not.toThrow();
      expect(malformed.texts.some(text => text.value === t('result.tests.unreadable', { count: 1 }))).toBe(true);
    });
  });

  it('waits on a result with the loading crystal beside what is loading', () => {
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: 'not-yet-read' }, {}), 10, 100, 1180, 600);
    expect(ctx.texts.some(text => text.value === t('result.loading'))).toBe(true);
    const layer = findByLabel(ctx.root, 'loading-crystal');
    expect(layer && findByLabel(layer, 'loading-atoma-crystal')).toBeTruthy();
    expect(findByLabel(ctx.root, 'live-atoma-crystal')).toBeUndefined();
  });

  it('leads with the summary and moves its evidence block to the technical details', () => {
    const run = makeRun([], { result: { output: { files: ['index.html'], probes: [] },
      summary: 'The tracker is ready.\n== GROUND TRUTH ==\nsha256 0123abcd  index.html\nnode --test: 8 passed' } });
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run }), 10, 100, 1180, 600);
    expect(ctx.texts.some(text => text.value === 'The tracker is ready.')).toBe(true);
    expect(ctx.texts.some(text => /GROUND TRUTH|sha256/.test(text.value))).toBe(false);
    const expanded = createRecordingCtx();
    drawResultPanel(expanded, makeSnapshot({ resultRunId: run.id, resultDetailsOpen: true }, { resultRun: run }), 10, 100, 1180, 600);
    expect(expanded.texts.some(text => text.value === t('result.checks'))).toBe(true);
    expect(expanded.texts.some(text => text.value === 'sha256 0123abcd  index.html\nnode --test: 8 passed')).toBe(true);
    expect(expanded.texts.some(text => text.value.includes('GROUND TRUTH'))).toBe(false);
  });

  it('keeps a text answer written into the evidence block as the answer, and its files as project files', () => {
    // Production run 4e5c5c4b (2026-10-12): a tool-using review delivered text
    // with its file envelope, so the ranked answer sat after the marker.
    const run = makeRun([], { result: { output: { files: [], probes: [] },
      summary: 'Ranked review completed.\n== GROUND TRUTH ==\n## Cases\n1. **Currency symbol**: refused on line 2.' } });
    const projectRun: VizProjectRun = { projectId: 'project', projectRunId: 'row', traceId: run.id, goal: 'Review',
      status: 'delivered', costUsd: 0, durationS: 1, error: null, createdAt: run.startedAt, endedAt: run.endedAt!,
      publication: null, artifactManifest: { version: 1, source: 'workspace', delivery: 'text', totalBytes: 12,
        files: [{ path: 'budget.mjs', size: 12, mode: '100644' as const, sha256: 'b'.repeat(64) }] } };
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run, projectRuns: { project: [projectRun] } }), 10, 100, 1180, 600);
    const values = ctx.texts.map(text => text.value);
    expect(values).toContain(t('result.workspaceFiles', { count: 1 }));
    expect(values).not.toContain(t('result.files', { count: 1 }));
    expect(values).toContain(t('result.answer'));
    expect(values).toContain('Cases');
    expect(values).toContain('1. Currency symbol: refused on line 2.');
    expect(values.some(value => /GROUND TRUTH|\*\*|##/.test(value))).toBe(false);
  });

  it('offers the hosted application update on the accepted run\'s result page, only where it applies', () => {
    const run = makeRun([], { result: { output: 'ok', summary: 'Repaired the control page.' } });
    const projectRun: VizProjectRun = { projectId: GUIDANCE_PROJECT_ID, projectRunId: HOSTED_RUN_B, traceId: run.id, goal: 'Repair',
      status: 'delivered', costUsd: 0, durationS: 1, error: null, createdAt: run.startedAt, endedAt: run.endedAt!, publication: null };
    const draw = (overrides: Partial<NonNullable<GpuDataSnapshot['deploymentSettings']>> = {}, row = projectRun) => {
      const ctx = createRecordingCtx();
      drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run, projectRuns: { [GUIDANCE_PROJECT_ID]: [row] },
        deploymentSettings: { projectId: GUIDANCE_PROJECT_ID, hosting: hostedSummary(GUIDANCE_PROJECT_ID), saved: 'atoma', destination: 'atoma',
          canEdit: true, busy: false, status: 'idle', ...overrides } }), 10, 100, 1180, 900);
      return ctx;
    };
    const offered = draw();
    expect(offered.texts.some(text => text.value === t('hosting.offer.outdated'))).toBe(true);
    expect(offered.buttons.find(button => button.id === 'hosting.update')?.label).toBe(t('hosting.update'));
    const confirming = draw({ confirming: { action: 'update', runId: HOSTED_RUN_B, deploymentId: '22222222-2222-4222-8222-222222222222' } });
    expect(confirming.texts.some(text => text.value === t('hosting.confirm.update'))).toBe(true);
    expect(confirming.buttons.map(button => button.id)).toEqual(expect.arrayContaining(['hosting.confirm', 'hosting.cancel']));
    expect(confirming.buttons.some(button => button.id === 'hosting.update')).toBe(false);
    const member = draw({ canEdit: false });
    expect(member.texts.some(text => text.value === t('hosting.offer.askAdmin'))).toBe(true);
    expect(member.buttons.some(button => button.id.startsWith('hosting.'))).toBe(false);
    // Another run's page, or a project not hosted on Atoma, offers nothing.
    for (const quiet of [draw({}, { ...projectRun, projectRunId: HOSTED_RUN_A }), draw({ saved: 'none', destination: 'none' })]) {
      expect(quiet.texts.some(text => text.value === t('hosting.offer.outdated'))).toBe(false);
      expect(quiet.buttons.some(button => button.id.startsWith('hosting.'))).toBe(false);
    }
  });

  it('draws a Markdown answer as headings and paragraphs, not raw marks', () => {
    const run = makeRun([], { result: { output: '## Timetable\n\n| Task | Start |\n|---|---:|\n| A | 0 |\n\n- **E** finishes at 8', summary: 'Scheduled.' } });
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run }), 10, 100, 1180, 600);
    const values = ctx.texts.map(text => text.value);
    expect(values).toEqual(expect.arrayContaining(['Timetable', 'Task  ·  Start\nA  ·  0', '• E finishes at 8']));
    expect(values.some(value => /##|\*\*|\|---/.test(value))).toBe(false);
  });

  it.each([390, 1200])('shows the recorded answer with bounded scrolling at width %i', width => {
    const ctx = createRecordingCtx();
    const run = makeRun([], { result: { output: { answer: 'A paragraph.\n'.repeat(200) }, summary: 'Final reasoning.' } });
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run }), 10, 100, width - 20, 400);
    expect(ctx.texts.some(text => text.value.startsWith('A paragraph.'))).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'result.copy')).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'result.download')).toBe(false);
    expect(ctx.buttons.some(button => button.id === 'result.details')).toBe(true);
    expect(ctx.detailScrollMax).toBeGreaterThan(0);
    expect(ctx.detailBounds?.height).toBe(width < 600 ? 300 : 340);
    expect(containersWithMask(ctx.root).length).toBeGreaterThan(0);
  });

  it('does not flash a previous run’s answer while another result loads', () => {
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: 'new-run' }, {
      resultRun: makeRun([], { result: { output: 'OLD ANSWER' } }), resultFailed: true,
    }), 0, 0, 600, 500);
    expect(ctx.texts.some(text => text.value.includes('OLD ANSWER'))).toBe(false);
    expect(ctx.texts.some(text => text.value === t('result.unavailable'))).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'result.copy')).toBe(false);
  });

  it('labels partial work and does not invent an output from its summary', () => {
    const ctx = createRecordingCtx();
    const run = makeRun([], { result: { summary: 'Some work done.', unfinishedPhases: ['audit'] } });
    drawResultPanel(ctx, makeSnapshot({ resultRunId: run.id }, { resultRun: run }), 0, 0, 600, 500);
    expect(ctx.texts.some(text => text.value === t('result.notFinal'))).toBe(true);
    expect(ctx.texts.some(text => text.value === t('result.noOutput'))).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'result.copy')).toBe(false);
  });

  it('does not offer expired file bytes as an available preview', () => {
    const ctx = createRecordingCtx();
    drawResultPanel(ctx, makeSnapshot({ resultRunId: 'expired-trace' }, {
      resultRun: null, resultFailed: true,
      projectRuns: { project: [{ projectId: 'project', projectRunId: 'row', traceId: 'expired-trace',
        goal: 'A vector drawing', status: 'delivered', costUsd: 0, durationS: 1, error: null,
        createdAt: '2026-10-02T00:00:00Z', endedAt: '2026-10-02T00:00:01Z',
        bytesExpiredAt: '2026-10-03T00:00:00Z',
        publication: { status: 'published', repositoryUrl: 'https://github.com/example/drawing', commitSha: 'a'.repeat(40) },
        artifactManifest: { version: 1, source: 'workspace', totalBytes: 12,
          files: [{ path: 'plate.svg', size: 12, mode: '100644', sha256: 'b'.repeat(64) }] },
      }] },
    }), 0, 0, 600, 500);
    expect(ctx.buttons.some(button => button.id === 'result.file.plate.svg')).toBe(false);
    expect(ctx.texts.some(text => text.value === t('result.expired'))).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'result.copy')).toBe(false);
  });

  it('opens a result inside the project, independently of the selected Runs trace', () => {
    const project = guidanceProject();
    const run = makeRun([], { id: 'historical', result: { output: 'Historical answer' } });
    const ctx = createRecordingCtx();
    drawProjects(ctx, makeSnapshot({ view: 'projects', selectedProjectId: project.projectId, resultRunId: run.id }, {
      projects: [project], resultRun: run, run: makeRun([], { result: { output: 'OTHER RUN' } }),
      projectRuns: { [project.projectId]: [{ projectId: project.projectId, projectRunId: 'row', traceId: run.id,
        goal: 'An earlier proof', status: 'delivered', costUsd: 0, durationS: 1, error: null,
        createdAt: run.startedAt, endedAt: run.endedAt!, publication: null }] },
    }), 1000, 900);
    expect(ctx.texts.some(text => text.value === 'Historical answer')).toBe(true);
    expect(ctx.texts.some(text => text.value === 'OTHER RUN')).toBe(false);
    expect(ctx.buttons.some(button => button.id === 'result.close')).toBe(true);
  });

  it.each([500, 1200])('opens the result from Runs even without a secondary pane at width %i', width => {
    const run = makeRun([], { result: { output: 'Final answer' } });
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ view: 'runs', selectedRunId: run.id, resultRunId: run.id }, { run, resultRun: run }), width, 900);
    expect(ctx.texts.some(text => text.value === 'Final answer')).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'result.close')).toBe(true);
  });
});

const HOSTED_RUN_A = '11111111-1111-4111-8111-111111111111';
const HOSTED_RUN_B = '33333333-3333-4333-8333-333333333333';
/** A stateful application online with version A; version B was accepted and published since. */
function hostedSummary(projectId: string): NonNullable<NonNullable<GpuDataSnapshot['deploymentSettings']>['hosting']> {
  const a = 'a'.repeat(40); const b = 'b'.repeat(40);
  return { available: true, state: 'ready', deploymentId: '22222222-2222-4222-8222-222222222222', runId: HOSTED_RUN_A, commitSha: a,
    url: `https://${projectId.slice(0, 4)}.app.atoma.run/`, error: null, address: `https://${projectId.slice(0, 4)}.app.atoma.run/`,
    version: { runId: HOSTED_RUN_A, commitSha: a, title: 'First control page', acceptedAt: '2026-10-24T09:00:00.000Z' },
    candidate: { runId: HOSTED_RUN_B, commitSha: b, manifestHash: 'f'.repeat(64), title: 'Finish Attica control page repair', acceptedAt: '2026-10-25T09:00:00.000Z' },
    previous: null, updateStops: true, failed: null };
}

function guidanceProject(): VizProject {
  return {
    projectId: GUIDANCE_PROJECT_ID,
    name: 'Weather Lab',
    slug: 'weather-lab',
    status: 'active',
    family: 'build',
    repositoryTarget: {
      installationId: '501',
      owner: 'atoma-org',
      name: 'weather-lab',
      visibility: 'private',
    },
    repositoryStatus: 'ready',
    repositoryFullName: 'atoma-org/weather-lab',
    repositoryUrl: 'https://github.com/atoma-org/weather-lab',
    repositoryError: null,
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z',
  };
}

describe('the Projects MCP guide and project history', () => {
  it('keeps goal coaching in the DOM guide, clear of the GPU project rows', () => {
    const draw = (guidance: GoalGuidance | null) => {
      const ctx = createRecordingCtx();
      drawProjects(
        ctx,
        makeSnapshot(
          { view: 'projects', selectedProjectId: GUIDANCE_PROJECT_ID },
          { projects: [guidanceProject()], guidance }
        ),
        1000,
        720
      );
      return ctx;
    };
    const without = draw(null);
    const withGuidance = draw(LAUNCH_GUIDANCE);
    expect(withGuidance.buttons.some((button) => button.id.startsWith('projects.example.'))).toBe(false);
    expect(withGuidance.texts.some((text) => text.value === LAUNCH_GUIDANCE.help)).toBe(false);
    const rowY = (ctx: ReturnType<typeof createRecordingCtx>) =>
      ctx.links.find(link => link.id.startsWith('project.repository.'))?.y;
    expect(rowY(withGuidance)).toBe(rowY(without));
  });
});

// ---------------------------------------------------------------------------
// Runs view
// ---------------------------------------------------------------------------

describe('drawRuns behavior', () => {
  const WIDTH = 1280;
  const HEIGHT = 800;

  function eventsWithRoles(): VizEvent[] {
    return [
      makeLlmEvent('e1', { role: 'plan' }),
      makeLlmEvent('e2', { role: 'execute', actor: { tier: 1, name: 'Ammonia' } }),
      {
        id: 'e3',
        ts: Date.parse('2026-08-14T10:01:00.000Z'),
        kind: 'tool',
        name: 'read_file',
        actor: { tier: 1, name: 'Ammonia' },
        args: { path: 'src/index.ts' },
        result: { ok: true },
      },
    ];
  }

  it('shows a run actor as one, never as an agent type with invented facts', () => {
    // `run-root` has no registry row. Drawn through the agent sheet it read
    // "L3 Tissue · #0 · v0", "Created · ·" and an empty prompt (2026-10-06).
    const run = makeRun([
      makeLlmEvent('p1'),
      makeLlmEvent('v1', { role: 'validate-result', actor: { tier: 3, name: 'run-root' }, servedModel: 'served-l1' }),
    ]);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedAtomName: 'run-root' }, { run, runs: [] }), WIDTH, HEIGHT);
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain(I18N_CATALOGS.en['registry.runActor.badge']);
    expect(values).toContain(I18N_CATALOGS.en['registry.runActor.root']);
    expect(values.some((value) => value.includes('served-l1'))).toBe(true);
    expect(values.some((value) => /#0|· v0|Created ·/.test(value))).toBe(false);
    expect(values).not.toContain(t('registry.detailPrompt').toUpperCase());
  });

  it('says an unsnapshotted agent type cannot be shown as it was', () => {
    const run = makeRun([makeLlmEvent('p1')]);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedAtomName: 'Meristem' }, { run, runs: [] }), WIDTH, HEIGHT);
    const values = ctx.texts.map((text) => text.value);
    expect(values).toContain(I18N_CATALOGS.en['registry.unrecorded.body']);
    expect(values.some((value) => /#0|· v0|Created ·/.test(value))).toBe(false);
  });

  it('says which project the run belongs to, above the run itself', () => {
    // A project CONTAINS runs, so the reader finds the container first. The
    // trace does not carry it — the index entry does — so this also proves the
    // view looks it up by the id the selector selected.
    const events: VizEvent[] = [makeLlmEvent('one', { role: 'execute' })];
    const run = makeRun(events);
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({}, {
        run,
        runs: [{ id: run.id, label: run.label, startedAt: run.startedAt, projectName: 'Stopwatch E2E two' }],
      }),
      WIDTH,
      HEIGHT
    );
    const pane = runsPaneLayout(WIDTH);
    const title = ctx.texts.find((text) => text.value === 'Stopwatch E2E two');
    expect(title, 'the panel must name the project').toBeDefined();
    expect(title!.x).toBe(pane.leftX + 14);
    expect(title!.y).toBeGreaterThanOrEqual(pane.top + VIEW_FRAME_TITLE_Y);
    expect(title!.y + title!.node.height).toBeLessThan(runsPickerControlLayout(WIDTH).y);
    expect(runsPickerControlLayout(WIDTH).y).toBe(pane.top + VIEW_FRAME_CONTENT_TOP);
  });

  it.each([390, 1280])('shows the full project-history number in run detail, including older trace-only identities, at width %s', width => {
    const run = makeRun([makeLlmEvent('one', { role: 'execute' })]);
    const rows: VizProjectRun[] = Array.from({ length: 183 }, (_, index) => ({
      projectRunId: `project-run-${index}`, projectId: 'project-a', traceId: index === 25 ? run.id : `trace-${index}`,
      goal: 'Build the app', status: 'delivered', costUsd: null, durationS: 10, error: null, publication: null,
      createdAt: '2026-10-26T08:00:00.000Z', endedAt: '2026-10-26T09:00:00.000Z',
    }));
    for (const identity of [{}, { projectRunId: rows[25]!.projectRunId }]) {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run,
        runs: [{ id: run.id, label: run.label, startedAt: run.startedAt, projectId: 'project-a', projectName: 'App', ...identity }],
        projectRuns: { 'project-a': rows },
      }), width, HEIGHT);
      const number = ctx.texts.find(text => text.value === 'Run #158');
      expect(number).toBeDefined();
      expect(number!.x + number!.node.width).toBeLessThanOrEqual(runsPaneLayout(width).leftX + runsPaneLayout(width).leftWidth);
    }
  });

  it('says so when a run belongs to no project at all', () => {
    // The operator's own corpus, and the ungated developer path, have no
    // project. The row is still reserved — its height is shared with the
    // native selector's CSS — so it says where you are instead of going blank.
    const run = makeRun([makeLlmEvent('one', { role: 'execute' })]);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run, runs: [] }), WIDTH, HEIGHT);
    expect(ctx.texts.some((text) => text.value === 'Operator runs')).toBe(true);
  });

  it('shows a project run finished on a computer as waiting for its results, with "Get the results", not as delivered', () => {
    // The trace ended and reads delivered; the run's files are still on the device.
    const run = makeRun([makeLlmEvent('one', { role: 'execute' })]);
    const entry = { id: run.id, label: run.label, startedAt: run.startedAt, projectId: 'project-a', projectName: 'Clock', projectRunId: run.id };
    const projectRun: VizProjectRun = { projectRunId: run.id, projectId: 'project-a', orgId: 'org-1', goal: 'Saved request', status: 'running',
      requestedByPrincipalId: 'person', traceId: run.id, costUsd: 0.4, durationS: null, error: null, publication: null,
      createdAt: '2026-08-20T00:00:00.000Z', endedAt: null, resultsWaiting: { since: '2026-08-20T00:30:00.000Z', computerReady: false } };
    const auth = makeAuth({ principalId: 'person', activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:member' } });
    const draw = (rows: VizProjectRun[]) => {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run, runs: [entry], auth, projectRuns: { 'project-a': rows } }), WIDTH, HEIGHT);
      return ctx;
    };
    const waiting = draw([projectRun]);
    const copy = waiting.texts.map(text => String(text.value)).join(' ').replace(/\s+/g, ' ');
    expect(copy).toContain(t('projects.resultsWaiting.status'));
    expect(copy).not.toContain(t('runs.flag.delivered'));
    expect(copy).toContain(t('projects.resultsWaiting.message'));
    const button = waiting.buttons.find(candidate => candidate.id === `project.computeResults.${run.id}`);
    expect(button?.label).toBe(t('projects.resultsWaiting.get'));
    expect(button?.disabled).toBeFalsy();
    // Connected and accepting work, yet stuck: the neutral sentence instead.
    const stalled = draw([{ ...projectRun, resultsWaiting: { since: '2026-08-20T00:30:00.000Z', computerReady: true } }]);
    expect(stalled.texts.map(text => String(text.value)).join(' ').replace(/\s+/g, ' ')).toContain(t('projects.resultsWaiting.stalled'));
    // Without the server's fact the trace's own verdict stands.
    const delivered = draw([{ ...projectRun, resultsWaiting: null }]);
    expect(delivered.texts.map(text => String(text.value))).toContain(t('runs.flag.delivered'));
    expect(delivered.buttons.some(candidate => candidate.id.startsWith('project.computeResults.'))).toBe(false);
  });

  it('leads a project run\'s readers with the way back to its project', () => {
    const run = makeRun([makeLlmEvent('one', { role: 'execute' })]);
    const entry = { id: run.id, label: run.label, startedAt: run.startedAt, projectId: 'project-a', projectName: 'Stopwatch E2E two' };
    const draw = (width: number, runs = [entry]) => {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run, runs }), width, HEIGHT);
      return ctx;
    };
    const control = (ctx: RecordingCtx, id: string) => ctx.buttons.find(button => button.id === id)!;
    const controls = (ctx: RecordingCtx) => [control(ctx, 'runs.project.back.project-a'),
      control(ctx, 'activity.open'), control(ctx, `result.open.${run.id}`)] as const;
    const [back, progress, result] = controls(draw(WIDTH));
    expect(back.label).toBe('Back to project');
    expect(new Set([back.y, progress.y, result.y]).size).toBe(1);
    expect(back.x + back.width).toBeLessThan(progress.x);
    expect(progress.x + progress.width).toBeLessThan(result.x);
    // Too narrow for an even row: the actions keep their measured widths and
    // wrap rather than clip.
    for (const control of controls(draw(334))) {
      expect(control.width).toBeGreaterThanOrEqual(
        Math.min(180, textStub(control.label, { size: 11 }).width + 20 + BUTTON_ICON_SPACE));
    }
    // An operator run has no project to return to.
    expect(draw(WIDTH, []).buttons.some(button => button.id.startsWith('runs.project.back.'))).toBe(false);
  });

  it('places the run selector inside the primary Runs panel in both layouts', () => {
    for (const width of [RUNS_TWO_PANE_MIN_WIDTH - 1, WIDTH]) {
      const pane = runsPaneLayout(width);
      const picker = runsPickerControlLayout(width);
      expect(picker).toEqual({
        x: pane.leftX + RUN_PICKER_HORIZONTAL_INSET,
        // Below the project title, which says which project the run is in.
        y: pane.top + 8 + RUNS_PROJECT_TITLE_HEIGHT,
        width:
          pane.leftWidth - RUN_PICKER_HORIZONTAL_INSET * 2,
        height: RUN_PICKER_CONTROL_HEIGHT,
      });
      expect(picker.x).toBeGreaterThan(pane.leftX);
      expect(picker.x + picker.width).toBeLessThan(pane.leftX + pane.leftWidth);
      // Clear of the title row, and still inside the panel's own header band.
      expect(picker.y).toBeGreaterThanOrEqual(pane.top + RUNS_PROJECT_TITLE_HEIGHT);
      expect(picker.y + picker.height)
        .toBeLessThanOrEqual(pane.top + 48 + RUNS_PROJECT_TITLE_HEIGHT);
    }
  });

  // The preview is one of the run's actions: at the end of the row, on every
  // pane width — it used to hang under the summary card, which a single pane
  // does not draw, so a narrow screen had no preview control at all.
  it.each([334, RUNS_TWO_PANE_MIN_WIDTH - 1, RUNS_TWO_PANE_MIN_WIDTH, 1200, WIDTH])('ends the run\'s action row with the preview at viewport width %i', (viewportWidth) => {
    const run = makeRun([makeLlmEvent('selected', { role: 'execute' })]);
    const preview = {
      availability: 'available' as const, kind: 'node' as const, reason: null, state: 'ready' as const, generation: 2,
      source: 'delivered' as const, snapshotAt: null, readyAt: null, expiresAt: null, errorCode: null,
      requestedHosts: [], allowedHosts: [], blockedHosts: [],
    };
    const runs = [{ id: run.id, label: run.label, startedAt: run.startedAt, projectId: 'project-a', projectName: 'Stopwatch E2E two' }];
    const draw = (state: Partial<GpuUiState> = {}) => {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot(state, { run, runs, preview, resultRun: run }), viewportWidth, HEIGHT);
      return ctx;
    };
    const ctx = draw();
    const ids = ['runs.project.back.project-a', 'activity.open', `result.open.${run.id}`, 'run.preview.open', 'run.preview.stop'];
    const row = ids.map(id => ctx.buttons.find(button => button.id === id)!);
    const pane = runsPaneLayout(viewportWidth);
    row.forEach((control, index) => {
      expect(control, ids[index]).toBeDefined();
      expect(control.x).toBeGreaterThanOrEqual(pane.leftX + 14);
      expect(control.x + control.width).toBeLessThanOrEqual(pane.leftX + pane.leftWidth - 14 + 0.5);
      // Measured, never clipped.
      expect(control.width).toBeGreaterThanOrEqual(
        Math.min(180, ctx.measureText(control.label, { size: 11, weight: '600' }) + 20 + BUTTON_ICON_SPACE));
      const previous = row[index - 1];
      // Reading order: left to right, then down; never overlapping.
      if (previous) expect(control.y > previous.y || control.x >= previous.x + previous.width + 8).toBe(true);
    });
    // Never under the summary card again.
    expect(ctx.metrics.hitTargets.filter(target => target.id === 'run.preview.open')).toHaveLength(1);
    // Opening the result keeps ONE preview control: the row's, not the reader's.
    const reading = draw({ resultRunId: run.id });
    expect(reading.buttons.filter(button => button.id === 'run.preview.open')).toHaveLength(1);
  });

  it('sizes run actions to their labels and wraps them in reading order', () => {
    expect(layoutRunActions([120, 140, 90], 700)).toEqual([
      { x: 0, y: 0, width: 120 }, { x: 128, y: 0, width: 140 }, { x: 276, y: 0, width: 90 },
    ]);
    expect(layoutRunActions([120, 140, 90, 130], 300)).toEqual([
      { x: 0, y: 0, width: 120 }, { x: 128, y: 0, width: 140 },
      { x: 0, y: 40, width: 90 }, { x: 98, y: 40, width: 130 },
    ]);
    // A label wider than the pane gets the pane, alone on its row.
    expect(layoutRunActions([400, 90], 250)).toEqual([{ x: 0, y: 0, width: 180 }, { x: 0, y: 40, width: 90 }]);
  });

  it('offers no preview control for a run this deployment cannot preview', () => {
    const event = makeLlmEvent('selected', { role: 'execute' });
    for (const preview of [
      null,
      {
        availability: 'unavailable' as const,
        kind: null,
        reason: 'unsupported-deliverable' as const,
        state: 'stopped' as const,
        generation: 0,
        source: 'delivered' as const,
        snapshotAt: null,
        readyAt: null,
        expiresAt: null,
        errorCode: null,
        requestedHosts: [],
        allowedHosts: [],
        blockedHosts: [],
      },
    ]) {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run: makeRun([event]), preview }), WIDTH, HEIGHT);
      // A control that fails after the click is worse than a stated absence,
      // and the reason was decided at delivery, not here.
      expect(ctx.buttons.some((button) => button.id.startsWith('run.preview.'))).toBe(false);
    }
  });

  it('opens an action on its explanation and keeps the full technical payload available', () => {
    const event: VizEvent = { id: 'edit', kind: 'tool', name: 'edit_file', ts: 1,
      actor: { name: 'RNA', tier: 1 }, args: { path: 'app.ts', old_string: 'OLD SOURCE', new_string: 'NEW SOURCE' },
      result: { ok: true, path: 'app.ts', replacements: 1, bytes: 14868 } };
    const data = { run: makeRun([event]) };
    const readable = createRecordingCtx();
    drawRuns(readable, makeSnapshot({ selectedEventId: event.id, eventTechnicalOpen: false }, data), WIDTH, HEIGHT);
    expect(readable.texts.map(text => text.value)).toContain('Updating a file');
    expect(readable.texts.map(text => text.value)).toContain('This action completed');
    expect(readable.texts.map(text => text.value)).not.toContain('OLD SOURCE');
    expect(readable.texts.map(text => text.value)).not.toContain('Arguments');
    expect(readable.buttons.find(button => button.id === 'detail.technical.toggle')?.label).toBe('Show technical details');
    const technical = createRecordingCtx();
    drawRuns(technical, makeSnapshot({ selectedEventId: event.id, eventTechnicalOpen: true }, data), WIDTH, HEIGHT);
    expect(technical.texts.map(text => text.value)).toContain('OLD SOURCE');
    expect(technical.texts.map(text => text.value)).toContain('NEW SOURCE');
    expect(technical.atomButtons.some(button => button.id === 'participant.atom.RNA')).toBe(true);
    expect(technical.buttons.find(button => button.id === 'detail.technical.toggle')?.label).toBe('Back to the explanation');
  });

  it('renders registry participants as tiered controls without duplicate identity cards', () => {
    const event: VizEvent = {
      id: 'credit', kind: 'registry', ts: 1, op: 'recordSuccess',
      by: 'Protoplast', name: 'RNA', tier: 1,
      actor: { name: 'Protoplast', tier: 2 }, child: { name: 'RNA', tier: 1 },
    };
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: event.id }, { run: makeRun([event]) }), WIDTH, HEIGHT);
    expect(ctx.atomButtons.filter(button => button.id.startsWith('participant.atom.')).map(button => button.label))
      .toEqual(['Protoplast', 'RNA']);
    const texts = ctx.texts.map(text => text.value);
    expect(texts).toContain('Initiator · L2 · Cell');
    expect(texts).toContain('Target agent · L1 · Molecule');
    expect(texts).not.toContain('Initiated by');
    expect(texts).not.toContain('Tier');
  });

  it.each(['context', 'cache', 'llm', 'tool', 'trust', 'skill'] as const)(
    'uses participant controls on %s details', (kind) => {
      const event: VizEvent = {
        id: 'participant', kind, ts: 1, actor: { name: 'RNA', tier: 1 },
        ...(kind === 'skill' ? { l1Name: 'RNA', skillId: 'recipe' } : {}),
      };
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({ selectedEventId: event.id }, { run: makeRun([event]) }), WIDTH, HEIGHT);
      expect(ctx.atomButtons.filter(button => button.id === 'participant.atom.RNA')).toHaveLength(1);
      if (kind === 'skill') expect(ctx.texts.map(text => text.value)).toContain('Initiator / Recipe owner · L1 · Molecule');
    }
  );

  it('draws a burst of reads as one card and pages through its reads in the detail pane', () => {
    const read = (id: string, ts: number, extra: Partial<VizEvent> = {}): VizEvent => ({
      id, kind: 'tool', name: 'read_file', ts, branchId: 'task', llmEventId: 'turn',
      actor: { name: 'RNA', tier: 1 }, args: { path: `src/${id}.ts` }, result: { content: id }, durationMs: 2, ...extra,
    });
    const run = makeRun([read('a', 1), read('b', 2, { error: 'ENOENT' }), read('c', 3)]);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: 'b' }, { run }), WIDTH, HEIGHT);
    expect(ctx.eventCards.map(card => [card.id, card.selected])).toEqual([['a', true]]);
    const texts = ctx.texts.map(text => text.value);
    expect(texts).toContain('Read file × 3');
    expect(texts).toContain('✕ 1 failed');
    expect(texts).toContain('Read 2 of 3 in this batch');
    expect(texts.some(text => text.includes('▸ 2. src/b.ts ✕'))).toBe(true);
    const pager = ctx.buttons.filter(button => button.id.startsWith('run.batch.'));
    expect(pager.map(button => [button.id, button.disabled])).toEqual([
      ['run.batch.prev.a', false],
      ['run.batch.next.c', false],
    ]);

    const first = createRecordingCtx();
    drawRuns(first, makeSnapshot({ selectedEventId: 'a' }, { run }), WIDTH, HEIGHT);
    expect(first.buttons.filter(button => button.id.startsWith('run.batch.'))
      .map(button => [button.id, button.disabled])).toEqual([
      ['run.batch.prev.a', true],
      ['run.batch.next.b', false],
    ]);
  });

  it('draws fetches as one card and pages through their URLs and individual results', () => {
    const fetch = (id: string, ts: number, extra: Partial<VizEvent> = {}): VizEvent => ({
      id, kind: 'tool', name: 'fetch_url', ts, branchId: 'task', llmEventId: 'turn',
      actor: { name: 'RNA', tier: 1 }, args: { url: `http://localhost/${id}` },
      result: { ok: true, status: 200, body: id }, durationMs: 2, ...extra,
    });
    const run = makeRun([fetch('a', 1), fetch('b', 2, { error: 'timeout' }), fetch('c', 3)]);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: 'b' }, { run }), WIDTH, HEIGHT);
    expect(ctx.eventCards.map(card => [card.id, card.selected])).toEqual([['a', true]]);
    const texts = ctx.texts.map(text => text.value);
    expect(texts).toContain('Fetch URL × 3');
    expect(texts).toContain('✕ 1 failed');
    expect(texts).toContain('Request 2 of 3 in this batch');
    expect(texts.some(text => text.includes('▸ 2. http://localhost/b ✕'))).toBe(true);
    expect(ctx.buttons.filter(button => button.id.startsWith('run.batch.'))
      .map(button => [button.id, button.label])).toEqual([
      ['run.batch.prev.a', 'Previous request'],
      ['run.batch.next.c', 'Next request'],
    ]);
  });

  it('draws recorded probes as one card and pages through commands and results', () => {
    const probe = (id: string, ts: number, args: Record<string, unknown>, extra: Partial<VizEvent> = {}): VizEvent => ({
      id, kind: 'tool', name: 'record_probe', ts, branchId: 'task', llmEventId: 'turn',
      actor: { name: 'RNA', tier: 1 }, args, result: { exitCode: 0, recorded: true }, durationMs: 3, ...extra,
    });
    const run = makeRun([
      probe('a', 1, { cmd: 'node check.js first' }),
      probe('b', 2, { command: 'node', args: ['check.js', 'second'] }, { result: { exitCode: 1, recorded: true } }),
      probe('c', 3, { cmd: 'node check.js third' }, { error: 'timeout' }),
    ]);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: 'b' }, { run }), WIDTH, HEIGHT);
    expect(ctx.eventCards.map(card => [card.id, card.selected])).toEqual([['a', true]]);
    const texts = ctx.texts.map(text => text.value);
    expect(texts).toContain('Record probe × 3');
    expect(texts).toContain('✕ 1 failed');
    expect(texts).toContain('Probe 2 of 3 in this batch');
    expect(texts.some(text => text.includes('▸ 2. node check.js second'))).toBe(true);
    expect(texts.some(text => text.includes('3. node check.js third ✕'))).toBe(true);
    expect(ctx.buttons.filter(button => button.id.startsWith('run.batch.'))
      .map(button => [button.id, button.label])).toEqual([
      ['run.batch.prev.a', 'Previous probe'],
      ['run.batch.next.c', 'Next probe'],
    ]);
  });

  it('renders skill context and simple plan lists as prose without nested item cards', () => {
    const preview = '# Verification\n\n- Read the entry file.\n- Start the local server.';
    const event: VizEvent = {
      id: 'planning-prose', kind: 'llm', role: 'plan', ts: 1,
      response: JSON.stringify({ steps: ['Inspect the page', 'Verify the controls'] }),
      context: [{ id: 'recipe', source: 'skill', skillId: 'verify-ui', preview, chars: preview.length }],
    };
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: event.id }, { run: makeRun([event]) }), WIDTH, HEIGHT);
    const texts = ctx.texts.map(text => text.value);
    expect(texts).toContain('•  Read the entry file.');
    expect(texts).toContain('•  Start the local server.');
    expect(texts).toContain('•  Inspect the page');
    expect(texts).toContain('Skill · verify-ui');
    expect(texts).not.toContain('List · 2');
    expect(texts).not.toContain('Item');
    expect(texts).not.toContain('Item 1');
    const recipeTexts = ctx.texts.filter(text => ['Skill · verify-ui', 'Verification', '•  Read the entry file.'].includes(text.value));
    expect(new Set(recipeTexts.map(text => text.x)).size).toBe(1);
  });

  it('flattens singleton subtask wrappers and aggregation mode without consuming reading width', () => {
    const event: VizEvent = { id: 'flat-plan', kind: 'llm', role: 'plan', ts: 1,
      response: JSON.stringify({ subtasks: [{ description: 'Build the requested interface.', preferredChild: 'RNA' }], aggregation: { mode: 'sequential' } }) };
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: event.id }, { run: makeRun([event]) }), WIDTH, HEIGHT);
    const texts = ctx.texts.map(text => text.value);
    expect(texts).not.toContain('Subtasks · 1');
    expect(texts).not.toContain('Description');
    expect(texts).not.toContain('Mode');
    expect(texts).toContain('Aggregation · Sequential');
    const heading = ctx.texts.find(text => text.value === 'Subtask 1')!;
    const description = ctx.texts.find(text => text.value === 'Build the requested interface.')!;
    expect(description.x).toBe(heading.x);
  });

  it('explains a selected llm-start marker instead of dumping its identifiers', () => {
    const started = Date.now() - 5_000;
    const events: VizEvent[] = [
      {
        id: 'b1', ts: started - 10, kind: 'branch', op: 'start', branchId: 'lane-1',
        label: 'Write the README with the run instructions.',
      },
      {
        id: 'start', kind: 'llm-start', ts: started, llmEventId: 'call', role: 'execute',
        model: 'own:openai:gpt-5.6-luna', actor: { tier: 1, name: 'CarbonDioxide' }, branchId: 'lane-1',
      },
      {
        id: 't1', ts: started + 1_000, kind: 'tool', llmEventId: 'call', name: 'write_file',
        args: { path: 'README.md' }, durationMs: 12,
      },
    ];
    const run = makeRun(events, {
      startedAt: new Date(started - 60_000).toISOString(), endedAt: undefined, durationMs: undefined,
    });
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: 'start' }, { run }), WIDTH, HEIGHT);
    const texts = ctx.texts.map((text) => text.value);
    // The pane title is the role, as it is for the paired call — not the raw kind.
    expect(texts).toContain('Execution');
    expect(texts).not.toContain('llm-start');
    expect(texts).toContain(t('now.doing.execute', { actor: 'CarbonDioxide', child: '?' }));
    expect(texts).toContain('Write the README with the run instructions.');
    expect(texts.some((value) => value.includes('Write file') && value.includes('README.md'))).toBe(true);
    // The identifiers are still reachable, under their own heading, after the story.
    const expectedHeadings = [
      t('detail.field.subtask'),
      `${t('detail.llmStart.elements')} · 1`,
      t('detail.llmStart.identifiers'),
    ];
    expect(texts.filter((value) => expectedHeadings.includes(value))).toEqual(expectedHeadings);
    expect(ctx.detailBounds).not.toBeNull();
  });

  it('keeps the two-pane threshold and opens source events full-width below it', () => {
    const event = makeLlmEvent('selected', { role: 'execute' });
    const visible = createRecordingCtx();
    drawRuns(
      visible,
      makeSnapshot({ selectedEventId: event.id }, { run: makeRun([event]) }),
      RUNS_TWO_PANE_MIN_WIDTH,
      HEIGHT
    );
    expect(visible.detailBounds).not.toBeNull();

    const narrow = createRecordingCtx();
    drawRuns(
      narrow,
      makeSnapshot({ selectedEventId: event.id }, { run: makeRun([event]) }),
      RUNS_TWO_PANE_MIN_WIDTH - 1,
      HEIGHT
    );
    expect(narrow.detailBounds).not.toBeNull();
    expect(narrow.buttons.some(button => button.id === 'run.event.close')).toBe(true);
    expect(visible.buttons.some(button => button.id === 'run.event.close')).toBe(false);
  });

  it('frames the empty state and centres its message', () => {
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: null }), WIDTH, HEIGHT);

    // The frame: one panel spanning the view under the header, matching the
    // shared view-frame geometry the populated single-pane layout uses.
    const frame = viewFrame(WIDTH, HEIGHT);
    const panel = ctx.panels.find(
      (candidate) =>
        candidate.width > 0 &&
        Math.abs(candidate.x - frame.x) < 0.5 &&
        Math.abs(candidate.y - frame.y) < 0.5 &&
        Math.abs(candidate.width - frame.width) < 0.5 &&
        Math.abs(candidate.height - frame.height) < 0.5
    );
    expect(panel).toBeDefined();

    // The empty message centred in the frame.
    const empty = ctx.texts.find((candidate) => candidate.value === t('runs.none'));
    expect(empty).toBeDefined();
    expect(empty!.x).toBeCloseTo(frame.x + frame.width / 2);
    expect(empty!.y).toBeCloseTo(frame.y + frame.height / 2);
    expect(empty!.node.anchor.x).toBeCloseTo(0.5);
    expect(empty!.node.anchor.y).toBeCloseTo(0.5);

    // Fail closed: nothing to scroll when no run is recorded.
    expect(ctx.scrollMax.runs).toBe(0);
  });

  it.each([390, 1280])('keeps the timeline visible and the active count available with filters closed at %i', width => {
    const run = makeRun(eventsWithRoles());
    const state = { runFilters: { kind: 'llm', role: 'plan', branchId: 'all' } };
    const closed = createRecordingCtx();
    drawRuns(closed, makeSnapshot(state, { run }), width, HEIGHT);
    expect(closed.buttons.find(button => button.id === 'run.compact.filters')?.label).toBe('Filters (2)');
    expect(closed.filterButtons).toHaveLength(0);
    expect(closed.eventCards.map(card => card.id)).toEqual(['e1']);
    const opened = createRecordingCtx();
    drawRuns(opened, makeSnapshot({ ...state, compactRunFiltersOpen: true }, { run }), width, HEIGHT);
    expect(opened.filterButtons.find(button => button.id === 'run.filter.role.plan')?.active).toBe(true);
  });

  it('labels the role filter chip from the i18n catalog', () => {
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ compactRunFiltersOpen: true }, { run: makeRun(eventsWithRoles()) }), WIDTH, HEIGHT);
    const allRoles = ctx.filterButtons.find((button) => button.id === 'run.filter.role.all');
    expect(allRoles).toBeDefined();
    expect(allRoles!.label).toBe(I18N_CATALOGS.en['filters.allRoles']!);
  });

  it('labels the Decision kind chip from the i18n catalog, never the trace kind', () => {
    const ctx = createRecordingCtx();
    const decision = { id: 'decision-1', ts: 1_000, kind: 'jev', role: 'prefilter', evaluator: 'jev-1.13.0',
      outcome: 'picked Meristem', durationMs: 469, usage: { inputTokens: 1, outputTokens: 1 }, costUsd: 0.001 } as unknown as VizEvent;
    drawRuns(ctx, makeSnapshot({ compactRunFiltersOpen: true }, { run: makeRun([...eventsWithRoles(), decision]) }), WIDTH, HEIGHT);
    const chip = ctx.filterButtons.find((button) => button.id === 'run.filter.kind.jev');
    expect(chip?.label).toBe(I18N_CATALOGS.en['filters.jev']!);
  });

  it('offers only the kind filters present in the trace', () => {
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ compactRunFiltersOpen: true }, { run: makeRun(eventsWithRoles()) }), WIDTH, HEIGHT);
    const kindIds = ctx.filterButtons
      .filter((button) => button.id.startsWith('run.filter.kind.'))
      .map((button) => button.id);
    expect(kindIds).toContain('run.filter.kind.all');
    expect(kindIds).toContain('run.filter.kind.llm');
    expect(kindIds).not.toContain('run.filter.kind.cache');
  });

  it('draws atom lanes only for tiers that actually acted', () => {
    const events: VizEvent[] = [
      ...eventsWithRoles(),
      {
        id: 'r1',
        ts: Date.parse('2026-08-14T10:02:00.000Z'),
        kind: 'registry',
        op: 'create',
        snapshot: makeRegistryType('Ammonia', { tier: 1 }),
      },
    ];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);
    expect(ctx.atomButtons.some((button) => button.label === 'Ammonia')).toBe(true);
    // Actors stub lanes too: Meristem (L3) and Ammonia (L1) acted; no L2 did.
    const laneLabels = ctx.texts.map((text) => text.value);
    expect(laneLabels).toContain(t('lanes.l1'));
    expect(laneLabels).toContain(t('lanes.l3'));
    expect(laneLabels).not.toContain(t('lanes.l2'));
  });

  it('shows atom lanes in the RUN summary card only while it is expanded', () => {
    // The two-pane layout moved atom lanes off the left column into the RUN
    // card, below the metrics — collapsing the card hides them like every
    // other expansion-only fact (the goal, the failure reason).
    const events: VizEvent[] = [
      ...eventsWithRoles(),
      {
        id: 'r1',
        ts: Date.parse('2026-08-14T10:02:00.000Z'),
        kind: 'registry',
        op: 'create',
        snapshot: makeRegistryType('Ammonia', { tier: 1 }),
      },
    ];
    const run = makeRun(events);

    const expanded = createRecordingCtx();
    drawRuns(expanded, makeSnapshot({ runSummaryExpanded: true }, { run }), WIDTH, HEIGHT);
    expect(expanded.atomButtons.some((button) => button.label === 'Ammonia')).toBe(true);

    const collapsed = createRecordingCtx();
    drawRuns(collapsed, makeSnapshot({ runSummaryExpanded: false }, { run }), WIDTH, HEIGHT);
    expect(collapsed.atomButtons.some((button) => button.label === 'Ammonia')).toBe(false);
  });

  it('shows the models a run was launched with, once expanded (2026-09-25 review, 2.13)', () => {
    const run = { ...makeRun(eventsWithRoles()), tierModels: { l1: 'own:openai:gpt-5.6-luna', l2: 'own:openai:gpt-5.6-terra', l3: 'own:openai:gpt-5.6-sol' } };
    const expanded = createRecordingCtx();
    drawRuns(expanded, makeSnapshot({ runSummaryExpanded: true }, { run }), WIDTH, HEIGHT);
    const texts = expanded.texts.map((entry) => String(entry.value));
    expect(texts).toContain(t('summary.tierModels').toUpperCase());
    expect(texts).toContain('L2 · own:openai:gpt-5.6-terra');
    const collapsed = createRecordingCtx();
    drawRuns(collapsed, makeSnapshot({ runSummaryExpanded: false }, { run }), WIDTH, HEIGHT);
    expect(collapsed.texts.map((entry) => String(entry.value))).not.toContain('L2 · own:openai:gpt-5.6-terra');
  });

  it('keeps atom lanes in the single-pane left column regardless of expansion', () => {
    // Below RUNS_TWO_PANE_MIN_WIDTH there is no RUN summary card to hide them
    // in, so the left column keeps the row it always had.
    const events: VizEvent[] = [
      ...eventsWithRoles(),
      {
        id: 'r1',
        ts: Date.parse('2026-08-14T10:02:00.000Z'),
        kind: 'registry',
        op: 'create',
        snapshot: makeRegistryType('Ammonia', { tier: 1 }),
      },
    ];
    const run = makeRun(events);
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({ runSummaryExpanded: false }, { run }),
      RUNS_TWO_PANE_MIN_WIDTH - 1,
      HEIGHT
    );
    expect(ctx.atomButtons.some((button) => button.label === 'Ammonia')).toBe(true);
  });

  it('never lets a long event title run into the actor column', () => {
    // `registry · recordSuccess` is ~24 characters of 11px bold, ~150px wide,
    // and the actor used to be pinned at a fixed x=118 — so the molecule name
    // was drawn straight through the end of the title.
    const events: VizEvent[] = [
      ...eventsWithRoles(),
      {
        id: 'long-title',
        ts: Date.parse('2026-08-14T10:02:00.000Z'),
        kind: 'tool',
        name: 'reverify_recorded_probe_manifest',
        actor: { tier: 1, name: 'Ammonia' },
        args: { path: 'src/index.ts' },
        result: { ok: true },
      },
    ];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);

    const opts = (text: RecordedText) =>
      (text.options ?? {}) as { weight?: string; size?: number; width?: number };
    const inCards = ctx.texts.filter((text) =>
      ctx.eventCards.some((card) => card.content === text.parent));

    // Target THE card, not "whatever cards happen to exist": a loop that
    // skips cards without an actor passes whether or not the bug is present,
    // which is exactly how the first version of this test proved nothing.
    const title = inCards.find((text) => text.value.includes('Reverify recorded probe'));
    expect(title, 'fixture must produce the long title').toBeDefined();
    const sameCard = inCards.filter((text) => text.parent === title!.parent);
    // The card is one line, and every label on it now shares the title's SIZE
    // — the hierarchy is weight and colour. So the actor is told from the
    // title by its weight, and from the facts line by the measured `width`
    // only that line is given. None of which pins this test to a pixel.
    const actor = sameCard.find(
      (text) =>
        text !== title &&
        opts(text).size === RUNS_FACTS_SIZE &&
        opts(text).weight === undefined &&
        opts(text).width === undefined
    );
    expect(actor, 'the card must draw an actor for this to mean anything').toBeDefined();

    // The stub measures a label at size * 0.58 per character.
    const titleEnd = title!.x + title!.value.length * 11 * 0.58;
    expect(titleEnd).toBeGreaterThan(118); // the old fixed actor column
    expect(actor!.x).toBeGreaterThanOrEqual(titleEnd);
  });

  it('truncates the facts line rather than letting it be squeezed', () => {
    // A row that also carries a VERDICT gives its facts line a narrower
    // column, and this event's facts alone are wider than what is left. The
    // prose budget then goes to zero, the facts used to be drawn over their
    // allotment anyway, and `GpuRenderer.text` squeezed the label on its x
    // axis — the row stayed inside its column and became unreadable, visibly
    // narrower than every other row on screen.
    const events: VizEvent[] = [
      makeLlmEvent('verdict', {
        role: 'validate-plan',
        response: '{"approved":true}',
        model: 'claude-haiku-4-5-20251001',
        servedModel: 'anthropic:haiku',
        costUsd: 0.0047,
        usage: { inputTokens: 3, outputTokens: 121, cacheReadInputTokens: 8_400 },
      }),
    ];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);

    const detail = ctx.texts.find((text) =>
      ctx.eventCards.some((card) => card.content === text.parent) &&
      typeof (text.options)?.width === 'number');
    expect(detail, 'the card must draw a detail line').toBeDefined();
    const width = (detail!.options as { width: number }).width;
    // The stub measures a label at size * 0.58 per character, which is what
    // `fitText` is measuring against too.
    expect(detail!.value.length * RUNS_FACTS_SIZE * 0.58).toBeLessThanOrEqual(width + 0.001);
    // And an ellipsis SAYS something was dropped, where a squeeze silently
    // lies about the type size.
    expect(detail!.value.endsWith('…')).toBe(true);
    // The verdict it makes room for is still there, and still flush right.
    const verdict = ctx.texts.find((text) => text.value.includes('approved'));
    expect(verdict, 'the row must draw its verdict').toBeDefined();
  });

  it('drops the body before the facts, and truncates rather than squeezes', () => {
    // The card's second line is body + footer. Truncating the pair as one
    // string dropped the served model, tokens, cache read and cost first —
    // exactly when an event had enough reasoning to be worth reading. That
    // priority is what is asserted here.
    //
    // What is NOT asserted any more is that the whole footer survives. At a
    // legible type size a narrow column cannot hold every fact — this one is
    // 391px wide and the facts alone want 453 — and the honest answer is an
    // ellipsis, which says something was dropped. The alternative was what
    // shipped: `GpuRenderer.text` squeezing the label on its x axis, which
    // keeps every character and silently lies about the type size. The whole
    // step is read in the detail pane, which is what it is for.
    const events: VizEvent[] = [
      makeLlmEvent('verbose', {
        role: 'execute',
        reasoning: 'x'.repeat(400),
        model: 'claude-haiku-4-5-20251001',
        servedModel: 'haiku',
        costUsd: 0.0585,
        usage: { inputTokens: 32, outputTokens: 2600, cacheReadInputTokens: 177_000 },
      }),
    ];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);

    const detail = ctx.texts.find((text) =>
      ctx.eventCards.some((card) => card.content === text.parent) &&
      typeof (text.options)?.width === 'number');
    expect(detail, 'the card must draw a detail line').toBeDefined();
    // The body yielded first: not one character of the reasoning is here.
    expect(detail!.value).not.toContain('xx');
    // And the facts lead, in their own order, for as far as the column goes.
    expect(detail!.value.startsWith('claude-haiku-4-5 ⇢ haiku')).toBe(true);
    expect(detail!.value).toContain('cache 177k');
    const width = (detail!.options as { width: number }).width;
    expect(detail!.value.length * RUNS_FACTS_SIZE * 0.58).toBeLessThanOrEqual(width + 0.001);
  });

  it('keeps multiline tool previews within one card line without changing the trace', () => {
    const command = "console.log('Match');\n\r\n".repeat(30);
    const event: VizEvent = {
      id: 'multiline-probe', kind: 'tool', ts: Date.now(),
      name: 'record_probe', actor: { tier: 1, name: 'Ammonia' },
      args: { command }, result: { exitCode: 0 }, durationMs: 43,
    };
    for (const width of [720, WIDTH]) {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run: makeRun([event]) }), width, HEIGHT);
      const detail = ctx.texts.find((text) =>
        ctx.eventCards.some((card) => card.content === text.parent) &&
        typeof (text.options)?.width === 'number');
      expect(detail).toBeDefined();
      expect(detail!.value).not.toMatch(/[\r\n]/);
      expect(detail!.value).toContain('43ms');
      expect(detail!.options).toMatchObject({ singleLine: true });
      expect(event.args).toEqual({ command });
    }
  });

  it('does not reserve room for scene tuning inside the Runs detail column', () => {
    const events: VizEvent[] = [makeLlmEvent('a', { role: 'plan' })];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);
    expect(ctx.tuningRows).toHaveLength(0);
  });

  it('clamps a moved panel back inside a resized viewport', () => {
    const panel = clampSceneTuningPosition({ x: 900, y: -40 }, 800, 500, 340, 214);
    expect(panel).toEqual({ x: 448, y: 12 });
    expect(panel.y + 214).toBeLessThanOrEqual(500 - 12);
  });

  it('windows the timeline, masks it, and reports the scroll bound', () => {
    const events = Array.from({ length: 200 }, (_, index) =>
      makeLlmEvent(`bulk-${index}`, {
        ts: Date.parse('2026-08-14T10:00:00.000Z') + index * 1000,
      })
    );
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);
    expect(ctx.scrollMax.runs).toBeGreaterThan(0);
    expect(ctx.eventCards.length).toBeGreaterThan(0);
    expect(ctx.eventCards.length).toBeLessThan(events.length);
    // The windowed list is masked and hit-testable without swallowing the pane.
    const masked = containersWithMask(ctx.root);
    expect(masked.length).toBeGreaterThan(0);
    const listLayer = masked.find((container) => container.hitArea !== null);
    expect(listLayer).toBeDefined();
    expect(listLayer!.mask).toBeInstanceOf(Graphics);
    expect((listLayer!.mask as Graphics).eventMode).toBe('none');
    // Newest first: the most recent event is on screen unscrolled, and the
    // OLDEST is what scrolling to the reported max reaches.
    expect(ctx.eventCards.some((card) => card.id === 'bulk-199')).toBe(true);
    expect(ctx.eventCards.some((card) => card.id === 'bulk-0')).toBe(false);
    const scrolled = createRecordingCtx();
    drawRuns(
      scrolled,
      makeSnapshot(
        {
          scrollY: {
            wit: 0,
      platform: 0, projects: 0,
            runs: ctx.scrollMax.runs!,
            registry: 0,
            skills: 0,
            burnin: 0,
            docs: 0,
            admin: 0,
            journal: 0,
            ledger: 0,
            sentinel: 0,
            liveRuns: 0,
            announce: 0,
            settings: 0,
          },
        },
        { run: makeRun(events) }
      ),
      WIDTH,
      HEIGHT
    );
    expect(scrolled.eventCards.some((card) => card.id === 'bulk-0')).toBe(true);
  });

  it('keeps the summary card and event copy on the GPU right pane', () => {
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(eventsWithRoles()) }), WIDTH, HEIGHT);
    expect(ctx.metrics.hitTargets.some((target) => target.id === 'run.summary.toggle')).toBe(
      true
    );
    // Event cards carry catalog-backed copy. Their material is deliberately
    // shared; action identity is expressed by the existing accent colour.
    const toolCard = ctx.eventCards.find((card) => card.id === 'e3');
    const llmCard = ctx.eventCards.find((card) => card.id === 'e1');
    expect(toolCard).toBeDefined();
    expect(llmCard).toBeDefined();
    expect(ctx.texts.some((text) => text.value.includes('Read file'))).toBe(true);
  });

  it('shows the branch heading toggle when a branch filter is active', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot(
        { compactRunFiltersOpen: true, runFilters: { kind: 'all', role: 'all', branchId: 'branch-x' } },
        { run: makeRun(eventsWithRoles()) }
      ),
      WIDTH,
      HEIGHT
    );
    expect(ctx.metrics.hitTargets.some((target) => target.id === 'branch.heading.toggle')).toBe(
      true
    );
  });

  it('scrolls a long selected event detail inside a masked layer', () => {
    const events = [
      ...eventsWithRoles(),
      makeLlmEvent('long', { response: 'lorem '.repeat(2000) }),
    ];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ selectedEventId: 'long' }, { run: makeRun(events) }), WIDTH, HEIGHT);
    expect(ctx.detailScrollMax).toBeGreaterThan(0);
    expect(ctx.detailBounds).not.toBeNull();
    expect(ctx.detailBounds!.x).toBeGreaterThan(WIDTH / 2);
    // The overflowing detail draws the shared edge cues.
    expect(overflowPanes(ctx.root).length).toBe(1);
  });

  it('hands vanished role filters to the exit transition', () => {
    const ctx = createRecordingCtx();
    ctx.previousFilterBounds.set('run.filter.role.all', {
      id: 'run.filter.role.all',
      role: 'button',
      label: 'ALL ROLES',
      x: 20,
      y: 200,
      width: 90,
      height: 27,
      active: true,
      accent: 0,
      rendererX: 20,
      rendererY: 200,
      rendererWidth: 90,
      rendererHeight: 27,
    });
    drawRuns(
      ctx,
      makeSnapshot(
        { compactRunFiltersOpen: true, runFilters: { kind: 'tool', role: 'all', branchId: 'all' } },
        { run: makeRun(eventsWithRoles()) }
      ),
      WIDTH,
      HEIGHT
    );
    expect(ctx.roleRowTransition?.phase).toBe('exit');
    expect(ctx.exitCalls).toBe(1);
  });

  it('renders every view under both motion preferences', () => {
    for (const reduced of [true, false]) {
      setReducedMotionOverrideForTests(reduced);
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run: makeRun(eventsWithRoles()) }), WIDTH, HEIGHT);
      expect(ctx.eventCards.length).toBeGreaterThan(0);
    }
  });
});

/**
 * What the run's own story looks like — the four defects a real cancelled
 * run exposed on 2026-08-15: no status anywhere, chronological order when
 * the reader wants the end first, a branch rail attached to nothing, and no
 * explicit start/end steps.
 */
describe('drawRuns — run status and timeline bookends', () => {
  const WIDTH = 1400;
  const HEIGHT = 900;
  const textsOf = (ctx: ReturnType<typeof createRecordingCtx>) =>
    ctx.texts.map((entry) => entry.value);

  it('states what happened to the run, cancellation included', () => {
    const events = [makeLlmEvent('a'), makeLlmEvent('b')];
    const cancelled = createRecordingCtx();
    drawRuns(
      cancelled,
      makeSnapshot(
        {},
        {
          run: makeRun(events, {
            cancelled: true,
            error: 'run cancelled by user (signal received)',
          }),
        }
      ),
      WIDTH,
      HEIGHT
    );
    const cancelledTexts = textsOf(cancelled);
    expect(cancelledTexts).toContain(t('runs.flag.cancelled'));
    // Never as a failure: a deliberate kill is not a fault.
    expect(cancelledTexts).not.toContain(t('runs.flag.failed'));

    const delivered = createRecordingCtx();
    drawRuns(delivered, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);
    expect(textsOf(delivered)).toContain(t('runs.flag.delivered'));

    const failed = createRecordingCtx();
    drawRuns(
      failed,
      makeSnapshot({}, { run: makeRun(events, { error: 'boom' }) }),
      WIDTH,
      HEIGHT
    );
    expect(textsOf(failed)).toContain(t('runs.flag.failed'));
  });

  it('centres the measured status label in its chip at wide and narrow widths', () => {
    for (const width of [1400, 528]) {
      for (const label of ['◐ incomplete', '◐ WWWWWWWWWWWWWWWWWWWWWWWWW']) {
        const ctx = createRecordingCtx();
        const snapshot = makeSnapshot({}, { run: makeRun([makeLlmEvent('a')]) });
        snapshot.t = (key, vars) => key === 'runs.flag.delivered' ? label : t(key, vars);
        drawRuns(ctx, snapshot, width, HEIGHT);

        const frame = ctx.panels[0]!;
        const status = ctx.texts.find((entry) => entry.value === label)!;
        const statusWidth = Math.min(
          180, frame.width * 0.4,
          Math.max(64, Math.ceil(ctx.measureText(label, { size: 10, weight: '700' })) + 16)
        );
        expect(status.x).toBe(frame.x + frame.width - 14 - statusWidth / 2);
        expect(status.node.anchor).toMatchObject({ x: 0.5, y: 0.5 });
        expect(status.options).toMatchObject({ width: statusWidth - 16, singleLine: true });
        const picker = runsPickerControlLayout(width);
        expect(status.y + 10).toBeLessThan(picker.y);
      }
    }
  });

  it('frames the events with a start and an end step, end first', () => {
    const events = [makeLlmEvent('a'), makeLlmEvent('b')];
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({}, { run: makeRun(events, { cancelled: true }) }),
      WIDTH,
      HEIGHT
    );
    const ended = ctx.texts.find((entry) => entry.value.startsWith(t('timeline.runEnded')));
    const started = ctx.texts.find((entry) => entry.value === t('timeline.runStarted'));
    expect(ended).toBeDefined();
    expect(started).toBeDefined();
    // The end bookend carries the verdict, and newest-first puts it on top.
    expect(ended!.value).toContain(t('runs.flag.cancelled'));
    expect(ended!.y).toBeLessThan(started!.y);
  });

  it('says "not finished" instead of inventing an end for a live run', () => {
    const ctx = createRecordingCtx();
    const live = makeRun([makeLlmEvent('a', { ts: Date.now() })]);
    delete (live as { endedAt?: string }).endedAt;
    drawRuns(ctx, makeSnapshot({}, { run: live }), WIDTH, HEIGHT);
    const texts = textsOf(ctx);
    expect(texts).toContain(t('runs.status.live'));
    expect(texts.some((value) => value.startsWith(t('timeline.runUnfinished')))).toBe(true);
    expect(texts.some((value) => value.startsWith(t('timeline.runEnded')))).toBe(false);
  });

  it('puts "right now" in the live run\'s top row, with the live crystal, instead of a banner above it', () => {
    const ctx = createRecordingCtx();
    const live = makeRun([
      makeLlmEvent('a', { ts: Date.now() }),
      makeLlmEvent('b-start', {
        ts: Date.now(),
        kind: 'llm-start',
        llmEventId: 'b',
        role: 'execute',
        actor: { tier: 1, name: 'Sucrose' },
        response: undefined,
      }),
    ]);
    delete (live as { endedAt?: string }).endedAt;
    drawRuns(ctx, makeSnapshot({}, { run: live }), WIDTH, HEIGHT);
    const now = ctx.texts.filter((entry) => entry.value.startsWith(t('now.title')));
    const started = ctx.texts.find((entry) => entry.value === t('timeline.runStarted'));
    // ONE row says it: the banner is gone and the unfinished bookend with it.
    expect(now).toHaveLength(1);
    expect(now[0]!.value).toContain('Sucrose');
    expect(now[0]!.y).toBeLessThan(started!.y);
    expect(textsOf(ctx).some((value) => value.startsWith(t('timeline.runUnfinished')))).toBe(false);
    const crystal = findByLabel(ctx.root, 'run-now-crystal');
    expect(crystal && findByLabel(crystal, 'live-atoma-crystal')).toBeTruthy();
  });

  /**
   * Rail continuity, 2026-08-15: on a real run every branch END was drawn as a
   * hook hanging half a row above its own rail, because the join connector
   * anchored on the lane it came FROM (the child) instead of the parent.
   */
  it('ends every branch rail on a rail, not in mid-air', () => {
    const at = (offset: number) =>
      Date.parse('2026-08-14T10:00:00.000Z') + offset * 1000;
    const events: VizEvent[] = [
      {
        id: 'p-start',
        ts: at(0),
        kind: 'branch',
        op: 'start',
        branchId: 'parent',
        label: 'Build the files',
        actor: { tier: 3, name: 'Meristem' },
      },
      makeLlmEvent('p-1', { ts: at(1), branchId: 'parent' }),
      {
        id: 'c-start',
        ts: at(2),
        kind: 'branch',
        op: 'start',
        branchId: 'child',
        parentBranchId: 'parent',
        label: 'Verify the files',
        actor: { tier: 2, name: 'Idioblast' },
      },
      makeLlmEvent('c-1', {
        ts: at(3),
        branchId: 'child',
        actor: { tier: 2, name: 'Idioblast' },
      }),
      makeLlmEvent('c-2', {
        ts: at(4),
        branchId: 'child',
        actor: { tier: 1, name: 'Ammonia' },
      }),
      { id: 'c-end', ts: at(5), kind: 'branch', op: 'end', branchId: 'child' },
      makeLlmEvent('p-2', { ts: at(6), branchId: 'parent' }),
      { id: 'p-end', ts: at(7), kind: 'branch', op: 'end', branchId: 'parent' },
    ];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);

    const rails = findByLabel(ctx.root, 'timeline-rails');
    expect(rails).toBeInstanceOf(Graphics);
    const paths = strokedPaths(rails as Graphics);
    const segments = paths
      .filter((path) => path[1]?.action === 'lineTo')
      .map((path) => ({
        x: Number(path[0]!.data[0]),
        top: Math.min(Number(path[0]!.data[1]), Number(path[1]!.data[1])),
        bottom: Math.max(Number(path[0]!.data[1]), Number(path[1]!.data[1])),
      }));
    const connectors = paths
      .filter((path) => path[1]?.action === 'bezierCurveTo')
      .map((path) => [
        { x: Number(path[0]!.data[0]), y: Number(path[0]!.data[1]) },
        { x: Number(path[1]!.data[4]), y: Number(path[1]!.data[5]) },
      ]);
    // Trunk plus one rail per branch, and a fork/join for each branch.
    expect(segments.length).toBeGreaterThanOrEqual(3);
    expect(connectors).toHaveLength(4);

    const onARail = (point: { x: number; y: number }) =>
      segments.some(
        (segment) =>
          Math.abs(segment.x - point.x) < 0.5 &&
          point.y >= segment.top - 0.5 &&
          point.y <= segment.bottom + 0.5
      );
    for (const [anchor, landing] of connectors) {
      expect(onARail(anchor!)).toBe(true);
      expect(onARail(landing!)).toBe(true);
      // Two different lanes, or it is not a connector at all.
      expect(anchor!.x).not.toBe(landing!.x);
    }
  });

  /**
   * The run summary card is the one surface that answers "what was this run
   * asked to do". It clamped the goal at 140 chars, so on a shorter goal the
   * collapse caret flipped and NOTHING else moved (2026-08-15).
   */
  it('says the goal once, whole when expanded and clamped when collapsed', () => {
    const description = `Build a dashboard that ${'reads every metric '.repeat(12)}`.trim();
    const run = makeRun([makeLlmEvent('a')], {
      label: `build-app: ${description.slice(0, 80)}`,
      task: { description },
      error: 'run cancelled by user (signal received)',
    });
    expect(description.length).toBeGreaterThan(140);

    const expanded = createRecordingCtx();
    drawRuns(expanded, makeSnapshot({ runSummaryExpanded: true }, { run }), WIDTH, HEIGHT);
    const expandedTexts = expanded.texts.map((entry) => entry.value);
    // The goal titles the card, verbatim and exactly once.
    expect(expandedTexts).toContain(description);
    expect(expandedTexts.filter((value) => value === description)).toHaveLength(1);
    // The eyebrow names the card, and the stored label itself is never shown.
    expect(expandedTexts).toContain(t('run.summary').toUpperCase());
    expect(expandedTexts.some((value) => value.includes(`build-app: ${description.slice(0, 40)}`)))
      .toBe(false);
    expect(expandedTexts).toContain(RUN_SHUTDOWN_MESSAGE);
    expect(expandedTexts).not.toContain(run.error);
    expect(run.error).toBe('run cancelled by user (signal received)');

    const collapsed = createRecordingCtx();
    drawRuns(collapsed, makeSnapshot({ runSummaryExpanded: false }, { run }), WIDTH, HEIGHT);
    const collapsedTexts = collapsed.texts.map((entry) => entry.value);
    // The caret always changes something: the goal is clamped and says so, and
    // the facts and the failure reason step aside for the event detail below.
    expect(collapsedTexts).not.toContain(description);
    expect(collapsedTexts).not.toContain(run.error);
    expect(
      collapsedTexts.some(
        (value) => value.startsWith(description.slice(0, 60)) && value.endsWith('…')
      )
    ).toBe(true);
  });

  it('shows a collapsed goal whole when it already fits the two lines the clamp protects', () => {
    const description = `server.js already serves the API, do not rewrite it. ${'Add the page. '.repeat(5)}`.trim();
    expect(description.length).toBeGreaterThan(110);
    expect(description.length).toBeLessThan(130);
    const run = makeRun([makeLlmEvent('a')], { task: { description } });
    const collapsed = createRecordingCtx();
    // The shared stub advances 0.58em a glyph, wider than the UI face; the
    // decision is a measurement, so this case measures at the face's ~0.4em.
    collapsed.measureText = (value, options) => value.length * (options?.size ?? 12) * 0.4;
    drawRuns(collapsed, makeSnapshot({ runSummaryExpanded: false }, { run }), WIDTH, HEIGHT);
    expect(collapsed.texts.map((entry) => entry.value)).toContain(description);
  });

  it('keeps a verdict card\'s title whole on a narrow pane by reducing the verdict to its glyph', () => {
    const run = makeRun([
      makeLlmEvent('v', { role: 'validate-result', actor: { tier: 2, name: 'Sclereid' }, response: '{"approved":false}' }),
    ]);
    const narrow = createRecordingCtx();
    drawRuns(narrow, makeSnapshot({}, { run }), 300, 800);
    const narrowTexts = narrow.texts.map((entry) => entry.value);
    expect(narrowTexts).toContain(t('detail.role.validate-result'));
    expect(narrowTexts).toContain('✕');
    expect(narrowTexts).not.toContain(t('outcome.rejected'));
    // The bookend follows the same rule: the status keeps its glyph.
    expect(narrowTexts.some((value) => value === `${t('timeline.runEnded')} · ✓`)).toBe(true);

    const wide = createRecordingCtx();
    drawRuns(wide, makeSnapshot({}, { run }), WIDTH, HEIGHT);
    expect(wide.texts.map((entry) => entry.value)).toContain(t('outcome.rejected'));
  });

  it('bounds a long run request and scrolls its complete text independently of event details', () => {
    const description = 'Read the complete request. '.repeat(300) + 'End of request.';
    const run = makeRun([makeLlmEvent('a')], { task: { description } });
    const snapshot = makeSnapshot({ runSummaryExpanded: true, selectedEventId: 'a' }, { run });
    const start = createRecordingCtx();
    drawRuns(start, snapshot, WIDTH, HEIGHT);
    expect(start.runGoalScrollMax).toBeGreaterThan(1000);
    expect(start.runGoalBounds!.height).toBeLessThanOrEqual(240);
    expect(start.runGoalBounds!.y + start.runGoalBounds!.height).toBeLessThan(HEIGHT);
    expect(start.texts.filter(entry => entry.value === description)).toHaveLength(1);
    expect(overflowPanes(start.root).length).toBeGreaterThan(0);
    expect(findByLabel(start.root, 'run-goal-content')!.parent!.mask).toBeTruthy();
    expect(start.detailBounds!.y).toBeGreaterThan(start.runGoalBounds!.y + start.runGoalBounds!.height);
    expect(start.detailBounds!.height).toBeGreaterThan(0);

    const end = createRecordingCtx();
    end.runGoalScrollY = start.runGoalScrollMax;
    drawRuns(end, snapshot, WIDTH, HEIGHT);
    expect(findByLabel(end.root, 'run-goal-content')!.y).toBe(-start.runGoalScrollMax);
    expect(end.detailScrollY).toBe(0);
    expect(end.runGoalBounds).toEqual(start.runGoalBounds);

    const collapsed = createRecordingCtx();
    collapsed.runGoalScrollY = start.runGoalScrollMax;
    drawRuns(collapsed, makeSnapshot({ runSummaryExpanded: false }, { run }), WIDTH, HEIGHT);
    expect(collapsed.runGoalScrollMax).toBe(0);
    expect(collapsed.runGoalScrollY).toBe(0);
  });

  it('titles the card from the goal when the stored label was cut mid-word', () => {
    // Exactly the bytes an older trace carries: label = family + bare slice.
    const description =
      'a single index.html page showing a 3x3 grid of coloured tiles that swap colour when clicked';
    const run = makeRun([makeLlmEvent('a')], {
      label: `build-app: ${description.slice(0, 80)}`,
      task: { description },
    });
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ runSummaryExpanded: true }, { run }), WIDTH, HEIGHT);
    const texts = ctx.texts.map((entry) => entry.value);
    expect(texts).toContain(description);
    expect(texts.some((value) => value.endsWith('colour w'))).toBe(false);
  });

  it('publishes the bookend row offset so overlays project on the same grid', () => {
    const events = [makeLlmEvent('a'), makeLlmEvent('b'), makeLlmEvent('c')];
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), WIDTH, HEIGHT);
    const viewport = ctx.metrics.timelineViewport!;
    expect(viewport.rowOffset).toBe(1);
    // Two extra rows of content: the reader can always scroll to both ends.
    expect(viewport.totalHeight).toBe(
      (events.length + 2) * viewport.rowHeight +
        viewport.contentTopPadding +
        viewport.contentBottomPadding
    );
  });
});

describe('timelineConnectorGeometry — which rail carries the anchor', () => {
  const rail = {
    rowHeight: 64,
    connectorY: 300,
    parentTopY: 0,
    parentBottomY: 1000,
  };

  it('always lands on the branch rail and anchors on the parent rail', () => {
    // The layout names lanes by travel direction: a fork goes parent → child,
    // a join child → parent. Both must anchor on the PARENT.
    const fork = timelineConnectorGeometry({
      ...rail,
      kind: 'fork',
      fromLane: 0,
      toLane: 2,
      chronological: false,
    });
    const join = timelineConnectorGeometry({
      ...rail,
      kind: 'join',
      fromLane: 2,
      toLane: 0,
      chronological: false,
    });
    for (const geometry of [fork, join]) {
      expect(geometry.parentLane).toBe(0);
      expect(geometry.branchLane).toBe(2);
      // The branch end is the connector's own row: it touches the rail there.
      expect(geometry.branchY).toBe(300);
    }
    // Newest first: the branch's causal start is BELOW it, its end ABOVE.
    expect(fork.parentY).toBeGreaterThan(300);
    expect(join.parentY).toBeLessThan(300);
  });

  it('mirrors the anchor when the rows run chronologically', () => {
    const fork = timelineConnectorGeometry({
      ...rail,
      kind: 'fork',
      fromLane: 0,
      toLane: 1,
      chronological: true,
    });
    const join = timelineConnectorGeometry({
      ...rail,
      kind: 'join',
      fromLane: 1,
      toLane: 0,
      chronological: true,
    });
    expect(fork.parentY).toBeLessThan(300);
    expect(join.parentY).toBeGreaterThan(300);
  });

  it('never anchors past the end of the parent rail', () => {
    // A child that ends exactly where its parent's drawn span ends: half a row
    // further would hang the anchor off the parent too.
    const geometry = timelineConnectorGeometry({
      ...rail,
      kind: 'join',
      fromLane: 1,
      toLane: 0,
      chronological: false,
      parentTopY: 300,
      parentBottomY: 900,
    });
    expect(geometry.parentY).toBe(300);
    expect(geometry.branchY).toBe(300);
  });
});

// ---------------------------------------------------------------------------
// Render groups — per-frame animation stays off the root batch
// ---------------------------------------------------------------------------

describe('render groups — per-frame animation stays off the root batch', () => {
  /**
   * Pixi 8 keeps ONE batch geometry per render group and re-uploads the whole
   * buffer whenever any element in it moves, and a redrawn batchable Graphics
   * rebuilds the whole group's instruction set. A control whose ticker mutates
   * it every frame therefore draws into `ctx.animatedLayer` — one per band —
   * never straight into the view root, or one pulsing chip re-uploads every
   * card and label around it on every frame (287KB/frame on an 80-event
   * trace, measured 2026-09-06). The contract lives in src/viz/AGENTS.md.
   */
  function expectBand(parent: Container, label: string, root: Container): void {
    expect(parent.label).toBe(label);
    expect(parent.isRenderGroup).toBe(true);
    // At its parent's origin, so projections through it are unchanged.
    expect(parent.position.x).toBe(0);
    expect(parent.position.y).toBe(0);
    let cursor: Container | null = parent;
    while (cursor && cursor !== root) cursor = cursor.parent;
    expect(cursor).toBe(root);
  }

  it("gives the renderer's ambient, mark and tooltip layers their own render groups", () => {
    const renderer = new GpuRenderer();
    expect(renderer.ambientRoot.isRenderGroup).toBe(true);
    expect(renderer.markRoot.isRenderGroup).toBe(true);
    const internals = renderer as unknown as { tooltipRoot: Container };
    expect(internals.tooltipRoot.isRenderGroup).toBe(true);

    const parent = new Container();
    parent.position.set(40, 60);
    const layer = renderer.animatedLayer(parent, 'band');
    expect(layer.isRenderGroup).toBe(true);
    expect(layer.parent).toBe(parent);
    expect(layer.label).toBe('band');
    expect(layer.toGlobal({ x: 1, y: 2 })).toEqual(parent.toGlobal({ x: 1, y: 2 }));
  });

  it('retains each band across rebuilds and destroys only what it drew', () => {
    // A render group owns GPU buffers Pixi keys on its instruction set; a band
    // destroyed with the scene left those buffers behind on every wheel tick
    // (viz:smoke, 2026-09-06: 603 → 923 buffers over one scroll cycle). The
    // band therefore outlives the scene, like the labels do.
    const renderer = new GpuRenderer();
    const internals = renderer as unknown as { releaseAnimatedLayers(): void };
    const parent = new Container();
    const band = renderer.animatedLayer(parent, 'band');
    const drawn = new Graphics();
    band.addChild(drawn);
    // The same label twice in ONE render is two bands, never one re-parented.
    const twin = renderer.animatedLayer(parent, 'band');
    expect(twin).not.toBe(band);
    expect(twin.label).toBe('band');

    internals.releaseAnimatedLayers();
    expect(band.parent).toBeNull();
    expect(band.children).toHaveLength(0);
    expect(drawn.destroyed).toBe(true);
    expect(band.destroyed).toBe(false);

    const nextParent = new Container();
    const reused = renderer.animatedLayer(nextParent, 'band');
    expect(reused).toBe(band);
    expect(reused.parent).toBe(nextParent);
    expect(reused.isRenderGroup).toBe(true);
  });

  it('draws one animated rail band inside a bounded pane with static headings', () => {
    for (const sceneCameraMode of ['overview', 'focus'] as const) {
      const ctx = createRecordingCtx();
      drawSidebar(ctx, makeSnapshot({ view: 'skills', sceneCameraMode }), 720);
      const nav = ctx.buttons.filter((button) => button.id.startsWith('nav.'));
      expect(nav.length).toBeGreaterThan(0);
      const rail = nav[0]!.parent;
      expectBand(rail, 'sidebar-rail', ctx.root);
      for (const button of nav) expect(button.parent).toBe(rail);
      expect(rail.parent!.children.filter((child) => child.label === 'sidebar-rail')).toHaveLength(1);
      for (const heading of ctx.texts.filter((text) => ['WORKSPACE', 'OPERATE'].includes(text.value))) {
        expect(heading.parent).toBe(rail.parent);
      }
      // The band changed nothing about where a button is hit.
      const runs = nav.find((button) => button.id === 'nav.runs')!;
      const target = ctx.metrics.hitTargets.find((entry) => entry.id === 'nav.runs')!;
      expect(target.x).toBe(runs.x);
      expect(target.y).toBe(runs.parent.toGlobal({ x: runs.x, y: runs.y }).y);
    }
  });

  it('shows pending frontier usage, partial totals, then the final receipt', () => {
    const start: VizEvent = {
      id: 'start', kind: 'llm-start', ts: Date.now(), llmEventId: 'receipt',
      actor: { tier: 3, name: 'BaselineFrontierDirect' },
    };
    const render = (run: VizRun) => {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run }), 1280, 800);
      return ctx.statCards.map(({ value }) => value);
    };
    const run = makeRun([start], {
      startedAt: new Date().toISOString(), endedAt: undefined, durationMs: undefined,
      totals: { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 },
    });
    expect(render(run).filter((value) => value === 'Awaiting usage')).toHaveLength(2);
    expect(render({ ...run, endedAt: new Date().toISOString() }))
      .toContain('Usage unavailable');
    const totals = { calls: 1, inputTokens: 26, outputTokens: 7360, costUsd: 0.55138 };
    expect(render({ ...run, totals })).toContain('$0.5514 (partial)');
    const final = render({
      ...run, totals, endedAt: new Date().toISOString(),
      events: [start, makeLlmEvent('receipt')],
    });
    expect(final).toContain('26/7.4k');
    expect(final).toContain('$0.5514');
    expect(final).not.toContain('Awaiting usage');
  });

  it('groups the runs view chips, agent lanes and stat tiles by band', () => {
    const ctx = createRecordingCtx();
    const events: VizEvent[] = [
      makeLlmEvent('e1', { role: 'plan' }),
      makeLlmEvent('e2', { role: 'execute', actor: { tier: 1, name: 'Ammonia' } }),
      {
        id: 'e3',
        ts: Date.parse('2026-08-14T10:01:00.000Z'),
        kind: 'tool',
        name: 'read_file',
        actor: { tier: 1, name: 'Ammonia' },
        args: { path: 'src/index.ts' },
        result: { ok: true },
      },
    ];
    drawRuns(ctx, makeSnapshot({ compactRunFiltersOpen: true }, { run: makeRun(events) }), 1280, 800);

    const kinds = ctx.filterButtons.filter((button) => button.id.startsWith('run.filter.kind.'));
    const roles = ctx.filterButtons.filter((button) => button.id.startsWith('run.filter.role.'));
    expect(kinds.length).toBeGreaterThan(0);
    expect(roles.length).toBeGreaterThan(0);
    const chips = kinds[0]!.parent;
    expectBand(chips, 'run-filter-chips', ctx.root);
    for (const chip of [...kinds, ...roles]) expect(chip.parent).toBe(chips);
    expect(ctx.atomButtons.length).toBeGreaterThan(0);
    const lanes = ctx.atomButtons[0]!.parent;
    expectBand(lanes, 'run-atom-lanes', ctx.root);
    for (const chip of ctx.atomButtons) expect(chip.parent).toBe(lanes);

    expect(ctx.statCards.length).toBeGreaterThan(0);
    const tiles = ctx.statCards[0]!.parent;
    expect(tiles.isRenderGroup).toBe(true);
    expect(tiles.label).toMatch(/\.tiles$/);
    for (const tile of ctx.statCards) expect(tile.parent).toBe(tiles);
  });

  it('keeps burn-in and journal chips in bands inside their scroll panes', () => {
    setReducedMotionOverrideForTests(true);
    try {
      const burnin = createRecordingCtx();
      const rows = Array.from({ length: 12 }, (_, index) => makeBurninRow(index));
      drawBurnin(
        burnin,
        makeSnapshot({ view: 'burnin' }, { burnin: { rows, csvPath: 'burnin.csv' } }),
        1400,
        1400
      );
      expect(burnin.filterButtons.length).toBeGreaterThan(0);
      for (const chip of burnin.filterButtons) expectBand(chip.parent, 'burnin-filter-chips', burnin.root);
      expect(burnin.statCards.length).toBeGreaterThan(0);
      for (const tile of burnin.statCards) expectBand(tile.parent, 'burnin-stat-tiles', burnin.root);

      const journal = createRecordingCtx();
      drawJournal(
        journal,
        makeSnapshot(
          { view: 'journal' },
          { auth: makeAuth({ platformAdmin: true }), adminEvents: [journalEvent(9)] }
        ),
        1280,
        720
      );
      expect(journal.filterButtons).toHaveLength(0);
    } finally {
      setReducedMotionOverrideForTests(null);
    }
  });
});


describe('scroll reveal — a view brings one item into view once per request', () => {
  it('scrolls to the item after the draw, clamped, and never again for the same request', async () => {
    const renderer = new GpuRenderer();
    const internals = renderer as unknown as { scrollMax: Partial<Record<string, number>>; applyScrollReveal(snapshot: GpuRenderSnapshot): void };
    const onScroll = vi.fn();
    const snapshot = { ...makeSnapshot({ view: 'projects' }), onScroll } as GpuRenderSnapshot;
    internals.scrollMax.projects = 900;
    renderer.scrollReveal = { view: 'projects', top: 616, bottom: 760, request: 1 };
    internals.applyScrollReveal(snapshot);
    expect(onScroll).not.toHaveBeenCalled(); // after the draw, never inside it
    await Promise.resolve();
    expect(onScroll).toHaveBeenCalledWith('projects', 600);
    internals.applyScrollReveal(snapshot);
    await Promise.resolve();
    expect(onScroll).toHaveBeenCalledOnce();
    renderer.scrollReveal = { view: 'projects', top: 5_000, bottom: 5_100, request: 2 };
    internals.applyScrollReveal(snapshot);
    await Promise.resolve();
    expect(onScroll).toHaveBeenLastCalledWith('projects', 900);
    renderer.destroy();
  });
});

describe('touch scrolling — a finger drag drives the same router as the wheel', () => {
  // Node has no TouchEvent; the handlers read only these members.
  type TouchLike = { identifier: number; clientX: number; clientY: number };
  type Internals = {
    snapshot: GpuRenderSnapshot | null;
    scrollMax: Partial<Record<string, number>>;
    runPickerBounds: Rectangle | null;
    runPickerScrollMax: number;
    timelineMinimapScroll: GpuRenderer['timelineMinimapScroll'];
    app: unknown;
    touchScroll: unknown;
    touchStart(event: { touches: TouchLike[] }): void;
    touchMove(event: { changedTouches: TouchLike[] }): void;
    touchEnd(): void;
  };

  function armRenderer(snapshot: GpuRenderSnapshot, viewport = { width: 390, height: 844 }) {
    const renderer = new GpuRenderer();
    const internals = renderer as unknown as Internals;
    internals.snapshot = snapshot;
    // A bare canvas outside any camera plane: client pixels ARE renderer
    // pixels, so the deltas below can be read straight off the finger.
    internals.app = {
      canvas: {
        closest: () => null,
        getBoundingClientRect: () => ({ left: 0, top: 0, ...viewport }),
      },
      screen: viewport,
    };
    return internals;
  }

  it('scrolls the current view by the finger travel once past the slop, and not before', () => {
    const onScroll = vi.fn();
    const internals = armRenderer({
      // Mid-list, so both directions have room; the mock never moves the
      // state, so every delta is measured from this same 100.
      ...makeSnapshot({ view: 'projects', scrollY: { ...makeState().scrollY, projects: 100 } }),
      onScroll,
    });
    internals.scrollMax = { projects: 500 };
    internals.touchStart({ touches: [{ identifier: 7, clientX: 200, clientY: 600 }] });
    internals.touchMove({
      changedTouches: [{ identifier: 7, clientX: 200, clientY: 600 - (TOUCH_SCROLL_SLOP_PX - 1) }],
    });
    expect(onScroll).not.toHaveBeenCalled();
    // Finger up the screen = content up = scrollY grows, by exactly the travel.
    internals.touchMove({ changedTouches: [{ identifier: 7, clientX: 200, clientY: 560 }] });
    expect(onScroll).toHaveBeenLastCalledWith('projects', 40);
    internals.touchMove({ changedTouches: [{ identifier: 7, clientX: 200, clientY: 590 }] });
    expect(onScroll).toHaveBeenLastCalledWith('projects', -30);
    // Another finger's motion is not this drag.
    internals.touchMove({ changedTouches: [{ identifier: 8, clientX: 200, clientY: 100 }] });
    expect(onScroll).toHaveBeenCalledTimes(2);
    internals.touchEnd();
    expect(internals.touchScroll).toBeNull();
  });

  it('routes a request swipe to its bounded pane without scrolling the timeline', () => {
    const onScroll = vi.fn();
    const internals = armRenderer({ ...makeSnapshot({ view: 'runs' }), onScroll });
    const renderer = internals as unknown as GpuRenderer;
    const render = vi.spyOn(renderer, 'render').mockReturnValue(true);
    renderer.runGoalBounds = new Rectangle(200, 100, 180, 200);
    renderer.runGoalScrollMax = 500;
    internals.touchStart({ touches: [{ identifier: 1, clientX: 250, clientY: 200 }] });
    internals.touchMove({ changedTouches: [{ identifier: 1, clientX: 250, clientY: 100 }] });
    expect(renderer.runGoalScrollY).toBe(100);
    internals.touchMove({ changedTouches: [{ identifier: 1, clientX: 250, clientY: -900 }] });
    expect(renderer.runGoalScrollY).toBe(500);
    expect(renderer.detailScrollY).toBe(0);
    expect(onScroll).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(2);
    render.mockRestore();
  });

  it('routes a swipe on the minimap independently of the central cards', () => {
    const onScroll = vi.fn();
    const internals = armRenderer({ ...makeSnapshot({ view: 'runs' }), onScroll });
    const move = vi.fn();
    internals.timelineMinimapScroll = { bounds: new Rectangle(350, 300, 36, 400), move, select: vi.fn() };
    internals.touchStart({ touches: [{ identifier: 1, clientX: 365, clientY: 500 }] });
    internals.touchMove({ changedTouches: [{ identifier: 1, clientX: 365, clientY: 400 }] });
    expect(move).toHaveBeenCalledWith(100);
    expect(onScroll).not.toHaveBeenCalled();
  });

  it('fails closed like the wheel: a view with no declared maximum does not move', () => {
    const onScroll = vi.fn();
    const internals = armRenderer({ ...makeSnapshot({ view: 'projects' }), onScroll });
    internals.scrollMax = {};
    internals.touchStart({ touches: [{ identifier: 1, clientX: 200, clientY: 600 }] });
    internals.touchMove({ changedTouches: [{ identifier: 1, clientX: 200, clientY: 400 }] });
    expect(onScroll).toHaveBeenLastCalledWith('projects', 0);
  });

  it('keeps driving the pane the finger landed on after it wanders out of it', () => {
    const onScroll = vi.fn();
    const onRunPickerScroll = vi.fn();
    const internals = armRenderer({
      ...makeSnapshot({ view: 'runs', focusedInput: 'run' }),
      onScroll,
      onRunPickerScroll,
    });
    internals.scrollMax = { runs: 900 };
    internals.runPickerBounds = new Rectangle(0, 0, 390, 300);
    internals.runPickerScrollMax = 400;
    internals.touchStart({ touches: [{ identifier: 2, clientX: 100, clientY: 250 }] });
    internals.touchMove({ changedTouches: [{ identifier: 2, clientX: 100, clientY: 230 }] });
    expect(onRunPickerScroll).toHaveBeenLastCalledWith(20);
    // Now well below the picker: still the picker's drag, never the view's.
    internals.touchMove({ changedTouches: [{ identifier: 2, clientX: 100, clientY: 700 }] });
    expect(onRunPickerScroll).toHaveBeenCalledTimes(2);
    expect(onScroll).not.toHaveBeenCalled();
  });

  it('is a one-finger gesture: a second finger disarms it', () => {
    const onScroll = vi.fn();
    const internals = armRenderer({ ...makeSnapshot({ view: 'projects' }), onScroll });
    internals.scrollMax = { projects: 500 };
    internals.touchStart({ touches: [{ identifier: 1, clientX: 200, clientY: 600 }] });
    internals.touchStart({
      touches: [
        { identifier: 1, clientX: 200, clientY: 600 },
        { identifier: 2, clientX: 240, clientY: 620 },
      ],
    });
    internals.touchMove({ changedTouches: [{ identifier: 1, clientX: 200, clientY: 400 }] });
    expect(onScroll).not.toHaveBeenCalled();
  });

  it('declares the vertical pan on the canvas so a drag ends as a pan, not a tap', () => {
    // Source-level: `touch-action` is a browser contract the handlers depend
    // on (pointercancel), and nothing behavioural can observe it in Node.
    const css = readFileSync(resolve('src/viz/client-gl/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.gpu-ui-canvas\s*\{[^}]*touch-action:\s*pan-y/);
    expect(css).not.toMatch(/\.gpu-ui-canvas\s*\{[^}]*touch-action:\s*none/);
    const source = readFileSync(resolve('src/viz/client-gl/gpu-renderer.ts'), 'utf8');
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      expect(source).toMatch(new RegExp(`addEventListener\\('${type}', this\\.\\w+, \\{ passive: true \\}\\)`));
      expect(source).toMatch(new RegExp(`removeEventListener\\('${type}', this\\.\\w+\\)`));
    }
  });
});

describe('GpuRenderer.text column fit', () => {
  // Node has no canvas, so both measurements — `fitText`'s and the rasterised
  // label's `width` — go through one fixed advance of 6px per character.
  afterEach(() => vi.restoreAllMocks());
  const stubMetrics = () =>
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text) => ({ width: String(text).length * 6, height: 14 }) as CanvasTextMetrics
    );

  it('ellipsises a single-line label to its column before keying the pool', () => {
    stubMetrics();
    const renderer = new GpuRenderer();
    const parent = new Container();
    const long = 'facts '.repeat(40).trim();
    const label = renderer.text(parent, long, 0, 0, { size: 11, singleLine: true, width: 120 });
    expect(label.text).not.toBe(long);
    expect(label.text.endsWith('…')).toBe(true);
    // The pool is keyed by the fitted text, so the full string drawn without
    // a column is a different label and is not handed the shortened one.
    const unbounded = renderer.text(parent, long, 0, 20, { size: 11 });
    expect(unbounded.text).toBe(long);
    parent.destroy({ children: true, context: true });
  });

  it('never squashes a label past the legible floor', () => {
    stubMetrics();
    const renderer = new GpuRenderer();
    // Simulate a caller whose geometry is wrong: the fit keeps everything.
    renderer.fitText = (value) => value;
    const parent = new Container();
    const label = renderer.text(parent, 'mmmm '.repeat(30), 0, 0, {
      size: 11,
      singleLine: true,
      width: 40,
    });
    expect(label.scale.x).toBeGreaterThanOrEqual(0.94);
    expect(label.scale.x).toBeLessThan(1);
    parent.destroy({ children: true, context: true });
  });
});

describe('FPS follow-ups', () => {
  it.each(['filterButton', 'navButton', 'atomButton'] as const)('%s settles, wakes on hover, and settles again', (kind) => {
    setReducedMotionOverrideForTests(false);
    const renderer = new GpuRenderer();
    const callbacks: ((ticker: Ticker) => void)[] = [];
    renderer.addTicker = (callback) => { callbacks.push(callback); };
    renderer.text = (_parent, value, _x, _y, options) => textStub(value, options);
    renderer.fitText = (value) => value;
    renderer.measureText = (value) => value.length * 6;
    const parent = new Container();
    const control = kind === 'atomButton'
      ? renderer.atomButton(parent, 'test.control', 'Test', 1, 20, 30, 120, 28, false, () => {})
      : renderer[kind](parent, 'test.control', 'Test', 20, 30, 120, 28, false, () => {});
    const tick = () => callbacks.forEach((callback) => callback({ deltaMS: 16 } as Ticker));
    for (let i = 0; i < 80; i++) tick();
    const position = vi.spyOn(control.position, 'set');
    for (let i = 0; i < 10; i++) tick();
    expect(position).not.toHaveBeenCalled();
    control.emit('pointerover', {} as FederatedPointerEvent);
    tick();
    expect(position).toHaveBeenCalled();
    control.emit('pointerout', {} as FederatedPointerEvent);
    for (let i = 0; i < 80; i++) tick();
    position.mockClear();
    tick();
    expect(position).not.toHaveBeenCalled();
    expect(control.alpha).toBe(1);
    expect(control.scale.x).toBe(1);
    parent.destroy({ children: true, context: true });
  });

  it('moves a bounded timeline window without recreating cards and keeps targets clipped', () => {
    const ctx = createRecordingCtx();
    const events = Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`));
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(events) }), 1280, 800);
    const window = ctx.runsScroll!;
    const cards = [...ctx.eventCards];
    expect(cards.length).toBeLessThan(events.length / 2);
    expect(window.max).toBeGreaterThan(0);
    const layer = ctx.eventCards[0]!.content.parent!;
    window.move(20);
    expect(layer.y).toBe(-20);
    expect(ctx.eventCards).toEqual(cards);
    expect(ctx.metrics.timelineViewport!.scrollY).toBe(20);
    const viewport = ctx.metrics.timelineViewport!;
    const targets = ctx.metrics.hitTargets.filter((target) => /^e\d+$/.test(target.id));
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      const card = cards.find((card) => card.id === target.id)!;
      expect(target.y).toBe(card.y - 20);
      expect(target.y).toBeGreaterThanOrEqual(viewport.top);
      expect(target.y + target.height).toBeLessThanOrEqual(viewport.top + viewport.height);
    }
  });

  it('anchors a live refresh to the action being read and commits the new wheel offset', () => {
    const events = Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`));
    const first = makeSnapshot({ view: 'runs', scrollY: { ...makeSnapshot().state.scrollY, runs: 2437 } },
      { run: makeRun(events) });
    const ctx = createRecordingCtx();
    drawRuns(ctx, first, 1280, 800);
    const renderer = new GpuRenderer();
    renderer.metrics = ctx.metrics;
    const internal = renderer as unknown as {
      snapshot: GpuRenderSnapshot;
      renderScene(snapshot: GpuRenderSnapshot): void;
      syncLightThemeMarkFilter(light: boolean): void;
      renderTimed(snapshot: GpuRenderSnapshot, force: boolean): boolean;
    };
    internal.snapshot = first;
    vi.spyOn(internal, 'syncLightThemeMarkFilter').mockImplementation(() => {});
    const anchor = ctx.eventCards.find(card => card.y > ctx.metrics.timelineViewport!.top + 80)!;
    let painted = createRecordingCtx();
    const draw = vi.spyOn(internal, 'renderScene').mockImplementation(snapshot => {
      internal.snapshot = snapshot;
      painted = createRecordingCtx();
      drawRuns(painted, snapshot, 1280, 800);
    });
    const onScroll = vi.fn();
    const next = { ...first, onScroll, data: { ...first.data,
      run: makeRun([...events, makeLlmEvent('new-1'), makeLlmEvent('new-2')]),
    } };
    internal.renderTimed(next, true);
    expect(draw.mock.calls[0]![0].state.scrollY.runs).toBe(2517);
    expect(painted.eventCards.find(card => card.id === anchor.id)?.y).toBe(anchor.y);
    expect(onScroll).toHaveBeenCalledExactlyOnceWith('runs', 80);
    // The store commit must neither apply the insertion twice nor rebuild.
    const paintedSnapshot = internal.snapshot;
    const committed = { ...internal.snapshot, state: { ...internal.snapshot.state,
      scrollY: { ...internal.snapshot.state.scrollY },
    } };
    expect(renderer.render(committed)).toBe(false);
    expect(internal.snapshot).toBe(paintedSnapshot);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(onScroll).toHaveBeenCalledTimes(1);
    internal.snapshot = first;
    internal.renderTimed({ ...next, state: { ...first.state,
      scrollY: { ...first.state.scrollY, runs: 0 },
    } }, true);
    expect(internal.snapshot.state.scrollY.runs).toBe(0);
    expect(onScroll).toHaveBeenCalledTimes(1);
    // Choosing another filter or run is deliberate navigation.
    internal.snapshot = first;
    internal.renderTimed({ ...next, state: { ...first.state,
      runFilters: { ...first.state.runFilters, kind: 'tool' },
    } }, true);
    expect(internal.snapshot.state.scrollY.runs).toBe(2437);
    internal.snapshot = first;
    internal.renderTimed({ ...next, data: { ...next.data, run: makeRun(events, { id: 'other' }) } }, true);
    expect(onScroll).toHaveBeenCalledTimes(1);
  });

  it.each([0, 2437])('preserves independent minimap browsing when live rows arrive (cards at %s)', scrollY => {
    const events = Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`));
    const first = makeSnapshot({ scrollY: { ...makeSnapshot().state.scrollY, runs: scrollY } },
      { run: makeRun(events) });
    const before = createRecordingCtx();
    drawRuns(before, first, 1280, 800);
    before.timelineMinimapScroll!.move(735);
    const position = before.timelineMinimapPosition!.position;
    const row = Math.floor(position);
    const id = before.metrics.timelineViewport!.eventIds[row - 1]!;
    const barY = before.metrics.hitTargets.find(target => target.id === `run.timeline.row.${row}`)!.y;
    const after = createRecordingCtx();
    after.timelineMinimapPosition = before.timelineMinimapPosition;
    drawRuns(after, { ...first, state: { ...first.state,
      scrollY: { ...first.state.scrollY, runs: scrollY === 0 ? 0 : scrollY + 80 },
    }, data: { ...first.data, run: makeRun([...events, makeLlmEvent('new-1'), makeLlmEvent('new-2')]) } }, 1280, 800);
    expect(after.timelineMinimapPosition!.position).toBe(position + 2);
    expect(after.metrics.timelineViewport!.eventIds[row + 1]).toBe(id);
    expect(after.metrics.hitTargets.find(target => target.id === `run.timeline.row.${row + 2}`)!.y).toBeCloseTo(barY);
  });

  it('keeps a bounded minimap fixed while its timeline scrolls and maps clicks to filtered rows', () => {
    const events = Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`));
    const ctx = createRecordingCtx();
    const onActivate = vi.fn();
    drawRuns(ctx, { ...makeSnapshot({}, { run: makeRun(events) }), onActivate }, 1280, 800);
    const rail = ctx.root.getChildByLabel('timeline-minimap', true)!;
    const targets = ctx.metrics.hitTargets.filter(target => target.id.startsWith('run.timeline.row.'));
    expect(targets.length).toBeGreaterThan(2);
    expect(targets.length).toBeLessThan(80);
    expect(targets[0]!.id).toBe('run.timeline.row.0');
    expect(targets.at(-1)!.id).toBe(`run.timeline.row.${targets.length - 1}`);
    expect(targets.length).toBeLessThanOrEqual(40);
    const position = { x: rail.x, y: rail.y };
    const bounds = targets.map(target => ({ ...target }));
    ctx.runsScroll!.move(20);
    expect({ x: rail.x, y: rail.y }).toEqual(position);
    expect(targets).toEqual(bounds);
    for (const card of ctx.eventCards) expect(card.x + card.width).toBeLessThan(rail.x);
    const visited = new Set(targets.map(target => target.id));
    const ink = rail.getChildByLabel('timeline-minimap-bars', true) as Graphics;
    const alphas = () => ink.context.instructions.filter(instruction => instruction.action === 'stroke')
      .map(instruction => instruction.data.style.alpha);
    expect(alphas()[0]).toBeGreaterThan(alphas().at(-1)!);
    // Traverse every row, including ones the old sampled minimap omitted.
    for (let step = 0; step < 202; step++) {
      ctx.timelineMinimapScroll!.move(10);
      for (const target of targets) visited.add(target.id);
      expect(ctx.metrics.hitTargets.filter(target => target.id.startsWith('run.timeline.row.'))).toHaveLength(targets.length);
    }
    expect(visited.size).toBe(202);
    expect(targets.at(-1)!.id).toBe('run.timeline.row.201');
    expect(ctx.tooltips.some(region => region.text.startsWith('Run started'))).toBe(true);
    rail.getChildByLabel(targets.at(-1)!.id, true)!.emit('pointertap', {} as FederatedPointerEvent);
    expect(onActivate).toHaveBeenCalledWith('run.timeline.row.201');
    expect(alphas()[0]).toBeLessThan(alphas().at(-1)!);
    ctx.timelineMinimapScroll!.move(-500);
    expect(alphas()[0]).toBeLessThan(alphas()[4]!);
    expect(alphas().at(-1)).toBeLessThan(alphas().at(-5)!);
    // Main-card movement re-centres the index, including retained-window moves.
    ctx.runsScroll!.move(ctx.metrics.timelineViewport!.rowHeight * 100);
    const ids = targets.map(target => Number(target.id.slice('run.timeline.row.'.length)));
    expect(ids).toContain(100);
    expect(ids).toEqual(Array.from({ length: ids.length }, (_, i) => ids[0]! + i));
    ctx.runsScroll!.move(0);
    expect(targets[0]!.id).toBe('run.timeline.row.0');

    const filtered = createRecordingCtx();
    drawRuns(filtered, makeSnapshot({ runFilters: { kind: 'tool', role: 'all', branchId: 'all' } },
      { run: makeRun([...events, { id: 'only-tool', kind: 'tool', ts: 1000, name: 'read_file' }]) }), 1280, 800);
    expect(filtered.metrics.hitTargets.filter(target => target.id.startsWith('run.timeline.row.'))
      .map(target => target.id)).toEqual(['run.timeline.row.0', 'run.timeline.row.1', 'run.timeline.row.2']);
    expect(filtered.metrics.timelineViewport!.eventIds).toEqual(['only-tool']);
    expect(filtered.tooltips.some(region => region.text.includes('Read file'))).toBe(true);
    const preview = filtered.tooltips.find(region => region.text.includes('Read file'));
    expect(preview).toMatchObject({ placement: 'left', instant: true });
    const filteredRail = filtered.root.getChildByLabel('timeline-minimap', true)!;
    const filteredInk = filteredRail.getChildByLabel('timeline-minimap-bars', true) as Graphics;
    const colors = () => filteredInk.context.instructions.filter(instruction => instruction.action === 'stroke')
      .map(instruction => instruction.data.style.color);
    // The two bookends keep their card accents; read_file keeps its tool blue.
    expect(colors()).toEqual([GPU_COLORS.success, 0x38bdf8, GPU_COLORS.primary]);
    filteredRail.getChildByLabel('run.timeline.row.1', true)!.emit('pointerover', {} as FederatedPointerEvent);
    expect(colors()).toEqual([GPU_COLORS.success, 0x38bdf8, GPU_COLORS.primary]);
  });

  it.each([false, true])('animates a clicked minimap bar across the selection rebuild (reduced motion: %s)', reduced => {
    setReducedMotionOverrideForTests(reduced);
    const events = Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`));
    const snapshot = makeSnapshot({}, { run: makeRun(events) });
    const before = createRecordingCtx();
    drawRuns(before, snapshot, 1280, 800);
    before.timelineMinimapScroll!.move(500);
    const row = 80;
    const id = `run.timeline.row.${row}`;
    const target = (ctx: RecordingCtx) => ctx.metrics.hitTargets.find(target => target.id === id)!;
    const originY = target(before).y;
    before.root.getChildByLabel(id, true)!.emit('pointertap', {} as FederatedPointerEvent);
    const viewport = before.metrics.timelineViewport!;
    const scrollY = viewport.contentTopPadding + (row + 0.5) * viewport.rowHeight - viewport.height / 2;
    const after = createRecordingCtx();
    after.timelineMinimapMotion = before.timelineMinimapMotion;
    drawRuns(after, { ...snapshot, state: { ...snapshot.state,
      selectedEventId: viewport.eventIds[row - viewport.rowOffset]!,
      scrollY: { ...snapshot.state.scrollY, runs: scrollY },
    } }, 1280, 800);
    const destinationY = after.timelineMinimapMotion?.target;
    if (reduced) {
      expect(after.timelineMinimapMotion).toBeNull();
      expect(target(after).y).not.toBe(originY);
      return;
    }
    expect(destinationY).not.toBeNull();
    expect(target(after).y).toBe(originY);
    after.tickers.forEach(tick => tick({ deltaMS: 40 } as Ticker));
    const intermediateY = target(after).y;
    expect(intermediateY).not.toBe(originY);
    expect(after.timelineMinimapMotion).not.toBeNull();
    const preview = after.tooltips.find(region => region.y === intermediateY && region.width === 36);
    expect(preview).toBeDefined();
    after.tickers.forEach(tick => tick({ deltaMS: 120 } as Ticker));
    expect(after.timelineMinimapMotion).toBeNull();
    expect(Math.abs(target(after).y - originY)).toBeGreaterThan(Math.abs(intermediateY - originY));
    expect(after.metrics.hitTargets.filter(target => target.id.startsWith('run.timeline.row.')).length).toBeLessThanOrEqual(40);
  });

  it('animates retained minimap navigation and lets a manual gesture interrupt it', () => {
    setReducedMotionOverrideForTests(false);
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: makeRun(Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`))) }), 1280, 800);
    ctx.timelineMinimapScroll!.move(500);
    ctx.root.getChildByLabel('run.timeline.row.80', true)!.emit('pointertap', {} as FederatedPointerEvent);
    ctx.runsScroll!.move(3000);
    expect(ctx.timelineMinimapMotion?.target).not.toBeNull();
    ctx.tickers.forEach(tick => tick({ deltaMS: 40 } as Ticker));
    expect(ctx.timelineMinimapMotion?.position).not.toBe(50);
    ctx.timelineMinimapScroll!.move(-20);
    expect(ctx.timelineMinimapMotion).toBeNull();
    const positions = ctx.metrics.hitTargets.filter(target => target.id.startsWith('run.timeline.row.')).map(target => ({ ...target }));
    ctx.tickers.forEach(tick => tick({ deltaMS: 200 } as Ticker));
    expect(ctx.metrics.hitTargets.filter(target => target.id.startsWith('run.timeline.row.'))).toEqual(positions);
  });

  it.each([false, true])('centres a selected central card without moving the cards (reduced motion: %s)', reduced => {
    setReducedMotionOverrideForTests(reduced);
    const snapshot = makeSnapshot({ scrollY: { ...makeState().scrollY, runs: 3000 } }, {
      run: makeRun(Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`))),
    });
    const before = createRecordingCtx();
    drawRuns(before, snapshot, 1280, 800);
    before.timelineMinimapScroll!.move(250);
    const viewport = before.metrics.timelineViewport!;
    const row = 80;
    const eventId = viewport.eventIds[row - viewport.rowOffset]!;
    const card = before.eventCards.find(card => card.id === eventId)!;
    card.content.emit('pointertap', {} as FederatedPointerEvent);
    if (!reduced) expect(before.timelineMinimapMotion?.target).toBeDefined();
    const after = createRecordingCtx();
    after.timelineMinimapMotion = before.timelineMinimapMotion;
    after.timelineMinimapPosition = before.timelineMinimapPosition;
    const selected = { ...snapshot, state: { ...snapshot.state, selectedEventId: eventId } };
    drawRuns(after, selected, 1280, 800);
    if (!reduced) {
      const from = after.timelineMinimapMotion!.position;
      after.tickers.forEach(tick => tick({ deltaMS: 40 } as Ticker));
      expect(after.timelineMinimapMotion!.position).not.toBe(from);
      after.tickers.forEach(tick => tick({ deltaMS: 120 } as Ticker));
    }
    expect(after.timelineMinimapMotion).toBeNull();
    expect(after.metrics.timelineViewport!.scrollY).toBe(3000);
    const target = after.metrics.hitTargets.find(target => target.id === `run.timeline.row.${row}`)!;
    const bounds = after.timelineMinimapScroll!.bounds;
    expect(target.y + target.height / 2).toBeCloseTo(bounds.y + bounds.height / 2);
    // A subsequent scene refresh keeps the centred position.
    const refreshed = createRecordingCtx();
    refreshed.timelineMinimapPosition = after.timelineMinimapPosition;
    drawRuns(refreshed, selected, 1280, 800);
    expect(refreshed.metrics.hitTargets.find(entry => entry.id === target.id)?.y).toBeCloseTo(target.y);
    expect(refreshed.timelineMinimapPosition!.position).toBe(after.timelineMinimapPosition!.position);
    // Clicking the same card again also recentres after manually browsing away.
    refreshed.timelineMinimapScroll!.move(200);
    refreshed.eventCards.find(card => card.id === eventId)!.content.emit('pointertap', {} as FederatedPointerEvent);
    refreshed.tickers.forEach(tick => tick({ deltaMS: 160 } as Ticker));
    expect(refreshed.timelineMinimapPosition!.position).toBe(after.timelineMinimapPosition!.position);
  });

  it('lets a card scroll cancel recentring across a full scene rebuild', () => {
    const snapshot = makeSnapshot({}, { run: makeRun(Array.from({ length: 200 }, (_, i) => makeLlmEvent(`e${i}`))) });
    const before = createRecordingCtx();
    drawRuns(before, snapshot, 1280, 800);
    before.root.getChildByLabel('run.timeline.row.0', true)!.emit('pointertap', {} as FederatedPointerEvent);
    before.runsScroll!.move(0);
    expect(before.timelineMinimapMotion!.target).toBe(0);
    const after = createRecordingCtx();
    after.timelineMinimapMotion = before.timelineMinimapMotion;
    after.timelineMinimapPosition = before.timelineMinimapPosition;
    drawRuns(after, { ...snapshot, state: { ...snapshot.state, scrollY: { ...snapshot.state.scrollY, runs: 2200 } } }, 1280, 800);
    expect(after.timelineMinimapMotion).toBeNull();
    expect(after.timelineMinimapPosition!.position).toBeGreaterThan(0);
  });

  it('reuses only scroll updates; data, filters and window crossings rebuild', () => {
    const renderer = new GpuRenderer();
    const first = makeSnapshot({ view: 'runs' });
    const move = vi.fn();
    const internals = renderer as unknown as {
      snapshot: GpuRenderSnapshot;
      runsScrollWidth: number;
      runsScrollHeight: number;
      anchorCastShadows(): void;
      updateCastShadows(): void;
      renderScene(snapshot: GpuRenderSnapshot): void;
      app: { screen: { width: number; height: number } };
      host: { clientWidth: number; clientHeight: number } | null;
    };
    internals.app = { screen: { width: 1280, height: 800 } };
    internals.runsScrollWidth = 1280;
    internals.runsScrollHeight = 800;
    internals.anchorCastShadows = () => {};
    internals.updateCastShadows = () => {};
    const rebuild = vi.spyOn(internals, 'renderScene').mockImplementation(() => {});
    renderer.runsScroll = { origin: 0, min: 0, max: 200, overscan: 200, move };
    renderer.scrollMax.runs = 1000;
    const at = (y: number) => ({ ...first, state: { ...first.state, scrollY: { ...first.state.scrollY, runs: y } } });
    internals.snapshot = first;
    renderer.render(at(50));
    expect(move).toHaveBeenCalledWith(50);
    expect(rebuild).not.toHaveBeenCalled();
    renderer.render({ ...at(60), data: { ...first.data, run: makeRun([]) } });
    expect(rebuild).toHaveBeenCalledTimes(1);
    renderer.render({ ...at(60), state: { ...at(60).state, selectedEventId: 'e1' } });
    expect(rebuild).toHaveBeenCalledTimes(2);
    renderer.render(at(201));
    expect(rebuild).toHaveBeenCalledTimes(3);
    renderer.render(at(60), true);
    expect(rebuild).toHaveBeenCalledTimes(4);
    internals.host = { clientWidth: 900, clientHeight: 800 };
    renderer.render(at(60));
    expect(rebuild).toHaveBeenCalledTimes(5);
  });

  it('re-centres the retained window in the pause after a scroll, not mid-gesture', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const renderer = new GpuRenderer();
    const first = makeSnapshot({ view: 'runs' });
    const internals = renderer as unknown as {
      initialized: boolean;
      snapshot: GpuRenderSnapshot;
      runsScrollWidth: number;
      runsScrollHeight: number;
      lastInteractionAt: number;
      anchorCastShadows(): void;
      updateCastShadows(): void;
      renderScene(snapshot: GpuRenderSnapshot): void;
      app: unknown;
    };
    internals.initialized = true;
    internals.app = { screen: { width: 1280, height: 800 }, canvas: { closest: () => null } };
    internals.runsScrollWidth = 1280;
    internals.runsScrollHeight = 800;
    internals.anchorCastShadows = () => {};
    internals.updateCastShadows = () => {};
    const drawn: GpuRenderSnapshot[] = [];
    vi.spyOn(internals, 'renderScene').mockImplementation((snapshot) => {
      drawn.push(snapshot);
      internals.snapshot = snapshot;
      renderer.runsScroll = {
        origin: snapshot.state.scrollY.runs,
        min: Math.max(0, snapshot.state.scrollY.runs - 800),
        max: snapshot.state.scrollY.runs + 800,
        overscan: 800,
        move: () => {},
      };
    });
    const landed = vi.fn();
    renderer.onDeferredRender = landed;
    const at = (y: number) => ({ ...first, state: { ...first.state, scrollY: { ...first.state.scrollY, runs: y } } });
    try {
      renderer.scrollMax.runs = 5_000;
      renderer.render(at(1_000), true);
      expect(drawn).toHaveLength(1);
      // Well inside the window: moved, and kept after the pause.
      internals.lastInteractionAt = performance.now();
      renderer.render(at(1_300));
      vi.advanceTimersByTime(1_000);
      expect(drawn).toHaveLength(1);
      // Past half the overscan: nothing is rebuilt while the wheel turns...
      internals.lastInteractionAt = performance.now();
      renderer.render(at(1_500));
      vi.advanceTimersByTime(300);
      internals.lastInteractionAt = performance.now();
      vi.advanceTimersByTime(300);
      expect(drawn).toHaveLength(1);
      // ...and the window is rebuilt around the reader once they stop.
      vi.advanceTimersByTime(200);
      expect(drawn).toEqual([at(1_000), at(1_500)]);
      expect(landed).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Three tiny values — `Status ✓ Success`, `Path server.mjs`, `Bytes 4727` —
 * took a full-width card each and ~200 vertical pixels of a 500px pane, so the
 * rest of a tool result sat below the fold (2026-09-21). Small fields now
 * share a row. Asserted through `drawRuns`, the pane a viewer actually reads,
 * not through the layout helper alone.
 */
describe('drawRuns — paired detail fields', () => {
  const WIDTH = 1280;
  const HEIGHT = 800;

  function toolRun(result: Record<string, unknown>, args: Record<string, unknown> = {}): VizRun {
    return makeRun([
      {
        id: 'tool-1',
        ts: Date.parse('2026-08-14T10:01:00.000Z'),
        kind: 'tool',
        name: 'write_file',
        actor: { tier: 1, name: 'Methane' },
        args,
        result,
      },
    ]);
  }

  /** Every label drawn inside the scrolled detail layer, with its position. */
  function detailTexts(ctx: RecordingCtx) {
    const layer = ctx.texts.filter((entry) =>
      typeof entry.parent.label === 'string' && entry.parent.label.startsWith('event-detail:')
    );
    return layer;
  }
  function labelAt(ctx: RecordingCtx, value: string) {
    return detailTexts(ctx).find((entry) => entry.value === value);
  }

  it('packs three small detail fields onto one row, a column apart', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot(
        { selectedEventId: 'tool-1' },
        { run: toolRun({ ok: true, path: 'server.mjs', bytes: 4727 }) }
      ),
      WIDTH,
      HEIGHT
    );

    const status = labelAt(ctx, 'Status');
    const path = labelAt(ctx, 'Path');
    const bytes = labelAt(ctx, 'Bytes');
    expect(status).toBeDefined();
    expect(path).toBeDefined();
    expect(bytes).toBeDefined();
    // One band: a verdict badge no longer owns a row of its own.
    expect(path!.y).toBe(status!.y);
    expect(bytes!.y).toBe(status!.y);
    // Three columns, in the projection's own order, left to right.
    const pane = runsPaneLayout(WIDTH);
    const nodeWidth = detailNodeWidth(pane.rightWidth - 42, 0);
    const columnWidth = detailColumnWidth(nodeWidth, 3);
    expect(columnWidth).toBeGreaterThanOrEqual(DETAIL_CARD_MIN_WIDTH);
    expect(path!.x - status!.x).toBeGreaterThanOrEqual(columnWidth);
    expect(bytes!.x - path!.x).toBeGreaterThanOrEqual(columnWidth);
    // The last card is flush with the right edge a full-width card would have.
    expect(bytes!.x - status!.x).toBe(nodeWidth - columnWidth);
  });

  it('keeps a value too long to share a line on its own full-width row', () => {
    const long = 'x'.repeat(COMPACT_VALUE_MAX_CHARS + 1);
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot(
        { selectedEventId: 'tool-1' },
        { run: toolRun({ path: long, bytes: 4727 }) }
      ),
      WIDTH,
      HEIGHT
    );
    const path = labelAt(ctx, 'Path');
    const bytes = labelAt(ctx, 'Bytes');
    expect(path).toBeDefined();
    expect(bytes).toBeDefined();
    expect(bytes!.y).toBeGreaterThan(path!.y);
    expect(bytes!.x).toBe(path!.x);
  });

  it('falls back to one column when a column would be illegibly narrow', () => {
    // The pane's own two-pane floor: a nested level there cannot hold two
    // minimum cards plus their gutter, so pairing must not be attempted.
    const narrow = detailNodeWidth(DETAIL_CARD_MIN_WIDTH * 2 + DETAIL_PAIR_GAP - 1, 0);
    expect(detailColumnWidth(narrow)).toBeLessThan(DETAIL_CARD_MIN_WIDTH);
  });

  it('still bounds and masks the detail scroll after pairing', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot(
        { selectedEventId: 'tool-1' },
        {
          run: toolRun(
            { ok: true, path: 'server.mjs', bytes: 4727, stdout: 'built\n'.repeat(400) },
            { path: 'server.mjs' }
          ),
        }
      ),
      WIDTH,
      HEIGHT
    );
    expect(ctx.detailBounds).not.toBeNull();
    expect(ctx.detailScrollMax).toBeGreaterThan(0);
    expect(overflowPanes(ctx.root).length).toBe(1);
    // ONE rectangle over the whole pane viewport, never one per column.
    expect(ctx.detailBounds!.width).toBeGreaterThan(detailColumnWidth(ctx.detailBounds!.width) * 2 - 1);
  });
});

describe('the run timeline decision column', () => {
  it('ends every verdict on one margin, whatever the verdict says', () => {
    // Widths a real pair produces: `✕ rejected` is the wider of the two, and
    // that difference is exactly what a left-aligned column turned into a
    // ragged right edge.
    const cardWidth = 520;
    const rejected = eventDecisionLeft(cardWidth, 62);
    const approved = eventDecisionLeft(cardWidth, 54);
    expect(rejected + 62).toBe(approved + 54);
    // And the margin it ends on is the one the title keeps on the left, so
    // the row is symmetrical rather than merely consistent with itself.
    expect(cardWidth - (rejected + 62)).toBe(11);
    // A narrower card moves the column with it; nothing here is absolute.
    expect(eventDecisionLeft(320, 62)).toBe(rejected - 200);
  });
});

/**
 * An incomplete run tells the person who asked for the work what to do next,
 * in words that are not the acceptor's technical prose (2026-09-25: the Runs
 * view printed the raw catalog key `runs.flag.partial`, and the Projects row
 * printed the refusal — about a README and a loopback probe — in red).
 */
describe('incomplete (partial) runs guide the next step', () => {
  const WIDTH = 1400;
  const HEIGHT = 900;
  const projectId = '9d1e7c1a-2b3c-4d5e-8f90-a1b2c3d4e5f6';
  const refusal = 'README records a durable numeric loopback probe';
  const project = (imported = false) => ({
    projectId,
    name: 'Tasks',
    slug: 'tasks',
    status: 'active' as const,
    family: 'build',
    repositoryTarget: {
      installationId: '501',
      owner: 'atoma-org',
      name: 'tasks',
      visibility: 'private' as const,
      ...(imported ? { source: { owner: 'someone', name: 'tasks', mode: 'pull-request' as const } } : {}),
    },
    repositoryStatus: 'ready' as const,
    repositoryFullName: 'atoma-org/tasks',
    repositoryUrl: 'https://github.com/atoma-org/tasks',
    repositoryError: null,
    createdAt: '2026-09-25T00:00:00.000Z',
    updatedAt: '2026-09-25T00:00:00.000Z',
  });
  const refusedRun = () =>
    makeRun([makeLlmEvent('a')], { result: { summary: 'done', refusal } });
  const indexEntry = {
    id: 'run-1',
    label: 'build-app: Make the task list responsive',
    goal: 'Make the task list responsive',
    startedAt: '2026-08-14T10:00:00.000Z',
    endedAt: '2026-08-14T10:30:00.000Z',
    projectId,
  };

  it('has a label for every run status, on both surfaces', () => {
    const en = I18N_CATALOGS.en;
    for (const status of ['live', 'abandoned', 'cancelled', 'failed', 'partial', 'delivered']) {
      expect(en[`runs.flag.${status}`], status).toBeTruthy();
    }
    for (const status of ['queued', 'running', 'delivered', 'partial', 'failed', 'cancelled']) {
      expect(en[`projects.runStatus.${status}`], status).toBeTruthy();
    }
  });

  it('names the cause from the typed reasons, and they compose', () => {
    expect(landingCause({ refusal })).toBe('refused');
    expect(landingCause({ unfinishedPhases: ['ship'] })).toBe('budget');
    expect(landingCause({ unfinishedPhases: ['ship'], refusal })).toBe('both');
    expect(landingCause({})).toBeNull();
  });

  // Review 2026-10-16, group B: a step that failed its checks holds back the
  // steps depending on it. Those are unfinished too, but the clock did not cut
  // them, and after that sentence "the work was done" would be false.
  it('says when a failed step held others back, one sentence per fact', () => {
    const entry = 'wire the CLI (not started: its prerequisite "write add.ts" failed its parent-owned acceptance suite)';
    expect(landingCause({ unfinishedPhases: [entry], blockedPhases: [entry] })).toBeNull();
    expect(landingCause({ unfinishedPhases: ['ship', entry], blockedPhases: [entry] })).toBe('budget');
    expect(landingCause({ unfinishedPhases: [entry], blockedPhases: [entry], refusal })).toBe('refused');
    expect(partialCauseKeys({ cause: null, blocked: true })).toEqual(['run.partial.blocked']);
    expect(partialCauseKeys({ cause: 'budget', blocked: true })).toEqual(['run.partial.blocked', 'run.partial.cause.budget']);
    expect(partialCauseKeys({ cause: 'refused', blocked: true })).toEqual(['run.partial.blocked', 'run.partial.cause.refusedAfter']);
    expect(partialCauseKeys({ cause: 'refused', blocked: false })).toEqual(['run.partial.cause.refused']);
    for (const key of ['run.partial.blocked', 'run.partial.cause.refusedAfter']) expect(I18N_CATALOGS.en[key], key).toBeTruthy();

    const ctx = createRecordingCtx();
    const run = makeRun([makeLlmEvent('a')], { result: { summary: 'INCOMPLETE', unfinishedPhases: [entry], blockedPhases: [entry], refusal } });
    drawRuns(ctx, makeSnapshot({}, { run, runs: [indexEntry], projects: [project()] }), WIDTH, HEIGHT);
    const texts = ctx.texts.map((entry) => entry.value);
    expect(texts).toContain(t('runs.flag.partial'));
    expect(texts).toContain(`${t('run.partial.blocked')} ${t('run.partial.cause.refusedAfter')}`);
    expect(texts.some((value) => value.includes(t('run.partial.cause.refused')))).toBe(false);
    expect(texts).toContain(t('run.partial.next.continue'));
  });

  it('says what happened, that the work is kept, and offers to continue', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({}, { run: refusedRun(), runs: [indexEntry], projects: [project()] }),
      WIDTH,
      HEIGHT
    );
    const texts = ctx.texts.map((entry) => entry.value);
    expect(texts).toContain(t('runs.flag.partial'));
    expect(texts).toContain(t('run.partial.cause.refused'));
    expect(texts).toContain(t('run.partial.next.continue'));
    // The acceptor's words stay reachable, under a heading that says what they are.
    expect(texts).toContain(t('run.partial.details').toUpperCase());
    expect(texts.some((value) => value.includes(refusal))).toBe(true);
    const button = ctx.buttons.find((candidate) => candidate.id === `${PARTIAL_CONTINUE_PREFIX}${projectId}`);
    expect(button?.label).toBe(t('run.partial.action.continue'));
  });

  it('does not promise kept work for a project imported from GitHub', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({}, { run: refusedRun(), runs: [indexEntry], projects: [project(true)] }),
      WIDTH,
      HEIGHT
    );
    const texts = ctx.texts.map((entry) => entry.value);
    expect(texts).toContain(t('run.partial.next.imported'));
    expect(texts).not.toContain(t('run.partial.next.continue'));
    const button = ctx.buttons.find((candidate) => candidate.id.startsWith(PARTIAL_CONTINUE_PREFIX));
    expect(button?.label).toBe(t('run.partial.action.retry'));
  });

  it('never promises that the project continues a comparison rerun (2026-09-25 review, 2.7)', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({}, { run: refusedRun(), runs: [{ ...indexEntry, rerunOf: 'origin-run' }], projects: [project()] }),
      WIDTH,
      HEIGHT
    );
    const texts = ctx.texts.map((entry) => entry.value);
    expect(texts).toContain(t('run.partial.next.rerun'));
    expect(texts).not.toContain(t('run.partial.next.continue'));
    expect(ctx.buttons.some((candidate) => candidate.id.startsWith(PARTIAL_CONTINUE_PREFIX))).toBe(false);
  });

  it('does not promise to continue a partial a later run of the project superseded (2026-09-25 adversarial review)', () => {
    const later = { ...indexEntry, id: 'run-2', startedAt: '2026-08-15T10:00:00.000Z', endedAt: '2026-08-15T10:30:00.000Z' };
    const draw = (runs: RunIndexEntry[]) => {
      const ctx = createRecordingCtx();
      drawRuns(ctx, makeSnapshot({}, { run: refusedRun(), runs: [indexEntry, ...runs], projects: [project()] }), WIDTH, HEIGHT);
      return { texts: ctx.texts.map((entry) => entry.value), continues: ctx.buttons.some((candidate) => candidate.id.startsWith(PARTIAL_CONTINUE_PREFIX)) };
    };
    const superseded = draw([later]);
    expect(superseded.texts).toContain(t('run.partial.next.superseded'));
    expect(superseded.texts).not.toContain(t('run.partial.next.continue'));
    expect(superseded.continues).toBe(true);
    // The server refuses (409) a next run whose latest workspace expired
    // (`previousSeedRun`): the card must not promise a fresh start instead
    // (code review 2026-10-09 2.23).
    expect(t('run.partial.next.superseded')).not.toMatch(/afresh|from scratch/i);
    expect(t('run.partial.next.superseded')).toMatch(/expired.*restored/);
    // A later run that failed, is still live, or is a comparison rerun seeds
    // nothing: this partial is still what the next run continues.
    const { endedAt: _ended, ...live } = later;
    for (const other of [{ ...later, hasError: true }, { ...live, inFlight: true }, { ...later, rerunOf: 'run-1' }]) {
      const kept = draw([other]);
      expect(kept.texts).toContain(t('run.partial.next.continue'));
      expect(kept.continues).toBe(true);
    }
  });

  it('offers no continue control for a run outside a project', () => {
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run: refusedRun() }), WIDTH, HEIGHT);
    expect(ctx.texts.map((entry) => entry.value)).toContain(t('run.partial.cause.refused'));
    expect(ctx.buttons.some((candidate) => candidate.id.startsWith(PARTIAL_CONTINUE_PREFIX))).toBe(false);
  });

  it('shows no guidance on a delivered run', () => {
    const ctx = createRecordingCtx();
    drawRuns(
      ctx,
      makeSnapshot({}, { run: makeRun([makeLlmEvent('a')]), runs: [indexEntry], projects: [project()] }),
      WIDTH,
      HEIGHT
    );
    const texts = ctx.texts.map((entry) => entry.value);
    expect(texts.some((value) => value.startsWith(t('run.partial.cause.refused')))).toBe(false);
    expect(ctx.buttons.some((candidate) => candidate.id.startsWith(PARTIAL_CONTINUE_PREFIX))).toBe(false);
  });

  it('replaces the technical refusal on the newest project row with a plain next step', () => {
    const projectRun = (id: string, createdAt: string) => ({
      projectRunId: id,
      projectId,
      goal: 'Make the task list responsive',
      status: 'partial' as const,
      traceId: id,
      costUsd: 0.22,
      durationS: 944,
      error: `run landed and was not delivered; refused at delivery: ${refusal}`,
      createdAt,
      endedAt: createdAt,
      publication: null,
    });
    const ctx = createRecordingCtx();
    drawProjects(
      ctx,
      makeSnapshot(
        { view: 'projects', selectedProjectId: projectId },
        {
          auth: makeAuth({
            displayName: 'Alice',
            activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:owner' },
          }),
          projects: [project()],
          projectRuns: {
            [projectId]: [
              projectRun('newer', '2026-09-25T02:00:00.000Z'),
              projectRun('older', '2026-09-25T01:00:00.000Z'),
            ],
          },
        }
      ),
      1280,
      720
    );
    const texts = ctx.texts.map((entry) => String(entry.value));
    const plain = t('projects.runPartial.continue');
    // Exactly one: an older incomplete row's "run again" is advice already taken.
    expect(texts.filter((value) => plain.startsWith(value.replace(/…$/, '')) && value.length > 8)).toHaveLength(1);
    expect(texts.some((value) => value.includes('loopback'))).toBe(false);
    expect(texts.some((value) => value.startsWith(t('projects.runStatus.partial')))).toBe(true);
  });

  it('wears the live crystal and LIVE on a running project row', () => {
    const ctx = createRecordingCtx();
    drawProjects(
      ctx,
      makeSnapshot(
        { view: 'projects', selectedProjectId: projectId },
        {
          auth: makeAuth({ activeOrganisation: { id: 'org-1', name: 'Org', role: 'org:owner' } }),
          projects: [project()],
          projectRuns: {
            [projectId]: [{
              projectRunId: 'live', projectId, goal: 'Evolve the collector', status: 'running' as const,
              traceId: 'live', costUsd: null, durationS: null, error: null,
              createdAt: '2026-10-14T08:00:00.000Z', endedAt: null, publication: null,
            }],
          },
        }
      ),
      1280,
      720
    );
    const texts = ctx.texts.map((entry) => String(entry.value));
    expect(texts).toContain(t('runs.status.live'));
    expect(texts).not.toContain(t('projects.runStatus.running'));
    const band = findByLabel(ctx.root, 'project-run-live-crystal');
    expect(band && findByLabel(band, 'live-atoma-crystal')).toBeTruthy();
  });
});


describe('project-grouped run picker', () => {
  const WIDTH = 1600;
  const HEIGHT = 900;
  it.each([
    { selectedRunId: 'a', selectedProjectId: null },
    { selectedRunId: 'a', selectedProjectId: 'b' },
    { selectedRunId: 'loading', selectedProjectId: 'a' },
  ])('scopes the canvas rows and counts to the current project (%j)', state => {
    const runs = [
      { id: 'a', projectId: 'a', projectSlug: 'same-name', label: 'First', startedAt: '2026-10-03' },
      { id: 'a-old', projectId: 'a', projectSlug: 'same-name', label: 'Previous', startedAt: '2026-10-02' },
      { id: 'b', projectId: 'b', projectSlug: 'same-name', label: 'Other', startedAt: '2026-10-01' },
      { id: 'operator', label: 'Local', startedAt: '2026-10-04' },
    ];
    const ctx = createRecordingCtx();
    drawRunPicker(ctx, makeSnapshot(state, { runs }), WIDTH, HEIGHT);
    expect(ctx.buttons.map(button => button.id)).toEqual(['run.select.a', 'run.select.a-old']);
    expect(ctx.texts.map(text => text.value)).toContain('2 / 2 RUNS');
    const searched = createRecordingCtx();
    drawRunPicker(searched, makeSnapshot({ ...state,
      search: { run: 'Other', registry: '', skills: '', displayName: '' },
    }, { runs }), WIDTH, HEIGHT);
    expect(searched.buttons).toHaveLength(0);
    expect(searched.texts.map(text => text.value)).toContain('0 / 2 RUNS');
  });

  // Review 2026-10-25: the picker said "✓ delivered" for a run whose results
  // were still on the customer's computer, while its header said waiting.
  it('marks a project run whose results wait on a computer as waiting, not with the trace\'s verdict', () => {
    const runs = [{ id: 'waiting', projectId: 'a', projectSlug: 'a', label: 'Booking page', startedAt: '2026-10-03',
      endedAt: '2026-10-03T00:10:00.000Z', projectRunId: 'waiting' }];
    const projectRun: VizProjectRun = { projectRunId: 'waiting', projectId: 'a', orgId: 'org-1', goal: 'Booking page', status: 'running',
      requestedByPrincipalId: 'person', traceId: 'waiting', costUsd: 0.4, durationS: null, error: null, publication: null,
      createdAt: '2026-10-03T00:00:00.000Z', endedAt: null, resultsWaiting: { since: '2026-10-03T00:10:00.000Z' } };
    const draw = (rows: VizProjectRun[]) => {
      const ctx = createRecordingCtx();
      drawRunPicker(ctx, makeSnapshot({ selectedRunId: 'other', selectedProjectId: 'a' }, { runs, projectRuns: { a: rows } }), WIDTH, HEIGHT);
      return ctx.buttons.find(button => button.id === 'run.select.waiting')!;
    };
    const waiting = draw([projectRun]);
    expect(waiting.label.startsWith(`${COMPUTE_RESULTS_WAITING_GLYPH} `)).toBe(true);
    expect(waiting.label.startsWith(RUN_STATUS_GLYPH.delivered)).toBe(false);
    expect(waiting.accent).toBe(GPU_COLORS.warning);
    // Delivered for real: its own verdict again.
    const delivered = draw([{ ...projectRun, status: 'delivered', resultsWaiting: null }]);
    expect(delivered.label.startsWith(`${RUN_STATUS_GLYPH.delivered} `)).toBe(true);
    expect(delivered.accent).not.toBe(GPU_COLORS.warning);
  });

  it('keeps projects together, prioritises live activity and never merges equal slugs', () => {
    const ctx = createRecordingCtx();
    const now = Date.now();
    const entry = (id: string, projectId: string, age: number) => ({
      id, projectId, projectSlug: projectId, label: id,
      startedAt: new Date(now - age * 60_000).toISOString(),
      endedAt: new Date(now - age * 60_000 + 1000).toISOString(),
    });
    const runs = [
      entry('recent', 'newest-project', 1),
      entry('old', 'newest-project', 100),
      entry('middle', 'middle-project', 5),
      { ...entry('live', 'live-project', 60), endedAt: undefined, inFlight: true, lastEventAt: now },
      { ...entry('other', 'another-project', 10), projectSlug: 'newest-project' },
      { ...entry('stale', 'stale-project', 120), endedAt: undefined, inFlight: true },
    ];
    const { scrollMax } = drawRunPicker(ctx, makeSnapshot({}, { runs }), WIDTH, HEIGHT);
    expect(ctx.buttons.map(button => button.id)).toEqual([
      'run.select.live', 'run.select.recent', 'run.select.old', 'run.select.middle', 'run.select.other',
    ]);
    const labels = ctx.texts.map(text => text.value);
    expect(labels.filter(label => label === 'newest-project')).toHaveLength(2);
    expect(labels.indexOf('live-project')).toBeLessThan(labels.indexOf('newest-project'));
    expect(labels).toContain('2 runs');
    const scrolled = createRecordingCtx();
    drawRunPicker(scrolled, makeSnapshot({ runPickerScrollY: scrollMax }, { runs }), WIDTH, HEIGHT);
    expect(scrolled.buttons.at(-1)!.id).toBe('run.select.stale');
  });

  it('filters within groups, preserves matching goals and omits empty projects', () => {
    const ctx = createRecordingCtx();
    drawRunPicker(ctx, makeSnapshot({ search: { run: 'needle', registry: '', skills: '', displayName: '' } }, { runs: [
      { id: 'a', projectId: 'a', projectSlug: 'Alpha', label: 'Summary', goal: 'Find the needle', startedAt: '2026-10-02', tokens: 144_000, costUsd: 0.32 },
      { id: 'a-old', projectId: 'a', projectSlug: 'Alpha', label: 'Initial draft', startedAt: '2026-10-01', tokens: 248_000, costUsd: 0.51 },
      { id: 'b', projectId: 'b', projectSlug: 'Beta', label: 'No match', startedAt: '2026-10-03', tokens: 133_000, costUsd: 0.24 },
    ] }), WIDTH, HEIGHT);
    expect(ctx.buttons.map(button => button.id)).toEqual(['run.select.a']);
    expect(ctx.texts.map(text => text.value)).toContain('Alpha');
    expect(ctx.texts.map(text => text.value)).not.toContain('Beta');
    expect(ctx.texts.map(text => text.value)).toContain('Total: 392k tokens · $0.83 USD');
    const project = ctx.texts.find(text => text.value === 'Alpha')!;
    const totals = ctx.texts.find(text => text.value === 'Total: 392k tokens · $0.83 USD')!;
    const row = ctx.buttons[0]!;
    expect(row.x).toBeGreaterThan(project.x);
    expect(totals.x).toBe(project.x);
    expect(totals.y).toBeGreaterThan(project.y);
    expect(row.y).toBeGreaterThan(totals.y + 10);
  });

  it('distinguishes zero spend, missing metrics and incomplete project totals', () => {
    const ctx = createRecordingCtx();
    const entry = (id: string, projectId: string) => ({ id, projectId, label: id, startedAt: '2026-10-02' });
    drawRunPicker(ctx, makeSnapshot({}, { runs: [
      { ...entry('zero', 'free'), tokens: 0, costUsd: 0 },
      entry('unknown', 'unknown'),
      { ...entry('known', 'partial'), tokens: 1200, costUsd: 0.08 },
      entry('missing', 'partial'),
    ] }), WIDTH, HEIGHT);
    const labels = ctx.texts.map(text => text.value);
    expect(labels).toContain('Total: 0 tokens · $0.00 USD');
    expect(labels).toContain('Recorded: — tokens · — USD');
    expect(labels).toContain('Recorded: 1.2k tokens · $0.08 USD');
  });

  it('includes group headings in scroll bounds and reaches the last run on a short viewport', () => {
    const runs = Array.from({ length: 60 }, (_, index) => ({
      id: `run-${index}`, label: `Run ${index}`, projectId: `project-${index}`, projectSlug: `Project ${index}`,
      startedAt: new Date(Date.UTC(2026, 9, 1) - index * 60_000).toISOString(),
    }));
    const first = createRecordingCtx();
    const { scrollMax, bounds } = drawRunPicker(first, makeSnapshot({}, { runs }), WIDTH, 400);
    expect(scrollMax).toBeGreaterThan(0);
    expect(first.buttons[0]!.id).toBe('run.select.run-0');
    expect(first.buttons.length).toBeLessThan(10);
    expect(bounds.bottom).toBeLessThanOrEqual(390);
    const last = createRecordingCtx();
    drawRunPicker(last, makeSnapshot({ runPickerScrollY: scrollMax }, { runs }), WIDTH, 400);
    expect(last.buttons.at(-1)!.id).toBe('run.select.run-59');
    expect(last.buttons.length).toBeLessThan(10);
    expect(last.buttons.at(-1)!.y + last.buttons.at(-1)!.height).toBeLessThanOrEqual(bounds.bottom);
  });
});

describe('drawLiveRuns', () => {
  const runs = [
    { projectRunId: 'run-a', projectId: 'project-a', projectName: 'Weather Lab', projectSlug: 'weather',
      orgId: 'org-a', orgName: 'Alice Org', goal: 'Build a weather dashboard',
      startedAt: '2026-10-09T10:00:00.000Z', traceId: 'run-a' },
    { projectRunId: 'run-b', projectId: 'project-b', projectName: 'Store', projectSlug: 'store',
      orgId: 'org-b', orgName: 'Bob Org', goal: 'Prepare the store',
      startedAt: null, traceId: null },
  ];
  it.each([360, 1280])('shows cross-org context and only opens available traces at width %i', width => {
    const ctx = createRecordingCtx();
    const snapshot = makeSnapshot({ view: 'liveRuns' }, { adminLiveRuns: runs });
    drawLiveRuns(ctx, snapshot, width, 720);
    const values = ctx.texts.map(text => text.value);
    expect(values).toEqual(expect.arrayContaining(['Alice Org', 'Bob Org', 'Weather Lab', 'Store', runs[0]!.goal]));
    expect(values).toContain('Preparing — no trace yet.');
    expect(ctx.buttons.map(button => button.id)).toEqual(['liveRuns.run.run-a']);
    expect(ctx.tooltips.some(tooltip => tooltip.text === runs[0]!.goal)).toBe(true);
    for (const button of ctx.buttons) {
      expect(button.x).toBeGreaterThanOrEqual(0);
      expect(button.x + button.width).toBeLessThanOrEqual(width);
    }
    expect(ctx.scrollMax.liveRuns).toBeGreaterThanOrEqual(0);
  });
  it('has an explicit empty state and a scrollable list', () => {
    const empty = createRecordingCtx();
    drawLiveRuns(empty, makeSnapshot({ view: 'liveRuns' }), 1280, 720);
    expect(empty.texts.map(text => text.value)).toContain('No run is in progress in any organisation.');
    const full = createRecordingCtx();
    drawLiveRuns(full, makeSnapshot({ view: 'liveRuns' }, { adminLiveRuns: Array.from({ length: 20 }, () => runs[0]!) }), 360, 600);
    expect(full.scrollMax.liveRuns).toBeGreaterThan(1000);
    expect(full.buttons.length).toBeLessThan(20);
  });
});


describe('platform overview', () => {
  it('balances operator tools and administration while keeping member access unchanged', () => {
    const admin = { viewer: { platformAdmin: true } };
    expect(visibleViews(admin)).toEqual(SIDEBAR_GROUPS.flatMap(group => group.views));
    expect(SIDEBAR_GROUPS.find(group => group.key === 'operate')?.views).toEqual(['liveRuns', 'burnin', 'journal', 'ledger', 'sentinel']);
    expect(SIDEBAR_GROUPS.find(group => group.key === 'admin')?.views).toEqual(['platform', 'wit', 'admin', 'announce']);
    expect(isRoutableView('platform', makeAuth())).toBe(false);
    expect(isRoutableView('platform', null)).toBe(false);
    expect(isRoutableView('platform', admin)).toBe(true);
  });
  it('does not turn unavailable project statistics into zero active projects', () => {
    const ctx = createRecordingCtx();
    const stats = platformStatsFixture(); stats.projects = null;
    drawPlatform(ctx, makeSnapshot({ view: 'platform' }, { platformStats: stats }), 1280, 720);
    expect(ctx.texts.some(text => text.value === '0 active projects')).toBe(false);
    expect(ctx.texts.some(text => text.value === '—')).toBe(true);
  });
  it.each([360, 800, 1400])('renders measured totals and scrollable charts at %ipx', width => {
    const ctx = createRecordingCtx();
    const snapshot = makeSnapshot({ view: 'platform' }, { platformStats: platformStatsFixture() });
    drawPlatform(ctx, snapshot, width, 720);
    expect(ctx.buttons.map(button => button.id)).toEqual(['platform.period.7', 'platform.period.30', 'platform.period.90']);
    expect(ctx.texts.some(text => text.value === 'Registered accounts')).toBe(true);
    expect(ctx.texts.some(text => text.value.includes('Traffic collection began'))).toBe(true);
    expect(ctx.scrollMax.platform).toBeGreaterThan(0);
    for (const button of ctx.buttons) {
      expect(button.width).toBeGreaterThan(0);
      expect(button.x + button.width).toBeLessThanOrEqual(width);
    }
  });
});


describe('compact presentation panels', () => {
  it.each([334, 390, 528])('opens Runs with the timeline visible at %ipx', width => {
    const run = makeRun(Array.from({ length: 25 }, (_, index) => makeLlmEvent(`event-${index}`)));
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({}, { run }), width, 844);
    expect(ctx.buttons.some(button => button.id === 'run.compact.summary')).toBe(true);
    expect(ctx.statCards).toHaveLength(0);
    expect(ctx.filterButtons).toHaveLength(0);
    expect(ctx.metrics.timelineViewport!.height).toBeGreaterThan(300);
  });

  it.each(['compactRunSummaryOpen', 'compactRunFiltersOpen'] as const)('bounds %s above a usable timeline', field => {
    const run = makeRun(Array.from({ length: 25 }, (_, index) => makeLlmEvent(`event-${index}`)));
    const ctx = createRecordingCtx();
    drawRuns(ctx, makeSnapshot({ [field]: true }, { run }), 334, 844);
    expect(ctx.detailBounds).not.toBeNull();
    expect(ctx.detailBounds!.height).toBeLessThanOrEqual(240);
    expect(ctx.metrics.timelineViewport!.height).toBeGreaterThan(200);
    expect(ctx.detailBounds!.y + ctx.detailBounds!.height).toBeLessThan(ctx.metrics.timelineViewport!.top);
  });

  it('keeps a compact registry selection when returning to its list', () => {
    const data = { registries: [REGISTRY_SUMMARY], registry: { registry: REGISTRY_SUMMARY, types: [makeRegistryType('Water')] } };
    const list = createRecordingCtx();
    drawRegistry(list, makeSnapshot({ view: 'registry', selectedRegistryAtom: 'Water' }, data), 334, 844);
    expect(list.buttons.some(button => button.id === 'registry.atom.Water' && button.active)).toBe(true);
    expect(list.buttons.some(button => button.id === 'detail.backList')).toBe(false);
    const detail = createRecordingCtx();
    drawRegistry(detail, makeSnapshot({ view: 'registry', selectedRegistryAtom: 'Water', compactDetailView: 'registry' }, data), 334, 844);
    expect(detail.buttons.some(button => button.id === 'detail.backList')).toBe(true);
    expect(detail.buttons.some(button => button.id === 'registry.atom.Water')).toBe(false);
  });

  it('shows a compact docs index or its article, never both squeezed together', () => {
    const index = createRecordingCtx();
    drawDocs(index, makeSnapshot({ view: 'docs' }), 334, 844);
    expect(index.buttons.filter(button => button.id.startsWith('docs.theme.'))).toHaveLength(DOC_THEMES.length);
    const article = createRecordingCtx();
    drawDocs(article, makeSnapshot({ view: 'docs', compactDetailView: 'docs' }), 334, 844);
    expect(article.buttons.some(button => button.id === 'detail.backList')).toBe(true);
    expect(article.buttons.some(button => button.id.startsWith('docs.theme.'))).toBe(false);
  });
});


describe('Wit reporting layout', () => {
  it.each([360, 800, 1400])('keeps reporting controls bounded at %ipx', width => {
    const ctx = createRecordingCtx();
    drawWit(ctx, makeSnapshot({ view: 'wit' }, { witReport: {
      generatedAt: '2026-11-10T00:00:00Z', runsScanned: 10, totalRuns: 20,
      unreadableRuns: 1, omittedEvents: 2, nextBefore: 'older', receipts: [],
    } }), width, 720);
    expect(ctx.texts.some(text => text.value.includes('Wit results'))).toBe(true);
    expect(ctx.buttons.some(button => button.id === 'wit.latest')).toBe(true);
    for (const button of ctx.buttons) {
      expect(button.x + button.width).toBeLessThanOrEqual(width);
      expect(button.width).toBeGreaterThan(0);
    }
    expect(ctx.scrollMax.wit).toBeGreaterThanOrEqual(0);
  });

  const receipt = (runLabel: string) => ({
    runId: 'run-1', projectId: null, runLabel, eventId: 'event-1', at: Date.UTC(2026, 10, 10), actor: 'Water',
    mode: 'check' as const, command: 'wit check a-rather-long-report-name.md --strict --cache .wit/cache',
    status: 'failed' as const, exitCode: 1, durationMs: 10,
    output: 'STALE a-rather-long-report-name.md:12 — command output differs from the cached block', outputTruncated: false,
  });
  const drawReceipt = (runLabel: string, width: number) => {
    const ctx = createRecordingCtx();
    drawWit(ctx, makeSnapshot({ view: 'wit' }, { witReport: {
      generatedAt: '2026-11-10T00:00:00Z', runsScanned: 1, totalRuns: 1,
      unreadableRuns: 0, omittedEvents: 0, nextBefore: null, receipts: [receipt(runLabel)],
    } }), width, 720);
    return ctx;
  };

  it('keeps a long receipt inside a 360px frame, its outcome on a line of its own', () => {
    const ctx = drawReceipt('Quarterly revenue analysis for the northern region', 360);
    const inner = viewFrame(360, 720).innerWidth;
    for (const text of ctx.texts.filter(entry => entry.parent !== ctx.root)) {
      expect(text.x + text.node.width).toBeLessThanOrEqual(VIEW_FRAME_PAD + inner + 0.5);
    }
    const status = ctx.texts.find(text => text.value === 'Nonzero exit')!;
    expect(status.x).toBe(VIEW_FRAME_PAD);
    expect(status.options?.color).toBe(GPU_COLORS.error);
  });

  it('colours the outcome beside the run label and sets the command in the recorded face', () => {
    const ctx = drawReceipt('Revenue analysis', 1400);
    const label = ctx.texts.find(text => text.value === 'Revenue analysis · ')!;
    const status = ctx.texts.find(text => text.value === 'Nonzero exit')!;
    expect(status.y).toBe(label.y);
    expect(status.x).toBe(label.x + ctx.measureText('Revenue analysis · ', { size: 15 }));
    expect(status.options?.color).toBe(GPU_COLORS.error);
    expect(ctx.texts.find(text => text.value.startsWith('wit check'))?.options?.mono).toBe(true);
  });
});


it('keeps the Wit loading crystal outside the scroll mask during a cached refresh', () => {
  const ctx = createRecordingCtx();
  drawWit(ctx, makeSnapshot({ view: 'wit', scrollY: { ...makeState().scrollY, wit: 400 } }, {
    witFetching: true, witReport: { generatedAt: '2026-11-10T00:00:00Z', runsScanned: 10, totalRuns: 20,
      unreadableRuns: 0, omittedEvents: 0, nextBefore: null, receipts: [] },
  }), 800, 720);
  expect(ctx.texts.some(text => text.value === 'Loading Wit results…')).toBe(true);
  const layer = findByLabel(ctx.root, 'loading-crystal');
  expect(layer && findByLabel(layer, 'loading-atoma-crystal')).toBeTruthy();
  expect(layer?.parent).toBe(ctx.root);
});
