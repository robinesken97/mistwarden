// Added for Mistwarden on 2026-12-25.
/**
 * A rule new to the app acts by its SRD default in a campaign that never chose it. The first time it acts its GMs are told,
 * with where to switch it off, and the default is stored as the campaign's choice: once a campaign, whatever restarts.
 */

import { prisma } from '../config/database';
import { inBackground } from '../utils/backgroundWork';
import type { TableRules } from '../utils/rules/tableRules';
import { tellGms } from './falls';

const NOTICES = {
  waterFire: 'New rule: a creature under water has resistance to fire damage (SRD). To play without it, switch off "Fire under water" in the Rules tab.',
  longCasting: 'New rule: a casting time of a minute or more takes the action of each turn in a fight, with concentration (SRD). To play without it, switch off "Long casting times" in the Rules tab.',
  longRestLimit: 'New rule: you are told of a second long rest within 24 hours of the campaign\'s time, and it can be taken anyway (SRD). To play without it, switch off "One long rest a day" in the Rules tab.',
} as const satisfies Partial<Record<keyof TableRules, string>>;

/** Tell of `rule`, on by default, where the campaign has no word on it yet. Not awaited: what the rule does stands either way. */
export function noticeRule(campaignId: string, stored: unknown, rule: keyof typeof NOTICES): void {
  if (stored && typeof stored === 'object' && rule in stored) return;
  inBackground('the notice of a new rule', async () => {
    // One statement, so of two at once only one tells.
    const first = await prisma.$executeRaw`UPDATE "Campaign" SET "rules" = COALESCE("rules", '{}'::jsonb) || jsonb_build_object(${rule}::text, true) WHERE "id" = ${campaignId} AND NOT jsonb_exists(COALESCE("rules", '{}'::jsonb), ${rule}::text)`;
    if (first > 0) await tellGms(campaignId, 'Rules', NOTICES[rule]);
  });
}
