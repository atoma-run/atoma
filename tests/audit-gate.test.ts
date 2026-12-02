import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AUDIT_EXCEPTIONS, judgeAudit } from '../scripts/audit-gate.mjs';

/**
 * 2026-12-02: fourteen advisories landed on every tar 7 release in one day.
 * The fixes exist only in tar 8, which node-gyp and app-builder-lib cannot
 * use, so `npm audit` blocked every deployment over a build-time tool. The
 * shape below is that day's report, reduced.
 */
const advisory = (name: string, id = 'GHSA-aaaa-bbbb-cccc') => ({ source: 1, name, dependency: name, title: 't', url: `https://github.com/advisories/${id}`, severity: 'high', range: '<8.0.0' });
const report = (extra: Record<string, unknown> = {}) => ({ vulnerabilities: {
  tar: { name: 'tar', via: [advisory('tar'), advisory('tar')] },
  'node-gyp': { name: 'node-gyp', via: ['tar'] },
  '@electron/rebuild': { name: '@electron/rebuild', via: ['node-gyp'] },
  'app-builder-lib': { name: 'app-builder-lib', via: ['@electron/rebuild', 'dmg-builder', 'tar'] },
  'dmg-builder': { name: 'dmg-builder', via: ['app-builder-lib'] },
  'electron-builder': { name: 'electron-builder', via: ['app-builder-lib', 'dmg-builder'] },
  ...extra,
} });
const lock = (tar: Record<string, unknown> = { dev: true }) => ({ packages: { 'node_modules/tar': { version: '7.5.21', ...tar } } });
const exception = [{ package: 'tar', until: '2027-01-31', advisories: ['GHSA-aaaa-bbbb-cccc'], reason: 'r' }];
const judge = (r: unknown, l: unknown = lock(), today = '2026-12-02') => judgeAudit(r, l, today, exception);

describe('the release audit gate', () => {
  it('passes a clean report without using an exception', () => {
    expect(judge({ vulnerabilities: {} })).toMatchObject({ ok: true, uncovered: [], used: [] });
  });

  it('covers the excepted development package and what only inherits from it, cycle included', () => {
    const verdict = judge(report());
    expect(verdict).toMatchObject({ ok: true, uncovered: [], problems: [] });
    expect(verdict.used.map(e => e.package)).toEqual(['tar']);
  });

  it('still fails on any other advisory, alone or beside the exception', () => {
    expect(judge({ vulnerabilities: { ws: { name: 'ws', via: [advisory('ws')] } } })).toMatchObject({ ok: false, uncovered: ['ws'] });
    expect(judge(report({ ws: { name: 'ws', via: [advisory('ws')] } })).uncovered).toEqual(['ws']);
  });

  it('does not cover a dependent that carries an advisory of its own or inherits from elsewhere', () => {
    const own = judge(report({ 'node-gyp': { name: 'node-gyp', via: ['tar', advisory('node-gyp')] } }));
    expect(own.ok).toBe(false);
    expect(own.uncovered).toContain('node-gyp');
    expect(own.uncovered).toContain('@electron/rebuild');
    expect(own.uncovered).not.toContain('tar');
    const elsewhere = judge(report({ ws: { name: 'ws', via: [advisory('ws')] }, 'dmg-builder': { name: 'dmg-builder', via: ['app-builder-lib', 'ws'] } }));
    expect(elsewhere.uncovered).toEqual(expect.arrayContaining(['ws', 'dmg-builder', 'electron-builder']));
  });

  it('does not let a dependency cycle hide an advisory, whatever the report order', () => {
    const cycle = (order: string[]) => {
      const all: Record<string, unknown> = { a: { name: 'a', via: ['b'] }, b: { name: 'b', via: ['a', advisory('b')] }, c: { name: 'c', via: ['a'] } };
      return judge({ vulnerabilities: Object.fromEntries(order.map(name => [name, all[name]])) }).uncovered;
    };
    for (const order of [['a', 'b', 'c'], ['b', 'a', 'c'], ['c', 'b', 'a'], ['c', 'a', 'b']]) expect(cycle(order)).toEqual(['a', 'b', 'c']);
    expect(judge({ vulnerabilities: { x: { name: 'x', via: ['y'] }, y: { name: 'y', via: ['x'] } } }).ok).toBe(false);
  });

  it('refuses the exception once the package reaches the production install', () => {
    for (const packages of [lock({ dev: false }), lock({}), { packages: { 'node_modules/tar': { dev: true }, 'node_modules/cacache/node_modules/tar': {} } }, { packages: {} }]) {
      const verdict = judge(report(), packages);
      expect(verdict.ok).toBe(false);
      expect(verdict.uncovered).toContain('tar');
      expect(verdict.problems).toHaveLength(1);
    }
  });

  it('refuses the exception for an aliased, reported or linked copy outside development', () => {
    const alias = { packages: { 'node_modules/tar': { dev: true }, 'node_modules/tar7': { name: 'tar' } } };
    expect(judge(report(), alias).problems[0]).toContain('node_modules/tar7');
    const reported = report({ tar: { name: 'tar', via: [advisory('tar')], nodes: ['node_modules/tar', 'node_modules/elsewhere'] } });
    expect(judge(reported, { packages: { 'node_modules/tar': { dev: true }, 'node_modules/elsewhere': {} } }).ok).toBe(false);
    expect(judge(reported).ok).toBe(false);
    const link = (target: Record<string, unknown>) => ({ packages: { 'node_modules/tar': { dev: true, link: true, resolved: 'vendor/tar' }, 'vendor/tar': target } });
    expect(judge(report(), link({})).ok).toBe(false);
    expect(judge(report(), link({ dev: true })).ok).toBe(true);
  });

  it('excepts the listed advisories only: a later one on the same package fails', () => {
    const later = judge(report({ tar: { name: 'tar', via: [advisory('tar'), advisory('tar', 'GHSA-zzzz-zzzz-zzzz')] } }));
    expect(later.ok).toBe(false);
    expect(later.uncovered).toEqual(expect.arrayContaining(['tar', 'node-gyp', 'electron-builder']));
    expect(later.used).toEqual([]);
  });

  it('expires', () => {
    expect(judge(report(), lock(), '2027-01-31').ok).toBe(true);
    const late = judge(report(), lock(), '2027-02-01');
    expect(late.ok).toBe(false);
    expect(late.problems[0]).toContain('expired');
  });

  it('is the gate the release check runs, and excepts only development copies in this lockfile', () => {
    const scripts = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts;
    expect(scripts['release:check:static']).toContain('node scripts/audit-gate.mjs');
    expect(scripts['release:check:static']).not.toMatch(/npm audit/);
    const real = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { dev?: boolean }> };
    for (const item of AUDIT_EXCEPTIONS as Array<{ package: string; until: string; advisories: string[]; reason: string }>) {
      expect(item.advisories.every(id => /^GHSA(-[a-z0-9]{4}){3}$/.test(id))).toBe(true);
      const copies = Object.entries(real.packages).filter(([path]) => path === `node_modules/${item.package}` || path.endsWith(`/node_modules/${item.package}`));
      expect(copies.length).toBeGreaterThan(0);
      expect(copies.every(([, entry]) => entry.dev === true)).toBe(true);
      expect(item.until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(item.reason.length).toBeGreaterThan(40);
    }
  });
});
