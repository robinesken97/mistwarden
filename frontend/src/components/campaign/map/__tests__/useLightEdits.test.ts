/** The undo and redo of the scene's lights, which had none: Clear all could not be taken back. */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LightSource } from '@/types/walls';
import { createOwnEdits } from '../ownEdits';
import { useLightEdits } from '../useLightEdits';

const light = (id: string, over: Partial<LightSource> = {}): LightSource => ({ id, x: 10, y: 10, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true, ...over });
const emit = vi.fn();
const socket = { getSocket: () => ({ emit }) };
const sent = () => emit.mock.calls.map(([event, data]) => [event, (data as { lights?: LightSource[] }).lights?.map((l) => l.id)]);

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
    expect(sent()).toEqual([['lights:replace', []], ['lights:replace', ['a', 'b']], ['lights:replace', []]]);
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

  it('never takes back what came from elsewhere', () => {
    const edits = mount();
    act(() => edits.current.removeLight('a'));
    act(() => edits.current.setLightSources((lights) => [...lights, light('theirs')]));
    act(() => edits.current.undoLights());
    expect(edits.current.lightSources.map((l) => l.id)).toEqual(['a', 'b', 'theirs']);
  });
});
