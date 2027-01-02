// Added for Mistwarden on 2026-12-18.
/**
 * A stat block creature in combat (utils/creatureActions.ts reads its
 * text, utils/creatureState.ts holds what it spent): kept on its token
 * as `creatureState`, the GM's alone.
 *
 * - `onCreatureTurn` runs as a creature's turn begins (services/effectClock.ts
 *   onTurnChange): each spent entry that recharges on a d6 is rolled for, as a
 *   secret roll of the campaign owner's (posted as any roll is, and logged),
 *   and back on a roll in its range; its legendary actions are all there
 *   again; and a trait that heals it at the start of its turn (Regeneration)
 *   runs as a turn hook of the effect engine (effectClock.ts runHook): a heal
 *   where its stop conditions are data and none holds, said as stopped where
 *   one does, and a prompt to the GM where a condition is not data ("isn't in
 *   sunlight") or the text does not say what happens at 0 hit points.
 * - `restCreatures` gives back, after a rest the DM passes (time.pass), what
 *   recharges after it, and after a long one Legendary Resistance, the uses a
 *   day, spell slots and spells a day. A long one ends its concentration.
 * - `updateCreature` is the GM's change by hand (`token.creature.update`):
 *   mark an entry used or ready, spend a legendary action at its cost, use a
 *   Legendary Resistance, set a count, or take a form its Shapechanger trait
 *   names (utils/creatureForms.ts), which sets the token's size too.
 * - `creatureAtZero` acts as one drops to 0 hit points: a form that its trait
 *   says ends in death ends (`formEndedAtZero`, with the hit points), and the
 *   GM is told of Misty Escape.
 *
 * Only a token without a sheet is a stat block creature here: a token bound
 * to a character keeps its hit points and features on the sheet
 * (services/featureTurn.ts). Every change is sent to the GM alone as
 * `token.creature.state`; what a trait does is said to the GM alone as
 * `effect.hook`. Players are never sent the state, not even for a token they
 * see or control (utils/tokenMask.ts PLAYER_TOKEN_FIELDS leaves it out). Of a
 * form they are sent the token's new size and nothing else, and only where they
 * are sent the token.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { clampTokenPosition, snapStepOf, snapToStep, tokensSnap, withMapsLocked } from '../utils/mapTokens';
import { moveCoupled } from '../utils/mounts';
import { cellsForFeet, rescaleTokenSize, SIZE_FEET } from '../utils/tokenSize';
import { isHexGrid, type GridFrame } from '../utils/tokenCentre';
import { mistyEscapePrompt } from '../utils/creatureForms';
import { afterFogEdited, type FoggedTokens } from './fogChange';
import { FOG_SELECT } from './fogCover';
import { turnStartHeals, turnStartHealOutcome } from '../utils/creatureActions';
import {
  applyCreatureUpdate, creatureView, formOfToken, readCreatureState, rechargeDue, restState, startTurnState, storedCreatureState,
  type CreatureUpdate, type CreatureView, type TokenSquares,
} from '../utils/creatureState';
import { recklessTrait } from '../utils/rules/creatureTraits';
import type { Effect, HookAction } from '../utils/rules/effects/model';
import { ChangedOnly } from '../websocket/changedOnly';
import { broadcastMapData, type Token } from '../websocket/shared';
import { getState as getCombatState } from '../websocket/initiativeState';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { gmRoller, rollForMember } from './dice';
import { runHook, tell, type HookRow } from './effectClock';
// Cycles (all reach this file), used at call time only.
import { growsPastLock } from './doorLocks';
import { throughForm } from './effectSize';
import { endConcentrationOf, type NewConcentration } from './concentration';
import { forHit, hitOfEnd } from './concentrationHits';
import { begun, dismissSave, endedByCast, heldUp, rollSave, sameSpell } from './creatureConcentration';
// A cycle (initiative.ts imports this file), used at call time only.
import { resendInitiativeState } from './initiative';

/** A token a stat block drives: one with a stat block and no character. */
export const isStatBlockCreature = (token: Token | undefined): token is Token => !!token && !token.characterId && !!token.statBlock && typeof token.statBlock === 'object';

// ── The size of a form ──

type SizedMap = GridFrame & { snapTokens: boolean; wallSegments: unknown };

