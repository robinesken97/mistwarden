// Added for Mistwarden on 2026-12-11.
/**
 * A spell's mechanics, read from its own words, for the sheet to roll and
 * count with: the damage it deals, the saving throw it asks for, its spell
 * attack, how it grows above its level, and what casting it costs on a turn.
 *
 * Only plain phrases are read; anything else stays null, and a value given
 * outright (an import's, a GM's) is never replaced.
 *
 *   damage       "takes 8d6 fire damage" → "8d6 fire"; several, in order, joined by "; "; with no type named anywhere,
 *                "takes 5d4 damage of the type you chose" or "… on a failed save" → "5d4"
 *   saveAbility  "make a Dexterity saving throw" → "dexterity" (the first asked for)
 *   attackType   "ranged spell attack" → "ranged", "melee spell attack" → "melee"
 *   healing      "regains hit points equal to 1d8 + your spellcasting ability modifier" → "1d8+mod",
 *                "regains 4d8 + 15 hit points" → "4d8+15", "regain 70 hit points" → "70"
 *   higherLevel  "increases by 1d6 for each slot level above 1st" → "1d6",
 *                "… by 1d8 for every two slot levels above …" → "1d8/2",
 *                "this spell's damage increases by 1d10 when you reach 5th level" → "cantrip:1d10",
 *                "… by one die when you reach 5th level" → "cantrip:die",
 *                "using a 4th- or 5th-level spell slot, the damage increases to 5d4" → "steps:4=2d4" (from a 3d4 base);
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
 *                       only with saveAbility. Absent keeps today's reading: half on a success. No "none" where an amount
 *                       not hung on a failed save is named before those words: it is dealt whatever the save says.
 *
 * Added 2026-12-25 (7-B), absent where the text does not say so:
 *
 *   noCastDamage  the damage or healing is no part of casting: a rider on an attack, retaliation, a later action or turn;
 *                 absent where an amount is named before the words that say so (in doubt it rolls with the cast),
 *                 except for a weapon the spell makes
 *   damageAddsUp  "takes 4d6 fire damage and 4d6 radiant damage": several entries, one sum
 *   scaledDamage  which of several entries higherLevel grows: "the cold damage increases" → "cold",
 *                 "the damage increases" → "all"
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
// A second term of a type chosen from two, in the sentence of a typed first one: "…, as well as 2d6 cold or fire damage".
const CHOSEN_TYPE = new RegExp(String.raw`\b${DICE}\s+(?:${DAMAGE_TYPES})\s+damage,?\s+(?:as\s+well\s+as|and|plus)\s+(${DICE})\s+((?:${DAMAGE_TYPES})\s+or\s+(?:${DAMAGE_TYPES}))\s+damage\b`, 'i');
// Damage with no type of its own, read only where no typed damage is named.
const UNTYPED = new RegExp(String.raw`\btak(?:es?|ing)\s+(?:an\s+extra\s+)?(${DICE})\s+damage\s+(?:of\s+the\s+(?:chosen(?:\s+damage)?\s+type|type\s+you\s+chose|triggering\s+type)\b|on\s+a\s+failed\s+(?:save|saving\s+throw)\b)`, 'gi');
const SAVE = new RegExp(String.raw`\b(${ABILITY})\s+saving\s+throw|saving\s+throw\s+of\s+(${ABILITY})\b`, 'gi');
// What stands before a save the text names and does not ask for on casting: one it only changes ("advantage on Dexterity saving
// throws", "advantage on Strength, Dexterity, and Constitution saving throws", "makes all Wisdom saving throws with advantage"),
// or one a creature may spend its action on later (Irresistible Dance).
const NOT_ASKED = new RegExp(String.raw`(?:\b(?:dis)?advantage\s+on\s+(?:(?:${ABILITY})(?:\s+checks)?,?\s+(?:(?:and|or)\s+)?)*|\bmakes\s+all\s+|\byou\s+make\s+|\bas\s+an\s+action,[^.]*\bcreature\s+makes\s+an?\s+)$`, 'i');
const ATTACK = /\b(melee|ranged)\s+spell\s+attack/i;
// A wall says it its own way: "increases by 1d8 for each level of higher spell slot" (Wall of Fire), or names a second damage's step
// before the "for each" (Wall of Ice: the first one is read, the damage as it appears).
const PER_SLOT = new RegExp(String.raw`(?:increases?\s+by|roll\s+an\s+additional)\s+(${DICE})(?:,\s+and\s+the\s+damage\b[^,.]*?\bincreases\s+by\s+${DICE},)?,?\s+for\s+(each|every\s+two)\s+(?:(?:spell\s+)?slot\s+levels?\s+above|level\s+of\s+higher\s+spell\s+slot)`, 'i');
// Healing: "regains (a number of) hit points equal to 1d8 + your spellcasting ability modifier", "regains 4d8 + 15 hit points", "regain 70 hit points".
// A flat amount needs "hit points" in the plural, so "regains 1 hit point" (Goodberry, a ring's aura) is not a healing spell's roll.
const HEAL_VERB = String.raw`(?:regains?|restor(?:es?|ing))`;
const HEAL_DICE = String.raw`(\d+d\d+)(?:\s*\+\s*(\d+))?(\s*\+\s*your\s+[a-z ]+?\s+modifier)?`;
const HEAL_EQUAL = new RegExp(String.raw`\b${HEAL_VERB}\s+(?:a\s+number\s+of\s+)?hit\s+points\s+equal\s+to\s+${HEAL_DICE}`, 'i');
const HEAL_ROLL = new RegExp(String.raw`\b${HEAL_VERB}\s+${HEAL_DICE}\s+hit\s+points\b`, 'i');
const HEAL_FLAT = new RegExp(String.raw`\b${HEAL_VERB}\s+(\d+)\s+hit\s+points\b`, 'i');
const HEAL_PER_SLOT = /(?:healing|amount\s+of\s+healing)\s+increases?\s+by\s+(\d+)\s+for\s+(each|every\s+two)\s+(?:spell\s+)?slot\s+levels?\s+above/i;
const CANTRIP = new RegExp(String.raw`increases\s+by\s+(${DICE})\s+when\s+you\s+reach\s+(?:certain\s+levels:\s*)?(?:5th\s+level|levels?\s+5\b)`, 'i');
const CANTRIP_DIE = /\bincreases\s+by\s+one\s+die\s+when\s+you\s+reach\s+5th\s+level/i;
// A cantrip that names the total instead of the step: "At 5th level, … increases to 2d4" (a modifier added to it is no die more).
const CANTRIP_TOTAL = /\bat\s+5th\s+level,[^.]*?\bincreases\s+to\s+(\d+)d(\d+)(?!\d|\s*\+)/i;
// Uneven slot steps, each a total: "using a 6th- or 7th-level spell slot, the damage increases to 6d4".
const SLOT_TOTAL = /\b(\d)(?:st|nd|rd|th)\b[^.]{0,40}?\b(?:spell\s+slot|level\s+or\s+higher),\s+the\s+damage\s+increases\s+to\s+(\d+)d(\d+)/gi;
// Projectiles: "You create three glowing darts of magical force", "You create three rays of fire"; per slot, "one more dart", "one additional ray".
const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = Object.keys(COUNT_WORDS).join('|');
const PROJECTILE = 'dart|ray|beam|bolt|missile';
const PROJECTILES = new RegExp(String.raw`\bcreate\s+(${COUNT})\s+(?:[a-z-]+\s+){0,2}?(${PROJECTILE})s\b`, 'i');
const PROJECTILES_PER_SLOT = new RegExp(String.raw`\b(${COUNT})\s+(?:more|additional)\s+(${PROJECTILE})s?\s+for\s+each\s+(?:spell\s+)?slot\s+levels?\s+above`, 'i');
// Damage dealt later on a hit: "and 2d4 acid damage at the end of its next turn" (Acid Arrow).
const LATER = /^\s+at\s+the\s+end\s+of\s+(?:its|the\s+target['’]s)\s+next\s+turn/i;
// "On a miss, the arrow splashes the target with acid for half as much of the initial damage".
const MISS_HALF = /\bon\s+a\s+miss\b[^.]*\bhalf\s+as\s+much\b/i;
// A pool of hit points the spell affects, lowest first: "Roll 5d8; the total is how many hit points of creatures this spell can affect" (Sleep).
const HP_POOL = /\broll\s+(\d+d\d+)\s*[;,]\s*the\s+total\s+is\s+how\s+many\s+hit\s+points\s+of\s+creatures/i;
// A success halves: "or half as much damage on a successful one", "On a successful save, the creature takes half as much damage", "takes half damage".
// Also the halving that names who "succeeds on" the save and goes on to what the success spares.
const SAVE_HALF = /\bhalf\s+(?:as\s+much\s+)?damage\b[^.]*\bsuccessful\b|\b(?:successful\s+(?:save|one|saving\s+throw)|succeeds\s+on\s+(?:its|the|a|an)\s+(?:[a-z]+\s+)?(?:save|saving\s+throw))\b[^.]*\bhalf\s+(?:as\s+much\s+)?damage\b/i;
// A success takes nothing: the damage is named only for a failure.
// "or be <marked> … While <marked>, it takes" / "… A creature <marked> … takes": damage for those who failed.
const ONLY_THE_FAILED = String.raw`\bsaving\s+throw\s+or\s+be\s+([a-z]+ed)\b[\s\S]*?\b(?:while|a\s+creature)\s+\1\b[^.]*?\btakes?\s+${DICE}`;
const SAVE_NONE = new RegExp([
  String.raw`\bsucceed\s+on\s+an?\s+(?:${ABILITY})\s+saving\s+throw,?\s+or\s+(?:it\s+takes|take|be\s+[^.]*?\band\s+(?:then\s+)?takes?)\s+${DICE}\s+(?:points\s+of\s+)?(?:${DAMAGE_TYPES})\s+damage\b`,
  String.raw`\bon\s+a\s+(?:failed\s+save|failure),\s+[^.]*?\btakes?\s+${DICE}\s+(?:points\s+of\s+)?(?:${DAMAGE_TYPES})\s+damage\b`,
  String.raw`\bon\s+a\s+failed\s+save,\s+the\s+[a-z]+\s+strikes\s+the\s+target\b`,
  ONLY_THE_FAILED,
].join('|'), 'i');
// Damage or healing that casting does not roll.
const HARMS_OR_HEALS = String.raw`(?:attack|strike|deal|exhale|breathe|restore|regain|heal)`;
const NOT_ON_CAST = new RegExp([
  // A rider on attacks to come.
  String.raw`\bthe\s+(?:next|first)\s+time\s+you\s+(?:hit|make)\b`,
  String.raw`\byour\s+next\s+(?:melee\s+|ranged\s+)?weapon\s+attack\b`,
  String.raw`\b(?:your\s+(?:melee\s+)?weapon\s+attacks|weapon\s+attacks\s+made\s+with\s+it|you|that\s+attack)\s+deals?\s+an\s+extra\b`,
  String.raw`\bdeals\s+an\s+extra\s+${DICE}[^.]*\bwhen\s+it\s+hits\b`,
  String.raw`\bwhen\s+(?:you\s+hit\s+a\s+(?:target|creature)|a\s+target\s+is\s+hit)\b[^.]*\bweapon\s+attack\b[^.]*\btakes?\s+an\s+extra\b`,
  String.raw`\bmake\s+a\s+melee\s+attack\s+with\s+(?:a\s+weapon|it)\b`,
  // Retaliation, a trap, a price, a form, an illusion's later harm, a creature's own bite.
  String.raw`\b(?:whenever|when|if)\s+a\s+creature\b[^.]*\bhits\s+you\s+with\s+an?\s+(?:melee\s+)?attack\b`,
  String.raw`\bwhenever\s+a\s+creature\s+other\s+than\s+you\s+comes\s+within\b`,
  String.raw`\btaking\s+${DICE}\s+[a-z]+\s+damage\s+that\s+can['’]t\s+be\s+reduced\b`,
  String.raw`\byou\s+gain\s+the\s+following\s+benefits\b`,
  String.raw`\bcan\s+take\s+${DICE}\s+[a-z]+\s+damage\s+per\s+round\b`,
  String.raw`\bit\s+bites\b`,
  // Damage of the turns to come only: the words stand before any amount. "... and on each of your turns thereafter" begins with the cast.
  String.raw`\bon\s+each\s+of\s+your\s+turns\b(?!\s+thereafter)`,
  String.raw`\beach\s+round\s+on\s+your\s+turn\b`,
  String.raw`\bat\s+the\s+start\s+of\s+(?:each\s+of\s+)?(?:your|its|the\s+[a-z]+['’]s)\s+(?:next\s+)?turns?\b`,
  // Healing each time someone enters.
  String.raw`\buntil\s+the\s+spell\s+ends,\s+whenever\b[^.]*\bmoves\s+into\b`,
  ONLY_THE_FAILED,
  // A later action that attacks, breathes or heals. Moving an area or dismissing it is none (Flaming Sphere).
  String.raw`\byou\s+can\s+use\s+(?:an|a|your)\s+(?:bonus\s+)?action\s+to\s+(?:send|drain|exhale|breathe|make\s+(?:a|an|another)\s+(?:[a-z]+\s+){0,2}attack|create\s+a\b[^.]*?\b(?:cone|cube|line)|cause\b[^.]*?\bto\s+${HARMS_OR_HEALS})\b`,
  String.raw`\byou\s+can\s+cause\s+(?:it|the\s+[a-z]+)\s+to\s+${HARMS_OR_HEALS}\b`,
  String.raw`\bcan\s+use\s+(?:an|its)\s+action\s+to\s+(?:exhale|breathe)\b`,
].join('|'), 'i');
// A weapon the spell makes: rolled with its attacks, wherever the text names the damage.
const WEAPON_MADE = /\b(?:finesse|light|thrown)\s+propert(?:y|ies)\b/i;
// An amount named before the words that take damage away (no roll with the cast, nothing on a passed save) is dealt all the same.
// For the save, one whose own sentence hangs it on a failed one does not count (a summary in front of the full text).
const IF_FAILED = /\bon\s+a\s+(?:failed\s+(?:[a-z]+\s+)?(?:save|saving\s+throw)|failure)\b|\bsucceed\s+on\s+an?\s+[a-z]+\s+(?:save|saving\s+throw),?\s+or\b/i;
const AMOUNT = /\d+d\d+|\d+\s+hit\s+points\b/i;
const ONE_SUM = new RegExp(String.raw`\btakes?\s+${DICE}\s+(?:${DAMAGE_TYPES})\s+damage\s+and\s+${DICE}\s+(?:${DAMAGE_TYPES})\s+damage\b`, 'i');
const SCALED_ALL = /\bthe\s+damage\s+(?:\(both\s+initial\s+and\s+later\)\s+)?increases\b|\bboth\s+types\s+of\s+damage\s+increase|\bdamage\s+for\s+(?:both|each\s+of\s+its)\s+effects\b|\bspell['’]s\s+damage\s+increases\b/i;
const SCALED_TYPE = new RegExp(String.raw`\b(${DAMAGE_TYPES})\s+damage\s+(?:or\s+the\s+(${DAMAGE_TYPES})\s+damage\s+(?:\(your\s+choice\)\s+)?)?increases\b`, 'i');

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

/** The dice a total adds to the entry with the same die: 4d8 over "2d8 psychic" is "2d8"; null where it adds none. */
function diceMore(damages: string[], count: string, die: string): string | null {
  const base = damages.map((d) => new RegExp(`^(\\d+)d${die}(?!\\d)`).exec(d)).find(Boolean);
  const more = base ? Number(count) - Number(base[1]) : 0;
  return more > 0 ? `${more}d${die}` : null;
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
  const chosen = CHOSEN_TYPE.exec(body);
  if (chosen) damages.push(`${dice(chosen[1]).toLowerCase()} ${chosen[2].toLowerCase()}`);
  if (!damages.length) {
    for (const m of body.matchAll(UNTYPED)) if (!damages.includes(dice(m[1]).toLowerCase())) damages.push(dice(m[1]).toLowerCase());
  }
  const save = [...body.matchAll(SAVE)].find((m) => !NOT_ASKED.test(body.slice(0, m.index)));
  const slot = PER_SLOT.exec(higher) ?? PER_SLOT.exec(body);
  const cantrip = CANTRIP.exec(body) ?? CANTRIP.exec(higher);
  const healing = readHealing(body);
  const flatStep = healing ? HEAL_PER_SLOT.exec(higher) ?? HEAL_PER_SLOT.exec(body) : null;
  const perSlot = slot ? `${dice(slot[1]).toLowerCase()}${/two/i.test(slot[2]) ? '/2' : ''}` : flatStep && `${flatStep[1]}${/two/i.test(flatStep[2]) ? '/2' : ''}`;
  const text = `${body} ${higher}`;
  const steps = [...text.matchAll(SLOT_TOTAL)].flatMap((m) => {
    const more = diceMore(damages, m[2], m[3]);
    return more ? [`${m[1]}=${more}`] : [];
  });
  const total = CANTRIP_TOTAL.exec(text);
  const atFive = cantrip ? dice(cantrip[1]).toLowerCase() : CANTRIP_DIE.test(text) ? 'die' : total && diceMore(damages, total[1], total[2]);
  const read: SpellMechanics = {
    damage: damages.length ? damages.join('; ') : null,
    saveAbility: save ? (save[1] ?? save[2]).toLowerCase() : null,
    attackType: (ATTACK.exec(body)?.[1].toLowerCase() as SpellMechanics['attackType'] | undefined) ?? null,
    higherLevel: perSlot ?? (steps.length ? `steps:${steps.join(',')}` : atFive ? `cantrip:${atFive}` : null),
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
  if (damages.length || delayedDamage || healing) {
    const at = body.search(NOT_ON_CAST);
    const amount = body.search(AMOUNT);
    if (WEAPON_MADE.test(body) || (at >= 0 && (amount < 0 || at <= amount))) read.noCastDamage = true;
  }
  if (damages.length > 1) {
    if (chosen || ONE_SUM.test(body)) read.damageAddsUp = true;
    const typed = read.higherLevel ? SCALED_TYPE.exec(higher) : null;
    if (typed) read.scaledDamage = [typed[1], typed[2]].filter(Boolean).join(', ').toLowerCase();
    else if (read.higherLevel && SCALED_ALL.test(text)) read.scaledDamage = 'all';
  }
  if (read.saveAbility) {
    if (SAVE_HALF.test(body)) read.saveEffect = 'half';
    else {
      const at = body.search(SAVE_NONE);
      const regardless = body.slice(0, at).split(/(?<=[.!?])\s+/).some((sentence) => AMOUNT.test(sentence) && !IF_FAILED.test(sentence));
      if (at >= 0 && !regardless) read.saveEffect = 'none';
    }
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
