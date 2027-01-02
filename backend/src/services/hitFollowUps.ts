// Added for Mistwarden on 2026-12-25.
/**
 * What a hit or a failed save causes besides the attack, run at the table: the riders of the stat block entry a creature
 * acts with, and the triggers on a hit of a sheet's features, items and effects (utils/hitFollowUps.ts plans both as one list).
 *
 * By the campaign's `automation.effects`, as a spell's effect is (services/combatEvents.ts):
 * - Once an event's outcome stands, after the reaction window, `proposeFollowUps` rolls the save each asks (rollRowSave), adds the
 *   damage behind it to the event's, and proposes its conditions to the target. Of a player's creature whose dice are thrown by
 *   hand (services/realDice.ts) that save is asked first, as an event's own saves are, and the whole event waits with it
 *   (`savesToAsk`, `CombatEvent.askedSaves`); the DM answers for them, or lets it pass. `auto` then applies the event, `suggest` leaves it to the DM's `combat.apply`: one card.
 * - `putFollowUpsOn` puts them on with that, each once, in the transaction that writes it into the event. What lasts beyond
 *   the fight (Life Drain, Strength Drain, mummy rot, lycanthropy) is a lasting change on the character's sheet
 *   (services/lastingChanges.ts); a creature without a sheet, or in a form, is the DM's to do. A maximum or a score of 0 is
 *   said to the DMs alone.
 * - `manual` rolls and proposes nothing: the event says to the DMs what the text gives.
 * Damage of the hit itself ("plus 10 (3d6) necrotic damage") that the request leaves out is rolled with the attack's.
 *
 * One that costs a use of another feature (Stunning Strike) is offered to the attacker first, in a fight: a card of the
 * event (services/reactions.ts), one feature after the other, while the event waits as in its reaction window
 * (`offerFollowUps`). So is a feature that does one of several things (Open Hand Technique): one card lists them, and what is picked
 * follows. A yes pays, in the transaction that writes it into the event, and it then follows as the others do; a no,
 * the card's timeout or the DM's `combat.resolve` leaves it out. Too little left: no card. Outside a fight, where no card is
 * offered, and in `manual` it is said to the DMs.
 *
 * Names and text of a follow-up are the DMs' alone (`followUps`): its save is labelled "Save", its effect is named after the
 * condition, and a secret event's save and effect are hidden, as its spell's are. None for a target that is dead, killed by
 * the hit or gone, or whose attacker is gone.
 */

import type { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { heldEffectsOn, immuneConditions } from '../utils/sheetConditions';
import { tokenDisplayName, UNKNOWN_CREATURE } from '../utils/tokenDisplayName';
import { takeNamedCost } from '../utils/featureSpend';
import { collectSheetFeatures } from '../utils/featureEntries';
import { DEAD_HEALS_NOTHING, sheetIsDead } from '../utils/rules/hitPoints';
import { ABILITY_LABELS, costAmount, costPayerNames, sheetAbilityScore } from '../utils/rules/fifthEdition';
import { toJson } from '../utils/prisma-json';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { changeCharacterHitPoints, grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { healToken } from '../websocket/handlers/damage';
import { getState as getCombatState } from '../websocket/initiativeState';
import { rowsInPlay, mappingsOnSheet } from './featureMappings';
import { FOLLOW_UPS_MAX, actionFollowUps, asPull, costText, gainsText, missingPlainDamage, triggerFollowUps, type HitFacts, type PlannedFollowUp } from '../utils/hitFollowUps';
import { collectModifiers, collectTriggers, type SourcedModifier, type SourcedTrigger } from '../utils/rules/effects/evaluate';
import { SRD_FEATURES } from '../utils/rules/effects/srdFeatures';
import { isNet } from '../utils/rules/worldRules';
import { critExpression } from '../utils/rules/effects/attacks';
import type { BonusAttackBy } from '../utils/rules/effects/bonusAttacks';
import { namedLeft } from '../utils/rules/effects/dice';
import { damageByType, MAX_PARTS, type DamageRollPart } from '../utils/rules/effects/damageParts';
import { readEffects } from '../utils/rules/effects/model';
import type { HitPart } from '../utils/rules/effects/res';
import type { LastingChange } from '../utils/rules/effects/lasting';
import type { CombatAskedSave, CombatAttackRequest, CombatConsequence, CombatDamageTaken, CombatEvent, CombatFollowUp, CombatTarget, FollowUpLasting } from '../utils/rules/effects/combatEvent';
import { damageForOutcome } from '../utils/rules/combatResolve';
import { attackDamageMode } from '../utils/rules/attackAutomation';
import { targetContext, type CreatureSize } from '../utils/rules/targetContext';
import type { GridType } from '../utils/tokenCentre';
import type { Token } from '../websocket/shared';
import { frameOf } from './areaZones';
import { creatureTypeOf, knownTypeOf } from './areaTriggers';
import { sizeEffectsOn } from './effectSize';
import { tellGms } from './falls';
import { giveLasting } from './lastingChanges';
import { sheetReadByAll } from './sheetHp';
import { gmRoller, rollForMember } from './dice';
import { NAMED, applyEffect, campaignEffectsMode, endRows, resendEffects, sentToItsPlayers } from './effects';
import { endOffer, offerOpen, offerReaction, reactionTimeoutMs, type EventCardClose, type OfferWords, type ReactionOffer } from './reactions';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { playerController, rollRowSave, saveRoller, saveTags } from './effectClock';
import { goOnWhileAsked, throwsRealDice } from './realDice';
import { say } from './featureTurn';
import { claimNextHits, doubledByMark, doubledSaid } from './markedFoes';
import { takeCoats } from './weaponStates';
import { flaskPlans } from './thrownFlasks';
import { forceMove, playersSeeing, sightAudience, sightNamed } from './forcedMove';
import { formCreatureOf, formOf } from './transform';
import { campaignSettings, emitToTokenPeople } from './turnEconomy';
import { afterUse, reachAnother } from './moments';
import { noteSpent } from './turnEvents';
// A cycle (combatEvents.ts imports this file), used at call time only.
import { damageLeft, eventTokens, goOnAfterOffer, hitPointsOf, landed, redamage, sheetOf, step, storeEvent, zeroRuleOf } from './combatEvents';

type Mode = 'auto' | 'suggest' | 'manual';

/** The effects in force on a token's creature. */
const heldBy = async (campaignId: string, token: Pick<Token, 'id' | 'characterId'>) =>
  (await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id })).map((h) => h.effect);

/** The attacker's collected modifiers, for what it does to its target's defenses (res.ts defensesAgainst): its sheet's, its form's mind kept in mind, and the table's effects on it. */
export async function attackerModifiers(campaignId: string, actor: Pick<Token, 'id' | 'characterId'> | undefined): Promise<SourcedModifier[]> {
  if (!actor) return [];
  const sheet = (await sheetOf(campaignId, actor))?.data;
  return collectModifiers({ sheet, applied: await heldBy(campaignId, actor), mind: formOf(sheet)?.mind });
}

/** The same of a character named without its token; none for no character. */
export const characterModifiers = (campaignId: string, characterId: string | null | undefined): Promise<SourcedModifier[]> =>
  attackerModifiers(campaignId, characterId ? { id: '', characterId } : undefined);

/** What makes a critical hit on a creature a normal one (`noCriticals`), by name: `open` of what players may know of, `hidden` of an effect they are not shown, which stays out of a roll they read. */
export async function bluntingOf(campaignId: string, token: Pick<Token, 'id' | 'characterId'>): Promise<{ open?: string; hidden?: string }> {
  const sheet = (await sheetOf(campaignId, token))?.data;
  const held = await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id });
  const by = (on: typeof held) => collectModifiers({ sheet, applied: on.map((h) => h.effect), mind: formOf(sheet)?.mind }).find(({ modifier: m }) => m.kind === 'knack' && m.does === 'noCriticals')?.source.name;
  const open = by(held.filter((h) => !h.hidden));
  return open ? { open } : { hidden: by(held) };
}

/** The GMs are told of such a hidden effect left out: what it makes a normal hit. */
export const tellBluntKept = (campaignId: string, name: string, token: Pick<Token, 'id'>, who: string): Promise<void> =>
  tellGms(campaignId, name, `${name}: the critical hit on ${who} would be a normal hit, which is left out: the effect is hidden from players who read it. Count it by hand.`, token.id);

