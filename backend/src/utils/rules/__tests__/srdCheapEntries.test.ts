// Added for Mistwarden on 2026-12-18.
/**
 * SRD 5.1 features and spells mapped onto modifiers the engine already reads
 * (effects/srdFeatures.class.ts, srdFeatures.subclass.ts, srdSpells.ts): each
 * applies where it should, holds the SRD's duration and concentration, and is
 * gone once its effect is.
 */
import { attackNotes, collectModifiers, defendedDamage, deriveAttacks, mappingName, resolveMapping, sheetRollReasons, strongestSense, type Effect } from '../effects';
import { srdSpellEffect } from '../effects/srdSpells';
import { effectTempHp } from '../effects/tempHp';
import { fifthEditionArmorClassBreakdown, fifthEditionCarryingCapacity, fifthEditionOtherSpeeds, fifthEditionSaveBreakdown } from '../fifthEdition';

const spell = (name: string): Effect => {
  const effect = srdSpellEffect(name);
  if (!effect) throw new Error(`no row for ${name}`);
  return effect;
};
const scores = { strength: { score: 10 }, dexterity: { score: 14 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
/** Level 1, Dexterity 14 (+2), no armor, speed 30 worked out (not typed). */
const sheet = (extra: Record<string, unknown> = {}) => ({ level: 1, proficiencyBonus: 2, stats: scores, speed: 30, baseSpeed: 30, speedMode: 'computed', hp: { current: 12, maximum: 12, temporary: 0 }, ...extra });
const mods = (data: unknown, ...names: string[]) => collectModifiers({ sheet: data, applied: names.map(spell) });
const labels = (reasons: Array<{ label: string; effect: string }>) => reasons.map((r) => `${r.label}:${r.effect}`);
const CHAIN_MAIL = { name: 'Chain Mail', equipped: true, armor: { kind: 'heavy', base: 16 } };

describe('SRD spells without a saving throw', () => {
  it('Shield: +5 AC for one round on the caster\'s clock, no concentration; gone with the effect', () => {
    const data = sheet();
    expect(fifthEditionArmorClassBreakdown(data, mods(data, 'Shield')).terms).toContainEqual(expect.objectContaining({ label: 'Shield', amount: 5 }));
    expect(fifthEditionArmorClassBreakdown(data, mods(data, 'Shield')).total).toBe(17);
    expect(fifthEditionArmorClassBreakdown(data, mods(data)).total).toBe(12);
    expect(spell('Shield')).toMatchObject({ duration: { rounds: 1 } });
    expect(spell('Shield').concentration).toBeUndefined();
  });

  it('Invisibility: the invisible condition, up to 1 hour, concentration', () => {
    expect(spell('Invisibility')).toMatchObject({ concentration: true, duration: { rounds: 600 }, tone: 'beneficial', modifiers: [{ kind: 'condition', condition: 'invisible' }] });
  });

  it('Greater Invisibility: the invisible condition, up to 1 minute, concentration', () => {
    expect(spell('Greater Invisibility')).toMatchObject({ concentration: true, duration: { rounds: 10 }, tone: 'beneficial', modifiers: [{ kind: 'condition', condition: 'invisible' }] });
  });

  it('Blur: disadvantage on attack rolls against the creature, up to 1 minute, concentration', () => {
    const data = sheet();
    expect(labels(sheetRollReasons(data, { kind: 'attackAgainst' }, mods(data, 'Blur')))).toEqual(['Blur:dis']);
    expect(sheetRollReasons(data, { kind: 'attackAgainst' }, mods(data))).toEqual([]);
    expect(spell('Blur')).toMatchObject({ concentration: true, duration: { rounds: 10 } });
  });

  it('Enlarge/Reduce (enlarge): advantage on Strength checks and saves, 1d4 more on a weapon hit', () => {
    const data = sheet({ inventory: [{ name: 'Dagger', equipped: true }] });
    const m = mods(data, 'Enlarge/Reduce (enlarge)');
    expect(labels(sheetRollReasons(data, { kind: 'check', ability: 'str', skill: 'athletics' }, m))).toEqual(['Enlarge/Reduce:adv']);
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'str' }, m))).toEqual(['Enlarge/Reduce:adv']);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'dex' }, m)).toEqual([]);
    const [dagger] = deriveAttacks(data, m);
    expect(dagger.riders.map((r) => [r.name, r.type])).toEqual([['Enlarge/Reduce', null]]);
    expect(deriveAttacks(data, mods(data))[0].riders).toEqual([]);
    expect(spell('Enlarge/Reduce (enlarge)')).toMatchObject({ concentration: true, duration: { rounds: 10 }, tone: 'beneficial' });
  });

  it('Enlarge/Reduce (reduce): disadvantage on Strength checks and saves, no rider', () => {
    const data = sheet({ inventory: [{ name: 'Dagger', equipped: true }] });
    const m = mods(data, 'Enlarge/Reduce (reduce)');
    expect(labels(sheetRollReasons(data, { kind: 'check', ability: 'str' }, m))).toEqual(['Enlarge/Reduce:dis']);
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'str' }, m))).toEqual(['Enlarge/Reduce:dis']);
    expect(deriveAttacks(data, m)[0].riders).toEqual([]);
    expect(spell('Enlarge/Reduce (reduce)')).toMatchObject({ concentration: true, duration: { rounds: 10 }, tone: 'harmful' });
  });

  it('Sanctuary: a save before an attack or a harmful spell, over as its holder harms, 1 minute, no concentration', () => {
    expect(spell('Sanctuary')).toEqual({
      name: 'Sanctuary', source: { kind: 'spell', name: 'Sanctuary' }, duration: { rounds: 10 }, tone: 'beneficial',
      modifiers: [{ kind: 'ward', ability: 'wis', dc: 'spellDC', spells: true }], inState: { key: 'sanctuary', ends: ['harming'] },
    });
  });

  it('Spider Climb: a climbing speed equal to the walking speed, up to 1 hour, concentration', () => {
    const data = sheet();
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data, 'Spider Climb', 'Longstrider'))).toEqual([{ kind: 'climb', feet: 40, sources: ['Spider Climb'] }]);
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data))).toEqual([]);
    expect(spell('Spider Climb')).toMatchObject({ concentration: true, duration: { rounds: 600 } });
  });

  it('True Seeing: truesight 120 feet for 1 hour', () => {
    expect(strongestSense([spell('True Seeing')], 'truesight')).toBe(120);
    expect(strongestSense([], 'truesight')).toBe(0);
    expect(spell('True Seeing')).toMatchObject({ duration: { rounds: 600 } });
    expect(spell('True Seeing').concentration).toBeUndefined();
  });

  it('Fly: a flying speed of 60 feet, up to 10 minutes, concentration', () => {
    const data = sheet();
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data, 'Fly'))).toEqual([{ kind: 'fly', feet: 60, sources: ['Fly'] }]);
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data))).toEqual([]);
    expect(spell('Fly')).toMatchObject({ concentration: true, duration: { rounds: 100 } });
  });

  it('Foresight: advantage on attacks, checks and saves, disadvantage on attacks against it, 8 hours', () => {
    const data = sheet();
    const m = mods(data, 'Foresight');
    expect(labels(sheetRollReasons(data, { kind: 'attack' }, m))).toEqual(['Foresight:adv']);
    expect(labels(sheetRollReasons(data, { kind: 'check', ability: 'int', skill: 'arcana' }, m))).toEqual(['Foresight:adv']);
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'con' }, m))).toEqual(['Foresight:adv']);
    expect(labels(sheetRollReasons(data, { kind: 'attackAgainst' }, m))).toEqual(['Foresight:dis']);
    expect(sheetRollReasons(data, { kind: 'attack' }, mods(data))).toEqual([]);
    expect(spell('Foresight')).toMatchObject({ duration: { rounds: 4800 } });
    expect(spell('Foresight').concentration).toBeUndefined();
  });

  it('Beacon of Hope: advantage on Wisdom and death saving throws, up to 1 minute, concentration', () => {
    const data = sheet();
    const m = mods(data, 'Beacon of Hope');
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, m))).toEqual(['Beacon of Hope:adv']);
    expect(labels(sheetRollReasons(data, { kind: 'death' }, m))).toEqual(['Beacon of Hope:adv']);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'cha' }, m)).toEqual([]);
    expect(spell('Beacon of Hope')).toMatchObject({ concentration: true, duration: { rounds: 10 } });
  });

  it('Warding Bond: +1 AC and saves, resistance to every damage type, 1 hour', () => {
    const data = sheet();
    expect(fifthEditionArmorClassBreakdown(data, mods(data, 'Warding Bond')).terms).toContainEqual(expect.objectContaining({ label: 'Warding Bond', amount: 1 }));
    expect(fifthEditionSaveBreakdown(data, 'wisdom', mods(data, 'Warding Bond')).total).toBe(fifthEditionSaveBreakdown(data, 'wisdom', mods(data)).total + 1);
    for (const type of ['fire', 'slashing', 'psychic'] as const) expect(defendedDamage(data, [spell('Warding Bond')], 10, type).amount).toBe(5);
    expect(defendedDamage(data, [], 10, 'fire').amount).toBe(10);
    expect(spell('Warding Bond')).toMatchObject({ duration: { rounds: 600 } });
    expect(spell('Warding Bond').concentration).toBeUndefined();
  });

  it.each([
    ["Enhance Ability (Bear's Endurance)", 'con'],
    ["Enhance Ability (Bull's Strength)", 'str'],
    ["Enhance Ability (Cat's Grace)", 'dex'],
    ["Enhance Ability (Eagle's Splendor)", 'cha'],
    ["Enhance Ability (Fox's Cunning)", 'int'],
    ["Enhance Ability (Owl's Wisdom)", 'wis'],
  ] as const)('%s: advantage on %s checks only, up to 1 hour, concentration', (name, ability) => {
    const data = sheet();
    const m = mods(data, name);
    expect(labels(sheetRollReasons(data, { kind: 'check', ability }, m))).toEqual(['Enhance Ability:adv']);
    expect(sheetRollReasons(data, { kind: 'save', ability }, m)).toEqual([]);
    expect(sheetRollReasons(data, { kind: 'check', ability: ability === 'str' ? 'dex' : 'str' }, m)).toEqual([]);
    expect(sheetRollReasons(data, { kind: 'check', ability }, mods(data))).toEqual([]);
    expect(spell(name)).toMatchObject({ concentration: true, duration: { rounds: 600 }, source: { kind: 'spell', name: 'Enhance Ability' } });
  });

  it("Enhance Ability (Cat's Grace): initiative is a Dexterity check", () => {
    const data = sheet();
    expect(labels(sheetRollReasons(data, { kind: 'check', ability: 'dex', skill: 'initiative' }, mods(data, "Enhance Ability (Cat's Grace)")))).toEqual(['Enhance Ability:adv']);
  });

  it("Enhance Ability (Bear's Endurance): 2d6 temporary hit points", () => {
    expect(effectTempHp(spell("Enhance Ability (Bear's Endurance)"), sheet(), () => 3)).toBe(6);
  });

  it("Enhance Ability (Bull's Strength): carrying capacity doubled", () => {
    const data = sheet();
    expect(fifthEditionCarryingCapacity(data, 10, mods(data, "Enhance Ability (Bull's Strength)")).carry).toBe(2 * fifthEditionCarryingCapacity(data, 10, mods(data)).carry);
  });
});

