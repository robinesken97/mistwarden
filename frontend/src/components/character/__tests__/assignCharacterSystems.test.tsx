// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * Which campaigns Assign to Campaign offers a character: those the server
 * lets it join, a character with a system only a campaign with the same one,
 * a Flexible character only a campaign with none. A campaign stored with a
 * system this build does not have, such as the value of one the app no
 * longer supports, takes characters as one with none.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AssignCharacterModal from '../AssignCharacterModal';
import type { Campaign, CharacterSummary, GameSystem } from '@/types';

const listCampaigns = vi.fn();
vi.mock('@/services/api', () => {
  const api = { listCampaigns: () => listCampaigns() };
  return { default: api, api };
});

const flexible: CharacterSummary = {
  id: 'char-1', userId: 'user-1', campaignId: null, gameSystem: null, name: 'Wanderer', tokenImageUrl: null,
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
};

beforeEach(() => {
  listCampaigns.mockReset().mockResolvedValue({
    campaigns: [
      { id: 'camp-typed', name: 'Typed Table', gameSystem: 'FIFTH_EDITION' },
      { id: 'camp-none', name: 'Open Table', gameSystem: null },
      { id: 'camp-old', name: 'Old Table', gameSystem: 'SOMETHING_ELSE' as GameSystem },
    ],
  });
});

it('offers a Flexible character a campaign of a system this build does not have, as one with none', async () => {
  render(<AssignCharacterModal isOpen character={flexible} onClose={vi.fn()} onConfirm={vi.fn()} />);

  expect(await screen.findByText('Open Table')).toBeTruthy();
  expect(screen.getByText('Old Table')).toBeTruthy();
  expect(screen.queryByText('Typed Table')).toBeNull();
});

it('names each campaign for a screen reader by its name and description, and shows no system badge', async () => {
  listCampaigns.mockResolvedValue({ campaigns: [{ id: 'camp-open', name: 'Open Table', description: 'Drop-in games', gameSystem: null }] });
  render(<AssignCharacterModal isOpen character={flexible} onClose={vi.fn()} onConfirm={vi.fn()} />);
  const radio = await screen.findByRole('radio', { name: /Open Table/ });
  expect(radio).toHaveAccessibleName(/Open Table.*Drop-in games/);
  expect(radio).not.toHaveAccessibleName(/Flexible/);
});

it('starts a campaign row\'s second line with who runs it, then the description; a campaign with neither has no line', async () => {
  listCampaigns.mockResolvedValue({ campaigns: [
    { id: 'camp-a', name: 'Open Table', description: 'Drop-in games', gameSystem: null, memberships: [{ role: 'PLAYER', user: { displayName: 'Mirel' } }, { role: 'GM', user: { displayName: 'Arlo' } }] },
    { id: 'camp-b', name: 'Bare Table', description: null, gameSystem: null, memberships: [] },
  ] });
  render(<AssignCharacterModal isOpen character={flexible} onClose={vi.fn()} onConfirm={vi.fn()} />);
  const parts = (await screen.findByText('Open Table')).closest('label')!.querySelectorAll('.library-row-parts > span');
  expect([...parts].map((p) => p.textContent)).toEqual(['DM: Arlo', 'Drop-in games']);
  expect(screen.getByText('Bare Table').closest('label')!.querySelector('.row-line')).toBeNull();
});

it('says what the character is and where, marks the chosen row alone with a check, and assigns it', async () => {
  const onConfirm = vi.fn(async () => {});
  const character = { ...flexible, gameSystem: 'FIFTH_EDITION' as GameSystem, campaignId: 'camp-typed' };
  listCampaigns.mockResolvedValue({ campaigns: [{ id: 'camp-typed', name: 'Typed Table', gameSystem: 'FIFTH_EDITION' }, { id: 'camp-other', name: 'Other Table', gameSystem: 'FIFTH_EDITION' }] });
  render(<AssignCharacterModal isOpen character={character} currentCampaign={{ id: 'camp-typed', name: 'Typed Table' } as Campaign} onClose={vi.fn()} onConfirm={onConfirm} />);
  expect(await screen.findByText('Only campaigns that use 5E.')).toBeInTheDocument();
  expect(screen.getByText('Currently in Typed Table')).toBeInTheDocument();
  const checks = () => [...document.querySelectorAll('.lucide-check')].map((c) => c.closest('label')?.querySelector('.row-title')?.textContent);
  expect(checks()).toEqual(['Typed Table']);
  fireEvent.click(screen.getByRole('radio', { name: /Other Table/ }));
  expect(checks()).toEqual(['Other Table']);
  fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
  await waitFor(() => expect(onConfirm).toHaveBeenCalledWith('char-1', 'camp-other'));
});

it('takes the character out of any campaign, and says a refusal over the buttons', async () => {
  const onConfirm = vi.fn(async () => { throw new Error('The server refused it.'); });
  const onClose = vi.fn();
  render(<AssignCharacterModal isOpen character={{ ...flexible, campaignId: 'camp-none' }} currentCampaign={{ id: 'camp-none', name: 'Open Table' } as Campaign} onClose={onClose} onConfirm={onConfirm} />);
  fireEvent.click(await screen.findByRole('radio', { name: /Unassigned.*Remove the character from any campaign\./ }));
  fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(onConfirm).toHaveBeenCalledWith('char-1', null);
  expect(onClose).not.toHaveBeenCalled();
});
