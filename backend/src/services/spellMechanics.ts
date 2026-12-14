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
 *   saveAbility  "make a Dexterity saving throw" → "dexterity" (the first named)
 *   attackType   "ranged spell attack" → "ranged", "melee spell attack" → "melee"
 *   healing      "regains hit points equal to 1d8 + your spellcasting ability modifier" → "1d8+mod",
 *                "regains 4d8 + 15 hit points" → "4d8+15", "regain 70 hit points" → "70"
 *   higherLevel  "increases by 1d6 for each slot level above 1st" → "1d6",
 *                "… by 1d8 for every two slot levels above …" → "1d8/2",
 *                "this spell's damage increases by 1d10 when you reach 5th level" → "cantrip:1d10";
 *                a healing spell's flat step too: "the healing increases by 10 for each slot level above 6th" → "10"
 */

import { spellCostKind } from '../utils/rules/fifthEdition';
import { SAVE_ABILITIES } from '../validators/spells';

export interface SpellMechanics {
  damage: string | null;
  saveAbility: string | null;
  attackType: 'melee' | 'ranged' | null;
  higherLevel: string | null;
  healing: string | null;
}


const DAMAGE_TYPES = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
const DICE = String.raw`\d+d\d+(?:\s*[+-]\s*\d+)?`;
const DAMAGE = new RegExp(String.raw`\b(${DICE})\s+(?:points\s+of\s+)?(${DAMAGE_TYPES})\s+damage\b`, 'gi');
const ABILITY = SAVE_ABILITIES.join('|');
const SAVE = new RegExp(String.raw`\b(${ABILITY})\s+saving\s+throw|saving\s+throw\s+of\s+(${ABILITY})\b`, 'i');
const ATTACK = /\b(melee|ranged)\s+spell\s+attack/i;
const PER_SLOT = new RegExp(String.raw`(?:increases?\s+by|roll\s+an\s+additional)\s+(${DICE})\s+for\s+(each|every\s+two)\s+(?:spell\s+)?slot\s+levels?\s+above`, 'i');
// Healing: "regains (a number of) hit points equal to 1d8 + your spellcasting ability modifier", "regains 4d8 + 15 hit points", "regain 70 hit points".
// A flat amount needs "hit points" in the plural, so "regains 1 hit point" (Goodberry, a ring's aura) is not a healing spell's roll.
const HEAL_VERB = String.raw`(?:regains?|restor(?:es|ing))`;
const HEAL_DICE = String.raw`(\d+d\d+)(?:\s*\+\s*(\d+))?(\s*\+\s*your\s+[a-z ]+?\s+modifier)?`;
const HEAL_EQUAL = new RegExp(String.raw`\b${HEAL_VERB}\s+(?:a\s+number\s+of\s+)?hit\s+points\s+equal\s+to\s+${HEAL_DICE}`, 'i');
const HEAL_ROLL = new RegExp(String.raw`\b${HEAL_VERB}\s+${HEAL_DICE}\s+hit\s+points\b`, 'i');
const HEAL_FLAT = new RegExp(String.raw`\b${HEAL_VERB}\s+(\d+)\s+hit\s+points\b`, 'i');
const HEAL_PER_SLOT = /(?:healing|amount\s+of\s+healing)\s+increases?\s+by\s+(\d+)\s+for\s+(each|every\s+two)\s+(?:spell\s+)?slot\s+levels?\s+above/i;
const CANTRIP = new RegExp(String.raw`increases\s+by\s+(${DICE})\s+when\s+you\s+reach\s+(?:5th\s+level|levels?\s+5\b)`, 'i');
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
  for (const m of body.matchAll(DAMAGE)) {
    const entry = `${dice(m[1]).toLowerCase()} ${m[2].toLowerCase()}`;
    if (!damages.includes(entry)) damages.push(entry);
  }
  const save = SAVE.exec(body);
  const slot = PER_SLOT.exec(higher) ?? PER_SLOT.exec(body);
  const cantrip = CANTRIP.exec(body) ?? CANTRIP.exec(higher);
  const healing = readHealing(body);
  const flatStep = healing ? HEAL_PER_SLOT.exec(higher) ?? HEAL_PER_SLOT.exec(body) : null;
  const perSlot = slot ? `${dice(slot[1]).toLowerCase()}${/two/i.test(slot[2]) ? '/2' : ''}` : flatStep && `${flatStep[1]}${/two/i.test(flatStep[2]) ? '/2' : ''}`;
  return {
    damage: damages.length ? damages.join('; ') : null,
    saveAbility: save ? (save[1] ?? save[2]).toLowerCase() : null,
    attackType: (ATTACK.exec(body)?.[1].toLowerCase() as SpellMechanics['attackType'] | undefined) ?? null,
    higherLevel: perSlot ?? (cantrip ? `cantrip:${dice(cantrip[1]).toLowerCase()}` : null),
    healing,
  };
}

type Explicit = Partial<Record<keyof SpellMechanics, string | null>>;

/**
 * A spell's fields with its mechanics filled in: each one left out read from
 * the description, and castingTimeKind always from its casting time (null
 * without one), so it can never disagree with it.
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
    castingTimeKind: spell.castingTime ? spellCostKind(spell.castingTime) : null,
  };
}

/**
 * What a stored spell lacks that its text gives: only columns now null, so a
 * value given or edited is kept. Empty when there is nothing to fill.
 */
export function missingSpellMechanics(row: SpellMechanicsRow): Partial<Record<keyof SpellMechanics | 'castingTimeKind', string>> {
  const read = parseSpellMechanics(row.description ?? '');
  const patch: Partial<Record<keyof SpellMechanics | 'castingTimeKind', string>> = {};
  for (const key of ['damage', 'saveAbility', 'attackType', 'higherLevel', 'healing'] as const) {
    if (row[key] === null && read[key] !== null) patch[key] = read[key]!;
  }
  if (row.castingTimeKind === null && row.castingTime) patch.castingTimeKind = spellCostKind(row.castingTime);
  return patch;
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
}
