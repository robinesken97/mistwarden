/**
 * A roster character's menu, as each viewer is shown it: its items in
 * order, their icons and how they look (test/characterMenuRows.ts), and what
 * each does. These pin the menu as it is, so a change to how it is built
 * shows as a change here.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { CampaignRole, type RosterMember } from '@/types';
import { useOpenSheet } from '@/stores/openSheetStore';
import { useGameStore } from '@/stores/gameStore';
import { useStandIns } from '@/utils/standIns';
import { characterMenuRows, openCharacterMenu } from '@/test/characterMenuRows';

const h = vi.hoisted(() => ({
  seat: { role: 'GM', userId: 'dm' },
  others: [] as Array<{ userId: string; role: string }>,
  /** The campaign's sheets with the NPC mark, which only the DM is sent. */
  sheets: [] as Array<{ id: string; npc?: boolean }>,
  currentMap: { id: 'map-1', width: 20, height: 20 } as { id: string; width: number; height: number } | null,
  api: {
    getCampaignCharacters: vi.fn(),
    getCharacter: vi.fn(),
    assignCharacterToCampaign: vi.fn(),
    addToken: vi.fn(),
    setCharacterNpc: vi.fn(),
  },
  emitCharacterTemporaryHp: vi.fn(),
  tableRoll: vi.fn(),
}));

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', memberships: [{ userId: h.seat.userId, role: h.seat.role }, ...h.others], characters: h.sheets },
    refreshCampaign: vi.fn(),
    // The table on another map than the one on screen, which Add to map uses.
    currentMap: h.currentMap ? { ...h.currentMap, id: 'map-table' } : null,
    viewedMap: h.currentMap,
    userRole: h.seat.role,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { on: vi.fn(), off: vi.fn(), emitCharacterTemporaryHp: h.emitCharacterTemporaryHp } }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: h.seat.userId } }) }));
vi.mock('@/services/api', () => ({ api: h.api, default: h.api }));
vi.mock('@/hooks/useTableRoll', () => ({ useTableRoll: () => h.tableRoll }));
vi.mock('../../character/CharacterSheetEditorModal', () => ({
  default: ({ character }: { character: { id: string } }) => <div role="dialog" aria-label={`Editor of ${character.id}`} />,
}));
vi.mock('../CharacterRollPicker', () => ({
  default: ({ characterId, anchorX, anchorY, onRoll }: { characterId: string; anchorX: number; anchorY: number; onRoll: (expression: string, purpose: string) => void }) => (
    <div data-testid="character-rolls">
      {`${characterId} at ${anchorX}, ${anchorY}`}
      <button type="button" onClick={() => onRoll('1d20', 'Check')}>Roll d20</button>
    </div>
  ),
}));

import CampaignRoster from '../CampaignRoster';
import { LayoutProvider } from '@/contexts/LayoutContext';

const member = (userId: string, userName: string, role: CampaignRole): RosterMember => ({
  userId, userName, userAvatar: null, role, joinedAt: '2026-10-01T00:00:00.000Z',
  characters: role === CampaignRole.GM ? [] : [{
    id: `${userId}-char`, name: `${userName}'s hero`, tokenImageUrl: null, gameSystem: null, userId, hp: { current: 7, max: 10, temp: 0 },
  }],
});

beforeEach(() => {
  useOpenSheet.setState({ asked: null });
  h.seat.role = 'GM';
  h.seat.userId = 'dm';
  h.sheets = [];
  h.currentMap = { id: 'map-1', width: 20, height: 20 };
  h.api.getCampaignCharacters.mockReset().mockResolvedValue({
    roster: [member('dm', 'Mara', CampaignRole.GM), member('p1', 'Ash', CampaignRole.PLAYER), member('p2', 'Bea', CampaignRole.PLAYER)],
  });
  h.api.getCharacter.mockReset().mockImplementation(async (id: string) => ({ character: { id } }));
  h.api.assignCharacterToCampaign.mockReset().mockResolvedValue({});
  h.api.addToken.mockReset().mockImplementation(async () => ({ token: { id: 'tok-new' } }));
  useGameStore.getState().clearGameState();
});

