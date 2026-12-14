// Added for Mistwarden on 2026-12-14 (p08 move-tele).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import MovementSlot from '../MovementSlot';

const socketMock = vi.hoisted(() => ({
  takeStandardAction: vi.fn(async () => ({ ok: true, economy: {} })),
  setEconomy: vi.fn(async () => ({ ok: true, economy: {} })),
}));
vi.mock('@/services/socket', () => ({ default: socketMock }));

const ogre = {
  id: 'tok-ogre', name: 'Ogre', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null, statBlock: { speed: '40 ft.' },
} as unknown as Token;

const fight = (economy: { movementFt: number; dashed?: boolean } | null) => useGameStore.setState({
  combat: { active: economy !== null, round: 1, currentTokenId: ogre.id, combatants: economy ? [{ tokenId: ogre.id, mapId: 'm', initiative: 12, economy: { action: false, bonus: false, reaction: false, ...economy } }] : [] },
} as never);

describe('the token card movement block (mock move-tele 4 to 7)', () => {
  beforeEach(() => { socketMock.takeStandardAction.mockClear(); socketMock.setEconomy.mockClear(); });
  afterEach(() => { cleanup(); fight(null); });

  it('is not there outside a fight', () => {
    fight(null);
    const { container } = render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows Moved and Left against the speed, and Dash at double it', () => {
    fight({ movementFt: 30 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('Moved 30 ft')).toBeInTheDocument();
    expect(screen.getByText('Left 10 ft')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Movement used' })).toHaveAttribute('aria-valuenow', '30');
    expect(screen.getByText('80 ft')).toBeInTheDocument();
  });

  it('takes Dash and gives the action back when it is turned off', async () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Dash' }));
    await waitFor(() => expect(socketMock.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'tok-ogre', action: 'dash' }));
    cleanup();
    fight({ movementFt: 0, dashed: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('Left 80 ft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Dash' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { dashed: false, action: false } }));
  });

  it('lets only someone who may move the token, in the card that stays open, switch Dash', () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre} gmView={false} interactive docked={false} mayMove={false} />);
    expect(screen.getByRole('switch', { name: 'Dash' })).toBeDisabled();
  });
});
