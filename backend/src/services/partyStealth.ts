// Added for Mistwarden on 2027-01-01.
/**
 * Sneaking as a group, the DM's steps for many creatures at once. Each creature rolls its own Dexterity (Stealth) check, as SRD 5.1 has
 * it for hiding: no group check and no DC. The totals are kept and told by services/stealth.ts alone.
 *
 * - `stealth.ask.party`: the players' characters on the map shown are asked through a request of the DM's (services/rollRequests.ts).
 * - `stealth.roll.group`: the DM rolls for a list of tokens, as `stealth.roll` for each.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetIsDead } from '../utils/rules/hitPoints';
import type { StealthRollGroup } from '../validators/stealth';
import { openPartyRequest, requestCheck, type CheckState } from './rollRequests';
import { characterSheets } from './sides';
import { rollStealth, shownMap } from './stealth';
import type { EconomyActor, Outcome } from './turnEconomy';

/** By campaign, the asking under way: a second press meanwhile waits for it. */
const asking = new Map<string, ReturnType<typeof askNow>>();

/** Ask every living player's character on the map shown, or give back the request that does so already, whichever DM made it. Those of the request's `unasked` have no player at the table: the DM rolls for them. */
export async function askPartyStealth(io: Server, actor: EconomyActor): Promise<Outcome<{ request: CheckState }>> {
  const { campaignId } = actor;
  const made = asking.get(campaignId) ?? askNow(io, actor).finally(() => { asking.delete(campaignId); });
  asking.set(campaignId, made);
  return made;
}

async function askNow(io: Server, actor: EconomyActor): Promise<Outcome<{ request: CheckState }>> {
  const map = await shownMap(actor.campaignId);
  const open = map && openPartyRequest(actor.campaignId, map.mapId);
  if (open) return { ok: true, request: open };
  const tokens = (map?.tokens ?? []).filter((t) => t.characterId && t.type !== 'object');
  const sheets = await prisma.character.findMany({
    where: { id: { in: tokens.map((t) => t.characterId!) }, campaignId: actor.campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, userId: true, npc: true, data: true },
  });
  const party = await characterSheets(actor.campaignId, sheets.filter((s) => !sheetIsDead(s.data)));
  const targets = tokens.filter((t) => party.has(t.characterId!)).map((t) => ({ tokenId: t.id }));
  if (targets.length === 0) return { ok: false, error: 'No player\'s character is on the map the table is on' };
  return requestCheck(io, actor, { targets, check: { kind: 'skill', skill: 'stealth' } }, map!.mapId);
}

/** Roll for each token by itself, one after the other: one that cannot be rolled for is named in `failed`, and the others go on. */
export async function rollStealthGroup(io: Server, actor: EconomyActor, { tokenIds, mode, bonus }: StealthRollGroup): Promise<Outcome<{ rolls: Array<{ tokenId: string; total: number; rollId: string }>; failed: Array<{ tokenId: string; error: string }> }>> {
  if (actor.role !== 'GM') return { ok: false, error: 'Only the DM can roll Stealth for a group' };
  const rolls: Array<{ tokenId: string; total: number; rollId: string }> = [];
  const failed: Array<{ tokenId: string; error: string }> = [];
  for (const tokenId of new Set(tokenIds)) {
    const rolled = await rollStealth(io, actor, { tokenId, mode, bonus });
    if (!rolled.ok) failed.push({ tokenId, error: rolled.error });
    else if ('total' in rolled) rolls.push({ tokenId, total: rolled.total, rollId: rolled.rollId });
  }
  return { ok: true, rolls, failed };
}
