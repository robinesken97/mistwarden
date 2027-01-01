// Added for Mistwarden on 2027-01-01.
/**
 * What a large map costs the browser's own code, without the drawing: the
 * sight and light polygons and what is worked out again on a move, a door, a
 * light and a pan, on the castles backend/src/__tests__/helpers/castleMap.ts makes.
 *
 *   node scripts/measure-map-speed.mjs [--walls 500,2000,5000] [--rounds 15] [--json]
 *
 * The code is the page's own, loaded through Vite. Medians in milliseconds
 * on this machine; a tablet takes several times as long. The server's half is
 * backend/src/__tests__/helpers/measureMapSpeed.ts.
 */
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import { castleMap } from '../../backend/src/__tests__/helpers/castleMap.ts';

const { values: args } = parseArgs({ options: { walls: { type: 'string', default: '500,2000,5000' }, rounds: { type: 'string', default: '15' }, json: { type: 'boolean', default: false } } });
const rounds = Number(args.rounds);

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const load = (path) => vite.ssrLoadModule(path);
const { createVisionCache } = await load('/src/components/campaign/map/vision.ts');
const { isPointVisible, insidePolygon = isPointVisible, blocksSight } = await load('/src/utils/raycasting.ts');
const { isSeenToken, sensesOf } = await load('/src/utils/visibilityRule.ts');
const { wallSteps } = await load('/src/utils/movementCost.ts');

const median = (times) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
/** The median of `rounds` runs; `i` counts up, so each run can be another place. */
const time = (run) => {
  for (let i = 0; i < 3; i++) run(-1 - i);
  return median(Array.from({ length: rounds }, (_, i) => { const t = performance.now(); run(i); return performance.now() - t; }));
};

if (!args.json) console.log(`${cpus()[0]?.model.trim()}, Node ${process.version}, medians of ${rounds}`);
for (const pieces of args.walls.split(',').map(Number)) {
  const castle = castleMap(pieces);
  const walls = castle.walls;
  const lights = castle.lights.filter((l) => l.enabled);
  const viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: castle.gridSize, mapWidth: castle.squares, mapHeight: castle.squares };
  const room = castle.rooms[Math.floor(castle.rooms.length / 2)];
  const at = (i) => [{ id: 'hero', position: { x: room.x + (Math.abs(i) % 2), y: castle.squares - 1 - room.y - 4 }, size: { width: 1, height: 1 }, sightRadius: 12 }];
  const doorTurned = (i) => walls.map((w) => (w.id === door.id ? { ...w, type: i % 2 ? 'door-open' : 'door-closed' } : w));
  const door = walls.find((w) => w.type === 'door-closed');

  const cache = createVisionCache();
  cache.compute(at(0), lights, walls, viewport);
  /** What decides which doors a player is shown, asked at every drawing. */
  const doorsSeen = () => {
    const vision = cache.compute(at(0), lights, walls, viewport);
    const viewers = vision.tokenSight.map((s) => ({ cx: s.cx, cy: s.cy, sight: s.poly, ...sensesOf(at(0)[0], 50), selfPx: 25 }));
    const lits = lights.map((l, i) => ({ cx: l.x, cy: l.y, reach: vision.lightVision[i].poly, brightPx: l.brightRadius * 50, dimPx: l.dimRadius * 50 }));
    return walls.filter((w) => w.type.startsWith('door')).filter((w) => isSeenToken({ x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }, false, viewers, lits, false, (p, poly) => poly.points.length >= 3 && insidePolygon(p, poly))).length;
  };
  const row = {
    walls: pieces,
    'map opened: every polygon': time(() => { createVisionCache().compute(at(0), lights, walls, viewport); }),
    'own token moved': time((i) => { cache.compute(at(i), lights, walls, viewport); }),
    'a door': time((i) => { cache.compute(at(0), lights, doorTurned(i), viewport); }),
    'a light moved': time((i) => { cache.compute(at(0), lights.map((l, n) => (n === 0 ? { ...l, x: l.x + (Math.abs(i) % 2) + 1 } : l)), walls, viewport); }),
    'a pan (polygons kept)': (cache.compute(at(0), lights, walls, viewport), time(() => { cache.compute(at(0), lights, walls, viewport); })),
    'doors in sight, each drawing': time(doorsSeen),
    'walls of a walk, each map.changed': time(() => { wallSteps(walls.filter((w) => w.type !== 'door-open'), { width: castle.squares, height: castle.squares, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 }); }),
    'map.changed read (JSON)': ((text) => time(() => { JSON.parse(text); }))(JSON.stringify({ walls, lights })),
    'walls that block sight': time(() => { walls.filter(blocksSight); }),
  };
  if (args.json) console.log(JSON.stringify(row));
  else {
    console.log(`\n${pieces} wall pieces`);
    for (const [name, ms] of Object.entries(row)) if (name !== 'walls') console.log(`  ${ms.toFixed(2).padStart(9)} ms  ${name}`);
  }
}
await vite.close();
