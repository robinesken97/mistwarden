// Added for Mistwarden on 2026-12-14.
/**
 * What a spell's area does once it is picked (utils/spellAreaPresets.ts): the
 * SRD table by name, a stored text's reading for any other spell, and the
 * area a spell stored without one is placed with. SRD names only.
 */
import { describe, it, expect } from 'vitest';
import { placedArea, spellAoE } from '@/utils/spells';
import { areaFromText, presetFromText, srdAreaPreset } from '@/utils/spellAreaPresets';
import { areaLights, type AreaFrame } from '@/utils/areaGeometry';
import { burningSideArea } from '@/components/campaign/map/spellWalls';
import type { SpellSummary } from '@/types/spells';

/** A spell as the library lists it; the seed stores no area, and so no look, where its reading found none. */
const spell = (over: Partial<SpellSummary> & Pick<SpellSummary, 'name'>): SpellSummary => ({
  id: over.name.toLowerCase().replace(/ /g, '-'), source: 'srd', gameSystem: null, campaignId: null, level: 2, school: 'Evocation', castingTime: '1 action',
  range: '120 feet', components: 'V, S', duration: 'Concentration, up to 1 minute', concentration: true, ritual: false, area: null, element: 'none',
  damage: null, saveAbility: null, updatedAt: '2026-12-14T00:00:00Z', ...over,
});

describe('the SRD table', () => {
  it.each([
    ['Fog Cloud', 'heavilyObscured'],
    ['Stinking Cloud', 'heavilyObscured'],
    ['Darkness', 'magicalDarkness'],
    ['Spirit Guardians', 'slowed'],
    ['Light', 'light'],
    ['Daylight', 'light'],
    ['Continual Flame', 'light'],
    ['Dancing Lights', 'dimLight'],
  ])('%s does %s', (name, effect) => {
    expect(spellAoE(spell({ name, area: { shape: 'sphere', sizeFt: 20 } }))?.zone?.effect).toBe(effect);
  });

  it('matches a name in any case, with spaces at either end', () => {
    expect(srdAreaPreset('  FOG cloud ')?.effect).toBe('heavilyObscured');
    expect(srdAreaPreset('Fireball')).toBeNull();
  });

  it('keeps a sight area\'s dice: Cloudkill is heavily obscured and deals its poison', () => {
    const aoe = spellAoE(spell({ name: 'Cloudkill', area: { shape: 'sphere', sizeFt: 20 }, damage: '5d8 poison', saveAbility: 'constitution' }));
    expect(aoe?.zone).toMatchObject({ effect: 'heavilyObscured', damage: '5d8', damageType: 'poison', saveAbility: 'con' });
  });

  it('gives Web its difficult terrain and none of the 2d4 fire its burning deals', () => {
    const aoe = spellAoE(spell({ name: 'Web', area: { shape: 'cube', sizeFt: 20 }, damage: '2d4 fire', saveAbility: 'dexterity' }));
    expect(aoe).toMatchObject({ difficult: true, zone: { effect: 'none', damage: null, saveAbility: null } });
  });

  it.each(['Black Tentacles', 'Insect Plague', 'Sleet Storm', 'Earthquake'])('%s makes difficult terrain', (name) => {
    expect(spellAoE(spell({ name, area: { shape: 'sphere', sizeFt: 20 } }))?.difficult).toBe(true);
  });

  it('places an area for the SRD spells stored without one, in the look the spell has', () => {
    expect(placedArea(spell({ name: 'Wall of Fire' }))).toEqual({ shape: 'line', sizeFt: 60, widthFt: 5 });
    expect(placedArea(spell({ name: 'Spirit Guardians' }))).toEqual({ shape: 'sphere', sizeFt: 15 });
    expect(placedArea(spell({ name: 'Light' }))).toEqual({ shape: 'sphere', sizeFt: 20 });
    expect(placedArea(spell({ name: 'Magic Missile' }))).toBeNull();
    // Its own area wins over the table's.
    expect(placedArea(spell({ name: 'Light', area: { shape: 'sphere', sizeFt: 40 } }))).toEqual({ shape: 'sphere', sizeFt: 40 });
    expect(spellAoE(spell({ name: 'Wall of Fire' }))).toMatchObject({ config: { shape: 'line', sizeFt: 60, widthFt: 5 }, element: 'fire' });
  });
});

