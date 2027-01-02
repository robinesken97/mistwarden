// Added for Mistwarden on 2026-12-18 (D2).
/**
 * Areas a caster's concentration holds (`MapArea.concentrationOf`): a wall,
 * Spike Growth, Flaming Sphere. SRD 5.1, Spellcasting, Concentration: "If you
 * lose concentration, such a spell ends."
 *
 * - A stat block creature's concentration is on its token (`concentrationOf` is then the token's id): an area the DM
 *   places for it begins it (services/creatureConcentration.ts), and what is said of a caster below holds for it too.
 * - Placing: the area names the character that cast it. The DM may name any
 *   5E character of the campaign, a player only their own, and the sheet
 *   must concentrate on that spell now (cast it from the sheet first): an
 *   area held by nothing would end at the sheet's next change.
 * - Ending: whenever a character's sheet is sent (onCharacterUpdated: the
 *   sheet saved, a concentration save failed, a rest), each area it holds
 *   whose spell neither that sheet nor the stored one concentrates on ends, as
 *   a clock that ran out ends one (areaZones.ts endAreas).
 * - The other way round: an area that ends otherwise (dispelled by another
 *   spell, erased by hand, its clock ran out) ends the caster's concentration
 *   on that spell as a failed save ends it (endConcentrationOfAreas). One
 *   erased by hand does so only as the last main area of the spell
 *   (anotherAreaOfSpellLies).
 *   The last effect it held does the same where it is the whole spell, or
 *   the spell itself is over (endConcentrationOfEffects).
 * - A spell cast again from the sheet while its concentration is held starts
 *   it afresh (a new `startedAt`): the areas of the cast before end when that
 *   sheet is saved (areasOfRecast, PUT /characters/:id). Not when the map
 *   places a cast: its pieces are placed one by one, after the sheet.
 * - The spell: the sheet's `concentration.librarySpellId` against the area's
 *   `spellId` where both are known, else its `concentration.spell` against the
 *   spell's name (the library's, else the area's label, which a burning side
 *   extends: "Wall of Fire (burning side)").
 * - Wall of Stone: "If you maintain your concentration on this spell for its
 *   whole duration, the wall becomes permanent". Its clock running out while
 *   the caster still holds it lets go of both clock and caster: it stays
 *   (permanentAtClockEnd).
 */

