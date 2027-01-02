// Added for Mistwarden on 2026-12-25.
/**
 * Creatures a spell brought to the table (a token's `summon`): marked by the
 * GM, and gone when the spell is.
 *
 * - Marking: the token routes (routes/maps.ts) ask planSummon and write the
 *   token with its clock in one transaction. The caster is a character of the
 *   campaign; a summon that needs concentration is refused unless the caster's
 *   sheet holds that spell now, as an area is (areaConcentration.ts).
 * - A cast (castSummons, POST .../summons): all of its creatures at once, their number, challenge rating and type checked.
 * - The clock: an effect row on the token, DM only, counted as every row is
 *   (effectClock.ts: on the caster's turn, on the round's wrap, or as time
 *   passes). Without `rounds` there is none and the GM ends it.
 * - Ending: the caster's sheet no longer holds the spell, or holds a newer
 *   cast of it (registerSummonHooks, whatever path sent the sheet); the row
 *   ends, by any path (effectConditions.ts clearEffectConditions); the
 *   caster drops to 0 hit points ("You lose concentration on a spell if you
 *   are incapacitated"; acted on where the campaign's `concentration` setting
 *   is `auto`, else the sheet's own End decides); or the creature does
 *   (effectControl.ts controlSavesOnDamage; one with a sheet through the
 *   hook). The token leaves the map in one write and the turn order right
 *   after it.
 * - Conjure Elemental and Conjure Fey: "If your concentration is broken", the
 *   creature stays, hostile and nobody's, and its clock goes on. Animate Dead
 *   and Create Undead: when the clock ends, only the control does.
 * - The GM keeps a creature by taking `summon` off the token: nothing here
 *   touches a token without one. Each change is decided again on the token as
 *   it is under the map's lock. One that fails leaves the token where it is
 *   and tells the GM.
 *
 * Told by the events there are: the map, the order and the effects sent again.
 * A token no player at the table is sent changes on the GM's pages alone.
 */

import { dmOnlyRule, type LibraryReader } from './librarySources';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import logger from '../utils/logger';
import { withMapsLocked } from '../utils/mapTokens';
import { uncouple, untangleMounts } from '../utils/mounts';
import { readTokens, toJson } from '../utils/prisma-json';
import { ANIMATE_DEAD_FORMS, animateDeadCount, conjureOptions, createUndeadOptions, goneAtZero, hostileRounds, outlastsControl, spellKey } from '../utils/rules/effects/summons';
import { creatureTypeWord, parseChallengeRating } from '../utils/rules/fifthEdition';
import { filterTokensByRole, getSpiritVisibilityBatch } from '../utils/spirit-layer';
import { fogCoverOf, FOG_SELECT } from './fogCover';
import type { SummonCast, SummonInput, TokenSummon } from '../validators/tokens';
import type { AuthenticatedFields } from '../websocket/auth';
import { getState as getCombatState, removeCombatants, turnChange } from '../websocket/initiativeState';
import { broadcastMapData, type Token } from '../websocket/shared';
import { campaignConcentrationMode } from '../websocket/handlers/characters';
import { inBackground } from '../utils/backgroundWork';
import { bestEffort, campaignSockets, emitCharacterUpdated, getSocketInstance, onCharacterUpdated, stillInCampaign } from '../websocket/utils';
// Cycles (each of these reaches effectConditions.ts, which imports this file), used at call time only.
import { concentrationChange, concentrationRefusal, endConcentrationOfAreas, holdsArea } from './areaConcentration';
import { dropStaleCrossings } from './areaTriggers';
import { zonesAfterSides } from './areaZones';
import { sidesOf } from './sides';
import { promptDeathSave } from './deathSavePrompt';
import { onTurnChange } from './effectClock';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { endEffectsOfTokens, resendEffects, sendEffectsState, type EffectsRecipient } from './effects';
import { resendInitiative, sendInitiativeState, type Recipient } from './initiative';
import { tellCountPassed } from './lairTurn';
import { endConcentrationOf } from './concentration';
import { dropMootOpportunities } from './reactions';
import { resendSheetHp, sheetControlChanged, sheetHpReaders } from './sheetHp';

// ── The clock's row ──

const CLOCK = 'summon:';

/** Whether an effect row is the clock of a summoned creature. */
export const isSummonClock = (row: { effect: unknown }): boolean => {
  const id = (row.effect as { source?: { id?: unknown } } | null)?.source?.id;
  return typeof id === 'string' && id.startsWith(CLOCK);
};

