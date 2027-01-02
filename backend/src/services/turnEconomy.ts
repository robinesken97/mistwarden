// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * The turn economy of 5E 2014 (SRD 5.1, Combat): what a combatant has spent
 * this turn (websocket/initiativeState.ts TurnEconomy), the standard actions
 * that spend it, and the Grapple and Shove contests.
 *
 * - `economy.use` takes a standard action. Its state follows in every mode:
 *   Dash gives the creature its speed again to move, Disengage asks for no opportunity
 *   attack this turn, Dodge puts a "Dodging" effect on the creature until its
 *   next turn starts (attacks against it at disadvantage, Dexterity saves at
 *   advantage), Ready stores the trigger for the DM to fire (services/reactions.ts).
 *   Whether the slot is marked spent follows the campaign's
 *   `automation.standardActions`: `auto` marks it, `suggest` marks it unless
 *   the client says `spend: false` (the card asked the player), `manual`
 *   never does; the player marks it by hand (`economy.set`).
 *   Help that names a creature (SRD 5.1, Help) puts an effect on it until the
 *   helper's next turn starts: "Helped against" on an enemy within 5 feet
 *   (attacks against it at advantage; the ally it is meant for is the effect's
 *   `source.id`), or "Helped" on the ally (ability checks at advantage).
 *   "Helped against" is over once that ally has attacked it (services/combatCosts.ts endHelp).
 *   Until then it serves that ally alone (utils/rules/targetContext.ts helpsAnother).
 *   "Helped" is over once its creature has rolled an ability check (services/combatCosts.ts endHelped). Outside a fight Help with a
 *   task takes nothing and gives the same (helpOutsideFight).
 *   Search rolls Perception against who hides, or asks the DM to (services/checkPurposes.ts searchAction).
 *   Ready with a `spell` casts it to be let go later, `castLong` and `castOn` are a casting time of a minute or more (services/heldSpells.ts).
 *   With `slot` bonus also what a feature alone gives as a bonus action (Fast Hands: a Sleight of Hand check, thieves' tools): the
 *   slot is marked, the check is rolled as any other.
 * - `economy.set` changes the economy by hand (a turn field tapped by hand).
 *   While the campaign's movement rule is on (utils/movementCost.ts
 *   movementRule) Dash is not taken back once the feet moved need it, and the
 *   feet moved are the GM's alone to put right.
 * - `economy.equip` is a change of equipment, at the cost the campaign's rules set
 *   (utils/rules/equipCosts.ts: free weapon changes a turn, then a bonus
 *   action, an action or nothing by kind). The server reads the rules and the
 *   turn's count; the client sends no cost. It never refuses a spent slot, a
 *   surprised creature or another creature's turn: the answer says nothing
 *   was marked, with a warning, and the table decides. Marks and counts follow
 *   `automation.standardActions` as a standard action's do.
 * - `contest.start` / `contest.roll`: Grapple and Shove as the 2014 contest,
 *   the attacker's Athletics against the target's Athletics or Acrobatics,
 *   the target choosing; a tie keeps the target free. The winner's result is
 *   put on the target as a table effect from the attacker: "Grappled" (the
 *   grappled condition; Release is `effect.end`) or "Prone". A push of 5 feet
 *   moves the target as forced movement (services/forcedMove.ts); where
 *   something is in the way it is said, for the DM to move by hand. The effect goes through
 *   applyEffect as the one who started the contest, so the campaign's
 *   `automation.effects` decides for a player's creature as it does for any
 *   effect on another creature. The target is at most one size larger than
 *   the attacker (SRD 5.1): a player is refused, the DM is answered a warning.
 *
 * - `economy.use` `standUp` stands a prone creature up: half its walking speed is
 *   added to the feet it moved (refused without enough left, or at speed 0;
 *   utils/movementCost.ts standUpRefusal), and prone comes off it, with any
 *   effect that gave it (a shove's Prone; effectConditions.ts takeOffCondition).
 *   With the movement rule off it costs nothing and is not refused.
 * - `economy.use` `actionSurge` (SRD 5.1, Fighter) makes the action free again, once a turn, on the creature's own turn; what
 *   the first Attack action has left stays. The feature's use is the sheet's to spend. Nothing changes under `manual`.
 * - Attacks and casts mark and count by themselves (services/combatCosts.ts, turnCosts.ts); `economy.set` `undo` with the
 *   combat event's id gives back what one took. A Grapple or Shove takes one attack of the Attack action, not of a
 *   creature's Multiattack; past them a player is refused and the DM told.
 * - `economy.set` `moving` chooses the kind of move (services/movement.ts counts the
 *   cost); `surprised`, the DM's alone, marks a combatant surprised.
 * - Surprise (the campaign's `rules.surprise` 2014-skip-turn, its default): a
 *   surprised combatant takes no action, stands up from nothing and starts no
 *   contest, and gets no reaction (services/reactions.ts) until its first turn
 *   ends (surpriseRefusal), and its turn says so (services/surprise.ts).
 *   shortcut: under 2024-disadvantage-initiative the mark is kept and does nothing; roll the initiative with disadvantage by hand until the 2024 rules are wired.
 * - An incapacitated creature takes no action, bonus action or reaction and starts no contest (incapacitatedRefusal); the
 *   DM is told and not refused.
 *
 * - Optional actions, each only where the campaign's table rule is on (utils/rules/tableRules.ts): `contest.start`
 *   `disarm` (the attacker's attack roll against Athletics or Acrobatics; what the target holds drops, the sheet is
 *   the DM's), `climb` (onto a bigger creature, against Acrobatics: "Climbing" on the climber), `overrun` (Athletics
 *   against Athletics, action or bonus action: the target's space is open to the mover this turn) and a shove
 *   `aside` (at disadvantage, 5 feet to the side). A larger side has advantage to overrun and against a disarm.
 *   `economy.use` `mark`: a foe within 5 feet, after an attack this turn, carries "Marked" until the marker's next
 *   turn (services/reactions.ts: the opportunity attack on it costs no reaction, one a turn).
 *
 * Who may: the GM, or the player who controls the token (canControlToken).
 */

import { playsToken } from '../utils/standIns';
import { typedExpression, typedWords } from './typedRolls';
import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { tokenPublicName } from '../utils/tokenDisplayName';
import { canControlToken } from './permissions';
import { forceMove, playersSeeing, sightAudience } from './forcedMove';
// A cycle (bindingSources.ts reads this file), used at call time only.
import { againstCharmer } from './bindingSources';
import { againstWard, endWardOf, wardsAnswered } from './wards';
import { byHand, spentElsewhere, stirred } from './idleTurn';
// A cycle (companionTurn.ts imports this file), used at call time only.
import { commandFor, releaseCommand, takeCommand } from './companionTurn';
import { formCreatureOf, formOf } from './transform';
import { sheetAsRead } from '../legacy/sheetConversion';
import { targetContext, tokenDistanceFt, type ContextEffect, type ContextMap, type CreatureSize } from '../utils/rules/targetContext';
import { asHidden, FOG_SELECT } from './fogCover';
import { afterUse, momentsTakenBack } from './moments';
import { applyEffect, endRows, mayName, seenBy, sendEffectsState, termsReadBy, type EffectMember } from './effects';
import { tellAttackOutsideFight } from './encounters';
import { checkBonus } from './rollRequests';
import { takeOffCondition } from './effectConditions';
import { incapacitating, sheetAtZero } from './bindingConditions';
import { formOfToken } from '../utils/creatureState';
import { hiddenSheetConditions, sheetConditions } from '../utils/sheetConditions';
import { diedOfExhaustion } from '../utils/rules/hitPoints';
import { readMovers, turnSpeed, type CreatureSpeeds, type Mover } from './creatureSpeeds';
import { movementBudgetFt, movementRule, standUpCostFt, standUpRefusal, standUpSpeedFt } from '../utils/movementCost';
import { rollForMember } from './dice';
import { checkFoe, checkReads, d20Ruling, skillCheck, type D20Ruling } from './effectClock';
import { ledRefusal, takeBackRide } from './riding';
import { resendInitiativeState } from './initiative';
import { getState, setState, economyOf, freshEconomy, type TakenMove, type TurnEconomy } from '../websocket/initiativeState';
import { promptSurprise } from './surprise';
import { endHiding } from './stealth';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import type { Token } from '../websocket/shared';
import type { EffectApply } from '../validators/effects';
import type { ContestRoll, ContestStart, EconomyEquip, EconomySet, EconomyUse } from '../validators/economy';
import { hasFeature } from '../utils/rules/effects/castingOptions';
import { sheetClassLevel } from '../utils/rules/fifthEdition';
import { tableRulesOf, type TableRules } from '../utils/rules/tableRules';
import { tokenCentre } from '../utils/tokenCentre';
import type { RollModeReason } from '../utils/rules/fifthEdition';
import { clearedByHand, giveBack, NOT_OPEN, takeTurn, surge } from './turnCosts';
// A cycle (combatCosts.ts reads this file's settings), used at call time only.
import { actionEvent, attackActionCount, effectsKnownOn, FRENZY, lacksBonusAction } from './combatCosts';
import { sizeEffectsOn } from './effectSize';
// A cycle (heldSpells.ts reads this file), used at call time only.
import { castLong, readySpell, settleHeldSpell } from './heldSpells';
// A cycle (checkPurposes.ts reads this file's settings), used at call time only.
import { searchAction, type Searched } from './checkPurposes';
import { equipCost, equipRulesOf, type EquipCost } from '../utils/rules/equipCosts';

export type AutomationMode = 'auto' | 'suggest' | 'manual';
export type Outcome<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });
const ACTION_USED = 'The action is used this turn.';

/** Who acts: a member's socket. */
export interface EconomyActor { campaignId: string; userId: string; role: string | undefined }

// ── The campaign's settings ──

export interface CampaignSettings { automation: Record<string, unknown>; rules: Record<string, unknown> }

/** The campaign's stored automation and rule parameters, as raw objects. */
export async function campaignSettings(campaignId: string): Promise<CampaignSettings> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true, rules: true } });
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  return { automation: obj(campaign?.automation), rules: obj(campaign?.rules) };
}

