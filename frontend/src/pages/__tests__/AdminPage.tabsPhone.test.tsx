/**
 * The Admin page's eight tabs stand on the raised tab bar: one line where they
 * fit, four to a line on a phone, so the page never scrolls sideways.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import AdminPage from '../AdminPage';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', displayName: 'Root', platformRole: 'ADMIN' } }),
}));
vi.mock('@/contexts/ToastContext', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ refreshAppearance: vi.fn() }),
}));

// Each tab's data never arrives: only the row of tabs is under test.
const pending = () => new Promise<never>(() => {});
const adminService = vi.hoisted(() => ({
  getStats: vi.fn(),
  getHealth: vi.fn(),
  getActivity: vi.fn(),
  getUsers: vi.fn(),
  getConfig: vi.fn(),
}));
vi.mock('@/services/admin.service', () => ({ adminService }));
vi.mock('@/services/api', () => ({
  api: { listAssets: () => new Promise<never>(() => {}), adminListAllCampaigns: () => new Promise<never>(() => {}) },
  default: {},
}));

beforeEach(() => {
  vi.clearAllMocks();
  adminService.getStats.mockImplementation(pending);
  adminService.getHealth.mockImplementation(pending);
  adminService.getActivity.mockImplementation(pending);
  adminService.getUsers.mockImplementation(pending);
  adminService.getConfig.mockImplementation(pending);
});

const classes = (el: Element) => el.className.split(/\s+/);

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminPage />
    </MemoryRouter>
  );

it('lays the eight tabs out four to a line on a phone, so the page never scrolls sideways', () => {
  renderPage();
  const bar = screen.getByRole('tablist', { name: 'Admin tabs' });
  expect(classes(bar)).toContain('max-sm:grid-cols-[repeat(4,auto)]!');
  expect(screen.getAllByRole('tab')).toHaveLength(8);
  // A tab is 56 px tall, more than a finger needs, and may shrink with its column.
  for (const tab of screen.getAllByRole('tab')) expect(classes(tab)).toEqual(expect.arrayContaining(['h-14', 'min-w-0']));
});

it('goes back to the dashboard from the card at the top', () => {
  renderPage();
  expect(screen.getByRole('button', { name: 'Back to Dashboard' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
});

it('draws the open tab’s Refresh and Create backup, each 44 px', async () => {
  renderPage();
  fireEvent.click(screen.getByRole('tab', { name: 'Backups' }));
  expect(classes(await screen.findByRole('button', { name: /Create backup/ }))).toContain('h-11');
  expect(screen.getByRole('button', { name: /Refresh/ })).toBeInTheDocument();
});

// The row was tabs to a screen reader but answered no keys, and every tab was
// a stop for Tab. The open tab is the one stop now, and the arrows, Home and
// End open another, as on a sheet and the session rail.
it('is one stop for Tab, and opens another tab on an arrow, Home or End', () => {
  renderPage();
  const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(name) });
  expect(tab('Overview')).toHaveAttribute('tabindex', '0');
  expect(tab('Users')).toHaveAttribute('tabindex', '-1');

  fireEvent.keyDown(tab('Overview'), { key: 'ArrowRight' });
  expect(tab('Users')).toHaveAttribute('aria-selected', 'true');
  expect(tab('Users')).toHaveFocus();
  expect(tab('Users')).toHaveAttribute('tabindex', '0');

  fireEvent.keyDown(tab('Users'), { key: 'End' });
  const all = screen.getAllByRole('tab');
  expect(all[all.length - 1]).toHaveAttribute('aria-selected', 'true');
  expect(all[all.length - 1]).toHaveFocus();

  fireEvent.keyDown(all[all.length - 1], { key: 'ArrowRight' });
  expect(all[0]).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(all[0], { key: 'ArrowLeft' });
  expect(all[all.length - 1]).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(all[all.length - 1], { key: 'Home' });
  expect(all[0]).toHaveFocus();
});