/** Whether damage dealt with these modifiers gives disadvantage on the save that keeps a concentration (model.ts `concentrationHinder`). */
export const hindersConcentration = (attacker: readonly SourcedModifier[]): boolean => attacker.some((m) => m.modifier.kind === 'concentrationHinder');

/** A net's own trigger (srdFeatures.ts), for an attack named after one that no equipped row of the sheet answers to: thrown and put down, "+1 Net", a creature without a sheet. */
const NET_TRIGGERS: SourcedTrigger[] = SRD_FEATURES['item:*:net'].effects!.map((e) => ({ source: e.source, effectName: e.name, trigger: e.trigger! }));
/** Whether the sheet's net has its effects switched off. */
const netSwitchedOff = (sheet: unknown): boolean => {
  const { inventory } = (sheet ?? {}) as { inventory?: unknown };
  return Array.isArray(inventory) && inventory.some((row) => typeof row?.name === 'string' && isNet(row.name) && row.effectsOff === true);
};

/** The turn each creature last used a feature's once-a-turn follow-up in, by campaign, token and feature. shortcut: a restart of the server forgets it; store it with the fight once that matters. */
const usedInTurn = new Map<string, string>();
const turnKey = (campaignId: string, actor: Token, plan: PlannedFollowUp) => `${campaignId}:${actor.id}:${plan.name}`;
/** What a follow-up may follow once in: the turn now, or for one of the first round the fight, by its first turn. Undefined outside a fight, and for one with no such limit. */
const onceIn = (campaignId: string, plan: PlannedFollowUp): string | undefined => {
  const { turnId, turns } = getCombatState(campaignId);
  return plan.firstRound ? turns?.[0]?.turnId ?? turnId : plan.oncePerTurn ? turnId : undefined;
};

/** Who hit whom in the turn that runs, by campaign. shortcut: forgotten with a restart, as `usedInTurn` is. */
const hitsOfTurn = new Map<string, { turn: string; /** By event, so that one made a miss later is none. */ hits: Map<string, string> }>();
/** An attack's hit, as it stands now; of an attack of an earlier turn nothing is kept. */
export function noteHit(campaignId: string, event: CombatEvent): void {
  const { turnId, round, currentTokenId } = getCombatState(campaignId);
  const [target] = event.targets;
  if (!turnId || event.against?.kind !== 'ac' || !event.actor || !target || event.round !== round || (event.turn && event.turn.tokenId !== currentTokenId)) return;
  const kept = hitsOfTurn.get(campaignId);
  const now = kept?.turn === turnId ? kept : { turn: turnId, hits: new Map<string, string>() };
  hitsOfTurn.set(campaignId, now);
  if (target.outcome === 'hit') now.hits.set(event.id, `${event.actor.tokenId}:${target.creature.tokenId}`);
  else now.hits.delete(event.id);
}
/** Whether an attack of this creature has hit that one already in the turn that runs. */
export const hitBefore = (campaignId: string, attackerId: string, targetId: string): boolean => {
  const now = hitsOfTurn.get(campaignId);
  return !!now && now.turn === getCombatState(campaignId).turnId && [...now.hits.values()].includes(`${attackerId}:${targetId}`);
};

/** What an attack event tells of its hit. */
const factsOf = (event: CombatEvent): HitFacts => ({ critical: event.targets[0]?.critical === true, dealt: event.damage?.parts.filter((p) => p.amount > 0).map((p) => p.type) ?? [], ...(event.ranFt && { ranFt: event.ranFt }) });

/** What may follow this event: a hit's from the actor's entry and its triggers, a save's from the entry that asked for it. A spell has its own effect: no entry then. */
async function plansOf(campaignId: string, actor: Token, by: { hit: boolean; melee?: boolean; opportunity?: boolean; bonus?: BonusAttackBy; entry?: string; spell: boolean; facts?: HitFacts; save?: Parameters<typeof actionFollowUps>[2]; /** Those used this turn too. */ used?: true }): Promise<PlannedFollowUp[]> {
  const sheet = (await sheetOf(campaignId, actor))?.data;
  const form = sheet ? formOf(sheet) : null;
  // As the attack's traits are read (combatEvents.ts traitAttack): a sheet acts from its form's stat block alone.
  const block = by.spell ? null : sheet ? (form && (await formCreatureOf(sheet))?.statBlock) : actor.statBlock;
  const entry = block ? actionFollowUps(block, by.entry, by.save ?? 'hit') : [];
  const fight = getCombatState(campaignId);
  const triggers = by.hit ? triggerFollowUps(collectTriggers({ sheet, applied: await heldBy(campaignId, actor), mind: form?.mind }, 'hit'), sheet, by.spell ? undefined : by.entry, by.melee, by.opportunity, by.bonus, { ...by.facts, ownTurn: !fight.active || fight.currentTokenId === actor.id, firstRound: fight.active && fight.round === 1 }) : [];
  if (by.hit && !by.spell && entry.length === 0 && by.entry && isNet(by.entry) && !triggers.some((t) => t.name === 'Net') && !netSwitchedOff(sheet)) triggers.push(...triggerFollowUps(NET_TRIGGERS, sheet, undefined));
  // A feature of the attacker's may pull where its trigger pushes (srdFeatures.ts `pulls`).
  const pulls = new Set(sheet && triggers.some((p) => p.push) ? mappingsOnSheet(sheet, await rowsInPlay(campaignId, sheet), (m) => !!m.pulls).map((m) => m.name) : []);
  return [...entry, ...triggers.filter((p) => by.used || (() => { const once = onceIn(campaignId, p); return !once || usedInTurn.get(turnKey(campaignId, actor, p)) !== once; })()).map((p) => asPull(p, pulls))].slice(0, FOLLOW_UPS_MAX);
}

/** Whether a request is a melee weapon attack: its range says so (up to 10 ft), as for the extra dice of a critical hit. */
export const isMeleeAttack = (request: CombatAttackRequest): boolean => !request.spell && typeof request.weaponAttack?.range === 'number' && request.weaponAttack.range <= 10 && !request.weaponAttack.thrown;

/** The attack's damage with what its text or a feature adds to the hit itself and the request leaves out; the same damage where nothing is missing or no more fits. */
export async function withPlainDamage(campaignId: string, actor: Token | null, request: CombatAttackRequest, mode: Mode, opportunity = false, ranFt?: number): Promise<NonNullable<CombatAttackRequest['damage']>> {
  const damage = request.damage!;
  if (!actor || mode === 'manual') return damage;
  const missing = missingPlainDamage(await plansOf(campaignId, actor, { hit: true, melee: isMeleeAttack(request), opportunity, entry: request.weapon?.name, spell: !!request.spell, facts: { ranFt } }), damage.parts);
  if (missing.length === 0) return damage;
  const parts = [...(damage.parts ?? [{ expression: damage.expression, type: null }]), ...missing];
  const expression = [damage.expression, ...missing.map((p) => p.expression)].join('+');
  return parts.length <= MAX_PARTS && expression.length <= 200 ? { ...damage, expression, parts } : damage;
}

const SIZE_ORDER: readonly CreatureSize[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];

/** A creature's size as the map and its sheet, form or stat block tell it. */
async function sizeOn(campaignId: string, mapId: string, token: Token, beside: Token, sheet: unknown): Promise<CreatureSize | null | undefined> {
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  const form = sheet ? await formCreatureOf(sheet) : null;
  const line = String(form?.creatureType ?? ((form?.statBlock ?? token.statBlock) as { creatureType?: unknown } | null | undefined)?.creatureType ?? '');
  return map && targetContext(beside, { ...token, ...(!form && { species: (sheet as { race?: unknown } | null | undefined)?.race }), ...(line && { statBlock: { creatureType: line } }) } as Token, { ...frameOf(map), gridType: map.gridType as GridType, tokens: [] }, await sizeEffectsOn(campaignId, token)).size;
}

