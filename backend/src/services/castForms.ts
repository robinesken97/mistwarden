// Added for Mistwarden on 2026-12-26.
/**
 * A transforming spell cast at the table (SRD 5.1: Polymorph, True Polymorph,
 * Shapechange, Animal Shapes; rules/transform.ts SRD_TRANSFORM_SPELLS). The
 * cast is a combat event as any other: its saves, its reactions, the GM's
 * apply. What it takes hold of then waits for its new form (`awaitsForm` of the
 * applied event), which is chosen here and started through
 * services/transform.ts turnCharacter, or turnToken for a creature with a stat
 * block and no sheet.
 *
 * Who chooses: the GM, or whoever controls the caster's token, for a target
 * they are sent. Never the one affected. Everyone else, and every wrong or
 * past cast, gets the one answer NOT_YOURS: it does not say what stands
 * there. A chooser who does not read the target's sheet is not told what the
 * list is limited to, nor why a creature is refused; the list itself is the
 * server's.
 *
 * A target that cannot take any form (its token gone, in a form already, at 0
 * hit points) waits no more, so that it never stands before the others of its
 * cast; one whose chosen creature is refused goes on waiting.
 *
 * The form is held by the caster's concentration, a sheet's or a stat
 * block's, so a cast whose concentration is over, or that was cast again
 * since, turns nobody any more.
 */

