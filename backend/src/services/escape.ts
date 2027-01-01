// Added for Mistwarden on 2026-12-26.
// ============================================
// Breaking free (`effect.escape`): the creature an effect holds spends its
// action on the check that ends it.
//
// - An effect with an `escape` is a check against its DC: of the ability it
//   names (a net, a web), else a grapple's by a stat block (SRD 5.1, "escape
//   DC 14"): Strength (Athletics) or Dexterity (Acrobatics), the higher.
// - A grapple won in a contest (services/turnEconomy.ts) is a contest again:
//   the higher of the two against the grappler's Athletics. A tie changes
//   nothing, so the creature stays held (contestWinner).
//
// Who may: whoever may act for the token (canControlToken). A player hears the
// same "Effect not found" of an effect that is not there, not on that token,
// hidden from them, or on a creature that is not theirs. Only the DM can try one
// that is hidden: both rolls are then the DMs' alone, and count what only they
// know of, as a turn hook's save does (services/effectClock.ts). In a fight it takes
// the action by the rule of the other standard actions (useStandardAction).
// The server reads both bonuses and rolls; its own side it may take as thrown
// by hand (`ask`, then `typed`). A success ends the effect as its
// end by the DM does (services/effects.ts endEffect).
// ============================================

import { placedTokens } from './fogCover';
import type { Server } from 'socket.io';
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { readEffects, type AbilityKey, type Effect } from '../utils/rules/effects/model';
import { spendRefusal } from '../utils/featureSpend';
import { ABILITY_LABELS, formatModifier, type BreakdownTerm } from '../utils/rules/fifthEdition';
import type { RollModeReason } from '../utils/rules/fifthEdition';
import type { EffectEscape } from '../validators/effects';
import type { Token } from '../websocket/shared';
import { getState } from '../websocket/initiativeState';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { HUNTING_TRAP } from '../utils/rules/gearRules';
import { tellGms } from './falls';
import { gmRoller, rollForMember, type DiceRoller } from './dice';
import { modsAgainst, playerController, readersSent, skillCheck, tellDiceKept, type RollReads } from './effectClock';
import { endEffect, inForce, termsReadBy } from './effects';
import { memberSent, playersSeeing, sightAudience } from './forcedMove';
import { resendInitiativeState } from './initiative';
import { playersSeeNumbers } from './mapAreas';
import { canControlToken } from './permissions';
import { typedExpression, typedWords, type Asked } from './typedRolls';
import type { TypedRoll } from '../validators/typedRoll';
import { checkBonus } from './rollRequests';
import { campaignSettings, changeEconomy, contestWinner, incapacitatedRefusal, modeOf, spendsSlot, surpriseRefusal, tokenSheet, type EconomyActor, type Outcome } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });
const NOT_FOUND = 'Effect not found';
const BY_HAND = 'The server cannot roll this one: the DM decides whether the creature gets free';

/** What the creature's check is made with: an ability alone, or the skill of a grapple. */
export interface EscapeCheck { ability: AbilityKey; skill?: 'athletics' | 'acrobatics' }
const ATHLETICS: EscapeCheck = { ability: 'str', skill: 'athletics' };
const ACROBATICS: EscapeCheck = { ability: 'dex', skill: 'acrobatics' };
const checkName = ({ ability, skill }: EscapeCheck) => (skill === 'athletics' ? 'Athletics' : skill === 'acrobatics' ? 'Acrobatics' : ABILITY_LABELS[ability]);

export interface Escaped {
  free: boolean;
  total: number;
  /** The DC, for a check against one that the asker is told (services/effects.ts projectEffects). */
  dc?: number;
  warning?: string;
}

/** A grapple from a contest, which names no DC. */
export const isContestGrapple = (effect: Pick<Effect, 'source' | 'modifiers' | 'escape'>): boolean =>
  !effect.escape && effect.source.kind === 'condition' && effect.source.name.trim().toLowerCase() === 'grapple'
  && effect.modifiers.some((m) => m.kind === 'condition' && m.condition === 'grappled');

