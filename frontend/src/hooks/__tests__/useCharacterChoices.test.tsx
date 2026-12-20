// Added for Mistwarden on 2026-12-19.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import api from '@/services/api';
import { useCharacterChoices } from '../useCharacterChoices';
import type { ChoiceView } from '@/utils/rules/effects';

const view = (picked: number): ChoiceView => ({ feature: 'f', name: 'F', classLevel: 5, count: 3, picked: Array.from({ length: picked }, (_, n) => ({ option: `o${n}`, name: `O${n}` })), open: 3 - picked, over: 0, options: [] });

describe('useCharacterChoices', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('reads the list again after a refusal, so the picker shows what the server holds', async () => {
    // The list as the picker first drew it (2 of 3), then as the server holds it after another device filled it (3 of 3).
    const get = vi.spyOn(api, 'getCharacterChoices').mockResolvedValueOnce({ choices: [view(2)] }).mockResolvedValue({ choices: [view(3)] });
    vi.spyOn(api, 'changeCharacterChoice').mockRejectedValue(new Error('refused'));
    const onChanged = vi.fn();
    const sheet = vi.spyOn(api, 'getCharacter').mockResolvedValue({ character: { id: 'c1', updatedAt: '1' } as never });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useCharacterChoices('c1', '1', onChanged), { wrapper });
    await waitFor(() => expect(result.current?.list[0].picked).toHaveLength(2));
    await act(async () => { await expect(result.current!.change([{ action: 'pick', feature: 'f', option: 'x' }])).rejects.toThrow('refused'); });
    await waitFor(() => expect(result.current?.list[0].picked).toHaveLength(3));
    expect(get).toHaveBeenCalledTimes(2);
    // The sheet too: what was refused may be there already (its answer lost).
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    // Nothing left to change: the sheet is read, nothing is sent.
    await act(async () => { await result.current!.change([]); });
    expect(sheet).toHaveBeenCalledTimes(2);
    expect(api.changeCharacterChoice).toHaveBeenCalledOnce();
  });
});
