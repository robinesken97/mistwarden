/** The number on the dashboard's shield is asked for every minute, so it asks for the count alone and never for the statistics. */

import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({ getPendingApprovals: vi.fn(async () => ({ count: 2 })), getAdminStats: vi.fn() }));
vi.mock('@/services/api', () => ({ default: api, api }));

import AdminShield from '@/components/dashboard/AdminShield';

it('shows the count the small request answers', async () => {
  render(<QueryClientProvider client={new QueryClient()}><AdminShield onOpen={() => undefined} /></QueryClientProvider>);
  expect(await screen.findByRole('button', { name: 'Go to Admin Panel. 2 accounts wait for approval.' })).toBeTruthy();
  expect(api.getPendingApprovals).toHaveBeenCalledTimes(1);
  expect(api.getAdminStats).not.toHaveBeenCalled();
});
