/**
 * What a `dice.roll` over the socket may carry.
 *
 * The expression itself is checked by the dice parser, which owns its length
 * limit; this only requires it to be text. The character name and purpose are
 * labels, stored with the roll and shown to the table, so they are bounded:
 * the name like every other name, the purpose a little longer, because the
 * sheets build it from a name ("<attack name> Damage (Versatile)").
 */

import { z } from 'zod';
export const ROLL_KINDS = ['attack', 'save', 'check', 'damage', 'initiative', 'hitdie', 'custom', 'heal'] as const;
export type RollKind = (typeof ROLL_KINDS)[number];

import { MAX_ROLL_CHARACTER_NAME_LENGTH, MAX_ROLL_PURPOSE_LENGTH } from './diceLimits';
import { DIE_PICKS_MAX, GRANT_DIE_SIDES, GRANTED_DICE_MAX, GRANTED_DIE_TEXT_MAX } from '../utils/rules/fifthEdition';

/** A die granted to a character, as its sheet's `grantedDice` holds it at `index`. */
export const heldDieFields = {
  index: z.number({ error: 'grantedDie.index must be a number' }).int().min(0).max(GRANTED_DICE_MAX - 1),
  die: z.number({ error: 'grantedDie.die must be a number' }).refine((n) => GRANT_DIE_SIDES.includes(n), { error: `grantedDie.die must be one of ${GRANT_DIE_SIDES.join(', ')}` }),
  from: z.string({ error: 'grantedDie.from must be text' }).min(1).max(GRANTED_DIE_TEXT_MAX),
  featureName: z.string({ error: 'grantedDie.featureName must be text' }).min(1).max(GRANTED_DIE_TEXT_MAX),
};

