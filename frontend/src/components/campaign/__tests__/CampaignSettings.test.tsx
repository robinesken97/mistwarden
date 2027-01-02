/**
 * The settings form keeps what the GM is typing when the campaign is
 * refreshed in the background.
 *
 * The page now fetches the campaign again when someone joins or leaves and
 * after a reconnect, which hands the dialog a new campaign object. The form
 * re-seeded itself from the saved values on every such object, so a
 * description being typed went back to the saved one and the dialog jumped
 * to its first tab.
 */

import { useEffect, useState } from 'react';
import { describe, it, expect, expectTypeOf, vi, beforeEach } from 'vitest';
import { render as renderPlain, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CampaignRole, type Campaign } from '@/types';
import type realApi from '@/services/api';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';

let current: Campaign;
/** Opens a member's ⋯ menu and presses one of its rows. */
const pick = (name: string, item: string) => {
  fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};

const viewer = vi.hoisted(() => ({ role: 'GM', user: { id: 'dm', platformRole: 'USER' } }));
const updateCampaign = vi.hoisted(() => vi.fn());
const invitationsApi = vi.hoisted(() => ({
  getInviteLink: vi.fn().mockResolvedValue({ link: null, waiting: 0, canCreateAccount: true }), listCampaignInvitations: vi.fn(), withdrawCampaignInvitation: vi.fn(), removeCampaignMember: vi.fn(), changeCampaignMemberRole: vi.fn(),
  resetPracticeCampaign: vi.fn(), getCampaignSources: vi.fn(), setCampaignSource: vi.fn(), changeCampaignMemberColor: vi.fn(),
  checkCampaignExport: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/services/api', () => ({ default: invitationsApi, api: invitationsApi }));
const refreshCampaign = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: current, refreshCampaign, userRole: viewer.role }) }));
// Stable, as the real one is.
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/contexts/AuthContext')>()), useAuth: () => ({ user: viewer.user }) }));
vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
const onClose = vi.hoisted(() => vi.fn());
const deleteCampaign = vi.hoisted(() => vi.fn());
vi.mock('@/services/campaign.service', () => ({ default: { updateCampaign, deleteCampaign } }));
// Invite Player asks whether the server can send email.
const serverConfig = vi.hoisted(() => ({ data: undefined as { ai: { enabled: boolean } } | undefined }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => serverConfig }));

beforeEach(() => {
  viewer.role = 'GM';
  serverConfig.data = undefined;
  viewer.user = { id: 'dm', platformRole: 'USER' };
  updateCampaign.mockReset().mockResolvedValue({});
  invitationsApi.listCampaignInvitations.mockReset().mockResolvedValue({ invitations: [] });
  invitationsApi.getInviteLink.mockReset().mockResolvedValue({ link: null, waiting: 0, canCreateAccount: true });
  invitationsApi.withdrawCampaignInvitation.mockReset().mockResolvedValue({ message: 'Invitation withdrawn' });
  invitationsApi.removeCampaignMember.mockReset().mockResolvedValue({ message: 'Member removed' });
  invitationsApi.changeCampaignMemberRole.mockReset().mockResolvedValue({ message: 'Member role updated successfully' });
  invitationsApi.getCampaignSources.mockReset().mockResolvedValue({ edition: '2014', sources: [] });
  onClose.mockReset();
  refreshCampaign.mockReset().mockResolvedValue(undefined);
  showToast.mockReset();
});

import CampaignSettings from '../CampaignSettings';
import { PLAYER_COLOR_NAMES, PLAYER_COLORS } from '@/utils/memberColors';
import { chooseOption, optionLabels } from '@/test/select';

// The Rules tab reads the campaign's books through react-query.
const render = (ui: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderPlain(ui, { wrapper: wrap });
};

const campaign = (): Campaign => ({
  id: 'c1', name: 'The Keep', description: 'Saved words', chatCooldownEnabled: false, chatCooldownSeconds: 0,
  memberships: [], userRole: 'GM', ownerId: 'dm',
}) as unknown as Campaign;

describe('CampaignSettings', () => {
  it('keeps an unsaved description when the campaign is fetched again', () => {
    current = campaign();
    const { rerender } = render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const field = screen.getByPlaceholderText('Describe your campaign') as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'Half-written notes' } });

    // A roster change elsewhere: the same campaign, fetched again.
    current = campaign();
    rerender(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);

    expect((screen.getByPlaceholderText('Describe your campaign') as HTMLTextAreaElement).value).toBe('Half-written notes');
  });

  // An emptied box left the description out of the request, so the old one
  // stayed while the panel said the settings were saved.
  it('clears the description when the box is emptied', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const box = screen.getByPlaceholderText('Describe your campaign');
    fireEvent.change(box, { target: { value: '   ' } });
    fireEvent.blur(box);
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { description: null }));
  });
});