/** An automation rule's mode; `suggest` where the campaign never set one (the Rules tab's default). */
export function modeOf(automation: Record<string, unknown>, rule: 'standardActions' | 'opportunityAttacks' | 'reactions'): AutomationMode {
  const mode = automation[rule];
  return mode === 'auto' || mode === 'manual' ? mode : 'suggest';
}

/** Whether taking an action marks its slot spent, by the `standardActions` mode. */
export function spendsSlot(mode: AutomationMode, spend: boolean | undefined): boolean {
  return mode === 'auto' || (mode === 'suggest' && spend !== false);
}

/** Whether the campaign's surprise is the 2014 one (its default): a surprised creature skips its first turn and its reactions. */
export const surpriseSkipsTurn = (rules: Record<string, unknown>): boolean => rules.surprise !== '2024-disadvantage-initiative';

/** Why a combatant cannot act now because it is surprised, or null (the head of this file). */
export function surpriseRefusal(entry: { surprised?: true } | undefined, rules: Record<string, unknown>, what: 'act' | 'react'): string | null {
  if (!entry?.surprised || !surpriseSkipsTurn(rules)) return null;
  return what === 'react'
    ? 'Surprised: no reaction until its first turn ends'
    : 'Surprised: no move and no action on its first turn';
}

/** What a player is told where the reason is the DM's alone. */
export const CANNOT_ACT = 'It cannot act now';
/**
 * Why a creature can take no action, bonus action or reaction and start no contest now, or null (SRD 5.1, Incapacitated;
 * a condition that incapacitates says so itself): its token's and its sheet's conditions, or a sheet at 0 hit points or dead of exhaustion. A
 * player is refused (`refusal`), and not told a condition only the DM sees (marked so on its token or sheet);
 * the DM acts all the same and is only told (`warning`). An end of turn, a saving throw and a death save are no actions
 * and never ask here, nor does standing up: a speed of 0 decides that. A creature's form that takes no actions (mist:
 * utils/creatureForms.ts) counts too, and is named to the DM alone.
 */
export async function incapacitatedRefusal(campaignId: string, role: string | undefined, token: Pick<Token, 'id' | 'characterId' | 'conditions' | 'hiddenConditions' | 'statBlock' | 'creatureState'>): Promise<{ refusal?: string; warning?: string }> {
  const form = formOfToken(token);
  if (form?.noActions) return role === 'GM' ? { warning: `In ${form.name} form: no actions` } : { refusal: CANNOT_ACT };
  const sheet = await tokenSheet(campaignId, token);
  const conditions = [...(token.conditions ?? []), ...(sheet ? sheetConditions('FIFTH_EDITION', sheet) : [])];
  const why = incapacitating(conditions);
  const down = !!sheet && sheetAtZero(sheet);
  const dead = !!sheet && diedOfExhaustion((sheet as { exhaustionLevel?: unknown }).exhaustionLevel);
  if (!why && !down && !dead) return {};
  const said = (reason: string | null) => (reason ? `${reason}: no actions` : down ? 'At 0 hit points: no actions' : dead ? 'Dead: no actions' : CANNOT_ACT);
  if (role === 'GM') return { warning: said(why) };
  const secret = new Set([...(token.hiddenConditions ?? []).map((c) => c.trim().toLowerCase()), ...hiddenSheetConditions(sheet)]);
  return { refusal: said(incapacitating(conditions.filter((c) => !secret.has(c.trim().toLowerCase())))) };
}

/** A combatant of the fight now, or undefined. */
const combatantOf = (campaignId: string, tokenId: string) => {
  const state = getState(campaignId);
  return state.active ? state.combatants.find((c) => c.tokenId === tokenId) : undefined;
};

// ── Tokens ──

type TableMap = Omit<ContextMap, 'tokens'> & { tokens: Token[] };

/**
 * A map's tokens, how many feet a square is and its grid (to measure on), or null where the map is not the campaign's. One the
 * painted fog keeps from every player reads as hidden (services/fogCover.ts asHidden); `stored`: as they are written.
 */
export async function mapTokens(campaignId: string, mapId: string, stored = false): Promise<TableMap | null> {
  const map = await prisma.map.findUnique({
    where: { id: mapId },
    select: { campaignId: true, tokens: true, feetPerSquare: true, diagonalRule: true, ...FOG_SELECT },
  });
  if (!map || map.campaignId !== campaignId) return null;
  const { campaignId: _own, tokens, feetPerSquare, diagonalRule, gridType, fogEnabled: _fog, fogData: _cells, ...grid } = map;
  return {
    ...grid, tokens: stored ? readTokens(tokens) : await asHidden(campaignId, map, readTokens(tokens)), feetPerSquare: feetPerSquare || 5,
    diagonalRule: diagonalRule as ContextMap['diagonalRule'], gridType: gridType as ContextMap['gridType'],
  };
}

/** The 5E sheet of a token's character in this campaign, as it is read; null for a token without one. */
export async function tokenSheet(campaignId: string, token: Pick<Token, 'characterId'>): Promise<unknown> {
  if (!token.characterId) return null;
  const c = await prisma.character.findFirst({ where: { id: token.characterId, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { gameSystem: true, data: true } });
  return c ? sheetAsRead(c.gameSystem, c.data) : null;
}

/** Send `event` to the GMs and to those who play any of `tokens`, their stand-ins included; a function `payload` is asked for each reader's copy. Best-effort. */
export async function emitToTokenPeople(io: Server, campaignId: string, tokens: ReadonlyArray<Parameters<typeof playsToken>[1]>, event: string, payload: unknown): Promise<void> {
  await bestEffort(event, async () => {
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      const { role, userId } = s as unknown as AuthenticatedFields;
      if (role === 'GM' || (role === 'PLAYER' && tokens.some((t) => playsToken(userId, t)))) s.emit(event, typeof payload === 'function' ? payload(role, userId) : payload);
    }
  });
}

// ── The economy ──

/**
 * Change one combatant's economy in the fight now: `change` answers the new
 * economy, a refusal, or null for no change (nothing is written then).
 * Synchronous between the read and the write, so two requests at once cannot
 * both spend one slot.
 */
export function changeEconomy(campaignId: string, tokenId: string, change: (economy: TurnEconomy) => TurnEconomy | string | null): Outcome<{ economy: TurnEconomy }> {
  const state = getState(campaignId);
  const entry = state.active ? state.combatants.find((c) => c.tokenId === tokenId) : undefined;
  if (!entry) return refuse('Only a creature in the fight has a turn to spend');
  const current = economyOf(entry);
  const next = change({ ...current });
  if (typeof next === 'string') return refuse(next);
  if (next === null) return { ok: true, economy: current };
  entry.economy = next;
  setState(campaignId, state);
  return { ok: true, economy: next };
}

/** The combatant's token, if the actor may act for it. */
async function controlledCombatant(actor: EconomyActor, tokenId: string): Promise<Outcome<{ token: Token; mapId: string }>> {
  const entry = getState(actor.campaignId).combatants.find((c) => c.tokenId === tokenId);
  const token = entry && (await mapTokens(actor.campaignId, entry.mapId))?.tokens.find((t) => t.id === tokenId);
  if (entry && token && canControlToken(actor.role, token, actor.userId)) return { ok: true, token, mapId: entry.mapId };
  // One a player is not sent is answered as one that is not in the fight.
  const nameable = await mayName(actor, tokenId);
  if (!entry || !nameable) return refuse('Only a creature in the fight has a turn to spend');
  return refuse(token ? 'You can only act for your own token' : 'Token not found');
}

