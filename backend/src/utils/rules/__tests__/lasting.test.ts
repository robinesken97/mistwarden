// Added for Mistwarden on 2026-12-21.
/** A lasting change the DM gives (rules/effects/lasting.ts), as every reader of the sheet counts it. */
import { collectModifiers, conditionImmunities, defendedDamage, endedByRest, endedBySpell, hpMaxBonus, hpMaxTerms, lastingAfter, lastingChanges, lastingEntry, loweredFurther, sheetModifiers, withoutLasting, type LastingChange, type LastingEnd } from '../effects';
import { turnStartHealing } from '../effects/turn';
import { fifthEditionSaveBreakdown, sheetAbilityScore } from '../fifthEdition';
import { withinMaximum } from '../../../services/sheetHp';
import { keepLasting } from '../../lastingChanges';

let n = 0;
const entry = (change: LastingChange, ends: LastingEnd = 'manual', source = 'Vampire bite') => lastingEntry(change, { id: `l${(n += 1)}`, source, ends, givenAt: '2026-12-21T10:00:00.000Z' });
const drain = (reduceBy: number, ends?: LastingEnd) => entry({ kind: 'hpMax', reduceBy }, ends);
const sheet = (activeEffects?: unknown[], over: Record<string, unknown> = {}) => ({
  level: 5, proficiencyBonus: 3, hp: { current: 20, maximum: 20, temporary: 4 }, stats: { strength: { score: 14 }, constitution: { score: 12 } }, ...(activeEffects && { activeEffects }), ...over,
});
const capped = (s: ReturnType<typeof sheet>) => withinMaximum(s, hpMaxBonus(s));
const strength = (s: unknown) => sheetAbilityScore(s, 'strength', 14);

describe('a lowered hit point maximum', () => {
  it('names its source in the breakdown, and two from the same source add up', () => {
    const s = sheet([drain(7), drain(7)]);
    expect(hpMaxTerms(s)).toEqual([expect.objectContaining({ label: 'Vampire bite', amount: -7 }), expect.objectContaining({ label: 'Vampire bite', amount: -7 })]);
    expect(hpMaxBonus(s)).toBe(-14);
  });

  it('caps the current hit points and leaves the stored maximum and temporary ones', () => {
    expect(capped(sheet([drain(7)])).hp).toEqual({ current: 13, maximum: 20, temporary: 4 });
    expect(capped(sheet([drain(50)])).hp.current).toBe(0);
  });

  it('leaves current hit points below it alone', () => {
    const low = sheet([drain(7)], { hp: { current: 5, maximum: 20 } });
    expect(capped(low)).toBe(low);
  });

  it('is weighed against an effect of the table that raises the maximum, or keeps it from being reduced', () => {
    const aid = { name: 'Aid', source: { kind: 'spell' as const, name: 'Aid' }, modifiers: [{ kind: 'bonus' as const, target: 'hpMax' as const, amount: 5 }] };
    const kept = { name: 'Aura', source: { kind: 'spell' as const, name: 'Aura' }, modifiers: [{ kind: 'hpMaxKept' as const }] };
    const s = sheet([drain(7)]);
    const with_ = (effect: typeof aid | typeof kept) => hpMaxBonus(s, collectModifiers({ sheet: s, applied: [effect] }));
    expect(with_(aid)).toBe(-2);
    expect(with_(kept)).toBe(0);
  });

  it('halves for a heal at half the hit points or fewer', () => {
    const heal = { featuresAndTraits: [{ name: 'Hardy', effects: [{ name: 'Hardy', source: { kind: 'feature', name: 'Hardy' }, modifiers: [{ kind: 'turn', hook: { at: 'turnStart', do: 'heal', amount: 5, atMostHalf: true } }] }] }], hp: { current: 9, maximum: 20 } };
    expect(turnStartHealing(sheet(undefined, heal))).toHaveLength(1);
    expect(turnStartHealing(sheet([drain(7)], heal))).toHaveLength(0);
  });
});

