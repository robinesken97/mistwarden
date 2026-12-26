// Added for Mistwarden on 2026-12-25.
/**
 * Dice rolled at the table and typed in: how a typed total goes through the server's own roll, so that rights, outcome, log
 * and who reads it are those of a roll with that total. A typed total is the player's own switch and is taken in every
 * campaign, marked in the log; a bare die face only where the campaign rolls its dice at the table.
 */

import type { TypedRoll } from '../validators/typedRoll';
import { campaignSettings } from './turnEconomy';

export const FACE_REFUSAL = 'This campaign rolls its dice in the app: roll it here';

/** Why a typed die face is not taken: only a campaign that rolls its dice at the table takes one (automation.dice); null where it is. */
export const typedRefusal = async (campaignId: string): Promise<string | null> =>
  ((await campaignSettings(campaignId)).automation.dice === 'table' ? null : FACE_REFUSAL);

/** What a request with `ask` is answered: what the server would roll, the least its d20 counts as, and the roll's name where the client does not know it. Nothing is rolled or spent. */
export interface Asked { expression: string; floor?: number; purpose?: string }

/** What is rolled for a typed total: no dice, so no reroll rule finds any. */
export const typedExpression = ({ total }: TypedRoll): string => String(total);

/** After a roll's purpose, for the log. */
export const typedWords = ({ natural }: TypedRoll): string => ` (typed${natural ? `, natural ${natural}` : ''})`;
