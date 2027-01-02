// Added for Mistwarden on 2026-12-12.
/**
 * The effect model (utils/rules/effects/model.ts) as zod schemas: what a
 * sheet may store as a feature's `effects` and an active effect's
 * `modifiers`. Mirrors the types; the blocks that already have a reader
 * (a level formula, a damage rider, a reroll rule) are checked by it, so the
 * limits live in one place.
 */

import { z } from 'zod';
import { sheetShortTextSchema as shortText } from './game-systems/sheetText';
import {
  ABILITY_KEYS,
  FEATURE_RECHARGES,
  isStateWhen,
  readDamageRider,
  readFeatureCost,
  readLevelFormula,
  readRerollRule,
  REROLL_ROLL_KINDS,
  type RerollRollKind,
  type AbilityKey,
  type FeatureRecharge,
} from '../utils/rules/fifthEdition';
import {
  ALLY_ACTS,
  CONTEXT_TAGS,
  DAMAGE_TYPES,
  DEFENSE_PIERCES,
  DICE_SIDES,
  EFFECT_CONDITIONS,
  FALL_MOMENT,
  TURN_MOMENTS,
  FEATURE_TEMP_HP_ON,
  EFFECT_SOURCE_KINDS,
  EFFECT_TONES,
  EFFECT_UNTIL,
  EFFECTS_PER_SOURCE_MAX,
  MADE_KINDS,
  MODIFIERS_PER_EFFECT_MAX,
  MOMENTS,
  PLACED_NEVER,
  PLACED_ZONES,
  PROFICIENCY_LEVELS,
  PROFICIENCY_WHATS,
  REACTION_ATTACKS,
  ROLL_SELECTOR_KINDS,
  SENSES,
  ATTACK_ONS,
  EXTRA_ATTACK_AFTER,
  ATTACK_IGNORES,
  KNACKS,
  HEAL_NOT_ON,
  HEAL_TARGETS,
  SAVE_ATTACK_BY,
  SAVE_ATTACK_SENSES,
  SAVE_ATTACK_SHAPES,
  SHEET_TAGS,
  STATE_ENDS,
  STATE_KEY,
  WEAPON_MARKS,
  CURE_CONDITIONS,
  ONCE_PER,
  SPEED_KINDS,
  SPEED_FACTORS,
  SITUATION_DOES,
  AURA_EFFECTS,
  AURA_REACHES,
  AURA_SAVE_CONDITIONS,
  AURA_WEAPON_DIE_SIDES,
  type AuraSaveCondition,
  type ChosenCost,
  type Effect,
  type Formula,
  type Modifier,
  type StatTarget,
  type Trigger,
  reservedSource,
} from '../utils/rules/effects/model';
import { LASTING_DICE, LASTING_ENDS, LASTING_RESULT_KEYS, LASTING_SPELLS } from '../utils/rules/effects/lasting';
import { BONUS_ACTION_MOVES, BONUS_ATTACKS, BONUS_EVENTS, WEAPON_PROPERTIES } from '../utils/rules/effects/bonusAttacks';
import { FORMULA_DEPTH_MAX } from '../utils/rules/effects/formula';
import { CREATURE_TYPES, PASSIVE_SKILLS } from '../utils/rules/fifthEdition';
import { LIST_SPELLS_MAX } from '../utils/featureEntries';
import { MOMENT_FEET_MAX, poisonClash } from '../utils/rules/effects/moments';
import { FEATURE_BLOCK_KEYS, FEATURE_KINDS } from '../utils/rules/effects/srdFeatures';
import { grows } from '../utils/chosenCost';
import { byHandFields } from './typedRoll';

/** A value a reader accepts, as the reader returns it; anything else is an issue. */
function fromReader<T>(reader: (raw: unknown) => T | undefined, what: string) {
  return z.unknown().transform((raw, ctx) => {
    const read = reader(raw);
    if (read === undefined) {
      ctx.addIssue({ code: 'custom', message: `Not a valid ${what}` });
      return z.NEVER;
    }
    return read;
  });
}

/** The schools of magic, as the library's spells name them in lower case. */
const SPELL_SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'] as const;
const creatureSize = z.enum(['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']);
const abilityKey = z.enum(ABILITY_KEYS as unknown as [AbilityKey, ...AbilityKey[]]);
const recharge = z.enum(FEATURE_RECHARGES as [FeatureRecharge, ...FeatureRecharge[]]);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);

/** A level formula's fields (rules/fifthEdition.ts LevelFormula); its reader ignores any other, this refuses them. */
const LEVEL_FORMULA_KEYS = ['class', 'times', 'divideUp', 'plus', 'fromLevel', 'steps'];
const levelFormula = fromReader((raw) => (!!raw && typeof raw === 'object' && Object.keys(raw).every((k) => LEVEL_FORMULA_KEYS.includes(k)) ? readLevelFormula(raw) : undefined), 'level formula');

/** A formula whose sums nest at most FORMULA_DEPTH_MAX deep, as formulaValue reads them: built level by level, so a deeper one is refused before it is walked. */
function formulaAt(depth: number): z.ZodType<Formula> {
  return z.union([
    whole(-999, 999),
    z.object({ ability: abilityKey, min: whole(-10, 30).optional() }).strict(),
    z.object({ best: z.array(abilityKey).min(2).max(6) }).strict(),
    z.object({ proficiency: z.literal(true), times: whole(1, 4).optional() }).strict(),
    z.object({ totalLevel: z.literal(true), times: whole(1, 10).optional(), divideUp: whole(1, 20).optional() }).strict(),
    ...(depth < FORMULA_DEPTH_MAX ? [z.object({ sum: z.array(formulaAt(depth + 1)).min(2).max(4) }).strict()] : []),
    levelFormula,
  ]) as unknown as z.ZodType<Formula>;
}
export const formulaSchema = formulaAt(0);

const diceFormula = z.object({ count: formulaSchema, sides: z.number().refine((n) => (DICE_SIDES as readonly number[]).includes(n), { message: `sides must be one of ${DICE_SIDES.join(', ')}` }) });

const damageType = z.enum(DAMAGE_TYPES);

/** A hook that opens a bonus action attack, shove or grapple (effects/bonusAttacks.ts BonusAttackHook). */
const weaponMatches = z.array(z.object({
  kind: z.enum(['unarmed', 'improvised']).optional(),
  names: z.array(shortText.min(1).max(60)).min(1).max(20).optional(),
  properties: z.array(z.enum(WEAPON_PROPERTIES)).min(1).max(5).optional(),
  hands: z.literal(1).optional(),
  melee: z.literal(true).optional(),
}).strict().refine((m) => Object.values(m).some((v) => v !== undefined), { message: 'A weapon is named by at least one field' })).min(1).max(4);
const bonusAttackHook = z.object({
  on: z.enum(BONUS_EVENTS),
  with: weaponMatches.optional(),
  list: shortText.min(1).max(40).optional(),
  from: shortText.min(1).max(100).optional(),
  unlock: z.discriminatedUnion('do', [
    z.object({
      do: z.literal('attack'), with: weaponMatches.optional(),
      dice: z.object({ count: whole(1, 4), sides: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)]) }).strict().optional(),
      type: damageType.optional(),
      straight: z.object({ damage: whole(1, 20) }).strict().optional(),
    }).strict(),
    z.object({ do: z.literal('shove'), straight: z.object({ push: z.literal(10) }).strict().optional() }).strict(),
    z.object({ do: z.literal('grapple') }).strict(),
  ]),
}).strict()
  .refine((h) => h.on === 'dash' || !('straight' in h.unlock && h.unlock.straight), { message: 'Only what the Dash action opens counts a straight walk' })
  .refine((h) => !h.with || ['meleeCritOrZero', 'attackAction', 'hit'].includes(h.on), { message: 'Only an attack is made with a weapon' })
  .refine((h) => !h.list || h.on === 'cast' || h.on === 'cantrip', { message: 'Only a spell is of a class\'s list' })
  .refine((h) => (h.on === 'spend') === !!h.from, { message: 'What is spent names what it is spent from, and nothing else does' });

const ABILITY = ABILITY_KEYS.join('|');
const STAT_TARGET = new RegExp(
  `^(ac|initiative|hpMax|hpMaxPerLevel|spellDC|spellAttack|carry|attunementMax|proficiencyBonus|passive\\.(${PASSIVE_SKILLS.join('|')})`
  + `|speed\\.(${SPEED_KINDS.join('|')})|(ability|score)\\.(${ABILITY})|(save|check)\\.(${ABILITY}|all)|skill\\.[A-Za-z]{1,40}`
  + `|(attack|damage)\\.(melee|ranged|spell|all))$`,
);
const statTarget = z.string().regex(STAT_TARGET, 'Not a stat an effect can change').transform((s) => s as StatTarget);
const stateKey = z.string().regex(STATE_KEY, 'A state key is a lower case letter, then up to 39 letters, digits or dashes');
const when = z.array(z.string().refine((tag) => ([...SHEET_TAGS, ...CONTEXT_TAGS] as readonly string[]).includes(tag) || isStateWhen(tag), { message: 'Not a condition a modifier can wait for' })).min(1).max(3);
/** The `when` of a modifier that can wait for states alone: no reader asks it anything else. */
const stateWhen = z.array(z.string().refine(isStateWhen, { message: 'This modifier can only wait for a state (state:<key>)' })).min(1).max(3).optional();
/** The `when` of a resistance or a bonus attack: states, or what the sheet itself says (rules/effects/evaluate.ts settles both). */
const sheetOrStateWhen = z.array(z.string().refine((tag) => (SHEET_TAGS as readonly string[]).includes(tag) || isStateWhen(tag), { message: 'This modifier can only wait for the sheet or a state (state:<key>)' })).min(1).max(3).optional();
const rollSelector = z.object({ kind: z.enum(ROLL_SELECTOR_KINDS), ability: abilityKey.optional(), skill: shortText.max(40).optional() });

/** Something that ends once two creatures are that far apart, or out of each other's sight (model.ts Apart). */
const apart = z.object({ feet: whole(5, 1000).optional(), outOfSight: z.literal(true).optional() }).strict().refine((a) => a.feet !== undefined || a.outOfSight, { message: 'Name a distance, or out of sight' });
/** A feature that asks others for a save (effects/saveAttack.ts, model.ts FeatureSaveAttack). */
const creatureTypes = z.array(shortText.min(1).max(40)).min(1).max(14).optional();
const saveAttack = z.object({
  kind: z.literal('saveAttack'),
  area: z.object({ shape: z.enum(SAVE_ATTACK_SHAPES), feet: whole(5, 500), widthFt: whole(5, 100).optional(), range: whole(5, 1000).optional() }).strict()
    .refine((a) => a.widthFt === undefined || a.shape === 'line', { message: 'Only a line has a width' })
    .refine((a) => a.range === undefined || a.shape === 'sphere', { message: 'Only a sphere is placed at a range' }).optional(),
  ability: abilityKey.optional(), by: z.enum(SAVE_ATTACK_BY).optional(),
  dc: z.union([formulaSchema, z.literal('spellDC')]), class: shortText.min(1).max(60).optional(),
  damage: z.object({ dice: diceFormula.strict(), amount: formulaSchema.optional(), type: damageType.optional() }).strict().optional(), half: z.literal(true).optional(),
  condition: z.object({
    gives: z.enum(EFFECT_CONDITIONS), rounds: whole(1, 14399), untilTurnEnd: z.literal(true).optional(), repeat: z.literal(true).optional(),
    endsApart: apart.optional(), extend: z.literal(true).optional(),
  }).strict().optional(),
  allies: z.literal(true).optional(), only: creatureTypes, notOn: creatureTypes, senses: z.enum(SAVE_ATTACK_SENSES).optional(), notCharmImmune: z.literal(true).optional(),
  immuneRounds: whole(1, 14400).optional(), action: z.enum(['action', 'bonus']), cost: fromReader(readFeatureCost, 'cost').optional(), atWill: z.literal(true).optional(),
  oncePerTarget: z.enum(ONCE_PER).optional(), marked: z.literal(true).optional(), toZero: z.literal(true).optional(), move: whole(5, 100).optional(),
  hinders: creatureTypes, passed: z.object({ modifiers: z.array(z.lazy(() => modifierSchema)).min(1).max(8), rounds: whole(1, 14399) }).strict().optional(),
}).strict()
  .refine((m) => !m.toZero || (m.damage !== undefined && !m.half), { message: 'A failure that takes a creature to 0 hit points leaves the damage to a success' })
  .refine((m) => !m.marked || m.area?.shape === 'one', { message: 'A mark is on one creature' })
  .refine((m) => (m.by === undefined) === (m.area !== undefined && m.ability !== undefined) && (m.by === undefined || (m.area === undefined && m.ability === undefined)), { message: 'A feature\'s save has an area and an ability, or what decides them' })
  .refine((m) => m.damage !== undefined || m.condition !== undefined || m.move !== undefined, { message: 'A feature\'s save deals damage, gives a condition or moves the creature' })
  .refine((m) => m.half === undefined || m.damage !== undefined, { message: 'Half is of its damage' })
  .refine((m) => m.class === undefined || m.dc === 'spellDC', { message: 'A class is named for its spell save DC' })
  .refine((m) => !(m.atWill && m.cost), { message: 'A feature at will costs nothing' })
  .refine((m) => !m.condition?.extend || m.area?.shape === 'one', { message: 'Only a feature against one creature is extended' })
  .refine((m) => !m.oncePerTarget || (m.area?.shape === 'one' && !m.condition?.extend), { message: 'Only a feature against one creature, not extended, is once per creature' });

