// Added for Mistwarden on 2027-01-01.
// ============================================
// The DM's route on a travel map (TravelCard.tsx): one stroke from the party's token along the road draws it and opens the
// card, a tap further on adds a straight stretch, going back over the line takes it back. Only the way is kept here: how far
// a day goes, what it costs and what happens on it is the travel day's (TravelDay.tsx), which the route hands its hours to.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '@/services/api';
import type { CampaignMap, Token } from '@/types';
import type { MapTravelRequest, TravelPreview } from '@/types/travel';
import { newTravelDay, type TravelDayState } from '@/components/campaign/TravelDay';
import { addToRoute, FEET_PER_MILE, isTravelMap, MILES_PER_HOUR, planRoute, routeCells, type RoutePoint } from '@/utils/travelRoute';
import { apiErrorMessage } from '@/utils/errors';
import { gridFrame } from './layers/types';
import type { MapTool, PointerAt } from './tools/types';

/** Past these a day is a forced march (SRD): the day window can go further. */
const HOURS_A_DAY = 8;

export function useTravelRoute({ campaignId, map, tokens, isGM }: { campaignId: string | undefined; map: CampaignMap | null; tokens: readonly Token[]; isGM: boolean }) {
  const party = isGM && isTravelMap(map) ? tokens.find((t) => t.party) ?? null : null;
  const mapId = map?.id;
  const journey = map?.travel;
  const [open, setOpen] = useState(false);
  /** The points as drawn; null follows the map's own route. */
  const [drawn, setDrawn] = useState<RoutePoint[] | null>(null);
  const before = useRef<Array<RoutePoint[] | null>>([]);
  const [hard, setHard] = useState(false);
  const [day, setDay] = useState<TravelDayState>(() => newTravelDay());
  const [dayOpen, setDayOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stroke = useRef<{ line: RoutePoint[]; moved: boolean } | null>(null);
  /** A line is being drawn: the card stands aside, so the whole map is free, and the miles run along at the line's end. */
  const [drawing, setDrawing] = useState(false);

  // Another map, or the party has moved on: what was drawn was for where it stood.
  useEffect(() => { setDrawn(null); before.current = []; setHard(false); setProblem(null); }, [mapId, journey]);
  useEffect(() => { setOpen(false); }, [mapId]);
  const close = useCallback(() => setOpen(false), []);

  const frame = useMemo(() => (map ? gridFrame(map) : null), [map]);
  const points = useMemo<RoutePoint[]>(() => drawn ?? journey?.route ?? (party ? [{ x: party.position.x, y: party.position.y }] : []), [drawn, journey, party]);
  const cells = useMemo(() => (frame ? routeCells(points, frame) : []), [points, frame]);
  const { draft } = day;
  const plan = useMemo(() => planRoute(cells, {
    milesPerCell: (map?.feetPerSquare ?? 0) / FEET_PER_MILE,
    milesPerHour: MILES_PER_HOUR[draft.pace],
    hoursToday: Math.max(0, (draft.hours || HOURS_A_DAY) - (journey?.today?.hours ?? 0)),
    hoursADay: HOURS_A_DAY,
  }), [cells, map?.feetPerSquare, draft.pace, draft.hours, journey?.today?.hours]);

  const change = (next: RoutePoint[] | null) => { before.current.push(drawn); setDrawn(next); setProblem(null); };
  const undo = () => { if (before.current.length > 0) setDrawn(before.current.pop() ?? null); };
  const clear = () => { if (party) change([{ x: party.position.x, y: party.position.y }]); };

  /** The day as the travel window or the card's button sends it, along the route drawn. */
  const send = (request: Omit<MapTravelRequest, 'route'>) => api.travelOnMap(campaignId!, mapId!, { ...request, route: cells });

  /** How far along the route a day of `hours` goes, at the speed the server counted it with. */
  const miles = (preview: TravelPreview, hours: number) => {
    const milesPerCell = (map?.feetPerSquare ?? 0) / FEET_PER_MILE;
    const [end = 0] = planRoute(cells, { milesPerCell, milesPerHour: preview.miles / hours, hoursToday: hours, hoursADay: HOURS_A_DAY }).days;
    return end * milesPerCell;
  };

  /** Walks it; `everyone` travels unless the day names who does. */
  const go = async (everyone: string[]) => {
    if (!campaignId || !mapId || plan.hours === 0 || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await send({
        characterIds: draft.going ?? everyone, pace: draft.pace, hours: draft.hours, perCharacter: draft.each,
        passTime: draft.passTime, announce: draft.announce, dayId: day.id,
      });
      setDay((was) => newTravelDay(was.draft));
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? 'No answer from the server. Press Travel again, the day counts once.');
    } finally {
      setBusy(false);
    }
  };

  /** Within a fingertip of a cell: where a stroke may begin; anywhere else a finger pans the map. */
  const near = (at: PointerAt, cell: RoutePoint | undefined) => !!cell && !!frame && routeCells([cell, at.gridCoords], frame).length <= 3;
  const tool: MapTool = {
    down(at) {
      if (!party || !frame) return false;
      const onParty = near(at, party.position);
      if (onParty || (open && near(at, points[points.length - 1]))) {
        // From the party the way begins anew, from its end it goes on.
        stroke.current = { line: onParty ? [{ x: party.position.x, y: party.position.y }] : points, moved: false };
        return true;
      }
      if (!open || at.via === 'drag') return false;
      const line = addToRoute(points, { ...at.gridCoords, ...(hard && { hard }) }, frame);
      change(line);
      stroke.current = at.via === 'mouse' ? { line, moved: true } : null;
      return true;
    },
    move(at) {
      const own = stroke.current;
      if (!own || !frame) return false;
      const last = own.line[own.line.length - 1]!;
      if (last.x === at.gridCoords.x && last.y === at.gridCoords.y) return true;
      const line = addToRoute(own.line, { ...at.gridCoords, ...(hard && { hard }) }, frame);
      if (own.moved) setDrawn(line); else change(line);
      stroke.current = { line, moved: true };
      setDrawing(true);
      return true;
    },
    up() {
      if (stroke.current) setOpen(true);
      stroke.current = null;
      setDrawing(false);
    },
    cancel() {
      if (stroke.current?.moved) undo();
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
    cells, plan, hard, setHard, changed: drawn !== null, undo, clear,
    day, setDay, dayOpen, setDayOpen, busy, problem, go, send, miles, journey,
  };
}

export type TravelRoute = ReturnType<typeof useTravelRoute>;
