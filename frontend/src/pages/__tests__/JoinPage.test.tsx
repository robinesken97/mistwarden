// Added for Mistwarden on 2027-01-01.
/** What an invitation link opens: for somebody signed in, and for somebody who is not. */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';

const auth = vi.fn();
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth() }));
vi.mock('@/services/api', () => {
  const api = { openInviteLink: vi.fn(), joinByInviteLink: vi.fn(), listCharacters: vi.fn(), getPendingInvitations: vi.fn(), getRegistrationStatus: vi.fn().mockResolvedValue({ allowRegistration: false }) };
  return { api, default: api };
});

import { api } from '@/services/api';
import JoinPage from '@/pages/auth/JoinPage';
import { forgetInvite, forgetWaiting, heldInvite, holdInvite, inviteTokenIn } from '@/utils/inviteLink';

const mocked = vi.mocked(api);
const TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
const OPENED = { campaignName: 'The Lantern Road', gmName: 'Ilse', memberOf: null, canCreateAccount: true, needsApproval: false };
const register = vi.fn();
const signedOut = { user: null, loading: false, authenticated: false, mfaPending: false, mustChangePassword: false, serverUnreachable: false, login: vi.fn(), logout: vi.fn().mockResolvedValue(undefined), register };
const signedIn = { ...signedOut, authenticated: true, user: { id: 'u1', displayName: 'Ann' } };
const answer = (status: number, message: string) => Object.assign(new Error(String(status)), { isAxiosError: true, response: { status, data: { message } } });

function Where() {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  return <><p data-testid="where">{pathname}{search}{hash} {JSON.stringify(state)}</p><button onClick={() => navigate(-1)}>Browser back</button></>;
}
const tree = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Where />
    <Routes><Route path="/join" element={<JoinPage />} /><Route path="*" element={<p>elsewhere</p>} /></Routes>
  </MemoryRouter>
);
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  forgetInvite();
  forgetWaiting();
  auth.mockReturnValue(signedOut);
  mocked.openInviteLink.mockResolvedValue(OPENED);
  mocked.joinByInviteLink.mockResolvedValue({ campaignId: 'c1', joined: true });
  mocked.listCharacters.mockResolvedValue({ characters: [] } as never);
  mocked.getPendingInvitations.mockResolvedValue([]);
});

it('takes the token out of the address at once', async () => {
  render(tree(`/join#${TOKEN}`));
  await screen.findByText('The Lantern Road');
  expect(where()).toBe('/join null');
  expect(mocked.openInviteLink).toHaveBeenCalledWith(TOKEN);
  expect(heldInvite()).toEqual({ token: TOKEN, joining: false });
  expect(inviteTokenIn('#main-content')).toBeNull();
});

describe('signed in', () => {
  beforeEach(() => auth.mockReturnValue(signedIn));

  it('names the campaign and the DM, and joins with one press, where one of their characters is chosen', async () => {
    mocked.listCharacters.mockResolvedValue({ characters: [{ id: 'x', campaignId: null }] } as never);
    render(tree(`/join#${TOKEN}`));
    expect(await screen.findByText('DM: Ilse')).toBeTruthy();
    expect(mocked.joinByInviteLink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Join campaign' }));
    await waitFor(() => expect(where()).toBe('/campaigns/c1 {"chooseCharacter":true}'));
    expect(mocked.joinByInviteLink).toHaveBeenCalledWith(TOKEN);
    expect(heldInvite()).toBeNull();
  });

  it('opens the campaign for a member', async () => {
    mocked.openInviteLink.mockResolvedValue({ ...OPENED, memberOf: 'c1' });
    render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Open campaign' }));
    await waitFor(() => expect(where()).toBe('/campaigns/c1 null'));
    expect(mocked.joinByInviteLink).not.toHaveBeenCalled();
  });

  it('says a link does not work and forgets it', async () => {
    mocked.openInviteLink.mockRejectedValue(answer(404, 'This invitation link does not work. Ask your DM for a new one.'));
    render(tree(`/join#${TOKEN}`));
    expect((await screen.findByRole('alert')).textContent).toContain('does not work');
    expect(screen.queryByRole('button', { name: /Join|Try again/ })).toBeNull();
    expect(heldInvite()).toBeNull();
  });

  it('offers the sign-in beside a dead link, for somebody whose account came by it', async () => {
    auth.mockReturnValue(signedOut);
    mocked.openInviteLink.mockRejectedValue(answer(404, 'This invitation link does not work. Ask your DM for a new one.'));
    render(tree(`/join#${TOKEN}`));
    expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe('/auth/login');
  });

  it('says that an invitation waits on the dashboard, where one does', async () => {
    mocked.openInviteLink.mockRejectedValue(answer(404, 'This invitation link does not work. Ask your DM for a new one.'));
    mocked.getPendingInvitations.mockResolvedValue([{ id: 'i1' }] as never);
    render(tree(`/join#${TOKEN}`));
    expect(await screen.findByText('An invitation is waiting for you on your dashboard.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toBeTruthy();
  });

  it('keeps the link when the server only could not answer, and tries again', async () => {
    mocked.openInviteLink.mockRejectedValueOnce(answer(429, 'Too many, try again later'));
    render(tree(`/join#${TOKEN}`));
    expect((await screen.findByRole('alert')).textContent).toBe('Too many, try again later');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Join campaign' })).toBeTruthy();
  });
});

describe('another account', () => {
  it('signs out and comes back to the same link', async () => {
    const logout = vi.fn().mockResolvedValue(undefined);
    auth.mockReturnValue({ ...signedIn, logout });
    const view = render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: /Not you\? ?Use another account/ }));
    await waitFor(() => expect(logout).toHaveBeenCalled());
    auth.mockReturnValue(signedOut);
    view.rerender(tree(`/join#${TOKEN}`));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByText('The Lantern Road')).toBeTruthy();
    expect(heldInvite()).toEqual({ token: TOKEN, joining: false });
    expect(mocked.joinByInviteLink).not.toHaveBeenCalled();
  });
});

