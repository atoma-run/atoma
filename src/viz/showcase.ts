import path from 'node:path';
import type { ProjectRun } from '../contracts/projects.js';
import { RUN_ENGLISH_UNDETERMINED, isSettled, isTranslated, type RunEnglish } from '../contracts/runEnglish.js';
import type { RunEnglishWriter } from '../projects/runEnglish.js';
import { projectRunHostRedactions, redactHostPaths } from '../projects/hostPaths.js';
import { resolveProjectRunTraceFile, type ProjectStore } from '../projects/store.js';
import { readBoundedRunFile } from './runIndex.js';

/**
 * THE PUBLIC SHOWCASE: the delivered runs a platform admin requested in an
 * organisation they founded and still own, readable by anyone.
 * ============================================================================
 *
 * Exposure is the whole risk here, so the contract is narrow and written once:
 *
 * - OFF UNLESS THE HOST SAYS SO (`ATOMA_PUBLIC_SHOWCASE=1`). Publishing a
 *   person's work is an operator decision, never a side effect of a deploy.
 * - THE SET is `ProjectStore.listShowcaseRuns`: delivered, not a rerun,
 *   requested by THE PLATFORM ADMIN WHO FOUNDED THE RUN'S ORGANISATION (its
 *   first member) AND STILL OWNS IT (`org:owner`), both read per query, in a
 *   project not set `showcase: hidden` (at creation or later). A client
 *   organisation the admin was invited into, even as an owner, is never on it
 *   (owner decision 2026-10-09). Nothing here widens it.
 * - THE PROJECTION is an allow-list. A visitor sees a title, the request, the
 *   outcome's numbers, deliverable file NAMES and sizes, and the answer of a
 *   text delivery. Never an organisation, project or principal identity, a
 *   host path, a repository, a publication receipt, a trace, or file bytes.
 * - ALL OF IT IS DATA. The goal and the answer are tenant-authored and
 *   model-authored text; `showcasePage.ts` escapes every value and this module
 *   bounds every length.
 */

export const SHOWCASE_ENV = 'ATOMA_PUBLIC_SHOWCASE';
export const showcaseEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env[SHOWCASE_ENV] === '1';

/**
 * Does THIS request get the showcase as its home page? Only a bare `/` from a
 * visitor with no session, while it is published. A query string always means
 * the app shell: `?authNotice=`, `?invite=` and the rehearsal flags are read
 * by it, and an arrival bounced back from a failed login must still see why.
 */
export function servesShowcaseHome(input: {
  readonly enabled: boolean;
  readonly pathname: string;
  readonly search: string;
  readonly hasSession: boolean;
}): boolean {
  return input.enabled && input.pathname === '/' && input.search === '' && !input.hasSession;
}

export const SHOWCASE_TITLE_MAX = 80;
export const SHOWCASE_ANSWER_MAX = 8_000;
export const SHOWCASE_FILES_MAX = 12;

/**
 * A build output directory: `dist`, or `dist-<name>` (`dist-web`), at any
 * depth. Its files are generated from the sources listed beside them, and
 * hashed bundle names (`dist/assets/main-d5fJuHAu.js`) took the card's few
 * slots from the work itself (owner, 2026-12-08).
 */
export function isBuildOutput(filePath: string): boolean {
  return filePath.split('/').slice(0, -1).some((segment) => /^dist(?:-|$)/i.test(segment));
}
/**
 * How long a built showcase is reused: the page is public, the store is not a
 * CDN. It also bounds how long a revoked flag, a lost ownership or a newly
 * hidden project stays on the pages, counted in elapsed time
 * (`createShowcaseSource`), never on a wall clock that can step back.
 */
export const SHOWCASE_TTL_MS = 60_000;

/** What a visitor filters by; derived from the deliverable, never from prose. */
export type ShowcaseKind = 'answers' | 'reports' | 'media' | 'books' | 'textiles' | 'models' | 'typefaces' | 'software';

