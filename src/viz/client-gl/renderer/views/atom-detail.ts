import { Rectangle } from 'pixi.js';
import { formatDateTime } from '../../../client/date-format.js';
import { trustCountsSentence } from '../../../client/trust-counts.js';
import type { RegistryType } from '../../../client/types.js';
import { taxonomyForTier } from '../../../../core/taxonomy.js';
import { toolDisplayName } from '../../../client/structured-detail.js';
import type { GpuRenderSnapshot, RendererCtx } from '../../gpu-renderer.js';
import { DETAIL_MEASURE, GPU_COLORS } from '../../theme.js';
import { createScrollPane } from '../scroll-pane.js';

/**
 * Right-pane agent detail — ONE definition, shared by the Registry view and
 * the Runs view's atom selection. Name, rank and counters stay fixed; every
 * FACT about the type scrolls in a masked pane driven by the shared detail
 * wheel route, so its tail is reachable instead of silently overflowing the
 * panel (2026-08-14 review). The header also carries the catalogue ordinal;
 * provenance names the latest change; and a bounded prompt preview says when
 * it is incomplete instead of silently passing an excerpt off as the whole.
 *
 * IT SHOWS ITS SECTIONS UNDER HEADINGS. The pane used to render the system
 * prompt as one unlabelled monospace block and nothing else — no elements, no
 * parameters, no provenance — so the one thing it did show was also the one
 * thing you could not name. Every fact the registry payload carries is here,
 * each under its own heading.
 *
 * THE USER INSTRUCTION IS NAMED AND NOT SHOWN, on purpose. An agent type has a
 * system prompt; the instruction it receives is COMPOSED PER CALL from the
 * task, the plan and whatever skills were injected, so it belongs to a run and
 * not to a type. Leaving the heading out would suggest the type has no such
 * face; inventing a template here would show a prompt nobody ever sent. It
 * says where the real one is: an LLM event in Runs. It sits BEFORE the system
 * prompt, whose long preview must never bury that distinction.
 */

const HEADING_GAP = 8;
const SECTION_GAP = 16;
const PROMPT_PREVIEW_CHARS = 5_000;