/** Whether the text's "Large or smaller", "creature other than an elf or undead" holds for this target; the word for what is not known. */
async function fits(campaignId: string, plan: PlannedFollowUp, event: CombatEvent, actor: Token, target: Token, sheet: unknown): Promise<boolean | 'size' | 'type'> {
  const { maxSize, targetFilter: who, only } = plan;
  if (only) {
    const type = creatureTypeOf(target, sheet);
    return type ? only.includes(type) : 'type';
  }
  const form = sheet ? await formCreatureOf(sheet) : null;
  const block = (form?.statBlock ?? target.statBlock) as { creatureType?: unknown; traits?: unknown } | null | undefined;
  // "Formless" is no word of a stat block: the SRD's creatures without a form have the trait Amorphous.
  if (plan.needsForm && (target.type === 'object' || (Array.isArray(block?.traits) && block.traits.some((t) => typeof t?.name === 'string' && /^\s*amorphous\b/i.test(t.name))))) return false;
  const line = String(form?.creatureType ?? block?.creatureType ?? '');
  if (maxSize) {
    const size = await sizeOn(campaignId, event.targets[0].creature.mapId, target, actor, sheet);
    if (!size) return 'size';
    const own = maxSize === 'oneLarger' ? await sizeOn(campaignId, event.targets[0].creature.mapId, actor, target, (await sheetOf(campaignId, actor))?.data) : undefined;
    if (maxSize === 'oneLarger' && !own) return 'size';
    if (SIZE_ORDER.indexOf(size) > (own ? SIZE_ORDER.indexOf(own) + 1 : SIZE_ORDER.indexOf(maxSize as CreatureSize))) return false;
  }
  if (!who) return true;
  if (target.type === 'object') return false;
  if (!who.not?.length && who.is !== 'humanoid') return true;
  const type = creatureTypeOf(form ? { ...target, characterId: null, type: 'npc', statBlock: { creatureType: line } } as unknown as Token : target, sheet);
  if (!type) return 'type';
  if (who.is === 'humanoid' && type !== 'humanoid') return false;
  const race = (sheet as { race?: unknown } | null | undefined)?.race;
  // "Elf" is a people, not a creature type; a half-elf is none.
  const words = `${line} ${typeof race === 'string' ? race : ''}`.toLowerCase().replace(/half[- ]elf|half[- ]elven/g, '');
  return !(who.not ?? []).some((word) => type === word || new RegExp(`\\b${word}\\b`).test(words));
}

/** Dead: a creature that dies at 0 hit points, or a character whose sheet says so (sheetIsDead). */
export async function isDead(campaignId: string, token: Token, /** The caller's transaction, which must not wait for another connection. */ db: Prisma.TransactionClient | typeof prisma = prisma): Promise<boolean> {
  if (sheetIsDead((await sheetOf(campaignId, token, db))?.data)) return true;
  const now = await hitPointsOf(campaignId, token, db);
  return !!now && !now.form && now.hp.max > 0 && now.hp.current <= 0 && (await zeroRuleOf(campaignId, token, db)) === 'monster';
}

/** Who reads a save of this creature that an event asks beside its own, or a hook (effectClock.ts hookReaders), as a zone's (areaZones.ts): who is sent the creature, a plain creature's the DMs and its controller. */
export async function saveReaders(campaignId: string, event: Pick<CombatEvent, 'secret'>, token: Token) {
  const sight = event.secret ? null : await playersSeeing(campaignId, token.id);
  if (!sight || sight.every) return { namedTo: sightNamed(sight) };
  return {
    keptTo: token.visible === false ? null : await playerController(campaignId, token.controlledBy ?? null),
    ...(token.visible !== false && { audience: sightAudience(sight) }),
  };
}

const tagsOfSave = (plan: PlannedFollowUp) => saveTags({ damage: plan.damage.map((d) => d.type), effect: plan.effect ?? undefined });

/** The save a follow-up asks (saveReaders): its player's answer where there is one. `answers`: those not used yet; null where the event waits for none, so that it is asked now (rollRowSave `mayAsk`). */
async function rollSaveOf(io: Server, campaignId: string, event: CombatEvent, token: Token, plan: PlannedFollowUp, answers: CombatAskedSave[] | null): ReturnType<typeof rollRowSave> {
  const { ability, dc } = plan.save!;
  const at = answers?.findIndex((a) => a.tokenId === token.id && a.name === plan.name && a.ability === ability && a.dc === dc) ?? -1;
  const answer = at === -1 ? undefined : answers!.splice(at, 1)[0].answer;
  if (answer?.choice === 'fail') return { total: null, passed: false, named: [] };
  const typed = answer?.choice === 'typed' ? { total: answer.total!, ...(answer.natural && { natural: answer.natural }) } : undefined;
  const row = { targetCharacterId: token.characterId ?? null, targetTokenId: token.id, hidden: event.secret };
  return rollRowSave(io, campaignId, row, ability, 'Save', dc, undefined, {
    tags: tagsOfSave(plan), ...(event.actor && { askers: [event.actor.tokenId] }), ...(!answers && { mayAsk: true as const }),
    ...(answer?.by.role === 'PLAYER' && { roller: { campaignId, ...answer.by } }), ...(typed && { typed }), ...(answer?.choice === 'face' && { face: answer.face }),
    ...(await saveReaders(campaignId, event, token)),
  });
}

/** A follow-up's damage dice, a secret roll of who acts: the table reads the damage in the event. Of what only the GMs may know of (`hidden`), a GM's: a player is sent their own secret rolls. */
async function rollDamageOf(io: Server, campaignId: string, event: CombatEvent, actor: Token, parts: DamageRollPart[], label = 'Damage', hidden = false): Promise<{ rollId: string; parts: HitPart[] } | null> {
  const roller = (event.byPlayer && !hidden ? await playerController(campaignId, actor.controlledBy ?? null) : null) ?? await gmRoller(campaignId);
  const rolled = roller && await rollForMember(io, roller, {
    expression: parts.map((p) => p.expression).join('+'), damageParts: parts, kind: 'damage', purpose: `${label} after a hit`, label,
    characterName: tokenDisplayName(actor), tokenId: actor.id, mapId: event.actor!.mapId, secret: true,
  });
  if (!rolled?.ok) return null;
  const { roll } = rolled;
  return { rollId: roll.id, parts: (damageByType({ result: roll.result, kind: 'damage', breakdown: roll.breakdown }) ?? [{ amount: roll.result, type: null }]).map((p) => ({ amount: Math.max(0, p.amount), type: p.type ?? null })) };
}

const addUp = (parts: readonly HitPart[]): HitPart[] => {
  const by = new Map<HitPart['type'], number>();
  for (const p of parts) by.set(p.type ?? null, (by.get(p.type ?? null) ?? 0) + p.amount);
  return [...by].map(([type, amount]) => ({ amount, type }));
};

const conditionsOf = (plan: Pick<PlannedFollowUp, 'effect'>) => (plan.effect?.modifiers ?? []).flatMap((m) => (m.kind === 'condition' ? [m.condition] : []));

/** A curse's name without the creature it comes from ("Werewolf lycanthropy"), for who is not told what attacked. */
const curseUnnamed = (name: string): string => (/ lycanthropy$/i.test(name) ? 'Lycanthropy' : name);

/** What a lasting change is called in the event: never how much. */
const lastingLabel = (change: FollowUpLasting): string =>
  (change.kind === 'curse' ? change.name : `${change.kind === 'hpMax' ? 'Hit point maximum' : ABILITY_LABELS[change.ability]} reduced`);

/** What a follow-up lowers or curses with, its dice rolled, or why it is the DM's to do. */
async function lastingFor(io: Server, campaignId: string, event: CombatEvent, actor: Token, sheet: unknown, planned: NonNullable<PlannedFollowUp['lasting']>, dealt: readonly HitPart[], rolls: boolean): Promise<FollowUpLasting | { byHand: string }> {
  if (!sheet) return { byHand: 'It has no character sheet: apply this by hand.' };
  if (planned.kind === 'curse') return planned;
  if (formOf(sheet)) return { byHand: 'It is in another form: apply this by hand.' };
  if (planned.kind === 'hpMax') {
    const { diesAtZero: _said, ...change } = planned;
    const known = [...(event.damage?.parts ?? []), ...dealt];
    return known.some((p) => !change.damage || p.type === change.damage) ? change : { byHand: `The ${change.damage ? `${change.damage} ` : ''}damage it took is not known: lower its maximum by hand.` };
  }
  const { dice, ...change } = planned;
  const rolled = rolls ? await rollDamageOf(io, campaignId, event, actor, [{ expression: dice, type: null }], `${ABILITY_LABELS[planned.ability]} loss`) : null;
  return rolled ? { ...change, reduceBy: rolled.parts.reduce((sum, p) => sum + p.amount, 0) } : { byHand: `Roll the ${ABILITY_LABELS[planned.ability]} it loses by hand.` };
}

