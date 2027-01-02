// Added for Mistwarden on 2027-01-01.
/** The light placed next keeps its reach in feet when the map's scale changes, or another map has another one. */
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { LightSource } from '@/types/walls';
import { createOwnEdits } from '../ownEdits';
import { useLightTool } from '../tools/useLightTool';

it('places a torch of 20 and 40 feet on a map of any scale, and a light set on one on the other', () => {
  const placed: LightSource[] = [];
  const pushLights = (next: (now: LightSource[]) => LightSource[]) => { placed.push(...next([])); };
  const args = {
    isGM: true, previewing: false, mapId: 'm', lightMode: 'light-place', setLightMode: vi.fn(), lightSources: [], setLightSources: vi.fn(), pushLights, previewLights: vi.fn(),
    lightSourcesRef: { current: [] }, socket: null, ownEdits: createOwnEdits(), mapControls: { zoom: 1 }, rightPanActiveRef: { current: false }, markDirty: vi.fn(), refuse: vi.fn(),
  };
  const { result, rerender } = renderHook(({ feetPerSquare }) => useLightTool({ ...args, feetPerSquare } as never), { initialProps: { feetPerSquare: 5 } });
  const place = () => {
    act(() => { result.current.tool.down!({ mapPx: { x: 1, y: 1 } } as never); });
    const { brightRadius, dimRadius } = placed[placed.length - 1];
    return [brightRadius, dimRadius];
  };
  expect(place()).toEqual([4, 8]);
  rerender({ feetPerSquare: 10 });
  expect(place()).toEqual([2, 4]);
  act(() => result.current.setLightPlacementDefaults({ brightRadius: 3, dimRadius: 6, color: '#ffffff' }));
  rerender({ feetPerSquare: 5 });
  expect(place()).toEqual([6, 12]);
  // Another colour on a scale that cuts its radii leaves its reach.
  rerender({ feetPerSquare: 200 });
  expect(place()).toEqual([0.15, 0.5]);
  act(() => result.current.setLightPlacementDefaults({ ...result.current.lightPlacementDefaults, color: '#ff0000' }));
  rerender({ feetPerSquare: 5 });
  expect(place()).toEqual([6, 12]);
});
