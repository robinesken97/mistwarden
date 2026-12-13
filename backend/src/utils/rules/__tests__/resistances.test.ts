// Added for Mistwarden on 2026-12-13.
/**
 * Resistance, immunity and vulnerability (effects/res.ts): the arithmetic of
 * one typed hit, and where a sheet gets its defenses from (SRD species,
 * class and subclass features, items, hand-added effects by name, the
 * table's effects on it).
 */
import { collectModifiers, defendedDamage } from '../effects/evaluate';
import { damageAfterDefenses, namedDefenseModifiers } from '../effects/res';
import type { Effect, Modifier } from '../effects/model';
import { srdSpellEffect } from '../effects/srdSpells';
import { effectSchema } from '../../../validators/effects';

const srdEffect = (name: string): Effect => srdSpellEffect(name)!;

const mods = (...modifier: Modifier[]) => modifier.map((m) => ({ source: { kind: 'feature' as const, name: 'Test' }, effectName: 'Test', modifier: m }));
const resist = (damage: Array<'fire' | 'poison' | 'bludgeoning' | 'psychic'>, level: 'resistance' | 'immunity' | 'vulnerability', nonmagical?: true): Modifier => ({ kind: 'resist', damage, level, ...(nonmagical && { nonmagical }) });
const sheet = (extra: Record<string, unknown> = {}) => ({ race: 'Human', classes: [{ name: 'Fighter', level: 5 }], stats: { dexterity: { score: 14 }, constitution: { score: 14 } }, featuresAndTraits: [], ...extra });
const named = (...names: string[]) => names.map((name) => ({ name }));

describe('damageAfterDefenses', () => {
  it.each([
    ['resistance halves, rounded down', [resist(['fire'], 'resistance')], 'fire', 7, 3, 'resistance'],
    ['resistance to 1 damage takes it all', [resist(['fire'], 'resistance')], 'fire', 1, 0, 'resistance'],
    ['immunity takes everything', [resist(['fire'], 'immunity')], 'fire', 40, 0, 'immunity'],
    ['vulnerability doubles', [resist(['fire'], 'vulnerability')], 'fire', 7, 14, 'vulnerability'],
    ['resistance and vulnerability: halved, then doubled', [resist(['fire'], 'resistance'), resist(['fire'], 'vulnerability')], 'fire', 8, 8, 'both'],
    ['  ... an odd number loses the half point', [resist(['fire'], 'resistance'), resist(['fire'], 'vulnerability')], 'fire', 7, 6, 'both'],
    ['immunity beats everything', [resist(['fire'], 'vulnerability'), resist(['fire'], 'immunity'), resist(['fire'], 'resistance')], 'fire', 9, 0, 'immunity'],
    ['two resistances count once', [resist(['fire'], 'resistance'), resist(['fire', 'poison'], 'resistance')], 'fire', 10, 5, 'resistance'],
    ['another type is untouched', [resist(['poison'], 'immunity')], 'fire', 10, 10, null],
    ['untyped damage is untouched', [resist(['fire'], 'immunity')], null, 10, 10, null],
  ] as const)('%s', (_name, list, type, amount, expected, level) => {
    const result = damageAfterDefenses(amount, type, undefined, mods(...list));
    expect(result.amount).toBe(expected);
    expect(result.level).toBe(level);
  });

  it('a nonmagical resistance (Stoneskin) holds against a nonmagical hit only, and a hit not called magical is nonmagical', () => {
    const stoneskin = mods(resist(['bludgeoning'], 'resistance', true));
    expect(damageAfterDefenses(9, 'bludgeoning', undefined, stoneskin).amount).toBe(4);
    expect(damageAfterDefenses(9, 'bludgeoning', false, stoneskin).amount).toBe(4);
    expect(damageAfterDefenses(9, 'bludgeoning', true, stoneskin).amount).toBe(9);
  });

  it('names its sources once each', () => {
    const list = [
      { source: { kind: 'feature' as const, name: 'Rage' }, effectName: 'Rage', modifier: resist(['bludgeoning'], 'resistance') },
      { source: { kind: 'feature' as const, name: 'Rage' }, effectName: 'Rage', modifier: resist(['bludgeoning'], 'resistance') },
    ];
    expect(damageAfterDefenses(10, 'bludgeoning', false, list).sources).toEqual(['Rage']);
  });
});

