// Added for Mistwarden on 2026-12-25.
/**
 * `feature.heal`: one use of a feature that heals (utils/rules/effects/heal.ts; SRD 5.1: Lay on Hands, Preserve Life, Second
 * Wind, Wholeness of Body), by the character's owner or the GM.
 *
 * - Everything is checked first: the feature, what is left to give, each target (as an effect's target is read: a player names
 *   only what they are sent), surprise and incapacity. Then the turn's action is taken (services/combatCosts.ts, by
 *   `automation.standardActions`), the dice are rolled, and the first creature's healing writes the use to the healer's sheet
 *   in its own transaction: neither stands without the other. A failure before that gives the action back.
 * - A player's healing does not wait for the GM. The roll is logged as a spell's healing is, and the GM is told who got what.
 * - What is spent never tells anything of the target: an undead or a construct, a creature that is full, above half of its
 *   maximum (`atMostHalf`) or dead takes the points all the same. What a creature gained is answered only to who reads its
 *   hit points; what it did nothing for goes to the GM.
 * - `cures` (Lay on Hands: 5 points each) end a disease or a poison, those the table sees first. One only the GM knows of ends too,
 *   and only the GM is told.
 * - A feature that heals nothing and ends a condition (Stillness of Mind: `cure` as a list) goes the same way: one effect that
 *   charms or frightens ends, with no roll and nothing spent but its action.
 * - One that ends a spell (Cleansing Touch: `cure` 'spell') goes that way too, for one of its uses. A harmful spell the user sees
 *   ends by itself; else the user is asked which of those they see (`ask` 'spell') and names it, so that no helpful one ends unasked.
 *   Where they see none and go on, a harmful one only the GM knows of ends, and only the GM is told.
 * - One that gives an effect (`gives`) heals nothing either: the effect goes on as a player's or the GM's own does (services/effects.ts
 *   applyEffect: auto, held for the GM, or refused by hand), in one transaction with the use, and takes the place of its earlier one.
 * - Out of range, or nothing to cure in sight: a player is asked back (`ask`) and sends `anyway`; the GM is warned.
 * - A request sent again with its `requestId` gets the first one's answer.
 *   shortcut: the answers are kept in memory, so one sent again after a restart heals again.
 *   shortcut: a creature's room up to half of its maximum is read just before it is healed, not under the same lock.
 */