/** A generic aura's grants (model.ts AuraGrants): at least one. */
const auraGrants = z.object({
  resist: z.array(damageType).min(1).max(DAMAGE_TYPES.length).optional(),
  fromSpells: z.literal(true).optional(),
  conditionImmunity: z.array(z.enum(EFFECT_CONDITIONS)).min(1).max(EFFECT_CONDITIONS.length).optional(),
  saveAdvantage: z.union([z.literal('all'), z.literal('spells'), z.array(z.enum(Object.keys(AURA_SAVE_CONDITIONS) as [AuraSaveCondition, ...AuraSaveCondition[]])).min(1).max(Object.keys(AURA_SAVE_CONDITIONS).length)]).optional(),
  healPrompt: z.object({ dice: diceFormula, action: z.enum(['action', 'bonus']) }).strict().optional(),
  weaponDie: z.object({
    dice: z.object({ count: whole(1, 10), sides: z.union(AURA_WEAPON_DIE_SIDES.map((n) => z.literal(n)) as unknown as [z.ZodLiteral<4>, z.ZodLiteral<6>, z.ZodLiteral<8>, z.ZodLiteral<10>, z.ZodLiteral<12>]) }).strict(),
    type: damageType,
  }).strict().optional(),
  zeroHpRegain: formulaSchema.optional(),
  hpMaxKept: z.literal(true).optional(), cover: z.literal('half').optional(),
  attackedAdvantage: z.union([z.literal(true), z.object({ melee: z.literal(true).optional(), notOwn: z.literal(true).optional() }).strict().refine((a) => !!a.melee || !!a.notOwn, { message: 'Name a limit, or write true' })]).optional(),
  attackOthersDisadvantage: z.literal(true).optional(),
  saveDisadvantage: z.union([z.literal('all'), z.array(abilityKey).min(1).max(ABILITY_KEYS.length), z.object({
    abilities: z.array(abilityKey).min(1).max(ABILITY_KEYS.length).optional(), ofHolder: z.literal(true).optional(), spells: z.literal(true).optional(), damage: z.array(damageType).min(1).max(DAMAGE_TYPES.length).optional(),
  }).strict().refine((d) => !!d.ofHolder || !!d.spells || !!d.damage, { message: 'Name a limit, or write the abilities alone' })]).optional(),
  initiative: formulaSchema.optional(),
  speed: z.union([z.literal(0), z.object({ turnStart: formulaSchema }).strict()]).optional(),
  turns: z.array(z.union([
    z.object({ at: z.enum(['turnStart', 'turnEnd']), tempHp: z.union([formulaSchema, diceFormula.strict()]) }).strict(),
    z.object({ at: z.enum(['turnStart', 'turnEnd']), damage: z.union([formulaSchema, diceFormula.strict()]), type: damageType }).strict(),
  ])).min(1).max(2).optional(),
  save: z.object({ ability: abilityKey, dc: z.union([formulaSchema, z.literal('spellDC')]), class: shortText.min(1).max(40).optional(), gives: z.enum(EFFECT_CONDITIONS), immuneRounds: whole(1, 14400).optional(), on: z.enum(['enter', 'both']).optional() }).strict().optional(),
  heard: z.literal(true).optional(),
  onlyIf: z.union([z.enum(EFFECT_CONDITIONS), z.object({ condition: z.enum(['charmed', 'frightened']), ofHolder: z.literal(true) }).strict()]).optional(),
  spares: z.object({ immuneTo: z.enum(EFFECT_CONDITIONS).optional(), unaware: z.literal(true).optional() }).strict().refine((s) => !!s.immuneTo || !!s.unaware, { message: 'Name whom it spares' }).optional(),
}).strict().refine((g) => !g.fromSpells || !!g.resist, { path: ['fromSpells'], message: 'Only a resistance is limited to spells' }).refine(({ heard: _only, onlyIf: _if, spares: _spares, ...g }) => Object.values(g).some((v) => v !== undefined), { message: 'A generic aura grants something' });

/** Only where another creature is attacked: there is nobody else to share it. */
const unlessShared = { unlessShared: z.literal(true).optional() };
/** What must hold for a reaction to be offered (model.ts ReactionNeeds). */
const reactionNeeds = {
  feet: whole(5, 1000).optional(), sees: z.literal(true).optional(), attack: z.enum(REACTION_ATTACKS).optional(), weapon: z.literal(true).optional(), shield: z.literal(true).optional(),
  wields: z.enum(WEAPON_PROPERTIES).optional(), costs: shortText.min(1).max(60).optional(), marked: z.literal(true).optional(),
};
/** Of a reaction to a hit, the holder's or another's (`allyHit`): whose it answers, and with `saves` a save that lets damage through. */
const hitOf = { on: z.enum(['hit', 'allyHit']), ...reactionNeeds, self: z.literal(true).optional() };
const savesToo = { saves: z.literal(true).optional() };
const ofTypes = { types: z.array(damageType).min(1).max(DAMAGE_TYPES.length).optional() };
const ofAlly = (r: { on: string; self?: true }) => !r.self || r.on === 'allyHit';
const SELF_OF_ALLY = { path: ['self'], error: 'self counts the holder in where another creature is hit' };

/** The longest an effect lasts in rounds: a year (Geas with a 7th-level slot). */
export const EFFECT_ROUNDS_MAX = 365 * 14400;
/** The feature that pays, or the names it goes by. */
const payer = z.union([shortText.min(1).max(60), z.array(shortText.min(1).max(60)).min(1).max(4)]);

