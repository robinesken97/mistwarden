// Added for Mistwarden on 2026-12-25: what a row of My Characters offers, and the picture in its ring.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import CharactersPage from '../CharactersPage';

const dates = { updatedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' };
const tide = { id: 'c1', name: 'Tide', ownerId: 'dm', userRole: 'SPECTATOR', memberships: [{ userId: 'u1', role: 'SPECTATOR' }] };
const list = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', platformRole: 'USER' }, logout: vi.fn() }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '' }) }));
vi.mock('@/services/character.service', () => ({ default: { getCharacters: () => Promise.resolve(list.rows) } }));
vi.mock('@/services/campaign.service', () => ({ default: { getCampaigns: () => Promise.resolve([tide]) } }));
vi.mock('@/hooks/useAssetFraming', () => ({ useAssetFraming: (src: string | null) => (src === '/face.png' ? { x: 0.2, y: 0.1, zoom: 2 } : undefined) }));

it('cuts the portrait as its framing says, leaves Edit out for a spectator and Print for a sheet without a print view', async () => {
  list.rows = [
    { id: 'a', userId: 'u1', name: 'Aldra', gameSystem: 'FIFTH_EDITION', campaignId: null, campaign: null, tokenImageUrl: '/face.png', ...dates },
    { id: 'b', userId: 'u1', name: 'Bren', gameSystem: 'FANTASY_D20', campaignId: 'c1', campaign: tide, tokenImageUrl: null, ...dates },
  ];
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CharactersPage /></MemoryRouter></QueryClientProvider>);
  await screen.findByText('Aldra');
  expect(document.querySelector('img[src="/face.png"]')).toHaveAttribute('style');
  // The row itself opens the sheet: no second button does the same.
  expect(screen.queryByRole('button', { name: /^Play/ })).toBeNull();
  const labels = async (name: string) => {
    await userEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem').map((i) => i.textContent);
    await userEvent.keyboard('{Escape}');
    return items;
  };
  expect(await labels('Aldra')).toEqual(expect.arrayContaining(['Edit', 'Print']));
  const bren = await labels('Bren');
  expect(bren).not.toContain('Edit');
  expect(bren).not.toContain('Print');
});
