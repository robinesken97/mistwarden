// Added for Mistwarden on 2026-12-27.
/** Damage dealt back (effects/reflect.ts): which reflections a blow sets off, and what each deals. */
import { reflectedDamage, reflectsOn, type Reflect } from '../effects/reflect';
import type { SourcedModifier } from '../effects/evaluate';

const back = (over: Partial<Reflect> = {}): Reflect => ({ kind: 'reflect', on: 'hit', amount: 3, type: 'piercing', ...over });
const from = (name: string, modifier: Reflect): SourcedModifier => ({ source: { kind: 'feature', name }, modifier }) as SourcedModifier;
const sheet = { stats: { charisma: { score: 8, modifier: -1 } } };

describe('damage dealt back', () => {
  it('is set off by a hit, by a melee hit alone, or by any damage', () => {
    const mods = [from('Scorn', back()), from('Spikes', back({ melee: true })), from('Mirror', back({ on: 'damage' })), from('Shield', { kind: 'zeroHpStay' } as never)];
    const names = (hit: boolean, melee: boolean) => reflectsOn(mods, { hit, melee }).map((r) => r.name);
    expect(names(true, true)).toEqual(['Scorn', 'Spikes', 'Mirror']);
    expect(names(true, false)).toEqual(['Scorn', 'Mirror']);
    expect(names(false, false)).toEqual(['Mirror']);
  });

  it.each<[string, Partial<Reflect>, number, number]>([
    ['a number, whatever the hit did', {}, 0, 3],
    ['at least its least', { amount: { ability: 'cha' }, min: 1 }, 9, 1],
    ['nothing where the number is below 1', { amount: { ability: 'cha' } }, 9, 0],
    ['half, rounded down', { amount: 'half' }, 9, 4],
    ['no least of a blow that did nothing', { amount: 'half', min: 1 }, 0, 0],
    ['the parts of its types alone', { on: 'damage', types: ['psychic'], amount: 'same' }, 9, 5],
    ['never more than was taken of them', { on: 'damage', types: ['psychic'], amount: 'same' }, 2, 2],
    ['nothing without its types', { types: ['cold'] }, 9, 0],
    ['nothing for damage that did none', { on: 'damage' }, 0, 0],
  ])('%s', (_, over, taken, dealt) => {
    expect(reflectedDamage(back(over), { parts: [{ amount: 5, type: 'psychic' }, { amount: 4, type: 'slashing' }], taken }, sheet)).toBe(dealt);
  });
});
