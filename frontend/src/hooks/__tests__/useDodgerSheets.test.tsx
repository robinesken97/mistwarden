// Added for Mistwarden on 2026-12-26.
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDodgerSheets } from '@/hooks/useDodgerSheets';
import api from '@/services/api';
import type { ContextEffect } from '@/utils/rules/targetContext';

vi.mock('@/services/api', () => ({ default: { getCharacter: vi.fn() } }));

const on = (characterId: string, name: string) => ({
  targetCharacterId: characterId, targetTokenId: null, effect: { name, source: { kind: 'feature', name }, modifiers: [] },
}) as unknown as ContextEffect;

describe('the sheets of who is dodging', () => {
  const read = vi.mocked(api.getCharacter);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

  it('are read for those alone, and only for the DM', async () => {
    read.mockResolvedValue({ character: { data: { featuresAndTraits: [] } } } as unknown as Awaited<ReturnType<typeof api.getCharacter>>);
    const effects = [on('dodger', 'Dodge'), on('other', 'Rage')];
    renderHook(() => useDodgerSheets(effects, false), { wrapper });
    expect(read).not.toHaveBeenCalled();
    const { result } = renderHook(() => useDodgerSheets(effects, true), { wrapper });
    await waitFor(() => expect(result.current('dodger')).toEqual({ featuresAndTraits: [] }));
    expect(result.current('other')).toBeUndefined();
    expect(read.mock.calls).toEqual([['dodger']]);
  });
});
