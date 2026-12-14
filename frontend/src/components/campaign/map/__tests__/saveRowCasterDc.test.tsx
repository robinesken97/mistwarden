// Added for Mistwarden on 2026-12-14.
/** The Save row's DC (Robin 14.12.): the followed caster's spell save DC as the box's placeholder, whose it is on the second line. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Token } from '@/types';
import { api } from '@/services/api';
import { SaveRow, useAreaChoices } from '../SpellAreaCard';

const ilse = { id: 't1', name: 'Ilse', characterId: 'c1', type: 'pc' } as unknown as Token;
const sheet = { abilities: { int: 10, wis: 18, cha: 10 }, level: 5, spellcastingAbility: 'wis' };

function setup(caster: Token | undefined, dcTyped = false) {
  const { result } = renderHook(() => useAreaChoices());
  act(() => result.current.setSaveAbility('wis'));
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><SaveRow choices={result.current} caster={caster} dcTyped={dcTyped} /></QueryClientProvider>);
  return { result, view, client };
}

describe('the Save row\'s DC', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'getCharacter').mockResolvedValue({ character: { id: 'c1', gameSystem: 'FIFTH_EDITION', data: sheet } } as never);
  });

  it("shows the followed caster's spell save DC as the placeholder, and whose it is", async () => {
    setup(ilse);
    expect(await screen.findByText("Ilse's DC")).toBeInTheDocument();
    const box = screen.getByRole('spinbutton', { name: 'Save DC' }) as HTMLInputElement;
    expect(box.value).toBe('');
    expect(Number(box.placeholder)).toBeGreaterThanOrEqual(8);
  });

  it('asks for the DC where the area follows nobody', () => {
    setup(undefined);
    expect(screen.getByText('Type the DC')).toBeInTheDocument();
    expect((screen.getByRole('spinbutton', { name: 'Save DC' }) as HTMLInputElement).placeholder).toBe('DC');
    expect(api.getCharacter).not.toHaveBeenCalled();
  });

  it('asks for the DC where a trigger is typed by hand, whatever it follows', () => {
    setup(ilse, true);
    expect(screen.getByText('Type the DC')).toBeInTheDocument();
    expect(api.getCharacter).not.toHaveBeenCalled();
  });
});
