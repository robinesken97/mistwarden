/**
 * The Invite Player dialog searches for people by name.
 *
 * It used to load every account on the instance into one dropdown. The server
 * now answers only a search, with at most 20 matches: two or more characters
 * find names that contain them, and one character finds names that are
 * exactly it. The dialog asks for a name and lists what comes back.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
// Its own tests: InvitationLink.test.tsx.
vi.mock('../InvitationLink', () => ({ default: ({ onAccounts }: { onAccounts: (can: boolean) => void }) => <button type="button" onClick={() => onAccounts(false)}>The link part</button> }));
import InvitePlayerModal from '../InvitePlayerModal';
import { AuthContext } from '@/contexts/AuthContext';

vi.mock('@/services/api', () => {
  const client = { listInvitableUsers: vi.fn(), inviteUserToCampaign: vi.fn(), createAdminUser: vi.fn() };
  return { api: client, default: client };
});
const showToast = vi.fn();
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: { smtp: { configured: true } } }) }));

import { api } from '@/services/api';
const listInvitableUsers = api.listInvitableUsers as ReturnType<typeof vi.fn>;
const inviteUserToCampaign = api.inviteUserToCampaign as ReturnType<typeof vi.fn>;

const alice = { id: 'u-alice', displayName: 'Alice', avatarUrl: null };
const alicia = { id: 'u-alicia', displayName: 'Alicia', avatarUrl: '/api/assets/avatars/u-alicia' };

function open() {
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  render(<InvitePlayerModal campaignId="camp-1" onClose={onClose} onSuccess={onSuccess} />);
  return { onSuccess, onClose };
}

const searchBox = () => screen.getByLabelText('Search by display name');

beforeEach(() => {
  vi.clearAllMocks();
  listInvitableUsers.mockResolvedValue({ users: [alice, alicia], hasMore: false });
  inviteUserToCampaign.mockResolvedValue({ message: 'Invitation sent successfully', emailSent: false });
});

describe('InvitePlayerModal', () => {
  it('says what to type, and searches nothing until something is typed', async () => {
    open();
    expect(
      screen.getByText('Finds people who have an account on this server. Type at least 2 letters, or the whole name if it is one letter long.')
    ).toBeTruthy();
    fireEvent.change(searchBox(), { target: { value: '   ' } });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(listInvitableUsers).not.toHaveBeenCalled();
  });

  it('has the link first and the search by name under it', () => {
    open();
    expect(screen.getByText('The link part').compareDocumentPosition(searchBox()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('rules the two rows under the search as one list, a line over the first too', () => {
    open();
    const rows = ['No account yet?', 'Also email them an invitation'].map((label) => screen.getByText(label).closest('.row')!);
    expect(rows[0].parentElement).toBe(rows[1].parentElement);
    expect(rows[0].parentElement!.className).toContain('row-list-ruled');
  });

  it('finds someone whose whole name is one letter', async () => {
    listInvitableUsers.mockResolvedValue({ users: [{ id: 'u-j', displayName: 'J', avatarUrl: null }], hasMore: false });
    open();
    fireEvent.change(searchBox(), { target: { value: 'j' } });

    expect(await screen.findByRole('radio', { name: 'J' })).toBeTruthy();
    expect(listInvitableUsers).toHaveBeenLastCalledWith('camp-1', 'j');
  });

  it('says a single letter finds only that whole name when nobody has it', async () => {
    listInvitableUsers.mockResolvedValue({ users: [], hasMore: false });
    open();
    fireEvent.change(searchBox(), { target: { value: 'a' } });
    expect(
      await screen.findByText('No one called "a" can be invited. Type 2 or more letters to search for part of a name.')
    ).toBeTruthy();
    expect(screen.queryByText(/No one by that name can be invited/)).toBeNull();
  });

  it('searches as you type and lists the matches with their pictures', async () => {
    open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });

    expect(await screen.findByRole('radio', { name: 'Alice' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Alicia' })).toBeTruthy();
    expect(listInvitableUsers).toHaveBeenLastCalledWith('camp-1', 'ali');
    // The picture tells two people of the same name apart.
    const picture = screen.getByRole('radio', { name: 'Alicia' }).closest('label')?.querySelector('img');
    expect(picture?.getAttribute('src')).toBe('/api/assets/avatars/u-alicia');
  });

  it('invites the person picked', async () => {
    const { onSuccess } = open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });
    fireEvent.click(await screen.findByRole('radio', { name: 'Alicia' }));
    fireEvent.click(screen.getByRole('button', { name: /^invite$/i }));

    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalled());
    // An invitation from the app runs out after 14 days.
    expect(inviteUserToCampaign).toHaveBeenCalledWith('camp-1', 'u-alicia', false, 14);
  });

  it('lists the matches as one named radio group of rows, the picked one checked, and sends nothing on Enter', async () => {
    open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });
    const group = await screen.findByRole('radiogroup', { name: 'People who match' });
    expect(group.querySelectorAll('.row')).toHaveLength(2);
    const alicia = screen.getByRole('radio', { name: 'Alicia' }) as HTMLInputElement;
    expect(alicia.checked).toBe(false);
    fireEvent.click(alicia);
    expect(alicia.checked).toBe(true);
    expect(alicia.closest('.row')?.querySelector('svg')).not.toBeNull();
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(inviteUserToCampaign).not.toHaveBeenCalled();
  });

  // The shared RadioRow, quiet: only the chosen row carries a mark, as the party window's sketch draws it.
  it('marks only the chosen row, with a check and no empty circles', async () => {
    open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });
    const rows = (await screen.findByRole('radiogroup', { name: 'People who match' })).querySelectorAll('label.row');
    const circle = (row: Element) => row.querySelector('span.rounded-full.border.border-ink\\/40');
    expect([...rows].map((r) => [circle(r) !== null, r.querySelector('svg.lucide-check') !== null])).toEqual([[false, false], [false, false]]);
    fireEvent.click(screen.getByRole('radio', { name: 'Alicia' }));
    expect([...rows].map((r) => [circle(r) !== null, r.querySelector('svg.lucide-check') !== null])).toEqual([[false, false], [false, true]]);
  });

  // Only the list of matches scrolls: the note about the first 20 matches and the email switch stay in sight under it.
  it('scrolls only the list of matches: the search field, the note, the email switch and the buttons stay in place', async () => {
    listInvitableUsers.mockResolvedValue({ users: [alice], hasMore: true });
    open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });
    const group = await screen.findByRole('radiogroup', { name: 'People who match' });
    expect(group.className).toMatch(/overflow-y-auto/);
    for (const outside of [searchBox(), screen.getByText(/Showing the first 20 matches/), screen.getByRole('switch', { name: 'Also email them an invitation' }), screen.getByRole('button', { name: /^invite$/i })]) {
      expect(group.contains(outside)).toBe(false);
    }
  });

  it('keeps an error outside the scroller, and the footer the same while it sends', async () => {
    inviteUserToCampaign.mockReturnValue(new Promise(() => {}));
    open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });
    fireEvent.click(await screen.findByRole('radio', { name: 'Alicia' }));
    const send = screen.getByRole('button', { name: /^invite$/i });
    const before = [send.className, send.parentElement?.className, screen.getByRole('button', { name: 'Cancel' }).className];
    fireEvent.click(send);
    const sending = await screen.findByRole('button', { name: /sending/i });
    expect([sending.className.replace(/\s+/g, ' ').includes('sm:min-w-32!'), sending.parentElement?.className, screen.getByRole('button', { name: 'Cancel' }).className]).toEqual([true, before[1], before[2]]);
    expect(before[0]).toContain('sm:min-w-32!');
  });

  it('puts a refusal outside the scroller, above the buttons', async () => {
    listInvitableUsers.mockRejectedValue(new Error('nope'));
    open();
    fireEvent.change(searchBox(), { target: { value: 'ali' } });
    const alert = await screen.findByRole('alert');
    expect(alert.closest('.overflow-y-auto')).toBeNull();
  });

  it('says when more people match than are shown', async () => {
    listInvitableUsers.mockResolvedValue({ users: [alice], hasMore: true });
    open();
    fireEvent.change(searchBox(), { target: { value: 'al' } });
    expect(await screen.findByText('Showing the first 20 matches. Type more of the name to narrow it down.')).toBeTruthy();
  });

  it('says when nobody matches', async () => {
    listInvitableUsers.mockResolvedValue({ users: [], hasMore: false });
    open();
    fireEvent.change(searchBox(), { target: { value: 'zz' } });
    expect(await screen.findByText(/No one by that name can be invited/)).toBeTruthy();
  });
});

// It was mounted only while open, so it vanished on close with no fade.
describe('closing', () => {
  it('fades out, staying on screen until it has', async () => {
    const view = render(<InvitePlayerModal open campaignId="camp-1" onClose={vi.fn()} onSuccess={vi.fn()} />);
    view.rerender(<InvitePlayerModal open={false} campaignId="camp-1" onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: 'Invite player' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Invite player' })).toBeNull());
  });
});

describe('someone with no account yet', () => {
  const openAs = (platformRole: string) => render(
    <AuthContext.Provider value={{ user: { id: 'me', platformRole } } as never}>
      <InvitePlayerModal campaignId="camp-1" onClose={vi.fn()} onSuccess={vi.fn()} />
    </AuthContext.Provider>,
  );

  it('is sent to the administrator by a DM who is not one', () => {
    openAs('USER');
    expect(screen.getByText('Send them the invitation link, or ask the administrator for an account.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create an account' })).toBeNull();
  });

  it('is not promised one by a link that creates none', () => {
    openAs('USER');
    fireEvent.click(screen.getByText('The link part'));
    expect(screen.getByText('The invitation link creates no accounts on this server. Ask the administrator for one.')).toBeTruthy();
    cleanup();
    openAs('ADMIN');
    fireEvent.click(screen.getByText('The link part'));
    expect(screen.getByText(/creates no accounts on this server\. Make one for them here, or switch on "Invitation links may create accounts"/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create an account' })).toBeTruthy();
  });

  it('gets an account from an administrator without leaving the window, and is looked up at once', async () => {
    (api.createAdminUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: 'u-new', email: 'nia@example.test', displayName: 'Nia' }, emailSent: false, temporaryPassword: 'ABCD-EFGH',
    });
    openAs('ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'nia@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
    expect(await screen.findByText('ABCD-EFGH')).toBeTruthy();
    expect(screen.getByText('Next: pick them in the list and press Invite.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(listInvitableUsers).toHaveBeenLastCalledWith('camp-1', 'Nia'));
  });
});
