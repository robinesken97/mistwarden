// Added for Mistwarden on 2026-12-25.
// ============================================
// The areas of casts (combat events with an area), as the map draws them
// beside the placed ones: drawing only, they are no zones, cast no fog and
// cannot be tapped. An area bursts with its `combat.area` and stands as its
// outline while its event does (the server takes `area` off it at its end).
// ============================================

import type { AreaElement } from '@/constants/areaLimits';
import type { CombatEventsState } from '@/stores/combatEventsStore';
import type { MapArea } from '@/types/areas';
import type { SpellSummary } from '@/types/spells';
import { SHAPE_LONGEST_MS, type CombatAreaMoment } from '@/utils/rules/effects/combatEvent';
import { durationInBrief } from '@/utils/spells';
import { srdAreaPreset } from '@/utils/spellAreaPresets';
import { AREA_ELEMENT_STYLES, type AreaSpell } from './layers/drawAreas';

type Spell = Pick<SpellSummary, 'name' | 'element' | 'duration'>;

/** The element a spell or an action is drawn in, by its name: the library's, else the preset's, else what it deals. */
export function elementByName(name: string | undefined, spells: readonly Spell[], damageType?: string): AreaElement {
  const known = spells.find((s) => s.name === name)?.element;
  if (known && known !== 'none') return known as AreaElement;
  return (name && srdAreaPreset(name)?.element) || (damageType && damageType in AREA_ELEMENT_STYLES ? damageType as AreaElement : 'none');
}

/**
 * An event nobody applied leaves the map by itself: two rounds on, or this long after it came here. Only this device's
 * clock counts, against itself; by its own the server sends no area older than that (combatEvent.ts shapeStands).
 * shortcut: the clock is read as the areas are worked out, so a map where nothing changes keeps it a while longer; a timer if that shows.
 */
/** What a cast's area is not: a zone. */
const PLAIN = {
  kind: 'area', animated: true, authorId: null, followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null,
  blocksSight: false, blocksMovement: false, difficultTerrain: false, movementCost: null, damageWhen: 'enter', concentrationOf: null,
  triggerFiresOn: null, triggerCreatureType: null, onceOnly: false, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null,
  storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
} satisfies Partial<MapArea>;

export interface CastAreas {
  areas: MapArea[];
  /** Their looks and kinds, as drawAreas reads a placed area's by its `spellId`. */
  spells: Map<string, AreaSpell>;
  /** Their casters' tokens, by the area's id. */
  casters: Map<string, string>;
}

/** The areas in the DM's preview of a player: without a cast whose caster that player is not drawn, as the server sends them none. */
export const shownInPreview = (areas: readonly MapArea[], casters: ReadonlyMap<string, string>, drawn: ReadonlyArray<{ id: string }>): MapArea[] =>
  areas.filter((a) => !casters.has(a.id) || drawn.some((t) => t.id === casters.get(a.id)));

const apart = new WeakMap<readonly MapArea[], { casts: MapArea[]; placed: MapArea[] }>();

/** The casts' areas apart from the placed ones: the same two lists for the same list, as the drawing keeps what it made by them. */
export function castsApart(areas: readonly MapArea[]): { casts: MapArea[]; placed: MapArea[] } {
  let split = apart.get(areas);
  if (!split) {
    const cast = (a: MapArea) => a.id.startsWith('cast:');
    apart.set(areas, split = { casts: areas.filter(cast), placed: areas.filter((a) => !cast(a)) });
  }
  return split;
}

export function castAreas(
  { events, moments }: Pick<CombatEventsState, 'events' | 'moments'>,
  at: { mapId: string; gridSize: number; round: number | null; now?: number },
  placed: readonly MapArea[],
  library: readonly Spell[],
): CastAreas {
  const out: CastAreas = { areas: [], spells: new Map(), casters: new Map() };
  const now = at.now ?? Date.now();
  const stands = (e: CombatEventsState['events'][string]) => now - (e.at ?? now) < SHAPE_LONGEST_MS
    && (typeof e.round !== 'number' || at.round === null || at.round < e.round + 2);
  const shapes = new Map<string, Pick<CombatAreaMoment, 'spell' | 'feature' | 'secret'> & { area?: CombatAreaMoment['area'] }>();
  for (const e of Object.values(events)) if (e.area && stands(e)) shapes.set(e.id, e);
  for (const m of Object.values(moments)) shapes.set(m.eventId, m);
  for (const [id, { area, spell, feature, secret }] of shapes) {
    if (!area || area.mapId !== at.mapId) continue;
    const name = spell?.name ?? feature?.name;
    const known = library.find((s) => s.name === name);
    const instant = !known || durationInBrief(known.duration) === 'Instant';
    // A template placed there for the same spell stands for it: one shape, not two. Only an instant spell's burst is drawn on it.
    const placedToo = placed.some((p) => !!name && p.kind !== 'trigger' && (p.label === name || (!!spell?.id && p.spellId === spell.id))
      && Math.hypot(p.anchorX - area.anchorX, p.anchorY - area.anchorY) <= at.gridSize);
    if (placedToo && !(instant && moments[id])) continue;
    const key = `cast:${name ?? ''}`;
    out.spells.set(key, { name: name ?? '', instant });
    const actor = events[id]?.actor;
    const caster = moments[id]?.actorTokenId ?? (actor && 'tokenId' in actor ? actor.tokenId : undefined);
    if (caster) out.casters.set(`cast:${id}`, caster);
    out.areas.push({
      ...PLAIN, id: `cast:${id}`, spellId: key, label: name ?? null, audience: secret ? 'GM' : 'ALL',
      shape: area.shape, anchorX: area.anchorX, anchorY: area.anchorY, angle: area.angle ?? 0, sizeFt: area.sizeFt, widthFt: area.widthFt ?? null, exact: area.exact ?? false,
      element: elementByName(name, library, area.damageType),
      // Only the moment itself bursts, not an outline a page finds as it loads.
      createdAt: new Date(moments[id]?.at ?? 0).toISOString(),
    });
  }
  return out;
}