it('a used link behind the Back button leads somebody signed in to the dashboard', () => {
  auth.mockReturnValue(signedIn);
  render(tree('/join'));
  expect(where()).toBe('/dashboard null');
});

describe('not signed in', () => {
  it('Back leads from either form to the first page, and what was typed is still there, but no password', async () => {
    render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Ann' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ann@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Lantern-Road-12' } });
    // To the other form and back in one step: it took the first one's place.
    fireEvent.click(screen.getByRole('button', { name: 'Already have an account? Sign in' }));
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ann@example.test');
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    expect((screen.getByLabelText('Display name') as HTMLInputElement).value).toBe('Ann');
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ann@example.test');
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
  });

  it('signing in from the page ends in the campaign without another press', async () => {
    const view = render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('button', { name: 'Sign in and join' })).toBeTruthy();
    auth.mockReturnValue(signedIn);
    view.rerender(tree(`/join#${TOKEN}`));
    // Without a character of their own, a new one for the campaign comes next.
    await waitFor(() => expect(where()).toBe('/characters {"create":true,"table":"c1"}'));
    expect(mocked.joinByInviteLink).toHaveBeenCalledTimes(1);
  });

  it('somebody already in the campaign who signs in is taken to the table', async () => {
    mocked.joinByInviteLink.mockResolvedValue({ campaignId: 'c1', joined: false });
    const view = render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    auth.mockReturnValue(signedIn);
    view.rerender(tree(`/join#${TOKEN}`));
    await waitFor(() => expect(where()).toBe('/campaigns/c1 null'));
  });

  it('an account made here goes on to a new character', async () => {
    mocked.joinByInviteLink.mockResolvedValue({ campaignId: 'c1', joined: false });
    const view = render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    auth.mockReturnValue(signedIn);
    view.rerender(tree(`/join#${TOKEN}`));
    await waitFor(() => expect(where()).toBe('/characters {"create":true,"table":"c1"}'));
  });

  it('goes through the two-factor step and back', async () => {
    holdInvite({ token: TOKEN, joining: true });
    auth.mockReturnValue({ ...signedOut, mfaPending: true });
    render(tree('/join'));
    expect(where()).toBe('/auth/mfa-verify?next=%2Fjoin null');
  });

  it('sends the link with a new account', async () => {
    register.mockResolvedValue({ pendingApproval: true });
    const view = render(tree(`/join#${TOKEN}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    for (const [label, value] of [['Display name', 'Ann'], ['Email', 'ann@example.test'], ['Password', 'Lantern-Road-12'], ['Confirm password', 'Lantern-Road-12']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Create account and join' }));
    // Where an administrator approves accounts, the page says the place is kept.
    expect(await screen.findByText(/has to approve your account\. Then sign in here\./)).toBeTruthy();
    expect(screen.getByText(/Your place in/)).toBeTruthy();
    expect(register).toHaveBeenCalledWith('ann@example.test', 'Lantern-Road-12', 'Ann', TOKEN);
    expect(heldInvite()).toBeNull();

    // A reload says the same, with the way to sign in, and the tab keeps neither the link nor the address.
    view.unmount();
    render(tree('/join'));
    expect(screen.getByText(/has to approve your account\. Then sign in here\./)).toBeTruthy();
    expect(screen.getByText('The Lantern Road')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to sign in' }).getAttribute('href')).toBe('/auth/login');
    const kept = JSON.stringify({ ...sessionStorage });
    expect(kept).not.toContain(TOKEN);
    expect(kept).not.toContain('ann@');
  });

  it('offers no account where the server makes none', async () => {
    mocked.openInviteLink.mockResolvedValue({ ...OPENED, canCreateAccount: false });
    render(tree(`/join#${TOKEN}`));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
  });

  it('says a page without a link is no invitation', () => {
    render(tree('/join'));
    expect(screen.getByRole('alert').textContent).toContain('does not work');
    expect(mocked.openInviteLink).not.toHaveBeenCalled();
  });
});