// The title holds a system pill after its last word, so a name is found by the title's own text.
const rowNamed = (name: string) => screen.findByText((_, el) => !!el?.classList.contains('row-title') && !!el.textContent?.startsWith(name));

async function rightClick(name: string) {
  fireEvent.contextMenu(await rowNamed(name), { clientX: 40, clientY: 60 });
}

const EVERY_ITEM = [
  '[eye] View character sheet',
  '[dices] Roll',
  '[square-pen] Edit character sheet',
  '[map-pin] Add to map',
  '---',
  '[x] Remove character from campaign (danger)',
];

describe("a roster character's menu", () => {
  it('opens from the row\'s own button too, with the same entries, and not the sheet', async () => {
    render(<CampaignRoster />);
    const more = await screen.findByRole('button', { name: "More for Ash's hero" });
    expect(more).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.click(more);
    expect(characterMenuRows()).toEqual(EVERY_ITEM);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(useOpenSheet.getState().asked).toBeNull();
  });

  it('leaves leaving the campaign to Campaign info, and names the overview', async () => {
    const dm = render(<CampaignRoster />);
    expect(await screen.findByRole('button', { name: 'Party overview' })).toHaveTextContent('Overview');
    dm.unmount();
    h.seat.role = 'PLAYER';
    h.seat.userId = 'p1';
    render(<CampaignRoster />);
    await rowNamed("Ash's hero");
    expect(screen.queryByRole('button', { name: 'Leave campaign' })).toBeNull();
  });

  it("offers the DM everything on a player's character", async () => {
    render(<CampaignRoster />);
    await rightClick("Ash's hero");

    expect(characterMenuRows()).toEqual(EVERY_ITEM);
    expect(openCharacterMenu()!.getAttribute('style')).toBe('left: 40px; top: 60px; visibility: visible;');
  });

  it('offers the DM no Add to map with no map showing', async () => {
    h.currentMap = null;
    render(<CampaignRoster />);
    await rightClick("Ash's hero");

    expect(characterMenuRows()).toEqual(EVERY_ITEM.filter((r) => !r.includes('Add to map')));
  });

  it('offers a player all but Add to map on their own character', async () => {
    h.seat = { role: 'PLAYER', userId: 'p1' };
    render(<CampaignRoster />);
    await rightClick("Ash's hero");

    expect(characterMenuRows()).toEqual(EVERY_ITEM.filter((r) => !r.includes('Add to map')));
  });

  it("offers a player the sheet alone on another player's character", async () => {
    h.seat = { role: 'PLAYER', userId: 'p1' };
    render(<CampaignRoster />);
    await rightClick("Bea's hero");

    expect(characterMenuRows()).toEqual(['[eye] View character sheet']);
  });

  it('offers a spectator the sheet and Remove character from campaign on their own character, and the sheet alone on another', async () => {
    h.seat = { role: 'SPECTATOR', userId: 'p1' };
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    expect(characterMenuRows()).toEqual(['[eye] View character sheet', '---', '[x] Remove character from campaign (danger)']);
    fireEvent.mouseDown(document.body);

    await rightClick("Bea's hero");
    expect(characterMenuRows()).toEqual(['[eye] View character sheet']);
  });
});