// ── Marking a token ──

/** What a mark comes to: the field to store, and the row that counts its rounds. */
export interface SummonPlan { summon: TokenSummon; clock: Prisma.ActiveEffectUncheckedCreateInput | null }

/** Whether what was sent is a stored `summon`: a token's own sent back, or a copy of a token. */
export const isStoredSummon = (sent: SummonInput): boolean => sent.effectId !== undefined;

/**
 * What marking `tokenId` as sent comes to, or why it is refused; nothing is written. A copy of a summoned token is one
 * too, with the rounds the first has left, while the same cast still holds; else a plain token (null).
 */
export async function planSummon(tx: Prisma.TransactionClient, gm: { campaignId: string; userId: string }, tokenId: string, sent: SummonInput): Promise<{ refused: string } | { plan: SummonPlan | null }> {
  const { campaignId } = gm;
  const copy = isStoredSummon(sent);
  const refuse = (refused: string) => (copy ? { plan: null } : { refused });
  if (copy && sent.released) return { plan: null };
  const caster = await tx.character.findFirst({ where: { id: sent.casterCharacterId, campaignId }, select: { gameSystem: true, data: true } });
  if (!caster) return refuse('The caster is not a character of this campaign');
  if (sent.casterTokenId && (await tx.map.count({ where: { campaignId, tokens: { array_contains: [{ id: sent.casterTokenId, characterId: sent.casterCharacterId }] } } })) === 0) {
    return refuse('casterTokenId must name a token of the caster in this campaign');
  }
  let castAt: string | null = null;
  if (sent.concentration) {
    const refusal = await concentrationRefusal(tx, { ...gm, role: 'GM' }, { concentrationOf: sent.casterCharacterId, spellId: null, label: sent.spell });
    if (refusal) return refuse(typeof refusal === 'string' ? refusal : refusal.ask);
    const startedAt = (sheetAsRead(caster.gameSystem, caster.data) as { concentration?: { startedAt?: unknown } } | null)?.concentration?.startedAt;
    castAt = typeof startedAt === 'string' ? startedAt : null;
    if (copy && castAt !== (sent.castAt ?? null)) return { plan: null };
  }
  let rounds = sent.rounds ?? hostileRounds(sent.spell);
  if (copy) {
    const row = sent.effectId ? await tx.activeEffect.findFirst({ where: { id: sent.effectId, campaignId }, select: { remainingRounds: true } }) : null;
    if (sent.effectId && !row) return { plan: null };
    rounds = row?.remainingRounds ?? null;
  }
  const casterTokenId = sent.casterTokenId ?? null;
  const slotLevel = sent.slotLevel ?? null;
  const effectId = rounds === null ? null : randomUUID();
  return { plan: {
    summon: { casterCharacterId: sent.casterCharacterId, casterTokenId, spell: sent.spell, slotLevel, concentration: sent.concentration, effectId, castAt },
    clock: effectId === null ? null : {
      id: effectId, campaignId, targetTokenId: tokenId, appliedById: gm.userId, hidden: true, remainingRounds: rounds,
      clockTokenId: casterTokenId ?? getCombatState(campaignId).combatants.find((c) => c.characterId === sent.casterCharacterId)?.tokenId ?? null,
      // No concentration and no source sheet on the row: the token says who holds it, and only this file may decide what follows.
      effect: toJson({
        name: sent.spell, source: { kind: 'spell', name: sent.spell, id: `${CLOCK}${tokenId}` }, modifiers: [], duration: { rounds }, ...(slotLevel && { spellLevel: slotLevel }),
      }) as Prisma.InputJsonValue,
    },
  } };
}

/** Swap the clock of a token's old mark for the new one's, in the transaction that writes the token. */
export async function writeSummonClock(tx: Prisma.TransactionClient, campaignId: string, before: TokenSummon | null | undefined, plan: SummonPlan | null): Promise<void> {
  if (before?.effectId) await tx.activeEffect.deleteMany({ where: { id: before.effectId, campaignId } });
  if (plan?.clock) await tx.activeEffect.create({ data: plan.clock });
}

