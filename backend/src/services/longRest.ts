// Added for Mistwarden on 2026-12-25.
/**
 * One long rest in 24 hours (SRD 5.1, Long Rest). The sheet keeps when its last one ended, in the time the campaign passed
 * since (`longRest`, rules/dayRules.ts): written as 0 by the sheet's own rest, counted on wherever time passes (`time.pass`,
 * a travel day, the days between adventures), and dropped once a day is over.
 *
 * A second one is never stopped: the DM who passes it is asked, the DM whose player takes it from the sheet is told. Only
 * under the campaign's `longRestLimit` and the normal rest length. Nothing is said where no time was passed since the
 * last one: at such a table every rest would look like a second.
 */

import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { lastLongRestOf, longRestAfter, longRestSince, longRestTooSoon } from '../utils/rules/dayRules';
import { restMinutes, tableRulesOf } from '../utils/rules/tableRules';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { tellGms } from './falls';
import { noticeRule } from './ruleNotice';

const counts = (rules: unknown): boolean => { const { longRestLimit, restVariant } = tableRulesOf(rules); return longRestLimit && restVariant === 'normal'; };
const LENGTH = restMinutes('normal', 'long');

/** The campaign's 5E characters whose sheet says when their last long rest ended. */
const rested = async (campaignId: string) => (await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, data: true } }))
  .flatMap((c) => { const last = lastLongRestOf(c.data); return last ? [{ ...c, last }] : []; });

/** Characters whose last change was passed time counted on: when that was written, and when they were played before it. */
// shortcut: in memory; after a server restart one whose time was counted on counts as played then, until the next change.
const counted = new Map<string, { written: number; played: number }>();

/** When a character was last changed by anything but the time counted on here. */
export function playedAt({ id, updatedAt }: Pick<Character, 'id' | 'updatedAt'>): number {
  const held = counted.get(id);
  return held?.written === updatedAt.getTime() ? held.played : updatedAt.getTime();
}

/** Who finished a long rest within 24 hours of the end of one that begins now, as the DM is asked; null for nobody. */
export async function tooSoonToRest(campaignId: string, rules: unknown): Promise<string | null> {
  if (!counts(rules)) return null;
  const soon = (await rested(campaignId)).flatMap(({ name, last }) => { const hours = longRestTooSoon(last, LENGTH); return hours === null ? [] : [`${name}: ${longRestSince(hours)}`]; });
  if (soon.length === 0) return null;
  noticeRule(campaignId, rules, 'longRestLimit');
  return `One long rest in 24 hours. ${soon.join('. ')}`;
}

/** Count passed time on. `rest`: it is a long rest's. `before`: by character, how many of the minutes were before its last one. Never throws: the time has passed. */
export async function passLongRests(campaignId: string, userId: string, rules: unknown, minutes: number, rest: boolean, before: Readonly<Record<string, number>> = {}): Promise<void> {
  if (minutes < 1 || !counts(rules)) return;
  await bestEffort('rests.passed', async () => {
    for (const { id } of await rested(campaignId)) {
      const since = minutes - (before[id] ?? 0);
      if (since < 1) continue;
      let played = 0;
      const written = await prisma.$transaction(async (tx): Promise<Character | null> => {
        if ((await holdCharacter(tx, id))?.campaignId !== campaignId) return null;
        const { data, updatedAt } = await tx.character.findUniqueOrThrow({ where: { id }, select: { data: true, updatedAt: true } });
        played = playedAt({ id, updatedAt });
        const last = lastLongRestOf(data);
        if (!last) return null;
        const { longRest: _last, ...sheet } = data as Record<string, unknown>;
        const after = longRestAfter(last, since, rest);
        return tx.character.update({ where: { id }, data: { data: toJson({ ...sheet, ...(after && { longRest: after }) }) } });
      });
      if (written) counted.set(id, { written: written.updatedAt.getTime(), played });
      if (written) await emitCharacterUpdated(campaignId, written, { characterId: id, userId, tokensChanged: false });
    }
  });
}

/** A player's sheet took a long rest: the DM is told where it is a second one within 24 hours. Never throws. */
export async function tellSecondLongRest(campaignId: string, name: string, stored: unknown, saved: unknown): Promise<void> {
  const [before, now] = [lastLongRestOf(stored), lastLongRestOf(saved)];
  if (!before?.passed || !now || now.passed || now.minutes !== 0) return;
  const hours = longRestTooSoon(before, LENGTH);
  if (hours === null) return;
  await bestEffort('rests.second', async () => {
    const rules = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules;
    if (!counts(rules)) return;
    noticeRule(campaignId, rules, 'longRestLimit');
    await tellGms(campaignId, 'Long rest', `${name} takes a second long rest within 24 hours: ${longRestSince(hours)}.`);
  });
}
