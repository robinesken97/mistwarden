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
 * - Out of range, or nothing to cure in sight: a player is asked back (`ask`) and sends `anyway`; the GM is warned.
 * - A request sent again with its `requestId` gets the first one's answer.
 *   shortcut: the answers are kept in memory, so one sent again after a restart heals again.
 *   shortcut: a creature's room up to half of its maximum is read just before it is healed, not under the same lock.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect, Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { isPoisonOrDisease, readStateId } from '../utils/afflictions';
import { rollDice } from '../utils/dice-parser';
import { collectSheetFeatures } from '../utils/featureEntries';
import { readTokens, toJson } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { featureHealOf, healExpression, healPointsLeft, healSpent } from '../utils/rules/effects/heal';
import { readEffects, type FeatureHeal } from '../utils/rules/effects/model';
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
import { slotClaim, takeClaim } from './combatCosts';
import { hitPointsOf } from './combatEvents';
import { rollForMember } from './dice';
import { clearEffectConditions, effectConditions, takeOffCondition, type EndedRow } from './effectConditions';
import { endRows, inForce, resolveTargets, sendEffectsState } from './effects';
import { say } from './featureTurn';
import { resendInitiativeState } from './initiative';
import { sheetReadRule } from './sheetHp';
import { formOf } from './transform';
import { campaignSettings, incapacitatedRefusal, mapTokens, surpriseRefusal } from './turnEconomy';

export interface HealMember { campaignId: string; userId: string; role: string | undefined }
/** What each creature named got, in the order named; `gained` only where the sender reads its hit points. */
export interface HealedTarget { tokenId?: string; characterId?: string; gained?: number }
export type HealAnswer =
  | { ok: true; total: number; points?: { spent: number; left: number }; healed: HealedTarget[]; warning?: string }
  | { ok: false; error: string; ask?: 'range' | 'cures' };

const refuse = (error: string, ask?: 'range' | 'cures') => ({ ok: false as const, error, ...(ask && { ask }) });

/** One creature healed: its token where one was named, its character where it has one. */
interface Patient { named: Array<{ tokenId?: string; characterId?: string }>; token: Token | null; characterId: string | null; points: number; cures: number }

type PlacedToken = { token: Token; mapId: string };
/** Every token of the campaign's maps, those of the map shown first. */
async function placedTokens(campaignId: string): Promise<PlacedToken[]> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, maps: { select: { id: true, tokens: true } } } });
  return (campaign?.maps ?? []).sort((a, b) => Number(b.id === campaign!.currentMapId) - Number(a.id === campaign!.currentMapId))
    .flatMap((m) => readTokens(m.tokens).map((token) => ({ token, mapId: m.id })));
}

const answers = new Map<string, Promise<HealAnswer>>();
const ANSWER_TTL_MS = 10 * 60 * 1000;
const ANSWERS_MAX = 5000;
/** One healing at a time per campaign: two healers who heal each other never wait for each other's sheet. */
const queues = new Map<string, Promise<unknown>>();