export const SHOWCASE_KINDS: readonly ShowcaseKind[] = [
  'answers', 'reports', 'media', 'books', 'textiles', 'models', 'typefaces', 'software',
];

export interface ShowcaseFile {
  readonly path: string;
  readonly size: number;
}

export interface ShowcaseEpisode {
  /** The run's id: unguessable, and listed only because the run is public. */
  readonly id: string;
  readonly title: string;
  /** The request in full (bounded by the goal schema at 4 000 characters). */
  readonly request: string;
  readonly endedAt: string | null;
  readonly durationS: number | null;
  readonly costUsd: number | null;
  /** Times the final review sent the work back before it was accepted. */
  readonly sentBack: number;
  readonly files: readonly ShowcaseFile[];
  readonly textDelivery: boolean;
  /** ISO 639 code of the language the request was written in, when `title` and `request` are its English rendition. */
  readonly translatedFrom?: string;
}

export interface ShowcaseEntry {
  /** The earliest public run of the project: stable as later ones arrive. */
  readonly id: string;
  readonly kind: ShowcaseKind;
  readonly episodes: readonly ShowcaseEpisode[];
  readonly endedAt: string | null;
  readonly totalDurationS: number | null;
  readonly totalCostUsd: number | null;
}

const MEDIA_EXTENSIONS = new Set([
  '.wav', '.mp3', '.ogg', '.flac', '.mp4', '.webm', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp',
]);
const SOFTWARE_MARKERS = new Set(['index.html', 'server.js', 'package.json', 'app.py', 'main.py']);
const BOOK_EXTENSIONS = new Set(['.epub']);
const TEXTILE_EXTENSIONS = new Set(['.wif']);
const MODEL_EXTENSIONS = new Set(['.stl', '.3mf', '.step', '.stp']);
const BITMAP_FONT_EXTENSIONS = new Set(['.bdf']);
/** Compiled outline fonts are also what reports, posters and apps bundle, like WOFF. */
const OUTLINE_FONT_EXTENSIONS = new Set(['.otf', '.ttf']);
/** Font sources: beside them a compiled outline font is the run's product, not an asset. */
const FONT_SOURCE_EXTENSIONS = new Set(['.glyphs', '.designspace', '.sfd', '.fea']);
const FONT_SOURCE_DIRECTORIES = ['.ufo', '.glyphspackage'];

function deliversTypeface(names: readonly string[]): boolean {
  const extension = (name: string) => path.posix.extname(name);
  if (names.some((name) => BITMAP_FONT_EXTENSIONS.has(extension(name)))) return true;
  const sources = names.some((name) => FONT_SOURCE_EXTENSIONS.has(extension(name)) ||
    name.split('/').slice(0, -1).some((segment) => FONT_SOURCE_DIRECTORIES.some((suffix) => segment.endsWith(suffix))));
  return sources && names.some((name) => OUTLINE_FONT_EXTENSIONS.has(extension(name)));
}

/** A deliverable's kind from its file names alone: deterministic, display-only. */
export function classifyShowcase(run: Pick<ProjectRun, 'artifactManifest'>): ShowcaseKind {
  const manifest = run.artifactManifest;
  if (!manifest || manifest.delivery === 'text' || manifest.files.length === 0) return 'answers';
  const names = manifest.files.map((file) => file.path.toLowerCase());
  if (names.some((name) => SOFTWARE_MARKERS.has(path.posix.basename(name)))) return 'software';
  // Specialized formats win over their fonts and previews, while software keeps its bundled assets.
  if (names.some((name) => BOOK_EXTENSIONS.has(path.posix.extname(name)))) return 'books';
  if (names.some((name) => TEXTILE_EXTENSIONS.has(path.posix.extname(name)))) return 'textiles';
  if (names.some((name) => MODEL_EXTENSIONS.has(path.posix.extname(name)))) return 'models';
  if (deliversTypeface(names)) return 'typefaces';
  if (names.some((name) => MEDIA_EXTENSIONS.has(path.posix.extname(name)))) return 'media';
  return 'reports';
}