// Only the owner or an administrator may delete a campaign, and the server
// refused anyone else; the Delete campaign card, was
// offered to every GM, such as one the game was handed to.
describe('the Delete campaign card', () => {
  const tabs = () => screen.queryByRole('heading', { level: 3, name: 'Delete campaign' });

  it('is not offered to a GM who is neither the owner nor an administrator', () => {
    current = { ...campaign(), ownerId: 'someone-else' } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(tabs()).toBeNull();
  });

  it.each([
    ['the owner, as GM', 'GM', 'USER', 'dm'],
    ['the owner, as a player after handing the seat over', 'PLAYER', 'USER', 'dm'],
    ['an administrator who does not own it', 'GM', 'ADMIN', 'someone-else'],
  ])('is offered to %s', (_who, role, platformRole, ownerId) => {
    viewer.role = role;
    viewer.user = { id: 'dm', platformRole };
    current = { ...campaign(), ownerId } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(tabs()).not.toBeNull();
  });
});

// The owner was told twice: by the panel's own notice, and by the page's,
// which the server's word to every tab of the campaign brings. The panel
// hands its answer to the page's handler, which says a notice once.
describe('resetting a practice campaign', () => {
  const resetButton = () => screen.queryByRole('button', { name: 'Reset campaign' });

  it('is offered to the GM of a practice campaign only', () => {
    current = campaign();
    const { unmount } = render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(resetButton()).toBeNull();
    unmount();
    current = { ...campaign(), isPractice: true } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(resetButton()).not.toBeNull();
  });

  it('resets after the confirmation and loads the page again', async () => {
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } });
    try {
      invitationsApi.resetPracticeCampaign.mockReset().mockResolvedValue({ message: 'Practice campaign reset', mapId: 'm2' });
      current = { ...campaign(), isPractice: true } as Campaign;
      render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
      fireEvent.click(resetButton()!);
      expect(invitationsApi.resetPracticeCampaign).not.toHaveBeenCalled();
      // The server puts the sample character's sheet back, and no other.
      expect(screen.getByRole('list', { name: 'Starts over' })).toHaveTextContent("Practice HeroThe sample character's sheet is put back");
      expect(screen.getByRole('list', { name: 'Stays' })).toHaveTextContent('Members and their other characters');
      fireEvent.click(await screen.findByRole('button', { name: 'Reset' }));
      await waitFor(() => expect(reload).toHaveBeenCalled());
      expect(invitationsApi.resetPracticeCampaign).toHaveBeenCalledWith('c1');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
    }
  });
});

describe('deleting the campaign', () => {
  it('hands its answer to the page and says nothing itself', async () => {
    current = campaign();
    deleteCampaign.mockReset().mockResolvedValue({});
    const onDeleted = vi.fn();
    render(<CampaignSettings onClose={onClose} onDeleted={onDeleted} />);
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'The Keep' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete campaign' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete forever' }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith({ campaignId: 'c1', reason: 'campaign-deleted', message: 'The Keep was deleted.' }));
    expect(showToast).not.toHaveBeenCalled();
  });
});

// A GM could not see who had been invited, nor take an invitation back.
describe('pending invitations', () => {
  it('lists them in the Invitations card and withdraws one', async () => {
    invitationsApi.listCampaignInvitations.mockResolvedValue({
      invitations: [{ id: 'inv-1', userId: 'u-gwen', createdAt: '2026-10-18T00:00:00.000Z', expiresAt: '2026-11-01T00:00:00.000Z', user: { displayName: 'Gwen' } }],
    });
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);

    expect(await screen.findByText('Gwen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw the invitation to Gwen' }));
    await waitFor(() => expect(invitationsApi.withdrawCampaignInvitation).toHaveBeenCalledWith('c1', 'inv-1'));
    await waitFor(() => expect(screen.queryByText('Gwen')).toBeNull());
  });

  it('shows an open link in place of "No open invitations.", and not one that is used up', async () => {
    const LINK = { createdAt: '2027-01-01T10:00:00.000Z', expiresAt: '2027-01-08T10:00:00.000Z', maxUses: 6, uses: 3, joined: 1, held: 1, gone: 0 };
    invitationsApi.getInviteLink.mockResolvedValue({ link: LINK, waiting: 1, canCreateAccount: true });
    current = campaign();
    const view = render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(await screen.findByRole('button', { name: 'Invitation link, open Invite player' })).toBeTruthy();
    expect(screen.getByText('1 of 6 joined, 1 waits, 1 place held')).toBeTruthy();
    expect(screen.queryByText('No open invitations.')).toBeNull();
    view.unmount();

    invitationsApi.getInviteLink.mockResolvedValue({ link: { ...LINK, uses: 6, joined: 6 }, waiting: 0, canCreateAccount: true });
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(await screen.findByText('No open invitations.')).toBeTruthy();
    expect(screen.queryByText('Invitation link')).toBeNull();
  });

  it('says so when the invitation link went off with it', async () => {
    invitationsApi.listCampaignInvitations.mockResolvedValue({
      invitations: [{ id: 'inv-1', userId: 'u-gwen', createdAt: '2026-10-18T00:00:00.000Z', expiresAt: null, user: { displayName: 'Gwen' } }],
    });
    invitationsApi.withdrawCampaignInvitation.mockResolvedValue({ message: 'Invitation withdrawn', inviteLinkEnded: true });
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw the invitation to Gwen' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Withdrew the invitation to Gwen. The invitation link is off now.', 'success'));
  });
});