describe("what a roster character's menu items do", () => {
  async function choose(label: string) {
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })); });
    return openCharacterMenu() === null;
  }

  it('View character sheet opens the sheet and closes the menu', async () => {
    expect(await choose('View character sheet')).toBe(true);
    expect(useOpenSheet.getState().asked?.characterId).toBe('p1-char');
  });

  it('Roll opens the roll picker at the menu’s point and closes the menu', async () => {
    expect(await choose('Roll')).toBe(true);
    expect(screen.getByTestId('character-rolls')).toHaveTextContent('p1-char at 40, 60');
  });

  it('a roll from the menu names the character and its sheet', async () => {
    await choose('Roll');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Roll d20' })); });
    expect(h.tableRoll).toHaveBeenCalledWith(expect.objectContaining({ characterId: 'p1-char', sheetId: 'p1-char' }));
  });

  it('Edit character sheet opens the editor and closes the menu', async () => {
    expect(await choose('Edit character sheet')).toBe(true);
    expect(await screen.findByRole('dialog', { name: 'Editor of p1-char' })).toBeInTheDocument();
  });

  it('Add to map places the character at the middle of the map and closes the menu', async () => {
    expect(await choose('Add to map')).toBe(true);
    expect(h.api.addToken).toHaveBeenCalledWith('c1', 'map-1', expect.objectContaining({ characterId: 'p1-char', position: { x: 10, y: 10 } }));
  });

  it('Remove character from campaign asks first and closes the menu', async () => {
    expect(await choose('Remove character from campaign')).toBe(true);
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(h.api.assignCharacterToCampaign).not.toHaveBeenCalled();
  });
});

describe("a roster character's menu on the compact layout", () => {
  it('is an action sheet named by the character, with the same items', async () => {
    render(<LayoutProvider compact><CampaignRoster /></LayoutProvider>);
    await rightClick("Ash's hero");

    const sheet = screen.getByRole('dialog', { name: "Ash's hero" });
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'View character sheet', 'Roll', 'Edit character sheet', 'Add to map', 'Remove character from campaign', '',
    ]);
    expect(openCharacterMenu()).toBeNull();
  });
});

// Temporary hit points: for whoever may change the character's hit points, in a
// system whose rules have temporary hit points (utils/temporaryHp); the rule
// for a second grant is the dialog's (TemporaryHpDialog.test.tsx).
describe('Temporary hit points on a roster character', () => {
  const inSystem = (gameSystem: string, temp = 0): RosterMember[] => [
    member('dm', 'Mara', CampaignRole.GM),
    ...[member('p1', 'Ash', CampaignRole.PLAYER), member('p2', 'Bea', CampaignRole.PLAYER)].map((m) => ({
      ...m, characters: m.characters.map((c) => ({ ...c, gameSystem, hp: { current: 7, max: 10, temp } })),
    })) as RosterMember[],
  ];
  const TEMPORARY_HP = '[shield-plus] Temporary hit points';

  beforeEach(() => { h.emitCharacterTemporaryHp.mockReset(); });

  it("follows Roll for the DM and for the character's owner", async () => {
    h.api.getCampaignCharacters.mockResolvedValue({ roster: inSystem('FIFTH_EDITION') });
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    expect(characterMenuRows().slice(0, 3)).toEqual(['[eye] View character sheet', '[dices] Roll', TEMPORARY_HP]);
  });

  it("is not offered on another player's character, nor in Horror d100", async () => {
    h.seat = { role: 'PLAYER', userId: 'p1' };
    h.api.getCampaignCharacters.mockResolvedValue({ roster: inSystem('FANTASY_D20') });
    const { unmount } = render(<CampaignRoster />);
    await rightClick("Ash's hero");
    expect(characterMenuRows()).toContain(TEMPORARY_HP);
    fireEvent.keyDown(document, { key: 'Escape' });
    await rightClick("Bea's hero");
    expect(characterMenuRows()).not.toContain(TEMPORARY_HP);
    unmount();

    h.api.getCampaignCharacters.mockResolvedValue({ roster: inSystem('HORROR_D100') });
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    expect(characterMenuRows()).not.toContain(TEMPORARY_HP);
  });

  it('grants them over the socket, asking first when the character has some', async () => {
    h.api.getCampaignCharacters.mockResolvedValue({ roster: inSystem('FIFTH_EDITION', 3) });
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Temporary hit points/ })); });
    fireEvent.change(screen.getByLabelText("Temporary hit points for Ash's hero"), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Grant' }));
    expect(h.emitCharacterTemporaryHp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Take 8' }));

    expect(h.emitCharacterTemporaryHp).toHaveBeenCalledWith({ characterId: 'p1-char', temporary: 8 });
  });

  it.each([['at once where none are held', 0], ['after asking where some are', 3]])("gives a number typed in the opened row %s", async (_, temp) => {
    h.api.getCampaignCharacters.mockResolvedValue({ roster: inSystem('FIFTH_EDITION', temp) });
    render(<CampaignRoster />);
    fireEvent.click(await screen.findByRole('button', { name: /change hit points of Ash's hero/i }));
    fireEvent.change(screen.getByLabelText("Hit points of Ash's hero"), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'More for the hit points' }));
    await act(async () => { fireEvent.click(screen.getByText('Temporary hit points')); });
    if (temp) {
      expect(h.emitCharacterTemporaryHp).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Grant' }));
      fireEvent.click(screen.getByRole('button', { name: 'Take 4' }));
    }
    expect(h.emitCharacterTemporaryHp).toHaveBeenCalledExactlyOnceWith({ characterId: 'p1-char', temporary: 4 });
  });
});

