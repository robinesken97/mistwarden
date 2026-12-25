// Added for Mistwarden on 2026-12-14.
/** The movement block's rule rows: Stand up from prone, Climb and Swim, the DM's Surprised (logic only, in the block's own rows). */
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

const ogre = (conditions: string[] = []) => ({
  id: 'tok-ogre', name: 'Ogre', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, conditions, rotation: 0, controlledBy: null, characterId: null
}) as unknown as Token;

const fight = (economy: { movementFt: number; budgetFt?: number; walkFt?: number; moving?: 'climb' | 'swim' } | null, surprised = false) => useGameStore.setState({
  combat: { active: economy !== null, round: 1, currentTokenId: 'tok-ogre', combatants: economy ? [{ tokenId: 'tok-ogre', mapId: 'm', initiative: 12, ...(surprised && { surprised: true }), economy: { action: false, bonus: false, reaction: false, budgetFt: 40, ...economy } }] : [] },
} as never);

describe('the movement block\'s rule rows', () => {
  beforeEach(() => { socketMock.takeStandardAction.mockClear(); socketMock.setEconomy.mockClear(); });
  afterEach(() => { cleanup(); fight(null); });

  it('offers Stand up only while prone, at half the speed', async () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre()} gmView interactive docked={false} />);
    expect(screen.queryByRole('button', { name: 'Stand' })).toBeNull();
    cleanup();
    render(<MovementSlot token={ogre(['Prone'])} gmView interactive docked={false} />);
    expect(screen.getByText('20 ft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stand' }));
    await waitFor(() => expect(socketMock.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'tok-ogre', action: 'standUp' }));
  });

  it('costs half the walking speed, not the flying one the budget is made of', () => {
    fight({ movementFt: 40, budgetFt: 60, walkFt: 30 });
    render(<MovementSlot token={ogre(['Prone'])} gmView interactive docked={false} />);
    expect(screen.getByText('15 ft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stand' })).toBeEnabled();
  });

  it('says why it cannot stand up: not enough left, or grappled', () => {
    fight({ movementFt: 30 });
    render(<MovementSlot token={ogre(['Prone'])} gmView interactive docked={false} />);
    expect(screen.getByText(/Standing up takes 20 ft/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stand' })).toBeDisabled();
    cleanup();
    fight({ movementFt: 0, budgetFt: 0 });
    render(<MovementSlot token={ogre(['Prone', 'Grappled'])} gmView interactive docked={false} />);
    expect(screen.getByText(/Speed 0/)).toBeInTheDocument();
  });

  it('switches climbing on and off', async () => {
    fight({ movementFt: 0, moving: 'climb' });
    render(<MovementSlot token={ogre()} gmView interactive docked={false} />);
    expect(screen.getByRole('switch', { name: 'Climb' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Swim' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Climb' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { moving: null } }));
    fireEvent.click(screen.getByRole('switch', { name: 'Swim' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { moving: 'swim' } }));
  });

  it('lets the DM mark it surprised; a player sees the mark only, and only while it holds', async () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre()} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Surprised' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { surprised: true } }));
    cleanup();
    render(<MovementSlot token={ogre()} gmView={false} interactive mayMove docked={false} />);
    expect(screen.queryByRole('switch', { name: 'Surprised' })).toBeNull();
    cleanup();
    fight({ movementFt: 0 }, true);
    render(<MovementSlot token={ogre()} gmView={false} interactive mayMove docked={false} />);
    expect(screen.getByRole('switch', { name: 'Surprised' })).toBeDisabled();
  });
});
