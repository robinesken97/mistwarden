// Added for Mistwarden on 2026-12-13.
/**
 * An ended effect's temporary hit points (effects/tempHp.ts tempHpAfterEffectEnds) and the party's
 * Song of Rest die (effects/rest.ts partyRestHealDie).
 */
import { tempHpAfterEffectEnds, tempHpGrantOf } from '../effects/tempHp';
import { hitDieHealing, partyRestHealDie } from '../effects/rest';

const marked = (temporary: number, amount = 7, effectId = 'row-1') => ({ current: 10, maximum: 20, temporary, temporaryFrom: { effectId, amount } });

describe('tempHpAfterEffectEnds', () => {
  it('takes the points the ended effect granted, and its mark', () => {
    expect(tempHpAfterEffectEnds(marked(7), 'row-1')).toEqual({ current: 10, maximum: 20, temporary: 0 });
  });

  it('takes what damage left of them', () => {
    expect(tempHpAfterEffectEnds(marked(3), 'row-1')).toEqual({ current: 10, maximum: 20, temporary: 0 });
  });

  it('leaves more than it granted, another source\'s, and drops the mark', () => {
    expect(tempHpAfterEffectEnds(marked(12), 'row-1')).toEqual({ current: 10, maximum: 20, temporary: 12 });
  });

  it('changes nothing for another effect, or a sheet with no mark', () => {
    expect(tempHpAfterEffectEnds(marked(7), 'row-2')).toBeNull();
    expect(tempHpAfterEffectEnds({ current: 10, maximum: 20, temporary: 7 }, 'row-1')).toBeNull();
  });

  it('reads only a well-formed mark', () => {
    expect(tempHpGrantOf({ temporaryFrom: { effectId: 'x', amount: 2 } })).toEqual({ effectId: 'x', amount: 2 });
    expect(tempHpGrantOf({ temporaryFrom: { effectId: 3 } })).toBeNull();
    expect(tempHpGrantOf(null)).toBeNull();
  });
});

describe('partyRestHealDie', () => {
  const bard = (level: number) => ({ classes: [{ name: 'Bard', level }], featuresAndTraits: [{ name: 'Song of Rest', description: '' }] });
  const fighter = { classes: [{ name: 'Fighter', level: 5 }] };

  it('is the bard\'s die by the Bard table', () => {
    expect(partyRestHealDie([{ name: 'Bram', data: fighter }, { name: 'Lyra', data: bard(2) }])).toEqual({ from: 'Lyra', name: 'Song of Rest', count: 1, sides: 6 });
    expect(partyRestHealDie([{ name: 'Lyra', data: bard(9) }])?.sides).toBe(8);
    expect(partyRestHealDie([{ name: 'Lyra', data: bard(17) }])?.sides).toBe(12);
  });

  it('is one die, the largest, where two bards sing', () => {
    expect(partyRestHealDie([{ name: 'Lyra', data: bard(2) }, { name: 'Vell', data: bard(13) }])).toMatchObject({ from: 'Vell', sides: 10 });
  });

  it('is none without a bard', () => {
    expect(partyRestHealDie([{ name: 'Bram', data: fighter }])).toBeNull();
    expect(partyRestHealDie([])).toBeNull();
  });
});

describe('hitDieHealing', () => {
  it('is the roll where no feature raises it', () => {
    expect(hitDieHealing({ classes: [{ name: 'Fighter', level: 1 }] }, 6)).toBe(6);
  });
});