/** What reaches a second creature, of a hit that killed the first: no save and no effect for that one, the other still has its own (reachSeconds). */
const fellTo = (plan: PlannedFollowUp): CombatFollowUp => ({
  name: plan.name, from: plan.from, result: 'takes', does: plan.does, notes: ['The hit killed the first: it goes on to the second alone', ...plan.notes].slice(0, 12), ...(plan.hidden && { hidden: true }), second: plan.second,
});

type Nothing = { result: CombatFollowUp['result']; note?: string };
/** What a follow-up would do to this creature before any save of it, or why it does nothing. */
async function onCreature(campaignId: string, event: CombatEvent, actor: Token, token: Token, plan: PlannedFollowUp) {
  const sheet = (await sheetOf(campaignId, token))?.data;
  const nothing = (result: Nothing['result'], note?: string) => ({ nothing: { result, note } as Nothing });
  const fit = await fits(campaignId, plan, event, actor, token, sheet);
  if (fit === false) return nothing('notFor');
  if (fit !== true) return nothing('byHand', `Its creature ${fit} is not known: the DM decides whether it is meant`);

  const conditions = conditionsOf(plan);
  const by = await sheetOf(campaignId, actor);
  const immune = new Set(immuneConditions([...conditions, ...(plan.failedBy5 ? [plan.failedBy5] : [])], { sheet, statBlock: token.statBlock, applied: await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id }), from: knownTypeOf(actor, !!by && (await sheetReadByAll(campaignId, by))) }).map((i) => i.condition));
  const left = conditions.filter((c) => !immune.has(c));
  // Immune to every condition: none of the effect goes on, as none of a spell's does (proposeSpellEffect).
  // Nor any of it where it all hangs on one the creature is immune to ("until this poison ends, the target is unconscious").
  const effect = (conditions.length > 0 && left.length === 0) || (plan.hangsOn && immune.has(plan.hangsOn)) ? null : plan.effect;
  if (plan.effect && !effect && plan.damage.length === 0) return nothing('immune');
  return { nothing: null, sheet, conditions, immune, left, effect };
}

/** One follow-up on one target: what came of it, what it proposes and the damage it adds. `answers`: what was asked of its player (rollSaveOf). */
async function run(io: Server, campaignId: string, event: CombatEvent, actor: Token, token: Token, plan: PlannedFollowUp, mode: Mode, rollsDamage: boolean, critical: boolean, answers: CombatAskedSave[] | null = null): Promise<{ said: CombatFollowUp; proposed: CombatConsequence[]; dealt: HitPart[] }> {
  const said: CombatFollowUp = {
    name: plan.name, from: plan.from, result: 'byHand', does: plan.does,
    ...(plan.notes.length > 0 && { notes: plan.notes }), ...(plan.save && { save: { ability: plan.save.ability, dc: plan.save.dc } }), ...(plan.hidden && { hidden: true }), ...(plan.second && { second: plan.second }),
  };
  const nothing = (result: CombatFollowUp['result'], note?: string) => ({ said: { ...said, result, ...(note && { notes: [note, ...plan.notes].slice(0, 12) }) }, proposed: [], dealt: [] });
  if (mode === 'manual') return nothing('byHand');
  const met = await onCreature(campaignId, event, actor, token, plan);
  if (met.nothing) return nothing(met.nothing.result, met.nothing.note);
  const { sheet, conditions, immune, left } = met;
  let { effect } = met;

  let passed = false;
  if (plan.save) {
    if (answers?.some((a) => a.tokenId === token.id && a.name === plan.name && a.answer?.choice === 'pass')) return nothing('notFor', 'The DM let it pass: no saving throw was made');
    const saved = await rollSaveOf(io, campaignId, event, token, plan, answers);
    if (!saved || saved.passed === null) return nothing('byHand', 'Its saving throw could not be rolled: roll it by hand.');
    passed = saved.passed;
    if (saved.rollId && saved.total !== null) said.save!.roll = { rollId: saved.rollId, total: saved.total, face: saved.face ?? null, ...(saved.secret && { secret: true as const }) };
  }
  // Failed by 5 or more.
  if (effect && plan.failedBy5 && !passed && !immune.has(plan.failedBy5) && (said.save?.roll?.total ?? Infinity) <= plan.save!.dc - 5) {
    left.push(plan.failedBy5);
    effect = { ...effect, modifiers: [...effect.modifiers, { kind: 'condition', condition: plan.failedBy5 }] };
  }
  let dealt: HitPart[] = [];
  let unrolled: string | null = null;
  if (plan.damage.length > 0 && (!passed || plan.save?.half)) {
    const rolled = rollsDamage ? await rollDamageOf(io, campaignId, event, actor, critical && !plan.save ? plan.damage.map((d) => ({ ...d, expression: critExpression(d.expression) })) : plan.damage, undefined, plan.hidden) : null;
    if (rolled) {
      dealt = damageForOutcome(rolled.parts, passed ? 'success' : 'fail', plan.save?.half ? 'half' : 'none')?.parts ?? [];
      said.damage = { rollId: rolled.rollId, parts: dealt };
    // A fixed number has nothing to roll.
    } else unrolled = `${plan.damage.some((d) => /d/i.test(d.expression)) ? 'Roll its damage' : `Deal its ${plan.damage.map((d) => `${d.expression}${d.type ? ` ${d.type}` : ''}`).join(' and ')} damage`} by hand${passed ? ', half on this success' : ''}`;
  }
  if (unrolled) said.notes = [unrolled, ...plan.notes].slice(0, 12);
  if (passed) return { said: { ...said, result: 'saved' }, proposed: [], dealt };
  if (plan.push) return { said: { ...said, result: 'takes', push: plan.push, ...(plan.pull && { pull: true }) }, proposed: [{ kind: 'moved', feet: plan.push, status: 'proposed' }], dealt };
  if (plan.lasting) {
    const given = await lastingFor(io, campaignId, event, actor, sheet, plan.lasting, dealt, rollsDamage);
    if ('byHand' in given) return { said: { ...said, notes: [given.byHand, ...plan.notes].slice(0, 12) }, proposed: [], dealt };
    const readByAll = await sheetReadByAll(campaignId, (await sheetOf(campaignId, token))!);
    return { said: { ...said, result: 'takes', lasting: given }, proposed: [{ kind: 'effect', name: lastingLabel(given), status: 'proposed', ...(!readByAll && { hidden: true as const }) }], dealt };
  }
  // Worked out once the damage has landed (giveGains).
  if (plan.gains && 'dealt' in plan.gains) return { said: { ...said, result: 'takes', gains: { amount: 0, ...plan.gains } }, proposed: [], dealt };
  if (plan.gains) {
    const { expression, temp } = plan.gains;
    const rolled = !/d/.test(expression) ? null : rollsDamage ? await rollDamageOf(io, campaignId, event, actor, [{ expression, type: null }], temp ? 'Temporary hit points' : 'Healing') : undefined;
    if (rolled === undefined || (rolled === null && /d/.test(expression))) return { said: { ...said, notes: ['Roll its hit points by hand', ...plan.notes].slice(0, 12) }, proposed: [], dealt };
    const amount = rolled ? rolled.parts.reduce((sum, p) => sum + p.amount, 0) : Number(expression);
    return amount > 0 ? { said: { ...said, result: 'takes', gains: { amount, ...(temp && { temp }) } }, proposed: [], dealt } : nothing('notFor');
  }
  const proposed: CombatConsequence[] = !effect ? []
    : conditions.length > 0 ? left.map((condition) => ({ kind: 'condition', condition, status: 'proposed' })) : [{ kind: 'effect', name: effect.name, status: 'proposed', ...(plan.mark && !(await playerController(campaignId, actor.controlledBy ?? null)) && { hidden: true as const }) }];
  if (effect) Object.assign(said, { effect, clock: plan.clock, ...(plan.mark && { mark: true }) });
  return { said: { ...said, result: effect || dealt.length > 0 || (plan.plain.length > 0 && event.damage) ? 'takes' : 'byHand' }, proposed, dealt };
}

/**
 * Offer the attacker the next follow-up of its hit that costs a use of another feature, or lets it pick one of several, and has not been offered yet, to its
 * controller and the DMs; the event then waits. False where there is none: the event goes on. That the hit killed the target
 * is no reason to leave the card out, as its player is not told yet: a yes then costs nothing.
 */