const modifierUnion = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('bonus'), target: statTarget, amount: formulaSchema.optional(), dice: diceFormula.optional(), max: whole(1, 30).optional(), onWeapon: z.enum(WEAPON_MARKS).optional(), damageType: damageType.optional(), when: when.optional() })
    .refine((m) => m.amount !== undefined || m.dice !== undefined, { message: 'A bonus adds an amount, dice, or both' })
    .refine((m) => !m.damageType || /^damage\.(melee|ranged|all)$/.test(m.target), { path: ['damageType'], message: 'Only a bonus to weapon damage is of a damage type' })
    .refine((m) => !m.when?.includes('thrown') || (/^(attack|damage)\.all$/.test(m.target) && !m.dice), { path: ['when'], message: 'Only a number on every attack or damage roll is for thrown weapons' }),
  // Dice off a roll (Bane), a floor on the Armor Class (Barkskin), every speed scaled (Haste, Slow), an aura the map works out (Aura of Protection): evaluate.ts.
  z.object({ kind: z.literal('minusDice'), target: statTarget, dice: diceFormula, when: stateWhen }).strict(),
  z.object({ kind: z.literal('acFloor'), value: formulaSchema, when: stateWhen }).strict(),
  z.object({ kind: z.literal('speedScale'), factor: z.union(SPEED_FACTORS.map((f) => z.literal(f)) as unknown as [z.ZodLiteral<0>, z.ZodLiteral<0.5>, z.ZodLiteral<2>]), when: stateWhen }).strict(),
  // An area effect (Aura of Protection), or a generic aura's grants and reach (effects/aura.ts), never both.
  z.object({ kind: z.literal('aura'), feet: formulaSchema, effect: z.enum(AURA_EFFECTS).optional(), grants: auraGrants.optional(), reach: z.enum(AURA_REACHES).optional(), when: stateWhen }).strict()
    .refine((m) => (m.effect === undefined) !== (m.grants === undefined), { message: 'An aura gives an area effect or grants, not both' })
    .refine((m) => m.reach === undefined || m.grants !== undefined, { message: 'Only a generic aura (grants) names its reach' }),
  z.object({ kind: z.literal('hpMaxKept') }).strict(),
  z.object({ kind: z.literal('cover'), level: z.literal('half') }).strict(),
  // No reactions while it lasts (Confusion, Slow): services/reactions.ts reactionsBarred.
  z.object({ kind: z.literal('noReactions') }).strict(),
  z.object({ kind: z.literal('set'), target: statTarget, value: formulaSchema, plusAbility: abilityKey.optional(), ifHigher: z.literal(true).optional(), asWalk: z.literal(true).optional(), when: when.optional() })
    .refine((m) => !m.asWalk || /^speed\.(fly|swim|climb|burrow)$/.test(m.target), { message: 'asWalk is for a speed other than walking' }),
  z.object({ kind: z.literal('roll'), on: rollSelector, mode: z.enum(['adv', 'dis', 'fail', 'success', 'noAdv']), when: when.optional() }),
  z.object({ kind: z.literal('minRoll'), on: rollSelector, value: whole(2, 20).optional(), ofScore: abilityKey.optional(), when: when.optional() })
    .refine((m) => (m.value === undefined) !== (m.ofScore === undefined), { message: 'A floor is a die value or an ability score, not both' }),
  z.object({ kind: z.literal('resist'), damage: z.array(damageType).max(DAMAGE_TYPES.length), ofAncestry: z.literal(true).optional(), ofPick: z.literal(true).optional(), notMagicWeapons: z.literal(true).optional(), level: z.enum(['resistance', 'immunity', 'vulnerability']), nonmagical: z.literal(true).optional(), except: z.enum(['silvered', 'adamantine']).optional(), attacks: z.literal(true).optional(), fromSpells: z.literal(true).optional(), fromTraps: z.literal(true).optional(), when: sheetOrStateWhen })
    .refine((m) => m.damage.length > 0 || m.ofAncestry === true || m.ofPick === true, { path: ['damage'], message: 'A resistance names a damage type' }),
  z.object({ kind: z.literal('conditionImmunity'), conditions: z.array(shortText.min(1)).min(1).max(15), by: creatureTypes, suspends: z.literal(true).optional(), when: stateWhen }),
  // A save before an attack on its holder (Sanctuary): services/wards.ts.
  z.object({ kind: z.literal('ward'), ability: abilityKey, dc: z.union([formulaSchema, z.literal('spellDC')]), class: shortText.min(1).max(40).optional(), spells: z.literal(true).optional(), by: creatureTypes, immuneRounds: whole(1, 14400).optional(), when: stateWhen }).strict(),
  z.object({ kind: z.literal('condition'), condition: z.enum(EFFECT_CONDITIONS), sleep: z.literal(true).optional(), gone: z.literal(true).optional() }).strict(),
  z.object({ kind: z.literal('proficiency'), what: z.enum(PROFICIENCY_WHATS), key: shortText.min(1), level: z.enum(PROFICIENCY_LEVELS), when: stateWhen }),
  z.object({ kind: z.literal('sense'), sense: z.enum(SENSES), feet: whole(5, 300), normalInDark: z.literal(true).optional(), when: stateWhen }),
  z.object({
    kind: z.literal('spell'), spell: shortText.min(1).optional(), pick: z.object({ id: shortText.min(1).max(40), level: whole(0, 9), list: shortText.min(1).max(60).optional(), lists: z.array(shortText.min(1).max(60)).min(2).max(6).optional(), schools: z.array(z.enum(SPELL_SCHOOLS)).min(1).max(SPELL_SCHOOLS.length).optional(), names: z.array(shortText.min(1).max(120)).min(2).max(20).optional() }).strict().optional(),
    noSlot: z.literal(true), slotsToo: z.literal(true).optional(), ritualOnly: z.literal(true).optional(), inPlaceOf: shortText.min(1).max(80).optional(), level: whole(0, 9).optional(), minLevel: whole(1, 20).optional(), concentration: z.literal(true).optional(),
    uses: z.object({ max: formulaSchema, recharge }).optional(), cost: fromReader(readFeatureCost, 'cost').optional(), pactSlot: z.literal(true).optional(), ability: abilityKey.optional(), class: shortText.min(1).max(60).optional(),
  }).refine((m) => (m.spell === undefined) !== (m.pick === undefined), { message: 'An innate spell is named or picked, not both' })
    .refine((m) => !m.cost || !m.uses, { message: 'A cast takes a cost or uses, not both' }),
  z.object({ kind: z.literal('rider'), rider: fromReader(readDamageRider, 'damage rider'), when: stateWhen }),
  z.object({ kind: z.literal('reroll'), rule: fromReader(readRerollRule, 'reroll rule') }),
  // `on`: a feature's own, given on a rest, a rage's start, a turn's start or a Reckless Attack (effects/featureTempHp.ts).
  z.object({ kind: z.literal('tempHp'), amount: formulaSchema.optional(), dice: diceFormula.optional(), on: z.enum(FEATURE_TEMP_HP_ON).optional(), when: stateWhen, stays: z.literal(true).optional() })
    .refine((m) => !m.stays || m.on === undefined, { path: ['stays'], message: 'Only temporary hit points an effect gives can outlast it' })
    .refine((m) => m.amount !== undefined || m.dice !== undefined, { message: 'Temporary hit points are an amount, dice, or both' })
    // Given as an effect is put on, they are given once: no state is asked then.
    .refine((m) => !m.when || m.on !== undefined, { path: ['when'], message: 'Only temporary hit points given on a rest, a rage or a turn (on) can wait for a state' }),
  z.object({ kind: z.literal('absorb'), points: formulaSchema.optional(), stays: z.literal(true).optional(), refills: z.enum(['short', 'long']).optional() }).strict()
    .refine((m) => m.points !== undefined || (!m.stays && !m.refills), { path: ['points'], message: 'A feature\'s own pool has its own recharge' })
    .refine((m) => !m.refills || !!m.stays, { path: ['refills'], message: 'What is over with its last point is not refilled' }),
  // A feature's attack (effects/attacks.ts FeatureAttack): its die's sides may follow a class table, so both are formulas.
  z.object({
    kind: z.literal('attack'),
    attack: z.object({
      name: shortText.min(1).max(60),
      abilities: z.array(abilityKey).min(1).max(ABILITY_KEYS.length),
      casting: z.array(shortText.min(1).max(40)).min(1).max(20).optional(),
      die: z.object({ count: formulaSchema, sides: formulaSchema }),
      damageType,
      range: whole(5, 1000).optional(),
      properties: z.array(shortText.min(1).max(60)).max(8).optional(),
      monkWeapons: z.literal(true).optional(),
      wholeAction: z.literal(true).optional(),
      bonusAction: z.literal(true).optional(),
      when: z.array(z.enum(SHEET_TAGS)).min(1).max(SHEET_TAGS.length).optional(),
    }),
    when: stateWhen,
  }),
  // A feature that heals when it is used (effects/heal.ts): dice and a number, or points its user chooses.
  z.object({
    kind: z.literal('heal'), dice: diceFormula.optional(), amount: formulaSchema.optional(), points: z.union([z.literal('pool'), formulaSchema]).optional(),
    to: z.enum(HEAL_TARGETS), feet: whole(5, 1000).optional(), atMostHalf: z.literal(true).optional(),
    notOn: z.array(z.enum(HEAL_NOT_ON)).min(1).max(HEAL_NOT_ON.length).optional(), temp: z.literal(true).optional(), action: z.enum(['action', 'bonus']).optional(),
    cost: fromReader(readFeatureCost, 'cost').optional(), cure: z.union([whole(1, 100), z.literal('spell'), z.array(z.enum(CURE_CONDITIONS)).min(1).max(CURE_CONDITIONS.length)]).optional(),
    oncePerTarget: z.enum(ONCE_PER).optional(), atMost: z.union([whole(2, 20), formulaSchema]).optional(), hitDice: z.literal(true).optional(), kit: z.literal(true).optional(),
    gives: z.object({
      name: shortText.min(1).max(100).optional(), modifiers: z.array(z.lazy(() => modifierSchema)).min(1).max(8), duration: z.lazy(() => duration),
      state: stateKey.optional(), single: z.literal(true).optional(), once: z.lazy(() => onceRolls), whileRage: z.literal(true).optional(), userTempHp: formulaSchema.optional(),
    }).strict().optional(),
    free: z.literal(true).optional(), others: z.literal(true).optional(),
  }).strict()
    .refine((m) => !m.gives || [m.points, m.dice, m.amount, m.cure, m.temp, m.notOn, m.atMostHalf, m.hitDice].every((v) => v === undefined), { path: ['gives'], message: 'What gives an effect heals nothing beside it' })
    .refine((m) => !m.free || (!m.cost && m.points !== 'pool'), { path: ['free'], message: 'A use that costs something is not free' })
    .refine((m) => !m.others || m.to !== 'self', { path: ['others'], message: 'Its user alone is no other creature' })
    .refine((m) => (m.points === undefined) !== (m.dice === undefined && m.amount === undefined) || ((!!m.gives || Array.isArray(m.cure) || m.cure === 'spell') && m.points === undefined), { message: 'A healing is an amount, dice, or points to choose from' })
    .refine((m) => m.points !== undefined || typeof m.cure !== 'number', { message: 'Only chosen points end a disease' })
    .refine((m) => (m.to === 'several' && m.points === undefined) === (m.atMost !== undefined), { path: ['atMost'], message: 'An amount for several creatures says for how many, and nothing else does' })
    .refine((m) => !m.hitDice || m.points === undefined, { path: ['hitDice'], message: 'Hit Dice go on top of an amount, not of chosen points' })
    .refine((m) => !m.oncePerTarget || m.to !== 'several' || m.points === undefined, { path: ['oncePerTarget'], message: 'Points shared out are not once per creature' }),
  saveAttack,
  // A rest hook (effects/rest.ts): extra healing, points back, slots back by an action, a Hit Die's least.
  z.object({
    kind: z.literal('rest'),
    hook: z.discriminatedUnion('do', [
      z.object({ do: z.literal('heal'), die: z.object({ count: formulaSchema, sides: formulaSchema }).strict() }).strict(),
      z.object({ do: z.literal('regain'), pool: z.union([shortText.min(1).max(60), z.array(shortText.min(1).max(60)).min(1).max(4)]), amount: formulaSchema }).strict(),
      z.object({ do: z.literal('slots'), budget: z.union([formulaSchema, z.literal('all')]), maxLevel: whole(1, 9), only: z.literal('pact').optional() }).strict(),
      z.object({ do: z.literal('hitDie'), minCon: whole(1, 4) }).strict(),
    ]),
  }),
  // A feature's turn hook (effects/turn.ts): hit points at the turn start, points back at initiative, the rage's end, a line at the combat's start.
  z.object({
    kind: z.literal('turn'),
    hook: z.discriminatedUnion('do', [
      z.object({ at: z.literal('turnStart'), do: z.literal('heal'), amount: formulaSchema.optional(), dice: diceFormula.strict().optional(), atMostHalf: z.literal(true).optional() }).strict()
        .refine((h) => h.amount !== undefined || h.dice !== undefined, { message: 'A healing is an amount, dice, or both' }),
      z.object({ at: z.literal('initiative'), do: z.literal('regain'), pool: z.union([shortText.min(1).max(60), z.array(shortText.min(1).max(60)).min(1).max(4)]), amount: formulaSchema }).strict(),
      z.object({ at: z.literal('turnEnd'), do: z.literal('rage'), persistent: z.literal(true).optional() }).strict(),
      z.object({ at: z.literal('combatStart'), do: z.literal('prompt'), text: shortText.min(1) }).strict(),
    ]),
    when: stateWhen,
  }),
  // A feature's kill hook (effects/kill.ts): temporary hit points when the holder reduces a creature to 0 hit points.
  z.object({
    kind: z.literal('kill'),
    hook: z.object({ do: z.literal('tempHp'), amount: formulaSchema, min: whole(0, 99).optional(), hostile: z.literal(true).optional() }).strict(),
  }).strict(),
  // What a feature changes of opportunity attacks (model.ts OpportunityRule).
  z.object({
    kind: z.literal('opportunity'),
    rule: z.discriminatedUnion('do', [
      z.object({ do: z.literal('ignoreDisengage') }).strict(),
      z.object({ do: z.literal('onEnter'), wields: z.union([z.enum(WEAPON_PROPERTIES), z.array(shortText.min(1).max(60)).min(1).max(10)]) }).strict(),
      z.object({ do: z.literal('onMove') }).strict(),
      z.object({ do: z.literal('spell') }).strict(),
      z.object({ do: z.literal('notFromAttacked') }).strict(),
      z.object({ do: z.literal('hindered') }).strict(),
    ]),
    when: stateWhen,
  }).strict(),
  z.object({ kind: z.literal('reach'), feet: whole(5, 30), ownTurn: z.literal(true).optional(), when: stateWhen }).strict(),
  // A reaction (effects/reactions.ts, model.ts ReactionHook): what it does at its moment, and what must hold for it to be offered.
  z.object({
    kind: z.literal('reaction'),
    reaction: z.discriminatedUnion('do', [
      z.object({ on: z.enum(['castSpell', 'allyAttacked', 'attacked', 'damaged', 'attackOver', 'foeHit', 'saveAsked']), do: z.literal('attack'), minSize: creatureSize.optional(), keptBy: shortText.min(1).max(60).optional(), afterMiss: shortText.min(1).max(60).optional(), ...reactionNeeds, ...unlessShared }).strict()
        .refine((r) => !r.unlessShared || r.on === 'allyAttacked', { error: 'unlessShared is for an attack on another creature' })
        .refine((r) => !r.minSize || r.on === 'attackOver', { path: ['minSize'], error: 'minSize is for who attacked the holder' })
        .refine((r) => !r.afterMiss || (r.on === 'attackOver' && !r.costs), { path: ['afterMiss'], error: 'afterMiss is for an attack that is over, as part of a reaction already taken' })
        .refine((r) => !r.keptBy || r.on === 'damaged', { path: ['keptBy'], error: 'keptBy is for damage to the holder' })
        .refine((r) => !r.marked || r.on !== 'foeHit', { path: ['marked'], error: 'marked is for who set the reaction off by acting' }),
      z.object({ on: z.literal(FALL_MOMENT), do: z.literal('soften'), amount: formulaSchema, ...reactionNeeds }).strict(),
      z.object({ on: z.literal(FALL_MOMENT), do: z.literal('float'), creatures: whole(1, 20), ...reactionNeeds, feet: whole(5, 1000) }).strict(),
      z.object({ on: z.literal('attacked'), do: z.literal('d20'), free: z.literal(true).optional(), ...reactionNeeds }).strict(),
      z.discriminatedUnion('to', [
        z.object({ on: z.literal('attacked'), do: z.literal('divert'), to: z.literal('cover'), ...reactionNeeds }).strict(),
        z.object({ on: z.literal('allyAttacked'), do: z.literal('divert'), to: z.literal('holder'), free: z.literal(true).optional(), ...reactionNeeds }).strict(),
        z.object({ on: z.literal('attacked'), do: z.literal('divert'), to: z.literal('nearest'), ability: abilityKey, dc: abilityKey.optional(), immuneTo: z.enum(['charmed', 'frightened']).optional(), oncePerTarget: z.enum(ONCE_PER).optional(), ...reactionNeeds }).strict(),
      ]),
      z.object({ on: z.literal('missed'), do: z.literal('redirect'), ...reactionNeeds }).strict(),
      z.object({ on: z.literal('turnEnd'), do: z.literal('move'), ...reactionNeeds, feet: whole(5, 1000) }).strict(),
      z.object({ on: z.literal('saved'), do: z.literal('evade'), ...reactionNeeds }).strict(),
      z.object({ on: z.enum(['saveFailed', 'allySaveFailed']), do: z.literal('plus'), amount: formulaSchema.optional(), dice: diceFormula.optional(), free: z.literal(true).optional(), ...reactionNeeds }).strict()
        .refine((r) => (r.amount === undefined) !== (r.dice === undefined), { error: 'More on the save is an amount or dice, one of them' })
        .refine((r) => !r.free || !!r.costs, { path: ['free'], error: 'free costs a use' }),
      z.object({ do: z.literal('ac'), amount: formulaSchema.refine((a) => typeof a !== 'number' || (a >= 1 && a <= 10), { error: 'From 1 to 10' }).optional(), dice: diceFormula.optional(), rounds: whole(1, 10).optional(), orHalve: z.literal(true).optional(), onMiss: z.literal(true).optional(), ...hitOf }).strict()
        .refine((r) => !r.onMiss || !!r.costs, { error: 'onMiss says when its cost is taken' })
        .refine((r) => (r.amount === undefined) !== (r.dice === undefined), { error: 'More Armor Class is an amount or dice, one of them' })
        .refine((r) => r.rounds === undefined || (r.on === 'hit' && r.amount !== undefined), { path: ['rounds'], error: 'Only an amount for the holder lasts' })
        .refine(ofAlly, SELF_OF_ALLY),
      z.object({ do: z.literal('halve'), ...hitOf, ...savesToo, ...ofTypes }).strict().refine(ofAlly, SELF_OF_ALLY),
      z.discriminatedUnion('on', [
        z.object({ on: z.literal('hit'), do: z.literal('reroll'), ...reactionNeeds }).strict(),
        z.object({ on: z.enum(['saveFailed', 'allySaveFailed']), do: z.literal('reroll'), natural1: z.literal(true).optional(), free: z.literal(true).optional(), ...reactionNeeds }).strict()
          .refine((r) => !r.free || !!r.costs, { path: ['free'], error: 'free costs a use' }),
      ]),
      z.object({ on: z.literal('hit'), do: z.literal('none'), ends: stateKey.optional(), ...reactionNeeds, ...savesToo }).strict(),
      z.object({ do: z.literal('reduce'), amount: formulaSchema.optional(), dice: diceFormula.optional(), die: levelFormula.optional(), perSlotLevel: whole(1, 20).optional(), back: z.object({ type: damageType, with: shortText.min(1).max(60) }).strict().optional(), ...hitOf, ...savesToo, ...ofTypes }).strict()
        .refine((r) => r.amount !== undefined || r.dice !== undefined || r.perSlotLevel !== undefined, { error: 'A reduction needs dice or an amount' })
        .refine((r) => !r.die || !!r.dice, { path: ['die'], error: 'die gives the dice their sides' })
        .refine((r) => r.perSlotLevel === undefined || r.costs === undefined, { path: ['costs'], error: 'A slot is what it costs' })
        .refine(ofAlly, SELF_OF_ALLY),
      z.object({ on: z.literal('hit'), do: z.literal('miss'), die: z.object({ sides: diceFormula.shape.sides, min: whole(2, 20) }).strict().refine((d) => d.min <= d.sides, { error: 'The die never shows that' }).optional(), ...reactionNeeds }).strict(),
      z.object({ on: z.literal('allyHit'), do: z.literal('instead'), whole: z.literal(true).optional(), half: z.literal(true).optional(), ...reactionNeeds, ...savesToo }).strict()
        .refine((r) => !r.whole || !r.half, { error: 'All of the damage or half of it' }),
      z.object({ on: z.literal('allyHit'), do: z.enum(['normal', 'elsewhere']), ...reactionNeeds, self: z.literal(true).optional() }).strict()
        .refine((r) => r.do !== 'elsewhere' || r.feet !== undefined, { path: ['feet'], error: 'How near the creature hit in its place stands' }),
      z.discriminatedUnion('on', [
        z.object({ on: z.literal('damaged'), do: z.literal('damage'), amount: z.union([formulaSchema, z.literal('same')]), type: damageType, ...reactionNeeds }).strict(),
        z.object({ on: z.literal('savePassed'), do: z.literal('damage'), abilities: z.array(abilityKey).min(1).max(6), dice: diceFormula.optional(), amount: formulaSchema.optional(), type: damageType, ...reactionNeeds }).strict()
          .refine((r) => r.dice !== undefined || r.amount !== undefined, { error: 'Damage needs dice or an amount' }),
      ]),
      z.object({ on: z.literal('castSpell'), do: z.literal('counter'), level: whole(0, 9), ...reactionNeeds }).strict(),
      z.object({ on: z.enum(['allyAttacked', 'attacked']), do: z.literal('disadvantage'), ...reactionNeeds, ...unlessShared, toAttacker: z.literal(true).optional() }).strict()
        .refine((r) => (!r.unlessShared && !r.toAttacker) || r.on === 'allyAttacked', { error: 'unlessShared and toAttacker are for an attack on another creature' }),
      // Four shapes of one `do`, told apart by `on`.
      z.discriminatedUnion('on', [
        z.object({ on: z.literal('castSpell'), do: z.literal('save'), ability: z.union([abilityKey, z.literal('casting')]), dc: abilityKey.optional(), alone: z.literal(true).optional(), spares: z.literal(true).optional(), ...reactionNeeds }).strict(),
        z.object({ on: z.literal('savePassed'), do: z.literal('save'), ability: abilityKey, dc: abilityKey.optional(), gives: z.array(z.enum(['charmed', 'frightened'])).min(1).max(2), atAsker: z.literal(true).optional(), ...reactionNeeds }).strict(),
        z.object({ on: z.enum(['damaged', 'allyDamaged']), do: z.literal('save'), ability: abilityKey, dice: diceFormula.optional(), amount: z.union([formulaSchema, z.literal('same')]).optional(), type: damageType, dc: abilityKey.optional(), perSlot: whole(1, 10).optional(), half: z.literal(true).optional(), ...reactionNeeds, ...savesToo }).strict()
          .refine((r) => r.dice !== undefined || r.amount !== undefined, { error: 'Damage needs dice or an amount' })
          .refine((r) => !r.saves || r.on === 'allyDamaged', { path: ['saves'], error: 'Damage to the holder counts from a save too' }),
        z.object({
          on: z.enum(TURN_MOMENTS), do: z.literal('save'), ability: abilityKey, dc: abilityKey.optional(), dice: diceFormula.optional(), die: levelFormula.optional(), type: damageType.optional(),
          gives: z.array(z.enum(EFFECT_CONDITIONS)).min(1).max(4).optional(), stops: z.literal(true).optional(), move: whole(5, 100).optional(), maxSize: creatureSize.optional(), ...reactionNeeds, feet: whole(5, 1000),
        }).strict()
          .refine((r) => (r.dice === undefined) === (r.type === undefined), { path: ['dice'], error: 'Damage is dice and their type' })
          .refine((r) => !r.die || !!r.dice, { path: ['die'], error: 'die gives the dice their sides' })
          .refine((r) => !r.stops || !!r.gives, { path: ['stops'], error: 'stops goes with the conditions' })
          .refine((r) => !!r.dice || !!r.gives || !!r.move, { error: 'Say what a failed save does' }),
      ]),
    ]),
    when: stateWhen,
  }).strict(),
  z.object({ kind: z.literal('offhandAbility') }),
  z.object({ kind: z.literal('offhandAnyMelee') }).strict(),
  // A critical hit from a lower d20 (Improved Critical: 19), the attacks of one Attack action (Extra Attack), magical unarmed strikes (Ki-Empowered Strikes): effects/attacks.ts.
  z.object({ kind: z.literal('critRange'), min: whole(2, 19), when: z.array(z.string().refine((tag) => tag === 'vsMarked' || isStateWhen(tag), { message: 'A critical range can only wait for a state (state:<key>) and the creature it names (vsMarked)' })).min(1).max(3).optional() }).strict(),
  // Extra weapon damage dice on a critical hit (Brutal Critical, Savage Attacks): effects/attacks.ts critDiceOf.
  z.object({ kind: z.literal('critDice'), count: formulaSchema, on: z.enum(ATTACK_ONS), damageType: damageType.optional(), when: stateWhen }).strict(),
  z.object({ kind: z.literal('attackCount'), count: formulaSchema, onWeapon: z.enum(WEAPON_MARKS).optional(), when: stateWhen }).strict(),
  z.object({ kind: z.literal('magicStrikes'), onWeapon: z.enum(WEAPON_MARKS).optional(), names: z.array(shortText.min(1).max(60)).min(1).max(12).optional(), of: z.enum(['monkWeapon', 'beastForm']).optional(), when: stateWhen }).strict()
    .refine((m) => [m.onWeapon, m.names, m.of].filter((v) => v !== undefined).length <= 1, { message: 'Magical strikes are those of a marked weapon, named ones, or a kind (of): one of them' }),
  z.object({
    kind: z.literal('weaponAs'), names: z.array(shortText.min(1).max(60)).min(1).max(20).optional(), magic: z.literal(true).optional(), onWeapon: z.enum(WEAPON_MARKS).optional(),
    not: z.array(z.enum(WEAPON_PROPERTIES)).min(1).max(5).optional(), ability: abilityKey.optional(), monk: z.literal(true).optional(), finesse: z.literal(true).optional(), when: stateWhen,
  }).strict().refine((m) => (m.names || m.magic || m.onWeapon) && (m.ability || m.monk || m.finesse), { message: 'Say which weapons, and what they count as' }),
  z.object({ kind: z.literal('weaponType'), type: damageType, on: z.enum(ATTACK_ONS).optional(), onWeapon: z.enum(WEAPON_MARKS).optional(), when: stateWhen }).strict(),
  // A switch offered on a weapon attack (Reckless Attack) and a line said with one: effects/attacks.ts attackOptions, attackNotes.
  z.object({
    kind: z.literal('attackOption'), on: z.enum(ATTACK_ONS), toHit: whole(-10, 10).optional(), damage: whole(1, 20).optional(),
    proficient: z.literal(true).optional(), reckless: z.literal(true).optional(),
    sweep: z.union([z.object({ ofSelf: whole(5, 100) }).strict(), z.object({ ofPoint: whole(5, 100) }).strict()]).optional(),
    forgo: z.literal(true).optional(),
  }).strict(),
  // One more attack on the turn: services/turnCosts.ts.
  z.object({ kind: z.literal('extraAttack'), after: z.enum(EXTRA_ATTACK_AFTER), dice: z.object({ count: whole(1, 4), sides: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)]) }).strict().optional(), attacks: whole(1, 5).optional() }).strict()
    .refine((m) => (m.after === 'flurry') === (m.attacks !== undefined) && !(m.dice && m.attacks), { message: 'Only Flurry of Blows has a number of attacks, and no dice' }),
  z.object({ kind: z.literal('attackNote'), on: z.enum(ATTACK_ONS), text: shortText.min(1).max(200), after: z.literal('critOrKill').optional(), damageType: damageType.optional(), realDice: z.literal(true).optional() }).strict(),
  // A rule the attack does not follow (no disadvantage at long range, half and three-quarters cover ignored): effects/attacks.ts attackIgnores.
  z.object({ kind: z.literal('attackIgnore'), on: z.enum([...ATTACK_ONS, 'spell']), ignore: z.enum(ATTACK_IGNORES) }).strict(),
  // A bonus action attack, shove or grapple opened by something done this turn, and Dash, Disengage or Hide as a bonus action: effects/bonusAttacks.ts.
  z.object({ kind: z.literal('bonusAttack'), hook: bonusAttackHook, when: sheetOrStateWhen }).strict(),
  z.object({ kind: z.literal('bonusAction'), does: z.array(z.enum(BONUS_ACTION_MOVES)).min(1).max(BONUS_ACTION_MOVES.length), when: stateWhen }).strict(),
  z.object({ kind: z.literal('situation'), on: z.object({ kind: z.literal('check'), ability: abilityKey.optional(), skill: shortText.max(40).optional() }).strict(), does: z.enum(SITUATION_DOES), text: shortText.trim().min(1).max(100), when: stateWhen }).strict(),
  z.object({
    kind: z.literal('grantMore'), of: shortText.trim().min(1).max(100), ac: z.literal(true).optional(), plus: formulaSchema.optional(), tempHp: z.union([formulaSchema, diceFormula.strict()]).optional(),
    gives: z.object({ modifiers: z.array(z.lazy(() => modifierSchema)).min(1).max(8), duration: z.lazy(() => duration) }).strict().optional(), when: stateWhen,
  }).strict().refine((m) => m.plus !== undefined || m.tempHp !== undefined || m.gives !== undefined || m.ac === true, { message: 'Say what comes with the die' }),
  z.object({ kind: z.literal('actSurprised'), state: stateKey }).strict(),
  // A save that keeps its holder at 1 hit point instead of 0 (Relentless Rage): effects/relentless.ts.
  z.object({
    kind: z.literal('zeroHpSave'), ability: abilityKey, dc: whole(1, 30), dcStep: whole(1, 10).optional(), dcDamage: z.literal(true).optional(),
    notFrom: z.array(damageType).min(1).max(DAMAGE_TYPES.length).optional(), notCritical: z.literal(true).optional(), spends: z.literal(true).optional(), outright: z.literal(true).optional(), when: stateWhen,
  }).strict(),
  z.object({ kind: z.literal('zeroHpStay'), cost: fromReader(readFeatureCost, 'cost').optional(), outright: z.literal(true).optional(), when: stateWhen }).strict(),
  // Damage back to who hit or damaged its holder: effects/reflect.ts.
  z.object({
    kind: z.literal('reflect'), on: z.enum(['hit', 'damage']), types: z.array(damageType).min(1).max(DAMAGE_TYPES.length).optional(), melee: z.literal(true).optional(), feet: whole(5, 1000).optional(),
    able: z.literal(true).optional(), amount: z.union([z.enum(['same', 'half']), formulaSchema]), min: whole(1, 100).optional(), type: damageType, when: stateWhen,
  }).strict(),
  // Difficult terrain that costs nothing more (Land's Stride): services/movement.ts. A percentile roll (Divine Intervention): effects/chance.ts.
  z.object({ kind: z.literal('terrain'), ignores: z.enum(['nonmagical', 'dashing', 'magical', 'creatures', 'named']), named: z.array(shortText.min(1).max(40)).min(1).max(10).optional() }).strict()
    .refine((m) => (m.ignores === 'named') === (m.named !== undefined), { path: ['named'], message: 'Names are for the ground that goes by them' }),
  z.object({ kind: z.literal('chance'), atMost: formulaSchema, restDays: whole(1, 30).optional(), action: z.enum(['action', 'bonus']) }).strict(),
  // A teleport by a feature's use (services/featureTeleport.ts). What it leaves on the user is a resistance or a roll's mode.
  z.object({
    kind: z.literal('teleport'), feet: whole(1, 1000), action: z.enum(['action', 'bonus', 'reaction']).optional(), cost: fromReader(readFeatureCost, 'cost').optional(),
    who: z.enum(['swap', 'other']).optional(), surge: z.literal(true).optional(),
    after: z.object({
      modifiers: z.array(z.lazy(() => modifierSchema).refine((m) => ['resist', 'roll'].includes((m as { kind: string }).kind), { message: 'A resistance or a roll' })).min(1).max(4),
      level: whole(1, 20).optional(), once: z.lazy(() => onceRolls), turnEnd: z.literal(true).optional(),
    }).strict().optional(),
  }).strict(),
  z.object({
    kind: z.literal('turning'), types: z.array(z.string().refine((t) => CREATURE_TYPES.includes(t), { message: 'A creature type' })).min(1).max(CREATURE_TYPES.length),
    class: z.string().min(1).max(40), cost: fromReader(readFeatureCost, 'cost'),
    one: z.literal(true).optional(), hear: z.literal(true).optional(), keepsReactions: z.literal(true).optional(),
  }).strict(),
  // On the attacker's side: the target's resistance ignored, or its immunity counted as a resistance (effects/res.ts defensesAgainst).
  z.object({ kind: z.literal('concentrationHinder') }).strict(),
  z.object({ kind: z.literal('shieldSave') }).strict(),
  z.object({ kind: z.literal('size'), steps: z.union([z.literal(1), z.literal(-1)]) }).strict(),
  z.object({ kind: z.literal('creatureType'), type: z.string().refine((t) => CREATURE_TYPES.includes(t), { message: 'A creature type' }) }).strict(),
  z.object({ kind: z.literal('knack'), does: z.enum(KNACKS), when: stateWhen }).strict(),
  // A melee weapon's damage dice rolled twice, once a turn (services/combatEvents.ts diceTwice).
  z.object({ kind: z.literal('halfToOthers') }).strict(),
  z.object({ kind: z.literal('nextHitTaken'), damage: diceFormula, type: damageType }).strict(),
  z.object({ kind: z.literal('nextHitDoubled') }).strict(),
  z.object({ kind: z.literal('weaponDiceTwice'), oneOf: damageType.optional(), when: stateWhen }).strict(),
  // Medium armor worn better (fifthEditionArmorClassBreakdown, evaluate.ts armorRollModifiers).
  z.object({ kind: z.literal('mediumArmor'), dexCap: whole(3, 10).optional(), quiet: z.literal(true).optional() }).strict()
    .refine((m) => m.dexCap !== undefined || m.quiet === true, { path: ['dexCap'], message: 'It says what changes in medium armor' }),
  // A number off a nonmagical weapon's hit (effects/res.ts hitAfterDefenses).
  z.object({ kind: z.literal('weaponHitReduce'), amount: whole(1, 20), damage: z.array(damageType).min(1).max(DAMAGE_TYPES.length), when: sheetOrStateWhen }).strict(),
  z.object({ kind: z.literal('defensePierce'), damage: z.array(damageType).max(DAMAGE_TYPES.length), pierce: z.enum(DEFENSE_PIERCES), ofPick: z.literal(true).optional(), spell: z.literal(true).optional(), leastDie: whole(2, 12).optional(), when: stateWhen }).strict()
    .refine((m) => m.damage.length > 0 || m.ofPick === true, { path: ['damage'], message: 'It names a damage type' }),
  // A spell modifier (effects/spellMods.ts): extra damage on a spell, extra healing, healing dice at their highest.
  z.object({
    kind: z.literal('spellMod'),
    mod: z.discriminatedUnion('do', [
      z.object({ do: z.literal('damage'), amount: formulaSchema.optional(), dice: diceFormula.optional(), once: z.literal(true).optional(), school: shortText.min(1).max(40).optional(), list: shortText.min(1).max(40).optional(), type: z.union([damageType, z.literal('ancestry')]).optional(), as: damageType.optional(), cantrip: z.literal(true).optional(), spell: shortText.min(1).max(100).optional() }).strict()
        .refine((m) => m.amount !== undefined || m.dice !== undefined, { message: 'Extra spell damage is an amount, dice, or both' }),
      z.object({ do: z.literal('heal'), flat: whole(0, 20), amount: formulaSchema.optional(), plusSpellLevel: z.literal(true).optional(), to: z.enum(['target', 'caster']) }).strict(),
      z.discriminatedUnion('on', [
        z.object({ do: z.literal('maximize'), on: z.literal('healing'), atZeroHp: z.literal(true).optional() }).strict(),
        z.object({ do: z.literal('maximize'), on: z.literal('damage'), types: z.array(damageType).min(1).max(DAMAGE_TYPES.length) }).strict(),
      ]),
      z.object({ do: z.literal('saveHalf'), cantrip: z.literal(true) }).strict(),
      z.object({ do: z.literal('saveHinder') }).strict(),
      z.object({ do: z.literal('range'), spell: shortText.min(1).max(100), feet: whole(10, 5280) }).strict(),
      z.object({ do: z.literal('noConcentration'), spell: shortText.min(1).max(100) }).strict(),
      z.object({ do: z.literal('doubleRange') }).strict(),
    ]),
    when: stateWhen,
  }),
  // What a summoner gives its creatures (effects/summonBuff.ts).
  z.object({
    kind: z.literal('summonBuff'), hp: formulaSchema.optional(), hpPerHitDie: formulaSchema.optional(), toHit: formulaSchema.optional(), damage: formulaSchema.optional(), magical: z.literal(true).optional(),
    saves: formulaSchema.optional(), tempHp: formulaSchema.optional(), spells: z.array(shortText.min(1).max(120)).min(1).max(20).optional(), types: z.array(z.enum(CREATURE_TYPES as [string, ...string[]])).min(1).max(CREATURE_TYPES.length).optional(),
  }).strict().refine(({ kind: _kind, spells: _spells, types: _types, ...gives }) => Object.values(gives).some((v) => v !== undefined), { message: 'It gives the creatures something' }),
  // Who can use an item (effects/itemGate.ts).
  z.object({ kind: z.literal('itemGate'), classes: z.array(shortText.min(1).max(60)).min(1).max(20).optional(), level: whole(1, 20).optional(), attuned: z.literal(true).optional() }).strict()
    .refine((m) => !!m.classes || !!m.level || !!m.attuned, { message: 'It asks for a class, a level or attunement' }),
  // What a feature's use does by `feature.use` (services/featureUse.ts).
  z.object({
    kind: z.literal('slotTrade'), from: payer.optional(),
    slot: z.object({ costs: z.array(whole(1, 99)).min(1).max(9), spent: z.literal(true).optional() }).strict()
      .refine((s) => !!s.spent || s.costs.length <= 5, { path: ['costs'], message: 'A new slot is of 5th level at most' }).optional(),
    points: z.object({ each: whole(1, 99).optional(), perLevel: whole(1, 10).optional(), highest: whole(1, 9).optional() }).strict()
      .refine((p) => (p.each === undefined) !== (p.perLevel === undefined), { message: 'A slot gives a number, or one for each of its levels' }).optional(),
    action: z.enum(['action', 'bonus']).optional(),
  }).strict().refine((m) => !!m.slot || !!m.points, { message: 'It trades for a slot, or a slot for points' }),
  z.object({
    kind: z.literal('chosenCost'), from: payer.optional(), slot: z.literal(true).optional(), inForm: z.literal(true).optional(), least: whole(1, 99).optional(), most: formulaSchema, per: whole(1, 99).optional(),
    to: z.literal('one').optional(), feet: whole(5, 1000).optional(), action: z.enum(['action', 'bonus']).optional(),
    does: z.union([
      z.object({ heal: z.union([formulaSchema, diceFormula.strict()]) }).strict(), z.object({ tempHp: z.union([formulaSchema, diceFormula.strict()]) }).strict(),
      z.object({ damage: z.union([formulaSchema, diceFormula.strict()]), type: damageType }).strict(), z.object({ modifiers: z.array(z.lazy(() => modifierSchema)).min(1).max(8) }).strict(),
    ]),
    save: z.object({ ability: abilityKey, dc: z.union([formulaSchema, z.literal('sourceSpellDC')]), half: z.literal(true).optional() }).strict().optional(), duration: z.lazy(() => duration).optional(),
    each: z.object({ dice: whole(1, 10).optional(), amount: whole(1, 20).optional(), rounds: whole(1, 14400).optional() }).strict().refine((e) => Object.values(e).some((v) => v !== undefined), { message: 'Say what grows' }),
  }).strict()
    .refine((m) => !m.slot || (!m.from && (m.least ?? 1) <= 9), { path: ['slot'], message: 'A spell slot of 1st to 9th level is its price, and no feature\'s points' })
    .refine((m) => !m.feet || !!m.to, { path: ['feet'], message: 'Only another creature is so far off' })
    .refine((m) => !m.save || (!!m.to && ('damage' in m.does || 'modifiers' in m.does)), { path: ['save'], message: 'Only another creature that is harmed saves' })
    .refine((m) => !('damage' in m.does) || !!m.to, { path: ['to'], message: 'Damage is for another creature' })
    .refine((m) => !!m.duration === ('modifiers' in m.does), { path: ['duration'], message: 'An effect, and nothing else, lasts' })
    .refine((m) => !m.each.rounds || (!!m.duration && 'rounds' in m.duration), { path: ['each'], message: 'Only a number of rounds grows' })
    .refine((m) => grows(m.does as Pick<ChosenCost, 'does'>['does'], m.each), { path: ['each'], message: 'There are no such dice, or no such number, to grow' }),
  z.object({
    kind: z.literal('placesArea'), feet: whole(5, 300), range: whole(5, 1000), lasts: z.union([z.object({ rounds: whole(1, 14400) }).strict(), z.object({ until: z.enum(['short', 'long']) }).strict()]),
    grants: auraGrants.optional(), reach: z.enum(AURA_REACHES).optional(), tempHp: z.union([formulaSchema, diceFormula.strict()]).optional(),
    zone: z.object({
      effect: z.enum(PLACED_ZONES).optional(), damage: z.object({ count: formulaSchema, sides: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12), z.literal(20)]) }).strict().optional(), type: damageType.optional(),
      save: z.object({ ability: abilityKey, dc: z.union([formulaSchema, z.literal('spellDC')]), class: shortText.min(1).max(40).optional() }).strict().optional(), turnEnd: z.literal(true).optional(),
    }).strict().refine((a) => !!a.effect || !!a.damage, { message: 'It does something to who is in it' }).refine((a) => !!a.damage === !!a.type && (!!a.damage || (!a.save && !a.turnEnd)), { path: ['damage'], message: 'Damage has a type, and the save is for it' }).optional(),
    move: z.object({ feet: whole(5, 300), cost: z.enum(['bonus', 'action']) }).strict().optional(), cost: fromReader(readFeatureCost, 'cost').optional(), action: z.enum(['action', 'bonus']).optional(),
  }).strict()
    .refine((m) => !m.grants !== !m.zone, { message: 'It is an aura with grants or a zone, not both' })
    .refine((m) => !m.reach || !!m.grants, { path: ['reach'], message: 'Only an aura names its reach' })
    .refine((m) => m.tempHp === undefined || !!m.grants, { path: ['tempHp'], message: 'Only an aura gives temporary hit points as it is placed' })
    .refine((m) => !m.grants || (PLACED_NEVER.every((key) => m.grants![key] === undefined) && !(typeof m.grants.saveDisadvantage === 'object' && 'ofHolder' in m.grants.saveDisadvantage)), { path: ['grants'], message: `An aura placed at a point has none of: ${PLACED_NEVER.join(', ')}, nor what hangs on its holder` }),
  z.object({ kind: z.literal('showsDefenses'), feet: whole(5, 1000), cost: fromReader(readFeatureCost, 'cost').optional(), action: z.enum(['action', 'bonus']).optional() }).strict(),
  z.object({
    kind: z.literal('makesItem'),
    item: z.object({
      name: shortText.trim().min(1).max(200), quantity: whole(1, 999).optional(), notes: shortText.max(500).optional(), kind: z.enum(MADE_KINDS).optional(), damage: shortText.min(1).max(60).optional(),
      properties: z.array(shortText.min(1).max(60)).min(1).max(10).optional(), bonus: whole(1, 3).optional(), value: z.number().min(0).max(1_000_000).optional(), weight: z.number().min(0).max(10_000).optional(),
      useRoll: shortText.min(1).max(60).optional(), useRollType: damageType.optional(), heals: z.literal(true).optional(), consumable: z.literal(true).optional(),
    }).strict(),
    atMost: formulaSchema, oldestGoes: z.literal(true).optional(),
    lasts: z.union([z.object({ rounds: whole(1, EFFECT_ROUNDS_MAX) }).strict(), z.object({ until: z.enum(['short', 'long', 'dawn']) }).strict()]).optional(),
    cost: fromReader(readFeatureCost, 'cost').optional(), action: z.enum(['action', 'bonus']).optional(),
  }).strict(),
  z.object({
    kind: z.literal('rollAhead'), count: formulaSchema, sides: diceFormula.shape.sides, does: z.enum(['add', 'subtract', 'replace']),
    on: z.array(z.enum(REROLL_ROLL_KINDS as unknown as [RerollRollKind, ...RerollRollKind[]])).min(1).max(4).optional(), perTurn: whole(1, 10).optional(),
  }).strict().refine((m) => m.does !== 'replace' || (m.sides === 20 && !m.on?.includes('damage')), { path: ['does'], message: 'Only a d20 stands for the d20 of a roll' }),
  z.object({
    kind: z.literal('allyActs'), does: z.array(z.enum(ALLY_ACTS)).min(1).max(2), feet: whole(5, 1000), reaction: z.literal(true).optional(), half: z.literal(true).optional(), safe: z.literal(true).optional(),
    cost: fromReader(readFeatureCost, 'cost').optional(), action: z.enum(['action', 'bonus']).optional(),
  }).strict().refine((m) => m.does.includes('move') || (!m.half && !m.safe), { message: 'Half the speed, and without opportunity attacks, is of a move' }),
]);

