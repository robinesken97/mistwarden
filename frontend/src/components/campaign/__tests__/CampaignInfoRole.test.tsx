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

it('draws no pill for roleLook plain, and a capital-trimmed pill otherwise', () => {
  context.userRole = CampaignRole.GM;
  const { rerender } = render(<CampaignInfo onLeft={vi.fn()} roleLook="plain" />);
  expect(screen.getByText('Dungeon Master').closest('.rounded-full')).toBeNull();
  rerender(<CampaignInfo onLeft={vi.fn()} />);
  expect(screen.getByText('Dungeon Master').closest('.rounded-full')).not.toBeNull();
  expect(screen.getByText('Dungeon Master').className).toContain('cap_alphabetic');
});

it('gives the plain role the same full ink as the values above, and lowers only the pill-baseline pill', () => {
  context.userRole = CampaignRole.GM;
  const { rerender } = render(<CampaignInfo onLeft={vi.fn()} roleLook="plain" />);
  expect(screen.getByText('Dungeon Master').className).toContain('text-ink');
  expect(screen.getByText('Dungeon Master').className).not.toContain('text-ink-muted');
  rerender(<CampaignInfo onLeft={vi.fn()} roleLook="pill-baseline" />);
  expect(screen.getByText('Dungeon Master').closest('.rounded-full')?.className).toContain('translate-y-');
  rerender(<CampaignInfo onLeft={vi.fn()} />);
  expect(screen.getByText('Dungeon Master').closest('.rounded-full')?.className).not.toContain('translate-y-');
});

it('raises the pill by its top margin for pill-up1 and pill-up2 and leaves the transform alone', () => {
  context.userRole = CampaignRole.GM;
  const { rerender } = render(<CampaignInfo onLeft={vi.fn()} roleLook="pill-up1" />);
  const pill = () => screen.getByText('Dungeon Master').closest('.rounded-full')?.className ?? '';
  expect(pill()).toContain('-mt-0.5');
  rerender(<CampaignInfo onLeft={vi.fn()} roleLook="pill-up2" />);
  expect(pill()).toContain('-mt-1');
  expect(pill()).not.toContain('translate-y-');
});
