// Added for Mistwarden on 2026-12-25.
/**
 * What a stat block creature concentrates on (SRD 5.1, Spellcasting: Concentration): begun by its cast and by an area
 * placed for it, and the save its damage asks for. Kept on its token (utils/creatureState.ts `concentration`), the GM's
 * alone; how it ends is services/concentration.ts, the same function as a character's.
 *
 * - `castConcentration`: a new cast of a concentration spell through `combat.request`, by the campaign's `concentration`
 *   automation as the sheet's cast goes (frontend utils/sheetMechanics.ts concentrationOnCast). `auto`: the old one ends,
 *   the new one begins. `suggest`: where another spell is held the GM is asked first (refused with `anyway: true`, and
 *   cast when the request says `anyway`). `manual`: a cast changes nothing, the GM starts and ends it by hand.
 *   A player who controls the creature is never asked, nor answered sooner or later or otherwise than where it holds
 *   nothing: the change is made after the answer, and the GM is told what ended.
 * - `areaConcentration`: an area placed for the creature (`concentrationOf`: its token). One of the spell it concentrates on
 *   belongs to that cast; with none held it begins the concentration; another one held is ended in `auto`, else the GM is asked
 *   as for a cast, in the same words.
 * - `creatureHurt`: its hit points fell. The save is noted with them (withSaveOwed); in `auto` it is rolled at once and
 *   a failure ends the concentration, else the GM's card asks. The roll is the GMs' alone, as the state is.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { saveTaken, type PendingConcentrationSave } from '../utils/concentrationSaves';
import { readCreatureState, storedCreatureState, type CreatureConcentration } from '../utils/creatureState';
import { transformSpell } from '../utils/rules/transform';
import { spellEffectFor } from '../utils/rules/effects/srdSpells';
import type { Effect } from '../utils/rules/effects/model';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { getState as getCombatState } from '../websocket/initiativeState';
import type { Token } from '../websocket/shared';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
// Cycles (each reaches this file), used at call time only.
import { notRecorded } from './appliedChanges';
import { CAST_SAVE_MS, holdsArea } from './areaConcentration';
import { endConcentrationOf, type NewConcentration } from './concentration';
import { forHit, hitStands, saveBack, saveHeld, saveTakenOff, type SaveHit } from './concentrationHits';
import { isStatBlockCreature, sendCreatureState } from './creatureCombat';
import { rollRowSave, tell } from './effectClock';
import { spellRowsInPlay } from './featureMappings';

export type ConcentrationMode = 'auto' | 'suggest' | 'manual';

/** The campaign's `concentration` automation mode; `suggest` where it never set one. */
export function concentrationModeOf(automation: unknown): ConcentrationMode {
  const mode = (automation as { concentration?: unknown } | null | undefined)?.concentration;
  return mode === 'auto' || mode === 'manual' ? mode : 'suggest';
}
export async function concentrationMode(campaignId: string): Promise<ConcentrationMode> {
  return concentrationModeOf((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } }))?.automation);
}

export interface Spell { id?: string | null; name: string }

/** What the GM is asked before a creature's concentration ends for another spell: the same words for a cast at nothing, at a target and at an area. */
const endsHeld = (token: Token, held: string, spell: string, doing = 'Casting') => `${tokenDisplayName(token)} is concentrating on ${held}. ${doing} ${spell} ends it.`;

const heldBy = (token: Token | undefined) => readCreatureState(token?.creatureState).concentration;
export const sameSpell = (held: Pick<CreatureConcentration, 'spell' | 'librarySpellId'>, spell: Spell) => holdsArea({ concentration: held }, { spellId: spell.id ?? null, label: spell.name }, spell.name);

/** A concentration on `spell` that begins now. */
export function begun(campaignId: string, spell: Spell): CreatureConcentration {
  const { active, round } = getCombatState(campaignId);
  return { spell: spell.name.slice(0, 200), ...(spell.id && { librarySpellId: spell.id }), startedAt: new Date().toISOString(), ...(active && round > 0 && { round }) };
}

/** The effects and areas a creature's concentration holds up, by id. */
export async function heldUp(campaignId: string, tokenId: string): Promise<NewConcentration['held']> {
  const [effects, areas] = await Promise.all([
    prisma.activeEffect.findMany({ where: { campaignId, concentrationOf: tokenId }, select: { id: true } }),
    prisma.mapArea.findMany({ where: { concentrationOf: tokenId, map: { campaignId } }, select: { id: true } }),
  ]);
  return { effects: effects.map((e) => e.id), areas: areas.map((a) => a.id) };
}

