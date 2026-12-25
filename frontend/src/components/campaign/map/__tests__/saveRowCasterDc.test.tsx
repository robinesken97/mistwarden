// Added for Mistwarden on 2026-12-14.
/** The Save row's DC (Robin 14.12.): the followed caster's spell save DC as the box's placeholder, whose it is on the second line. */
import { useState, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Token } from '@/types';
import { api } from '@/services/api';
import { SaveRow, useAreaChoices, useCasterDc } from '../SpellAreaCard';

const ilse = { id: 't1', name: 'Ilse', characterId: 'c1', type: 'pc' } as unknown as Token;
const sheet = { abilities: { int: 10, wis: 18, cha: 10 }, level: 5, spellcastingAbility: 'wis' };

function Harness({ caster }: { caster?: Token }) {
  const choices = useAreaChoices();
  // As the card leaves it after From spell: a Wisdom save.
  useState(() => { choices.setSaveAbility('wis'); return null; });
  const dc = useCasterDc(caster);
  return <SaveRow choices={choices} caster={caster} casterDc={dc} />;
}

function setup(caster: Token | undefined) {
  return render(<QueryClientProvider client={new QueryClient()}><Harness caster={caster} /></QueryClientProvider>);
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

  it('takes the ability of the area\'s own spell on a sheet with two casting classes', async () => {
    const data = {
      level: 6, proficiencyBonus: 3, stats: { intelligence: { score: 18 }, wisdom: { score: 16 } }, classes: [{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 3 }],
      spellcasting: { class: 'Cleric', ability: 'wisdom', spells: [{ name: 'Web', level: 2, class: 'Wizard' }] },
    };
    vi.mocked(api.getCharacter).mockResolvedValue({ character: { id: 'c1', gameSystem: 'FIFTH_EDITION', data } } as never);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    const { result, rerender } = renderHook(({ name }) => useCasterDc(ilse, undefined, { name, id: null }), { wrapper, initialProps: { name: 'Web' } });
    await waitFor(() => expect(result.current).toBe(15));
    rerender({ name: 'Bless' });
    expect(result.current).toBe(14);
  });

  it('asks for the DC where the area follows nobody', () => {
    setup(undefined);
    expect(screen.getByText('Type the DC')).toBeInTheDocument();
    expect((screen.getByRole('spinbutton', { name: 'Save DC' }) as HTMLInputElement).placeholder).toBe('DC');
    expect(api.getCharacter).not.toHaveBeenCalled();
  });

  it('asks for the DC where a trigger is typed by hand (no caster DC handed in), without a query client', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setSaveAbility('wis'));
    render(<SaveRow choices={result.current} caster={ilse} />);
    expect(screen.getByText('Type the DC')).toBeInTheDocument();
    expect(api.getCharacter).not.toHaveBeenCalled();
  });
});
