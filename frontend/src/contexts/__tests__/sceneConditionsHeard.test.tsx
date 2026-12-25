// Added for Mistwarden on 2026-12-25.
/** The map on screen takes a scene's changed conditions, so what is read off it (an attack's preview) is not stale. */

import { it, expect, vi } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

vi.mock('@/services/campaign.service', () => ({
  default: { getCampaign: vi.fn().mockResolvedValue({ id: 'c1', name: 'Scenes', status: 'ACTIVE', currentMapId: 'm1', maps: [], memberships: [{ userId: 'me', role: 'GM' }] }) },
}));
const getMap = vi.hoisted(() => vi.fn().mockResolvedValue({ map: { id: 'm1', tokens: [], sceneConditions: [] }, spiritVisible: false }));
vi.mock('@/services/api', () => ({ default: { getMap, pingSession: vi.fn() }, api: { getMap, pingSession: vi.fn() } }));
const socketOn = vi.hoisted(() => vi.fn());
vi.mock('@/services/socket', () => ({
  default: {
    onCharacterHpUpdated: vi.fn(), onDiceRolled: vi.fn(), onGmTransferred: vi.fn(), onMemberRoleChanged: vi.fn(),
    on: socketOn, off: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), getSocket: vi.fn().mockReturnValue(null),
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

import { CampaignProvider, useCampaign } from '../CampaignContext';

let latest: ReturnType<typeof useCampaign> | null = null;
function Probe() {
  latest = useCampaign();
  return null;
}

it('takes the list the DM is sent for the map on screen, and no other map\'s', async () => {
  render(
    <MemoryRouter initialEntries={['/campaigns/c1']}>
      <Routes><Route path="/campaigns/:id" element={<CampaignProvider><Probe /></CampaignProvider>} /></Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(latest?.viewedMap?.id).toBe('m1'));
  const handler = socketOn.mock.calls.filter(([event]) => event === 'map:scene:updated').pop()![1] as (d: unknown) => void;
  const rain = [{ id: 'r', label: 'Heavy rain', effects: ['sightPerceptionDisadvantage'] }];
  act(() => handler({ mapId: 'other', sceneConditions: rain }));
  expect(latest!.viewedMap!.sceneConditions).toEqual([]);
  act(() => handler({ mapId: 'm1', sceneConditions: rain }));
  expect(latest!.viewedMap!.sceneConditions).toEqual(rain);
});