export const DiceRollSchema = z.object(
  {
    expression: z.string({ error: 'Dice expression required' }).min(1, { error: 'Dice expression required' }),
    characterName: z
      .string({ error: 'Character name must be text' })
      .max(MAX_ROLL_CHARACTER_NAME_LENGTH, { error: `Character name must be ${MAX_ROLL_CHARACTER_NAME_LENGTH} characters or fewer` })
      .nullish(),
    purpose: z
      .string({ error: 'Purpose must be text' })
      .max(MAX_ROLL_PURPOSE_LENGTH, { error: `Purpose must be ${MAX_ROLL_PURPOSE_LENGTH} characters or fewer` })
      .nullish(),
    // What the roll is, for the dice log; a free roll sends neither.
    kind: z.enum(ROLL_KINDS, { error: 'kind must be one of ' + ROLL_KINDS.join(', ') }).nullish(),
    label: z
      .string({ error: 'Label must be text' })
      .max(MAX_ROLL_PURPOSE_LENGTH, { error: `Label must be ${MAX_ROLL_PURPOSE_LENGTH} characters or fewer` })
      .nullish(),
    secret: z.boolean({ error: 'secret must be true or false' }).optional(),
    // The token rolled for, on its map: the server reads its name and
    // whether it is hidden off the token itself (services/dice.ts).
    tokenId: z.string({ error: 'tokenId must be text' }).max(100, { error: 'tokenId must be 100 characters or fewer' }).nullish(),
    mapId: z.string({ error: 'mapId must be text' }).max(100, { error: 'mapId must be 100 characters or fewer' }).nullish(),
    // The sheet the roll is made from, of any game system: says whose roll it is, so that the name goes only to who may
    // know it (services/dice.ts), and changes nothing about the dice. `characterId` below is the reroll rules'.
    sheetId: z.string({ error: 'sheetId must be text' }).min(1).max(100).nullish(),
    // A foretold d20 of this character spent as the roll's d20 (services/dice.ts, utils/foretold.ts).
    foretold: z
      .object(
        {
          characterId: z.string({ error: 'foretold.characterId must be text' }).min(1).max(100),
          value: z.number({ error: 'foretold.value must be a number' }).int({ error: 'foretold.value must be a whole number' }).min(1, { error: 'foretold.value must be from 1 to 20' }).max(20, { error: 'foretold.value must be from 1 to 20' }),
        },
        { error: 'foretold must be { characterId, value }' }
      )
      .nullish(),
    // A die one of this character's features rolled ahead of time (utils/aheadDice.ts), by its id: the server reads what it shows and does.
    ahead: z.object({ characterId: z.string().min(1).max(100), id: z.string().min(1).max(100) }, { error: 'ahead must be { characterId, id }' }).nullish(),
    // The 5E character the roll is made for: the server applies its features' reroll rules (services/dice.ts,
    // rules/fifthEdition.ts). `weapon` marks a damage roll as a weapon's (Great Weapon Fighting).
    characterId: z.string({ error: 'characterId must be text' }).min(1).max(100).nullish(),
    weapon: z.boolean({ error: 'weapon must be true or false' }).optional(),
    // A die granted to this character, added to the roll and spent from its sheet (utils/featureSpend.ts).
    grantedDie: z
      .object(
        {
          characterId: z.string({ error: 'grantedDie.characterId must be text' }).min(1).max(100),
          ...heldDieFields,
          // Roll the die alone (the roll menu's row, once the roll is seen) in place of adding it to this roll.
          alone: z.boolean({ error: 'grantedDie.alone must be true or false' }).optional(),
        },
        { error: 'grantedDie must be { characterId, index, die, from, featureName }' }
      )
      .nullish(),
    // One use of a feature with an extraD20 rule spent to roll another d20 with the roll's modifiers.
    extraD20: z
      .object(
        {
          characterId: z.string({ error: 'extraD20.characterId must be text' }).min(1).max(100),
          featureIndex: z.number({ error: 'extraD20.featureIndex must be a number' }).int().min(0).max(1000),
          featureName: z.string({ error: 'extraD20.featureName must be text' }).min(1).max(1000),
        },
        { error: 'extraD20 must be { characterId, featureIndex, featureName }' }
      )
      .nullish(),
    // A feature's dice action (rules/fifthEdition.ts DieAction): the server reads the die off the feature, pays its cost and
    // rolls it. The roll's own `kind` says what it is added to, subtracted from or the d20 of.
    dieAction: z
      .object(
        {
          characterId: z.string({ error: 'dieAction.characterId must be text' }).min(1).max(100),
          featureIndex: z.number({ error: 'dieAction.featureIndex must be a number' }).int().min(0).max(1000),
          featureName: z.string({ error: 'dieAction.featureName must be text' }).min(1).max(1000),
          // How many times it takes its number (DieAction picks), and that the roll is another creature's.
          picks: z.number({ error: 'dieAction.picks must be a number' }).int().min(1).max(DIE_PICKS_MAX).optional(),
          other: z.literal(true).optional(),
        },
        { error: 'dieAction must be { characterId, featureIndex, featureName }' }
      )
      .nullish(),
    // An attack roll's: the sheet's attack it is made with, whose ammunition it fires (services/itemUse.ts fireShot). A second
    // roll of the same attack (an extra d20, a reroll) names none. Never a reason to refuse the roll.
    shot: z.object({ characterId: z.string().min(1).max(100), attack: z.string().min(1).max(200) }).nullish().catch(undefined),
    // The attack roll this damage belongs to. Never a reason to refuse the roll: one that is no such roll of this
    // roller's is dropped (services/dice.ts attackOf).
    attackRollId: z.string().max(100).nullish().catch(undefined),
    // The told cast this damage or healing belongs to, likewise dropped where it does not fit (services/dice.ts castOf).
    castEventId: z.string().max(100).nullish().catch(undefined),
    // A damage roll's typed parts, in the order of the expression. Never a reason to refuse the roll: the service
    // keeps them where they fit it and drops them otherwise (rules/effects/damageParts.ts).
    damageParts: z.unknown().optional(),
    // What the flat bonus is made of, kept and dropped likewise (rules/effects/rollTerms.ts).
    terms: z.unknown().optional(),
  },
  { error: 'Dice expression required' }
);

export type DiceRollInput = z.infer<typeof DiceRollSchema>;

/** `dice.hand`: the characters whose dice this page's player throws by hand, all of them. */
export const DiceHandSchema = z.object({ characterIds: z.array(z.string().min(1).max(100)).max(100) }).strict();