describe('the wall spells', () => {
  it.each([
    ['Wall of Fire', true, false],
    ['Wall of Stone', true, true],
    ['Wall of Force', false, true],
    ['Wind Wall', false, false],
  ])('%s: blocks sight %s, movement %s', (name, blocksSight, blocksMovement) => {
    const aoe = spellAoE(spell({ name }))!;
    expect(aoe.config.shape).toBe('line');
    expect(aoe.wall).toMatchObject({ blocksSight, blocksMovement });
  });

  it('keeps a wall on the clock of its spell: Wall of Stone\'s 10 minutes are 100 rounds', () => {
    expect(spellAoE(spell({ name: 'Wall of Stone', duration: 'Concentration, up to 10 minutes' }))?.zone?.rounds).toBe(100);
  });

  it('gives only Wall of Fire a burning side, and Wind Wall no dice inside it', () => {
    expect(spellAoE(spell({ name: 'Wall of Fire' }))?.wall?.burningSide).toEqual({ depthFt: 10, damage: '5d8', damageType: 'fire', saveAbility: 'dex' });
    expect(spellAoE(spell({ name: 'Wall of Stone' }))?.wall?.burningSide).toBeUndefined();
    expect(spellAoE(spell({ name: 'Wind Wall', damage: '3d8 bludgeoning', saveAbility: 'strength' }))?.zone).toMatchObject({ damage: null, effect: 'none' });
  });
});

describe('a stored text', () => {
  it.each([
    ['A wall of fire up to 60 feet long, 20 feet high, and 1 foot thick appears.', { shape: 'line', sizeFt: 60, widthFt: 5 }],
    ['A wall of force springs into existence. The wall is made up of ten 10-foot-by-10-foot panels.', { shape: 'line', sizeFt: 100, widthFt: 5 }],
    ['You fill the air with spinning daggers in a cube 5 feet on each side.', { shape: 'cube', sizeFt: 5 }],
    ['Spirits flit around you to a distance of 15 feet for the duration.', { shape: 'sphere', sizeFt: 15 }],
    ['The area can be up to 60 feet in radius.', { shape: 'sphere', sizeFt: 60 }],
    ['The object sheds bright light in a 20-foot radius and dim light for an additional 20 feet.', { shape: 'sphere', sizeFt: 20 }],
  ])('reads the area of "%s"', (text, area) => {
    expect(areaFromText('120 feet', text)).toEqual(area);
  });

  it('reads no area where none is named, or one the map cannot draw', () => {
    expect(areaFromText('120 feet', 'A creature you touch regains hit points.')).toBeNull();
    expect(areaFromText('Self', 'Spirits flit around you to a distance of 1000 feet.')).toBeNull();
    expect(areaFromText(null, null)).toBeNull();
  });

  it.each([
    ['Magical darkness spreads from a point you choose. A creature with darkvision can\'t see through this darkness.', 'magicalDarkness'],
    ['You create a 20-foot-radius sphere of fog. The sphere\'s area is heavily obscured.', 'heavilyObscured'],
    ['The object sheds bright light in a 20-foot radius.', 'light'],
    ['Each light sheds dim light in a 10-foot radius.', 'dimLight'],
    ['An affected creature\'s speed is halved in the area.', 'slowed'],
  ])('reads what "%s" does', (text, effect) => {
    expect(presetFromText(null, text)?.effect).toBe(effect);
  });

  it('reads difficult terrain beside what the area does, and nothing from a text that says none of it', () => {
    expect(presetFromText(null, 'The area is heavily obscured, and the ground is difficult terrain.')).toMatchObject({ effect: 'heavilyObscured', difficult: true });
    expect(presetFromText(null, 'A bright streak flashes and blossoms into an explosion of flame.')).toBeNull();
  });

  it('fills a picked spell from its reading, as the table does an SRD one', () => {
    const imported = spell({ name: 'Mist of the Moors', source: 'custom:book' });
    const aoe = spellAoE(imported, presetFromText(null, 'A cloud fills a cube 20 feet on each side. The area is heavily obscured.'));
    expect(aoe).toMatchObject({ config: { shape: 'cube', sizeFt: 20 }, zone: { effect: 'heavilyObscured' } });
  });
});

const FRAME: AreaFrame = { width: 20, height: 20, gridSize: 100, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };
const area = (over: Record<string, unknown>) => ({ id: 'a', shape: 'sphere', anchorX: 1050, anchorY: 1050, angle: 0, sizeFt: 20, widthFt: null, exact: true, effect: 'light', audience: 'ALL', kind: 'area', ...over });