import type { ActiveEffect, MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { endConcentrationOf } from './concentration';
// Cycles (both reach this file), used at call time only.
import { areaRefusal, type Spell } from './creatureConcentration';
import { isStatBlockCreature, mapOfToken } from './creatureCombat';
import { readCreatureState } from '../utils/creatureState';
import type { Token } from '../websocket/shared';
import { sheetReadByPlayers, sheetReadRule } from './sheetHp';
// A cycle (transform.ts reaches this file), used at call time only.
import { isFormRow } from './transform';
import { effectIsWholeSpell, spellEffectFor, srdSpellVariants } from '../utils/rules/effects/srdSpells';
import type { Effect } from '../utils/rules/effects/model';
import logger from '../utils/logger';
import type { CombatEvent } from '../utils/rules/effects/combatEvent';
import type { Server } from 'socket.io';
import { playsSheet } from '../utils/standIns';

/** The sheet's concentration as the 5E sheet keeps it (the sheet's cast, useSpellCast). */
interface Held { spell?: unknown; librarySpellId?: unknown; startedAt?: unknown }

const heldOf = (sheet: unknown): Held | null => {
  const c = (sheet as { concentration?: unknown } | null)?.concentration;
  return c && typeof c === 'object' ? (c as Held) : null;
};

const lower = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

/**
 * Whether this sheet concentrates on the area's spell. `spellName`: the
 * library spell's name for the area's `spellId`, where there is one.
 */
export function holdsArea(sheet: unknown, area: Pick<MapArea, 'spellId' | 'label'>, spellName: string | null): boolean {
  const held = heldOf(sheet);
  if (!held) return false;
  if (typeof held.librarySpellId === 'string' && held.librarySpellId && area.spellId) return held.librarySpellId === area.spellId;
  const spell = lower(held.spell);
  const name = lower(spellName ?? area.label);
  // An area that names no spell is held by no concentration (erasing it must not end an unrelated one).
  if (!name) return false;
  // The sheet names no spell: it holds what the area names.
  if (!spell) return true;
  return name === spell || name.startsWith(`${spell} (`);
}

const time = (value: unknown) => (typeof value === 'string' ? Date.parse(value) : NaN);

/**
 * How a sheet's concentration moved between two saves while it held one both times: `switched` to another spell, or
 * `recast` (the same spell with a NEWER `startedAt`, SRD 5.1: a new cast of a concentration spell ends the one before;
 * an older one is a stale save and changes nothing). Two that name no spell and no library spell are the same.
 * Judged on the sheet's save, never when an area is placed.
 */
export function concentrationChange(before: unknown, after: unknown): 'switched' | 'recast' | null {
  const [was, now] = [heldOf(before), heldOf(after)];
  if (!was || !now) return null;
  const [wasId, nowId] = [was.librarySpellId, now.librarySpellId];
  const bothIds = typeof wasId === 'string' && !!wasId && typeof nowId === 'string' && !!nowId;
  const sameSpell = bothIds ? wasId === nowId : lower(was.spell) === lower(now.spell);
  if (!sameSpell) return 'switched';
  const [from, to] = [time(was.startedAt), time(now.startedAt)];
  return !Number.isNaN(to) && (Number.isNaN(from) || to > from) ? 'recast' : null;
}

/** The areas this character held before a cast again of its spell: of that spell only. Another spell ends the old areas through areasLetGo. */
export async function areasOfRecast(campaignId: string, characterId: string, before: unknown, after: unknown): Promise<MapArea[]> {
  if (concentrationChange(before, after) !== 'recast') return [];
  return areasLetGoWhere(campaignId, characterId, before, true);
}

/**
 * The ids of the effects this character's concentration held, of the spell the sheet concentrated on (`before`) only, by the spell each
 * names. Not those of the cast the save belongs to (`after`: the sheet being saved): the client sends a cast's request first and saves
 * the sheet after, so a spell cast again while it is held would otherwise end the rows it has just put on.
 */
export async function effectsOfConcentration(campaignId: string, characterId: string, before: unknown, after?: unknown): Promise<string[]> {
  const ofThisCast = after === undefined ? new Set<string>() : await effectsOfCastJustMade(campaignId, characterId, after);
  const rows = await prisma.activeEffect.findMany({ where: { campaignId, concentrationOf: characterId }, select: { id: true, effect: true } });
  return rows.filter((r) => {
    if (ofThisCast.has(r.id)) return false;
    return holdsEffect(before, r.effect);
  }).map((r) => r.id);
}

/** The spell an effect row names. */
const spellOfEffect = (stored: unknown): string => {
  const effect = stored as { name?: unknown; source?: { name?: unknown } } | null;
  return String(effect?.source?.name ?? effect?.name ?? '');
};

/** Whether this sheet concentrates on the spell an effect row names. */
const holdsEffect = (sheet: unknown, stored: unknown): boolean => holdsArea(sheet, { spellId: null, label: spellOfEffect(stored) || null }, null);

/** Whether a row keeps its own holder in a state, by concentration (services/featureStates.ts). */
const isHeldState = ({ effect }: Pick<ActiveEffect, 'effect'>): boolean => {
  const e = effect as { inState?: unknown; concentration?: unknown; source?: { kind?: unknown } } | null;
  return !!e?.inState && e.concentration === true && e.source?.kind === 'feature';
};

export const CAST_SAVE_MS = 30_000;

/**
 * The effect rows of the newest combat event this character made in the last 30 seconds, of the spell the sheet now concentrates on.
 * By the server's clock: a sheet's `startedAt` is the client's and may be off.
 * shortcut: a second cast by hand within 30 seconds of one made through an event keeps the first one's rows; link the sheet's concentration to the event if that ever matters.
 */
async function effectsOfCastJustMade(campaignId: string, characterId: string, after: unknown): Promise<Set<string>> {
  const events = await prisma.combatEvent.findMany({ where: { campaignId, createdAt: { gte: new Date(Date.now() - CAST_SAVE_MS) } }, orderBy: { createdAt: 'desc' }, select: { data: true } });
  const last = events.map((e) => e.data as unknown as CombatEvent)
    .find((e) => e.actor?.characterId === characterId && !!e.spell && holdsArea(after, { spellId: e.spell.id, label: e.spell.name }, e.spell.name));
  return new Set((last?.targets ?? []).flatMap((t) => (t.consequences ?? []).flatMap((c) => c.effectId ?? [])));
}

/** The library names of these spell ids. */
async function spellNames(db: Pick<typeof prisma, 'spellTemplate'>, ids: ReadonlyArray<string | null>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await db.spellTemplate.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** The spell an area names: its library row's name, else its label; null where it names none. */
export async function spellOfArea(db: Pick<typeof prisma, 'spellTemplate'>, area: { spellId?: string | null; label?: string | null }): Promise<Spell | null> {
  const name = (area.spellId && (await spellNames(db, [area.spellId])).get(area.spellId)) || area.label?.trim();
  return name ? { id: area.spellId ?? null, name } : null;
}

/** What `area:add` says when the concentration it names cannot hold the area; null when it can. `ask`: a question, answered with `anyway`. */
export async function concentrationRefusal(
  tx: Prisma.TransactionClient,
  actor: { campaignId: string; userId: string; role: string | undefined },
  area: { concentrationOf?: string | null; spellId?: string | null; label?: string | null },
  /** The map's tokens, where a creature on it may hold the area. */
  tokens: readonly Token[] = [],
  anyway = false,
): Promise<string | { ask: string } | null> {
  if (!area.concentrationOf) return null;
  const character = await tx.character.findFirst({
    where: { id: area.concentrationOf, campaignId: actor.campaignId },
    select: { name: true, userId: true, npc: true, gameSystem: true, data: true },
  });
  // A creature's is the DM's to name; a player is answered as for an id that is nobody.
  const creature = !character && actor.role === 'GM' ? tokens.find((t) => t.id === area.concentrationOf) : undefined;
  if (isStatBlockCreature(creature)) {
    const spell = await spellOfArea(tx, area);
    if (!spell) return 'Name the spell the creature concentrates on';
    const ask = await areaRefusal(actor.campaignId, creature, spell, anyway);
    return ask === null ? null : { ask };
  }
  const nobody = 'The caster is not a character of this campaign';
  if (!character || character.gameSystem !== 'FIFTH_EDITION') return nobody;
  const sheet = { id: area.concentrationOf, userId: character.userId, npc: character.npc };
  if (actor.role !== 'GM' && !playsSheet(actor.userId, sheet)) {
    // One whose sheet a player is not shown is answered as an id that is nobody.
    const shown = (await sheetReadRule(actor.campaignId, [sheet], [actor])).whole(actor, sheet);
    return shown ? 'An area can be held only by your own character\'s concentration' : nobody;
  }
  const names = await spellNames(tx, [area.spellId ?? null]);
  const name = area.spellId ? names.get(area.spellId) ?? null : null;
  if (!holdsArea(sheetAsRead(character.gameSystem, character.data), { spellId: area.spellId ?? null, label: area.label ?? null }, name)) {
    return `${character.name} is not concentrating on ${name ?? area.label ?? 'this spell'}: cast it from the sheet first, or place it without a caster`;
  }
  return null;
}

/** Spells whose area stays once their clock runs out while the caster still concentrates on them (SRD 5.1 Wall of Stone). */
export const PERMANENT_AT_FULL_DURATION: ReadonlySet<string> = new Set(['wall of stone']);

/**
 * Of these areas whose clock ran out, the ones that stay for good: held by a
 * concentration to the end, of a spell in PERMANENT_AT_FULL_DURATION (by its
 * library name, else its label).
 */
export async function permanentAtClockEnd(rows: ReadonlyArray<Pick<MapArea, 'id' | 'spellId' | 'label' | 'concentrationOf'>>): Promise<Set<string>> {
  const held = rows.filter((r) => r.concentrationOf);
  if (held.length === 0) return new Set();
  const names = await spellNames(prisma, held.map((r) => r.spellId));
  return new Set(held.filter((r) => PERMANENT_AT_FULL_DURATION.has(lower((r.spellId && names.get(r.spellId)) ?? r.label))).map((r) => r.id));
}

/**
 * The areas this character's concentration held that it no longer holds.
 * Its sheet as just sent.
 */
export async function areasLetGo(campaignId: string, characterId: string, sheet: unknown): Promise<MapArea[]> {
  return areasLetGoWhere(campaignId, characterId, sheet, false);
}

/** This character's held areas that the sheet does (`held`) or does not hold. */
async function areasLetGoWhere(campaignId: string, characterId: string, sheet: unknown, held: boolean): Promise<MapArea[]> {
  const areas = await prisma.mapArea.findMany({ where: { concentrationOf: characterId, map: { campaignId } } });
  if (areas.length === 0) return [];
  const names = await spellNames(prisma, areas.map((a) => a.spellId));
  return areas.filter((a) => holdsArea(sheet, a, a.spellId ? names.get(a.spellId) ?? null : null) === held);
}

/**
 * The parts a cast adds beside its main area (Faerie Fire's outlines, Wall of Fire's burning side, frontend map/spellLights.ts and
 * spellWalls.ts): same spell and caster, labelled with these suffixes. They end with the main area but do not end the
 * concentration themselves when erased.
 * shortcut: told by the label suffix, since an area has no link to the cast it came with; upgrade with a cast id on MapArea.
 */
const COMPANION_SUFFIXES = [' (outline)', ' (burning side)'];
export const isCompanionArea = (area: Pick<MapArea, 'label'>): boolean => COMPANION_SUFFIXES.some((s) => area.label?.endsWith(s));

/**
 * Whether another main area of this caster's spell still lies: one cast placed as several (Dancing Lights, a wall in
 * two lines) is held while one of them is left, so erasing one of them ends nothing.
 */
export async function anotherAreaOfSpellLies(campaignId: string, area: Pick<MapArea, 'concentrationOf' | 'spellId' | 'label'>): Promise<boolean> {
  if (!area.concentrationOf) return false;
  const rest = await prisma.mapArea.findMany({ where: { concentrationOf: area.concentrationOf, spellId: area.spellId, map: { campaignId } }, select: { label: true } });
  return rest.some((r) => !isCompanionArea(r) && (area.spellId !== null || r.label === area.label));
}

/**
 * These areas have just ended (dispelled, erased, their clock ran out): each caster's concentration on that spell ends
 * too, as a failed save ends it (concentration.ts): the sheet is sent and the effects it held end. A caster whose
 * sheet no longer holds the spell is left alone. One that fails does not skip the others.
 */
export async function endConcentrationOfAreas(campaignId: string, areas: ReadonlyArray<Pick<MapArea, 'concentrationOf' | 'spellId' | 'label'>>): Promise<void> {
  const held = areas.filter((a) => a.concentrationOf && !isCompanionArea(a));
  if (held.length === 0) return;
  const names = await spellNames(prisma, held.map((a) => a.spellId)).catch(() => new Map<string, string>());
  for (const area of held) {
    try {
      const caster = await prisma.character.findFirst({ where: { id: area.concentrationOf!, campaignId }, select: { gameSystem: true } });
      const name = area.spellId ? names.get(area.spellId) ?? null : null;
      if (!caster) await endConcentrationOf(campaignId, { tokenId: area.concentrationOf! }, (creature) => holdsArea(creature, area, name));
      if (caster?.gameSystem !== 'FIFTH_EDITION') continue;
      const { character, ended } = await endConcentrationOf(campaignId, { characterId: area.concentrationOf! }, (sheet) => holdsArea(sheetAsRead('FIFTH_EDITION', sheet as Prisma.JsonValue), area, name));
      if (ended) await emitCharacterUpdated(campaignId, character, { characterId: character.id, tokensChanged: false });
    } catch (error) {
      logger.warn('A caster\'s concentration was not ended with its area; the change stands', { err: error, campaignId, characterId: area.concentrationOf });
    }
  }
}

/** Whether the cast that gave the form this row timed still has another target's to be chosen (services/castForms.ts). */
async function castAwaitsForm(campaignId: string, effectId: string): Promise<boolean> {
  const open = await prisma.combatEvent.findMany({ where: { campaignId, data: { path: ['awaitsForm'], array_contains: [] } }, select: { data: true } });
  return open.some(({ data }) => (data as unknown as CombatEvent).targets.some((t) => t.consequences?.some((c) => 'effectId' in c && c.effectId === effectId)));
}

const ROUNDS_PER: Record<string, number> = { round: 1, minute: 10, hour: 600, day: 14400 };

/**
 * Whether the time a row stood is its spell's full duration: by the SRD table for a concentration spell of it (Heat Metal's
 * row there is one round of its minute), else by the library's words ("Concentration, up to 1 minute"). A duration neither
 * tells is not known to be over.
 */
async function stoodFullDuration(row: Pick<ActiveEffect, 'campaignId' | 'effect'> & { remainingRounds?: number | null }): Promise<boolean> {
  const own = row.effect as unknown as Effect;
  const name = spellOfEffect(own);
  const inTable = spellEffectFor(srdSpellVariants(name)[0]?.key ?? name, [], own.spellLevel);
  let full = inTable?.concentration && inTable.duration && 'rounds' in inTable.duration ? inTable.duration.rounds : null;
  if (full === null) {
    const spells = await prisma.spellTemplate.findMany({ where: { name: { equals: name.trim(), mode: 'insensitive' }, OR: [{ campaignId: row.campaignId }, { campaignId: null }] }, select: { campaignId: true, duration: true } });
    // The campaign's own spell stands in for the instance's. Read as frontend utils/spells.ts durationRounds reads it.
    const words = (spells.find((s) => s.campaignId) ?? spells[0])?.duration?.toLowerCase().match(/(\d+)\s*(round|minute|hour|day)/);
    full = words ? Number(words[1]) * ROUNDS_PER[words[2]] : null;
  }
  const rounds = own.duration && 'rounds' in own.duration ? own.duration.rounds : null;
  // Time passed at once takes the clock below 0, which counts as time the spell stood too.
  return full !== null && rounds !== null && rounds - (row.remainingRounds ?? rounds) >= full;
}

/**
 * These effects have just ended, by any path: each caster's concentration ends with the last one it held, as above, where
 * that ends the spell: the effect is the whole of it (srdSpells.ts effectIsWholeSpell, or a form a spell gave), and not
 * merely a row put on for less than the spell's duration that ran out. Any other spell goes on without its effect, unless
 * its full duration has passed or it is over by what ended the row (`spellOver`: Dispel Magic, a long rest).
 *
 * Not while another effect of the spell stands (a proposal still waiting too, and a form of the same cast still to be chosen while the spell's time runs) or a main area of it lies, and only the
 * concentration on that cast: one started after the effect, or on another spell, is left alone. A proposal that never came
 * into force ends nothing, nor does a hidden effect on a sheet a player reads: its end would show there.
 * shortcut: a cast is told by its start (the player's clock) against the effect's (ours), 30 seconds of slack; link the row to its cast if two ever fall closer.
 */
export async function endConcentrationOfEffects(rows: ReadonlyArray<Pick<ActiveEffect, 'id' | 'campaignId' | 'concentrationOf' | 'pending' | 'hidden' | 'createdAt' | 'effect'> & { remainingRounds?: number | null }>, spellOver = false): Promise<void> {
  for (const row of rows) {
    if (!row.concentrationOf || row.pending) continue;
    const { campaignId, concentrationOf: characterId } = row;
    try {
      const caster = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { id: true, userId: true, npc: true, gameSystem: true, data: true } });
      // A creature's token keeps its concentration in the shape a sheet does.
      const creature = caster ? null : (await mapOfToken(campaignId, characterId))?.token;
      if (caster ? caster.gameSystem !== 'FIFTH_EDITION' : !creature) continue;
      const read = (data: unknown) => (caster ? sheetAsRead('FIFTH_EDITION', data as Prisma.JsonValue) : data);
      const stored: unknown = caster ? caster.data : { concentration: readCreatureState(creature!.creatureState).concentration ?? null };
      const holds = (data: unknown): boolean => {
        const sheet = read(data);
        return holdsEffect(sheet, row.effect) && !(time(heldOf(sheet)?.startedAt) > row.createdAt.getTime() + CAST_SAVE_MS);
      };
      if (!holds(stored)) continue;
      const ranOut = (row.remainingRounds ?? 1) <= 0;
      // A form's rounds are the server's own (transform.ts), the spell's whole duration.
      // A feature's state held by concentration (Draconic Presence) is the whole of it: over, whatever it left on others.
      const state = isHeldState(row);
      const over = spellOver || state || isFormRow(row) || (ranOut ? await stoodFullDuration(row) : effectIsWholeSpell(spellOfEffect(row.effect)));
      if (!over || (row.hidden && caster && (await sheetReadByPlayers(campaignId, caster)))) continue;
      const sheet = read(stored);
      if (!state && (await effectsOfConcentration(campaignId, characterId, sheet)).length > 0) continue;
      if (isFormRow(row) && !ranOut && (await castAwaitsForm(campaignId, row.id))) continue;
      if ((await areasLetGoWhere(campaignId, characterId, sheet, true)).some((a) => !isCompanionArea(a))) continue;
      if (!caster) {
        await endConcentrationOf(campaignId, { tokenId: characterId }, holds);
        continue;
      }
      const { character, ended } = await endConcentrationOf(campaignId, { characterId }, holds);
      if (ended) await emitCharacterUpdated(campaignId, character, { characterId, tokensChanged: false });
    } catch (error) {
      logger.warn('A caster\'s concentration was not ended with its last effect; the change stands', { err: error, campaignId, characterId });
    }
  }
}

