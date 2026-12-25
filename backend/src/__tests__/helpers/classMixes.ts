// Added for Mistwarden on 2026-12-25.
/**
 * Mixes of classes and levels for the multiclassing property tests, and what the rules say of each.
 *
 * The numbers here are worked out from the text of SRD 5.1 ("Multiclassing", "Leveling Up", the class tables) and never by the
 * app's own rule functions: this file imports nothing, so a test that compares the two compares two workings.
 *
 * "Tinker" is an invented class that casts as `half-up` (half its levels, rounded up, from its 1st) and prepares its spells;
 * "Spell Knight" and "Rune Thief" are invented subclasses of the fighter and the rogue that cast as third casters. SRD 5.1 has none
 * of either kind.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE: frontend/src/test/classMixes.ts and backend/src/__tests__/helpers/classMixes.ts, byte for byte
 * (backend/src/validators/game-systems/__tests__/multiclassRules.test.ts).
 * ---------------------------------------------------------------------------
 */

export type MixAbility = 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
export type MixCaster = 'full' | 'half' | 'half-up' | 'third' | 'pact' | 'none';

export interface MixClass { name: string; level: number; subclass?: string }
/** The classes in the order they were taken: the first is the one the character began in. */
export type Mix = MixClass[];

interface ClassFacts {
  die: number;
  saves: [MixAbility, MixAbility];
  caster: MixCaster;
  ability?: MixAbility;
  /** What the class level counts for in the number of prepared spells; a class without it knows its spells or has none. */
  prepares?: 'full' | 'half';
  /** Multiclassing Prerequisites: every one of `all`, or one of `any`, at 13. */
  all?: MixAbility[];
  any?: MixAbility[];
  /** Multiclassing Proficiencies, and the skills a first level gives beside another class. */
  gains: string[];
  gainsSkill?: 'any' | 'list';
  /** "One musical instrument of your choice": a pick among the SRD's (Equipment, Tools). */
  gainsInstrument?: true;
}

const MARTIAL = ['Light armor', 'Medium armor', 'Shields', 'Simple weapons', 'Martial weapons'];

export const CLASS_FACTS: Readonly<Record<string, ClassFacts>> = {
  Barbarian: { die: 12, saves: ['strength', 'constitution'], caster: 'none', all: ['strength'], gains: ['Shields', 'Simple weapons', 'Martial weapons'] },
  Bard: { die: 8, saves: ['dexterity', 'charisma'], caster: 'full', ability: 'charisma', all: ['charisma'], gains: ['Light armor'], gainsSkill: 'any', gainsInstrument: true },
  Cleric: { die: 8, saves: ['wisdom', 'charisma'], caster: 'full', ability: 'wisdom', prepares: 'full', all: ['wisdom'], gains: ['Light armor', 'Medium armor', 'Shields'] },
  Druid: { die: 8, saves: ['intelligence', 'wisdom'], caster: 'full', ability: 'wisdom', prepares: 'full', all: ['wisdom'], gains: ['Light armor', 'Medium armor', 'Shields'] },
  Fighter: { die: 10, saves: ['strength', 'constitution'], caster: 'none', any: ['strength', 'dexterity'], gains: MARTIAL },
  Monk: { die: 8, saves: ['strength', 'dexterity'], caster: 'none', all: ['dexterity', 'wisdom'], gains: ['Simple weapons', 'Shortswords'] },
  Paladin: { die: 10, saves: ['wisdom', 'charisma'], caster: 'half', ability: 'charisma', prepares: 'half', all: ['strength', 'charisma'], gains: MARTIAL },
  Ranger: { die: 10, saves: ['strength', 'dexterity'], caster: 'half', ability: 'wisdom', all: ['dexterity', 'wisdom'], gains: MARTIAL, gainsSkill: 'list' },
  Rogue: { die: 8, saves: ['dexterity', 'intelligence'], caster: 'none', all: ['dexterity'], gains: ['Light armor', "Thieves' tools"], gainsSkill: 'list' },
  Sorcerer: { die: 6, saves: ['constitution', 'charisma'], caster: 'full', ability: 'charisma', all: ['charisma'], gains: [] },
  Warlock: { die: 8, saves: ['wisdom', 'charisma'], caster: 'pact', ability: 'charisma', all: ['charisma'], gains: ['Light armor', 'Simple weapons'] },
  Wizard: { die: 6, saves: ['intelligence', 'wisdom'], caster: 'full', ability: 'intelligence', prepares: 'full', all: ['intelligence'], gains: [] },
  Tinker: { die: 8, saves: ['constitution', 'intelligence'], caster: 'half-up', ability: 'intelligence', prepares: 'half', all: ['intelligence'], gains: ['Light armor', 'Shields'] },
};
/** SRD 5.1, Equipment, the Tools table: the musical instruments. */
export const SRD_INSTRUMENTS = ['Bagpipes', 'Drum', 'Dulcimer', 'Flute', 'Lute', 'Lyre', 'Horn', 'Pan flute', 'Shawm', 'Viol'];

