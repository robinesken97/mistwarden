/**
 * The difficult-terrain paint: quick strokes, each saved while the echo of
 * the one before is still on its way, end on the squares painted; the saves
 * go in order, and another page's list is still taken.
 */

import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import type { DifficultCellsUpdatedEvent, GridCell } from '@/types/movement';
import type { PointerAt } from '../tools/types';

const puts: Array<{ body: { difficultCells: GridCell[]; opId?: string }; done: () => void }> = [];
vi.mock('@/services/map.service', () => ({
  default: {
    updateMap: (_c: string, _m: string, body: { difficultCells: GridCell[]; opId?: string }) =>
      new Promise<void>((resolve) => { puts.push({ body, done: resolve }); }),
  },
}));

import { useDifficultTool } from '../tools/useDifficultTool';

const at = (x: number, y: number) => ({ gridCoords: { x: x + 0.5, y: y + 0.5 } }) as PointerAt;
const keys = (cells: GridCell[] | undefined) => (cells ?? []).map((c) => `${c.x},${c.y}`).sort();
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

function setup() {
  let heard: (e: DifficultCellsUpdatedEvent) => void = () => undefined;
  let map = { id: 'm1', width: 10, height: 10, gridType: 'square', difficultCells: [] } as unknown as CampaignMap;
  const socket = { onDifficultCellsUpdated: (cb: typeof heard) => { heard = cb; }, off: () => undefined };
  const view = renderHook(({ m }) => useDifficultTool({
    isGM: true, shown: true, campaignId: 'c1', map: m,
    updateMap: (_id, change) => { map = change(map); view.rerender({ m: map }); },
    onRefused: () => undefined, socket,
  }), { initialProps: { m: map } });
  act(() => view.result.current.setPainting(true));
  const stroke = (x: number, y: number) => act(() => { view.result.current.tool.down?.(at(x, y)); view.result.current.tool.up?.(at(x, y)); });
  const echo = (cells: GridCell[], opId?: string) => act(() => heard({ mapId: 'm1', difficultCells: cells, ...(opId && { opId }) }));
  return { stroke, echo, cells: () => keys(map.difficultCells) };
}

describe('painting difficult terrain quickly', () => {
  it('ends on every square painted although the echo of an earlier save arrives late', async () => {
    puts.length = 0;
    const { stroke, echo, cells } = setup();
    stroke(1, 1);
    stroke(2, 1);
    stroke(3, 1);
    expect(cells()).toEqual(['1,1', '2,1', '3,1']);
    await settle();
    // Saves go one at a time: the second starts when the first is answered.
    expect(puts).toHaveLength(1);
    puts[0].done();
    echo(puts[0].body.difficultCells, puts[0].body.opId); // the late echo of the first save
    await settle();
    expect(cells()).toEqual(['1,1', '2,1', '3,1']);
    puts[1].done();
    await settle();
    puts[2].done();
    echo(puts[1].body.difficultCells, puts[1].body.opId);
    echo(puts[2].body.difficultCells, puts[2].body.opId);
    await settle();
    expect(keys(puts[2].body.difficultCells)).toEqual(['1,1', '2,1', '3,1']);
    expect(cells()).toEqual(['1,1', '2,1', '3,1']);
  });

  it('still takes a list another page sent', () => {
    const { echo, cells } = setup();
    echo([{ x: 5, y: 5 }]);
    expect(cells()).toEqual(['5,5']);
  });
});