// The boxes stopped at 100 and 1,000 characters, short of the server's 200
// and 5,000.
it('stops the name and description at the server\'s limits', () => {
  current = campaign();
  render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
  expect((screen.getByPlaceholderText('My Campaign') as HTMLInputElement).maxLength).toBe(CAMPAIGN_LIMITS.maxNameLength);
  expect((screen.getByPlaceholderText('Describe your campaign') as HTMLTextAreaElement).maxLength).toBe(CAMPAIGN_LIMITS.maxDescriptionLength);
  expect(screen.getByText(`11 of ${CAMPAIGN_LIMITS.maxDescriptionLength}`)).toBeTruthy();
});

// The settings are a page of their own now; Escape in a dialog the page
// opens closes only that dialog.
describe('the Campaign settings page', () => {
  it('names the campaign and goes back to the table', () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(screen.getAllByText('The Keep').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 2, name: 'Campaign settings' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes only Invite Player on Escape', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Invite player/ }));
    const invite = await screen.findByRole('dialog', { name: 'Invite player' });

    fireEvent.keyDown(invite, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Invite player' })).toBeNull());
    expect(screen.getByRole('heading', { level: 2, name: 'Campaign settings' })).toBeInTheDocument();
  });

  it('closes only the Remove Player confirmation on Escape', async () => {
    current = {
      ...campaign(),
      memberships: [{ userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } }],
    } as unknown as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    pick('Pia', 'Remove');
    const confirm = await screen.findByRole('dialog', { name: 'Remove player' });

    fireEvent.keyDown(confirm, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Remove player' })).toBeNull());
    expect(screen.getByRole('heading', { level: 2, name: 'Campaign settings' })).toBeInTheDocument();
  });
});

/** The Rules tab, where the table's switches are now: each an On/Off pill named for its setting. */
const openRules = () => {
  fireEvent.click(screen.getByRole('tab', { name: 'Rules' }));
  for (const group of ['Combat', 'Map']) fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${group}(,|$)`) }));
};
const pill = (name: string) => screen.getByRole('switch', { name });

// Players may draw on the map unless the GM turns it off here; it takes
// effect at once, for a table in play.
describe('Players may draw', () => {
  it('shows the campaign’s setting, on unless the GM turned it off', () => {
    current = { ...campaign(), playersMayDraw: true } as Campaign;
    const { unmount } = render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Players may draw')).toBeChecked();
    unmount();

    current = { ...campaign(), playersMayDraw: false } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Players may draw')).not.toBeChecked();
  });

  it('is saved as soon as it is switched, alone', async () => {
    current = { ...campaign(), playersMayDraw: true } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();

    fireEvent.click(pill('Players may draw'));

    expect(pill('Players may draw')).not.toBeChecked();
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { playersMayDraw: false }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Only you can draw on the map now.', 'success'));
  });

  it('goes back as it was, saying why, when the save fails', async () => {
    current = { ...campaign(), playersMayDraw: true } as Campaign;
    updateCampaign.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { data: { message: 'The server is busy' } } }));
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();

    fireEvent.click(pill('Players may draw'));

    await waitFor(() => expect(pill('Players may draw')).toBeChecked());
    expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  });
});

// Whether a creature placed from the library takes its stat block's size:
// Off unless the GM turns it on, saved at once.
describe('Creature size from stat block', () => {
  it('is On for a campaign that never set it, as the server has it, and shows Off when set', () => {
    current = campaign();
    const { unmount } = render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Creature size from stat block')).toBeChecked();
    unmount();

    current = { ...campaign(), useCreatureSize: false } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Creature size from stat block')).not.toBeChecked();
  });

  it('is saved as soon as it is chosen, alone', async () => {
    current = { ...campaign(), useCreatureSize: false } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    fireEvent.click(pill('Creature size from stat block'));
    expect(pill('Creature size from stat block')).toBeChecked();
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { useCreatureSize: true }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Creatures are placed at their stat block size now.', 'success'));
  });

  it('goes back as it was, saying why, when the save fails', async () => {
    current = campaign();
    updateCampaign.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { data: { message: 'The server is busy' } } }));
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    fireEvent.click(pill('Creature size from stat block'));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(pill('Creature size from stat block')).toBeChecked();
    expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  });
});

// Whether the players read imported books' texts: Off unless the GM turns it on, saved at once.
describe('Players read book texts', () => {
  it('is Off for a campaign that never set it, and is saved as soon as it is turned on', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Players read book texts')).not.toBeChecked();
    fireEvent.click(pill('Players read book texts'));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { playersReadImportedTexts: true }));
  });
});

// Whether players are told a creature's damage defenses: Off unless the GM turns it on (the server filters, this is only the switch).
describe('Players see creature defenses', () => {
  it('is Off for a campaign that never set it, and is saved as soon as it is turned on', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Players see creature defenses')).not.toBeChecked();
    fireEvent.click(pill('Players see creature defenses'));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { playersSeeDefenses: true }));
  });
});

// The house rule for free pushes (P8): Off unless the GM turns it on; the server refuses a player's free push while off.
describe('Players may push or pull creatures', () => {
  it('is Off for a campaign that never set it, and is saved as soon as it is turned on', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    openRules();
    expect(pill('Players may push or pull creatures')).not.toBeChecked();
    fireEvent.click(pill('Players may push or pull creatures'));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { rules: { playersPushFreely: true } }));
  });
});

// A GM the game was handed to was offered Remove beside the owner, who sits
// at the table as a player, and the server then refused it.
describe('Remove under Members', () => {
  it('is not offered beside the owner, and is beside another player', () => {
    current = {
      ...campaign(),
      ownerId: 'owner-1',
      memberships: [
        { userId: 'owner-1', role: 'PLAYER', user: { displayName: 'Olwen' } },
        { userId: 'dm', role: 'GM', user: { displayName: 'Tolver' } },
        { userId: 'player-1', role: 'PLAYER', user: { displayName: 'Pip' } },
      ],
    } as unknown as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);

    const offered = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
      const items = screen.getAllByRole('menuitem').map((i) => i.textContent);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      return items;
    };
    expect(offered('Pip')).toEqual(['Color', 'Make DM', 'Remove']);
    expect(offered('Olwen')).toEqual(['Color', 'Make DM']);
  });
});

// The badge printed the stored role, so a player read PLAYER and a
// spectator SPECTATOR.
describe("Members' role badges", () => {
  // Seen by an owner who handed the seat over: the GM has the Role picker.
  it('name each role as the rest of the page does', () => {
    viewer.role = 'PLAYER';
    viewer.user = { id: 'pia', platformRole: 'USER' };
    current = {
      ...campaign(),
      ownerId: 'pia',
      memberships: [
        { userId: 'dm', role: 'GM', user: { displayName: 'Tolver' } },
        { userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } },
        { userId: 'sam', role: 'SPECTATOR', user: { displayName: 'Sam' } },
      ],
    } as unknown as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);

    /** The member's row, from the line that names them. */
    const row = (name: string) => {
      const found = screen.getByText(name).closest<HTMLElement>('[data-member-row]');
      if (!found) throw new Error(`no row for ${name}`);
      return found;
    };
    expect(within(row('Tolver')).getByText(/^DM$/).closest('[title]')).toHaveAttribute('title', 'Dungeon Master');
    expect(within(row('Pia')).getByText('PC')).toBeTruthy();
    expect(within(row('Sam')).getByText('SP').closest('[title]')).toHaveAttribute('title', 'Spectator');
  });
});

// Remove's question and its toast said "Player" whoever was removed, a
// spectator too.
describe("Remove's question and its toast", () => {
  const members = () => ({
    ...campaign(),
    memberships: [
      { userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } },
      { userId: 'sam', role: 'SPECTATOR', user: { displayName: 'Sam' } },
    ],
  }) as unknown as Campaign;

  async function remove(name: string, title: string) {
    pick(name, 'Remove');
    const confirm = await screen.findByRole('dialog', { name: title });
    expect(confirm).toHaveTextContent(`Remove ${name} from "The Keep"?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
  }

  it('name a spectator a spectator', async () => {
    current = members();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);

    await remove('Sam', 'Remove spectator');

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Spectator removed from campaign', 'success'));
    expect(invitationsApi.removeCampaignMember).toHaveBeenCalledWith('c1', 'sam');
  });

  it('say so when the invitation link went off with it', async () => {
    invitationsApi.removeCampaignMember.mockResolvedValue({ message: 'Member removed', inviteLinkEnded: true });
    current = members();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    await remove('Pia', 'Remove player');
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Player removed from campaign. The invitation link is off now.', 'success'));
  });

  it('name a player a player, as before', async () => {
    current = members();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);

    await remove('Pia', 'Remove player');

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Player removed from campaign', 'success'));
  });
});