type EndAreas = (io: Server, campaignId: string, rows: MapArea[]) => Promise<void>;

let unhook: (() => void) | null = null;
let endThem: EndAreas | null = null;

/** End the areas this character's stored sheet holds no longer. */
export async function endAreasLetGo(campaignId: string, characterId: string): Promise<void> {
  await bestEffort('areas.concentration', async () => {
    const stored = await prisma.character.findUnique({ where: { id: characterId }, select: { gameSystem: true, data: true } });
    const gone = stored ? await areasLetGo(campaignId, characterId, sheetAsRead(stored.gameSystem, stored.data)) : [];
    if (gone.length > 0) await endThem?.(getSocketInstance(), campaignId, gone);
  });
}

/** End the areas a character's concentration no longer holds whenever its sheet is sent, once per process. `end` is areaZones.ts endAreas. */
export function registerAreaConcentrationHooks(end: EndAreas): void {
  if (unhook) return;
  endThem = end;
  unhook = onCharacterUpdated((event) => {
    if (event.gameSystem !== 'FIFTH_EDITION') return;
    void bestEffort('areas.concentration', async () => {
      const sent = await areasLetGo(event.campaignId, event.characterId, sheetAsRead(event.gameSystem, event.data));
      if (!sent.length) return;
      // The sheet sent may be older than an area placed since (area:add checks the stored one): end only what the stored sheet, read after the areas, has let go too.
      const stored = await prisma.character.findUnique({ where: { id: event.characterId }, select: { data: true } });
      const still = await areasLetGo(event.campaignId, event.characterId, stored && sheetAsRead(event.gameSystem, stored.data));
      const gone = sent.filter((a) => still.some((b) => b.id === a.id));
      if (gone.length) await end(getSocketInstance(), event.campaignId, gone);
    });
  });
}