export async function healByFeature(io: Server, member: HealMember, character: Character, data: FeatureHealRequest): Promise<HealAnswer> {
  const key = JSON.stringify([member.campaignId, member.userId, data.requestId]);
  const before = answers.get(key);
  if (before) return before;
  const run = () => heal(io, member, character.id, data);
  const answer = (queues.get(member.campaignId) ?? Promise.resolve()).then(run, run);
  const queued = answer.catch(() => undefined);
  queues.set(member.campaignId, queued);
  void queued.then(() => { if (queues.get(member.campaignId) === queued) queues.delete(member.campaignId); });
  if (answers.size >= ANSWERS_MAX) answers.delete(answers.keys().next().value!);
  answers.set(key, answer);
  const forget = () => { if (answers.get(key) === answer) answers.delete(key); };
  void answer.then((a) => (a.ok ? void setTimeout(forget, ANSWER_TTL_MS).unref() : forget()), forget);
  return answer;
}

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

  // Who heals, on the map, and whether it can act: refused as an action is (turnEconomy.ts).
  const placed = await placedTokens(campaignId);
  const fight = getState(campaignId);
  const combatant = fight.active ? fight.combatants.find((c) => placed.some((p) => p.token.id === c.tokenId && p.token.characterId === healerId)) : undefined;
  const own = placed.find((p) => (combatant ? p.token.id === combatant.tokenId : p.token.characterId === healerId));
  const settings = await campaignSettings(campaignId);
  const surprised = surpriseRefusal(combatant, settings.rules, 'act');
  if (surprised && !gm) return refuse(surprised);
  const { refusal, warning: unable } = await incapacitatedRefusal(campaignId, member.role, own?.token ?? { id: '', characterId: healerId, conditions: [] });
  if (refusal) return refuse(refusal);
  const warnings = [surprised, unable].filter((w): w is string => !!w);

  const found = await patientsOf(member, healerId, feature, data, placed);
  if (!found.ok) return found;
  const { patients } = found;

  // How much: the points chosen, or what the dice give.
  const left = healPointsLeft(feature, entry, sheet);
  const chosen = patients.reduce((sum, p) => sum + p.points + p.cures * (feature.cure ?? 0), 0);
  if (left !== null && chosen < 1) return refuse('Choose how many points to give');
  const could = healSpent(features, data.featureIndex, feature, chosen, sheet);
  if ('problem' in could) return refuse(could.problem);

  const asked = await questions(member, feature, patients, own);
  if (asked && !gm && !data.anyway) return asked;
  if (asked && gm) warnings.push(asked.error);

  // The action, in one synchronous step with its check; given back below where nothing was healed.
  const claim = own && slotClaim(member.role, healer.gameSystem, settings, feature.action, data.spend);
  const turn = claim ? takeClaim(campaignId, own.token.id, data.requestId, claim) : { ok: true as const, warnings: [], undo: null };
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
  let cured: Array<{ patient: Patient; names: string[] }> = [];
  /** The use, and the diseases and poisons it ends, in the transaction that heals first. */
  const spend = async (tx: Prisma.TransactionClient): Promise<Character> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${healerId} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id: healerId } });
    const now = sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>;
    const listed = collectSheetFeatures(now);
    if (listed[data.featureIndex]?.name !== entry.name) throw new NotSpent(`The features changed meanwhile: ${entry.name} is no longer there`);
    const after = healSpent(listed, data.featureIndex, feature, chosen, now);
    if ('problem' in after) throw new NotSpent(after.problem);
    ended.length = 0;
    cured = [];
    for (const patient of patients) if (patient.cures > 0) cured.push({ patient, names: works(feature, patient) ? await endAilments(tx, campaignId, patient, ended) : [] });
    const { features: _templates, ...rest } = now;
    return tx.character.update({ where: { id: healerId }, data: { data: toJson({ ...rest, featuresAndTraits: after.features }) } });
  };

  const given = new Map<Patient, { gained: number; told: number; dead?: boolean }>();
  try {
    total = Math.max(0, rollDice(expression, () => { const n = Math.random(); thrown.push(n); return n; }).total);
    for (const patient of patients) {
      const amount = feature.points === undefined ? total : patient.points;
      const first = async (tx: Prisma.TransactionClient) => { if (!written) pending = await spend(tx); };
      given.set(patient, await giveTo(io, campaignId, feature, patient, amount, first));
      written ??= pending;
    }
    // Nobody's hit points were written (a cure alone, temporary hit points, a token that keeps none).
    written ??= await prisma.$transaction(spend);
  } catch (error) {
    // Healed and then a send failed: the use stands, as the hit points do.
    const kept = pending as Character | null;
    if (!written && kept && (await prisma.character.findUnique({ where: { id: healerId }, select: { updatedAt: true } }))!.updatedAt >= kept.updatedAt) written = kept;
    if (!written) {
      if (turn.undo?.()) await resendInitiativeState(io, campaignId);
      if (error instanceof NotSpent) return refuse(error.message);
      throw error;
    }
    logger.error('feature.heal: a creature was not healed', { err: error, campaignId });
    warnings.push('Not every creature was healed');
    total = chosen;
  }
  if (feature.temp) for (const patient of patients) await giveTemporary(io, campaignId, healer, entry.name, feature, patient, feature.points === undefined ? total : patient.points);

  // Told: the healer's sheet, the turn, the roll as a spell's healing, the effects that ended.
  await emitCharacterUpdated(campaignId, written, { characterId: healerId, userId: member.userId, tokensChanged: false });
  if (turn.undo) await resendInitiativeState(io, campaignId);
  if (feature.points === undefined || patients.some((p) => p.points > 0)) {
    const replay = [...thrown];
    await rollForMember(io, member, {
      expression, kind: 'heal', purpose: `${entry.name.slice(0, 100)} healing`, label: entry.name.slice(0, 100), characterName: healer.name,
      ...(own ? { tokenId: own.token.id, mapId: own.mapId } : { sheetId: healerId }), ...(own?.token.visible === false && { secret: true }),
    }, undefined, () => replay.shift() ?? Math.random());
  }
  if (cured.length > 0) {
    // Sent whether or not anything ended: that it was sent says nothing.
    await sendEffectsState(io, campaignId);
    await clearEffectConditions(ended);
    for (const { patient, names } of cured) {
      if (works(feature, patient) && names.length < patient.cures && (await byHandPoison(campaignId, patient))) names.push('Poisoned');
    }
  }
  await say(io, campaignId, healer, entry.name, patients.map((p) => gmLine(feature, p, given.get(p), cured.find((c) => c.patient === p)?.names)).join('; '), true);

  const spentNow = collectSheetFeatures(sheetAsRead(written.gameSystem, written.data))[data.featureIndex];
  return {
    ok: true, total,
    ...(left !== null && { points: { spent: chosen, left: feature.points === 'pool' && spentNow ? healPointsLeft(feature, spentNow, written.data) ?? 0 : left - chosen } }),
    healed: await toldOf(member, patients, given),
    ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }),
  };
}

