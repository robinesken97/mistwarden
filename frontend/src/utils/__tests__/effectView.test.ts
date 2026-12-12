import { describe, it, expect } from 'vitest';
import type { EffectView } from '@/types/effects';
import { effectLeft, effectMeta } from '../effectView';

const view = (extra: Partial<EffectView> = {}, effect: Partial<EffectView['effect']> = {}): EffectView => ({
  id: 'e', targetTokenId: 't', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [], ...effect }, ...extra,
});

describe('what the effects list says', () => {
  it('counts the rounds left, "1 round" in the singular', () => {
    expect(effectLeft(view({ remainingRounds: 10 }))).toBe('10 rounds left');
    expect(effectLeft(view({ remainingRounds: 1 }))).toBe('1 round left');
  });

  it('says what a clockless effect lasts until', () => {
    expect(effectLeft(view({}, { duration: { until: 'long' } }))).toBe('until a long rest');
    expect(effectLeft(view({}, { duration: { until: 'concentration' } }))).toBe('while concentrating');
    expect(effectLeft(view())).toBe('until ended');
  });

  it('names the source only where it differs from the effect, and says a proposal waits', () => {
    expect(effectMeta(view({ remainingRounds: 3 }))).toBe('3 rounds left');
    expect(effectMeta(view({ remainingRounds: 3 }, { name: 'Aid of the Cleric', source: { kind: 'spell', name: 'Unknown' } }))).toBe('3 rounds left · Unknown');
    expect(effectMeta(view({ pending: true, remainingRounds: 3 }))).toBe('Waiting for the GM');
  });
});