describe('SRD features on modifiers the engine reads', () => {
  const listed = (classes: Array<{ name: string; level: number }>, ...features: string[]) => ({ ...sheet(), classes, featuresAndTraits: features.map((name) => ({ name })) });

  it('Feral Senses: from ranger 18, a line with each weapon attack about a target it cannot see', () => {
    const inventory = [{ name: 'Longsword', equipped: true }, { name: 'Longbow', equipped: true }];
    const at = (level: number) => {
      const data = { ...listed([{ name: 'Ranger', level }]), inventory };
      const m = collectModifiers({ sheet: data });
      return Object.fromEntries(deriveAttacks(data, m).filter((row) => row.name !== 'Unarmed Strike').map((row) => [row.name, attackNotes(row, m).prose]));
    };
    const line = "a target you can't see gives no disadvantage for not seeing it (Feral Senses)";
    expect(at(18)).toEqual({ Longsword: [line], Longbow: [line] });
    expect(at(17)).toEqual({ Longsword: [], Longbow: [] });
  });

  it('Dragon Wings: a flying speed equal to the walking speed, none in armor', () => {
    const data = listed([{ name: 'Sorcerer', level: 14 }], 'Dragon Wings', 'Fast Movement');
    expect(fifthEditionOtherSpeeds(data)).toEqual([{ kind: 'fly', feet: 30, sources: ['Dragon Wings'] }]);
    expect(fifthEditionOtherSpeeds({ ...data, inventory: [CHAIN_MAIL] })).toEqual([]);
    expect(fifthEditionOtherSpeeds(listed([{ name: 'Sorcerer', level: 14 }]))).toEqual([]);
  });

  it('Second-Story Work: a climbing speed equal to the walking speed', () => {
    expect(fifthEditionOtherSpeeds(listed([{ name: 'Rogue', level: 3 }], 'Second-Story Work'))).toEqual([{ kind: 'climb', feet: 30, sources: ['Second-Story Work'] }]);
    expect(fifthEditionOtherSpeeds(listed([{ name: 'Rogue', level: 3 }]))).toEqual([]);
  });

  it('Steel Will: advantage on saves against being frightened, read from "Defensive Tactics: Steel Will" too', () => {
    const data = listed([{ name: 'Ranger', level: 7 }], 'Steel Will');
    const m = collectModifiers({ sheet: data });
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, m, { vsFrightened: true }))).toEqual(['Steel Will:adv']);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, m, { vsFrightened: false })).toEqual([]);
    expect(mappingName('Defensive Tactics: Steel Will')).toBe('steel will');
    expect(resolveMapping({ kind: 'subclass', owner: 'Hunter', level: 7 }, 'Defensive Tactics: Steel Will', [])?.key).toBe('subclass:hunter:steel will');
  });
});