export function drawAtomDetail(
  ctx: RendererCtx,
  snapshot: GpuRenderSnapshot,
  atom: RegistryType,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const taxonomy = taxonomyForTier(atom.tier as 1 | 2 | 3);
  // One reading measure for the header and every section below it.
  const innerWidth = Math.min(width - 36, DETAIL_MEASURE);
  // Same header rhythm as the Skills detail pane, so switching does not jump.
  ctx.text(ctx.root, atom.name, x + 18, y + 16, { size: 18, weight: '700', width: innerWidth, singleLine: true });
  const facts = ctx.text(
    ctx.root,
    [`L${atom.tier} ${snapshot.t(`rank.${taxonomy.rank}`)}`, `#${atom.ordinal}`, `v${atom.version}`, trustCountsSentence(atom, snapshot.t)].filter(Boolean).join(' · '),
    x + 18,
    y + 44,
    { size: 12, color: GPU_COLORS.tiers[atom.tier as 1 | 2 | 3], width: innerWidth }
  );
  // The spelled-out counters can wrap in a narrow pane or a longer locale:
  // everything below follows the drawn heights instead of fixed offsets.
  const descriptionY = y + 44 + Math.max(16, facts.height) + 10;
  const description = ctx.text(ctx.root, atom.description, x + 18, descriptionY, {
    size: 13,
    color: GPU_COLORS.text,
    width: innerWidth,
  });

  const paneTop = descriptionY + description.height + 16;
  const pane = createScrollPane(ctx.root, {
    x,
    y: paneTop,
    width,
    height: y + height - paneTop,
    scrollY: ctx.detailScrollY,
    // The description above is flat text; the pane ends on the panel's edge.
    air: { top: 12 },
  });
  let cursor = 0;

  const heading = (label: string): void => {
    ctx.text(pane.content, label.toUpperCase(), 18, cursor, {
      size: 12,
      weight: '700',
      color: GPU_COLORS.muted,
      width: innerWidth,
    });
    cursor += 16 + HEADING_GAP;
  };

  const body = (
    value: string,
    options: { mono?: boolean; muted?: boolean } = {}
  ): void => {
    const drawn = ctx.text(pane.content, value, 18, cursor, {
      // Prose reads at the renderer's default size; code stays at the floor.
      size: options.mono ? 12 : 13,
      ...(options.mono ? { mono: true } : {}),
      ...(options.muted ? { color: GPU_COLORS.muted } : {}),
      width: innerWidth,
    });
    cursor += Math.max(12, drawn.height) + SECTION_GAP;
  };

  // Stored L2/L3 elements are available only during last-resort self-execution.
  heading(snapshot.t(atom.tier === 1 ? 'registry.detailElements' : 'registry.detailFallbackElements'));
  if (atom.tools.length === 0) {
    body(snapshot.t('registry.detailNoTools'), { muted: true });
  } else {
    body(
      atom.tools
        .map(tool => toolDisplayName(tool, snapshot.t))
        .join(' · ')
    );
  }
  if (atom.tier !== 1 && atom.tools.length > 0) {
    body(snapshot.t('registry.detailFallbackElementsHint'), { muted: true });
  }

  heading(snapshot.t('registry.detailParams'));
  if (isEmptyRecord(atom.params)) {
    body(snapshot.t('registry.detailNoParams'), { muted: true });
  } else {
    for (const [key, value] of Object.entries(atom.params)) {
      const label = key === 'maxTokens'
        ? snapshot.t('registry.paramMaxTokens')
        : key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
      const display = typeof value === 'number'
        ? value.toLocaleString(snapshot.state.locale)
        : typeof value === 'string' ? value : safeJson(value);
      body(`${label}  ·  ${display ?? snapshot.t('registry.detailParamsUnreadable')}`);
    }
  }

  heading(snapshot.t('registry.detailProvenance'));
  // Registry API payloads carry history; compact run snapshots deliberately
  // do not. Undefined therefore means "not present in this trace", not zero.
  const history = atom.history;
  const lastChange = history?.at(-1);
  body(
    [
      snapshot.t('registry.detailCreated', {
        by: atom.createdBy,
        at: formatDateTime(atom.createdAt, snapshot.state.locale),
      }),
      lastChange
        ? snapshot.t('registry.detailLastChanged', {
          by: lastChange.modifiedBy,
          at: formatDateTime(lastChange.modifiedAt, snapshot.state.locale),
        })
        : '',
      lastChange?.reason
        ? snapshot.t('registry.detailChangeReason', { reason: lastChange.reason })
        : '',
      history
        ? snapshot.t('registry.detailArchivedVersions', { count: history.length })
        : '',
    ].filter(Boolean).join('\n')
  );

  heading(snapshot.t('registry.detailInstruction'));
  body(snapshot.t('registry.detailInstructionHint'));

  heading(snapshot.t('registry.detailPrompt'));
  if (atom.systemPrompt.length > PROMPT_PREVIEW_CHARS) {
    body(snapshot.t('registry.detailPromptTruncated', {
      count: atom.systemPrompt.length,
      shown: PROMPT_PREVIEW_CHARS,
    }), { muted: true });
  }
  body(
    atom.systemPrompt.length > PROMPT_PREVIEW_CHARS
      ? `${atom.systemPrompt.slice(0, PROMPT_PREVIEW_CHARS)}…`
      : atom.systemPrompt,
    { mono: true }
  );

  pane.extend(cursor);
  ctx.detailScrollMax = pane.finish();
  ctx.detailScrollY = Math.min(ctx.detailScrollY, ctx.detailScrollMax);
  pane.content.position.y = -ctx.detailScrollY;
  ctx.detailBounds = new Rectangle(x, y, width, height);
}

function isEmptyRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.keys(value).length === 0;
}

/** Parameters are stored JSON; an unserialisable value must not blank the pane. */
function safeJson(value: unknown): string | null {
  try {
    return JSON.stringify(value, null, 2) ?? 'null';
  } catch {
    return null;
  }
}
