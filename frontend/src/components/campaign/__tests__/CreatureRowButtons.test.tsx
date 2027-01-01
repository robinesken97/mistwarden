/**
 * A Creature Library row is a button that opens it; "Place" and the "..." menu
 * stand beside it, not inside it, and the same menu opens by right click.
 * Sorted by challenge rating, the list stands in one group per rating.
 *
 * The form's button that removes a trait or an action shows only an icon; it
 * is named as its tooltip is.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CreatureTemplate } from '@/types';

vi.mock('@/contexts/CampaignContext', () => ({
  useOptionalCampaign: () => null,
  useCampaign: () => ({ campaign: { id: 'campaign-1', gameSystem: null }, currentMap: null, viewedMap: null }),
}));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const api = vi.hoisted(() => ({
  listCreatures: vi.fn(),
  getSeedStatus: vi.fn(),
  listCreatureFavorites: vi.fn(),
  toggleCreatureFavorite: vi.fn(),
  duplicateCreature: vi.fn(),
  updateCreature: vi.fn(),
  createCreature: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

import CreatureLibrary from '../CreatureLibrary';
import { librarySortKey } from '../LibraryRow';

const bat = {
  id: 'c1', name: 'Boss Bat', source: 'custom', challengeRating: '1', imageUrl: null,
  statBlock: { ac: 12, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
  size: { width: 1, height: 1 }, disposition: 'hostile', displayMode: 'pog', campaignId: 'campaign-1',
} as unknown as CreatureTemplate;

beforeEach(() => {
  vi.clearAllMocks();
  api.listCreatures.mockResolvedValue({ creatures: [bat], total: 1 });
  api.getSeedStatus.mockResolvedValue({ srdCount: 0 });
  api.listCreatureFavorites.mockResolvedValue({ favoriteIds: [], creatures: [] });
  api.toggleCreatureFavorite.mockResolvedValue({ favorited: true });
});

/** The row's own button, open or not; "More for Boss Bat" is another. */
const row = (expanded: boolean) => screen.getByRole('button', { name: /^(?!More).*Boss Bat/, expanded });

async function pick(item: string) {
  await userEvent.click(screen.getByRole('button', { name: 'More for Boss Bat' }));
  await userEvent.click(screen.getByRole('menuitem', { name: item }));
}

it('puts no button inside another', async () => {
  const { container } = render(<CreatureLibrary isOpen onClose={() => {}} />);
  await screen.findByText('Boss Bat');
  expect(container.ownerDocument.querySelectorAll('button button')).toHaveLength(0);
});

it('says whether the row is open', async () => {
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  await screen.findByText('Boss Bat');
  await userEvent.click(row(false));
  expect(row(true)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Place on map' })).toBeInTheDocument();
});

it("adds a favourite from the open row's menu", async () => {
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  await screen.findByText('Boss Bat');
  await userEvent.click(row(false));
  await pick('Add to favorites');
  await waitFor(() => expect(api.toggleCreatureFavorite).toHaveBeenCalledWith('campaign-1', 'c1'));
  // It is now listed under Favorites as well, open there too.
  const rows = await screen.findAllByRole('button', { name: /^(?!More).*Boss Bat/, expanded: true });
  expect(rows).toHaveLength(2);
});

// A refused favourite once failed silently: it simply did not change.
it('says why a favourite could not be changed', async () => {
  api.toggleCreatureFavorite.mockRejectedValue({ response: { status: 429, data: { message: 'Too many requests, please slow down' } } });
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  await screen.findByText('Boss Bat');
  await userEvent.click(row(false));
  await pick('Add to favorites');
  expect(await screen.findByText('Too many requests, please slow down')).toBeInTheDocument();
});

it('opens the row menu by right click on a closed row', async () => {
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  fireEvent.contextMenu(await screen.findByText('Boss Bat'));
  expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
});

it('groups the list by challenge rating when sorted by it', async () => {
  const made = (id: string, name: string, challengeRating: string) => ({ ...bat, id, name, challengeRating });
  api.listCreatures.mockResolvedValue({ creatures: [made('a', 'Rat', '1/8'), made('b', 'Bat', '1'), made('c', 'Cat', '1')], total: 3 });
  localStorage.setItem(librarySortKey('creatures'), 'up');
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  await screen.findByText('Rat');
  expect(screen.getByText('CR 1/8', { selector: 'h3, h3 *' })).toBeInTheDocument();
  expect(screen.getByText('CR 1', { selector: 'h3, h3 *' })).toBeInTheDocument();
  expect(screen.queryByText('All creatures')).not.toBeInTheDocument();
  localStorage.clear();
});

it("names the form's button that removes a trait", async () => {
  render(<CreatureLibrary isOpen onClose={() => {}} />);
  await screen.findByText('Boss Bat');
  await userEvent.click(screen.getByRole('button', { name: 'New creature' }));
  const traits = screen.getByText('Traits').parentElement!.parentElement!;
  await userEvent.click(within(traits).getByRole('button', { name: /Add/ }));

  expect(screen.getByTitle('Remove')).toHaveAttribute('aria-label', 'Remove');
});

describe('Edit on a creature every campaign shares', () => {
  const srd = { ...bat, id: 's1', source: 'srd', campaignId: null, size: { width: 2, height: 2 } } as CreatureTemplate;
  const editIt = async () => {
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Boss Bat');
    await userEvent.click(row(false));
    await userEvent.click(screen.getByRole('button', { name: 'More for Boss Bat' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /^Edit.*Saving makes a copy for this campaign/ }));
    return screen.findByRole('dialog', { name: /Edit creature/ });
  };
  beforeEach(() => { api.listCreatures.mockResolvedValue({ creatures: [srd], total: 1 }); });

  it('makes nothing when it is closed without saving', async () => {
    const form = await editIt();
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Edit creature/ })).toBeNull());
    expect(api.duplicateCreature).not.toHaveBeenCalled();
    expect(api.createCreature).not.toHaveBeenCalled();
  });

  it('saves a copy for the campaign, says so, and leaves the original alone', async () => {
    api.createCreature.mockImplementation((_campaign: string, body: object) => Promise.resolve({ ...bat, ...body, id: 'c2' }));
    const form = await editIt();
    expect(within(form).getByDisplayValue('Boss Bat (Custom)')).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.createCreature).toHaveBeenCalledExactlyOnceWith('campaign-1', expect.objectContaining({ name: 'Boss Bat (Custom)', size: { width: 2, height: 2 } })));
    expect(await screen.findByText('Saved Boss Bat (Custom), a copy for this campaign.')).toBeInTheDocument();
    expect(api.updateCreature).not.toHaveBeenCalled();
    expect(api.duplicateCreature).not.toHaveBeenCalled();
  });
});

describe('the fold with the traits and actions', () => {
  const fold = () => screen.getByRole('button', { name: /^Traits, actions and more/ });

  it('is open on a new creature', async () => {
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Boss Bat');
    await userEvent.click(screen.getByRole('button', { name: 'New creature' }));
    expect(fold()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Add action' })).toBeInTheDocument();
  });

  it('is closed on one being edited', async () => {
    render(<CreatureLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Boss Bat');
    await userEvent.click(row(false));
    await pick('Edit');
    expect(fold()).toHaveAttribute('aria-expanded', 'false');
  });
});