/** The list with one token at another size: on its own corner, moved only as far as the grid and the map's edge ask, its mount and riders with it. Not past a locked door: there it keeps its corner, and hangs over the edge until it moves (doorLocks.ts). */
function withSize(tokens: Token[], tokenId: string, size: TokenSquares, map: SizedMap): Token[] {
  const token = tokens.find((t) => t.id === tokenId);
  if (!token) return tokens;
  const sized = tokens.map((t) => (t.id === tokenId ? { ...t, size: { ...size } } : t));
  const step = snapStepOf(size);
  const at = tokensSnap(map) && !isHexGrid(map) ? { x: snapToStep(token.position.x, step), y: snapToStep(token.position.y, step) } : token.position;
  const to = clampTokenPosition(at, size, map);
  return (to.x === token.position.x && to.y === token.position.y) || growsPastLock(map, token.position, to, size) ? sized : moveCoupled(sized, tokenId, to, map).tokens;
}

/** The list with a creature's form ended: its true size back, the rest of its state kept. As it was where it is in none. */
function inTrueForm(tokens: Token[], token: Token, map: SizedMap): Token[] {
  const { form, ...state } = readCreatureState(token.creatureState);
  if (!form || !isStatBlockCreature(token)) return tokens;
  return withSize(tokens, token.id, form.size, map).map((t) => (t.id === token.id ? { ...t, creatureState: storedCreatureState(state) } : t));
}

/**
 * The list with one token turned into another creature by a spell (services/transform.ts turnToken), what it was kept in `turned`.
 * It goes on concentrating and keeps its temporary hit points, as a sheet does; what the new creature spends is its own.
 */
export function intoCreature(tokens: Token[], tokenId: string, is: Pick<Token, 'statBlock' | 'creatureTemplateId' | 'formSight'> & { hpMax: number; imageUrl?: string; size?: TokenSquares }, turned: Omit<NonNullable<Token['turned']>, 'was'>, map: SizedMap): Token[] {
  return (is.size ? withSize(tokens, tokenId, is.size, map) : tokens).map((t) => {
    if (t.id !== tokenId) return t;
    const { statBlock, hp, imageUrl, creatureTemplateId, creatureState } = t;
    const { concentration } = readCreatureState(creatureState);
    return {
      ...t, statBlock: is.statBlock, creatureTemplateId: is.creatureTemplateId, formSight: is.formSight, imageUrl: is.imageUrl ?? imageUrl,
      hp: hp ? { current: is.hpMax, max: is.hpMax, temp: hp.temp } : null, creatureState: storedCreatureState({ concentration }),
      turned: { ...turned, was: { statBlock, hp, size: tokens.find((o) => o.id === tokenId)!.size, imageUrl, creatureTemplateId, creatureState } },
    };
  });
}

/** The list with that token the creature it was again, with the hit points it had; as it was where it is in no such form. */
export function backFromCreature(tokens: Token[], tokenId: string, map: SizedMap): Token[] {
  const token = tokens.find((t) => t.id === tokenId);
  if (!token?.turned) return tokens;
  const { turned: { was }, formSight: _gone, ...own } = token;
  const { concentration } = readCreatureState(token.creatureState);
  const creatureState = storedCreatureState({ ...readCreatureState(was.creatureState), concentration });
  const back: Token = { ...own, ...was, size: token.size, creatureState, hp: was.hp ? { ...was.hp, temp: token.hp?.temp ?? was.hp.temp } : null };
  return withSize(tokens.map((t) => (t.id === tokenId ? back : t)), tokenId, was.size, map);
}

/** That, where `amount` of damage takes the form's hit points to 0: `through` is what goes past them, its temporary ones still to be counted. Null where the form stands. */
export function creatureBroken(tokens: Token[], tokenId: string, amount: number, map: SizedMap): { tokens: Token[]; through: number; effectId: string } | null {
  const token = tokens.find((t) => t.id === tokenId);
  if (!token?.turned || !token.hp || amount <= 0 || amount < token.hp.current + token.hp.temp) return null;
  return { tokens: backFromCreature(tokens, tokenId, map), through: amount - token.hp.current, effectId: token.turned.effectId };
}

/** A map's tokens for a copy of it: every creature in its true form (routes/maps.ts), a spell's left behind (the effect holds the token on the source map). */
export const allInTrueForm = (tokens: Token[], map: SizedMap): Token[] => tokens.reduce((list, { id }) => {
  const own = backFromCreature(list, id, map);
  return inTrueForm(own, own.find((t) => t.id === id)!, map);
}, tokens);

