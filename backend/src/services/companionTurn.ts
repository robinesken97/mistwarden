// Added for Mistwarden on 2027-01-02.
/**
 * What binds a companion to its owner beside its numbers (a stat block's `growth.bond`; utils/companionGrowth.ts CompanionBond). The owner is
 * the character its numbers are read off (services/companions.ts ownerOf).
 *
 * - `turn: 'owner'`: in the order it stands right behind its owner, with the owner's number, and rolls none of its own that counts
 *   (websocket/initiativeState.ts sortCombatants). What it does on its owner's own turn counts as well as on the one right after it.
 * - `command: 'bonus'`: all it does of itself is move, Dodge and react. Any other action, an attack or a spell costs its owner's bonus action, taken as
 *   the companion acts, once for that turn: Multiattack needs one command. A second command in the same round is refused, as there is no bonus action left.
 *   Without an owner in the fight who can act it is free. By `automation.standardActions` as every cost of a turn: refused on `auto`, told on
 *   `suggest`, nothing by hand; the DM is never refused. Taken back with the action it was spent on.
 * - `returns: 'long'`: after a long rest the DM lets pass it has all its hit points again, one that had fallen too. With the clock by hand the DM is told.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { bondOf } from '../utils/companionGrowth';
import { withMapsLocked } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { ChangedOnly } from '../websocket/changedOnly';
import { economyOf, getState, type TurnEconomy } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { ownerOf } from './companions';
import { sendMapNow } from './creatureCombat';
import { tellGms } from './falls';
import { changeEconomy, incapacitatedRefusal, mapTokens, modeOf, spendsSlot, type CampaignSettings } from './turnEconomy';

/** The characters these tokens stand behind in the order, by token id. */
export async function leadersOf(campaignId: string, tokens: readonly Token[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const token of tokens) {
    const owner = bondOf(token.statBlock)?.turn === 'owner' ? await ownerOf(prisma, campaignId, token) : null;
    if (owner) out.set(token.id, owner.id);
  }
  return out;
}

/** A command ready to be taken: its owner's token in the fight. */
export interface Command { ownerTokenId: string; strict: boolean; spend: boolean }

/** What an action of this creature asks of its owner; null for one that is bound by no command, or whose owner cannot give one. */
export async function commandFor(campaignId: string, role: string | undefined, token: Token, settings: CampaignSettings, spend?: boolean): Promise<Command | null> {
  const mode = modeOf(settings.automation, 'standardActions');
  const fight = getState(campaignId);
  if (mode === 'manual' || !fight.active || bondOf(token.statBlock)?.command !== 'bonus') return null;
  const owner = await ownerOf(prisma, campaignId, token);
  const entry = owner && fight.combatants.find((c) => c.characterId === owner.id);
  const standing = entry && (await mapTokens(campaignId, entry.mapId))?.tokens.find((t) => t.id === entry.tokenId);
  // Asked as of a player's, so that an owner who cannot act is known in every role.
  if (!standing || (await incapacitatedRefusal(campaignId, 'PLAYER', standing)).refusal) return null;
  return { ownerTokenId: standing.id, strict: mode === 'auto' && role !== 'GM', spend: spendsSlot(mode, spend) };
}

const NO_COMMAND = 'Its owner has no bonus action left to command it: it can move, Dodge and react';

/** Take it for the act `id` of `tokenId`, in one step with its check. `undo` gives it back. */
export function takeCommand(campaignId: string, tokenId: string, id: string, { ownerTokenId, strict, spend }: Command): { ok: true; warning?: string; undo: () => void } | { ok: false; error: string } {
  const { turnId } = getState(campaignId);
  let warning: string | undefined;
  const taken = changeEconomy(campaignId, ownerTokenId, (e) => {
    const { commanded } = e;
    if (commanded?.tokenId === tokenId && commanded.turnId === turnId) return { ...e, commanded: { ...commanded, acts: [...commanded.acts, id] } };
    if (e.bonus) {
      if (strict) return NO_COMMAND;
      warning = NO_COMMAND;
      return null;
    }
    return spend ? { ...e, bonus: true, commanded: { tokenId, ...(turnId && { turnId }), acts: [id] } } : null;
  });
  return taken.ok ? { ok: true, ...(warning && { warning }), undo: () => { releaseCommand(campaignId, tokenId, id); } } : taken;
}

/** What the act `id` was counted as (combatCosts.ts takeClaim), with the command a companion needs for it: a refusal gives both back, and so does `undo`. */
export async function withCommand<T extends { ok: true; warnings: string[]; undo: (() => boolean) | null }>(campaignId: string, role: string | undefined, token: Token, settings: CampaignSettings, spend: boolean | undefined, id: string, counted: T): Promise<T | { ok: false; error: string }> {
  const command = await commandFor(campaignId, role, token, settings, spend);
  const order = command && takeCommand(campaignId, token.id, id, command);
  if (!order) return counted;
  if (!order.ok) {
    counted.undo?.();
    return order;
  }
  const { undo } = counted;
  return { ...counted, warnings: [...counted.warnings, ...(order.warning ? [order.warning] : [])], undo: () => { order.undo(); return undo?.() ?? true; } };
}

/** The act was taken back: the command it was given for too, once it was the last of it. Whether anything changed. */
export function releaseCommand(campaignId: string, tokenId: string, id: string): boolean {
  const owner = getState(campaignId).combatants.find((c) => { const { commanded } = economyOf(c); return commanded?.tokenId === tokenId && commanded.acts.includes(id); });
  if (!owner) return false;
  return changeEconomy(campaignId, owner.tokenId, ({ commanded, ...e }): TurnEconomy => {
    const acts = commanded!.acts.filter((a) => a !== id);
    return acts.length > 0 ? { ...e, commanded: { ...commanded!, acts } } : { ...e, bonus: false };
  }).ok;
}

/** A long rest has passed: the companions that come back have all their hit points. Never throws. */
export async function companionsReturn(io: Server, campaignId: string, byHand: boolean): Promise<void> {
  await bestEffort('companions.return', async () => {
    const hurt = (t: Token) => !t.characterId && bondOf(t.statBlock)?.returns === 'long' && !!t.hp && t.hp.current < t.hp.max;
    for (const map of await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } })) {
      const due = readTokens(map.tokens).filter(hurt);
      if (due.length === 0) continue;
      const names = due.map(tokenDisplayName).join(', ');
      if (byHand) {
        await tellGms(campaignId, 'Long rest', `Long rest: ${names} would have all hit points again. Set them by hand.`, due[0].id);
        continue;
      }
      await withMapsLocked([map.id], async (tx) => {
        const fresh = await tx.map.findUnique({ where: { id: map.id }, select: { tokens: true } });
        const back = readTokens(fresh?.tokens ?? null).map((t) => {
          if (!hurt(t)) return t;
          const { owed: _owed, ...hp } = t.hp! as NonNullable<Token['hp']> & { owed?: unknown };
          return { ...t, hp: { ...hp, current: hp.max }, conditions: (t.conditions ?? []).filter((c) => !/^(unconscious|dead)$/i.test(c.trim())) };
        });
        if (fresh) await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(back) } });
      });
      await sendMapNow(io, campaignId, map.id, 'everyone', new ChangedOnly());
      await tellGms(campaignId, 'Long rest', `Long rest: ${names} ${due.length === 1 ? 'has' : 'have'} all hit points again.`, due[0].id);
    }
  });
}
