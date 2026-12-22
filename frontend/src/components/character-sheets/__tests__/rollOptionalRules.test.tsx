// Added for Mistwarden on 2026-12-14.
/**
 * The roll popup's range, cover and flanking (rules/targetContext.ts attackSituation): the reasons follow the
 * Conditions on rolls tile, cover shows as a labelled modifier with a choice to set it by hand, an attack the map
 * rules out is not rolled in Auto, and a rule the campaign plays without does nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import { applyRollMode } from '@/utils/rollModes';
import { useGameStore } from '@/stores/gameStore';
import { attackReach } from '@/utils/rules/effects';
import { OPTIONAL_RULE_DEFAULTS, type MapWall, type OptionalRules } from '@/utils/rules/optionalRules';
import { RollPanel, type RollRules } from '../SheetRollPopup';
import { forgetHeldTargets, type RollTable } from '../RollTarget';

const token = (id: string, name: string, x: number, y: number, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const ODO = token('odo', 'Odo', 4, 5, TokenDisposition.FRIENDLY, { type: TokenType.PLAYER, characterId: 'odo-c' } as Partial<Token>);
const ORC = token('orc', 'Orc', 5, 5, TokenDisposition.HOSTILE);
const ALLY = token('ally', 'Mira', 6, 5, TokenDisposition.FRIENDLY);
const FAR_ORC = token('orc', 'Orc', 40, 5, TokenDisposition.HOSTILE);
/** A wall in squares (y upward) on the 40 by 40 map of 50 px squares, as the map stores it. */
const wall = (x1: number, y1: number, x2: number, y2: number): MapWall => ({ x1: x1 * 50, y1: (40 - y1) * 50, x2: x2 * 50, y2: (40 - y2) * 50, type: 'wall' });

const table = (tokens: Token[], optional: Partial<OptionalRules> = {}, walls: MapWall[] = []): RollTable => ({
  attacker: ODO,
  map: { feetPerSquare: 5, diagonalRule: 'flat', width: 200, height: 40, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, tokens: [ODO, ...tokens], wallSegments: walls },
  effects: [],
  optionalRules: { ...OPTIONAL_RULE_DEFAULTS, ...optional },
});

const SWORD = attackReach({ range: 5, properties: [] });
const LONGBOW = attackReach({ range: 150, properties: ['range 150/600'] });

const rules = (automation: 'auto' | 'suggest' | 'manual', attack = SWORD, purpose = 'Longsword Attack'): RollRules => ({
  kind: 'attack', automation, frightened: false, sheet: {}, characterId: 'odo-c', attack,
  roll: (mode, situation, target) => applyRollMode('1d20+5', purpose, mode, 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: automation }, situation, target }),
});

function panel(tbl: RollTable, r: RollRules, purpose = 'Longsword Attack') {
  useGameStore.setState({ selectedTokenId: 'orc', selectedTokenIds: ['orc'] });
  const onRoll = vi.fn();
  render(<RollPanel expression="1d20+5" purpose={purpose} gameSystem="FIFTH_EDITION" onRoll={onRoll} onDone={vi.fn()} rules={r} table={tbl} />);
  return onRoll;
}
const die = () => screen.getByRole('button', { name: /^Roll 1d20/ });

afterEach(() => { cleanup(); forgetHeldTargets(); useGameStore.setState({ selectedTokenId: null, selectedTokenIds: [] }); });

