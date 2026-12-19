// Added for Mistwarden on 2026-12-14.
/**
 * Zones and auras without a database (services/areaZones.ts): which creature
 * an area acts on, what it gives them, and the walls a line area makes.
 */

import type { MapArea } from '@prisma/client';
import { sideOf, zoneEffect, zoneTargets, zoneTouches } from '../areaZones';
import { areaWalls, type AreaFrame } from '../../utils/areaGeometry';
import { tokenCentre } from '../../utils/tokenCentre';
import type { Token } from '../../websocket/shared';

const frame: AreaFrame = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});

const area = (over: Partial<MapArea>): MapArea => ({
  id: 'a', mapId: 'm', authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 0, anchorY: 0, angle: 0, sizeFt: 10, widthFt: null,
  exact: true, element: 'none', animated: true, label: null, spellId: null, followTokenId: null, remainingRounds: null, effect: 'none',
  damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false, kind: 'area',
  triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, createdAt: new Date(0),
  triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  movementCost: null, damageWhen: 'enter', concentrationOf: null, ...over,
});

const at = (t: Token) => { const c = tokenCentre(t, frame); return { anchorX: c.x, anchorY: c.y }; };

describe('a zone effect', () => {
  it('is none for an area that only marks the map', () => {
    expect(zoneEffect(area({ effect: 'none' }), 0)).toBeNull();
    expect(zoneEffect(area({ effect: 'difficult' }), 0)).toBeNull();
    expect(zoneEffect(area({ effect: 'magicalDarkness' }), 0)).toBeNull();
  });

  it('is a harmful named effect whose source is the area, for slowed and for dice', () => {
    expect(zoneEffect(area({ id: 'sg', effect: 'slowed', label: 'Spirit Guardians', damage: '3d8' }), 0))
      .toEqual({ name: 'Spirit Guardians', source: { kind: 'area', name: 'Spirit Guardians', id: 'sg' }, modifiers: [], tone: 'harmful' });
    expect(zoneEffect(area({ effect: 'none', damage: '5d8' }), 0)?.tone).toBe('harmful');
    expect(zoneEffect(area({ effect: 'slowed' }), 0)?.name).toBe('Slowed');
  });

  it('never gives a condition (a combat event puts those on, so none is doubled), for any area effect', () => {
    for (const effect of ['none', 'slowed', 'damage', 'difficult', 'heavilyObscured', 'magicalDarkness', 'protection', 'courage', 'light', 'dimLight'] as const) {
      for (const damage of [null, '5d8']) {
        const row = zoneEffect(area({ effect, damage }), 2);
        expect(row?.modifiers.filter((m) => m.kind === 'condition') ?? []).toEqual([]);
      }
    }
  });

  it('is a bonus to every save for Aura of Protection', () => {
    expect(zoneEffect(area({ effect: 'protection' }), 3)).toEqual({
      name: 'Aura of Protection', source: { kind: 'area', name: 'Aura of Protection', id: 'a' },
      modifiers: [{ kind: 'bonus', target: 'save.all', amount: 3 }], tone: 'beneficial',
    });
  });
});

describe('who a zone touches', () => {
  const cleric = tok('cleric', 5, 5, { type: 'player', characterId: 'c1' });
  const fighter = tok('fighter', 6, 5, { disposition: 'friendly' });
  const goblin = tok('goblin', 4, 5, { disposition: 'hostile' });
  const wolf = tok('wolf', 5, 6);
  const crate = tok('crate', 5, 4, { type: 'object' });

  it('puts players, friendly creatures and characters on one side, others by disposition', () => {
    expect([cleric, fighter, goblin, wolf].map(sideOf)).toEqual(['party', 'party', 'hostile', 'hostile']);
    expect(sideOf(tok('merchant', 0, 0, { disposition: 'neutral' }))).toBe('neutral');
  });

  it('spares the creature an area follows and its side; never an object', () => {
    const guardians = area({ effect: 'slowed', followTokenId: 'cleric' });
    expect([cleric, fighter, goblin, wolf, crate].filter((t) => zoneTouches(guardians, t, cleric)).map((t) => t.id)).toEqual(['goblin', 'wolf']);
  });

  it('gives Aura of Protection to its creature and its side alone', () => {
    const aura = area({ effect: 'protection', followTokenId: 'cleric' });
    expect([cleric, fighter, goblin, wolf].filter((t) => zoneTouches(aura, t, cleric)).map((t) => t.id)).toEqual(['cleric', 'fighter']);
  });

  it('touches everyone in an area that follows nobody', () => {
    const wall = area({ effect: 'damage' });
    expect([cleric, goblin, wolf].every((t) => zoneTouches(wall, t, undefined))).toBe(true);
  });
});

describe('who stands in which zone', () => {
  const cleric = tok('cleric', 5, 5, { type: 'player', characterId: 'c1' });
  const near = tok('goblin', 6, 5, { disposition: 'hostile' });
  const far = tok('ogre', 12, 5, { disposition: 'hostile' });
  const ally = tok('fighter', 5, 6, { characterId: 'c2', type: 'player' });

  it('names a bound character by its character and a token by its id, by the token centre inside', () => {
    const guardians = area({ id: 'sg', effect: 'slowed', followTokenId: 'cleric', ...at(cleric) });
    const aura = area({ id: 'ap', effect: 'protection', followTokenId: 'cleric', ...at(cleric) });
    const got = zoneTargets([guardians, aura], [cleric, near, far, ally], frame, new Set(['c1', 'c2']));
    expect(got).toEqual([
      { areaId: 'sg', tokenId: 'goblin', via: 'goblin' },
      { areaId: 'ap', characterId: 'c1', via: 'cleric' },
      { areaId: 'ap', characterId: 'c2', via: 'fighter' },
    ]);
  });

  it('names the token where its character is not one of the campaign', () => {
    const aura = area({ id: 'ap', effect: 'protection', followTokenId: 'cleric', ...at(cleric) });
    expect(zoneTargets([aura], [cleric], frame, new Set())).toEqual([{ areaId: 'ap', tokenId: 'cleric', via: 'cleric' }]);
  });
});

describe('the walls a line area makes', () => {
  it('is the middle line of a line that blocks, and nothing for another shape or one that blocks nothing', () => {
    const wall = { id: 'w', shape: 'line', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 30, widthFt: 5, exact: true, blocksSight: true, blocksMovement: false };
    expect(areaWalls([wall], frame)).toEqual([{ id: 'w', x1: 100, y1: 100, x2: 400, y2: 100, blocksSight: true, blocksMovement: false }]);
    expect(areaWalls([{ ...wall, blocksSight: false }], frame)).toEqual([]);
    expect(areaWalls([{ ...wall, shape: 'sphere', widthFt: null }], frame)).toEqual([]);
  });
});