export type Placed = { token: Token; mapId: string };

// ── One try per request ──

const answers = new Map<string, Promise<Outcome<Escaped | Asked>>>();
const ANSWER_TTL_MS = 10 * 60 * 1000;
const ANSWERS_MAX = 5000;

/** Try to get free. Sent again with its `requestId`, the first answer stands: one roll, one action. */
export async function escapeEffect(io: Server, actor: EconomyActor, data: EffectEscape): Promise<Outcome<Escaped | Asked>> {
  // Asking rolls and spends nothing, so it is no try.
  if (data.ask) return tryEscape(io, actor, data);
  const key = JSON.stringify([actor.campaignId, actor.userId, data.requestId]);
  const before = answers.get(key);
  if (before) return before;
  if (answers.size >= ANSWERS_MAX) answers.delete(answers.keys().next().value!);
  const answer = tryEscape(io, actor, data);
  answers.set(key, answer);
  const forget = () => { if (answers.get(key) === answer) answers.delete(key); };
  void answer.then((a) => (a.ok ? void setTimeout(forget, ANSWER_TTL_MS).unref() : forget()), forget);
  return answer;
}

/** A check with its bonus and what the bonus is made of. */
export interface BestCheck { check: EscapeCheck; bonus: number; terms: BreakdownTerm[] }

/** The best of `checks` for this creature by its bonus, the first where they tie; null where nothing gives one. `hiddenToo`: what only the DM knows of counts, in a roll the DMs alone read. */
export async function bestCheck(campaignId: string, token: Token, checks: readonly EscapeCheck[], hiddenToo: boolean): Promise<BestCheck | null> {
  const sheet = await tokenSheet(campaignId, token);
  const row = sheet ? { targetCharacterId: token.characterId!, targetTokenId: null } : { targetCharacterId: null, targetTokenId: token.id };
  let best: BestCheck | null = null;
  for (const check of checks) {
    const worked = await checkBonus(campaignId, sheet, token, row, { kind: check.skill ? 'skill' : 'ability', ...check }, hiddenToo);
    if (worked && (!best || worked.total > best.bonus)) best = { check, bonus: worked.total, terms: worked.terms };
  }
  return best;
}

/** One check, made and logged as a contest's is: it names its creature to those who are sent it, and to nobody else. `dmOnly`: for the DMs alone. */
export async function rollCheck(io: Server, campaignId: string, roller: DiceRoller, { token, mapId }: Placed, { check, bonus, terms }: BestCheck, words: { purpose: string; label?: string }, dmOnly: boolean, typed?: TypedRoll, more: readonly RollModeReason[] = [], foe: readonly string[] = []): Promise<Outcome<{ total: number }>> {
  const sight = dmOnly || token.visible === false ? null : await playersSeeing(campaignId, token.id);
  const kept = !!sight && !sight.every;
  const { expression, floor, terms: added = [] } = typed ? { expression: typedExpression(typed) }
    : await skillCheck(campaignId, token, check.skill ?? '', check.ability, `1d20${formatModifier(bonus)}`, dmOnly, more, true, foe);
  // Its reroll rules (Lucky), where the roller may use them.
  const ownRules = !!token.characterId && !(await spendRefusal(roller, token.characterId, 'reroll rules'));
  const rolled = await rollForMember(io, roller, {
    expression, terms: await termsReadBy(campaignId, roller, { targetCharacterId: token.characterId ?? null, targetTokenId: token.id }, [...terms, ...added]), characterName: token.name, purpose: `${words.purpose}${typed ? typedWords(typed) : ''}`, kind: 'check', tokenId: token.id, mapId,
    ...(words.label && { label: words.label }),
    ...(ownRules && { characterId: token.characterId }),
    ...((kept || dmOnly) && { secret: true }),
  }, undefined, undefined, undefined, kept ? sightAudience(sight) : undefined, floor);
  return rolled.ok ? { ok: true, total: rolled.roll.result } : refuse(rolled.error);
}

