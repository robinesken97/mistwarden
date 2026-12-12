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
import { FEATURE_RECHARGES, FEATURE_USES_MAX, FORETOLD_MAX, type FeatureRecharge } from '../../utils/featureEntries';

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
};
export const notOverspent = [(uses: { used: number; max: number }) => uses.used <= uses.max, { message: 'More uses spent than the feature has' }] as const;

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
  }),
]);
