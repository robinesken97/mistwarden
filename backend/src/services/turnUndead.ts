// Added for Mistwarden on 2026-12-25.
/**
 * Turn Undead and Destroy Undead (SRD 5.1, Cleric), Turn the Unholy (SRD 5.1, Oath of Devotion), and the weaknesses of undead the
 * DM sets off.
 *
 * - Turn the Unholy (`undead.turn` with `feature`) is the same turning with other numbers (TURNINGS): fiends as well as undead, a
 *   paladin of 3rd level or higher of that oath, the paladin's own DC, and nothing destroyed. "The cleric" below is then the paladin.
 *   Its use of Channel Divinity the server takes itself, under the sheet's lock, before it answers.
 * - A feature of the sheet whose mapping turns (`undead.turn` with its name; utils/rules/effects/turning.ts) is the same turning with
 *   the mapping's types, class and cost, which the server takes; nothing destroyed. It may turn only one chosen creature (`target`),
 *   ask only those who hear, and leave the turned their reactions.
 * - `undead.turn` (the DM, or the player who controls a cleric's token): every undead within 30 feet of the cleric that can
 *   see or hear it makes a Wisdom save against the sheet's spell save DC as a cleric. The answer comes before anything is worked out and
 *   is the same whatever stands there. The campaign's `effects` automation, which decides the server's other saves
 *   (services/effectClock.ts), decides here: `auto` rolls them all and does what follows, `suggest` holds one card for the
 *   DMs (`undead.turn.card`, answered by `undead.turn.resolve`), `manual` only names the creatures to them.
 * - Who is asked: a creature with a stat block of the type undead, on the cleric's layer, above 0 hit points. Left out are
 *   only those that surely neither see nor hear: unconscious, petrified, or blinded and deafened at once. Walls do not count,
 *   as a voice carries: the DM leaves creatures out on the card.
 * - A failed save: destroyed where the challenge rating is within the cleric's limit (DESTROYS), at 0 hit points by the usual
 *   path (handlers/damage.ts damageToken), its token staying; else turned, an effect of 1 minute that any damage ends
 *   (endTurnedOnDamage) and that takes its reactions. How it must move and act the server does not enforce: the DM reads it as each of its turns starts.
 * - Who is told: the DMs all of it (`undead.turned`). A player or spectator is told only which creatures they are sent whole
 *   were turned or destroyed, and only where they are sent the cleric too. Of one that stood its ground they are told
 *   nothing: that would say it is undead. The saves are secret rolls (effectClock.ts rollRowSave). The map, the order and the
 *   effects go to a member only where their own copy changed (viewsBefore), or an arrival would tell of a hidden creature.
 * - Turn Undead: the sheet spends the use of Channel Divinity on an ok answer, as it spends what a combat event is asked with; a player
 *   with none left is refused here.
 *
 * - `undead.weakness` (the DM alone): sunlight, running water or a stake befalls one creature; utils/rules/creatureTraits.ts
 *   weaknessOf says what it does. One call is one turn's worth: the damage once, sunlight's disadvantage until the
 *   creature's next turn starts. Its effects are hidden from the players.
 *
 * The open cards are held in memory, as reaction cards are (services/reactions.ts): a restart drops them.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { currentHpInPlay } from '../utils/characterHp';
import { collectSheetFeatures, readFeatureUses } from '../utils/featureEntries';
import { spendRefusal, takeNamedCost } from '../utils/featureSpend';
import { fifthEditionSpellSaveDC, parseChallengeRating, sheetClassLevel, type FeatureCost } from '../utils/rules/fifthEdition';
import { baseFeatureName } from '../utils/rules/effects/srdFeatures';
import { withSpellAbility } from '../utils/rules/spellAbility';
import { turningTrait, weaknessOf, type Weakness } from '../utils/rules/creatureTraits';
import { readEffects, type DamageType } from '../utils/rules/effects/model';
import { featureTurningOf } from '../utils/rules/effects/turning';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { EFFECT_TARGETS_MAX, type EffectApply } from '../validators/effects';
import type { UndeadTurn, UndeadTurnResolve, UndeadWeakness } from '../validators/turnUndead';
import { damageToken } from '../websocket/handlers/damage';
import { getState as getCombatState } from '../websocket/initiativeState';
import type { AuthenticatedFields } from '../websocket/auth';
import { broadcastMapData, type Token } from '../websocket/shared';
import { ChangedOnly } from '../websocket/changedOnly';
import { bestEffort, campaignSockets, emitCharacterUpdated, stillInCampaign } from '../websocket/utils';
import { creatureTypeOf } from './areaTriggers';
import { rowsInPlay, mappingsOnSheet } from './featureMappings';
import { rollRowSave, saveTags } from './effectClock';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { replacedFeatures, sheetCreatureType } from '../utils/rules/effects/evaluate';
import { APPLY_REPEAT_MS, applyEffect, campaignEffectsMode, seenBy, endRows, inForce, sendEffectsState, type EffectMember, type EffectsRecipient } from './effects';
import { sendInitiativeState, type Recipient } from './initiative';
import { canControlToken, canReadMap } from './permissions';
import { canReact } from './reactions';
import { formOf } from './transform';
import { afterUse } from './moments';
import { campaignSettings, mapTokens, surpriseRefusal, tokenSheet, type AutomationMode, type EconomyActor, type Outcome } from './turnEconomy';

const refuse = (error: string) => ({ ok: false as const, error });

export const TURN_UNDEAD = 'Turn Undead';
export const TURN_THE_UNHOLY = 'Turn the Unholy';
const TURN_FEET = 30;
/** One feature that turns: whom, and which class at what level has it. `subclass`: only with it. */
interface TurningFeature {
  name: string;
  types: readonly string[];
  class: string;
  level: number;
  subclass?: string;
  /** What an optional feature may have taken the place of (utils/rules/effects/evaluate.ts replacedFeatures). */
  replaced: readonly string[];
  missing: string;
  /** Destroy Undead goes with it. */
  destroys?: true;
  /** What the server takes for it; without it the sheet spends the use of Channel Divinity itself. */
  pays?: FeatureCost;
  one?: true;
  hear?: true;
  keepsReactions?: true;
}
const TURNINGS: Record<typeof TURN_UNDEAD | typeof TURN_THE_UNHOLY, TurningFeature> = {
  [TURN_UNDEAD]: {
    name: TURN_UNDEAD, types: ['undead'], class: 'Cleric', level: 2, replaced: ['cleric:channel divinity', 'cleric:turn undead'],
    missing: 'Turn Undead needs a Cleric of 2nd level or higher', destroys: true,
  },
  [TURN_THE_UNHOLY]: {
    name: TURN_THE_UNHOLY, types: ['fiend', 'undead'], class: 'Paladin', level: 3, subclass: 'oath of devotion', replaced: ['paladin:channel divinity'],
    missing: 'Turn the Unholy needs a Paladin of 3rd level or higher with the Oath of Devotion', pays: { from: 'Channel Divinity' },
  },
};

