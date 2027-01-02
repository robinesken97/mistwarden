// ============================================
// Doors, when no wall, fog or light tool is up: a click or a tap opens or
// closes one, a locked one opens its menu, as a right-click or a hold does on any
// (which MapCanvas draws), and hovering one shows the pointer. Only a door the map offers this viewer counts
// (doorAccess.ts): the GM any, a player one they can see, a spectator none,
// as the server's wall:update checks.
// ============================================

import { withWallType } from '@/utils/doorLocks';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WallSegment, WallType } from '@/types/walls';
import type { WallToolMode } from '@/components/campaign/GmWallControls';
import type { FogToolMode } from '@/components/campaign/GmFogControls';
import type { LightToolMode } from '@/components/campaign/GmLightControls';
import type { ToastType } from '@/components/Toast';
import { offeredDoorAt, type DoorViewer } from '../doorAccess';
import type { OwnEdits } from '../ownEdits';
import type { MapLayer } from '../useRenderLoop';
import type { MapTool, PointerAt, ToolSocket } from './types';
import type { DoorKnockAck, DoorKnockEvent } from '@/types/walls';

/** What the server refuses a player's opening of a locked door with (backend services/doorLocks.ts DOOR_LOCKED). */
export const DOOR_LOCKED = 'That door is locked';
/** How long after a tap that answer is the tap's. */
const ANSWER_MS = 10_000;

/** Where the server's word on a tapped door arrives. */
interface DoorAnswers {
  on(event: string, listener: (data?: never) => void): unknown;
  off(event: string, listener: (data?: never) => void): unknown;
}

interface UseDoorToolArgs {
  mapId: string | undefined;
  wallSegments: WallSegment[];
  /** Who is asking, for which doors the map offers them. */
  doorViewer: () => DoorViewer;
  zoom: number;
  wallMode: WallToolMode;
  fogMode: FogToolMode;
  lightMode: LightToolMode;
  /** Whether a token is held, which leaves the hover pointer to it. */
  holdingToken: boolean;
  /**
   * Whether a click would pick a token up or put the held one down. Those
   * win: zoomed out, a door's reach covers most of the square beside it.
   */
  tokenTakesClick: (at: PointerAt) => boolean;
  carryWallHistory: (change: (walls: WallSegment[]) => WallSegment[]) => void;
  socket: ({ getSocket(): (ToolSocket & DoorAnswers) | null | undefined } & { knockDoor: (data: DoorKnockEvent) => Promise<DoorKnockAck> }) | null | undefined;
  ownEdits: OwnEdits;
  /** Opens the door's menu at a page point: a tap on a locked door asks what to do about it. */
  openMenu: (door: WallSegment, x: number, y: number) => void;
  showToast: (message: string, type?: ToastType) => void;
  markDirty: (...layers: MapLayer[]) => void;
}

export function useDoorTool({
  mapId, wallSegments, doorViewer, zoom, wallMode, fogMode, lightMode, holdingToken, tokenTakesClick,
  carryWallHistory, socket, ownEdits, openMenu, showToast, markDirty,
}: UseDoorToolArgs) {
  const [hoveredDoorId, setHoveredDoorId] = useState<string | null>(null); // for pointer cursor in pan mode

  /** The door the map offers this viewer under a point, if any. */
  const doorAt = (mapPx: { x: number; y: number }): WallSegment | undefined =>
    offeredDoorAt(wallSegments, mapPx.x, mapPx.y, 12 / zoom, doorViewer());

  /** Change a door's type and send it to everyone. */
  const setDoorType = useCallback((door: WallSegment, newType: WallType) => {
    if (!mapId) return;
    const updated = withWallType(door, newType);
    // Opening or closing a door is not an undoable edit: carried into the
    // whole history, so undo never closes a door again.
    carryWallHistory((walls) => walls.map((s) => s.id === door.id ? updated : s));
    socket?.getSocket()?.emit('wall:update', ownEdits.tag({ mapId, segment: updated }));
  }, [mapId, socket, carryWallHistory, ownEdits]);

  /** The GM's Knock: the server unlocks the door, which comes back as `wall:updated`, and says whether an Arcane Lock held it. */
  const knockDoor = useCallback(async (door: WallSegment) => {
    if (!mapId || !socket) return;
    const ack = await socket.knockDoor({ mapId, doorId: door.id });
    if (!ack.ok) showToast(ack.error, 'error');
    else showToast(ack.suppressed ? 'The door is unlocked and its Arcane Lock is suppressed for 10 minutes.' : 'The door is unlocked.', 'success');
  }, [mapId, socket, showToast]);

  // A player is sent a locked door as a closed one, so their tap asks to open it. The server's "locked" opens the menu
  // with what they may try; it tells them no more than that answer does. Any other refusal opens nothing.
  const stopWaiting = useRef<(() => void) | null>(null);
  useEffect(() => () => stopWaiting.current?.(), [mapId]);
  const menuIfLocked = (door: WallSegment, x: number, y: number) => {
    stopWaiting.current?.();
    const connection = socket?.getSocket();
    if (!connection) return;
    const refused = (data?: { message?: string }) => {
      if (data?.message !== DOOR_LOCKED) return;
      stop();
      openMenu(door, x, y);
    };
    // The door as it stands comes after the refusal, or alone once it is open.
    const answered = (data?: { segment?: { id: string } }) => { if (data?.segment?.id === door.id) stop(); };
    const late = setTimeout(() => stop(), ANSWER_MS);
    const stop = () => {
      clearTimeout(late);
      connection.off('error', refused);
      connection.off('wall:updated', answered);
      stopWaiting.current = null;
    };
    connection.on('error', refused);
    connection.on('wall:updated', answered);
    stopWaiting.current = stop;
  };

  const tool: MapTool = {
    // Click or tap near a door segment to toggle open/closed. A finger's drag
    // that starts beside one pans or picks up a token, and leaves it alone.
    down(at: PointerAt) {
      if (at.via === 'drag' || wallMode || fogMode || lightMode || tokenTakesClick(at)) return false;
      const door = doorAt(at.mapPx);
      if (!door) return false;
      // A locked one, and a broken one, which a press never mends by the way.
      if (door.type === 'door-locked' || door.broken) {
        openMenu(door, at.e.clientX, at.e.clientY);
        return true;
      }
      if (door.type === 'door-closed') menuIfLocked(door, at.e.clientX, at.e.clientY);
      setDoorType(door, door.type === 'door-closed' ? 'door-open' : 'door-closed');
      return true;
    },
    // Door hover detection in pan mode — changes cursor to pointer over a
    // door. Never takes the move: the token and pan handling still see it.
    move({ mapPx }: PointerAt) {
      if (wallMode || fogMode || holdingToken) return false;
      const newHoveredDoorId = doorAt(mapPx)?.id ?? null;
      if (newHoveredDoorId !== hoveredDoorId) {
        setHoveredDoorId(newHoveredDoorId);
        markDirty('overlay');
      }
      return false;
    },
  };

  return { tool, doorAt, setDoorType, knockDoor, hoveredDoorId, setHoveredDoorId };
}