/** Who reads the check of `token` that rollCheck makes: who is sent the creature, a shape too, and who rolls it. */
async function checkReads(campaignId: string, token: Token, roller: { userId: string }, dmOnly: boolean): Promise<RollReads> {
  const sight = dmOnly || token.visible === false ? null : await playersSeeing(campaignId, token.id);
  const sentTo = new Set([roller.userId, ...(sight?.full ?? []), ...(sight?.shape ?? [])]);
  return (userId) => sentTo.has(userId);
}

async function tryEscape(io: Server, actor: EconomyActor, data: EffectEscape): Promise<Outcome<Escaped | Asked>> {
  const { campaignId } = actor;
  const gm = actor.role === 'GM';
  const row = await prisma.activeEffect.findFirst({ where: { ...inForce(campaignId), id: data.effectId } });
  const effect = row && readEffects([row.effect])?.[0];
  // Before any map is read, and one hidden from a player as fast as one that is not there.
  if (!row || !effect || (!gm && row.hidden)) return refuse(NOT_FOUND);
  const placed = await placedTokens(campaignId);
  const own = placed.find((p) => p.token.id === data.tokenId);
  if (!own || !holds(row, own.token)) return refuse(NOT_FOUND);
  if (!canControlToken(actor.role, own.token, actor.userId) || (!gm && !(await memberSent(campaignId, actor, own.token.id)))) return refuse(NOT_FOUND);
  const contest = isContestGrapple(effect);
  if (!effect.escape && !contest) return refuse('Nothing says how to get free of that');

  const { automation, rules } = await campaignSettings(campaignId);
  const state = getState(campaignId);
  const combatant = state.active ? state.combatants.find((c) => c.tokenId === own.token.id) : undefined;
  const surprised = surpriseRefusal(combatant, rules, 'act');
  if (surprised) return refuse(surprised);
  const { refusal, warning } = await incapacitatedRefusal(campaignId, actor.role, own.token);
  if (refusal) return refuse(refusal);

  // Both sides' numbers before anything is spent.
  const ability = effect.escape?.ability;
  // A spell's area without one (Black Tentacles): the ability alone, no skill.
  // Manacles: Dexterity to slip them or Strength to break them, no skill either.
  const either: readonly EscapeCheck[] = effect.source.kind === 'area' || (effect.source.kind === 'item' && effect.source.name === 'Manacles') ? [{ ability: 'str' }, { ability: 'dex' }] : [ATHLETICS, ACROBATICS];
  // Who holds it, for dice against a marked creature: kept out where a player who reads the roll is not sent that one, whoever rolls: the roll would tell of it.
  const by = placed.find((p) => (row.sourceTokenId ? p.token.id === row.sourceTokenId : !!row.sourceCharacterId && p.token.characterId === row.sourceCharacterId))?.token;
  const foe = by && (await readersSent(campaignId, by.id, await checkReads(campaignId, own.token, actor, row.hidden))) ? [by.id, ...(by.characterId ? [by.characterId] : [])] : [];
  const mine = await bestCheck(campaignId, own.token, ability ? [{ ability }] : either, row.hidden);
  const grappler = contest ? placed.find((p) => (row.sourceTokenId ? p.token.id === row.sourceTokenId : !!row.sourceCharacterId && p.token.characterId === row.sourceCharacterId)) : undefined;
  const theirs = grappler && await bestCheck(campaignId, grappler.token, [ATHLETICS], row.hidden);
  const holder = theirs && grappler && ((row.hidden || grappler.token.visible === false ? null : await playerController(campaignId, grappler.token.controlledBy ?? null)) ?? await gmRoller(campaignId));
  if (!mine || (contest && !holder)) return refuse(BY_HAND);
  const spend = !!combatant && spendsSlot(modeOf(automation, 'standardActions'), undefined);
  const used = 'The action is used this turn.';
  if (data.ask) {
    // As the try would refuse: no number is asked for that cannot be sent.
    const free = spend ? changeEconomy(campaignId, own.token.id, (e) => (e.action ? used : null)) : undefined;
    if (free && !free.ok) return free;
    const { expression, floor } = await skillCheck(campaignId, own.token, mine.check.skill ?? '', mine.check.ability, `1d20${formatModifier(mine.bonus)}`, row.hidden, [], false, foe);
    return { ok: true, expression, floor: floor?.value, purpose: `Escape (${checkName(mine.check)})` };
  }

  if (combatant) {
    const changed = changeEconomy(campaignId, own.token.id, (e) => (!spend ? null : e.action ? used : { ...e, action: true }));
    if (!changed.ok) return changed;
    if (spend) await resendInitiativeState(io, campaignId);
  }
  // The dice did not fall, one side's or the other's: the action is free again.
  const unspent = async (failed: Outcome<never>): Promise<Outcome<never>> => {
    if (spend && changeEconomy(campaignId, own.token.id, (e) => ({ ...e, action: false })).ok) await resendInitiativeState(io, campaignId);
    return failed;
  };

  const dc = effect.escape?.dc;
  // The label goes to whoever the roll goes to: the DC only where the campaign shows its players the target numbers.
  const numbers = dc !== undefined && await playersSeeNumbers(prisma, campaignId);
  const label = `Escape${numbers ? ` · DC ${dc}` : ''}`;
  if (by && foe.length === 0) await tellDiceKept(campaignId, await modsAgainst(campaignId, own.token, by), (t) => t === 'check.all' || t === `check.${mine.check.ability}` || t === `skill.${mine.check.skill}`, 'check', own.token, by);
  const tried = await rollCheck(io, campaignId, actor, own, mine, { purpose: `Escape (${checkName(mine.check)})`, label }, row.hidden, data.typed, [], foe);
  if (!tried.ok) return unspent(tried);
  const against = contest ? await rollCheck(io, campaignId, holder!, grappler!, theirs!, { purpose: 'Athletics (Grapple)' }, row.hidden) : null;
  if (against && !against.ok) return unspent(against);

  const free = against ? contestWinner(tried.total, against.total) === 'attacker' : tried.total >= dc!;
  // Over by itself while the dice fell (the area, the spell's end): free all the same. By the rules' own hand, as the DM's: a player may not end a hold themselves.
  if (free) await endEffect(io, { campaignId, userId: actor.userId, role: 'GM' }, row.id);
  // A hunting trap's jaws hurt whoever is in them at every failed try (SRD 5.1).
  else if (/^hunting trap/i.test(effect.source.name)) await trapBites(io, campaignId, own.token);
  // A save DC is not the player's to learn from their own try.
  const told = dc !== undefined && (gm || numbers || !effect.escape!.ofSave);
  return { ok: true, free, total: tried.total, ...(told && { dc }), ...(warning && { warning: `${warning}.` }) };
}

async function trapBites(io: Server, campaignId: string, token: Token): Promise<void> {
  const { amount, type } = HUNTING_TRAP.freeFails;
  if (token.characterId) await changeCharacterHitPoints(io, campaignId, token.characterId, -amount, undefined, undefined, false, undefined, false, [type]);
  else await tellGms(campaignId, 'Hunting Trap', `${token.name} fails to get free of the hunting trap: ${amount} ${type} damage.`, token.id);
}

/** Whether the row is on this token, or on the character it is bound to. */
const holds = (row: Pick<ActiveEffect, 'targetTokenId' | 'targetCharacterId'>, token: Token): boolean =>
  row.targetTokenId === token.id || (!!row.targetCharacterId && row.targetCharacterId === token.characterId);