/** The turning a sheet's feature of this name is: one of the SRD's two, else what its mapping says. */
function turningOf(sheet: unknown, name: string): TurningFeature | undefined {
  if (Object.hasOwn(TURNINGS, name)) return TURNINGS[name as keyof typeof TURNINGS];
  const entry = collectSheetFeatures(sheet).find((f) => f.name === name);
  const own = entry && featureTurningOf(sheet, entry);
  return own && { ...own, name, level: 0, replaced: [], missing: 'A creature in that form does not have its own features', pays: own.cost };
}

/** Whether the sheet names the subclass on the class's row, or lists the feature as one of it. */
function hasOath(sheet: unknown, { name, subclass, class: of }: TurningFeature): boolean {
  if (!subclass) return true;
  const word = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
  const rows = (sheet as { classes?: unknown } | null)?.classes;
  return (Array.isArray(rows) && rows.some((c) => word(c?.name) === of.toLowerCase() && word(c?.subclass) === subclass))
    || collectSheetFeatures(sheet).some((f) => word(f.origin?.owner) === subclass && baseFeatureName(f.name).replace(/^channel divinity:\s*/, '') === name.toLowerCase());
}
/** SRD 5.1, Destroy Undead: the highest challenge rating destroyed, from each cleric level on. */
const DESTROYS = [[17, 4], [14, 3], [11, 2], [8, 1], [5, 0.5]] as const;
/** The highest challenge rating a cleric of this level destroys; null below 5th. */
export const destroysUpTo = (level: number): number | null => DESTROYS.find(([from]) => level >= from)?.[1] ?? null;

