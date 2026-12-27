/**
 * The Token Roster's row actions.
 *
 * Remove deleted the token on one click, with no undo. It now asks first,
 * naming the token, and Cancel keeps it. The action strip used to be invisible
 * until the pointer was over the row, so keyboard focus landed on buttons nobody
 * could see, and a failed hide, reveal or removal went only to the console. The
 * strip now shows while a button in it has focus, and every failure is reported.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TokenRoster from '../TokenRoster';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import { HP_HUES, hueColour } from '@/utils/tokenColours';
import { TokenDisposition, TokenLayer, TokenType } from '@/types';

const showToast = vi.fn();
const emitMapChange = vi.fn();

const flags = vi.hoisted(() => ({ spiritTool: true }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', memberships: [], spiritLayerTool: flags.spiritTool },
    // The table is on another map than the one on screen (the GM prepares
    // map-1), so a request naming the table's map is caught.
    currentMap: { id: 'map-table', width: 20, height: 20 },
    viewedMap: { id: 'map-1', width: 20, height: 20 },
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({ socket: { emitMapChange } }),
}));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

const api = vi.hoisted(() => ({ deleteToken: vi.fn(), updateToken: vi.fn(), addToken: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const goblin: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  flags.spiritTool = true;
  api.deleteToken.mockResolvedValue({ message: 'ok' });
  api.updateToken.mockResolvedValue({ token: goblin });
  useGameStore.getState().setTokens([goblin], 'map-1');
});

/** Opens Goblin's ⋯ and picks an action, as a mouse does. */
async function choose(label: string) {
  await userEvent.click(screen.getByRole('button', { name: 'More for Goblin' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: label }));
}

describe('the spirit layer switch', () => {
  it.each([[true, 1], [false, 0]])('on: %s, the row menu offers to send a token there %i time(s)', async (tool, entries) => {
    flags.spiritTool = tool;
    render(<TokenRoster />);
    await userEvent.click(screen.getByRole('button', { name: 'More for Goblin' }));
    await screen.findByRole('menuitem', { name: 'Duplicate' });
    expect(screen.queryAllByRole('menuitem', { name: 'Send to the spirit layer' })).toHaveLength(entries);
  });
});

describe("the roster's groups", () => {
  it('follow the ring colours: Party, Friendly, Neutral, Hostile, Objects, leaving out empty ones', () => {
    const t = (id: string, type: TokenType, disposition: Token['disposition']): Token => ({ ...goblin, id, name: id, type, disposition });
    useGameStore.getState().setTokens([
      t('Hero', TokenType.PLAYER, TokenDisposition.FRIENDLY), t('Guard', TokenType.NPC, TokenDisposition.FRIENDLY), t('Trader', TokenType.NPC, TokenDisposition.NEUTRAL),
      t('Wolf', TokenType.NPC, TokenDisposition.HOSTILE), t('Crate', TokenType.OBJECT, null), goblin,
    ], 'map-1');
    render(<TokenRoster />);
    // A group's sub-header is the folding button and its count beside it.
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Token roster6', 'Party1', 'Friendly1', 'Neutral2', 'Hostile1', 'Objects1']);
  });
});

// The map draws a condition in two letters; a GM had to ask what PO and PR meant.
describe('The hit points in a row', () => {
  it('stand beside a dot in the bar\'s colour, not an emoji taller than the digits', () => {
    useGameStore.getState().setTokens([{ ...goblin, hp: { current: 3, max: 30, temp: 0 } }], 'map-1');
    render(<TokenRoster />);
    const dot = screen.getByText('3 / 30').previousElementSibling as HTMLElement;
    expect(dot).toHaveClass('size-2.5', 'rounded-full');
    expect(dot).toHaveStyle({ backgroundColor: hueColour(HP_HUES.critical) });
  });
});

describe('a dead character in a row', () => {
  it('is said as "Dead" instead of "Down"', () => {
    useGameStore.getState().setTokens([{ ...goblin, characterId: 'c-g', hp: { current: 0, max: 7, temp: 0 } }], 'map-1');
    useGameStore.getState().setCharacterHp('c-g', { current: 0, max: 7, temp: 0, dead: true });
    render(<TokenRoster />);
    expect(screen.getByText('Dead')).toBeInTheDocument();
    expect(screen.queryByText('Down')).toBeNull();
    useGameStore.getState().setCharacterHp('c-g', null);
  });
});

describe("a row's conditions", () => {
  it('are written out in full under the name, a typed one as typed', () => {
    useGameStore.getState().setTokens([{ ...goblin, conditions: ['Poisoned', 'Prone', 'marked by the hag'] }], 'map-1');
    render(<TokenRoster />);

    const pills = screen.getByLabelText('Conditions of Goblin');
    expect(within(pills).getAllByText(/./).map((p) => p.textContent)).toEqual(['Poisoned', 'Prone', 'marked by the hag']);
  });

  it('are not there for a token without any, and follow a change', () => {
    render(<TokenRoster />);
    expect(screen.queryByLabelText('Conditions of Goblin')).toBeNull();

    act(() => useGameStore.getState().setTokens([{ ...goblin, conditions: ['Blessed'] }], 'map-1'));
    expect(within(screen.getByLabelText('Conditions of Goblin')).getByText('Blessed')).toBeInTheDocument();
  });
});