/** After a mark was written: the GM's pages are sent the clock, and a caster whose sheet let go of the spell meanwhile is caught up with. */
export async function afterSummonMarked(campaignId: string, plan: SummonPlan | null): Promise<void> {
  await bestEffort('summon marked', async () => {
    const io = getSocketInstance();
    await sendEffectsState(io, campaignId, await gmSockets(io, campaignId));
  });
  if (plan?.summon.concentration) await summonsAfterCharacter(campaignId, plan.summon.casterCharacterId);
}

// ── A cast's creatures ──

/** What a spell's creatures are, by creature type (SRD 5.1, each spell's text; Conjure Fey: "or a fey spirit that takes the form of a beast"). */
const CONJURED_TYPES: ReadonlyMap<string, readonly string[]> = new Map([
  ['conjure animals', ['beast']], ['conjure celestial', ['celestial']], ['conjure elemental', ['elemental']], ['conjure fey', ['fey', 'beast']],
  ['conjure minor elementals', ['elemental']], ['conjure woodland beings', ['fey']],
]);
/** How long they last, in rounds: a conjuring spell's hour, and the 24 hours a raised creature obeys. */
const CONJURED_ROUNDS = 600;
const RAISED_ROUNDS = 14400;

/** One choice a cast offers: how many creatures at most, and which. */
interface SummonOption { count: number; maxCr?: number; forms?: readonly string[] }

/** The choices of a spell with a slot, in the order of the rules' lists; null for a spell without any, or a slot it cannot use. */
function summonOptions(spell: string, slot: number): SummonOption[] | null {
  const raised = spellKey(spell) === 'animate dead' ? animateDeadCount(slot) : null;
  if (raised) return [{ count: raised.animate, forms: ANIMATE_DEAD_FORMS }];
  return spellKey(spell) === 'create undead' ? createUndeadOptions(slot) : conjureOptions(spell, slot);
}

const crText = (cr: number): string => (cr > 0 && cr < 1 ? `1/${1 / cr}` : String(cr));

/**
 * The mark each creature of this cast gets, or why the spell does not bring these: judged by the library rows the tokens name,
 * never by what a token says of itself. Whether the caster holds the spell is planSummon's to say, under the lock.
 */
export async function castSummons(campaignId: string, reader: LibraryReader, { casterCharacterId, casterTokenId, spell, slotLevel, option, tokens }: SummonCast): Promise<{ refused: string } | { summon: SummonInput }> {
  const refuse = (refused: string) => ({ refused });
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true } });
  if (campaign?.gameSystem !== 'FIFTH_EDITION') return refuse('Only a 5E campaign has these spells');
  const options = summonOptions(spell, slotLevel);
  if (!options) return refuse(summonOptions(spell, 9) ? `${spell} cannot be cast with a slot of level ${slotLevel}` : `${spell} brings no creatures this route knows`);
  const chosen = options[option];
  if (!chosen) return refuse(`${spell} has ${options.length} ${options.length === 1 ? 'choice' : 'choices'} with that slot`);
  if (tokens.length > chosen.count) return refuse(`${spell} brings at most ${chosen.count} with that slot and choice`);
  const ids = tokens.map((t) => t.creatureTemplateId);
  if (!ids.every((id): id is string => typeof id === 'string')) return refuse('Each creature must name its row of the library with creatureTemplateId');
  const rows = await prisma.creatureTemplate.findMany({
    where: { AND: [{ id: { in: ids }, OR: [{ campaignId: null }, { campaignId }] }, (await dmOnlyRule(campaignId, reader)).where] }, select: { id: true, name: true, challengeRating: true, creatureType: true, statBlock: true },
  });
  if (rows.length < new Set(ids).size) return refuse('A creature is not in this campaign\'s library');
  for (const row of rows) {
    const block = (row.statBlock ?? {}) as { challengeRating?: unknown; creatureType?: unknown };
    if (chosen.forms) {
      if (!chosen.forms.includes(row.name.trim().toLowerCase())) return refuse(`${spell} does not make a ${row.name}: ${chosen.forms.join(' or ')} only`);
      continue;
    }
    const types = CONJURED_TYPES.get(spellKey(spell))!;
    const type = creatureTypeWord(row.creatureType ?? (typeof block.creatureType === 'string' ? block.creatureType : undefined));
    if (!type || !types.includes(type)) return refuse(`${row.name} is no ${types.join(' or ')}`);
    const cr = parseChallengeRating(row.challengeRating ?? (block.challengeRating as string | number | undefined));
    if (cr === null) return refuse(`${row.name} has no challenge rating to read`);
    if (cr > chosen.maxCr!) return refuse(`${row.name} is above challenge rating ${crText(chosen.maxCr!)}`);
  }
  const raised = outlastsControl(spell);
  return { summon: { casterCharacterId, casterTokenId: casterTokenId ?? null, spell, slotLevel, concentration: !raised, rounds: raised ? RAISED_ROUNDS : CONJURED_ROUNDS } };
}

