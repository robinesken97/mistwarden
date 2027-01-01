/** A Spell Scroll's spell, picked from the library on the item's fields. */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ItemFields, { NEW_ITEM } from '../components/ItemFields';

vi.mock('@/services/api', () => {
  const api = { listCampaignSpells: vi.fn().mockResolvedValue([]) };
  return { api, default: api };
});
vi.mock('../components/LibraryPicker', () => ({
  SpellPicker: ({ onPick }: { onPick: (spell: { name: string; level: number }) => string }) => (
    <button type="button" onClick={() => onPick({ name: 'Magic Missile', level: 1 })}>pick</button>
  ),
}));

function show(name: string, set = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ItemFields item={{ ...NEW_ITEM, name }} id="i" campaignId="c1" set={set} />
    </QueryClientProvider>,
  );
  return set;
}

describe('a scroll', () => {
  it('has the field, and keeps the higher level its name gives', () => {
    const set = show('Spell Scroll (3rd Level)');
    fireEvent.click(screen.getByRole('button', { name: /Choose a spell/ }));
    fireEvent.click(screen.getByText('pick'));
    expect(set).toHaveBeenCalledWith('scroll', { spell: 'Magic Missile', level: 3 });
  });

  it('takes the spell\'s level where the name gives none, and shows the spell the name gives', () => {
    const set = show('Spell Scroll (Fireball)');
    fireEvent.click(screen.getByRole('button', { name: /Fireball/ }));
    fireEvent.click(screen.getByText('pick'));
    expect(set).toHaveBeenCalledWith('scroll', { spell: 'Magic Missile', level: 1 });
  });

  it('is no other item\'s field', () => {
    show('Rope');
    expect(screen.queryByText('Choose a spell')).toBeNull();
  });
});