describe('removing a token from the roster', () => {
  it('asks first, naming the token, and Cancel keeps it', async () => {
    render(<TokenRoster />);
    await choose('Remove from map');

    const dialog = await screen.findByRole('dialog', { name: 'Remove token' });
    expect(dialog).toHaveTextContent('Goblin');
    expect(api.deleteToken).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.deleteToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().tokens['goblin']).toBeDefined();
  });

  it('removes the token once confirmed', async () => {
    render(<TokenRoster />);
    await choose('Remove from map');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove token' })).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(api.deleteToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'goblin'));
    await waitFor(() => expect(useGameStore.getState().tokens['goblin']).toBeUndefined());
    // The server tells the table; the page sends no map.change of its own.
    expect(emitMapChange).not.toHaveBeenCalled();
  });

  it('says so when the server refuses, and keeps the token', async () => {
    api.deleteToken.mockRejectedValue({ response: { status: 403, data: { message: 'Only the DM can remove tokens' } } });
    render(<TokenRoster />);
    await choose('Remove from map');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove token' })).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Only the DM can remove tokens', 'error'));
    expect(useGameStore.getState().tokens['goblin']).toBeDefined();
  });
});

describe('the roster row actions', () => {
  it('are one ⋯ with a mouse, opening every action as a menu', async () => {
    render(<TokenRoster onEditToken={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Remove Goblin from map' })).toBeNull();
    const more = screen.getByRole('button', { name: 'More for Goblin' });
    expect(more.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-11']));
    await userEvent.click(more);
    const menu = await screen.findByRole('menu', { name: 'More for Goblin' });
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(
      ['Edit token', 'Hide from players', 'Obscure identity', 'Send to the spirit layer', 'Duplicate', 'Remove from map']);
  });

  // Five 44-pixel actions do not fit beside the name in a 260-pixel panel,
  // and wrapped under it they made a second, sparse row per token. On a
  // touch screen they are one ⋯ button whose menu holds them all.
  it('are one ⋯ menu on a touch screen, holding every action', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)', media: query, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    }));
    try {
      render(<TokenRoster onEditToken={() => undefined} />);
      expect(screen.queryByRole('button', { name: 'Remove Goblin from map' })).toBeNull();
      const more = screen.getByRole('button', { name: 'More for Goblin' });
      expect(more.className.split(/\s+/)).toContain('size-11');
      await userEvent.click(more);
      const sheet = await screen.findByRole('dialog', { name: 'Goblin' });
      for (const name of ['Edit token', 'Hide from players', 'Obscure identity', 'Send to the spirit layer', 'Duplicate', 'Remove from map']) {
        expect(within(sheet).getByRole('button', { name })).toBeInTheDocument();
      }
      await userEvent.click(within(sheet).getByRole('button', { name: 'Hide from players' }));
      await waitFor(() => expect(api.updateToken).toHaveBeenCalled());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('report a failed hide', async () => {
    api.updateToken.mockRejectedValue({ response: { status: 400, data: { message: 'Token could not be changed' } } });
    render(<TokenRoster />);
    await choose('Hide from players');

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Token could not be changed', 'error'));
  });

  it('report a failed identity change', async () => {
    api.updateToken.mockRejectedValue(new Error('network'));
    render(<TokenRoster />);
    await choose('Obscure identity');

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/identity/i), 'error'));
  });
});

describe('a token bound to a sheet whose hit points are not sent', () => {
  it('shows no HP badge and no NaN', () => {
    useGameStore.setState({ characterHp: {} });
    useGameStore.getState().setTokens([{ ...goblin, id: 'warden', name: 'Warden', characterId: 'npc-sheet', hp: null }], 'map-1');
    const { container } = render(<TokenRoster />);
    expect(screen.getByText('Warden')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/NaN|\d+ ?\/ ?\d+/);
  });
});

describe('the Scenes panel\'s Tokens tab', () => {
  it('lists without the roster head, filtered by the search, and says when nothing is named so', () => {
    const { rerender } = render(<TokenRoster bare query="gob" />);
    expect(screen.queryByText('Token roster')).toBeNull();
    expect(screen.getByText('Goblin')).toBeInTheDocument();
    rerender(<TokenRoster bare query="nobody here" />);
    expect(screen.queryByText('Goblin')).toBeNull();
    expect(screen.getByText('No token is named like that.')).toBeInTheDocument();
  });

  it('sends a token to the Spirit layer from its menu', async () => {
    api.updateToken.mockResolvedValue({});
    render(<TokenRoster bare />);
    await choose('Send to the spirit layer');
    await waitFor(() => expect(api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'goblin', { layer: 'spirit' }));
  });
});
