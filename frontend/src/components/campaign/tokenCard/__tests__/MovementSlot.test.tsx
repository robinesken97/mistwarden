// Added for Mistwarden on 2026-12-14 (p08 move-tele).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useSheetOf } from '@/hooks/useSheetOf';
import MovementSlot from '../MovementSlot';

const socketMock = vi.hoisted(() => ({
  takeStandardAction: vi.fn(async () => ({ ok: true, economy: {} })),
  setEconomy: vi.fn(async () => ({ ok: true, economy: {} })),
}));
vi.mock('@/services/socket', () => ({ default: socketMock }));
vi.mock('@/hooks/useSheetOf', () => ({ useSheetOf: vi.fn(), turnSheetKey: (id: string) => ['turn-sheet', id] }));
vi.mock('@/components/character/useBonusMoves', () => ({ useBonusMoves: () => ({ moves: {}, take: vi.fn(), undo: vi.fn(), why: () => undefined }) }));
const table = vi.hoisted(() => ({ automation: undefined as Record<string, string> | undefined }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { id: 'c', automation: table.automation } }) }));

const ogre = {
  id: 'tok-ogre', name: 'Ogre', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null
} as unknown as Token;

const fight = (economy: { movementFt: number; budgetFt?: number | null; dashed?: boolean; action?: boolean; bonus?: boolean; moving?: 'climb' } | null) => useGameStore.setState({
  combat: { active: economy !== null, round: 1, currentTokenId: ogre.id, combatants: economy ? [{ tokenId: ogre.id, mapId: 'm', initiative: 12, economy: { reaction: false, action: false, bonus: false, budgetFt: economy.dashed ? 80 : 40, ...economy } }] : [] },
} as never);