import { randomUUID } from 'crypto';
import { placedTokens } from './fogCover';
import type { Server } from 'socket.io';
import type { ActiveEffect, Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { isPoisonOrDisease, readStateId } from '../utils/afflictions';
import { rollDice } from '../utils/dice-parser';
import { collectSheetFeatures } from '../utils/featureEntries';
import { toJson } from '../utils/prisma-json';
import { sheetConditions } from '../utils/sheetConditions';
import { tokenDisplayName, tokenPublicName } from '../utils/tokenDisplayName';
import { featureHealOf, healAtMost, healExpression, healPointsLeft, healsNothing, healSpent } from '../utils/rules/effects/heal';
import { readEffects, type Effect, type FeatureGives, type FeatureHeal } from '../utils/rules/effects/model';
import { formulaValue, sheetTotalLevel } from '../utils/rules/effects/formula';
import { costPayerNames, readFeaturePool, rerollReason, rerollsFor } from '../utils/rules/fifthEdition';
import { featuresOf } from '../utils/featureSpend';
import { gearLeft, spendGear, usedGearOf, type UseRow } from '../utils/rules/itemUse';
import { ammoChargesMode, spends } from './itemUse';
import { DEAD_HEALS_NOTHING } from '../utils/rules/hitPoints';
import { tokenDistanceFt } from '../utils/rules/targetContext';
import { sheetAsRead } from '../legacy/sheetConversion';
import type { FeatureHealRequest } from '../validators/featureHeal';
import { changeCharacterHitPoints, grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { healToken } from '../websocket/handlers/damage';
import { getState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { emitCharacterUpdated } from '../websocket/utils';
import { creatureTypeOf } from './areaTriggers';
import { sheetCreatureType } from '../utils/rules/effects/evaluate';
import { slotClaim, takeClaim } from './combatCosts';
import { noteSpent } from './turnEvents';
import { harmsItsTarget, hitPointsOf, sheetOf } from './combatEvents';
import { rollForMember } from './dice';
import { ownDiceReaders } from './forcedMove';
import { clearEffectConditions, effectConditions, secretConditions, takeOffCondition, type EndedRow } from './effectConditions';
import { answeredOnce, type Repeated } from './answeredOnce';
import { GIVEN, GIVEN_IN_RAGE, GIVEN_ONLY, GIVEN_ONLY_IN_RAGE, applyEffect, seenBy, endRows, inForce, resolveTargets, sendEffectsState, type WithinApply } from './effects';
import { grantEffectTempHp } from './effectTempHp';
import { say } from './featureTurn';
import { rages } from './frenzy';
import { rowsInPlay, mappingsOnSheet } from './featureMappings';
import { mappingName } from '../utils/rules/effects/resync';
import { resendInitiativeState } from './initiative';
import { afterUse } from './moments';
import { markUsedOn, tellMarks, usedOnBefore, usedOnceText, type OnceTarget } from './oncePerTarget';
import { sheetReadRule } from './sheetHp';
import { formOf } from './transform';
import { campaignSettings, incapacitatedRefusal, mapTokens, surpriseRefusal, type CampaignSettings } from './turnEconomy';
import { playedBy, playsToken } from '../utils/standIns';

export interface HealMember { campaignId: string; userId: string; role: string | undefined }
/** What each creature named got, in the order named; `gained` only where the sender reads its hit points. */
export interface HealedTarget { tokenId?: string; characterId?: string; gained?: number }
export type HealAnswer =
  | { ok: true; total: number; points?: { spent: number; left: number }; healed: HealedTarget[]; warning?: string }
  | { ok: false; error: string; ask?: 'range' | 'cures' }
  /** Which spell ends is the user's to pick, of those they see: answered with `spell`. */
  | { ok: false; error: string; ask: 'spell'; spells: Array<{ id: string; name: string }> };

const refuse = (error: string, ask?: 'range' | 'cures') => ({ ok: false as const, error, ...(ask && { ask }) });

/** One creature healed: its token where one was named, its character where it has one. */
type PlacedToken = { token: Token; mapId: string };
/** `at`: the tokens it is measured to: those named, else the character's that the asker is sent. */
interface Patient { named: Array<{ tokenId?: string; characterId?: string }>; token: Token | null; at: PlacedToken[]; characterId: string | null; points: number; cures: number; /** Its creature type; null where nothing says. */ type: string | null; /** The spell it ends, settled before anything is spent (`spellToEnd`); null for none. */ spell?: string | null }

const once = answeredOnce<HealAnswer>();
const queues = new Map<string, Promise<unknown>>();

/**
 * One use of a feature at a time per campaign (feature.heal, feature.chance): two healers who heal each other never wait for each
 * other's sheet, and of two uses at once the refused one gives back no action the other took.
 */
export function oneUseAtATime<A>(campaignId: string, run: () => Promise<A>): Promise<A> {
  const answer = (queues.get(campaignId) ?? Promise.resolve()).then(run, run);
  const queued = answer.catch(() => undefined);
  queues.set(campaignId, queued);
  void queued.then(() => { if (queues.get(campaignId) === queued) queues.delete(campaignId); });
  return answer;
}

export const healByFeature = (io: Server, member: HealMember, character: Character, data: FeatureHealRequest): Promise<HealAnswer & Repeated> =>
  once(member, data.requestId, () => oneUseAtATime(member.campaignId, () => heal(io, member, character.id, data)));

/** Who uses a feature, on the map (`own`, among all `placed`), and whether it can act: refused as an action is (turnEconomy.ts), the DM warned. */
export async function featureUser({ campaignId, role }: HealMember, characterId: string, /** What it uses ends its surprise. */ wakes = false): Promise<{ ok: true; placed: PlacedToken[]; own: PlacedToken | undefined; settings: CampaignSettings; warnings: string[] } | { ok: false; error: string }> {
  const placed = await placedTokens(campaignId);
  const fight = getState(campaignId);
  const combatant = fight.active ? fight.combatants.find((c) => placed.some((p) => p.token.id === c.tokenId && p.token.characterId === characterId)) : undefined;
  const own = placed.find((p) => (combatant ? p.token.id === combatant.tokenId : p.token.characterId === characterId));
  const settings = await campaignSettings(campaignId);
  const surprised = wakes && fight.currentTokenId === combatant?.tokenId ? null : surpriseRefusal(combatant, settings.rules, 'act');
  if (surprised && role !== 'GM') return refuse(surprised);
  const { refusal, warning: unable } = await incapacitatedRefusal(campaignId, role, own?.token ?? { id: '', characterId, conditions: [] });
  if (refusal) return refuse(refusal);
  return { ok: true, placed, own, settings, warnings: [surprised, unable].filter((w): w is string => !!w) };
}

const onceTarget = ({ characterId, named }: Patient): OnceTarget => ({ characterId, tokenId: named.find((n) => n.tokenId)?.tokenId ?? null });

/** What a creature got; `reached`: its healing was written, or there was none to write. */
interface Healed { gained: number; told: number; reached: boolean; dead?: boolean }

/** The use cannot be written: thrown in a transaction, so what it healed goes back with it. */
class NotSpent extends Error {}

async function heal(io: Server, member: HealMember, healerId: string, data: FeatureHealRequest): Promise<HealAnswer> {
  const { campaignId } = member;
  const gm = member.role === 'GM';
  const healer = await prisma.character.findFirst({ where: { id: healerId, campaignId } });
  if (!healer) return refuse('Character not found');
  const sheet = sheetAsRead(healer.gameSystem, healer.data);
  const features = collectSheetFeatures(sheet);
  const entry = features[data.featureIndex];
  if (entry?.name !== data.featureName) return refuse(`The features changed meanwhile: ${data.featureName} is no longer there`);
  const feature = featureHealOf(sheet, entry);
  if (!feature) return refuse(`${entry.name} heals nobody`);
  if (formOf(sheet)?.mind === 'form') return refuse('A creature in that form does not have its own features');
  // What the feature's mapping says beside its healing (srdFeatures.ts `revives`, `healsTransformedOnly`).
  const blocks = mappingsOnSheet(sheet, await rowsInPlay(campaignId, sheet), (m) => !!m.revives || !!m.healsTransformedOnly).find((m) => m.name === mappingName(entry.name))?.mapping;
  const revives = blocks?.revives && { source: entry.name, ...blocks.revives };
  const notTransformed = blocks?.healsTransformedOnly && !formOf(sheet) ? `${entry.name} is used only while transformed` : null;
  if (notTransformed && !gm) return refuse(notTransformed);

  if (feature.gives?.whileRage && !(await rages(campaignId, healerId))) return refuse(`${entry.name} works only while raging`);

  const user = await featureUser(member, healerId);
  if (!user.ok) return user;
  const { placed, own, settings, warnings } = user;
  if (notTransformed) warnings.push(notTransformed);
  const kit = feature.kit ? kitSpent(sheet) : null;
  if (kit && !kit.ok) { if (gm) warnings.push(kit.error); else return refuse(kit.error); }
  const takesKit = kit?.ok === true && spends(await ammoChargesMode(campaignId), data.spend);

  const found = await patientsOf(member, healerId, feature, data, placed, healAtMost(feature, sheet));
  if (!found.ok) return found;
  const { patients } = found;

  if (feature.points === 'pool' && !readFeaturePool(entry.pool)) return refuse(`${entry.name} has no pool on this sheet yet: update the character's features first`);
  // How much: the points chosen, or what the dice give.
  const left = healPointsLeft(feature, entry, sheet);
  const chosen = patients.reduce((sum, p) => sum + p.points + p.cures * (typeof feature.cure === 'number' ? feature.cure : 0), 0);
  if (left !== null && chosen < 1) return refuse('Choose how many points to give');
  // It has nothing else to do: one effect ends, named or not.
  if (healsNothing(feature) && !feature.gives) for (const patient of patients) patient.cures = 1;
  const could = healSpent(features, data.featureIndex, feature, chosen, sheet);
  if ('problem' in could) return refuse(could.problem);

  // Once per creature: a player is refused what they may know, the GM told the rest (services/oncePerTarget.ts).
  const onceNote: string[] = [];
  for (const patient of feature.oncePerTarget ? patients : []) {
    const before = await usedOnBefore(campaignId, healerId, entry.name, onceTarget(patient), member);
    if (!before) continue;
    if (before === 'known' && !gm) return refuse(`${patients.length > 1 && patient.token ? `${tokenPublicName(patient.token)}: ` : ''}${usedOnceText(entry.name, feature.oncePerTarget!)}`);
    if (gm) warnings.push(usedOnceText(entry.name, feature.oncePerTarget!));
    else onceNote.push(`${nameOf(patient)} had it before, named another way, and ${usedOnceText(entry.name, feature.oncePerTarget!)}`);
  }

  if (feature.cure === 'spell') {
    const [patient] = patients;
    const pick = await spellToEnd(member, feature, patient, data.spell);
    if ('ok' in pick) {
      // The pick is asked for whatever else was answered with `anyway`; that nothing is there to end, as for any cure.
      if (pick.ask !== 'cures' || (!gm && !data.anyway)) return pick;
      if (gm) warnings.push(pick.error);
      patient.spell = (await hiddenHarm(member, feature, patient)) ?? null;
    } else patient.spell = pick.id;
  }
  const asked = await questions(member, feature, patients, own);
  if (asked && !gm && !data.anyway) return asked;
  if (asked && gm) warnings.push(asked.error);

  // The action, in one synchronous step with its check; given back below where nothing was healed.
  const claim = own && feature.action && slotClaim(member.role, healer.gameSystem, settings, feature.action, data.spend);
  const turn = claim ? takeClaim(campaignId, own.token.id, `heal:${data.requestId}`, claim) : { ok: true as const, warnings: [], undo: null };
  if (!turn.ok) return turn;
  warnings.push(...turn.warnings);

  // The dice are thrown now and logged once the use is written, so a refused one leaves no roll.
  const thrown: number[] = [];
  const expression = healExpression(feature, sheet) ?? String(patients.reduce((sum, p) => sum + p.points, 0));
  let total: number;
  let written: Character | null = null;
  /** The sheet as the transaction under way writes it: it stands once that commits. */
  let pending: Character | null = null;
  const ended: EndedRow[] = [];
  let cured: Array<{ patient: Patient; over: Ailment[] }> = [];
  /** The use, and the diseases and poisons it ends, in the transaction that heals first. */
  const spend = async (tx: Prisma.TransactionClient): Promise<Character> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${healerId} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id: healerId } });
    const now = sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>;
    const listed = collectSheetFeatures(now);
    if (listed[data.featureIndex]?.name !== entry.name) throw new NotSpent(`The features changed meanwhile: ${entry.name} is no longer there`);
    const after = healSpent(listed, data.featureIndex, feature, chosen, now);
    if ('problem' in after) throw new NotSpent(after.problem);
    const kitAfter = takesKit ? kitSpent(now) : null;
    if (kitAfter && !kitAfter.ok) throw new NotSpent(kitAfter.error);
    ended.length = 0;
    cured = [];
    for (const patient of patients) if (patient.cures > 0) cured.push({ patient, over: works(feature, patient) ? await endAilments(tx, campaignId, feature, patient, ended) : [] });
    if (feature.oncePerTarget) await markUsedOn(tx, campaignId, { characterId: healerId, userId: member.userId }, entry.name, feature.oncePerTarget, patients.map(onceTarget));
    const { features: _templates, ...rest } = now;
    return tx.character.update({ where: { id: healerId }, data: { data: toJson({ ...rest, ...(kitAfter && { inventory: kitAfter.inventory }), featuresAndTraits: after.features }) } });
  };

  const given = new Map<Patient, Healed>();
  const first = async (tx: Prisma.TransactionClient) => { if (!written) pending = await spend(tx); };
  /** After an error: whether the use was written all the same (healed, and then a send failed). */
  const stands = async () => {
    const kept = pending as Character | null;
    if (!written && kept && (await prisma.character.findUnique({ where: { id: healerId }, select: { updatedAt: true } }))!.updatedAt >= kept.updatedAt) written = kept;
    return written !== null;
  };
  try {
    if (feature.gives) {
      const put = await giveEffect(io, member, healerId, entry.name, feature.gives, feature.gives.userTempHp === undefined ? 0 : formulaValue(feature.gives.userTempHp, sheet), patients, async (tx) => { pending = await spend(tx); }).catch(async (error: unknown) => {
        if (!(await stands())) throw error;
        logger.error('feature.heal: what the effect set off failed', { err: error, campaignId });
        return null;
      });
      if (put && !put.ok) throw new NotSpent(put.error);
      if (put?.pending.length) warnings.push(`${feature.gives.name ?? entry.name} waits for the DM`);
      written = pending;
    }
    // By the same healing reroll rules as the logged roll below (services/dice.ts), which replays these dice.
    const rerolls = rerollsFor(await featuresOf(healerId), 'heal');
    total = Math.max(0, rollDice(expression, () => { const n = Math.random(); thrown.push(n); return n; }, (sides, value) => rerollReason(rerolls, sides, value)).total);
    for (const patient of feature.gives ? [] : patients) {
      const got: Healed = { gained: 0, told: 0, reached: false };
      given.set(patient, got);
      try {
        await giveTo(io, campaignId, feature, patient, feature.points === undefined ? total + (feature.hitDice ? await hitDiceOf(patient) : 0) : patient.points, got, first, revives);
      } catch (error) {
        // Nothing written yet: the whole use fails. Else the others are healed all the same.
        if (!(await stands())) throw error;
        logger.error('feature.heal: healing one creature failed', { err: error, campaignId, healed: got.reached });
      }
      written ??= pending;
    }
    // Nobody's hit points were written (a cure alone, temporary hit points, a token that keeps none).
    written ??= await prisma.$transaction(spend);
  } catch (error) {
    if (turn.undo?.()) await resendInitiativeState(io, campaignId);
    if (error instanceof NotSpent) return refuse(error.message);
    throw error;
  }
  // What each creature got may still have to be read: without it, who was named.
  once.acted({ ok: true, total, ...(left !== null && { points: { spent: chosen, left: Math.max(0, left - chosen) } }), healed: patients.flatMap((p) => p.named) });
  if ([...given.values()].some((g) => !g.reached)) warnings.push('Not every creature was healed');
  if (feature.temp) for (const patient of patients) await giveTemporary(io, campaignId, healer, entry.name, feature, patient, feature.points === undefined ? total + (feature.hitDice ? await hitDiceOf(patient) : 0) : patient.points);

  // Told: the healer's sheet, the turn, the roll as a spell's healing, the effects that ended.
  // Read again: a later creature of this use may have been the healer.
  const now = (await prisma.character.findUnique({ where: { id: healerId } })) ?? written;
  await emitCharacterUpdated(campaignId, now, { characterId: healerId, userId: member.userId, tokensChanged: false });
  if (turn.undo) await resendInitiativeState(io, campaignId);
  if (own && feature.cost && feature.action === 'action') await noteSpent(io, campaignId, own.token, costPayerNames(feature.cost));
  if (healsNothing(feature)) await say(io, campaignId, now, entry.name, 'is used', own?.token.visible === false);
  else if (feature.points === undefined || patients.some((p) => p.points > 0)) {
    const replay = [...thrown];
    const { secret, audience, named } = own ? await ownDiceReaders(campaignId, own.token) : { secret: false, audience: undefined, named: true };
    const label = entry.name.slice(0, 100);
    await rollForMember(io, member, {
      expression, kind: 'heal', purpose: named ? `${label} healing` : 'Healing', label: named ? label : 'Healing', characterName: healer.name,
      // `characterId`: with no token, whose reroll rules the log's roll takes; a token says so itself.
      ...(own ? { tokenId: own.token.id, mapId: own.mapId } : { sheetId: healerId, characterId: healerId }), ...(secret && { secret: true }),
    }, undefined, () => replay.shift() ?? Math.random(), undefined, audience);
  }
  if (feature.oncePerTarget) await tellMarks(io, campaignId);
  for (const note of onceNote) await say(io, campaignId, healer, entry.name, note, true);
  if (cured.length > 0) {
    // Sent whether or not anything ended: that it was sent says nothing.
    await sendEffectsState(io, campaignId);
    await clearEffectConditions(ended);
    for (const { patient, over } of cured) {
      for (const { condition } of over.filter((a) => !a.row)) await takeOffCondition(campaignId, { characterId: patient.characterId, tokenId: patient.token?.id ?? '' }, condition);
    }
  }
  for (const [patient, got] of given) {
    // Why it gained nothing, to the GM and its owner, as a spell's healing says it (combatEvents.ts giveHealing).
    const dead = got.dead && patient.characterId ? await prisma.character.findUnique({ where: { id: patient.characterId }, select: { id: true, userId: true } }) : null;
    if (dead) await say(io, campaignId, dead, 'Healing', DEAD_HEALS_NOTHING, own?.token.visible === false);
  }
  await say(io, campaignId, healer, entry.name, patients.map((p) => gmLine(feature, p, given.get(p), cured.find((c) => c.patient === p)?.over.map((a) => a.name))).join('; '), true);

  afterUse(io, campaignId, own ?? { characterId: healerId }, [entry.name], { secret: own?.token.visible === false });

  const spentNow = collectSheetFeatures(sheetAsRead(written.gameSystem, written.data))[data.featureIndex];
  return {
    ok: true, total,
    ...(left !== null && { points: { spent: chosen, left: feature.points === 'pool' && spentNow ? healPointsLeft(feature, spentNow, written.data) ?? 0 : left - chosen } }),
    healed: await toldOf(member, patients, given),
    ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }),
  };
}

