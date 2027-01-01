// Added for Mistwarden on 2026-12-26.
/** Ask for a check: who is asked as it opens, and what is sent for each kind of roll. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import { TokenLayer, TokenType, type Token } from '@/types';

const socket = vi.hoisted(() => ({ requestCheck: vi.fn() }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: {
    id: 'c1',
    memberships: [{ userId: 'dm', role: 'GM' }, { userId: 'p1', role: 'PLAYER' }, { userId: 'p2', role: 'PLAYER' }],
    characters: [...[['char-aria', 'Aria', 'p1'], ['char-borin', 'Borin', 'p2'], ['char-smith', 'Smith', 'dm']].map(([id, name, userId]) => ({ id, name, userId, gameSystem: 'FIFTH_EDITION' })),
      { id: 'char-odd', name: 'Odd', userId: 'p2', gameSystem: 'HORROR_D100' }, { id: 'char-old', name: 'Old', userId: 'p1', gameSystem: null }],
  } }),
  useOptionalCampaign: () => null,
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));

import AskCheckDialog from '../AskCheckDialog';

const token = (id: string, name: string, type: TokenType, characterId: string | null = null): Token => ({
  id, name, characterId, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0,
  conditions: [], metadata: {}, type, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null,
});
const onClose = vi.fn();
const ask = () => userEvent.click(screen.getByRole('button', { name: 'Ask' }));
const pick = async (field: string, option: string | RegExp) => {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
// Aria stands on the map, Borin does not.
const PARTY = [{ tokenId: 'aria' }, { characterId: 'char-borin' }];

beforeEach(() => {
  vi.clearAllMocks();
  socket.requestCheck.mockResolvedValue({ ok: true, request: { requestId: 'r', label: 'Wisdom (Perception) Check', creatures: [{}, {}] } });
  useGameStore.getState().setTokens([token('aria', 'Aria', TokenType.PLAYER, 'char-aria'), token('ogre', 'Ogre', TokenType.NPC), token('odd', 'Odd', TokenType.PLAYER, 'char-odd'), token('crate', 'Crate', TokenType.OBJECT)]);
});

it('asks the party for the skill with its own ability, no DC', async () => {
  render(<AskCheckDialog onClose={onClose} />);
  expect(within(screen.getByRole('list', { name: 'Who' })).getAllByRole('button', { name: /^Remove/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Remove Aria', 'Remove Borin']);
  await ask();
  expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception' } });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('sends another ability, and the DC with whether it is shown', async () => {
  render(<AskCheckDialog onClose={onClose} />);
  await pick('Skill', /^Intimidation/);
  await pick('With', 'Strength');
  const shown = screen.getByRole('switch', { name: 'Show the DC' });
  expect(shown).toBeDisabled();
  await userEvent.type(screen.getByLabelText('DC'), '15');
  await userEvent.click(shown);
  await ask();
  expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'intimidation', ability: 'str' }, dc: 15, showDc: true });
});

it('says that a check needs sight, which a saving throw never does', async () => {
  render(<AskCheckDialog onClose={onClose} />);
  await userEvent.click(screen.getByRole('switch', { name: 'Needs sight' }));
  await ask();
  expect(socket.requestCheck).toHaveBeenLastCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception', sight: true } });
  await userEvent.click(screen.getByRole('radio', { name: 'Saving throw' }));
  expect(screen.queryByRole('switch', { name: 'Needs sight' })).toBeNull();
  await ask();
  expect(socket.requestCheck).toHaveBeenLastCalledWith({ targets: PARTY, check: { kind: 'save', ability: 'str' } });
});

it('asks one creature for a saving throw, and keeps a DC to the DM', async () => {
  render(<AskCheckDialog onClose={onClose} />);
  await userEvent.click(screen.getByRole('button', { name: 'Remove Aria' }));
  await userEvent.click(screen.getByRole('button', { name: 'Remove Borin' }));
  expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Add creature' }));
  const picker = await screen.findByRole('dialog', { name: 'Add creatures' });
  expect(within(picker).queryByText('Crate')).toBeNull();
  // A sheet of another system would have the whole request refused.
  expect(within(picker).queryByText('Odd')).toBeNull();
  expect(within(picker).queryByText('Old')).toBeNull();
  await userEvent.click(within(picker).getByRole('button', { name: 'Add Ogre' }));
  await userEvent.click(within(picker).getByRole('button', { name: 'Done' }));
  await userEvent.click(screen.getByRole('radio', { name: 'Saving throw' }));
  await pick('Ability', 'Dexterity');
  await userEvent.type(screen.getByLabelText('DC'), '12');
  await ask();
  expect(socket.requestCheck).toHaveBeenCalledWith({ targets: [{ tokenId: 'ogre' }], check: { kind: 'save', ability: 'dex' }, dc: 12 });
});

it('refuses a DC of 0 before it is sent, and stays open on a refusal with its message', async () => {
  render(<AskCheckDialog onClose={onClose} />);
  await userEvent.type(screen.getByLabelText('DC'), '0');
  expect(screen.getByRole('alert')).toHaveTextContent('A whole number from 1 to 99.');
  expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  await userEvent.clear(screen.getByLabelText('DC'));
  socket.requestCheck.mockResolvedValue({ ok: false, error: 'Too many requests are open. Close one first.' });
  await ask();
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests are open. Close one first.');
  expect(onClose).not.toHaveBeenCalled();
});
