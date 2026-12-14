import type { Container } from 'pixi.js';
import type { VizPlatformEvent } from '../../../client/types.js';
import type { RendererCtx } from '../../gpu-renderer.js';
import { GPU_COLORS } from '../../theme.js';
import { truncate } from '../copy.js';
import { timestampTooltip } from '../relative-time.js';

/**
 * ONE journal row, drawn in one place.
 *
 * The platform journal and the sentinel screen both list journal rows — the
 * sentinel's findings ARE journal rows, of two specific kinds. Two renderers
 * would drift on the day a row gains a field, so there is one, and each view
 * supplies only what is particular to it (an `extra` line for a finding's
 * rule and corpus).
 *
 * Rows are rendered TOLERANTLY: an unknown kind or severity from a newer
 * server shows its raw label rather than hiding the rows around it.
 */

// 22px between a row's own lines against 34px to the next row: an event has
// to read as one group, not as lines of an even list.
export const JOURNAL_ROW_HEIGHT = 56;
export const JOURNAL_ROW_HEIGHT_COMPACT = 80;
/**
 * The gap a row carries BELOW itself beyond the list's own padding. A list
 * subtracts it once, or its panel ends bottom-heavy under the last row.
 */
export const JOURNAL_ROW_TRAILING_GAP = 8;
/** With an `extra` line, a row needs one more text line's worth of space. */
export const JOURNAL_ROW_EXTRA = 20;

/**
 * Severity → colour, read through a lookup with a FALLBACK: the server's
 * vocabulary can be newer than this bundle.
 */
export const SEVERITY_COLORS: Record<string, number> = {
  info: GPU_COLORS.muted,
  warning: GPU_COLORS.warning,
  error: GPU_COLORS.error,
  security: GPU_COLORS.magenta,
};

/** `HH:MM:SS` from an ISO instant, or the raw value if it will not parse. */
export function clockTime(at: string): string {
  const parsed = new Date(at);
  return Number.isNaN(parsed.getTime()) ? truncate(at, 19) : parsed.toISOString().slice(11, 19);
}

/** `YYYY-MM-DD HH:MM:SS`, for a list that spans more than one day. */
export function clockDate(at: string): string {
  const parsed = new Date(at);
  return Number.isNaN(parsed.getTime())
    ? truncate(at, 19)
    : parsed.toISOString().slice(0, 19).replace('T', ' ');
}

export function journalRowHeight(compact: boolean, hasExtra: boolean): number {
  return (
    (compact ? JOURNAL_ROW_HEIGHT_COMPACT : JOURNAL_ROW_HEIGHT) +
    (hasExtra ? JOURNAL_ROW_EXTRA : 0)
  );
}

export function drawJournalRow(
  ctx: RendererCtx,
  parent: Container,
  event: VizPlatformEvent,
  options: {
    readonly x: number;
    readonly y: number;
    readonly innerWidth: number;
    readonly compact: boolean;
    /**
     * Show HOW LONG AGO instead of a wall clock. Needs the reader's locale and
     * translator: the phrase is translated, and the hover bubble carries the
     * exact instant formatted in that locale.
     */
    readonly relative?: { readonly t: (key: string, vars?: Record<string, unknown>) => string; readonly locale: string };
    /** Absolute timestamps, for a list that is not "the last few minutes". */
    readonly withDate?: boolean;
    /** One extra muted line under the summary. Already bounded by the caller. */
    readonly extra?: string | null;
  }
): void {
  const { x, y, innerWidth, compact } = options;
  const color = SEVERITY_COLORS[event.severity] ?? GPU_COLORS.muted;
  const relative = options.relative;
  // TOLERANT, like the kind and severity below: a stamp this bundle cannot
  // parse shows its RAW value rather than an empty column, so bad data from a
  // newer server is visible instead of silently blank.
  const stamp = relative
    ? ctx.relativeTime(event.at, relative.t, relative.locale) || truncate(event.at, 19)
    : options.withDate
      ? clockDate(event.at)
      : clockTime(event.at);
  const stampWidth = Math.min(innerWidth * 0.35, ctx.measureText(stamp, { size: 13, mono: !relative }));
  const actorWidth = Math.min(innerWidth * 0.25, ctx.measureText(event.actorType, { size: 13, mono: true }));
  ctx.text(parent, stamp, x + 8, y, {
    size: 13,
    color: GPU_COLORS.muted,
    mono: !relative,
    width: stampWidth,
    singleLine: true,
  });
  // The relative phrase is lossy BY DESIGN, so the exact instant has to stay
  // reachable. It is on the stamp only: the row's other fields say what they
  // mean already.
  if (relative) {
    const exact = timestampTooltip(event.at, relative.locale);
    if (exact) {
      ctx.tooltip(parent, { x: x + 8, y, width: stampWidth, height: 13, text: exact });
    }
  }
  // Compact: the kind is the longer of the two, so it takes the full second
  // line and the short actor word shares the first with the stamp.
  const lineWidth = Math.max(0, innerWidth - 16);
  ctx.text(parent, event.kind, compact ? x + 8 : x + stampWidth + 14, compact ? y + 20 : y, {
    size: 14,
    color,
    mono: true,
    singleLine: true,
    width: compact ? lineWidth : Math.min(ctx.measureText(event.kind, { size: 14, mono: true }), Math.max(0, innerWidth - stampWidth - actorWidth - 30)),
  });
  // A kind longer than the narrowest column is still cut: keep it reachable.
  if (compact) ctx.tooltip(parent, { x: x + 8, y: y + 20, width: lineWidth, height: 18, text: event.kind });
  const summaryY = y + (compact ? 40 : 22);
  ctx.text(parent, event.summary, x + 8, summaryY, {
    size: 14,
    color: GPU_COLORS.text,
    singleLine: true,
    width: lineWidth,
  });
  // The summary is the row's content and is cut to one line: the bubble is
  // the only place its full text can be read.
  ctx.tooltip(parent, { x: x + 8, y: summaryY, width: lineWidth, height: 18, text: event.summary });
  ctx.text(
    parent,
    event.actorType,
    compact ? x + stampWidth + 14 : Math.min(x + innerWidth - actorWidth - 8, x + stampWidth + 30 + ctx.measureText(event.kind, { size: 14, mono: true })),
    y,
    { size: 13, color: GPU_COLORS.muted, mono: true, singleLine: true, width: compact ? Math.max(0, innerWidth - stampWidth - 22) : actorWidth }
  );
  if (options.extra) {
    ctx.text(parent, options.extra, x + 8, y + (compact ? 60 : 42), {
      size: 13,
      color: GPU_COLORS.muted,
      mono: true,
      singleLine: true,
      width: Math.max(0, innerWidth - 16),
    });
  }
}