/** What Dodge puts on the creature: until its next turn starts (one round on its own clock). SRD 5.1, Actions in Combat. */
export const DODGING_EFFECT = {
  name: 'Dodging',
  source: { kind: 'feature', name: 'Dodge' },
  modifiers: [
    { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis', when: ['state:dodge'] },
    { kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'adv', when: ['state:dodge'] },
  ],
  // "You lose this benefit if you are incapacitated ... or if your speed drops to 0."
  inState: { key: 'dodge', ends: ['incapacitated', 'speedZero'] },
  duration: { rounds: 1 },
  tone: 'beneficial',
} as const satisfies EffectApply['effect'];

/** What Help with an attack puts on the enemy; its `source.id` is the ally's token id (services/effects.ts keeps that from who is not sent the ally). */
export const HELPED_AGAINST = 'Helped against';
/** What Help with a task puts on the ally. */
export const HELPED = 'Helped';
/** What a mark puts on the foe; its `source.id` is the marker's token id. */
export const MARKED = 'Marked';
/** What a won climb puts on the climber. */
export const CLIMBING = 'Climbing';
const RULE_OFF = 'The campaign does not use this optional action';

/** Help that names a creature: the effect and who carries it, checked before anything is spent (SRD 5.1, Help). */
async function helpEffect(actor: EconomyActor, data: EconomyUse, mapId: string): Promise<Outcome<{ targetTokenId: string; effect: EffectApply['effect'] }>> {
  const map = await mapTokens(actor.campaignId, mapId);
  // A player names and measures only what they are sent whole; the answer is the same for a token that is not there.
  const seen = actor.role === 'GM' ? null : (await seenBy(actor.campaignId, [{ userId: actor.userId, role: actor.role ?? 'PLAYER' }])).get(actor.userId);
  const named = (tokenId: string) => (actor.role === 'GM' || seen?.tokenIds.has(tokenId) ? map?.tokens.find((t) => t.id === tokenId) : undefined);
  const helper = map?.tokens.find((t) => t.id === data.tokenId);
  const target = named(data.targetTokenId!);
  const ally = data.allyTokenId ? named(data.allyTokenId) : undefined;
  if (!map || !helper || !target || (data.allyTokenId && !ally)) return refuse('Token not found');
  if (target.id === helper.id || ally?.id === helper.id) return refuse('A creature cannot help itself');
  const source = { kind: 'feature', name: 'Help' } as const;
  if (data.help === 'check') {
    return { ok: true, targetTokenId: target.id, effect: { name: HELPED, source, modifiers: [{ kind: 'roll', on: { kind: 'check' }, mode: 'adv' }], duration: { rounds: 1 }, tone: 'beneficial' } };
  }
  if (ally!.id === target.id) return refuse('The ally and the enemy must be two creatures');
  if (tokenDistanceFt(helper, target, map) > 5) return refuse('Help with an attack needs the enemy within 5 feet of the helper');
  return {
    ok: true,
    targetTokenId: target.id,
    effect: { name: HELPED_AGAINST, source: { ...source, id: ally!.id }, modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }], duration: { rounds: 1 }, tone: 'harmful' },
  };
}

/** The server puts a rule's own effect on a creature, on the actor's behalf (the GM's reach: a clock token, any target). */
const asRules = (actor: EconomyActor): EffectMember => ({ campaignId: actor.campaignId, userId: actor.userId, role: 'GM' });

/** What a commanded companion's standard action goes by on its owner's turn. */
const commandedAct = (action: string): string => `act:${action}`;

/** Take a standard action (the file's head says what each does). */
export async function useStandardAction(io: Server, actor: EconomyActor, data: EconomyUse): Promise<Outcome<{ economy: TurnEconomy; warning?: string; spent?: boolean; search?: Searched } | { helped: string; warning?: string }>> {
  if (data.help === 'check' && !getState(actor.campaignId).active) return helpOutsideFight(io, actor, data);
  const found = await controlledCombatant(actor, data.tokenId);
  if (!found.ok) return found;
  if (actor.role !== 'GM' && data.dice === 'hand') byHand(actor.campaignId, { tokenId: data.tokenId });
  const settings = await campaignSettings(actor.campaignId);
  const surprised = surpriseRefusal(combatantOf(actor.campaignId, data.tokenId), settings.rules, 'act');
  if (surprised) return refuse(surprised);
  if (data.action === 'standUp') return standUp(io, actor, found.token, settings);
  const led = await ledRefusal(actor.campaignId, found.mapId, data.tokenId, data.action);
  if (led && actor.role !== 'GM') return refuse(led);
  const { refusal, warning } = await incapacitatedRefusal(actor.campaignId, actor.role, found.token);
  if (refusal) return refuse(refusal);
  if (data.action === 'mark') return markFoe(io, actor, data, found.mapId, settings, warning);
  const help = data.targetTokenId ? await helpEffect(actor, data, found.mapId) : null;
  if (help && !help.ok) return help;
  if (data.action === 'castLong' || data.action === 'castOn') return castLong(io, actor, found.token, settings, data, warning);
  if (data.action === 'ready' && data.spell) return readySpell(io, actor, found.token, settings, data, warning);
  const mode = modeOf(settings.automation, 'standardActions');
  if (data.action === 'actionSurge') return actionSurge(io, actor, found.token, mode, data.spend, warning);
  const slot = data.slot ?? 'action';
  const barred = data.action === 'sleightOfHand' || data.action === 'thievesTools' ? await lacksBonusAction(actor.campaignId, found.token, data.action) : null;
  if (barred && actor.role !== 'GM') return refuse(barred);
  if (data.typed && mode !== 'auto') return refuse('The DM asks for that roll here: take Search without a total');
  const spend = spendsSlot(mode, data.spend);
  const dashed = data.action === 'dash' && slot === 'action' ? await actionEvent(actor.campaignId, found.token, await tokenSheet(actor.campaignId, found.token), 'dash') : null;
  // A companion's action is its owner's to command, but for Dodge (services/companionTurn.ts).
  const command = data.action === 'dodge' ? null : await commandFor(actor.campaignId, actor.role, found.token, settings, data.spend);
  const order = command && takeCommand(actor.campaignId, data.tokenId, commandedAct(data.action), command);
  if (order && !order.ok) return refuse(order.error);
  const changed = changeEconomy(actor.campaignId, data.tokenId, (e) => {
    if (spend && e[slot]) return slot === 'bonus' ? 'The bonus action is used this turn.' : ACTION_USED;
    if (data.action === 'ready' && e.reaction) return 'The reaction is used this round: nothing to ready it with';
    const move = data.action === 'dash' || data.action === 'disengage' || data.action === 'dodge'
      ? {
          action: data.action, ...(slot === 'bonus' && { bonus: true as const }), ...(spend && { spent: true as const }), ...(data.ki && { ki: true as const }),
          ...(data.action === 'disengage' && { movementFt: e.movementFt, at: { ...found.token.position } }),
        }
      : null;
    return {
      ...e,
      ...(move && { taken: [...(e.taken ?? []), move] }),
      ...(dashed && getState(actor.campaignId).currentTokenId === data.tokenId && { events: [...(e.events ?? []).filter((event) => event.id !== dashed.id), dashed] }),
      ...(spend && { [slot]: true }),
      ...(data.action === 'dash' && { dashed: true, dashes: e.dashed ? (e.dashes ?? 1) + 1 : 1 }),
      ...(data.action === 'disengage' && { disengaged: true }),
      ...(data.action === 'ready' && { readied: { trigger: data.trigger! } }),
    };
  });
  if (!changed.ok) {
    order?.undo();
    return changed;
  }
  if (spend) spentElsewhere(actor.campaignId, data.tokenId, slot);
  await resendInitiativeState(io, actor.campaignId);
  if (data.action === 'dodge') {
    const applied = await applyEffect(io, asRules(actor), {
      targets: [{ tokenId: data.tokenId }], effect: DODGING_EFFECT, sourceTokenId: data.tokenId, clockTokenId: data.tokenId,
    });
    if (!applied.ok) return refuse(`The action is marked, but Dodging was not set: ${applied.error}`);
  }
  if (help) {
    const applied = await applyEffect(io, asRules(actor), {
      targets: [{ tokenId: help.targetTokenId }], effect: help.effect, sourceTokenId: data.tokenId, clockTokenId: data.tokenId,
    });
    if (!applied.ok) return refuse(`The action is marked, but ${help.effect.name} was not set: ${applied.error}`);
  }
  const search = data.action === 'search' ? await searchAction(io, actor, found.token, mode, data) : null;
  afterUse(io, actor.campaignId, { token: found.token, mapId: found.mapId }, [data.action], { secret: found.token.visible === false });
  const told = [warning, barred, led, order?.warning].filter(Boolean).join('. ');
  return { ...changed, ...(search && { search }), ...(told && { warning: told }) };
}

/** How long Help with a task waits for its check outside a fight, where no turn ends it: a minute, counted as the table lets time pass or a fight begins. A value of ours. */
export const HELP_WAITS_ROUNDS = 10;

/** Help with a task where nobody has a turn to spend (SRD 5.1, Working Together): "Helped" on the ally until its next ability check. */
async function helpOutsideFight(io: Server, actor: EconomyActor, data: EconomyUse): Promise<Outcome<{ helped: string; warning?: string }>> {
  const campaign = await prisma.campaign.findUnique({ where: { id: actor.campaignId }, select: { currentMapId: true } });
  const mapId = campaign?.currentMapId;
  const helper = mapId ? (await mapTokens(actor.campaignId, mapId))?.tokens.find((t) => t.id === data.tokenId) : undefined;
  const nameable = await mayName(actor, data.tokenId);
  if (!mapId || !helper || !nameable) return refuse('Token not found');
  if (!canControlToken(actor.role, helper, actor.userId)) return refuse('You can only act for your own token');
  const { refusal, warning } = await incapacitatedRefusal(actor.campaignId, actor.role, helper);
  if (refusal) return refuse(refusal);
  const help = await helpEffect(actor, data, mapId);
  if (!help.ok) return help;
  const applied = await applyEffect(io, asRules(actor), { targets: [{ tokenId: help.targetTokenId }], effect: { ...help.effect, duration: { rounds: HELP_WAITS_ROUNDS } }, sourceTokenId: data.tokenId });
  return applied.ok ? { ok: true, helped: help.targetTokenId, ...(warning && { warning: `${warning}.` }) } : refuse(applied.error);
}

