// Added for Mistwarden on 2026-12-25.
/**
 * `feature.chance`: one use of a feature that works by chance (utils/rules/effects/chance.ts; SRD 5.1: Divine Intervention), by
 * the character's owner or the GM.
 *
 * - Checked first: the feature, a use left, that it does not rest after an earlier success, and whether the character can act.
 *   A player is refused; the GM is told and goes on, with a use left or without.
 * - The d100 is thrown here. The use is spent whatever it shows, and after a success the character carries the effect that holds
 *   the feature back for its days (chanceRest), written together with the use. Its rounds pass as the campaign lets time pass
 *   (services/effectClock.ts passTime): at a table that never does, the DM ends the effect.
 *   With `automation.effects` manual no effect is put on: the days are said.
 * - The log names the roll with its result and the number it had to stay at or below. A sheet not every member reads rolls in
 *   secret, as does a hidden token's: that number is its class level.
 * - What the feature then does is the DM's to say.
 * - A request sent again with its `requestId` gets the first one's answer.
 */

import type { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { rollDice } from '../utils/dice-parser';
import { collectSheetFeatures } from '../utils/featureEntries';
import { oneUseSpent } from '../utils/featureSpend';
import { toJson } from '../utils/prisma-json';
import { chanceAtMost, chanceRest, featureChanceOf, ROUNDS_PER_DAY } from '../utils/rules/effects/chance';
import { sheetAsRead } from '../legacy/sheetConversion';
import type { FeatureChanceRequest } from '../validators/featureHeal';
import { emitCharacterUpdated } from '../websocket/utils';
import { answeredOnce, type Repeated } from './answeredOnce';
import { slotClaim, takeClaim } from './combatCosts';
import { rollForMember } from './dice';
import { applyEffect, campaignEffectsMode, inForce } from './effects';
import { featureUser, oneUseAtATime, type HealMember } from './featureHeal';
import { NotPaid } from './featureSave';
import { say } from './featureTurn';
import { resendInitiativeState } from './initiative';
import { afterUse } from './moments';
import { sheetReadByAll } from './sheetHp';
import { formOf } from './transform';

export type ChanceAnswer = { ok: true; success: boolean; rolled?: number; atMost: number; warning?: string } | { ok: false; error: string };

const refuse = (error: string) => ({ ok: false as const, error });
const daysText = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;

const once = answeredOnce<ChanceAnswer>();
export const chanceByFeature = (io: Server, member: HealMember, character: Character, data: FeatureChanceRequest): Promise<ChanceAnswer & Repeated> =>
  once(member, data.requestId, () => oneUseAtATime(member.campaignId, async () => {
    // As it is when its turn comes: a use before it may have spent the last one.
    const now = await prisma.character.findUnique({ where: { id: character.id } });
    return now ? roll(io, member, now, data) : refuse('This character is gone');
  }));

/** The days a feature still rests after a success, rounded up; 0 where it does not. */
async function daysLeft(campaignId: string, characterId: string, effectName: string): Promise<number> {
  const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: characterId, effect: { path: ['name'], equals: effectName } }, select: { remainingRounds: true } });
  return Math.max(0, ...rows.map((r) => Math.ceil((r.remainingRounds ?? 1) / ROUNDS_PER_DAY)));
}