export const CLASS_NAMES = Object.keys(CLASS_FACTS);

/** The invented subclasses that cast, both with Intelligence, from 3rd level. */
export const THIRD_CASTERS: Readonly<Record<string, string>> = { Fighter: 'Spell Knight', Rogue: 'Rune Thief' };

/** The abilities of every test character: six different modifiers but for Constitution's, so that a wrong ability shows. */
export const MIX_SCORES: Readonly<Record<MixAbility, number>> = { strength: 12, dexterity: 16, constitution: 14, intelligence: 18, wisdom: 10, charisma: 20 };
export const modifierOf = (score: number): number => Math.floor((score - 10) / 2);

// ---------------------------------------------------------------------------
// The mixes
// ---------------------------------------------------------------------------

/** Mulberry32: the same numbers on every run. */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const SINGLE_LEVELS = [1, 2, 3, 5, 11, 17, 20];
export const PAIR_SPLITS: ReadonlyArray<readonly [number, number]> = [[1, 1], [3, 2], [5, 5], [11, 5], [6, 14], [1, 19]];
export const RANDOM_MIXES = 300;

/** Paladin 2, Ranger 2, Fighter 3 and Rogue 3 with third-caster subclasses, and the nine others at 1st level: 19 levels in 13 classes. */
export const EXTREME: Mix = CLASS_NAMES.map((name) => {
  const level = ({ Paladin: 2, Ranger: 2, Fighter: 3, Rogue: 3 } as Record<string, number>)[name] ?? 1;
  return { name, level, ...(THIRD_CASTERS[name] && { subclass: THIRD_CASTERS[name] }) };
});

/**
 * Every single class at seven levels, every pair at six splits (which of the two comes first alternates), 300 random mixes of 3
 * to 13 classes, and the extreme one in three orders. Every second fighter and rogue of 3rd level or higher casts by its subclass.
 */
export function classMixes(): Mix[] {
  const random = seeded(20261225);
  let turn = 0;
  const entry = (name: string, level: number): MixClass => ({ name, level, ...(THIRD_CASTERS[name] && level >= 3 && turn++ % 2 === 0 && { subclass: THIRD_CASTERS[name] }) });
  const out: Mix[] = CLASS_NAMES.flatMap((name) => SINGLE_LEVELS.map((level) => [entry(name, level)]));
  let swap = false;
  CLASS_NAMES.forEach((a, i) => {
    for (const b of CLASS_NAMES.slice(i + 1)) {
      for (const [m, n] of PAIR_SPLITS) {
        out.push(swap ? [entry(b, m), entry(a, n)] : [entry(a, m), entry(b, n)]);
        swap = !swap;
      }
    }
  });
  for (let i = 0; i < RANDOM_MIXES; i++) {
    const names = shuffled(CLASS_NAMES, random).slice(0, 3 + (i % 11));
    const levels = names.map(() => 1);
    const total = names.length + Math.floor(random() * (21 - names.length));
    for (let n = names.length; n < total; n++) levels[Math.floor(random() * names.length)]++;
    out.push(names.map((name, k) => entry(name, levels[k])));
  }
  return [...out, EXTREME, [...EXTREME].reverse(), shuffled(EXTREME, random)];
}