// The GM could make someone a spectator only by calling the server directly:
// every invitation makes a player, and nothing in the app changed a role.
describe('the Role picker under Members', () => {
  const table = (): Campaign => ({
    ...campaign(),
    ownerId: 'owner-1',
    memberships: [
      { userId: 'owner-1', role: 'PLAYER', user: { displayName: 'Olwen' } },
      { userId: 'dm', role: 'GM', user: { displayName: 'Tolver' } },
      { userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } },
      { userId: 'sam', role: 'SPECTATOR', user: { displayName: 'Sam' } },
    ],
  }) as unknown as Campaign;
  const picker = (name: string) => screen.getByRole<HTMLButtonElement>('combobox', { name: `Role of ${name}` });

  function openMembers() {
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
  }

  it('asks for only the roles the server lets a GM give', () => {
    expectTypeOf<Parameters<typeof realApi.changeCampaignMemberRole>[2]>().toEqualTypeOf<CampaignRole.PLAYER | CampaignRole.SPECTATOR>();
  });

  it('offers Player and Spectator beside every member but the GM, the owner included', () => {
    current = table();
    openMembers();

    expect(picker('Pia').value).toBe(CampaignRole.PLAYER);
    expect(picker('Sam').value).toBe(CampaignRole.SPECTATOR);
    expect(picker('Olwen').value).toBe(CampaignRole.PLAYER);
    expect(optionLabels(picker('Pia'))).toEqual(['Player', 'Spectator']);
    expect(screen.queryByRole('combobox', { name: 'Role of Tolver' })).toBeNull();
  });

  it('is not offered to an owner who has handed the seat over', () => {
    viewer.role = 'PLAYER';
    viewer.user = { id: 'owner-1', platformRole: 'USER' };
    current = table();
    openMembers();

    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('changes the role, and the row keeps the new one once the server answers', async () => {
    current = table();
    let answer: (value: { message: string }) => void = () => undefined;
    invitationsApi.changeCampaignMemberRole.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    refreshCampaign.mockImplementation(async () => {
      current = {
        ...current,
        memberships: current.memberships?.map((m) => (m.userId === 'pia' ? { ...m, role: CampaignRole.SPECTATOR } : m)),
      };
    });
    openMembers();

    chooseOption(picker('Pia'), CampaignRole.SPECTATOR);

    expect(invitationsApi.changeCampaignMemberRole).toHaveBeenCalledWith('c1', 'pia', CampaignRole.SPECTATOR);
    expect(picker('Pia').value).toBe(CampaignRole.SPECTATOR);
    expect(picker('Pia')).toHaveAttribute('aria-busy', 'true');

    answer({ message: 'Member role updated successfully' });

    await waitFor(() => expect(picker('Pia')).not.toHaveAttribute('aria-busy'));
    expect(refreshCampaign).toHaveBeenCalledTimes(1);
    expect(picker('Pia').value).toBe(CampaignRole.SPECTATOR);
    expect(showToast).toHaveBeenCalledWith('Pia is now a spectator', 'success');
  });

  it("says the server's refusal and goes back to the member's role", async () => {
    current = table();
    invitationsApi.changeCampaignMemberRole.mockRejectedValueOnce(
      Object.assign(new Error('Request failed'), { response: { status: 404, data: { message: 'User is not a member of this campaign' } } }),
    );
    openMembers();

    chooseOption(picker('Pia'), CampaignRole.SPECTATOR);

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('User is not a member of this campaign', 'error'));
    expect(picker('Pia').value).toBe(CampaignRole.PLAYER);
    expect(picker('Pia')).not.toBeDisabled();
  });

  // A change made from the keyboard is sent at once. The picker was disabled
  // while it was asked, and a browser moves the focus off a control that is
  // disabled under it, so the GM lost their place in the list. jsdom does not
  // move the focus, so the picker must never be disabled while it holds it.
  it('keeps the focus on the picker while its change is asked, and sends no second change meanwhile', async () => {
    current = table();
    let answer: (value: { message: string }) => void = () => undefined;
    invitationsApi.changeCampaignMemberRole.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    openMembers();
    const pia = picker('Pia');
    pia.focus();

    chooseOption(pia, CampaignRole.SPECTATOR);

    expect(pia).not.toBeDisabled();
    expect(pia).toHaveAttribute('aria-busy', 'true');
    expect(pia).toHaveFocus();

    chooseOption(pia, CampaignRole.PLAYER);

    expect(invitationsApi.changeCampaignMemberRole).toHaveBeenCalledTimes(1);
    expect(pia.value).toBe(CampaignRole.SPECTATOR);

    answer({ message: 'Member role updated successfully' });

    await waitFor(() => expect(pia).not.toHaveAttribute('aria-busy'));
    expect(pia).not.toBeDisabled();
    expect(pia).toHaveFocus();
  });

  it('takes no change of role while the member is being removed, and stays enabled', async () => {
    current = table();
    invitationsApi.removeCampaignMember.mockImplementation(() => new Promise(() => undefined));
    openMembers();
    pick('Pia', 'Remove');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remove player' })).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(invitationsApi.removeCampaignMember).toHaveBeenCalled());

    const pia = picker('Pia');
    expect(pia).not.toBeDisabled();
    expect(pia).toHaveAttribute('aria-disabled', 'true');

    chooseOption(pia, CampaignRole.SPECTATOR);

    expect(invitationsApi.changeCampaignMemberRole).not.toHaveBeenCalled();
    expect(pia.value).toBe(CampaignRole.PLAYER);
  });

  // The confirmation handed the focus back to Remove, which was disabled
  // while the member was removed, so the focus fell to the page and stayed
  // there once the row went.
  describe('the focus after a confirmed Remove', () => {
    function goesOnRemoval(userId: string) {
      refreshCampaign.mockImplementation(async () => {
        current = { ...current, memberships: current.memberships?.filter((m) => m.userId !== userId) };
      });
    }
    async function removeMember(name: string, title = 'Remove player') {
      pick(name, 'Remove');
      fireEvent.click(within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(showToast).toHaveBeenCalled());
    }

    it("goes to the next member's first control", async () => {
      // A member after the next one: your own row, before the removed one, must not shift the count.
      current = { ...table(), memberships: [...table().memberships!, { userId: 'ola', role: 'PLAYER', user: { displayName: 'Ola' } }] } as unknown as Campaign;
      goesOnRemoval('pia');
      openMembers();
      await removeMember('Pia');

      await waitFor(() => expect(picker('Sam')).toHaveFocus());
      expect(document.activeElement).not.toBe(document.body);
    });

    it('goes to the member before when the last one is removed', async () => {
      current = table();
      goesOnRemoval('sam');
      openMembers();
      await removeMember('Sam', 'Remove spectator');

      await waitFor(() => expect(picker('Pia')).toHaveFocus());
      expect(document.activeElement).not.toBe(document.body);
    });

    it('goes to Invite Player when no other member has a control', async () => {
      current = { ...campaign(), memberships: [
        { userId: 'dm', role: 'GM', user: { displayName: 'Tolver' } },
        { userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } },
      ] } as unknown as Campaign;
      goesOnRemoval('pia');
      openMembers();
      await removeMember('Pia');

      await waitFor(() => expect(screen.getByRole('button', { name: /Invite player/ })).toHaveFocus());
      expect(document.activeElement).not.toBe(document.body);
    });

    it('goes back to Remove when the server refuses', async () => {
      current = table();
      invitationsApi.removeCampaignMember.mockRejectedValueOnce(new Error('Request failed'));
      openMembers();
      await removeMember('Pia');

      await waitFor(() => expect(screen.getByRole('button', { name: 'More for Pia' })).toHaveFocus());
    });
  });

  // The crown and the remove button were about 28 pixels square.
  it("gives every control on a member's row a finger's size on a touch screen", async () => {
    invitationsApi.listCampaignInvitations.mockResolvedValue({
      invitations: [{ id: 'inv-1', userId: 'u-gwen', createdAt: '2026-10-18T00:00:00.000Z', expiresAt: null, user: { displayName: 'Gwen' } }],
    });
    current = table();
    openMembers();

    const controls = [
      picker('Pia'),
      screen.getByRole('button', { name: 'More for Pia' }),
      await screen.findByRole('button', { name: 'Withdraw the invitation to Gwen' }),
    ];
    // 44 px boxes: the picker's min-h-11 and the icon buttons' size-11.
    expect(controls[0].className.split(/\s+/)).toContain('min-h-11!');
    for (const control of controls.slice(1)) expect(control.className).toMatch(/(^|\s)size-11!?(\s|$)/);
  });
});

