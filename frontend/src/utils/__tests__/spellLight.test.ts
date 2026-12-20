// Added for Mistwarden on 2026-12-18.
/**
 * Light from spells (D3): each SRD 5.1 spell that makes light, picked in the
 * Spell area card (utils/spells.ts spellAoE), sheds the radii its SRD text
 * names once placed (utils/areaGeometry.ts areaLights) and keeps its
 * duration on the round clock. Faerie Fire puts its dim light on each token
 * in its cube (map/spellLights.ts). SRD names only.
 */
import { describe, it, expect } from 'vitest';
import { spellAoE } from '@/utils/spells';
import { areaLights, type AreaFrame } from '@/utils/areaGeometry';
import { tokenLightAreas } from '@/components/campaign/map/spellLights';
import type { SpellArea, SpellSummary } from '@/types/spells';

const FRAME: AreaFrame = { width: 20, height: 20, gridSize: 100, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

const spell = (over: Partial<SpellSummary> & Pick<SpellSummary, 'name'>): SpellSummary => ({
  id: over.name.toLowerCase().replace(/ /g, '-'), source: 'srd', gameSystem: null, campaignId: null, level: 0, school: 'Evocation', castingTime: '1 action',
  range: '60 feet', components: 'V, S', duration: '1 hour', concentration: false, ritual: false, area: null, element: 'none',
  damage: null, saveAbility: null, updatedAt: '2026-12-18T00:00:00Z', ...over,
});

/** The light a spell's area sheds once placed as the card fills it, in feet, and its clock in rounds. */
function placed(s: SpellSummary) {
  const aoe = spellAoE(s);
  if (!aoe) throw new Error(`${s.name} has no area`);
  const [light] = areaLights([{
    id: s.id, shape: aoe.config.shape, anchorX: 1050, anchorY: 1050, angle: 0, sizeFt: aoe.config.sizeFt, widthFt: null, exact: true,
    effect: aoe.zone?.effect ?? 'none', audience: 'ALL', kind: 'area',
  }], FRAME);
  return {
    brightFt: light ? light.brightRadius * FRAME.feetPerSquare : null,
    dimFt: light ? light.dimRadius * FRAME.feetPerSquare : null,
    rounds: aoe.zone?.rounds ?? null,
  };
}

// The SRD 5.1 text of each (Open5e, document wotc-srd): its level, duration, and the area the seed stores, or null
// where it stores none (the table gives it); then the light: bright to `brightFt`, dim out to `dimFt` from the centre.
const LIGHT_SPELLS: Array<[string, number, string, SpellArea | null, { brightFt: number; dimFt: number; rounds: number | null }]> = [
  // "sheds bright light in a 20-foot radius and dim light for an additional 20 feet"; 1 hour.
  ['Light', 0, '1 hour', null, { brightFt: 20, dimFt: 40, rounds: 600 }],
  // "The sphere is bright light and sheds dim light for an additional 60 feet" (a 60-foot-radius sphere); 1 hour.
  ['Daylight', 3, '1 hour', { shape: 'sphere', sizeFt: 60 }, { brightFt: 60, dimFt: 120, rounds: 600 }],
  // "equivalent in brightness to a torch": the SRD torch, "bright light in a 20-foot radius and dim light for an additional 20 feet"; until dispelled.
  ['Continual Flame', 2, 'Until dispelled', null, { brightFt: 20, dimFt: 40, rounds: null }],
  // "sheds bright light in a 10-foot radius and dim light for an additional 10 feet"; 10 minutes.
  ['Produce Flame', 0, '10 minutes', null, { brightFt: 10, dimFt: 20, rounds: 100 }],
  // "sheds bright light in a 10-foot radius and dim light for an additional 10 feet"; concentration, up to 10 minutes.
  ['Flame Blade', 2, 'Up to 10 minutes', null, { brightFt: 10, dimFt: 20, rounds: 100 }],
  // "each light sheds dim light in a 10-foot radius"; concentration, up to 1 minute. One light of the four.
  ['Dancing Lights', 0, 'Up to 1 minute', null, { brightFt: 0, dimFt: 10, rounds: 10 }],
  // "dim light fills the cylinder", a 5-foot radius; concentration, up to 1 minute.
  ['Moonbeam', 2, 'Up to 1 minute', { shape: 'cylinder', sizeFt: 5 }, { brightFt: 0, dimFt: 5, rounds: 10 }],
];

describe('the SRD light spells', () => {
  it.each(LIGHT_SPELLS)('%s (level %i, %s) sheds the light its text names, for its duration', (name, level, duration, area, want) => {
    expect(placed(spell({ name, level, duration, area }))).toEqual(want);
  });

  it('keeps Moonbeam\'s radiant dice beside its dim light', () => {
    const aoe = spellAoE(spell({ name: 'Moonbeam', level: 2, duration: 'Up to 1 minute', area: { shape: 'cylinder', sizeFt: 5 }, damage: '2d10 radiant', saveAbility: 'constitution' }));
    expect(aoe?.zone).toMatchObject({ effect: 'dimLight', damage: '2d10', damageType: 'radiant', saveAbility: 'con' });
  });
});

describe('Faerie Fire', () => {
  const faerie = spellAoE(spell({ name: 'Faerie Fire', level: 1, duration: 'Up to 1 minute', area: { shape: 'cube', sizeFt: 20 }, saveAbility: 'dexterity' }))!;
  // A 20-foot cube placed at 1000,1000: four squares of 100 px from its centre square's corner.
  const cube = {
    shape: 'cube', anchorX: 1050, anchorY: 1050, angle: 0, sizeFt: 20, widthFt: null, exact: false,
    label: 'Faerie Fire', spellId: 'faerie-fire', remainingRounds: faerie.zone?.rounds ?? null, audience: 'ALL' as const, element: 'radiant' as const,
  };
  const token = (id: string, x: number, y: number) => ({ id, position: { x, y }, size: { width: 1, height: 1 } });

  it('outlines each token in the cube in dim light of a 10-foot radius, and sheds none itself', () => {
    expect(faerie.tokenLight).toEqual({ effect: 'dimLight', sizeFt: 10 });
    expect(faerie.zone).toMatchObject({ effect: 'none', damage: null, rounds: 10 });
  });

  it('places a light following each token whose centre is in the cube, on the cube\'s clock and spell', () => {
    const inside = token('goblin', 10, 9);
    const outside = token('far', 2, 2);
    const lights = tokenLightAreas(cube, FRAME, [inside, outside], faerie.tokenLight!);
    expect(lights).toHaveLength(1);
    expect(lights[0]).toMatchObject({
      shape: 'sphere', sizeFt: 10, effect: 'dimLight', followTokenId: 'goblin', remainingRounds: 10, spellId: 'faerie-fire',
      label: 'Faerie Fire (outline)', audience: 'ALL', damage: null, saveAbility: null,
    });
    const [light] = areaLights([{ id: 'l', ...lights[0], audience: 'ALL', kind: 'area', effect: lights[0].effect! }], FRAME);
    expect([light.brightRadius * 5, light.dimRadius * 5]).toEqual([0, 10]);
  });

  it('outlines a creature the cube touches by one of its squares, under the table rule areaHit; by its centre under `centre`', () => {
    // Huge, its left column in the cube's right column: the centre of its space is a square and a half outside.
    const huge = { id: 'troll', position: { x: 12, y: 8 }, size: { width: 3, height: 3 } };
    expect(tokenLightAreas(cube, { ...FRAME, areaHit: 'touch' }, [huge], faerie.tokenLight!).map((l) => l.followTokenId)).toEqual(['troll']);
    expect(tokenLightAreas(cube, { ...FRAME, areaHit: 'centre' }, [huge], faerie.tokenLight!)).toEqual([]);
  });

  it('holds each light by the cube\'s concentration, so they end with it', () => {
    const inside = token('goblin', 10, 9);
    expect(tokenLightAreas({ ...cube, concentrationOf: 'druid' }, FRAME, [inside], faerie.tokenLight!)[0].concentrationOf).toBe('druid');
    expect(tokenLightAreas(cube, FRAME, [inside], faerie.tokenLight!)[0].concentrationOf).toBeNull();
  });
});