/** The inventory with one use of a healer's kit taken. */
function kitSpent(sheet: unknown): ReturnType<typeof spendGear> {
  const { inventory } = (sheet ?? {}) as { inventory?: UseRow[] };
  const rows = Array.isArray(inventory) ? inventory : [];
  const at = rows.findIndex((row) => usedGearOf(row) === 'healersKit' && gearLeft(row) > 0);
  return at < 0 ? { ok: false, error: "No use of a healer's kit left" } : spendGear(rows, at);
}

/** How many Hit Dice a creature has at most: its level, or what its stat block prints ("2d6"). */
async function hitDiceOf({ characterId, token }: Patient): Promise<number> {
  if (!characterId) return Number(/^\s*(\d+)\s*d/i.exec(String(token?.statBlock?.hitDice ?? ''))?.[1] ?? 0);
  return sheetTotalLevel((await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } }))?.data);
}

/** The creatures a request names, each once: two tokens of one character are one creature, and saying so would tell a player they are. */
async function patientsOf(member: HealMember, healerId: string, feature: FeatureHeal, data: FeatureHealRequest, placed: readonly PlacedToken[], atMost: number | undefined): Promise<{ ok: true; patients: Patient[] } | { ok: false; error: string }> {
  const targets = data.targets ?? [{ characterId: healerId }];
  if (feature.to !== 'several' && targets.length > 1) return refuse(feature.gives ? 'That reaches one creature' : 'That heals one creature');
  if (feature.points === undefined && targets.some((t) => t.points !== undefined)) return refuse('That heals what its dice give: there are no points to choose');
  if (targets.some((t) => t.cures) && !feature.cure) return refuse('That ends no disease or poison');
  const sent = member.role === 'GM' ? null : (await seenBy(member.campaignId, [{ userId: member.userId, role: member.role ?? 'PLAYER' }])).get(member.userId)?.tokenIds ?? new Set<string>();
  const patients = new Map<string, Patient>();
  for (const { tokenId, characterId, points = 0, cures = 0 } of targets) {
    const resolved = await resolveTargets(member, [tokenId ? { tokenId } : { characterId: characterId! }]);
    if (!resolved.ok) return resolved;
    const [target] = resolved.targets;
    const character = 'characterId' in target ? target.characterId : null;
    if (feature.to === 'self' && character !== healerId) return refuse(feature.gives ? 'That reaches only its user' : 'That heals only its user');
    if (feature.others && character === healerId) return refuse('That is for another creature, not its user');
    const at = placed.filter((p) => (tokenId ? p.token.id === tokenId : p.token.characterId === character && (!sent || sent.has(p.token.id))));
    const key = character ?? tokenId!;
    const known = patients.get(key) ?? { named: [], token: at[0]?.token ?? null, at: [], characterId: character, points: 0, cures: 0, type: character ? sheetCreatureType((await sheetOf(member.campaignId, { characterId: character }))?.data) : at[0] ? creatureTypeOf(at[0].token) : null };
    patients.set(key, { ...known, at: [...known.at, ...at], named: [...known.named, tokenId ? { tokenId } : { characterId }], points: known.points + points, cures: known.cures + cures });
  }
  if (atMost && patients.size > atMost) return refuse(`That reaches at most ${atMost} ${atMost === 1 ? 'creature' : 'creatures'}`);
  return { ok: true, patients: [...patients.values()] };
}