/** The goal cut to one short line, for a run that was never named. */
export function titleFromGoal(goal: string): string {
  const line = goal.replace(/\s+/g, ' ').trim();
  if (line.length <= SHOWCASE_TITLE_MAX) return line;
  const room = line.slice(0, SHOWCASE_TITLE_MAX - 1);
  const cut = room.lastIndexOf(' ');
  return `${(cut > SHOWCASE_TITLE_MAX / 2 ? room.slice(0, cut) : room).trimEnd()}…`;
}

function episodeOf(run: ProjectRun, english?: RunEnglish): ShowcaseEpisode {
  const elapsedMs = run.startedAt && run.endedAt ? Date.parse(run.endedAt) - Date.parse(run.startedAt) : NaN;
  // A text delivery hands over an answer. Its manifest is still the whole
  // workspace inventory, which on an imported repository is the client's own
  // tree: none of those names is something this run delivered.
  const textDelivery = run.artifactManifest?.delivery === 'text';
  const files = (textDelivery ? [] : run.artifactManifest?.files ?? [])
    .filter((file) => !path.posix.basename(file.path).startsWith('.') && !isBuildOutput(file.path))
    .slice(0, SHOWCASE_FILES_MAX)
    .map((file) => ({ path: file.path, size: file.size }));
  const translated = english && isTranslated(english) ? english : null;
  return {
    id: run.projectRunId,
    title: translated?.title ?? run.title ?? titleFromGoal(run.goal),
    request: translated?.request ?? run.goal,
    ...(translated ? { translatedFrom: translated.language } : {}),
    endedAt: run.endedAt,
    durationS: Number.isFinite(elapsedMs) && elapsedMs >= 0 ? Math.round(elapsedMs / 1000) : null,
    costUsd: run.stats?.costUsd ?? null,
    sentBack: run.stats?.rootRemediations ?? 0,
    files,
    textDelivery,
  };
}

