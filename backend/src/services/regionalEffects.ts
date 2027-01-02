// Added for Mistwarden on 2027-01-02.
/**
 * The regional effects of a lair (SRD 5.1, Legendary Creatures: the region round a creature's lair is changed by its presence).
 *
 * The DM says that a scene is a creature's lair by the creature's token on it (`initiative.lair.set` with `mapId`). The mark is kept
 * with the token's other state (utils/creatureState.ts `lair`), so it is there outside a fight, and a fight that starts takes it over:
 * its lair actions come on count 20 without another word (services/lairTurn.ts). What the stat block's text lets roll, dice or a
 * chance, the DM rolls in secret; a save or a check it names is theirs to ask for.
 *
 * All of it is the DMs' alone: a player is not told of the mark, the effects or the creature.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { regionalEffectsOf, lairOf, type RegionalEffect } from '../utils/creatureActions';
import { readCreatureState } from '../utils/creatureState';
import { readTokens } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { getState, storeQuietly } from '../websocket/initiativeState';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import { isStatBlockCreature, writeState } from './creatureCombat';
import { rollForMember, type DiceRoller } from './dice';

/** One lair of a scene. `gone`: its creature is at 0 hit points; what its text says then is the DM's to read. */
export interface RegionalLair { tokenId: string; name: string; gone: boolean; effects: RegionalEffect[] }
type Outcome<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

/** The lairs of a map with what their regional effects are; null for a map that is not the campaign's. */
export async function regionalLairs(campaignId: string, mapId: string): Promise<RegionalLair[] | null> {
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
  if (!map) return null;
  const marked = getState(campaignId).lairs;
  return readTokens(map.tokens).flatMap((t) => {
    if (!isStatBlockCreature(t) || !(readCreatureState(t.creatureState).lair || marked?.[t.id])) return [];
    const effects = regionalEffectsOf(t.statBlock);
    return effects.length > 0 ? [{ tokenId: t.id, name: tokenDisplayName(t), gone: !!t.hp && t.hp.current <= 0, effects }] : [];
  });
}

/** `lair.regional` to the DMs, after a mark changed. */
export async function sendRegionalLairs(io: Server, campaignId: string, mapId: string): Promise<void> {
  await bestEffort('lair.regional', async () => {
    const lairs = await regionalLairs(campaignId, mapId);
    if (!lairs) return;
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('lair.regional', { mapId, lairs });
    }
  });
}

/** The DM says that the scene is this creature's lair, or is not. `acts`: it has lair actions, so a fight it is in waits for them. */
export async function markLair(campaignId: string, { mapId, tokenId, inLair }: { mapId: string; tokenId: string; inLair: boolean }): Promise<Outcome<{ acts: boolean }>> {
  const written = await writeState<boolean>(campaignId, mapId, tokenId, (token) => {
    if (inLair && !lairOf(token.statBlock)) return { error: 'Its stat block has no lair actions or regional effects' };
    return { state: { ...readCreatureState(token.creatureState), ...(inLair ? { lair: true as const } : { lair: undefined }) }, out: (lairOf(token.statBlock)?.lairActions.length ?? 0) > 0 };
  });
  if (!written || 'error' in written) return { ok: false, error: written?.error ?? 'Nothing to change' };
  return { ok: true, acts: written.out };
}

/** A new fight: the creatures whose lair the scene is have their lair actions in it. */
export async function lairsAtCombatStart(campaignId: string): Promise<void> {
  await bestEffort('lair.start', async () => {
    const order = getState(campaignId).combatants;
    const maps = await prisma.map.findMany({ where: { campaignId, id: { in: [...new Set(order.map((c) => c.mapId))] } }, select: { tokens: true } });
    const own = maps.flatMap((m) => readTokens(m.tokens)).filter((t) => isStatBlockCreature(t) && readCreatureState(t.creatureState).lair && lairOf(t.statBlock)!.lairActions.length > 0).map((t) => t.id);
    const state = getState(campaignId);
    const marks = own.filter((id) => !state.lairs?.[id] && state.combatants.some((c) => c.tokenId === id));
    if (marks.length === 0) return;
    state.lairs = { ...state.lairs, ...Object.fromEntries(marks.map((id) => [id, {}])) };
    storeQuietly(campaignId);
  });
}

/** One roll of a regional effect, the DM's secret one. `happens`: whether a chance came up. */
export async function rollRegional(io: Server, by: DiceRoller, at: { mapId: string; tokenId: string; effect: number; roll: number }): Promise<Outcome<{ total: number; words: string; happens?: boolean }>> {
  const lair = (await regionalLairs(by.campaignId, at.mapId))?.find((l) => l.tokenId === at.tokenId);
  if (!lair) return { ok: false, error: 'This scene is not marked as that creature\'s lair' };
  const effect = lair.effects[at.effect];
  const asked = effect?.rolls[at.roll];
  if (!asked) return { ok: false, error: 'That regional effect has no such roll' };
  const { expression, words, chance } = asked;
  const rolled = await rollForMember(io, by, {
    expression, characterName: lair.name.slice(0, 100), purpose: effect.name.slice(0, 100), label: words.slice(0, 100), kind: 'custom', tokenId: at.tokenId, mapId: at.mapId, secret: true,
  });
  if (!rolled.ok) return { ok: false, error: rolled.error };
  const total = rolled.roll.result;
  return { ok: true, total, words, ...(chance !== undefined && { happens: total <= chance }) };
}
