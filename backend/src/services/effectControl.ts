// Added for Mistwarden on 2026-12-14.
/**
 * Control an effect hands over (Dominate Person): while it holds, its
 * target's tokens are controlled by someone else, and they go back when it
 * ends. Kept on the ActiveEffect row (`control`, `controlRounds`), never in
 * the effect model, so the sheet's rules never see it.
 *
 * - Take: the GM applies an effect with `control` (validators/effects.ts).
 *   As its rows come into force, every token of the target (the token, or
 *   each token bound to the character) gets `controlledBy`; whoever
 *   controlled the first of them is kept as `returnsTo` unless the GM named
 *   one. The row is marked `held`, in the same transaction as the tokens.
 *   A controller who is no longer a player by then leaves it to the DM.
 * - Release: when the row ends, by any path (each runs clearEffectConditions,
 *   which calls releaseControl), or when only the control ends (its own
 *   rounds run out on the row's clock, or `effect.giveBack`), the tokens
 *   still held by that controller go to `returnsTo`; a token the GM has
 *   handed to someone else since keeps its new controller. A `returnsTo`
 *   who is no longer a player gives it to the DM. Ending the control alone
 *   leaves the effect (its conditions) in force.
 * - The control's rounds run out at once, mid-turn too: the action under way
 *   stands (Robin 13.12., p06 Q2 a).
 * - Damage: `endsOnDamage` makes each hit on the target owe the effect's
 *   save again (Robin 13.12., p06 Q3 b): its own save hook where it has one,
 *   else Wisdom against the source's spell save DC. It is rolled and said as
 *   a turn hook's save is (services/effectClock.ts), under the campaign's
 *   `effects` automation, and a success ends the effect.
 *
 * Never throws into the change it follows.
 */

import type { Server } from 'socket.io';
import { Prisma, type ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { uncouple } from '../utils/mounts';
import { readEffects, type HookAction } from '../utils/rules/effects/model';
import { getState as getCombatState } from '../websocket/initiativeState';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import type { ChangedOnly } from '../websocket/changedOnly';
import { canHoldTokens } from './permissions';
import { zonesAfterSides } from './areaZones';
import { afterMaps } from './effectConditions';
import { inForce, resendEffects, type EffectMember, type EffectOutcome } from './effects';
import { runHook, tell, type TurnChange } from './effectClock';
import { clockWritesSheets } from './featureTurn';
import { resendSheetHp, sheetHpReaders, sheetControlChanged } from './sheetHp';
// A cycle (turnUndead.ts deals damage), used at call time only.
import { endTurnedOnDamage } from './turnUndead';
// A cycle (summons.ts reaches this file), used at call time only.
import { summonAfterDamage } from './summons';
// A cycle (nightWatch.ts reaches this file), used at call time only.
import { wakeOnDamage } from './nightWatch';

/** The control part of a row, as stored. `held` once the tokens were handed over. */
export interface EffectControl {
  /** The player who controls the target's tokens; null: the DM. */
  controlledBy: string | null;
  /** Who gets them back; null: the DM. Left out until taken: then whoever controlled them. */
  returnsTo?: string | null;
  endsOnDamage: boolean;
  held?: true;
}

/** A row's control, or null for none (or one that does not read). */
export function readControl(raw: unknown): EffectControl | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const user = (v: unknown) => v === null || (typeof v === 'string' && v.length > 0);
  if (!user(c.controlledBy) || (c.returnsTo !== undefined && !user(c.returnsTo))) return null;
  return {
    controlledBy: c.controlledBy as string | null,
    ...(c.returnsTo !== undefined && { returnsTo: c.returnsTo as string | null }),
    endsOnDamage: c.endsOnDamage === true,
    ...(c.held === true && { held: true as const }),
  };
}

type Target = Pick<ActiveEffect, 'campaignId' | 'targetCharacterId' | 'targetTokenId'>;
const isTargetToken = (row: Target, t: { id: string; characterId?: string | null }) =>
  t.id === row.targetTokenId || (!!row.targetCharacterId && t.characterId === row.targetCharacterId);

/** A bound token that changed hands: its sheet, who controlled it, and who was sent a token of that sheet before. */
interface Handover { campaignId: string; characterId: string; previous: string | null; sentBefore: Set<string> }

