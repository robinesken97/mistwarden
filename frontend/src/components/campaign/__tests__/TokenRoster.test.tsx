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
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TokenRoster from '../TokenRoster';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import { TokenDisposition, TokenLayer, TokenType } from '@/types';

const showToast = vi.fn();
const emitMapChange = vi.fn();

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', memberships: [] },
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
  api.deleteToken.mockResolvedValue({ message: 'ok' });
  api.updateToken.mockResolvedValue({ token: goblin });
  useGameStore.getState().setTokens([goblin], 'map-1');
});

describe("the roster's groups", () => {
  it('follow the ring colours: Players, Allies, NPCs, Enemies, Objects, leaving out empty ones', () => {
    const t = (id: string, type: TokenType, disposition: Token['disposition']): Token => ({ ...goblin, id, name: id, type, disposition });
    useGameStore.getState().setTokens([
      t('Hero', TokenType.PLAYER, TokenDisposition.FRIENDLY), t('Guard', TokenType.NPC, TokenDisposition.FRIENDLY), t('Trader', TokenType.NPC, TokenDisposition.NEUTRAL),
      t('Wolf', TokenType.NPC, TokenDisposition.HOSTILE), t('Crate', TokenType.OBJECT, null), goblin,
    ], 'map-1');
    render(<TokenRoster />);
    const headings = screen.getAllByRole('button').map((b) => b.textContent ?? '').filter((x) => /\(\d+\)$/.test(x) && !x.startsWith('Token Roster'));
    expect(headings).toEqual(['Players (1)', 'Allies (1)', 'NPCs (2)', 'Enemies (1)', 'Objects (1)']);
  });
});

describe('removing a token from the roster', () => {
  it('asks first, naming the token, and Cancel keeps it', async () => {
    render(<TokenRoster />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Goblin from map' }));

    const dialog = await screen.findByRole('dialog', { name: 'Remove token' });
    expect(dialog).toHaveTextContent('Goblin');
    expect(api.deleteToken).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.deleteToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().tokens['goblin']).toBeDefined();
  });

  it('removes the token once confirmed', async () => {
    render(<TokenRoster />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Goblin from map' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove token' })).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(api.deleteToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'goblin'));
    await waitFor(() => expect(useGameStore.getState().tokens['goblin']).toBeUndefined());
    // The server tells the table; the page sends no map.change of its own.
    expect(emitMapChange).not.toHaveBeenCalled();
  });

  it('says so when the server refuses, and keeps the token', async () => {
    api.deleteToken.mockRejectedValue({ response: { status: 403, data: { message: 'Only the GM can remove tokens' } } });
    render(<TokenRoster />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Goblin from map' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove token' })).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Only the GM can remove tokens', 'error'));
    expect(useGameStore.getState().tokens['goblin']).toBeDefined();
  });
});

describe('the roster row actions', () => {
  it('are shown while a button in the strip has keyboard focus, and on a screen with no hover', () => {
    render(<TokenRoster />);
    const strip = screen.getByRole('button', { name: 'Remove Goblin from map' }).parentElement;
    expect(strip).not.toBeNull();
    const classes = (strip as HTMLElement).className.split(/\s+/);
    expect(classes).toContain('group-hover:opacity-100');
    expect(classes).toContain('focus-within:opacity-100');
    expect(classes).toContain('[@media(hover:none)]:opacity-100');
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
      const more = screen.getByRole('button', { name: 'Actions for Goblin' });
      expect(more.className.split(/\s+/)).toContain('size-11');
      await userEvent.click(more);
      const sheet = await screen.findByRole('dialog', { name: 'Goblin' });
      for (const name of ['Edit token', 'Hide from players', 'Obscure identity', 'Duplicate', 'Remove from map']) {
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
    await userEvent.click(screen.getByRole('button', { name: 'Hide Goblin from players' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Token could not be changed', 'error'));
  });

  it('report a failed identity change', async () => {
    api.updateToken.mockRejectedValue(new Error('network'));
    render(<TokenRoster />);
    await userEvent.click(screen.getByRole('button', { name: 'Obscure identity of Goblin' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/identity/i), 'error'));
  });
});
