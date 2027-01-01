// Added for Mistwarden on 2027-01-01.
/** The character chooser after joining by an invitation link. */

import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
const refreshCampaign = vi.fn();
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ refreshCampaign }) }));
vi.mock('@/services/api', () => { const api = { listCharacters: vi.fn() }; return { api, default: api }; });
vi.mock('@/services/character.service', () => ({ default: { assignCharacter: vi.fn() } }));
const navigate = vi.fn();
vi.mock('react-router', async (actual) => ({ ...(await actual<typeof import('react-router')>()), useNavigate: () => navigate }));

import { api } from '@/services/api';
import characterService from '@/services/character.service';
import { queryClient } from '@/lib/queryClient';
import FirstCharacter from '../FirstCharacter';

const campaign = (over: object = {}) => ({ id: 'c1', name: 'Road', gameSystem: 'FIFTH_EDITION', characters: [], ...over }) as never;
const character = (id: string, name: string, over: object = {}) => ({ id, name, userId: 'u1', campaignId: null, gameSystem: 'FIFTH_EDITION', classes: [], ...over });
const list = (...characters: object[]) => vi.mocked(api.listCharacters).mockResolvedValue({ characters } as never);
const show = (of: never, onDone = vi.fn()) => {
  render(<QueryClientProvider client={queryClient}><FirstCharacter campaign={of} onDone={onDone} /></QueryClientProvider>);
  return onDone;
};

beforeEach(() => { vi.clearAllMocks(); queryClient.clear(); });

it('brings one of the player\'s own that fits and is free', async () => {
  list(character('a', 'Arlo'), character('b', 'Busy', { campaignId: 'c9' }), character('d', 'Other', { gameSystem: 'HORROR_D100' }));
  vi.mocked(characterService.assignCharacter).mockResolvedValue({ name: 'Arlo' } as never);
  const onDone = show(campaign());
  expect(await screen.findByRole('radio', { name: /Arlo/ })).toBeTruthy();
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Bring' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(characterService.assignCharacter).toHaveBeenCalledWith('a', 'c1');
  expect(refreshCampaign).toHaveBeenCalled();
});

const NEW_ONE = ['/characters', { state: { create: true, table: 'c1' } }];

it('goes on to a new character for the campaign when that is picked', async () => {
  list(character('a', 'Arlo'));
  show(campaign());
  fireEvent.click(await screen.findByRole('radio', { name: /New character/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(navigate).toHaveBeenCalledWith(...NEW_ONE);
});

it('goes there at once when none of theirs fits the campaign', async () => {
  list(character('d', 'Other', { gameSystem: 'HORROR_D100' }));
  show(campaign());
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(...NEW_ONE));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens nothing for a player who has a character here', () => {
  list(character('a', 'Arlo'));
  show(campaign({ characters: [{ id: 'x', userId: 'u1' }] }));
  expect(api.listCharacters).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});