/** The creatures a request names, each once: two tokens of one character are one creature, and saying so would tell a player they are. */
async function patientsOf(member: HealMember, healerId: string, feature: FeatureHeal, data: FeatureHealRequest, placed: readonly PlacedToken[]): Promise<{ ok: true; patients: Patient[] } | { ok: false; error: string }> {
  const targets = data.targets ?? [{ characterId: healerId }];
  if (feature.to !== 'several' && targets.length > 1) return refuse('That heals one creature');
  if (feature.points === undefined && targets.some((t) => t.points !== undefined)) return refuse('That heals what its dice give: there are no points to choose');
  if (targets.some((t) => t.cures) && !feature.cure) return refuse('That ends no disease or poison');
  const patients = new Map<string, Patient>();
  for (const { tokenId, characterId, points = 0, cures = 0 } of targets) {
    const resolved = await resolveTargets(member, [tokenId ? { tokenId } : { characterId: characterId! }]);
    if (!resolved.ok) return resolved;
    const [target] = resolved.targets;
    const character = 'characterId' in target ? target.characterId : null;
    if (feature.to === 'self' && character !== healerId) return refuse('That heals only its user');
    const token = placed.find((p) => (tokenId ? p.token.id === tokenId : p.token.characterId === character))?.token ?? null;
    const key = character ?? tokenId!;
    const known = patients.get(key) ?? { named: [], token, characterId: character, points: 0, cures: 0 };
    patients.set(key, { ...known, named: [...known.named, tokenId ? { tokenId } : { characterId }], points: known.points + points, cures: known.cures + cures });
  }
  return { ok: true, patients: [...patients.values()] };
}

