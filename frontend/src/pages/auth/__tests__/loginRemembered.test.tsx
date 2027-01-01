/** "Remember me" is on until someone switches it off: a player left to find it was signed out after an hour. */
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const login = vi.hoisted(() => vi.fn(async () => ({ requiresMfa: false })));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false, authenticated: false, mfaPending: false, login }) }));
vi.mock('@/services/api', () => ({ api: { getRegistrationStatus: vi.fn().mockResolvedValue({ allowRegistration: true }) } }));

import LoginPage from '../LoginPage';

it.each([true, false])('signs in with Remember me %s', async (remember) => {
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  const box = screen.getByLabelText(/Remember me/);
  expect(box).toBeChecked();
  if (!remember) fireEvent.click(box);
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'ann@example.test' } });
  fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'not-a-real-one' } });
  fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));
  await waitFor(() => expect(login).toHaveBeenCalledWith('ann@example.test', 'not-a-real-one', remember));
  login.mockClear();
});