/** What a player is asked before the use is spent, read only from what they see: a target out of range, or nothing on it to cure. */
async function questions(member: HealMember, feature: FeatureHeal, patients: readonly Patient[], own: PlacedToken | undefined): Promise<{ ok: false; error: string; ask?: 'range' | 'cures' } | null> {
  const map = own && feature.to !== 'self' && feature.feet ? await mapTokens(member.campaignId, own.mapId) : null;
  const reach = feature.feet === 5 ? 'A touch reaches 5 feet' : `It reaches ${feature.feet} feet`;
  for (const { at, characterId } of map ? patients : []) {
    if (at.length === 0 || (characterId && characterId === own!.token.characterId)) continue;
    const here = at.filter((p) => p.mapId === own!.mapId);
    if (here.length === 0) return refuse(`${reach}, and a target is on another map than the healer`, 'range');
    const feet = Math.min(...here.map((p) => tokenDistanceFt(own!.token, p.token, map!)));
    if (feet > feature.feet!) return refuse(`${reach}, and a target is ${feet} feet away`, 'range');
  }
  for (const patient of patients.filter((p) => p.cures > 0 && p.spell === undefined)) {
    const seen = (await ailmentsOf(prisma, member.campaignId, feature, patient)).filter((a) => a.seen).length;
    if (seen < patient.cures) return refuse(Array.isArray(feature.cure) ? `Nothing to be seen makes the character ${feature.cure.join(' or ')}` : 'There is no such number of diseases and poisons to be seen on the target', 'cures');
  }
  return null;
}