/** The kinds of modifier whose `when` can name a state: every reader of theirs reads collected modifiers (rules/effects/evaluate.ts collectModifiers). */
const WAITS_FOR_STATE: readonly unknown[] = ['bonus', 'set', 'roll', 'minRoll', 'minusDice', 'acFloor', 'speedScale', 'resist', 'conditionImmunity', 'critRange', 'critDice', 'attackCount', 'magicStrikes', 'weaponAs', 'weaponType', 'defensePierce', 'weaponHitReduce', 'weaponDiceTwice', 'bonusAttack', 'rider', 'attack', 'sense', 'spellMod', 'tempHp', 'aura', 'zeroHpSave', 'zeroHpStay', 'reflect', 'reaction', 'ward', 'knack', 'bonusAction', 'opportunity', 'proficiency', 'reach', 'turn', 'grantMore', 'situation'] satisfies Array<Modifier['kind']>;

/** A kind that cannot wait for a state is refused where it is told to: some kinds drop a field they do not know, and the modifier would then always hold. */
export const modifierSchema = z.preprocess((raw, ctx) => {
  const { kind, when: waits } = (raw && typeof raw === 'object' ? raw : {}) as { kind?: unknown; when?: unknown };
  const waitsForState = Array.isArray(waits) && waits.some((tag) => typeof tag === 'string' && tag.startsWith('state:'));
  if (waitsForState && !WAITS_FOR_STATE.includes(kind)) {
    ctx.addIssue({ code: 'custom', path: ['when'], message: 'This kind of modifier cannot wait for a state' });
    return z.NEVER;
  }
  return raw;
}, modifierUnion) as unknown as z.ZodType<Modifier>;