describe('an ability score', () => {
  it('is reduced, twice by the same source, and falls no lower than 0', () => {
    const by = (reduceBy: number) => entry({ kind: 'score', ability: 'str', reduceBy });
    expect(strength(sheet([by(3), by(3)]))).toBe(8);
    expect(strength(sheet([by(10), by(10)]))).toBe(0);
    expect(fifthEditionSaveBreakdown(sheet([by(20)]), 'strength').total).toBe(-5);
  });

  it('is set, the last one given counting, and a reduction counts from there', () => {
    const to = (setTo: number) => entry({ kind: 'score', ability: 'str', setTo });
    expect(strength(sheet([to(1)]))).toBe(1);
    expect(strength(sheet([to(1), to(19)]))).toBe(19);
    expect(strength(sheet([entry({ kind: 'score', ability: 'str', reduceBy: 4 }), to(19)]))).toBe(15);
    expect(strength(sheet([to(0)]))).toBe(0);
  });

});

it('gives a resistance or an immunity to a damage type, and an immunity to a condition', () => {
  const s = sheet([
    entry({ kind: 'damage', level: 'resistance', damage: 'cold' }), entry({ kind: 'damage', level: 'immunity', damage: 'poison' }),
    entry({ kind: 'condition', immuneTo: 'charmed' }, 'manual', 'Charm'),
  ]);
  expect(defendedDamage(s, undefined, 10, 'cold')).toMatchObject({ amount: 5, sources: ['Vampire bite'] });
  expect(defendedDamage(s, undefined, 10, 'poison').amount).toBe(0);
  expect(defendedDamage(s, undefined, 10, 'fire').amount).toBe(10);
  expect(conditionImmunities(sheetModifiers(s))).toEqual([{ condition: 'charmed', sources: ['Charm'] }]);
});

it('is taken off alone, every other effect staying', () => {
  const [a, b] = [drain(1, 'removeCurse'), drain(2, 'longRest')];
  const bless = { id: 'bless', name: 'Bless', until: 'long' };
  const s = sheet([a, bless, b]);
  const after = withoutLasting(s, (e) => e.lasting.ends === 'removeCurse');
  expect(after.ended).toEqual([a]);
  expect(after.sheet.activeEffects).toEqual([bless, b]);
  expect(withoutLasting(s, () => false).sheet).toBe(s);
  expect(lastingChanges({ activeEffects: 'none' })).toEqual([]);
});

it('ends with the rests it names: what a short rest ends, a long one does too', () => {
  const [short, long, curse] = [entry({ kind: 'score', ability: 'str', reduceBy: 2 }, 'shortRest'), drain(2, 'longRest'), drain(1, 'removeCurse')];
  expect([short, long, curse].map((e) => e.until)).toEqual(['short', 'long', 'manual']);
  expect([short, long, curse].map((e) => endedByRest(e, 'short'))).toEqual([true, false, false]);
  expect([short, long, curse].map((e) => endedByRest(e, 'long'))).toEqual([true, true, false]);
});

describe('a curse', () => {
  it('changes no number of the sheet', () => {
    const s = sheet([entry({ kind: 'curse', name: 'Werewolf lycanthropy' }, 'removeCurse', 'Bite')]);
    expect(lastingChanges(s)[0]).toMatchObject({ name: 'Werewolf lycanthropy', source: 'Bite', modifiers: [], lasting: { ends: 'removeCurse' } });
    expect(hpMaxBonus(s)).toBe(0);
    expect(strength(s)).toBe(14);
  });

  it('with a daily loss counts the minutes, and lowers the maximum further as one modifier', () => {
    const rot = entry({ kind: 'curse', name: 'Mummy rot', daily: '3d6' }, 'removeCurse', 'Rotting Fist');
    const eight = lastingAfter(rot, 480);
    expect(eight).toMatchObject({ days: 0, entry: { lasting: { daily: { dice: '3d6', minutes: 480 } } } });
    expect(lastingAfter(eight.entry, 2520)).toMatchObject({ days: 2, entry: { lasting: { daily: { minutes: 120 } } } });
    const twice = loweredFurther(loweredFurther(rot, 9), 11);
    expect(twice.modifiers).toEqual([{ kind: 'bonus', target: 'hpMax', amount: -20 }]);
    expect(lastingAfter(drain(3), 5000).days).toBe(0);
    expect(loweredFurther(twice, 5000).modifiers).toEqual([{ kind: 'bonus', target: 'hpMax', amount: -999 }]);
  });
});

