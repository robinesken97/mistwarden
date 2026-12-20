// Added for Mistwarden on 2026-12-14.
/**
 * The roll popup's Target (approved mock ctx): an attack's target picked from
 * the tokens on the map, what the app reads from it, the mode Conditions on
 * rolls sets from it, the prone row the app switches on, and Sneak Attack.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import { applyRollMode } from '@/utils/rollModes';
import { useGameStore } from '@/stores/gameStore';
import { RollPanel, type RollRules } from '../SheetRollPopup';
import { forgetHeldTargets, targetOptions, type RollTable } from '../RollTarget';

const token = (id: string, name: string, x: number, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y: 0 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const ODO = token('odo', 'Odo', 0, TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'odo-c' });
const FANATIC = token('fanatic', 'Cult Fanatic', 1, TokenType.NPC, TokenDisposition.HOSTILE, { conditions: ['prone'] });
const CAPTAIN = token('captain', 'Bandit Captain', 5, TokenType.NPC, TokenDisposition.HOSTILE);
const table = (...tokens: Token[]): RollTable => ({ attacker: ODO, map: { feetPerSquare: 5, diagonalRule: 'flat', tokens: [ODO, ...tokens] }, effects: [] });

const rules = (automation: 'auto' | 'suggest' | 'manual', conditions: string[] = [], sheet: unknown = {}): RollRules => ({
  kind: 'attack', automation, frightened: false, sheet, characterId: 'odo-c',
  roll: (mode, situation, target) => applyRollMode('1d20+7', 'Shortsword Attack', mode, 'FIFTH_EDITION', { kind: 'attack', conditions, automation: { conditionsOnRolls: automation }, situation, target }),
});

function panel(tbl: RollTable, r: RollRules, select: string | null = 'fanatic') {
  useGameStore.setState({ selectedTokenId: select, selectedTokenIds: select ? [select] : [] });
  const onRoll = vi.fn();
  render(<RollPanel expression="1d20+7" purpose="Shortsword Attack" gameSystem="FIFTH_EDITION" onRoll={onRoll} onDone={vi.fn()} rules={r} table={tbl} />);
  return onRoll;
}
const rollIt = () => fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));

afterEach(() => { cleanup(); forgetHeldTargets(); useGameStore.setState({ selectedTokenId: null, selectedTokenIds: [] }); });

describe('the target list', () => {
  it('lists the other tokens nearest first, objects and the attacker left out', () => {
    const crate = token('crate', 'Crate', 1, TokenType.OBJECT, TokenDisposition.NEUTRAL);
    expect(targetOptions(table(CAPTAIN, FANATIC, crate)).map((o) => [o.name, o.distanceFt])).toEqual([['Cult Fanatic', 5], ['Bandit Captain', 25]]);
  });

  it('starts on the token selected on the map, and without one asks for a target', () => {
    panel(table(FANATIC), rules('auto'));
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Cult Fanatic');
    cleanup();
    panel(table(FANATIC), rules('auto'), null);
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Choose target');
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
  });

  it('holds the target picked for the attacker until the turn changes', () => {
    panel(table(FANATIC, CAPTAIN), rules('auto'), null);
    fireEvent.change(document.querySelector('select')!, { target: { value: 'captain' } });
    cleanup();
    panel(table(FANATIC, CAPTAIN), rules('auto'), null);
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Bandit Captain');
    cleanup();
    useGameStore.setState({ combat: { ...useGameStore.getState().combat, active: true, currentTokenId: 'captain' } });
    panel(table(FANATIC, CAPTAIN), rules('auto'), null);
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveTextContent('Choose target');
    useGameStore.setState({ combat: { ...useGameStore.getState().combat, active: false, currentTokenId: null } });
  });
});

describe('Auto: the app sets the mode from the target', () => {
  it('a prone target within 5 ft: Advantage selected, two d20, the prone row on and set by the app, rolled with its reason', () => {
    const onRoll = panel(table(FANATIC), rules('auto'));
    expect(screen.getByRole('radio', { name: 'Advantage' })).toBeChecked();
    expect(screen.getByText(/^Advantage: Target prone\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Read from the token')).toHaveTextContent('Hostile5 ftProne');
    expect(screen.getByRole('switch', { name: /^Prone target within 5/ })).toBeChecked();
    expect(screen.getByText('Set by the app')).toBeInTheDocument();
    rollIt();
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+7', 'Shortsword Attack (Advantage: Target prone)');
  });

  it('a poisoned attacker on a prone target: the two cancel, Normal and one d20, as rolled', () => {
    const onRoll = panel(table(FANATIC), rules('auto', ['poisoned']));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Roll 1d20 + 7' })).toBeInTheDocument();
    rollIt();
    expect(onRoll.mock.calls[0][0]).toBe('1d20+7');
  });

  it('the app-set prone row switched off by hand: the target\'s prone no longer counts', () => {
    const onRoll = panel(table(FANATIC), rules('auto'));
    fireEvent.click(screen.getByRole('switch', { name: /^Prone target within 5/ }));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    rollIt();
    expect(onRoll).toHaveBeenCalledWith('1d20+7', 'Shortsword Attack');
  });

  it('a tap on another mode overrules the app', () => {
    const onRoll = panel(table(FANATIC), rules('auto'));
    fireEvent.click(screen.getByRole('radio', { name: 'Normal' }));
    rollIt();
    expect(onRoll).toHaveBeenCalledWith('1d20+7', 'Shortsword Attack');
  });

  it('a prone target farther away: Disadvantage, and the farther row is the one set', () => {
    const far = { ...FANATIC, position: { x: 4, y: 0 } } as Token;
    panel(table(far), rules('auto'));
    expect(screen.getByRole('radio', { name: 'Disadvantage' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Prone target farther' })).toBeChecked();
  });

  it('never counts a condition the DM keeps hidden, even on the DM\'s own client', () => {
    const hidden = { ...FANATIC, hiddenConditions: ['prone'] } as Token;
    panel(table(hidden), rules('auto'));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByLabelText('Read from the token')).not.toHaveTextContent('Prone');
  });
});

describe('Suggest and By hand', () => {
  it('Suggest marks the rules\' mode with a dashed rim and rolls Normal until it is tapped', () => {
    const onRoll = panel(table(FANATIC), rules('suggest'));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Advantage' }).className).toContain('border-dashed');
    expect(screen.getByRole('switch', { name: /^Prone target within 5/ })).not.toBeChecked();
    rollIt();
    // The log says what the rules would have done, as a Suggest roll from the sheet does.
    expect(onRoll).toHaveBeenCalledWith('1d20+7', 'Shortsword Attack (Normal, the rules say Advantage: Target prone)');
    fireEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
    rollIt();
    expect(onRoll).toHaveBeenLastCalledWith('2d20kh1+7', 'Shortsword Attack (Advantage)');
  });

  it('By hand gives the reason only', () => {
    panel(table(FANATIC), rules('manual'));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByText(/^The rules say Advantage: Target prone\./)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('Applies: Sneak Attack', () => {
  const rogue = { classes: [{ name: 'Rogue', level: 3 }] };

  it('applies with advantage, or with an ally beside the target, and not otherwise', () => {
    panel(table(FANATIC), rules('auto', [], rogue));
    expect(screen.getByText('Sneak Attack')).toBeInTheDocument();
    cleanup();
    const standing = { ...FANATIC, conditions: [] } as Token;
    const brann = token('brann', 'Brann', 2, TokenType.PLAYER, TokenDisposition.FRIENDLY);
    panel(table(standing, brann), rules('auto', [], rogue));
    expect(screen.getByText('Ally within 5 ft of the target')).toBeInTheDocument();
    cleanup();
    panel(table(standing), rules('auto', [], rogue));
    expect(screen.queryByText('Sneak Attack')).toBeNull();
  });
});
