/**
 * The vibe tracker's period buttons are only offered while the tracker is
 * on. With it off but periods configured, the GM used to see the buttons
 * anyway, and clicking one only produced a refused request; the panel now
 * says the tracker is off and how to turn it on. The server treats missing
 * `enabled` as on, so the buttons stay for settings saved before the flag
 * existed. The row that opens the editor names what it does.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Campaign, CampaignRole } from '@/types';

const mockState: {
  campaign: Partial<Campaign>;
  userRole: CampaignRole;
  currentVibe: string | null;
} = {
  campaign: {},
  userRole: 'GM' as CampaignRole,
  currentVibe: null,
};

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: mockState.campaign,
    userRole: mockState.userRole,
    currentVibe: mockState.currentVibe,
  }),
}));

const emitVibeUpdate = vi.fn();
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emitVibeUpdate } }),
}));

import VibeTracker from '../VibeTracker';

const day = { name: 'Day', hue: '#FF9966', filter: 'none' };

describe('VibeTracker while the tracker is off', () => {
  beforeEach(() => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: false, periods: [day] } };
    mockState.userRole = 'GM' as CampaignRole;
    mockState.currentVibe = null;
  });

  it('offers no period buttons and tells the DM how to turn it on', () => {
    render(<VibeTracker />);
    expect(screen.queryByRole('radio', { name: 'Day' })).toBeNull();
    expect(screen.getByText(/Time of Day is off/i)).toBeTruthy();
  });

  it('says nothing extra to a player', () => {
    mockState.userRole = 'PLAYER' as CampaignRole;
    render(<VibeTracker />);
    expect(screen.queryByRole('radio', { name: 'Day' })).toBeNull();
    expect(screen.queryByText(/Time of Day is off/i)).toBeNull();
  });

  it('offers the buttons when the tracker is on', () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day] } };
    render(<VibeTracker />);
    expect(screen.getByRole('radio', { name: 'Day' })).toBeTruthy();
  });

  it('treats settings without the flag as on, like the server', () => {
    mockState.campaign = { id: 'c1', vibeSettings: { periods: [day] } };
    render(<VibeTracker />);
    expect(screen.getByRole('radio', { name: 'Day' })).toBeTruthy();
  });
});

describe('VibeTracker periods', () => {
  const periods = ['dawn', 'day', 'dusk', 'night', 'Witching hour', 'Eclipse'].map((name) => ({ name, hue: '#FF9966', filter: 'none' }));
  beforeEach(() => {
    emitVibeUpdate.mockClear();
    mockState.userRole = 'GM' as CampaignRole;
    mockState.currentVibe = 'day';
  });

  it('are segments up to five, and a press sets the period', () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: periods.slice(0, 5) } };
    render(<VibeTracker />);
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByRole('radio', { name: 'day' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'dusk' }));
    expect(emitVibeUpdate).toHaveBeenCalledWith({ period: 'dusk' });
  });

  it('are one select from six on', () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods } };
    render(<VibeTracker />);
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.change(document.querySelector('select')!, { target: { value: 'Eclipse' } });
    expect(emitVibeUpdate).toHaveBeenCalledWith({ period: 'Eclipse' });
  });

  it('are edited from the row under them', () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day] } };
    render(<VibeTracker />);
    expect(screen.getByRole('button', { name: 'Edit times of day' })).toHaveAttribute('aria-haspopup', 'dialog');
  });
});