describe('a save by someone who is not the DM', () => {
  const [curse, rest] = [drain(1, 'removeCurse'), drain(2, 'longRest')];
  const own = { id: 'own', name: 'Mage Armor' };

  it('keeps the stored ones in their place: left out, changed or added', () => {
    const stored = sheet([curse, own, rest]);
    expect(keepLasting(stored, sheet([own])).activeEffects).toEqual([own, curse, rest]);
    expect(keepLasting(stored, sheet([{ ...curse, modifiers: [] }, own, { id: rest.id, name: 'Mine' }])).activeEffects).toEqual([curse, own, rest]);
    expect(keepLasting(stored, sheet([curse, own, rest, drain(9), curse])).activeEffects).toEqual([curse, own, rest]);
    expect(keepLasting(stored, sheet()).activeEffects).toEqual([curse, rest]);
  });

  it('that is a rest leaves out only those that rest ends', () => {
    const short = entry({ kind: 'score', ability: 'str', reduceBy: 2 }, 'shortRest');
    const stored = sheet([curse, own, rest, short]);
    expect(keepLasting(stored, sheet([own]), 'long').activeEffects).toEqual([own, curse]);
    expect(keepLasting(stored, sheet([own]), 'short').activeEffects).toEqual([own, curse, rest]);
    expect(keepLasting(stored, stored, 'long').activeEffects).toEqual([curse, own, rest, short]);
  });

  it('comes back as it was where neither sheet holds any', () => {
    const [none, some] = [sheet(), sheet([own])];
    expect(keepLasting(none, none)).toBe(none);
    expect(keepLasting(none, some)).toBe(some);
  });

  it('never pushes a sheet past what it keeps', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `e${i}`, name: 'Effect' }));
    const out = keepLasting(sheet([curse]), sheet(many)).activeEffects!;
    expect(out).toHaveLength(50);
    expect(out).toContainEqual(curse);
  });
});

describe('what a spell can end (SRD 5.1)', () => {
  const both = (e: ReturnType<typeof entry>) => [endedBySpell(e, 'greaterRestoration'), endedBySpell(e, 'removeCurse')];

  it('a curse by either, a daily loss being one; a lowered score or maximum by Greater Restoration alone', () => {
    expect(both(entry({ kind: 'curse', name: 'Mummy rot' }))).toEqual([true, true]);
    expect(both(entry({ kind: 'curse', name: 'Rot', daily: '3d6' }, 'removeCurse'))).toEqual([true, true]);
    expect(both(entry({ kind: 'hpMax', reduceBy: 3 }, 'longRest'))).toEqual([true, false]);
    expect(both(entry({ kind: 'score', ability: 'str', reduceBy: 3 }, 'longRest'))).toEqual([true, false]);
  });

  it('a score set, a resistance and an immunity only where marked for it', () => {
    for (const change of [{ kind: 'score', ability: 'str', setTo: 1 }, { kind: 'damage', level: 'resistance', damage: 'fire' }, { kind: 'condition', immuneTo: 'Charmed' }] as LastingChange[]) {
      expect(both(entry(change))).toEqual([false, false]);
      expect(both(entry(change, 'greaterRestoration'))).toEqual([true, false]);
      expect(both(entry(change, 'removeCurse'))).toEqual([false, true]);
    }
  });
});
