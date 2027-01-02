// ============================================
// Character request-body schemas.
// Validate the body SHAPE with Zod; game-system-specific validation of the
// `data` sheet stays in validateCharacterData (it depends on the resolved
// gameSystem), so `data` is left as free-form JSON here. On failure the route
// returns the same { error, message } 400 shape it always has.
// ============================================

import { z } from 'zod';
import { GameSystemSchema } from './gameSystem';
import { MAX_TEMPORARY_HIT_POINTS } from '../utils/rules/hitPoints';
import { CHOICE_PICKS_MAX } from '../utils/rules/effects/choices';
import { ChoiceChangeSchema } from './characterChoices';

/** POST /api/characters */
export const CreateCharacterSchema = z.object({
  name: z.string().trim().min(1, 'Character name is required').max(200, 'Character name must be 200 characters or fewer'),
  data: z.any().optional(),
  tokenImageUrl: z.string().nullish(),
  gameSystem: GameSystemSchema.nullish(),
  campaignId: z.string().nullish(),
  // An NPC sheet (true) or a player's character (false) in `campaignId`: its GM's to give alone (routes/characters.ts).
  npc: z.boolean().optional(),
  // One creation: sent again with it (a second press, another tab, a lost answer) no second character is made.
  requestId: z.string().min(1).max(100).optional(),
  // Picks of the sheet's choices (the builder's), made on `data` as the picker makes them (services/characterChoices.ts).
  choiceChanges: z.array(ChoiceChangeSchema).min(1).max(CHOICE_PICKS_MAX).optional(),
});

/** PUT /api/characters/:id */
export const UpdateCharacterSchema = z.object({
  name: z.string().trim().min(1, 'Character name is required').max(200, 'Character name must be 200 characters or fewer').optional(),
  data: z.any().optional(),
  tokenImageUrl: z.string().nullish(),
  gameSystem: GameSystemSchema.nullish(),
  // NPC sheet or player's character in its campaign: its GM's to change alone (routes/characters.ts).
  npc: z.boolean().optional(),
  // This save is a rest: a lasting change that ends with it may be left out (utils/lastingChanges.ts), the card the DM's rest sent is closed and the log says who rested (services/restOffers.ts).
  rest: z.enum(['short', 'long']).optional(),
  // With a long rest that restores hit points: the server fills them, a form's too, to the maximum it knows, in this save.
  healHitPoints: z.literal(true).optional(),
  // The combat event this save's cast is: the slot it spends goes back with the DM's Undo of it (services/takeBack.ts noteCastSlot).
  castEventId: z.string().max(100).optional(),
  // The card this rest answers (`rest.offer`): refused once it is closed. Only with `rest` and `updatedAt`.
  restOffer: z.uuid({ error: 'restOffer must be the id of a rest card' }).optional(),
  // The character's `updatedAt` as the caller loaded it. When sent, the save
  // is refused with 409 if the character has changed since; left out, the
  // save goes ahead whatever happened in between.
  updatedAt: z.iso.datetime({ message: 'updatedAt must be the ISO timestamp the character was loaded with' }).optional(),
  // Picks of the sheet's choices a level-up brings, made on `data` and added to its entry, so that Undo takes them back.
  choiceChanges: z.array(ChoiceChangeSchema).min(1).max(CHOICE_PICKS_MAX).optional(),
}).refine((save) => save.restOffer === undefined || (save.rest !== undefined && save.updatedAt !== undefined && save.data !== undefined), { error: 'restOffer needs data, rest and updatedAt' });

/** What `character.hp.temporary` answers a payload that is not a character's id and a number, and nothing else. */
export const TEMPORARY_HP_PAYLOAD_REFUSAL = 'characterId (string) and temporary (number) are required';
/** What it answers a number of temporary hit points a grant may not give. */
export const TEMPORARY_HP_AMOUNT_REFUSAL =
  `temporary must be a whole number of hit points from 1 to ${MAX_TEMPORARY_HIT_POINTS.toLocaleString('en-US')}`;

/** `character.hp.temporary`: the character, and the temporary hit points it takes in place of any it has. */
export const CharacterTemporaryHpSchema = z.strictObject(
  {
    characterId: z.uuid({ error: TEMPORARY_HP_PAYLOAD_REFUSAL }),
    temporary: z
      .number({ error: TEMPORARY_HP_AMOUNT_REFUSAL })
      .int({ error: TEMPORARY_HP_AMOUNT_REFUSAL })
      .min(1, { error: TEMPORARY_HP_AMOUNT_REFUSAL })
      .max(MAX_TEMPORARY_HIT_POINTS, { error: TEMPORARY_HP_AMOUNT_REFUSAL }),
  },
  { error: TEMPORARY_HP_PAYLOAD_REFUSAL }
);