/** Mark a foe (the head of this file). Nothing of the turn is taken. */
async function markFoe(io: Server, actor: EconomyActor, data: EconomyUse, mapId: string, settings: CampaignSettings, warning: string | undefined): Promise<Outcome<{ economy: TurnEconomy; warning?: string }>> {
  if (!tableRulesOf(settings.rules).markFoe) return refuse(RULE_OFF);
  const map = await mapTokens(actor.campaignId, mapId);
  const marker = map?.tokens.find((t) => t.id === data.tokenId);
  const nameable = await mayName(actor, data.targetTokenId!);
  const target = map?.tokens.find((t) => t.id === data.targetTokenId);
  if (!map || !marker || !target || !nameable) return refuse('Token not found');
  if (target.id === marker.id) return refuse('A creature cannot mark itself');
  const entry = combatantOf(actor.campaignId, data.tokenId)!;
  const economy = economyOf(entry);
  const attacked = economy.counted?.some((act) => act.attack && !act.contest) === true;
  const problems = [
    ...(tokenDistanceFt(marker, target, map) > 5 ? ['A foe is marked from within 5 feet'] : []),
    ...(modeOf(settings.automation, 'standardActions') !== 'manual' && !attacked ? ['A foe is marked as it is attacked: make the attack first'] : []),
  ];
  if (problems.length > 0 && actor.role !== 'GM') return refuse(problems[0]);
  const applied = await applyEffect(io, asRules(actor), {
    targets: [{ tokenId: target.id }], sourceTokenId: marker.id, clockTokenId: marker.id,
    effect: { name: MARKED, source: { kind: 'feature', name: 'Mark', id: marker.id }, modifiers: [], duration: { rounds: 1 }, tone: 'harmful' },
  });
  if (!applied.ok) return refuse(applied.error);
  const told = [warning, ...problems].filter(Boolean).join('. ');
  return { ok: true, economy, ...(told && { warning: told }) };
}

/** Action Surge: the head of this file. A creature without a sheet has the DM's word; the DM is told where a sheet does not have it. Where it would change nothing a player in auto is refused, anyone else told; `spent` false says that the sheet keeps the use. */
async function actionSurge(io: Server, actor: EconomyActor, token: Token, mode: AutomationMode, spend: boolean | undefined, warning: string | undefined): Promise<Outcome<{ economy: TurnEconomy; warning?: string; spent: boolean }>> {
  const sheet = await tokenSheet(actor.campaignId, token);
  const lacks = !!sheet && sheetClassLevel(sheet, 'fighter') < 2 && !hasFeature(sheet, 'Action Surge') ? 'This character does not have Action Surge' : null;
  if (lacks && actor.role !== 'GM') return refuse(lacks);
  let spent = false;
  let idle: string | null = null;
  const changed = changeEconomy(actor.campaignId, token.id, (e) => {
    if (!spendsSlot(mode, spend)) return null;
    const next = getState(actor.campaignId).currentTokenId === token.id ? surge(e) : 'Action Surge is for the creature\'s own turn: nothing was spent';
    if (typeof next !== 'string') { spent = true; return next; }
    if (mode === 'auto' && actor.role !== 'GM') return next;
    idle = next;
    return null;
  });
  if (!changed.ok) return changed;
  if (spent) await resendInitiativeState(io, actor.campaignId);
  if (!idle) afterUse(io, actor.campaignId, { token, mapId: getState(actor.campaignId).combatants.find((c) => c.tokenId === token.id)?.mapId ?? null }, ['Action Surge'], { secret: token.visible === false });
  const told = [warning, lacks, idle].filter(Boolean).join('. ');
  return { ...changed, spent, ...(told && { warning: told }) };
}

/** What `economy.equip` answers besides the economy. */
export interface EquipAnswer { economy: TurnEconomy; cost: EquipCost; spent: boolean; warning?: string }

/**
 * Change equipment: the cost from the campaign's rules, marked on the creature's own turn as `automation.standardActions`
 * says. `spent` is true only when an action or bonus action was marked; a free weapon change is counted (`weaponChanges`)
 * and is not `spent`. Read and written in one synchronous step, so two changes at once cannot take one free change.
 */
export async function equipItem(io: Server, actor: EconomyActor, data: EconomyEquip): Promise<Outcome<EquipAnswer>> {
  const found = await controlledCombatant(actor, data.tokenId);
  if (!found.ok) return found;
  const settings = await campaignSettings(actor.campaignId);
  const rules = equipRulesOf(settings.rules);
  const mode = modeOf(settings.automation, 'standardActions');
  const spend = spendsSlot(mode, data.spend);
  const incapacitated = await incapacitatedRefusal(actor.campaignId, actor.role, found.token);
  let answer: Omit<EquipAnswer, 'economy'> = { cost: 'none', spent: false };
  let changed = false;
  const done = changeEconomy(actor.campaignId, data.tokenId, (e) => {
    const ownTurn = getState(actor.campaignId).currentTokenId === data.tokenId;
    // Off its own turn the count is last turn's, and the next turn starts fresh anyway.
    const { cost, warning } = equipCost(rules, data.change, ownTurn ? e.weaponChanges ?? 0 : 0);
    const warnings: string[] = [];
    answer = { cost, spent: false };
    const finish = (next: TurnEconomy | null) => {
      if (warning) warnings.push(warning);
      if (warnings.length) answer.warning = warnings.join(' ');
      changed = next !== null;
      return next;
    };
    if (cost === 'none') return finish(null);
    if (!ownTurn) { warnings.push("It is not this creature's turn, so nothing is marked"); return finish(null); }
    const surprised = surpriseRefusal(combatantOf(actor.campaignId, data.tokenId), settings.rules, 'act');
    if (surprised) { warnings.push(surprised); return finish(null); }
    if (incapacitated.refusal) { warnings.push(incapacitated.refusal); return finish(null); }
    if (incapacitated.warning) warnings.push(incapacitated.warning);
    if (cost === 'free') return finish(mode === 'manual' ? null : { ...e, weaponChanges: (e.weaponChanges ?? 0) + 1 });
    if (!spend) return finish(null);
    if (e[cost]) { warnings.push(cost === 'bonus' ? 'The bonus action is already used this turn' : 'The action is already used this turn'); return finish(null); }
    answer.spent = true;
    return finish({ ...e, [cost]: true });
  });
  if (!done.ok) return done;
  if (changed) await resendInitiativeState(io, actor.campaignId);
  return { ok: true, economy: done.economy, ...answer };
}

/** Whether a token is prone: its own conditions (a 5E sheet's follow onto its tokens, an effect's are set there). */
export function isProne(token: Token): boolean {
  return (token.conditions ?? []).some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'prone');
}

/** Stand a prone combatant up: half its speed from its movement while the movement rule is on, then prone off it (the head of this file). */
async function standUp(io: Server, actor: EconomyActor, token: Token, settings: CampaignSettings): Promise<Outcome<{ economy: TurnEconomy }>> {
  const hidden = (token.hiddenConditions ?? []).some((c) => c.trim().toLowerCase() === 'prone');
  if (!isProne(token) || (hidden && actor.role !== 'GM')) return refuse('The creature is not prone');
  // Every player reads the feet moved: standing up from what only the DM sees counts none.
  const counted = !hidden && movementRule(settings.automation) === 'auto';
  const mover = counted ? (await readMovers(prisma, actor.campaignId, [token], settings.rules)).get(token.id)! : null;
  const changed = changeEconomy(actor.campaignId, token.id, (e) => {
    if (!mover) return null;
    // Half the walking speed, out of what the best speed leaves: a flyer stands and flies on (SRD 5.1, Using Different Speeds).
    const stand = ({ speeds, rises }: Pick<Mover, 'speeds' | 'rises'>) => {
      const best = turnSpeed(speeds, undefined);
      const speed = standUpSpeedFt(speeds.walk, best);
      if (speed === null || best === null) return 'The creature\'s speed is not known: stand it up by hand';
      return standUpRefusal(speed, e, best, rises) ?? { ...e, movementFt: Math.min(10000, e.movementFt + standUpCostFt(speed, rises)) };
    };
    const stood = stand(mover);
    if (typeof stood !== 'string' || actor.role === 'GM') return stood;
    // A player reads the refusal that follows from what they know; where none does, no more than that.
    const known = stand(mover.told);
    return typeof known === 'string' ? known : 'It cannot stand up now';
  });
  if (!changed.ok) return changed;
  await resendInitiativeState(io, actor.campaignId);
  const ended = await takeOffCondition(actor.campaignId, { characterId: token.characterId ?? null, tokenId: token.id }, 'prone');
  if (ended.length) await sendEffectsState(io, actor.campaignId);
  return changed;
}

const TAKEN_BACK = 'Already taken back.';

/**
 * The economy with its last `action` (with `slot`, the one that marked the bonus action) taken back and the slot that one marked free again, and whether it had cost ki; a
 * refusal where the sender's count is stale. `standsAt` is the token's square where the movement is counted. A Dodge
 * taken back on another creature's turn frees nothing: only the Dodging ends.
 */
