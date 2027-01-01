// Added for Mistwarden on 2027-01-01.
// ============================================
// The scene's lights and the GM's undo and redo of them, by the walls' history
// (hooks/useWallHistory): an edit of this page is a step; a change from
// elsewhere is carried into every step, so undo never takes it back. Undo and
// redo send the whole list, as Clear all does.
// ============================================

import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { useEditHistory } from '@/hooks/useWallHistory';
import type { LightSource } from '@/types/walls';
import type { OwnEdits } from './ownEdits';
import type { ToolSocketSource } from './tools/types';

/** Changes to the same field of one light within this long are one step: a slider's drag sends many. */
const ONE_STEP_MS = 1500;

interface UseLightEditsArgs {
  mapId: string | undefined;
  socket: ToolSocketSource | null | undefined;
  ownEdits: OwnEdits;
}

export function useLightEdits({ mapId, socket, ownEdits }: UseLightEditsArgs) {
  const { walls: lightSources, push: pushStep, replace: previewLights, reset, carry, undo, redo, canUndo, canRedo } = useEditHistory<LightSource>([]);
  const lastChange = useRef<{ key: string; at: number } | null>(null);

  const pushLights = useCallback((next: (now: LightSource[]) => LightSource[]) => {
    lastChange.current = null;
    pushStep(next);
  }, [pushStep]);

  /** Another scene's lights: nothing to undo. */
  const resetLights = useCallback((lights: LightSource[]) => {
    lastChange.current = null;
    reset(lights);
  }, [reset]);

  /** A change that is no step of this page's: from the server, or taking back what it refused. */
  const setLightSources = useCallback<Dispatch<SetStateAction<LightSource[]>>>((next) => {
    carry(typeof next === 'function' ? next : () => next);
  }, [carry]);

  const send = useCallback((event: string, data: Record<string, unknown>) => {
    if (mapId) socket?.getSocket()?.emit(event, ownEdits.tag({ mapId, ...data }));
  }, [mapId, socket, ownEdits]);

  const changeLight = useCallback((light: LightSource) => {
    const before = lightSources.find((l) => l.id === light.id);
    const fields = (Object.keys(light) as Array<keyof LightSource>).filter((k) => before?.[k] !== light[k]);
    const key = `${light.id}:${fields.join()}`;
    const last = lastChange.current;
    const now = Date.now();
    const put = (lights: LightSource[]) => lights.map((l) => (l.id === light.id ? light : l));
    if (last && last.key === key && now - last.at < ONE_STEP_MS) previewLights(put);
    else pushStep(put);
    lastChange.current = { key, at: now };
    send('light:update', { light });
  }, [lightSources, previewLights, pushStep, send]);

  const removeLight = useCallback((lightId: string) => {
    pushLights((lights) => lights.filter((l) => l.id !== lightId));
    send('light:remove', { lightId });
  }, [pushLights, send]);

  const clearLights = useCallback(() => {
    pushLights(() => []);
    send('lights:replace', { lights: [] });
  }, [pushLights, send]);

  const step = (lights: LightSource[] | null) => {
    lastChange.current = null;
    if (lights) send('lights:replace', { lights });
  };

  return {
    lightSources, setLightSources, resetLights, changeLight, removeLight, clearLights,
    /** A step the light tool sends by itself: a light placed, or moved. */
    pushLights,
    /** The lights while one is dragged: no step yet. */
    previewLights,
    canUndoLights: canUndo,
    canRedoLights: canRedo,
    undoLights: () => step(undo()),
    redoLights: () => step(redo()),
  };
}
export type LightEdits = ReturnType<typeof useLightEdits>;
