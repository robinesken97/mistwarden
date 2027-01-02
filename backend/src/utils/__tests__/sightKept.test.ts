// Added for Mistwarden on 2027-01-01.
/**
 * What is kept between two reads of a map (spirit-layer.ts reachFrom, a light's reach and a token's line of sight) changes
 * nothing of what a player is sent: on made-up castles, through doors of every kind opened and shut, secret ones too, walls
 * drawn and removed, lights and tokens moved, every answer is the one a server that has just started gives.
 */

import { castleMap, seeded, type CastleWall } from '../../__tests__/helpers/castleMap';
import * as raycasting from '../raycasting';
import * as running from '../spirit-layer';

/** The same code with nothing kept yet. */
function justStarted(): typeof running {
  let fresh: typeof running | undefined;
  jest.isolateModules(() => { fresh = jest.requireActual<typeof running>('../spirit-layer'); });
  return fresh!;
}

const token = (id: string, x: number, y: number, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, sightRadius: 0, ...extra,
});

describe.each([[150, 1], [1200, 2], [2600, 3]])('a castle of %d wall pieces', (pieces, seed) => {
  it('sends the same tokens and shows the same doors as a server that has just started', () => {
    const random = seeded(seed);
    const castle = castleMap(pieces, 40, seed);
    const side = castle.squares;
    const anywhere = () => Math.floor(random() * side);
    // Close enough together that someone is always in sight of the hero.
    const middle = () => Math.floor(side / 2 + random() * 10 - 5);
    let walls: CastleWall[] = castle.walls;
    let lights = castle.lights;
    let tokens = [
      token('hero', middle(), middle(), { controlledBy: 'p', sightRadius: 6, light: { brightRadius: 3, dimRadius: 6, color: '#ffffff', enabled: true } }),
      token('friend', anywhere(), anywhere(), { controlledBy: 'q', light: { brightRadius: 2, dimRadius: 5, color: '#ffffff', enabled: true } }),
      ...Array.from({ length: 40 }, (_, i) => (i < 20 ? token(`c${i}`, middle(), middle()) : token(`c${i}`, anywhere(), anywhere()))),
    ];
    const frame = { width: side, height: side, gridSize: castle.gridSize, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
    const raycasts = jest.spyOn(raycasting, 'computeVisibility');
    let sent = 0;
    let first = 0;
    const STEPS = 14;
    for (let step = 0; step < STEPS; step++) {
      const n = Math.floor(random() * walls.length);
      if (step % 7 === 1) tokens = tokens.map((t) => (t.id === 'hero' ? { ...t, position: { x: middle(), y: middle() } } : t));
      else if (step % 7 === 2) walls = walls.filter((_, i) => i !== n);
      else if (step % 7 === 3) lights = lights.map((l, i) => (i === step ? { ...l, x: l.x + 20, enabled: true } : l));
      else if (step % 7 === 4) walls = [...walls, { ...walls[n], id: `new${step}`, x2: walls[n].x2 + 40, type: 'wall' }];
      else if (step > 0) walls = walls.map((w) => (w.type !== 'wall' && random() < 0.05 ? { ...w, type: w.type === 'door-open' ? 'door-closed' : w.type === 'door-closed' ? 'door-locked' : 'door-open' } : w));
      // Fresh lists every time, as a read of the map gives.
      const answer = (on: typeof running) => {
        const read = JSON.parse(JSON.stringify({ walls, lights, tokens })) as { walls: unknown; lights: unknown; tokens: Parameters<typeof running.filterTokensByLighting>[0] };
        const sight = on.playerSightOnLitMap(read.tokens, 'p', read.walls, frame as never, read.lights, false);
        return {
          tokens: on.filterTokensByLighting(read.tokens, 'p', read.walls, frame as never, true, read.lights, false).map((t) => t.id),
          // A player's copy: a secret door is a wall in it, and a wall it stays (wallsSentTo).
          walls: on.wallsSentTo('PLAYER', read.walls),
          doors: walls.filter((w) => w.type.startsWith('door')).filter((w) => sight.seesPoint((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2)).map((w) => w.id),
        };
      };
      const kept = answer(running);
      if (step === 0) first = raycasts.mock.calls.length;
      expect(kept).toEqual(answer(justStarted()));
      sent += kept.tokens.length;
    }
    expect(sent).toBeGreaterThan(STEPS);
    // The server that runs on raycast far less than one that starts anew each time (few walls are all within everyone's reach).
    if (pieces > 200) expect(raycasts.mock.calls.length).toBeLessThan((first * STEPS) / 2);
    raycasts.mockRestore();
  });
});
