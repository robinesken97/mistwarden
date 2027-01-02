// Added for Mistwarden on 2026-12-13.
/**
 * Resistance, immunity and vulnerability (effects/res.ts): the arithmetic of
 * one typed hit, and where a sheet gets its defenses from (SRD species,
 * class and subclass features, items, hand-added effects by name, the
 * table's effects on it).
 */
import { collectModifiers, defendedDamage, defendedNpcHit } from '../effects/evaluate';
import { damageAfterDefenses, defenseLines, hitAfterDefenses, namedDefenseModifiers, parseDefenseText, statBlockDefenses, weaponHitTraits } from '../effects/res';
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

  it('the source of a lasting change is not an effect\'s name', () => {
    const cursed = (source: string, modifiers: object[] = [], more: object = {}) => sheet({ ...more, activeEffects: [{ id: 'a', name: 'Curse', source, modifiers, lasting: { ends: 'manual', givenAt: '2026-12-21T10:00:00.000Z' } }] });
    expect(taken(cursed('Stoneskin'), 'piercing')).toBe(10);
    expect(taken(cursed('Rage'), 'slashing')).toBe(10);
    expect(taken(cursed('Rage', [{ kind: 'resist', damage: ['fire'], level: 'resistance' }], { conditions: ['Unconscious'] }), 'fire')).toBe(5);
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

describe('stat block defense text (parseDefenseText)', () => {
  const BPS = ['bludgeoning', 'piercing', 'slashing'];
  it.each([
    ['a plain list', 'fire, poison', [{ kind: 'resist', damage: ['fire', 'poison'], level: 'resistance' }], []],
    ['nonmagical attacks', 'bludgeoning, piercing, and slashing from nonmagical attacks',
      [{ kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true, attacks: true }], []],
    ['a plain part and a nonmagical part', 'acid, cold, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical attacks',
      [{ kind: 'resist', damage: ['acid', 'cold', 'fire', 'lightning', 'thunder'], level: 'resistance' }, { kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true, attacks: true }], []],
    ["that aren't silvered", "cold; bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered",
      [{ kind: 'resist', damage: ['cold'], level: 'resistance' }, { kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true, except: 'silvered', attacks: true }], []],
    ['not made with silvered weapons', 'Bludgeoning, Piercing, and Slashing from Nonmagical Attacks not made with Silvered Weapons',
      [{ kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true, except: 'silvered', attacks: true }], []],
    ['that aren\u2019t adamantine (curly apostrophe)', 'bludgeoning, piercing, and slashing from nonmagical attacks that aren\u2019t adamantine',
      [{ kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true, except: 'adamantine', attacks: true }], []],
    ['no semicolon: only bludgeoning, piercing and slashing are nonmagical', 'fire, bludgeoning, piercing, and slashing from nonmagical weapons',
      [{ kind: 'resist', damage: ['fire'], level: 'resistance' }, { kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true, attacks: true }], []],
    ['nonmagical first, a note in brackets', 'damage from spells; nonmagical bludgeoning, piercing, and slashing (from stoneskin)',
      [{ kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true }], ['damage from spells']],
    ['a condition it does not know stays unread', 'piercing from magic weapons wielded by good creatures', [], ['piercing from magic weapons wielded by good creatures']],
    ['nonmagical with no bludgeoning, piercing or slashing stays unread', 'fire from nonmagical attacks', [], ['fire from nonmagical attacks']],
    ['silvered without nonmagical stays unread', 'slashing that is silvered', [], ['slashing that is silvered']],
    ['that is nonmagical', 'poison; bludgeoning, piercing, and slashing that is nonmagical',
      [{ kind: 'resist', damage: ['poison'], level: 'resistance' }, { kind: 'resist', damage: BPS, level: 'resistance', nonmagical: true }], []],
    ['a condition among the damage types is left to the condition immunities', 'poison, charmed, poisoned', [{ kind: 'resist', damage: ['poison'], level: 'resistance' }], []],
    ['only magic weapons stays unread', 'bludgeoning, piercing, and slashing from magic weapons', [], ['bludgeoning, piercing, and slashing from magic weapons']],
    ['a light condition stays unread', 'bludgeoning, piercing, and slashing while in dim light or darkness', [], ['bludgeoning, piercing, and slashing while in dim light or darkness']],
    ['nothing', undefined, [], []],
  ] as const)('%s', (_name, text, modifiers, unread) => {
    const read = parseDefenseText(text, 'resistance');
    expect(read.modifiers).toEqual(modifiers);
    expect(read.unread).toEqual(unread);
    expect(effectSchema.parse({ name: 'Stat block', source: { kind: 'manual', name: 'Stat block' }, modifiers: read.modifiers.length ? read.modifiers : [resist(['fire'], 'resistance')] })).toBeTruthy();
  });
});

describe('a hit on a creature with a stat block', () => {
  const lycanthrope = { damageImmunities: "bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered" };
  const golem = { damageImmunities: "fire, poison, psychic; bludgeoning, piercing, and slashing from nonmagical attacks that aren't adamantine" };
  const taken = (block: unknown, type: 'slashing' | 'fire', hit?: Parameters<typeof damageAfterDefenses>[2], amount = 10) =>
    damageAfterDefenses(amount, type, hit, statBlockDefenses(block).modifiers).amount;

  it('damage no attack deals meets no defense from nonmagical attacks, but one against nonmagical damage and a plain one', () => {
    const fall = { attack: false } as const;
    const from = 'bludgeoning, piercing, and slashing from nonmagical';
    expect(taken(lycanthrope, 'slashing', fall)).toBe(10);
    for (const text of [`${from} attacks`, `${from} weapons`]) expect(taken({ damageResistances: text }, 'slashing', fall)).toBe(10);
    for (const text of ['nonmagical bludgeoning, piercing, and slashing (from stoneskin)', 'slashing']) expect(taken({ damageResistances: text }, 'slashing', fall)).toBe(5);
    // It was never against this, so nothing "got through".
    expect(damageAfterDefenses(10, 'slashing', fall, statBlockDefenses(lycanthrope).modifiers)).toEqual({ amount: 10, level: null, sources: [] });
  });

  it.each([
    ['a plain weapon', undefined, 0],
    ['a magical weapon gets through', { magical: true }, 10],
    ['a silvered weapon gets through', { silvered: true }, 10],
    ['an adamantine weapon does not', { adamantine: true }, 0],
  ] as const)('immune unless silvered: %s', (_name, hit, expected) => {
    expect(taken(lycanthrope, 'slashing', hit)).toBe(expected);
  });

  it.each([
    ['a plain weapon', undefined, 0],
    ['a magical weapon gets through', { magical: true }, 10],
    ['an adamantine weapon gets through', { adamantine: true }, 10],
    ['a silvered weapon does not', { silvered: true }, 0],
  ] as const)('immune unless adamantine: %s', (_name, hit, expected) => {
    expect(taken(golem, 'slashing', hit)).toBe(expected);
  });

  it('a magical hit of a plain immunity is still nothing', () => {
    expect(taken(golem, 'fire', { magical: true })).toBe(0);
  });

  it('resistance halves (rounded down) and vulnerability doubles from the stat block', () => {
    expect(taken({ damageResistances: 'fire' }, 'fire', undefined, 7)).toBe(3);
    expect(taken({ damageVulnerabilities: 'fire' }, 'fire', undefined, 7)).toBe(14);
    expect(taken({ damageResistances: 'fire', damageVulnerabilities: 'fire' }, 'fire', undefined, 7)).toBe(6);
  });

  it('several damage types in one hit: each type on its own, rounded down on its own, added up', () => {
    const block = { damageResistances: 'fire; bludgeoning, piercing, and slashing from nonmagical attacks', damageVulnerabilities: 'cold' };
    const hit = defendedNpcHit(block, undefined, [{ amount: 9, type: 'slashing' }, { amount: 7, type: 'fire' }, { amount: 3, type: 'cold' }, { amount: 2, type: null }]);
    expect(hit.amount).toBe(4 + 3 + 6 + 2);
    expect(hit.parts.map((p) => [p.type, p.amount, p.level])).toEqual([['slashing', 4, 'resistance'], ['fire', 3, 'resistance'], ['cold', 6, 'vulnerability'], [null, 2, null]]);
    // Two parts of one type are added before the halving: 3 + 3 fire is 3, not 1 + 1.
    expect(defendedNpcHit(block, undefined, [{ amount: 3, type: 'fire' }, { amount: 3, type: 'fire' }]).amount).toBe(3);
  });

  it("the table's effects on the creature count with its stat block, and unread text is named", () => {
    const energy = srdEffect('Protection from Energy (Cold)');
    const hit = defendedNpcHit({ damageResistances: 'damage from spells' }, [energy], [{ amount: 10, type: 'cold' }]);
    expect(hit.amount).toBe(5);
    expect(hit.unread).toEqual(['damage from spells']);
  });

  it('says what the defenses did, one line per changed type', () => {
    const hit = hitAfterDefenses([{ amount: 10, type: 'piercing' }, { amount: 4, type: 'fire' }, { amount: 6, type: 'cold' }],
      undefined, statBlockDefenses({ damageResistances: 'piercing', damageImmunities: 'fire' }).modifiers);
    expect(defenseLines(hit.parts)).toEqual(['Resisted: piercing ×½ (10 → 5)', 'Immune: fire ×0 (4 → 0)']);
  });
});

describe('what a weapon attack is made with (weaponHitTraits)', () => {
  it.each([
    ['Longsword', [], 0, { magical: false, silvered: false, adamantine: false }],
    ['Silvered Longsword', [], 0, { magical: false, silvered: true, adamantine: false }],
    ['Adamantine Greataxe', [], 0, { magical: false, silvered: false, adamantine: true }],
    ['+1 Mace', [], 1, { magical: true, silvered: false, adamantine: false }],
    ['Flame Tongue Longsword', [], 0, { magical: true, silvered: false, adamantine: false }],
    ['Vicious Weapon (Rapier)', [], 0, { magical: true, silvered: false, adamantine: false }],
    ['Berserker Axe', ['heavy'], 0, { magical: true, silvered: false, adamantine: false }],
    ['Vorpal Greatsword', ['heavy'], 0, { magical: true, silvered: false, adamantine: false }],
    ['Defender', ['versatile'], 0, { magical: true, silvered: false, adamantine: false }],
    ['Defender Longsword', [], 0, { magical: true, silvered: false, adamantine: false }],
    ['Vicious Club', [], 0, { magical: false, silvered: false, adamantine: false }],
    ['Berserker Spear', [], 0, { magical: false, silvered: false, adamantine: false }],
    ["Defender's Club", [], 0, { magical: false, silvered: false, adamantine: false }],
    ['Gate Defender', [], 0, { magical: false, silvered: false, adamantine: false }],
    ['Staff of Striking', [], 0, { magical: true, silvered: false, adamantine: false }],
    ['Quarterstaff', ['versatile'], 0, { magical: false, silvered: false, adamantine: false }],
    ['Dagger', ['finesse', 'magical'], 0, { magical: true, silvered: false, adamantine: false }],
  ] as const)('%s', (name, properties, magic, traits) => {
    expect(weaponHitTraits(name, properties, magic)).toEqual(traits);
  });
});
