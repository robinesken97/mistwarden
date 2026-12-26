// Added for Mistwarden on 2026-12-26.
/** An area refused with a question (the creature lets go of another spell for it): a yes places the same one with `anyway`. */
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { AreaAddAck, NewArea } from '@/types/areas';
import { useMapAreas } from '../useMapAreas';

const area = { shape: 'sphere', label: 'Web', concentrationOf: 'mage' } as NewArea;
function mount(answer: AreaAddAck) {
  const addArea = vi.fn(async (_data: { mapId: string; area: NewArea; anyway?: true }): Promise<AreaAddAck> => answer);
  const quiet = Object.fromEntries(['removeArea', 'clearAreas', 'requestAreas', 'onAreasState', 'onAreaAdded', 'onAreaRemoved', 'onAreasCleared', 'off'].map((name) => [name, vi.fn()]));
  const onRefused = vi.fn();
  const { result } = renderHook(() => useMapAreas({ socket: { ...quiet, addArea } as never, mapId: 'm', joinedEpoch: 1, role: 'GM', userId: 'gm', markDirty: vi.fn(), onRefused }));
  return { result, addArea, onRefused };
}

it('hands the question on with the way to place it all the same', async () => {
  const { result, addArea, onRefused } = mount({ ok: false, error: 'Mage is concentrating on Bless. Casting Web ends it.', anyway: true });
  act(() => result.current.place(area));
  await waitFor(() => expect(onRefused).toHaveBeenCalledWith('Mage is concentrating on Bless. Casting Web ends it.', expect.any(Function)));
  expect(addArea.mock.calls[0]![0]).not.toHaveProperty('anyway');
  addArea.mockResolvedValueOnce({ ok: true, id: 'a' });
  await act(async () => (onRefused.mock.calls[0]![1] as () => void)());
  expect(addArea).toHaveBeenLastCalledWith(expect.objectContaining({ mapId: 'm', area, anyway: true }));
  expect(onRefused).toHaveBeenCalledTimes(1);
});

it('offers nothing for a plain refusal', async () => {
  const { result, onRefused } = mount({ ok: false, error: 'Map not found' });
  act(() => result.current.place(area));
  await waitFor(() => expect(onRefused).toHaveBeenCalledWith('Map not found', undefined));
});