const sum = (values: readonly (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : known.reduce((total, value) => total + value, 0);
};

/**
 * Group public runs by project (an identity that never leaves this function), newest entry first.
 * `english` carries the renditions to print. A run `held` back is left out of
 * its entry, which keeps the id of the project's earliest public run all the
 * same: a story's address does not move while an early run waits.
 */
export function buildShowcase(
  runs: readonly ProjectRun[],
  english: ReadonlyMap<string, RunEnglish> = new Map(),
  held: ReadonlySet<string> = new Set()
): ShowcaseEntry[] {
  const byProject = new Map<string, ProjectRun[]>();
  for (const run of [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const group = byProject.get(run.projectId);
    if (group) group.push(run);
    else byProject.set(run.projectId, [run]);
  }
  const entries: ShowcaseEntry[] = [];
  for (const all of byProject.values()) {
    const group = all.filter((run) => !held.has(run.projectRunId));
    if (group.length === 0) continue;
    const episodes = group.map((run) => episodeOf(run, english.get(run.projectRunId)));
    const latest = group[group.length - 1]!;
    entries.push({
      id: all[0]!.projectRunId,
      kind: classifyShowcase(latest),
      episodes,
      endedAt: latest.endedAt,
      totalDurationS: sum(episodes.map((episode) => episode.durationS)),
      totalCostUsd: sum(episodes.map((episode) => episode.costUsd)),
    });
  }
  return entries.sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
}

/**
 * The text of a text delivery's output. The contract asks for one Markdown
 * string, and some executors still wrap it: run 0792f9fd (2026-11-15) returned
 * `{ files: [], probes: [], answer }` and the page showed that JSON, escapes
 * included. A string `answer` member is the answer; any other shape is shown
 * as it is rather than guessed at.
 */
export function answerTextOf(output: unknown): string {
  if (typeof output === 'string') return output;
  if (output !== null && typeof output === 'object' && !Array.isArray(output)) {
    const answer = (output as Record<string, unknown>)['answer'];
    if (typeof answer === 'string' && answer.trim() !== '') return answer;
  }
  return JSON.stringify(output, null, 2);
}

/** The answer a text delivery kept in its trace, bounded; null when there is none to show. */
export function readShowcaseAnswer(run: ProjectRun): string | null {
  if (run.artifactManifest?.delivery !== 'text') return null;
  const file = resolveProjectRunTraceFile({
    projectRunId: run.projectRunId,
    runsPath: run.hostPaths.runsPath,
    traceId: run.traceId,
  });
  if (!file) return null;
  const read = readBoundedRunFile(file);
  if (!read.ok) return null;
  try {
    const trace = JSON.parse(read.bytes.toString('utf8')) as { result?: { output?: unknown } };
    const output = trace.result?.output;
    if (output === undefined || output === null) return null;
    // Model-authored, on an anonymous page that promises never a host path.
    const text = redactHostPaths(answerTextOf(output), projectRunHostRedactions(run));
    return text.length > SHOWCASE_ANSWER_MAX ? `${text.slice(0, SHOWCASE_ANSWER_MAX)}…` : text;
  } catch {
    return null;
  }
}

/**
 * Read the showcase once per TTL, visitor or not. The writer runs from a
 * build, and a build from a read: left to visitors, a project listed on a
 * quiet day was not translated until someone opened the page, by which time
 * its hold could be over and the first reader saw it as written (production,
 * 2026-12-06: nine runs waited four and a half minutes for a page read). The
 * timer never keeps a process alive.
 */
export function keepShowcaseWritten(source: Pick<ShowcaseSource, 'entries'>, everyMs: number = SHOWCASE_TTL_MS): NodeJS.Timeout {
  const timer = setInterval(() => {
    try {
      source.entries();
    } catch (error) {
      process.stderr.write(`[atoma showcase] periodic read failed: ${String(error)}\n`);
    }
  }, everyMs);
  timer.unref();
  return timer;
}

export interface ShowcaseSource {
  entries(): ShowcaseEntry[];
  entry(id: string): ShowcaseEntry | null;
  /** The answer of one episode of one entry, or null. */
  answer(entryId: string, episodeId: string): string | null;
}

/**
 * How long a run with no English rendition yet is kept off the pages while the
 * host can write one, counted from the later of its end and its project's last
 * change (listing a project is one). Writing takes seconds; past this bound
 * (an outage, a refused credential) the run is shown as it was written rather
 * than never. A run that ended and was listed long ago is therefore never
 * hidden for want of a record: the day this rule arrived, the page stayed full
 * while the records of everything already on it were written.
 */
export const SHOWCASE_ENGLISH_HOLD_MS = 10 * 60_000;
/**
 * After a writing call that recorded nothing (an outage, a timeout, a store
 * that refused the write): the whole queue rests this long, and the same run
 * twice as long after each of its own failures, up to `SHOWCASE_ENGLISH_RETRY_MAX_MS`.
 */
export const SHOWCASE_ENGLISH_RETRY_MS = 5 * 60_000;
export const SHOWCASE_ENGLISH_RETRY_MAX_MS = 6 * 60 * 60_000;

/**
 * What lets the showcase read in English (owner decision 2026-12-06): where
 * renditions are kept, and the host's writer. With no writer (a host whose
 * tier 1 is a machine login) nothing is written or held back; renditions
 * already on record are still printed.
 */
export interface ShowcaseEnglish {
  readonly store: Pick<ProjectStore, 'runEnglishOf' | 'recordRunEnglish' | 'getProject'>;
  readonly writer: RunEnglishWriter | null;
  /** The wall clock stored instants are compared with; `Date.now` by default. */
  readonly wallNow?: () => number;
}

/**
 * A showcase over the store, rebuilt at most once per TTL. An episode's answer
 * is read from its trace once per build and kept with the list, so an
 * anonymous GET never re-reads and re-parses a trace within the TTL. The
 * default clock is monotonic: on `Date.now`, a host clock stepped back would
 * keep a build, and every run it still shows, for as long as the step. A clock
 * that does go back (an injected one) expires the build rather than stretching
 * it.
 *
 * ENGLISH. A run is printed from its English rendition
 * (`src/contracts/runEnglish.ts`): the request's own text when it is English,
 * its translation otherwise. With a writer, a run that has none (or an
 * unsettled one: an older writer's, or a paid reply that wrote nothing) is
 * queued, ONE call at a time and never twice at once, and a RECENT run with
 * nothing usable (`SHOWCASE_ENGLISH_HOLD_MS`) is held back meanwhile, so a new
 * delivery or a newly listed project does not appear in another language
 * first. A failure rests the whole queue: an outage costs one call per rest,
 * not one per run. Nothing is decided here about a text's language: the
 * record says it.
 *
 * What it does not promise: file names are printed as delivered; a request
 * written in English is English whatever its answer's language; and past the
 * hold, a run the writer could not settle shows as it was written.
 */
export function createShowcaseSource(
  store: Pick<ProjectStore, 'listShowcaseRuns'>,
  now: () => number = () => performance.now(),
  english: ShowcaseEnglish | null = null
): ShowcaseSource {
  let built: {
    at: number;
    runs: Map<string, ProjectRun>;
    entries: ShowcaseEntry[];
    answers: Map<string, string | null>;
    english: Map<string, RunEnglish>;
  } | null = null;
  const writer = english?.writer ?? null;
  /** Unpaid failures of a run in this process, and when it may be tried again. */
  const failures = new Map<string, { count: number; retryAt: number }>();
  const queued = new Map<string, { run: ProjectRun; attempts: number }>();
  const inFlight = new Set<string>();
  let restUntil = Number.NEGATIVE_INFINITY;
  const failed = (id: string): void => {
    const count = (failures.get(id)?.count ?? 0) + 1;
    const at = now();
    failures.set(id, { count, retryAt: at + Math.min(SHOWCASE_ENGLISH_RETRY_MS * 2 ** (count - 1), SHOWCASE_ENGLISH_RETRY_MAX_MS) });
    restUntil = at + SHOWCASE_ENGLISH_RETRY_MS;
  };
  const pump = (): void => {
    if (!writer || !english || inFlight.size > 0 || queued.size === 0) return;
    const at = now();
    if (at < restUntil && at >= restUntil - SHOWCASE_ENGLISH_RETRY_MS) return;
    const [id, { run, attempts }] = queued.entries().next().value!;
    queued.delete(id);
    inFlight.add(id);
    void (async () => {
      try {
        // Off the caller's stack: the trace read below never delays a page.
        await Promise.resolve();
        // More than one process reads this store (the server and each executor
        // generation; only the server is given a writer, `server.ts`): another
        // writer may have settled this run since the build. Read again before
        // paying, and after a write the store did not take, so its record is
        // neither paid for twice nor taken for a failure of this one.
        const settledElsewhere = (): boolean => {
          const known = english.store.runEnglishOf([id]).get(id);
          return known === null || (known !== undefined && isSettled(known));
        };
        if (settledElsewhere()) {
          built = null;
          return;
        }
        const written = await writer({ goal: run.goal, title: run.title ?? null, answer: readShowcaseAnswer(run) });
        if (!written) return failed(id);
        const record = written.english.language === RUN_ENGLISH_UNDETERMINED
          ? { ...written.english, attempts: attempts + 1 } : written.english;
        if (!english.store.recordRunEnglish({ orgId: run.orgId, projectRunId: id, english: record, receipt: written.receipt })
          && !settledElsewhere()) {
          // The store kept a record this release cannot replace: asking again would pay again.
          process.stderr.write(`[atoma showcase] English rendition of ${id} was not recorded\n`);
          return failed(id);
        }
        failures.delete(id);
        // The next read rebuilds, so the run appears as soon as it can.
        built = null;
      } catch (error) {
        failed(id);
        process.stderr.write(`[atoma showcase] English rendition failed for ${id}: ${String(error)}\n`);
      } finally {
        inFlight.delete(id);
        pump();
      }
    })();
  };
  const current = () => {
    if (built) {
      const age = now() - built.at;
      if (age >= 0 && age < SHOWCASE_TTL_MS) return built;
    }
    const runs = store.listShowcaseRuns();
    const at = now();
    const records = new Map<string, RunEnglish>();
    const held = new Set<string>();
    if (english) {
      const stored = english.store.runEnglishOf(runs.map((run) => run.projectRunId));
      const listed = new Set(runs.map((run) => run.projectRunId));
      for (const id of [...failures.keys()]) if (!listed.has(id)) failures.delete(id);
      queued.clear();
      const wall = (english.wallNow ?? Date.now)();
      const projectChanged = new Map<string, number>();
      // Oldest first: an entry opens on its earliest run.
      for (const run of runs) {
        const id = run.projectRunId;
        const record = stored.get(id);
        if (record) records.set(id, record);
        // `null` is a record a later release wrote: present, never paid for again.
        if (!writer || record === null || (record && isSettled(record))) continue;
        if (!record || record.language === RUN_ENGLISH_UNDETERMINED) {
          let changed = projectChanged.get(run.projectId);
          if (changed === undefined) {
            changed = Date.parse(english.store.getProject(run.orgId, run.projectId)?.updatedAt ?? '');
            projectChanged.set(run.projectId, changed);
          }
          const instants = [Date.parse(run.endedAt ?? ''), changed].filter((instant) => Number.isFinite(instant));
          // A stored instant ahead of the clock (a stepped clock) holds, like a recent one.
          if (instants.length > 0 && wall - Math.max(...instants) < SHOWCASE_ENGLISH_HOLD_MS) held.add(id);
        }
        if (inFlight.has(id)) continue;
        const failure = failures.get(id);
        if (failure && at < failure.retryAt && at >= failure.retryAt - SHOWCASE_ENGLISH_RETRY_MAX_MS) continue;
        queued.set(id, { run, attempts: record?.language === RUN_ENGLISH_UNDETERMINED ? record.attempts ?? 1 : 0 });
      }
      pump();
    }
    built = {
      at,
      runs: new Map(runs.map((run) => [run.projectRunId, run])),
      entries: buildShowcase(runs, records, held),
      answers: new Map(),
      english: records,
    };
    return built;
  };
  return {
    entries: () => current().entries,
    entry: (id) => current().entries.find((entry) => entry.id === id) ?? null,
    answer(entryId, episodeId) {
      const state = current();
      const entry = state.entries.find((candidate) => candidate.id === entryId);
      if (!entry?.episodes.some((episode) => episode.id === episodeId)) return null;
      const cached = state.answers.get(episodeId);
      if (cached !== undefined) return cached;
      const run = state.runs.get(episodeId);
      const record = state.english.get(episodeId);
      // The run's own answer decides whether there is one to show: a
      // translation never outlives the trace it was made from, and is
      // redacted again like any model text printed here.
      const original = run ? readShowcaseAnswer(run) : null;
      const translated = run && original !== null && record && isTranslated(record) && record.answer !== undefined
        ? redactHostPaths(record.answer, projectRunHostRedactions(run)) : undefined;
      const answer = translated === undefined ? original
        : translated.length > SHOWCASE_ANSWER_MAX ? `${translated.slice(0, SHOWCASE_ANSWER_MAX)}…` : translated;
      state.answers.set(episodeId, answer);
      return answer;
    },
  };
}
