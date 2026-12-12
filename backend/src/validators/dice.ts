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
export const ROLL_KINDS = ['attack', 'save', 'check', 'damage', 'initiative', 'hitdie', 'custom'] as const;
export type RollKind = (typeof ROLL_KINDS)[number];

import { MAX_ROLL_CHARACTER_NAME_LENGTH, MAX_ROLL_PURPOSE_LENGTH } from './diceLimits';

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
  },
  { error: 'Dice expression required' }
);

export type DiceRollInput = z.infer<typeof DiceRollSchema>;
