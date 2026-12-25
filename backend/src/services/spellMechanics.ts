// Added for Mistwarden on 2026-12-11.
/**
 * A spell's mechanics, read from its own words, for the sheet to roll and
 * count with: the damage it deals, the saving throw it asks for, its spell
 * attack, how it grows above its level, and what casting it costs on a turn.
 *
 * Only plain phrases are read; anything else stays null, and a value given
 * outright (an import's, a GM's) is never replaced.
 *
 *   damage       "takes 8d6 fire damage" → "8d6 fire"; several, in order, joined by "; "
 *   saveAbility  "make a Dexterity saving throw" → "dexterity" (the first asked for)
 *   attackType   "ranged spell attack" → "ranged", "melee spell attack" → "melee"
 *   healing      "regains hit points equal to 1d8 + your spellcasting ability modifier" → "1d8+mod",
 *                "regains 4d8 + 15 hit points" → "4d8+15", "regain 70 hit points" → "70"
 *   higherLevel  "increases by 1d6 for each slot level above 1st" → "1d6",
 *                "… by 1d8 for every two slot levels above …" → "1d8/2",
 *                "this spell's damage increases by 1d10 when you reach 5th level" → "cantrip:1d10";
 *                a healing spell's flat step too: "the healing increases by 10 for each slot level above 6th" → "10"
 *
 * Added 2026-12-18 (A4): fields set only where the text gives them, absent otherwise, so a
 * reading without them has the shape it had before.
 *
 *   projectiles         "You create three glowing darts" → 3; each one its own spell attack where attackType is set
 *   projectilesPerSlot  "creates one more dart for each slot level above 1st" → 1 (only with projectiles)
 *   delayedDamage       "and 2d4 acid damage at the end of its next turn" → "2d4 acid", on a hit;
 *                       left out of damage, and grown by higherLevel like it
 *   missEffect          "On a miss, … half as much of the initial damage" → "half"
 *   hpPool              "Roll 5d8; the total is how many hit points of creatures this spell can affect" → "5d8";
 *                       grown by higherLevel ("roll an additional 2d8 for each slot level above 1st")
 *   saveEffect          "half as much damage on a successful one" → "half";
 *                       "must succeed on a … saving throw or take 1d8 radiant damage",
 *                       "On a failed save, the target takes 10d6 + 40 force damage" (and no half) → "none";
 *                       only with saveAbility. Absent keeps today's reading: half on a success.
 */

import { spellCostKind } from '../utils/rules/fifthEdition';
import { SAVE_ABILITIES, SAVE_EFFECTS } from '../validators/spells';

export interface SpellMechanics {
  damage: string | null;
  saveAbility: string | null;
  attackType: 'melee' | 'ranged' | null;
  higherLevel: string | null;
  healing: string | null;
  projectiles?: number;
  projectilesPerSlot?: number;
  delayedDamage?: string;
  missEffect?: 'half';
  hpPool?: string;
  saveEffect?: typeof SAVE_EFFECTS[number];
  noCastDamage?: true;
  damageAddsUp?: true;
  scaledDamage?: string;
}


