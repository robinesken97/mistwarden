// ============================================
// The token card while the DM looks through a player's eyes (the player
// preview): it reads as for somebody who is not the DM, and what would act as
// the DM is off, with the reason.
// ============================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { useGameStore } from '@/stores/gameStore';
import { PREVIEW_OFF, useTableChrome } from '@/stores/tableChromeStore';
import TokenDetailsCard from '../TokenDetailsCard';

const socket = vi.hoisted(() => ({ setEconomy: vi.fn(), takeStandardAction: vi.fn(), emitEffectGiveBack: vi.fn(), onTokenDamaged: vi.fn(), off: vi.fn(), on: vi.fn() }));
vi.mock('@/services/socket', async (original) => ({ ...(await original<object>()), default: socket }));

const token = (extra: Partial<Token> = {}) => ({
  id: 'tok-wolf', name: 'Dire Wolf', imageUrl: '', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const effect = (id: string, name: string, extra: Partial<EffectView> = {}): EffectView => ({
  id, targetTokenId: 'tok-wolf', remainingRounds: 4, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...extra,
});
const end = vi.fn();
const accept = vi.fn();
const show = (t: Token) => render(
  <TokenDetailsCard token={t} square={t.position} hp={null} mayMove gmView={false} onClose={vi.fn()} onEndEffect={end} onAcceptEffect={accept} />,
);

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  useGameStore.getState().clearGameState();
  useTableChrome.setState({ playerPreview: true });
});
afterEach(() => useTableChrome.setState({ playerPreview: false }));

describe('the token card in the player preview', () => {
  it('ends no effect and accepts no proposal', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Bane'), effect('e2', 'Bless', { pending: true, canAccept: true })] });
    show(token());
    const list = within(screen.getByRole('list', { name: 'Effects' }));
    const button = list.getByRole('button', { name: 'End Bane' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(button);
    expect(end).not.toHaveBeenCalled();
    expect(list.queryByRole('button', { name: 'Accept Bless' })).toBeNull();
  });

  it('gives nothing back', async () => {
    useGameStore.setState({ effects: [effect('e1', 'Dominate Person', { canGiveBack: true, control: { controlledBy: 'u1', remainingRounds: null, endsOnDamage: false } })] });
    show(token());
    const button = screen.getByRole('button', { name: 'Give back Dire Wolf' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(new RegExp(PREVIEW_OFF))).toBeTruthy();
    await userEvent.click(button);
    expect(socket.emitEffectGiveBack).not.toHaveBeenCalled();
  });

  it('takes no Dash, stands nobody up and switches no way of moving', async () => {
    useGameStore.setState({
      combat: {
        ...useGameStore.getState().combat, active: true,
        combatants: [{ tokenId: 'tok-wolf', name: 'Dire Wolf', economy: { action: false, bonus: false, reaction: false, movementFt: 0 }, movement: { budgetFt: 40, walkFt: 40 } }],
      },
    } as never);
    show(token({ conditions: ['Prone'] }));
    expect((screen.getByRole('button', { name: 'Use Dash' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Stand' }) as HTMLButtonElement).disabled).toBe(true);
    for (const box of screen.getAllByRole('switch')) expect((box as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(PREVIEW_OFF)).toBeTruthy();
  });

  it('says nothing of a condition kept from the players', () => {
    show(token({ conditions: ['Poisoned', 'Invisible'], hiddenConditions: ['Invisible'] } as Partial<Token>));
    const list = within(screen.getByRole('list', { name: 'Conditions' }));
    expect(list.getByText('Poisoned')).toBeTruthy();
    expect(list.queryByText('Invisible')).toBeNull();
  });
});
