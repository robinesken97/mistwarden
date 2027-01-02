// Added for Mistwarden on 2027-01-01.
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import api from '@/services/api';
import type { CampaignMap, Token } from '@/types';
import type { TravelApplied, TravelPreview } from '@/types/travel';
import type { GameDate } from '@/utils/calendar';
import { cellOnMap } from '@/utils/tokenCentre';
import { gridFrame } from '../layers/types';
import { useTravelRoute } from '../useTravelRoute';
import type { PointerAt } from '../tools/types';

const MAP = { id: 'm1', width: 40, height: 30, gridSize: 70, gridType: 'square', feetPerSquare: 5280, travel: { trail: [] } } as unknown as CampaignMap;
const PARTY = { id: 'p', mapId: 'm1', party: true, position: { x: 2, y: 2 } } as unknown as Token;
const at = (x: number, y: number, via = 'mouse') => ({ via, gridCoords: { x, y } }) as unknown as PointerAt;

const start = (isGM = true, map = MAP, party = PARTY, reread?: () => Promise<void>, now?: GameDate, zoom?: () => number) => renderHook(({ party }) => useTravelRoute({ campaignId: 'c1', map, tokens: [party], isGM, reread, now, zoom }), { initialProps: { party } });
type Hook = ReturnType<typeof start>['result'];
/** One stroke from the party, `miles` squares to the east. */
const stroke = (hook: Hook, miles: number) => {
  act(() => hook.current.show());
  act(() => { hook.current.tool.down!(at(2, 2)); });
  for (let i = 1; i <= miles; i++) act(() => { hook.current.tool.move!(at(2 + i, 2)); });
};

afterEach(() => vi.restoreAllMocks());

