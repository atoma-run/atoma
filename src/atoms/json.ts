import { inheritedJudgementSchema } from '../contracts/inheritedChecks.js';
import { z } from 'zod';
import { PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS, PARENT_TEST_SOURCE_TARGET_CHARS, REVIEW_REFUSAL_KINDS, delegationReviewEnvelopeSchema, parentTestSuiteSchema, unsatisfiableSuiteSchema, type PlanDeltaKind, type UnsatisfiableSuite } from '../contracts/parentTests.js';
import { deliveryKindSchema, executionModeSchema } from '../contracts/taskExecution.js';
import { jsonrepair, JSONRepairError } from 'jsonrepair';
import { PlanParseError, type PlanParseCause, ValidationError } from '../core/errors.js';
import { jsonParseExcerpt } from '../core/jsonExcerpt.js';
import { PROOF_OBLIGATIONS, isProofObligation } from '../contracts/attestation.js';
import { routedFromSchema, type RoutedFrom } from '../contracts/routedFrom.js';
import type { Plan, SubtaskSpec } from '../core/types.js';
import type { PlanBase } from '../core/atom.js';
import { evidenceReadRequestSchema } from '../contracts/evidenceReading.js';

/**
 * The JSON text of a reply that is ONE Markdown code fence and nothing else
 * (an optional `json` tag; whitespace around it), or the reply unchanged.
 * Presentation, not repair: the body must still parse exactly as written, and
 * prose before or after the fence leaves the reply as it was. Run 46b59e8e's
 * Haiku re-emitted a schema-valid reading request inside a fence after being
 * told "no fences", and the review failed closed on it (2026-11-27).
 */
export function unwrapSoleFence(text: string): string {
  const match = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```$/i.exec(text.trim());
  return match && !match[1]!.includes('```') ? match[1]! : text;
}

/** Diagnose a sole valid reading envelope wrapped in prose; never execute the extracted value. */
export function hasWrappedEvidenceReadRequest(text: string): boolean {
  const candidates = findAllJsonObjects(text);
  if (candidates.length !== 1) return false;
  try { return evidenceReadRequestSchema.safeParse(JSON.parse(candidates[0]!)).success; }
  catch { return false; }
}

/**
 * Strip stray `}` / `]` tokens that close the OUTER aggregate too early,
 * when subsequent `, "key": value` fragments should have been kept inside.
 * This pattern shows up in Haiku verdict output — the model emits:
 *     { "approved": false, "reasoning": "..."
 *     },
 *     "scope": "ephemeral"
 *     }
 * where the first `}` is a hallucinated premature close. `JSON.parse` fails
 * at the comma after the premature close; `jsonrepair` would salvage it
 * into an array and lose the `scope` field. We handle the case explicitly:
 * if on a left-to-right depth walk we find a `}` (or `]`) that brings us
 * back to depth 0 but there is still non-whitespace content after it, drop
 * that bracket (plus an immediate trailing `,`) and retry.
 *
 * Returns the repaired string, or `null` when no premature close is found.
 */
export function repairPrematureClose(raw: string): string | null {
  let depth = 0;
  let inString = false;
  let escape = false;
  let dropped = false;
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (escape) {
      out += ch;
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      out += ch;
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString) {
      out += ch;
      continue;
    }
    if (ch === '{' || ch === '[') {
      depth++;
      out += ch;
      continue;
    }
    if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        // Look ahead: any non-whitespace, non-comma content means this
        // close was premature. Drop the bracket only — KEEP the comma so
        // the surrounding fields stay correctly delimited as siblings of
        // the outer aggregate.
        const after = raw.slice(i + 1);
        const nonWs = after.match(/^\s*(.)/);
        if (nonWs && nonWs[1] === ',') {
          const afterComma = after.replace(/^\s*,\s*/, '');
          if (afterComma.length > 0 && !/^[\s}\]]+$/.test(afterComma)) {
            depth++; // undo: we're dropping the bracket, so we're still open
            dropped = true;
            continue; // skip emitting ch; next iterations handle ws + comma
          }
        }
      }
      out += ch;
      continue;
    }
    out += ch;
  }
  return dropped ? out : null;
}

/**
 * Extract the first JSON object or array from a string. LLMs sometimes wrap JSON
 * in prose or fences; this recovers the payload.
 *
 * Resilient to truncation: if the LLM response is cut off mid-string (common
 * with `max_tokens` limits), we attempt a best-effort repair by closing any
 * unterminated string and balancing brackets before parsing again.
 */
export function extractJson(text: string): unknown {
  return extractJsonEx(text).value;
}

/**
 * True when a ``` fence capture actually contains a BALANCED JSON payload.
 *
 * Why this gate exists: the fence regex is non-greedy, so it stops at the
 * FIRST closing ``` — and an L1 obeying the GROUND-TRUTH evidence contract
 * pastes shell output into `summary`, which routinely contains a nested
 * ```bash block. The capture then ends mid-string, `repairTruncatedJson`
 * closes it into something schema-VALID BUT AMPUTATED, and the caller
 * silently ships mutilated evidence to the validator. Measured on a real
 * run: a 162-char summary arrived as 39 chars with the `## Usage` proof
 * gone, and the validator (correctly) rejected it as "cut off mid-sentence"
 * — costing a full extra supervise cycle. Two of four L1 executes in that
 * run lost their evidence this way, one of them silently.
 *
 * When the capture is unbalanced we IGNORE the fence and fall through to
 * the brace walk over the full text, which is string-aware and recovers
 * the complete object (backticks inside a JSON string are legal and
 * harmless there).
 */
function fencedPayloadIsBalanced(capture: string): boolean {
  const firstBrace = capture.indexOf('{');
  const firstBracket = capture.indexOf('[');
  let start = -1;
  if (firstBrace !== -1 && firstBracket !== -1) start = Math.min(firstBrace, firstBracket);
  else if (firstBrace !== -1) start = firstBrace;
  else if (firstBracket !== -1) start = firstBracket;
  if (start === -1) return false;
  return findBalancedEnd(capture, start) !== -1;
}

/** Outcome of a JSON extraction, flagging whether a lossy repair was used. */
export interface ExtractOutcome {
  readonly value: unknown;
  /**
   * True when the payload only parsed after `repairTruncatedJson` /
   * `repairPrematureClose` / `jsonrepair`. Repaired payloads can be
   * schema-valid yet missing content, so `parseWith` treats them as a
   * LAST RESORT rather than a success.
   */
  readonly repaired: boolean;
}

export function extractJsonEx(text: string): ExtractOutcome {
  const trimmed = text.trim();

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (fenced && fenced[1] && fencedPayloadIsBalanced(fenced[1])) {
    return tryParseJsonEx(fenced[1]);
  }

  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  let start = -1;
  if (firstBrace !== -1 && firstBracket !== -1) start = Math.min(firstBrace, firstBracket);
  else if (firstBrace !== -1) start = firstBrace;
  else if (firstBracket !== -1) start = firstBracket;

  if (start === -1) {
    throw new ValidationError(`no JSON found in response: ${trimmed.slice(0, 200)}`);
  }
  const lastBrace = trimmed.lastIndexOf('}');
  const lastBracket = trimmed.lastIndexOf(']');
  const end = Math.max(lastBrace, lastBracket);
  if (end <= start) {
    // No closing bracket — most likely a truncated response.
    return tryParseJsonEx(trimmed.slice(start));
  }
  // First try a clean slice up to the last visible closing bracket. If that
  // fails (e.g. the response is truncated with extra partial content past the
  // last balanced close), fall back to repairing the full tail.
  //
  // NOTE: do NOT insert a "try the first balanced object" step here. It looks
  // like a free recovery, but on a response that shows a short example
  // envelope in prose before the real payload it returns the EXAMPLE — and
  // that silently defeats the "prefer the LAST candidate" semantics
  // `parseWith` depends on. Verified by
  // `does NOT hijack the "prefer the LAST candidate" semantics` in
  // tests/json.test.ts. The nested-fence case does not need it: once the
  // fence gate above deflects an unbalanced capture, this very slice parses
  // the full object cleanly (backticks inside a JSON string are legal).
  try {
    return { value: JSON.parse(trimmed.slice(start, end + 1)), repaired: false };
  } catch {
    return tryParseJsonEx(trimmed.slice(start));
  }
}

function tryParseJsonEx(raw: string): ExtractOutcome {
  try {
    return { value: JSON.parse(raw), repaired: false };
  } catch (err) {
    // Three-stage repair, cheapest first:
    //   1. `repairTruncatedJson` — in-house fix for the common
    //      `max_tokens` truncation (unterminated string + missing closing
    //      brackets). Deterministic and targeted.
    //   2. `repairPrematureClose` — strips hallucinated early `}` / `]`
    //      tokens that Haiku sometimes emits before further fields.
    //      Preserves the semantic flat-object shape that `jsonrepair`
    //      would otherwise coerce into an array.
    //   3. `jsonrepair` — last-resort tolerant tokenizer for anything
    //      else (missing commas, unquoted keys, trailing garbage…).
    // If all three fail, surface a helpful excerpt for debugging.
    for (const repair of [repairTruncatedJson, repairPrematureClose]) {
      const repaired = repair(raw);
      if (repaired === null) continue;
      try {
        return { value: JSON.parse(repaired), repaired: true };
      } catch {
        /* try next strategy */
      }
    }
    try {
      const repaired = jsonrepair(raw);
      return { value: JSON.parse(repaired), repaired: true };
    } catch (err2) {
      const msg = err2 instanceof JSONRepairError ? err2.message : (err2 as Error).message;
      throw new ValidationError(
        `JSON parse failed: ${(err as Error).message} (repair also failed: ${msg}) (first 200 chars: ${raw.slice(0, 200)}… last 120 chars: …${raw.slice(-120)})`
      );
    }
  }
}

/**
 * Best-effort repair of a truncated JSON payload: scans the string while
 * tracking whether we're inside a JSON string literal, then closes any open
 * string and balances the bracket stack.
 *
 * Returns `null` if repair is not applicable (e.g. the JSON is clearly
 * malformed in structure rather than truncated).
 */