const hookAction = z.union([
  z.object({ heal: z.union([formulaSchema, diceFormula]) }).strict(),
  z.object({ damage: z.union([formulaSchema, diceFormula]), type: damageType }).strict(),
  z.object({ tempHp: z.union([formulaSchema, diceFormula]) }).strict(),
  z.object({ save: z.object({ ability: abilityKey, dc: z.union([formulaSchema, z.literal('sourceSpellDC')]) }), onSuccess: z.enum(['end', 'none']), tally: whole(2, 5).optional() }).strict(),
  z.object({ prompt: shortText.min(1) }).strict(),
  z.object({ end: z.literal(true) }).strict(),
  z.object({ endApart: apart }).strict(),
  z.object({ blink: z.enum(['away', 'back']) }).strict(),
]);
const turnHook = z.object({ at: z.enum(['turnStart', 'turnEnd']), of: z.enum(['target', 'source']), action: hookAction, atZeroHp: z.literal(true).optional(), last: z.literal(true).optional(), notOn: z.array(shortText.min(1).max(40)).min(1).max(20).optional() });
const duration = z.union([z.object({ rounds: whole(1, EFFECT_ROUNDS_MAX) }).strict(), z.object({ until: z.enum(EFFECT_UNTIL) }).strict()]);
const isMoment = (on: string): boolean => (MOMENTS as readonly string[]).includes(on);
/** What asks something of an attack, which a moment has none of. */
const HIT_ONLY = ['critical', 'dealing', 'firstRound', 'melee', 'weapon', 'weaponAttack', 'opportunity', 'bonus', 'option', 'mark', 'maxSize', 'needsForm', 'reaction', 'also'] as const;
/** What a row of a table does, as a trigger would (model.ts FeatureTable). */
const tableRow = z.object({
  upTo: whole(1, 20), text: shortText.trim().min(1).max(300),
  does: z.union([
    z.object({ heal: z.union([formulaSchema, diceFormula]) }).strict(), z.object({ tempHp: z.union([formulaSchema, diceFormula]) }).strict(),
    z.object({ damage: z.union([formulaSchema, diceFormula]), type: damageType }).strict(), z.object({ modifiers: z.array(modifierSchema).min(1).max(8) }).strict(),
  ]).optional(),
  duration: duration.optional(), foesWithin: whole(5, 120).optional(),
  save: z.object({ ability: abilityKey, dc: z.union([formulaSchema, z.literal('sourceSpellDC')]), half: z.literal(true).optional() }).strict().optional(),
}).strict()
  .refine((r) => !!r.does || (!r.duration && !r.foesWithin && !r.save), { path: ['does'], error: 'A row with nothing but its text has no save, no time and no reach' })
  .refine((r) => !r.duration || (!!r.does && 'modifiers' in r.does), { path: ['duration'], error: 'Only an effect lasts' })
  .refine((r) => !r.foesWithin || (!!r.does && !('heal' in r.does) && !('tempHp' in r.does)), { path: ['foesWithin'], error: 'Only what harms falls on the foes near' })
  .refine((r) => !r.foesWithin || !r.does || !('modifiers' in r.does) || !!r.duration, { path: ['duration'], error: 'What goes on the foes near says how long it lasts: it does not hang on its holder\'s state' })
  .refine((r) => !r.save || !!r.foesWithin, { path: ['save'], error: 'The foes near save, not its holder' });
