// Added for Mistwarden on 2026-12-25.
/**
 * The table's character sheet (SheetHost): which sheet it shows, and under which name and to whom its rolls go.
 * A sheet opened from a token on a map the table is not on, or from a hidden token, rolls for the GM alone: the dice log
 * would otherwise tell the players of a map being prepared, or of a creature they have not met.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { openRest, openSheet, useOpenSheet, type SheetRef } from '@/stores/openSheetStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useStandIns } from '@/utils/standIns';
import SheetHost from '../SheetHost';

const said = vi.hoisted(() => ({
  logLine: undefined as ((text: string) => Promise<boolean>) | undefined,
  rollTotal: undefined as ((expression: string, purpose: string) => Promise<number | null>) | undefined,
  shown: undefined as { now: () => boolean } | undefined,
  drawn: 0,
}));
const rollDice = vi.fn();
const sendChatMessage = vi.fn();
const showToast = vi.hoisted(() => vi.fn());
const getCharacter = vi.hoisted(() => vi.fn());
const table = vi.hoisted(() => ({
  user: 'dm',
  map: { id: 'map-table', tokens: [] as Array<{ id: string }> },
  viewed: 'map-table',
  gameSystem: 'FIFTH_EDITION',
  characters: [] as Array<{ id: string; name: string; userId: string; gameSystem: string }>,
}));
const ROLES: Record<string, string> = { dm: 'GM', ann: 'PLAYER', ben: 'PLAYER', eve: 'SPECTATOR' };

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: table.user, platformRole: 'USER' } }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => null,
  useCampaign: () => ({
    userRole: ROLES[table.user], currentMap: table.map, viewedMap: { id: table.viewed },
    campaign: {
      id: 'camp-1', gameSystem: table.gameSystem, characters: table.characters,
      memberships: Object.entries(ROLES).map(([userId, role]) => ({ userId, role, campaignId: 'camp-1', characterIds: [] })),
    },
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({
    socket: { rollDice: (roll: unknown) => rollDice(roll), sendChatMessage: (line: unknown) => sendChatMessage(line), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), isAtTable: () => false, on: vi.fn(), off: vi.fn() },
  }),
}));
// Its library read needs a query client; the terms have a test of their own (utils/__tests__/sheetRollTerms.test.ts).
vi.mock('../useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/services/api', () => ({ api: { getUser: vi.fn().mockRejectedValue(new Error('Forbidden')), getCharacter } }));
vi.mock('@/components/character/useSheetActions', async (original) => {
  const real = await original<typeof import('@/components/character/useSheetActions')>();
  return { ...real, useSheetActions: (options: Parameters<typeof real.useSheetActions>[0]) => {
    Object.assign(said, { logLine: options.logLine, rollTotal: options.rollTotal, shown: options.shown });
    return real.useSheetActions(options);
  } };
});
vi.mock('../Sheet', () => ({
  default: ({ character, onRoll, rollRules, switchTo, onOpenLarge }: { character: { name: string }; onRoll?: (expression: string, purpose: string) => void; rollRules?: { secret?: boolean }; switchTo?: Array<{ name: string; run: () => void }>; onOpenLarge?: () => void }) => (said.drawn++,
    <section aria-label={`Sheet of ${character.name}`} data-secret={rollRules?.secret} data-large={Boolean(onOpenLarge)}>
      {onRoll && <button type="button" onClick={() => onRoll('1d20+3', 'Perception')}>Perception</button>}
      {switchTo?.map(({ name, run }) => <button key={name} type="button" onClick={run}>{`Switch to ${name}`}</button>)}
    </section>
  ),
}));
vi.mock('@/components/character/CharacterSheetViewerModal', () => ({
  default: ({ character, secretRolls, onClose }: { character: { name: string }; secretRolls?: boolean; onClose: () => void }) => (
    <div role="dialog" aria-label={`Window of ${character.name}`} data-secret={secretRolls}><button type="button" onClick={onClose}>Close</button></div>
  ),
}));
vi.mock('react-router', async (original) => ({ ...(await original<typeof import('react-router')>()), useNavigate: () => navigate }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/Tooltip', () => ({ default: ({ children }: { children: ReactNode }) => children }));

const pc = (id: string, name: string, userId: string, gameSystem = 'FIFTH_EDITION') => ({ id, name, userId, gameSystem });
const token = (id: string, more: Partial<Token> = {}) => ({ id, name: 'Lich', characterId: 'lich', visible: true, ...more }) as unknown as Token;
const setTokens = (...tokens: Token[]) => useGameStore.setState({ tokens: Object.fromEntries(tokens.map((t) => [t.id, t])) });

const initial = useGameStore.getState();
beforeEach(() => {
  localStorage.clear();
  useGameStore.setState(initial, true);
  useOpenSheet.setState({ asked: null, raised: 0, shown: null });
  useTableChrome.setState({ sheetShown: true });
  useStandIns.setState({ held: {} });
  Object.assign(table, {
    user: 'dm', map: { id: 'map-table', tokens: [] }, viewed: 'map-table', gameSystem: 'FIFTH_EDITION',
    characters: [pc('lich', 'Lich', 'dm'), pc('aldric', 'Aldric', 'ann'), pc('maren', 'Maren', 'ann'), pc('odo', 'Odo', 'ben')],
  });
  rollDice.mockReset().mockResolvedValue({ ok: true, id: 'roll-1' });
  sendChatMessage.mockReset().mockResolvedValue({ ok: true, id: 'line-1' });
  showToast.mockReset();
  getCharacter.mockReset().mockImplementation(async (id: string) => {
    const found = table.characters.find((c) => c.id === id);
    if (!found) throw Object.assign(new Error('Not found'), { response: { status: 404, data: { error: 'Character not found' } } });
    return { character: { ...found, data: {}, campaignId: 'camp-1', updatedAt: '2026-01-01T00:00:00.000Z', user: { id: found.userId, displayName: found.userId, avatarUrl: null } } };
  });
});

const ask = (ref: SheetRef & { quiet?: boolean }) => act(async () => openSheet(ref));
const mount = async () => {
  let view!: ReturnType<typeof render>;
  await act(async () => { view = render(<SheetHost />); });
  return { ...view, again: () => act(async () => view.rerender(<SheetHost />)) };
};
const roll = async () => {
  await act(async () => { fireEvent.click(screen.getByText('Perception')); });
  return rollDice.mock.lastCall![0] as Record<string, unknown>;
};
const sheet = (name: string) => screen.queryByRole('region', { name: `Sheet of ${name}` });

describe('a rest card that was accepted', () => {
  it('brings up its character\'s sheet with the rest window, once', async () => {
    table.user = 'ann';
    const card = { offerId: 'o1', characterId: 'maren', name: 'Maren', rest: 'long' as const };
    await mount();
    await act(async () => { useTableCards.getState().restOffered(card); openRest('maren'); });
    expect(sheet('Maren')).not.toBeNull();
    expect(useOpenSheet.getState()).toMatchObject({ resting: null, raised: 1 });
    expect(screen.getByRole('dialog', { name: 'Long rest' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Long rest' })).toBeNull();
    useTableCards.getState().reset(true);
  });
});

it('draws the sheet again for its token\'s picture, not for its steps', async () => {
  setTokens(token('tok-1'));
  await mount();
  await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-table' });
  expect(sheet('Lich')).not.toBeNull();
  said.drawn = 0;
  for (const x of [1, 2, 3]) await act(async () => setTokens(token('tok-1', { position: { x, y: 0 } })));
  expect(said.drawn).toBe(0);
  await act(async () => setTokens(token('tok-1', { imageUrl: '/api/assets/tokens/bear' })));
  expect(said.drawn).toBeGreaterThan(0);
});

describe('the rolls of a sheet opened from a token', () => {
  it('go to the DM alone while its map is not the table\'s', async () => {
    table.viewed = 'map-prepared';
    setTokens(token('tok-1'));
    await mount();
    await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-prepared' });
    expect(await roll()).toMatchObject({ expression: '1d20+3', secret: true, tokenId: 'tok-1', mapId: 'map-prepared' });
  });

  it('go to the whole table from a sheet opened without one', async () => {
    await mount();
    await ask({ characterId: 'lich' });
    const sent = await roll();
    expect(sent).not.toHaveProperty('secret');
    expect(sent).not.toHaveProperty('tokenId');
  });

  // The server names the roll by the token and keeps a hidden token's roll secret.
  it('name the token on the table\'s map, and leave secret to the server', async () => {
    setTokens(token('tok-1', { visible: false }));
    await mount();
    await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-table' });
    const sent = await roll();
    expect(sent).toMatchObject({ tokenId: 'tok-1', mapId: 'map-table', characterName: 'Unknown creature' });
    expect(sent).not.toHaveProperty('secret');
  });

  it('say which sheet they are from, a cast\'s damage too', async () => {
    await mount();
    await ask({ characterId: 'lich' });
    await act(async () => { await said.rollTotal!('8d6', 'Fireball Damage'); });
    expect(rollDice.mock.lastCall![0]).toMatchObject({ expression: '8d6', sheetId: 'lich' });
    expect(await roll()).toMatchObject({ sheetId: 'lich', characterId: 'lich' });
  });

  // Which decides whether the GM-only effects the GM holds count in the numbers.
  it('tell the sheet whether they are secret: a hidden token, or another map', async () => {
    const view = await mount();
    setTokens(token('seen'), token('hidden', { visible: false }), token('prepared'));
    const secret = async (tokenId: string, mapId: string) => {
      await ask({ characterId: 'lich', tokenId, mapId });
      return sheet('Lich')!.dataset.secret;
    };
    expect([await secret('seen', 'map-table'), await secret('hidden', 'map-table'), await secret('prepared', 'map-prepared')]).toEqual(['false', 'true', 'true']);
    view.unmount();
  });

  it('and the lines it says in the chat go with the sheet, its token and secret, without the name', async () => {
    setTokens(token('tok-1', { visible: false }));
    await mount();
    await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-prepared' });
    await act(async () => { expect(await said.logLine!('casts Fireball')).toBe(true); });
    expect(sendChatMessage).toHaveBeenCalledWith(expect.objectContaining({
      content: 'casts Fireball', sheet: { characterId: 'lich', tokenId: 'tok-1', mapId: 'map-prepared', secret: true },
    }));
  });

  it('are found on the table\'s map while the DM has another on screen', async () => {
    table.map.tokens = [token('tok-1', { visible: false })];
    table.viewed = 'map-prepared';
    await mount();
    await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-table' });
    expect((await roll()).characterName).toBe('Unknown creature');
  });
});

describe('a sheet that stays open', () => {
  it('stays the DM\'s secret over a reload, a map change and a token that is gone', async () => {
    setTokens(token('tok-1'));
    const first = await mount();
    await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-prepared' });
    first.unmount();
    const { again } = await mount();
    expect(await roll()).toMatchObject({ secret: true, tokenId: 'tok-1', mapId: 'map-prepared' });
    // The table moves to the map it stands on: the server decides from the token.
    table.map = { id: 'map-prepared', tokens: [] };
    await again();
    expect(await roll()).not.toHaveProperty('secret');
    setTokens();
    await again();
    expect(await roll()).toMatchObject({ secret: true });
  });

  it('forgets a player\'s token when the table moves on: their rolls stay public', async () => {
    table.user = 'ann';
    setTokens(token('tok-a', { characterId: 'aldric', name: 'Aldric' }));
    const { again } = await mount();
    await ask({ characterId: 'aldric', tokenId: 'tok-a', mapId: 'map-table' });
    expect(await roll()).toMatchObject({ tokenId: 'tok-a' });
    table.map = { id: 'map-next', tokens: [] };
    await again();
    const sent = await roll();
    expect(sent).not.toHaveProperty('tokenId');
    expect(sent).not.toHaveProperty('secret');
  });

  it('is public again once the DM opens it from Party', async () => {
    setTokens(token('tok-1'));
    await mount();
    await ask({ characterId: 'lich', tokenId: 'tok-1', mapId: 'map-prepared' });
    await ask({ characterId: 'lich' });
    expect(await roll()).not.toHaveProperty('secret');
    expect(getCharacter).toHaveBeenCalledTimes(1);
  });

  // Folded or covered, the table's own notice over the map asks for the save (DeathSaveTurnNotice).
  it('tells whether it is on screen', async () => {
    const { again } = await mount();
    await ask({ characterId: 'aldric' });
    expect(said.shown?.now()).toBe(true);
    await act(async () => useTableChrome.setState({ sheetShown: false }));
    await again();
    expect(said.shown?.now()).toBe(false);
  });

  it('is read again when the character changes hands', async () => {
    table.user = 'ben';
    const { again } = await mount();
    await ask({ characterId: 'odo' });
    table.characters = table.characters.map((c) => (c.id === 'odo' ? { ...c, userId: 'ann' } : c));
    await again();
    expect(getCharacter.mock.calls.filter(([id]) => id === 'odo').length).toBeGreaterThan(1);
  });
});

describe('which sheet stands there', () => {
  it('the DM\'s chosen one, with the players\' characters to choose from', async () => {
    await mount();
    expect(screen.getByText('Select a creature on the map.')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Odo/ })); });
    expect(sheet('Odo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Lich/ })).toBeNull();
    expect(useOpenSheet.getState()).toMatchObject({ raised: 0, shown: { name: 'Odo', player: true } });
  });

  it('keeps the token of the one the DM presses again', async () => {
    setTokens(token('tok-o', { characterId: 'odo', name: 'Odo' }));
    await mount();
    await ask({ characterId: 'odo', tokenId: 'tok-o', mapId: 'map-prepared' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Odo/ })); });
    expect(await roll()).toMatchObject({ secret: true });
  });

  it('a player\'s own, that of their selected token first, the others in its menu', async () => {
    table.user = 'ann';
    setTokens(token('tok-m', { characterId: 'maren', name: 'Maren' }), token('tok-o', { characterId: 'odo', name: 'Odo' }));
    await mount();
    expect(sheet('Aldric')).toBeInTheDocument();
    await act(async () => useGameStore.setState({ selectedTokenId: 'tok-m' }));
    expect(sheet('Maren')).toBeInTheDocument();
    // Another's token opens nothing.
    await act(async () => useGameStore.setState({ selectedTokenId: 'tok-o' }));
    expect(sheet('Maren')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByText('Switch to Aldric')); });
    expect(sheet('Aldric')).toBeInTheDocument();
    expect(useOpenSheet.getState().raised).toBe(0);
  });

  it('raises the panel on the first press of a player\'s own token, which selects and asks at once', async () => {
    table.user = 'ann';
    setTokens(token('tok-a', { characterId: 'aldric', name: 'Aldric' }), token('tok-m', { characterId: 'maren', name: 'Maren' }));
    useTableChrome.setState({ sheetShown: false });
    await mount();
    await act(async () => { openSheet({ characterId: 'maren', tokenId: 'tok-m', mapId: 'map-table' }); useGameStore.setState({ selectedTokenId: 'tok-m' }); });
    expect(sheet('Maren')).toBeInTheDocument();
    expect(useOpenSheet.getState().raised).toBe(1);
    // Later selections without a press (a drag) still follow, the token pressed before among them.
    await act(async () => useGameStore.setState({ selectedTokenId: 'tok-a' }));
    expect(sheet('Aldric')).toBeInTheDocument();
    await act(async () => useGameStore.setState({ selectedTokenId: 'tok-m' }));
    expect(sheet('Maren')).toBeInTheDocument();
    expect(useOpenSheet.getState().raised).toBe(1);
  });

  it('a player without a character is shown how to make one', async () => {
    table.user = 'ben';
    table.characters = [pc('aldric', 'Aldric', 'ann')];
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Create character' }));
    expect(navigate).toHaveBeenCalledWith('/characters', { state: { create: true, table: 'camp-1' } });
  });

  it('another player\'s and a spectator\'s look is read-only, with nothing to roll', async () => {
    for (const user of ['ben', 'eve']) {
      table.user = user;
      const { unmount } = await mount();
      await ask({ characterId: 'aldric' });
      expect(sheet('Aldric')).toHaveAttribute('data-large', 'false');
      expect(screen.queryByText('Perception')).toBeNull();
      expect(useOpenSheet.getState().raised).toBeGreaterThan(0);
      unmount();
      localStorage.clear();
    }
  });

  it('a spectator\'s look is not kept, nor any place shown before one', async () => {
    table.user = 'eve';
    const first = await mount();
    await ask({ characterId: 'aldric' });
    first.unmount();
    await mount();
    expect(sheet('Aldric')).toBeNull();
  });

  it('is the last one asked for, whichever answer comes last', async () => {
    await mount();
    const slow = getCharacter.getMockImplementation()!;
    let release = () => {};
    getCharacter.mockImplementationOnce((id: string) => new Promise((resolve) => { release = () => resolve(slow(id)); }));
    await ask({ characterId: 'aldric' });
    await ask({ characterId: 'odo' });
    await act(async () => release());
    expect(sheet('Odo')).toBeInTheDocument();
  });

  it('says why a sheet asked for does not open, and nothing of one it only remembered', async () => {
    localStorage.setItem('mistwarden.sheet.camp-1.dm', JSON.stringify({ characterId: 'gone' }));
    table.characters.push(pc('gone', 'Gone', 'dm'));
    getCharacter.mockRejectedValue(Object.assign(new Error('Forbidden'), { response: { status: 403, data: { error: 'No access' } } }));
    await mount();
    expect(showToast).not.toHaveBeenCalled();
    expect(screen.getByText('Select a creature on the map.')).toBeInTheDocument();
    await ask({ characterId: 'odo' });
    expect(showToast).toHaveBeenCalledOnce();
  });
});

describe('a character of another system', () => {
  it('opens in its window, with the same secrecy, and leaves the panel alone', async () => {
    table.gameSystem = 'HORROR_D100';
    table.characters = [pc('ada', 'Ada', 'dm', 'HORROR_D100')];
    setTokens(token('tok-1', { characterId: 'ada', name: 'Ada' }));
    await mount();
    await ask({ characterId: 'ada', tokenId: 'tok-1', mapId: 'map-prepared' });
    expect(screen.getByRole('dialog', { name: 'Window of Ada' })).toHaveAttribute('data-secret', 'true');
    expect(useOpenSheet.getState()).toMatchObject({ raised: 0, shown: null });
    fireEvent.click(screen.getByText('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a sheet the viewer stands in for', () => {
  it('stands after their own, closes when the stand-in ends, and is not the one a reload opens', async () => {
    table.user = 'ben';
    useStandIns.setState({ held: { aldric: { ownerId: 'ann', userId: 'ben', until: 'session' } } });
    await mount();
    expect(sheet('Odo')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByText('Switch to Aldric')); });
    expect(sheet('Aldric')).toBeInTheDocument();
    expect(Object.values(localStorage).join()).not.toContain('aldric');

    await act(async () => useStandIns.setState({ held: {} }));
    expect(sheet('Aldric')).toBeNull();
    expect(sheet('Odo')).toBeInTheDocument();
  });
});