describe('where a sheet gets its defenses', () => {
  const taken = (data: unknown, type: Parameters<typeof defendedDamage>[3], amount = 10, applied?: Effect[], magical?: boolean) =>
    defendedDamage(data, applied, amount, type, magical).amount;

  it('a plain sheet resists nothing, whatever the type', () => {
    for (const type of ['acid', 'fire', 'poison', 'psychic', 'slashing'] as const) expect(taken(sheet(), type)).toBe(10);
  });

  it.each([
    ['Dwarven Resilience (Dwarf): poison', 'Dwarven Resilience', 'poison', 5],
    ['Hellish Resistance (Tiefling): fire', 'Hellish Resistance', 'fire', 5],
    ['Dwarven Resilience leaves fire alone', 'Dwarven Resilience', 'fire', 10],
  ])('%s', (_name, feature, type, expected) => {
    expect(taken(sheet({ featuresAndTraits: named(feature) }), type as 'fire')).toBe(expected);
  });

  it('Purity of Body: a Monk of 10th level is immune to poison, one of 9th is not', () => {
    const monk = (level: number) => sheet({ classes: [{ name: 'Monk', level }] });
    expect(taken(monk(10), 'poison')).toBe(0);
    expect(taken(monk(9), 'poison')).toBe(10);
  });

  it("Nature's Ward is the listed feature's: immune to poison", () => {
    expect(taken(sheet({ featuresAndTraits: named("Nature's Ward") }), 'poison')).toBe(0);
  });

  it('a Dragonborn resists the damage type of the ancestry the sheet names, and nothing without one', () => {
    const dragonborn = (race: string, features: string[]) => sheet({ race, featuresAndTraits: named(...features) });
    expect(taken(dragonborn('Dragonborn (Blue)', ['Damage Resistance']), 'lightning')).toBe(5);
    expect(taken(dragonborn('Dragonborn (Blue)', ['Damage Resistance']), 'fire')).toBe(10);
    expect(taken(dragonborn('Dragonborn', ['Draconic Ancestry (Silver)', 'Damage Resistance']), 'cold')).toBe(5);
    expect(taken(dragonborn('Dragonborn', ['Damage Resistance (Fire)']), 'fire')).toBe(5);
    expect(taken(dragonborn('Dragonborn', ['Damage Resistance']), 'fire')).toBe(10);
    expect(taken(dragonborn('Human', ['Damage Resistance (Red)']), 'fire')).toBe(10);
    expect(taken(dragonborn('Dragonborn (Red)', []), 'fire')).toBe(10);
  });

  it("a listed Damage Resistance with effects of its own, or switched to manual, speaks for itself", () => {
    const own = [{ name: 'Damage Resistance (Red)', effects: [{ name: 'Mine', source: { kind: 'feature', name: 'Mine' }, modifiers: [resist(['poison'], 'resistance')] }] }];
    const dragonborn = (features: unknown[]) => sheet({ race: 'Dragonborn (Red)', featuresAndTraits: features });
    expect(taken(dragonborn(own), 'fire')).toBe(10);
    expect(taken(dragonborn(own), 'poison')).toBe(5);
    expect(taken(dragonborn([{ name: 'Damage Resistance', blocksMode: { effects: 'manual' } }]), 'fire')).toBe(10);
    expect(taken(dragonborn([{ name: 'Damage Resistance' }]), 'fire')).toBe(5);
  });

  it('an active effect added by name gives its SRD defenses: Rage (bludgeoning, piercing, slashing), Stoneskin (nonmagical only)', () => {
    const raging = sheet({ activeEffects: [{ id: 'a', name: 'Rage' }] });
    expect(taken(raging, 'slashing')).toBe(5);
    expect(taken(raging, 'fire')).toBe(10);
    const skin = sheet({ activeEffects: [{ id: 'a', name: 'Stoneskin' }] });
    expect(taken(skin, 'piercing')).toBe(5);
    expect(taken(skin, 'piercing', 10, undefined, true)).toBe(10);
    expect(taken(sheet({ activeEffects: [{ id: 'a', name: 'Protection from Energy (Fire)' }] }), 'fire')).toBe(5);
    expect(taken(sheet({ activeEffects: [{ id: 'a', name: 'Protection from Energy' }] }), 'fire')).toBe(10);
    expect(taken(sheet({ activeEffects: [{ id: 'a', name: 'Mind Blank' }] }), 'psychic')).toBe(0);
  });

  it('an effect with modifiers of its own never asks the name table', () => {
    const own = sheet({ activeEffects: [{ id: 'a', name: 'Rage', modifiers: [resist(['fire'], 'resistance')] }] });
    expect(taken(own, 'slashing')).toBe(10);
    expect(taken(own, 'fire')).toBe(5);
  });

  it('the table\'s effects on the creature count, an effect switched off does not', () => {
    const energy = srdEffect('Protection from Energy (Cold)');
    expect(taken(sheet(), 'cold', 10, [energy])).toBe(5);
    expect(taken(sheet(), 'cold', 10, [{ ...energy, off: true }])).toBe(10);
    expect(taken(sheet(), 'psychic', 10, [srdEffect('Mind Blank')])).toBe(0);
  });

  it('a resistance and a vulnerability from two sources are halved, then doubled', () => {
    const vulnerable: Effect = { name: 'Curse', source: { kind: 'manual', name: 'Curse' }, modifiers: [resist(['fire'], 'vulnerability')] };
    expect(taken(sheet({ featuresAndTraits: named('Hellish Resistance') }), 'fire', 8, [vulnerable])).toBe(8);
  });
});

describe('the defenses the SRD tables name', () => {
  it('are all valid effects', () => {
    for (const name of ['Rage', 'Empty Body', 'Stoneskin', 'Protection from Poison', 'Mind Blank', 'Protection from Energy (Thunder)']) {
      const mods = namedDefenseModifiers(name);
      expect(mods.length).toBeGreaterThan(0);
      expect(effectSchema.parse({ name, source: { kind: 'manual', name }, modifiers: mods })).toBeTruthy();
    }
    expect(namedDefenseModifiers('Bless')).toEqual([]);
  });

  it('Empty Body resists everything but force', () => {
    const empty = mods(...namedDefenseModifiers('Empty Body'));
    expect(damageAfterDefenses(10, 'force', undefined, empty).amount).toBe(10);
    expect(damageAfterDefenses(10, 'necrotic', undefined, empty).amount).toBe(5);
  });

  it('collectModifiers gives the same list for the same sheet twice', () => {
    const data = sheet({ featuresAndTraits: named('Hellish Resistance'), activeEffects: [{ id: 'a', name: 'Rage' }] });
    expect(collectModifiers({ sheet: data })).toEqual(collectModifiers({ sheet: data }));
  });
});
