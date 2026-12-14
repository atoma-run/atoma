import { UI_LAYOUT, UI_SPACE, UI_TYPE } from '../ui-layout.js';
import type { RendererCtx } from '../gpu-renderer.js';
import { GPU_COLORS, GPU_LAYOUT } from '../theme.js';

/**
 * THE COLUMN FRAME — one definition of what a view's central column looks
 * like, and where its title and content sit inside it.
 *
 * The app had grown two conventions: Registry, Skills, Docs and Runs framed
 * their column and put the view title INSIDE it, while Projects, Admin,
 * Settings and Burn-in left the title floating at y = 78 over the page and
 * framed only their content. Same product, two ideas of what a surface is.
 * Everything now reads from here, so a third convention cannot appear by
 * being written down somewhere else.
 *
 * `.gpu-project-mcp` and `.gpu-org-models-form` are DOM overlays that sit
 * INSIDE a frame. ui-layout.ts publishes the same geometry as CSS variables
 * so a change to the frame also moves its native overlays.
 */

/** Inset from the frame's own edge to its content. */
export const VIEW_FRAME_PAD = UI_SPACE.card;
/** Title baseline, measured from the frame's top. */
export const VIEW_FRAME_TITLE_Y = 8;
export const VIEW_FRAME_TITLE_SIZE = UI_TYPE.page;
/** Where content clears the title, measured from the frame's top. */
export const VIEW_FRAME_CONTENT_TOP = UI_LAYOUT.frameContentTop;
/**
 * The free floor around a scroll pane spanning the frame below its title
 * (`ScrollPaneOptions.air`): the gap under the title row above, the frame's
 * bottom pad below. The sides need none — content already sits
 * VIEW_FRAME_PAD inside such a pane.
 */
export const VIEW_FRAME_PANE_AIR = {
  top: VIEW_FRAME_CONTENT_TOP - VIEW_FRAME_TITLE_Y - Math.ceil(VIEW_FRAME_TITLE_SIZE * 1.25),
  bottom: VIEW_FRAME_PAD,
} as const;
/** How far the subtitle sits from the title's own left edge. */
const SUBTITLE_X = 200;
/** Narrow columns: the gap between the measured title and its subtitle. */
const SUBTITLE_TITLE_GAP = 12;

export interface ViewFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Left edge of content inside the frame. */
  readonly innerX: number;
  readonly innerWidth: number;
  /** Absolute y where content starts, below the title. */
  readonly contentTop: number;
  /** Absolute y of the frame's bottom edge. */
  readonly bottom: number;
}

export interface ViewFrameGutterRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Chrome wash behind the overview frame's header/rail seam.
 *
 * Focus crops the horizontal header out of the composition, so it has no seam
 * to bridge. Keeping this L-shaped wash there leaves its translucent vertical
 * leg visible through the frame's rounded top-left corner.
 */
export function viewFrameGutterRects(
  focused: boolean,
  contentWidth: number,
  layoutHeight: number
): ViewFrameGutterRect[] {
  if (focused) return [];
  const frameTop = GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap;
  return [
    {
      x: 0,
      y: GPU_LAYOUT.headerHeight,
      width: contentWidth,
      height: GPU_LAYOUT.gap,
    },
    {
      x: 0,
      y: frameTop,
      width: GPU_LAYOUT.gap,
      height: Math.max(0, layoutHeight - frameTop),
    },
  ];
}

/**
 * Geometry only, so a layout can be asserted without a GPU.
 *
 * `columnWidth` caps a view that reads better as a centred column (Settings)
 * than as a full-bleed one; omit it and the frame spans the viewport inside
 * the standard gap, which is what the list/detail views do.
 */
export function viewFrame(
  viewportWidth: number,
  viewportHeight: number,
  columnWidth?: number
): ViewFrame {
  const y = GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap;
  const available = viewportWidth - GPU_LAYOUT.gap * 2;
  const width = Math.max(0, Math.min(columnWidth ?? available, available));
  const height = Math.max(0, viewportHeight - y - GPU_LAYOUT.gap);
  const x = (viewportWidth - width) / 2;
  return {
    x,
    y,
    width,
    height,
    innerX: x + VIEW_FRAME_PAD,
    innerWidth: Math.max(0, width - VIEW_FRAME_PAD * 2),
    contentTop: y + VIEW_FRAME_CONTENT_TOP,
    bottom: y + height,
  };
}

const TITLE_STYLE = { size: VIEW_FRAME_TITLE_SIZE, weight: '700' } as const;
const SUBTITLE_STYLE = { size: UI_TYPE.meta, color: GPU_COLORS.muted } as const;

/** Where the subtitle starts and what is left for it: the ONE definition, for drawing and for choosing copy. */
function viewFrameSubtitleSpan(ctx: Pick<RendererCtx, 'measureText'>, frame: ViewFrame, fittedTitle: string): { x: number; width: number } {
  const titleWidth = ctx.measureText(fittedTitle, TITLE_STYLE);
  const x = frame.innerX + Math.max(
    titleWidth + SUBTITLE_TITLE_GAP,
    frame.innerWidth >= SUBTITLE_X + 100 ? SUBTITLE_X : 0
  );
  return { x, width: Math.max(0, frame.innerX + frame.innerWidth - x) };
}

/**
 * The first candidate that fits whole beside the title, longest first; the
 * last one when none does, left to the frame's own ellipsis. The subtitle
 * cannot stack, so a narrow column chooses shorter copy instead of a cut word.
 */
export function fitViewFrameSubtitle(ctx: Pick<RendererCtx, 'measureText' | 'fitText'>, frame: ViewFrame,
  title: string, candidates: readonly string[]): string {
  const { width } = viewFrameSubtitleSpan(ctx, frame, ctx.fitText(title, frame.innerWidth, TITLE_STYLE));
  return candidates.find(candidate => ctx.measureText(candidate, SUBTITLE_STYLE) <= width) ?? candidates.at(-1) ?? '';
}

/** Draw the frame, its title, and an optional muted subtitle beside it. */
export function drawViewFrame(
  ctx: RendererCtx,
  frame: ViewFrame,
  title: string,
  subtitle?: string
): void {
  const surface = ctx.panel(
    ctx.root,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    GPU_COLORS.panel,
    GPU_COLORS.border,
    GPU_LAYOUT.radius,
    2
  );
  surface.label = 'view-frame-primary';
  const titleStyle = TITLE_STYLE;
  const fittedTitle = ctx.fitText(title, frame.innerWidth, titleStyle);
  ctx.text(ctx.root, fittedTitle, frame.innerX, frame.y + VIEW_FRAME_TITLE_Y, {
    ...titleStyle,
    width: frame.innerWidth,
    singleLine: true,
  });
  if (subtitle) {
    const subtitleY = frame.y + VIEW_FRAME_TITLE_Y + 5;
    const subtitleStyle = SUBTITLE_STYLE;
    // A narrow column (a phone) keeps the subtitle ON THE TITLE LINE, measured
    // from the title's own width and ellipsised to what is left. It used to
    // stack under the title, which put it exactly where
    // `VIEW_FRAME_CONTENT_TOP` starts the content — and the DOM Projects guide
    // sits there, so the count was drawn under the overlay (2026-09-15).
    const { x: subtitleX, width: available } = viewFrameSubtitleSpan(ctx, frame, fittedTitle);
    if (available === 0) return;
    ctx.text(
      ctx.root,
      ctx.fitText(subtitle, available, subtitleStyle),
      subtitleX,
      subtitleY,
      { ...subtitleStyle, width: available, singleLine: true }
    );
  }
}
