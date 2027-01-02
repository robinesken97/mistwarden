/**
 * A named feature with an optional description.
 *
 * 5E keeps these in `featuresAndTraits` and Fantasy d20 in
 * `classFeatures`. Both used to be a bare list of names, while the built-in
 * templates wrote full rules text, for Second Wind and the Fantasy d20
 * Fighter's class features among others, into separate fields that nothing
 * read, so none of it was ever shown.
 *
 * Declared once and imported by both schemas, so the two systems cannot end up
 * with different ideas of what a feature is.
 */

import { z } from 'zod';
import { sheetLongTextSchema } from './sheetText';
import { FEATURE_RECHARGES, FEATURE_REFILLS, REFILL_RESTS_DIE, FEATURE_USES_MAX, FORETOLD_MAX, type FeatureRecharge } from '../../utils/featureEntries';
import {
  ABILITY_KEYS,
  CREATURE_TYPES,
  DIE_FEET_MAX,
  DIE_PICKS_MAX,
  FEATURE_POOL_MAX,
  GRANT_DIE_SIDES,
  GRANTED_DIE_TEXT_MAX,
  LEVEL_FORMULA_MAX_LEVEL,
  REROLL_ROLL_KINDS,
  REROLL_RULE_KINDS,
  RIDER_BONUS_MIN_MAX,
  RIDER_DICE_MAX,
  RIDER_DIE_SIDES,
  RIDER_NEEDS,
  dieRollsNone,
  isStateWhen,
  type RerollRollKind,
  type RerollRuleKind,
} from '../../utils/rules/fifthEdition';
import { aheadHasUses, asOneValue, featureEffectFields, formulaSchema, sheetEffects } from '../effects';
import { DAMAGE_TYPES, SHEET_TAGS, WEAPON_MARKS, type StateTag } from '../../utils/rules/effects/model';

/**
 * Accepts either shape.
 *
 * A plain string is every sheet written before descriptions existed, and every
 * exported JSON sitting in someone's backups. It becomes the name, whole, with
 * an empty description. It is never split on punctuation to invent one: players
 * type "MarshKin-Amphibious" and "Fighting Style: Defense", and a rule clever
 * enough to find a description in the second would wreck the first.
 */
const fromString = sheetLongTextSchema.transform((name) => ({ name: name.trim(), description: '' }));
const entryObject = z.object({
  // The long limit, not a one-line one: an older sheet's whole line,
  // description and all, becomes the name.
  name: sheetLongTextSchema.min(1),
  description: sheetLongTextSchema.default(''),
});

export const featureEntrySchema = z.union([fromString, entryObject]);

/**
 * A count of uses and when they come back: a 5E feature's, and a 5E item's
 * charges (Mistwarden, 2026-12-11), which add a recharge roll.
 */
export const featureUsesFields = {
  max: z.number().int().min(1).max(FEATURE_USES_MAX),
  used: z.number().int().min(0).max(FEATURE_USES_MAX),
  recharge: z.enum(FEATURE_RECHARGES as [FeatureRecharge, ...FeatureRecharge[]]),
  refill: z.enum(FEATURE_REFILLS).optional(),
  restsLeft: z.number().int().min(1).max(REFILL_RESTS_DIE).optional(),
};
export const notOverspent = [(uses: { used: number; max: number }) => uses.used <= uses.max, { message: 'More uses spent than the feature has' }] as const;

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const oneOf = (values: readonly number[], what: string) => z.number().refine((n) => values.includes(n), { message: `${what} must be one of ${values.join(', ')}` });

/**
 * A number that follows a class's levels (rules/fifthEdition.ts LevelFormula):
 * a table of { level, value } rows in rising order of level, or level × times + plus.
 */
export const levelFormulaSchema = z.object({
  class: z.string().trim().min(1).max(100),
  times: whole(1, 100).optional(),
  divideUp: whole(1, 100).optional(),
  plus: whole(-100, 100).optional(),
  fromLevel: whole(1, LEVEL_FORMULA_MAX_LEVEL).optional(),
  steps: z
    .array(z.object({ level: whole(1, LEVEL_FORMULA_MAX_LEVEL), value: whole(0, 1000) }))
    .min(1)
    .max(LEVEL_FORMULA_MAX_LEVEL)
    .refine((rows) => rows.every((row, i) => i === 0 || row.level > rows[i - 1].level), { message: 'Steps must be in rising order of level' })
    .optional(),
});