/** What binds a turned creature, for the DM: the server does not hold it to any of this but the reactions. */
const turnedText = (from: string, keepsReactions?: true) => `it must spend its turn moving as far away from the ${from} as it can, and cannot willingly move to a space within 30 feet of them. `
  + `${keepsReactions ? '' : 'It takes no reactions. '}Its action can only be Dash, or trying to escape an effect that keeps it from moving; with nowhere to move, Dodge.`;
export const TURNED_TEXT = turnedText('Cleric');
const TURNED = 'Turned';
const turnedBy = (feature: TurningFeature): EffectApply['effect'] => ({
  name: TURNED, source: { kind: 'feature', name: feature.name }, modifiers: feature.keepsReactions ? [] : [{ kind: 'noReactions' }], duration: { rounds: 10 }, tone: 'harmful',
  hooks: [{ at: 'turnStart', of: 'target', action: { prompt: turnedText(feature.class, feature.keepsReactions) } }],
});

/** One creature asked for the save, as the DMs are told of it. */
export interface UndeadTarget {
  tokenId: string;
  name: string;
  /** As its stat block has it; null where that gives none, and then it is never destroyed. */
  challengeRating: string | null;
  /** A failed save destroys it. */
  destroyedOnFail: boolean;
  /** The trait that gives its save advantage: its own, or a ghast's near it. */
  advantage?: string;
}
/** `undead.turn.card`, to the DMs alone. `id` null: nothing to answer (`manual`, or no undead there). */
export interface UndeadTurnCard { id: string | null; mode: AutomationMode; mapId: string; clericTokenId: string; clericName: string; dc: number; targets: UndeadTarget[]; /** The feature that turns; absent for Turn Undead. */ feature?: string }
export interface UndeadResult extends UndeadTarget {
  /** `byHand`: the DM's to finish, as `note` says. */
  outcome: 'turned' | 'destroyed' | 'stands' | 'byHand';
  total: number | null;
  note?: string;
}

interface Turning extends UndeadTurnCard { campaignId: string; clericCharacterId: string; askedBy: string; of: TurningFeature }

const cards = new Map<string, Turning>();
/** When each cleric's token was last asked for: the same request again (a double tap) does nothing and is answered so (`repeated`). */
const asked = new Map<string, number>();

/** Forget the last requests, and the open cards unless they are to stay (tests). */
export function clearTurnings(keepCards = false): void {
  if (!keepCards) cards.clear();
  asked.clear();
}

/** The open cards of a campaign, for a DM's page that loads. */
export const openTurnCards = (campaignId: string, role: string | undefined): UndeadTurnCard[] =>
  (role === 'GM' ? [...cards.values()].filter((c) => c.campaignId === campaignId).map(cardOf) : []);

const cardOf = ({ campaignId: _c, clericCharacterId: _s, askedBy: _a, of: _o, ...card }: Turning): UndeadTurnCard => card;

async function toGms(io: Server, campaignId: string, send: (socket: { emit: (event: string, data: unknown) => unknown }) => void): Promise<void> {
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') send(s);
  }
}

// ── Who is asked ──

const has = (token: Token, ...conditions: string[]): boolean => {
  const own = (Array.isArray(token.conditions) ? token.conditions : []).map((c) => String(c).trim().toLowerCase());
  return conditions.every((c) => own.includes(c));
};
const isUp = (t: Token) => !(t.hp && t.hp.current <= 0);
/** Whether it may see or hear someone near (the head of this file). */
const perceives = (t: Token) => !has(t, 'unconscious') && !has(t, 'petrified') && !has(t, 'blinded', 'deafened');

