/**
 * Create User and Invite User open as a dialog.
 *
 * The window was a plain overlay: a screen reader was not told a dialog had
 * opened, Tab moved into the users table behind it, and Escape did nothing.
 * It is now the app's shared dialog. While a temporary password is on screen
 * it still cannot be closed by accident, only with Done.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import AdminPage from '../AdminPage';
import { waitForDialogFocus } from '@/test/dialogFocus';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', displayName: 'Root', platformRole: 'ADMIN' } }),
}));
vi.mock('@/contexts/ToastContext', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ refreshAppearance: vi.fn() }),
}));

const adminService = vi.hoisted(() => ({
  getStats: vi.fn(),
  getUsers: vi.fn(),
  getConfig: vi.fn(),
  createUser: vi.fn(),
  inviteUser: vi.fn(),
}));
vi.mock('@/services/admin.service', () => ({ adminService }));
// The status card's check of live connections would open a real socket.
vi.mock('@/services/liveConnectionCheck', () => ({ checkLiveConnection: () => () => undefined }));
vi.mock('@/services/api', () => ({ api: {}, default: {} }));

beforeEach(() => {
  vi.clearAllMocks();
  adminService.getStats.mockResolvedValue({ assetBreakdown: [], totalStorageBytes: 0 });
  adminService.getUsers.mockResolvedValue([]);
  adminService.getConfig.mockResolvedValue({ smtp: { configured: false } });
  adminService.createUser.mockResolvedValue({
    user: { id: 'u-9', email: 'new@example.test', displayName: 'New', platformRole: 'USER' },
    emailSent: false,
    temporaryPassword: 'ABCD-EFGH-IJKL-MNOP',
  });
});

async function openCreateUser(name = 'Create user') {
  render(
    <MemoryRouter>
      <AdminPage />
    </MemoryRouter>
  );
  await userEvent.click(screen.getByRole('tab', { name: /Users/ }));
  await userEvent.click(await screen.findByRole('button', { name }));
  return waitForDialogFocus(await screen.findByRole('dialog', { name }));
}

describe('the Create User window', () => {
  it('opens with the email box focused, and gives focus back to Create User when closed', async () => {
    await openCreateUser();
    expect(screen.getByLabelText(/Email/)).toHaveFocus();

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create user' })).toBeNull());
    expect(screen.getByRole('button', { name: /Create user/ })).toHaveFocus();
  });

  it('is a labelled modal dialog that Escape closes', async () => {
    const dialog = await openCreateUser();
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create user' })).toBeNull());
  });

  it('cannot be closed with Escape while the temporary password is shown', async () => {
    await openCreateUser();
    await userEvent.type(screen.getByLabelText(/Email/), 'new@example.test');
    const createButtons = screen.getAllByRole('button', { name: 'Create user' });
    await userEvent.click(createButtons[createButtons.length - 1]);
    await screen.findByText('ABCD-EFGH-IJKL-MNOP');

    await userEvent.keyboard('{Escape}');

    expect(screen.getByRole('dialog', { name: 'Create user' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create user' })).toBeNull());
  });

  // Over plain HTTP, as on a home network, the browser has no
  // navigator.clipboard; Copy did nothing there and said nothing.
  it('copies the temporary password on a page with no navigator.clipboard', async () => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    try {
      await openCreateUser();
      await userEvent.type(screen.getByLabelText(/Email/), 'new@example.test');
      const createButtons = screen.getAllByRole('button', { name: 'Create user' });
      await userEvent.click(createButtons[createButtons.length - 1]);
      await screen.findByText('ABCD-EFGH-IJKL-MNOP');

      await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

      expect(execCommand).toHaveBeenCalledWith('copy');
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    }
  });
});

// Only an invited person chooses their own password from the start; the other is mailed a temporary one.
describe('what the window says of the password once the mail is sent', () => {
  it.each([
    ['Create user', 'Create user', 'They are asked to replace the temporary password at their first sign-in.'],
    ['Invite user', 'Send invitation', 'They choose their own password, so no one else ever sees it.'],
  ])('%s', async (window, button, said) => {
    adminService.getConfig.mockResolvedValue({ smtp: { configured: true } });
    const user = { id: 'u-9', email: 'new@example.test', displayName: 'New', platformRole: 'USER' };
    adminService.createUser.mockResolvedValue({ user, emailSent: true });
    adminService.inviteUser.mockResolvedValue({ user, expiresInDays: 7 });
    await openCreateUser(window);
    await userEvent.type(screen.getByLabelText(/Email/), 'new@example.test');
    await userEvent.click(screen.getAllByRole('button', { name: button }).slice(-1)[0]!);
    expect(await screen.findByText(said)).toBeInTheDocument();
  });
});