/** A token whose map's feet per square change, its size rescaled by the caller: the true size it goes back to with it. */
export function rescaledForm(token: Token, from: number, to: number): Token {
  const state = readCreatureState(token.creatureState);
  const was = token.turned && rescaledForm({ ...token, ...token.turned.was, turned: undefined }, from, to);
  return {
    ...token, ...(state.form && { creatureState: { ...state, form: { ...state.form, size: rescaleTokenSize(state.form.size, from, to) } } }),
    ...(was && { turned: { ...token.turned!, was: { ...token.turned!.was, creatureState: was.creatureState, size: rescaleTokenSize(was.size, from, to) } } }),
  };
}

/** The list once this creature has dropped to 0 hit points: its true form, where the form's text says it reverts when it dies. Under the map's lock, with the hit points. */
export function formEndedAtZero(tokens: Token[], tokenId: string, map: SizedMap): { tokens: Token[]; ended: boolean } {
  const token = tokens.find((t) => t.id === tokenId);
  return token && formOfToken(token)?.revertsAtDeath ? { tokens: inTrueForm(tokens, token, map), ended: true } : { tokens, ended: false };
}

/**
 * The list once an edit has written this token: a creature whose stat block no longer names the form it is in, or whose token is
 * a character's now, is in its true form again. A size the same edit gave it (`sized`) stays.
 */
export function formEndedByEdit(tokens: Token[], tokenId: string, map: SizedMap, sized: boolean): Token[] {
  const token = tokens.find((t) => t.id === tokenId);
  const { form, ...state } = readCreatureState(token?.creatureState);
  if (!token || !form || formOfToken(token)) return tokens;
  return (sized ? tokens : withSize(tokens, tokenId, form.size, map)).map((t) => (t.id === tokenId ? { ...t, creatureState: storedCreatureState(state) } : t));
}

/** After that write: the GM's card where a form ended, and what Misty Escape asks of the GM, in every mode. `token` as it is now. */
export async function creatureAtZero(io: Server, campaignId: string, mapId: string, token: Token, formEnded: boolean): Promise<void> {
  if (!isStatBlockCreature(token)) return;
  await bestEffort('creature.zero', async () => {
    if (formEnded) await sendCreatureState(io, campaignId, mapId, token);
    const prompt = mistyEscapePrompt(token.statBlock, formOfToken(token)?.name === 'mist');
    if (prompt) await tell(io, campaignId, traitRow(token.id, 'Misty Escape'), traitEffect('Misty Escape'), `${token.name || 'Creature'}: ${prompt}`, null);
  });
}

/** The GM's view, with the effects and areas its concentration holds up now, by id. */
type CreatureSent = Omit<CreatureView, 'concentration'> & { concentration: (NonNullable<CreatureView['concentration']> & NewConcentration['held']) | null };
async function viewOf(campaignId: string, token: Token): Promise<CreatureSent> {
  const view = creatureView(token.statBlock, token.creatureState);
  return { ...view, concentration: view.concentration && { ...view.concentration, ...(await heldUp(campaignId, token.id)) } };
}

/** `token.creature.state`, to the GM alone. */
export async function sendCreatureState(io: Server, campaignId: string, mapId: string, token: Token): Promise<void> {
  const payload = { mapId, tokenId: token.id, creature: await viewOf(campaignId, token) };
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('token.creature.state', payload);
  }
}

/** The token's map, where the combat or the caller names none: the campaign's map that holds it. */
export async function mapOfToken(campaignId: string, tokenId: string): Promise<{ mapId: string; token: Token } | null> {
  const listed = getCombatState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.mapId;
  const maps = await prisma.map.findMany({ where: { campaignId, ...(listed && { id: listed }) }, select: { id: true, tokens: true } });
  for (const map of maps) {
    const token = readTokens(map.tokens).find((t) => t.id === tokenId);
    if (token) return { mapId: map.id, token };
  }
  return null;
}

/**
 * Write a token's state under the map's lock, read fresh: `change` gets the
 * token as it is and answers the state to store, or null to change nothing.
 */