function takeBack(e: TurnEconomy, undo: Exclude<NonNullable<EconomySet['patch']['undo']>, { ride: true }>, standsAt?: TakenMove['at'], otherTurn?: boolean): { economy: TurnEconomy; ki?: true } | string {
  if ('event' in undo) {
    const economy = giveBack(e, undo.event);
    // Flurry of Blows: its ki comes back once no strike of it is left (a pair costs 1).
    const ki = !!e.flurry?.includes(undo.event) && e.flurry.length % 2 === 1;
    return economy ? { economy, ...(ki && { ki: true as const }) } : TAKEN_BACK;
  }
  const { action, of, slot } = undo;
  const taken = e.taken ?? [];
  const at = taken.reduce((last, t, i) => (t.action === action && (!slot || (t.spent && t.bonus)) ? i : last), -1);
  if (at < 0 || taken.filter((t) => t.action === action).length !== of) return TAKEN_BACK;
  const gone = taken[at];
  // What was walked since went without opportunity attacks: the Disengage has done its work. Where the movement is counted
  // the square tells (standing up costs feet and leaves no square), else the feet.
  const walked = standsAt && gone.at
    ? standsAt.x !== gone.at.x || standsAt.y !== gone.at.y
    : gone.movementFt !== undefined && e.movementFt > gone.movementFt;
  if (walked) return 'Already moved while disengaged.';
  const left = taken.filter((_, i) => i !== at);
  if (action === 'dodge' && otherTurn) return { economy: { ...e, taken: left } };
  const next: TurnEconomy = { ...e, taken: left, ...(gone.spent && { [gone.bonus ? 'bonus' : 'action']: false }) };
  const dashes = (e.dashes ?? 1) - 1;
  const economy = action === 'dodge' ? next : action === 'disengage' ? { ...next, disengaged: of > 1 } : { ...next, dashed: dashes > 0, dashes };
  return { economy, ...(gone.ki && { ki: true as const }) };
}

/** The record after a change by hand: a dropped Dash or Disengage forgets it, a slot given back is not freed a second time. */
function keptMoves(taken: TakenMove[], patch: { action?: boolean; bonus?: boolean; dashed?: boolean; disengaged?: boolean }): TakenMove[] {
  return taken
    .filter((t) => (t.action === 'dash' ? patch.dashed : t.action === 'disengage' ? patch.disengaged : true) !== false)
    .map(({ spent, ...t }) => ({ ...t, ...(spent && (t.bonus ? patch.bonus : patch.action) !== false && { spent }) }));
}

/** Change the economy by hand. `surprised` is the DM's, and marks the combatant rather than its turn. */
export async function setEconomy(io: Server, actor: EconomyActor, data: EconomySet): Promise<Outcome<{ economy: TurnEconomy; ki?: true }>> {
  const found = await controlledCombatant(actor, data.tokenId);
  if (!found.ok) return found;
  const { readied, casting, moving, surprised, undo: asked, ...patch } = data.patch;
  if (asked && 'ride' in asked) {
    const back = await takeBackRide(actor.campaignId, found.token, found.mapId);
    if (back.ok) await resendInitiativeState(io, actor.campaignId);
    return back;
  }
  const undo = asked;
  if (surprised !== undefined && actor.role !== 'GM') return refuse('Only the DM can mark a creature surprised');
  // Surprise alone may be marked before the fight starts, as the DM sets the order up.
  if (surprised !== undefined && readied === undefined && casting === undefined && moving === undefined && !undo && Object.keys(patch).length === 0 && !getState(actor.campaignId).active) {
    markSurprised(actor.campaignId, data.tokenId, surprised);
    await resendInitiativeState(io, actor.campaignId);
    const entry = getState(actor.campaignId).combatants.find((c) => c.tokenId === data.tokenId);
    return { ok: true, economy: entry ? economyOf(entry) : freshEconomy() };
  }
  const dropsDash = patch.dashed === false || (!!undo && 'action' in undo && undo.action === 'dash');
  const settings = patch.movementFt !== undefined || patch.dashed !== undefined || undo ? await campaignSettings(actor.campaignId) : null;
  const counted = !!settings && movementRule(settings.automation) === 'auto';
  if (counted && patch.movementFt !== undefined && actor.role !== 'GM') return refuse('Only the DM can change the feet moved');
  // Dash doubles the budget, so a player gets it from the action (economy.use), never by hand.
  if (counted && patch.dashed === true && actor.role !== 'GM') return refuse('Take the Dash action instead');
  const mover = counted && dropsDash ? (await readMovers(prisma, actor.campaignId, [found.token], settings.rules)).get(data.tokenId)! : null;
  let ki: true | undefined;
  // A tapped bonus action field still frees its slot where the move has to stand (walked with): kept on record, no ki back.
  const stands = (e: TurnEconomy, refusal: string) => (undo && 'slot' in undo && undo.slot ? { ...e, bonus: false, taken: keptMoves(e.taken!, { bonus: false }) } : refusal);
  let frenzy: string | undefined;
  const acting = getState(actor.campaignId).currentTokenId;
  const changed = changeEconomy(actor.campaignId, data.tokenId, (e) => {
    if (undo && 'event' in undo) frenzy = e.counted?.find((act) => act.id === undo.event)?.frenzy;
    const back = undo ? takeBack(e, undo, counted ? found.token.position : undefined, !!acting && acting !== data.tokenId) : { economy: e };
    if (typeof back === 'string') return back === TAKEN_BACK ? back : stands(e, back);
    ({ ki } = back);
    const next: TurnEconomy = { ...clearedByHand(back.economy, patch), ...patch };
    const needed = (speeds: CreatureSpeeds) => {
      const speed = turnSpeed(speeds, undefined);
      return speed !== null && next.movementFt > movementBudgetFt(speed, next);
    };
    if (mover && e.dashed && needed(mover.speeds)) {
      ki = undefined;
      // A player whose own numbers would let it go back reads no more than that it cannot.
      return stands(e, actor.role === 'GM' || needed(mover.told.speeds) ? 'Already moved with it' : 'It cannot be taken back now');
    }
    if (!next.dashed) delete next.dashes;
    if (next.taken) next.taken = keptMoves(next.taken, patch);
    if (!next.taken?.length) delete next.taken;
    if (readied === null) delete next.readied;
    if (casting === null) delete next.casting;
    if (moving === null) delete next.moving;
    else if (moving) next.moving = moving;
    return next;
  });
  if (!changed.ok) return changed;
  if (undo) releaseCommand(actor.campaignId, data.tokenId, 'event' in undo ? undo.event : commandedAct(undo.action));
  if (patch.action || patch.bonus || patch.reaction) byHand(actor.campaignId, { tokenId: data.tokenId });
  if (surprised !== undefined) markSurprised(actor.campaignId, data.tokenId, surprised);
  await resendInitiativeState(io, actor.campaignId);
  // A spell dropped here is held by no concentration any more (services/heldSpells.ts).
  if (readied === null || casting === null) await settleHeldSpell(actor.campaignId, found.token.characterId, data.tokenId);
  // The attack that began a frenzy is taken back, and the frenzy with it: no exhaustion follows.
  if (frenzy && (await endRows(prisma, { campaignId: actor.campaignId, id: frenzy, effect: { path: ['name'], equals: FRENZY } })) > 0) await sendEffectsState(io, actor.campaignId);
  // And what its moments set goes with the hit or the cast.
  if (undo && 'event' in undo) await bestEffort('moments.takenBack', () => momentsTakenBack(io, actor.campaignId, undo.event));
  // So does a Dodge taken back end its Dodging (the clock is the creature's own token).
  if (undo && 'action' in undo && undo.action === 'dodge' && (await endRows(prisma, { campaignId: actor.campaignId, clockTokenId: data.tokenId, effect: { path: ['name'], equals: DODGING_EFFECT.name } })) > 0) await sendEffectsState(io, actor.campaignId);
  // Marked on its own turn: the turn prompt is said now.
  if (surprised && getState(actor.campaignId).currentTokenId === data.tokenId) await promptSurprise(io, actor.campaignId);
  return { ...changed, ...(ki && { ki }) };
}

/** Mark a combatant of the fight surprised, or not. */
export function markSurprised(campaignId: string, tokenId: string, surprised: boolean): void {
  const state = getState(campaignId);
  const entry = state.combatants.find((c) => c.tokenId === tokenId);
  if (!entry) return;
  if (surprised) entry.surprised = true;
  else delete entry.surprised;
  setState(campaignId, state);
}

// ── Grapple and Shove ──

export type ContestSkill = 'athletics' | 'acrobatics' | 'attack';
export type ContestKind = 'grapple' | 'shove' | 'disarm' | 'overrun' | 'climb';
export interface ContestSide { tokenId: string; name: string; skill: ContestSkill | null; total: number | null; /** As sent to who rolls this side: for real dice. */ d20?: Partial<Record<ContestSkill, D20Ruling>> }

/** A Grapple, Shove or optional contest, as `contest.state` sends it. */
export interface Contest {
  id: string;
  kind: ContestKind;
  /** A shove's choice: knock the target prone, push it 5 feet away, or 5 feet to the side. */
  shove: 'prone' | 'push' | 'aside' | null;
  mapId: string;
  attacker: ContestSide;
  target: ContestSide;
  /** Set once both have rolled. */
  result: null | {
    winner: 'attacker' | 'target';
    /** What became of the effect: in force, held for the DM (suggest), or to be set by hand (refused, or a push). */
    effect: 'applied' | 'pending' | 'byHand' | null;
    text: string;
  };
}