export async function offerFollowUps(io: Server, campaignId: string, event: CombatEvent, waits: () => Promise<void>): Promise<boolean> {
  const [target] = event.targets;
  if (event.against?.kind !== 'ac' || target.outcome !== 'hit' || !event.actor) return false;
  const mode = await campaignEffectsMode(campaignId);
  const tokens = await eventTokens(campaignId, event);
  const actor = tokens.find((t) => t.id === event.actor!.tokenId);
  if (mode === 'manual' || !actor || !tokens.some((t) => t.id === target.creature.tokenId)) return false;
  const next = await payable(campaignId, event, actor, event.offered?.map((o) => o.name));
  if (!next) return false;
  if (next.own) {
    // The attack is the feature itself: making it was the yes.
    const taken = await payFor(io, campaignId, event, actor, next, [...(event.offered ?? []), { name: next.name, spent: true }]);
    if (!taken.ok) event.offered = [...(event.offered ?? []), { name: next.name, spent: false }];
    return offerFollowUps(io, campaignId, event, waits);
  }
  if (!getCombatState(campaignId).active) return false;
  event.offered = [...(event.offered ?? []), { name: next.name, spent: false }];
  event.stage = 'awaitingReaction';
  await waits();
  const known = await sentToItsPlayers(campaignId, actor, target.creature.tokenId);
  const words = (who: string, name: string | undefined): OfferWords => ({
    triggerTokenId: name ? target.creature.tokenId : null, triggerName: name ?? UNKNOWN_CREATURE, text: `${who} hit ${name ?? UNKNOWN_CREATURE}: ${next.name}${next.price ? ` for ${next.price}` : ''}?`,
  });
  const { automation } = await campaignSettings(campaignId);
  return !!(await offerReaction(io, campaignId, actor, {
    kind: 'event', eventId: event.id, reactorTokenId: actor.id, mapId: event.actor.mapId, reactorName: event.actor.name,
    ...words('You', known ? target.creature.name : undefined), mode,
    options: next.options ? next.options.map((option) => ({ key: option, name: option })) : [{ key: next.name, name: `${next.name} (${next.price})` }], free: true,
  }, reactionTimeoutMs(automation), closeOffer, { turnId: getCombatState(campaignId).turnId, turnsBegun: event.actorTurnsBegun ?? 0, free: true },
  words(event.actor.realName ?? event.actor.name, target.creature.realName ?? target.creature.name)));
}

/** The first follow-up of this hit its attacker decides on, not among `asked`: one with a cost it can pay now (`price` in words), or one of several (`options`). */
async function payable(campaignId: string, event: CombatEvent, actor: Token, asked: readonly string[] = [], only?: string) {
  const sheet = await sheetOf(campaignId, actor);
  if (!sheet) return null;
  const plans = await plansOf(campaignId, actor, { hit: true, melee: event.melee, opportunity: event.opportunity, bonus: event.bonusAttack, entry: event.weapon?.name, spell: !!event.spell, facts: factsOf(event) });
  const features = collectSheetFeatures(sheet.data);
  const found = plans.find(({ name, cost, option }) => (cost || option) && !asked.includes(name) && (only === undefined || name === only)
    && (!cost || (namedLeft(features, costPayerNames(cost), sheet.data) ?? 0) >= costAmount(cost, sheet.data)));
  // The feature gives this very attack as a bonus action (effects/attacks.ts FeatureAttack `bonusAction`).
  const own = !!found?.cost && collectModifiers({ sheet: sheet.data }).some(({ source, modifier: m }) => m.kind === 'attack' && m.attack.bonusAction && source.name === found.name && m.attack.name.trim().toLowerCase() === event.weapon?.name.trim().toLowerCase());
  const options = plans.flatMap((p) => (p.name === found?.name && p.option ? [p.option] : []));
  return found ? { name: found.name, characterId: sheet.id, ...(found.gains && { gains: true as const }), ...(found.second && { second: true as const }), ...(own && { own }), ...(found.cost && { cost: found.cost, price: costText(found.cost, sheet.data, found.name) }), ...(options.length > 0 && { options }) } : null;
}

/** Take the price of a follow-up, once, together with the event that says so (`offered`), as it is stored. */
async function payFor(io: Server, campaignId: string, event: CombatEvent, actor: Token, pay: NonNullable<Awaited<ReturnType<typeof payable>>>, offered: NonNullable<CombatEvent['offered']>): Promise<{ ok: true } | { ok: false; error: string }> {
  const taken = await prisma.$transaction(async (tx) => {
    const spent = pay.cost ? await takeNamedCost(tx, pay.characterId, pay.cost) : { ok: true as const, character: null };
    // An attack that is the feature itself pays before its event is stored; one that waited for the answer has a row, or was deleted meanwhile.
    if (spent.ok && pay.own) await storeEvent(campaignId, { ...event, offered }, tx);
    else if (spent.ok) await tx.combatEvent.update({ where: { id: event.id }, data: { data: toJson({ ...event, offered }) } });
    return spent;
  });
  if (!taken.ok) return taken;
  event.offered = offered;
  if (taken.character) await emitCharacterUpdated(campaignId, taken.character, { characterId: pay.characterId, tokensChanged: false });
  afterUse(io, campaignId, { token: actor, mapId: event.actor!.mapId }, [pay.name], { secret: event.secret });
  if (pay.cost && !event.bonusAttack) await noteSpent(io, campaignId, actor, costPayerNames(pay.cost));
  return { ok: true };
}

/** The attacker's answer: a yes pays, once, together with the event that says so; then the event goes on. A refusal (the last use went meanwhile) leaves the card open to skip. */
const closeOffer: EventCardClose = (io, card: ReactionOffer, choice, by, answer) => goOnAfterOffer(io, card, async (campaignId, event) => {
  // One is offered at a time: the last is this card's.
  const { name } = event.offered![event.offered!.length - 1];
  const picked = answer.option ?? (card.options!.length === 1 ? card.options![0].key : undefined);
  if (choice === 'use' && !card.options!.some((o) => o.key === picked)) return { ok: false, error: 'Pick one of the reactions offered' };
  const actor = choice === 'use' ? (await eventTokens(campaignId, event)).find((t) => t.id === card.reactorTokenId) : undefined;
  const pay = actor && await payable(campaignId, event, actor, [], name);
  // On a target the hit killed nothing is left to do but what the attacker gets and what reaches a second creature.
  if (choice === 'use' && (pay?.gains || pay?.second || !event.targets[0].consequences?.some(killed))) {
    if (!pay) return { ok: false, error: `${name} cannot be used now` };
    const offered = event.offered!.map((o) => (o.name === name ? { ...o, spent: true, ...(pay.options && { option: picked! }) } : o));
    const taken = await payFor(io, campaignId, event, actor!, pay, offered);
    if (!taken.ok) return taken;
  }
  await endOffer(io, card.id, choice, by);
  return { ok: true };
}, () => offerOpen(card.id));

const CONSEQUENCES_MAX = 32;
const killed = (c: CombatConsequence): boolean => c.kind === 'killed';

/** What follows this event for its targets that were hit or failed, before any of it is used up; `unasked` names what its attacker could decide on and was not asked about. */
async function plannedOf(campaignId: string, event: CombatEvent, actor: Token, mode: Mode) {
  const hit = event.against!.kind === 'ac';
  // What it could decide on and was not asked about: no card is offered outside a fight.
  const unasked = hit && mode !== 'manual' && !getCombatState(campaignId).active ? await payable(campaignId, event, actor, event.offered?.map((o) => o.name)) : null;
  const all = [...(hit ? flaskPlans(event) : []), ...(await plansOf(campaignId, actor, {
    hit, melee: event.melee, opportunity: event.opportunity, bonus: event.bonusAttack, entry: hit ? event.weapon?.name : event.action?.name, spell: !!event.spell, facts: factsOf(event),
    ...(event.against!.kind === 'dc' && { save: { ability: event.against!.ability, dc: event.against!.dc } }),
  // Its plain damage is in the attack's roll already: nothing more to say.
  })).map((p) => (unasked && p.name === unasked.name ? { ...p, notes: [`Not offered: no fight is running. Ask the attacker${unasked.price ? `, and spend ${unasked.price} by hand` : ' which one'}.`, ...p.notes] } : p)).filter((p) => p.effect || p.push || p.lasting || p.gains || p.damage.length > 0 || p.notes.length > 0 || p.from === 'feature')
    // What costs something follows only once that is spent, one of several only once picked; by hand, it is said.
    .filter((p) => (!p.cost && !p.option) || mode === 'manual' || p.name === unasked?.name || event.offered?.some((o) => o.spent && o.name === p.name && o.option === p.option))];
  return { all, unasked };
}

