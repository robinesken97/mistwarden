// Added for Mistwarden on 2026-12-26.
/**
 * Switching on a state of a feature (model.ts FeatureState: Rage, Sacred Weapon, Empty Body, Holy Nimbus, Draconic Presence), one
 * way for all of them. It is asked for as any effect is, by `effect.apply` on the holder with the state's key, and the stored
 * sheet says what it is and takes:
 *
 * - A use of the feature where the sheet counts them (Rage), or its `cost` from the feature that pays (4 ki, a use of Channel
 *   Divinity), in the transaction that makes the effect: neither stands without the other. A player with too little left is
 *   refused; the DM goes on and takes nothing. A sheet that does not count what pays gives nothing, and that is said.
 * - Its `action` of the turn, in a fight on its own turn, by `automation.standardActions` as every feature's (services/combatCosts.ts).
 * - It starts once: where the state is on already, from another device or by hand on the sheet, nothing is taken and nothing added.
 *   One the DM keeps hidden counts for the DM alone, so a player is not told of it, and one started hidden takes and changes nothing on the sheet.
 * - With `concentration` the sheet concentrates on the feature from then on (SRD 5.1: "as if you were casting a concentration
 *   spell"), and what it concentrated on before is over with the effects that held. With `noSpells` (Rage) a concentration it holds
 *   ends where the campaign's concentration rule is on Auto.
 * - On its own first turn a surprised holder whose feature says so (`actSurprised`: Feral Instinct) can switch it on, and is surprised no more. With
 *   `automation.effects` on `manual`, and for a state started hidden, the mark is the DM's to take off.
 *
 * - One of a `group` ends another of it that is on. Where it may be a `change` (model.ts), it costs that one's action alone and has the time that is
 *   left. One that goes `with` another state is refused while that is off, and while another of its group is picked already (services/statePicks.ts).
 *
 * `undoSwitch` (`effect.end` with `undo`) takes it back: the effect ends, and the use, the points and the action come back; the temporary hit points a rage's start gave go. Only until
 * its clock has run a round or, for one without rounds, for UNDO_MS. After a change the one of before is on again. A concentration it ended does not come back.
 *
 * Every other effect goes on as services/effects.ts applyEffect puts it.
 */

