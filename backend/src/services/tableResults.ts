// Added for Mistwarden on 2027-01-01.
/**
 * What a random table's result does to creatures: damage, healing and effects, put on them by the DM's word. In `effects: auto` a
 * roll that names its targets does it at once; in the other modes the DM confirms it in the result's window. The server did the
 * rolling (services/randomTables.ts); what comes back with the confirmation is the DM's to change, as a gift's amounts are
 * (services/loot.ts). Damage and healing meet the creature as any do: resistances, temporary hit points, concentration.
 *
 * The effect goes by its own name; the table's is told to nobody.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readTokens } from '../utils/prisma-json';
import type { Effect } from '../utils/rules/effects/model';
import type { ApplyResult, TableEffect } from '../validators/randomTables';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { damageToken, healToken } from '../websocket/handlers/damage';
import { answeredOnce } from './answeredOnce';
import { applyEffect, resolveTargets } from './effects';

/** What became of one creature: what was done, and what could not be. */
export interface AppliedTo { name: string; done: string[]; problems: string[] }
export type Applied = { ok: true; applied: AppliedTo[] } | { ok: false; error: string };

const asEffect = ({ name, conditions = [], modifiers = [], rounds }: TableEffect): Effect => ({
  name, source: { kind: 'manual', name },
  modifiers: [...conditions.map((condition) => ({ kind: 'condition' as const, condition })), ...(modifiers as Effect['modifiers'])],
  duration: rounds === undefined ? { until: 'manual' } : { rounds },
});

const once = answeredOnce<Applied>();

/** Apply a result to its targets, once for a `requestId`. The caller has checked that it is the DM. */
export const applyResult = (io: Server, dm: { campaignId: string; userId: string }, result: ApplyResult): Promise<Applied> => once(dm, result.requestId, () => applyNow(io, dm, result));

async function applyNow(io: Server, { campaignId, userId }: { campaignId: string; userId: string }, { targets, damage = [], healing = 0, effects = [] }: ApplyResult): Promise<Applied> {
  const member = { campaignId, userId, role: 'GM' };
  const found = await resolveTargets(member, targets);
  if (!found.ok) return found;
  const maps = (await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } })).map((m) => ({ id: m.id, tokens: readTokens(m.tokens) }));
  const names = new Map((await prisma.character.findMany({ where: { campaignId, id: { in: found.targets.flatMap((t) => ('characterId' in t ? [t.characterId] : [])) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  const hurts = damage.filter((d) => d.amount > 0);
  const hurtWords = hurts.map((d) => `${d.amount}${d.type ? ` ${d.type}` : ''} damage`);
  const applied: AppliedTo[] = [];
  for (const target of found.targets) {
    const map = 'tokenId' in target ? maps.find((m) => m.tokens.some((t) => t.id === target.tokenId)) : undefined;
    const to: AppliedTo = { name: 'characterId' in target ? names.get(target.characterId) ?? 'A character' : map?.tokens.find((t) => t.id === target.tokenId)?.name ?? 'A creature', done: [], problems: [] };
    applied.push(to);
    try {
      if (hurts.length > 0) {
        let hurt: boolean;
        if ('characterId' in target) {
          hurt = true;
          // No attack deals it, and nothing says that it is magical.
          // shortcut: each type is a hit of its own on a sheet, with its own concentration save; give it all at once once changeCharacterHitPoints takes parts.
          for (const { amount, type } of hurts) hurt = (await changeCharacterHitPoints(io, campaignId, target.characterId, -amount, type ? { type, magical: false, attack: false } : undefined)) && hurt;
        } else hurt = !!map && !('error' in await damageToken(io, campaignId, { mapId: map.id, tokenId: target.tokenId, parts: hurts, traits: { magical: false, attack: false } }));
        if (hurt) to.done.push(...hurtWords); else to.problems.push('It keeps no hit points');
      }
      if (healing > 0) {
        const healed = 'characterId' in target ? await changeCharacterHitPoints(io, campaignId, target.characterId, healing) : !!(await healToken(io, campaignId, target.tokenId, healing));
        if (healed) to.done.push(`${healing} hit points back`); else to.problems.push('It keeps no hit points to heal');
      }
      for (const effect of effects) {
        const put = await applyEffect(io, member, { targets: ['characterId' in target ? { characterId: target.characterId } : { tokenId: target.tokenId }], effect: asEffect(effect) });
        if (put.ok) to.done.push(effect.name); else to.problems.push(put.error);
      }
    } catch (error) {
      // What was done so far stands, so the answer names it and the others get theirs.
      logger.error('A table\'s result could not be applied to one creature', { err: error, campaignId });
      to.problems.push('Something went wrong here: look at the creature, and do the rest by hand');
    }
  }
  return { ok: true, applied };
}
