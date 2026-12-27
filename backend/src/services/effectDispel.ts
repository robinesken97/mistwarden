// Added for Mistwarden on 2026-12-14.
/**
 * Dispel Magic on one spell effect in force (`effect.dispel`): it ends at once
 * where its spell level is at most the slot's, else on an ability check with
 * the caster's spellcasting ability, DC 10 + its level (rules/effects/dispel.ts).
 *
 * - Who: the GM on any row; a player from a character they own, on a row they
 *   are sent (not hidden, not pending) on a creature they may name, as
 *   `effect.apply` lets them name one.
 * - The check: rolled on the server (or thrown by hand: `ask`, then `typed`) from the caster's sheet (its spellcasting
 *   ability's modifier, what effects add to its checks; conditions, exhaustion and load as for every ability check, services/effectClock.ts skillCheck), posted as any roll
 *   is, in the member's name. The GM may cast without a sheet: `checkBonus`
 *   then stands for the modifier. Its DC says the spell's level: only a member told
 *   that level is answered it (memberToldLevel), and the DMs read it in a line of their own.
 * - The slot: with a caster named and the campaign's slotsOnCast on `auto`, the server
 *   spends one slot of exactly `slotLevel` from that sheet (or a pact slot of that level),
 *   or refuses "No level N slot left". It is spent even when the check fails (SRD: the
 *   spell was cast), but not when the effect was already gone: the spend and the delete
 *   are one transaction. In `suggest` and `manual` the player counts by hand: nothing is
 *   spent or refused. The GM may leave the caster out: the DM narrates it, nothing is spent.
 *   `slotSpent`: the caster cast Dispel Magic from the sheet's spell list, which spent the slot; this
 *   dispel is that cast, so nothing more is spent (one charge per cast).
 * - The row ends as `effect.end` ends one: its conditions come off, its
 *   control goes back, its end hook runs.
 */

import type { Character } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { abilityTermOf, formatModifier, spellcastingAbilityKey, spellcastingAbilityModifier, ABILITY_LABELS, type BreakdownTerm } from '../utils/rules/fifthEdition';
import { checkTerms, collectModifiers } from '../utils/rules/effects/evaluate';
import { readEffects, type AbilityKey, type Effect } from '../utils/rules/effects/model';
import { dispelNeed } from '../utils/rules/effects/dispel';
import { ownerStillIn } from '../utils/characterCampaign';
import { slotsOnCastMode, takeSpellSlot } from '../utils/featureSpend';
import { emitCharacterUpdated, sendSystemMessage } from '../websocket/utils';
import type { EffectDispel } from '../validators/effects';
import { rollForMember } from './dice';
import { effectsOn, skillCheck } from './effectClock';
import { placedTokens } from './fogCover';
import { clearEffectConditions } from './effectConditions';
import { memberToldLevel, resendEffects, resolveTargets, termsReadBy, type EffectMember, type EffectOutcome } from './effects';
import { sheetReadByAll } from './sheetHp';
import { castingSheet } from './spellAbility';
import { typedExpression, typedWords, type Asked } from './typedRolls';
import { playsSheet } from '../utils/standIns';

/** Thrown inside a transaction to roll it back. */
class Refused extends Error {}
class DryRun extends Error {}

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** What `effect.dispel` answers: whether the effect ended, and the check where one was rolled; its `dc` only to who is told the spell's level. */
export interface DispelResult { ended: boolean; check?: { dc?: number; total: number; bonus: number } }

/** The caster's check: the ability's modifier and what effects add to its checks; undefined for no spellcasting ability. `applied`: the effects on the caster. */
function casterCheck(sheet: unknown, applied: Effect[]): { bonus: number; ability: AbilityKey; terms: BreakdownTerm[] } | undefined {
  const name = spellcastingAbilityKey((sheet as { spellcasting?: { ability?: unknown } } | null)?.spellcasting?.ability);
  if (!name) return undefined;
  const ability = name.slice(0, 3) as AbilityKey;
  const mods = collectModifiers({ sheet, applied });
  const terms = [abilityTermOf(ability, spellcastingAbilityModifier(sheet)), ...checkTerms(sheet, ability, mods)];
  return { bonus: terms.reduce((t, term) => t + term.amount, 0), ability, terms };
}