const DAMAGE_TYPES = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
const DICE = String.raw`\d+d\d+(?:\s*[+-]\s*\d+)?`;
const DAMAGE = new RegExp(String.raw`\b(${DICE})\s+(?:points\s+of\s+)?(${DAMAGE_TYPES})\s+damage\b`, 'gi');
const ABILITY = SAVE_ABILITIES.join('|');
const SAVE = new RegExp(String.raw`\b(${ABILITY})\s+saving\s+throw|saving\s+throw\s+of\s+(${ABILITY})\b`, 'gi');
// What stands before a save the text names and does not ask for on casting: one it only changes ("advantage on Dexterity saving
// throws", "advantage on Strength, Dexterity, and Constitution saving throws", "makes all Wisdom saving throws with advantage"),
// or one a creature may spend its action on later (Irresistible Dance).
const NOT_ASKED = new RegExp(String.raw`(?:\b(?:dis)?advantage\s+on\s+(?:(?:${ABILITY})(?:\s+checks)?,?\s+(?:(?:and|or)\s+)?)*|\bmakes\s+all\s+|\bas\s+an\s+action,[^.]*\bcreature\s+makes\s+an?\s+)$`, 'i');
const ATTACK = /\b(melee|ranged)\s+spell\s+attack/i;
// A wall says it its own way: "increases by 1d8 for each level of higher spell slot" (Wall of Fire), or names a second damage's step
// before the "for each" (Wall of Ice: the first one is read, the damage as it appears).
const PER_SLOT = new RegExp(String.raw`(?:increases?\s+by|roll\s+an\s+additional)\s+(${DICE})(?:,\s+and\s+the\s+damage\b[^,.]*?\bincreases\s+by\s+${DICE},)?\s+for\s+(each|every\s+two)\s+(?:(?:spell\s+)?slot\s+levels?\s+above|level\s+of\s+higher\s+spell\s+slot)`, 'i');
// Healing: "regains (a number of) hit points equal to 1d8 + your spellcasting ability modifier", "regains 4d8 + 15 hit points", "regain 70 hit points".
// A flat amount needs "hit points" in the plural, so "regains 1 hit point" (Goodberry, a ring's aura) is not a healing spell's roll.
const HEAL_VERB = String.raw`(?:regains?|restor(?:es|ing))`;
const HEAL_DICE = String.raw`(\d+d\d+)(?:\s*\+\s*(\d+))?(\s*\+\s*your\s+[a-z ]+?\s+modifier)?`;
const HEAL_EQUAL = new RegExp(String.raw`\b${HEAL_VERB}\s+(?:a\s+number\s+of\s+)?hit\s+points\s+equal\s+to\s+${HEAL_DICE}`, 'i');
const HEAL_ROLL = new RegExp(String.raw`\b${HEAL_VERB}\s+${HEAL_DICE}\s+hit\s+points\b`, 'i');
const HEAL_FLAT = new RegExp(String.raw`\b${HEAL_VERB}\s+(\d+)\s+hit\s+points\b`, 'i');
const HEAL_PER_SLOT = /(?:healing|amount\s+of\s+healing)\s+increases?\s+by\s+(\d+)\s+for\s+(each|every\s+two)\s+(?:spell\s+)?slot\s+levels?\s+above/i;
const CANTRIP = new RegExp(String.raw`increases\s+by\s+(${DICE})\s+when\s+you\s+reach\s+(?:5th\s+level|levels?\s+5\b)`, 'i');
// Projectiles: "You create three glowing darts of magical force", "You create three rays of fire"; per slot, "one more dart", "one additional ray".
const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = Object.keys(COUNT_WORDS).join('|');
const PROJECTILE = 'dart|ray|beam|bolt|missile';
const PROJECTILES = new RegExp(String.raw`\bcreate\s+(${COUNT})\s+(?:[a-z-]+\s+){0,2}?(${PROJECTILE})s\b`, 'i');
const PROJECTILES_PER_SLOT = new RegExp(String.raw`\b(${COUNT})\s+(?:more|additional)\s+(${PROJECTILE})s?\s+for\s+each\s+(?:spell\s+)?slot\s+levels?\s+above`, 'i');
// Damage dealt later on a hit: "and 2d4 acid damage at the end of its next turn" (Acid Arrow).
const LATER = /^\s+at\s+the\s+end\s+of\s+its\s+next\s+turn/i;
// "On a miss, the arrow splashes the target with acid for half as much of the initial damage".
const MISS_HALF = /\bon\s+a\s+miss\b[^.]*\bhalf\s+as\s+much\b/i;
// A pool of hit points the spell affects, lowest first: "Roll 5d8; the total is how many hit points of creatures this spell can affect" (Sleep).
const HP_POOL = /\broll\s+(\d+d\d+)\s*[;,]\s*the\s+total\s+is\s+how\s+many\s+hit\s+points\s+of\s+creatures/i;
// A success halves: "or half as much damage on a successful one", "On a successful save, the creature takes half as much damage", "takes half damage".
const SAVE_HALF = /\bhalf\s+(?:as\s+much\s+)?damage\b[^.]*\bsuccessful\b|\bsuccessful\s+(?:save|one|saving\s+throw)\b[^.]*\bhalf\s+(?:as\s+much\s+)?damage\b/i;
// A success takes nothing: the damage is named only for a failure.
const SAVE_NONE = new RegExp(String.raw`\bsucceed\s+on\s+an?\s+(?:${ABILITY})\s+saving\s+throw\s+or\s+take\s+${DICE}\s+(?:points\s+of\s+)?(?:${DAMAGE_TYPES})\s+damage\b`
  + String.raw`|\bon\s+a\s+failed\s+save,\s+[^.]*?\btakes?\s+${DICE}\s+(?:points\s+of\s+)?(?:${DAMAGE_TYPES})\s+damage\b`, 'i');
