// Added for Mistwarden on 2026-12-25.
/** The Spells tab with two or more casting classes, on the dev page's casters (pages/dev/sheet/spells). */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { queryClient } from '@/lib/queryClient';
import part from '@/pages/dev/sheet/spells';
import Sheet from '../../Sheet';

const live = () => ({
  markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, concentrationCheck: null,
  setPrepared: vi.fn(), setInnateUsed: vi.fn(),
} as unknown as SheetLive);

async function open(id: string, l: SheetLive | undefined = live()) {
  const { character } = part.cases!.find((c) => c.id === id)!;
  render(<QueryClientProvider client={queryClient}><Sheet character={character!} live={l} /></QueryClientProvider>);
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  return l!;
}
const head = (cls: string) => within(document.querySelector<HTMLElement>(`[data-class-row="${cls}"]`)!);
const row = (name: string) => within(screen.getByRole('button', { name }).closest<HTMLElement>('[data-row-item]')!);
const hint = () => document.querySelector('[data-class-room]')?.textContent;

beforeEach(() => localStorage.clear());

describe('two casting classes', () => {
  it('has a head row per class with its own DC, attack and maximum', async () => {
    await open('sp-two');
    for (const text of ['Cleric', 'WIS', '14', '+6', '3/8']) expect(head('Cleric').getByText(text)).toBeInTheDocument();
    for (const text of ['Wizard', 'INT', '2/6']) expect(head('Wizard').getByText(text)).toBeInTheDocument();
    expect(document.querySelector('[data-figure="Save DC"]')).toBeNull();
  });

  it('says each row\'s class, and what it is cast with when opened', async () => {
    await open('sp-two');
    expect(row('Guiding Bolt').getByText('Cleric')).toBeInTheDocument();
    expect(row('Magic Missile').getByText('Wizard')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Guiding Bolt' }));
    const by = document.querySelector('[data-cast-with]')!;
    expect(by.textContent).toBe('WISDC 14+6');
  });

  it('counts and locks each class by itself while preparing', async () => {
    const l = await open('sp-two');
    await userEvent.click(screen.getByRole('button', { name: 'Prepared Cleric: 3 of 8' }));
    expect(hint()).toBe('Cleric 3 of 8Wizard 2 of 6');
    expect(screen.getByRole('button', { name: 'Save 5 of 14' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Prepare Guiding Bolt' }));
    expect(hint()).toBe('Cleric 4 of 8Wizard 2 of 6');
    // Nothing left to choose in either class.
    await userEvent.click(screen.getByRole('switch', { name: 'Prepare Misty Step' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(l.setPrepared).toHaveBeenCalledTimes(2);
  });
});

describe('every class at once', () => {
  it('keeps the class rows closed behind their head, and remembers that they were opened', async () => {
    await open('sp-everyone');
    const fold = screen.getByRole('button', { name: 'Spellcasting' });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelectorAll('[data-class-row]')).toHaveLength(0);
    await userEvent.click(fold);
    expect(document.querySelectorAll('[data-class-row]')).toHaveLength(11);
    expect(localStorage.getItem('mistwarden.sheet.spellClassesOpen')).toBe('1');
  });
});

describe('one casting class', () => {
  it('keeps the four figures and no class on a row', async () => {
    await open('sp-paladin');
    expect(document.querySelector('[data-class-head]')).toBeNull();
    expect(row('Bless').queryByText('Paladin')).toBeNull();
  });

  it('says a feat spell\'s ability where it is not the class\'s', async () => {
    await open('sp-feat');
    expect(row('Faerie Fire').getByTitle('Charisma')).toHaveTextContent('CHA');
    expect(row('Magic Missile').queryByTitle('Intelligence')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Faerie Fire' }));
    expect(document.querySelector('[data-cast-with]')!.textContent).toContain('CHA');
  });
});