const featureTable = z.object({ sides: diceFormula.shape.sides, rows: z.array(tableRow).min(2).max(20) }).strict()
  .refine((t) => t.rows.every((r, i) => r.upTo > (t.rows[i - 1]?.upTo ?? 0)) && t.rows[t.rows.length - 1].upTo === t.sides, { path: ['rows'], error: 'The rows go up, and the last one to what the die shows at most' });
const trigger = z.object({
  on: z.enum(['hit', 'natural1', 'damaged', 'enterArea', 'startTurnInArea', ...MOMENTS]),
  reaction: z.boolean().optional(),
  spell: z.object({ least: whole(0, 9).optional(), most: whole(0, 9).optional(), schools: z.array(z.enum(SPELL_SCHOOLS)).min(1).max(SPELL_SCHOOLS.length).optional(), list: shortText.min(1).max(40).optional() }).strict().optional(),
  foesWithin: whole(5, 120).optional(),
  used: shortText.trim().min(1).max(100).optional(),
  feet: whole(5, MOMENT_FEET_MAX).optional(),
  foe: z.literal(true).optional(),
  runUp: whole(5, 120).optional(),
  second: whole(5, 60).optional(),
  action: z.union([hookAction, z.object({ damage: z.union([formulaSchema, diceFormula]) }).strict(), z.object({ modifiers: z.array(modifierSchema).max(MODIFIERS_PER_EFFECT_MAX) }).strict(), z.object({ push: whole(5, 100) }).strict(), z.object({ healDealt: z.enum(['all', 'half']), type: damageType.optional() }).strict(),
    z.object({ refill: shortText.trim().min(1).max(100), amount: formulaSchema.optional(), perSpellLevel: whole(1, 10).optional() }).strict(), z.object({ table: z.lazy(() => featureTable) }).strict()]),
  when: stateWhen,
  save: z.object({ ability: abilityKey, dc: z.union([formulaSchema, z.literal('sourceSpellDC')]), half: z.literal(true).optional() }).strict().optional(),
  duration: duration.optional(),
  hooks: z.array(turnHook).max(4).optional(),
  melee: z.literal(true).optional(),
  weapon: shortText.min(1).max(200).optional(),
  weaponAttack: z.literal(true).optional(),
  opportunity: z.literal(true).optional(),
  bonus: z.enum(BONUS_ATTACKS).optional(),
  option: shortText.min(1).max(60).optional(),
  cost: fromReader(readFeatureCost, 'feature cost').optional(),
  die: levelFormula.refine((f) => !!f.steps?.length && f.steps.every((s) => (DICE_SIDES as readonly number[]).includes(s.value)), { message: `die needs steps whose values are ${DICE_SIDES.join(', ')}` }).optional(),
  maxSize: z.union([creatureSize, z.literal('oneLarger')]).optional(),
  critical: z.literal(true).optional(),
  dealing: damageType.optional(),
  oncePerTurn: z.literal(true).optional(),
  ownTurn: z.literal(true).optional(),
  firstRound: z.literal(true).optional(),
  needsForm: z.literal(true).optional(),
  escape: z.object({ dc: whole(1, 40), ability: abilityKey.optional() }).strict().optional(),
  mark: z.object({ days: formulaSchema }).strict().optional(),
  // An injury poison, and the coat it makes on a weapon (rules/effects/poisons.ts).
  also: z.array(modifierSchema).min(1).max(MODIFIERS_PER_EFFECT_MAX).optional(),
  failedBy5: z.enum(EFFECT_CONDITIONS).optional(),
  coats: z.object({ minutes: whole(1, 1440).optional(), pieces: whole(1, 20) }).strict().optional(),
  uses: whole(1, 20).optional(),
}).refine((t) => !(t.critical || t.dealing || t.oncePerTurn || t.ownTurn || t.firstRound) || isMoment(t.on) || !('damage' in t.action) || !!t.save || !!t.cost, { error: 'critical, dealing, oncePerTurn, ownTurn and firstRound do not go with damage of the attack\'s own' })
  .refine((t) => !('refill' in t.action) || (isMoment(t.on) && !t.foesWithin && !t.save && (t.action.amount === undefined) !== (t.action.perSpellLevel === undefined) && (!t.action.perSpellLevel || t.on === 'castSpell')), { path: ['action'], error: 'A ward is refilled at a moment, by a number, or after a cast by the level of its spell' })
  .refine((t) => !('table' in t.action) || (isMoment(t.on) && t.on !== 'passes' && !t.save && !t.duration && !t.foesWithin && !t.hooks), { path: ['action'], error: 'A table is rolled on at a moment of its holder\'s, and its rows say the rest' })
  .refine((t) => !('healDealt' in t.action) || t.on === 'hit', { path: ['action'], error: 'Only a hit deals damage to heal by' })
  .refine((t) => !t.die || ('damage' in t.action && typeof t.action.damage === 'object' && 'sides' in t.action.damage), { path: ['die'], error: 'die goes with damage dice' })
  .refine((t) => !t.also || ('damage' in t.action && !!t.save), { path: ['also'], error: 'also goes with damage behind a save' })
  .refine((t) => !t.failedBy5 || (!!t.save && (!!t.also || 'modifiers' in t.action)), { path: ['failedBy5'], error: 'failedBy5 goes with a condition behind a save' })
  .refine((t) => !(t.coats || t.uses) || (t.on === 'hit' && !t.cost && !t.reaction), { path: ['coats'], error: 'A poison on a weapon follows a hit' })
  .refine((t) => !('damage' in t.action) || 'type' in t.action || (t.on === 'hit' && (!!t.save || !!t.cost)), { error: 'Damage without a type follows a hit, behind a save or a cost' })
  .refine((t) => !t.spell || t.on === 'castSpell' || t.on === 'zeroHp', { path: ['spell'], error: 'Only a cast or a creature brought to 0 hit points asks for a spell' })
  .refine((t) => t.on === 'diesNear' || (!t.foe && (t.feet === undefined || t.on === 'passes')), { path: ['feet'], error: 'Only a creature that dies near or is passed is so far off' })
  .refine((t) => !t.second || (t.on === 'hit' && ('damage' in t.action || 'modifiers' in t.action) && !t.mark && !t.maxSize && !t.needsForm && !t.escape), { path: ['second'], error: 'Only damage or an effect of a hit reaches a second creature' })
  .superRefine((t, ctx) => { const message = poisonClash(t as Trigger); if (message) ctx.addIssue({ code: 'custom', path: [t.second ? 'second' : 'on'], message }); })
  .refine((t) => !t.runUp || t.on === 'hit', { path: ['runUp'], error: 'A run-up comes before a hit' })
  .refine((t) => t.on !== 'passes' || !t.foesWithin, { path: ['foesWithin'], error: 'It falls on the foe passed' })
  .refine((t) => !isMoment(t.on) || HIT_ONLY.every((key) => t[key] === undefined), { path: ['on'], error: `At a moment there is no hit: ${HIT_ONLY.join(', ')} go with one` })
  .refine((t) => (t.on === 'used') === (t.used !== undefined), { path: ['used'], error: 'What is used is named, and nothing else is' })
  .refine((t) => !t.foesWithin || (isMoment(t.on) && !('heal' in t.action) && !('tempHp' in t.action)), { path: ['foesWithin'], error: 'Only what harms falls on the foes near, and only at a moment' })
  .refine((t) => !isMoment(t.on) || !('push' in t.action) || (!!t.save && (!!t.foesWithin || t.on === 'passes')), { path: ['action'], error: 'At a moment a push is of a foe that fails a save' });

