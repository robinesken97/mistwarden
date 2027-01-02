/**
 * Deleting your account says plainly what goes and what stays.
 *
 * The confirmation said uploaded files "stay where they are", while the
 * avatar and personal files nothing uses are now deleted with the account.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import ProfilePage from '../ProfilePage';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'sam@example.test', displayName: 'Sam', platformRole: 'USER', mfaEnabled: false, avatarUrl: null },
    logout: vi.fn(),
    refreshUser: vi.fn(),
    changePassword: vi.fn(),
  }),
}));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ appearance: null, applyUserPreferences: vi.fn() }),
}));
vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));
vi.mock('@/components/profile/MFASection', () => ({ default: () => null }));
vi.mock('@/services/api', () => {
  const client = { getUserPreferences: vi.fn(async () => ({})), updateUserPreferences: vi.fn() };
  return { api: client, default: client };
});
vi.mock('@/services/profile.service', () => ({
  profileService: { deleteAccount: vi.fn(), updateProfile: vi.fn(), uploadAvatar: vi.fn() },
}));

describe('the Delete Account confirmation', () => {
  it('says the avatar and unused personal files are deleted, and what stays', async () => {
    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));

    expect(screen.getByText('Personal files you uploaded that nothing uses.')).toBeInTheDocument();
    expect(screen.getByText(/iles you uploaded into a campaign and documents you shared into one stay there/)).toBeInTheDocument();
    expect(screen.getByText(/One used in a single campaign of yours becomes that campaign's\./)).toBeInTheDocument();
  });

  // Templates and creatures outlive their author, and the confirmation did
  // not say so, so someone deleting their account to remove what they wrote
  // was not told these stay.
  it('says the templates and creatures the person made stay', async () => {
    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));

    expect(
      screen.getByText(/Character templates you published stay in the shared library, and saved tokens and creatures you made stay in their campaigns/)
    ).toBeInTheDocument();
  });
});