export const mixName = (mix: Mix): string => mix.map((c) => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass})` : ''}`).join(' / ');

// ---------------------------------------------------------------------------
// What the rules say of a mix
// ---------------------------------------------------------------------------

export const totalLevelOf = (mix: Mix): number => mix.reduce((n, c) => n + c.level, 0);
export const levelOf = (mix: Mix, name: string): number => mix.find((c) => c.name === name)?.level ?? 0;
/** Character Advancement: +2, and one more at 5th, 9th, 13th and 17th character level. */
export const proficiencyOf = (mix: Mix): number => 2 + [5, 9, 13, 17].filter((from) => totalLevelOf(mix) >= from).length;
/** "1d10 at 5th level (2d10), 11th level (3d10), and 17th level (4d10)": by character level. */
export const cantripDiceOf = (mix: Mix): number => 1 + [5, 11, 17].filter((from) => totalLevelOf(mix) >= from).length;

/** Multiclass Spellcaster: Spell Slots per Spell Level, a digit for each spell level. It is each full caster's own table too. */
const SPELLCASTER_TABLE = [
  '2', '3', '42', '43', '432', '433', '4331', '4332', '43331', '43332', '433321', '433321', '4333211', '4333211', '43332111', '43332111',
  '433321111', '433331111', '433332111', '433332211',
];
const slotRow = (level: number): number[] => [...(level > 0 ? SPELLCASTER_TABLE[level - 1] : '').padEnd(9, '0')].map(Number);

/** How a class of the mix casts, with its subclass; `none` before it has the feature (paladin and ranger from 2nd level, third casters from 3rd). */
export function casterOf(c: MixClass): MixCaster {
  const kind = c.subclass && THIRD_CASTERS[c.name] === c.subclass ? 'third' : CLASS_FACTS[c.name].caster;
  if ((kind === 'half' && c.level < 2) || (kind === 'third' && c.level < 3)) return 'none';
  return kind;
}

export const abilityOf = (c: MixClass): MixAbility | undefined => (casterOf(c) === 'none' ? undefined : casterOf(c) === 'third' ? 'intelligence' : CLASS_FACTS[c.name].ability);

/** The class's own table, as a member of that class alone; the half and third casters' reach each row at two and three times its level. */
export function ownSlotsOf(c: MixClass): number[] {
  const kind = casterOf(c);
  if (kind === 'none' || kind === 'pact') return slotRow(0);
  return slotRow(kind === 'full' ? c.level : Math.ceil(c.level / (kind === 'third' ? 3 : 2)));
}

/** The slots of the Spellcasting feature. */
export function slotsOf(mix: Mix): number[] {
  const casters = mix.filter((c) => !['none', 'pact'].includes(casterOf(c)));
  if (casters.length === 1) return ownSlotsOf(casters[0]);
  let level = 0;
  for (const c of casters) {
    const kind = casterOf(c);
    if (kind === 'full') level += c.level;
    if (kind === 'half') level += Math.floor(c.level / 2);
    if (kind === 'half-up') level += Math.ceil(c.level / 2);
    if (kind === 'third') level += Math.floor(c.level / 3);
  }
  return slotRow(level);
}

/** The Warlock table's Spell Slots and Slot Level. */
export function pactOf(mix: Mix): { total: number; level: number } | null {
  const w = levelOf(mix, 'Warlock');
  return w === 0 ? null : { total: w >= 17 ? 4 : w >= 11 ? 3 : w >= 2 ? 2 : 1, level: Math.min(5, Math.ceil(w / 2)) };
}

/** The highest level of spell the class itself can know or prepare. */
export const topSpellOf = (c: MixClass): number => (casterOf(c) === 'pact' ? Math.min(5, Math.ceil(c.level / 2)) : ownSlotsOf(c).filter((n) => n > 0).length);

