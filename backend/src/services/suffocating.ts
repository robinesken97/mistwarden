// Added for Mistwarden on 2026-12-25.
/**
 * Suffocating (SRD 5.1): the DM marks a creature that is out of breath or choking. Nothing here knows who has air.
 *
 * The mark is one effect row (services/effects.ts) on the creature's own clock. It holds one turn more than the rounds the
 * creature survives (rules/worldRules.ts chokingRounds), as it drops at the start of the turn after them; at each of its turns
 * the DM is told what is left (services/effectClock.ts onTurnChange), its player too where the row is shown. As the row runs
 * out, `automation.effects` decides: `auto` takes the creature to 0 hit points through the usual damage, so a character makes
 * death saves, unless `automation.effectClock` is `manual`; `suggest` asks the DM to; `manual` says it. The DM ending the
 * effect sooner is the creature breathing again: nothing follows. Time passed outside a fight only says that the rounds are over.
 *
 * The rounds tell a creature's Constitution, so the row is shown only for a character whose sheet every member reads, on a
 * token that is not hidden; any other is the DM's alone, until the DM shows it (`effect.hide`).
 *
 * `suffocating` on the effect is the server's: validators/effects.ts drops it from anything sent, so no `effect.apply` makes one.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { sheetAsRead } from '../legacy/sheetConversion';
import { readTokens } from '../utils/prisma-json';
import { abilityModifier, sheetAbilityScore } from '../utils/rules/fifthEdition';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { chokingRounds, chokingState, holdBreathSeconds } from '../utils/rules/worldRules';
import type { BreathOut } from '../validators/suffocating';
import type { Token } from '../websocket/shared';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { damageToken } from '../websocket/handlers/damage';
// Cycles (effectClock.ts runs suffocatingTurns), used at call time only.
import { hitPointsOf } from './combatEvents';
import { tell } from './effectClock';
import { applyEffect, campaignEffectsMode, type EffectMember, type EffectOutcome } from './effects';
import { clockWritesSheets } from './featureTurn';
import { sheetReadByAll } from './sheetHp';
import { formOf, formViewOf } from './transform';
import { viewsBefore } from './turnUndead';

type Row = Pick<ActiveEffect, 'id' | 'targetCharacterId' | 'targetTokenId' | 'sourceCharacterId' | 'sourceTokenId' | 'hidden' | 'remainingRounds' | 'effect'>;

const NAME = 'Out of breath';
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Whether an effect row is the mark of a creature that suffocates. */
export const isSuffocating = (row: { effect: unknown }): boolean => (row.effect as { suffocating?: unknown } | null)?.suffocating === true;

/** A score's modifier, or null where there is no score. */
const modifierOf = (score: unknown): number | null => (typeof score === 'number' && Number.isFinite(score) ? abilityModifier(score) : null);

/** Every token of the campaign's maps with the map it is on. */
async function tokensOf(campaignId: string): Promise<Array<{ mapId: string; token: Token }>> {
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  return maps.flatMap((m) => readTokens(m.tokens).map((token) => ({ mapId: m.id, token: token as Token })));
}

/** The DM's mark. Answers the rounds it survives, and how long it could have held its breath before. */
export async function markOutOfBreath(io: Server, member: EffectMember, { tokenId }: BreathOut): Promise<EffectOutcome<{ id: string; hidden: boolean; constitutionModifier: number; rounds: number; holdBreathSeconds: number }>> {
  if (member.role !== 'GM') return refuse('Only the DM can mark a creature as out of breath');
  const { campaignId } = member;
  const token = (await tokensOf(campaignId)).find((t) => t.token.id === tokenId)?.token;
  if (!token) return refuse('Token not found');
  const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { id: true, userId: true, npc: true, gameSystem: true, data: true } }) : null;
  if (character && character.gameSystem !== 'FIFTH_EDITION') return refuse('Not a 5E character');

  let constitutionModifier: number | null;
  if (character) {
    const sheet = sheetAsRead(character.gameSystem, character.data) as { stats?: { constitution?: { score?: unknown } } } | null;
    const score = sheet?.stats?.constitution?.score;
    // A form breathes with its own Constitution.
    constitutionModifier = formOf(sheet)
      ? (await formViewOf(sheet))?.abilities.con.modifier ?? null
      : modifierOf(typeof score === 'number' ? sheetAbilityScore(sheet, 'constitution', score) : score);
  } else {
    constitutionModifier = modifierOf((token.statBlock as { abilities?: { con?: unknown } } | null | undefined)?.abilities?.con);
  }
  if (constitutionModifier === null) return refuse('No Constitution is known for that creature: it has neither a sheet nor a stat block with one');

  const target = character ? { targetCharacterId: character.id } : { targetTokenId: tokenId };
  if ((await prisma.activeEffect.findMany({ where: { campaignId, pending: false, ...target }, select: { effect: true } })).some(isSuffocating)) return refuse('That creature is out of breath already');

  const rounds = chokingRounds(constitutionModifier);
  const hidden = !character || token.visible === false || token.obscured === true || token.layer === 'spirit' || !(await sheetReadByAll(campaignId, character));
  const effect: Effect = {
    name: NAME, source: { kind: 'condition', name: 'Suffocating' }, modifiers: [], duration: { rounds: rounds + 1 }, tone: 'harmful', suffocating: true,
  };
  // Of a hidden row the players hear nothing, not even that the effects were sent again.
  const changed = hidden ? await viewsBefore(io, campaignId) : undefined;
  const done = await applyEffect(io, member, { targets: [{ tokenId }], effect, clockTokenId: tokenId, hidden }, undefined, changed);
  if (!done.ok) return done;
  // None made: an effect of that name was put on by hand a moment ago (applyEffect's guard against a double tap).
  if (done.created.length === 0) return refuse('That was applied a moment ago');
  return { ok: true, id: done.created[0], hidden, constitutionModifier, rounds, holdBreathSeconds: holdBreathSeconds(constitutionModifier) };
}

