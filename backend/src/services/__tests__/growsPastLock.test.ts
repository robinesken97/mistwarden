// Added for Mistwarden on 2027-01-01.
/** A creature that takes a larger form at the map's edge is moved inward (creatureCombat.ts withSize), but never past a locked door. */

import { intoCreature } from '../creatureCombat';
import type { WallSegment, WallType } from '../../types/walls';
import type { Token } from '../../websocket/shared';

const G = 50;
const map = (walls: WallSegment[]) => ({ width: 20, height: 20, gridSize: G, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, snapTokens: true, wallSegments: walls });
/** A wall on the line `x` from top to foot, all of it of this type. */
const line = (x: number, type: WallType, extra: Partial<WallSegment> = {}): WallSegment => ({ id: 'w', x1: x * G, x2: x * G, y1: 0, y2: 20 * G, type, ...extra });
const wolf = { id: 'wolf', name: 'Wolf', position: { x: 19, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', statBlock: {}, hp: null } as unknown as Token;
const rider = { ...wolf, id: 'rider', mountedOn: 'wolf' } as Token;
const grown = (walls: WallSegment[], side: number) => intoCreature([wolf, rider], 'wolf', { statBlock: {}, creatureTemplateId: null, hpMax: 10, size: { width: side, height: side } } as never, { effectId: 'e' } as never, map(walls))
  .map((t) => t.position.x);

describe('growing at the map\'s edge', () => {
  it.each([2, 3, 4])('moves it inward, its rider with it (to %i squares a side)', (side) => {
    const open = [[], [line(19, 'wall')], [line(19, 'door-closed')], [line(19, 'door-locked', { secret: true })], [line(10, 'door-locked')]];
    for (const walls of open) expect(grown(walls, side)).toEqual([20 - side, 20 - side]);
  });

  it.each([2, 3, 4])('leaves it on its corner where a locked door would be under it or before it (to %i squares a side)', (side) => {
    expect(grown([line(19, 'door-locked')], side)).toEqual([19, 19]);
  });
});