// The page has an address a player can open: they see the members only, with
// nothing to change there.
describe('the tabs by role', () => {
  const tabNames = () => within(screen.getByRole('tablist', { name: 'Settings sections' })).getAllByRole('tab').map((b) => b.textContent);

  it('offers the GM every tab, Rules among them', () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(tabNames()).toEqual(['Campaign', 'Rules']);
  });

  it('shows a player Members only, without the GM seat or Remove', () => {
    viewer.role = 'PLAYER';
    viewer.user = { id: 'pia', platformRole: 'USER' };
    current = {
      ...campaign(),
      memberships: [{ userId: 'dm', role: 'GM', user: { displayName: 'Dana' } }, { userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } }, { userId: 'rok', role: 'PLAYER', user: { displayName: 'Rok' } }],
    } as unknown as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    // One section, no tab bar.
    expect(screen.queryByRole('tablist', { name: 'Settings sections' })).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: 'Members' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: 'General' })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Members and color' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /the GM$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

// Everything on the Campaign tab saves at once; there is no Save button.
describe('the Campaign tab saves at once', () => {
  it('sets when a forgotten session ends by itself', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const select = Array.from(document.querySelectorAll('select')).find((el) => Array.from(el.options).some((o) => o.textContent === '48 hours'))!;
    expect(select.value).toBe('24');
    fireEvent.change(select, { target: { value: '48' } });
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { endSessionAfterHours: 48 }));
  });

  it('saves the name when its box is left, and has no Save button', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
    const box = screen.getByPlaceholderText('My Campaign');
    fireEvent.change(box, { target: { value: 'The Vault' } });
    expect(updateCampaign).not.toHaveBeenCalled();
    fireEvent.blur(box);
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { name: 'The Vault' }));
  });

  it('saves nothing when it closes before the form holds the campaign: it emptied the description', () => {
    current = { ...campaign(), description: 'A long tale.' } as Campaign;
    const Gone = () => {
      const [shown, setShown] = useState(true);
      useEffect(() => setShown(false), []);
      return shown ? <CampaignSettings onClose={onClose} onDeleted={() => undefined} /> : null;
    };
    render(<Gone />);
    expect(updateCampaign).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('writes no old text over a description changed elsewhere while the settings are open', () => {
    current = { ...campaign(), description: 'Old.' } as Campaign;
    const { rerender, unmount } = render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    current = { ...current, description: 'New, from another device.' };
    rerender(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    unmount();
    expect(updateCampaign).not.toHaveBeenCalled();
  });

  it('refuses an emptied name and puts the old one back', () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const box = screen.getByPlaceholderText('My Campaign') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '  ' } });
    fireEvent.blur(box);
    expect(updateCampaign).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Campaign name cannot be empty.', 'error');
    expect(box.value).toBe('The Keep');
  });

  it('puts the name back and says why when the server refuses it', async () => {
    current = campaign();
    updateCampaign.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { data: { message: 'That name is taken' } } }));
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const box = screen.getByPlaceholderText('My Campaign') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'Taken' } });
    fireEvent.blur(box);
    await waitFor(() => expect(box.value).toBe('The Keep'));
    expect(showToast).toHaveBeenCalledWith('That name is taken', 'error');
  });

  it('saves the message cooldown switch and the seconds, kept between 1 and 300, shown only while the cooldown is on', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    refreshCampaign.mockImplementation(async () => { current = { ...current, chatCooldownEnabled: true }; });
    expect(screen.queryByLabelText('Seconds between messages')).toBeNull();
    fireEvent.click(pill('Message cooldown'));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { chatCooldownEnabled: true }));
    const seconds = await screen.findByLabelText('Seconds between messages');
    await waitFor(() => expect(seconds).not.toBeDisabled());
    fireEvent.change(seconds, { target: { value: '500' } });
    fireEvent.blur(seconds);
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { chatCooldownSeconds: 300 }));
  });
});