/** The spells on a creature as its user reads them: a player none that is hidden, nor any on a creature they are not sent (effects.ts seenBy). */
async function spellsSeen(member: HealMember, feature: FeatureHeal, patient: Patient): Promise<Ailment[]> {
  const spells = await ailmentsOf(prisma, member.campaignId, feature, patient);
  if (member.role === 'GM') return spells;
  const seen = (await seenBy(member.campaignId, [{ userId: member.userId, role: member.role ?? 'PLAYER' }])).get(member.userId);
  const { characterId } = patient;
  const reads = characterId ? seen?.characterIds.has(characterId) === true || !!(await prisma.character.findFirst({ where: { id: characterId, ...playedBy(member.userId) }, select: { id: true } }))
    : !!patient.token && seen?.tokenIds.has(patient.token.id) === true;
  return reads ? spells.filter((s) => s.seen) : [];
}

/** The spell a use ends: the one named, else the first harmful one its user sees; asked back where that is not settled. */
async function spellToEnd(member: HealMember, feature: FeatureHeal, patient: Patient, named: string | undefined): Promise<{ id: string } | (HealAnswer & { ok: false })> {
  const seen = await spellsSeen(member, feature, patient);
  if (named !== undefined) return seen.some((s) => s.row!.id === named) ? { id: named } : refuse('That spell is not on the target any more');
  const harmful = seen.find((s) => s.harms);
  if (harmful) return { id: harmful.row!.id };
  if (seen.length === 0) return refuse('There is no spell to be seen on the target', 'cures');
  return { ok: false, ask: 'spell', error: 'No spell to be seen harms the target: choose the one to end', spells: seen.map((s) => ({ id: s.row!.id, name: s.name })) };
}

