// Added for Mistwarden on 2026-12-19 (P8).
// ============================================
// Moving a placed area its caster moves (Flaming Sphere, Moonbeam: `area.move`,
// backend services/areaMove.ts) from the tapped area's card in MapCanvas.
//
// - The card asks the server once whether this member may move the area
//   (a preview to where it stands): Move shows only where it says yes, with
//   how far it reaches and what it costs.
// - Move arms the map: a press, or a drag, picks where it goes (map pixels);
//   each pick asks the server where it would stop, and the card says so.
// - Move again sends it; the server walks it, stops it at a wall, the map's
//   edge or (Flaming Sphere) a creature it rams, checks the caster's turn and
//   spends the bonus action (Moonbeam: the action). A refusal is shown on the
//   card. As teleport does (useTeleport.ts), the client keeps no spell table.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AreaMoveAck, AreaMoveRequest, AreaMoveResult, AreaReach } from '@/types/movement';
import type { MapTool } from './tools/types';

interface AreaMoveSocket {
  moveArea: (data: AreaMoveRequest) => Promise<AreaMoveAck>;
}

const STOPPED: Record<Exclude<AreaMoveResult['stoppedBy'], null | 'early'>, string> = {
  wall: 'a wall', edge: 'the edge of the map', creature: 'a creature',
};

/** The preview's words: how far it goes, and what stops it short. */
export function areaMovePreview(result: AreaMoveResult, reach: AreaReach): string {
  const by = result.stoppedBy;
  if (result.movedFt === 0) return by === 'early' ? 'It is stopped at once.' : by ? `It cannot move: ${STOPPED[by]} is in the way.` : 'It stays where it is.';
  const rams = result.rammed ? ' and rams it' : '';
  const short = by ? (by === 'early' ? ', then it is stopped early' : `, then ${STOPPED[by]} stops it${by === 'creature' ? rams : ''}`) : '';
  return `It moves ${result.movedFt} ft of ${reach.feet}${short}.`;
}

/** A drag's previews, at most one each this long: the server refuses past 50 a second, and walks the area for each. */
const PREVIEW_MS = 100;

/** "Bonus action, up to 30 ft." */
export const reachWords = (reach: AreaReach): string => `${reach.cost === 'bonus' ? 'Bonus action' : 'Action'}, up to ${reach.feet} ft.`;

export function useAreaMove({ mapId, areaId, anchor, socket }: {
  mapId: string | null;
  /** The tapped area, or null. */
  areaId: string | null;
  /** Its anchor in map pixels: where the first ask goes to. */
  anchor: { x: number; y: number } | null;
  socket: AreaMoveSocket | null;
}) {
  const [reach, setReach] = useState<AreaReach | null>(null);
  const [armed, setArmed] = useState(false);
  const [dest, setDest] = useState<{ x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  // Where the server says the area would stop (map pixels), for the map to draw it there.
  const [landing, setLanding] = useState<{ x: number; y: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pressed = useRef(false);
  const asked = useRef(0);
  const askedAt = useRef(0);

  const stop = useCallback(() => {
    setArmed(false);
    setDest(null);
    setPreview(null);
    setLanding(null);
    setProblem(null);
    pressed.current = false;
  }, []);

  // Another area, or none: ask whether this one moves for this member.
  const ax = anchor?.x;
  const ay = anchor?.y;
  useEffect(() => {
    stop();
    setReach(null);
    if (!areaId || !mapId || !socket || ax === undefined || ay === undefined) return;
    const n = ++asked.current;
    void socket.moveArea({ mapId, areaId, to: { x: ax, y: ay }, preview: true }).then((ack) => {
      if (n === asked.current) setReach(ack.ok ? ack.reach : null);
    }, () => undefined);
    // The anchor is read once per area: a moved area keeps its Move.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ax and ay only seed the first ask
  }, [areaId, mapId, socket, stop]);

  // Where it would stop, for each pick; a drag's picks are paced, the last one always asked.
  useEffect(() => {
    if (!armed || !dest || !areaId || !mapId || !socket) return;
    const ask = () => {
      askedAt.current = Date.now();
      const n = ++asked.current;
      void socket.moveArea({ mapId, areaId, to: dest, preview: true }).then((ack) => {
        if (n !== asked.current) return;
        setPreview(ack.ok ? areaMovePreview(ack.result, ack.reach) : null);
        setLanding(ack.ok && ack.result.movedFt > 0 ? ack.result.anchor : null);
        setProblem(ack.ok ? null : ack.error);
      }, () => undefined);
    };
    const timer = setTimeout(ask, Math.max(0, askedAt.current + PREVIEW_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [armed, dest, areaId, mapId, socket]);

  /** Move: the first press arms the map, the second (with a square picked) sends it. */
  const go = async () => {
    if (!armed) { setArmed(true); return; }
    if (!dest || !areaId || !mapId || !socket || busy) return;
    setBusy(true);
    try {
      const ack = await socket.moveArea({ mapId, areaId, to: dest });
      if (ack.ok) stop();
      else setProblem(ack.error);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'No answer from the server.');
    } finally {
      setBusy(false);
    }
  };

  /** While armed, a press (or a drag) on the map picks where the area goes. Escape stops. */
  const tool: MapTool = {
    down({ mapPx }) {
      if (!armed) return false;
      pressed.current = true;
      setDest({ x: mapPx.x, y: mapPx.y });
      return true;
    },
    move({ mapPx }) {
      if (!armed || !pressed.current) return false;
      setDest({ x: mapPx.x, y: mapPx.y });
      return true;
    },
    up() { pressed.current = false; },
    cancel() { pressed.current = false; },
    escape() {
      if (!armed) return false;
      stop();
      return true;
    },
  };

  /** What the card says under Move. */
  const words = problem ?? (armed ? (dest ? preview ?? 'Checking where it stops.' : 'Tap or drag on the map to where it goes.') : null);
  // `refused`: the server said no (a surprised or off-turn caster, a stopped area), as against the map merely waiting for a pick.
  return { reach, armed, dest, landing, busy, words, go, stop, tool, refused: problem !== null, ready: !armed || (!!dest && !problem && !!preview) };
}

export type AreaMove = ReturnType<typeof useAreaMove>;
