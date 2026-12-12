// Added for Mistwarden on 2026-12-12.
/**
 * The effects on the token details card: listed with the rounds left, an End
 * where the viewer may end one (in the card that stays open, not the hover
 * card), Accept for the GM's proposals, a cap with a count of the rest.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';
import TokenDetailsCard from '../TokenDetailsCard';

const socket = { emitEffectEnd: vi.fn(), emitEffectAccept: vi.fn() };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));

const token = (extra: Partial<Token> = {}) => ({
  id: 'tok-wolf', name: 'Dire Wolf', imageUrl: '', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const effect = (id: string, name: string, extra: Partial<EffectView> = {}): EffectView => ({
  id, targetTokenId: 'tok-wolf', remainingRounds: 4, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...extra,
});
const show = (t: Token, props: { onClose?: () => void; docked?: boolean } = {}) =>
  render(<TokenDetailsCard token={t} square={t.position} hp={null} mayMove {...props} />);

beforeEach(() => {
  cleanup();
  socket.emitEffectEnd.mockClear();
  socket.emitEffectAccept.mockClear();
  useGameStore.getState().clearGameState();
});

describe.each([['the corner card', false], ['the docked card', true]])('%s', (_name, docked) => {
  it('lists the effects on the token with the rounds left, and ends one', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane')] });
    show(token(), { onClose: vi.fn(), docked });
    const row = within(screen.getByRole('list', { name: 'Effects' })).getByText('Bane').closest('li')!;
    expect(row.textContent).toContain('4 rounds left');
    await userEvent.click(within(row).getByRole('button', { name: 'End Bane' }));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('e1');
  });

  it('lists them without a button on the hover card, which closes with the pointer', () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane')] });
    show(token(), { docked });
    expect(screen.getByText('Bane')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bane/ })).toBeNull();
  });
});

describe('what the card lists', () => {
  it('the effects on the token\'s character where it has one, and none for another token', () => {
    useGameStore.setState({ effects: [effect('e1', 'Bless', { targetTokenId: undefined, targetCharacterId: 'char-9' }), effect('e2', 'Bane', { targetTokenId: 'tok-other' })] });
    show(token({ characterId: 'char-9' }), { onClose: vi.fn() });
    expect(screen.getByText('Bless')).toBeTruthy();
    expect(screen.queryByText('Bane')).toBeNull();
  });

  it('shows nothing, not even the list, for a token with none', () => {
    show(token(), { onClose: vi.fn() });
    expect(screen.queryByRole('list', { name: 'Effects' })).toBeNull();
  });

  it('lets the GM accept a proposal, in a slot of its own, and says it waits', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane', { pending: true, canAccept: true })] });
    show(token(), { onClose: vi.fn() });
    const row = screen.getByText('Bane').closest('li')!;
    expect(row.textContent).toContain('Waiting for the GM');
    await userEvent.click(within(row).getByRole('button', { name: 'Accept Bane' }));
    expect(socket.emitEffectAccept).toHaveBeenCalledWith('e1');
    expect(within(row).getByRole('button', { name: 'Decline Bane' })).toBeTruthy();
  });

  it('caps the list and counts the rest', () => {
    useGameStore.setState({ effects: Array.from({ length: 9 }, (_, i) => effect(`e${i}`, `Effect ${i}`)) });
    show(token(), { onClose: vi.fn() });
    expect(within(screen.getByRole('list', { name: 'Effects' })).getAllByRole('button')).toHaveLength(6);
    expect(screen.getByText('and 3 more')).toBeTruthy();
  });

  it('puts a long name on lines of its own, never cutting it off', () => {
    const name = 'Aid of the Wandering Lantern Bearers of the Northern Marches';
    useGameStore.setState({ effects: [effect('e1', name)] });
    show(token(), { onClose: vi.fn() });
    expect(screen.getByText(name).className).toContain('wrap-break-word');
    expect(screen.getByText(name).className).not.toContain('truncate');
  });
});
