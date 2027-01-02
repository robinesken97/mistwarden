/**
 * A sheet's linked spells and items when the campaign's list leaves them out.
 *
 * The campaign lists show only the books the campaign uses, so a spell or item
 * linked from a book filtered out later is missing from them. The sheet then
 * reads it by id; an item read as not found tries the id the row applied.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import { InstanceLibraryContext, useLinkedItems, useLinkedSpells } from '../components/LibraryLink';

const api = vi.hoisted(() => ({
  listCampaignItems: vi.fn(),
  getCampaignItem: vi.fn(),
  listCampaignSpells: vi.fn(),
  getCampaignSpell: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const spell = { id: 'frost', name: 'Frost Needle', level: 1 } as SpellSummary;
const item = { id: 'applied', name: 'Moth Lamp' } as ItemSummary;
const notFound = Object.assign(new Error('Not found'), { response: { status: 404 } });

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

function Spells() {
  const { linked, loading } = useLinkedSpells('c1', [{ librarySpellId: 'frost' }, { librarySpellId: undefined }]);
  return <p>{loading ? 'loading' : linked.map((s) => s?.name ?? 'none').join(', ')}</p>;
}

function Items() {
  const { linked, loading } = useLinkedItems('c1', [{ name: 'Lamp', libraryItemId: 'root', libraryAppliedId: 'applied' }]);
  return <p>{loading ? 'loading' : linked.map((i) => i?.name ?? 'none').join(', ')}</p>;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignSpells.mockResolvedValue([]);
  api.listCampaignItems.mockResolvedValue([]);
});

describe('linked rows missing from the campaign list', () => {
  it('reads a spell by its id, and leaves a typed row unlinked', async () => {
    api.getCampaignSpell.mockResolvedValue(spell);
    render(<Spells />, { wrapper: wrap });
    await waitFor(() => expect(screen.getByText('Frost Needle, none')).toBeInTheDocument());
    expect(api.getCampaignSpell).toHaveBeenCalledWith('c1', 'frost');
  });

  it('reads an item by its root, then the id it applied when the root is not found', async () => {
    api.getCampaignItem.mockImplementation((_c: string, id: string) => (id === 'root' ? Promise.reject(notFound) : Promise.resolve(item)));
    render(<Items />, { wrapper: wrap });
    await waitFor(() => expect(screen.getByText('Moth Lamp')).toBeInTheDocument());
    expect(api.getCampaignItem.mock.calls.map((call) => call[1])).toEqual(['root', 'applied']);
  });

  it('gives none when neither id is found', async () => {
    api.getCampaignItem.mockRejectedValue(notFound);
    render(<Items />, { wrapper: wrap });
    await waitFor(() => expect(screen.getByText('none')).toBeInTheDocument());
  });

  it('reads nothing by id for a row the list has', async () => {
    api.listCampaignSpells.mockResolvedValue([spell]);
    render(<Spells />, { wrapper: wrap });
    await waitFor(() => expect(screen.getByText('Frost Needle, none')).toBeInTheDocument());
    expect(api.getCampaignSpell).not.toHaveBeenCalled();
  });
});

describe('a sheet without a campaign', () => {
  function Instance({ on }: { on: boolean }) {
    const spells = useLinkedSpells(null, [{ librarySpellId: 'frost' }, { librarySpellId: 'gone' }]).linked;
    const items = useLinkedItems(null, [{ name: 'Lamp', libraryItemId: 'lamp' }]).linked;
    return <p>{`${on ? 'instance' : 'plain'}: ${spells.map((x) => x?.name ?? 'none').join(', ')} / ${items.map((x) => x?.name ?? 'none').join(', ')}`}</p>;
  }

  it('asks nothing of the library unless its page reads the instance library', async () => {
    render(<Instance on={false} />, { wrapper: wrap });
    await waitFor(() => expect(screen.getByText('plain: none, none / none')).toBeInTheDocument());
    expect(api.listCampaignSpells).not.toHaveBeenCalled();
    expect(api.listCampaignItems).not.toHaveBeenCalled();
  });

  it('reads the instance lists and rows by id where its page says so, and gives none for a row that is gone', async () => {
    api.listCampaignSpells.mockResolvedValue([spell]);
    api.listCampaignItems.mockResolvedValue([]);
    api.getCampaignItem.mockResolvedValue({ id: 'lamp', name: 'Moth Lamp' });
    api.getCampaignSpell.mockRejectedValue(notFound);
    render(<InstanceLibraryContext.Provider value><Instance on /></InstanceLibraryContext.Provider>, { wrapper: wrap });
    await waitFor(() => expect(screen.getByText('instance: Frost Needle, none / Moth Lamp')).toBeInTheDocument());
    expect(api.listCampaignSpells).toHaveBeenCalledWith(null);
    expect(api.getCampaignItem).toHaveBeenCalledWith(null, 'lamp');
    expect(api.getCampaignSpell).toHaveBeenCalledWith(null, 'gone');
  });
});

describe('a sheet that links nothing', () => {
  it('is not drawn again as somebody else reads the lists', async () => {
    const client = new QueryClient();
    let drawn = 0;
    const Typed = () => {
      useLinkedItems('c1', [{ name: 'Lamp' }]);
      useLinkedSpells('c1', [{ librarySpellId: undefined }]);
      drawn += 1;
      return null;
    };
    render(<QueryClientProvider client={client}><Typed /></QueryClientProvider>);
    expect(drawn).toBe(1);
    await act(async () => {
      client.setQueryData(['campaign-items', 'c1'], [item]);
      client.setQueryData(['campaign-spells', 'c1'], [spell]);
    });
    expect(drawn).toBe(1);
    expect(api.listCampaignItems).not.toHaveBeenCalled();
  });
});
