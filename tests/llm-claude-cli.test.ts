import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  resolveCliModel,
  cliEffortFor,
  cliThinkingFor,
  subscriptionTransportEnv,
} from '../src/core/llmClaudeCli.js';
import { PIN_HAIKU, PIN_SONNET, FALLBACK_OPUS } from './tier-pins.js';
import type { LlmCompletionRequest } from '../src/core/types.js';

describe('resolveCliModel — tier pins → Claude Code aliases', () => {
  let envBefore: string | undefined;
  beforeEach(() => {
    envBefore = process.env['ATOMA_CLAUDE_MODEL'];
    delete process.env['ATOMA_CLAUDE_MODEL'];
  });
  afterEach(() => {
    if (envBefore === undefined) delete process.env['ATOMA_CLAUDE_MODEL'];
    else process.env['ATOMA_CLAUDE_MODEL'] = envBefore;
  });

  it('maps the three tier pins to stable CLI aliases', () => {
    expect(resolveCliModel(PIN_HAIKU)).toBe('haiku');
    expect(resolveCliModel(PIN_SONNET)).toBe('sonnet');
    expect(resolveCliModel(FALLBACK_OPUS)).toBe('opus');
    expect(resolveCliModel('claude-opus-5')).toBe('opus');
  });

  it('passes through unrecognised ids and honours the ATOMA_CLAUDE_MODEL override', () => {
    expect(resolveCliModel('some-custom-model')).toBe('some-custom-model');
    process.env['ATOMA_CLAUDE_MODEL'] = 'sonnet';
    expect(resolveCliModel(FALLBACK_OPUS)).toBe('sonnet');
  });

  it('tier-agnostic per-tier selection flows through as req.model (aliases pass verbatim)', () => {
    // ATOMA_MODEL_L3=sonnet (models.ts) makes L3 calls arrive with
    // req.model='sonnet' — the alias passes straight through: this is the
    // no-Opus-on-this-plan escape hatch, and the L1/L2 gradient below it
    // is untouched because those tiers carry their own models.
    expect(resolveCliModel('sonnet')).toBe('sonnet');
    expect(resolveCliModel(PIN_HAIKU)).toBe('haiku');
  });
});

describe('cliEffortFor — the one generation lever the CLI transport has', () => {
  const base = { systemPrompt: 's', userContent: 'u' };

  it('passes a caller-pinned effort through on an effort-capable model', () => {
    const req: LlmCompletionRequest = {
      ...base,
      model: PIN_SONNET,
      params: { effort: 'medium' },
    };
    expect(cliEffortFor(req)).toBe('medium');
  });

  it('returns undefined when the caller named no effort at all (plan reviews, prefilters)', () => {
    const req: LlmCompletionRequest = { ...base, model: PIN_SONNET, params: { maxTokens: 4000 } };
    expect(cliEffortFor(req)).toBeUndefined();
  });

  it('gates on the declared tier pin — Haiku rejects the param', () => {
    const req: LlmCompletionRequest = {
      ...base,
      model: PIN_HAIKU,
      params: { effort: 'medium' },
    };
    expect(cliEffortFor(req)).toBeUndefined();
  });

  // maxTokens is advisory on this transport, so a call bounded by a small cap
  // alone reasoned at the default depth (run c0bebc3d, 2026-12-03).
  it('applies uncappedEffort on thinking aliases only, when no effort is pinned', () => {
    const verdict: LlmCompletionRequest = { ...base, model: PIN_SONNET, role: 'validate-result', params: { temperature: 0, maxTokens: 2048, uncappedEffort: 'medium' } };
    expect(cliEffortFor(verdict)).toBe('medium');
    expect(cliEffortFor({ ...verdict, model: FALLBACK_OPUS })).toBe('medium');
    expect(cliEffortFor({ ...verdict, model: PIN_HAIKU })).toBeUndefined();
  });

  it('lets a pinned effort win over uncappedEffort', () => {
    expect(cliEffortFor({ ...base, model: PIN_SONNET, params: { effort: 'high', uncappedEffort: 'medium' } })).toBe('high');
    expect(cliEffortFor({ ...base, model: PIN_SONNET, params: { effort: 'low', uncappedEffort: 'medium' } })).toBe('low');
  });

  // The role is a trace stamp, never a generation input: the text reference is
  // stamped validate-result and must keep its unpinned call.
  it.each(['validate-result', 'validate-plan', 'prefilter', 'plan', 'execute', 'verdict-repair', 'jev-audit'] as const)('reads nothing off the %s role', (role) => {
    expect(cliEffortFor({ ...base, model: PIN_SONNET, role, params: { temperature: 0, maxTokens: 2048 } })).toBeUndefined();
  });
});