describe('useTravelRoute', () => {
  it('draws from the party in one stroke, the card aside until it ends', () => {
    const { result } = start();
    stroke(result, 9);
    expect(result.current).toMatchObject({ open: false, drawing: true });
    expect(result.current.plan).toMatchObject({ miles: 9, hours: 3 });
    act(() => result.current.tool.up!(at(11, 2)));
    expect(result.current).toMatchObject({ open: true, drawing: false });
    act(() => result.current.undo());
    expect(result.current.plan.miles).toBe(0);
  });

  it('has a whole day before it on a new calendar day, as the server counts', () => {
    const map = { ...MAP, travel: { trail: [], today: { hours: 6, miles: 18, began: { day: 3, minute: 480 } } } } as unknown as CampaignMap;
    const sameDay = start(true, map, PARTY, undefined, { day: 3, minute: 900 }).result;
    stroke(sameDay, 9);
    expect([sameDay.current.journey?.today?.hours, sameDay.current.plan.days.length]).toEqual([6, 2]);
    const next = start(true, map, PARTY, undefined, { day: 4, minute: 480 }).result;
    stroke(next, 9);
    expect([next.current.journey?.today, next.current.plan.days.length]).toEqual([undefined, 1]);
  });

  it('calls the day\'s march done where another cell would go past eight hours, at the speed they walked', () => {
    const after = (hours: number, miles: number) => {
      const { result } = start(true, { ...MAP, travel: { trail: [], today: { hours, miles } } } as unknown as CampaignMap);
      stroke(result, 2);
      return result.current.marched;
    };
    // A mile to the cell: twenty minutes, or an hour in a storm.
    expect([after(4, 12), after(7.5, 22.5), after(7.8, 23.4), after(7.5, 7.5)]).toEqual([false, false, true, true]);
  });

  it('reads the map again where taking back was refused', async () => {
    vi.spyOn(api, 'takeBackTravel').mockRejectedValue(new Error('no'));
    const reread = vi.fn(async () => {});
    const { result } = start(true, MAP, PARTY, reread);
    await act(() => result.current.takeBack());
    expect(reread).toHaveBeenCalledTimes(1);
    expect(result.current.problem).toBeTruthy();
  });

  it('leaves a press elsewhere to the map until the card is open, then takes it as a bend', () => {
    const { result } = start();
    expect(result.current.tool.down!(at(20, 2))).toBe(false);
    // Nor is the party drawn from: it is dragged to where it stands, as any token.
    expect(result.current.tool.down!(at(2, 2))).toBe(false);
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

  it('takes back a way the map already held, stretch by stretch, at a stop too', () => {
    const held = { ...MAP, travel: { trail: [], route: [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 8, y: 2, hard: true }], stop: {} } } as unknown as CampaignMap;
    const { result } = start(true, held);
    expect(result.current).toMatchObject({ canUndo: true, changed: false, hard: true });
    act(() => result.current.undo());
    expect(result.current.plan).toMatchObject({ miles: 4, hardMiles: 0 });
    expect(result.current).toMatchObject({ changed: true, hard: false });
    act(() => result.current.undo());
    expect(result.current).toMatchObject({ canUndo: false, plan: { miles: 0 } });
  });

  it('leaves the route and the stop behind where the DM drags the party off its trail', () => {
    const held = { ...MAP, travel: { trail: [{ x: 1, y: 2 }, { x: 2, y: 2 }], route: [{ x: 2, y: 2 }, { x: 6, y: 2 }], stop: { night: true }, canTakeBack: true } } as unknown as CampaignMap;
    const { result, rerender } = start(true, held);
    expect(result.current).toMatchObject({ plan: { miles: 4 }, journey: { stop: { night: true } } });
    rerender({ party: { ...PARTY, position: { x: 9, y: 9 } } });
    expect(result.current).toMatchObject({ plan: { miles: 0 }, journey: { stop: null, canTakeBack: false }, cells: [{ x: 9, y: 9 }] });
  });

  it('keeps what is drawn, and its undo, where the same journey is sent again or the date moves on, and drops it for a new one', () => {
    const travel = { trail: [{ x: 1, y: 2 }, { x: 2, y: 2 }], stop: null, today: { hours: 1, miles: 3, began: { day: 3, minute: 480 } } };
    const { result, rerender } = renderHook(({ travel, day }) => useTravelRoute({ campaignId: 'c1', map: { ...MAP, travel } as unknown as CampaignMap, tokens: [PARTY], isGM: true, now: { day, minute: 600 } }), { initialProps: { travel, day: 3 } });
    stroke(result, 5);
    act(() => result.current.tool.up!(at(7, 2)));
    // A place is shown, or another DM moves a token: the map comes again, the journey in it the same.
    rerender({ travel: structuredClone(travel), day: 3 });
    expect([result.current.plan.miles, result.current.changed]).toEqual([5, true]);
    // Nor by what is no part of the journey: a day written down takes the undo of the last walk away.
    rerender({ travel: { ...travel, canTakeBack: false, lastSceneId: 's9' } as typeof travel, day: 3 });
    expect([result.current.plan.miles, result.current.changed]).toEqual([5, true]);
    rerender({ travel, day: 4 });
    expect(result.current.plan.miles).toBe(5);
    act(() => result.current.undo());
    expect([result.current.plan.miles, result.current.changed]).toEqual([0, false]);
    stroke(result, 5);
    rerender({ travel: { ...travel, today: { ...travel.today, miles: 6 } }, day: 4 });
    expect([result.current.plan.miles, result.current.changed]).toEqual([0, false]);
  });

  it('ends a stroke along a road that leaves the map at its last square', () => {
    const { result } = start();
    stroke(result, 45);
    expect(result.current.cells.slice(-1)[0]).toMatchObject({ x: 39, y: 2 });
    expect(result.current.plan.miles).toBe(37);
    const hexes = { ...MAP, gridType: 'hexPointy' } as CampaignMap;
    const hex = start(true, hexes).result;
    act(() => hex.current.show());
    act(() => { hex.current.tool.down!(at(2, 2)); });
    for (let y = 2; y < 9; y++) act(() => { hex.current.tool.move!(at(60, y)); });
    expect(hex.current.cells.filter((cell) => !cellOnMap(cell, gridFrame(hexes)))).toEqual([]);
  });

  it('counts the hours the window names for the way ahead as the server does, after a morning walked', () => {
    const { result } = start(true, { ...MAP, travel: { trail: [], route: [{ x: 2, y: 2 }, { x: 11, y: 2 }], stop: null, today: { miles: 12, hours: 4 } } } as unknown as CampaignMap);
    act(() => result.current.setDay((was) => ({ ...was, draft: { ...was.draft, hours: 3 } })));
    expect(result.current.plan.days).toEqual([9]);
  });

  it('takes the marker with a fingertip however small the map shows it', () => {
    const takes = (zoom: number) => [2, 3, 5, 6].map((x) => start(true, MAP, PARTY, undefined, undefined, () => zoom).result.current.takesParty({ x, y: 2 }));
    expect(takes(1)).toEqual([true, false, false, false]);
    expect(takes(0.1)).toEqual([true, true, true, false]);
  });

  it('draws the way anew from a point in its middle', () => {
    const { result } = start();
    stroke(result, 9);
    act(() => result.current.tool.up!(at(11, 2)));
    act(() => { result.current.tool.down!(at(6, 2)); });
    for (let y = 3; y <= 5; y++) act(() => { result.current.tool.move!(at(6, y)); });
    act(() => result.current.tool.up!(at(6, 5)));
    expect(result.current.cells.slice(-1)[0]).toMatchObject({ x: 6, y: 5 });
    // The square it turned off in was only brushed: 3 on, then 3 up, the first of them slanting.
    expect(result.current.plan.miles).toBe(6);
    act(() => result.current.undo());
    expect(result.current.plan.miles).toBe(9);
  });

  it('rests only where the day has ended, and begins the next one with its full hours', async () => {
    const sent = vi.spyOn(api, 'travelOnMap').mockResolvedValue({} as TravelApplied);
    const night = { ...MAP, travel: { trail: [], route: [{ x: 2, y: 2 }, { x: 14, y: 2 }], stop: { night: true }, today: { miles: 24, hours: 8 } } } as unknown as CampaignMap;
    const { result } = start(true, night);
    expect(result.current.plan.days).toEqual([12]);
    await act(() => result.current.go(['a'], 'long'));
    expect(sent.mock.calls[0]![2].rest).toBe('long');
  });

  it('reads a map that is only prepared again after a walk and after taking it back', async () => {
    vi.spyOn(api, 'travelOnMap').mockResolvedValue({} as TravelApplied);
    vi.spyOn(api, 'takeBackTravel').mockResolvedValue(undefined as never);
    const reread = vi.fn().mockResolvedValue(undefined);
    const { result } = start(true, MAP, PARTY, reread);
    stroke(result, 3);
    await act(() => result.current.go(['a']));
    expect(reread).toHaveBeenCalledTimes(1);
    await act(() => result.current.takeBack());
    expect(reread).toHaveBeenCalledTimes(2);
  });

  it('opens the scene the party was put into, and says so where that failed', async () => {
    const scene = { id: 'pond' } as CampaignMap;
    const asked = vi.spyOn(api, 'openTravelScene').mockResolvedValueOnce({ map: scene }).mockRejectedValueOnce(new Error('offline'));
    const { result } = start();
    const opened = vi.fn();
    const request = { sceneId: 'pond', characterIds: ['a'], creatures: [] };
    await act(() => result.current.enter(request, opened));
    expect(asked).toHaveBeenCalledWith('c1', 'm1', request);
    await act(() => result.current.enter(request, opened));
    expect(opened.mock.calls).toEqual([[scene]]);
    expect(result.current.problem).toContain('Try again');
  });

  it('gives a player no route to draw', () => {
    const { result } = start(false);
    expect(result.current.tool.down!(at(2, 2))).toBe(false);
  });
});
