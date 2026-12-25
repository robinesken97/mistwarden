/**
 * Campaign Info names your role as the Members tab does: GM, Player and
 * Spectator. It printed the stored `PLAYER` and `SPECTATOR`, and the GM's
 * stored value.
 */

import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';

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
  [CampaignRole.GM, CAMPAIGN_ROLE_SHORT[CampaignRole.GM]],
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
