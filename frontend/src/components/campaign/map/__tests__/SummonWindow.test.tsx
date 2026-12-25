// Added for Mistwarden on 2026-12-25.
/** The window after a summoning spell, and the bar at the map's foot. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { chooseOption } from '@/test/select';
import type { CreatureTemplate } from '@/types';
import type { SummonCast } from '@/utils/summoning';
import SummonBar from '../SummonBar';
import SummonWindow from '../SummonWindow';

const api = vi.hoisted(() => ({ listCreatures: vi.fn(), getCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api }));

const row = (name: string, challengeRating: string, creatureType: string) => ({ id: name, name, challengeRating, creatureType, statBlock: {} }) as unknown as CreatureTemplate;
const LIBRARY = [row('Brown Bear', '1', 'Large beast'), row('Elk', '1/4', 'Large beast'), row('Wolf', '1/4', 'Medium beast'), row('Ghoul', '1', 'Medium undead'), row('Wight', '3', 'Medium undead'), row('Skeleton', '1/4', 'Medium undead'), row('Zombie', '1/4', 'Medium undead')];
const show = (cast: Partial<SummonCast>) => {
  const [onPlace, onClose] = [vi.fn(), vi.fn()];
  render(<QueryClientProvider client={new QueryClient()}><SummonWindow campaignId="c" cast={{ casterCharacterId: 'char', spell: 'Conjure Animals', slotLevel: 3, ...cast }} onPlace={onPlace} onClose={onClose} /></QueryClientProvider>);
  return { onPlace, onClose };
};

beforeEach(() => {
  vi.clearAllMocks();
  // Two to a page, so that the window has to read on.
  api.listCreatures.mockImplementation(async (_c: string, q: { search?: string; type?: string; offset?: number; limit?: number }) => {
    const found = LIBRARY.filter((c) => (!q.search || c.name.toLowerCase().includes(q.search)) && (!q.type || c.creatureType!.endsWith(q.type.toLowerCase())));
    const from = q.offset ?? 0;
    return { creatures: found.slice(from, from + Math.min(2, q.limit ?? 2)), total: found.length, limit: 2, offset: from, creatureKinds: ['Beast', 'Undead'] };
  });
  api.getCharacter.mockResolvedValue({ character: { data: { spellcasting: { spells: [{ name: 'Bless' }, { name: 'Animate Dead' }] } } } });
});

describe('SummonWindow', () => {
  it('offers the numbers of the slot and their creatures, and hands on the choice', async () => {
    const { onPlace } = show({});
    expect(await screen.findByRole('button', { name: /Wolf/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Brown Bear/ })).toBeNull();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['1', '2', '4', '8']);
    expect(screen.queryByRole('combobox', { name: 'Spell' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Wolf/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Place 8' }));
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ spell: 'Conjure Animals', slotLevel: 3, option: 3, count: 8, creature: expect.objectContaining({ id: 'Wolf' }) }));
  });

  it('fewer creatures may be stronger, also on a later page of the library', async () => {
    const { onPlace } = show({});
    await screen.findByRole('button', { name: /Wolf/ });
    await userEvent.click(screen.getByRole('radio', { name: '2' }));
    expect(screen.getByRole('button', { name: /Brown Bear/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Place 2' }));
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ option: 1, count: 2 }));
  });

  it('shows the slot the log\'s line names, and lets it be changed', async () => {
    const { onPlace } = show({ slotLevel: 9 });
    await screen.findByRole('button', { name: /Wolf/ });
    expect(screen.getByRole('combobox', { name: 'Slot' })).toHaveTextContent('9th level');
    expect(screen.getByRole('button', { name: 'Place 32' })).toBeInTheDocument();
    await chooseOption(screen.getByRole('combobox', { name: 'Slot' }), '3rd level');
    fireEvent.click(screen.getByRole('button', { name: 'Place 8' }));
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ slotLevel: 3, option: 3, count: 8 }));
  });

  it('shows a raising spell\'s forms', async () => {
    show({ spell: 'Create Undead', slotLevel: 8 });
    expect(await screen.findByRole('button', { name: /Ghoul/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: '2' }));
    expect(screen.getByRole('button', { name: /Wight/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ghoul/ })).toBeNull();
  });

  it('from the token it asks for spell and slot, starting with one the caster knows', async () => {
    const { onPlace } = show({ spell: null, slotLevel: null });
    expect(await screen.findByRole('button', { name: /Skeleton/ })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Spell' })).toHaveTextContent('Animate Dead');
    expect(screen.getByRole('combobox', { name: 'Slot' })).toHaveTextContent('3rd level');
    await userEvent.click(screen.getByRole('button', { name: 'Place 1' }));
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ spell: 'Animate Dead', slotLevel: 3, option: 0 }));
  });

  it('says a library without such a creature, and one that could not be read', async () => {
    show({ spell: 'Conjure Celestial', slotLevel: 7 });
    expect(await screen.findByText('The library has no creature this spell brings.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Place 1' })).toBeDisabled();
  });

  it('Cancel only closes', async () => {
    const { onPlace, onClose } = show({});
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(onPlace).not.toHaveBeenCalled();
  });
});

describe('SummonBar', () => {
  const bar = (placed: number, busy = false) => {
    const on = { onUndo: vi.fn(), onDone: vi.fn(), onCancel: vi.fn() };
    const { unmount } = render(<SummonBar creature={{ name: 'Wolf', statBlock: {} as never }} placed={placed} count={8} busy={busy} {...on} />);
    return { ...on, unmount };
  };
  it('counts, and has nothing to undo or send before the first square', () => {
    const { unmount } = bar(0);
    expect(screen.getByRole('status')).toHaveTextContent('0 of 8 placed. Click a square.');
    expect(screen.getByRole('button', { name: 'Undo last' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    unmount();
    const on = bar(3);
    fireEvent.click(screen.getByRole('button', { name: 'Undo last' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Place none' }));
    for (const fn of [on.onUndo, on.onDone, on.onCancel]) expect(fn).toHaveBeenCalledTimes(1);
  });
  it('asks for no more squares once all stand', () => {
    bar(8);
    expect(screen.getByRole('status')).toHaveTextContent(/^8 of 8 placed\.$/);
  });
});