/** Take the row's creature to 0 hit points as damage does, by the character `by` where one did it (services/combatEvents.ts); what became of it. A form that drops ends and leaves the character standing, as any damage to it does. */
export async function dropToZero(io: Server, campaignId: string, row: Pick<Row, 'targetCharacterId' | 'targetTokenId'>, by: string | null = null): Promise<'dropped' | 'formEnded' | 'endured' | 'byHand'> {
  const at = (await tokensOf(campaignId)).find(({ token }) => (row.targetCharacterId ? token.characterId === row.targetCharacterId : token.id === row.targetTokenId));
  const creature = row.targetCharacterId ? { characterId: row.targetCharacterId } : at?.token;
  if (!creature) return 'byHand';
  let kept = false;
  // Again where something took part of it (a buffer pool, a petrified creature's resistance).
  for (let tries = 0; tries < 5; tries++) {
    const now = await hitPointsOf(campaignId, creature);
    if (!now) return 'byHand';
    const left = now.form ? now.form.current : now.hp.current;
    // At 0 already: more damage would be a failed death save.
    if (left <= 0) return 'dropped';
    const amount = left + Math.max(0, now.hp.temp);
    if (row.targetCharacterId) {
      if (!(await changeCharacterHitPoints(io, campaignId, row.targetCharacterId, -amount, undefined, by, false, async (_tx, change) => { kept = change.keptBy !== null; }))) return 'byHand';
      if (now.form) return 'formEnded';
    } else if ('error' in (await damageToken(io, campaignId, { mapId: at!.mapId, tokenId: at!.token.id, parts: [{ amount, type: null }], traits: {}, ...(by && { attackerCharacterId: by }) }, undefined, async (_tx, _amount, keptBy) => { kept = keptBy !== null; }))) return 'byHand';
    // Relentless Endurance, Undead Fortitude: 1 hit point instead of 0, and not taken again at once.
    if (kept) return 'endured';
  }
  const after = await hitPointsOf(campaignId, row.targetCharacterId ? creature : (await tokensOf(campaignId)).find(({ token }) => token.id === row.targetTokenId)?.token ?? creature);
  return after && after.hp.current <= 0 ? 'dropped' : 'byHand';
}

const UNTIL_AIR = 'Until it can breathe again it regains no hit points and cannot be stabilized';
const SAID = {
  dropped: `the last round is over: it is at 0 hit points and dying. ${UNTIL_AIR}.`,
  formEnded: 'the last round is over: its form drops to 0 hit points and ends. Mark it again if it still has no air.',
  endured: 'the last round is over: a trait leaves it at 1 hit point. Mark it again if it still has no air.',
  byHand: `the last round is over: it drops to 0 hit points and is dying (apply it by hand). ${UNTIL_AIR}.`,
  suggest: `the last round is over. The DM sets it to 0 hit points unless it can breathe again. ${UNTIL_AIR}.`,
} as const;

const ownerOf = async (campaignId: string, row: Row): Promise<string | null> =>
  (row.targetCharacterId ? (await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { userId: true } }))?.userId : null) ?? null;

/** Marks whose rounds are over, their rows gone already. `acts` false: time passed outside a fight, which only says so. Never throws. */
export async function suffocated(io: Server, campaignId: string, rows: readonly Row[], acts = true): Promise<void> {
  for (const row of rows.filter(isSuffocating)) {
    try {
      const effect = readEffects([row.effect])?.[0];
      if (!effect) continue;
      const mode = await campaignEffectsMode(campaignId);
      const said = mode === 'manual' || (mode === 'auto' && !(await clockWritesSheets(campaignId))) ? 'byHand'
        : mode === 'suggest' || !acts ? 'suggest'
          : await dropToZero(io, campaignId, row);
      await tell(io, campaignId, row, effect, `${effect.name}: ${SAID[said]}`, await ownerOf(campaignId, row), undefined, said === 'suggest' ? `${effect.name}: the last round is over.` : undefined);
    } catch (err) {
      logger.warn('a creature out of breath was not taken to 0 hit points', { err, campaignId, effectId: row.id });
    }
  }
}

/** The rows of the clock that lost a round this turn, as they stood before it, and the ids of those that ran out. Never throws. */
export async function suffocatingTurns(io: Server, campaignId: string, ticked: readonly Row[], over: ReadonlySet<string>): Promise<void> {
  for (const row of ticked.filter((r) => isSuffocating(r) && !over.has(r.id))) {
    try {
      const effect = readEffects([row.effect])?.[0];
      if (!effect?.duration || !('rounds' in effect.duration)) continue;
      const begun = effect.duration.rounds - ((row.remainingRounds ?? 1) - 1);
      const state = chokingState(effect.duration.rounds - 1, begun);
      if (state.suffocated) continue;
      const left = state.roundsLeft > 0 ? `${state.roundsLeft} ${state.roundsLeft === 1 ? 'round' : 'rounds'} left after this one` : 'its last round: at the start of its next turn it drops to 0 hit points';
      await tell(io, campaignId, row, effect, `${effect.name}: ${left}.`, await ownerOf(campaignId, row));
    } catch (err) {
      logger.warn('a creature out of breath was not told its rounds', { err, campaignId, effectId: row.id });
    }
  }
  await suffocated(io, campaignId, ticked.filter((r) => over.has(r.id)));
}
