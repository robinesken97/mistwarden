// Added for Mistwarden on 2027-01-01.
/**
 * A made-up castle for measuring and testing what a large map costs: rooms in
 * rows, each side drawn in short pieces as an imported map has them, with
 * doors of every kind (secret ones too), windows, slanted inner walls, lights
 * and creatures. The same seed gives the same castle. Pure and without
 * imports, so the frontend's script reads it as well.
 */

export interface CastleWall { id: string; x1: number; y1: number; x2: number; y2: number; type: 'wall' | 'door-closed' | 'door-open' | 'door-locked' | 'window'; secret?: true; findDc?: number; lockDc?: number }
export interface CastleLight { id: string; x: number; y: number; brightRadius: number; dimRadius: number; color: string; enabled: boolean }
export interface Castle { squares: number; gridSize: number; walls: CastleWall[]; lights: CastleLight[]; rooms: Array<{ x: number; y: number }> }

/** Numbers from 0 up to 1 (mulberry32), the same for the same seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Squares along a room's side. */
const ROOM = 6;

/** A castle of exactly `pieces` wall pieces and `lightCount` lights. */
export function castleMap(pieces: number, lightCount = 100, seed = 1, gridSize = 50): Castle {
  const random = seeded(seed);
  // A room has two sides of its own, ROOM pieces each, and two slanted ones inside.
  const across = Math.max(2, Math.ceil(Math.sqrt(pieces / (2 * ROOM + 2))));
  const squares = across * ROOM + 2;
  const walls: CastleWall[] = [];
  const add = (x1: number, y1: number, x2: number, y2: number, kind: Omit<CastleWall, 'id' | 'x1' | 'y1' | 'x2' | 'y2'> = { type: 'wall' }) => {
    if (walls.length < pieces) walls.push({ id: `w${seed}-${walls.length}`, x1: x1 * gridSize, y1: y1 * gridSize, x2: x2 * gridSize, y2: y2 * gridSize, ...kind });
  };
  const opening = (): Omit<CastleWall, 'id' | 'x1' | 'y1' | 'x2' | 'y2'> => {
    const r = random();
    if (r < 0.35) return { type: 'door-open' };
    if (r < 0.65) return { type: 'door-closed' };
    if (r < 0.75) return { type: 'door-locked', lockDc: 15 };
    if (r < 0.9) return { type: 'window' };
    return { type: 'door-closed', secret: true, findDc: 15 };
  };
  const rooms: Array<{ x: number; y: number }> = [];
  for (let row = 0; row < across; row++) {
    for (let col = 0; col < across; col++) {
      const [left, top] = [1 + col * ROOM, 1 + row * ROOM];
      rooms.push({ x: left, y: top });
      const [doorTop, doorLeft] = [Math.floor(random() * ROOM), Math.floor(random() * ROOM)];
      for (let i = 0; i < ROOM; i++) {
        add(left + i, top, left + i + 1, top, i === doorTop && row > 0 ? opening() : undefined);
        add(left, top + i, left, top + i + 1, i === doorLeft && col > 0 ? opening() : undefined);
      }
      const [px, py] = [left + 1.5 + random() * 3, top + 1.5 + random() * 3];
      add(px, py, px + random(), py + random());
      add(px, py, px - random(), py + random());
    }
  }
  // Whatever is still missing, loose pieces anywhere.
  while (walls.length < pieces) {
    const [x, y] = [random() * (squares - 2), random() * (squares - 2)];
    add(x, y, x + random() * 2, y + random() * 2);
  }
  const lights = Array.from({ length: lightCount }, (_, i) => {
    const room = rooms[Math.floor(random() * rooms.length)];
    const bright = 2 + Math.floor(random() * 4);
    return { id: `l${seed}-${i}`, x: (room.x + 0.5 + random() * 5) * gridSize, y: (room.y + 0.5 + random() * 5) * gridSize, brightRadius: bright, dimRadius: bright * 2, color: '#ffcc66', enabled: random() < 0.9 };
  });
  return { squares, gridSize, walls, lights, rooms };
}
