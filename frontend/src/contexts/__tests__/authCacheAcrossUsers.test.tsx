/**
 * What one account loaded is not shown to the next one to sign in.
 *
 * The lists the pages fetch (campaigns, characters, invitations) are cached
 * under keys that name no user, and the cache outlives signing out. So on a
 * shared computer the next person to sign in in the same tab was shown the
 * previous person's campaigns, characters and invitations, for 30 seconds
 * with no refetch at all. Signing out now empties the cache, and so does a
 * sign-in as a different account.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from '../AuthContext';
import { ToastProvider, useToastStack } from '../ToastContext';
import { queryClient } from '@/lib/queryClient';
import { queryKeys } from '@/hooks/queries';
import type { User } from '@/types/user.types';
import { PlatformRole } from '@/types';

const getCurrentUser = vi.fn();
const login = vi.fn();
const logout = vi.fn();

vi.mock('@/services/auth.service', () => ({
  authService: {
    getCurrentUser: (...args: never[]) => getCurrentUser(...args),
    login: (...args: never[]) => login(...args),
    logout: (...args: never[]) => logout(...args),
    register: vi.fn(),
  },
}));

const person = (id: string): User => ({
  id,
  email: `${id}@example.test`,
  displayName: id,
  platformRole: PlatformRole.USER,
  globalAssetManager: false,
  templateEditor: false,
  mfaEnabled: false,
  mustChangePassword: false,
  avatarUrl: null,
  bio: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
});

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

function cacheAlicesLists() {
  queryClient.setQueryData(queryKeys.campaigns, [{ id: 'alice-campaign', name: "Alice's table" }]);
  queryClient.setQueryData(queryKeys.characters, [{ id: 'alice-hero', name: 'Alice the Bold' }]);
  queryClient.setQueryData(queryKeys.pendingInvitations, [{ id: 'invite-for-alice' }]);
}

beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  logout.mockResolvedValue(undefined);
});

describe('the cached lists', () => {
  it('are emptied when the user signs out', async () => {
    getCurrentUser.mockResolvedValue(person('alice'));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.authenticated).toBe(true));
    cacheAlicesLists();

    await act(async () => { await result.current.logout(); });

    expect(queryClient.getQueryData(queryKeys.campaigns)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.characters)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.pendingInvitations)).toBeUndefined();
  });

  it('are emptied when a different account signs in', async () => {
    getCurrentUser.mockResolvedValue(person('alice'));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.authenticated).toBe(true));
    cacheAlicesLists();

    login.mockResolvedValue({ message: 'Login successful', user: person('bob'), mustChangePassword: false });
    await act(async () => { await result.current.login('bob@example.test', 'Another1!Password'); });

    expect(result.current.user?.id).toBe('bob');
    expect(queryClient.getQueryData(queryKeys.campaigns)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.characters)).toBeUndefined();
  });

  it('are kept when the same account signs in again', async () => {
    getCurrentUser.mockResolvedValue(person('alice'));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.authenticated).toBe(true));
    cacheAlicesLists();

    login.mockResolvedValue({ message: 'Login successful', user: person('alice'), mustChangePassword: false });
    await act(async () => { await result.current.login('alice@example.test', 'Another1!Password'); });

    expect(queryClient.getQueryData(queryKeys.campaigns)).toEqual([{ id: 'alice-campaign', name: "Alice's table" }]);
  });
});

/** An Undo holds the sheet of the person it was shown to. */
describe('a notice with something to do about it', () => {
  const both = async () => {
    getCurrentUser.mockResolvedValue(person('alice'));
    const { result } = renderHook(() => ({ auth: useAuth(), stack: useToastStack() }), { wrapper: ({ children }: { children: ReactNode }) => <ToastProvider><AuthProvider>{children}</AuthProvider></ToastProvider> });
    await waitFor(() => expect(result.current.auth.authenticated).toBe(true));
    act(() => { result.current.stack.showToast('Saved.', 'success', 0); result.current.stack.showToast('Mira is now a Wizard.', 'success', 0, { label: 'Undo', waits: true, toastId: 'origin', onClick: () => {} }); });
    return result;
  };
  const left = (result: Awaited<ReturnType<typeof both>>) => result.current.stack.toasts.map((t) => t.message);

  it('goes when the user signs out', async () => {
    const result = await both();
    await act(async () => { await result.current.auth.logout(); });
    expect(left(result)).toEqual(['Saved.']);
  });
  it('goes when the server says the sign-in has gone', async () => {
    const result = await both();
    getCurrentUser.mockRejectedValue({ response: { status: 401 } });
    await act(async () => { await result.current.auth.refreshUser(); });
    expect(left(result)).toEqual(['Saved.']);
  });
  it.each([['goes when somebody else signs in', 'bob', ['Saved.']], ['stays when the same account signs in again', 'alice', ['Saved.', 'Mira is now a Wizard.']]])('%s', async (_what, who, stay) => {
    const result = await both();
    login.mockResolvedValue({ message: 'Login successful', user: person(who), mustChangePassword: false });
    await act(async () => { await result.current.auth.login(`${who}@example.test`, 'Another1!Password'); });
    expect(left(result)).toEqual(stay);
  });
});
