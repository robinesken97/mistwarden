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
import type { CombatAreaMoment, CombatEventSent } from '@/utils/rules/effects/combatEvent';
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
 * An event nobody applied, or whose end this viewer was not sent (its caster went out of their sight), leaves the map by
 * itself: two rounds on, or after this long.
 * shortcut: the clock is read as the areas are worked out, so a map where nothing changes keeps it a while longer; a timer if that shows.
 */
const LONGEST_MS = 10 * 60_000;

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
}

export function castAreas(
  { events, moments }: Pick<CombatEventsState, 'events' | 'moments'>,
  at: { mapId: string; gridSize: number; round: number | null; now?: number },
  placed: readonly MapArea[],
  library: readonly Spell[],
): CastAreas {
  const out: CastAreas = { areas: [], spells: new Map() };
  const now = at.now ?? Date.now();
  const stands = (e: CombatEventSent) => now - Date.parse(e.createdAt) < LONGEST_MS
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