// ── Ending ──

type Summoned = Token & { summon: TokenSummon };
const isSummoned = (t: Token): t is Summoned => !!t.summon && typeof t.summon === 'object';

/** The disposition of a caster's creatures: its own side (services/sides.ts), whatever its token says or leaves out. A caster on no map goes by its sheet. */
export async function summonDisposition(campaignId: string, { casterCharacterId, casterTokenId }: Pick<SummonCast, 'casterCharacterId' | 'casterTokenId'>): Promise<'friendly' | 'neutral' | 'hostile'> {
  const maps = casterTokenId ? await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } }) : [];
  const caster = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.id === casterTokenId) ?? ({ id: 'caster', type: 'player', characterId: casterCharacterId } as Token);
  const side = (await sidesOf(campaignId, [caster])).get(caster.id) ?? 'neutral';
  return side === 'party' ? 'friendly' : side;
}

/** What becomes of a summoned creature: it goes, or it stays without its caster, `hostile` or as it was. */
type Fate = 'gone' | 'hostile' | 'uncontrolled';
type Decide = (token: Summoned) => Fate | null;
/** Reads through `db` whatever the fates hang on besides the token. Asked again under the map's lock, so no token is judged by what was read before it was marked. */
type Judge = (db: Pick<Prisma.TransactionClient, 'character'>) => Promise<Decide>;

/** What a clock that ended does to a creature. */
const fateOfTime = (t: Summoned): Fate => (outlastsControl(t.summon.spell) ? 'uncontrolled' : 'gone');

/** What the end of its caster's concentration does to one. */
const fateOfBroken = (t: Summoned): Fate => (hostileRounds(t.summon.spell) === null ? 'gone' : 'hostile');

type GmSocket = Recipient & EffectsRecipient & { emit(event: string, data: unknown): unknown };
async function gmSockets(io: Server, campaignId: string): Promise<GmSocket[]> {
  return stillInCampaign(await campaignSockets(io, campaignId), campaignId).map((s) => s as unknown as GmSocket).filter((s) => s.role === 'GM');
}

/** A line to the GMs alone, as a turn hook's notice reaches them. */
async function tellGms(campaignId: string, text: string, token?: Summoned): Promise<void> {
  const effect = token?.summon.spell ?? 'Summoned creatures';
  await bestEffort('summon notice', async () => {
    for (const s of await gmSockets(getSocketInstance(), campaignId)) s.emit('effect.hook', { effect, text: `${effect}: ${text}`, ...(token && { tokenId: token.id }) });
  });
}

/** Run a check that follows a change already saved. Where it fails, the tokens it did not reach stay as they are and the GMs are told. Never throws. */
async function checked(what: string, campaignId: string, check: () => Promise<void>): Promise<void> {
  try {
    await check();
  } catch (error) {
    logger.warn(`${what} failed; the change stands`, { err: error, campaignId });
    await tellGms(campaignId, 'whether one of them has ended with its spell could not be checked. Remove it by hand if it has.');
  }
}

/** Whether some player or spectator at the table now is sent one of these tokens, in sight or not: the order lists it out of sight too. */
async function sentToSomePlayer(io: Server, campaignId: string, mapId: string, tokens: readonly Token[]): Promise<boolean> {
  const [campaign, map] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
    prisma.map.findUnique({ where: { id: mapId }, select: FOG_SELECT }),
  ]);
  if (campaign?.currentMapId !== mapId) return false;
  const cover = await fogCoverOf(campaignId, map && { ...map, tokens });
  const members = (await campaignSockets(io, campaignId)).map((s) => s as unknown as AuthenticatedFields).flatMap(({ role, userId }) => (role !== 'GM' && userId ? [{ role: role ?? 'PLAYER', userId }] : []));
  const spirit = await getSpiritVisibilityBatch(campaignId, members.map((m) => m.userId));
  return members.some((m) => filterTokensByRole(cover, tokens, m.role, spirit.get(m.userId) ?? false, m.userId).length > 0);
}

