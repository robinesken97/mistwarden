// Added for Mistwarden on 2026-12-26.
/** Ask for a check: who is asked as it opens, and what is sent for each kind of roll. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { useHidden } from '@/components/sheet/tab-sheet/hiding';
import { TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import type { MapArea } from '@/types/areas';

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
const open = (props: Partial<Parameters<typeof AskCheckDialog>[0]> = {}) => render(<ToastProvider><AskCheckDialog onClose={onClose} {...props} /></ToastProvider>);
const ask = () => userEvent.click(screen.getByRole('button', { name: 'Ask' }));
const pick = async (field: string, option: string | RegExp) => {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
// Aria stands on the map, Borin does not.
const PARTY = [{ tokenId: 'aria' }, { characterId: 'char-borin' }];

beforeEach(() => {
  vi.clearAllMocks();
  useAreasOnScreen.setState({ areas: [], walls: [], map: null });
  useHidden.setState({}, true);
  socket.requestCheck.mockResolvedValue({ ok: true, request: { requestId: 'r', label: 'Wisdom (Perception) Check', creatures: [{}, {}] } });
  useGameStore.getState().setTokens([token('aria', 'Aria', TokenType.PLAYER, 'char-aria'), token('ogre', 'Ogre', TokenType.NPC), token('odd', 'Odd', TokenType.PLAYER, 'char-odd'), token('crate', 'Crate', TokenType.OBJECT)]);
});

it('asks the party for the skill with its own ability, no DC', async () => {
  open();
  expect(within(screen.getByRole('list', { name: 'Who' })).getAllByRole('button', { name: /^Remove/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Remove Aria', 'Remove Borin']);
  await ask();
  expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception' } });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('sends another ability, and the DC with whether it is shown', async () => {
  open();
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
  open();
  await userEvent.click(screen.getByRole('switch', { name: 'Needs sight' }));
  await ask();
  expect(socket.requestCheck).toHaveBeenLastCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception', sight: true } });
  await userEvent.click(screen.getByRole('radio', { name: 'Saving throw' }));
  expect(screen.queryByRole('switch', { name: 'Needs sight' })).toBeNull();
  await ask();
  expect(socket.requestCheck).toHaveBeenLastCalledWith({ targets: PARTY, check: { kind: 'save', ability: 'str' } });
});

it('asks one creature for a saving throw, and keeps a DC to the DM', async () => {
  open();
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
  open();
  await userEvent.type(screen.getByLabelText('DC'), '0');
  expect(screen.getByRole('alert')).toHaveTextContent('A whole number from 1 to 99.');
  expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  await userEvent.clear(screen.getByLabelText('DC'));
  socket.requestCheck.mockResolvedValue({ ok: false, error: 'Too many requests are open. Close one first.' });
  await ask();
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests are open. Close one first.');
  expect(onClose).not.toHaveBeenCalled();
});

describe('what it is for', () => {
  const PIT = { id: 'pit', label: 'Spiked pit', audience: 'GM', detectDc: 15, disableDc: 13, triggers: [] } as unknown as MapArea;
  beforeEach(() => useAreasOnScreen.setState({ areas: [PIT], walls: [], map: { id: 'm1', gridSize: 50 } as CampaignMap }));

  it('looks for a trap with its own DC, which the server knows', async () => {
    open();
    await pick('What it is for', 'Spiked pit');
    expect(screen.getByLabelText('DC')).toHaveValue('15');
    expect(screen.queryByRole('switch', { name: 'Show the DC' })).toBeNull();
    await ask();
    expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception' }, purpose: { kind: 'trap', areaId: 'pit' } });
  });

  it('takes the DM\'s own DC, remembers what it is for, and has a way back', async () => {
    open();
    await pick('What it is for', 'Spiked pit');
    await userEvent.clear(screen.getByLabelText('DC'));
    await userEvent.type(screen.getByLabelText('DC'), '18');
    await userEvent.click(screen.getByRole('button', { name: 'Back to 15' }));
    expect(screen.getByLabelText('DC')).toHaveValue('15');
    await userEvent.clear(screen.getByLabelText('DC'));
    await userEvent.type(screen.getByLabelText('DC'), '18');
    await ask();
    expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception' }, dc: 18 });
    await waitFor(() => expect(useTableCards.getState().held.r).toEqual({ kind: 'trap', areaId: 'pit' }));
  });

  it('looks for somebody who hides, with no DC', async () => {
    useHidden.setState({ ogre: { mapId: 'm1', total: 14 } });
    open();
    await pick('What it is for', 'Ogre');
    expect(screen.queryByLabelText('DC')).toBeNull();
    await ask();
    expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'perception' }, purpose: { kind: 'hidden', tokenId: 'ogre' } });
  });

  it('is rolled against another creature\'s check', async () => {
    open();
    await pick('Skill', /^Stealth/);
    await pick('What it is for', 'Against another creature');
    expect(screen.getByRole('combobox', { name: 'Their check' })).toHaveTextContent('Perception');
    await ask();
    expect(socket.requestCheck).toHaveBeenCalledWith({ targets: PARTY, check: { kind: 'skill', skill: 'stealth' }, purpose: { kind: 'contest', against: { tokenId: 'ogre' }, check: { kind: 'skill', skill: 'perception' } } });
  });

  it('opens for one creature to disarm a trap, and a failure may set it off', async () => {
    open({ disarm: { areaId: 'pit', tokenId: 'aria' } });
    expect(screen.getByRole('combobox', { name: 'What it is for' })).toHaveTextContent('Spiked pit');
    await userEvent.click(screen.getByRole('switch', { name: 'Failure sets it off' }));
    await ask();
    expect(socket.requestCheck).toHaveBeenCalledWith({ targets: [{ tokenId: 'aria' }], check: { kind: 'tool', tool: "Thieves' Tools" }, purpose: { kind: 'disarm', areaId: 'pit', setsOff: true } });
  });

  it('marks whoever is helped, and a save takes neither', async () => {
    open();
    await userEvent.click(screen.getByRole('switch', { name: 'Somebody helps' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Borin is helped' }));
    await ask();
    expect(socket.requestCheck).toHaveBeenLastCalledWith({ targets: [PARTY[0], { ...PARTY[1], helped: true }], check: { kind: 'skill', skill: 'perception' } });
    await userEvent.click(screen.getByRole('radio', { name: 'Saving throw' }));
    expect(screen.queryByRole('combobox', { name: 'What it is for' })).toBeNull();
    await ask();
    expect(socket.requestCheck).toHaveBeenLastCalledWith({ targets: PARTY, check: { kind: 'save', ability: 'str' } });
  });
});
