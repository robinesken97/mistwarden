// Added for Mistwarden on 2027-01-01.
// ============================================
// The DM's route on a travel map (TravelCard.tsx): with its card open one stroke from the party's token along the road
// draws it, a tap further on adds a straight stretch, going back over the line takes it back, and a stroke from any point of it
// draws it anew from there. Only the way is kept here: how far
// a day goes, what it costs and what happens on it is the travel day's (TravelDay.tsx), which the route hands its hours to.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '@/services/api';
import type { CampaignMap, Token } from '@/types';
import type { MapTravelRequest, TravelPreview, TravelSceneRequest } from '@/types/travel';
import { newTravelDay, type TravelDayState } from '@/components/campaign/TravelDay';
import { addToRoute, cutLastStretch, FEET_PER_MILE, hoursOpen, isTravelMap, MARCH_HOURS, MILES_PER_HOUR, planRoute, routeCells, type RoutePoint } from '@/utils/travelRoute';
import { isHexGrid, nearestHexOnMap } from '@/utils/tokenCentre';
import { apiErrorMessage } from '@/utils/errors';
import { gridFrame } from './layers/types';
import type { MapTool, PointerAt } from './tools/types';

export function useTravelRoute({ campaignId, map, tokens, isGM, opensAlone = false, reread }: {
  campaignId: string | undefined; map: CampaignMap | null; tokens: readonly Token[]; isGM: boolean;
  /** The card is there as the map opens, where it leaves room for the map. */
  opensAlone?: boolean;
  /** Reads the map again after a walk, where the server sends the page nothing by itself: on a map the DM only prepares. */
  reread?: () => Promise<void>;
}) {
  const party = isGM && isTravelMap(map) ? tokens.find((t) => t.party) ?? null : null;
  const mapId = map?.id;
  const sent = map?.travel;
  const [x, y] = [party?.position.x, party?.position.y];
  /** A party the DM has dragged somewhere else has left its route and its stop behind, as the server says from then on (travelSentTo). */
  const journey = useMemo(() => {
    const end = sent?.trail[sent.trail.length - 1];
    return !sent || !end || x === undefined || (end.x === x && end.y === y) ? sent : { ...sent, route: undefined, stop: null, canTakeBack: false };
  }, [sent, x, y]);
  const startsOpen = opensAlone && isTravelMap(map);
  const [open, setOpen] = useState(startsOpen);
  /** The points as drawn; null follows the map's own route. */
  const [drawn, setDrawn] = useState<RoutePoint[] | null>(null);
  const [before, setBefore] = useState<Array<RoutePoint[] | null>>([]);
  /** The ground the DM chose for the next stroke; null goes on as the line ends. */
  const [ground, setGround] = useState<boolean | null>(null);
  const [day, setDay] = useState<TravelDayState>(() => newTravelDay());
  const [dayOpen, setDayOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stroke = useRef<{ line: RoutePoint[]; moved: boolean; was: RoutePoint[] | null } | null>(null);
  /** A line is being drawn: the card stands aside, so the whole map is free, and the miles run along at the line's end. */
  const [drawing, setDrawing] = useState(false);

  // Another map, or the party has moved on: what was drawn was for where it stood.
  useEffect(() => { setDrawn(null); setBefore([]); setGround(null); setProblem(null); }, [mapId, journey, x, y]);
  useEffect(() => { setOpen(startsOpen); }, [mapId, startsOpen]);
  const close = useCallback(() => setOpen(false), []);

  const frame = useMemo(() => (map ? gridFrame(map) : null), [map]);
  const points = useMemo<RoutePoint[]>(() => drawn ?? journey?.route ?? (party ? [{ x: party.position.x, y: party.position.y }] : []), [drawn, journey, party]);
  const cells = useMemo(() => (frame ? routeCells(points, frame) : []), [points, frame]);
  const { draft } = day;
  // A march that has ended for the day goes on with a new one.
  const hoursToday = hoursOpen(draft.hours || MARCH_HOURS, journey?.today?.hours ?? 0, !!journey?.stop?.night);
  const plan = useMemo(() => planRoute(cells, {
    milesPerCell: (map?.feetPerSquare ?? 0) / FEET_PER_MILE,
    milesPerHour: MILES_PER_HOUR[draft.pace],
    hoursToday,
    hoursADay: MARCH_HOURS,
  }), [cells, map?.feetPerSquare, draft.pace, hoursToday]);

  const hardAfter = (line: readonly RoutePoint[]) => ground ?? !!line[line.length - 1]?.hard;
  const change = (next: RoutePoint[] | null) => { setBefore((was) => [...was, drawn]); setDrawn(next); setProblem(null); };
  /** The last stroke; past those drawn here, the last stretch of the way the map already held. */
  const undo = () => {
    if (before.length === 0) { setDrawn(cutLastStretch(cells)); return; }
    setDrawn(before[before.length - 1]!);
    setBefore(before.slice(0, -1));
  };
  const clear = () => { if (party) change([{ x: party.position.x, y: party.position.y }]); };

  /** The day as the travel window or the card's button sends it, along the route drawn. */
  const send = async (request: Omit<MapTravelRequest, 'route'>) => {
    const applied = await api.travelOnMap(campaignId!, mapId!, { ...request, route: cells });
    await reread?.();
    return applied;
  };

  /** How far along the route a day of `hours` goes, at the speed the server counted it with. */
  const miles = (preview: TravelPreview, hours: number) => {
    const milesPerCell = (map?.feetPerSquare ?? 0) / FEET_PER_MILE;
    const [end = 0] = planRoute(cells, { milesPerCell, milesPerHour: preview.miles / hours, hoursToday: hours, hoursADay: MARCH_HOURS }).days;
    return end * milesPerCell;
  };

  /** One request at a time; what it failed with stands in the card. */
  const ask = async (request: () => Promise<void>, unanswered: string) => {
    if (!campaignId || !mapId || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await request();
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? unanswered);
    } finally {
      setBusy(false);
    }
  };

  /** Walks it; `everyone` travels unless the day names who does. With `rest` they sleep first. */
  const go = async (everyone: string[], rest?: 'long') => {
    if (plan.hours === 0) return;
    await ask(async () => {
      await send({
        characterIds: draft.going ?? everyone, pace: draft.pace, hours: draft.hours, perCharacter: draft.each,
        passTime: draft.passTime, announce: draft.announce, dayId: day.id, ...(rest && { rest }),
      });
      setDay((was) => newTravelDay(was.draft));
    }, 'No answer from the server. Press Travel again, the day counts once.');
  };

  /** Puts the party, and what has come to it, into a scene and opens that for the DM alone. */
  const enter = (request: TravelSceneRequest, then: (map: CampaignMap) => void) =>
    ask(async () => then((await api.openTravelScene(campaignId!, mapId!, request)).map), 'No answer from the server. Try again.');
  const takeBack = () => ask(async () => { await api.takeBackTravel(campaignId!, mapId!); await reread?.(); }, 'No answer from the server. Try again.');

  /** Within a fingertip of a cell: where a stroke may begin; anywhere else a finger pans the map. */
  const near = (at: PointerAt, cell: RoutePoint | undefined, within = 2) => !!cell && !!frame && routeCells([cell, at.gridCoords], frame).length <= within + 1;
  /** The cell under the pointer, and past the picture's edge the last one on it, where a road that runs off the map ends. */
  const cellAt = ({ gridCoords: { x, y } }: PointerAt) => (frame && isHexGrid(frame) ? nearestHexOnMap({ x, y }, frame)
    : { x: Math.min(Math.max(x, 0), map!.width - 1), y: Math.min(Math.max(y, 0), map!.height - 1) });
  const tool: MapTool = {
    down(at) {
      // With the card closed the party is a token like any other, dragged to where it stands.
      if (!open || !party || !frame) return false;
      const onParty = near(at, party.position);
      const from = onParty ? 0 : near(at, cells[cells.length - 1]) ? cells.length - 1
        : [0, 1].reduce((found, within) => (found >= 0 ? found : cells.findIndex((c) => near(at, c, within))), -1);
      if (from >= 0) {
        // From the party the way begins anew, from its end it goes on, from any point between it is drawn anew from there.
        stroke.current = { line: from === 0 ? [{ x: party.position.x, y: party.position.y }] : from === cells.length - 1 ? points : cells.slice(0, from + 1), moved: false, was: drawn };
        return true;
      }
      if (at.via === 'drag') return false;
      const line = addToRoute(points, { ...cellAt(at), ...(hardAfter(points) && { hard: true }) }, frame);
      change(line);
      stroke.current = at.via === 'mouse' ? { line, moved: true, was: drawn } : null;
      return true;
    },
    move(at) {
      const own = stroke.current;
      if (!own || !frame) return false;
      const last = own.line[own.line.length - 1]!;
      const cell = cellAt(at);
      if (last.x === cell.x && last.y === cell.y) return true;
      const line = addToRoute(own.line, { ...cell, ...(hardAfter(own.line) && { hard: true }) }, frame);
      if (own.moved) setDrawn(line); else change(line);
      stroke.current = { ...own, line, moved: true };
      setDrawing(true);
      return true;
    },
    up() {
      stroke.current = null;
      setDrawing(false);
    },
    cancel() {
      if (stroke.current?.moved) { setDrawn(stroke.current.was); setBefore((was) => was.slice(0, -1)); }
      stroke.current = null;
      setDrawing(false);
    },
    escape() {
      if (!open) return false;
      close();
      return true;
    },
  };

  return {
    party, open: open && party !== null && !drawing, drawing, show: () => setOpen(true), close, tool,
    cells, plan, hard: hardAfter(points), setHard: setGround, changed: drawn !== null, canUndo: before.length > 0 || cells.length > 1, undo, clear,
    day, setDay, dayOpen, setDayOpen, busy, problem, go, enter, takeBack, send, miles, journey,
  };
}

export type TravelRoute = ReturnType<typeof useTravelRoute>;
