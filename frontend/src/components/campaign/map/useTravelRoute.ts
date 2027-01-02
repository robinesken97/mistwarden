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
import type { MapTravel, MapTravelRequest, TravelPreview, TravelSceneRequest } from '@/types/travel';
import { newTravelDay, type TravelDayState } from '@/components/campaign/TravelDay';
import { addToRoute, cutLastStretch, FEET_PER_MILE, hiddenOnWay, hoursOpen, isTravelMap, MARCH_HOURS, MILES_PER_HOUR, partyAside, planRoute, routeCells, routeSteps, type RoutePoint } from '@/utils/travelRoute';
import type { GameDate } from '@/utils/calendar';
import { cellAt as cellUnder, isHexGrid, nearestHexOnMap } from '@/utils/tokenCentre';
import { apiErrorMessage } from '@/utils/errors';
import { gridFrame } from './layers/types';
import type { MapTool, PointerAt } from './tools/types';

export function useTravelRoute({ campaignId, map, tokens, isGM, now = null, opensAlone = false, zoom = () => 1, reread }: {
  campaignId: string | undefined; map: CampaignMap | null; tokens: readonly Token[]; isGM: boolean;
  /** The campaign's calendar, where one is kept: a new day on it has walked nothing yet. */
  now?: GameDate | null;
  /** The card is there as the map opens, where it leaves room for the map. */
  opensAlone?: boolean;
  /** The view's zoom at the moment of a press. */
  zoom?: () => number;
  /** Reads the map again after a walk, where the server sends the page nothing by itself: on a map the DM only prepares. */
  reread?: () => Promise<void>;
}) {
  const party = isGM && isTravelMap(map) ? tokens.find((t) => t.party) ?? null : null;
  const mapId = map?.id;
  // By what it says: the map is sent again for every token that changes, and the journey in it is then another object.
  const words = useMemo(() => JSON.stringify(map?.travel ?? null), [map?.travel]);
  const sent = useMemo(() => JSON.parse(words) as MapTravel | null, [words]);
  /** What makes it another journey: not whether the last walk can be taken back, nor the last fight's scene. */
  const journeyKey = useMemo(() => JSON.stringify([sent?.trail, sent?.route, sent?.stop, sent?.today]), [sent]);
  const [x, y] = [party?.position.x, party?.position.y];
  /** A party the DM has dragged somewhere else has left its route and its stop behind, as the server says from then on (travelSentTo). */
  const newDay = !!now && !!sent?.today?.began && sent.today.began.day !== now.day;
  const journey = useMemo(() => {
    const on = sent && newDay ? { ...sent, today: undefined } : sent;
    const end = sent?.trail[sent.trail.length - 1];
    return !on || !end || x === undefined || (end.x === x && end.y === y) ? on : { ...on, route: undefined, stop: null, canTakeBack: false };
  }, [sent, newDay, x, y]);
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
  useEffect(() => { setDrawn(null); setBefore([]); setGround(null); setProblem(null); }, [mapId, journeyKey, x, y]);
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

  const mapTokens = party && map?.fogEnabled ? tokens : null;
  /** What they pass that the players do not know of: said before they set out. */
  const passes = useMemo(() => (mapTokens && frame ? hiddenOnWay(cells, mapTokens, map?.feetPerSquare ?? 0, frame) : []), [cells, mapTokens, map?.feetPerSquare, frame]);

  /** Another cell would go past a day's march, at the speed they have walked today: from here on it is a forced one. */
  const walked = journey?.today;
  const marched = !!walked && walked.hours > 0 && planRoute(cells, {
    milesPerCell: (map?.feetPerSquare ?? 0) / FEET_PER_MILE, milesPerHour: walked.miles / walked.hours, hoursToday: MARCH_HOURS - walked.hours, hoursADay: MARCH_HOURS,
  }).days[0] === 0;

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
  const takeBack = () => ask(async () => {
    // Refused, the map on the page is as old: it is read again either way.
    try { await api.takeBackTravel(campaignId!, mapId!); } finally { await reread?.(); }
  }, 'No answer from the server. Try again.');

  /** Whether a press on this cell takes the party's marker, where it is drawn (beside a place it has reached): as wide as a fingertip (44 px), however small the map shows it. */
  const takesParty = (cell: { x: number; y: number }) => {
    if (!party || !frame || !map) return false;
    const beside = partyAside(tokens, journey?.trail ?? [], cells, frame);
    const marker = beside ? cellUnder(beside.at, frame) : party.position;
    return routeSteps(marker, cell, frame) <= Math.floor(0.5 + 22 / (map.gridSize * zoom()));
  };

  /** Within a fingertip of a cell: where a stroke may begin; anywhere else a finger pans the map. */
  const near = (at: PointerAt, cell: RoutePoint | undefined, within = 2) => !!cell && !!frame && routeCells([cell, at.gridCoords], frame).length <= within + 1;
  /** The cell under the pointer, and past the picture's edge the last one on it, where a road that runs off the map ends. */
  const cellAt = ({ gridCoords: { x, y } }: PointerAt) => (frame && isHexGrid(frame) ? nearestHexOnMap({ x, y }, frame)
    : { x: Math.min(Math.max(x, 0), map!.width - 1), y: Math.min(Math.max(y, 0), map!.height - 1) });
  const tool: MapTool = {
    down(at) {
      // With the card closed the party is a token like any other, dragged to where it stands.
      if (!open || !party || !frame) return false;
      const onParty = near(at, party.position) || takesParty(at.gridCoords);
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
    cells, plan, passes, marched, newDay, hard: hardAfter(points), setHard: setGround, changed: drawn !== null, canUndo: before.length > 0 || cells.length > 1, undo, clear,
    day, setDay, dayOpen, setDayOpen, busy, problem, takesParty, go, enter, takeBack, send, miles, journey,
  };
}

export type TravelRoute = ReturnType<typeof useTravelRoute>;