/**
 * The saves the follow-ups of this hit ask of a creature whose player throws the dice by hand, to be asked before any of them
 * follows; none where a condition decides the save, nor of what only the DMs may know of.
 */
export async function savesToAsk(campaignId: string, event: CombatEvent, mode: Mode): Promise<CombatAskedSave[]> {
  const [target] = event.targets;
  if (event.against?.kind !== 'ac' || mode === 'manual' || event.secret || event.siege || !event.actor || target?.outcome !== 'hit' || target.consequences?.some(killed)) return [];
  const tokens = await eventTokens(campaignId, event);
  const [actor, token] = [event.actor.tokenId, target.creature.tokenId].map((id) => tokens.find((t) => t.id === id));
  const row = { targetCharacterId: token?.characterId ?? null, targetTokenId: token?.id ?? null };
  if (!actor || !token || !(await throwsRealDice(campaignId, row)) || (await isDead(campaignId, token))) return [];
  const { all, unasked } = await plannedOf(campaignId, event, actor, mode);
  const asked: CombatAskedSave[] = [];
  for (const plan of all.filter((p) => p.save && !p.hidden && p.name !== unasked?.name)) {
    if ((await onCreature(campaignId, event, actor, token, plan)).nothing) continue;
    const { ability, dc } = plan.save!;
    const tags = tagsOfSave(plan);
    const roller = await saveRoller(campaignId, row, ability, [], false, tags);
    if (!roller || roller.secret || roller.mode.autoFail || roller.mode.autoSuccess) continue;
    asked.push({ tokenId: token.id, name: plan.name, ability, dc, ...(Object.keys(tags).length > 0 && { tags: Object.keys(tags) }) });
  }
  return asked.slice(0, FOLLOW_UPS_MAX);
}

/**
 * Work out what follows for each target that was hit or failed, as the head of this file says, and write it into the event:
 * called once per event, before it is stored as resolved. Nothing is changed where an attack has no follow-up.
 */
export async function proposeFollowUps(io: Server, campaignId: string, event: CombatEvent, mode: Mode): Promise<void> {
  if (!event.actor || !event.against || event.siege) return;
  const hit = event.against.kind === 'ac';
  const caught = event.targets.filter((t) => t.outcome === (hit ? 'hit' : 'fail'));
  // Of a target the hit killed, only what the attacker gets and what reaches a second creature goes on.
  const alive = (t: CombatTarget) => !t.consequences?.some(killed);
  const stays = (p: PlannedFollowUp) => (!!p.gains && !p.save) || !!p.second;
  noteHit(campaignId, event);
  // A coated piece of ammunition that missed is shot all the same. A secret attack's coat stands: its end would show the table one was made.
  if (hit && caught.length === 0 && mode !== 'manual' && !event.secret && !event.spell) await takeCoats(io, campaignId, { id: event.actor.tokenId, characterId: event.actor.characterId }, event.weapon?.name, false);
  if (caught.length === 0 || (!hit && !event.action)) return;
  const tokens = await eventTokens(campaignId, event);
  const actor = tokens.find((t) => t.id === event.actor!.tokenId);
  if (!actor) return;
  const { all, unasked } = await plannedOf(campaignId, event, actor, mode);
  // What a coat does goes with the use it takes: where another hit took the last one, it does nothing. The hit that delivers it takes it, also one that kills.
  const coated = all.some((p) => p.coat);
  const planned = all.filter((p) => stays(p) || caught.some(alive));
  let coats = coated && mode !== 'manual' && !event.secret ? await takeCoats(io, campaignId, actor, event.weapon?.name, true) : Infinity;
  const byHand = coated && coats === Infinity ? ['It is not counted here: end it on the weapon by hand.'] : [];
  const plans = planned.filter((p) => !p.coat || coats-- > 0).map((p) => (p.coat ? { ...p, notes: [...p.notes, ...byHand] } : p));
  if (!hit && plans.length === 0) return;
  for (const p of mode === 'manual' ? [] : plans) {
    const once = onceIn(campaignId, p);
    if (once) usedInTurn.set(turnKey(campaignId, actor, p), once);
  }
  const answers = [...(event.askedSaves ?? [])];
  const rollsDamage = hit && attackDamageMode((await campaignSettings(campaignId)).automation) !== 'manual';
  for (const target of caught) {
    const token = tokens.find((t) => t.id === target.creature.tokenId);
    if (!token || (await isDead(campaignId, token))) continue;
    const next = hit && alive(target) ? await claimNextHits(campaignId, tokens, actor, token, mode !== 'manual') : [];
    // Counted in the damage where effects act (combatEvents.ts damageTarget).
    if (hit && mode === 'manual') next.push(...(await doubledByMark(campaignId, token)).map(doubledSaid));
    if (next.length > 0 && mode !== 'manual') await resendEffects(campaignId, io);
    const ours = [...next, ...(alive(target) ? plans : plans.filter(stays))].slice(0, FOLLOW_UPS_MAX);
    if (ours.length === 0) continue;
    const done = [];
    for (const plan of ours) done.push(plan.second && !alive(target) && mode !== 'manual' && plan.name !== unasked?.name ? { said: fellTo(plan), proposed: [], dealt: [] } : await run(io, campaignId, event, actor, token, plan, plan.name === unasked?.name ? 'manual' : mode, rollsDamage, target.critical === true, answers));
    target.followUps = done.map((d) => d.said);
    // One that was not for this creature (its size, its type) has not been used this turn.
    if (caught.length === 1) done.forEach((d, i) => { if ((ours[i].oncePerTurn || ours[i].firstRound) && d.said.result === 'notFor') usedInTurn.delete(turnKey(campaignId, actor, ours[i])); });
    await addDamage(campaignId, event, target, token, done.flatMap((d) => d.dealt));
    if (!alive(target)) {
      // The damage behind the save killed it: nothing else goes on it.
      target.consequences = target.consequences!.filter((c) => c.kind !== 'condition' && c.kind !== 'effect');
      continue;
    }
    const added = done.flatMap((d, followUp) => d.proposed.map((c) => ({ ...c, followUp })));
    if (added.length > 0) target.consequences = [...(target.consequences ?? []), ...added].slice(0, CONSEQUENCES_MAX);
  }
}

/** Put a follow-up's damage with the attack's, so the creature takes one hit: one change of its hit points and one concentration save. */
async function addDamage(campaignId: string, event: CombatEvent, target: CombatTarget, token: Token, dealt: readonly HitPart[]): Promise<void> {
  if (dealt.length === 0) return;
  const own = event.damage?.parts ?? [];
  // A reaction that lowered the attack's damage did not lower this (SRD 5.1, Uncanny Dodge: "the attack's damage").
  const met = (await damageLeft(campaignId, event, target, token))?.parts ?? [];
  const parts = addUp([...own, ...dealt]).slice(0, MAX_PARTS);
  event.damage = { rollId: null, traits: {}, ...event.damage, parts, total: parts.reduce((sum, p) => sum + p.amount, 0) };
  await redamage(campaignId, event, target, token, addUp([...met, ...dealt]));
}

/** Whether a target still has a follow-up waiting to be put on it. */
const waits = (target: CombatTarget, at: number) => target.consequences?.some((c) => c.followUp === at && c.status === 'proposed') === true;

/**
 * Push a target straight away from the attacker, once: written into the event first, so that an event applied again moves nobody
 * twice, then moved as a shove moves (services/forcedMove.ts). Where it cannot be moved (a hex map) the DMs are told. True where it failed.
 */
async function pushTarget(io: Server, campaignId: string, event: CombatEvent, gm: { userId: string }, i: number, at: number): Promise<boolean> {
  const { creature, followUps } = event.targets[i];
  const { name, push, pull } = followUps![at];
  const write = (feet: number) => prisma.$transaction((tx) => landed(tx, event.id, (stored) => {
    const target = stored.targets[i];
    target.consequences = target.consequences!.flatMap((c) => (c.followUp !== at ? [c] : feet > 0 ? [{ kind: 'moved' as const, feet, status: 'applied' as const, followUp: at }] : []));
  }));
  if (await step(campaignId, event, 'push', () => write(push!))) return true;
  await step(campaignId, event, 'push', async () => {
    const moved = await forceMove(io, { campaignId, userId: gm.userId, role: 'GM' }, {
      mapId: creature.mapId, tokenId: creature.tokenId, fromTokenId: event.actor!.tokenId, feet: push!, direction: pull ? 'toward' : 'away', source: name,
    }, { from: event.secret });
    const feet = moved.ok ? moved.result.movedFt : 0;
    if (feet !== push) await write(feet);
    if (!moved.ok) await emitToTokenPeople(io, campaignId, [], 'effect.hook', { effect: name, text: `${name}: ${creature.realName ?? creature.name} is ${pull ? `pulled ${push} feet closer` : `pushed ${push} feet away`}. Move the token: ${moved.error}`, tokenId: creature.tokenId });
  });
  return false;
}