/** How many spells the class prepares, as if it were the character's only one; undefined for one that does not. */
export function preparedOf(c: MixClass): number | undefined {
  const { prepares, ability } = CLASS_FACTS[c.name];
  if (!prepares || casterOf(c) === 'none') return undefined;
  return Math.max(1, modifierOf(MIX_SCORES[ability!]) + (prepares === 'full' ? c.level : Math.floor(c.level / 2)));
}

/** The scores with the barbarian's 20th level: Strength and Constitution 4 higher, up to 24. */
export const scoresOf = (mix: Mix): Record<MixAbility, number> => {
  const raised = levelOf(mix, 'Barbarian') === 20 ? 4 : 0;
  return { ...MIX_SCORES, strength: MIX_SCORES.strength + raised, constitution: MIX_SCORES.constitution + raised };
};

/** Hit points with the fixed value at each level after the character's first, whose die counts whole; Draconic Resilience adds one for each sorcerer level (`draconic`). */
export function hitPointsOf(mix: Mix, draconic: boolean): number {
  const fixed = mix.reduce((n, c) => n + c.level * (CLASS_FACTS[c.name].die / 2 + 1), 0);
  const first = CLASS_FACTS[mix[0].name].die / 2 - 1;
  return fixed + first + totalLevelOf(mix) * modifierOf(scoresOf(mix).constitution) + (draconic ? levelOf(mix, 'Sorcerer') : 0);
}

/** The pool of hit dice by size: a paladin 5 / fighter 5 has ten d10. */
export function hitDiceOf(mix: Mix): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of mix) out[`d${CLASS_FACTS[c.name].die}`] = (out[`d${CLASS_FACTS[c.name].die}`] ?? 0) + c.level;
  return out;
}

/** Attacks with the Attack action: two with Extra Attack from any class or number of classes, more by the fighter level alone. */
export function attacksOf(mix: Mix): number {
  const fighter = levelOf(mix, 'Fighter');
  if (fighter >= 20) return 4;
  if (fighter >= 11) return 3;
  return ['Barbarian', 'Fighter', 'Monk', 'Paladin', 'Ranger'].some((name) => levelOf(mix, name) >= 5) ? 2 : 1;
}

/** Uses of Channel Divinity between rests: by the cleric level, and one for a paladin with an oath that has no more from there. */
export function channelDivinityOf(mix: Mix): number {
  const cleric = levelOf(mix, 'Cleric');
  return Math.max(cleric >= 18 ? 3 : cleric >= 6 ? 2 : cleric >= 2 ? 1 : 0, levelOf(mix, 'Paladin') >= 3 ? 1 : 0);
}

/** Armor Class without armor or shield: 10 + Dexterity, or the Unarmored Defense of the class that gave it first. */
export function unarmoredOf(mix: Mix): number {
  const scores = scoresOf(mix);
  const first = mix.find((c) => c.name === 'Barbarian' || c.name === 'Monk');
  const more = !first ? 0 : modifierOf(first.name === 'Monk' ? scores.wisdom : scores.constitution);
  return 10 + modifierOf(scores.dexterity) + Math.max(0, more);
}

/** The last of `steps` ([level, value]) the class level has reached; 0 before the first. */
const step = (level: number, steps: ReadonlyArray<readonly [number, number]>): number => steps.reduce((value, [from, to]) => (level >= from ? to : value), 0);