/** The creatures a turning asks, each with what its save and its failure come to. `only`: the one chosen, for a turning of one. */
async function undeadNear(cleric: Token, map: NonNullable<Awaited<ReturnType<typeof mapTokens>>>, limit: number | null, { types, one, hear }: TurningFeature, only?: string): Promise<UndeadTarget[]> {
  // A player character is turned by nothing, also where a feature adds its kind (`turnsAlso`: humanoid), unless a feature of its own says it is of one (sheetCreatureType).
  const characterIds = map.tokens.flatMap((t) => (t.characterId ? [t.characterId] : []));
  const characters = characterIds.length ? await prisma.character.findMany({ where: { id: { in: characterIds } }, select: { id: true, npc: true, data: true } }) : [];
  const players = new Set(characters.filter((c) => c.npc === false).map((c) => c.id));
  const sheets = new Map(characters.map((c) => [c.id, c.data]));
  const typeOf = (t: Token) => creatureTypeOf(t, sheets.get(t.characterId ?? ''));
  const named = (t: Token) => sheetCreatureType(sheets.get(t.characterId ?? '')) !== null;
  const undead = map.tokens.filter((t) => t.id !== cleric.id && t.type !== 'object' && types.includes(typeOf(t) ?? '') && t.layer === cleric.layer && isUp(t) && (named(t) || (t.type !== 'player' && !players.has(t.characterId ?? ''))));
  const near = undead.filter((t) => (!one || t.id === only) && perceives(t) && !(hear && has(t, 'deafened')) && tokenDistanceFt(cleric, t, map) <= TURN_FEET);
  if (near.length === 0) return [];
  // A stat block does not hold its creature's name: the library row it was placed from does, else the token's own says it.
  const templateIds = near.flatMap((t) => (t.creatureTemplateId ? [t.creatureTemplateId] : []));
  const rows = templateIds.length ? await prisma.creatureTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, name: true } }) : [];
  const templates = new Map(rows.map((r) => [r.id, r.name]));
  const isA = (t: Token, kind: string) => [templates.get(t.creatureTemplateId ?? ''), t.name].some((n) => !!n && new RegExp(`\\b${kind}\\b`, 'i').test(n));
  return near.map((t) => {
    // "Any effect that turns undead" (SRD 5.1, Turn Resistance): an undead's own word, or a ghast's for its kind.
    const lent = undead.map((other) => ({ other, trait: turningTrait(other.statBlock) }))
      .find(({ other, trait }) => other.id !== t.id && trait?.turning?.kin && isA(t, trait.turning.kin.name) && tokenDistanceFt(other, t, map) <= trait.turning.kin.feet);
    const advantage = (turningTrait(t.statBlock) ?? lent?.trait)?.name;
    const cr = t.statBlock?.challengeRating;
    const rating = typeof cr === 'string' || typeof cr === 'number' ? parseChallengeRating(cr) : null;
    return {
      tokenId: t.id, name: t.name, challengeRating: rating === null ? null : String(cr),
      destroyedOnFail: limit !== null && rating !== null && rating <= limit && typeOf(t) === 'undead', ...(advantage && { advantage }),
    };
  });
}

/** Whether the sheet counts uses of Channel Divinity and has none left. */
function channelSpent(sheet: unknown): boolean {
  const uses = collectSheetFeatures(sheet).filter((f) => /^channel divinity\b/i.test(f.name.trim())).flatMap((f) => readFeatureUses(f.uses) ?? []);
  return uses.length > 0 && uses.every((u) => u.used >= u.max);
}