/** What a player is asked before the use is spent, read only from what they see: a target out of range, or nothing on it to cure. */
async function questions(member: HealMember, feature: FeatureHeal, patients: readonly Patient[], own: PlacedToken | undefined): Promise<{ ok: false; error: string; ask?: 'range' | 'cures' } | null> {
  const map = own && feature.to !== 'self' && feature.feet ? await mapTokens(member.campaignId, own.mapId) : null;
  for (const { token } of patients) {
    const there = map?.tokens.find((t) => t.id === token?.id);
    if (!map || !there || there.id === own!.token.id || there.characterId === own!.token.characterId && !!there.characterId) continue;
    const feet = tokenDistanceFt(own!.token, there, map);
    if (feet > feature.feet!) return refuse(`${feature.feet === 5 ? 'A touch reaches 5' : `It reaches ${feature.feet}`} feet, and a target is ${feet} feet away`, 'range');
  }
  for (const patient of patients.filter((p) => p.cures > 0)) {
    const seen = (await ailmentsOf(prisma, member.campaignId, patient)).filter((a) => a.seen).length;
    const poisoned = await poisonedOf(member.campaignId, patient);
    if (Math.max(seen, poisoned ? 1 : 0) < patient.cures) return refuse('There is no such number of diseases and poisons to be seen on the target', 'cures');
  }
  return null;
}

/** Whether the feature works on this creature: not on the types it names. The type is the GM's to know. */
const works = (feature: FeatureHeal, { token, characterId }: Patient): boolean => {
  const type = !characterId && token ? creatureTypeOf(token) : null;
  return !(type && (feature.notOn as readonly string[] | undefined)?.includes(type));
};

/** Hit points to one creature, `first` run in the transaction that writes them. */
async function giveTo(io: Server, campaignId: string, feature: FeatureHeal, patient: Patient, points: number, first: (tx: Prisma.TransactionClient) => Promise<void>): Promise<{ gained: number; told: number; dead?: boolean }> {
  const { token, characterId } = patient;
  const got = { gained: 0, told: 0 };
  if (feature.temp || points === 0) return got;
  let amount = works(feature, patient) ? points : 0;
  if (amount > 0 && feature.atMostHalf) {
    const now = await hitPointsOf(campaignId, token && !characterId ? token : ({ id: token?.id ?? '', characterId } as Token));
    const current = now?.form ? now.form.current : now?.hp.current ?? 0;
    const maximum = now?.form ? now.form.maximum : now?.hp.max ?? 0;
    amount = Math.min(amount, Math.max(0, Math.floor(maximum / 2) - current));
  }
  if (characterId) {
    if (amount === 0) return got;
    const healed = await changeCharacterHitPoints(io, campaignId, characterId, amount, undefined, undefined, false, async (tx, { gained, told }) => {
      Object.assign(got, { gained, told });
      await first(tx);
    });
    return { ...got, ...(healed && healed.dead && { dead: true }) };
  }
  // Written and sent with 0 as well: a table that sees no change must not tell an undead from a creature that is full.
  await healToken(io, campaignId, token!.id, amount, async (tx, gained) => {
    Object.assign(got, { gained, told: gained });
    await first(tx);
  });
  return got;
}

/** Temporary hit points instead: onto a sheet; a token keeps none of its own here, so the GM is told to. */
async function giveTemporary(io: Server, campaignId: string, healer: Character, name: string, feature: FeatureHeal, patient: Patient, amount: number): Promise<void> {
  if (!works(feature, patient) || amount === 0) return;
  if (patient.characterId) await grantCharacterTemporaryHp(io, campaignId, patient.characterId, amount);
  else await say(io, campaignId, healer, name, `${nameOf(patient)} gains ${amount} temporary hit points (apply it by hand)`, true);
}

// ── Diseases and poisons ──

interface Ailment { row: ActiveEffect; name: string; seen: boolean }

