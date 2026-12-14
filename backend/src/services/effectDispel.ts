// Added for Mistwarden on 2026-12-14.
/**
 * Dispel Magic on one spell effect in force (`effect.dispel`): it ends at once
 * where its spell level is at most the slot's, else on an ability check with
 * the caster's spellcasting ability, DC 10 + its level (rules/effects/dispel.ts).
 *
 * - Who: the GM on any row; a player from a character they own, on a row they
 *   are sent (not hidden, not pending) on a creature they may name, as
 *   `effect.apply` lets them name one.
 * - The check: rolled on the server from the caster's sheet (its spellcasting
 *   ability's modifier, what effects add to its checks), posted as any roll
 *   is, in the member's name. The GM may cast without a sheet: `checkBonus`
 *   then stands for the modifier.
 * - The slot: with a caster named, the server spends one slot of exactly `slotLevel` from
 *   that sheet (or a pact slot of that level), or refuses "No level N slot left". It is
 *   spent even when the check fails (SRD: the spell was cast). The GM may leave the caster
 *   out: the DM narrates it, nothing is spent.
 * - The row ends as `effect.end` ends one: its conditions come off, its
 *   control goes back, its end hook runs.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { formatModifier, spellcastingAbilityKey, spellcastingAbilityModifier, ABILITY_LABELS } from '../utils/rules/fifthEdition';
import { checkTerms, collectModifiers, rollDiceExpression, rollDiceTerms } from '../utils/rules/effects/evaluate';
import { readEffects, type AbilityKey } from '../utils/rules/effects/model';
import { dispelNeed } from '../utils/rules/effects/dispel';
import { ownerStillIn } from '../utils/characterCampaign';
import { takeSpellSlot } from '../utils/featureSpend';
import { emitCharacterUpdated } from '../websocket/utils';
import type { EffectDispel } from '../validators/effects';
import { rollForMember } from './dice';
import { clearEffectConditions } from './effectConditions';
import { resendEffects, resolveTargets, type EffectMember, type EffectOutcome } from './effects';

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** What `effect.dispel` answers: whether the effect ended, and the check where one was rolled. */
export interface DispelResult { ended: boolean; check?: { dc: number; total: number; bonus: number } }

/** The caster's check: the ability's modifier and what effects add to its checks, and the dice they add; undefined for no spellcasting ability. */
function casterCheck(sheet: unknown): { bonus: number; dice: string; ability: AbilityKey } | undefined {
  const name = spellcastingAbilityKey((sheet as { spellcasting?: { ability?: unknown } } | null)?.spellcasting?.ability);
  if (!name) return undefined;
  const ability = name.slice(0, 3) as AbilityKey;
  const mods = collectModifiers({ sheet });
  const bonus = spellcastingAbilityModifier(sheet) + checkTerms(sheet, ability, mods).reduce((t, term) => t + term.amount, 0);
  return { bonus, dice: rollDiceExpression(rollDiceTerms([`check.${ability}`, 'check.all'], mods, sheet)), ability };
}

export async function dispelEffect(io: Server, member: EffectMember, data: EffectDispel): Promise<EffectOutcome<DispelResult>> {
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
  let caster: { name: string; sheet: unknown } | null = null;
  if (data.casterCharacterId) {
    const c = await prisma.character.findFirst({ where: { id: data.casterCharacterId, campaignId: member.campaignId }, select: { name: true, data: true, gameSystem: true, userId: true } });
    if (!c) return refuse('Character not found');
    if (!gm && (c.userId !== member.userId || !(await ownerStillIn(c.userId, member.campaignId)))) return refuse('You can only cast it from your own character');
    if (c.gameSystem !== 'FIFTH_EDITION') return refuse('Dispel Magic is for 5E characters');
    caster = { name: c.name, sheet: sheetAsRead(c.gameSystem, c.data) };
  }

  const need = dispelNeed(effect, data.slotLevel, data.spellLevel);
  if ('refused' in need) return refuse(need.refused);
  const own = 'check' in need && caster ? casterCheck(caster.sheet) : undefined;
  if ('check' in need) {
    if (caster && !own) return refuse(`${caster.name} has no spellcasting ability`);
    if (!own && data.checkBonus === undefined) return refuse('Name the caster (casterCharacterId), or the check\'s bonus (checkBonus)');
  }

  // The caster's slot goes first, in the one write that ends the row where no check stands in the way; a check that fails still cost it.
  const taken = await prisma.$transaction(async (tx) => {
    const slot = data.casterCharacterId ? await takeSpellSlot(tx, data.casterCharacterId, data.slotLevel) : undefined;
    if (slot && !slot.ok) return slot;
    const removed = 'ends' in need ? await tx.activeEffect.deleteMany({ where: { id: row.id, campaignId: member.campaignId } }) : undefined;
    return { ok: true as const, character: slot?.character, count: removed?.count };
  });
  if (!taken.ok) return refuse(taken.error);
  if (taken.character) await emitCharacterUpdated(member.campaignId, taken.character, { characterId: taken.character.id, userId: member.userId, tokensChanged: false });

  let check: DispelResult['check'];
  let count = taken.count ?? 0;
  if ('check' in need) {
    const bonus = own?.bonus ?? data.checkBonus ?? 0;
    const rolled = await rollForMember(io, { campaignId: member.campaignId, userId: member.userId, role: member.role }, {
      expression: `1d20${own?.dice ?? ''}${formatModifier(bonus)}`,
      characterName: caster?.name ?? 'Dispel Magic',
      purpose: `Dispel Magic on ${effect.name}${own ? ` (${ABILITY_LABELS[own.ability]})` : ''}`,
      kind: 'check',
      label: `DC ${need.check.dc}`,
      ...(row.hidden && { secret: true }),
    });
    if (!rolled.ok) return refuse(rolled.error);
    check = { dc: need.check.dc, total: rolled.roll.result, bonus };
    if (rolled.roll.result < need.check.dc) return { ok: true, ended: false, check };
    count = (await prisma.activeEffect.deleteMany({ where: { id: row.id, campaignId: member.campaignId } })).count;
  }

  await resendEffects(member.campaignId, io);
  if (count > 0) await clearEffectConditions([row]);
  return { ok: true, ended: count > 0, ...(check && { check }) };
}