const mapsWith = (campaignId: string, tokens: ReadonlyArray<Record<string, unknown>>) =>
  prisma.map.findMany({ where: { campaignId, OR: tokens.map((t) => ({ tokens: { array_contains: [t as Prisma.InputJsonObject] } })) }, select: { id: true, tokens: true } });

/** Settle every summoned creature of these maps that `decide` has a fate for. A map that fails keeps its tokens, and the GM is told; the others go on. */
async function settle(campaignId: string, maps: ReadonlyArray<{ id: string; tokens: Prisma.JsonValue }>, judge: Judge): Promise<void> {
  const decide = await judge(prisma);
  for (const map of maps) {
    const meant = readTokens(map.tokens).filter(isSummoned).filter((t) => decide(t) !== null);
    if (meant.length === 0) continue;
    try {
      await settleMap(campaignId, map.id, meant, judge);
    } catch (error) {
      logger.warn('a summoned creature was not settled; its token stays', { err: error, campaignId, mapId: map.id });
      for (const t of meant) await tellGms(campaignId, `${t.name || 'the creature'} should have ended with the spell, but its token could not be changed. Remove it by hand.`, t);
    }
  }
}

async function settleMap(campaignId: string, mapId: string, meant: readonly Summoned[], judge: Judge): Promise<void> {
  const io = getSocketInstance();
  // Who is sent a bound token now, told to drop the sheet's hit points once it is gone (services/sheetHp.ts).
  const readers = new Map<string, Set<string>>();
  for (const { characterId } of meant) if (characterId) readers.set(characterId, await sheetHpReaders(io, campaignId, characterId).catch(() => new Set<string>()));

  const done = await withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const before = readTokens(map?.tokens ?? null);
    // Decided on the tokens as they are now, by what is read after them: one the GM has kept since is no summon any more, one marked since has a cast of its own.
    const decide = await judge(tx);
    const fates = new Map(before.filter(isSummoned).flatMap((t) => { const fate = decide(t); return fate ? [[t.id, fate] as const] : []; }));
    if (fates.size === 0) return null;
    const gone = before.filter(isSummoned).filter((t) => fates.get(t.id) === 'gone');
    const freed = before.filter(isSummoned).filter((t) => fates.has(t.id) && fates.get(t.id) !== 'gone');
    let next = before.filter((t) => fates.get(t.id) !== 'gone');
    // A creature handed to nobody lets go of its couplings, as with any new controller.
    for (const t of freed) next = uncouple(next, t.id);
    next = untangleMounts(next).map((t) => {
      const fate = fates.get(t.id);
      if (!fate || !isSummoned(t)) return t;
      return { ...t, controlledBy: null, ...(fate === 'hostile' && { disposition: 'hostile' as const }), summon: { ...t.summon, released: true as const } };
    });
    await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(next) } });
    const ids = gone.map((t) => t.id);
    // What ends on somebody else (its concentration, its hold) is told, although the creature itself never was.
    const onThem = await tx.activeEffect.count({ where: { campaignId, targetTokenId: { in: ids } } });
    const rows: EndedRow[] = [];
    const ended = await endEffectsOfTokens(campaignId, gone, tx, rows);
    return { gone, freed, fates, rows, ended, elsewhere: ended > onThem, changed: next.filter((t) => !before.includes(t)) };
  });
  if (!done) return;
  // The order loses them in the same breath: nothing is awaited between the write and this.
  const orderBefore = { ...getCombatState(campaignId) };
  const { currentTokenId: prev, lairRound } = orderBefore;
  const ids = new Set(done.gone.map((t) => t.id));
  const inOrder = ids.size > 0 && removeCombatants(campaignId, (c) => ids.has(c.tokenId));
  const now = getCombatState(campaignId);
  const passed = inOrder && now.currentTokenId !== prev;

  // Stored: from here on a failure to tell somebody changes nothing.
  if (ids.size > 0) await dropMootOpportunities(campaignId);
  let told = true;
  await bestEffort('summon ended: who is told', async () => { told = await sentToSomePlayer(io, campaignId, mapId, [...done.gone, ...done.freed]); });
  await bestEffort('summon ended: map', async () => {
    if (told) {
      const map = await prisma.map.findUnique({ where: { id: mapId } });
      if (map) await broadcastMapData(io, campaignId, map);
      return;
    }
    for (const s of await gmSockets(io, campaignId)) {
      for (const tokenId of ids) s.emit('token:disappeared', { tokenId, mapId });
      for (const token of done.changed) s.emit('token:appeared', { token, mapId });
    }
  });
  if (done.freed.length > 0) await zonesAfterSides(io, campaignId, [mapId]);
  await bestEffort('summon ended: order', async () => {
    // A turn that passed is everybody's to know, as after Next.
    if (told || passed) await resendInitiative(campaignId, { evenWhenEmpty: inOrder });
    else if (inOrder || now.combatants.length > 0) await sendInitiativeState(io, campaignId, await gmSockets(io, campaignId));
  });
  if (passed) await tellCountPassed(io, campaignId, lairRound);
  await bestEffort('summon ended: effects', async () => {
    if (told ? done.ended > 0 || done.freed.length > 0 : done.elsewhere) await resendEffects(campaignId, io);
    else if (done.ended > 0) await sendEffectsState(io, campaignId, await gmSockets(io, campaignId));
    await clearEffectConditions(done.rows);
    // What a creature that went concentrated on goes too, its areas with it.
    for (const tokenId of ids) await endConcentrationOf(campaignId, { tokenId }, ({ token }) => !token);
  });
  if (ids.size > 0) await bestEffort('summon ended: crossing cards', () => dropStaleCrossings(io, campaignId));
  if (told) {
    for (const { characterId, controlledBy } of [...done.gone, ...done.freed]) {
      if (!characterId) continue;
      await bestEffort('summon ended: sheet hit points', () => resendSheetHp(io, campaignId, characterId, readers.get(characterId), done.gone));
      if (controlledBy) await bestEffort('summon ended: sheet readers', () => sheetControlChanged(io, campaignId, characterId, controlledBy));
    }
  }
  for (const t of done.freed) {
    await tellGms(campaignId, done.fates.get(t.id) === 'hostile'
      ? `the caster's concentration is broken. ${t.name || 'The creature'} stays, hostile and controlled by nobody, until its hour is over.`
      : `the caster's control of ${t.name || 'the creature'} is over. It stays, controlled by nobody.`, t);
  }
  // The acting creature went: the turn passed on, with its hooks, as when it is taken out of the order by hand (initiative.ts removeCombatant).
  if (passed) {
    await onTurnChange(io, campaignId, turnChange(orderBefore, now));
    await bestEffort('summon ended: death save', () => promptDeathSave(io, campaignId));
  }
}

