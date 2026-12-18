// Added for Mistwarden on 2026-12-14.
/**
 * The roll popup over a table: the target read through the campaign's map on
 * screen and the game store (useRollTable), and Escape in its open target menu.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import { applyRollMode } from '@/utils/rollModes';
import { useGameStore } from '@/stores/gameStore';
import { SheetRollPopup, type RollRules } from '../SheetRollPopup';
import { forgetHeldTargets } from '../RollTarget';

vi.mock('@/contexts/CampaignContext', () => ({
  useOptionalCampaign: () => ({ viewedMap: { id: 'm', feetPerSquare: 5, diagonalRule: 'flat' }, campaign: { id: 'c' }, userRole: 'PLAYER' }),
}));

const token = (id: string, name: string, x: number, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y: 0 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const TOKENS = [
  token('odo', 'Odo', 0, TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'odo-c' }),
  token('fanatic', 'Cult Fanatic', 1, TokenType.NPC, TokenDisposition.HOSTILE, { conditions: ['prone'] }),
];

const rules: RollRules = {
  kind: 'attack', automation: 'auto', frightened: false, characterId: 'odo-c',
  roll: (mode, situation, target) => applyRollMode('1d20+7', 'Shortsword Attack', mode, 'FIFTH_EDITION', { kind: 'attack', automation: {}, situation, target }),
};

const open = (onClose = vi.fn()) => {
  render(<SheetRollPopup at={{ clientX: 40, clientY: 40 }} expression="1d20+7" purpose="Shortsword Attack" gameSystem="FIFTH_EDITION" onRoll={vi.fn()} rules={rules} onClose={onClose} />);
  return onClose;
};

afterEach(() => { cleanup(); forgetHeldTargets(); useGameStore.setState({ tokens: {}, selectedTokenId: null, selectedTokenIds: [] }); });

describe('the target from the table', () => {
  it('lists the tokens of the map on screen, and holds the pick when the popup opens again', () => {
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id) });
    open();
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Choose target');
    fireEvent.change(document.querySelector('select')!, { target: { value: 'fanatic' } });
    expect(screen.getByRole('radio', { name: 'Advantage' })).toBeChecked();
    cleanup();
    open();
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Cult Fanatic');
  });

  it('shows no Target without the roller\'s token on the map', () => {
    useGameStore.setState({ tokens: { fanatic: TOKENS[1] }, tokenOrder: ['fanatic'] });
    open();
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
  });

  it('Escape in the open target menu closes the menu only; the next closes the popup', () => {
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id) });
    const onClose = open();
    const target = screen.getByRole('combobox', { name: 'Target' });
    fireEvent.click(target);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(target, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(target, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