describe('flanking', () => {
  it('Auto: an ally opposite gives advantage, shown as Flanking: advantage, and rolled with its reason', () => {
    const onRoll = panel(table([ORC, ALLY], { flanking: true }), rules('auto'));
    expect(screen.getByRole('radio', { name: 'Advantage' })).toBeChecked();
    expect(screen.getByLabelText('Read from the token')).toHaveTextContent('Flanking: advantage');
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('2d20kh1+5', 'Longsword Attack (Advantage: Flanking)');
  });

  it('Suggest marks it, and By hand only says it', () => {
    panel(table([ORC, ALLY], { flanking: true }), rules('suggest'));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByText(/The rules suggest Advantage: Flanking/)).toBeInTheDocument();
    cleanup();
    panel(table([ORC, ALLY], { flanking: true }), rules('manual'));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByText(/The rules say Advantage: Flanking/)).toBeInTheDocument();
  });

  it('does nothing while the campaign plays without it', () => {
    const onRoll = panel(table([ORC, ALLY], { flanking: false }), rules('auto'));
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByLabelText('Read from the token')).not.toHaveTextContent('Flanking');
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longsword Attack');
  });
});

describe('the sections of the popup', () => {
  it('draws no line of its own around one: a group head brings its own two', () => {
    panel(table([ORC]), rules('auto'));
    const heads = document.querySelectorAll('.group-head');
    expect(heads.length).toBeGreaterThan(0);
    heads.forEach((head) => expect(head.closest('.divide-y, .border-t, [class*="-ruled"]')).toBeNull());
  });
});

describe('range', () => {
  it('Auto: long range rolls with disadvantage', () => {
    const onRoll = panel(table([FAR_ORC]), rules('auto', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    expect(screen.getByRole('radio', { name: 'Disadvantage' })).toBeChecked();
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('2d20kl1+5', 'Longbow Attack (Disadvantage: Long range)');
  });

  it('Auto: beyond long range the die does not roll, and says why; By hand says it and rolls', () => {
    const beyond = token('orc', 'Orc', 130, 5, TokenDisposition.HOSTILE);
    panel(table([beyond]), rules('auto', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    expect(die()).toBeDisabled();
    expect(screen.getByText('Out of range: 630 ft, long range 600 ft.')).toBeInTheDocument();
    cleanup();
    const onRoll = panel(table([beyond]), rules('manual', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    expect(screen.getByText('The rules say: Out of range: 630 ft, long range 600 ft.')).toBeInTheDocument();
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longbow Attack');
  });
});

describe('cover', () => {
  const behind = [wall(10, -5, 10, 5.7)];
  const target = token('orc', 'Orc', 20, 5, TokenDisposition.HOSTILE);

  it('shows the cover read from the walls as a modifier, and names it in the log', () => {
    const onRoll = panel(table([target], { cover: true }, behind), rules('auto', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    expect(screen.getByLabelText('Read from the token')).toHaveTextContent('Half cover +2 AC');
    expect(screen.getByRole('radio', { name: 'Half' })).toBeChecked();
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longbow Attack (Half cover +2 AC)');
  });

  it('is set by hand with the choice; Total rules the attack out in Auto', () => {
    const onRoll = panel(table([target], { cover: true }), rules('auto', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    expect(screen.getByRole('radio', { name: 'None' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Three-quarters' }));
    expect(screen.getByText('Set by hand')).toBeInTheDocument();
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longbow Attack (Three-quarters cover +5 AC)');
    cleanup();
    panel(table([target], { cover: true }), rules('auto', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    fireEvent.click(screen.getByRole('radio', { name: 'Total' }));
    expect(die()).toBeDisabled();
    expect(screen.getByText('Total cover: it cannot be targeted.')).toBeInTheDocument();
  });

  it('counts for nothing where a feature ignores it', () => {
    const onRoll = panel(table([target], { cover: true }, behind), rules('auto', { ...LONGBOW, ignore: ['cover'] }, 'Longbow Attack'), 'Longbow Attack');
    expect(screen.getByLabelText('Read from the token')).toHaveTextContent('Cover ignored');
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longbow Attack');
  });

  it('is neither shown nor counted while the campaign plays without it', () => {
    const onRoll = panel(table([target], { cover: false }, behind), rules('auto', LONGBOW, 'Longbow Attack'), 'Longbow Attack');
    expect(screen.queryByRole('radiogroup', { name: 'Cover' })).toBeNull();
    fireEvent.click(die());
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longbow Attack');
  });
});
