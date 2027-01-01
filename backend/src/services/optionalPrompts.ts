// Added for Mistwarden on 2027-01-01.
/**
 * The cards two house rules add to the DM's event prompts (utils/rules/tableRules.ts), for a character: a lasting injury
 * on a critical hit or a drop to 0 hit points (`lastingInjuries`), and a shock save on damage of half the hit point maximum
 * or more at once that leaves it standing (`shockPrompts`). A campaign table of the card's name is offered with it.
 * Reminders alone, as every card is: nothing is rolled or applied.
 */

import { prisma } from '../config/database';
import { tableRulesOf } from '../utils/rules/tableRules';
import type { EventPrompt } from '../validators/eventPrompts';

export const LASTING_INJURY_TABLE = 'Lasting injuries';
export const SHOCK_TABLE = 'Shock effects';
export const SHOCK_DC = 15;

export interface Hurt { before: number; after: number; max: number; damage: number; critical: boolean }

const INJURY: EventPrompt = { id: 'lasting-injury', label: 'Lasting injury', when: 'critical', who: 'characters', note: 'Decide whether the blow leaves a lasting injury.', on: true };
const SHOCK: EventPrompt = { id: 'shock', label: 'Shock', when: 'bigHit', who: 'characters', save: { ability: 'con', dc: SHOCK_DC }, note: 'On a failure, a short-lived effect of the shock takes hold.', on: true };

export const injures = ({ before, after, damage, critical }: Hurt): boolean => damage > 0 && (critical || (before > 0 && after <= 0));
export const shocks = ({ after, max, damage }: Hurt): boolean => max > 0 && after > 0 && damage * 2 >= max;

/** The cards this change of a character's hit points calls for, by the campaign's rules. */
export async function optionalPrompts(campaignId: string, hurt: Hurt): Promise<EventPrompt[]> {
  if (hurt.damage <= 0) return [];
  const rules = tableRulesOf((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules);
  const called = [
    ...(rules.lastingInjuries && injures(hurt) ? [{ prompt: INJURY, table: LASTING_INJURY_TABLE }] : []),
    ...(rules.shockPrompts && shocks(hurt) ? [{ prompt: SHOCK, table: SHOCK_TABLE }] : []),
  ];
  if (called.length === 0) return [];
  const tables = await prisma.campaignTable.findMany({ where: { campaignId }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
  return called.map(({ prompt, table }) => {
    const found = tables.find((t) => t.name.trim().toLowerCase() === table.toLowerCase());
    return found ? { ...prompt, tableId: found.id } : prompt;
  });
}
