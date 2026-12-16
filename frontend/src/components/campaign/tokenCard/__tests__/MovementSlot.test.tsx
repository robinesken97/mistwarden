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

const fight = (economy: { movementFt: number; dashed?: boolean; action?: boolean; bonus?: boolean } | null) => useGameStore.setState({
  combat: { active: economy !== null, round: 1, currentTokenId: ogre.id, combatants: economy ? [{ tokenId: ogre.id, mapId: 'm', initiative: 12, economy: { reaction: false, action: false, bonus: false, ...economy } }] : [] },
} as never);

describe('the token card movement block (mock move-tele 4 to 7)', () => {
  beforeEach(() => { socketMock.takeStandardAction.mockClear(); socketMock.setEconomy.mockClear(); });
  afterEach(() => { cleanup(); fight(null); });

  it('is not there outside a fight', () => {
    fight(null);
    const { container } = render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says the feet moved of the speed and what is left in words, and Dash at double it', () => {
    fight({ movementFt: 30 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('30 of 40 ft')).toBeInTheDocument();
    expect(screen.getByText('Left 10 ft')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Movement used' })).toHaveAttribute('aria-valuenow', '30');
    expect(screen.getByText('80 ft')).toBeInTheDocument();
  });

  it('names the feet moved alone without a known speed, with no bar', () => {
    fight({ movementFt: 20 });
    render(<MovementSlot token={{ ...ogre, statBlock: undefined } as unknown as Token} gmView interactive docked={false} />);
    expect(screen.getByText('Moved 20 ft')).toBeInTheDocument();
    expect(screen.queryByText(/^(Left|Over by)/)).toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('says how far over the budget a creature moved, in the danger tone', () => {
    fight({ movementFt: 50 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('50 of 40 ft')).toBeInTheDocument();
    expect(screen.getByText('Over by 10 ft')).toHaveClass('text-danger-ink');
  });

  it('shows nothing moved, a doubled budget with Dash, and a speed of 0', () => {
    fight({ movementFt: 0, dashed: true });
    const { unmount } = render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('0 of 80 ft')).toBeInTheDocument();
    expect(screen.getByText('Left 80 ft')).toHaveClass('text-success-ink');
    unmount();
    fight({ movementFt: 0 });
    render(<MovementSlot token={{ ...ogre, statBlock: { speed: '0 ft.' } } as unknown as Token} gmView interactive docked={false} />);
    expect(screen.getByText('0 of 0 ft')).toBeInTheDocument();
    expect(screen.getByText('Left 0 ft')).toHaveClass('text-warning-ink');
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('uses Dash with a button, and the row then says the action is used', async () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.queryByRole('switch', { name: 'Dash' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use Dash' }));
    await waitFor(() => expect(socketMock.takeStandardAction).toHaveBeenCalledWith({ tokenId: 'tok-ogre', action: 'dash' }));
    cleanup();
    fight({ movementFt: 0, dashed: true, action: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('Left 80 ft')).toBeInTheDocument();
    expect(screen.getByText('Action used')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo Dash' })).toHaveTextContent('Undo');
  });

  it('disables Dash and says why while the action is used', () => {
    fight({ movementFt: 0, action: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByRole('button', { name: 'Use Dash' })).toBeDisabled();
    expect(screen.getByText('The action is used this turn')).toBeInTheDocument();
  });

  it('undoes Dash and gives the action back when the bonus action is not used', async () => {
    fight({ movementFt: 0, dashed: true, action: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo Dash' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { dashed: false, action: false } }));
  });

  it('undoes Dash alone when the bonus action is used too (the source is unknown)', async () => {
    fight({ movementFt: 0, dashed: true, action: true, bonus: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo Dash' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { dashed: false } }));
  });

  it('lets only someone who may move the token, in the card that stays open, switch Dash', () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre} gmView={false} interactive docked={false} mayMove={false} />);
    expect(screen.getByRole('button', { name: 'Use Dash' })).toBeDisabled();
  });
});