describe('the stand-in in the menu', () => {
  beforeEach(() => { h.others = [{ userId: 'p1', role: 'PLAYER' }, { userId: 'p2', role: 'PLAYER' }]; });
  afterEach(() => { h.others = []; useStandIns.setState({ held: {} }); });

  it('is named, then ended, by the DM', async () => {
    const standIn = { choose: vi.fn(), takeBack: vi.fn() };
    render(<CampaignRoster standIn={standIn} />);
    await rightClick("Ash's hero");
    fireEvent.click(screen.getByRole('button', { name: 'Stand-in' }));
    expect(standIn.choose).toHaveBeenCalledWith('p1-char');

    act(() => useStandIns.setState({ held: { 'p1-char': { ownerId: 'p1', userId: 'p2', until: 'manual' } } }));
    await rightClick("Ash's hero");
    fireEvent.click(screen.getByRole('button', { name: 'End stand-in' }));
    expect(standIn.takeBack).toHaveBeenCalledWith('p1-char');
  });

  it('is still ended, but not named, where the owner is a spectator', async () => {
    h.others = [{ userId: 'p1', role: 'SPECTATOR' }, { userId: 'p2', role: 'PLAYER' }];
    const standIn = { choose: vi.fn(), takeBack: vi.fn() };
    render(<CampaignRoster standIn={standIn} />);
    await rightClick("Ash's hero");
    expect(screen.queryByRole('button', { name: /stand-in/i })).toBeNull();

    act(() => useStandIns.setState({ held: { 'p1-char': { ownerId: 'p1', userId: 'p2', until: 'manual' } } }));
    await rightClick("Ash's hero");
    expect(screen.queryByRole('button', { name: 'Change stand-in' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'End stand-in' }));
    expect(standIn.takeBack).toHaveBeenCalledWith('p1-char');
  });
});

describe('Player character or NPC', () => {
  it('is a two-part switch in the DM\'s menu, which marks the sheet', async () => {
    h.sheets = [{ id: 'p1-char', npc: false }];
    h.api.setCharacterNpc.mockReset().mockResolvedValue(undefined);
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    expect(screen.getByRole('radio', { name: 'Player character' })).toHaveAttribute('aria-checked', 'true');
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'NPC' })); });
    expect(h.api.setCharacterNpc).toHaveBeenCalledWith('p1-char', true);
    expect(screen.queryByRole('radio', { name: 'NPC' })).toBeNull();
  });

  it('is not there for a viewer who is not told the mark', async () => {
    h.seat.role = 'PLAYER';
    h.seat.userId = 'p1';
    h.sheets = [{ id: 'p1-char' }];
    render(<CampaignRoster />);
    await rightClick("Ash's hero");
    expect(screen.queryByRole('radio')).toBeNull();
  });
});