const noticeRow = (tokenId: string) => ({ id: `concentration:${tokenId}`, targetTokenId: tokenId, targetCharacterId: null, sourceCharacterId: null, sourceTokenId: null, hidden: true });
const notice = (spell: string): Effect => ({ name: 'Concentration', source: { kind: 'spell', name: spell }, modifiers: [] });

/** What a new cast ends of what is `held`. `again`: of the spell held already, whose area placed just before for this cast stays. */
export async function endedByCast(held: NewConcentration['held'], again: boolean): Promise<NewConcentration['held']> {
  if (!again) return held;
  // shortcut: an area of the same spell placed in the last 30 seconds is taken for this cast's own (placed first, then cast); link the area to its cast if that ever matters.
  const own = await prisma.mapArea.findMany({ where: { id: { in: held.areas }, createdAt: { gte: new Date(Date.now() - CAST_SAVE_MS) } }, select: { id: true } });
  return { ...held, areas: held.areas.filter((id) => !own.some((a) => a.id === id)) };
}

export type CastConcentration = { refusal: string } | { begin: () => Promise<void> } | null;

/**
 * What a new cast by `actor` does to its concentration: refused until the GM has agreed, or `begin`, to be called once
 * where the cast was accepted. Null where it changes nothing. Call it before the cast puts anything on: what is held then
 * is what the old concentration held.
 */
export async function castConcentration(
  io: Server, { campaignId, gm, actor, spell, row, automation, anyway, holding }: {
    campaignId: string; gm: boolean; actor: Token; spell: Spell; row: { id: string; name: string; concentration: boolean } | null; automation: unknown; anyway: boolean;
    /** The spell is only held for now (services/heldSpells.ts), which takes concentration whatever the spell. */
    holding?: 'readied' | 'casting';
  },
): Promise<CastConcentration> {
  const mode = concentrationModeOf(automation);
  if (!isStatBlockCreature(actor) || mode === 'manual' || !(holding || row?.concentration || transformSpell(spell.name)?.concentration || spellEffectFor(spell.name, await spellRowsInPlay(campaignId, spell))?.concentration)) return null;
  const cast: Spell = row ?? spell;
  const held = heldBy(actor);
  // Held anew is no cast again: what the spell held up before ends.
  const again = !!held && !holding && sameSpell(held, cast);
  const name = tokenDisplayName(actor);
  if (gm && held && !again && mode === 'suggest' && !anyway) return { refusal: endsHeld(actor, held.spell, cast.name, holding === 'readied' ? 'Readying' : undefined) };
  const old = await heldUp(campaignId, actor.id);
  return {
    begin: () => bestEffort('creature.concentration', async () => {
      await endConcentrationOf(campaignId, { tokenId: actor.id }, ({ token }) => isStatBlockCreature(token ?? undefined), { next: { ...begun(campaignId, cast), ...(holding && { holding }) }, held: await endedByCast(old, again) });
      if (!gm && held && !again) await tell(io, campaignId, noticeRow(actor.id), notice(held.spell), `${name} ${holding === 'readied' ? 'readies' : 'casts'} ${cast.name}: its concentration on ${held.spell} ended.`, null);
    }),
  };
}

/** What is asked before an area is placed for this creature, or null (`anyway`: answered with yes): under the map's lock, `token` as it is there. */
export async function areaRefusal(campaignId: string, token: Token, spell: Spell, anyway: boolean): Promise<string | null> {
  const held = heldBy(token);
  if (!held || anyway || sameSpell(held, spell) || (await concentrationMode(campaignId)) === 'auto') return null;
  return endsHeld(token, held.spell, spell.name);
}

/** The area `areaId` now lies there for the creature: its concentration on that spell, unless it is of the cast already held. */
export async function areaConcentration(campaignId: string, tokenId: string, spell: Spell, areaId: string): Promise<void> {
  const old = await heldUp(campaignId, tokenId);
  await endConcentrationOf(campaignId, { tokenId }, ({ concentration, token }) => isStatBlockCreature(token ?? undefined) && !(concentration && sameSpell(concentration, spell)),
    { next: begun(campaignId, spell), held: { ...old, areas: old.areas.filter((id) => id !== areaId) } });
}

// ── The save for damage ──

/**
 * The oldest save a creature owes taken off its token (`keep`: the failed one offered first), or `back` put in front
 * again, with `of` only while the concentration begun then is held, under the map's lock, with the hit it came with; null where there is none.
 */