// Members and Invitations are rows with fixed slots: the role, and one ⋯ menu (Make DM, Remove).
describe('the member rows', () => {
  it('fill the slots by who the member is', () => {
    current = {
      ...campaign(),
      ownerId: 'dm',
      memberships: [
        { userId: 'dm', role: 'GM', characterIds: [], user: { displayName: 'Tolver' } },
        { userId: 'pia', role: 'PLAYER', characterIds: ['a'], user: { displayName: 'Pia' } },
      ],
    } as unknown as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const gm = document.querySelector<HTMLElement>('[data-member-row="dm"]')!;
    const player = document.querySelector<HTMLElement>('[data-member-row="pia"]')!;
    expect(within(gm).getByText(/^DM$/)).toBeTruthy();
    expect(within(gm).queryByRole('combobox')).toBeNull();
    // Only the ⋯ menu, with their color: no role picker.
    expect(within(gm).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['More for Tolver']);
    expect(within(player).getByText('1 sheet')).toBeTruthy();
    expect(within(player).getByRole('combobox', { name: 'Role of Pia' })).toBeTruthy();
    fireEvent.click(within(player).getByRole('button', { name: 'More for Pia' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Color', 'Make DM', 'Remove']);
  });

  it('ask before handing over the GM seat', async () => {
    current = { ...campaign(), memberships: [{ userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } }] } as unknown as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    pick('Pia', 'Make DM');
    const dialog = await screen.findByRole('dialog', { name: 'Hand over the Dungeon Master role' });
    expect(within(dialog).getByRole('list', { name: 'Roles' })).toHaveTextContent('PiaPC to DM');
    expect(within(dialog).getByRole('list', { name: 'Goes with the role' })).toHaveTextContent('NPC sheetsMove to the new DM');
  });

  it('keep Delete campaign for the end, behind the typed name', () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['General', 'Session', 'Chat and players', 'Members', 'Invitations', 'Export', 'Delete campaign']);
    expect(screen.getByRole('button', { name: 'Delete campaign' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'The Keep' } });
    expect(screen.getByRole('button', { name: 'Delete campaign' })).not.toBeDisabled();
  });

  it("keeps the players' AI help switch in its slot, off and disabled, with the reason, while the server has no AI", () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const toggle = screen.getByRole('switch', { name: 'Players may use AI writing help' });
    expect(toggle).toBeDisabled();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('You see every draft in the Notes panel. Not set up on this server.')).toBeTruthy();
    expect(screen.queryByLabelText('Drafts per player per day')).toBeNull();
  });

  it('keeps the cooldown and the AI help, with what each switch opens, in one section', () => {
    serverConfig.data = { ai: { enabled: true } };
    current = { ...campaign(), chatCooldownEnabled: true, playersMayUseAi: true, aiDraftsPerDay: 10 } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const block = within(screen.getByRole('region', { name: 'Chat and players' }));
    expect(block.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Show older messages to new players', 'Message cooldown', 'Players may use AI writing help']);
    expect(block.getByLabelText('Seconds between messages')).toHaveAttribute('id', 'cs-cooldown-seconds');
    expect(block.getByLabelText('Drafts per player per day')).toHaveAttribute('id', 'cs-ai-drafts');
    expect(block.getByText(/Sends the player's text to the AI provider. You see every draft in the Notes panel./)).toBeTruthy();
  });

  it('switches whether new players read older messages, off where the campaign does not say', async () => {
    current = campaign();
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    const row = screen.getByRole('switch', { name: 'Show older messages to new players' });
    expect(row).not.toBeChecked();
    fireEvent.click(row);
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { showOlderMessages: true }));
  });

  it("turns the players' AI help on and saves the drafts a day, one to 100", async () => {
    serverConfig.data = { ai: { enabled: true } };
    current = { ...campaign(), playersMayUseAi: false, aiDraftsPerDay: 10 } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    refreshCampaign.mockImplementation(async () => { current = { ...current, playersMayUseAi: true } as Campaign; });
    const sw = screen.getByRole('switch', { name: 'Players may use AI writing help' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    // The drafts a day belong to the switch: shown only once it is on.
    expect(screen.queryByLabelText('Drafts per player per day')).toBeNull();
    fireEvent.click(sw);
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { playersMayUseAi: true }));
    const drafts = await screen.findByLabelText('Drafts per player per day');
    expect(drafts).toHaveValue(10);
    fireEvent.change(drafts, { target: { value: '500' } });
    fireEvent.blur(drafts);
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { aiDraftsPerDay: 100 }));
  });

  it('opens on the tab it is asked for, as a hint that leads to the rules does', () => {
    render(<CampaignSettings initialTab="rules" onClose={onClose} onDeleted={() => undefined} />);
    expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('radiogroup', { name: 'Reactions' })).toBeNull();
  });

  it('opens at the rule it is asked for', () => {
    render(<CampaignSettings initialTab="rules" initialRule="reactions" onClose={onClose} onDeleted={() => undefined} />);
    expect(screen.getByRole('radiogroup', { name: 'Reactions' })).toBeInTheDocument();
  });

  it('says at the description that everyone reads it', () => {
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(screen.getByText('Everyone in the campaign can read this.')).toBeInTheDocument();
  });
});