/**
 * Give each token of the row's target the controller `decide` names
 * (undefined: leave it), under its map's lock; `inLock` runs first in the
 * same transaction and may call it off (false). The maps written; `handed`
 * is filled with the sheets whose tokens changed hands (see tellSheetReaders).
 */
async function setControllers(
  row: Target,
  decide: (current: string | null) => string | null | undefined,
  inLock?: (tx: Prisma.TransactionClient, first: string | null | undefined) => Promise<boolean>,
  handed: Handover[] = [],
): Promise<string[]> {
  const maps = await prisma.map.findMany({ where: { campaignId: row.campaignId }, select: { id: true, tokens: true } });
  const mapIds = maps.filter((m) => readTokens(m.tokens).some((t) => isTargetToken(row, t))).map((m) => m.id);
  // Who is sent a token of each bound sheet now, before the change, so a controller who loses it is told to drop its hit points.
  const sentBefore = new Map<string, Set<string>>();
  for (const t of maps.flatMap((m) => readTokens(m.tokens)).filter((x) => isTargetToken(row, x) && x.characterId)) {
    if (!sentBefore.has(t.characterId!)) sentBefore.set(t.characterId!, await Promise.resolve().then(() => sheetHpReaders(getSocketInstance(), row.campaignId, t.characterId!)).catch(() => new Set<string>()));
  }
  return withMapsLocked(mapIds, async (tx) => {
    const fresh = await tx.map.findMany({ where: { id: { in: mapIds } }, select: { id: true, tokens: true } });
    const first = fresh.flatMap((m) => readTokens(m.tokens)).find((t) => isTargetToken(row, t));
    if (inLock && !(await inLock(tx, first ? first.controlledBy ?? null : undefined))) return [];
    const written: string[] = [];
    for (const map of fresh) {
      let tokens = readTokens(map.tokens);
      let changed = false;
      for (const t of tokens.filter((x) => isTargetToken(row, x))) {
        const next = decide(t.controlledBy ?? null);
        if (next === undefined || next === (t.controlledBy ?? null)) continue;
        // A new controller ends the token's couplings, as the token route does.
        tokens = uncouple(tokens, t.id).map((x) => (x.id === t.id ? { ...x, controlledBy: next } : x));
        changed = true;
        if (t.characterId && !handed.some((h) => h.characterId === t.characterId)) handed.push({ campaignId: row.campaignId, characterId: t.characterId, previous: t.controlledBy ?? null, sentBefore: sentBefore.get(t.characterId) ?? new Set() });
      }
      if (!changed) continue;
      await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(tokens) } });
      written.push(map.id);
    }
    return written;
  });
}

/**
 * A sheet's token changed hands by an effect: tell its readers as the token route does when the GM sets the controller
 * (services/sheetHp.ts), so the controller's list gains the sheet and the one who lost it drops it.
 */
async function tellSheetReaders(campaignId: string, handed: readonly Handover[]): Promise<void> {
  for (const { characterId, previous, sentBefore } of handed) {
    await bestEffort('sheet hit points after an effect moved control', () => resendSheetHp(getSocketInstance(), campaignId, characterId, sentBefore));
    await bestEffort('sheet readers after an effect moved control', () => sheetControlChanged(getSocketInstance(), campaignId, characterId, previous));
  }
}

/** Rows that have just come into force (by id): hand over the control of those that carry it. */
export async function takeControl(campaignId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await bestEffort('effects.control.take', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), id: { in: [...ids] }, control: { not: Prisma.DbNull } } });
    const maps = new Set<string>();
    const handed: Handover[] = [];
    for (const row of rows) {
      const asked = readControl(row.control);
      if (!asked || asked.held) continue;
      // Who was named may have left or stopped playing since: then the DM has it, as with releaseControl.
      const control = { ...asked, controlledBy: asked.controlledBy && (await canHoldTokens(campaignId, asked.controlledBy)) ? asked.controlledBy : null };
      const written = await setControllers(row, () => control.controlledBy, async (tx, first) => {
        // Still in force and not yet taken: an effect ended meanwhile hands over nothing.
        const now = await tx.activeEffect.findFirst({ where: { id: row.id, pending: false }, select: { control: true } });
        if (!now || readControl(now.control)?.held) return false;
        const returnsTo = control.returnsTo !== undefined ? control.returnsTo : first ?? null;
        await tx.activeEffect.update({ where: { id: row.id }, data: { control: toJson({ ...control, returnsTo, held: true }) } });
        return true;
      }, handed);
      written.forEach((id) => maps.add(id));
    }
    await afterMaps(campaignId, [...maps]);
    await zonesAfterSides(getSocketInstance(), campaignId, maps);
    await tellSheetReaders(campaignId, handed);
  });
}

