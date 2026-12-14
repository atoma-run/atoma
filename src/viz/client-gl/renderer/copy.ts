import { isStandingCoverage } from '../../../contracts/acceptanceChecklist.js';
import { clockTime } from '../../client/date-format.js';
import {
  fmtCost,
  fmtTokenCount,
  fmtMs,
  isRunLive,
  visibleEventKindFilters,
  type EventFilters,
  toolArgSummary,
  tryParseJson,
} from '../../client/run-utils.js';
import { buildTimelineLayout, timelineBranchHeading, type TimelineBranch, type TimelineItem } from '../../client/timeline-layout.js';
import type { VizEvent, VizRun } from '../../client/types.js';
import {
  skillEventTitle,
  toolDisplayName,
  eventActionLabel,
  eventRoleLabel,
  skillEventReasoning,
  type DetailTone,
  type StructuredDetailNode,
} from '../../client/structured-detail.js';
import { GPU_COLORS } from '../theme.js';
import { eventKindColor, llmRoleColor } from './event-palette.js';

/** The snapshot's translate function — the only copy channel to the screen. */
export type GpuTranslate = (key: string, vars?: Record<string, unknown>) => string;

/**
 * Event copy for the GPU client: card titles, decisions, footers, branch
 * labels and accent colors. Every user-facing string goes through the
 * caller's `t` — hardcoded English here bypasses the i18n catalogs (the
 * 2026-08-14 review caught `eventDecision` doing exactly that).
 *
 * Extracted from gpu-renderer.ts (2026-08-15 decomposition).
 */
export function scalar(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (value === undefined || value === null) return fallback;
  return JSON.stringify(value) ?? fallback;
}

