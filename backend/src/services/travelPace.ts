// Added for Mistwarden on 2027-01-02.
/**
 * The pace the group last travelled at (SRD 5.1, Travel Pace), for what it does in the scene it leads to: at a fast pace -5 to the passive
 * Perception of each of them, and only at a slow one are they able to use Stealth.
 *
 * - Set by `setPace` as a day of travel is stored (services/travelDay.ts) or the party walks on a travel map (services/travelMap.ts), and gone where
 *   that walk is taken back. A ship's has no effect, so it sets none.
 * - Kept until a scene opens without travel since the one before (`paceAtScene`), a rest begins (services/effectClock.ts passTime), a fight starts, or the DM
 *   clears it (`travel.pace.clear`). The scene a travel leads to keeps it.
 * - Who travels: the party's characters and the creatures a player controls (services/sides.ts partyCharacters).
 * - A fight ends it once who is surprised is judged (services/initiative.ts startCombat). One stored while a fight runs does not count in it.
 *
 * What it does is read in services/stealth.ts: the -5 where the campaign counts conditions on rolls, and the Stealth totals of the party left
 * out where `automation.standardActions`, which Hide goes by, is not `manual`. A total is kept all the same, and counts once the pace is cleared.
 *
 * The DMs alone are told of it (`travel.pace`).
 */

import { travelPace, type TravelPace } from '../utils/rules/worldRules';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { beforeFight, changeBeforeFight, type BeforeFight, type KeptPace } from './beforeFight';
import { toGms } from './falls';
import { partyCharacters } from './sides';
import type { EconomyActor, Outcome } from './turnEconomy';

/** `travel.pace`: to the GMs alone; null where none counts any more. */
export interface PaceTold { pace: { pace: TravelPace; passivePerceptionModifier: number; canUseStealth: boolean } | null }

const told = (kept: KeptPace | undefined): PaceTold => {
  if (!kept) return { pace: null };
  const { passivePerceptionModifier, canUseStealth } = travelPace(kept.pace);
  return { pace: { pace: kept.pace, passivePerceptionModifier, canUseStealth } };
};
const tell = (campaignId: string, kept?: KeptPace) => toGms(campaignId, 'travel.pace', (s) => s.emit('travel.pace', told(kept)));

/** The group travelled at this pace, or with null by a way that has none. Never throws: the travel is stored. */
export async function setPace(campaignId: string, pace: TravelPace | null): Promise<void> {
  if (!pace) { await clearPace(campaignId); return; }
  await bestEffort('travel.pace', async () => {
    const kept: KeptPace = { pace, fresh: true };
    if (await changeBeforeFight(campaignId, (now) => ({ ...now, pace: kept }))) await tell(campaignId, kept);
  });
}

/** Forget it, and tell the GMs; false where none was kept. */
export async function clearPace(campaignId: string): Promise<boolean> {
  let cleared = false;
  await bestEffort('travel.pace', async () => {
    cleared = await changeBeforeFight(campaignId, ({ pace, ...rest }) => (pace ? rest : null));
    if (cleared) await tell(campaignId);
  });
  return cleared;
}

/** The table opened another scene: the one the travel led to keeps the pace, the next one does not. */
export async function paceAtScene(campaignId: string): Promise<void> {
  await bestEffort('travel.pace', async () => {
    let gone = false;
    await changeBeforeFight(campaignId, ({ pace, ...rest }) => {
      gone = !!pace && !pace.fresh;
      return !pace ? null : gone ? rest : { ...rest, pace: { pace: pace.pace } };
    });
    if (gone) await tell(campaignId);
  });
}

/** The pace that counts now, or null. `known`: what is kept, where the caller has read it. */
async function paceNow(campaignId: string, known?: Promise<BeforeFight>): Promise<TravelPace | null> {
  const { pace } = await (known ?? beforeFight(campaignId));
  return pace && !getState(campaignId).active ? pace.pace : null;
}

/** Who of these travels at the pace that counts now, and takes this from its passive Perception. */
export async function slowedEyes(campaignId: string, tokens: readonly Token[], known: Promise<BeforeFight>): Promise<{ ids: ReadonlySet<string>; amount: number; label: string } | null> {
  const pace = await paceNow(campaignId, known);
  const amount = pace ? travelPace(pace).passivePerceptionModifier : 0;
  return pace && amount ? { ids: await partyCharacters(campaignId, tokens), amount, label: `${paceName(pace)} (${amount})` } : null;
}

/** "Fast pace". */
export const paceName = (pace: TravelPace): string => `${pace.charAt(0).toUpperCase()}${pace.slice(1)} pace`;

/** Who of these travels at a pace nobody sneaks at, or null where that stops nobody. */
export async function tooFastToSneak(campaignId: string, tokens: readonly Token[]): Promise<{ pace: TravelPace; ids: ReadonlySet<string> } | null> {
  const pace = await paceNow(campaignId);
  return pace && !travelPace(pace).canUseStealth ? { pace, ids: await partyCharacters(campaignId, tokens) } : null;
}

/** `travel.pace.clear`: the group travels no more. */
export async function clearPaceOf(actor: EconomyActor): Promise<Outcome<{ cleared: boolean }>> {
  if (actor.role !== 'GM') return { ok: false, error: 'Only the DM can clear the travel pace' };
  return { ok: true, cleared: await clearPace(actor.campaignId) };
}

/** Send it again to a GM's page that asks for the order; nothing where none is kept, and nothing to anybody else. */
export async function resendPace(campaignId: string, socket: { campaignId?: string; role?: string; emit(event: string, payload: unknown): unknown }): Promise<void> {
  if (socket.role !== 'GM') return;
  const { pace } = await beforeFight(campaignId);
  if (pace && socket.campaignId === campaignId && socket.role === 'GM') socket.emit('travel.pace', told(pace));
}