/** A pool spent in any amount: a typed maximum or a formula, what is spent, when it comes back. Spent past the maximum is allowed (the sheet warns). */
export const featurePoolSchema = z.object({
  max: z.union([whole(0, FEATURE_POOL_MAX), levelFormulaSchema]),
  used: whole(0, FEATURE_POOL_MAX),
  recharge: z.enum(FEATURE_RECHARGES as [FeatureRecharge, ...FeatureRecharge[]]),
});

/** A die the feature grants: a typed size or one that follows a class level. */
export const featureGrantSchema = z.object({ die: z.union([oneOf(GRANT_DIE_SIDES, 'die'), levelFormulaSchema]) });

const rollKinds = z.array(z.enum(REROLL_ROLL_KINDS as [RerollRollKind, ...RerollRollKind[]])).min(1).max(REROLL_ROLL_KINDS.length);

const ruleKinds = z.array(z.enum(REROLL_RULE_KINDS as [RerollRuleKind, ...RerollRuleKind[]])).min(1).max(REROLL_RULE_KINDS.length);

/** A reroll rule: reroll dice at or below `atMost` once, or spend a use for an extra d20 (attack, check or save only). */
export const rerollRuleSchema = z
  .object({
    type: z.enum(['reroll', 'extraD20']),
    on: ruleKinds,
    atMost: whole(1, 19).optional(),
    weaponOnly: z.boolean().optional(),
    spellOnly: z.literal(true).optional(),
    // Mistwarden (2026-12-25): on damage, only the dice of this type.
    damageType: z.enum(DAMAGE_TYPES).optional(),
  })
  .refine((r) => (r.type === 'reroll' ? r.atMost !== undefined : !r.on.includes('damage') && !r.on.includes('heal')), { message: 'A reroll needs atMost; an extra d20 is for attacks, checks and saves' });

/**
 * A feature's dice action (rules/fifthEdition.ts DieAction): a die added to or taken off a roll, or a d20 that counts as 20.
 * A die for add and reduce, an own check or save for set20, an own d20 test for reroll.
 */
const oneDieAction = z
  .object({
    do: z.enum(['add', 'reduce', 'set20', 'reroll', 'hit', 'straight']),
    on: rollKinds,
    die: z.union([oneOf(GRANT_DIE_SIDES, 'die'), levelFormulaSchema]).optional(),
    flat: asOneValue(formulaSchema).optional(),
    picks: whole(2, DIE_PICKS_MAX).optional(),
    whose: z.enum(['own', 'other', 'any']),
    feet: whole(5, DIE_FEET_MAX).optional(),
    from: z.string().trim().min(1).max(GRANTED_DIE_TEXT_MAX).optional(),
    amount: whole(1, FEATURE_POOL_MAX).optional(),
  })
  .strict();
const orDieAction = z.object({ do: z.enum(['set20', 'reroll', 'hit']), on: rollKinds, whose: z.literal('own') }).strict();
const soundDieAction = (a: z.infer<typeof oneDieAction>): boolean => (dieRollsNone(a.do)
  ? a.die === undefined && a.flat === undefined && a.picks === undefined && (a.whose === 'own' || a.do === 'straight') && a.on.every((k) => (a.do === 'hit' ? k === 'attack' : a.do === 'set20' ? k === 'check' || k === 'save' : k !== 'damage'))
  : (a.die !== undefined) !== (a.flat !== undefined) && (a.picks === undefined || a.flat !== undefined)) && (a.feet === undefined || a.whose !== 'own');
export const dieActionSchema = oneDieAction.extend({ or: orDieAction.optional() })
  .refine((a) => soundDieAction(a) && (!a.or || soundDieAction(a.or)), {
    message: 'An add or reduce rolls a die or has a flat number (which alone has picks), feet are for another\'s roll; straight is for d20 tests, set20 is for your own checks and saves, reroll for your own d20 tests, hit for your own attacks, and none of these rolls a die',
  });

const riderSidesFormula = levelFormulaSchema.refine((f) => !!f.steps && f.steps.every((s) => RIDER_DIE_SIDES.includes(s.value)), {
  message: `A rider die that follows the level lists steps, each one of ${RIDER_DIE_SIDES.join(', ')}`,
});