/** A harmful spell its user does not see, for a use that goes on all the same. */
const hiddenHarm = async (member: HealMember, feature: FeatureHeal, patient: Patient): Promise<string | undefined> =>
  (await ailmentsOf(prisma, member.campaignId, feature, patient)).find((s) => s.harms)?.row?.id;

/** Whether the feature works on this creature: not on the types it names. The type is the GM's to know. */
const works = (feature: FeatureHeal, { type }: Patient): boolean => !(type && (feature.notOn as readonly string[] | undefined)?.includes(type));

/** Hit points to one creature, written into `got`, with `first` run in the transaction that writes them. */
async function giveTo(io: Server, campaignId: string, feature: FeatureHeal, patient: Patient, points: number, got: Healed, first: (tx: Prisma.TransactionClient) => Promise<void>, revive?: { source: string; penalty?: number }): Promise<void> {
  const { token, characterId } = patient;
  let amount = feature.temp || !works(feature, patient) ? 0 : points;
  if (amount > 0 && feature.atMostHalf) {
    const now = await hitPointsOf(campaignId, token && !characterId ? token : ({ id: token?.id ?? '', characterId } as Token));
    const current = now?.form ? now.form.current : now?.hp.current ?? 0;
    const maximum = now?.form ? now.form.maximum : now?.hp.max ?? 0;
    amount = Math.min(amount, Math.max(0, Math.floor(maximum / 2) - current));
  }
  if (feature.temp || points === 0 || (characterId && amount === 0)) {
    got.reached = true;
    return;
  }
  // The last thing in the transaction: past it only the commit and what is sent are left.
  const write = (gained: number, told: number) => async (tx: Prisma.TransactionClient) => {
    await first(tx);
    Object.assign(got, { gained, told, reached: true });
  };
  if (characterId) {
    const healed = await changeCharacterHitPoints(io, campaignId, characterId, amount, undefined, undefined, false, (tx, { gained, told }) => write(gained, told)(tx), false, undefined, false, revive);
    if (healed && healed.dead) got.dead = true;
  } else {
    // Written and sent with 0 as well: a table that sees no change must not tell an undead from a creature that is full.
    await healToken(io, campaignId, token!.id, amount, (tx, gained) => write(gained, gained)(tx));
  }
  // A sheet or token that keeps no hit points: there was nothing to heal.
  got.reached = true;
}

