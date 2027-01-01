/** The profile opened from a table's ⋯ leads back to that table; else to the dashboard. */

import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', email: 'sam@example.test', displayName: 'Sam', platformRole: 'USER' }, logout: vi.fn() }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ appearance: null, applyUserPreferences: vi.fn() }) }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => {
  const client = { getUserPreferences: vi.fn(async () => ({})) };
  return { api: client, default: client };
});
vi.mock('@/services/profile.service', () => ({ profileService: {} }));

import ProfilePage from '../ProfilePage';

it.each([
  [{ table: '/campaigns/abc' }, 'Campaign', 'The table'],
  [null, 'Dashboard', 'The dashboard'],
  [{ table: 'https://elsewhere.example' }, 'Dashboard', 'The dashboard'],
])('with %j goes back to %s', (state, label, page) => {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/profile', state }]}>
      <Routes>
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/campaigns/abc" element={<p>The table</p>} />
        <Route path="/dashboard" element={<p>The dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText('On this device.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: `Back to ${label}` }));
  expect(screen.getByText(page)).toBeInTheDocument();
});