describe('cliThinkingFor — API-parity thinking gate for the haiku tier', () => {
  let envBefore: string | undefined;
  beforeEach(() => {
    envBefore = process.env['ATOMA_CLAUDE_MODEL'];
    delete process.env['ATOMA_CLAUDE_MODEL'];
  });
  afterEach(() => {
    if (envBefore === undefined) delete process.env['ATOMA_CLAUDE_MODEL'];
    else process.env['ATOMA_CLAUDE_MODEL'] = envBefore;
  });
  const base = { systemPrompt: 's', userContent: 'u' };

  it('disables thinking for haiku-tier calls (prefilters/validators never think on the API)', () => {
    expect(cliThinkingFor({ ...base, model: PIN_HAIKU })).toEqual({ type: 'disabled' });
  });

  it('leaves sonnet/opus on the CLI adaptive default — same as the API default', () => {
    expect(cliThinkingFor({ ...base, model: PIN_SONNET })).toBeUndefined();
    expect(cliThinkingFor({ ...base, model: FALLBACK_OPUS })).toBeUndefined();
  });

  it('gates on the RESOLVED alias so an ATOMA_CLAUDE_MODEL override keeps its own semantics', () => {
    process.env['ATOMA_CLAUDE_MODEL'] = 'sonnet';
    expect(cliThinkingFor({ ...base, model: PIN_HAIKU })).toBeUndefined();
    process.env['ATOMA_CLAUDE_MODEL'] = 'haiku';
    expect(cliThinkingFor({ ...base, model: FALLBACK_OPUS })).toEqual({ type: 'disabled' });
  });
});

describe('the subscription transport authenticates from its login session alone', () => {
  /**
   * 2026-08-28, D9. Dropping a stale ANTHROPIC_API_KEY used to be tidiness —
   * one variable, so the CLI's own OAuth login authenticates the subprocess.
   * Since a tier may now be pinned to this transport while OTHER tiers bill
   * real keys, it is load-bearing for the payer guarantee: any inherited
   * variable that could re-credential or redirect this subprocess would
   * silently move the payer of a tier the journal has already named.
   */
  it('strips every ANTHROPIC_* variable and both cloud-gateway switches', () => {
    const env = subscriptionTransportEnv({
      PATH: '/bin',
      HOME: '/home/op',
      ANTHROPIC_API_KEY: 'stale',
      ANTHROPIC_AUTH_TOKEN: 'bearer',
      ANTHROPIC_BASE_URL: 'https://api.z.ai/api/anthropic',
      ANTHROPIC_MODEL: 'something',
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDE_CODE_USE_VERTEX: '1',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'true',
      CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-member-token',
      CLAUDE_CONFIG_DIR: '/profiles/p/claude/generation',
    });
    expect(Object.keys(env).filter((key) => key.startsWith('ANTHROPIC_'))).toEqual([]);
    expect(env['CLAUDE_CODE_USE_BEDROCK']).toBeUndefined();
    expect(env['CLAUDE_CODE_USE_VERTEX']).toBeUndefined();
    // The login's claude.ai connectors never load into a run's session.
    expect(env['ENABLE_CLAUDEAI_MCP_SERVERS']).toBe('false');
    // Everything the subprocess still needs is untouched.
    expect(env['PATH']).toBe('/bin');
    expect(env['HOME']).toBe('/home/op');
    // THE PAYER of an `own:anthropic` tier (2026-10-08): the coordinator places
    // the member's token and config dir here on purpose, and stripping them
    // would silently move the tier onto the service account's own login.
    expect(env['CLAUDE_CODE_OAUTH_TOKEN']).toBe('sk-ant-oat01-member-token');
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/profiles/p/claude/generation');
  });

  it('does not mutate the environment it was handed', () => {
    const source = { ANTHROPIC_API_KEY: 'stale', PATH: '/bin' };
    subscriptionTransportEnv(source);
    expect(source.ANTHROPIC_API_KEY).toBe('stale');
  });
});