/**
 * The effect a use gives, on every creature it names. `spend` writes the use in the same transaction. The feature's effect from an
 * earlier use ends as the new one takes force, at once or once the DM accepts it (effects.ts sameSpellRows).
 */
async function giveEffect(io: Server, member: HealMember, healerId: string, feature: string, { name = feature, modifiers, duration, state, single, once, whileRage }: FeatureGives, userTempHp: number, patients: readonly Patient[], spend: WithinApply) {
  const put = await applyEffect(io, member, {
    targets: patients.map(({ named: [first] }) => (first.tokenId ? { tokenId: first.tokenId } : { characterId: first.characterId! })), sourceCharacterId: healerId,
    // Every use is a new one, also a moment after the last: the request's own repeat is caught before (`once`).
    effect: { name, source: { kind: 'feature', name: feature, id: `${whileRage ? (single ? GIVEN_ONLY_IN_RAGE : GIVEN_IN_RAGE) : single ? GIVEN_ONLY : GIVEN}${randomUUID()}` }, modifiers, duration, tone: 'beneficial', ...(state && { inState: { key: state } }), ...(once && { once }), ...(userTempHp > 0 && { userTempHp }) },
  }, spend);
  if (put.ok) await grantEffectTempHp(io, member.campaignId, put.created);
  return put;
}

/** Temporary hit points instead: onto a sheet; a token keeps none of its own here, so the GM is told to. */
async function giveTemporary(io: Server, campaignId: string, healer: Character, name: string, feature: FeatureHeal, patient: Patient, amount: number): Promise<void> {
  if (!works(feature, patient) || amount === 0) return;
  if (patient.characterId) await grantCharacterTemporaryHp(io, campaignId, patient.characterId, amount);
  else await say(io, campaignId, healer, name, `${nameOf(patient)} gains ${amount} temporary hit points (apply it by hand)`, true);
}

// ── Diseases and poisons ──

/** `row` null: the `condition` ticked by hand. */
interface Ailment { row: ActiveEffect | null; name: string; seen: boolean; condition: string; /** A spell that harms who it is on. */ harms?: boolean }

const POISONED = 'poisoned';

/**
 * The diseases and poisons on a creature: an affliction (utils/afflictions.ts), any effect that gives the poisoned condition, and
 * that condition where nothing on the table gives it. Those the table sees first; one only the DM knows of (a hidden effect, an
 * incubation, a condition marked DM only) is not seen, whatever it wrote on the sheet. For a feature that ends conditions
 * (`cure` as a list): the effects that give one of them, and those ticked by hand, in the same order.
 */