/** The most characters one effect may take as JSON, so a sheet cannot grow without bound through its effects. */
export const EFFECT_JSON_MAX = 8000;

/** What a higher slot changes (model.ts SpellUpcast). */
const spellUpcast = z.object({
  base: whole(1, 9),
  every: whole(1, 4).optional(),
  dice: whole(1, 4).optional(),
  amount: whole(1, 20).optional(),
  rounds: z.array(z.object({ from: whole(2, 9), rounds: whole(1, EFFECT_ROUNDS_MAX) }).strict()).min(1).max(4).optional(),
  endless: whole(2, 9).optional(),
}).strict();

/** The rolls that use an effect up (model.ts OnceRoll). */
const onceRolls = z.array(z.object({ kind: z.enum(['attack', 'check']), skill: z.string().regex(/^[a-zA-Z]{1,40}$/).optional(), melee: z.literal(true).optional() }).strict()
  .refine((r) => (r.kind === 'attack' ? !r.skill : !r.melee), { message: 'A skill is of a check, melee of an attack' })).min(1).max(4).optional();

const stateEnds = z.array(z.enum(STATE_ENDS)).min(1).max(STATE_ENDS.length).optional();
/** A feature's timed state (model.ts FeatureState): on for rounds or until a rest. */
const featureState = z.object({
  key: stateKey,
  duration: z.object({ rounds: whole(1, 14400).optional(), until: z.enum(['short', 'long']).optional() }).strict()
    .refine((d) => (d.rounds === undefined) !== (d.until === undefined), { message: 'A state lasts a number of rounds or until a rest, not both' }),
  ends: stateEnds,
  turnEnd: z.literal(true).optional(),
  condition: z.enum(EFFECT_CONDITIONS).optional(),
  size: z.union([z.literal(1), z.literal(-1)]).optional(),
  cost: fromReader(readFeatureCost, 'cost').optional(),
  action: z.enum(['action', 'bonus']).optional(),
  concentration: z.literal(true).optional(),
  noSpells: z.literal(true).optional(),
  note: shortText.min(1).max(200).optional(),
  foeWithin: whole(5, 1000).optional(),
  noAdvantage: z.literal(true).optional(),
  once: onceRolls,
  group: stateKey.optional(),
  change: z.object({ action: z.enum(['action', 'bonus']).optional(), level: whole(1, 20).optional(), class: shortText.min(1).max(60).optional() }).strict()
    .refine((c) => !c.class || !!c.level, { path: ['class'], message: 'A class is named for its level' }).optional(),
  with: stateKey.optional(),
  light: whole(5, 300).optional(),
}).strict().refine((s) => !s.change || !!s.group, { path: ['change'], message: 'Only one of a group is changed for another' })
  .refine((s) => s.with !== s.key, { path: ['with'], message: 'It goes with another state' }).refine((s) => !s.noAdvantage || s.foeWithin !== undefined, { path: ['noAdvantage'], message: 'Only a state that names a creature gives advantage to leave out' });

const effectFields = {
  name: shortText.min(1),
  // An area's effect is the server's to put on and take off (services/areaZones.ts): never sent.
  source: z.object({ kind: z.enum(EFFECT_SOURCE_KINDS).refine((k) => k !== 'area', { message: 'An area puts its own effects on' }), name: shortText.min(1),
    // Nor one that counts a placed area's or a made item's time.
    id: z.string().max(100).refine((id) => !reservedSource(id), { message: 'Only the server names a placed area or a made item' }).optional() }),
  modifiers: z.array(modifierSchema).max(MODIFIERS_PER_EFFECT_MAX),
  duration: duration.optional(),
  concentration: z.boolean().optional(),
  hooks: z.array(turnHook).max(4).optional(),
  trigger: trigger.optional(),
  off: z.literal(true).optional(),
  tone: z.enum(EFFECT_TONES).optional(),
  once: onceRolls,
  // An instance's mark (Hunter's Mark): the server sets it from `markTarget` (effect.apply) and `effect.mark`, never from what is sent here.
  markTargetId: z.string().min(1).max(100).optional(),
  // The slot level it was cast with (Dispel Magic reads it), and what a higher slot changes.
  spellLevel: whole(0, 9).optional(),
  upcast: spellUpcast.optional(),
  // A definition's state, and the state an instance puts its creature in (rules/effects/states.ts).
  state: featureState.optional(),
  inState: z.object({ key: stateKey, ends: stateEnds, foe: z.literal(true).optional(), with: stateKey.optional() }).strict().optional(),
  // The check that frees the creature (a grapple's escape DC).
  escape: z.object({ dc: whole(1, 40), ability: abilityKey.optional() }).strict().optional(),
};

export const effectSchema = z.object({
  ...effectFields,
  // An end hook (Haste's lethargy): an effect of its own, without an end hook in turn.
  onEnd: z.object(effectFields).strict().optional(),
}).refine((e) => JSON.stringify(e).length <= EFFECT_JSON_MAX, { message: 'Effect too large' }) as unknown as z.ZodType<Effect>;

/**
 * A schema checked in full but stored as one value. The effect model is
 * recursive (a Formula holds Formulas) and wide (eleven kinds of modifier),
 * so on a sheet each effect or modifier is one value: the sheet-schema walk
 * (__tests__/helpers/sheetSchemaWalk.ts) stops at it, and the stored-sheet
 * fixtures hold one of each rather than every field of every kind. Its limits
 * are its own: every string and list above has a maximum and formulas nest at
 * most FORMULA_DEPTH_MAX deep, so a modifier is bounded; an effect is also at
 * most EFFECT_JSON_MAX characters.
 */
