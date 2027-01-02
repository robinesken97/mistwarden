import { describe, it, expect } from 'vitest';
import type { EffectView } from '@/types/effects';
import { effectLeft, effectMeta, timeSpan, wardLeft } from '../effectView';

const view = (extra: Partial<EffectView> = {}, effect: Partial<EffectView['effect']> = {}): EffectView => ({
  id: 'e', targetTokenId: 't', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [], ...effect }, ...extra,
});

describe('what the effects list says', () => {
  it('counts a time of an hour or more in hours, a begun one whole', () => {
    expect([timeSpan(599), timeSpan(600), timeSpan(4800), timeSpan(4799), timeSpan(601)]).toEqual(['599 rounds', '1 hour', '8 hours', '8 hours', '2 hours']);
  });

  it('counts a time of a day or more in days', () => {
    expect([timeSpan(1), timeSpan(14399), timeSpan(14400), timeSpan(100_800), timeSpan(100_799)]).toEqual(['1 round', '24 hours', '1 day', '7 days', '7 days']);
  });

  it('counts the rounds left, "1 round" in the singular', () => {
    expect(effectLeft(view({ remainingRounds: 10 }))).toBe('10 rounds left');
    expect(effectLeft(view({ remainingRounds: 1 }))).toBe('1 round left');
  });

  it('says what a clockless effect lasts until', () => {
    expect(effectLeft(view({}, { duration: { until: 'long' } }))).toBe('Until a long rest');
    expect(effectLeft(view({}, { duration: { until: 'concentration' } }))).toBe('While concentrating');
    expect(effectLeft(view())).toBe('Until ended');
  });

  it('names the source only where it differs from the effect, and says a proposal waits', () => {
    expect(effectMeta(view({ remainingRounds: 3 }))).toBe('3 rounds left');
    expect(effectMeta(view({ remainingRounds: 3 }, { name: 'Aid of the Cleric', source: { kind: 'spell', name: 'Unknown' } }))).toBe('3 rounds left · Unknown');
    expect(effectMeta(view({ pending: true, remainingRounds: 3 }))).toBe('Waiting for the DM');
  });
});

it('says what is left of a ward with points, and nothing where they are kept from the viewer', () => {
  const ward = (points?: number) => [{ kind: 'absorb' as const, ...(points !== undefined && { points }) }];
  expect(wardLeft({ modifiers: ward(14), absorbed: 5 })).toBe('9 of 14 points left');
  expect(wardLeft({ modifiers: ward(14) })).toBe('14 of 14 points left');
  expect(wardLeft({ modifiers: ward() })).toBeUndefined();
});