interface HeldContest { contest: Contest; campaignId: string; tokens: Array<Pick<Token, 'controlledBy' | 'characterId' | 'summon'>>; startedBy: EconomyActor; attackerCharacterId: string | null; startedAt: number; /** A shove's push. */ pushFt: 5 | 10 }

/** Open contests by id. */
const contests = new Map<string, HeldContest>();
/** At most this many open contests per campaign. */
export const OPEN_CONTESTS_MAX = 20;
/** A contest not rolled out within this long is dropped (when next read), as a proposal is. */
export const CONTEST_TTL_MS = 10 * 60 * 1000;

/** The open contests of a campaign; those past CONTEST_TTL_MS are dropped here. */
function campaignContests(campaignId: string): HeldContest[] {
  const now = Date.now();
  return [...contests.values()].filter((h) => {
    if (h.campaignId !== campaignId) return false;
    if (now - h.startedAt <= CONTEST_TTL_MS) return true;
    contests.delete(h.contest.id);
    return false;
  });
}

/** The winner of a contest: the attacker only on a higher total (SRD 5.1, Contests: a tie leaves things as they were). */
export const contestWinner = (attacker: number, target: number): 'attacker' | 'target' => (attacker > target ? 'attacker' : 'target');

const skillName = (skill: ContestSkill) => (skill === 'athletics' ? 'Athletics' : skill === 'acrobatics' ? 'Acrobatics' : 'Attack');
const KIND_NAME: Readonly<Record<ContestKind, string>> = { grapple: 'Grapple', shove: 'Shove', disarm: 'Disarm', overrun: 'Overrun', climb: 'Climb onto' };

/** The skills a side may roll (the head of this file). */
export const contestSkills = (kind: ContestKind, side: 'attacker' | 'target'): readonly ContestSkill[] => {
  if (side === 'attacker') return kind === 'disarm' ? ['attack'] : kind === 'climb' ? ['athletics', 'acrobatics'] : ['athletics'];
  return kind === 'climb' ? ['acrobatics'] : kind === 'overrun' ? ['athletics'] : ['athletics', 'acrobatics'];
};

/** The advantage or disadvantage an optional contest gives a side's check by the sizes or by itself. An attack roll's is the roller's. */
async function contestEdge(campaignId: string, contest: Contest, side: 'attacker' | 'target'): Promise<RollModeReason[]> {
  const more = (effect: 'adv' | 'dis', label: string): RollModeReason[] => [{ label, effect }];
  if (contest.shove === 'aside') return side === 'attacker' ? more('dis', 'Shove aside') : [];
  if (!((contest.kind === 'overrun' && side === 'attacker') || (contest.kind === 'disarm' && side === 'target'))) return [];
  const map = await mapTokens(campaignId, contest.mapId);
  const own = map?.tokens.find((t) => t.id === contest[side].tokenId);
  const other = map?.tokens.find((t) => t.id === contest[side === 'attacker' ? 'target' : 'attacker'].tokenId);
  if (!map || !own || !other) return [];
  const by = await sizeDifference(campaignId, own, other, map);
  return by > 0 ? more('adv', 'Size') : by < 0 ? more('dis', 'Size') : [];
}

const SIDES = ['attacker', 'target'] as const;
const otherSide = (side: (typeof SIDES)[number]) => (side === 'attacker' ? 'target' as const : 'attacker' as const);
type Ruled = Partial<Record<(typeof SIDES)[number], Partial<Record<ContestSkill, D20Ruling>>>>;

/** The d20 of each side still to roll, by skill, as the server would roll it: for real dice, which only a sheet's creature has. */
async function contestRulings({ campaignId, contest }: HeldContest): Promise<Ruled> {
  const ruled: Ruled = {};
  await bestEffort('contest.d20', async () => {
    const tokens = (await mapTokens(campaignId, contest.mapId))?.tokens ?? [];
    for (const side of SIDES) {
      const token = contest[side].total === null && !contest.result ? tokens.find((t) => t.id === contest[side].tokenId && t.characterId) : undefined;
      if (!token) continue;
      const edge = await contestEdge(campaignId, contest, side);
      const other = tokens.find((t) => t.id === contest[otherSide(side)].tokenId);
      for (const skill of contestSkills(contest.kind, side)) {
        if (skill === 'attack') continue;
        const ability = skill === 'athletics' ? 'str' : 'dex';
        // By who would read it if its own player rolls, and nothing is told: the roll itself decides again (rollContest).
        const foe = other ? await checkFoe(campaignId, token, other, { ability, skill }, () => checkReads(campaignId, token, { userId: token.controlledBy ?? '' }), false, false) : [];
        const d20 = d20Ruling((await skillCheck(campaignId, token, skill, ability, '1d20', false, edge, false, foe)).ruled);
        if (d20) ruled[side] = { ...ruled[side], [skill]: d20 };
      }
    }
  });
  return ruled;
}

/** The contest as one member is sent it: the d20 of the sides they roll for (the DM: both), nobody else's. */
const asSent = (held: HeldContest, ruled: Ruled, role: string | undefined, userId: string | undefined): Contest => {
  const mine = (side: (typeof SIDES)[number]) => (ruled[side] && (role === 'GM' || playsToken(userId, held.tokens[SIDES.indexOf(side)]))
    ? { ...held.contest[side], d20: ruled[side] } : held.contest[side]);
  return { ...held.contest, attacker: mine('attacker'), target: mine('target') };
};

async function sendContest(io: Server, held: HeldContest): Promise<void> {
  const ruled = await contestRulings(held);
  await emitToTokenPeople(io, held.campaignId, held.tokens, 'contest.state', (role: string, userId?: string) => asSent(held, ruled, role, userId));
}

export const SIZE_ORDER: readonly CreatureSize[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];

/**
 * A creature's size: a form's creature, else Small for a sheet of a Small species, else the stat block's size word or the
 * footprint (utils/rules/targetContext.ts, which sizes its second token). Null where nothing tells it.
 */