export function repairTruncatedJson(raw: string): string | null {
  let inString = false;
  let escape = false;
  const stack: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\') {
      escape = true;
      continue;
    }
    if (inString) {
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') stack.pop();
  }
  if (!inString && stack.length === 0) return null;

  let out = raw;
  // If the last character is a trailing escape inside a string, drop it so we
  // don't leave a dangling backslash.
  if (escape) out = out.slice(0, -1);
  // Strip a trailing incomplete token like `,` or `:` that can't be closed.
  out = out.replace(/[,:\s]+$/, '');
  if (inString) out += '"';
  while (stack.length > 0) {
    const open = stack.pop()!;
    out += open === '{' ? '}' : ']';
  }
  return out;
}

export function parseWith<S extends z.ZodTypeAny>(
  schema: S,
  text: string
): z.infer<S> {
  return parseWithEx(schema, text).data;
}

/**
 * `parseWith`, flagging a result that only a repair produced. Not every
 * repair loses content (escaping raw newlines does not), but any may.
 */
export function parseWithEx<S extends z.ZodTypeAny>(
  schema: S,
  text: string
): { data: z.infer<S>; repaired: boolean } {
  let primaryErr: unknown = null;
  // A REPAIRED primary parse is schema-valid but potentially amputated (the
  // repair closes an unterminated string, silently dropping whatever came
  // after the cut). Hold it aside instead of returning it, so the candidate
  // scan below gets a chance to supply the intact payload. Without this,
  // `parseWith` returned the lossy object and never reached the scan —
  // that is how a run shipped a 39-char summary in place of a 162-char one.
  let repairedFallback: { data: z.infer<S>; size: number } | null = null;
  try {
    const { value: raw, repaired } = extractJsonEx(text);
    const parsed = schema.safeParse(raw);
    if (parsed.success) {
      if (!repaired) return { data: parsed.data, repaired: false };
      repairedFallback = { data: parsed.data, size: safeSize(parsed.data) };
    } else {
      primaryErr = new ValidationError(
        `schema validation failed: ${parsed.error.message}`
      );
    }
  } catch (err) {
    // extractJson can throw on malformed JSON (e.g. a greedy first-`{` to
    // last-`}` slice that scooped up prose from the middle of the text).
    // We still want to try the candidate-scan fallback below.
    primaryErr = err;
  }

  // Fallback: scan every balanced top-level {…}/[…] in the text and keep
  // the LAST one that parses AND validates. Rationale: build-app runs
  // occasionally have an L1 that writes a narrative with
  // `{ score, level, state }`-style pseudo-JSON snippets embedded in
  // prose before ending with the real `{"output":…, "summary":…}`
  // payload. `extractJson` greedily grabs from the first `{` to the last
  // `}`, mixing prose into the slice. Scanning candidates rescues those
  // runs; the "prefer last" order matches the typical
  // "narration-then-final-answer" pattern.
  const candidates = findAllJsonObjects(text);
  for (let i = candidates.length - 1; i >= 0; i--) {
    try {
      const obj = JSON.parse(candidates[i]!);
      const again = schema.safeParse(obj);
      if (!again.success) continue;
      // When a repaired primary is in hand, only prefer this clean candidate
      // if it carries STRICTLY MORE content. Guard rationale: a response can
      // legitimately contain an early short example object that validates
      // (e.g. prose showing `{"output":…,"summary":…}`) followed by the real
      // — truncated — payload. Preferring "clean" unconditionally would ship
      // the example and drop the real work.
      if (repairedFallback !== null && safeSize(again.data) <= repairedFallback.size) {
        continue;
      }
      return { data: again.data, repaired: false };
    } catch {
      continue;
    }
  }
  if (repairedFallback !== null) return { data: repairedFallback.data, repaired: true };
  if (primaryErr instanceof ValidationError) throw primaryErr;
  throw new ValidationError(
    `schema validation failed: ${
      primaryErr instanceof Error ? primaryErr.message : String(primaryErr)
    }`
  );
}

/**
 * Serialized size of a parsed payload, used to compare "how much content
 * survived" between a repaired parse and a clean candidate. Falls back to 0
 * on anything non-serialisable so the comparison degrades to "prefer the
 * repaired primary" rather than throwing.
 */