describe("a member's color", () => {
  const seated = () => ({
    ...campaign(),
    memberships: [
      { id: 'm1', userId: 'dm', role: 'GM', characterIds: [], color: PLAYER_COLORS[0], user: { id: 'dm', displayName: 'Arlo' } },
      { id: 'm2', userId: 'p1', role: 'PLAYER', characterIds: [], color: PLAYER_COLORS[3], user: { id: 'p1', displayName: 'Ilse' } },
    ],
  }) as unknown as Campaign;

  it('is picked by the GM from the swatches nobody else holds', async () => {
    current = seated();
    invitationsApi.changeCampaignMemberColor.mockReset().mockResolvedValue(undefined);
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    pick('Ilse', 'Color');

    expect(screen.getByRole('radio', { name: `${PLAYER_COLOR_NAMES[0]}, taken by Arlo` })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: PLAYER_COLOR_NAMES[5] }));
    await waitFor(() => expect(refreshCampaign).toHaveBeenCalled());
    expect(invitationsApi.changeCampaignMemberColor).toHaveBeenCalledWith('c1', 'p1', PLAYER_COLORS[5]);
  });

  it('can be changed by a player for themselves alone', () => {
    viewer.role = 'PLAYER';
    viewer.user = { id: 'p1', platformRole: 'USER' };
    current = { ...seated(), userRole: 'PLAYER' } as Campaign;
    render(<CampaignSettings onClose={onClose} onDeleted={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'More for Arlo' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More for Ilse' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Color']);
  });
});
