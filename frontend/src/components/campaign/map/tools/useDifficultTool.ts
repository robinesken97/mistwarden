// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The DM's paint for difficult terrain (Map.difficultCells, Q2 a: per
// square). While it is on, a press on a square marks it difficult, or clears
// it where it was; a drag carries on in the same way over every square it
// passes. Shown at once, saved as the whole list when the press lifts (PUT
// /maps/:id), put back with the reason if refused. Everyone hears the new
// list (`map:difficult:updated`), which this hook writes into the map, except
// the echo of its own save: it carries the save's operation id, and applying
// it would put an older list over a stroke made since. Saves go one at a
// time, so the server ends on the last list sent.
// On a hex map it paints hexes. Escape puts the paint away.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { createOwnEdits } from '../ownEdits';
import type { CampaignMap } from '@/types';
import type { DifficultCellsUpdatedEvent, GridCell } from '@/types/movement';
import mapService from '@/services/map.service';
import { cellKey } from '@/utils/movementCost';
import { cellOnMap } from '@/utils/tokenCentre';
import { apiErrorMessage } from '@/utils/errors';
import { gridFrame } from '../layers/types';
import type { MapTool, PointerAt } from './types';

interface UseDifficultToolArgs {
  isGM: boolean;
  /** The Measure card is up, where the paint's switch is; put away, the paint goes with it. */
  shown: boolean;
  campaignId: string | undefined;
  map: CampaignMap | null;
  updateMap: (mapId: string, change: (latest: CampaignMap) => CampaignMap) => void;
  onRefused: (message: string) => void;
  /** The client's socket, for the list everyone hears. */
  socket: {
    onDifficultCellsUpdated: (cb: (data: DifficultCellsUpdatedEvent) => void) => void;
    off: (event: string, cb?: never) => void;
  } | null;
}

/** `cells` with `cell` marked (add) or cleared. */
export function paintCell(cells: readonly GridCell[], cell: GridCell, add: boolean): GridCell[] {
  const key = cellKey(cell);
  const has = cells.some((c) => cellKey(c) === key);
  if (add === has) return cells as GridCell[];
  return add ? [...cells, cell] : cells.filter((c) => cellKey(c) !== key);
}

export function useDifficultTool({ isGM, shown, campaignId, map, updateMap, onRefused, socket }: UseDifficultToolArgs) {
  const [painting, setPainting] = useState(false);
  // The press under way: whether it marks or clears, and the list before it, to put back if refused.
  const stroke = useRef<{ mapId: string; add: boolean; before: GridCell[]; cells: GridCell[] } | null>(null);
  const mapId = map?.id;
  const ownEdits = useRef(createOwnEdits());
  const saves = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!socket) return;
    const heard = (data: DifficultCellsUpdatedEvent) => {
      if (ownEdits.current.isOwn(data)) return;
      updateMap(data.mapId, (latest) => ({ ...latest, difficultCells: data.difficultCells }));
    };
    socket.onDifficultCellsUpdated(heard);
    return () => socket.off('map:difficult:updated', heard as never);
  }, [socket, updateMap]);

  // A tool put away mid-scene, or a map change, leaves no paint up.
  useEffect(() => { setPainting(false); }, [mapId, shown]);

  /** The square under the press, or null off the map. */
  const cellAt = (at: PointerAt): GridCell | null => {
    if (!map) return null;
    const cell = { x: Math.floor(at.gridCoords.x), y: Math.floor(at.gridCoords.y) };
    return cellOnMap(cell, gridFrame(map)) ? cell : null;
  };
  const show = useCallback((id: string, cells: GridCell[]) => updateMap(id, (latest) => ({ ...latest, difficultCells: cells })), [updateMap]);

  const save = async (id: string, before: GridCell[], after: GridCell[]) => {
    if (!campaignId) return;
    const body = ownEdits.current.tag({ difficultCells: after });
    saves.current = saves.current.then(async () => {
      try {
        await mapService.updateMap(campaignId, id, body);
      } catch (err) {
        show(id, before);
        onRefused(apiErrorMessage(err) || 'Could not save the difficult terrain.');
      }
    });
    await saves.current;
  };

  const on = painting && shown && isGM && !!map;
  const tool: MapTool = {
    down(at) {
      if (!on || !map) return false;
      const cell = cellAt(at);
      if (!cell) return true;
      // A map that was painted on squares before it had hexes may hold some off the map, which the server refuses.
      const before = (map.difficultCells ?? []).filter((c) => cellOnMap(c, gridFrame(map)));
      const add = !before.some((c) => cellKey(c) === cellKey(cell));
      const cells = paintCell(before, cell, add);
      stroke.current = { mapId: map.id, add, before, cells };
      show(map.id, cells);
      return true;
    },
    move(at) {
      const held = stroke.current;
      if (!held) return false;
      const cell = cellAt(at);
      if (cell) {
        const cells = paintCell(held.cells, cell, held.add);
        if (cells !== held.cells) { held.cells = cells; show(held.mapId, cells); }
      }
      return true;
    },
    up() {
      const held = stroke.current;
      stroke.current = null;
      if (held) void save(held.mapId, held.before, held.cells);
    },
    cancel() {
      const held = stroke.current;
      stroke.current = null;
      if (held) show(held.mapId, held.before);
    },
    escape() {
      if (!on) return false;
      setPainting(false);
      return true;
    },
  };

  /** Clear every difficult square of the map. */
  const clearAll = () => {
    if (!map || !(map.difficultCells?.length)) return;
    const before = map.difficultCells;
    show(map.id, []);
    void save(map.id, before, []);
  };

  return { tool, painting: on, offered: isGM && !!map, setPainting, clearAll, count: map?.difficultCells?.length ?? 0 };
}