/** The damage taken, of one type where it is given, without what a ward took (its share comes off the parts in their order). Temporary hit points took theirs of the creature's own damage. */
function takenOf({ amount, warded = 0, parts = [] }: CombatDamageTaken, type?: HitPart['type']): number {
  if (!type) return amount - warded;
  let ward = warded;
  let sum = 0;
  for (const p of parts) {
    const took = Math.min(ward, p.amount);
    ward -= took;
    if (p.type === type) sum += p.amount - took;
  }
  return sum;
}

/**
 * Keep a follow-up's lasting change on the character's sheet, once. Damage that took nothing (an immunity) lowers nothing.
 * Its source is the entry's name where every player is sent the attacker with its name, as the event tells them its
 * weapon; else an unknown creature, as the sheet is read by more than the one it is on, and a curse goes by `curseUnnamed`
 * there and in the event (the DM's `followUps` keep its name). True where it failed.
 */
async function putLasting(io: Server, campaignId: string, event: CombatEvent, token: Token, i: number, at: number): Promise<boolean> {
  const { damage, followUps } = event.targets[i];
  const { name, lasting } = followUps![at];
  const settle = (tx: Prisma.TransactionClient, effectId: string | null, curse?: string) => landed(tx, event.id, (stored) => {
    const target = stored.targets[i];
    if (!waits(target, at)) throw new Error('that follow-up is on already');
    target.consequences = target.consequences!.flatMap((c) => (c.followUp !== at ? [c] : effectId ? [{ ...c, ...(curse && { name: curse }), status: 'applied' as const, effectId }] : []));
  });
  const threw = await step(campaignId, event, 'follow-up', async () => {
    const { ends, ...what } = lasting!;
    let change: LastingChange;
    if (what.kind === 'hpMax') {
      const reduceBy = !damage ? 0 : takenOf(damage, what.damage);
      if (reduceBy <= 0) return prisma.$transaction((tx) => settle(tx, null));
      change = { kind: 'hpMax', reduceBy: Math.min(999, reduceBy) };
    } else change = what.kind === 'score' ? { kind: 'score', ability: what.ability, reduceBy: what.reduceBy } : what;
    const sight = event.secret ? null : await playersSeeing(campaignId, event.actor!.tokenId);
    const named = sight?.every && sight.unnamed.length === 0;
    if (change.kind === 'curse' && !named) change = { ...change, name: curseUnnamed(change.name) };
    const curse = change.kind === 'curse' ? change.name : undefined;
    const given = await giveLasting(io, campaignId, token.characterId!, change, { source: named ? name : UNKNOWN_CREATURE, ends }, (tx, id) => settle(tx, id, curse));
    if ('error' in given) {
      logger.warn('combat event follow-up not put on', { campaignId, eventId: event.id, error: given.error });
      const { creature } = event.targets[i];
      await tellGms(campaignId, name, `${name}: ${lastingLabel(lasting!)}, not put on the sheet of ${creature.realName ?? creature.name}. ${given.error}`, token.id);
      return;
    }
    if (what.kind !== 'score' || !what.diesAtZero) return;
    const ability = ABILITY_LABELS[what.ability];
    const stats = (given.character.data as { stats?: Record<string, { score?: unknown } | undefined> } | null)?.stats;
    const stored = stats?.[ability.toLowerCase()]?.score;
    if (typeof stored === 'number' && sheetAbilityScore(given.character.data, ability.toLowerCase(), stored) <= 0) {
      await tellGms(campaignId, name, `The ${ability} of ${given.character.name} is 0: ${given.character.name} dies. That is yours to carry out.`, token.id);
    }
  });
  return threw && waits(event.targets[i], at);
}

/**
 * Give the attacker the hit points its follow-ups bring, each once: written into the event first, so that an event applied again
 * gives nothing twice. Said to the DMs and the attacker's owner, one of the table's effects (not of the sheet) by its name to the
 * DMs alone. The DM's to apply: temporary ones of a creature without a sheet, all of a secret attack, which the attacker's hit
 * points would tell of, those of an attacker that is down by now, and what could not be written. True where the event could not be.
 */
async function giveGains(io: Server, campaignId: string, event: CombatEvent, actor: Token, failed: ReadonlySet<string>, objects: ReadonlySet<string>): Promise<boolean> {
  let missed = false;
  for (let i = 0; i < event.targets.length; i++) {
    if (failed.has(event.targets[i].creature.tokenId)) continue;
    for (let at = 0; at < (event.targets[i].followUps?.length ?? 0); at++) {
      const { name, gains, gained } = event.targets[i].followUps![at];
      if (!gains || gained) continue;
      const taken = event.targets[i].damage;
      // Of a creature alone: an object has no life to take.
      const dealt = !gains.dealt ? null : taken?.applied && !objects.has(event.targets[i].creature.tokenId) ? Math.floor(takenOf(taken, gains.type) / (gains.dealt === 'half' ? 2 : 1)) : 0;
      if (await step(campaignId, event, 'hit points', () => prisma.$transaction((tx) => landed(tx, event.id, (stored) => {
        const mine = stored.targets[i].followUps![at];
        if (mine.gained) throw new Error('those hit points are given already');
        mine.gained = true;
        if (dealt !== null) mine.gains!.amount = dealt;
      })))) {
        missed ||= !event.targets[i].followUps![at].gained;
        continue;
      }
      await bestEffort('combat.gains', async () => {
        const { temp } = gains;
        const amount = dealt ?? gains.amount;
        if (amount <= 0) return;
        const words = gainsText(amount, temp);
        let character: Awaited<ReturnType<typeof sheetOf>> = null;
        /** What was given, in words; null where that is the DM's to do. */
        let given: string | null = null;
        try {
          character = await sheetOf(campaignId, actor);
          const now = await hitPointsOf(campaignId, actor);
          const down = !!now && !now.form && now.hp.max > 0 && now.hp.current <= 0;
          // What only the DM knows of lessened the damage: the number would tell of it.
          const telling = dealt !== null && taken?.secret === true;
          if (!event.secret && !telling && !down && !(await isDead(campaignId, actor))) {
            if (!character) given = !temp && !actor.characterId && (await healToken(io, campaignId, actor.id, amount)) ? words : null;
            else if (temp) {
              const got = await grantCharacterTemporaryHp(io, campaignId, character.id, amount);
              given = got && (got.kept ? `would give ${amount} temporary hit points, ${got.temp} kept` : words);
            } else {
              const healed = await changeCharacterHitPoints(io, campaignId, character.id, amount);
              given = healed ? (healed.dead ? DEAD_HEALS_NOTHING : words) : null;
            }
          }
        } catch (err) {
          logger.warn('combat event hit points not given', { err, campaignId, eventId: event.id });
        }
        const text = given ?? `${words} (apply it by hand)`;
        if (!character) return tellGms(campaignId, name, `${name}: ${tokenDisplayName(actor)} ${text}`, actor.id);
        await say(io, campaignId, character, name, text, given === null || !collectTriggers({ sheet: character.data }, 'hit').some((t) => t.source.name === name));
      });
    }
  }
  return missed;
}

/**
 * Put every proposed follow-up on its target, each once, as the DM and never pending: written into the event with the row it
 * made (`landed`). The same effect from the same creature again takes the older one's place. True where one failed, for the
 * event to be applied again; a refusal, a dead target or an attacker that is gone leaves it `proposed` on an applied event.
 */
