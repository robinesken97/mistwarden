// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * Which characters the invitation offers to bring along.
 *
 * The same rule the server applies when the invitation is accepted, and when
 * a character is assigned from the Characters page: a character joins only a
 * campaign of its own game system, and a Flexible character only a Flexible
 * campaign. The dialog offered Flexible characters to every campaign and
 * every character to a Flexible one, which the server now refuses.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InvitationModal from '../InvitationModal';
import { CampaignStatus, GameSystem, InvitationStatus, type CampaignInvitation, type Character } from '@/types';

vi.mock('@/services/api', () => {
  const client = { listCharacters: vi.fn(), acceptInvitation: vi.fn(), declineInvitation: vi.fn() };
  return { api: client, default: client };
});
import { api } from '@/services/api';
const listCharacters = api.listCharacters as ReturnType<typeof vi.fn>;
const acceptInvitation = api.acceptInvitation as ReturnType<typeof vi.fn>;

const character = (name: string, gameSystem: GameSystem | null, campaignId: string | null = null) =>
  ({ id: `c-${name}`, name, gameSystem, campaignId, tokenImageUrl: null }) as unknown as Character;

const invitationTo = (gameSystem: GameSystem | null): CampaignInvitation => ({
  id: 'inv-1',
  campaignId: 'camp-1',
  userId: 'u1',
  status: InvitationStatus.PENDING,
  createdAt: '2026-09-28T00:00:00.000Z',
  expiresAt: null,
  campaign: { id: 'camp-1', name: 'The Table', description: null, gameSystem, status: CampaignStatus.ACTIVE },
});

const offered = async (gameSystem: GameSystem | null) => {
  render(<InvitationModal invitation={invitationTo(gameSystem)} onClose={vi.fn()} onAccept={vi.fn()} onDecline={vi.fn()} />);
  await screen.findByText('Select characters');
  await vi.waitFor(() => expect(screen.queryByText('Loading characters')).toBeNull());
  return ['Dwarf', 'Wanderer', 'Oracle', 'Taken'].filter((name) => screen.queryByText(name) !== null);
};

beforeEach(() => {
  vi.clearAllMocks();
  listCharacters.mockResolvedValue({
    characters: [
      character('Dwarf', GameSystem.FIFTH_EDITION),
      character('Wanderer', null),
      character('Oracle', GameSystem.FANTASY_D20),
      character('Taken', GameSystem.FIFTH_EDITION, 'elsewhere'),
    ],
  });
});

