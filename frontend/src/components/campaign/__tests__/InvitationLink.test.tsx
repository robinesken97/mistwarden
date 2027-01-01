// Added for Mistwarden on 2027-01-01.
/** The invitation link of the Invite player window: made, copied, counted and turned off. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/services/api', () => {
  const api = { getInviteLink: vi.fn(), createInviteLink: vi.fn(), endInviteLink: vi.fn() };
  return { api, default: api };
});
const navigate = vi.fn();
vi.mock('react-router', () => ({ useNavigate: () => navigate }));
let platformRole = 'USER';
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', platformRole } }) }));
const copyText = vi.fn();
vi.mock('@/utils/clipboard', () => ({ copyText: (text: string) => copyText(text) }));

import { api } from '@/services/api';
import InvitationLink from '../InvitationLink';

const mocked = vi.mocked(api);
const LINK = { createdAt: '2027-01-01T10:00:00.000Z', expiresAt: '2027-01-08T10:00:00.000Z', maxUses: 6, uses: 0, joined: 0, held: 0, gone: 0 };
const of = (link: typeof LINK | null, waiting = 0, canCreateAccount = true) => ({ link, waiting, canCreateAccount });
const URL = 'https://table.example/join#abc';

beforeEach(() => {
  vi.clearAllMocks();
  mocked.getInviteLink.mockResolvedValue(of(null));
  mocked.createInviteLink.mockResolvedValue({ link: LINK, url: URL, qrCode: 'data:image/png;base64,AA' });
  mocked.endInviteLink.mockResolvedValue(undefined);
  copyText.mockResolvedValue(true);
});
afterEach(() => { vi.useRealTimers(); });

const make = async () => {
  render(<InvitationLink campaignId="c1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Create link' }));
  return (await screen.findByLabelText('Link address')) as HTMLInputElement;
};

describe('InvitationLink', () => {
  it('makes a link for 7 days and 6 people, and shows its address, its QR code and who joined', async () => {
    mocked.getInviteLink.mockResolvedValueOnce(of(null)).mockResolvedValue(of(LINK));
    expect((await make()).value).toBe(URL);
    expect(mocked.createInviteLink).toHaveBeenCalledWith('c1', 7, 6);
    expect(screen.getByAltText('QR code of the invitation link').getAttribute('src')).toBe('data:image/png;base64,AA');
    expect(screen.getByText(/0 of 6 joined, valid until/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(copyText).toHaveBeenCalledWith(URL);
  });

  it('says when copying failed', async () => {
    mocked.getInviteLink.mockResolvedValueOnce(of(null)).mockResolvedValue(of(LINK));
    copyText.mockResolvedValue(false);
    await make();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText(/Copy failed/)).toBeTruthy();
  });

  it('a link made before shows its count without an address, and can be turned off', async () => {
    mocked.getInviteLink.mockResolvedValueOnce(of({ ...LINK, uses: 2, joined: 2 })).mockResolvedValue(of(null));
    render(<InvitationLink campaignId="c1" />);
    expect(await screen.findByText(/2 of 6 joined/)).toBeTruthy();
    expect(screen.queryByLabelText('Link address')).toBeNull();
    expect(screen.getByText(/shown only when it is made/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByRole('button', { name: 'Create link' })).toBeTruthy();
    expect(mocked.endInviteLink).toHaveBeenCalledWith('c1');
  });

  it('says when no place is left', async () => {
    mocked.getInviteLink.mockResolvedValue(of({ ...LINK, uses: 6, joined: 6 }));
    render(<InvitationLink campaignId="c1" />);
    expect(await screen.findByText(/6 of 6 joined, no place left/)).toBeTruthy();
  });

  it('names the place held for an approved account that has not come in', async () => {
    mocked.getInviteLink.mockResolvedValue(of({ ...LINK, maxUses: 1, uses: 1, held: 1 }));
    render(<InvitationLink campaignId="c1" />);
    expect(await screen.findByText('0 of 1 joined, 1 place held, no place left')).toBeTruthy();
    expect(screen.getByText(/approved and who has not come in yet/)).toBeTruthy();
  });

  it('says why no place is left where somebody declined or is gone', async () => {
    mocked.getInviteLink.mockResolvedValue(of({ ...LINK, maxUses: 1, uses: 1, gone: 1 }));
    render(<InvitationLink campaignId="c1" />);
    expect(await screen.findByText('0 of 1 joined, no place left')).toBeTruthy();
    expect(screen.getByText('A place stays taken when somebody declines or their account is deleted.')).toBeTruthy();
  });

  it('promises an account only where the server lets the link create one, before and after it is made', async () => {
    const onAccounts = vi.fn();
    mocked.getInviteLink.mockResolvedValueOnce(of(null, 0, false)).mockResolvedValue(of(LINK, 0, false));
    render(<InvitationLink campaignId="c1" onAccounts={onAccounts} />);
    expect(await screen.findByText(/Anyone who has an account can join.*creates no accounts on this server/)).toBeTruthy();
    expect(screen.queryByText(/by creating one/)).toBeNull();
    expect(onAccounts).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(await screen.findByText(/They need an account: the link creates none on this server/)).toBeTruthy();
  });

  it('counts again while it is open, and drops the address of a link replaced elsewhere', async () => {
    mocked.getInviteLink.mockResolvedValueOnce(of(null)).mockResolvedValue(of(LINK));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await make();
    mocked.getInviteLink.mockResolvedValue(of({ ...LINK, uses: 3, joined: 3 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(screen.getByText(/3 of 6 joined/)).toBeTruthy();
    expect(screen.getByLabelText('Link address')).toBeTruthy();
    mocked.getInviteLink.mockResolvedValue(of({ ...LINK, createdAt: '2027-01-02T10:00:00.000Z' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await waitFor(() => expect(screen.queryByLabelText('Link address')).toBeNull());
  });

  it('tells the window that a link was made, which then has nothing to cancel', async () => {
    const onMade = vi.fn();
    render(<InvitationLink campaignId="c1" onMade={onMade} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create link' }));
    await screen.findByLabelText('Link address');
    expect(onMade).toHaveBeenCalledTimes(1);
  });

  it('says how many wait for approval, and leads a DM who is an administrator to Users', async () => {
    mocked.getInviteLink.mockResolvedValue(of({ ...LINK, uses: 2, joined: 1 }, 1));
    platformRole = 'USER';
    const view = render(<InvitationLink campaignId="c1" />);
    expect(await screen.findByText('1 waits for approval')).toBeTruthy();
    // Who waits holds a place and has not joined.
    expect(screen.getByText(/^1 of 6 joined, 1 waits, valid until/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Users' })).toBeNull();
    view.unmount();

    // Those who wait are told of without a link, too.
    platformRole = 'ADMIN';
    mocked.getInviteLink.mockResolvedValue(of(null, 2));
    render(<InvitationLink campaignId="c1" />);
    expect(await screen.findByText('2 wait for approval')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Users' }));
    expect(navigate).toHaveBeenCalledWith('/admin', { state: { tab: 'users' } });
  });

  it('says why a link could not be made', async () => {
    mocked.createInviteLink.mockRejectedValue(new Error('offline'));
    render(<InvitationLink campaignId="c1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create link' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not make the link.');
  });
});
