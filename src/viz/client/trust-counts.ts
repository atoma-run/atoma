/** L3 runs at the root, so no parent awards it result trust credits. */
export function trustCountsLabel(atom: { tier: number; successes: number; failures: number }): string | null {
  return atom.tier === 3 ? null : `✓${atom.successes}/✗${atom.failures}`;
}

type Translate = (key: string, vars?: Record<string, unknown>) => string;

/** The same counters in words, for the places that explain the `✓n/✗n` shorthand. */
export function trustCountsWords(counts: { successes: number; failures: number }, t: Translate): string {
  return `${t('trust.successes', { count: counts.successes })} · ${t('trust.failures', { count: counts.failures })}`;
}

/** Spelled-out twin of `trustCountsLabel`, with the same L3 rule. */
export function trustCountsSentence(
  atom: { tier: number; successes: number; failures: number },
  t: Translate
): string | null {
  return atom.tier === 3 ? null : trustCountsWords(atom, t);
}