/** A cleric turns undead: checked and answered, then asked for as the head of this file says. */
export async function turnUndead(io: Server, actor: EconomyActor, data: UndeadTurn, answer: (outcome: Outcome<{ repeated?: true; warning?: string }>) => void): Promise<void> {
  const { campaignId } = actor;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = canReadMap(actor.role, data.mapId, campaign?.currentMapId) ? await mapTokens(campaignId, data.mapId) : null;
  if (!map) return answer(refuse('Map not found'));
  const cleric = map.tokens.find((t) => t.id === data.tokenId);
  // One answer for a token that is not there and one that is not theirs.
  if (!cleric || !canControlToken(actor.role, cleric, actor.userId)) return answer(refuse('Token not found'));
  const sheet = await tokenSheet(campaignId, cleric);
  const own = cleric.characterId ? turningOf(sheet, data.feature ?? TURN_UNDEAD) : TURNINGS[TURN_UNDEAD];
  if (!own) return answer(refuse(`${data.feature} turns nobody`));
  // A feature of the holder's may widen whom its turnings reach (srdFeatures.ts `turnsAlso`).
  const also = mappingsOnSheet(sheet, await rowsInPlay(campaignId, sheet), (m) => !!m.turnsAlso).flatMap((m) => m.mapping.turnsAlso!);
  const feature = also.length ? { ...own, types: [...new Set([...own.types, ...also])] } : own;
  const level = sheetClassLevel(sheet, feature.class.toLowerCase());
  const replaced = replacedFeatures(sheet);
  if (!cleric.characterId || level < feature.level || !hasOath(sheet, feature) || feature.replaced.some((r) => replaced.has(r)) || formOf(sheet)?.mind === 'form') return answer(refuse(feature.missing));
  const fight = getCombatState(campaignId);
  const surprised = fight.active ? surpriseRefusal(fight.combatants.find((c) => c.tokenId === cleric.id), (await campaignSettings(campaignId)).rules, 'act') : null;
  if (surprised) return answer(refuse(surprised));
  const hp = currentHpInPlay((sheet as { hp?: unknown }).hp);
  if (!canReact(cleric) || (hp !== null && hp <= 0)) return answer(refuse(`The ${feature.class} cannot act now`));
  if (actor.role !== 'GM' && !feature.pays && channelSpent(sheet)) return answer(refuse('No use of Channel Divinity left'));
  if (feature.one && !data.target) return answer(refuse('Choose the creature it turns'));

  const key = `${campaignId}:${cleric.id}${feature.name === TURN_UNDEAD ? '' : `:${feature.name}`}`;
  const now = Date.now();
  if (now - (asked.get(key) ?? -Infinity) < APPLY_REPEAT_MS) return answer({ ok: true, repeated: true });
  for (const [k, at] of asked) if (now - at >= APPLY_REPEAT_MS) asked.delete(k);
  asked.set(key, now);
  let warning: string | undefined;
  if (feature.pays) {
    try {
      const barred = await spendRefusal(actor, cleric.characterId, 'the features');
      const spent = barred ?? await prisma.$transaction((tx) => takeNamedCost(tx, cleric.characterId!, feature.pays!));
      if (!spent.ok) {
        // The DM is told, never refused.
        if (actor.role !== 'GM') { asked.delete(key); return answer(refuse(spent.error)); }
        warning = `${spent.error}: no use of ${feature.pays.from} was taken`;
      } else await bestEffort('undead.turn.spent', () => emitCharacterUpdated(campaignId, spent.character, { characterId: spent.character.id, userId: actor.userId, tokensChanged: false }));
    } catch (error) {
      asked.delete(key);
      throw error;
    }
  }
  answer({ ok: true, ...(warning && { warning }) });
  afterUse(io, campaignId, { token: cleric, mapId: data.mapId }, [feature.name], { secret: cleric.visible === false });

  const mode = await campaignEffectsMode(campaignId);
  const targets = await undeadNear(cleric, map, !feature.destroys || replaced.has('cleric:destroy undead') ? null : destroysUpTo(level), feature, data.target);
  const turning: Turning = {
    id: mode === 'suggest' && targets.length > 0 ? randomUUID() : null, mode, mapId: data.mapId, clericTokenId: cleric.id, clericName: cleric.name,
    dc: fifthEditionSpellSaveDC(withSpellAbility(sheet, { class: feature.class })), targets, ...(feature.name !== TURN_UNDEAD && { feature: feature.name }), of: feature, campaignId, clericCharacterId: cleric.characterId, askedBy: actor.userId,
  };
  if (mode === 'auto' && targets.length > 0) return rollTurning(io, turning, targets);
  // A new request takes the place of the cleric's card still open.
  for (const old of [...cards.values()].filter((c) => c.campaignId === campaignId && c.clericTokenId === cleric.id)) await closeCard(io, old, 'skip');
  if (turning.id) cards.set(turning.id, turning);
  await toGms(io, campaignId, (s) => s.emit('undead.turn.card', cardOf(turning)));
}

