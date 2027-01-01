// Added for Mistwarden on 2027-01-01.
/**
 * The cards two house rules add to the DM's event prompts (utils/rules/tableRules.ts), for a character: a lasting injury
 * on a critical hit or a drop to 0 hit points (`lastingInjuries`), and a shock save on damage of half the hit point maximum
 * or more at once that leaves it standing (`shockPrompts`). A campaign table of the card's name is offered with it.
 * Reminders alone, as every card is: nothing is rolled or applied.
 *
 * Two more are about magic items, with no text of the SRD behind them: a potion drunk while another may still work
 * (`potionMixing`), and a Spell Scroll that failed (`scrollMishaps`). As either rule is switched on, the campaign is given a
 * starting table of plain results where it has none of that name; it is the DM's to change, as any table of theirs.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { MAX_TABLES, type RowGives } from '../validators/randomTables';
import { tableRulesOf } from '../utils/rules/tableRules';
import type { EventPrompt } from '../validators/eventPrompts';

export const LASTING_INJURY_TABLE = 'Lasting injuries';
export const SHOCK_TABLE = 'Shock effects';
export const SHOCK_DC = 15;
export const POTION_TABLE = 'Potions mixed';
export const SCROLL_TABLE = 'Failed scrolls';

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
  return withTables(campaignId, called);
}

/** Each card with the campaign's table of its name, where there is one. */
async function withTables(campaignId: string, called: ReadonlyArray<{ prompt: EventPrompt; table: string }>): Promise<EventPrompt[]> {
  const tables = await prisma.campaignTable.findMany({ where: { campaignId }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
  return called.map(({ prompt, table }) => {
    const found = tables.find((t) => named(t, table));
    return found ? { ...prompt, tableId: found.id } : prompt;
  });
}
const named = (table: { name: string }, name: string) => table.name.trim().toLowerCase() === name.toLowerCase();

// ── Magic items ──

const PER_RULE = { potionMixing: POTION_TABLE, scrollMishaps: SCROLL_TABLE } as const;
type ItemRule = keyof typeof PER_RULE;

/** The card of one of these rules with the table it offers; null while the rule is off. */
export async function itemPrompt(campaignId: string, rule: ItemRule, label: string, note: string): Promise<EventPrompt | null> {
  const rules = tableRulesOf((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules);
  if (!rules[rule]) return null;
  const prompt: EventPrompt = { id: rule, label, when: 'turnEnd', who: 'characters', note: note.slice(0, 500), on: true };
  return (await withTables(campaignId, [{ prompt, table: PER_RULE[rule] }]))[0];
}

interface StartingRow { from: number; to: number; text: string; gives?: RowGives }
/** Plain results to begin with, in the app's own words: most of them harmless, for the DM to change. */
const STARTING: Record<ItemRule, { name: string; die: string; rows: StartingRow[] }> = {
  potionMixing: { name: POTION_TABLE, die: 'd10', rows: [
    { from: 1, to: 1, text: 'The potions burn in the stomach.', gives: { damage: [{ dice: '2d6', type: 'poison' }] } },
    { from: 2, to: 2, text: 'The drinker feels sick for a minute.', gives: { effects: [{ name: 'Upset Stomach', conditions: ['poisoned'], rounds: 10 }] } },
    { from: 3, to: 4, text: 'The potion drunk last does nothing.' },
    { from: 5, to: 9, text: 'Both potions work as they should.' },
    { from: 10, to: 10, text: 'The potion drunk last works longer than usual. Decide how long.' },
  ] },
  scrollMishaps: { name: SCROLL_TABLE, die: 'd6', rows: [
    { from: 1, to: 1, text: 'The magic strikes back at the reader.', gives: { damage: [{ dice: '2d6', type: 'force' }] } },
    { from: 2, to: 2, text: 'A flash of light leaves the reader unable to see for a moment.', gives: { effects: [{ name: 'Dazzled', conditions: ['blinded'], rounds: 1 }] } },
    { from: 3, to: 3, text: 'A loud crack can be heard far away.' },
    { from: 4, to: 6, text: 'The words fade and nothing else happens.' },
  ] },
};

/** As a rule is switched on: its starting table, where the campaign has none of the name and room for one. */
export async function startingTables(campaignId: string, rules: Partial<Record<ItemRule, boolean>>): Promise<void> {
  const wanted = (Object.keys(PER_RULE) as ItemRule[]).filter((rule) => rules[rule] === true);
  if (wanted.length === 0) return;
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // The lock the campaign's tables are written under (routes/campaignTables.ts).
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const tables = await tx.campaignTable.findMany({ where: { campaignId }, select: { name: true } });
    const missing = wanted.map((rule) => STARTING[rule]).filter(({ name }) => !tables.some((t) => named(t, name))).slice(0, Math.max(0, MAX_TABLES - tables.length));
    for (const { name, die, rows } of missing) await tx.campaignTable.create({ data: { campaignId, name, die, rows: toJson(rows) } });
  });
}