import type { ActiveEffect, Character, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { giveNamedCostBack, spendRefusal, takeNamedCost } from '../utils/featureSpend';
import { collectSheetFeatures, readFeatureUses } from '../utils/featureEntries';
import { readTokens, toJson } from '../utils/prisma-json';
import { baseFeatureName } from '../utils/rules/effects';
import { withFeatureTempHp } from '../utils/rules/effects/featureTempHp';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { namedLeft } from '../utils/rules/effects/dice';
import { collectModifiers, sheetStates, switchableStates } from '../utils/rules/effects/evaluate';
import { RAGE_STATE } from '../utils/rules/effects/states';
import { noteSpent } from './turnEvents';
import { costPayerNames, type FeatureCost } from '../utils/rules/fifthEdition';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import type { EffectApply } from '../validators/effects';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { emitCharacterUpdated } from '../websocket/utils';
import { FRENZY, slotClaim, takeClaim } from './combatCosts';
import { concentrationMode } from './creatureConcentration';
import { rollOneDie } from './effectClock';
import { clearEffectConditions, setEffectConditions, type EndedRow } from './effectConditions';
import { applyEffect, campaignEffectsMode, endRows, inForce, markEffect, mayEnd, resendEffects, resolveTargets, type EffectMember, type EffectOutcome, type WithinApply } from './effects';
import { featureUser } from './featureHeal';
import { placedTokens } from './fogCover';
import { byHand } from './idleTurn';
import { resendInitiativeState } from './initiative';
import { afterUse, cameWith } from './moments';
import { emitHitPoints } from './sheetHp';
import { lightUp } from './stateLights';
import { askPicks } from './statePicks';
import { formOf } from './transform';
import { changeEconomy, mapTokens, markSurprised, surpriseRefusal } from './turnEconomy';
import { giveBack } from './turnCosts';

/** How long a state that counts no rounds can be taken back. */
export const UNDO_MS = 10 * 60 * 1000;

/** It cannot be switched on: thrown in the transaction, so the effect goes back with it. */
class NotPaid extends Error {}
/** It is on already: nothing is written. `ids`: the rows it is on by, none where the sheet keeps it. */
class OnAlready extends Error { constructor(readonly ids: string[]) { super('on already'); } }

type Switched = NonNullable<Effect['switched']>;
const switchedOf = (row: Pick<ActiveEffect, 'effect'>): Switched | undefined => readEffects([row.effect])?.[0]?.switched;

/** The character an effect is put on, named by itself or by its token. */
async function holderOf(campaignId: string, [target, more]: EffectApply['targets']): Promise<Character | null> {
  if (!target || more) return null;
  let id = 'characterId' in target ? target.characterId : undefined;
  if (!id && 'tokenId' in target) id = (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === target.tokenId)?.characterId ?? undefined;
  return id ? prisma.character.findFirst({ where: { id, campaignId, gameSystem: 'FIFTH_EDITION' } }) : null;
}

/** What switching the state on takes of the sheet: its cost from the feature that pays, else a use counted on a row of its own name. Null where the sheet counts neither. */
function priceOf(sheet: unknown, { name, cost }: { name: string; cost?: FeatureCost }): FeatureCost | null {
  const features = collectSheetFeatures(sheet);
  if (cost && namedLeft(features, costPayerNames(cost), sheet) !== undefined) return cost;
  // "Channel Divinity: Sacred Weapon" is Sacred Weapon, "Draconic Presence (Awe)" is Draconic Presence.
  const own = features.find((f) => readFeatureUses(f.uses) && baseFeatureName(f.name).replace(/^channel divinity:\s*/, '') === baseFeatureName(name));
  return own ? { from: own.name } : null;
}

/** A state's key as words: "sacred-weapon", "sacred weapon". */
const nameOfState = (key: string): string => key.replace(/-/g, ' ');

/** Why the creature a state names is not within its feet; null where it is, where the holder stands nowhere, and for one this member may not name (applyEffect refuses it). */
async function tooFar(member: EffectMember, holderId: string, name: string, feet: number, foe: NonNullable<EffectApply['markTarget']>, held?: { token: Token; mapId: string }): Promise<string | null> {
  const resolved = await resolveTargets(member, [foe]);
  if (!resolved.ok) return null;
  const [target] = resolved.targets;
  const placed = await placedTokens(member.campaignId);
  const own = held ?? placed.find((p) => p.token.characterId === holderId);
  const map = own && await mapTokens(member.campaignId, own.mapId);
  if (!map) return null;
  const here = placed.filter((p) => p.mapId === own.mapId && ('tokenId' in foe && foe.tokenId ? p.token.id === foe.tokenId : 'characterId' in target && p.token.characterId === target.characterId));
  if (here.length === 0) return `${name} reaches ${feet} feet, and the creature is not on its holder's map`;
  const away = Math.min(...here.map((p) => tokenDistanceFt(own.token, p.token, map)));
  return away > feet ? `${name} reaches ${feet} feet, and the creature is ${away} feet away` : null;
}

/** `applyEffect` for a request of a member: a feature's state goes on as the head of this file says. */
export async function switchOn(io: Server, member: EffectMember, data: EffectApply, /** As applyEffect's, for an effect that is no such state. */ within?: WithinApply): Promise<EffectOutcome<{ applied: string[]; pending: string[]; created: string[]; warning?: string }>> {
  // A spell that puts its target into the same state is the spell's own effect.
  const key = data.effect.source.kind === 'feature' ? data.effect.inState?.key : undefined;
  const holder = key ? await holderOf(member.campaignId, data.targets) : null;
  const state = holder && switchableStates(sheetAsRead(holder.gameSystem, holder.data)).find((s) => s.key === key);
  if (!holder || !state) return applyEffect(io, member, data, within);
  if (state.notBegun) return { ok: false, error: `${state.name} has no uses yet` };
  if (state.foeWithin && !data.markTarget) return { ok: false, error: `Choose the creature for ${state.name} first` };
  const { campaignId } = member;
  const gm = member.role === 'GM';
  // Only somebody who may spend from the sheet: the state is its holder's own, whoever put the same name on it.
  const barred = await spendRefusal(member, holder.id, 'the features');
  if (barred) return { ok: false, error: barred.error };
  if (formOf(sheetAsRead(holder.gameSystem, holder.data))?.mind === 'form') return { ok: false, error: 'A creature in that form does not have its own features' };
  if (!gm && data.dice === 'hand') byHand(campaignId, { characterId: holder.id });
  const sheetNow = sheetAsRead(holder.gameSystem, holder.data);
  const wakes = collectModifiers({ sheet: sheetNow }).some(({ modifier: m }) => m.kind === 'actSurprised' && m.state === state.key);
  const siblings = state.group ? switchableStates(sheetNow).filter((s) => s.group === state.group && s.key !== state.key) : [];
  const user = state.action || state.change?.action || wakes ? await featureUser(member, holder.id, wakes) : null;
  if (user && !user.ok) return user;
  const warnings = [...(user?.warnings ?? [])];
  const fight = getState(campaignId);
  const startled = wakes && !!user?.own && fight.active && fight.currentTokenId === user.own.token.id && !!surpriseRefusal(fight.combatants.find((c) => c.tokenId === user.own!.token.id), user.settings.rules, 'act');
  const ends = startled && !data.hidden && (await campaignEffectsMode(campaignId)) !== 'manual';
  if (startled && !ends) warnings.push(`${state.name} lets it act while surprised: take the Surprised mark off by hand`);
  if (state.foeWithin) {
    const far = await tooFar(member, holder.id, state.name, state.foeWithin, data.markTarget!, user?.own);
    if (far && !gm) return { ok: false, error: far };
    if (far) warnings.push(far);
  }
  const ended: EndedRow[] = [];
  const replaced: EndedRow[] = [];
  const changed: { sheet?: Character; tempHp?: true } = {};
  let turn: { undo: (() => boolean) | null } | null = null;
  try {
    const done = await applyEffect(io, member, { ...data, effect: { ...state.effect, switched: {} } as Effect, sourceCharacterId: holder.id, sourceTokenId: undefined }, async (tx, applied, created) => {
      const [id] = created;
      if (!id) return;
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${holder.id} FOR UPDATE`;
      const read = async () => sheetAsRead(holder.gameSystem, (await tx.character.findUniqueOrThrow({ where: { id: holder.id } })).data) as Record<string, Prisma.JsonValue>;
      const others = (await tx.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: holder.id, id: { not: id }, ...(!gm && { hidden: false }) } }))
        .flatMap((row) => (readEffects([row.effect]) ?? []).map((effect) => ({ id: row.id, effect })));
      let sheet = await read();
      if (sheetStates(sheet, others.map((o) => o.effect)).has(state.key)) throw new OnAlready(others.filter((o) => o.effect.inState?.key === state.key).map((o) => o.id));
      if (state.with && !sheetStates(sheet, others.map((o) => o.effect)).has(state.with)) throw new NotPaid(`${state.name} goes with ${nameOfState(state.with)}, which is not on`);
      const instead = others.filter((o) => siblings.some((s) => s.key === o.effect.inState?.key));
      if (instead.length > 0 && state.with && !state.change && !gm) throw new NotPaid(`${instead[0].effect.name} is picked already, for as long as ${nameOfState(state.with)} lasts`);
      const was = instead.length > 0 ? await tx.activeEffect.findUniqueOrThrow({ where: { id: instead[0].id } }) : null;
      const before = state.change ? was : null;
      await endRows(tx, { campaignId, id: { in: instead.map((o) => o.id) } }, replaced);
      const action = before ? state.change!.action : state.action;

      // One the DM starts hidden shows nowhere: neither on the sheet nor on the turn.
      const price = data.hidden || before ? null : priceOf(sheet, state);
      const spent = price && await takeNamedCost(tx, holder.id, price);
      if (spent && !spent.ok && !gm) throw new NotPaid(spent.error);
      if (spent && !spent.ok) warnings.push(spent.error);
      if (!price && state.cost && !data.hidden && !before) warnings.push(`${costPayerNames(state.cost)[0]} is not counted on the sheet: nothing was taken for ${state.name}`);
      let switched: Switched = {};
      if (spent?.ok) {
        changed.sheet = spent.character;
        switched = { name: spent.spent.from, amount: spent.spent.amount };
        sheet = await read();
      }
      if (was) {
        const effect = readEffects([was.effect])![0];
        // Without the one it took the place of itself: one step is taken back, and no chain grows.
        const { changed: _changed, ...own } = effect.switched ?? {};
        switched = { ...switched, changed: { effect: { ...effect, ...(effect.switched && { switched: own }) }, rounds: was.remainingRounds, at: was.createdAt.toISOString(), ...(!before && { anew: true as const }) } };
      }
      if (before) {
        await tx.activeEffect.update({ where: { id }, data: { remainingRounds: before.remainingRounds, clockTokenId: before.clockTokenId } });
      }

      // Nor does it touch what else the sheet shows: a concentration, temporary hit points.
      if (data.hidden) return;
      let next = sheet;
      if (state.effect.concentration || (state.noSpells && sheet.concentration && (await concentrationMode(campaignId)) === 'auto')) {
        await endRows(tx, { campaignId, concentrationOf: holder.id, id: { notIn: [...applied] } }, ended);
        next = { ...next, concentration: state.effect.concentration ? { spell: state.effect.source.name, startedAt: new Date().toISOString() } : null };
      }
      if (state.key === RAGE_STATE) {
        const tempered = withFeatureTempHp(next, 'rageStart', rollOneDie, [...others.map((o) => o.effect), state.effect]);
        if (tempered.taken) {
          switched = { ...switched, temp: { got: tempered.taken.amount, had: temporaryOf(next) } };
          next = tempered.sheet;
          changed.tempHp = true;
        }
      }
      if (ends) switched = { ...switched, surprised: true };
      if (Object.keys(switched).length > 0) {
        // As it was put on: the creature it names is on it already.
        const { effect: stored } = await tx.activeEffect.findUniqueOrThrow({ where: { id }, select: { effect: true } });
        await tx.activeEffect.update({ where: { id }, data: { effect: toJson({ ...(stored as object), switched }) } });
      }
      if (next !== sheet) changed.sheet = await tx.character.update({ where: { id: holder.id }, data: { data: toJson(next) } });

      // Last, as nothing after it can refuse: the turn is counted in memory, in one step with its check.
      const claim = user?.ok && user.own && action ? slotClaim(member.role, holder.gameSystem, user.settings, action, undefined) : null;
      if (!claim || !user?.ok || !user.own) return;
      const taken = takeClaim(campaignId, user.own.token.id, id, claim);
      if (!taken.ok) throw new NotPaid(taken.error);
      warnings.push(...taken.warnings);
      turn = taken;
    });
    if (!done.ok) return done;
    if (ended.length > 0 || replaced.length > 0) {
      await resendEffects(campaignId, io);
      await clearEffectConditions([...ended, ...replaced], { concentration: false });
    }
    if (state.light && done.created.length > 0 && !data.hidden) await lightUp(campaignId, member.userId, holder.id, done.created[0], { name: state.name, feet: state.light });
    if (ends && done.created.length > 0) {
      markSurprised(campaignId, user!.own!.token.id, false);
      await resendInitiativeState(io, campaignId);
    }
    if (changed.sheet) await emitCharacterUpdated(campaignId, changed.sheet, { characterId: holder.id, userId: member.userId, tokensChanged: false });
    if (changed.tempHp) await emitHitPoints(io, campaignId, holder.id);
    if ((turn as { undo: (() => boolean) | null } | null)?.undo) await resendInitiativeState(io, campaignId);
    // Points spent as part of the action may open a bonus attack (services/turnEvents.ts).
    if (changed.sheet && state.cost && state.action === 'action' && user?.ok && user.own) await noteSpent(io, campaignId, user.own.token, costPayerNames(state.cost));
    if (done.created[0]) afterUse(io, campaignId, { characterId: holder.id }, [state.name], { with: done.created[0], ...(data.hidden && { secret: true }) });
    if (done.created[0] && !data.hidden) await askPicks(io, member, holder, state.key);
    return { ...done, ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }) };
  } catch (error) {
    // Counted before the write failed.
    if ((turn as { undo: (() => boolean) | null } | null)?.undo?.()) await resendInitiativeState(io, campaignId);
    if (error instanceof OnAlready) return { ok: true, applied: error.ids, pending: [], created: [], ...(error.ids.length === 0 && { warning: `${state.name} is on already` }) };
    if (error instanceof NotPaid) return { ok: false, error: error.message };
    throw error;
  }
}

/** `effect.mark`: a state whose creature fell names another one, within its own feet (services/unconsciousStates.ts); every other mark moves as markEffect does. */
export async function moveMark(io: Server, member: EffectMember, id: string, target: NonNullable<EffectApply['markTarget']>): Promise<EffectOutcome<{ markTargetId: string }>> {
  const row = await prisma.activeEffect.findFirst({ where: { id, campaignId: member.campaignId, ...(member.role !== 'GM' && { hidden: false }) }, include: { targetCharacter: true } });
  const key = row && readEffects([row.effect])?.[0]?.inState?.key;
  const holder = row?.targetCharacter;
  const state = key && holder ? switchableStates(sheetAsRead(holder.gameSystem, holder.data)).find((s) => s.key === key) : undefined;
  const far = state?.foeWithin && member.role !== 'GM' && (await mayEnd(member, row!)) ? await tooFar(member, holder!.id, state.name, state.foeWithin, target) : null;
  return far ? { ok: false, error: far } : markEffect(io, member, id, target);
}

// ── Taking it back ──

/** Whether a row is a state its holder switched on so lately that it can be taken back: its clock has not run. */
export function canUndoSwitch(row: Pick<ActiveEffect, 'effect' | 'remainingRounds' | 'createdAt' | 'pending'>): boolean {
  const effect = row.pending ? undefined : readEffects([row.effect])?.[0];
  if (!effect?.switched || !effect.duration) return false;
  return 'rounds' in effect.duration ? row.remainingRounds === (effect.switched.changed && !effect.switched.changed.anew ? effect.switched.changed.rounds : effect.duration.rounds) : Date.now() - row.createdAt.getTime() < UNDO_MS;
}

const temporaryOf = (sheet: unknown): number => {
  const held = (sheet as { hp?: { temporary?: unknown } } | null)?.hp?.temporary;
  return typeof held === 'number' && held > 0 ? held : 0;
};

/** The sheet without the temporary hit points a rage's start gave, as far as they are still there: what damage took of them comes off those held before. More than it gave, or an effect's, are others that took their place. Null where nothing changes. */
async function withoutTempHp(tx: Prisma.TransactionClient, id: string, { got, had }: NonNullable<Switched['temp']>): Promise<Character | null> {
  const character = await tx.character.findUniqueOrThrow({ where: { id } });
  const sheet = sheetAsRead(character.gameSystem, character.data) as { hp?: { temporaryFrom?: unknown } };
  const held = temporaryOf(sheet);
  if (held === 0 || held > got || sheet.hp?.temporaryFrom) return null;
  return tx.character.update({ where: { id }, data: { data: toJson({ ...sheet, hp: { ...sheet.hp, temporary: Math.max(0, had - (got - held)) } }) } });
}

const GONE = { ok: false, error: 'Effect not found' } as const;

/** `effect.end` with `undo`: the state ends and what it took comes back, once. */
export async function undoSwitch(io: Server, member: EffectMember, id: string): Promise<EffectOutcome> {
  const { campaignId } = member;
  const row = await prisma.activeEffect.findFirst({ where: { id, campaignId } });
  // A hidden one, and one that is not theirs, is answered as one that is not there.
  if (!row?.targetCharacterId || (row.hidden && member.role !== 'GM')) return GONE;
  const holderId = row.targetCharacterId;
  if (!(await mayEnd(member, row)) || (await spendRefusal(member, holderId, 'the features'))) return GONE;
  if (!canUndoSwitch(row)) return { ok: false, error: 'It is too late to take that back. End it instead.' };
  const { name, amount, temp, surprised, changed } = switchedOf(row)!;
  // No rage, no frenzy: it goes too, with no exhaustion after it (services/frenzy.ts).
  const rage = readEffects([row.effect])?.[0]?.inState?.key === RAGE_STATE;
  const came: EndedRow[] = [];
  const outcome = await prisma.$transaction(async (tx) => {
    // The sheet before the effect, as everywhere (services/effects.ts keepTempHp).
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${holderId} FOR UPDATE`;
    if ((await tx.activeEffect.deleteMany({ where: { id, campaignId, remainingRounds: row.remainingRounds } })).count === 0) return null;
    await endRows(tx, { campaignId, effect: { path: ['source', 'id'], equals: cameWith(id) } }, came);
    if (rage) await endRows(tx, { campaignId, targetCharacterId: holderId, effect: { path: ['name'], equals: FRENZY } });
    const given = name && amount ? await giveNamedCostBack(tx, holderId, name, amount) : null;
    const lost = temp ? await withoutTempHp(tx, holderId, temp) : null;
    // The one it took the place of, as it was; its light is put up anew.
    const { lights, ...was } = changed?.effect ?? { lights: undefined };
    const { id: _id, createdAt: _at, effect: _effect, ...on } = row;
    const again = changed ? await tx.activeEffect.create({ data: { ...on, setConditions: [], control: undefined, effect: toJson(was), remainingRounds: changed.rounds, createdAt: new Date(changed.at) } as Prisma.ActiveEffectUncheckedCreateInput }) : null;
    return { sheet: lost ?? given, tempHp: !!lost, again: again && { row: again, lit: !!lights?.length } };
  });
  if (!outcome) return GONE;
  const fight = getState(campaignId);
  const tokenId = fight.combatants.find((c) => c.economy?.counted?.some((act) => act.id === id))?.tokenId;
  // Surprised again, while the turn that it let it act on still runs.
  const startled = surprised && fight.active ? fight.combatants.find((c) => c.tokenId === fight.currentTokenId && c.characterId === holderId) : undefined;
  if (startled) {
    markSurprised(campaignId, startled.tokenId, true);
    await resendInitiativeState(io, campaignId);
  }
  if (tokenId && changeEconomy(campaignId, tokenId, (e) => giveBack(e, id)).ok) await resendInitiativeState(io, campaignId);
  if (outcome.sheet) await emitCharacterUpdated(campaignId, outcome.sheet, { characterId: holderId, userId: member.userId, tokensChanged: false });
  if (outcome.tempHp) await emitHitPoints(io, campaignId, holderId);
  await resendEffects(campaignId, io);
  await clearEffectConditions([row, ...came]);
  if (outcome.again) {
    const { row: again, lit } = outcome.again;
    const state = lit ? switchableStates(sheetAsRead('FIFTH_EDITION', (await prisma.character.findUniqueOrThrow({ where: { id: holderId } })).data)).find((s) => s.key === changed!.effect.inState?.key) : undefined;
    if (state?.light) await lightUp(campaignId, member.userId, holderId, again.id, { name: state.name, feet: state.light });
    await setEffectConditions(io, campaignId, [again.id]);
  }
  return { ok: true };
}
