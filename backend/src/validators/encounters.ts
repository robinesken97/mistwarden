// Added for Mistwarden on 2027-01-01.
/** The payloads of an encounter in sight and of asking for initiative (services/encounters.ts, services/initiativeAsks.ts). */

import { z } from 'zod';
import { MAX_GROUP_ROLL } from './initiative';

const id = z.string().min(1).max(100);
const among = z.array(id).max(MAX_GROUP_ROLL);

/** `encounter.dismiss`: the open encounter, by the id it was sent with. */
export const EncounterDismissSchema = z.object({ encounterId: id }).strict();

/** `encounter.reset` and `initiative.ask.all`: nothing to say. */
export const NothingSchema = z.object({}).strict();

/** `encounter.start` and `encounter.join`: who joins the fight, which of them are shown to the players first, and which are surprised. */
export const EncounterStartSchema = z.object({
  mapId: id,
  tokenIds: among.min(1, 'Choose at least one creature'),
  show: among.optional(),
  surprised: among.optional(),
}).strict().superRefine((d, ctx) => {
  const joining = new Set(d.tokenIds);
  for (const key of ['show', 'surprised'] as const) {
    if (d[key]?.some((t) => !joining.has(t))) ctx.addIssue({ code: 'custom', path: [key], message: `${key} names a creature that does not join` });
  }
});
export type EncounterStart = z.infer<typeof EncounterStartSchema>;