export async function sizeOf(campaignId: string, token: Token, other: Token, map: TableMap): Promise<CreatureSize | null> {
  return sizeBySheet(campaignId, await tokenSheet(campaignId, token), token, other, map);
}
/** The same where the token's sheet (null without one) is read already, and where they are (`known`) what changes its size (sizeEffectsOnAll). */
export async function sizeBySheet(campaignId: string, sheet: unknown, token: Token, other: Token, map: TableMap, known?: ContextEffect[]): Promise<CreatureSize | null> {
  const effects = known ?? await sizeEffectsOn(campaignId, token);
  if (sheet && formOf(sheet)) {
    const form = await formCreatureOf(sheet);
    const line = form?.creatureType ?? (form?.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
    return targetContext(other, { ...token, statBlock: { creatureType: line } } as Token, map, effects).size;
  }
  return targetContext(other, { ...token, species: (sheet as { race?: unknown } | null)?.race } as Token, map, effects).size;
}

/** How many sizes `token` is larger than `other` (negative: smaller); 0 where a size is unknown. */
async function sizeDifference(campaignId: string, token: Token, other: Token, map: TableMap): Promise<number> {
  const [own, theirs] = await Promise.all([sizeOf(campaignId, token, other, map), sizeOf(campaignId, other, token, map)]);
  return own && theirs ? SIZE_ORDER.indexOf(own) - SIZE_ORDER.indexOf(theirs) : 0;
}

/** Why the campaign does not let this contest be started, or null: an optional one needs its table rule. */
function ruleOff(data: ContestStart, table: TableRules): string | null {
  const on = data.kind === 'disarm' ? table.disarm : data.kind === 'overrun' ? table.overrun : data.kind === 'climb' ? table.climbOnto : data.shove === 'aside' ? table.shoveAside : true;
  return on ? null : RULE_OFF;
}

/** Start a contest: the attacker's action is spent as a standard action's is; with `slot` bonus the bonus action, where something done this turn opened it (refused as an action used is). */
export async function startContest(io: Server, actor: EconomyActor, data: ContestStart): Promise<Outcome<{ contest: Contest; warning?: string }>> {
  if (data.tokenId === data.targetTokenId) return refuse('A creature cannot grapple or shove itself');
  const { automation, rules } = await campaignSettings(actor.campaignId);
  const off = ruleOff(data, tableRulesOf(rules));
  if (off) return refuse(off);
  if (data.slot === 'bonus' && (data.kind === 'disarm' || data.kind === 'climb' || data.shove === 'aside')) return refuse(`${KIND_NAME[data.kind]} is no bonus action`);
  if ((data.kind === 'grapple' || data.kind === 'shove') && rules.grapple === '2024-save') return refuse('This campaign uses the 2024 grapple, a saving throw: roll it by hand');
  const map = await mapTokens(actor.campaignId, data.mapId);
  const attacker = map?.tokens.find((t) => t.id === data.tokenId);
  const target = map?.tokens.find((t) => t.id === data.targetTokenId);
  if (!attacker || !canControlToken(actor.role, attacker, actor.userId)) {
    // One a player is not sent is answered as one that is not there.
    const named = await mayName(actor, data.tokenId);
    return refuse(attacker && named ? 'You can only act for your own token' : 'Token not found');
  }
  // Asked before it is said whether the target is there: neither the words nor the time tell a player of one they cannot name.
  const nameable = await mayName(actor, data.targetTokenId);
  if (!target || !nameable) return refuse('Token not found');
  if (campaignContests(actor.campaignId).length >= OPEN_CONTESTS_MAX) return refuse('Too many contests are open. Finish one first.');

  const surprised = surpriseRefusal(combatantOf(actor.campaignId, data.tokenId), rules, 'act');
  if (surprised) return refuse(surprised);
  const { refusal, warning } = await incapacitatedRefusal(actor.campaignId, actor.role, attacker);
  if (refusal) return refuse(refusal);
  // SRD 5.1, Charmed: a grapple and a shove are attacks (services/bindingSources.ts).
  const charm = await againstCharmer(actor, attacker, data.mapId, [target.id]);
  if (charm.refusal) return refuse(charm.refusal);
  // A player is told no more than that: a size or a species may be the DM's secret.
  const larger = await sizeDifference(actor.campaignId, target, attacker, map!);
  const outsized = (data.kind === 'grapple' || data.kind === 'shove') && larger > 1;
  if (outsized && actor.role !== 'GM') return refuse(`The target is too large to ${data.kind}`);
  const small = data.kind === 'climb' && larger < 1;
  if (small && actor.role !== 'GM') return refuse('The target is not big enough to climb onto');
  // In a fight, the attacker spends one attack of its Attack action (SRD 5.1); out of one there is nothing to spend.
  const contestId = randomUUID();
  let over: string | null = null;
  let pushFt: 5 | 10 = 5;
  let ended = false;
  let sends = false;
  /** Gives back what this contest took of the turn, and nothing that happened since. */
  let undo: (e: TurnEconomy) => TurnEconomy | null = (e) => giveBack(e, contestId);
  if (getState(actor.campaignId).combatants.some((c) => c.tokenId === data.tokenId) && getState(actor.campaignId).active) {
    const mode = modeOf(automation, 'standardActions');
    const spend = spendsSlot(mode, data.spend);
    const sheet = await tokenSheet(actor.campaignId, attacker);
    const count = await attackActionCount(sheet, await effectsKnownOn(actor.campaignId, attacker));
    const used = (e: TurnEconomy, why = ACTION_USED) => {
      if (actor.role !== 'GM' && (mode !== 'manual' || data.slot !== 'bonus')) return why;
      over = why;
      return e;
    };
    const changed = changeEconomy(actor.campaignId, data.tokenId, (e) => {
      // SRD 5.1 has no overrun: as the optional rule has it, a bonus action does as well, with nothing to open it.
      if (data.kind === 'overrun' && data.slot === 'bonus') {
        if (getState(actor.campaignId).currentTokenId !== data.tokenId) return used(e, `${NOT_OPEN}.`);
        const { economy, problems } = takeTurn(e, contestId, { kind: 'slot', slot: 'bonus' }, spend);
        return problems.length > 0 ? used(economy, `${problems[0]}.`) : economy;
      }
      if (data.slot === 'bonus') {
        if (getState(actor.campaignId).currentTokenId !== data.tokenId) return used(e, `${NOT_OPEN}.`);
        const { economy, problems, open } = takeTurn(e, contestId, { kind: 'bonusAttack', by: 'unlocked', wants: { do: data.kind as 'shove' | 'grapple', feature: data.feature, all: actor.role === 'GM', at: attacker.position } }, spend);
        pushFt = open?.push ?? 5;
        return problems.length > 0 ? used(economy, `${problems[0]}.`) : economy;
      }
      // Off its own turn no attacks are counted: the slot alone, as any standard action's.
      if (getState(actor.campaignId).currentTokenId !== data.tokenId) {
        if (spend && !e.action) undo = (now) => ({ ...now, action: false });
        return spend && e.action ? used(e) : { ...e, ...(spend && { action: true }) };
      }
      if (mode === 'manual') {
        // Nothing is counted, but a shove or grapple ends the straight walk before it, as an attack does.
        if (!e.straight) return null;
        const { straight, ...rest } = e;
        ended = true;
        undo = (now) => (now.straight ? null : { ...now, straight });
        return rest;
      }
      // An overrun and a climb take the whole action, not one attack of it.
      const whole = data.kind === 'overrun' || data.kind === 'climb';
      const { economy, problems } = takeTurn(e, contestId, whole ? { kind: 'slot', slot: 'action' } : { kind: 'attack', count, contest: true }, spend);
      return problems.length > 0 ? used(economy) : economy;
    });
    if (!changed.ok) return changed;
    sends = spend || !!data.slot || ended;
    const command = await commandFor(actor.campaignId, actor.role, attacker, { automation, rules }, data.spend);
    const order = command && takeCommand(actor.campaignId, data.tokenId, contestId, command);
    if (order && !order.ok) {
      changeEconomy(actor.campaignId, data.tokenId, undo);
      return refuse(order.error);
    }
    if (order) {
      const own = undo;
      undo = (e) => { order.undo(); return own(e); };
      over = order.warning ?? over;
    }
  }
  // SRD 5.1, Sanctuary: once nothing else can refuse it; what it took goes back where the save fails (services/wards.ts).
  const ward = await againstWard(io, actor, attacker, [target]);
  if (ward.refusal) {
    changeEconomy(actor.campaignId, data.tokenId, undo);
    return refuse(ward.refusal);
  }
  if (sends) await resendInitiativeState(io, actor.campaignId);

  const held: HeldContest = {
    campaignId: actor.campaignId,
    tokens: [attacker, target].map(({ controlledBy, characterId, summon }) => ({ controlledBy, characterId, summon })),
    startedBy: actor,
    attackerCharacterId: attacker.characterId ?? null,
    startedAt: Date.now(),
    pushFt,
    contest: {
      id: contestId,
      kind: data.kind,
      shove: data.kind === 'shove' ? data.shove ?? 'prone' : null,
      mapId: data.mapId,
      attacker: { tokenId: attacker.id, name: tokenPublicName(attacker), skill: data.kind === 'disarm' ? 'attack' : 'athletics', total: null },
      target: { tokenId: target.id, name: tokenPublicName(target), skill: null, total: null },
      result: null,
    },
  };
  contests.set(held.contest.id, held);
  // A grapple and a shove are attacks: they give the position away.
  await bestEffort('stealth.attack', () => endHiding(actor.campaignId, attacker, 'attack', target));
  await tellAttackOutsideFight(io, actor.campaignId, data.mapId, attacker, target);
  stirred(actor.campaignId, { tokenId: attacker.id });
  wardsAnswered(actor.campaignId, attacker.id);
  await bestEffort('combat.ward', () => endWardOf(io, actor.campaignId, attacker, 'attack', null));
  await sendContest(io, held);
  // The warning goes to the DM's own request alone, never on the contest both sides are sent.
  const warnings = [...(warning ? [`${warning}.`] : []), ...(charm.warning ? [charm.warning] : []), ...(ward.warning ? [`${ward.warning.replace(/\.$/, '')}.`] : []), ...(over ? [over] : []), ...(outsized ? [`The target is more than one size larger than the attacker: by the rules it cannot ${data.kind} it.`] : []), ...(small ? ['The target is not bigger than the attacker: by the rules it cannot be climbed onto.'] : [])];
  return { ok: true, contest: held.contest, ...(warnings.length > 0 && { warning: warnings.join(' ') }) };
}

/** One side rolls its check on the server, as any roll is made and logged; with both in, the contest is decided. */
export async function rollContest(io: Server, actor: EconomyActor, data: ContestRoll): Promise<Outcome<{ contest: Contest }>> {
  const held = campaignContests(actor.campaignId).find((h) => h.contest.id === data.contestId);
  if (!held) return refuse('That contest is over');
  const { contest } = held;
  const side = contest[data.side];
  if (side.total !== null) return refuse('That side has rolled already');
  if (!contestSkills(contest.kind, data.side).includes(data.skill)) return refuse(`The ${data.side} rolls ${contestSkills(contest.kind, data.side).map(skillName).join(' or ')}`);
  const tokens = (await mapTokens(actor.campaignId, contest.mapId))?.tokens;
  const token = tokens?.find((t) => t.id === side.tokenId);
  if (!token) return refuse('Token not found');
  if (!canControlToken(actor.role, token, actor.userId)) return refuse('You can only roll for your own token');
  const other = tokens!.find((t) => t.id === contest[otherSide(data.side)].tokenId);

  // A roll names its creature to whoever it goes to: where some player is not sent the creature it is secret, and goes to the
  // players who are, by sight (utils/logVisibility.ts), as a zone's dice do (services/areaZones.ts zoneDamage).
  const sight = token.visible === false ? null : await playersSeeing(actor.campaignId, token.id);
  const kept = !!sight && !sight.every;
  // A typed total holds its bonus and whatever else counted: the player rolled it.
  const { typed } = data;
  const ability = data.skill === 'athletics' ? 'str' : 'dex';
  const attack = data.skill === 'attack';
  const { expression, floor, terms: added = [] } = typed ? { expression: typedExpression(typed) }
    : attack ? { expression: data.expression! }
    : await skillCheck(actor.campaignId, token, data.skill, ability, data.expression!, false, await contestEdge(actor.campaignId, contest, data.side), true,
      other ? await checkFoe(actor.campaignId, token, other, { ability, skill: data.skill }, () => checkReads(actor.campaignId, token, actor), false, true) : []);
  // What the page's bonus is made of, for the opened log row; dice.ts drops the list where it does not add up to the expression.
  const row = { targetCharacterId: token.characterId ?? null, targetTokenId: token.id };
  const worked = typed || attack ? null : await checkBonus(actor.campaignId, await tokenSheet(actor.campaignId, token), token, row, { kind: 'skill', skill: data.skill, ability }, false);
  const rolled = await rollForMember(io, actor, {
    expression,
    terms: worked ? await termsReadBy(actor.campaignId, actor, row, [...worked.terms, ...added]) : undefined,
    characterName: token.name,
    purpose: `${skillName(data.skill)} (${KIND_NAME[contest.kind]})${typed ? typedWords(typed) : ''}`,
    kind: attack ? 'attack' : 'check',
    tokenId: token.id,
    mapId: contest.mapId,
    ...(kept && { secret: true }),
  }, undefined, undefined, undefined, kept ? sightAudience(sight) : undefined, floor);
  if (!rolled.ok) return refuse(rolled.error);
  // Read again: the other side may have rolled while this one did.
  if (!contests.has(contest.id) || side.total !== null) return refuse('That side has rolled already');
  side.skill = data.skill;
  side.total = rolled.roll.result;

  if (contest.attacker.total !== null && contest.target.total !== null) {
    contests.delete(contest.id);
    contest.result = await decide(io, held, contestWinner(contest.attacker.total, contest.target.total));
  }
  await sendContest(io, held);
  return { ok: true, contest };
}

/** What winning does, put on the target as an effect from the attacker. */
async function decide(io: Server, held: HeldContest, winner: 'attacker' | 'target'): Promise<NonNullable<Contest['result']>> {
  const { contest } = held;
  const { attacker, target } = contest;
  if (winner === 'target') return { winner, effect: null, text: `${target.name} resists the ${contest.kind}.` };
  if (contest.shove === 'push') return shovePush(io, held);
  if (contest.shove === 'aside') return shoveAside(io, held);
  if (contest.kind === 'disarm') return { winner, effect: 'applied', text: `${attacker.name} disarms ${target.name}: the item it held drops to the ground.` };
  if (contest.kind === 'overrun') return overrun(held);
  if (contest.kind === 'climb') return climb(io, held);
  const condition = contest.kind === 'grapple' ? 'grappled' : 'prone';
  const name = contest.kind === 'grapple' ? 'Grappled' : 'Prone';
  const gm = held.startedBy.role === 'GM';
  const applied = await applyEffect(io, held.startedBy, {
    targets: [{ tokenId: target.tokenId }],
    effect: { name, source: { kind: 'condition', name: contest.kind === 'grapple' ? 'Grapple' : 'Shove' }, modifiers: [{ kind: 'condition', condition }], duration: { until: 'manual' }, tone: 'harmful' },
    // The GM names the attacker's token; a player their own character, as applyEffect asks of them.
    ...(gm ? { sourceTokenId: attacker.tokenId } : held.attackerCharacterId ? { sourceCharacterId: held.attackerCharacterId } : {}),
  });
  const did = contest.kind === 'grapple' ? `${attacker.name} grapples ${target.name}` : `${attacker.name} knocks ${target.name} prone`;
  if (!applied.ok) return { winner, effect: 'byHand', text: `${did}. Set ${name} by hand: ${applied.error}` };
  if (applied.pending.length) return { winner, effect: 'pending', text: `${did}. ${name} waits for the DM.` };
  return { winner, effect: 'applied', text: `${did}.` };
}

/** A won overrun: the target's space is open to the attacker's move for the rest of its turn. */
function overrun({ campaignId, contest }: HeldContest): NonNullable<Contest['result']> {
  const { attacker, target } = contest;
  const onTurn = getState(campaignId).currentTokenId === attacker.tokenId
    && changeEconomy(campaignId, attacker.tokenId, (e) => ({ ...e, passes: [...(e.passes ?? []), target.tokenId] })).ok;
  return { winner: 'attacker', effect: onTurn ? 'applied' : 'byHand', text: `${attacker.name} may move through ${target.name}'s space${onTurn ? ' this turn' : ''}.` };
}

/** A won climb: "Climbing" on the climber, which the player ends; the token is moved by hand. */
async function climb(io: Server, held: HeldContest): Promise<NonNullable<Contest['result']>> {
  const { attacker, target } = held.contest;
  const gm = held.startedBy.role === 'GM';
  const applied = await applyEffect(io, held.startedBy, {
    targets: [{ tokenId: attacker.tokenId }],
    effect: { name: CLIMBING, source: { kind: 'feature', name: 'Climb onto' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv' }], duration: { until: 'manual' }, tone: 'beneficial' },
    ...(gm ? { sourceTokenId: attacker.tokenId } : held.attackerCharacterId ? { sourceCharacterId: held.attackerCharacterId } : {}),
  });
  const did = `${attacker.name} climbs onto ${target.name}`;
  if (!applied.ok) return { winner: 'attacker', effect: 'byHand', text: `${did}. Set ${CLIMBING} by hand: ${applied.error}` };
  if (applied.pending.length) return { winner: 'attacker', effect: 'pending', text: `${did}. ${CLIMBING} waits for the DM.` };
  return { winner: 'attacker', effect: 'applied', text: `${did}.` };
}

/** A won shove aside: 5 feet at a right angle to the line from the attacker, as forced movement. */
async function shoveAside(io: Server, held: HeldContest): Promise<NonNullable<Contest['result']>> {
  const { campaignId, contest } = held;
  const { attacker, target } = contest;
  const did = `${attacker.name} shoves ${target.name} aside`;
  const map = await mapTokens(campaignId, contest.mapId);
  const from = map?.tokens.find((t) => t.id === attacker.tokenId);
  const to = map?.tokens.find((t) => t.id === target.tokenId);
  if (!map || !from || !to) return { winner: 'attacker', effect: 'byHand', text: `${did}. Move the token by hand.` };
  // mapTokens reads the whole grid frame (services/fogCover.ts FOG_SELECT).
  const frame = map as unknown as Parameters<typeof tokenCentre>[1];
  const [a, t] = [tokenCentre(from, frame), tokenCentre(to, frame)];
  // The point beside it from which "away" runs at a right angle to the shove.
  const point = { x: t.x + (t.y - a.y), y: t.y - (t.x - a.x) };
  const pushed = await forceMove(io, { ...held.startedBy, role: 'GM' }, { mapId: contest.mapId, tokenId: target.tokenId, from: point, feet: 5, direction: 'away', source: 'Shove' });
  if (!pushed.ok) return { winner: 'attacker', effect: 'byHand', text: `${did}. Move the token: ${pushed.error}` };
  if (pushed.result.movedFt === 0) return { winner: 'attacker', effect: 'byHand', text: `${did}. Something is in the way: move the token by hand, or not at all.` };
  return { winner: 'attacker', effect: 'applied', text: `${did}.` };
}

/**
 * A won Shove's push: the target moved 5 feet (10 where a straight walk opened it) away from the attacker as forced movement (services/forcedMove.ts,
 * as the DM: the contest already checked who may shove whom). Said for the DM to move by hand where it could not move.
 */
async function shovePush(io: Server, held: HeldContest): Promise<NonNullable<Contest['result']>> {
  const { contest } = held;
  const { attacker, target } = contest;
  const feet = held.pushFt;
  const byHand = (why: string) => ({ winner: 'attacker' as const, effect: 'byHand' as const, text: `${attacker.name} pushes ${target.name} ${feet} feet away. ${why}` });
  const pushed = await forceMove(io, { ...held.startedBy, role: 'GM' }, {
    mapId: contest.mapId, tokenId: target.tokenId, fromTokenId: attacker.tokenId, feet, direction: 'away', source: 'Shove',
  });
  if (!pushed.ok) return byHand(`Move the token: ${pushed.error}`);
  if (pushed.result.movedFt === 0) return byHand('Something is in the way: move the token by hand, or not at all.');
  return { winner: 'attacker', effect: 'applied', text: `${attacker.name} pushes ${target.name} ${feet} feet away.` };
}

/** The open contests a member is part of: every one for the GM, those with a token they control for a player. */
export function openContests(campaignId: string, role: string | undefined, userId: string | undefined): Contest[] {
  return heldFor(campaignId, role, userId).map((h) => h.contest);
}
const heldFor = (campaignId: string, role: string | undefined, userId: string | undefined) => campaignContests(campaignId)
  .filter((h) => role === 'GM' || (role === 'PLAYER' && h.tokens.some((t) => playsToken(userId, t))));

/** openContests as this member is sent it again after a reload, with the d20 of their own sides. */
export const openContestsAsSent = (campaignId: string, role: string | undefined, userId: string | undefined): Promise<Contest[]> =>
  Promise.all(heldFor(campaignId, role, userId).map(async (h) => ({ h, ruled: await contestRulings(h) })))
    // Read after the wait: a contest that ended meanwhile is not opened again.
    .then((all) => all.filter(({ h }) => contests.has(h.contest.id)).map(({ h, ruled }) => asSent(h, ruled, role, userId)));

/** Forget every open contest (tests). */
export function clearContests(): void {
  contests.clear();
}