function safeSize(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Return every balanced top-level `{…}` or `[…]` in the text, in source
 * order. Honours string literals (with escapes) so `{…}` inside a JSON
 * string doesn't break the balance walk. Useful when an LLM response
 * mixes prose with the actual JSON payload — callers can then pick the
 * candidate that schema-validates, not just the first one greedily
 * extracted by `extractJson`.
 */
export function findAllJsonObjects(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '{' || ch === '[') {
      const end = findBalancedEnd(text, i);
      if (end === -1) break;
      out.push(text.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    i++;
  }
  return out;
}

/**
 * Scan forward from `start` (which must point at `{` or `[`) and return the
 * index of its matching close bracket, honouring string literals and escapes.
 * Returns -1 if the bracket is never closed.
 */
export function findBalancedEnd(s: string, start: number): number {
  const open = s[start];
  const close = open === '{' ? '}' : open === '[' ? ']' : '';
  if (!close) return -1;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (c === '\\') {
      escape = true;
      continue;
    }
    if (inString) {
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Parse an LLM response that is expected to contain two back-to-back JSON
 * payloads: a `[strategy, plan]` array, two fenced code blocks, or two
 * successive top-level objects. Includes a best-effort repair for truncated
 * responses — if the array closes are missing, we repair the tail and accept
 * a single-object array by synthesising a placeholder plan so the supervise
 * loop can still move forward.
 */
/**
 * A FUSED strategy+plan emission: Opus occasionally answers the two-payload
 * request with a ONE-element array whose single object carries BOTH the
 * strategy discriminators (strategy/target) AND the plan fields (subtasks…)
 * — observed live 2026-08-08 (app-guest-counter run: a perfectly valid,
 * complete response that crashed the plan parse as "missing second JSON").
 * Split it instead of failing: the strategy part keeps its routing keys,
 * the plan part keeps everything else, and `reasoning` is shared. Only
 * fires when the object carries `subtasks` — a genuinely plan-less
 * strategy-only emission still falls through to the truncation paths.
 */
function splitFusedStrategyPlan(el: unknown): [unknown, unknown] | null {
  if (!el || typeof el !== 'object' || Array.isArray(el)) return null;
  const o = el as Record<string, unknown>;
  if (!Array.isArray(o['subtasks'])) return null;
  if (typeof o['strategy'] !== 'string') return null;
  const { strategy, target, seed, reasoning, ...planRest } = o;
  return [
    { strategy, ...(target !== undefined ? { target } : {}), ...(seed !== undefined ? { seed } : {}), reasoning },
    { reasoning, ...planRest },
  ];
}

export function parseTwoJson(text: string): [unknown, unknown] {
  return parseTwoJsonEx(text).pair;
}

/**
 * `parseTwoJson`, flagging a pair that only `repairTruncatedJson` produced
 * (including the synthesised placeholder plan). A repaired pair is
 * schema-valid but may be amputated: a reply cut inside a test source comes
 * back with the source cut short and later subtasks gone.
 */
export function parseTwoJsonEx(text: string): { pair: [unknown, unknown]; repaired: boolean } {
  const trimmed = text.trim();

  const firstBracket = trimmed.indexOf('[');
  if (firstBracket !== -1) {
    const firstBrace = trimmed.indexOf('{');
    if (firstBracket < firstBrace || firstBrace === -1) {
      const arrEnd = findBalancedEnd(trimmed, firstBracket);
      if (arrEnd !== -1) {
        try {
          const arr = JSON.parse(trimmed.slice(firstBracket, arrEnd + 1));
          if (Array.isArray(arr) && arr.length >= 2) return { pair: [arr[0], arr[1]], repaired: false };
          const fused = Array.isArray(arr) && arr.length === 1 ? splitFusedStrategyPlan(arr[0]) : null;
          if (fused) return { pair: fused, repaired: false };
        } catch {
          /* fall through */
        }
      }
      const sliced = trimmed.slice(firstBracket);
      const repaired = repairTruncatedJson(sliced);
      if (repaired) {
        try {
          const arr = JSON.parse(repaired);
          if (Array.isArray(arr) && arr.length >= 2) return { pair: [arr[0], arr[1]], repaired: true };
          if (Array.isArray(arr) && arr.length === 1) {
            const fused = splitFusedStrategyPlan(arr[0]);
            if (fused) return { pair: fused, repaired: true };
            return { pair: [
              arr[0],
              {
                reasoning: 'plan section truncated; synthesised placeholder',
                proposedAction: 'delegate to child per strategy',
                expectedOutput: 'as described in task',
              },
            ], repaired: true };
          }
        } catch {
          /* fall through */
        }
      }
    }
  }

  // Same nested-fence hazard as `extractJson`: these captures are non-greedy,
  // so a ``` block embedded inside a JSON string truncates them — and here the
  // `JSON.parse` calls have NO repair net, so a truncated capture throws and
  // takes the whole plan parse down. Only trust the fences when BOTH captures
  // hold balanced payloads; otherwise fall through to the brace walk below,
  // which is string-aware.
  const fences = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/g)];
  if (
    fences.length >= 2 &&
    fencedPayloadIsBalanced(fences[0]![1]!) &&
    fencedPayloadIsBalanced(fences[1]![1]!)
  ) {
    try {
      return { pair: [JSON.parse(fences[0]![1]!), JSON.parse(fences[1]![1]!)], repaired: false };
    } catch {
      /* fall through to the brace walk */
    }
  }

  const start1 = trimmed.indexOf('{');
  if (start1 === -1) {
    throw new Error(`parseTwoJson: no JSON object found (head: ${trimmed.slice(0, 200)})`);
  }
  const end1 = findBalancedEnd(trimmed, start1);
  if (end1 === -1) {
    throw new Error(`parseTwoJson: unterminated first JSON (head: ${trimmed.slice(0, 200)})`);
  }
  const first = JSON.parse(trimmed.slice(start1, end1 + 1));
  const rest = trimmed.slice(end1 + 1);
  const start2 = rest.indexOf('{');
  if (start2 === -1) {
    throw new Error(`parseTwoJson: missing second JSON (head: ${trimmed.slice(0, 200)})`);
  }
  const end2 = findBalancedEnd(rest, start2);
  if (end2 === -1) {
    throw new Error(`parseTwoJson: unterminated second JSON (head: ${trimmed.slice(0, 200)})`);
  }
  return { pair: [first, JSON.parse(rest.slice(start2, end2 + 1))], repaired: false };
}

/** Where JSON.parse stops on the reply's first JSON value, or '' when it does not. */
function locateJsonFailure(text: string): string {
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  const start = firstBracket === -1 ? firstBrace : firstBrace === -1 ? firstBracket : Math.min(firstBrace, firstBracket);
  if (start === -1) return 'no JSON array found';
  const end = findBalancedEnd(text, start);
  const slice = end === -1 ? text.slice(start) : text.slice(start, end + 1);
  try {
    JSON.parse(slice);
    return '';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const excerpt = jsonParseExcerpt(slice, message);
    return `${message}${excerpt.near ? `, near ${excerpt.near}` : ''}` +
      (excerpt.controlAt ? '; the character there is a raw control character' : '');
  }
}

function planParseError(kind: PlanParseCause, detail: string): PlanParseError {
  return new PlanParseError(kind, detail);
}

const count = (n: number) => n.toLocaleString('en-US');

/**
 * The refusal for new suites over `PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS`, or
 * undefined. Read from the PARSED plan, after both schemas accepted: the
 * schema keeps the stored bound so a saved plan still restores, and only a
 * reply being written now is held to the authored one. Per suite, never a
 * plan total: a reply that completed within the cap has already proven it
 * fits, and every downstream budget is per suite.
 */
function authoredSuiteOverrun(plan: z.infer<typeof planSchema>): string | undefined {
  const over = [
    ...plan.subtasks.flatMap((subtask, index) => {
      const length = subtask.acceptanceTests?.source.length ?? 0;
      return length > PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS ? [`subtask index ${index} (zero-based) (${count(length)})`] : [];
    }),
    ...(plan.acceptanceTests && plan.acceptanceTests.source.length > PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS
      ? [`plan-level integration suite (${count(plan.acceptanceTests.source.length)})`] : []),
  ];
  if (over.length === 0) return undefined;
  return `acceptanceTests.source over the ${count(PARENT_TEST_AUTHORED_SOURCE_MAX_CHARS)} characters the host accepts for a new suite: ` +
    `${over.join(', ')}; keep each suite under ${count(PARENT_TEST_SOURCE_TARGET_CHARS)} characters by testing only its branch's contract, or split the branch`;
}

/** The parsed pair, or a `suite-size` refusal: the one check after both schemas accept. */
export function withinAuthoredBounds<T extends { plan: z.infer<typeof planSchema> }>(parsed: T): T {
  const overrun = authoredSuiteOverrun(parsed.plan);
  if (overrun) throw planParseError('suite-size', overrun);
  return parsed;
}

/**
 * Read a strategy+plan reply EXACTLY as written, or throw `PlanParseError`.
 *
 * A plan pair is a contract: its `acceptanceTests.source` bytes are executed
 * as the parent's suite. So, unlike `parseTwoJson`, a pair that only a
 * truncation repair produced is refused (the repair would ship a cut test
 * source, drop later subtasks, or invent a placeholder plan), and the caller
 * asks the planner again with the message.
 *
 * ONE salvage is admitted: raw control characters inside strings are escaped
 * (`escapeControlCharsInStrings`, applied from the first `[`/`{` on), and the
 * result is kept only if the whole pair then parses with NO repair and both
 * schemas accept it. That is lossless: the decoded string is the characters
 * the model wrote between the quotes. Doubling invalid escapes (`\d`),
 * inferring unescaped quotes and executing repaired pairs were refused: each
 * authors contract bytes on the model's behalf (src/atoms/AGENTS.md, Model
 * output parsing; review record 2026-10-16, group D).
 *
 * A pair both schemas accept is still refused (`suite-size`) when a suite in
 * it is over the AUTHORED bound: a suite written now must stay whole in a
 * phase block, while the schema keeps the stored bound for saved plans
 * (group G4). Each refusal is typed, so its feedback fits its cause.
 *
 * With `context.base` (ATOMA_REVIEW_REPAIR, the caller's retained refused
 * plan) the second object may instead be `{"planDeltas": {base, deltas}}`:
 * read against that base by `applyPlanDeltas` into a whole plan, held to the
 * same schema and bound, and returned as `rawPlan` too. A base other than the
 * retained one is a `schema` refusal; without a base, deltas are no plan.
 */
export function parsePlanPair<S extends z.ZodTypeAny>(
  text: string,
  strategySchema: S,
  stopReason?: string | null,
  context?: { readonly base?: PlanBase },
): { rawStrategy: unknown; rawPlan: unknown; strategy: z.infer<S>; plan: z.infer<typeof planSchema>; salvaged: boolean } {
  const base = context?.base;
  const deltas = (raw: unknown): boolean => base !== undefined && isPlanDeltasReply(raw);
  const schemas = (pair: [unknown, unknown]) => {
    const strategy = strategySchema.safeParse(pair[0]);
    if (deltas(pair[1])) {
      try {
        return strategy.success ? { strategy: strategy.data, plan: planFromDeltas(pair[1], base!) } : null;
      } catch {
        return null;
      }
    }
    const plan = planSchema.safeParse(pair[1]);
    return strategy.success && plan.success ? { strategy: strategy.data, plan: plan.data } : null;
  };
  let first: { pair: [unknown, unknown]; repaired: boolean } | undefined;
  let extraction: unknown;
  try {
    first = parseTwoJsonEx(text);
  } catch (error) {
    extraction = error;
  }
  if (first && !first.repaired) {
    const strategy = strategySchema.safeParse(first.pair[0]);
    if (!strategy.success) throw planParseError('schema', `strategy does not match its schema: ${strategy.error.message}`);
    if (deltas(first.pair[1])) {
      const applied = planFromDeltas(first.pair[1], base!);
      return { rawStrategy: first.pair[0], rawPlan: applied, strategy: strategy.data, plan: applied, salvaged: false };
    }
    const plan = planSchema.safeParse(first.pair[1]);
    if (!plan.success) throw planParseError('schema', `plan does not match its schema: ${plan.error.message}`);
    return withinAuthoredBounds({ rawStrategy: first.pair[0], rawPlan: first.pair[1], strategy: strategy.data, plan: plan.data, salvaged: false });
  }
  // The one admitted salvage. Never over a reply that parsed as written, and
  // never over truncation: the escaped reply must parse with no repair.
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  const start = firstBracket === -1 ? firstBrace : firstBrace === -1 ? firstBracket : Math.min(firstBrace, firstBracket);
  if (start !== -1) {
    const escaped = escapeControlCharsInStrings(text.slice(start));
    if (escaped !== text.slice(start)) {
      let parsed: ReturnType<typeof schemas> = null;
      let salvage: { pair: [unknown, unknown]; repaired: boolean } | undefined;
      try {
        salvage = parseTwoJsonEx(escaped);
        parsed = salvage.repaired ? null : schemas(salvage.pair);
      } catch {
        /* report the reply as written, below */
      }
      // Outside the try: a salvaged pair is held to the same suite bound.
      if (parsed && salvage) {
        return withinAuthoredBounds({ rawStrategy: salvage.pair[0], rawPlan: deltas(salvage.pair[1]) ? parsed.plan : salvage.pair[1], ...parsed, salvaged: true });
      }
    }
  }
  // A cut reply is reported as cut whether a repair could read it or not:
  // the escaping advice would send the planner after the wrong defect.
  if (stopReason === 'max_tokens') {
    // No token number: the planner cannot act on one, and naming the cap
    // here would import cost.ts, which imports this module. Each suite is
    // written alone into a disposable copy, so none can share setup.
    throw planParseError('truncated', 'plan reply hit the plan output cap and was cut; return a shorter reply: ' +
      `each suite a self-contained file under ${count(PARENT_TEST_SOURCE_TARGET_CHARS)} characters limited to its branch's contract, ` +
      'shorter requirement and reasoning prose');
  }
  const location = locateJsonFailure(text);
  if (first?.repaired) {
    throw planParseError('unbalanced', `plan reply was unbalanced; a repair would drop subtasks or test source${location ? ` (${location})` : ''}`);
  }
  const message = extraction instanceof Error ? extraction.message : String(extraction);
  throw planParseError('syntax', location && !message.includes(location) ? `${location} (${message.slice(0, 200)})` : message);
}

/**
 * Tolerant parser for self-execute result payloads. Tries the strict
 * `{output, summary}` schema first, then falls back to wrapping the raw text
 * as output. Used by L2/L3 fallback self-exec where Opus/Sonnet sometimes
 * ignore the JSON envelope and dump content directly.
 */
export const NON_JSON_PAYLOAD_SUMMARY_PREFIX = 'fallback produced non-JSON output';

export function parsePayloadTolerant(text: string): {
  output: unknown;
  summary: string;
} {
  try {
    const { data, repaired } = parseWithEx(resultPayloadSchema, text);
    // A repaired parse can be schema-valid yet amputated. The salvaged
    // reading keeps every character of the summary, so it wins whenever it
    // carries more of it — but never over a payload that parsed as written.
    if (repaired) {
      const salvaged = salvageResultEnvelope(text);
      if (salvaged !== null && salvaged.summary.length > data.summary.length) return salvaged;
    }
    return { output: data.output, summary: data.summary };
  } catch {
    const salvaged = salvageResultEnvelope(text) ?? salvageNestedSummary(text);
    if (salvaged !== null) return salvaged;
    const trimmed = text.trim();
    return {
      output: trimmed,
      summary: `${NON_JSON_PAYLOAD_SUMMARY_PREFIX} (${trimmed.length} chars)`,
    };
  }
}

const ENVELOPE_OPEN_RE = /^\s*(?:```(?:json)?\s*)?\{\s*"output"\s*:\s*/;
const ENVELOPE_SUMMARY_KEY_RE = /^\s*,\s*"summary"\s*:\s*"/;
const ENVELOPE_CLOSE_RE = /"\s*\}\s*(?:```\s*)?$/;
const JSON_LITERAL_RE = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/;

/**
 * Re-read a `{"output": …, "summary": "…"}` envelope whose SUMMARY is not a
 * valid JSON string. The result-reporting contract asks an L1 to paste its
 * validate_html outcome verbatim into `summary`, and that outcome is itself
 * JSON: pasted as `-> {"ok":true,"checks":{…}}` with its quotes bare, beside
 * real newlines, it ends the string at the first inner quote. Measured
 * 2026-09-30 (run 8606cf38): strict parse and jsonrepair both failed, the
 * result became a non-JSON fallback, the `non-json-envelope` gate rejected an
 * execution whose every check had passed, and the L1 ran it again — 372 s
 * thrown away. With the newlines escaped and only the quotes bare, jsonrepair
 * "succeeds" instead: its unescaped-quote heuristic ends the string at the
 * next delimiter, the colon of `http:`, and hands the validator the first
 * 216 of the summary's 1,387 chars.
 *
 * The contract puts the summary LAST, so its extent is structural: everything
 * between `"summary":"` and the `"}` that closes the response. That reading is
 * attempted only where it cannot be wrong about where the summary ends. The
 * envelope is the whole response (a json fence around it is allowed),
 * `output` comes first and parses on its own, no other key sits between the
 * two, and EVERY bare quote of the body belongs to JSON the summary pasted —
 * an object or array that parses by itself. A bare quote anywhere else means
 * the summary may end earlier than the response does: a key after it, a
 * second envelope, text after the envelope, a cut inside the paste. The
 * adversarial review of 2026-09-30 measured each of those shapes fusing into
 * a wrong summary, or a wrong output, when this reader took the last `"}` on
 * trust; so it gives up there, and the text keeps the path it had.
 *
 * Nothing here competes with a lossless reading: an envelope that parses as
 * written, or once its raw control characters are escaped, returns null.
 */
export function salvageResultEnvelope(text: string): { output: unknown; summary: string } | null {
  const open = ENVELOPE_OPEN_RE.exec(text);
  const close = ENVELOPE_CLOSE_RE.exec(text);
  if (open === null || close === null) return null;
  const envelope = text.slice(text.indexOf('{'), close.index + close[0].indexOf('}') + 1);
  if (parsesAsJson(envelope) || parsesAsJson(escapeControlCharsInStrings(envelope))) return null;
  const valueStart = open[0].length;
  const valueEnd = jsonValueEnd(text, valueStart);
  if (valueEnd === -1) return null;
  const key = ENVELOPE_SUMMARY_KEY_RE.exec(text.slice(valueEnd));
  if (key === null) return null;
  const bodyStart = valueEnd + key[0].length;
  if (bodyStart > close.index) return null;
  const summary = decodePastedJsonBody(text.slice(bodyStart, close.index));
  if (summary === null) return null;
  try {
    const output: unknown = JSON.parse(escapeControlCharsInStrings(text.slice(valueStart, valueEnd)));
    return { output, summary };
  } catch {
    return null;
  }
}

const ENVELOPE_FENCE_OPEN_RE = /^\s*```(?:json)?\s*/;
const ENVELOPE_FENCE_CLOSE_RE = /\s*```\s*$/;
const NESTED_ENVELOPE_OPEN_RE = /^\{\s*"output"\s*:\s*\{/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The member names of the object opening at `start` of a JSON text, in SOURCE
 * order and with duplicates kept, or null when it never closes. A parsed
 * object cannot answer either: `JSON.parse` keeps the last of two equal keys
 * and `Object.keys` lists integer-like keys first.
 */
function sourceMemberNames(s: string, start: number): string[] | null {
  const names: string[] = [];
  const colon = /\s*:/y;
  let depth = 0;
  let inString = false;
  let escape = false;
  let stringStart = -1;
  for (let i = start; i < s.length; i++) {
    const c = s[i]!;
    if (inString) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') {
        inString = false;
        colon.lastIndex = i + 1;
        if (depth === 1 && colon.test(s)) names.push(JSON.parse(s.slice(stringStart, i + 1)) as string);
      }
    } else if (c === '"') {
      inString = true;
      stringStart = i;
    } else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return names;
  }
  return null;
}

/**
 * Re-read an envelope that wrote its summary INSIDE `output` and so came out
 * one brace short: `{"output":{…,"summary":"…"}`. Measured 2026-10-01 (run
 * 3cbef119): every check of the web molecule had passed, the result became a
 * non-JSON fallback, the `non-json-envelope` gate rejected it, and a second
 * execution re-ran every check, 389 s. jsonrepair closes the brace but leaves
 * the summary nested, which the schema refuses.
 *
 * Read only where both readings of the slip agree, the summary nested or
 * `output` left open: the response (a json fence around it allowed) is an
 * envelope that does not parse as written and parses once ONE closing brace
 * is appended; in the source, its only member is one `output`, an object
 * whose members are all distinct and whose LAST one is the string `summary`.
 * That member is lifted out and the rest stays the output. A response cut
 * exactly after an output whose own last member is a `summary` reads the
 * same way, and a brace missing deeper inside `output` moves a member into
 * its neighbour; neither can be told from the slip (review 2026-10-01).
 */
export function salvageNestedSummary(text: string): { output: unknown; summary: string } | null {
  const body = text.replace(ENVELOPE_FENCE_OPEN_RE, '').replace(ENVELOPE_FENCE_CLOSE_RE, '').trim();
  const open = NESTED_ENVELOPE_OPEN_RE.exec(body);
  if (open === null || parsesAsJson(escapeControlCharsInStrings(body))) return null;
  const closed = escapeControlCharsInStrings(`${body}}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(closed);
  } catch {
    return null;
  }
  const top = sourceMemberNames(closed, 0);
  if (top === null || top.length !== 1 || top[0] !== 'output') return null;
  const members = sourceMemberNames(closed, open[0].length - 1);
  if (members === null || new Set(members).size !== members.length || members[members.length - 1] !== 'summary') return null;
  const output = isRecord(parsed) ? parsed['output'] : undefined;
  if (!isRecord(output) || typeof output['summary'] !== 'string') return null;
  const { summary, ...rest } = output;
  return { output: rest, summary };
}

function parsesAsJson(raw: string): boolean {
  try {
    JSON.parse(raw);
    return true;
  } catch {
    return false;
  }
}

/** Index just past the JSON value starting at `start`, or -1. */
function jsonValueEnd(s: string, start: number): number {
  const c = s[start];
  if (c === '{' || c === '[') {
    const end = findBalancedEnd(s, start);
    return end === -1 ? -1 : end + 1;
  }
  if (c === '"') {
    for (let i = start + 1; i < s.length; i++) {
      if (s[i] === '\\') i++;
      else if (s[i] === '"') return i + 1;
    }
    return -1;
  }
  const literal = JSON_LITERAL_RE.exec(s.slice(start));
  return literal === null ? -1 : start + literal[0].length;
}

function controlEscape(ch: string): string {
  return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

/** Escape raw control characters inside JSON string literals; nothing else changes. */
function escapeControlCharsInStrings(raw: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  for (const ch of raw) {
    if (escape) {
      escape = false;
      out += ch;
    } else if (inString && ch === '\\') {
      escape = true;
      out += ch;
    } else if (ch === '"') {
      inString = !inString;
      out += ch;
    } else {
      out += inString && ch < ' ' ? controlEscape(ch) : ch;
    }
  }
  return out;
}

/** Bounds on the pasted-JSON scan, so that no body makes it quadratic. */
const PASTED_BODY_MAX_CHARS = 64_000;
const PASTED_JSON_MAX_CANDIDATES = 256;

/**
 * Decode a summary body whose only bare quotes belong to JSON it pasted, or
 * return null when a bare quote sits anywhere else. A pasted object or array
 * is kept verbatim: its escapes are the paste's own. The text between them is
 * JSON-decoded, a lone backslash standing for itself, unless the body carries
 * raw control characters. Then nothing in it was escaped, and it is kept
 * verbatim too, so `C:\new` keeps its backslash.
 */
function decodePastedJsonBody(body: string): string | null {
  if (body.length > PASTED_BODY_MAX_CHARS) return null;
  const escaped = !hasRawControlChar(body);
  let out = '';
  let prose = '';
  let candidates = 0;
  for (let i = 0; i < body.length; ) {
    const ch = body[i]!;
    if ((ch === '{' || ch === '[') && candidates < PASTED_JSON_MAX_CANDIDATES) {
      candidates++;
      const end = findBalancedEnd(body, i);
      if (end !== -1 && parsesAsJson(body.slice(i, end + 1))) {
        out += escaped ? decodeJsonStringBody(prose) : prose;
        out += body.slice(i, end + 1);
        prose = '';
        i = end + 1;
        continue;
      }
    }
    if (ch === '"') return null;
    const pair = ch === '\\' && escaped && i + 1 < body.length;
    prose += pair ? ch + body[i + 1]! : ch;
    i += pair ? 2 : 1;
  }
  return out + (escaped ? decodeJsonStringBody(prose) : prose);
}

function hasRawControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) < 0x20) return true;
  return false;
}

/** JSON-decode a string body holding no bare quote; a lone backslash stands for itself. */
function decodeJsonStringBody(prose: string): string {
  let s = '';
  for (let i = 0; i < prose.length; i++) {
    const ch = prose[i]!;
    const next = prose[i + 1];
    if (ch !== '\\') {
      s += ch;
    } else if (next !== undefined && '"\\/bfnrt'.includes(next)) {
      s += ch + next;
      i++;
    } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(prose.slice(i + 2, i + 6))) {
      s += prose.slice(i, i + 6);
      i += 5;
    } else {
      s += '\\\\';
    }
  }
  return JSON.parse(`"${s}"`) as string;
}

/**
 * Tolerant plan parser used by L2/L3 fallback `selfPlan`. The supervisor's
 * *regular* plan method primes the LLM to emit `[strategy, plan]` arrays,
 * and that conditioning carries over into fallback mode — even with a
 * fallback-specific user message, Haiku/Sonnet sometimes still emit:
 *   - `[strategy, plan]` — two-element array; take element 1
 *   - `[plan]` — single-element array; take element 0
 *   - `{strategy, plan}` — combined wrapper; unwrap `.plan`
 *   - `{plan: {…}}` — wrapped; unwrap `.plan`
 *   - a narrative with multiple `{…}` — scan all candidates, pick the one
 *     that matches the plan schema (reuses `findAllJsonObjects`).
 * If NONE of the above yields a valid plan, this throws — callers in
 * fallback mode should catch and synthesise a trivial plan from the task
 * rather than crashing the whole run.
 */
export function parsePlanTolerant(text: string): z.infer<typeof planSchema> {
  // Try the raw extract first (fastest path), then scan candidates.
  const seen: unknown[] = [];
  try {
    seen.push(extractJson(text));
  } catch {
    /* extractJson can fail on multi-object text — fall through to scan */
  }
  for (const obj of findAllJsonObjects(text)) {
    try {
      seen.push(JSON.parse(obj));
    } catch {
      /* skip */
    }
  }

  const candidatesFor = (raw: unknown): unknown[] => {
    if (Array.isArray(raw)) {
      // [strategy, plan] or [plan]: tier the array elements too.
      return [raw[1], raw[0], raw].filter((x) => x !== undefined);
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      // Common wrappers Haiku emits when nervous about the shape.
      return [
        obj['plan'],
        obj['payload'],
        raw, // plain shape
      ].filter((x) => x !== undefined);
    }
    return [raw];
  };

  for (const raw of seen) {
    for (const cand of candidatesFor(raw)) {
      const parsed = planSchema.safeParse(cand);
      if (parsed.success) return parsed.data;
    }
  }

  const details = seen[0]
    ? JSON.stringify(seen[0]).slice(0, 200)
    : text.slice(0, 200);
  throw new ValidationError(
    `schema validation failed: no plan-shaped object found in response (saw: ${details}…)`
  );
}

/**
 * Wrapper around `parsePlanTolerant` that never throws: returns a
 * synthesised plan derived from the task description when the LLM
 * response doesn't contain anything plan-shaped. Used by L2/L3 fallback
 * `selfPlan` where crashing the whole run because the fallback LLM went
 * off-format is strictly worse than feeding `selfExecute` a stub plan
 * and letting it do its thing with the tools.
 *
 * Why a separate helper: the strict `parsePlanTolerant` is still useful
 * in call sites (e.g. tests, non-fallback paths) where a malformed
 * response SHOULD surface as an error.
 */
export function parsePlanWithFallback(
  text: string,
  fallback: {
    reasoning: string;
    proposedAction?: string;
    expectedOutput: string;
    subtasks?: readonly { description: string; inputs?: Record<string, unknown>; preferredChild?: string }[];
    aggregation?: { mode: 'concat' | 'llm-synthesize' | 'sequential'; instruction?: string };
  }
): z.infer<typeof planSchema> {
  try {
    return parsePlanTolerant(text);
  } catch {
    // Run the fallback through the same preprocessor so callers can
    // supply either the fan-out shape OR the
    // `{proposedAction, expectedOutput}` — the schema's `z.preprocess`
    // normalises both into a well-formed FanOutPlan.
    return planSchema.parse(fallback);
  }
}

/**
 * Shape of one subtask in a fan-out plan. `description` is the leaf
 * task the child must accomplish; `inputs` is an optional structured
 * payload; `preferredChild` is a soft routing hint the supervisor
 * considers alongside its prefilter/create logic.
 */
export const subtaskSpecSchema = z.object({
  dependsOn: z.array(z.number().int().nonnegative()).nullish().transform(v => v ?? undefined),
  acceptanceTests: parentTestSuiteSchema.nullish().transform(v => v ?? undefined),
  description: z.string(),
  executionMode: executionModeSchema.nullish().transform((value) => value ?? undefined),
  // Null-tolerance, same pattern as `outputs`/`proofObligations` below —
  // which DOCUMENTED the pattern while these two fields, in the same object,
  // stayed plain `.optional()`. MEASURED 2026-08-23, project run `d771d166`:
  // the L3's second-phase plan carried `"preferredChild": null` (the model's
  // way of saying "omit", exactly as the verdict guidance told it to when no
  // catalog name fits) and the direct `planSchema.parse` at L3Atom killed the
  // whole run — $0.51 and 22 tool calls of delivered server work discarded on
  // a nullable-vs-optional mismatch. Null and blank normalise to undefined,
  // which is the documented meaning ("omit entirely"); the failure direction
  // is "no routing hint", never "wrong routing".
  inputs: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  preferredChild: z
    .string()
    .nullable()
    .optional()
    .transform((v) => {
      const trimmed = v?.trim();
      return trimmed !== undefined && trimmed.length > 0 ? v! : undefined;
    }),
  // Structured output intent (Task.outputs). Same null-tolerance pattern as
  // aggregation.instruction: models emit `"outputs": null` on read-only
  // subtasks, and a plain .optional() would crash the whole plan parse.
  // Blank entries are dropped so a sloppy `[""]` degrades to "undeclared"
  // (lexical fallback) instead of poisoning the dispatch gates.
  outputs: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => {
      const cleaned = (v ?? []).map((p) => p.trim()).filter((p) => p.length > 0);
      return cleaned.length > 0 ? cleaned : undefined;
    }),
  // Proof obligations (Task.proofObligations). Same null-tolerance pattern as
  // `outputs`, and the vocabulary is CLOSED: an unrecognised member is
  // DROPPED rather than rejected, so a planner inventing "clicks-work" costs
  // nothing instead of crashing the whole plan parse. Dropping is safe
  // because an absent obligation is exactly today's behaviour — the failure
  // direction is "no gate", never "wrong gate".
  proofObligations: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((v) => {
      const cleaned = (v ?? []).map((o) => o.trim()).filter(isProofObligation);
      return cleaned.length > 0 ? [...new Set(cleaned)] : undefined;
    }),
  // Criterion ids the plan assigns this subtask (Task.criteria). Same
  // null-tolerance; an id the parent does not hold is dropped at delegation,
  // so a malformed entry costs an assignment, never the plan.
  criteria: z
    .array(z.unknown())
    .nullable()
    .optional()
    .transform((v) => {
      const cleaned = (v ?? []).filter((id): id is string => typeof id === 'string').map((id) => id.trim()).filter((id) => id.length > 0);
      return cleaned.length > 0 ? [...new Set(cleaned)] : undefined;
    }),
}).transform((spec) => {
  // A reasoning subtask that declares file outputs or proof obligations
  // contradicts itself: reasoning has no tools, and the "at least one tool
  // action" gate stands down for it, while no gate reads `outputs` for that
  // mode. The guidance forbids it (TASK_EXECUTION_GUIDANCE), and a prompt
  // rule is no gate (code review 2026-10-09 2.6). The declared work decides:
  // the subtask runs with tools, the default, so its gates hold. The failure
  // direction is a tool-bearing child, never an unchecked file claim.
  const contradicted = spec.executionMode === 'reasoning' && (spec.outputs !== undefined || spec.proofObligations !== undefined || spec.acceptanceTests !== undefined);
  return contradicted ? { ...spec, executionMode: undefined } : spec;
});

/**
 * Aggregation spec — how a supervisor combines N sub-results into 1.
 *   - `concat`: mechanical join, no LLM call. Subtasks dispatched in
 *     PARALLEL via Promise.all. Use for orthogonal subtasks.
 *   - `llm-synthesize`: 1 supervisor LLM call merges sub-results using
 *     `instruction` as the merge prompt. Subtasks dispatched in PARALLEL.
 *   - `sequential`: subtasks dispatched ONE AT A TIME, with each step's
 *     summary threaded into the next step's `inputs.previousStepSummary`.
 *     Final result = LAST step's output. Use when phases share artefacts
 *     (build-then-extend-then-test on the same file). No extra LLM call
 *     for the aggregation itself.
 */
export const aggregationSpecSchema = z.object({
  mode: z.enum(['concat', 'llm-synthesize', 'sequential']),
  // Sonnet / Opus frequently emit `"instruction": null` when the chosen
  // aggregation mode is "concat" (no merge instruction needed) — a
  // plain `.optional()` rejects null and crashes the whole plan parse.
  // Same pattern as verdictSchema.branchName (see the intentional-choices
  // section in AGENTS.md): accept null at the parse boundary and
  // normalise to undefined via transform so the rest of the code sees
  // the clean `string | undefined` shape.
  // `.optional()` last: zod 4 makes a key whose schema ends in a transform
  // required in the output type, and an absent key never reaches it anyway.
  instruction: z
    .string()
    .nullable()
    .transform((v) => v ?? undefined)
    .optional(),
});

/**
 * Fan-out plan: always carries a `subtasks` list (minimum length 1).
 * Single-action plans `{reasoning, proposedAction, expectedOutput}`
 * are coerced into this shape via `z.preprocess` — their entire payload
 * becomes a single degenerate subtask, so every call site can assume
 * `plan.subtasks` is present and iterable.
 */
export const planSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const obj = raw as Record<string, unknown>;
    // Already in the new shape? Leave it alone.
    if (Array.isArray(obj['subtasks'])) return obj;
    // Single-action shape with only proposedAction/expectedOutput — coerce into
    // a single-subtask fan-out plan so downstream consumers stay uniform.
    // The supervisor's own task description is not available here, so we
    // reuse the proposedAction as the subtask's description (or
    // expectedOutput as a fallback).
    const proposedAction = obj['proposedAction'];
    const expectedOutput = obj['expectedOutput'];
    if (typeof proposedAction === 'string' || typeof expectedOutput === 'string') {
      const subtaskDesc =
        typeof proposedAction === 'string' && proposedAction.length > 0
          ? proposedAction
          : typeof expectedOutput === 'string'
            ? expectedOutput
            : 'execute the task';
      return {
        ...obj,
        subtasks: [{ description: subtaskDesc }],
        aggregation: obj['aggregation'] ?? { mode: 'concat' },
      };
    }
    return obj;
  },
  z.object({
    reasoning: z.string(),
    replanAfter: z.boolean().nullish().transform(v => v ?? undefined),
    delivery: deliveryKindSchema.nullish().transform((value) => value ?? undefined),
    acceptanceTests: parentTestSuiteSchema.nullish().transform(v => v ?? undefined),
    subtasks: z.array(subtaskSpecSchema).min(1).superRefine((tasks, ctx) => {
      tasks.forEach((task, index) => {
        if (task.dependsOn?.some(dependency => dependency >= index)) ctx.addIssue({ code: 'custom', path: [index, 'dependsOn'], message: 'Dependencies must name earlier subtask indices' });
      });
    }),
    aggregation: aggregationSpecSchema.default({ mode: 'concat' }),
    // `expectedOutput` is informational (it surfaces in the trace +
    // narrow-prompt builder). Marking it optional with a default
    // protects the run from crashes when a truncated response leaves
    // the field unwritten — observed when an Opus PHASED plan with
    // 3 detailed phases blew past the (then-1500) STRATEGY_MAX_TOKENS
    // cap and finished mid-subtask, before emitting `aggregation` or
    // `expectedOutput`. The cap has been raised since, but keeping
    // this defaulted is defence in depth — a single truncated plan
    // shouldn't take the whole run down.
    expectedOutput: z.string().default(''),
    proposedAction: z.string().optional(),
    toolCalls: z
      .array(z.object({ name: z.string(), args: z.record(z.string(), z.unknown()) }))
      .optional(),
    // NOTE: the Plan interface in types.ts also carries a
    // `viaPrefilter?: boolean` flag used by supervisor.validatePlan as
    // a "this plan was Haiku-synthesised, skip the redundant
    // validator pass" fast-path. We deliberately DO NOT list it in
    // this zod schema — z.object() strips unknown keys at parse, so
    // an LLM that emits `"viaPrefilter": true` in its routing JSON
    // can't claim the fast-path by spoofing the marker. The field
    // only survives when it's set on a TypeScript literal (inside
    // L2.plan / L3.plan's skeletal-plan return path), which is the
    // only place it should ever be set.
  })
);

/**
 * The host's `routedFrom` marks a parsed checkpoint plan lost: `planSchema`
 * strips them, as it must for model JSON, but the root checkpoint stores the
 * plan the host routed (group G5, 2026-10-16). Each mark is read back from
 * the RAW saved plan through its strict schema; the plan comes back unchanged
 * when the subtask counts differ, a mark is malformed, or there is none — a
 * part then hears its criteria as binding, the behaviour before the mark.
 */
export function restoreRoutingMarks(plan: Plan, raw: unknown): Plan {
  const rawSubtasks = (raw as { subtasks?: unknown } | null | undefined)?.subtasks;
  if (!Array.isArray(rawSubtasks) || rawSubtasks.length !== plan.subtasks.length) return plan;
  const marks: (RoutedFrom | undefined)[] = [];
  for (const subtask of rawSubtasks as unknown[]) {
    const mark = (subtask as { routedFrom?: unknown } | null | undefined)?.routedFrom;
    if (mark === undefined) {
      marks.push(undefined);
      continue;
    }
    const parsed = routedFromSchema.safeParse(mark);
    if (!parsed.success) return plan;
    marks.push(parsed.data);
  }
  if (marks.every((mark) => mark === undefined)) return plan;
  return {
    ...plan,
    subtasks: plan.subtasks.map((subtask, index) => {
      const routedFrom = marks[index];
      return routedFrom ? { ...subtask, routedFrom } : subtask;
    }),
  };
}

/**
 * ATOMA_REVIEW_REPAIR, read at call time: unset or anything but `1` leaves
 * every prompt and parse as it was. The one reader of the flag.
 */
export function reviewRepairEnabled(): boolean {
  return process.env['ATOMA_REVIEW_REPAIR'] === '1';
}

/** At most this many deltas in one reply, and this many carrying a suite. */
export const PLAN_DELTAS_MAX = 6;
export const PLAN_DELTAS_SUITE_MAX = 2;

const deltaIndex = z.number().int().nonnegative();
// Read suite bytes through the same schema as a whole plan. After applying
// deltas, withinAuthoredBounds enforces the one authored bound with the same
// typed feedback; the planning target must not become a second hard limit.
const deltaCriteria = z.array(z.string().trim().min(1)).max(40);

/**
 * One typed edit of a retained refused plan (`PLAN_DELTA_KINDS`). Indices name
 * subtasks of the plan as the earlier deltas of the same reply left it.
 * `suite.replace` is PLANNER-authored only: its `source` is the whole new
 * suite file, copied byte for byte; nothing here composes or edits one.
 */
// The four kinds that carry no suite, shared by the planner's and the reviewer's unions.
const dependsOnSetDelta = z.object({ kind: z.literal('dependsOn.set' satisfies PlanDeltaKind), target: deltaIndex, dependsOn: z.array(deltaIndex) });
const aggregationSetDelta = z.object({ kind: z.literal('aggregation.set' satisfies PlanDeltaKind), aggregation: aggregationSpecSchema });
const criteriaAssignDelta = z.object({ kind: z.literal('criteria.assign' satisfies PlanDeltaKind), target: deltaIndex, criteria: deltaCriteria });
const obligationAddDelta = z.object({
  kind: z.literal('obligation.add' satisfies PlanDeltaKind),
  target: deltaIndex,
  obligation: z.enum(PROOF_OBLIGATIONS),
});

export const planDeltaSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('suite.replace' satisfies PlanDeltaKind),
    target: z.union([deltaIndex, z.literal('plan')]),
    requirement: parentTestSuiteSchema.shape.requirement.optional(),
    source: parentTestSuiteSchema.shape.source,
  }),
  z.object({
    kind: z.literal('suite.split' satisfies PlanDeltaKind),
    target: deltaIndex,
    into: z.array(z.object({
      description: z.string().trim().min(1),
      acceptanceTests: parentTestSuiteSchema,
      criteria: deltaCriteria.optional(),
      dependsOn: z.array(deltaIndex).optional(),
    })).min(2).max(PLAN_DELTAS_MAX),
  }),
  dependsOnSetDelta,
  aggregationSetDelta,
  criteriaAssignDelta,
  obligationAddDelta,
]);
export type PlanDelta = z.infer<typeof planDeltaSchema>;

/**
 * A delegation reviewer's repair of the plan it approves (stage A of design
 * M4 at the root, M5 at the cell, behind ATOMA_REVIEW_REPAIR): the four kinds
 * that carry no suite. There is no `suite.replace` and no `suite.split`: a
 * split part must run a whole existing suite, so a part implementing a slice
 * fails its sibling's cases, and parts inherit their target's outputs and run
 * concurrently. An oversized subtask stays a refusal the planner answers with
 * its own split. Strict, so an unknown field is a schema error rather than dropped.
 */
export const reviewerPlanDeltaSchema = z.discriminatedUnion('kind', [
  dependsOnSetDelta.strict(),
  aggregationSetDelta.strict(),
  criteriaAssignDelta.strict(),
  obligationAddDelta.strict(),
]);
export type ReviewerPlanDelta = z.infer<typeof reviewerPlanDeltaSchema>;
export const reviewerPlanRepairSchema = z.object({ deltas: z.array(reviewerPlanDeltaSchema).min(1).max(PLAN_DELTAS_MAX) });

/**
 * A repairing review's approval, read ONCE: its classification and whatever
 * it carries as `planRepair`, from the same object (`parseRepairingReview`).
 * The repair is read by its own schema after, so a malformed one is named,
 * never mistaken for an approval without a classification.
 */
export const repairingReviewEnvelopeSchema = delegationReviewEnvelopeSchema.extend({ planRepair: z.unknown().optional() });

// An empty list is the base plan unchanged, re-read and reviewed like any delta
// reply: run 6fe2d326's planners answered a refusal they disputed with
// `"deltas": []` (a4645ab9, 3bca4be9), each refused as no plan, an attempt spent.
const planDeltaListSchema = z.array(planDeltaSchema).max(PLAN_DELTAS_MAX).superRefine((deltas, ctx) => {
  const suites = deltas.filter((delta) => delta.kind === 'suite.replace' || delta.kind === 'suite.split').length;
  if (suites > PLAN_DELTAS_SUITE_MAX) ctx.addIssue({ code: 'custom', message: `At most ${PLAN_DELTAS_SUITE_MAX} deltas may carry a suite; reply with a whole plan instead` });
});

/** The second object of a delta reply: `{"planDeltas": {"base": <digest>, "deltas": [...]}}`. */
export const planDeltasReplySchema = z.object({
  planDeltas: z.object({ base: z.string().trim().min(1), deltas: planDeltaListSchema }),
});

/**
 * A plan reply's second object that answers with deltas rather than a whole
 * plan: it carries `planDeltas` and no non-empty `subtasks` array. Whole-plan
 * fields beside it are ignored. 5 of the 62 production delta replies to
 * 2026-12-07 carried `"subtasks": []` beside placeholder fields
 * (`"expectedOutput": "unused-whole-plan-placeholder"`, runs ff9c2845,
 * 1de566c8, 522a8046); each was read as an empty whole plan and refused, an
 * attempt spent. A non-array `subtasks` was worse: `planSchema`'s preprocess
 * would make a one-subtask plan of the placeholder `expectedOutput`. A reply
 * with subtasks AND deltas is still the whole plan it writes.
 */
function isPlanDeltasReply(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !('planDeltas' in raw)) return false;
  const subtasks = (raw as { subtasks?: unknown }).subtasks;
  return !(Array.isArray(subtasks) && subtasks.length > 0);
}

/**
 * The base plan with `deltas` applied in order, re-read through `planSchema`
 * and the authored suite bound, exactly as a whole-plan reply is: the result
 * is a full Plan before any precheck, host fact or review reads it. Pure. It
 * never alters or synthesises a suite `source`: a replacement copies the
 * delta's bytes, every other suite is the base's own string, and the parts of
 * a split inherit the target's routing, mode, outputs, inputs, obligations
 * and (unless given) criteria. No delta is the base itself, re-read the same
 * way. An index out of range, a part depending on a later subtask, or a plan
 * the schema refuses throws `PlanParseError('schema')`.
 */
export function applyPlanDeltas(base: Plan, deltas: readonly PlanDelta[]): z.infer<typeof planSchema> {
  const refuse = (index: number, message: string): never => {
    throw planParseError('schema', `planDeltas[${index}] ${message}`);
  };
  let subtasks: SubtaskSpec[] = base.subtasks.map((subtask) => ({ ...subtask }));
  let acceptanceTests = base.acceptanceTests;
  let aggregation = base.aggregation;
  const at = (index: number, target: number): SubtaskSpec =>
    subtasks[target] ?? refuse(index, `names subtask ${target}; the plan has ${subtasks.length} (zero-based)`);
  deltas.forEach((delta, index) => {
    switch (delta.kind) {
      case 'suite.replace': {
        const current = delta.target === 'plan' ? acceptanceTests : at(index, delta.target).acceptanceTests;
        const requirement = delta.requirement ?? current?.requirement ?? refuse(index, 'adds a suite without its requirement');
        const suite = { requirement, cwd: current?.cwd ?? '.', source: delta.source };
        if (delta.target === 'plan') acceptanceTests = suite;
        else subtasks[delta.target] = { ...at(index, delta.target), acceptanceTests: suite };
        return;
      }
      case 'suite.split': {
        const target = at(index, delta.target);
        const width = delta.into.length;
        const parts = delta.into.map((part): SubtaskSpec => {
          if (part.dependsOn?.some((dependency) => dependency >= delta.target)) refuse(index, `gives a part a dependency that is not an earlier subtask than ${delta.target}`);
          const dependsOn = [...new Set([...(target.dependsOn ?? []), ...(part.dependsOn ?? [])])].sort((a, b) => a - b);
          const criteria = part.criteria ?? target.criteria;
          return {
            description: part.description,
            acceptanceTests: part.acceptanceTests,
            ...(target.preferredChild !== undefined ? { preferredChild: target.preferredChild } : {}),
            ...(target.executionMode !== undefined ? { executionMode: target.executionMode } : {}),
            ...(target.outputs !== undefined ? { outputs: target.outputs } : {}),
            ...(target.inputs !== undefined ? { inputs: target.inputs } : {}),
            ...(target.proofObligations !== undefined ? { proofObligations: target.proofObligations } : {}),
            ...(criteria !== undefined && criteria.length > 0 ? { criteria } : {}),
            ...(dependsOn.length > 0 ? { dependsOn } : {}),
          };
        });
        // A dependent of the split subtask waits for every part.
        const remap = (dependency: number): number[] => dependency < delta.target ? [dependency]
          : dependency === delta.target ? Array.from({ length: width }, (_, offset) => delta.target + offset)
            : [dependency + width - 1];
        subtasks = [
          ...subtasks.slice(0, delta.target),
          ...parts,
          ...subtasks.slice(delta.target + 1).map((subtask) => subtask.dependsOn
            ? { ...subtask, dependsOn: [...new Set(subtask.dependsOn.flatMap(remap))] }
            : subtask),
        ];
        return;
      }
      case 'dependsOn.set': {
        const { dependsOn: _previous, ...rest } = at(index, delta.target);
        const dependsOn = [...new Set(delta.dependsOn)].sort((a, b) => a - b);
        subtasks[delta.target] = dependsOn.length > 0 ? { ...rest, dependsOn } : rest;
        return;
      }
      case 'aggregation.set':
        aggregation = delta.aggregation;
        return;
      case 'criteria.assign': {
        const { criteria: _previous, ...rest } = at(index, delta.target);
        const criteria = [...new Set(delta.criteria)];
        subtasks[delta.target] = criteria.length > 0 ? { ...rest, criteria } : rest;
        return;
      }
      case 'obligation.add': {
        const target = at(index, delta.target);
        subtasks[delta.target] = { ...target, proofObligations: [...new Set([...(target.proofObligations ?? []), delta.obligation])] };
        return;
      }
    }
  });
  const candidate = { ...base, subtasks, aggregation, ...(acceptanceTests ? { acceptanceTests } : {}) };
  const parsed = planSchema.safeParse(candidate);
  if (!parsed.success) throw planParseError('schema', `plan after planDeltas does not match its schema: ${parsed.error.message}`);
  return withinAuthoredBounds({ plan: parsed.data }).plan;
}

/** A delta reply read against the base its caller retained, or a `schema` refusal. */
function planFromDeltas(raw: unknown, base: PlanBase): z.infer<typeof planSchema> {
  const reply = planDeltasReplySchema.safeParse(raw);
  if (!reply.success) throw planParseError('schema', `planDeltas do not match their schema: ${reply.error.message}`);
  if (reply.data.planDeltas.base !== base.digest) {
    throw planParseError('schema', `planDeltas name base ${reply.data.planDeltas.base.slice(0, 64)}, but the previous plan is ${base.digest}; ` +
      'reply with a whole plan, or with deltas on that base');
  }
  return applyPlanDeltas(base.plan, reply.data.planDeltas.deltas);
}

export const resultPayloadSchema = z.object({
  output: z.unknown(),
  summary: z.string(),
});

export const atomModificationsSchema = z.object({
  systemPromptAppend: z.string().optional(),
  systemPromptReplace: z.string().optional(),
  descriptionReplace: z.string().optional(),
  addTools: z
    .array(
      z.object({
        name: z.string(),
        description: z.string(),
        inputSchema: z.record(z.string(), z.unknown()),
      })
    )
    .optional(),
  removeTools: z.array(z.string()).optional(),
  params: z
    .object({
      temperature: z.number().optional(),
      maxTokens: z.number().optional(),
      topP: z.number().optional(),
    })
    .partial()
    .optional(),
  additionalContext: z.string().optional(),
});

/**
 * True when `mods` contains no actionable change — every field is either
 * absent, nullish, or an empty string/array/object. Kept exported because both
 * the verdict refinement (below) and downstream consumers use the same
 * definition of "empty" to stay in sync.
 */
export function isEffectivelyEmptyMods(
  mods: z.infer<typeof atomModificationsSchema> | undefined
): boolean {
  if (!mods) return true;
  if (typeof mods.systemPromptReplace === 'string' && mods.systemPromptReplace.length > 0) return false;
  if (typeof mods.systemPromptAppend === 'string' && mods.systemPromptAppend.length > 0) return false;
  if (typeof mods.descriptionReplace === 'string' && mods.descriptionReplace.length > 0) return false;
  if (typeof mods.additionalContext === 'string' && mods.additionalContext.length > 0) return false;
  if (Array.isArray(mods.addTools) && mods.addTools.length > 0) return false;
  if (Array.isArray(mods.removeTools) && mods.removeTools.length > 0) return false;
  if (mods.params && Object.keys(mods.params).length > 0) return false;
  return true;
}

/**
 * Fill in the fields LLMs most commonly omit on negative verdicts, before
 * the strict schema runs. Without this a stray Haiku response that returns
 * `{"approved": false, "reasoning": "..."}` (no scope, no modifications)
 * would crash the whole run instead of triggering a normal rejection retry.
 * We default to `scope: "ephemeral"` + empty mods, which is the safest
 * interpretation: "retry as-is, no registry mutation". The repeat-rejection
 * short-circuit built on top of `superviseLoop` still escalates if Haiku
 * keeps misfiring.
 *
 * Kept as a standalone coercion function (rather than wrapping it in
 * `z.preprocess`) because chaining preprocess + discriminatedUnion +
 * superRefine in Zod v3 collapses the inferred output type back to
 * `unknown`, breaking every downstream consumer of
 * `z.infer<typeof verdictSchema>`. Applied at the parseWith boundary
 * via `parseVerdict` below instead.
 */
/**
 * Hard ceiling on a rejection's `modifications.additionalContext` — the
 * remediation feedback threaded into the child's next attempt. SPOQ's
 * measured practice (≤20 actionable lines with file:line refs) applied at
 * the parse boundary: a wall of diagnostic prose crowds the subtask out
 * of the retry's context and coaches the child WORSE, not better (the
 * 2026-07-25 retries degraded the artefact cycle over cycle while the
 * feedback ballooned). The system prompt asks for bounded feedback; this
 * cap is the defence in depth when the model ignores it. Head-truncation
 * with an explicit marker — the concrete diagnosis leads, per the prompt.
 */
export const REMEDIATION_FEEDBACK_MAX_CHARS = 1200;

export function coerceVerdictDefaults(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  // `activeSkillFollowed` is an OPTIONAL adherence signal — a sloppy
  // emission ("true" as a string, "unknown", an object) must never fail a
  // verdict that is otherwise valid. Coerce the two unambiguous string
  // forms, drop anything else. Applies to BOTH approved and rejected
  // verdicts, so this runs before the approved-only default filling.
  const asf = obj['activeSkillFollowed'];
  const needsAsfCoercion =
    asf !== undefined && asf !== null && typeof asf !== 'boolean';
  const needsCriteriaCoercion = obj['criteria'] !== undefined && obj['criteria'] !== null;
  const needsInheritedCoercion = obj['inherited'] !== undefined && obj['inherited'] !== null;
  const needsUnsatisfiableCoercion = obj['unsatisfiableSuites'] !== undefined && obj['unsatisfiableSuites'] !== null;
  const needsReasoningCoercion = obj['reasoning'] === undefined && typeof obj['approved'] === 'boolean' &&
    !('readEvidence' in obj) && !('listEvidence' in obj);
  const out: Record<string, unknown> = needsAsfCoercion || needsCriteriaCoercion || needsInheritedCoercion || needsUnsatisfiableCoercion || needsReasoningCoercion || obj['approved'] === false ? { ...obj } : obj;
  if (needsUnsatisfiableCoercion) {
    const unsatisfiable = coerceUnsatisfiableSuites(obj['unsatisfiableSuites']);
    if (unsatisfiable === undefined) delete out['unsatisfiableSuites'];
    else out['unsatisfiableSuites'] = unsatisfiable;
  }
  if (needsCriteriaCoercion) {
    const criteria = coerceCriteria(obj['criteria']);
    if (criteria === undefined) delete out['criteria'];
    else out['criteria'] = criteria;
  }
  if (needsInheritedCoercion) {
    const inherited = coerceInherited(obj['inherited']);
    if (inherited === undefined) delete out['inherited'];
    else out['inherited'] = inherited;
  }
  // Attica 7415bf16: complete criterion decisions were discarded solely for
  // missing global reasoning or emitting it as `reason`. Copy only supplied
  // text; never invent a decision, criterion, reason, or missing review.
  if (needsReasoningCoercion) {
    if (typeof obj['reason'] === 'string' && obj['reason'].trim()) out['reasoning'] = obj['reason'];
    else if (obj['reason'] === undefined && Array.isArray(obj['criteria'])) {
      const parsed = criterionJudgementsSchema.safeParse(out['criteria']);
      if (parsed.success && parsed.data.length > 0 && parsed.data.length === obj['criteria'].length &&
          new Set(parsed.data.map(item => item.id)).size === parsed.data.length && parsed.data.every(item => item.reason?.trim())) {
        out['reasoning'] = parsed.data.map(item => `${item.id}: ${item.reason}`).join('\n');
      }
    }
  }
  if (needsAsfCoercion) {
    if (asf === 'true') out['activeSkillFollowed'] = true;
    else if (asf === 'false') out['activeSkillFollowed'] = false;
    else delete out['activeSkillFollowed'];
  }
  if (out['approved'] !== false) return out;
  if (typeof out['scope'] !== 'string') out['scope'] = 'ephemeral';
  if (!out['modifications'] || typeof out['modifications'] !== 'object') {
    out['modifications'] = {};
  }
  if (typeof out['reasoning'] !== 'string') {
    out['reasoning'] = 'rejected without reasoning (coerced)';
  }
  // Bounded remediation feedback — see REMEDIATION_FEEDBACK_MAX_CHARS.
  const mods = out['modifications'] as Record<string, unknown>;
  // Run 87471f50: the reviewer explicitly requested a report-only correction
  // inside modifications. Dropping it replayed an already successful check.
  // Only relocate this exact typed signal; prose, coercions and conflicting
  // top-level values never enable the correction path.
  if (obj['scope'] === 'ephemeral' && out['reportCorrection'] === undefined &&
    mods['reportCorrection'] === true) out['reportCorrection'] = true;
  const ac = mods['additionalContext'];
  if (typeof ac === 'string' && ac.length > REMEDIATION_FEEDBACK_MAX_CHARS) {
    out['modifications'] = {
      ...mods,
      additionalContext:
        ac.slice(0, REMEDIATION_FEEDBACK_MAX_CHARS) +
        ' [... remediation feedback truncated: keep it short and actionable ...]',
    };
  }
  return out;
}

/**
 * One judgement per inherited check root acceptance listed: `asked` is the
 * acceptor's word that the task asked for that change. The shape is the
 * contract's (src/contracts/inheritedChecks.ts); it is read as tolerantly as
 * the criteria below.
 */
const inheritedJudgementsSchema = z.array(inheritedJudgementSchema);

function coerceInherited(raw: unknown): Array<{ id: string; asked: boolean; reason?: string }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Array<{ id: string; asked: boolean; reason?: string }> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const asked = e['asked'] === true || e['asked'] === 'true' ? true : e['asked'] === false || e['asked'] === 'false' ? false : undefined;
    if (typeof e['id'] !== 'string' || !e['id'] || e['id'].length > 40 || asked === undefined) continue;
    out.push({ id: e['id'], asked, ...(typeof e['reason'] === 'string' ? { reason: e['reason'].slice(0, 400) } : {}) });
  }
  return out;
}

/**
 * A delegation refusal's unsatisfiable suites, read as tolerantly as the
 * criteria: an entry without a readable index ("2" reads as 2) or "plan" is
 * dropped, and never fails an otherwise valid verdict; one without a reason
 * is kept, its reason 'unstated' (`unsatisfiableSuiteSchema`). Dropping one
 * only lets the cell's refusal bound apply as before 40c20c5d.
 */
function coerceUnsatisfiableSuites(raw: unknown): UnsatisfiableSuite[] | undefined {
  // A lone citation object is one citation: dropping it would silently restore
  // the fail-open bound on the very refusal that named the suite.
  const entries = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : undefined;
  if (!entries) return undefined;
  const out: UnsatisfiableSuite[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const text = typeof e['suite'] === 'string' ? e['suite'].trim().toLowerCase() : undefined;
    const index = text?.match(/^(?:subtask\s*)?(\d+)$/);
    const suite = text === undefined ? e['suite'] : index ? Number(index[1]) : text;
    const parsed = unsatisfiableSuiteSchema.safeParse({ suite, reason: e['reason'] });
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** One judgement per acceptance criterion; entries the coercion could not read are dropped before this. */
const criterionJudgementsSchema = z.array(z.object({
  id: z.string().min(1).max(40),
  met: z.boolean(),
  reason: z.string().max(400).optional(),
}));

/**
 * The per-criterion judgements, read TOLERANTLY: they record what the
 * acceptor said about each criterion and never fail an otherwise valid
 * verdict. An entry without a string id and a boolean (or "true"/"false")
 * `met` is dropped; a reason is bounded.
 */
function coerceCriteria(raw: unknown): Array<{ id: string; met: boolean; reason?: string }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Array<{ id: string; met: boolean; reason?: string }> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const met = e['met'] === true || e['met'] === 'true' ? true : e['met'] === false || e['met'] === 'false' ? false : undefined;
    if (typeof e['id'] !== 'string' || !e['id'] || e['id'].length > 40 || met === undefined) continue;
    out.push({ id: e['id'].trim().replace(/^c?\s*(\d+)$/i, 'c$1'), met, ...(typeof e['reason'] === 'string' ? { reason: e['reason'].slice(0, 400) } : {}) });
  }
  return out;
}

export const verdictSchema = z
  .discriminatedUnion('approved', [
    z.object({
      approved: z.literal(true),
      reasoning: z.string(),
      // Adherence signal for skill-driven runs (usage-conditioned credit).
      // nullish() for the same reason as branchName below; `llmVerdict`
      // normalises null → undefined at the parse boundary.
      activeSkillFollowed: z.boolean().nullish(),
      criteria: criterionJudgementsSchema.nullish(),
      inherited: inheritedJudgementsSchema.nullish(),
    }),
    z.object({
      approved: z.literal(false),
      reportCorrection: z.literal(true).optional(),
      reasoning: z.string(),
      modifications: atomModificationsSchema,
      scope: z.enum(['ephemeral', 'branch', 'patch']),
      // LLMs sometimes emit `"branchName": null` instead of omitting the key;
      // nullish() tolerates that at runtime. Output type stays
      // `string | null | undefined` because zod v3 doesn't narrow through a
      // discriminated union; the consumer (`llmVerdict`) normalises to
      // `string | undefined` before returning.
      branchName: z.string().nullish(),
      activeSkillFollowed: z.boolean().nullish(),
      criteria: criterionJudgementsSchema.nullish(),
      inherited: inheritedJudgementsSchema.nullish(),
      // A delegation review's refusal only (PARENT_TEST_UNSATISFIABLE); `llmVerdict` keeps it there alone.
      unsatisfiableSuites: z.array(unsatisfiableSuiteSchema).nullish(),
      // A root delegation review's refusal only, behind ATOMA_REVIEW_REPAIR; `llmVerdict` keeps it there alone.
      // An unknown kind reads as none: a refusal without one is the plan's, never a reviewer fault.
      refusalKind: z.enum(REVIEW_REFUSAL_KINDS).nullish().catch(undefined),
    }),
  ])
  // A rejected verdict targeting the canonical type (`patch` or `branch`)
  // MUST carry at least one concrete modification — otherwise the LLM is
  // merely diagnosing without prescribing, and we'd mutate the registry for
  // nothing. `ephemeral` is exempt: it's a pure retry of the current
  // instance, which is occasionally legit (e.g. transient flake).
  .superRefine((v, ctx) => {
    if (v.approved) return;
    if (v.scope === 'ephemeral') return;
    if (isEffectivelyEmptyMods(v.modifications)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['modifications'],
        message:
          `scope "${v.scope}" requires at least one non-empty field in "modifications" ` +
          '(systemPromptAppend/Replace, additionalContext, addTools, removeTools, or params). ' +
          'Use scope "ephemeral" when you only have a diagnostic without a concrete fix.',
      });
    }
  });

/**
 * Parse an LLM response expected to contain a verdict JSON, tolerating the
 * most common Haiku omissions (missing `scope`, missing `modifications`)
 * via `coerceVerdictDefaults`. Callers should use THIS helper instead of
 * `parseWith(verdictSchema, ...)` at runtime so negative verdicts are
 * always well-formed downstream.
 */
export function parseVerdict(text: string): z.infer<typeof verdictSchema> {
  const raw = extractJson(text);
  const coerced = coerceVerdictDefaults(raw);
  const parsed = verdictSchema.safeParse(coerced);
  if (!parsed.success) {
    throw new ValidationError(`schema validation failed: ${parsed.error.message}`);
  }
  return parsed.data;
}

/**
 * A seed's `tools` are NAMES: the ones of its parent's tools the child
 * should hold (`scopeTools`). A model that writes full Tool objects instead
 * contributes their names only — a declaration it invented never enters the
 * registry (until 2026-10-10 it did: the union kept any name the parent
 * lacked, with the model's schema). Anything else is dropped.
 */
const lenientToolArraySchema = z.preprocess((raw) => {
  if (!Array.isArray(raw)) return raw;
  return raw.flatMap((t) => {
    if (typeof t === 'string') return [t];
    const name = t && typeof t === 'object' && !Array.isArray(t) ? (t as { name?: unknown }).name : undefined;
    return typeof name === 'string' ? [name] : [];
  });
}, z.array(z.string()).default([]));

const seedSchema = z
  .object({
    description: z.string().optional(),
    systemPrompt: z.string().optional(),
    tools: lenientToolArraySchema,
    params: z
      .object({
        temperature: z.number().optional(),
        maxTokens: z.number().optional(),
        topP: z.number().optional(),
      })
      .default({}),
  });

/**
 * LLMs frequently emit an empty `seed: {}` even when choosing `reuse`.
 * Pre-strip the seed in that case so schema validation succeeds, and only
 * enforce the full seed shape when the strategy actually creates a child.
 */
function stripSeedWhenReuse(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, unknown>;
  if (obj['strategy'] === 'reuse' || obj['strategy'] === 'mutualize') {
    const { seed: _drop, ...rest } = obj;
    void _drop;
    return rest;
  }
  return raw;
}

export const l2StrategySchema = z.preprocess(
  stripSeedWhenReuse,
  z.object({
    strategy: z.enum(['reuse', 'create', 'mutualize']),
    target: z.string().optional(),
    seed: seedSchema.optional(),
    reasoning: z.string(),
  })
);

export type L2Strategy = z.infer<typeof l2StrategySchema>;

export const l3StrategySchema = z.preprocess(
  stripSeedWhenReuse,
  z.object({
    strategy: z.enum(['reuse', 'create']),
    target: z.string().optional(),
    seed: seedSchema.optional(),
    reasoning: z.string(),
  })
);

export type L3Strategy = z.infer<typeof l3StrategySchema>;
