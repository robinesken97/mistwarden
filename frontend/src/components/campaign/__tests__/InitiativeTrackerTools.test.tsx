// Added for Mistwarden on 2026-12-26.
/** What the DM's menu in the initiative panel offers, the suggested surprise, group rolls and the XP offered after a fight. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '@/stores/gameStore';
import { TokenLayer, TokenType, type CombatantEntry, type Token } from '@/types';

const seat = vi.hoisted(() => ({ role: 'GM', campaign: {} as Record<string, unknown> }));
const socket = vi.hoisted(() => ({
  emit: vi.fn(), on: vi.fn(), off: vi.fn(), emitInitiativeStart: vi.fn(), emitInitiativeEnd: vi.fn(), suggestSurprise: vi.fn(), rollInitiativeGroup: vi.fn(), resetEncounters: vi.fn(),
}));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: seat.role, currentMap: { id: 'map-1' }, viewedMap: { id: 'map-1' }, campaign: seat.campaign }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'alice', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, isConnected: true }) }));
vi.mock('../EncounterLine', () => ({ default: ({ tokenIds }: { tokenIds: string[] }) => <p>Rated {tokenIds.join(' ')}</p> }));
vi.mock('../AskCheckDialog', () => ({ default: () => <p>Asking</p> }));
vi.mock('../StealthWindow', () => ({ default: () => <p>Stealth window</p> }));
vi.mock('../AwardXp', () => ({ default: ({ creatures }: { creatures: Array<{ tokenId: string; on: boolean }> }) => <p>XP for {creatures.map((c) => `${c.tokenId}:${c.on}`).join(' ')}</p> }));

import InitiativeTracker from '../InitiativeTracker';

const token = (id: string, name: string, extra: Partial<Token> = {}): Token => ({
  id, name, characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0,
  conditions: [], metadata: {}, type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, ...extra,
});
const entry = (tokenId: string, name: string, extra: Partial<CombatantEntry> = {}): CombatantEntry => ({
  tokenId, mapId: 'map-1', name, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: 'hostile', characterId: null, ...extra,
});
const HERO = entry('h', 'Hero', { type: 'player', characterId: 'char-h', disposition: 'friendly' });
const order = (combatants: CombatantEntry[], active = false) => act(() => useGameStore.getState().setCombatState({ active, round: active ? 1 : 0, currentTokenId: active ? combatants[0].tokenId : null, turnId: 'turn-1', combatants }));
const menu = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  return screen.getAllByRole('menuitem').map((i) => i.textContent);
};
const choose = (name: string) => { menu(); fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${name}`) })); };

beforeEach(() => {
  vi.clearAllMocks();
  seat.role = 'GM';
  seat.campaign = { id: 'c1', gameSystem: 'FIFTH_EDITION', advancement: 'xp', rules: {} };
  socket.suggestSurprise.mockResolvedValue({ ok: true, surprised: [], unknown: [] });
  socket.rollInitiativeGroup.mockResolvedValue({ ok: true, rolls: [] });
  useGameStore.getState().setTokens([token('g', 'Goblin'), token('o', 'Ogre')]);
});

describe('the menu of the fight', () => {
  it('offers the tools of a 5E campaign that levels by XP, with nobody in the order too', () => {
    order([]);
    render(<InitiativeTracker />);
    expect(screen.getByRole('button', { name: 'Pass time' })).toBeInTheDocument();
    expect(menu()).toEqual(['Ask for a check', 'Compare Stealth', 'Look for encountersBrings a dismissed one back.', 'Award XP']);
  });

  it('leaves out XP at milestones, and all of it in another system', () => {
    seat.campaign = { ...seat.campaign, advancement: 'milestone' };
    order([HERO]);
    const { unmount } = render(<InitiativeTracker />);
    expect(menu()).toEqual(['Ask for a check', 'Compare Stealth', 'Look for encountersBrings a dismissed one back.', 'Pass time']);
    unmount();
    seat.campaign = { id: 'c1', gameSystem: 'FANTASY_D20', advancement: 'xp', rules: {} };
    order([]);
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pass time' })).toBeInTheDocument();
  });

  it.each(['PLAYER', 'SPECTATOR'])('is absent for a %s, and so is how hard the fight is', (role) => {
    seat.role = role;
    order([HERO, entry('g', 'Goblin')]);
    render(<InitiativeTracker />);
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.queryByText(/^Rated/)).toBeNull();
  });

  it('opens the windows', () => {
    order([HERO]);
    render(<InitiativeTracker />);
    choose('Ask for a check');
    expect(screen.getByText('Asking')).toBeInTheDocument();
    choose('Compare Stealth');
    expect(screen.getByText('Stealth window')).toBeInTheDocument();
  });

  it('has the map looked at anew for an encounter that was dismissed', async () => {
    socket.resetEncounters.mockResolvedValue({ ok: true });
    order([]);
    render(<InitiativeTracker />);
    choose('Look for encounters');
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/^Looked again\./), 'info'));
  });

  it('does not offer to look for encounters where the table has switched them off', () => {
    seat.campaign = { ...seat.campaign, automation: { encounters: 'off' } };
    order([]);
    render(<InitiativeTracker />);
    expect(menu().join()).not.toContain('Look for encounters');
  });

  it('rates the fight while it is set up, and no longer once it runs', () => {
    order([HERO, entry('g', 'Goblin')]);
    render(<InitiativeTracker />);
    expect(screen.getByText('Rated h g')).toBeInTheDocument();
    order([HERO, entry('g', 'Goblin')], true);
    expect(screen.queryByText(/^Rated/)).toBeNull();
  });
});

describe('Roll for all creatures', () => {
  it('rolls for those without a value, one request a map', async () => {
    order([HERO, entry('g', 'Goblin', { initiative: null }), entry('o', 'Ogre', { initiative: null, mapId: 'map-2' })]);
    render(<InitiativeTracker />);
    choose('Roll for all creatures');
    await act(async () => {});
    expect(socket.rollInitiativeGroup.mock.calls).toEqual([[{ mapId: 'map-1', tokenIds: ['g'] }], [{ mapId: 'map-2', tokenIds: ['o'] }]]);
  });

  it("leaves the players' own characters out, by their token or their sheet, and says so", async () => {
    seat.campaign = { ...seat.campaign, memberships: [{ userId: 'p1', role: 'PLAYER' }, { userId: 'dm', role: 'GM' }], characters: [{ id: 'char-pet', userId: 'p1' }, { id: 'char-smith', userId: 'dm' }] };
    const party = [{ ...HERO, initiative: null }, entry('pet', 'Companion', { initiative: null, characterId: 'char-pet' })];
    order([...party, entry('s', 'Smith', { initiative: null, characterId: 'char-smith' })]);
    const { unmount } = render(<InitiativeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Players’ characters are left out.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /^Roll for all creatures/ }));
    await act(async () => {});
    expect(socket.rollInitiativeGroup.mock.calls).toEqual([[{ mapId: 'map-1', tokenIds: ['s'] }]]);
    unmount();
    order(party);
    render(<InitiativeTracker />);
    expect(menu().join()).not.toContain('Roll for all');
  });

  it('is not offered once everyone has one, and says a refusal', async () => {
    order([HERO]);
    const { unmount } = render(<InitiativeTracker />);
    expect(menu().join()).not.toContain('Roll for all');
    unmount();
    socket.rollInitiativeGroup.mockResolvedValue({ ok: false, error: 'Map not found' });
    order([entry('g', 'Goblin', { initiative: null })]);
    render(<InitiativeTracker />);
    choose('Roll for all creatures');
    await act(async () => {});
    expect(showToast).toHaveBeenCalledWith('Map not found', 'error');
  });
});

describe('who is surprised', () => {
  const surprised = (name: string) => screen.getByRole('switch', { name: `${name} surprised` });
  const start = async () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start combat' })); });
  /** The dialog's button stands after the panel's. */
  const confirm = () => fireEvent.click(screen.getAllByRole('button', { name: 'Start combat' }).slice(-1)[0]);

  it('comes ticked as the server suggests, with the reason, and leaves open what it cannot tell', async () => {
    socket.suggestSurprise.mockResolvedValue({ ok: true, surprised: ['g'], unknown: ['o'], reasons: ['Heavy rain'] });
    order([HERO, entry('g', 'Goblin'), entry('o', 'Ogre')]);
    render(<InitiativeTracker />);
    await start();
    expect(surprised('Goblin')).toBeChecked();
    expect(screen.getByText('Notices no opponent.')).toBeInTheDocument();
    expect(screen.getByText('Counted: Heavy rain')).toBeInTheDocument();
    expect(surprised('Ogre')).not.toBeChecked();
    expect(screen.getByText('No passive Perception to judge by.')).toBeInTheDocument();
    confirm();
    expect(socket.emitInitiativeStart).toHaveBeenCalledWith({ surprised: ['g'] });
  });

  it('never changes back what the DM switched, neither by a late answer nor by the next one', async () => {
    let answer: (a: object) => void = () => {};
    socket.suggestSurprise.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    order([HERO, entry('g', 'Goblin'), entry('o', 'Ogre', { surprised: true })]);
    render(<InitiativeTracker />);
    await start();
    fireEvent.click(surprised('Goblin'));
    fireEvent.click(surprised('Goblin'));
    fireEvent.click(surprised('Ogre'));
    await act(async () => answer({ ok: true, surprised: ['g', 'o'], unknown: [] }));
    expect(surprised('Goblin')).not.toBeChecked();
    expect(surprised('Ogre')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    socket.suggestSurprise.mockResolvedValue({ ok: true, surprised: ['g', 'o', 'h'], unknown: [] });
    await start();
    expect(surprised('Goblin')).not.toBeChecked();
    expect(surprised('Ogre')).not.toBeChecked();
    expect(surprised('Hero')).toBeChecked();
  });

  it('goes from the screen of a DM who has handed the seat over', async () => {
    order([HERO]);
    const { rerender } = render(<InitiativeTracker />);
    await start();
    seat.role = 'PLAYER';
    rerender(<InitiativeTracker />);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows a refusal and still starts', async () => {
    socket.suggestSurprise.mockResolvedValue({ ok: false, error: 'No answer from the server.' });
    order([HERO]);
    render(<InitiativeTracker />);
    await start();
    expect(screen.getByRole('alert')).toHaveTextContent('No answer from the server.');
    confirm();
    expect(socket.emitInitiativeStart).toHaveBeenCalledWith({ surprised: [] });
  });
});

