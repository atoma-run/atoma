import { UI_LAYOUT } from '../../ui-layout.js';
import { Graphics, Rectangle } from 'pixi.js';
import { matchesSearchQuery, skillSearchText } from '../../../client/search.js';
import type { GpuRenderSnapshot, RendererCtx } from '../../gpu-renderer.js';
import { trustCountsWords } from '../../../client/trust-counts.js';
import { DETAIL_MEASURE, GPU_COLORS, GPU_LAYOUT } from '../../theme.js';
import { truncate } from '../copy.js';
import { createScrollPane } from '../scroll-pane.js';

export function drawSkills(
  ctx: RendererCtx,
  snapshot: GpuRenderSnapshot,
  width: number,
  height: number
): void {
  let top = GPU_LAYOUT.headerHeight + GPU_LAYOUT.gap;
  const compact = width < UI_LAYOUT.splitBreakpoint;
  const showDetail = compact && snapshot.state.compactDetailView === 'skills';
  const leftWidth = compact ? width - GPU_LAYOUT.gap * 2 : Math.min(560, width * 0.45);
  if (!showDetail) {
  ctx.panel(
    ctx.root,
    GPU_LAYOUT.gap,
    top,
    leftWidth,
    height - top - GPU_LAYOUT.gap,
    GPU_COLORS.panel,
    GPU_COLORS.border,
    GPU_LAYOUT.radius,
    2
  );
  ctx.text(ctx.root, snapshot.t('nav.skills'), 26, top + 8, { size: 24, weight: '700' });
  const query = snapshot.state.search.skills;
  // Namespace lists scroll inside a masked pane below the fixed title.
  // Culled rows still advance the cursor so the reported max scroll covers
  // every row, including the ones skipped this frame. Pane-local x 16 is the
  // historical screen x 26 (= GPU_LAYOUT.gap + 16).
  const paneTop = top + 100;
  const pane = createScrollPane(ctx.root, {
    x: GPU_LAYOUT.gap,
    y: paneTop,
    width: leftWidth,
    height: height - GPU_LAYOUT.gap - paneTop,
    scrollY: snapshot.state.scrollY.skills,
    // Flat title copy above; the pane ends on the panel's edge.
    air: { top: 12 },
  });
  let y = 0;
  for (const namespace of snapshot.data.skillNamespaces) {
    const skills = (snapshot.data.skillsByNamespace[namespace.l1Name] ?? []).filter((skill) =>
      // Search matches the LABEL a human typed, not the opaque key.
      matchesSearchQuery(skillSearchText(skill, namespace.l1Label ?? namespace.l1Name), query)
    );
    if (!skills.length) continue;
    if (pane.visible(y, y + 24)) {
      ctx.text(pane.content, `${namespace.l1Label ?? namespace.l1Name} (${skills.length})`, 16, y, {
        size: 11,
        weight: '700',
        color: GPU_COLORS.tiers[1],
      });
    }
    y += 24;
    for (const skill of skills) {
      if (pane.visible(y, y + 31)) {
        const script = skill.kind === 'script';
        const kind = snapshot.t(script ? 'skill.kind.script' : 'skill.kind.llm');
        const label = `${skill.id} · ✓${skill.successes}/✗${skill.failures}`;
        const accent = script ? GPU_COLORS.warning : GPU_COLORS.primary;
        ctx.button(
          pane.content,
          `skill.select.${namespace.l1Name}::${skill.id}`,
          'button',
          label,
          16,
          y,
          leftWidth - 32,
          31,
          snapshot.state.selectedSkill?.l1Name === namespace.l1Name &&
            snapshot.state.selectedSkill.id === skill.id,
          snapshot.onActivate,
          accent,
          false,
          false,
          leftWidth - 76,
          undefined,
          // The accessible name spells the counters out; the row keeps the shorthand.
          `${skill.id} · ${trustCountsWords(skill, snapshot.t)} · ${kind}`,
          false,
          // The kind icon on the right is the row's one kind marker.
          null
        );
        // Reserve a fixed gutter so long names cannot cover the kind icon.
        const iconX = leftWidth - 44;
        const icon = new Graphics();
        icon.position.set(iconX, y + 8);
        icon.eventMode = 'none';
        if (script) {
          icon.moveTo(5, 2).lineTo(0, 7).lineTo(5, 12);
          icon.moveTo(13, 2).lineTo(18, 7).lineTo(13, 12);
          icon.moveTo(11, 0).lineTo(7, 14);
        } else {
          icon.roundRect(0, 0, 18, 11, 3);
          icon.moveTo(4, 11).lineTo(4, 15).lineTo(9, 11);
          icon.moveTo(4, 5).lineTo(14, 5);
        }
        icon.stroke({ color: accent, width: 1.5 });
        pane.content.addChild(icon);
        ctx.tooltip(pane.content, { x: iconX - 4, y, width: 26, height: 31, text: kind });
      }
      y += 36;
    }
    y += 10;
  }
  pane.extend(y);
  ctx.scrollMax.skills = pane.finish();
  }
  if (compact && !showDetail) return;
  const rightX = compact ? GPU_LAYOUT.gap : leftWidth + GPU_LAYOUT.gap * 2;
  if (compact) {
    ctx.button(ctx.root, 'detail.backList', 'button', snapshot.t('layout.backList'),
      rightX + 16, top + 12, leftWidth - 32, 40, false, snapshot.onActivate);
    top += 60;
  }
  const rightWidth = width - rightX - GPU_LAYOUT.gap;
  ctx.panel(
    ctx.root,
    rightX,
    top,
    rightWidth,
    height - top - GPU_LAYOUT.gap,
    GPU_COLORS.panel,
    GPU_COLORS.border,
    GPU_LAYOUT.radius,
    2
  );
  const skill = snapshot.data.skillDetail;
  if (!skill) {
    // A selected recipe whose read FAILED is not an unselected one: the body
    // was dropped, merged away, or asked for under an identity the registry
    // fold has moved. Say so here — this pane is where that 404 belongs.
    const message = snapshot.data.skillDetailFailed ? 'pane.skillUnavailable' : 'pane.selectSkill';
    ctx.text(ctx.root, snapshot.t(message), rightX + 18, top + 20, {
      color: GPU_COLORS.muted,
    });
    return;
  }
  // One reading measure for the header, the review box and the body.
  const measure = Math.min(rightWidth - 36, DETAIL_MEASURE);
  const script = skill.kind === 'script';
  ctx.text(ctx.root, skill.id, rightX + 18, top + 16, { size: 18, weight: '700', width: measure, singleLine: true });
  const facts = ctx.text(
    ctx.root,
    `${snapshot.t(script ? 'skill.kind.script' : 'skill.kind.llm')} · ${trustCountsWords(skill, snapshot.t)}`,
    rightX + 18,
    top + 44,
    { size: 12, color: script ? GPU_COLORS.warning : GPU_COLORS.primary, width: measure }
  );
  // The facts line can wrap in a narrow pane; the description follows it.
  const descriptionY = top + 44 + Math.max(16, facts.height) + 10;
  const description = ctx.text(ctx.root, skill.description, rightX + 18, descriptionY, {
    size: 13,
    width: measure,
  });
  // The shareability box and the body (up to 6000 chars) far exceed the
  // panel: they scroll inside a masked pane driven by the shared detail wheel
  // route, below the fixed id/kind/description headings.
  const detailPaneTop = descriptionY + description.height + 16;
  const detailPane = createScrollPane(ctx.root, {
    x: rightX,
    y: detailPaneTop,
    width: rightWidth,
    height: height - GPU_LAYOUT.gap - detailPaneTop,
    scrollY: ctx.detailScrollY,
    // The description above is flat text; the pane ends on the panel's edge.
    air: { top: 12 },
  });
  let bodyY = 0;
  if (skill.shareability) {
    const blocked = skill.shareability.verdict === 'blocked';
    ctx.panel(
      detailPane.content,
      18,
      0,
      measure,
      58,
      blocked ? 0x361921 : 0x112c25,
      blocked ? GPU_COLORS.error : GPU_COLORS.success
    );
    ctx.text(
      detailPane.content,
      snapshot.t(`skill.share.${skill.shareability.verdict}`),
      30,
      12,
      {
        size: 12,
        color: blocked ? GPU_COLORS.error : GPU_COLORS.success,
        weight: '700',
        width: measure - 24,
      }
    );
    bodyY = 74;
  }
  // Named like the agent pane's sections, so the block reads as the stored recipe.
  ctx.text(detailPane.content, snapshot.t(script ? 'skill.body' : 'skill.body.recipe').toUpperCase(), 18, bodyY, {
    size: 12,
    weight: '700',
    color: GPU_COLORS.muted,
    width: measure,
  });
  const body = ctx.text(detailPane.content, truncate(skill.body ?? '', 6000), 18, bodyY + 24, {
    size: 12,
    mono: true,
    width: measure,
  });
  detailPane.extend(bodyY + 24 + body.height);
  ctx.detailScrollMax = detailPane.finish();
  ctx.detailScrollY = Math.min(ctx.detailScrollY, ctx.detailScrollMax);
  detailPane.content.position.y = -ctx.detailScrollY;
  ctx.detailBounds = new Rectangle(rightX, top, rightWidth, height - top - GPU_LAYOUT.gap);
}
