// Added for Mistwarden on 2026-12-18.
/**
 * Light from spells (D3): what an area cast from a spell does beyond its own
 * light, which utils/areaGeometry.ts areaLights already sheds (effect `light`
 * or `dimLight`, the SRD radii in frontend utils/spellAreaPresets.ts).
 *
 * - Concentration: an area placed from a concentration spell is held by the
 *   character concentrating on that spell (`MapArea.concentrationOf`), found
 *   by the server when it is placed (concentrationHolder): the placing
 *   player's own character, or for the DM the one character of the campaign
 *   concentrating on it. When that concentration ends or moves to another
 *   spell, the area ends (services/spellLightHooks.ts). None is found for an
 *   area the DM places for a creature without a sheet: its clock ends it.
 * - Dispel: a spell whose area ends another spell's area where they overlap
 *   (SRD_AREA_DISPELS: Daylight ends magical darkness of a spell of 3rd level
 *   or lower, Darkness ends light of a spell of 2nd level or lower), worked
 *   out when an area is placed (dispelPlan): a dispelling area ends what it
 *   overlaps; an area that a placed one would dispel is refused.
 *
 * shortcut: the spell's own level counts, not the slot it was cast with (an
 * area does not keep it); an area placed by hand, without a spell, is never
 * dispelled nor dispels; an area that moves (one following a token) is not
 * checked again as it moves.
 */

import type { MapArea, Prisma } from '@prisma/client';
import { areaPath, type AreaFrame, type AreaSpec } from '../utils/areaGeometry';
import { outlinesOverlap } from '../utils/areaOverlap';

/** A spell an area was cast from, as the server reads it from the library (SpellTemplate). */
export interface AreaSpell {
  id: string;
  name: string;
  level: number;
  concentration: boolean;
}

/** What a spell's area ends where it overlaps: areas of these effects, cast from a spell of at most this level. */
export interface AreaDispel {
  ends: readonly string[];
  upToLevel: number;
}

/**
 * The SRD 5.1 spells whose area dispels another spell's, by name in lower case.
 * Daylight: "If any of this spell's area overlaps with an area of darkness created by a spell of 3rd level or
 * lower, the spell that created the darkness is dispelled." Darkness: "If any of this spell's area overlaps with
 * an area of light created by a spell of 2nd level or lower, the spell that created the light is dispelled."
 */
export const SRD_AREA_DISPELS: Readonly<Record<string, AreaDispel>> = {
  daylight: { ends: ['magicalDarkness'], upToLevel: 3 },
  darkness: { ends: ['light', 'dimLight'], upToLevel: 2 },
};

const nameKey = (name: string) => name.trim().toLowerCase();

/** What a spell's area dispels, or null for a spell that dispels nothing. */
export function areaDispelOf(spell: Pick<AreaSpell, 'name'> | null | undefined): AreaDispel | null {
  return spell ? SRD_AREA_DISPELS[nameKey(spell.name)] ?? null : null;
}

/** Whether an area of `dispeller`'s spell ends `target`, an area of effect `effect` cast from `spell`. */
function dispels(dispeller: AreaSpell | null | undefined, effect: string, spell: AreaSpell | null | undefined): boolean {
  const rule = areaDispelOf(dispeller);
  return !!rule && !!spell && rule.ends.includes(effect) && spell.level <= rule.upToLevel;
}

type Placed = AreaSpec & { effect: string; kind?: string };
type Stored = AreaSpec & Pick<MapArea, 'id' | 'effect' | 'kind' | 'spellId' | 'label'>;

/**
 * Worked out when an area is placed: the map's areas it dispels where they overlap, or, where an area already
 * there would dispel it, that area (the placement is refused). A trigger neither dispels nor is dispelled.
 */
export function dispelPlan<S extends Stored>(
  placed: Placed,
  placedSpell: AreaSpell | null,
  others: readonly S[],
  spellOf: (id: string | null) => AreaSpell | null,
  frame: AreaFrame,
): { ends: S[] } | { dispelledBy: S } {
  if (!placedSpell || placed.kind === 'trigger') return { ends: [] };
  const outline = areaPath(placed, frame).outline;
  const meets = (other: S) => other.kind !== 'trigger' && outlinesOverlap(outline, areaPath(other, frame).outline);
  const by = others.find((o) => dispels(spellOf(o.spellId), placed.effect, placedSpell) && meets(o));
  if (by) return { dispelledBy: by };
  return { ends: others.filter((o) => dispels(placedSpell, o.effect, spellOf(o.spellId)) && meets(o)) };
}

/** Why an area is refused: an area already there dispels it. */
export function dispelledRefusal(by: Pick<MapArea, 'label'>): string {
  return `${by.label ?? 'An area there'} dispels it where their areas overlap`;
}

/** A sheet's concentration (characters' `data.concentration`): the spell's name, and its library id where it has one. */
interface HeldConcentration { spell?: unknown; librarySpellId?: unknown }

/** Whether this sheet concentrates on this spell: by its library id, else by its name in any case. */
export function holdsSpell(sheet: unknown, spell: Pick<AreaSpell, 'id' | 'name'>): boolean {
  const held = (sheet as { concentration?: HeldConcentration | null } | null)?.concentration;
  if (!held) return false;
  if (typeof held.librarySpellId === 'string' && held.librarySpellId === spell.id) return true;
  return typeof held.spell === 'string' && nameKey(held.spell) === nameKey(spell.name);
}

/**
 * The character whose concentration holds an area placed from this spell, or null: for a player, their own
 * character concentrating on it; for the DM, the one character of the campaign concentrating on it (none where
 * none or several do). Null for a spell without concentration.
 */
export async function concentrationHolder(
  tx: Pick<Prisma.TransactionClient, 'character'>,
  actor: { campaignId: string; userId: string; role: string | undefined },
  spell: AreaSpell | null,
): Promise<string | null> {
  if (!spell?.concentration) return null;
  const characters = await tx.character.findMany({
    where: { campaignId: actor.campaignId, gameSystem: 'FIFTH_EDITION', ...(actor.role === 'GM' ? {} : { userId: actor.userId }) },
    select: { id: true, data: true },
  });
  const holding = characters.filter((c) => holdsSpell(c.data, spell));
  return holding.length === 1 ? holding[0].id : null;
}

/** The library spells these areas were cast from, those this campaign may read (its own and the shared ones), by id. */
export async function areaSpells(tx: Pick<Prisma.TransactionClient, 'spellTemplate'>, campaignId: string, ids: ReadonlyArray<string | null>): Promise<Map<string, AreaSpell>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await tx.spellTemplate.findMany({
    where: { id: { in: wanted }, OR: [{ campaignId: null }, { campaignId }] },
    select: { id: true, name: true, level: true, concentration: true },
  });
  return new Map(rows.map((r) => [r.id, r]));
}
