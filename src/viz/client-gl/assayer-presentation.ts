import type { AssaySummary, SkillAssayRecord } from '../../contracts/skillAssay.js';
import type { ResidentAssayerHealth } from '../../supervisor/residentAssayer.js';
import { formatDateTime } from '../client/date-format.js';

export interface AssayerViewData {
  health: ResidentAssayerHealth | null;
  assays: AssaySummary[];
  hasMore: boolean;
  loading: boolean;
  error: boolean;
  selected: { summary: AssaySummary; record: SkillAssayRecord } | null;
  selectedLoading: boolean;
  selectedError: boolean;
}
type Translate = (key: string, vars?: Record<string, unknown>) => string;
/** The GPU section and its accessible twin share the exact same facts and wording (`sentinel-presentation.ts` holds the health lines). */
export function assayLabel(row: AssaySummary, t: Translate, locale: string): string {
  return `${formatDateTime(row.endedAt, locale)} · ${row.skillId} · ${t(`assayer.status.${row.status}`)} · ${row.judgement ? t(`assayer.verdict.${row.judgement.verdict}`) : t('assayer.noJudgement')}`;
}
/** What a detail line is, so each surface can rank it: the verdict summary and a case's goal lead, the arms follow, the rest is context. */
export type AssayDetailRole = 'summary' | 'meta' | 'caseHeading' | 'goal' | 'arm';
export interface AssayDetailLine { readonly text: string; readonly role: AssayDetailRole }
export function assayDetailLines(data: AssayerViewData, t: Translate): AssayDetailLine[] {
  if (data.selectedError) return [{ text: t('assayer.loadFailed'), role: 'meta' }];
  if (!data.selected) return [];
  const { summary: row, record } = data.selected;
  // The row above already names the recipe; the surface is identified by a
  // short prefix of its digest, the full value reachable from the record.
  const lines: AssayDetailLine[] = [
    { text: row.failure ?? t('assayer.validEvidence'), role: 'meta' },
    { text: t('assayer.surface', { digest: row.surfaceDigest.slice(0, 12) }), role: 'meta' },
  ];
  if (row.judgement) lines.push({ role: 'summary', text: t('assayer.comparison', { matched: row.judgement.matchedCases,
    with: row.judgement.deliveries.with, without: row.judgement.deliveries.without,
    decision: t(`assayer.decision.${row.judgement.decision}`) }) });
  record.cases.forEach((c, i) => {
    lines.push({ text: t('assayer.case', { index: i + 1 }), role: 'caseHeading' }, { text: c.task, role: 'goal' });
    for (const a of [c.with, c.without]) lines.push({ role: 'arm', text: `${t(`assayer.arm.${a.arm}`)} · ${a.outcome} · ${t('assayer.armEvidence', { calls: a.llmCalls ?? '—', matched: t(a.matched ? 'assayer.yes' : 'assayer.no') })}` });
  });
  return lines;
}