/** Rows whose control has just ended (the row with it, or the control alone): their tokens go back, as the head of this file says. */
export async function releaseControl(rows: ReadonlyArray<Target & Pick<ActiveEffect, 'id' | 'control'>>): Promise<void> {
  const held = rows.flatMap((row) => {
    const control = readControl(row.control);
    return control?.held ? [{ row, control }] : [];
  });
  if (held.length === 0) return;
  await bestEffort('effects.control.release', async () => {
    const campaigns = new Map<string, Set<string>>();
    const handed: Handover[] = [];
    for (const { row, control } of held) {
      const wanted = control.returnsTo ?? null;
      const returnsTo = wanted && (await canHoldTokens(row.campaignId, wanted)) ? wanted : null;
      // Only a token its controller still holds: the GM's own change since stands.
      const written = await setControllers(row, (current) => (current === control.controlledBy ? returnsTo : undefined), undefined, handed);
      const maps = campaigns.get(row.campaignId) ?? new Set<string>();
      written.forEach((id) => maps.add(id));
      campaigns.set(row.campaignId, maps);
    }
    for (const [campaignId, maps] of campaigns) {
      await afterMaps(campaignId, [...maps]);
      await zonesAfterSides(getSocketInstance(), campaignId, maps);
      // Who controls a token decides who may end the effects on it (effects.state canEnd).
      if (maps.size > 0) await resendEffects(campaignId);
      await tellSheetReaders(campaignId, handed.filter((h) => h.campaignId === campaignId));
    }
  });
}

/** End the control of one row and leave the effect: true where it had one. Race-safe: only one caller takes it off. */
export async function endControl(campaignId: string, id: string): Promise<boolean> {
  const row = await prisma.$transaction(async (tx) => {
    const found = await tx.activeEffect.findFirst({ where: { id, campaignId }, select: { id: true, campaignId: true, targetCharacterId: true, targetTokenId: true, control: true } });
    if (!found || found.control === null) return null;
    const { count } = await tx.activeEffect.updateMany({ where: { id, control: { not: Prisma.DbNull } }, data: { control: Prisma.DbNull, controlRounds: null } });
    return count > 0 ? found : null;
  });
  if (!row) return false;
  await releaseControl([row]);
  await resendEffects(campaignId);
  return true;
}

/** A member left the campaign: what an effect had handed them goes back, whoever's effect it is; the effect stays. Never throws. */
export async function releaseControlOf(campaignId: string, userId: string): Promise<void> {
  await bestEffort('effects.control.left', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), control: { path: ['controlledBy'], equals: userId } }, select: { id: true } });
    for (const { id } of rows) await endControl(campaignId, id);
  });
}

/** `effect.giveBack`: the controller (or the GM) hands the creature back now; the effect stays. */
export async function giveBackControl(member: EffectMember, id: string): Promise<EffectOutcome> {
  const row = await prisma.activeEffect.findFirst({ where: { id, campaignId: member.campaignId }, select: { control: true, hidden: true } });
  const control = readControl(row?.control);
  if (!row || (row.hidden && member.role !== 'GM') || !control?.held) return { ok: false, error: 'That effect hands over no control' };
  if (member.role !== 'GM' && (member.role !== 'PLAYER' || control.controlledBy !== member.userId)) return { ok: false, error: 'Only the one who controls the creature can give it back' };
  if (!(await endControl(member.campaignId, id))) return { ok: false, error: 'That effect hands over no control' };
  return { ok: true };
}

/**
 * The turn has passed (services/effectClock.ts onTurnChange): the control
 * rounds count down as the row's own would, on its clock token's turn start,
 * or at the round's wrap where that token is not in the order. One at 0 ends.
 */