async function ailmentsOf(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, feature: FeatureHeal, { token, at, characterId }: Patient): Promise<Ailment[]> {
  const conditions: readonly string[] = Array.isArray(feature.cure) ? feature.cure : [POISONED];
  const rows = (await tx.activeEffect.findMany({
    where: { ...inForce(campaignId), ...(characterId ? { targetCharacterId: characterId } : { targetTokenId: token!.id }) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })).flatMap((row) => { const effect = readEffects([row.effect])?.[0]; return effect ? [{ row, effect, hidden: row.hidden }] : []; });
  // Cleansing Touch: any spell's effect, but one a zone or an aura keeps putting on.
  if (feature.cure === 'spell') {
    return rows.filter(({ effect }) => effect.source.kind === 'spell').map(({ row, effect }) => ({ row, name: effect.name, condition: '', seen: !row.hidden, harms: harmsItsTarget(effect) }));
  }
  const given = (effect: Effect) => effectConditions(effect).filter((c) => conditions.includes(c));
  const found: Ailment[] = rows.filter(({ effect }) => given(effect).length > 0 || (!Array.isArray(feature.cure) && isPoisonOrDisease(effect)))
    .map(({ row, effect }) => ({ row, name: effect.name, condition: given(effect)[0] ?? POISONED, seen: !row.hidden && !readStateId(effect.source.id)?.state.incubating }));
  const byHand = conditions.filter((c) => !rows.some(({ effect }) => effectConditions(effect).includes(c)));
  if (byHand.length > 0) {
    const sheet = characterId ? await tx.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true, gameSystem: true } }) : null;
    const has = (sheet?.gameSystem === 'FIFTH_EDITION' ? sheetConditions(sheet.gameSystem, sheet.data) : token?.conditions ?? []).map((c) => c.trim().toLowerCase());
    const secret = secretConditions(rows, at.flatMap((p) => p.token.hiddenConditions ?? []));
    for (const condition of byHand) if (has.includes(condition)) found.push({ row: null, name: condition[0].toUpperCase() + condition.slice(1), condition, seen: !secret.has(condition) });
  }
  return found.sort((a, b) => Number(b.seen) - Number(a.seen));
}

/** End as many of them as were asked for: the rows in this transaction, the condition ticked by hand after it (`takeOffCondition`). Those ended, for the GM. */
async function endAilments(tx: Prisma.TransactionClient, campaignId: string, feature: FeatureHeal, patient: Patient, ended: EndedRow[]): Promise<Ailment[]> {
  const all = await ailmentsOf(tx, campaignId, feature, patient);
  const over = patient.spell === undefined ? all.slice(0, patient.cures) : all.filter((a) => a.row?.id === patient.spell);
  if (patient.spell && over.length === 0) throw new NotSpent('That spell is not on the target any more');
  const ids = over.flatMap((a) => a.row?.id ?? []);
  if (ids.length > 0) await endRows(tx, { campaignId, id: { in: ids } }, ended);
  return over;
}

// ── What is told ──

const nameOf = ({ token }: Patient): string => (token ? tokenDisplayName(token) : 'the character');

/** Who got what, for the GM alone. */
function gmLine(feature: FeatureHeal, patient: Patient, got: { gained: number; dead?: boolean } | undefined, cured: readonly string[] | undefined): string {
  const said = [
    ...(got && !feature.temp && !healsNothing(feature) && (feature.points === undefined || patient.points > 0) ? [`${got.gained} hit points${got.dead ? ` (${DEAD_HEALS_NOTHING})` : ''}`] : []),
    ...(feature.gives ? [`gets ${feature.gives.name ?? 'its effect'}`] : []),
    ...(cured ? [cured.length > 0 ? `ended ${cured.join(', ')}` : healsNothing(feature) ? 'nothing ended' : 'no disease or poison ended'] : []),
    ...(works(feature, patient) ? [] : [`no effect on ${patient.type === 'undead' ? 'an undead' : 'a construct'}`]),
  ];
  return `${nameOf(patient)}: ${said.join(', ') || 'nothing'}`;
}

/** What each creature gained, to who reads its hit points: the GM all of it, a player as `told` counts it. */
async function toldOf(member: HealMember, patients: readonly Patient[], given: ReadonlyMap<Patient, { gained: number; told: number }>): Promise<HealedTarget[]> {
  const sheets = await prisma.character.findMany({ where: { id: { in: patients.flatMap((p) => p.characterId ?? []) }, campaignId: member.campaignId } });
  const rule = sheets.length > 0 ? await sheetReadRule(member.campaignId, sheets, [member]) : null;
  return patients.flatMap((p) => {
    const got = given.get(p);
    const sheet = sheets.find((s) => s.id === p.characterId);
    const reads = member.role === 'GM' || (sheet ? rule!.hp(member, sheet) : playsToken(member.userId, p.token));
    // Two tokens of one character are told apart by nothing: each has the whole of it.
    return p.named.map((n) => ({ ...n, ...(got && reads && { gained: member.role === 'GM' ? got.gained : got.told }) }));
  });
}