export function asOneValue<T>(schema: z.ZodType<T>) {
  return z.unknown().transform((raw, ctx): T => {
    const result = schema.safeParse(raw);
    if (result.success) return result.data;
    for (const issue of result.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
    return z.NEVER;
  });
}

const spellName = z.string().trim().min(1).max(100);
/** Spells a feature adds to a class's spell list, by name, or in groups that join from a class level on (utils/featureEntries.ts ListSpell). */
export const listSpellsSchema = z.array(z.union([spellName, z.object({ level: whole(1, 20), spells: z.array(spellName).min(1).max(LIST_SPELLS_MAX) }).strict(), z.object({ list: spellName, level: whole(1, 20).optional() }).strict()])).min(1).max(LIST_SPELLS_MAX)
  .refine((all) => all.reduce((n, s) => n + (typeof s === 'string' ? 1 : 'spells' in s ? s.spells.length : 0), 0) <= LIST_SPELLS_MAX, { message: `At most ${LIST_SPELLS_MAX} spells` });

/** A line for the sheet with its number worked out, `{n}` in its place. */
export const featureNoteSchema = z.object({ text: z.string().trim().min(1).max(300), amount: formulaSchema.optional() }).strict();

/** A feature that rolls dice ahead counts its uses, or nothing would limit how often it rolls them anew (services/featureUse.ts rollAhead). For `refine`. */
export const aheadHasUses: [(entry: { uses?: unknown; effects?: Effect[] }) => boolean, { path: string[]; message: string }] = [
  ({ uses, effects }) => !!uses || !effects?.some((e) => e.modifiers.some((m) => m.kind === 'rollAhead')), { path: ['uses'], message: 'A feature that rolls dice ahead needs uses' },
];

/** An effect of a sheet without a reserved source id, its end hook's too: a sheet that holds one, from before they were reserved or from a file, is kept without it, not refused. */
const withoutReserved = (raw: unknown): unknown => {
  const effect = raw as { source?: { id?: unknown }; onEnd?: unknown } | null;
  if (!effect || typeof effect !== 'object') return raw;
  const { id, ...source } = effect.source ?? {};
  return { ...effect, ...(reservedSource(id) && { source }), ...(effect.onEnd !== undefined && { onEnd: withoutReserved(effect.onEnd) }) };
};
/** The effects of a feature or an item on a sheet; the library's own, and a mapping's, refuse such an id (featureEffectFields). */
export const sheetEffects = z.array(asOneValue(z.preprocess(withoutReserved, effectSchema) as unknown as z.ZodType<Effect>)).max(EFFECTS_PER_SOURCE_MAX).optional();

/** A feature entry's effects, origin and block modes (FeatureEntry in utils/featureEntries.ts). */
export const featureEffectFields = {
  effects: z.array(asOneValue(effectSchema)).max(EFFECTS_PER_SOURCE_MAX).optional(),
  origin: z.object({ kind: z.enum(FEATURE_KINDS).refine((k) => k !== 'spell', { message: 'A feature does not come from a spell' }), owner: shortText.trim().min(1).max(100), level: whole(1, 20).optional(), source: shortText.trim().min(1).max(100).optional() }).optional(),
  // Spells the feature adds to its class's spell list, and the class feature an optional one replaced.
  listSpells: listSpellsSchema.optional(),
  // What is left to the player's hand, `{n}` for `amount` (srdFeatures.ts FeatureNote).
  note: asOneValue(featureNoteSchema).optional(),
  replaces: shortText.trim().min(1).max(120).optional(),
  blocksMode: z.partialRecord(z.enum(FEATURE_BLOCK_KEYS), z.enum(['computed', 'manual', 'later'])).optional(),
};

// ── The table's effect events (websocket/handlers/effects.ts) ──

const id = z.string().min(1).max(100);

/** The most targets one effect.apply names. */
export const EFFECT_TARGETS_MAX = 20;

/** One creature: a character, or a token. */
const creature = z.union([z.object({ characterId: id }).strict(), z.object({ tokenId: id }).strict()]);

/** `effect.apply`: one effect put on up to EFFECT_TARGETS_MAX characters or tokens. */
export const EffectApplySchema = z.object({
  targets: z.array(creature).min(1).max(EFFECT_TARGETS_MAX),
  /** The creature its `onlyMarked` rider holds against (Hunter's Mark), or the one a state names, picked at the cast: stored as the effect's `markTargetId`. */
  markTarget: creature.optional(),
  effect: effectSchema,
  /** Who it came from: a character (a player's own) or, for the GM, a token. */
  sourceCharacterId: id.optional(),
  sourceTokenId: id.optional(),
  /** The GM's pick of whose turn start ticks a round-counted effect; the caster's where left out. */
  clockTokenId: id.optional(),
  /** The cast (`combat.request`'s eventId) this is the caster's own effect of: it waits for that cast to stand, and a countered one puts nothing on. */
  castEventId: id.optional(),
  /** Held by the source's concentration: ended with it. */
  concentration: z.boolean().optional(),
  /** With a feature's state: where the player rolls, on screen or real dice by hand (services/idleTurn.ts). */
  dice: z.enum(['screen', 'hand']).optional(),
  /** GM only: never sent to a player. */
  hidden: z.boolean().optional(),
  /**
   * GM only: the effect hands its targets' tokens to another controller while it lasts (Dominate Person).
   * `controlledBy` is a player of the campaign, or null for the DM; `returnsTo` who gets them back (a
   * player, or null for the DM), left out for whoever controls them now; `rounds` how long the control
   * lasts on the effect's clock, left out for as long as the effect; `endsOnDamage` suggests the effect's
   * save each time the target takes damage (services/effectControl.ts).
   */
  control: z.object({
    controlledBy: id.nullable(),
    returnsTo: id.nullable().optional(),
    rounds: whole(1, 14400).optional(),
    endsOnDamage: z.boolean().optional(),
  }).strict().optional(),
}).strict();
export type EffectApply = z.infer<typeof EffectApplySchema>;

/** `effect.mark`: the mark of an effect's `onlyMarked` rider moves to another creature (Hunter's Mark's bonus action). */
/**
 * effect.dispel: Dispel Magic on one effect, cast with `slotLevel` (3rd to 9th), from `casterCharacterId` (a player's own
 * character; the GM may leave it out and name the check's bonus). `spellLevel`: the level the spell was cast at, where the
 * effect does not say (services/effectDispel.ts).
 */
export const EffectDispelSchema = z.object({
  id,
  slotLevel: whole(3, 9),
  casterCharacterId: id.optional(),
  spellLevel: whole(0, 9).optional(),
  checkBonus: whole(-10, 30).optional(),
  // The caster's sheet spent the slot already (Dispel Magic cast from its spell list): this dispel is that cast, nothing more is spent.
  slotSpent: z.boolean().optional(),
  ...byHandFields,
}).strict();
export type EffectDispel = z.infer<typeof EffectDispelSchema>;

export const EffectMarkSchema = z.object({ id, target: creature }).strict();

/** `effect.end`: `undo` takes a feature's state back, with what it took (services/featureStates.ts). `characterId` with the id `sheet:rage` alone: the rage that sheet keeps by hand (services/unconsciousStates.ts). */
export const EffectEndSchema = z.object({ id, undo: z.literal(true).optional(), characterId: id.optional() }).strict();

/** `effect.accept` and `effect.giveBack`. */
export const EffectIdSchema = z.object({ id }).strict();

/** `effect.escape`: the creature on this token tries to get free of the effect (services/escape.ts). `requestId`: the client's own id of this try; sent again with it, nothing is rolled or spent twice. */
export const EffectEscapeSchema = z.object({ effectId: id, tokenId: id, requestId: id, ...byHandFields }).strict();
export type EffectEscape = z.infer<typeof EffectEscapeSchema>;

/** `effect.hide`: the GM marks an effect DM only (`hidden: true`) or shows it to the table again. */
export const EffectHideSchema = z.object({ id, hidden: z.boolean() }).strict();

/** `condition.source`: the creature a Charmed or Frightened ticked by hand comes from, or null for none (services/bindingSources.ts). */
export const ConditionSourceSchema = z.object({ tokenId: id, condition: z.enum(['charmed', 'frightened'], { error: 'Only a charm or a fear has a source to set' }), sourceTokenId: id.nullable() }).strict();
export type ConditionSource = z.infer<typeof ConditionSourceSchema>;

/** The longest stretch `time.pass` moves in one go: a day. */
export const TIME_PASS_MINUTES_MAX = 1440;
/** The most turns of one night's watch. */
export const WATCH_TURNS_MAX = 8;
const watchTurns = z.array(z.array(id).max(EFFECT_TARGETS_MAX)).max(WATCH_TURNS_MAX);
/** `time.pass`: minutes, or a rest (as long as the campaign's rest variant says, rules/tableRules.ts). */
export const TimePassSchema = z.union([
  z.object({ minutes: whole(1, TIME_PASS_MINUTES_MAX) }).strict(),
  /** `anyway`: also where a character finished a long rest within 24 hours. */
  z.object({ rest: z.enum(['short', 'long']), anyway: z.literal(true).optional() }).strict(),
  /** `watch`: who is awake in the night, by character, in turns of equal length (services/nightWatch.ts). */
  z.object({ rest: z.literal('long'), anyway: z.literal(true).optional(), watch: watchTurns }).strict(),
  /** A long rest an encounter broke off goes on; `watch` changes its turns. */
  z.object({ rest: z.literal('long'), resume: z.literal(true), watch: watchTurns.optional() }).strict(),
]);
export type TimePass = z.infer<typeof TimePassSchema>;

/** `rest.wake`: one sleeper, or for the DM everyone; `tokenId` is the creature that wakes it with its action; `end`: the broken rest is given up too. */
export const RestWakeSchema = z.object({ characterId: id.optional(), tokenId: id.optional(), end: z.literal(true).optional() }).strict()
  .refine((d) => d.characterId !== undefined || d.tokenId === undefined, { message: 'characterId is required with tokenId' })
  .refine((d) => !d.end || d.characterId === undefined, { message: 'end wakes everyone' });
export type RestWake = z.infer<typeof RestWakeSchema>;

// ── A lasting change on a character (services/lastingChanges.ts) ──

/** The most one lasting change takes off a hit point maximum. */
export const LASTING_HP_MAX = 999;

/** What a lasting change does (rules/effects/lasting.ts LastingChange). */
const lastingChange = z.union([
  z.object({ kind: z.literal('hpMax'), reduceBy: whole(1, LASTING_HP_MAX) }).strict(),
  z.object({ kind: z.literal('score'), ability: abilityKey, reduceBy: whole(1, 30) }).strict(),
  z.object({ kind: z.literal('score'), ability: abilityKey, setTo: whole(0, 30) }).strict(),
  z.object({ kind: z.literal('damage'), level: z.enum(['resistance', 'immunity']), damage: damageType }).strict(),
  z.object({ kind: z.literal('condition'), immuneTo: z.enum(EFFECT_CONDITIONS) }).strict(),
  z.object({ kind: z.literal('curse'), name: shortText.trim().min(1), daily: z.string().regex(LASTING_DICE).optional() }).strict(),
  z.object({ kind: z.literal('spell'), spell: z.enum(LASTING_RESULT_KEYS), dc: whole(1, 40).nullable() }).strict(),
]);

/** `character.lasting.give`: the DM gives a character a lasting change. `source` is free text ("Vampire bite"). */
export const LastingGiveSchema = z.object({
  characterId: id,
  change: lastingChange,
  source: shortText.trim().min(1),
  ends: z.enum(LASTING_ENDS),
}).strict();
export type LastingGive = z.infer<typeof LastingGiveSchema>;

/** `character.lasting.end`: one by its `id`, or what a spell ends (`by`); with `id` or `ids`, those, where the spell ends them. `eventId`: the offer this answers (`ids` empty: skipped). */
export const LastingEndSchema = z.object({
  characterId: id,
  id: id.optional(),
  ids: z.array(id).max(100).optional(),
  by: z.enum(LASTING_SPELLS).optional(),
  eventId: id.optional(),
}).strict().refine((d) => d.id !== undefined || d.ids !== undefined || d.by !== undefined, { message: 'id, ids or by is required' });
export type LastingEndRequest = z.infer<typeof LastingEndSchema>;

// ── Typed damage by hand (websocket/handlers/damage.ts) ──

/** The most hit points one change may take: as character.hp.update's delta. */
export const DAMAGE_AMOUNT_MAX = 100_000;
const traitFlag = z.boolean().optional();

/** The typed parts of one hit, one per damage type (at most 4: a weapon and its riders): `token.damage`'s, and `character.hp.update`'s in place of its `delta`. */
export const HitPartsSchema = z.array(z.object({ amount: whole(0, DAMAGE_AMOUNT_MAX), type: damageType.optional() }).strict()).min(1).max(4);

/** `token.damage`: one hit on a token without a sheet. */
export const TokenDamageSchema = z.object({
  mapId: id,
  tokenId: id,
  parts: HitPartsSchema,
  /** The weapon from the Item Library: the type of a part without one, and its traits. */
  itemId: id.optional(),
  magical: traitFlag,
  silvered: traitFlag,
  adamantine: traitFlag,
  /** False: no attack deals it (a fall, a trap's save), so a defense "from nonmagical attacks" does not hold. */
  attack: traitFlag,
  /** A spell deals it, so a resistance to damage from spells holds. */
  spell: traitFlag,
  /** A trap deals it, so a resistance to damage from traps holds. */
  trap: traitFlag,
  /** The character whose hit this is (its sheet's attack, or the GM's damage on its turn): a kill is told and its kill hooks act (services/featureKill.ts). */
  attackerCharacterId: id.optional(),
  /** The `shareId` of the `area.damage` this applies: dealt once. */
  shareId: id.optional(),
}).strict();
export type TokenDamage = z.infer<typeof TokenDamageSchema>;