async function closeCard(io: Server, card: Turning, choice: UndeadTurnResolve['choice']): Promise<void> {
  cards.delete(card.id!);
  await toGms(io, card.campaignId, (s) => s.emit('undead.turn.closed', { id: card.id, choice }));
}

/** The DM answers a card: roll the saves of the creatures on it that are left in, or let it pass. */
export async function resolveTurning(io: Server, actor: EconomyActor, { id, choice, leaveOut = [] }: UndeadTurnResolve): Promise<Outcome> {
  const card = cards.get(id);
  if (!card || card.campaignId !== actor.campaignId) return refuse('That Turn Undead is no longer waiting');
  // Off the table before anything is awaited: a second answer finds nothing.
  await closeCard(io, card, choice);
  if (choice === 'resolve') await rollTurning(io, card, card.targets.filter((t) => !leaveOut.includes(t.tokenId)));
  return { ok: true };
}

// ── What comes of it ──

/** Every member's copy of the map, the order and the effects as they stand, for what follows to be sent only where one changes. */
export async function viewsBefore(io: Server, campaignId: string): Promise<ChangedOnly> {
  const changed = new ChangedOnly();
  await changed.prime(async () => {
    const members = await campaignSockets(io, campaignId);
    await sendEffectsState(io, campaignId, members as unknown as EffectsRecipient[], changed);
    await sendInitiativeState(io, campaignId, members as unknown as Recipient[], changed);
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    const map = campaign?.currentMapId ? await prisma.map.findUnique({ where: { id: campaign.currentMapId } }) : null;
    if (map) await broadcastMapData(io, campaignId, map, 'players', changed);
  });
  return changed;
}

/** One Turn Undead at a time per campaign, so that none is compared with copies another is changing. */
const rolling = new Map<string, Promise<void>>();
async function rollTurning(io: Server, turning: Turning, targets: readonly UndeadTarget[]): Promise<void> {
  const { campaignId } = turning;
  const mine = (rolling.get(campaignId) ?? Promise.resolve()).catch(() => {}).then(() => rollAll(io, turning, targets));
  rolling.set(campaignId, mine);
  try {
    await mine;
  } finally {
    if (rolling.get(campaignId) === mine) rolling.delete(campaignId);
  }
}

/** The saves, then what a failure does, then who is told. */
async function rollAll(io: Server, turning: Turning, targets: readonly UndeadTarget[]): Promise<void> {
  const { campaignId, mapId, dc } = turning;
  const changed = await viewsBefore(io, campaignId);
  const results: UndeadResult[] = [];
  for (const target of targets) {
    try {
      const result = await rollOne(io, turning, target, changed);
      if (result) results.push(result);
    } catch (err) {
      logger.warn('turn undead: a creature was left to the DM', { err, campaignId, tokenId: target.tokenId });
      results.push({ ...target, outcome: 'byHand', total: null, note: 'That did not work: make its save by hand' });
    }
  }
  await putTurned(io, turning, results.filter((r) => r.outcome === 'turned'), changed);
  await tellTurned(io, turning, { mapId, clericTokenId: turning.clericTokenId, dc, results, ...(turning.feature && { feature: turning.feature }) });
}

/** One creature's save, and its end where it is destroyed; null for one no longer there. */
async function rollOne(io: Server, { campaignId, mapId, dc, feature, clericTokenId, clericCharacterId }: Turning, target: UndeadTarget, changed: ChangedOnly): Promise<UndeadResult | null> {
  const token = (await mapTokens(campaignId, mapId))?.tokens.find((t) => t.id === target.tokenId);
  if (!token || !isUp(token)) return null;
  // "Using that energy to fuel magical effects" (SRD 5.1, Channel Divinity): Magic Resistance counts.
  const saved = await rollRowSave(io, campaignId, { targetCharacterId: null, targetTokenId: token.id, hidden: token.visible === false }, 'wis', feature ?? TURN_UNDEAD, dc, undefined, {
    tags: saveTags({ magic: true }), askers: [clericTokenId, clericCharacterId], ...(target.advantage && { advantage: target.advantage }),
  });
  if (saved?.passed == null) return { ...target, outcome: 'byHand', total: null, note: `Make its Wisdom saving throw by hand, DC ${dc}` };
  const total = saved.total;
  if (saved.passed) return { ...target, outcome: 'stands', total };
  if (!target.destroyedOnFail) return { ...target, outcome: 'turned', total };
  return await destroy(io, campaignId, mapId, token, changed)
    ? { ...target, outcome: 'destroyed', total }
    : { ...target, outcome: 'byHand', total, note: DESTROY_BY_HAND };
}

