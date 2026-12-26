// Added for Mistwarden on 2026-12-20.
/**
 * Someone whose stored theme was retired (four themes instead of seventeen)
 * and who only changes the font. The page sends the theme with every change,
 * and sent the retired id the server no longer lists: the font change was
 * refused. The picker now shows the retired theme as the one that took its
 * place, marked, and sends that.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import ProfilePage from '../ProfilePage';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'sam@example.test', displayName: 'Sam', platformRole: 'USER', mfaEnabled: false, avatarUrl: null },
    logout: vi.fn(),
    refreshUser: vi.fn(async () => undefined),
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

const api = vi.hoisted(() => ({
  getUserPreferences: vi.fn(),
  updateUserPreferences: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));
vi.mock('@/services/profile.service', () => ({
  profileService: { deleteAccount: vi.fn(), updateProfile: vi.fn(), uploadAvatar: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  api.getUserPreferences.mockResolvedValue({ themeId: 'ocean-depths', fontId: 'default' });
  api.updateUserPreferences.mockImplementation(async (_id: string, updates: object) => ({ themeId: 'ocean-depths', fontId: 'default', ...updates }));
});

describe('a retired theme on the Profile page', () => {
  it('is shown as the theme that took its place', async () => {
    render(<MemoryRouter><ProfilePage /></MemoryRouter>);
    const slate = (await screen.findByText('Slate Modern')).closest('button')!;
    expect(slate.getAttribute('aria-pressed')).toBe('true');
  });

  it('sends that theme with a new font', async () => {
    render(<MemoryRouter><ProfilePage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('combobox', { name: 'Font family' }));
    fireEvent.click(screen.getByRole('option', { name: 'Medieval (MedievalSharp + Merriweather)' }));
    await waitFor(() => expect(api.updateUserPreferences).toHaveBeenCalledTimes(1));
    expect(api.updateUserPreferences.mock.calls[0][1]).toMatchObject({ themeId: 'slate-modern', fontId: 'medieval' });
  });
});