export async function writeState<T>(campaignId: string, mapId: string, tokenId: string, change: (token: Token, feetPerSquare: number) => { state: unknown; out: T; /** The token's new size. */ size?: TokenSquares } | { error: string } | null, /** The change may be of its form: made on the size it has without effects (services/effectSize.ts). */ form = false): Promise<{ token: Token; out: T; /** The map before the write and after it, for what a new size takes across the fog. */ was: FoggedTokens; now: FoggedTokens } | { error: string } | null> {
  return withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true, snapTokens: true, wallSegments: true, feetPerSquare: true, ...FOG_SELECT } });
    if (!map) return { error: 'Map not found' };
    let tokens = readTokens(map.tokens);
    const was = { ...map, tokens: [...tokens] };
    const index = tokens.findIndex((t) => t.id === tokenId);
    if (index === -1) return { error: 'Token not found on this map' };
    if (!isStatBlockCreature(tokens[index])) return { error: 'That token has no stat block of its own' };
    let refused: { error: string } | null = null;
    const write = (own: Token[]): { tokens: Token[]; out: T } | null => {
      const token = own[index];
      const changed = change(token, map.feetPerSquare);
      if (!changed || 'error' in changed) {
        refused = changed;
        return null;
      }
      const next: Token = { ...token, creatureState: storedCreatureState(changed.state as object) };
      if (!next.creatureState) delete next.creatureState;
      const list = own.map((t, i) => (i === index ? next : t));
      return { tokens: changed.size ? withSize(list, tokenId, changed.size, map) : list, out: changed.out };
    };
    const written = form ? await throughForm(tx, campaignId, { tokenId }, map, tokens, write) : write(tokens);
    if (!written) return refused;
    tokens = written.tokens;
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    return { token: tokens[index], out: written.out, was, now: { ...map, tokens } };
  });
}

/** The GM's view of a creature on a map, or why there is none. */
export async function readCreature(campaignId: string, mapId: string, tokenId: string): Promise<{ creature: CreatureSent } | { error: string }> {
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
  if (!map) return { error: 'Map not found' };
  const token = readTokens(map.tokens).find((t) => t.id === tokenId);
  if (!token) return { error: 'Token not found on this map' };
  if (!isStatBlockCreature(token)) return { error: 'That token has no stat block of its own' };
  return { creature: await viewOf(campaignId, token) };
}

/** The map the table is on, where it is this one, sent again: a player only where their copy changed. */
export async function sendMapNow(io: Server, campaignId: string, mapId: string, audience: 'everyone' | 'players', changed: ChangedOnly): Promise<void> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = campaign?.currentMapId === mapId ? await prisma.map.findUnique({ where: { id: mapId } }) : null;
  if (map) await broadcastMapData(io, campaignId, map, audience, changed);
}

/** The GM's change by hand, stored and sent to the GM. A form changes the token's size, which the table is sent with the map. */
export async function updateCreature(io: Server, campaignId: string, mapId: string, tokenId: string, update: CreatureUpdate): Promise<{ creature: CreatureSent } | { error: string }> {
  const changed = update.form === undefined ? null : new ChangedOnly();
  if (changed) await changed.prime(() => sendMapNow(io, campaignId, mapId, 'players', changed));
  const written = await writeState(campaignId, mapId, tokenId, (token, feetPerSquare) => {
    const combat = getCombatState(campaignId);
    const combatant = combat.active ? combat.combatants.find((c) => c.tokenId === tokenId) : undefined;
    const next = applyCreatureUpdate(token.statBlock, token.creatureState, update, {
      conditions: token.conditions,
      ownTurn: !!combatant && combat.currentTokenId === tokenId,
      surprised: combatant?.surprised === true,
      size: token.size,
    });
    if ('error' in next) return next;
    const was = readCreatureState(token.creatureState).form;
    const form = formOfToken({ statBlock: token.statBlock, creatureState: next.state });
    const side = form?.size ? cellsForFeet(SIZE_FEET[form.size], feetPerSquare) : null;
    // A form the trait gives no size keeps the creature's own; the same form chosen again changes nothing.
    const size = was?.name === next.state.form?.name ? undefined : side !== null ? { width: side, height: side } : next.state.form?.size ?? was?.size;
    return { state: next.state, out: null, size };
  }, update.form !== undefined);
  if (!written) return { error: 'Nothing to change' };
  if ('error' in written) return written;
  await sendCreatureState(io, campaignId, mapId, written.token);
  if (changed) await sendMapNow(io, campaignId, mapId, 'everyone', changed);
  // The DM's order names the form; a player's copy of it is the one they have, and is not sent.
  if (changed && getCombatState(campaignId).combatants.some((c) => c.tokenId === tokenId)) await resendInitiativeState(io, campaignId);
  if (changed) await afterFogEdited(io, campaignId, mapId, written.was, written.now);
  return { creature: await viewOf(campaignId, written.token) };
}