describe('XP after a fight', () => {
  const FIGHT = [HERO, entry('g', 'Goblin'), entry('m', 'Mule', { disposition: 'friendly' })];
  const end = () => {
    choose('End combat');
    fireEvent.click(screen.getAllByRole('button', { name: 'End combat' }).slice(-1)[0]);
  };

  it('is offered once the server has ended it, with the hostile creatures on, and only once', () => {
    order(FIGHT, true);
    const { rerender } = render(<InitiativeTracker />);
    end();
    expect(socket.emitInitiativeEnd).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^XP for/)).toBeNull();
    order([]);
    expect(screen.getByText('XP for g:true m:false')).toBeInTheDocument();
    rerender(<InitiativeTracker />);
    expect(screen.getAllByText(/^XP for/)).toHaveLength(1);
  });

  it('is not offered on a page that did not end the fight, nor at milestones', () => {
    order(FIGHT, true);
    const { unmount } = render(<InitiativeTracker />);
    order([]);
    expect(screen.queryByText(/^XP for/)).toBeNull();
    unmount();
    seat.campaign = { ...seat.campaign, advancement: 'milestone' };
    order(FIGHT, true);
    render(<InitiativeTracker />);
    end();
    order([]);
    expect(screen.queryByText(/^XP for/)).toBeNull();
  });
});
