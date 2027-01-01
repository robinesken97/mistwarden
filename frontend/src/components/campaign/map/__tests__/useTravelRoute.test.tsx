// Added for Mistwarden on 2027-01-01.
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import api from '@/services/api';
import type { CampaignMap, Token } from '@/types';
import type { TravelApplied, TravelPreview } from '@/types/travel';
import { useTravelRoute } from '../useTravelRoute';
import type { PointerAt } from '../tools/types';

const MAP = { id: 'm1', width: 40, height: 30, gridSize: 70, gridType: 'square', feetPerSquare: 5280, travel: { trail: [] } } as unknown as CampaignMap;
const PARTY = { id: 'p', mapId: 'm1', party: true, position: { x: 2, y: 2 } } as unknown as Token;
const at = (x: number, y: number, via = 'mouse') => ({ via, gridCoords: { x, y } }) as unknown as PointerAt;

const start = (isGM = true) => renderHook(() => useTravelRoute({ campaignId: 'c1', map: MAP, tokens: [PARTY], isGM }));
type Hook = ReturnType<typeof start>['result'];
/** One stroke from the party, `miles` squares to the east. */
const stroke = (hook: Hook, miles: number) => {
  act(() => { hook.current.tool.down!(at(2, 2)); });
  for (let i = 1; i <= miles; i++) act(() => { hook.current.tool.move!(at(2 + i, 2)); });
};

afterEach(() => vi.restoreAllMocks());

describe('useTravelRoute', () => {
  it('draws from the party in one stroke, the card closed until it ends', () => {
    const { result } = start();
    stroke(result, 9);
    expect(result.current).toMatchObject({ open: false, drawing: true });
    expect(result.current.plan).toMatchObject({ miles: 9, hours: 3 });
    act(() => result.current.tool.up!(at(11, 2)));
    expect(result.current).toMatchObject({ open: true, drawing: false });
    act(() => result.current.undo());
    expect(result.current.plan.miles).toBe(0);
  });

  it('leaves a press elsewhere to the map until the card is open, then takes it as a bend', () => {
    const { result } = start();
    expect(result.current.tool.down!(at(20, 2))).toBe(false);
    act(() => result.current.show());
    act(() => { result.current.tool.down!(at(20, 2)); });
    act(() => result.current.tool.up!(at(20, 2)));
    expect(result.current.plan.miles).toBe(18);
  });

  it('counts a stretch drawn as difficult twice', () => {
    const { result } = start();
    act(() => result.current.setHard(true));
    stroke(result, 3);
    expect(result.current.plan).toMatchObject({ miles: 3, hardMiles: 3, hours: 2 });
  });

  it('says how far a day goes, never past the way\'s end', () => {
    const { result } = start();
    stroke(result, 11);
    expect(result.current.miles({ miles: 24 } as TravelPreview, 8)).toBe(11);
    expect(result.current.miles({ miles: 6 } as TravelPreview, 2)).toBe(6);
  });

  it('sends the route once per press, and the next day under an id of its own', async () => {
    const sent = vi.spyOn(api, 'travelOnMap').mockResolvedValue({} as TravelApplied);
    const { result } = start();
    stroke(result, 3);
    act(() => result.current.tool.up!(at(5, 2)));
    await act(() => result.current.go(['a']));
    await act(() => result.current.go(['a']));
    const [first, second] = sent.mock.calls.map((call) => call[2]);
    expect(first).toMatchObject({ characterIds: ['a'], route: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }] });
    expect(second!.dayId).not.toBe(first!.dayId);
  });

  it('keeps the id where no answer came, so the day counts once', async () => {
    const sent = vi.spyOn(api, 'travelOnMap').mockRejectedValue(new Error('offline'));
    const { result } = start();
    stroke(result, 3);
    await act(() => result.current.go(['a']));
    await act(() => result.current.go(['a']));
    expect(result.current.problem).toContain('the day counts once');
    expect(sent.mock.calls[1]![2].dayId).toBe(sent.mock.calls[0]![2].dayId);
  });

  it('gives a player no route to draw', () => {
    const { result } = start(false);
    expect(result.current.tool.down!(at(2, 2))).toBe(false);
  });
});