/** Numbers of the class tables, each by its own class's level alone; 0 for a class not held. */
export function classNumbersOf(mix: Mix) {
  const at = (name: string) => levelOf(mix, name);
  return {
    sneakAttackDice: Math.ceil(at('Rogue') / 2),
    martialArtsDie: step(at('Monk'), [[1, 4], [5, 6], [11, 8], [17, 10]]),
    unarmoredMovement: step(at('Monk'), [[2, 10], [6, 15], [10, 20], [14, 25], [18, 30]]),
    ki: at('Monk') >= 2 ? at('Monk') : 0,
    /** "Unlimited" at 20th level: nothing to count. */
    rages: at('Barbarian') >= 20 ? 0 : step(at('Barbarian'), [[1, 2], [3, 3], [6, 4], [12, 5], [17, 6]]),
    rageDamage: step(at('Barbarian'), [[1, 2], [9, 3], [16, 4]]),
    layOnHands: 5 * at('Paladin'),
    sorceryPoints: at('Sorcerer') >= 2 ? at('Sorcerer') : 0,
    bardicDie: step(at('Bard'), [[1, 6], [5, 8], [10, 10], [15, 12]]),
    songOfRestDie: step(at('Bard'), [[2, 6], [9, 8], [13, 10], [17, 12]]),
    actionSurge: step(at('Fighter'), [[2, 1], [17, 2]]),
    indomitable: step(at('Fighter'), [[9, 1], [13, 2], [17, 3]]),
    wildShape: at('Druid') >= 2 ? 2 : 0,
    wildShapeCr: step(at('Druid'), [[2, 0.25], [4, 0.5], [8, 1]]),
    invocations: step(at('Warlock'), [[2, 2], [5, 3], [7, 4], [9, 5], [12, 6], [15, 7], [18, 8]]),
    arcaneRecovery: Math.ceil(at('Wizard') / 2),
    destroyUndeadCr: step(at('Cleric'), [[5, 0.5], [8, 1], [11, 2], [14, 3], [17, 4]]),
  };
}

/** Whether a new class may be taken: the prerequisites of it and of every class held. */
export const mayTake = (name: string, held: readonly string[], scores: Readonly<Record<MixAbility, number>>): boolean => [name, ...held].every((n) => {
  const { all, any } = CLASS_FACTS[n];
  return (all ?? []).every((a) => scores[a] >= 13) && (!any || any.some((a) => scores[a] >= 13));
});

/** Character Advancement: the experience points each level begins at. */
export const EXPERIENCE = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

/** The sheet's fields that classes and levels decide, as these rules give them: what a level-up should have written, for the readers of a sheet. */
export function sheetByRule(mix: Mix): Record<string, unknown> {
  const scores = scoresOf(mix);
  const hp = hitPointsOf(mix, false);
  const caster = mix.find((c) => abilityOf(c));
  const pact = pactOf(mix);
  const ability = caster && abilityOf(caster)!;
  return {
    characterName: 'Mix', race: 'Human',
    class: mix.length === 1 ? mix[0].name : mix.map((c) => `${c.name} ${c.level}`).join(' / '),
    level: totalLevelOf(mix),
    proficiencyBonus: proficiencyOf(mix),
    classes: mix.map((c) => ({
      ...c, ...(c.name === 'Tinker' && { casting: { casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { ability: 'intelligence', level: 'half' } } }),
    })),
    stats: Object.fromEntries(Object.entries(scores).map(([a, score]) => [a, { score, modifier: modifierOf(score) }])),
    savingThrows: Object.fromEntries((Object.keys(scores) as MixAbility[]).map((a) => {
      const proficient = CLASS_FACTS[mix[0].name].saves.includes(a);
      return [a, { proficient, bonus: modifierOf(scores[a]) + (proficient ? proficiencyOf(mix) : 0) }];
    })),
    hp: { maximum: hp, current: hp, temporary: 0 },
    hitDice: mix.map((c) => ({ class: c.name, die: `d${CLASS_FACTS[c.name].die}`, maximum: c.level, remaining: c.level })),
    featuresAndTraits: [],
    ...(caster && {
      spellcasting: {
        class: caster.name, ability: ability![0].toUpperCase() + ability!.slice(1),
        slots: Object.fromEntries(slotsOf(mix).map((total, i) => [String(i + 1), { total, expended: 0 }])),
        ...(pact && { pactSlots: { ...pact, expended: 0 } }),
        // One spell of each class that casts, with the ability on the row where the class's name does not say it.
        spells: mix.filter((c) => abilityOf(c)).map((c) => ({
          name: `${c.name} spell`, level: 1, prepared: false, ritual: false, concentration: false, class: c.name,
          ...((c.name === 'Tinker' || casterOf(c) === 'third') && { ability: 'int' }),
        })),
      },
    }),
  };
}