describe('the token card movement block (mock move-tele 4 to 7)', () => {
  beforeEach(() => { socketMock.takeStandardAction.mockClear(); socketMock.setEconomy.mockClear(); });
  afterEach(() => { cleanup(); fight(null); table.automation = undefined; });

  it('is not there outside a fight', () => {
    fight(null);
    const { container } = render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names the form\'s climbing speed in place of the double cost, and keeps it for the speed the form lacks', () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} formSpeeds={{ climb: 30 }} />);
    expect(screen.getByText('30 ft')).toBeInTheDocument();
    expect(screen.getByText('No extra cost')).toBeInTheDocument();
    expect(screen.queryByText('Double cost without a climbing speed')).toBeNull();
    expect(screen.getByText('Double cost without a swimming speed')).toBeInTheDocument();
  });

  it('says the feet moved of the speed and what is left in words, and Dash at double it', () => {
    fight({ movementFt: 30 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('10 of 40 ft left')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Movement used' })).toHaveAttribute('aria-valuenow', '30');
    expect(screen.getByText('80 ft')).toBeInTheDocument();
  });

  it.each([['without a known speed', null], ['to someone the server does not tell the speed', undefined]])('names the feet moved alone %s, with no bar', (_who, budgetFt) => {
    fight({ movementFt: 20, budgetFt });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('Moved 20 ft')).toBeInTheDocument();
    expect(screen.queryByText(/^Left/)).toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('says nothing is left, never less, where the speed dropped in the middle of the turn', () => {
    fight({ movementFt: 30, budgetFt: 20 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('0 of 20 ft left')).toHaveClass('text-warning-ink');
    expect(screen.queryByText(/Over by/)).toBeNull();
  });

  it('shows nothing moved, a doubled budget with Dash, and a speed of 0', () => {
    fight({ movementFt: 0, dashed: true });
    const { unmount } = render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('80 of 80 ft left')).toHaveClass('text-success-ink');
    unmount();
    fight({ movementFt: 0, budgetFt: 0 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('0 of 0 ft left')).toHaveClass('text-warning-ink');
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
    expect(screen.getByText('80 of 80 ft left')).toBeInTheDocument();
    expect(screen.getByText('Action used')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo Dash' })).toHaveTextContent('Undo');
  });

  it('disables Dash and says why while the action is used', () => {
    fight({ movementFt: 0, action: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByRole('button', { name: 'Use Dash' })).toBeDisabled();
    expect(screen.getByText('The action is used this turn.')).toBeInTheDocument();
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

  it('stands up from a Prone only the DM sees without feet, and the player preview does not show it', () => {
    fight({ movementFt: 0 });
    const prone = (hiddenConditions: string[]) => <MovementSlot token={{ ...ogre, conditions: ['Prone'], hiddenConditions }} gmView interactive docked={false} />;
    const { rerender } = render(prone([]));
    expect(screen.getByText('20 ft')).toBeInTheDocument();
    rerender(prone(['Prone']));
    expect(screen.getByRole('button', { name: 'Stand' })).toBeEnabled();
    expect(screen.queryByText('20 ft')).toBeNull();
    act(() => useTableChrome.setState({ playerPreview: true }));
    expect(screen.queryByRole('button', { name: 'Stand' })).toBeNull();
    rerender(prone([]));
    expect(screen.getByRole('button', { name: 'Stand' })).toBeDisabled();
    act(() => useTableChrome.setState({ playerPreview: false }));
  });

  it('offers nothing to press to someone who may not move the token, and says what it is doing', () => {
    fight({ movementFt: 10 });
    const card = <MovementSlot token={ogre} gmView={false} interactive docked={false} mayMove={false} />;
    const { rerender } = render(card);
    expect(screen.getByRole('meter', { name: 'Movement used' })).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('switch')).toEqual([]);
    act(() => fight({ movementFt: 10, moving: 'climb' }));
    rerender(card);
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'Climb' })).toBeDisabled();
  });

  it('says why Dash cannot be taken back, as the server answers', async () => {
    socketMock.setEconomy.mockResolvedValueOnce({ ok: false, error: 'Already moved with it' } as never);
    fight({ movementFt: 60, dashed: true, action: true });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo Dash' }));
    expect(await screen.findByText('Already moved with it')).toBeInTheDocument();
  });

  it('links its line to the Movement rule', () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(screen.getByText('Automation, Movement')).toBeInTheDocument();
  });
});

describe('with the campaign\'s Movement rule off', () => {
  beforeEach(() => { table.automation = { movement: 'manual' }; });
  afterEach(() => { cleanup(); fight(null); table.automation = undefined; });
  const prone = { ...ogre, conditions: ['Prone'] } as Token;

  it('leaves the DM Stand up at no cost and Surprised, and no word of movement', () => {
    fight({ movementFt: 40 });
    const { container } = render(<MovementSlot token={prone} gmView interactive docked={false} />);
    expect(screen.getByLabelText('Turn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stand' })).toBeEnabled();
    expect(screen.getByRole('switch', { name: 'Surprised' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/ft|Moved|Left|Dash|Climb|Swim|Movement|app|speed/i);
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('is not there for a player with nothing left to do in it', () => {
    fight({ movementFt: 0 });
    const { container } = render(<MovementSlot token={ogre} gmView={false} interactive mayMove docked={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Fly and Burrow', () => {
  beforeEach(() => { socketMock.setEconomy.mockClear(); });
  afterEach(() => { cleanup(); fight(null); });
  const sheetOf = vi.mocked(useSheetOf);
  const modes = () => screen.queryAllByRole('switch').map((s) => s.getAttribute('aria-label')).filter((l) => l !== 'Surprised');

  it('offers Fly and Burrow only to a creature with that speed, and sends the one chosen', async () => {
    fight({ movementFt: 0 });
    const { unmount } = render(<MovementSlot token={ogre} gmView interactive docked={false} />);
    expect(modes()).toEqual(['Climb', 'Swim']);
    unmount();
    const dragon = { ...ogre, statBlock: { speed: '40 ft., fly 80 ft., burrow 30 ft.' } } as unknown as Token;
    render(<MovementSlot token={dragon} gmView interactive docked={false} />);
    expect(modes()).toEqual(['Climb', 'Swim', 'Fly', 'Burrow']);
    fireEvent.click(screen.getByRole('switch', { name: 'Fly' }));
    await waitFor(() => expect(socketMock.setEconomy).toHaveBeenCalledWith({ tokenId: 'tok-ogre', patch: { moving: 'fly' } }));
  });

  it("offers a character's player the speeds its sheet's features and the effects on it give", () => {
    fight({ movementFt: 0 });
    const hero = { ...ogre, characterId: 'char-1' } as Token;
    sheetOf.mockReturnValue({ features: [{ name: 'Wings', effects: [{ name: 'Wings', source: { kind: 'feature', name: 'Wings' }, modifiers: [{ kind: 'set', target: 'speed.fly', value: 30 }] }] }] } as never);
    const { unmount } = render(<MovementSlot token={hero} gmView={false} mayMove interactive docked={false} />);
    expect(modes()).toEqual(['Climb', 'Swim', 'Fly']);
    unmount();
    sheetOf.mockReturnValue({} as never);
    useGameStore.setState({ effects: [{ id: 'e', targetCharacterId: 'char-1', remainingRounds: 10, pending: false, effect: { name: 'Dig', source: { kind: 'spell', name: 'Dig' }, modifiers: [{ kind: 'set', target: 'speed.burrow', value: 20 }] } }] } as never);
    render(<MovementSlot token={hero} gmView={false} mayMove interactive docked={false} />);
    expect(modes()).toEqual(['Climb', 'Swim', 'Burrow']);
    useGameStore.setState({ effects: [] });
  });

  it('offers neither to a player whose token it is not', () => {
    fight({ movementFt: 0 });
    render(<MovementSlot token={{ ...ogre, statBlock: { speed: 'fly 80 ft.' } } as unknown as Token} gmView={false} interactive docked={false} />);
    expect(modes()).toEqual([]);
  });

  it('says a refusal of Fly', async () => {
    fight({ movementFt: 0 });
    socketMock.setEconomy.mockResolvedValueOnce({ ok: false, error: 'It is not your turn.' } as never);
    render(<MovementSlot token={{ ...ogre, statBlock: { speed: 'fly 80 ft.' } } as unknown as Token} gmView interactive docked={false} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Fly' }));
    expect(await screen.findByText('It is not your turn.')).toBeInTheDocument();
  });
});