/** The diseases and poisons on a creature: an affliction (utils/afflictions.ts), or any effect that gives the poisoned condition. Those the table sees first. */
async function ailmentsOf(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, { token, characterId }: Patient): Promise<Ailment[]> {
  const rows = await tx.activeEffect.findMany({
    where: { ...inForce(campaignId), ...(characterId ? { targetCharacterId: characterId } : { targetTokenId: token!.id }) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.flatMap((row) => {
    const effect = readEffects([row.effect])?.[0];
    if (!effect || !(isPoisonOrDisease(effect) || effectConditions(effect).includes('poisoned'))) return [];
    return [{ row, name: effect.name, seen: !row.hidden && !readStateId(effect.source.id)?.state.incubating }];
  }).sort((a, b) => Number(b.seen) - Number(a.seen));
}

/** End as many of them as were asked for, and their names, for the GM. */
async function endAilments(tx: Prisma.TransactionClient, campaignId: string, patient: Patient, ended: EndedRow[]): Promise<string[]> {
  const over = (await ailmentsOf(tx, campaignId, patient)).slice(0, patient.cures);
  if (over.length > 0) await endRows(tx, { campaignId, id: { in: over.map((a) => a.row.id) } }, ended);
  return over.map((a) => a.name);
}

/** Whether the table sees the creature poisoned, by hand or by an effect. */
async function poisonedOf(campaignId: string, { token, characterId }: Patient): Promise<boolean> {
  const has = (list: unknown) => Array.isArray(list) && list.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'poisoned');
  if (has(token?.hiddenConditions)) return false;
  if (has(token?.conditions)) return true;
  if (!characterId) return false;
  const sheet = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true } });
  return has((sheet?.data as { conditions?: unknown } | null)?.conditions);
}

/** The poisoned condition nothing on the table gives, ticked by hand: taken off, and whether it was there. */
async function byHandPoison(campaignId: string, patient: Patient): Promise<boolean> {
  const { token, characterId } = patient;
  const fresh = token ? (await placedTokens(campaignId)).find((p) => p.token.id === token.id)?.token ?? token : null;
  const has = (list: unknown) => Array.isArray(list) && list.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'poisoned');
  const sheet = characterId ? await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { data: true } }) : null;
  if (!has(fresh?.conditions) && !has((sheet?.data as { conditions?: unknown } | null)?.conditions)) return false;
  // Another effect still gives it: that poison was not among those the points were spent on.
  if ((await ailmentsOf(prisma, campaignId, patient)).some((a) => effectConditions(readEffects([a.row.effect])?.[0]).includes('poisoned'))) return false;
  await takeOffCondition(campaignId, { characterId, tokenId: token?.id ?? '' }, 'poisoned');
  return true;
}

// ── What is told ──

const nameOf = ({ token }: Patient): string => (token ? tokenDisplayName(token) : 'the character');

/** Who got what, for the GM alone. */
function gmLine(feature: FeatureHeal, patient: Patient, got: { gained: number; dead?: boolean } | undefined, cured: readonly string[] | undefined): string {
  const said = [
    ...(got && !feature.temp && (feature.points === undefined || patient.points > 0) ? [`${got.gained} hit points${got.dead ? ` (${DEAD_HEALS_NOTHING})` : ''}`] : []),
    ...(cured ? [cured.length > 0 ? `ended ${cured.join(', ')}` : 'no disease or poison ended'] : []),
    ...(works(feature, patient) ? [] : [`no effect on ${creatureTypeOf(patient.token!) === 'undead' ? 'an undead' : 'a construct'}`]),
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
    const reads = member.role === 'GM' || (sheet ? rule!.hp(member, sheet) : p.token?.controlledBy === member.userId);
    // Two tokens of one character are told apart by nothing: each has the whole of it.
    return p.named.map((n) => ({ ...n, ...(got && reads && { gained: member.role === 'GM' ? got.gained : got.told }) }));
  });
}

/** Forget the answers kept (tests). */
export function clearHealAnswers(): void {
  answers.clear();
}