/** A change to a creature's concentration by hand. */
export interface ConcentrationUpdate { start?: { spell: string; librarySpellId?: string }; end?: true; save?: 'roll' | 'dismiss'; offer?: true }

/**
 * The GM starts or ends a creature's concentration, or answers the save it owes (services/creatureConcentration.ts). Its
 * own step beside updateCreature: what it held ends with it, and a save is rolled.
 */
export async function updateConcentration(io: Server, campaignId: string, mapId: string, tokenId: string, change: ConcentrationUpdate): Promise<{ creature: CreatureSent } | { error: string }> {
  const found = await readCreature(campaignId, mapId, tokenId);
  if ('error' in found) return found;
  let refused: { error: string } | null = null;
  if (change.save) refused = await (change.save === 'roll' ? rollSave(io, campaignId, mapId, tokenId) : dismissSave(io, campaignId, mapId, tokenId, change.offer));
  else if (change.start) {
    const cast = { name: change.start.spell, id: change.start.librarySpellId };
    const now = found.creature.concentration;
    const again = !!now && sameSpell(now, cast);
    // The spell it held for its casting is cast now: what was put down for it meanwhile stays.
    const held = again && now.holding ? { effects: [], areas: [] } : await endedByCast(await heldUp(campaignId, tokenId), again);
    await endConcentrationOf(campaignId, { tokenId }, ({ token }) => isStatBlockCreature(token ?? undefined), { next: begun(campaignId, cast), held });
  } else if (!(await forHit(campaignId, await hitOfEnd(campaignId, tokenId, readCreatureState((await mapOfToken(campaignId, tokenId))?.token.creatureState).concentration), () => endConcentrationOf(campaignId, { tokenId }, () => true))).ended) refused = { error: 'It concentrates on nothing' };
  return refused ?? readCreature(campaignId, mapId, tokenId);
}

/** A row for a stat block trait's hook: on the token, from nobody, never named to a player. */
const traitRow = (tokenId: string, trait: string): HookRow => ({
  id: `statblock:${tokenId}:${trait}`, targetTokenId: tokenId, targetCharacterId: null, sourceCharacterId: null, sourceTokenId: null, hidden: true,
});
const traitEffect = (trait: string): Effect => ({ name: trait, source: { kind: 'feature', name: trait }, modifiers: [] });

/** Roll 1d6 for a spent entry's recharge, as a secret roll of the current GM's; null where it could not be rolled. */
async function rollRecharge(io: Server, campaignId: string, mapId: string, token: Token, entry: { name: string; recharge: { min: number } }): Promise<number | null> {
  const gm = await gmRoller(campaignId);
  if (!gm) return null;
  const rolled = await rollForMember(io, gm, {
    expression: '1d6',
    characterName: token.name || 'Creature',
    purpose: `Recharge: ${entry.name}`,
    kind: 'custom',
    label: entry.recharge.min === 6 ? 'back on a 6' : `back on ${entry.recharge.min}-6`,
    tokenId: token.id,
    mapId,
    secret: true,
  });
  return rolled.ok ? rolled.roll.result : null;
}

/**
 * The turn of `change.next` begins: if it is a stat block creature, its
 * recharges are rolled, its legendary actions come back, and its turn-start
 * heals run. After the effect rows' own hooks; never throws.
 */