describe('InvitationModal', () => {
  it('offers a 5E campaign only unassigned 5E characters', async () => {
    expect(await offered(GameSystem.FIFTH_EDITION)).toEqual(['Dwarf']);
  });

  it('offers a Flexible campaign only unassigned Flexible characters', async () => {
    expect(await offered(null)).toEqual(['Wanderer']);
  });

  // A campaign stored with a system this build does not have, such as the
  // value of one the app no longer supports, takes characters as one with none.
  it('offers a campaign of a system this build does not have what it offers a Flexible one', async () => {
    expect(await offered('SOMETHING_ELSE' as GameSystem)).toEqual(['Wanderer']);
  });

  // A failed load showed "No compatible characters available", as if the
  // player had none, and wrote the reason to the console alone.
  it('says the characters could not be loaded, and why', async () => {
    listCharacters.mockRejectedValue({ response: { status: 429, data: { message: 'Too many requests, please slow down' } } });
    render(<InvitationModal invitation={invitationTo(GameSystem.FIFTH_EDITION)} onClose={vi.fn()} onAccept={vi.fn()} onDecline={vi.fn()} />);
    expect(await screen.findByText('Your characters could not be loaded: Too many requests, please slow down')).toBeTruthy();
    expect(screen.queryByText('No compatible characters available')).toBeNull();
  });

  // It named the campaign's owner, who no longer runs a game handed over.
  it('names the member who runs the campaign as its DM', async () => {
    const handedOver = invitationTo(GameSystem.FIFTH_EDITION);
    handedOver.campaign = { ...handedOver.campaign!, owner: { displayName: 'Olwen the Owner' }, gm: { displayName: 'Dara the DM' } };
    render(<InvitationModal invitation={handedOver} onClose={vi.fn()} onAccept={vi.fn()} onDecline={vi.fn()} />);
    expect(await screen.findByText('Dara the DM')).toBeTruthy();
    expect(screen.queryByText('Olwen the Owner')).toBeNull();
  });

  it('offers each character as a checkbox named by its name and system, chosen with a click on the row', async () => {
    render(<InvitationModal invitation={invitationTo(GameSystem.FIFTH_EDITION)} onClose={vi.fn()} onAccept={vi.fn()} onDecline={vi.fn()} />);
    const box = await screen.findByRole('checkbox', { name: /Dwarf.*5E/ });
    expect(box).not.toBeChecked();
    fireEvent.click(screen.getByText('Dwarf'));
    expect(box).toBeChecked();
    expect(screen.getByRole('heading', { name: /^Select characters\s*optional$/, level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'Accept' })).toHaveAttribute('type', 'button');
  });

  // A new player has no character yet: the way to one leads through the invitation, for its campaign.
  it('offers a player with no character to bring to make one, accepting first', async () => {
    listCharacters.mockResolvedValue({ characters: [] });
    acceptInvitation.mockResolvedValue({});
    const onAccept = vi.fn();
    render(<InvitationModal invitation={invitationTo(GameSystem.FIFTH_EDITION)} onClose={vi.fn()} onAccept={onAccept} onDecline={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Accept and create character' }));
    await vi.waitFor(() => expect(onAccept).toHaveBeenCalledWith(true));
    expect(acceptInvitation).toHaveBeenCalledWith('inv-1', []);
  });

  // Several can come along: choose two, take one back, and exactly the one left is sent.
  it('sends the characters left chosen when the invitation is accepted', async () => {
    listCharacters.mockResolvedValue({ characters: [character('Dwarf', GameSystem.FIFTH_EDITION), character('Elf', GameSystem.FIFTH_EDITION), character('Gnome', GameSystem.FIFTH_EDITION)] });
    acceptInvitation.mockResolvedValue({});
    const onAccept = vi.fn();
    render(<InvitationModal invitation={invitationTo(GameSystem.FIFTH_EDITION)} onClose={vi.fn()} onAccept={onAccept} onDecline={vi.fn()} />);
    const dwarf = await screen.findByRole('checkbox', { name: /Dwarf/ });
    const elf = screen.getByRole('checkbox', { name: /Elf/ });
    fireEvent.click(dwarf);
    fireEvent.click(elf);
    expect(dwarf).toBeChecked();
    expect(elf).toBeChecked();
    fireEvent.click(dwarf);
    expect(dwarf).not.toBeChecked();
    expect(screen.getByRole('group', { name: 'Characters to bring' })).toContainElement(elf);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await vi.waitFor(() => expect(onAccept).toHaveBeenCalled());
    expect(acceptInvitation).toHaveBeenCalledWith('inv-1', ['c-Elf']);
  });

  // The Modal's own footer row: two short labels share it at equal width on a phone.
  it('keeps both footer buttons in one wrapper, Decline soft and Accept the only filled one', async () => {
    render(<InvitationModal invitation={invitationTo(GameSystem.FIFTH_EDITION)} onClose={vi.fn()} onAccept={vi.fn()} onDecline={vi.fn()} />);
    await screen.findByRole('checkbox', { name: /Dwarf/ });
    const decline = screen.getByRole('button', { name: 'Decline' });
    const accept = screen.getByRole('button', { name: 'Accept' });
    expect(decline.parentElement).toBe(accept.parentElement);
    expect(decline.className).toMatch(/bg-fill/);
    expect(decline.className).not.toMatch(/bg-danger/);
    expect(accept.className).toMatch(/bg-accent/);
  });

  // The error line stands outside the scrolling body, above the buttons, in the danger colour.
  it('shows why the characters could not be loaded outside the scrolling body, in the danger colour', async () => {
    listCharacters.mockRejectedValue(new Error('offline'));
    render(<InvitationModal invitation={invitationTo(GameSystem.FIFTH_EDITION)} onClose={vi.fn()} onAccept={vi.fn()} onDecline={vi.fn()} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your characters could not be loaded');
    expect(alert.closest('.overflow-y-auto')).toBeNull();
    expect(alert.closest('p')?.className).toMatch(/text-danger-ink!/);
    // The group's note already says the player can join without characters: no second sentence for it.
    expect(screen.queryByText('You can still join without characters and add them later.')).toBeNull();
  });
});