/** Whether this sheet still holds the cast that summoned the creature: its spell, and no newer cast of it. */
function holdsSummon(sheet: unknown, { spell, castAt }: TokenSummon): boolean {
  return holdsArea(sheet, { spellId: null, label: spell }, null)
    && concentrationChange({ concentration: { spell, startedAt: castAt } }, sheet) !== 'recast';
}

/** Whether a sheet is at 0 hit points: the character's own, a form's come on top. One nobody has filled in yet has 0 of 0, and has not dropped. */
function isDown(sheet: unknown): boolean {
  const hp = (sheet as { hp?: { current?: unknown; maximum?: unknown } } | null)?.hp;
  return typeof hp?.maximum === 'number' && hp.maximum > 0 && typeof hp.current === 'number' && hp.current <= 0;
}

/**
 * A character's sheet changed: the creatures its concentration held that it no longer holds or, at 0 hit points, cannot
 * hold (that concentration ends then too), or all of them where it is no longer in the campaign; and a summoned creature that has this sheet and is at 0 hit points. Judged by the stored sheet, read under the map's lock after its tokens:
 * a token is marked under that lock, against the sheet as it then is, so a change settled late cannot reach a newer cast's. Never throws.
 */
export async function summonsAfterCharacter(campaignId: string, characterId: string): Promise<void> {
  await checked('summons.concentration', campaignId, async () => {
    const maps = await mapsWith(campaignId, [{ summon: { casterCharacterId: characterId } }, { characterId }]);
    if (!maps.some((m) => readTokens(m.tokens).some(isSummoned))) return;
    const automated = (await campaignConcentrationMode(campaignId)) === 'auto';
    const lost: TokenSummon[] = [];
    await settle(campaignId, maps, async (db) => {
      const stored = await db.character.findFirst({ where: { id: characterId, campaignId }, select: { gameSystem: true, data: true } });
      // It left the campaign or was deleted: nobody concentrates any more.
      if (!stored) return (t) => (t.summon.casterCharacterId !== characterId || !t.summon.concentration || t.summon.released ? null : fateOfBroken(t));
      if (stored.gameSystem !== 'FIFTH_EDITION') return () => null;
      const sheet = sheetAsRead(stored.gameSystem, stored.data);
      const down = isDown(sheet);
      return (t) => {
        if (t.characterId === characterId && down && goneAtZero(t.summon.spell)) return 'gone';
        if (t.summon.casterCharacterId !== characterId || !t.summon.concentration || t.summon.released) return null;
        const held = holdsSummon(sheet, t.summon);
        if (held && !(down && automated)) return null;
        if (held) lost.push(t.summon);
        return fateOfBroken(t);
      };
    });
    if (lost.length === 0) return;
    // That cast's alone, and only while they are still down: read again under the sheet's lock.
    const { character, ended } = await endConcentrationOf(campaignId, { characterId }, (data) => {
      const now = sheetAsRead('FIFTH_EDITION', data as Prisma.JsonValue);
      return isDown(now) && lost.some((s) => holdsSummon(now, s));
    });
    if (ended) await emitCharacterUpdated(campaignId, character, { characterId, tokensChanged: false });
  });
}