export async function onCreatureTurn(io: Server, campaignId: string, change: { next: string | null }): Promise<void> {
  if (!change.next) return;
  const tokenId = change.next;
  await bestEffort('creature.turn', async () => {
    const found = await mapOfToken(campaignId, tokenId);
    if (!found || !isStatBlockCreature(found.token)) return;
    const { mapId, token } = found;
    // Its choice as its turn starts: the DM sets the effect (effects/attacks.ts recklessEffect), and its melee attacks count it (combatEvents.ts traitAttack).
    const reckless = recklessTrait(token.statBlock);
    if (reckless && (token.hp?.current ?? 1) > 0) await tell(io, campaignId, traitRow(tokenId, reckless), traitEffect(reckless), `${reckless}: it can take advantage on its melee weapon attacks this turn. Attacks on it then have advantage until its next turn.`, null);
    const heals = turnStartHeals(token.statBlock);
    const due = rechargeDue(token.statBlock, token.creatureState);
    if (!heals.length && !due.length && !token.creatureState) return;

    // The dice first, outside the lock: a roll is posted and stored on its own.
    const rolls: Array<{ key: string; name: string; result: number | null; back: boolean }> = [];
    for (const entry of due) {
      const result = await rollRecharge(io, campaignId, mapId, token, entry);
      rolls.push({ key: entry.key, name: entry.name, result, back: result !== null && result >= entry.recharge.min });
    }
    const failed = Object.fromEntries(rolls.flatMap((r) => (r.back || r.result === null ? [] : [[r.key, r.result]])));
    const written = await writeState(campaignId, mapId, tokenId, (fresh) => ({
      state: startTurnState(fresh.creatureState, rolls.filter((r) => r.back).map((r) => r.key), failed),
      // The damage it took since its last turn began, and its hit points, as they stood: what its heals read.
      out: { damagedBy: fresh.creatureState?.damagedBy ?? [], hp: fresh.hp },
    }));
    if (!written || 'error' in written) return;

    const row = traitRow(tokenId, 'recharge');
    for (const r of rolls) {
      const text = r.result === null ? 'roll its recharge by hand' : r.back ? `recharges (rolled ${r.result})` : `not recharged (rolled ${r.result})`;
      await tell(io, campaignId, row, traitEffect(r.key), `${r.key}: ${text}`, null);
    }
    await sendCreatureState(io, campaignId, mapId, written.token);

    for (const heal of heals) {
      const outcome = turnStartHealOutcome(heal, written.out.hp, written.out.damagedBy);
      const action: HookAction = outcome.do === 'heal'
        ? heal.hook.action
        : outcome.do === 'stopped'
          ? { prompt: outcome.by.length ? `doesn't function this turn (it took ${outcome.by.join(' or ')} damage since its last turn)` : "doesn't function this turn (it has no hit points)" }
          : outcome.do === 'dies'
            ? { prompt: `it starts its turn at 0 hit points and doesn't regenerate (it took ${heal.damagedBy.filter((t) => written.out.damagedBy.includes(t)).join(' or ')} damage): it dies` }
            : { prompt: `regains ${heal.amount} hit points if the stat block's conditions hold: ${outcome.why.join('; ')} (apply it by hand)` };
      await runHook(io, campaignId, { row: traitRow(tokenId, heal.trait), effect: traitEffect(heal.trait), hook: { ...heal.hook, action } });
    }
  });
}

/** A new fight: every creature in it has all its legendary actions, not only the one whose turn begins. */
export async function onCreatureCombatStart(io: Server, campaignId: string): Promise<void> {
  await bestEffort('creature.start', async () => {
    for (const { tokenId } of getCombatState(campaignId).combatants) {
      const found = await mapOfToken(campaignId, tokenId);
      if (!found?.token.creatureState?.legendaryUsed) continue;
      const written = await writeState(campaignId, found.mapId, tokenId, (fresh) => ({ state: { ...fresh.creatureState, legendaryUsed: undefined }, out: null }));
      if (written && !('error' in written)) await sendCreatureState(io, campaignId, found.mapId, written.token);
    }
  });
}

/** A rest the DM passed: every stat block creature on the campaign's maps gets back what recharges after it. */
export async function restCreatures(io: Server, campaignId: string, rest: 'short' | 'long'): Promise<void> {
  await bestEffort('creature.rest', async () => {
    const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
    // A long rest ends a concentration, as the sheet's own rest does.
    const concentrating = rest === 'long' ? maps.flatMap((m) => readTokens(m.tokens)).filter((t) => readCreatureState(t.creatureState).concentration) : [];
    for (const { id: tokenId } of concentrating) await endConcentrationOf(campaignId, { tokenId }, () => true);
    for (const map of maps) {
      const ids = readTokens(map.tokens).filter((t) => isStatBlockCreature(t) && t.creatureState && restState(t.statBlock, t.creatureState, rest).restored.length).map((t) => t.id);
      for (const id of ids) {
        const written = await writeState(campaignId, map.id, id, (token) => {
          const next = restState(token.statBlock, token.creatureState, rest);
          return next.restored.length ? { state: next.state, out: next.restored } : null;
        });
        if (!written || 'error' in written) continue;
        await tell(io, campaignId, traitRow(id, 'rest'), traitEffect('Rest'), `${written.token.name || 'Creature'}: ${written.out.join(', ')} back after the ${rest} rest`, null);
        await sendCreatureState(io, campaignId, map.id, written.token);
      }
    }
  });
}