const DESTROY_BY_HAND = 'Destroyed: take it to 0 hit points by hand';

/** Destroyed: every hit point it has, of no type, so nothing lessens it. False where the token keeps none. */
async function destroy(io: Server, campaignId: string, mapId: string, token: Token, changed?: ChangedOnly): Promise<boolean> {
  if (!token.hp) return false;
  const amount = Math.max(0, token.hp.current) + Math.max(0, token.hp.temp ?? 0);
  // Destroyed is no damage survived: as with a critical hit, Undead Fortitude has no save against it.
  const done = await damageToken(io, campaignId, { mapId, tokenId: token.id, parts: [{ amount, type: null }], traits: {}, critical: true }, undefined, undefined, changed);
  return !('error' in done) && done.hp.current <= 0;
}

/** Those that failed are turned; one of this cleric's turnings takes the place of the last. A refusal is written into the result, for the DM. */
async function putTurned(io: Server, turning: Turning, turned: UndeadResult[], changed: ChangedOnly): Promise<void> {
  if (turned.length === 0) return;
  const { campaignId, clericCharacterId, clericTokenId } = turning;
  await endOwn(io, campaignId, turned.map((r) => r.tokenId), TURNED, clericCharacterId, changed);
  const effect = turnedBy(turning.of);
  // The rule's own effect, put on with the DM's reach (services/turnEconomy.ts asRules).
  const member: EffectMember = { campaignId, userId: turning.askedBy, role: 'GM' };
  const put = (some: UndeadResult[]) => applyEffect(io, member, { targets: some.map((r) => ({ tokenId: r.tokenId })), effect, sourceCharacterId: clericCharacterId, clockTokenId: clericTokenId }, undefined, changed);
  for (let i = 0; i < turned.length; i += EFFECT_TARGETS_MAX) {
    const some = turned.slice(i, i + EFFECT_TARGETS_MAX);
    if ((await put(some)).ok) continue;
    // One creature that cannot carry it holds none of the others back.
    for (const one of some) {
      const outcome = await put([one]);
      if (!outcome.ok) Object.assign(one, { outcome: 'byHand', note: `Turned, but the effect was not set: ${outcome.error}` });
    }
  }
}

/** The DMs are told everything; anyone else which creatures they see were turned or destroyed, where they see the cleric. */
async function tellTurned(io: Server, { campaignId }: Turning, told: { mapId: string; clericTokenId: string; dc: number; results: UndeadResult[]; feature?: Turning['feature'] }): Promise<void> {
  const sockets = stillInCampaign(await campaignSockets(io, campaignId), campaignId);
  const others = new Map(sockets.map((s) => s as unknown as AuthenticatedFields).flatMap(({ userId, role }) => (userId && role !== 'GM' ? [[userId, { userId, role: role ?? 'PLAYER' }] as const] : [])));
  const seen = await seenBy(campaignId, [...others.values()]);
  for (const s of sockets) {
    const { userId, role } = s as unknown as AuthenticatedFields;
    if (role === 'GM') { s.emit('undead.turned', told); continue; }
    const sees = seen.get(userId ?? '')?.tokenIds;
    if (!sees?.has(told.clericTokenId)) continue;
    const results = told.results.filter((r) => (r.outcome === 'turned' || r.outcome === 'destroyed') && sees.has(r.tokenId)).map(({ tokenId, outcome }) => ({ tokenId, outcome }));
    if (results.length > 0) s.emit('undead.turned', { mapId: told.mapId, clericTokenId: told.clericTokenId, results, ...(told.feature && { feature: told.feature }) });
  }
}

