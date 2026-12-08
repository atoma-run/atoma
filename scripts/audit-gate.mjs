#!/usr/bin/env node
// The release audit: `npm audit`, minus dated exceptions for packages that
// are development tooling only and have no fixed release their dependents
// accept. Everything else fails exactly as `npm audit` does.
//
// An exception never covers a package the production install receives
// (`npm ci --omit=dev`): the lockfile must mark every installed copy `dev`.
// It expires, so the gate asks again instead of staying open.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const AUDIT_EXCEPTIONS = [
  {
    package: 'tar',
    until: '2027-01-31',
    // The advisories known on 2026-12-02. A later one is not excepted: the gate fails and asks again.
    advisories: [
      'GHSA-mhqm-9wj8-w7r4', 'GHSA-jmj2-9c5q-vw73', 'GHSA-hqgx-p3r3-2cfg', 'GHSA-gvrf-jx37-rjv5', 'GHSA-4pf9-5fpx-xmr6',
      'GHSA-3wwj-8j6r-q339', 'GHSA-wpwg-r92p-fjjh', 'GHSA-rgjp-p5j7-w36x', 'GHSA-qv2w-fc3h-pm27', 'GHSA-p96f-8xj2-g85p',
      'GHSA-mpg7-vg3p-wc3m', 'GHSA-ffhw-4r4q-5cwv', 'GHSA-7c32-79xj-j3jp', 'GHSA-ph3c-p786-j4rp',
      // Published 2026-12-03, added on the owner's word the same day: two memory
      // exhaustions while extracting an archive, fixed in tar 8 only like the rest.
      'GHSA-xm6h-2993-3ch9', 'GHSA-9hmx-4f52-v64x',
      // Reported by the audit on 2026-12-05 and added on the owner's word that day: a
      // third memory exhaustion at extraction, past maxDecompressionRatio, fixed in tar 8 only.
      'GHSA-9239-v992-p74f',
      // Reported by the audit on 2026-12-08 and added on the owner's word that day: two more
      // quadratic memory exhaustions in async extraction through deep symlink linkpaths, fixed in tar 8 only.
      'GHSA-5qxq-cgm8-6j7r', 'GHSA-343g-5v7x-x325',
    ],
    reason: 'Every tar 7 release is flagged and all but one fix exist only in tar 8, whose extract returns a promise, not a stream. '
      + 'node-gyp and app-builder-lib still require ^7.5.7 and node-gyp pipes the header download into it, so an override to 8 breaks native rebuilds. '
      + 'tar is reached only through electron-builder, a devDependency: it unpacks Electron and Node header archives at build time and is absent from the production install.',
  },
];

/**
 * Lockfile entries of every installed copy of `name`: by path, by declared
 * name (an alias installs `npm:tar@7` somewhere else), and at every node the
 * audit itself reports. A node absent from the lockfile yields no entry.
 */
function installedCopies(lock, name, nodes = []) {
  const packages = lock.packages ?? {};
  const paths = new Set(nodes);
  for (const [path, entry] of Object.entries(packages)) {
    if (path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`) || entry?.name === name) paths.add(path);
  }
  return [...paths].map(path => [path, packages[path]]);
}

/** Development-only: the copy itself, and the target of a link, carry `dev`. */
function developmentOnly(lock, entry) {
  if (entry?.dev !== true) return false;
  if (entry.link !== true) return true;
  return typeof entry.resolved === 'string' && lock.packages?.[entry.resolved]?.dev === true;
}

const advisoryId = item => /GHSA(?:-[a-z0-9]{4}){3}/.exec(String(item?.url ?? ''))?.[0] ?? null;

/**
 * Split an `npm audit --json` report into the findings an exception covers and
 * the ones it does not. A finding is covered when every advisory behind it
 * belongs to an excepted package: its own advisories if it IS that package,
 * and only the advisories the exception lists; otherwise only what it
 * inherits from covered findings.
 */
export function judgeAudit(report, lock, today, exceptions = AUDIT_EXCEPTIONS) {
  const findings = report.vulnerabilities ?? {};
  const problems = [];
  const active = new Map();
  for (const exception of exceptions) {
    if (!findings[exception.package]) continue;
    if (today > exception.until) { problems.push(`exception for ${exception.package} expired on ${exception.until}`); continue; }
    const copies = installedCopies(lock, exception.package, findings[exception.package].nodes);
    const production = copies.filter(([, entry]) => !developmentOnly(lock, entry)).map(([path]) => path);
    if (copies.length === 0) { problems.push(`exception for ${exception.package}: no installed copy in the lockfile`); continue; }
    if (production.length > 0) { problems.push(`exception for ${exception.package} refused: installed outside development at ${production.join(', ')}`); continue; }
    active.set(exception.package, exception);
  }
  // Greatest fixed point: start from "covered" and strike out, until stable,
  // every finding with an advisory of its own or an uncovered source. A walk
  // that memoised under a cycle assumption would keep a dependent covered
  // after its cycle partner was struck.
  const struck = new Set();
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, finding] of Object.entries(findings)) {
      if (struck.has(name)) continue;
      const via = finding.via ?? [];
      const holds = via.length > 0 && via.every(item => typeof item === 'string'
        ? item in findings && !struck.has(item)
        : active.get(name)?.advisories.includes(advisoryId(item)) === true);
      if (!holds) { struck.add(name); changed = true; }
    }
  }
  // What survives must also trace back to an excepted package: a cycle with
  // no advisory in it explains nothing and is not covered.
  const rooted = new Set([...active.keys()].filter(name => name in findings && !struck.has(name)));
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, finding] of Object.entries(findings)) {
      if (struck.has(name) || rooted.has(name)) continue;
      if ((finding.via ?? []).some(item => typeof item === 'string' && rooted.has(item))) { rooted.add(name); changed = true; }
    }
  }
  for (const name of Object.keys(findings)) if (!rooted.has(name)) struck.add(name);
  const uncovered = [...struck].sort();
  return { ok: uncovered.length === 0 && problems.length === 0, uncovered, problems, used: [...active.values()].filter(e => !struck.has(e.package)) };
}

function main() {
  let stdout;
  try {
    stdout = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
  } catch (error) {
    // npm exits 1 when it has findings and still prints the report.
    stdout = typeof error.stdout === 'string' ? error.stdout : '';
  }
  let report;
  try { report = JSON.parse(stdout); } catch { report = null; }
  if (!report || report.error || typeof report.vulnerabilities !== 'object') {
    console.error('audit gate: npm audit returned no report; the audit did not run.');
    console.error(stdout.slice(0, 2000));
    process.exit(1);
  }
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const verdict = judgeAudit(report, lock, new Date().toISOString().slice(0, 10));
  for (const exception of verdict.used) {
    console.log(`audit gate: development-only exception for ${exception.package} until ${exception.until}: ${exception.reason}`);
  }
  if (verdict.ok) {
    console.log(`audit gate: no finding outside ${verdict.used.length} dated exception(s).`);
    return;
  }
  for (const problem of verdict.problems) console.error(`audit gate: ${problem}`);
  if (verdict.uncovered.length > 0) console.error(`audit gate: findings no exception covers: ${verdict.uncovered.join(', ')}`);
  try { execFileSync('npm', ['audit'], { stdio: 'inherit', shell: process.platform === 'win32' }); } catch { /* the report is the point */ }
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