describe('areaLights', () => {
  it('sheds a Light area\'s light at its centre: bright to its radius, dim as far again, in squares', () => {
    expect(areaLights([area({})], FRAME)).toEqual([expect.objectContaining({ id: 'area:a', x: 1050, y: 1050, brightRadius: 4, dimRadius: 8, enabled: true })]);
  });

  it('sheds a Dancing Lights area\'s dim light only', () => {
    expect(areaLights([area({ effect: 'dimLight', sizeFt: 10 })], FRAME)).toEqual([expect.objectContaining({ brightRadius: 0, dimRadius: 2 })]);
  });

  it('sheds none from a GM-only area, a trigger, or an area of any other effect', () => {
    expect(areaLights([area({ audience: 'GM' }), area({ kind: 'trigger' }), area({ effect: 'magicalDarkness' })], FRAME)).toEqual([]);
    // Only a fire spell's light flickers (map/layers/fireGlow.ts).
    expect(areaLights([area({ element: 'fire' }), area({ element: 'radiant' })], FRAME).map((l) => l.flicker)).toEqual([true, false]);
  });
});

describe('burningSideArea', () => {
  const wall = { shape: 'line', anchorX: 500, anchorY: 500, angle: 0, sizeFt: 60, widthFt: 5, exact: true, label: 'Wall of Fire', spellId: 'wof', remainingRounds: 10, saveDc: 15 };
  const side = { depthFt: 10, damage: '5d8', damageType: 'fire' as const, saveAbility: 'dex' as const };

  it('lies along the wall on the right of its aim, as deep as the spell says, on the wall\'s clock', () => {
    // Aimed right: the right is down the map. Half the wall (50 px) and half the 200 px depth below its line.
    expect(burningSideArea(wall, FRAME, side)).toMatchObject({
      kind: 'trigger', shape: 'line', anchorX: 500, anchorY: 650, angle: 0, sizeFt: 60, widthFt: 10, exact: true,
      label: 'Wall of Fire (burning side)', spellId: 'wof', remainingRounds: 10,
      damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: 15, onceOnly: false, hiddenFromPlayers: false, effect: 'none', followTokenId: null,
    });
  });

  it('turns with the wall: aimed down, its right is the map\'s left', () => {
    const out = burningSideArea({ ...wall, angle: Math.PI / 2 }, FRAME, side)!;
    expect(out.anchorX).toBeCloseTo(350);
    expect(out.anchorY).toBeCloseTo(500);
  });

  it('is none for a wall that is no line', () => {
    expect(burningSideArea({ ...wall, shape: 'sphere' }, FRAME, side)).toBeNull();
  });

  // D2: held by the wall's concentration, it ends with the wall.
  it('keeps the concentration that holds the wall', () => {
    expect(burningSideArea({ ...wall, concentrationOf: 'c-ilse' }, FRAME, side)).toMatchObject({ concentrationOf: 'c-ilse' });
    expect(burningSideArea(wall, FRAME, side)).toMatchObject({ concentrationOf: null });
  });
});

// D2: SRD 5.1 (Open5e wotc-srd): Spike Growth "2d4 piercing damage for every 5 feet it travels"; Plant Growth and Wall
// of Thorns "4 feet of movement for every 1 foot"; Flaming Sphere 2d6 fire, Dexterity save, "ends its turn within 5 feet".
describe('the D2 presets', () => {
  it('give Spike Growth its dice per 5 ft moved', () => {
    expect(srdAreaPreset('Spike Growth')).toEqual({ difficult: true, damageWhen: 'moved', damage: { dice: '2d4', type: 'piercing', save: null } });
  });

  it('make a foot of Plant Growth and Wall of Thorns cost 4', () => {
    expect(srdAreaPreset('Plant Growth')).toMatchObject({ difficult: true, movementCost: 4, area: { shape: 'sphere', sizeFt: 100 } });
    expect(srdAreaPreset('Wall of Thorns')).toMatchObject({ difficult: true, movementCost: 4 });
  });

  it('give Flaming Sphere its dice at a turn\'s end, in a 5 ft reach', () => {
    expect(srdAreaPreset('Flaming Sphere')).toMatchObject({ area: { shape: 'sphere', sizeFt: 5 }, damageWhen: 'turnEnd', damage: { dice: '2d6', type: 'fire', save: 'dex' } });
  });
});