/** What using a feature costs, spent from another feature's pool or uses (rules/fifthEdition.ts FeatureCost). */
export const featureCostSchema = z.object({
  from: z.union([z.string().trim().min(1).max(GRANTED_DIE_TEXT_MAX), z.array(z.string().trim().min(1).max(GRANTED_DIE_TEXT_MAX)).min(1).max(4)]),
  amount: z.union([whole(1, FEATURE_POOL_MAX), levelFormulaSchema]).optional(),
}).strict();

/** `state:<key>`: a state a rider waits for (rules/effects/states.ts); at most `state:` and a key of 40 characters. */
const stateWhen = z.string().max(46).refine(isStateWhen, { message: 'A rider can only wait for the sheet or a state (state:<key>)' }) as unknown as z.ZodType<StateTag, StateTag>;

/** Damage a feature adds to a damage roll: dice, a flat bonus, or both. */
export const damageRiderSchema = z
  .object({
    // The die may step up at listed levels: a level formula whose steps each give a rider die.
    dice: z.object({ count: z.union([whole(1, RIDER_DICE_MAX), levelFormulaSchema]), sides: z.union([oneOf(RIDER_DIE_SIDES, 'sides'), riderSidesFormula]) }).optional(),
    bonus: z.union([whole(1, 100), levelFormulaSchema, z.object({ ability: z.enum(ABILITY_KEYS), min: whole(1, RIDER_BONUS_MIN_MAX).optional() }).strict()]).optional(),
    slot: z.object({ fromLevel: whole(1, 9), perLevel: whole(0, 10), maxDice: whole(1, RIDER_DICE_MAX) }).optional(),
    versus: z.object({ types: z.array(z.enum(CREATURE_TYPES as [string, ...string[]])).min(1).max(CREATURE_TYPES.length), dice: whole(1, 10) }).optional(),
    oncePer: z.literal('turn').optional(),
    // A spell's rider (effects/srdSpells.ts): its damage type, only against its mark, spent on the first hit.
    type: z.enum(DAMAGE_TYPES).optional(),
    onlyMarked: z.literal(true).optional(),
    oneHit: z.literal(true).optional(),
    // The sheet tags and states (`state:<key>`) it holds under (Rage: no heavy armor), and whether it is on from the start (Improved Divine Smite), or while a state is on (Rage).
    when: z.array(z.union([z.enum(SHEET_TAGS), stateWhen])).min(1).max(SHEET_TAGS.length).optional(),
    // Only on the weapon marked so (Lifedrinker).
    onWeapon: z.enum(WEAPON_MARKS).optional(),
    always: z.union([z.literal(true), stateWhen]).optional(),
    // What must hold at the hit (Colossus Slayer: a hurt target).
    needs: z.array(z.enum(RIDER_NEEDS)).min(1).max(RIDER_NEEDS.length).optional(),
  })
  .refine((r) => !r.needs || (r.slot === undefined && r.always === undefined), { message: 'A rider that needs something of the hit spends no slot and is not always on' })
  .refine((r) => !r.always || (r.slot === undefined && r.oncePer === undefined), { message: 'A rider that is always on spends no slot and is not once a turn' })
  .refine((r) => r.dice !== undefined || r.bonus !== undefined, { message: 'A rider adds dice, a bonus, or both' })
  .refine((r) => r.dice !== undefined || (r.slot === undefined && r.versus === undefined), { message: 'A rider with a slot or a creature type adds dice' });

/**
 * A 5E feature, which may also count uses ticked off on the sheet and say when
 * they come back (Mistwarden, 2026-12-06). Fantasy d20 keeps the plain entry.
 */
export const fifthEditionFeatureEntrySchema = z.union([
  fromString,
  entryObject.extend({
    uses: z.object(featureUsesFields).refine(...notOverspent).optional(),
    // A feature that foretells d20s after a long rest: how many (the sheet's `foretoldRolls` holds the results).
    foretold: z.object({ count: z.number().int().min(1).max(FORETOLD_MAX) }).optional(),
    // The building blocks of rules/fifthEdition.ts (Mistwarden, 2026-12-12): each set by the owner, none by a migration.
    pool: featurePoolSchema.optional(),
    grant: featureGrantSchema.optional(),
    reroll: rerollRuleSchema.optional(),
    rider: damageRiderSchema.optional(),
    die: dieActionSchema.optional(),
    cost: featureCostSchema.optional(),
    // The effect core (Mistwarden, 2026-12-12): what the feature does to numbers and rolls, where it came from, and which blocks were edited by hand.
    ...featureEffectFields,
    effects: sheetEffects,
  }).refine(...aheadHasUses),
]);
