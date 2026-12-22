// Added for Mistwarden on 2026-12-18.
/** A character's form (services/transform.ts): the socket payloads. */

import { z } from 'zod';

const id = z.string().trim().min(1).max(100);

/** `character.form.start`: the character, the creature from the library, and what turns it: a feature use or a spell. */
export const FormStartSchema = z.object({
  characterId: id,
  creatureId: id,
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('feature') }).strict(),
    z.object({ kind: z.literal('spell'), name: z.string().trim().min(1).max(100), casterCharacterId: id.optional() }).strict(),
  ]),
}).strict();

/** `character.form.revert`, `character.form.view`, `character.form.options`. */
export const FormCharacterSchema = z.object({ characterId: id }).strict();
