/**
 * Spirit Layer — filterTokensByLighting Unit Tests
 *
 * Tests server-side visibility enforcement for dynamic lighting.
 * The function should only pass tokens that are within the player's
 * raycasting visibility polygon (or tokens controlled by the player themselves).
 */

import { NO_COVER, filterTokensByLighting, filterMapData, filterTokensByRole, playerSightOnLitMap, tokenSightOnLitMap } from './spirit-layer';
import { computeVisibility, isPointVisible, insidePolygon } from './raycasting';
import { darknessOutlines } from './areaGeometry';
import type { WallSegment } from '../types/walls';
import type { Map as MapRow } from '@prisma/client';

// Minimal token factory
function makeToken(
  id: string,
  x: number,
  y: number,
  controlledBy: string | null = null,
  sightRadius = 0
) {
  return {
    id,
    name: `Token ${id}`,
    imageUrl: '',
    position: { x, y },
    size: { width: 1, height: 1 },
    layer: 'token' as const,
    visible: true,
    controlledBy,
    rotation: 0,
    conditions: [],
    metadata: {},
    sightRadius,
  };
}

function makeWall(id: string, x1: number, y1: number, x2: number, y2: number): WallSegment {
  return { id, x1, y1, x2, y2, type: 'wall' };
}

// Map is 1000×1000 pixels, gridSize=100 so 10×10 squares
const MAP_WIDTH = 10;
const MAP_HEIGHT = 10;
const GRID_SIZE = 100;
const FRAME = { width: MAP_WIDTH, height: MAP_HEIGHT, gridSize: GRID_SIZE, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const NO_WALLS: WallSegment[] = [];

describe('filterTokensByLighting', () => {
  it('returns all tokens when lightingEnabled is false', () => {
    const tokens = [makeToken('a', 2, 2), makeToken('b', 7, 7)];
    const result = filterTokensByLighting(tokens, 'user1', NO_WALLS, FRAME, false);
    expect(result).toHaveLength(2);
  });

  it('sends nothing when the player has no controlled token on the map, whatever the lights', () => {
    // Nobody on the map to look through, so nothing is seen: a light is not a
    // viewer, and a token-less player learning positions was a leak.
    const tokens = [makeToken('a', 2, 2), { ...makeToken('b', 5, 5), visible: false }];
    const lights = [{ id: 'l', x: 250, y: 750, brightRadius: 3, dimRadius: 6, enabled: true }];
    expect(filterTokensByLighting(tokens, 'user-nobody', NO_WALLS, FRAME, true, lights)).toEqual([]);
    expect(filterTokensByLighting(tokens, 'user-nobody', NO_WALLS, FRAME, true, undefined, true)).toEqual([]);
  });

  it('always includes the player\'s own token regardless of sight', () => {
    // Player token at 2,2 with very small sightRadius so it can't see far
    const playerToken = makeToken('mine', 2, 2, 'user1', 0.1);
    // Another token far away
    const farToken = makeToken('far', 8, 8);
    const tokens = [playerToken, farToken];

    const result = filterTokensByLighting(tokens, 'user1', NO_WALLS, FRAME, true);
    // Own token always included
    expect(result.some((t) => t.id === 'mine')).toBe(true);
  });

  it('includes nearby token visible through open space under global illumination', () => {
    const playerToken = makeToken('player', 4, 4, 'user1', 0);
    // Another token one square away — should be in polygon
    const nearbyToken = makeToken('nearby', 5, 4);
    const tokens = [playerToken, nearbyToken];

    const result = filterTokensByLighting(tokens, 'user1', NO_WALLS, FRAME, true, undefined, true);
    expect(result.some((t) => t.id === 'nearby')).toBe(true);
  });

  it('with global illumination off, the same nearby token in the dark is not sent', () => {
    const playerToken = makeToken('player', 4, 4, 'user1', 0);
    const nearbyToken = makeToken('nearby', 5, 4);

    const result = filterTokensByLighting([playerToken, nearbyToken], 'user1', NO_WALLS, FRAME, true);
    expect(result.some((t) => t.id === 'nearby')).toBe(false);
  });

  it('excludes token blocked behind a solid wall', () => {
    // Wall along x=500px (col 5), from y=0 to y=1000, dividing map in half
    const wall = makeWall('wall1', 500, 0, 500, 1000);

    // Player at grid (2,5) = pixel center ~(250,550)
    const playerToken = makeToken('player', 2, 5, 'user1', 0);
    // Token on the far side of the wall at grid (7,5) = pixel center ~(750,550)
    const blockedToken = makeToken('blocked', 7, 5);

    const result = filterTokensByLighting(
      [playerToken, blockedToken],
      'user1',
      [wall],
      FRAME,
      true,
      undefined,
      true // global illumination: the wall alone must do the hiding
    );

    expect(result.some((t) => t.id === 'blocked')).toBe(false);
    // Player's own token still included
    expect(result.some((t) => t.id === 'player')).toBe(true);
  });

  it('includes token visible through an open door', () => {
    // Door segment (open) along x=500, does NOT block vision
    const openDoor: WallSegment = { id: 'door1', x1: 500, y1: 0, x2: 500, y2: 1000, type: 'door-open' };

    const playerToken = makeToken('player', 2, 5, 'user1', 0);
    const otherToken = makeToken('other', 7, 5);

    const result = filterTokensByLighting(
      [playerToken, otherToken],
      'user1',
      [openDoor],
      FRAME,
      true,
      undefined,
      true
    );

    // Open door doesn't block — token should be visible
    expect(result.some((t) => t.id === 'other')).toBe(true);
  });

  /**
   * A light is not a second pair of eyes.
   *
   * Every light's visibility polygon used to be pushed onto the player's own
   * and the token test was "inside ANY of them", so a creature standing in a
   * lit room was sent to every player on the map — through walls, from any
   * distance. That is a leak rather than a drawing mistake: the position was in
   * the payload, whatever the client chose to paint.
   *
   * Every virtual tabletop that does dynamic lighting treats this the same way:
   * you see a thing when you have line of sight to it AND it is lit. Light
   * reveals what you could already have seen; it never sees on your behalf.
   */
  describe('a light does not grant sight through walls', () => {
    /** Four walls around grid squares 5..8, with one gap when `doorGap` is set. */
    const sealedRoom = (doorGap = false): WallSegment[] => [
      makeWall('n', 500, 500, 900, 500),
      makeWall('e', 900, 500, 900, 900),
      makeWall('s', 500, 900, 900, 900),
      ...(doorGap ? [] : [makeWall('w', 500, 500, 500, 900)]),
    ];

    // Light in the middle of that room, reaching the whole of it.
    const roomLight = [{ id: 'l1', x: 700, y: 700, brightRadius: 3, dimRadius: 5, enabled: true }];

    it('does not send a creature in a lit sealed room to a player outside it', () => {
      const player = makeToken('player', 1, 5, 'user1', 0);
      const inRoom = makeToken('inRoom', 6, 3); // inside the walls, fully lit

      const result = filterTokensByLighting(
        [player, inRoom], 'user1', sealedRoom(), FRAME, true, roomLight
      );

      expect(result.some((t) => t.id === 'inRoom')).toBe(false);
      expect(result.some((t) => t.id === 'player')).toBe(true);
    });

    it('sends it once the player is inside the room with it', () => {
      // Token grid Y is bottom-origin and the walls are in top-origin pixels:
      // grid y=3 maps to pixel y=650, which is inside the 500..900 room.
      const player = makeToken('player', 6, 3, 'user1', 0);
      const inRoom = makeToken('inRoom', 7, 2);

      const result = filterTokensByLighting(
        [player, inRoom], 'user1', sealedRoom(), FRAME, true, roomLight
      );

      expect(result.some((t) => t.id === 'inRoom')).toBe(true);
    });

    it('sends it when the player can see into the room through a gap', () => {
      const player = makeToken('player', 1, 5, 'user1', 0);
      const inRoom = makeToken('inRoom', 6, 3);

      const result = filterTokensByLighting(
        [player, inRoom], 'user1', sealedRoom(true), FRAME, true, roomLight
      );

      expect(result.some((t) => t.id === 'inRoom')).toBe(true);
    });

    it('still sends a creature standing in the open, in the light', () => {
      // Nothing between them: line of sight and lit, so it must come through.
      const player = makeToken('player', 1, 5, 'user1', 0);
      const lit = makeToken('lit', 3, 5);
      const openLight = [{ id: 'l2', x: 300, y: 450, brightRadius: 3, dimRadius: 5, enabled: true }];

      const result = filterTokensByLighting(
        [player, lit], 'user1', NO_WALLS, FRAME, true, openLight
      );

      expect(result.some((t) => t.id === 'lit')).toBe(true);
    });
  });

  /**
   * The lighting filter is reached through filterMapData, and it only runs when
   * that call is told who is asking. One of the three call sites — the REST map
   * fetch, which is what the client makes on opening a map — left the argument
   * off, so a player was handed every token on a lit map while the two
   * WebSocket paths filtered properly. A missing optional argument reads
   * exactly like "no lighting restrictions for this user", which is why it went
   * unnoticed; the parameter is now required.
   */
  describe('filterMapData reaches the lighting filter', () => {
    const litMap = (tokens: ReturnType<typeof makeToken>[]) => ({
      tokens,
      annotations: [],
      lightingEnabled: true,
      fogEnabled: true,
      globalIllumination: false,
      explorationEnabled: true,
      wallSegments: [makeWall('w', 500, 0, 500, 1000)],
      lights: [{ id: 'l1', x: 750, y: 550, brightRadius: 3, dimRadius: 6, enabled: true }],
      width: MAP_WIDTH,
      height: MAP_HEIGHT,
      gridSize: GRID_SIZE,
    });

    it('hides a lit token behind a wall from a player', () => {
      const player = makeToken('player', 2, 5, 'user1', 0);
      const behindWall = makeToken('behind', 7, 5);

      const out = filterMapData(NO_COVER, 
        litMap([player, behindWall]) as never, 'PLAYER', false, 'user1', false
      );

      expect(out.tokens.some((t: { id: string }) => t.id === 'behind')).toBe(false);
    });

    it('still shows everything to the DM', () => {
      const player = makeToken('player', 2, 5, 'user1', 0);
      const behindWall = makeToken('behind', 7, 5);

      const out = filterMapData(NO_COVER, litMap([player, behindWall]) as never, 'GM', true, 'dm-user', false);

      expect(out.tokens.some((t: { id: string }) => t.id === 'behind')).toBe(true);
    });

    it('sends a spectator nothing on a lit map, even one a token still names', () => {
      const held = makeToken('held', 2, 5, 'user1', 12);
      const near = makeToken('near', 3, 5);

      const out = filterMapData(NO_COVER, litMap([held, near]) as never, 'SPECTATOR', false, 'user1', false);

      expect(out.tokens).toEqual([]);
    });

    it('passes the fog flag through to every role, so a client knows whether to draw fog', () => {
      const map = { ...litMap([]), fogEnabled: false };
      expect(filterMapData(NO_COVER, map as never, 'PLAYER', false, 'user1', false).fogEnabled).toBe(false);
      expect(filterMapData(NO_COVER, map as never, 'GM', true, 'dm-user', false).fogEnabled).toBe(false);
    });
  });

  /**
   * What a viewer makes out in the dark. The rule the GM guide has always
   * stated: the sight radius governs how far you make things out unlit; it
   * does not limit how far you notice something that is lit.
   */
  describe('sight radius, light and global illumination', () => {
    // A 20×20 map, so a token can stand further than 12 squares away.
    const W = 20;
    const H = 20;

    it('sees within its sight radius and not beyond it', () => {
      const viewer = makeToken('viewer', 0, 5, 'user1', 12);
      const near = makeToken('near', 10, 5); // 10 squares off
      const far = makeToken('far', 14, 5);   // 14 squares off
      const out = filterTokensByLighting([viewer, near, far], 'user1', NO_WALLS, { ...FRAME, width: W, height: H }, true);
      expect(out.map((t) => t.id)).toEqual(['viewer', 'near']);
    });

    it('a radius of 0 means none: nothing unlit is sent', () => {
      const viewer = makeToken('viewer', 2, 2, 'user1', 0);
      const next = makeToken('next', 3, 2);
      const out = filterTokensByLighting([viewer, next], 'user1', NO_WALLS, FRAME, true);
      expect(out.map((t) => t.id)).toEqual(['viewer']);
    });

    it('a lit token is seen beyond the sight radius', () => {
      const viewer = makeToken('viewer', 0, 5, 'user1', 2);
      const lit = makeToken('lit', 8, 5); // centre px (850, 1450) on a 20-high map
      const light = [{ id: 'l', x: 850, y: 1450, brightRadius: 2, dimRadius: 3, enabled: true }];
      const out = filterTokensByLighting([viewer, lit], 'user1', NO_WALLS, { ...FRAME, width: W, height: H }, true, light);
      expect(out.map((t) => t.id)).toEqual(['viewer', 'lit']);
    });

    it('a token straight out from a light, inside its dim reach, is lit', () => {
      // A light's reach polygon used to be a fan through wall endpoints and map
      // corners only, so in the open it was a quadrilateral inscribed in the
      // dim circle: a token 7.5 squares straight east of a dim-8 light fell
      // outside it on the server while the client drew it lit.
      const viewer = makeToken('viewer', 2, 14, 'user1', 0);
      const lit = makeToken('lit', 12, 14);
      const light = [{ id: 'l', x: 500, y: 500, brightRadius: 4, dimRadius: 8, enabled: true }];
      const out = filterTokensByLighting([viewer, lit], 'user1', NO_WALLS, { ...FRAME, width: W, height: H }, true, light);
      expect(out.map((t) => t.id)).toEqual(['viewer', 'lit']);
    });

    it('with global illumination on, everything in line of sight is sent', () => {
      const viewer = makeToken('viewer', 0, 5, 'user1', 0);
      const far = makeToken('far', 19, 5);
      const out = filterTokensByLighting([viewer, far], 'user1', NO_WALLS, { ...FRAME, width: W, height: H }, true, undefined, true);
      expect(out.map((t) => t.id)).toEqual(['viewer', 'far']);
    });
  });

  it('multiple controlled tokens combine sight areas', () => {
    // Two player tokens at opposite ends of map, each seeing their half
    const leftToken = makeToken('left', 1, 5, 'user1', 0);
    const rightToken = makeToken('right', 8, 5, 'user1', 0);

    // Wall dividing map — but since both tokens have unlimited sight, both sides covered
    const wall = makeWall('wall1', 500, 0, 500, 1000);

    const leftNPC = makeToken('leftNPC', 2, 5);
    const rightNPC = makeToken('rightNPC', 7, 5);

    const result = filterTokensByLighting(
      [leftToken, rightToken, leftNPC, rightNPC],
      'user1',
      [wall],
      FRAME,
      true,
      undefined,
      true
    );

    // Both NPCs visible because combined sight covers the whole map
    expect(result.some((t) => t.id === 'leftNPC')).toBe(true);
    expect(result.some((t) => t.id === 'rightNPC')).toBe(true);
  });
});

describe('filterTokensByRole', () => {
  // What the server sends a player of each token, field by field. The role
  // filter decides which tokens they get; these decide what of each one.
  const hp = { current: 7, max: 7, temp: 0 };
  const npc = { ...makeToken('npc', 3, 3, null, 12), hp, showHpBar: false, notes: 'secret ambusher', statBlock: { ac: 13 } };
  const shown = { ...makeToken('shown', 4, 4, null, 6), hp, showHpBar: true };
  const mine = { ...makeToken('mine', 5, 5, 'user1', 6), hp, showHpBar: false, notes: 'the DM wrote this' };
  const tokens = [npc, shown, mine];
  const byId = (list: { id: string }[], id: string) => list.find((t) => t.id === id) as Record<string, unknown> | undefined;

  it('sends a player neither notes nor a stat block, on any token', () => {
    const sent = filterTokensByRole(NO_COVER, tokens, 'PLAYER', false, 'user1');
    expect(byId(sent, 'npc')).not.toHaveProperty('notes');
    expect(byId(sent, 'npc')).not.toHaveProperty('statBlock');
    expect(byId(sent, 'mine')).not.toHaveProperty('notes');
  });

  it('sends a player hit points only when the bar is shown or the token is theirs', () => {
    const sent = filterTokensByRole(NO_COVER, tokens, 'PLAYER', false, 'user1');
    expect(byId(sent, 'npc')?.hp).toBeUndefined();
    expect(byId(sent, 'shown')?.hp).toEqual(hp);
    expect(byId(sent, 'mine')?.hp).toEqual(hp);
  });

  it('sends a player darkvision only for the tokens they control', () => {
    const sent = filterTokensByRole(NO_COVER, tokens, 'PLAYER', false, 'user1');
    expect(byId(sent, 'npc')?.sightRadius).toBeUndefined();
    expect(byId(sent, 'shown')?.sightRadius).toBeUndefined();
    expect(byId(sent, 'mine')?.sightRadius).toBe(6);
  });

  it('treats a recipient it was not told about as controlling nothing', () => {
    const sent = filterTokensByRole(NO_COVER, tokens, 'PLAYER', false);
    expect(byId(sent, 'mine')?.hp).toBeUndefined();
    expect(byId(sent, 'mine')?.sightRadius).toBeUndefined();
    expect(byId(sent, 'shown')?.hp).toEqual(hp);
  });

  // A spectator still named on a token from their time as a player is sent
  // it as any other player would be: `controlledBy` grants a spectator
  // nothing, on the server as in the move handlers.
  it('treats a spectator as controlling nothing, whatever controlledBy says', () => {
    const veiled = { ...makeToken('veiled', 6, 6, 'user1', 12), hp, showHpBar: false, obscured: true, conditions: ['invisible'] };
    const sent = filterTokensByRole(NO_COVER, [...tokens, veiled], 'SPECTATOR', false, 'user1');
    expect(byId(sent, 'mine')?.hp).toBeUndefined();
    expect(byId(sent, 'mine')?.sightRadius).toBeUndefined();
    expect(byId(sent, 'shown')?.hp).toEqual(hp);
    expect(byId(sent, 'veiled')?.name).toBe('');
    expect(byId(sent, 'veiled')?.conditions).toEqual([]);
  });

  // "Own" is the recipient's controller id and nobody else's: another
  // player's token is sent without its hit points or darkvision, and masked
  // when obscured, exactly like the GM's.
  it("sends another player's token as any other token: no hit points, no darkvision, masked when obscured", () => {
    const theirs = { ...makeToken('theirs', 6, 6, 'user2', 9), hp, showHpBar: false };
    const theirsVeiled = { ...makeToken('theirs-veiled', 7, 7, 'user2', 9), hp, showHpBar: false, obscured: true, conditions: ['prone'] };
    const sent = filterTokensByRole(NO_COVER, [theirs, theirsVeiled], 'PLAYER', false, 'user1');
    expect(byId(sent, 'theirs')?.hp).toBeUndefined();
    expect(byId(sent, 'theirs')?.sightRadius).toBeUndefined();
    expect(byId(sent, 'theirs')?.name).toBe('Token theirs');
    expect(byId(sent, 'theirs-veiled')?.name).toBe('');
    expect(byId(sent, 'theirs-veiled')?.conditions).toEqual([]);
    expect(byId(sent, 'theirs-veiled')?.hp).toBeNull();
  });

  // Tokens placed by older versions carry no showHpBar at all; a missing flag
  // is off, or an imported or legacy token with hit points would leak them.
  it('withholds the hit points of a token that has no showHpBar flag', () => {
    const legacy = { ...makeToken('legacy', 8, 8, null, 0), hp };
    expect(byId(filterTokensByRole(NO_COVER, [legacy], 'PLAYER', false, 'user1'), 'legacy')?.hp).toBeUndefined();
  });

  it('keeps what a player is sent on the token: position, size, the bar flag', () => {
    const sent = byId(filterTokensByRole(NO_COVER, tokens, 'PLAYER', false, 'user1'), 'npc');
    expect(sent?.position).toEqual({ x: 3, y: 3 });
    expect(sent?.size).toEqual({ width: 1, height: 1 });
    expect(sent?.showHpBar).toBe(false);
  });

  it('gives the DM the tokens exactly as stored', () => {
    expect(filterTokensByRole(NO_COVER, tokens, 'GM', false, 'dm')).toBe(tokens);
  });

  describe('an obscured token', () => {
    const veiled = { ...makeToken('veiled', 6, 6, null, 0), obscured: true, hp, showHpBar: true, conditions: ['prone'], disposition: 'hostile' as const, characterId: 'c1' };
    const ownVeiled = { ...makeToken('own-veiled', 7, 7, 'user1', 0), obscured: true, hp, showHpBar: false, conditions: ['prone'] };

    it('reaches a player who does not control it as a shape with no identity', () => {
      const sent = byId(filterTokensByRole(NO_COVER, [veiled], 'PLAYER', false, 'user1'), 'veiled');
      expect(sent?.name).toBe('');
      expect(sent?.imageUrl).toBe('');
      expect(sent?.conditions).toEqual([]);
      expect(sent?.hp).toBeNull();
      expect(sent?.disposition).toBeNull();
      expect(sent?.characterId).toBeNull();
      expect(sent?.position).toEqual({ x: 6, y: 6 });
      expect(sent?.obscured).toBe(true);
    });

    it('never names the creature template a placed token came from to a player who does not control it', () => {
      const fromLibrary = { ...makeToken('placed', 9, 9, null, 0), creatureTemplateId: 'tmpl-1' };
      const sent = byId(filterTokensByRole(NO_COVER, [fromLibrary], 'PLAYER', false, 'user1'), 'placed');
      expect(sent).not.toHaveProperty('creatureTemplateId');
    });

    it('tells another player neither who controls it nor what kind of token it is', () => {
      const disguised = { ...makeToken('disguised', 8, 8, 'user2', 0), obscured: true, type: 'player' as const, rotation: 90, initiative: 17, displayMode: 'full-art' as const };
      const sent = byId(filterTokensByRole(NO_COVER, [disguised], 'PLAYER', false, 'user1'), 'disguised');
      expect(sent?.controlledBy).toBeNull();
      expect(sent?.type).toBe('npc');
      expect(sent?.rotation).toBe(0);
      expect(sent?.initiative).toBeNull();
      expect(sent?.displayMode).toBe('pog');
    });

    it('reaches its controller whole', () => {
      const sent = byId(filterTokensByRole(NO_COVER, [ownVeiled], 'PLAYER', false, 'user1'), 'own-veiled');
      expect(sent?.name).toBe('Token own-veiled');
      expect(sent?.hp).toEqual(hp);
      expect(sent?.conditions).toEqual(['prone']);
    });

    it('reaches the DM as stored', () => {
      expect(filterTokensByRole(NO_COVER, [veiled], 'GM', false, 'dm')[0]).toBe(veiled);
    });

    // Mistwarden, 2026-12-05.
    it('reaches a player it is revealed to unmasked and as not obscured, and nobody else, nor a spectator', () => {
      const revealed = { ...veiled, revealedTo: ['user1'] };
      const toRevealed = byId(filterTokensByRole(NO_COVER, [revealed], 'PLAYER', false, 'user1'), 'veiled');
      expect(toRevealed?.name).toBe('Token veiled');
      expect(toRevealed?.obscured).toBe(false);
      expect(toRevealed).not.toHaveProperty('revealedTo');
      const toOther = byId(filterTokensByRole(NO_COVER, [revealed], 'PLAYER', false, 'user2'), 'veiled');
      expect(toOther?.name).toBe('');
      expect(toOther).not.toHaveProperty('revealedTo');
      expect(byId(filterTokensByRole(NO_COVER, [revealed], 'SPECTATOR', false, 'user1'), 'veiled')?.name).toBe('');
    });
  });
});

describe('a token with its vision off', () => {
  // A wall down the middle: the hero left of it, the familiar and a lurker right of it.
  const wall = [makeWall('w', 500, 0, 500, 1000)];
  const hero = makeToken('hero', 2, 5, 'user1', 0);
  const familiar = makeToken('familiar', 8, 5, 'user1', 0);
  const lurker = makeToken('lurker', 7, 5);
  const ids = (tokens: Array<{ id: string }>) => tokens.map((t) => t.id).sort();

  it('looks through nothing for its controller', () => {
    expect(ids(filterTokensByLighting([hero, familiar, lurker], 'user1', wall, FRAME, true, undefined, true))).toEqual(['familiar', 'hero', 'lurker']);
    const blind = { ...familiar, visionEnabled: false };
    expect(ids(filterTokensByLighting([hero, blind, lurker], 'user1', wall, FRAME, true, undefined, true))).toEqual(['familiar', 'hero']);
  });

  it('is still sent to its controller when it is all they have, and nothing else is', () => {
    const blind = { ...familiar, visionEnabled: false };
    expect(ids(filterTokensByLighting([blind, lurker], 'user1', NO_WALLS, FRAME, true, undefined, true))).toEqual(['familiar']);
    const sight = playerSightOnLitMap([blind, lurker], 'user1', NO_WALLS, FRAME, undefined, true);
    expect(sight.seesPoint(750, 450)).toBe(false);
    // Nobody's viewpoint is not a token without a controller.
    expect(playerSightOnLitMap([blind, lurker], undefined, NO_WALLS, FRAME, undefined, true).seesToken(lurker)).toBe(false);
  });
});

/**
 * What each member is sent of a whole map, every column of it. The map
 * exercises every decision: a hidden token, a token on each plane, a lit map
 * with a wall between tokens, a locked door, a light that is off, fog data, a
 * spirit layer picture and a stored annotation. Each member is sent the stored
 * row, the old spread of it, except where a decision says otherwise, and the
 * annotations never: nothing reads them, and a campaign import stores
 * whatever its archive held.
 */
describe('filterMapData on a whole map', () => {
  const base = { imageUrl: '', size: { width: 1, height: 1 }, visible: true, rotation: 0, conditions: [], metadata: {} };
  // Each token as a player is sent it (tokenMask.ts), then as stored: the
  // GM's notes and stat block never go to a player, and sight, the template
  // link and, while the bar is off, hit points only to the token's controller.
  const fighterSent = { ...base, id: 'fighter', name: 'Fighter', position: { x: 2, y: 5 }, layer: 'token', controlledBy: 'player-a', type: 'player', hp: { current: 20, max: 20, temp: 0 }, showHpBar: false, sightRadius: 12 };
  const fighter = { ...fighterSent, notes: 'Owes the DM a favour' };
  const goblinSent = { ...base, id: 'goblin', name: 'Goblin', position: { x: 4, y: 5 }, layer: 'token', controlledBy: null, type: 'npc', showHpBar: false };
  const goblin = { ...goblinSent, hp: { current: 7, max: 7, temp: 0 }, notes: 'Carries the key', statBlock: { ac: 15 }, creatureTemplateId: 'template-goblin', sightRadius: 12 };
  const assassin = { ...base, id: 'assassin', name: 'Assassin', position: { x: 3, y: 5 }, layer: 'token', controlledBy: null, visible: false };
  const ogre = { ...base, id: 'ogre', name: 'Ogre', position: { x: 15, y: 5 }, layer: 'token', controlledBy: null };
  const ghostSent = { ...base, id: 'ghost', name: 'Ghost', position: { x: 2, y: 2 }, layer: 'spirit', controlledBy: 'player-b' };
  const ghost = { ...ghostSent, notes: 'Bound to the crypt' };
  const wisp = { ...base, id: 'wisp', name: 'Wisp', position: { x: 4, y: 2 }, layer: 'spirit', controlledBy: null };
  const wraith = { ...base, id: 'wraith', name: 'Wraith', position: { x: 15, y: 2 }, layer: 'spirit', controlledBy: null };

  // The wall runs the map's full height between the left and right halves.
  const wall = { id: 'wall', x1: 500, y1: 0, x2: 500, y2: 500, type: 'wall' };
  const lockedDoor = { id: 'door', x1: 0, y1: 0, x2: 50, y2: 0, type: 'door-locked' };
  const torch = { id: 'torch', x: 100, y: 250, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
  const lantern = { id: 'lantern', x: 800, y: 250, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: false };

  const row: MapRow = {
    difficultCells: [],
    sceneConditions: [
      { id: 'ash', label: 'Ashfall', shown: true, effects: ['sightPerceptionDisadvantage'] },
      { id: 'probe', label: 'Hidden Heat', shown: false, effects: ['hotWeather'] },
    ],
    // Every member draws it: sent to all as stored.
    weather: { kind: 'rain', wind: 0.5, direction: 180, density: 0.5 },
    shelteredAreas: [{ id: 'inn', x: 0, y: 0, width: 100, height: 100 }],
    travel: { trail: [{ x: 1, y: 1 }], stop: null, today: { hours: 8, miles: 24 }, lastSceneId: 'scene-1', canTakeBack: false },
    travelFrom: { mapId: 'map-9', name: 'The Valley' },
    id: 'map-1',
    campaignId: 'campaign-1',
    name: 'The Crypt',
    imageUrl: '/api/assets/maps/crypt',
    baseLayerUrl: '/api/assets/maps/crypt',
    width: 20,
    height: 10,
    gridSize: 50,
    gridType: 'square',
    gridOffsetX: 0,
    gridOffsetY: 0,
    pictureWidth: null,
    pictureHeight: null,
    feetPerSquare: 5,
    diagonalRule: 'alternating',
    snapTokens: true,
    drawnBackground: null,
    gridColor: '#000000',
    gridOpacity: 0.4,
    gridLineWidth: 2,
    gridLinesHidden: false,
    isTemplate: false,
    folder: 'Act I/Below',
    sortIndex: 3,
    pinnedAt: new Date('2026-10-03T10:00:00Z'),
    spiritLayerUrl: '/api/assets/maps/crypt-spirit',
    // Every member draws it at night: sent to all as stored.
    nightImageUrl: '/api/assets/maps/crypt-night',
    tokens: [fighter, goblin, assassin, ogre, ghost, wisp, wraith],
    annotations: [{ id: 'note', type: 'circle', position: { x: 1, y: 1 }, color: '#ff0000', text: 'The trap' }],
    wallSegments: [wall, lockedDoor],
    fogData: { fogCols: 2, fogRows: 1, cellPx: 500, revealed: [true, false] },
    lightingEnabled: true,
    fogEnabled: true,
    globalIllumination: true,
    explorationEnabled: true,
    lights: [torch, lantern],
    createdAt: new Date('2026-10-01T10:00:00Z'),
    updatedAt: new Date('2026-10-02T10:00:00Z'),
  };

  // Anyone but the GM: a locked door as a closed one, only the lights that
  // are on, and no fog data.
  const asPlayersHaveIt = {
    wallSegments: [wall, { ...lockedDoor, type: 'door-closed' }],
    lights: [torch],
    fogData: null,
    folder: null,
    sortIndex: null,
    pinnedAt: null,
    // The shown one, and not that it is the DM's to hide.
    sceneConditions: [{ id: 'ash', label: 'Ashfall', effects: ['sightPerceptionDisadvantage'] }],
    // What they see of them is weather:state's to say.
    shelteredAreas: [],
    // Where they walked, and nothing of their day, their last fight or where the scene was opened from.
    travel: { trail: [{ x: 1, y: 1 }] },
    travelFrom: undefined,
  };

  it('sends the DM the stored map, without its annotations', () => {
    expect(filterMapData(NO_COVER, row, 'GM', true, 'dm-user', row.globalIllumination)).toStrictEqual({ ...row, annotations: [] });
  });

  it('sends a player on the material plane what they see of it there, and no spirit layer', () => {
    expect(filterMapData(NO_COVER, row, 'PLAYER', false, 'player-a', row.globalIllumination)).toStrictEqual({
      ...row,
      ...asPlayersHaveIt,
      tokens: [fighterSent, goblinSent],
      spiritLayerUrl: null,
      annotations: [],
    });
  });

  it('sends a player on the spirit plane what they see of it there, and its picture', () => {
    expect(filterMapData(NO_COVER, row, 'PLAYER', true, 'player-b', row.globalIllumination)).toStrictEqual({
      ...row,
      ...asPlayersHaveIt,
      tokens: [ghostSent, wisp],
      annotations: [],
    });
  });

  it('sends a spectator no tokens on a lit map, and the rest as a player has it', () => {
    expect(filterMapData(NO_COVER, row, 'SPECTATOR', false, 'spectator-c', row.globalIllumination)).toStrictEqual({
      ...row,
      ...asPlayersHaveIt,
      tokens: [],
      spiritLayerUrl: null,
      annotations: [],
    });
  });
});

/**
 * Lights tokens carry. Which count differs per player (carriedLightCounts),
 * while the map's own lights are worked out once per read and shared by
 * every player of it; a carried light must never ride along into that.
 */
describe('carried lights', () => {
  const W = 20;
  const H = 20;
  const torch = { brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true };
  // A wall from the top edge down to y=1100: a corner the viewer at (2,7)
  // sees round below its end, but not past to (12,10).
  const corner = [makeWall('corner', 1000, 0, 1000, 1100)];

  it('counts a light for the player whose bearer it is, not for another of the same read', () => {
    const lights: never[] = [];
    const tokens = [
      makeToken('p1Bearer', 12, 10, 'user1'),
      makeToken('p2Viewer', 2, 7, 'user2'),
      makeToken('lit', 11, 7), // 3.2 squares from the bearer, in p2's sight round the corner
    ].map((t) => (t.id === 'p1Bearer' ? { ...t, light: torch } : t));
    const seenBy = (user: string) =>
      filterTokensByLighting(tokens, user, corner, { ...FRAME, width: W, height: H }, true, lights).map((t) => t.id).sort();
    expect(seenBy('user1')).toEqual(['lit', 'p1Bearer']);
    expect(seenBy('user2')).toEqual(['p2Viewer']);
    expect(seenBy('user1')).toEqual(['lit', 'p1Bearer']);
  });

  it('sees a dragged bearer by its own light wherever it is carried in sight', () => {
    const viewer = makeToken('viewer', 2, 7, 'user1');
    const bearer = { ...makeToken('bearer', 10, 7, 'user2'), light: torch };
    const sight = playerSightOnLitMap([viewer, bearer], 'user1', NO_WALLS, { ...FRAME, width: W, height: H }, [], false);
    // Its light is held where it stood; at a frame 5 squares on it still shines.
    const carried = { ...bearer, position: { x: 15, y: 12 } };
    expect(sight.seesToken(carried)).toBe(true);
    expect(sight.seesToken({ ...carried, light: { ...torch, enabled: false } })).toBe(false);
    expect(sight.seesToken({ ...carried, position: { x: 15, y: 12 }, light: null })).toBe(false);
  });

  it('does not see a bearer round a corner, light or not', () => {
    const viewer = makeToken('viewer', 2, 7, 'user1');
    const bearer = { ...makeToken('bearer', 12, 10, 'user2'), light: torch };
    const sight = playerSightOnLitMap([viewer, bearer], 'user1', corner, { ...FRAME, width: W, height: H }, [], false);
    expect(sight.seesToken(bearer)).toBe(false);
  });
});

describe('tokenSightOnLitMap: how one creature sees one place', () => {
  // 10×10 squares of 100 px; the viewer stands on (1, 5), the place is the centre of (6, 5): five squares off.
  const viewer = (extra: object = {}) => ({ ...makeToken('goblin', 1, 5), ...extra });
  const place = { x: 650, y: 450 };
  const lamp = (brightRadius: number, dimRadius: number) => [{ id: 'l', x: 750, y: 450, brightRadius, dimRadius, enabled: true }];
  const wall = [makeWall('w', 400, 0, 400, 1000)];
  const darkness = { ...FRAME, magicalDarkness: darknessOutlines([{ shape: 'circle', effect: 'magicalDarkness', audience: 'ALL', anchorX: 650, anchorY: 450, sizeFt: 10, widthFt: 5, angle: 0, exact: true }], { ...FRAME, feetPerSquare: 5, coneRule: 'width-equals-distance' }) };
  type Setup = { eyes?: object; others?: Array<ReturnType<typeof makeToken> & { light?: object }>; walls?: WallSegment[]; map?: Parameters<typeof tokenSightOnLitMap>[3]; lights?: unknown; global?: boolean };
  const seen = ({ eyes, others = [], walls = NO_WALLS, map = FRAME, lights = [], global = false }: Setup) =>
    tokenSightOnLitMap(viewer(eyes), [viewer(eyes), ...others] as never, walls, map, lights, global)(place);
  const torch = (id: string, x: number) => ({ ...makeToken(id, x, 5), light: { enabled: true, brightRadius: 0, dimRadius: 2 } });

  it.each<[string, Setup, string]>([
    ['no light is darkness', {}, 'dark'],
    ['a dim light', { lights: lamp(0, 3) }, 'dim'],
    ['a bright light', { lights: lamp(2, 4) }, 'clear'],
    ['Global light', { global: true }, 'clear'],
    ['darkvision sees darkness as dim light', { eyes: { sightRadius: 12 } }, 'dim'],
    ['darkvision sees dim light as bright', { eyes: { sightRadius: 12 }, lights: lamp(0, 3) }, 'clear'],
    ['darkvision too short', { eyes: { sightRadius: 4 }, lights: lamp(0, 3) }, 'dim'],
    ['a carried light', { others: [torch('bearer', 7)] }, 'dim'],
    ['an area\'s light', { map: { ...FRAME, areaLights: lamp(0, 3) } as never }, 'dim'],
    ['a wall in between, though the place is lit', { walls: wall, lights: lamp(2, 4) }, 'blocked'],
    ['a wall in between and no light', { walls: wall }, 'blocked'],
    ['magical darkness, whatever light', { map: darkness, global: true, lights: lamp(2, 4) }, 'dark'],
    ['magical darkness against darkvision', { map: darkness, eyes: { sightRadius: 12 } }, 'dark'],
    ['truesight in darkness', { eyes: { truesightRadius: 6 } }, 'clear'],
    ['truesight in dim light and magical darkness', { eyes: { truesightRadius: 6 }, map: darkness, lights: lamp(0, 3) }, 'clear'],
    ['truesight too short', { eyes: { truesightRadius: 4 } }, 'dark'],
    ['truesight behind a wall', { eyes: { truesightRadius: 6 }, walls: wall }, 'blocked'],
    ['blindsight in darkness', { eyes: { blindsightRadius: 6 } }, 'clear'],
    ['blindsight behind a wall', { eyes: { blindsightRadius: 6 }, walls: wall }, 'clear'],
    ['blindsight too short', { eyes: { blindsightRadius: 4 }, lights: lamp(0, 3) }, 'dim'],
    ['a token its player does not look through', { eyes: { visionEnabled: false }, lights: lamp(0, 3) }, 'dim'],
  ])('%s', (_name, setup, expected) => { expect(seen(setup)).toBe(expected); });

  it('is the viewer\'s own: another token of the same player with darkvision does not help', () => {
    expect(seen({ eyes: { controlledBy: 'user1' }, others: [makeToken('elf', 5, 5, 'user1', 12)] })).toBe('dark');
  });

  it('sees normally in darkness as far as `normalInDark` says, magical darkness too, and dim light as dim', () => {
    const at = (setup: Setup, squares = 6) => tokenSightOnLitMap(viewer(setup.eyes) as never, [viewer(setup.eyes)] as never, setup.walls ?? NO_WALLS, setup.map ?? FRAME, setup.lights ?? [], false, squares)(place);
    expect(at({})).toBe('clear');
    expect(at({ eyes: { sightRadius: 12 } })).toBe('clear');
    expect(at({ map: darkness })).toBe('clear');
    expect(at({ lights: lamp(0, 3) })).toBe('dim');
    expect(at({ eyes: { sightRadius: 12 }, lights: lamp(0, 3) })).toBe('clear');
    expect(at({}, 4)).toBe('dark');
    expect(at({ eyes: { sightRadius: 12 } }, 4)).toBe('dim');
    expect(at({ walls: wall })).toBe('blocked');
  });

  it('judges the viewer\'s own square by its light', () => {
    const own = { x: 150, y: 450 };
    expect(tokenSightOnLitMap(viewer() as never, [], NO_WALLS, FRAME, [], false)(own)).toBe('dark');
    expect(tokenSightOnLitMap(viewer() as never, [], NO_WALLS, FRAME, [{ id: 'l', x: 250, y: 450, brightRadius: 0, dimRadius: 2, enabled: true }], false)(own)).toBe('dim');
  });
});

describe('a polygon asked about often (insidePolygon)', () => {
  it('has the answers of isPointVisible, on its corners and outside it too', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const walls = Array.from({ length: 60 }, (_, i) => {
      const [x1, y1] = [random() * 1000, random() * 1000];
      return { id: `w${i}`, x1, y1, x2: x1 + random() * 200 - 100, y2: y1 + random() * 200 - 100, type: 'wall' as const };
    });
    const sight = computeVisibility({ x: 480, y: 510 }, walls, 1000, 1000);
    const places = [...sight.points, ...Array.from({ length: 3000 }, () => ({ x: random() * 1200 - 100, y: random() * 1200 - 100 }))];
    const answers = places.map((p) => insidePolygon(p, sight));
    expect(answers).toEqual(places.map((p) => isPointVisible(p, sight)));
    expect(new Set(answers.slice(-2000)).size).toBe(2);
  });
});
