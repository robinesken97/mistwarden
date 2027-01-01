/**
 * What the sign-in pages carry from one to the next: the page that asked for
 * a sign-in, through Create account and back, and an invited account's email
 * from the page where its password was chosen. And the server's own address,
 * which leads to one of them.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

const auth = vi.fn();
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth() }));
const api = vi.hoisted(() => ({ getRegistrationStatus: vi.fn(), checkSetupStatus: vi.fn(), resetPassword: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import HomePage from '../../HomePage';
import LoginPage from '../LoginPage';
import RegisterPage from '../RegisterPage';
import ResetPasswordPage from '../ResetPasswordPage';

const NEXT = '?next=%2Fcampaigns%2Fabc';

function At() {
  const { pathname, search } = useLocation();
  return <output data-testid="at">{pathname}{search}</output>;
}
function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/auth/login" element={<LoginPage />} />
        <Route path="/auth/register" element={<RegisterPage />} />
        <Route path="/accept-invite" element={<ResetPasswordPage invite />} />
        <Route path="*" element={null} />
      </Routes>
      <At />
    </MemoryRouter>,
  );
}
const at = () => screen.getByTestId('at').textContent;

beforeEach(() => {
  auth.mockReturnValue({ authenticated: false, mfaPending: false, login: vi.fn(), register: vi.fn() });
  api.getRegistrationStatus.mockResolvedValue({ allowRegistration: true });
  api.checkSetupStatus.mockResolvedValue({ needsSetup: false });
});

describe('the page that asked for a sign-in', () => {
  it('goes along to Create account and back', async () => {
    renderAt(`/auth/login${NEXT}`);
    fireEvent.click(await screen.findByRole('link', { name: 'Create account' }));
    expect(at()).toBe(`/auth/register${NEXT}`);
    fireEvent.click(screen.getByRole('link', { name: /Already have an account/ }));
    expect(at()).toBe(`/auth/login${NEXT}`);
  });

  it('opens once the account is made', () => {
    auth.mockReturnValue({ authenticated: true });
    renderAt(`/auth/register${NEXT}`);
    expect(at()).toBe('/campaigns/abc');
  });

  it('is not followed to another site', () => {
    auth.mockReturnValue({ authenticated: true });
    renderAt('/auth/register?next=%2F%2Felsewhere.example');
    expect(at()).toBe('/dashboard');
  });
});

describe('an invited account', () => {
  async function choosePassword(email?: string) {
    api.resetPassword.mockResolvedValue({ message: 'ok', email });
    renderAt('/accept-invite?token=t');
    for (const label of ['New password', 'Confirm new password']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'Lantern-Bright-42!' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Sign in' }));
  }

  it('finds its email filled in on the sign-in page, and not in the address', async () => {
    await choosePassword('nia@example.test');
    expect(screen.getByLabelText('Email')).toHaveValue('nia@example.test');
    expect(at()).toBe('/auth/login');
  });

  it('types it where the server does not say it', async () => {
    await choosePassword();
    expect(screen.getByLabelText('Email')).toHaveValue('');
  });
});

describe("the server's address", () => {
  it('opens the sign-in page signed out', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('opens the sign-in page when the setup check gets no answer', async () => {
    api.checkSetupStatus.mockRejectedValue(new Error('down'));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('opens the setup wizard on a new install', async () => {
    api.checkSetupStatus.mockResolvedValue({ needsSetup: true });
    renderAt('/');
    await vi.waitFor(() => expect(at()).toBe('/setup'));
  });

  it('opens the dashboard signed in', () => {
    auth.mockReturnValue({ authenticated: true });
    renderAt('/');
    expect(at()).toBe('/dashboard');
  });
});