async function roll(io: Server, member: HealMember, character: Character, data: FeatureChanceRequest): Promise<ChanceAnswer> {
  const { campaignId } = member;
  const gm = member.role === 'GM';
  const sheet = sheetAsRead(character.gameSystem, character.data);
  const entry = collectSheetFeatures(sheet)[data.featureIndex];
  if (entry?.name !== data.featureName) return refuse(`The features changed meanwhile: ${data.featureName} is no longer there`);
  const chance = featureChanceOf(sheet, entry);
  const atMost = chance ? chanceAtMost(chance, sheet) : 0;
  if (!chance || atMost < 1) return refuse(`${entry.name} is not used by a roll`);
  if (formOf(sheet)?.mind === 'form') return refuse('A creature in that form does not have its own features');
  const user = await featureUser(member, character.id);
  if (!user.ok) return user;
  const { own, settings, warnings } = user;

  const name = entry.name.slice(0, 100);
  const rest = chanceRest(name, chance.restDays ?? 0);
  /** The sheet after the use, or why there is none. */
  const used = (now: Record<string, unknown>): Record<string, unknown> | string => {
    const features = collectSheetFeatures(now);
    if (features[data.featureIndex]?.name !== entry.name) return `The features changed meanwhile: ${entry.name} is no longer there`;
    const spent = oneUseSpent(features[data.featureIndex]);
    if (typeof spent === 'string') return spent;
    const { features: _templates, ...others } = now;
    return { ...others, featuresAndTraits: features.map((f, i) => (i === data.featureIndex ? spent : f)) };
  };
  const resting = await daysLeft(campaignId, character.id, rest.name);
  const could = resting > 0 ? `${name} helped already: ${daysText(resting)} until it can be used again` : used(sheet as Record<string, unknown>);
  if (typeof could === 'string') {
    if (!gm) return refuse(could);
    warnings.push(could);
  }

  const claim = own && slotClaim(member.role, character.gameSystem, settings, chance.action, data.spend);
  const turn = claim ? takeClaim(campaignId, own.token.id, `chance:${data.requestId}`, claim) : { ok: true as const, warnings: [], undo: null };
  if (!turn.ok) return turn;
  warnings.push(...turn.warnings);

  // Thrown now and logged once the use is written, so a refused one leaves no roll.
  const thrown: number[] = [];
  const rolled = atMost >= 100 ? undefined : rollDice('1d100', () => { const n = Math.random(); thrown.push(n); return n; }).total;
  const success = rolled === undefined || rolled <= atMost;
  const rests = success && !!chance.restDays && typeof could !== 'string';
  const byHand = rests && (await campaignEffectsMode(campaignId)) === 'manual';
  const written: { sheet?: Character } = {};
  /** The use, on the sheet read afresh under its lock: two at once spend one. */
  const spend = async (tx: Prisma.TransactionClient): Promise<void> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${character.id} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id: character.id } });
    const after = used(sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, unknown>);
    if (typeof after === 'string') {
      if (gm) return;
      throw new NotPaid(after);
    }
    written.sheet = await tx.character.update({ where: { id: character.id }, data: { data: toJson(after) } });
  };
  try {
    // After a success the effect that holds it back goes on in the same transaction.
    const put = rests && !byHand
      ? await applyEffect(io, { campaignId, userId: member.userId, role: 'GM' }, { targets: [{ characterId: character.id }], effect: rest, sourceCharacterId: character.id }, spend)
      : null;
    if (put && !put.ok) warnings.push(`It cannot be used again for ${daysText(chance.restDays!)}, which could not be kept: ${put.error}`);
    if (!put?.ok) await prisma.$transaction(spend);
  } catch (error) {
    if (turn.undo?.()) await resendInitiativeState(io, campaignId);
    if (error instanceof NotPaid) return refuse(error.message);
    throw error;
  }

  const answer = { ok: true as const, success, ...(rolled !== undefined && { rolled }), atMost, ...(warnings.length > 0 && { warning: warnings.map((w) => w.replace(/\.$/, '')).join('. ') }) };
  once.acted(answer);
  if (written.sheet) await emitCharacterUpdated(campaignId, written.sheet, { characterId: character.id, userId: member.userId, tokensChanged: false });
  if (turn.undo) await resendInitiativeState(io, campaignId);
  if (rolled !== undefined) {
    const secret = own?.token.visible === false || !(await sheetReadByAll(campaignId, character));
    await rollForMember(io, member, {
      expression: '1d100', kind: 'custom', label: name, purpose: `${name}, ${atMost} or lower: ${success ? 'success' : 'no success'}`, characterName: character.name, sheetId: character.id,
      ...(own && { tokenId: own.token.id, mapId: own.mapId }), ...(secret && { secret: true }),
    }, undefined, () => thrown.shift() ?? Math.random());
  }
  if (success) await say(io, campaignId, character, name, `succeeds. The DM says what happens${byHand ? `. It cannot be used again for ${daysText(chance.restDays!)}` : ''}`);
  afterUse(io, campaignId, own ?? { characterId: character.id }, [entry.name], { secret: own?.token.visible === false });
  return answer;
}