export async function putFollowUpsOn(io: Server, campaignId: string, event: CombatEvent, failed: ReadonlySet<string>): Promise<boolean> {
  if (!event.targets.some((t) => t.followUps?.some((f, at) => waits(t, at) || (f.gains && !f.gained)))) return false;
  const gm = await gmRoller(campaignId);
  const tokens = await eventTokens(campaignId, event);
  const actor = tokens.find((t) => t.id === event.actor?.tokenId);
  if (!gm || !event.actor || !actor) return false;
  let missed = await giveGains(io, campaignId, event, actor, failed, new Set(tokens.filter((t) => t.type === 'object').map((t) => t.id)));
  for (let i = 0; i < event.targets.length; i++) {
    const { creature, followUps = [] } = event.targets[i];
    const token = tokens.find((t) => t.id === creature.tokenId);
    if (!token || failed.has(creature.tokenId) || (await isDead(campaignId, token))) continue;
    for (let at = 0; at < followUps.length; at++) {
      if (!waits(event.targets[i], at)) continue;
      if (followUps[at].push) {
        missed = (await pushTarget(io, campaignId, event, gm, i, at)) || missed;
        continue;
      }
      if (followUps[at].lasting) {
        missed = (await putLasting(io, campaignId, event, token, i, at)) || missed;
        continue;
      }
      const effect = readEffects([followUps[at].effect])?.[0];
      if (!effect) continue;
      const ended: EndedRow[] = [];
      const threw = await step(campaignId, event, 'follow-up', async () => {
        const done = await applyEffect(io, gm, {
          targets: [{ tokenId: creature.tokenId }], sourceTokenId: event.actor!.tokenId,
          // A mark remembers how its creature was named (services/featureSave.ts isMarked).
          effect: followUps[at].mark ? { ...effect, source: { ...effect.source, id: NAMED + creature.tokenId } } : effect,
          clockTokenId: followUps[at].clock === 'target' ? creature.tokenId : event.actor!.tokenId,
          // A mark is felt by nobody: one a creature of the DM's sets is the DM's to know.
          ...((event.secret || (followUps[at].mark && event.targets[i].consequences?.some((c) => c.followUp === at && c.hidden))) && { hidden: true }),
        }, (tx, applied) => landed(tx, event.id, async (stored) => {
          const target = stored.targets[i];
          if (!waits(target, at)) throw new Error('that follow-up is on already');
          const row = await tx.activeEffect.findUniqueOrThrow({ where: { id: applied[0] } });
          await endRows(tx, {
            campaignId, pending: false, id: { not: row.id }, ...(!followUps[at].mark && { targetCharacterId: row.targetCharacterId, targetTokenId: row.targetTokenId }),
            sourceCharacterId: row.sourceCharacterId, sourceTokenId: row.sourceTokenId,
            AND: [{ effect: { path: ['name'], equals: effect.name } }, { effect: { path: ['source', 'kind'], equals: effect.source.kind } }, { effect: { path: ['source', 'name'], equals: effect.source.name } },],
          }, ended);
          target.consequences = target.consequences!.map((c) => (c.followUp === at ? { ...c, status: 'applied' as const, effectId: row.id, ...(row.hidden && !event.secret && { hidden: true as const }) } : c));
        }));
        if (!done.ok) logger.warn('combat event follow-up not put on', { campaignId, eventId: event.id, error: done.error });
      });
      // The conditions the older row held are the new one's now (effectConditions.ts).
      if (!threw && ended.length > 0) await clearEffectConditions(ended, { endHooks: false, concentration: false });
      missed ||= threw && waits(event.targets[i], at);
    }
  }
  return missed;
}

/** What a hit that has landed does to one other creature near its target, once (model.ts Trigger `second`; services/moments.ts asks for it or does it). Not waited for by the hit: the first creature has its part already. */
export async function reachSeconds(io: Server, campaignId: string, event: CombatEvent): Promise<void> {
  const [target] = event.targets;
  const reaches = (f: CombatFollowUp) => !!f.second && !f.spread && (f.result === 'takes' || f.result === 'saved' || f.result === 'immune');
  if (event.against?.kind !== 'ac' || !event.actor || !target?.followUps?.some(reaches)) return;
  await bestEffort('combat.second', async () => {
    const actor = (await eventTokens(campaignId, event)).find((t) => t.id === event.actor!.tokenId);
    const plans = actor ? await plansOf(campaignId, actor, { hit: true, melee: event.melee, opportunity: event.opportunity, bonus: event.bonusAttack, entry: event.weapon?.name, spell: !!event.spell, facts: factsOf(event), used: true }) : [];
    for (let at = 0; at < target.followUps!.length; at++) {
      const said = event.targets[0].followUps![at];
      if (!reaches(said)) continue;
      // Written first, so that an event applied again reaches nobody twice.
      const failed = await step(campaignId, event, 'second', () => prisma.$transaction((tx) => landed(tx, event.id, (stored) => {
        const mine = stored.targets[0].followUps![at];
        if (mine.spread) throw new Error('that has reached another creature already');
        mine.spread = true;
      })));
      const plan = plans.find((p) => p.name === said.name && p.second === said.second && (!p.option || event.offered?.some((o) => o.name === p.name && o.option === p.option)));
      if (!failed && plan && actor) await reachAnother(io, campaignId, { token: actor, mapId: event.actor!.mapId }, plan, target.creature.tokenId, { secret: event.secret || said.hidden === true });
    }
  });
}

/**
 * A weapon attack whose d20 came up 1: what the weapon in hand, or a feature, does to its own holder (model.ts Trigger
 * `natural1`), told to the DMs and the holder's owner as a turn hook is. With `automation.effects` on `auto` it happens: the
 * damage meets the holder's defenses, the effect goes on it. Else it is said, to be applied by hand. A secret attack's is said
 * to the DMs alone and changes nothing: the holder's sheet would tell its player that somebody attacked with it.
 * A creature without a sheet has no items or features to read. Never throws: the attack is rolled already.
 */
export async function onNaturalOne(io: Server, campaignId: string, event: CombatEvent, actor: Token | null): Promise<void> {
  if (!actor?.characterId || event.roll?.face !== 1 || event.spell) return;
  const creature = { targetCharacterId: actor.characterId, targetTokenId: actor.id, hidden: event.secret };
  await bestEffort('combat.naturalOne', () => goOnWhileAsked(campaignId, creature, 'combat.naturalOne', async () => {
    const character = await prisma.character.findFirst({ where: { id: actor.characterId!, campaignId } });
    const sheet = (await sheetOf(campaignId, actor))?.data;
    if (!character || !sheet) return;
    const plans = triggerFollowUps(collectTriggers({ sheet, mind: formOf(sheet)?.mind }, 'natural1'), sheet, event.weapon?.name, event.melee, event.opportunity, event.bonusAttack, { critical: false });
    const mode = event.secret ? 'manual' : await campaignEffectsMode(campaignId);
    for (const plan of plans) {
      const tell = (text: string) => say(io, campaignId, character, plan.name, `Natural 1: ${text}`, event.secret);
      // Nothing here asks the holder: a cost, a reaction or one of several things is for the table, and so are a push, as nobody stands there to be pushed away from, and hit points.
      const forTable = !!plan.cost || !!plan.option || !!plan.push || !!plan.gains;
      const all = { ...plan, damage: [...plan.plain, ...plan.damage], plain: [] };
      const { said, dealt } = await run(io, campaignId, event, actor, actor, all, forTable ? 'manual' : mode, true, false);
      const saved = said.result === 'saved';
      const words = [plan.option && `one of several, ${plan.option}`, saved ? 'its saving throw is made' : plan.does.replace(/ with the hit$/, ''), ...(saved ? [] : plan.notes)].filter(Boolean).join('. ');
      const rolled = dealt.filter((p) => p.amount > 0);
      const amounts = rolled.length > 0 ? ` (${rolled.map((p) => `${p.amount}${p.type ? ` ${p.type}` : ''}`).join(' and ')})` : '';
      const byHand = said.result === 'byHand';
      const open = byHand ? !!plan.effect || !!plan.push || !!plan.gains || all.damage.length > 0 : rolled.length > 0 || !!said.effect;
      if (byHand || mode !== 'auto' || !open) {
        await tell(`${words}${amounts}${open ? ' (apply it by hand)' : ''}`);
        continue;
      }
      // No attack deals it: a resistance to nonmagical attacks does not hold.
      for (const { amount, type } of rolled) await changeCharacterHitPoints(io, campaignId, character.id, -amount, type ? { type, magical: false, attack: false } : undefined);
      const effect = readEffects([said.effect])?.[0];
      const gm = effect && await gmRoller(campaignId);
      const put = !effect || (!!gm && (await applyEffect(io, gm, { targets: [{ tokenId: actor.id }], effect, sourceTokenId: actor.id, clockTokenId: actor.id })).ok);
      await tell(`${words}${amounts}${put ? '' : ' (apply the effect by hand)'}`);
    }
  }));
}
