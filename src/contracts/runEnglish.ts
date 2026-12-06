import { z } from 'zod';
import { RUN_TITLE_MAX } from './projects.js';

/**
 * A RUN'S ENGLISH RENDITION, for the public showcase alone.
 *
 * The showcase prints a run's title, its request and a text answer, each in
 * the language it was written in. The owner wants that page in English
 * (2026-12-06), so a run whose request is not English carries this record:
 * the same three texts in English, written once by the platform's naming
 * model (`src/projects/runEnglish.ts`) and kept beside the run. The goal, the
 * title and the trace stay what they were; this is display copy.
 */

/** Raised when the writing prompt changes: a record of an older version is written again. */
export const RUN_ENGLISH_VERSION = 1;
/**
 * A goal is at most 4 000 characters and the showcase shows at most 8 000 of
 * an answer (`SHOWCASE_ANSWER_MAX`). English runs several times longer than a
 * text in a script without spaces: ordinary Chinese requests come out at four
 * times their length, so the bounds leave six.
 */
export const RUN_ENGLISH_REQUEST_MAX = 24_000;
export const RUN_ENGLISH_ANSWER_MAX = 48_000;
/** The request's language could not be read from a paid reply: the run keeps its own text. */
export const RUN_ENGLISH_UNDETERMINED = 'und';
/** How many paid replies may leave a run undetermined before it is left as written for this version. */
export const RUN_ENGLISH_MAX_ATTEMPTS = 3;

export const runEnglishSchema = z
  .object({
    version: z.number().int().positive(),
    /** ISO 639 code of the request's own language; `en` carries no text. */
    language: z.string().regex(/^[a-z]{2,3}$/),
    title: z.string().min(1).max(RUN_TITLE_MAX).optional(),
    request: z.string().min(1).max(RUN_ENGLISH_REQUEST_MAX).optional(),
    /** Present only for a text delivery whose answer was handed to the writer. */
    answer: z.string().min(1).max(RUN_ENGLISH_ANSWER_MAX).optional(),
    /** On an undetermined record: the paid replies spent on it so far. */
    attempts: z.number().int().positive().optional(),
  })
  .strict();
export type RunEnglish = z.infer<typeof runEnglishSchema>;

/** True when the record replaces the run's own title and request on the page. */
export function isTranslated(english: RunEnglish): english is RunEnglish & { title: string; request: string } {
  return english.language !== 'en' && english.language !== RUN_ENGLISH_UNDETERMINED
    && english.title !== undefined && english.request !== undefined;
}

/** True when nothing more is to be written for this run by the current writer. */
export function isSettled(english: RunEnglish): boolean {
  if (english.version < RUN_ENGLISH_VERSION) return false;
  return english.language !== RUN_ENGLISH_UNDETERMINED || (english.attempts ?? 1) >= RUN_ENGLISH_MAX_ATTEMPTS;
}
