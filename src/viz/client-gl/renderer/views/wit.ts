import { formatDateTime } from '../../../client/date-format.js';
import type { GpuRenderSnapshot, RendererCtx } from '../../gpu-renderer.js';
import { GPU_COLORS } from '../../theme.js';
import { witCounts } from '../../wit-presentation.js';
import { wrapCopyLines } from '../compute-results-block.js';
import { drawLoadingNotice } from '../loading-notice.js';
import { createScrollPane } from '../scroll-pane.js';
import { drawViewFrame, viewFrame, VIEW_FRAME_PAD, VIEW_FRAME_PANE_AIR } from '../view-frame.js';

export function drawWit(ctx: RendererCtx, snapshot: GpuRenderSnapshot, width: number, height: number): void {
  const { t } = snapshot;
  const frame = viewFrame(width, height);
  drawViewFrame(ctx, frame, t('wit.title'), '');
  const report = snapshot.data.witReport;
  const fetching = snapshot.data.witFetching === true;
  // This status stays outside the scrolling list; reserve its row even at rest.
  const contentTop = frame.contentTop + 36;
  if (fetching) {
    drawLoadingNotice(ctx, ctx.root, t('loading.wit'), frame.innerX, frame.contentTop + 4, { width: frame.innerWidth });
  } else if (report) {
    const label = t('wit.updated', { at: formatDateTime(report.generatedAt, snapshot.state.locale) });
    ctx.text(ctx.root, label, frame.innerX, frame.contentTop + 4, { size: 11, color: GPU_COLORS.muted, width: frame.innerWidth, singleLine: true });
    ctx.tooltip(ctx.root, { x: frame.innerX, y: frame.contentTop, width: frame.innerWidth, height: 28, text: label });
  }
  const pane = createScrollPane(ctx.root, { x: frame.x, y: contentTop, width: frame.width,
    height: Math.max(0, frame.bottom - VIEW_FRAME_PAD - contentTop),
    scrollY: snapshot.state.scrollY.wit, bottomPadding: 24, air: { ...VIEW_FRAME_PANE_AIR, top: 0 } });
  const x = VIEW_FRAME_PAD, w = frame.innerWidth;
  let y = 8;
  // Prose wraps at a readable measure; recorded command text keeps the full
  // width and the monospace face, measured in the face it is drawn in.
  const proseW = Math.min(w, 720);
  const line = (text: string, size = 12, color: number = GPU_COLORS.text, shape: { gap?: number; mono?: boolean; full?: boolean } = {}) => {
    const lineW = shape.full || shape.mono ? w : proseW;
    const face = shape.mono ? { mono: true } : {};
    for (const paragraph of text.split('\n')) {
      for (const part of wrapCopyLines(ctx, paragraph, lineW, size, face)) {
        if (pane.visible(y, y + size + 8)) ctx.text(pane.content, part, x, y, { size, color, width: lineW, singleLine: true, ...face });
        y += size + 8;
      }
    }
    y += shape.gap ?? 12;
  };
  const statusColor = (status: string) => status === 'failed' || status === 'error' ? GPU_COLORS.error
    : status === 'passed' || status === 'generated' ? GPU_COLORS.success : GPU_COLORS.muted;
  const button = (id: string, label: string) => {
    if (pane.visible(y, y + 32)) {
      ctx.button(pane.content, id, 'button', label, x, y,
        Math.min(w, ctx.measureText(label, { size: 11 }) + 52), 32, false, snapshot.onActivate,
        GPU_COLORS.primary, false, false, undefined, undefined, undefined,
        fetching && (id === 'wit.latest' || id === 'wit.next'));
    }
    y += 44;
  };
  line(t('wit.scope'), 12, GPU_COLORS.muted);
  button('wit.latest', t('wit.latest'));
  if (report) {
    line(t('wit.coverage', { count: report.runsScanned, total: report.totalRuns }), 14);
    line(witCounts(report).map(row => `${t(`wit.status.${row.status}`)}: ${row.count}`).join(' · '), 14);
    if (report.unreadableRuns || report.omittedEvents) line(t('wit.incomplete', { runs: report.unreadableRuns, events: report.omittedEvents }), 12);
    if (!report.receipts.length) line(t('wit.empty'));
    report.receipts.forEach((row, index) => {
      // Lines of one receipt sit closer together than two receipts do.
      y += 28;
      const lead = `${row.runLabel} · `, status = t(`wit.status.${row.status}`);
      const leadW = ctx.measureText(lead, { size: 15 });
      // The outcome carries its own colour, and keeps its words.
      if (leadW + ctx.measureText(status, { size: 15 }) <= w) {
        if (pane.visible(y, y + 23)) {
          ctx.text(pane.content, lead, x, y, { size: 15, color: GPU_COLORS.text, singleLine: true });
          ctx.text(pane.content, status, x + leadW, y, { size: 15, color: statusColor(row.status), singleLine: true });
        }
        y += 27;
      } else {
        line(row.runLabel, 15, GPU_COLORS.text, { gap: 0, full: true });
        line(status, 15, statusColor(row.status), { gap: 4, full: true });
      }
      line(`${formatDateTime(row.at, snapshot.state.locale)} · ${row.actor ?? '—'} · ${t('wit.exit', { code: row.exitCode ?? '—' })}`, 11, GPU_COLORS.muted, { gap: 4, full: true });
      line(row.command, 12, GPU_COLORS.text, { gap: 4, mono: true });
      if (row.output) line(row.output, 11, GPU_COLORS.muted, { mono: true });
      else line(t('wit.noOutput'), 11, GPU_COLORS.muted);
      if (row.outputTruncated) line(t('wit.truncated'), 11);
      button(`wit.open.${index}`, t('wit.open'));
    });
    if (report.nextBefore) button('wit.next', t('wit.next'));
    line(t('wit.details'), 11, GPU_COLORS.muted);
  }
  pane.extend(y);
  ctx.scrollMax.wit = pane.finish();
}
