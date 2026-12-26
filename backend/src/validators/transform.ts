// Added for Mistwarden on 2026-12-18.
/** A character's form (services/transform.ts): the socket payloads. */

import { z } from 'zod';

const id = z.string().trim().min(1).max(100);

/** A cast at the table whose new form is still to be chosen: the event and the target's token (`awaitsForm`, services/castForms.ts). */
const cast = z.object({ eventId: id, tokenId: id }).strict();

/** `character.form.start`: the character, the creature from the library, and what turns it: a feature use or a spell; or the creature a waiting cast makes of its target. */
export const FormStartSchema = z.union([z.object({ cast, creatureId: id }).strict(), z.object({
  characterId: id,
  creatureId: id,
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('feature') }).strict(),
    z.object({ kind: z.literal('spell'), name: z.string().trim().min(1).max(100), casterCharacterId: id.optional() }).strict(),
  ]),
}).strict()]);

/** `character.form.options`: of a character's feature, or of a waiting cast. */
export const FormOptionsSchema = z.union([z.object({ cast }).strict(), z.object({ characterId: id }).strict()]);

/** `character.form.revert`, `character.form.view`. */
export const FormCharacterSchema = z.object({ characterId: id }).strict();
