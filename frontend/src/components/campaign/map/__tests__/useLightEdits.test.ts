/** The undo and redo of the scene's lights, which had none: Clear all could not be taken back. */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LightSource } from '@/types/walls';
import { createOwnEdits } from '../ownEdits';
import { useLightEdits } from '../useLightEdits';

const light = (id: string, over: Partial<LightSource> = {}): LightSource => ({ id, x: 10, y: 10, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true, ...over });
const emit = vi.fn();
const socket = { getSocket: () => ({ emit }) };
const sent = () => emit.mock.calls.map(([event, data]) => {
  const { lights, light: one, lightId } = data as { lights?: LightSource[]; light?: LightSource; lightId?: string };
  return [event, lights?.map((l) => l.id) ?? one?.id ?? lightId];
});

function mount() {
  const ownEdits = createOwnEdits();
  const view = renderHook(() => useLightEdits({ mapId: 'map-a', socket, ownEdits }));
  act(() => view.result.current.resetLights([light('a'), light('b')]));
  return view.result;
}

beforeEach(() => { emit.mockReset(); vi.useRealTimers(); });

describe('useLightEdits', () => {
  it('has nothing to undo on a scene just opened', () => {
    const edits = mount();
    expect(edits.current.canUndoLights).toBe(false);
    act(() => edits.current.undoLights());
    expect(emit).not.toHaveBeenCalled();
  });

  it('takes Clear all back, and does it again, for everyone', () => {
    const edits = mount();
    act(() => edits.current.clearLights());
    act(() => edits.current.undoLights());
    expect(edits.current.lightSources.map((l) => l.id)).toEqual(['a', 'b']);
    act(() => edits.current.redoLights());
    expect(edits.current.lightSources).toEqual([]);
    expect(sent()).toEqual([['lights:replace', []], ['light:add', 'a'], ['light:add', 'b'], ['light:remove', 'a'], ['light:remove', 'b']]);
  });

  it('takes a removed light back', () => {
    const edits = mount();
    act(() => edits.current.removeLight('a'));
    expect(edits.current.lightSources.map((l) => l.id)).toEqual(['b']);
    act(() => edits.current.undoLights());
    expect(edits.current.lightSources.map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('makes one step of a slider’s drag, and another of the next field', () => {
    const edits = mount();
    for (const brightRadius of [5, 6, 7]) act(() => edits.current.changeLight({ ...edits.current.lightSources[0], brightRadius }));
    act(() => edits.current.changeLight({ ...edits.current.lightSources[0], color: '#ffffff' }));
    act(() => edits.current.undoLights());
    expect(edits.current.lightSources[0]).toMatchObject({ brightRadius: 7, color: '#ffcc66' });
    act(() => edits.current.undoLights());
    expect(edits.current.lightSources[0]).toMatchObject({ brightRadius: 4 });
    expect(edits.current.canUndoLights).toBe(false);
  });

  // The whole list wrote over what another DM had changed while it was on its way.
  it('sends the one light a step is about, and no other', () => {
    const edits = mount();
    act(() => edits.current.changeLight({ ...edits.current.lightSources[0], brightRadius: 6 }));
    act(() => edits.current.removeLight('b'));
    emit.mockReset();
    act(() => edits.current.undoLights());
    act(() => edits.current.undoLights());
    act(() => edits.current.redoLights());
    act(() => edits.current.redoLights());
    expect(sent()).toEqual([['light:add', 'b'], ['light:update', 'a'], ['light:update', 'a'], ['light:remove', 'b']]);
    expect(emit.mock.calls[1][1]).toMatchObject({ mapId: 'map-a', light: light('a'), opId: expect.any(String) });
  });

  it('sends the list where Clear all took more than the server takes one by one', () => {
    const edits = mount();
    const many = Array.from({ length: 21 }, (_, i) => light(`l${i}`));
    act(() => edits.current.resetLights(many));
    act(() => edits.current.clearLights());
    act(() => edits.current.undoLights());
    expect(sent()).toEqual([['lights:replace', []], ['lights:replace', many.map((l) => l.id)]]);
  });

  it('never takes back what came from elsewhere', () => {
    const edits = mount();
    act(() => edits.current.removeLight('a'));
    act(() => edits.current.setLightSources((lights) => [...lights, light('theirs')]));
    act(() => edits.current.undoLights());
    expect(edits.current.lightSources.map((l) => l.id)).toEqual(['a', 'b', 'theirs']);
  });
});
