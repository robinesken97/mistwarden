// Added for Mistwarden on 2026-12-20.
/**
 * The drawing and the result agree: a creature is in an area exactly when one of the squares the map lights for it is one of its own
 * (geometry only: no caster, no excluded creature). The lit squares are `hitCells` by `areaCellSetting`, what counts is
 * `tokensInPlacedArea` (areaHitFor); the server holds the same file (keepInStep.test.ts), so this walk covers both.
 */
import { describe, it, expect } from 'vitest';
import {
  areaCellSetting, areaPath, hitCells, placedAreaPath, tokensInPlacedArea,
  type AreaFrame, type AreaHitSetting, type AreaSpec, type LineHitSetting, type Pt,
} from '../areaGeometry';
import { cellOnMap } from '../tokenCentre';

const N = 14;
const base: AreaFrame = { width: N, height: N, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };
type Spec = AreaSpec & { damageWhen?: string | null; followTokenId?: string | null; kind?: string };
const at = (over: Partial<Spec>): Spec => ({ shape: 'sphere', anchorX: 340, anchorY: 330, angle: 0, sizeFt: 20, widthFt: null, exact: true, ...over });

const scenes: Record<string, Spec> = {
  circle: at({}),
  line: at({ shape: 'line', angle: 0.21, sizeFt: 40, widthFt: 5 }),
  cone: at({ shape: 'cone', angle: 0.6, sizeFt: 30 }),
  square: at({ shape: 'cube', angle: 0.3, sizeFt: 15 }),
  aura: at({ followTokenId: 'caster', sizeFt: 10 }),
  'flaming sphere': at({ damageWhen: 'turnEnd', sizeFt: 5, anchorX: 370, anchorY: 310 }),
};

function agree(frame: AreaFrame, area: Spec, size: number) {
  const outline = placedAreaPath(area, frame).hit;
  const lit = new Set(hitCells(outline, frame, area.shape, areaCellSetting(area, frame)).map((c) => `${c.x},${c.y}`));
  const hex = frame.gridType !== 'square';
  const bad: string[] = [];
  for (let x = 0; x < N - size + 1; x++) {
    for (let y = 0; y < N - size + 1; y++) {
      // A hex the map does not hold is never lit (hitCells) and no creature stands there.
      if (hex && !cellOnMap({ x, y }, frame)) continue;
      const token = { position: { x, y }, size: { width: size, height: size } };
      const hit = tokensInPlacedArea([token], area, frame).length > 0;
      let any = false;
      for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) if (lit.has(`${x + i},${y + j}`)) any = true;
      if (hit !== any) bad.push(`${x},${y}${hex ? ' hex' : ''}: hit ${hit}, lit ${any}`);
    }
  }
  return bad;
}

describe('the lit squares are the squares that count', () => {
  const areaHits: Array<AreaHitSetting | undefined> = ['touch', 'centre', undefined];
  const lines: Array<LineHitSetting | undefined> = ['centre', 'third', 'quarter', 'touch', undefined];
  for (const [name, area] of Object.entries(scenes)) {
    for (const areaHit of areaHits) {
      for (const lineHit of lines) {
        for (const gridType of ['square', 'hexPointy', 'hexFlat']) {
          const hex = gridType !== 'square';
          // A hex map has no large footprint on one hex, and its Flaming Sphere keeps the square rule (turnEndStand).
          if (hex && name === 'flaming sphere') continue;
          // A large creature is read by its squares only where a square rule is in force. The campaign's `centre` and an aura keep the
          // centre of the whole footprint (areaHitFor, areaHit.test.ts): a 2 x 2 there is no set of lit squares, so only 1 x 1 is walked.
          const footprint = areaHit !== 'touch' || name === 'aura';
          for (const size of hex || footprint ? [1] : [1, 2]) {
            it(`${name}, areaHit ${areaHit}, line ${lineHit}, ${gridType}, ${size} x ${size}`, () => {
              const frame = { ...base, gridType, areaHit, lineHit };
              expect(agree(frame, area, size)).toEqual([]);
            });
          }
        }
      }
    }
  }

  it('is not vacuous: an area lights squares and a token inside is hit', () => {
    const frame = { ...base, areaHit: 'touch' as const };
    const area = scenes.circle;
    const cells: Pt[] = hitCells(areaPath(area, frame).outline, frame, area.shape, 'touch');
    expect(cells.length).toBeGreaterThan(20);
    expect(tokensInPlacedArea([{ position: cells[0], size: { width: 1, height: 1 } }], area, frame)).toHaveLength(1);
  });
});