/**
 * Where a stored description's higher-level paragraph starts, bold or not:
 * "At Higher Levels." (SRD 5.1), "Using a Higher-Level Spell Slot." or
 * "Cantrip Upgrade." (SRD 5.2). Capitals only, so prose that says "at higher
 * levels" in passing does not cut the description short.
 */
const HIGHER_LEVELS = /[*_]*\s*(?:At Higher Levels|Using a Higher-Level Spell Slot|Cantrip Upgrade)\.?\s*[*_]*/;

/** "1d8+mod", "4d8+15" or "70": the first hit-point gain the text gives, or null. */
function readHealing(body: string): string | null {
  const rolled = HEAL_EQUAL.exec(body) ?? HEAL_ROLL.exec(body);
  if (rolled) return `${rolled[1].toLowerCase()}${rolled[2] ? `+${rolled[2]}` : ''}${rolled[3] ? '+mod' : ''}`;
  return HEAL_FLAT.exec(body)?.[1] ?? null;
}

const plain = (text: string) => text.replace(/[*_`]/g, '').replace(/\s+/g, ' ');
const dice = (text: string) => text.replace(/\s+/g, '');

/**
 * The mechanics a spell's text gives. The higher-level text may come apart
 * (as Open5e sends it) or within the description, after "At Higher Levels.".
 */
export function parseSpellMechanics(description: string, higherLevelText?: string): SpellMechanics {
  let body = description ?? '';
  let higher = higherLevelText ?? '';
  if (!higherLevelText) {
    const at = HIGHER_LEVELS.exec(body);
    if (at) {
      higher = body.slice(at.index + at[0].length);
      body = body.slice(0, at.index);
    }
  }
  body = plain(body);
  higher = plain(higher);

  const damages: string[] = [];
  let delayedDamage: string | undefined;
  for (const m of body.matchAll(DAMAGE)) {
    const entry = `${dice(m[1]).toLowerCase()} ${m[2].toLowerCase()}`;
    if (LATER.test(body.slice(m.index + m[0].length))) delayedDamage ??= entry;
    else if (!damages.includes(entry)) damages.push(entry);
  }
  const save = [...body.matchAll(SAVE)].find((m) => !NOT_ASKED.test(body.slice(0, m.index)));
  const slot = PER_SLOT.exec(higher) ?? PER_SLOT.exec(body);
  const cantrip = CANTRIP.exec(body) ?? CANTRIP.exec(higher);
  const healing = readHealing(body);
  const flatStep = healing ? HEAL_PER_SLOT.exec(higher) ?? HEAL_PER_SLOT.exec(body) : null;
  const perSlot = slot ? `${dice(slot[1]).toLowerCase()}${/two/i.test(slot[2]) ? '/2' : ''}` : flatStep && `${flatStep[1]}${/two/i.test(flatStep[2]) ? '/2' : ''}`;
  const read: SpellMechanics = {
    damage: damages.length ? damages.join('; ') : null,
    saveAbility: save ? (save[1] ?? save[2]).toLowerCase() : null,
    attackType: (ATTACK.exec(body)?.[1].toLowerCase() as SpellMechanics['attackType'] | undefined) ?? null,
    higherLevel: perSlot ?? (cantrip ? `cantrip:${dice(cantrip[1]).toLowerCase()}` : null),
    healing,
  };
  const projectiles = PROJECTILES.exec(body);
  if (projectiles) {
    read.projectiles = COUNT_WORDS[projectiles[1].toLowerCase()];
    const more = PROJECTILES_PER_SLOT.exec(higher) ?? PROJECTILES_PER_SLOT.exec(body);
    if (more && more[2].toLowerCase() === projectiles[2].toLowerCase()) read.projectilesPerSlot = COUNT_WORDS[more[1].toLowerCase()];
  }
  if (delayedDamage) read.delayedDamage = delayedDamage;
  if (MISS_HALF.test(body)) read.missEffect = 'half';
  const pool = HP_POOL.exec(body);
  if (pool) read.hpPool = pool[1].toLowerCase();
  if (read.saveAbility) {
    if (SAVE_HALF.test(body)) read.saveEffect = 'half';
    else if (SAVE_NONE.test(body)) read.saveEffect = 'none';
  }
  return read;
}

/** The fields read from the text whose value is a number or a yes; every other one is text. */
type CountKey = 'projectiles' | 'projectilesPerSlot';
type FlagKey = 'noCastDamage' | 'damageAddsUp';
type Explicit = Partial<Record<Exclude<keyof SpellMechanics, CountKey | FlagKey>, string | null>> & Partial<Record<CountKey, number | null>> & Partial<Record<FlagKey, boolean | null>>;

/**
 * A spell's fields with its mechanics filled in: each one left out read from
 * the description (null where the text gives none), and castingTimeKind
 * always from its casting time (null without one), so it can never disagree with it.
 */
export function withSpellMechanics<T extends Explicit & { description?: string | null; castingTime?: string | null }>(spell: T) {
  const read = parseSpellMechanics(spell.description ?? '');
  return {
    ...spell,
    damage: spell.damage !== undefined ? spell.damage : read.damage,
    saveAbility: spell.saveAbility !== undefined ? spell.saveAbility : read.saveAbility,
    attackType: spell.attackType !== undefined ? spell.attackType : read.attackType,
    higherLevel: spell.higherLevel !== undefined ? spell.higherLevel : read.higherLevel,
    healing: spell.healing !== undefined ? spell.healing : read.healing,
    projectiles: spell.projectiles !== undefined ? spell.projectiles : read.projectiles ?? null,
    projectilesPerSlot: spell.projectilesPerSlot !== undefined ? spell.projectilesPerSlot : read.projectilesPerSlot ?? null,
    delayedDamage: spell.delayedDamage !== undefined ? spell.delayedDamage : read.delayedDamage ?? null,
    missEffect: spell.missEffect !== undefined ? spell.missEffect : read.missEffect ?? null,
    hpPool: spell.hpPool !== undefined ? spell.hpPool : read.hpPool ?? null,
    saveEffect: spell.saveEffect !== undefined ? spell.saveEffect : read.saveEffect ?? null,
    noCastDamage: spell.noCastDamage !== undefined ? spell.noCastDamage : read.noCastDamage ?? null,
    damageAddsUp: spell.damageAddsUp !== undefined ? spell.damageAddsUp : read.damageAddsUp ?? null,
    scaledDamage: spell.scaledDamage !== undefined ? spell.scaledDamage : read.scaledDamage ?? null,
    castingTimeKind: spell.castingTime ? spellCostKind(spell.castingTime) : null,
  };
}

const MECHANICS_KEYS = ['damage', 'saveAbility', 'attackType', 'higherLevel', 'healing', 'projectiles', 'projectilesPerSlot', 'delayedDamage', 'missEffect', 'hpPool', 'saveEffect', 'noCastDamage', 'damageAddsUp', 'scaledDamage'] as const satisfies ReadonlyArray<keyof SpellMechanics>;
export type SpellMechanicsPatch = Partial<Record<Exclude<keyof SpellMechanics, CountKey | FlagKey> | 'castingTimeKind', string>> & Partial<Record<CountKey, number>> & Partial<Record<FlagKey, boolean>>;

/**
 * What a stored spell lacks that its text gives: only columns now null, so a
 * value given or edited is kept. Empty when there is nothing to fill.
 *
 * One exception: a damage column holding exactly what the text was read as
 * before delayedDamage existed (Acid Arrow's "4d4 acid; 2d4 acid", the later
 * damage joined to the first) is read again when delayedDamage is filled, so
 * the later damage is not counted twice. Any other damage is kept.
 */
export function missingSpellMechanics(row: SpellMechanicsRow): SpellMechanicsPatch {
  const read = parseSpellMechanics(row.description ?? '');
  const patch: Record<string, string | number | boolean> = {};
  for (const key of MECHANICS_KEYS) {
    const value = read[key];
    if (row[key] === null && value !== null && value !== undefined) patch[key] = value;
  }
  if (patch.delayedDamage !== undefined && read.damage !== null && row.damage === `${read.damage}; ${read.delayedDamage}`) patch.damage = read.damage;
  if (row.castingTimeKind === null && row.castingTime) patch.castingTimeKind = spellCostKind(row.castingTime);
  return patch as SpellMechanicsPatch;
}

export interface SpellMechanicsRow {
  description: string | null;
  castingTime: string | null;
  damage: string | null;
  saveAbility: string | null;
  attackType: string | null;
  higherLevel: string | null;
  healing: string | null;
  castingTimeKind: string | null;
  /** Added 2026-12-18: a row without them (left unselected) is filled in none of them. */
  projectiles?: number | null;
  projectilesPerSlot?: number | null;
  delayedDamage?: string | null;
  missEffect?: string | null;
  hpPool?: string | null;
  saveEffect?: string | null;
  noCastDamage?: boolean | null;
  damageAddsUp?: boolean | null;
  scaledDamage?: string | null;
}