/** End this service's own effect of that name on these tokens (and from that cleric, where one is named). */
async function endOwn(io: Server, campaignId: string, tokenIds: string[], name: string, sourceCharacterId?: string, changed?: ChangedOnly): Promise<void> {
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetTokenId: { in: tokenIds }, ...(sourceCharacterId && { sourceCharacterId }), effect: { path: ['name'], equals: name } }, select: { id: true, effect: true } });
  const own = rows.filter((r) => readEffects([r.effect])?.[0]?.source.kind === 'feature').map((r) => r.id);
  if (own.length === 0) return;
  const ended: EndedRow[] = [];
  await endRows(prisma, { id: { in: own } }, ended);
  await sendEffectsState(io, campaignId, undefined, changed);
  await clearEffectConditions(ended);
}

/** A creature took damage: turned, it is so no longer. Called where damage is (services/effectControl.ts); never throws into it. */
export async function endTurnedOnDamage(io: Server, campaignId: string, target: { characterId: string } | { tokenId: string }, changed?: ChangedOnly): Promise<void> {
  await bestEffort('undead.turned.damage', async () => {
    // Every turning's effect, whichever feature put it on.
    const where = { ...inForce(campaignId), ...('characterId' in target ? { targetCharacterId: target.characterId } : { targetTokenId: target.tokenId }), AND: [{ effect: { path: ['name'], equals: TURNED } }, { effect: { path: ['source', 'kind'], equals: 'feature' } }] };
    const ended: EndedRow[] = [];
    if ((await endRows(prisma, where, ended)) === 0) return;
    await sendEffectsState(io, campaignId, undefined, changed);
    await clearEffectConditions(ended);
  });
}

// ── Weaknesses ──

const WEAKNESS_WORDS: Record<Weakness, { effect: string; missing: string }> = {
  sunlight: { effect: 'In Sunlight', missing: 'Sunlight does nothing to that creature' },
  runningWater: { effect: 'In Running Water', missing: 'Running water does nothing to that creature' },
  stake: { effect: 'Stake to the Heart', missing: 'A stake does nothing special to that creature' },
};

/** What `undead.weakness` answers the DM. */
export interface WeaknessAnswer {
  /** The damage dealt after its defenses; `byHand` where the token keeps no hit points. */
  damage?: { amount: number; type: DamageType; byHand?: true };
  /** The effect put on it. */
  effectId?: string;
  destroyed?: true;
  /** What is left to the DM. */
  note?: string;
}

/** Sunlight, running water or a stake befalls a creature, at the DM's word (the head of this file). */
export async function setOffWeakness(io: Server, actor: EconomyActor, { mapId, tokenId, weakness }: UndeadWeakness): Promise<Outcome<WeaknessAnswer>> {
  const { campaignId } = actor;
  const token = (await mapTokens(campaignId, mapId))?.tokens.find((t) => t.id === tokenId);
  if (!token) return refuse('Token not found');
  const harm = token.characterId ? null : weaknessOf(token.statBlock, weakness);
  const words = WEAKNESS_WORDS[weakness];
  if (!harm) return refuse(words.missing);
  if (harm.destroys) return await destroy(io, campaignId, mapId, token) ? { ok: true, destroyed: true } : { ok: true, note: DESTROY_BY_HAND };
  const done: WeaknessAnswer = {};
  if (harm.damage) {
    const { amount, type } = harm.damage;
    const hit = await damageToken(io, campaignId, { mapId, tokenId, parts: [{ amount, type }], traits: {}, ...(weakness === 'sunlight' && { sunlight: true as const }) });
    done.damage = 'error' in hit ? { amount, type, byHand: true } : { amount: hit.amount, type };
  }
  if (harm.modifiers) {
    await endOwn(io, campaignId, [tokenId], words.effect);
    const applied = await applyEffect(io, { campaignId, userId: actor.userId, role: 'GM' }, {
      targets: [{ tokenId }], hidden: true, clockTokenId: tokenId,
      effect: {
        name: words.effect, source: { kind: 'feature', name: words.effect }, modifiers: harm.modifiers, tone: 'harmful',
        // Sunlight: this turn's, its next one asks again. A stake: until it is pulled out.
        duration: weakness === 'sunlight' ? { rounds: 1 } : { until: 'manual' },
      },
    });
    if (applied.ok) done.effectId = applied.applied[0];
    else done.note = `The effect was not set: ${applied.error}`;
  }
  return { ok: true, ...done };
}