import type { Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { CombatConsequence, CombatEvent, CombatTarget } from '../utils/rules/effects/combatEvent';
import { formRefusal, spellRule, transformSpell, type TransformRule, type TransformSpell } from '../utils/rules/transform';
import { parseChallengeRating } from '../utils/rules/fifthEdition';
import { objectOf } from '../utils/rules/worldRules';
import { mappingName } from '../utils/rules/effects/resync';
import { toJson } from '../utils/prisma-json';
import { traitNamed } from '../utils/creatureForms';
import { spellcastingOf } from '../utils/creatureSpells';
import type { Token } from '../websocket/shared';
// Cycles (combatEvents.ts reaches this file), used at call time only.
import { castAgainSince, concentratesOn, creatureStillHolds, endCasterConcentration, eventTokens, hitPointsOf, oneAtATime, readEvent, sendCombatEvent, sheetOf } from './combatEvents';
import { isStatBlockCreature, mapOfToken } from './creatureCombat';
import { concentrationModeOf } from './creatureConcentration';
import { seenBy } from './effects';
import { tellGms } from './falls';
import { canControlToken } from './permissions';
import { sheetReadRule } from './sheetHp';
import { endTokenFormsWithoutRow, libraryCreature, optionsFor, titleOf, turnCharacter, turnToken, type FormLimit, type FormMember, type FormOption, type FormOutcome, type FormPlan } from './transform';
import { campaignSettings } from './turnEconomy';

export interface WaitingCast { eventId: string; tokenId: string }

const NOT_YOURS = 'That form is not yours to choose';
/** For a chooser who is not told why; the DM is. */
const NO_FORM = 'It cannot take a form now';
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const isOpen = (c: CombatConsequence) => c.kind === 'effect' && c.status === 'proposed';

/** Why a spell that "has no effect on a shapechanger or a creature with 0 hit points" asks no save of this creature; null where it does. */
export async function transformLeftOut(campaignId: string, token: Token): Promise<CombatTarget['leftOut'] | null> {
  const sheet = rec((await sheetOf(campaignId, token))?.data);
  const listed = Array.isArray(sheet.featuresAndTraits) ? sheet.featuresAndTraits : [];
  if (traitNamed(token.statBlock, 'shapechanger') || /\bshapechanger\b/i.test(String(rec(token.statBlock).creatureType ?? ''))
    || listed.some((e) => mappingName(String(typeof e === 'string' ? e : rec(e).name ?? '')) === 'shapechanger')) return 'shapechanger';
  const now = await hitPointsOf(campaignId, token);
  return now && now.hp.current <= 0 ? 'zeroHp' : null;
}

/** Which of the targets a transforming spell takes hold of can be given a form: each sheet once and every creature with a stat block, never an object. */
export async function transformable(campaignId: string, event: CombatEvent, caught: CombatTarget[]): Promise<CombatTarget[]> {
  const tokens = await eventTokens(campaignId, event);
  const sheets = new Set<string>();
  const out: CombatTarget[] = [];
  for (const target of caught) {
    const token = tokens.find((t) => t.id === target.creature.tokenId);
    if (!token || objectOf(token)) continue;
    const sheet = await sheetOf(campaignId, token);
    if (!sheet && !token.statBlock) {
      await tellGms(campaignId, event.spell!.name, `${event.spell!.name}: ${token.name} has no character sheet and no stat block to take a form: change its token by hand.`, token.id);
    } else if (!sheet || !sheets.has(sheet.id)) {
      if (sheet) sheets.add(sheet.id);
      out.push(target);
    }
  }
  return out;
}

interface Asked { event: CombatEvent; spell: TransformSpell; target: Token; caster: Token | null; mapId: string; /** Null for a creature whose stat block is on its token. */ sheet: Awaited<ReturnType<typeof sheetOf>>; rule: TransformRule; /** The member reads the target's sheet whole, or the creature is theirs to play. */ whole: boolean }

/** The spell's rule on a stat block: by its challenge rating, for a spell on its caster by the level it casts at where the block says. One without either: the GM's call. */
function ruleOfBlock(spell: TransformSpell, statBlock: unknown, gm: boolean): TransformRule {
  const limit = (spell.self && spellcastingOf(statBlock).casting[0]?.casterLevel) || parseChallengeRating(rec(statBlock).challengeRating as string | undefined);
  const rule = spellRule(spell, limit ?? 0);
  return limit === null && gm && spell.crAtMost === 'level' ? { ...rule, maxCr: null } : rule;
}

/** The waiting cast, where this member may choose its form; the event alone where its target is no longer there to take one. */
async function askedOf(member: FormMember, cast: WaitingCast): Promise<Asked | { gone: CombatEvent } | null> {
  const { campaignId } = member;
  const gm = member.role === 'GM';
  const event = await readEvent(campaignId, cast.eventId);
  const spell = transformSpell(event?.spell?.name);
  if (!event || !spell || !event.awaitsForm?.includes(cast.tokenId)) return null;
  const caster = event.actor ? (await mapOfToken(campaignId, event.actor.tokenId))?.token ?? null : null;
  if (!canControlToken(member.role, caster?.controlledBy, member.userId)) return null;
  let found = await mapOfToken(campaignId, cast.tokenId);
  if (!found) return { gone: event };
  if (!gm && !(await seenBy(campaignId, [{ userId: member.userId, role: 'PLAYER' }])).get(member.userId)?.tokenIds.has(cast.tokenId)) return null;
  if (found.token.turned) {
    await endTokenFormsWithoutRow({ id: found.mapId }, cast.tokenId);
    found = (await mapOfToken(campaignId, cast.tokenId)) ?? found;
  }
  const { mapId, token: target } = found;
  const sheet = await sheetOf(campaignId, target);
  if (!sheet) return isStatBlockCreature(target) ? { event, spell, target, mapId, caster, sheet: null, rule: ruleOfBlock(spell, target.statBlock, gm), whole: canControlToken(member.role, target.controlledBy, member.userId) } : { gone: event };
  const { level } = rec(sheet.data);
  const reader = { userId: member.userId, role: member.role };
  const whole = gm || (await sheetReadRule(campaignId, [sheet], [reader])).whole(reader, sheet);
  return { event, spell, target, mapId, caster, sheet, rule: spellRule(spell, typeof level === 'number' ? level : 1), whole };
}

/** Whether the cast can still turn anyone: its caster still concentrates on it, by this cast (as services/combatEvents.ts puts on a spell's effect). */
async function stillHeld(campaignId: string, { event, caster }: Asked): Promise<boolean> {
  if (!(await creatureStillHolds(campaignId, event))) return false;
  if (!event.byPlayer || concentrationModeOf((await campaignSettings(campaignId)).automation) === 'manual') return true;
  const held = caster && (await sheetOf(campaignId, caster));
  return !(held && !concentratesOn(held.data, event.spell!)) && !(await castAgainSince(campaignId, event));
}

/** Write into the stored event that `tokenIds` wait no more: `effectId` the row that times the form, absent where nothing came of it. False where one did not wait. */
async function closeWaiting(tx: Prisma.TransactionClient, eventId: string, tokenIds: readonly string[], effectId?: string): Promise<boolean> {
  const [row] = await tx.$queryRaw<Array<{ data: unknown }>>`SELECT data FROM "CombatEvent" WHERE id = ${eventId} FOR UPDATE`;
  const stored = row?.data as CombatEvent | undefined;
  if (!stored || !tokenIds.every((id) => stored.awaitsForm?.includes(id))) return false;
  const left = stored.awaitsForm!.filter((id) => !tokenIds.includes(id));
  if (left.length > 0) stored.awaitsForm = left;
  else delete stored.awaitsForm;
  for (const target of stored.targets.filter((t) => tokenIds.includes(t.creature.tokenId))) {
    target.consequences = (target.consequences ?? []).flatMap((c): CombatConsequence[] => (!isOpen(c) ? [c] : effectId ? [{ ...c, status: 'applied', effectId } as CombatConsequence] : []));
    if (target.consequences.length === 0) delete target.consequences;
  }
  await tx.combatEvent.update({ where: { id: eventId }, data: { data: toJson(stored) } });
  return true;
}

async function sendAgain(io: Server, campaignId: string, eventId: string): Promise<void> {
  const event = await readEvent(campaignId, eventId);
  if (event) await sendCombatEvent(io, campaignId, event);
}

/** A target that can take no form waits no more: the others of its cast are chosen for all the same. The DM reads why. */
async function letGo(io: Server, campaignId: string, event: CombatEvent, tokenId: string, why: string): Promise<void> {
  await prisma.$transaction((tx) => closeWaiting(tx, event.id, [tokenId]));
  await sendAgain(io, campaignId, event.id);
  const name = titleOf(event.spell!.name);
  const creature = event.targets.find((t) => t.creature.tokenId === tokenId)?.creature;
  await tellGms(campaignId, name, `${name}: ${creature?.realName ?? creature?.name ?? 'A creature'}: ${why}.`, tokenId);
  await endIfNothingTaken(campaignId, event.id);
}

/** No target waits and the caster's concentration holds nothing, so no form was taken or is left: it ends. */
async function endIfNothingTaken(campaignId: string, eventId: string): Promise<void> {
  const event = await readEvent(campaignId, eventId);
  if (!event?.actor || !event.spell || event.awaitsForm) return;
  const concentrationOf = event.actor.characterId ?? event.actor.tokenId;
  if ((await prisma.activeEffect.count({ where: { campaignId, concentrationOf } })) > 0) return;
  if (concentrationModeOf((await campaignSettings(campaignId)).automation) === 'manual' || (await castAgainSince(campaignId, event))) return;
  await endCasterConcentration(campaignId, event.actor, event.spell);
}

/** The asked cast once it is known to hold still; one that is over stops waiting. */
async function heldCast(io: Server, member: FormMember, cast: WaitingCast): Promise<Asked | { ok: false; error: string }> {
  const asked = await askedOf(member, cast);
  if (!asked) return refuse(NOT_YOURS);
  if ('gone' in asked) {
    await letGo(io, member.campaignId, asked.gone, cast.tokenId, 'it is not on the map any more, or has no stat block to take a form');
    return refuse(NO_FORM);
  }
  if (await stillHeld(member.campaignId, asked)) return asked;
  await prisma.$transaction((tx) => closeWaiting(tx, cast.eventId, asked.event.awaitsForm!));
  await sendAgain(io, member.campaignId, cast.eventId);
  return refuse('The spell has ended');
}

/** The creatures the cast can make of this target. */
export async function castFormOptions(io: Server, member: FormMember, cast: WaitingCast): Promise<FormOutcome<{ options: FormOption[]; limit: Partial<FormLimit> }>> {
  return oneAtATime(cast.eventId, async () => {
    const asked = await heldCast(io, member, cast);
    if ('ok' in asked) return asked;
    const { maxCr, types, noSpeeds } = asked.rule;
    return { ok: true, limit: { ...(asked.whole && { maxCr }), types, noSpeeds }, options: await optionsFor(member, asked.rule) };
  });
}

/** Turn the cast's target into `creatureId`, once. */
export async function startCastForm(io: Server, member: FormMember, cast: WaitingCast, creatureId: string): Promise<FormOutcome> {
  return oneAtATime(cast.eventId, async () => {
    const asked = await heldCast(io, member, cast);
    if ('ok' in asked) return asked;
    const { event, spell, target, mapId, caster, sheet, rule, whole } = asked;
    const creature = await libraryCreature(member, creatureId);
    if (!creature) return refuse('Creature not found');
    const why = formRefusal(creature, rule);
    if (why) return refuse(whole ? why : `${creature.name} is not on the list`);
    const by = caster && (await sheetOf(member.campaignId, caster));
    const name = titleOf(event.spell!.name);
    const plan: FormPlan = {
      rule, source: { kind: 'spell', name }, spellLevel: event.spell!.slotLevel ?? spell.level, hidden: event.secret,
      caster: by ? { characterId: by.id } : caster ? { tokenId: caster.id } : null,
      within: async (tx, effectId) => ((await closeWaiting(tx, event.id, [cast.tokenId], effectId)) ? null : NOT_YOURS),
    };
    // Dropped to 0 hit points since the cast took hold: the spell has no effect on it any more.
    const done = spell.noEffectAtZero && (await transformLeftOut(member.campaignId, target)) === 'zeroHp' ? refuse('It has 0 hit points')
      : sheet ? await turnCharacter(io, member, sheet, creature, plan) : await turnToken(io, member, { mapId, tokenId: target.id }, creature, plan);
    if (!done.ok) {
      if (done.error === NOT_YOURS) return done;
      // The creature chosen was judged above: what is refused here is the target itself.
      await letGo(io, member.campaignId, event, cast.tokenId, done.error);
      return whole ? done : refuse(NO_FORM);
    }
    await sendAgain(io, member.campaignId, event.id);
    return { ok: true };
  });
}