async function takeSave(campaignId: string, mapId: string, tokenId: string, { back, hit = null, of, keep }: { back?: PendingConcentrationSave; hit?: SaveHit | null; of?: string; keep?: boolean | 'offer' } = {}): Promise<{ save: PendingConcentrationSave; held: CreatureConcentration; token: Token; hit: SaveHit | null } | null> {
  return withMapsLocked([mapId], async (tx) => {
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
    const tokens = readTokens(map?.tokens ?? null);
    const index = tokens.findIndex((t) => t.id === tokenId);
    const held = heldBy(tokens[index]);
    const taken = held && (!of || held.startedAt === of) && isStatBlockCreature(tokens[index]) ? saveTaken(held, back, keep) : null;
    if (!taken) return null;
    const token = { ...tokens[index], creatureState: storedCreatureState({ ...readCreatureState(tokens[index].creatureState), concentration: taken.held }) };
    tokens[index] = token;
    const its = back ? hit : await saveTakenOff(tx, campaignId, tokenId, held!.pendingSaves ?? [], taken.save);
    if (back) await saveBack(tx, hit, back);
    // A failed one offered comes and goes with its hit.
    const write = () => tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } }).then(() => undefined);
    await (taken.save.total === undefined ? write() : forHit(campaignId, its, write));
    return { ...taken, token, hit: its };
  });
}

/** Take the oldest save owed off unrolled: rolled at the table by hand, or not wanted. `offer`: the failed one offered, and no other. */
export async function dismissSave(io: Server, campaignId: string, mapId: string, tokenId: string, offer?: boolean): Promise<{ error: string } | null> {
  const taken = await takeSave(campaignId, mapId, tokenId, { keep: offer ? 'offer' : true });
  if (!taken) return offer ? null : { error: 'It owes no concentration save' }; // an offer already answered
  await sendCreatureState(io, campaignId, mapId, taken.token);
  return null;
}

/**
 * Roll the oldest Constitution save a creature owes: its stat block's bonus, its traits, conditions and effects counted
 * (effectClock.ts rollRowSave), secret and the GMs' alone. A failure ends the concentration in `auto`; else the GM's card
 * offers it. `concentration.result` goes to the GMs, with the creature's token in place of a character. The save stays owed
 * where it could not be rolled.
 */
export async function rollSave(io: Server, campaignId: string, mapId: string, tokenId: string): Promise<{ error: string } | null> {
  const taken = await takeSave(campaignId, mapId, tokenId);
  if (!taken) return { error: 'It owes no concentration save' };
  const { save, held, token, hit } = taken;
  const rolled = await rollRowSave(io, campaignId, noticeRow(tokenId), 'con', 'Concentration', save.dc, undefined, { ...(save.disadvantage && { disadvantage: 'The damage' }), tags: { toConcentrate: true } }).catch(() => null);
  if (rolled?.passed == null) {
    await takeSave(campaignId, mapId, tokenId, { back: save, hit });
    return { error: 'The save could not be rolled' };
  }
  let ended = false;
  // Its hit taken back while it was rolled, it ends nothing.
  const stands = rolled.passed || await hitStands(hit);
  if (rolled.passed) await saveHeld(hit, save);
  // A held spell is lost by a failed save in every mode that keeps one.
  if (!rolled.passed && stands && (held.holding || (await concentrationMode(campaignId)) === 'auto')) {
    ({ ended } = await forHit(campaignId, hit, () => endConcentrationOf(campaignId, { tokenId }, ({ concentration }) => concentration?.startedAt === held.startedAt)));
  }
  // Left to the GM to end: kept on the token as the offer, so a reload does not lose it.
  const offered = !rolled.passed && !ended && stands ? await takeSave(campaignId, mapId, tokenId, { back: { ...save, total: rolled.total }, hit, of: held.startedAt }) : null;
  if (!ended) await sendCreatureState(io, campaignId, mapId, offered?.token ?? token);
  const result = { tokenId, mapId, spell: held.spell, total: rolled.total, passed: rolled.passed, ended, dc: save.dc, damage: save.damage };
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('concentration.result', result);
  }
  return null;
}

/** A creature's hit points were written with a save owed: the GM is sent it, and in `auto` it is rolled. Not to be waited for: whoever dealt the damage must not be answered later for it.
 * What it ends it keeps with its own hit, not with the event that is being applied. */
export const creatureHurt = (io: Server, campaignId: string, mapId: string, tokenId: string): Promise<void> => notRecorded(() => bestEffort('creature.concentration.save', async () => {
  if ((await concentrationMode(campaignId)) === 'auto') {
    // As many as it owes; another change that rolls at the same moment takes its own.
    while (!(await rollSave(io, campaignId, mapId, tokenId)));
    return;
  }
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true } });
  const token = readTokens(map?.tokens ?? null).find((t) => t.id === tokenId);
  if (token) await sendCreatureState(io, campaignId, mapId, token);
}));