export async function dispelEffect(io: Server, member: EffectMember, data: EffectDispel): Promise<EffectOutcome<DispelResult | Asked>> {
  const gm = member.role === 'GM';
  if (member.role === 'SPECTATOR') return refuse('Spectators cannot cast Dispel Magic');
  const row = await prisma.activeEffect.findFirst({ where: { id: data.id, campaignId: member.campaignId } });
  // A player is told the same of a row that is not there and one they are not sent.
  if (!row || (!gm && (row.hidden || row.pending))) return refuse('Effect not found');
  if (row.pending) return refuse('That effect is waiting for the DM: decline it instead');
  const effect = readEffects([row.effect])?.[0];
  if (!effect) return refuse('Effect not found');
  if (effect.source.kind === 'area') return refuse('It ends when the creature leaves the area, or the area ends');

  if (!gm) {
    if (!data.casterCharacterId) return refuse('Name the character who casts it (casterCharacterId)');
    const target = row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: row.targetTokenId ?? '' };
    const seen = await resolveTargets(member, [target]);
    if (!seen.ok) return refuse('Effect not found');
  }
  let caster: { name: string; sheet: unknown; secret: boolean } | null = null;
  if (data.casterCharacterId) {
    const c = await prisma.character.findFirst({ where: { id: data.casterCharacterId, campaignId: member.campaignId }, select: { name: true, data: true, gameSystem: true, userId: true } });
    if (!c) return refuse('Character not found');
    if (!gm && (!playsSheet(member.userId, { id: data.casterCharacterId, userId: c.userId }) || !(await ownerStillIn(c.userId, member.campaignId)))) return refuse('You can only cast it from your own character');
    if (c.gameSystem !== 'FIFTH_EDITION') return refuse('Dispel Magic is for 5E characters');
    // An NPC caster's check names it and its bonus: the GM's alone (services/sheetHp.ts).
    caster = { name: c.name, sheet: sheetAsRead(c.gameSystem, c.data), secret: !(await sheetReadByAll(member.campaignId, { id: data.casterCharacterId, userId: c.userId })) };
  }

  const need = dispelNeed(effect, data.slotLevel, data.spellLevel);
  if ('refused' in need) return refuse(need.refused);
  const told = await memberToldLevel(member, row);
  // What only the DM knows of counts in a roll the DMs alone read.
  const hiddenToo = gm && !!(row.hidden || caster?.secret);
  const applied = data.casterCharacterId ? await effectsOn(member.campaignId, { targetCharacterId: data.casterCharacterId, targetTokenId: null }, hiddenToo) : [];
  const own = caster ? casterCheck(await castingSheet(member.campaignId, caster.sheet, { name: 'Dispel Magic' }), applied) : undefined;
  // Who is not told the level is refused the same whether or not it takes a check.
  if (caster && !own && ('check' in need || !told)) return refuse(`${caster.name} has no spellcasting ability`);
  if ('check' in need) {
    if (!own && data.checkBonus === undefined) return refuse('Name the caster (casterCharacterId), or the check\'s bonus (checkBonus)');
  }
  let expression = `1d20${formatModifier(own?.bonus ?? data.checkBonus ?? 0)}`;
  let floor: Awaited<ReturnType<typeof skillCheck>>['floor'];
  let added: Awaited<ReturnType<typeof skillCheck>>['terms'];
  if (own) {
    // As every ability check: conditions, exhaustion and load, and the dice effects add. The token says whether a source of fear is in sight.
    const token = (await placedTokens(member.campaignId)).find((p) => p.token.characterId === data.casterCharacterId)?.token;
    ({ expression, floor, terms: added } = await skillCheck(member.campaignId, token ?? { id: '', characterId: data.casterCharacterId, conditions: [] }, '', own.ability, expression, hiddenToo, [], !data.ask));
  }
  // Answered whether or not this one takes a check, which the asker may not be told.
  if (data.ask) return { ok: true, expression, floor: floor?.value };

  // Only `auto` spends; in suggest and manual the player counts by hand (no prompt UI for dispel).
  const campaign = await prisma.campaign.findUnique({ where: { id: member.campaignId }, select: { automation: true } });
  const spend = data.casterCharacterId && !data.slotSpent && slotsOnCastMode(campaign?.automation) === 'auto' ? data.casterCharacterId : undefined;

  let check: DispelResult['check'];
  let passed = 'ends' in need;
  if ('check' in need) {
    // Refuse a missing slot before the roll is posted: the same take, rolled back.
    if (spend) {
      const dry = await prisma.$transaction(async (tx) => {
        const slot = await takeSpellSlot(tx, spend, data.slotLevel);
        if (slot.ok) throw new DryRun();
        return slot;
      }).catch((e) => { if (e instanceof DryRun) return undefined; throw e; });
      if (dry && !dry.ok) return refuse(dry.error);
    }
    const bonus = own?.bonus ?? data.checkBonus ?? 0;
    const { typed } = data;
    const rolled = await rollForMember(io, { campaignId: member.campaignId, userId: member.userId, role: member.role }, {
      expression: typed ? typedExpression(typed) : expression,
      terms: own && !typed ? await termsReadBy(member.campaignId, member, { targetCharacterId: data.casterCharacterId!, targetTokenId: null }, [...own.terms, ...(added ?? [])]) : undefined,
      characterName: caster?.name ?? 'Dispel Magic',
      purpose: `Dispel Magic on ${effect.name}${own ? ` (${ABILITY_LABELS[own.ability]})` : ''}${typed ? typedWords(typed) : ''}`,
      kind: 'check',
      ...((row.hidden || caster?.secret) && { secret: true }),
    }, undefined, undefined, undefined, undefined, typed ? undefined : floor);
    if (!rolled.ok) return refuse(rolled.error);
    await sendSystemMessage(member.campaignId, null, { action: 'effect.dispel' }, `Dispel Magic on ${effect.name}: DC ${need.check.dc}`);
    check = { ...(told && { dc: need.check.dc }), total: rolled.roll.result, bonus };
    passed = rolled.roll.result >= need.check.dc;
  }

  // One transaction: the delete (or, for a failed check, a look that the row is still there) first, the slot only if this call
  // is the one that had the effect, so two concurrent dispels spend one slot. A failed check still costs it.
  let taken: { count: number; character?: Character };
  try {
    taken = await prisma.$transaction(async (tx) => {
      const count = passed
        ? (await tx.activeEffect.deleteMany({ where: { id: row.id, campaignId: member.campaignId } })).count
        : await tx.activeEffect.count({ where: { id: row.id, campaignId: member.campaignId } });
      if (!count || !spend) return { count: passed ? count : 0 };
      const slot = await takeSpellSlot(tx, spend, data.slotLevel);
      if (!slot.ok) throw new Refused(slot.error); // rolls the delete back
      return { count: passed ? count : 0, character: slot.character };
    });
  } catch (e) {
    if (e instanceof Refused) return refuse(e.message);
    throw e;
  }
  if (taken.character) await emitCharacterUpdated(member.campaignId, taken.character, { characterId: taken.character.id, userId: member.userId, tokensChanged: false });
  const count = taken.count;
  if (check && !passed) return { ok: true, ended: false, check };

  await resendEffects(member.campaignId, io);
  if (count > 0) await clearEffectConditions([row], { spellOver: true });
  return { ok: true, ended: count > 0, ...(check && { check }) };
}