export async function tickControl(campaignId: string, change: TurnChange): Promise<void> {
  await bestEffort('effects.control.clock', async () => {
    const inOrder = new Set(getCombatState(campaignId).combatants.map((c) => c.tokenId));
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), controlRounds: { not: null } }, select: { id: true, clockTokenId: true } });
    const ticking = rows.filter((r) => (change.next !== null && r.clockTokenId === change.next) || (change.roundWrapped && !(r.clockTokenId && inOrder.has(r.clockTokenId))));
    if (ticking.length === 0) return;
    await countDown(campaignId, ticking.map((r) => r.id), 1);
  });
}

/** Time passes outside a fight (`time.pass`): ten control rounds a minute. */
export async function passControlTime(campaignId: string, minutes: number): Promise<void> {
  await bestEffort('effects.control.time', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), controlRounds: { not: null } }, select: { id: true } });
    if (rows.length > 0) await countDown(campaignId, rows.map((r) => r.id), minutes * 10);
  });
}

/** Counted down in the database, so two turn changes at once cannot count one round twice; those at 0 end. */
async function countDown(campaignId: string, ids: string[], by: number): Promise<void> {
  const byHand = !(await clockWritesSheets(campaignId));
  // Read before the count: by hand the DM is told once, as the control runs out.
  const ran = byHand ? await prisma.activeEffect.findMany({ where: { id: { in: ids }, controlRounds: { gt: 0, lte: by } } }) : [];
  await prisma.activeEffect.updateMany({ where: { id: { in: ids }, controlRounds: { gt: 0 } }, data: { controlRounds: { decrement: by } } });
  // The round clock by hand: counted to 0 and left, for the DM to end or the controller to give back.
  if (byHand) {
    await prisma.activeEffect.updateMany({ where: { id: { in: ids }, controlRounds: { lt: 0 } }, data: { controlRounds: 0 } });
    for (const row of ran) {
      const effect = readEffects([row.effect])?.[0];
      // No end button: it would end the whole effect, of which only the control's time is over.
      if (effect) await tell(getSocketInstance(), campaignId, row, effect, `${effect.name}: its control's time is over. Give back on the creature's card ends the control.`, null);
    }
    return;
  }
  const over = await prisma.activeEffect.findMany({ where: { id: { in: ids }, controlRounds: { lte: 0 } }, select: { id: true } });
  for (const { id } of over) await endControl(campaignId, id);
}

/** The save a hit owes: the effect's own save hook (made to end it), else Wisdom against the source's spell save DC. */
export function damageSave(hooks: ReadonlyArray<{ action: HookAction }> | undefined): Extract<HookAction, { save: unknown }> {
  const own = hooks?.map((h) => h.action).find((a): a is Extract<HookAction, { save: unknown }> => 'save' in a);
  return { save: own?.save ?? { ability: 'wis', dc: 'sourceSpellDC' }, onSuccess: 'end' };
}

/**
 * The creature took damage: every effect in force on it whose control ends
 * on damage owes its save (see the head of this file), and a turned undead is
 * so no longer (services/turnUndead.ts). After the change is made and sent.
 * Every path that damages a token without a sheet ends here, so a summoned
 * creature at 0 hit points goes from here too (services/summons.ts).
 */
export async function controlSavesOnDamage(campaignId: string, target: { characterId: string } | { tokenId: string }, io?: Server, changed?: ChangedOnly): Promise<void> {
  await bestEffort('effects.control.damage', async () => {
    const server = io ?? getSocketInstance();
    await endTurnedOnDamage(server, campaignId, target, changed);
    if ('characterId' in target) await wakeOnDamage(campaignId, target.characterId);
    const rows = await prisma.activeEffect.findMany({
      where: { ...inForce(campaignId), control: { not: Prisma.DbNull }, ...('characterId' in target ? { targetCharacterId: target.characterId } : { targetTokenId: target.tokenId }) },
    });
    for (const row of rows) {
      const control = readControl(row.control);
      const effect = readEffects([row.effect])?.[0];
      if (!control?.held || !control.endsOnDamage || !effect) continue;
      await runHook(server, campaignId, { row, effect, hook: { at: 'turnEnd', of: 'target', action: damageSave(effect.hooks) } });
    }
  });
  if ('tokenId' in target) await summonAfterDamage(campaignId, target.tokenId);
}
