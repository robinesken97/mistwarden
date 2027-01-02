// Added for Mistwarden on 2027-01-01.
/**
 * Two potions in one body (the table rule `potionMixing`, off by default): as a character drinks one while another may still
 * work, the DMs get a card with the campaign's table for it (services/optionalPrompts.ts). Nobody else is told, and what comes
 * of it is the DM's to roll and apply.
 *
 * Whether another still works: an effect of a potion is on the character, or it drank one less than an hour ago. How long a
 * potion lasts is text the server does not read, so the hour stands for all of them and the card says "may". A healing
 * potion is over at once: it meets another, and nothing meets it. The hour is counted by the time the campaign lets pass.
 */

import type { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { readEffects } from '../utils/rules/effects/model';
import { tableRulesOf } from '../utils/rules/tableRules';
import type { ItemDrunk } from '../validators/itemUse';
import { bestEffort } from '../websocket/utils';
import { inForce } from './effects';
import { minutesWaiting } from './calendar';
import { promptAbout } from './eventPrompts';
import type { ItemActor, Outcome } from './itemUse';
import { itemPrompt } from './optionalPrompts';
import { campaignSettings } from './turnEconomy';

const WORKS_MINUTES = 60;
const KEY = 'potion:';
const POTION = /\b(potion|elixir|philter)\b/i;
const OVER_AT_ONCE = /\bhealing\b/i;

export async function potionDrunk(io: Server, { campaignId }: ItemActor, character: Character, { itemName }: ItemDrunk): Promise<Outcome> {
  if (!tableRulesOf((await campaignSettings(campaignId)).rules).potionMixing) return { ok: true };
  const id = { campaignId_key: { campaignId, key: `${KEY}${character.id}` } };
  const [clock, rows] = await Promise.all([
    prisma.timeClock.findUnique({ where: id }),
    prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: character.id }, select: { effect: true }, orderBy: { createdAt: 'desc' } }),
  ]);
  const inEffect = rows.flatMap((r) => readEffects([r.effect]) ?? []).find((e) => e.source.kind === 'item' && POTION.test(e.source.name))?.source.name;
  // The effect of the potion just drunk may be on already: then the one before it is the clock's.
  const before = (clock && clock.minutes > 0 ? clock.source : undefined) ?? (inEffect !== itemName ? inEffect : undefined);
  if (!OVER_AT_ONCE.test(itemName)) {
    // The minutes that wait to pass (services/calendar.ts) were before it was drunk.
    const minutes = WORKS_MINUTES + await minutesWaiting(campaignId);
    await prisma.timeClock.upsert({ where: id, create: { ...id.campaignId_key, minutes, source: itemName }, update: { minutes, source: itemName } });
  }
  if (before) {
    // Not waited for: the time it takes would tell.
    void bestEffort('potions.mixed', async () => {
      const prompt = await itemPrompt(campaignId, 'potionMixing', 'Potions mixed', `${itemName} was drunk while ${before} may still work.`);
      if (prompt) await promptAbout(io, campaignId, prompt, character);
    });
  }
  return { ok: true };
}

/** Time passes: what was drunk that long ago works no more. */
export async function passPotions(campaignId: string, minutes: number): Promise<void> {
  if (minutes < 1) return;
  await bestEffort('time.potions', async () => {
    const mine = { campaignId, key: { startsWith: KEY } };
    await prisma.timeClock.deleteMany({ where: { ...mine, minutes: { lte: minutes } } });
    await prisma.timeClock.updateMany({ where: mine, data: { minutes: { decrement: minutes } } });
  });
}
