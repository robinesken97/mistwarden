/**
 * Campaign Info names your role as the Members tab does: GM, Player and
 * Spectator. It printed the stored `PLAYER` and `SPECTATOR`, and the GM's
 * stored value.
 */

import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CampaignRole } from '@/types';

const context = vi.hoisted((): { userRole: CampaignRole | null } => ({ userRole: null }));

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', name: 'The Sunken Crown', status: 'ACTIVE', memberships: [], createdAt: '2026-10-01T00:00:00.000Z' },
    userRole: context.userRole,
  }),
}));
vi.mock('../LeaveCampaign', () => ({ default: () => null }));
vi.mock('../InvitePlayerModal', () => ({ default: () => null }));

import CampaignInfo from '../CampaignInfo';

it.each([
  [CampaignRole.GM, 'Dungeon Master'],
  [CampaignRole.PLAYER, 'Player'],
  [CampaignRole.SPECTATOR, 'Spectator'],
])('names the role %s as %s', (role, label) => {
  context.userRole = role;
  render(<CampaignInfo onLeft={vi.fn()} />);
  const row = screen.getByText('Your role').closest('.row');
  expect(row?.querySelector('.row-trail')?.textContent).toBe(label);
});

it('names the person running the game as the DM', () => {
  context.userRole = CampaignRole.PLAYER;
  render(<CampaignInfo onLeft={vi.fn()} />);
  expect(screen.getByText(/^DM$/)).toBeTruthy();
});

it('draws no pill for roleLook plain, and a pill lowered by its x-height offset for x', () => {
  context.userRole = CampaignRole.GM;
  const { rerender } = render(<CampaignInfo onLeft={vi.fn()} roleLook="plain" />);
  expect(screen.getByText('Dungeon Master').closest('.rounded-full')).toBeNull();
  rerender(<CampaignInfo onLeft={vi.fn()} roleLook="x" />);
  const pill = screen.getByText('Dungeon Master').parentElement as HTMLElement;
  expect(pill.className).toContain('-mb-[calc(1cap-1ex)]');
  expect(screen.getByText('Dungeon Master').className).toContain('ex_alphabetic');
});