export function truncate(value: string, max: number) {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`;
}


export function quantile(values: number[], percentile: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil(percentile * sorted.length) - 1))]!;
}

/**
 * A card's accent, from the SAME table its filter chip uses — see
 * `renderer/event-palette.ts`.
 *
 * LLM cards used to take the TIER colour (teal/amber/violet). They now take a
 * position on the yellow→orange role ramp, so every model call reads as one
 * family and its shade says which phase it was. The tier has not been lost: it
 * is written on the card ("L1 Ammonia") and it still colours the atom lanes,
 * which is where the L3→L1 gradient is actually being shown.
 */
export function eventAccent(event: VizEvent): number {
  if (event.kind === 'llm' || event.kind === 'llm-start') return llmRoleColor(event.role);
  // A quarantined skill is the one case where the OUTCOME outranks the family.
  if (event.kind === 'skill' && event.op === 'quarantine') return GPU_COLORS.error;
  return eventKindColor(event.kind);
}

export function detailToneColor(tone: DetailTone): number {
  if (tone === 'success') return GPU_COLORS.success;
  if (tone === 'error') return GPU_COLORS.error;
  if (tone === 'warning') return GPU_COLORS.warning;
  if (tone === 'info') return GPU_COLORS.cyan;
  return GPU_COLORS.muted;
}

const BRANCH_COLORS = [
  0x22d3ee,
  0xe879f9,
  0x4ade80,
  0xfbbf24,
  0x6ea8ff,
  0xfb7185,
  0xa78bfa,
  0x2dd4bf,
] as const;

export function timelineBranchColor(branch: TimelineBranch): number {
  return BRANCH_COLORS[branch.colorIndex % BRANCH_COLORS.length]!;
}

export function timelineBranchLabel(
  branch: TimelineBranch,
  t: (key: string, vars?: Record<string, unknown>) => string,
  titleLength = 28
): string {
  const heading = timelineBranchHeading(branch, t);
  if (heading.title === heading.eyebrow) return heading.eyebrow;
  return `${heading.eyebrow} · ${truncate(heading.title, titleLength)}`;
}


/** The canvas and keyboard controls share option order, labels and selection. */
export function runFilterChoices(events: VizEvent[], filters: EventFilters, t: GpuTranslate) {
  const kinds = visibleEventKindFilters(events).map(value => {
    const key = value === 'all' ? 'runs.filters.allEvents'
      : value === 'topology' || value === 'acceptance' ? `depth.${value}`
      : `filters.${value === 'tool' ? 'tools' : value === 'skill' ? 'skills' : value}`;
    return { id: `run.filter.kind.${value}`, label: t(key), value };
  });
  const roleNames = filters.kind === 'all' || filters.kind === 'llm'
    ? [...new Set(events.flatMap(event =>
      (event.kind === 'llm' || event.kind === 'llm-start') && event.role ? [event.role] : []))]
    : [];
  const roles = roleNames.length ? ['all', ...roleNames].map(value => ({
    id: `run.filter.role.${value}`, value, label: value === 'all' ? t('filters.allRoles') : eventRoleLabel(value, t),
  })) : [];
  const overview = buildTimelineLayout(events, { ...filters, branchId: 'all' }).branches;
  const selected = overview.find(branch => branch.id === filters.branchId);
  const shown = overview.slice(0, 6);
  if (selected && !shown.includes(selected)) shown.push(selected);
  const branches = overview.length > 1 || filters.branchId !== 'all' ? [
    { id: 'run.filter.branch.all', value: 'all', label: t('timeline.allBranches') },
    ...shown.map(branch => ({
      id: `run.filter.branch.${branch.id}`, value: branch.id, label: timelineBranchLabel(branch, t),
    })),
  ] : [];
  if (!selected && filters.branchId !== 'all') {
    branches.push({ id: `run.filter.branch.${filters.branchId}`, value: filters.branchId,
      label: t('filters.branch', { id: filters.branchId.slice(0, 8) }) });
  }
  return { kinds, roles, branches, selected };
}

export function runFilterToggleLabel(filters: EventFilters, t: GpuTranslate) {
  const count = Object.values(filters).filter(value => value !== 'all').length;
  return count ? t('runs.filters.active', { count }) : t('runs.compact.filters');
}

/**
 * A Jev decision's badge, read from the `outcome` `src/core/jev.ts` records
 * (docs/decisions/jev-decisions-2026-09-28.md). The card fell to the generic branch —
 * title `jev`, no body, a bare clock — so a run Jev had decided for looked
 * like one it never touched (owner report, 2026-09-29). `saved as before` is
 * Jev NOT answering a twin question, which is not a decision and gets none.
 * A deferral carries its reason in parentheses (`model decides (confidence
 * 0.42)`), and an L3 routing hint Jev was unsure of is `no hint (…)`: the
 * strategy call then routes without one, which is what an escalate means there.
 * `picked none_of_these (…; not offered: …; nothing else fits)` is an escalate
 * too: once the recipes contradicting the task are withheld, nothing fits.
 * An execution's effort is `effort <level>` when Jev set it, and
 * `default effort (…)` when the call kept the one it had.
 */
export function jevDecision(event: VizEvent, t: GpuTranslate): string {
  const outcome = scalar(event['outcome']);
  if (outcome === 'approved') return t('outcome.approved');
  if (outcome.startsWith('model decides') || outcome.startsWith('deferred to the model')) return t('card.jev.deferred');
  if (outcome === 'picked none_of_these' || outcome.startsWith('picked none_of_these (') || outcome.startsWith('no hint')) {
    return t('outcome.escalate');
  }
  if (outcome === 'saved: new recipe') return t('card.jev.newRecipe');
  if (outcome.startsWith('not saved: twin of ')) return t('card.jev.twin');
  const effort = /^effort (low|medium|high)$/.exec(outcome);
  if (effort) return t('card.jev.effort', { level: effort[1]! });
  if (outcome === 'default effort' || outcome.startsWith('default effort (')) return t('card.jev.defaultEffort');
  const picked = /^picked (\S+)/.exec(outcome);
  return picked ? `→ ${truncate(picked[1]!, 18)}` : '';
}

/**
 * What Jev answered, as a percentage: an approval's `acceptable` (its weakest
 * requirement or problem flag), else the chosen option's confidence. The
 * prefilter also carries `fits` and `decomposable` probabilities, which are
 * not the pick's.
 */
export function jevAnswerLabel(event: VizEvent, t: GpuTranslate): string {
  const answer = event['answer'];
  if (!answer || typeof answer !== 'object') return '';
  const { yes, confidence } = answer as { yes?: Record<string, unknown>; confidence?: unknown };
  const acceptable = yes?.['acceptable'];
  const percent = (value: number) => Math.round(value * 100);
  if (typeof acceptable === 'number') return t('card.jev.probability', { value: percent(acceptable) });
  if (typeof confidence === 'number') return t('card.jev.confidence', { value: percent(confidence) });
  return '';
}

export function eventDecision(event: VizEvent, t: GpuTranslate): string {
  if (event.kind === 'acceptance') {
    return t(event.approved ? 'outcome.approved' : 'outcome.rejected');
  }
  if (event.kind === 'jev') return jevDecision(event, t);
  if (event.kind !== 'llm') return '';
  const parsed = tryParseJson(event.response) as Record<string, unknown> | undefined;
  if (!parsed || Array.isArray(parsed)) return '';
  if (event.role === 'prefilter') {
    const target = scalar(parsed['target'], 'reuse');
    return parsed['outcome'] === 'reuse'
      ? `→ ${target}`
      : parsed['outcome'] === 'escalate'
        ? t('outcome.escalate')
        : '';
  }
  // An audit badges the MODEL's verdict on what Jev approved: a rejection
  // there is a Jev false approval, measured, never the run's decision.
  if (event.role === 'validate-plan' || event.role === 'validate-result' || event.role === 'jev-audit') {
    return parsed['approved'] === true
      ? t('outcome.approved')
      : parsed['approved'] === false
        ? t('outcome.rejected')
        : '';
  }
  return '';
}

/**
 * A card's facts joined on one line, without the "—" `fmtMs`/`fmtCost` return
 * for a value that was never recorded: a placeholder costs the densest line
 * in the client a separator and says nothing.
 */
function facts(parts: readonly (string | null | undefined)[]): string {
  return parts.filter((part) => part && part !== '—').join(' · ');
}

export interface GpuEventCardCopy {
  title: string;
  meta: string;
  body: string;
  footer: string;
  decision: string;
}

export function resultFacts(result: unknown): string {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return '';
  const value = result as Record<string, unknown>;
  const facts = [
    typeof value['ok'] === 'boolean' ? `ok=${value['ok']}` : '',
    typeof value['exitCode'] === 'number' ? `exit=${value['exitCode']}` : '',
    typeof value['status'] === 'number' ? `status=${value['status']}` : '',
    value['recorded'] === true ? 'recorded' : '',
  ];
  return facts.filter(Boolean).join(' · ');
}


/**
 * Model ids carry a release date the card has no room for and the reader has
 * no use for: `claude-haiku-4-5-20251001` → `claude-haiku-4-5`.
 */
export function compactModelName(model: string | undefined): string {
  if (!model) return '';
  return model.replace(/-\d{8}$/, '');
}

/**
 * What was PINNED and what was actually SERVED.
 *
 * Under claude-cli, codex and ollama the transport rewrites the model, and
 * this repository's accounting rule is explicit that cost follows the served
 * model rather than the tier pin. The card showed the pin alone, so a run
 * priced as `haiku` could display a Sonnet id. When they agree — the direct
 * API — there is nothing to disambiguate and one name is shown.
 */
export function modelPairLabel(model?: string, servedModel?: string): string {
  const pin = compactModelName(model);
  const served = compactModelName(servedModel);
  if (!served || served === pin) return pin;
  if (!pin) return served;
  // A pin carries a ROUTING PREFIX the served name never has
  // (`own:openai:gpt-5.6-terra` served as `gpt-5.6-terra`), so comparing the
  // two whole strings called one model two models and drew the arrow anyway.
  // That is the case this function was written to collapse, and it is the
  // common one: every llm card of a subscription-routed run spent about 16
  // characters restating its own model, which at the facts line's width cost
  // the card its cost and clock (measured 2026-09-21). The pin is a SUPERSET
  // of the served name here — it adds the provider — so showing it alone
  // drops nothing. A real substitution still differs in the model segment and
  // still gets its arrow.
  if (pin.endsWith(`:${served}`)) return pin;
  return `${pin} ⇢ ${served}`;
}

/** 5842 → `5.8k`, 827777 → `828k`. Cards have no room for seven digits. */
export { fmtTokenCount } from '../../client/run-utils.js';

/**
 * The economics of one call: what it read, what it wrote, and how much of the
 * input was served from cache. The cache figure is the load-bearing one — it
 * is routinely two orders of magnitude larger than the fresh input and is the
 * difference between a run that reuses its context and one that re-pays for
 * it — and it was not on the card at all.
 */
export function llmUsageLabel(
  usage: { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number } | undefined,
  t: GpuTranslate
): string {
  if (!usage) return '';
  const parts = [
    usage.inputTokens ? `${t('card.tokens.in')} ${fmtTokenCount(usage.inputTokens)}` : '',
    usage.outputTokens ? `${t('card.tokens.out')} ${fmtTokenCount(usage.outputTokens)}` : '',
    usage.cacheReadInputTokens
      ? `${t('card.tokens.cache')} ${fmtTokenCount(usage.cacheReadInputTokens)}`
      : '',
  ].filter(Boolean);
  return parts.join(' ');
}

/**
 * Only an ABNORMAL stop is worth a card's width. `end_turn` is the model
 * finishing its sentence; `max_tokens` is a truncated answer that looks
 * identical on the card unless it is named, and it is the failure the
 * validators then have to reason about.
 */
export function stopReasonLabel(stopReason: string | undefined, t: GpuTranslate): string {
  if (!stopReason || stopReason === 'end_turn' || stopReason === 'stop') return '';
  return `⚠ ${t('card.stopReason', { reason: stopReason })}`;
}

export function gpuEventCardCopy(event: VizEvent, t: GpuTranslate): GpuEventCardCopy {
  const title =
    // The start marker is the same call as its completion, so it carries the
    // same title; `llm-start` on the card named the schema, not the step.
    event.kind === 'llm' || event.kind === 'llm-start'
      ? eventRoleLabel(event.role, t)
      : event.kind === 'tool'
        ? toolDisplayName(event.name ?? 'tool', t)
        : event.kind === 'skill'
          ? skillEventTitle(event, t)
          : event.kind === 'topology' || event.kind === 'acceptance'
            ? t(`depth.${event.kind}`)
          : event.kind === 'jev'
            ? t('card.jev.title', { role: eventRoleLabel(event.role, t) })
          : eventActionLabel(event.op ?? event.kind, t);
  const meta = [
    event.actor?.name ? `L${event.actor.tier ?? '?'} ${event.actor.name}` : '',
    event.child?.name ? `→ ${event.child.name}` : '',
    event.subject ?? '',
    event.branchId ? `⑂ ${event.branchId.slice(0, 6)}` : '',
    event.attempt ? t('depth.attempt', { attempt: event.attempt }) : '',
  ].filter(Boolean).join(' · ');
  let body = event.error ?? skillEventReasoning(event, t) ?? '';
  if (event.kind === 'topology') {
    body = t(event.at === 'deepening' ? 'depth.deepening' : `depth.entry.${event.mode}`);
  } else if (event.kind === 'acceptance') {
    const http = event.checklist?.filter((item) => item.kind === 'http') ?? [];
    // Covered by an earlier run's host-recorded probe on unchanged server code
    // is not observed by this attempt, and the card says which is which.
    const recorded = http.filter((item) => isStandingCoverage({ status: item.status, observationRefs: item.observationRefs ?? [] })).length;
    // The acceptor's own word per criterion, when it gave one.
    const judged = event.checklist?.filter((item) => item.judgement !== undefined) ?? [];
    body = [event.reasoning, judged.length ? t('depth.checklist.judged', {
      met: judged.filter((item) => item.judgement?.met).length,
      count: judged.length,
    }) : '', t('depth.coverage', {
      covered: event.floorCoverage?.filter((item) => item.status === 'covered').length ?? 0,
      total: event.floorCoverage?.length ?? 0,
    }), event.checklist?.length ? t(event.checklistSource === 'user' ? 'depth.checklist.user' : 'depth.checklist.drafted', {
      count: event.checklist.length,
      observed: http.filter((item) => item.status === 'covered').length - recorded,
      http: http.length,
    }) : '', recorded > 0 ? t('depth.checklist.recorded', { count: recorded }) : ''].filter(Boolean).join(' · ');
  } else if (event.kind === 'tool' && !event.error) {
    body = [toolArgSummary(event.args), resultFacts(event.result)].filter(Boolean).join(' · ');
  } else if (
    event.kind === 'llm' &&
    // Same guard as the tool branch: an ERROR outranks the context labels —
    // a skill-injected execute that timed out must show its error on the
    // card, not "Skill · Coaching".
    !event.error &&
    Array.isArray(event.context) &&
    event.context.length > 0
  ) {
    body = event.context
      .map((block) => t(`detail.enum.contextSource.${block.source}`))
      .join(' · ');
  } else if (event.kind === 'llm-start' && !body) {
    // True whether the call is still out or the run died around it: the
    // detail pane, which knows the run, says which.
    body = t('card.llmStart.issued');
  } else if (event.kind === 'context') {
    // The INJECT itself, and nothing else. The source and the skill id are
    // already the first two members of this kind's footer, and on the
    // one-line card that duplication spent the whole body budget restating
    // what the facts beside it were about to say (2026-09-21).
    body = event.preview ?? '';
  } else if (event.kind === 'cache') {
    body = [scalar(event.outcome), event.reasoning].filter(Boolean).join(' · ');
  } else if (event.kind === 'jev') {
    // `failure`, not `error`: a Jev outage is the model deciding, not a run error.
    body = [scalar(event['outcome']), scalar(event['failure'])].filter(Boolean).join(' · ');
  } else if (event.kind === 'registry' && !body) {
    body = [
      event.snapshot?.name ?? event.name,
      event.snapshot?.description,
    ].filter(Boolean).join(' · ');
  }
  const time = clockTime(event.ts);
  const registryVersion = event.snapshot?.version ?? event.version;
  const registryVersionLabel = typeof registryVersion === 'number' && Number.isFinite(registryVersion)
    ? `v${registryVersion}`
    : '';
  const footer =
    event.kind === 'llm'
      ? facts([
        modelPairLabel(event.model, event.servedModel),
        llmUsageLabel(event.usage, t),
        fmtMs(event.durationMs),
        fmtCost(event.costUsd),
        stopReasonLabel(event.stopReason, t),
        time,
      ])
      : event.kind === 'tool'
        ? facts([fmtMs(event.durationMs), time])
        : event.kind === 'trust'
          ? [`✓${scalar(event['successes'], '0')}/✗${scalar(event['failures'], '0')}`, time].filter(Boolean).join(' · ')
          : event.kind === 'skill'
            ? [`${event.l1Name ?? '?'}/${event.skillId ?? '?'}`, time].filter(Boolean).join(' · ')
            : event.kind === 'context'
              ? [
                  t(`detail.enum.contextSource.${scalar(event.source)}`),
                  event.skillId,
                  typeof event.chars === 'number' ? `${event.chars}c` : '',
                  time,
                ].filter(Boolean).join(' · ')
            : event.kind === 'registry'
              ? [registryVersionLabel, time].filter(Boolean).join(' · ')
              : event.kind === 'jev'
                ? facts([
                    event.servedModel ?? scalar(event['evaluator']),
                    jevAnswerLabel(event, t),
                    fmtMs(event.durationMs),
                    fmtCost(event.costUsd),
                    time,
                  ])
                : [event.model, time].filter(Boolean).join(' · ');
  return { title, meta, body, footer, decision: eventDecision(event, t) };
}

/**
 * One card for a batch of tool calls (`TimelineItem.batch`): the tool named
 * once with its count, the paths, URLs or commands as the body, and summed duration.
 * Failed members are counted rather than tinting the whole row.
 */
export function gpuBatchCardCopy(batch: readonly VizEvent[], t: GpuTranslate): GpuEventCardCopy {
  const first = batch[0]!;
  const failed = batch.filter((member) => typeof member.error === 'string').length;
  const durationMs = batch.reduce(
    (sum, member) => sum + (typeof member.durationMs === 'number' ? member.durationMs : 0),
    0
  );
  return {
    title: t('card.batch.title', { tool: toolDisplayName(first.name ?? 'tool', t), n: batch.length }),
    meta: gpuEventCardCopy(first, t).meta,
    body: batch.map(batchArgumentSummary).filter(Boolean).join(' · '),
    footer: facts([fmtMs(durationMs), clockTime(first.ts)]),
    decision: failed ? t('card.batch.failed', { n: failed }) : '',
  };
}

function batchArgumentSummary(event: VizEvent): string {
  const args = event.args;
  if (event.name !== 'record_probe' || !args) return toolArgSummary(args);
  if (typeof args['cmd'] === 'string') return toolArgSummary(args);
  const command = typeof args['command'] === 'string' ? args['command'] : '';
  const argv = Array.isArray(args['args']) ? args['args'].filter((arg): arg is string => typeof arg === 'string') : [];
  return [command, ...argv].filter(Boolean).join(' ').slice(-64);
}

/** Tool-specific labels for the shared batch detail and pager. */
export function batchDetailCopyKeys(name: string | undefined) {
  if (name === 'fetch_url') return {
    position: 'detail.batch.requestPosition', previous: 'detail.batch.previousRequest',
    next: 'detail.batch.nextRequest', list: 'detail.batch.requests', items: 'detail.batch.urls',
  };
  if (name === 'record_probe') return {
    position: 'detail.batch.probePosition', previous: 'detail.batch.previousProbe',
    next: 'detail.batch.nextProbe', list: 'detail.batch.probes', items: 'detail.batch.commands',
  };
  if (name === 'read_file') return {
    position: 'detail.batch.position', previous: 'detail.batch.previous',
    next: 'detail.batch.next', list: 'detail.batch.files', items: 'detail.batch.paths',
  };
  return {
    position: 'detail.batch.callPosition', previous: 'detail.batch.previousCall',
    next: 'detail.batch.nextCall', list: 'detail.batch.calls', items: 'detail.batch.arguments',
  };
}

/**
 * The batch's index in the detail pane, above the selected call's own result:
 * every path, URL or command in order, the selected one marked, failures flagged.
 */
export function batchDetailNodes(
  batch: readonly VizEvent[],
  selectedId: string,
  t: GpuTranslate
): StructuredDetailNode[] {
  const labels = batchDetailCopyKeys(batch[0]?.name);
  const lines = batch.map((member, index) =>
    [
      member.id === selectedId ? '▸' : ' ',
      `${index + 1}.`,
      batchArgumentSummary(member) || '?',
      typeof member.error === 'string' ? '✕' : '',
    ].filter(Boolean).join(' ')
  );
  return [{
    kind: 'section',
    key: 'batch',
    label: t(labels.list),
    count: batch.length,
    children: [{
      kind: 'field',
      key: 'batchPaths',
      label: t(labels.items),
      value: lines.join('\n'),
      tone: batch.some((member) => typeof member.error === 'string') ? 'warning' : 'neutral',
      presentation: 'code',
    }],
  }];
}

/** The copy of a timeline row, whether it is one event or a batch. */
export function timelineItemCardCopy(item: TimelineItem, t: GpuTranslate): GpuEventCardCopy {
  return item.batch ? gpuBatchCardCopy(item.batch, t) : gpuEventCardCopy(item.event, t);
}

export function nowDescription(t: GpuTranslate, event: VizEvent): string {
  const vars = { actor: event.actor?.name ?? '?', child: event.child?.name ?? '?' };
  switch (event.role) {
    case 'plan':
      return t('now.doing.plan', vars);
    case 'execute':
      return t('now.doing.execute', vars);
    case 'prefilter':
      return t('now.doing.prefilter', vars);
    case 'validate-plan':
      return t('now.doing.validatePlan', vars);
    case 'validate-result':
      return t('now.doing.validateResult', vars);
    case 'verdict-repair':
      return t('now.doing.verdictRepair', vars);
    case 'fallback-plan':
    case 'fallback-execute':
      return t('now.doing.fallback', vars);
    case 'skill':
      return t('now.doing.skill', vars);
    case 'draft-checklist':
      return t('now.doing.draftChecklist', vars);
    case 'jev-audit':
      return t('now.doing.jevAudit', vars);
    default:
      return t('now.doing.unknown', vars);
  }
}

export interface LlmStartDetailCopy {
  /** One sentence saying what the actor is doing, or why nothing more exists. */
  readonly description: string;
  readonly nodes: readonly StructuredDetailNode[];
}

const LLM_START_RECENT_ELEMENTS = 5;

/**
 * What an `llm-start` marker MEANS, assembled from the rest of the run.
 *
 * The event itself is deliberately tiny (no prompt, no usage: `trace.ts`), so
 * dumping its fields showed Event ID, Llm Event Id, Branch Id and Timestamp
 * and said nothing about the step (owner report, 2026-09-24). Everything a
 * reader wants is already in the trace, one join away: the branch start
 * carrying the subtask the actor was given, the tool events streaming out of
 * this very call, and the paired completion when it has landed. Identifiers
 * stay, at the end, because they are how the reader follows those joins.
 */
export function buildLlmStartDetail(
  event: VizEvent,
  run: VizRun,
  t: GpuTranslate,
  now = Date.now()
): LlmStartDetailCopy {
  const completion = run.events.find(
    (candidate) => candidate.kind === 'llm' && candidate.id === event.llmEventId
  );
  const live = isRunLive(run, now);
  const status = completion ? 'completed' : live ? 'inFlight' : 'interrupted';
  const description =
    status === 'inFlight'
      ? nowDescription(t, event)
      : status === 'completed'
        ? t('detail.llmStart.completedExplain')
        : t('detail.llmStart.interruptedExplain');

  const elapsedMs = completion
    ? completion.durationMs
    : live
      ? Math.max(0, now - event.ts)
      : undefined;
  const nodes: StructuredDetailNode[] = [
    {
      kind: 'field',
      key: 'status',
      label: t('detail.field.status'),
      value:
        status === 'completed'
          ? t('detail.llmStart.status.completed')
          : status === 'inFlight'
            ? t('detail.llmStart.status.inFlight')
            : t('event.interrupted'),
      tone: status === 'completed' ? 'success' : status === 'inFlight' ? 'info' : 'error',
      presentation: 'badge',
    },
  ];
  if (typeof elapsedMs === 'number') {
    nodes.push({
      kind: 'field',
      key: 'elapsed',
      label: t('detail.field.elapsed'),
      value: fmtMs(elapsedMs),
      tone: 'neutral',
      presentation: 'badge',
    });
  }

  const branch = event.branchId
    ? run.events.find(
        (candidate) =>
          candidate.kind === 'branch' &&
          candidate.op === 'start' &&
          candidate.branchId === event.branchId
      )
    : undefined;
  const subtask = branch && typeof branch.label === 'string' ? branch.label.trim() : '';
  const subtaskChildren: StructuredDetailNode[] = [];
  if (event.child?.name) {
    subtaskChildren.push({
      kind: 'field',
      key: 'child',
      label: t('detail.field.child'),
      value: event.child.name,
      tone: 'info',
      presentation: 'badge',
    });
  }
  if (subtask) {
    subtaskChildren.push({
      kind: 'field',
      key: 'instruction',
      label: t('detail.field.instruction'),
      value: subtask,
      tone: 'neutral',
      presentation: 'text',
    });
  }
  if (subtaskChildren.length) {
    nodes.push({
      kind: 'section',
      key: 'subtask',
      label: t('detail.field.subtask'),
      children: subtaskChildren,
    });
  }

  const tools = run.events.filter(
    (candidate) => candidate.kind === 'tool' && candidate.llmEventId === event.llmEventId
  );
  const failed = tools.filter((tool) => typeof tool.error === 'string').length;
  const recent = tools
    .slice(-LLM_START_RECENT_ELEMENTS)
    .reverse()
    .map((tool) => {
      const name = tool.name ?? 'tool';
      const summary = toolArgSummary(tool.args);
      const head = toolDisplayName(name, t);
      return [head, summary, tool.error ? '✕' : ''].filter(Boolean).join(' · ');
    });
  nodes.push({
    kind: 'section',
    key: 'elements',
    label: t('detail.llmStart.elements'),
    count: tools.length,
    children: tools.length
      ? [
          {
            kind: 'field',
            key: 'lastElements',
            label: t('detail.field.lastElements'),
            value: recent.join('\n'),
            tone: failed ? 'warning' : 'neutral',
            presentation: 'code',
          },
          ...(failed
            ? [
                {
                  kind: 'field' as const,
                  key: 'elementErrors',
                  label: t('detail.field.elementErrors'),
                  value: String(failed),
                  tone: 'error' as const,
                  presentation: 'badge' as const,
                },
              ]
            : []),
        ]
      : [
          {
            kind: 'field',
            key: 'noElements',
            label: t('detail.field.lastElements'),
            value: t('now.activity.none'),
            tone: 'neutral',
            presentation: 'text',
          },
        ],
  });

  const identifiers: StructuredDetailNode[] = [
    {
      kind: 'field',
      key: 'llmEventId',
      label: t('detail.field.llmEventId'),
      value: String(event.llmEventId ?? ''),
      tone: 'neutral',
      presentation: 'code',
    },
    ...(event.branchId
      ? [
          {
            kind: 'field' as const,
            key: 'branchId',
            label: t('detail.field.branchId'),
            value: event.branchId,
            tone: 'neutral' as const,
            presentation: 'code' as const,
          },
        ]
      : []),
    {
      kind: 'field',
      key: 'id',
      label: t('detail.field.id'),
      value: event.id,
      tone: 'neutral',
      presentation: 'code',
    },
  ];
  nodes.push({
    kind: 'section',
    key: 'identifiers',
    label: t('detail.llmStart.identifiers'),
    children: identifiers,
  });

  return { description, nodes };
}