/** This one cast of a character's is over, whatever its sheet concentrates on by now (the DM's Undo, services/takeBack.ts): what it summoned ends as with a broken concentration. Never throws. */
export async function endSummonsOfCast(campaignId: string, characterId: string, castAt: string | null): Promise<void> {
  await checked('summons.cast', campaignId, async () => {
    await settle(campaignId, await mapsWith(campaignId, [{ summon: { casterCharacterId: characterId } }]), async () => (t) =>
      (t.summon.casterCharacterId === characterId && t.summon.concentration && !t.summon.released && (t.summon.castAt ?? null) === castAt ? fateOfBroken(t) : null));
  });
}

/** A token without a sheet took damage: a summoned one at 0 hit points disappears, where its spell says so. Never throws. */
export async function summonAfterDamage(campaignId: string, tokenId: string): Promise<void> {
  await checked('summons.zeroHp', campaignId, async () => {
    await settle(campaignId, await mapsWith(campaignId, [{ id: tokenId }]), async () => (t) =>
      (t.id === tokenId && !t.characterId && typeof t.hp?.current === 'number' && t.hp.current <= 0 && goneAtZero(t.summon.spell) ? 'gone' : null));
  });
}

/**
 * Rows that have just ended, by any path: a clock among them takes its creature with it. One that ran out was the spell's
 * whole time, so the caster's concentration on it ends too. Never throws.
 */
export async function summonsOfEndedRows(rows: ReadonlyArray<Pick<EndedRow, 'id' | 'campaignId' | 'effect' | 'remainingRounds'>>): Promise<void> {
  const clocks = new Map(rows.filter(isSummonClock).map((r) => [r.id, r]));
  if (clocks.size === 0) return;
  const { campaignId } = [...clocks.values()][0];
  await checked('summons.time', campaignId, async () => {
    const maps = await mapsWith(campaignId, [...clocks.keys()].map((effectId) => ({ summon: { effectId } })));
    const timed = maps.flatMap((m) => readTokens(m.tokens)).filter(isSummoned).filter((t) => clocks.has(t.summon.effectId ?? ''));
    await settle(campaignId, maps, async () => (t) => (clocks.has(t.summon.effectId ?? '') ? fateOfTime(t) : null));
    const held = new Map(timed
      .filter(({ summon }) => summon.concentration && !summon.released && (clocks.get(summon.effectId!)!.remainingRounds ?? 1) <= 0)
      .map(({ summon }) => [`${summon.casterCharacterId} ${summon.spell}`, { concentrationOf: summon.casterCharacterId, spellId: null, label: summon.spell }]));
    await endConcentrationOfAreas(campaignId, [...held.values()]);
  });
}

let unhook: (() => void) | null = null;

/** Follow every sheet that is sent (areaConcentration.ts listens the same way), once per process. */
export function registerSummonHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated((event) => {
    if (event.gameSystem === 'FIFTH_EDITION') inBackground('summons', async () => { await summonsAfterCharacter(event.campaignId, event.characterId); });
  });
}
