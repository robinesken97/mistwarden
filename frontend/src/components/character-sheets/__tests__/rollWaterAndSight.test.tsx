// Added for Mistwarden on 2026-12-25.
/**
 * The roll popup's water and sight (rules/targetContext.ts AttackSurroundings), read from the campaign, the fight and the
 * areas on screen: the reasons it lists, what it rolls, and how a tap overrules a miss.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TokenDisposition, TokenLayer, TokenType, type CombatState, type Token } from '@/types';
import type { MapArea } from '@/types/areas';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { useGameStore } from '@/stores/gameStore';
import { applyRollMode } from '@/utils/rollModes';
import { attackReach } from '@/utils/rules/effects';
import { forgetHeldTargets } from '../RollTarget';
import { SheetRollPopup, type RollRules } from '../SheetRollPopup';

const table = vi.hoisted(() => ({ rules: {} as Record<string, unknown> }));
vi.mock('@/contexts/CampaignContext', () => ({
  useOptionalCampaign: () => ({
    viewedMap: { id: 'm', feetPerSquare: 5, diagonalRule: 'flat', width: 60, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 },
    campaign: { id: 'c', rules: table.rules, memberships: [{ userId: 'ana', role: 'PLAYER' }, { userId: 'dm', role: 'GM' }] },
    userRole: 'PLAYER',
  }),
}));

const token = (id: string, name: string, x: number, extra: Partial<Token>): Token => ({
  id, name, imageUrl: '', position: { x, y: 10 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const LONGBOW = attackReach({ range: 150, properties: ['range 150/600'] });
const SWORD = attackReach({ range: 5, properties: [] });

/** The popup open for Odo's attack on an orc `orcAt` squares along, Odo swimming where `moving` says so. */
function open({ weapon = 'Longsword', attack = SWORD, orcAt = 3, moving, areas = [], automation = 'auto' as RollRules['automation'] }: { weapon?: string; attack?: RollRules['attack']; orcAt?: number; moving?: 'swim'; areas?: Array<Partial<MapArea>>; automation?: RollRules['automation'] }) {
  const tokens = [token('odo', 'Odo', 2, { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY, characterId: 'odo-c', controlledBy: 'ana' }), token('orc', 'Orc', orcAt, {})];
  useGameStore.setState({
    tokens: Object.fromEntries(tokens.map((t) => [t.id, t])), tokenOrder: tokens.map((t) => t.id), selectedTokenId: 'orc', selectedTokenIds: ['orc'],
    combat: { active: true, round: 1, currentTokenId: 'odo', combatants: [{ tokenId: 'odo', economy: { action: false, bonus: false, reaction: false, movementFt: 0, ...(moving && { moving }) } }] } as unknown as CombatState,
  });
  useAreasOnScreen.setState({ areas: areas.map((a) => ({ shape: 'sphere', anchorX: 125, anchorY: 475, angle: 0, sizeFt: 5, widthFt: null, exact: true, element: 'none', effect: 'none', audience: 'ALL', kind: 'area', spellId: null, authorId: 'dm', ...a }) as MapArea) });
  const purpose = `${weapon} Attack`;
  const onRoll = vi.fn();
  const rules: RollRules = {
    kind: 'attack', automation, frightened: false, sheet: {}, characterId: 'odo-c', attack,
    roll: (mode, situation, target) => applyRollMode('1d20+5', purpose, mode, 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: automation }, situation, target }),
  };
  render(<SheetRollPopup at={{ clientX: 40, clientY: 40 }} expression="1d20+5" purpose={purpose} gameSystem="FIFTH_EDITION" onRoll={onRoll} rules={rules} onClose={vi.fn()} />);
  return onRoll;
}
const pills = () => screen.getByLabelText('Read from the token');
const rollIt = () => fireEvent.click(screen.getByRole('button', { name: /^Roll 1d20/ }));

const COMBAT = useGameStore.getState().combat;
beforeEach(() => { table.rules = {}; });
afterEach(() => { cleanup(); forgetHeldTargets(); useAreasOnScreen.setState({ areas: [] }); useGameStore.setState({ tokens: {}, tokenOrder: [], selectedTokenId: null, selectedTokenIds: [], combat: COMBAT }); });

describe('under water', () => {
  it('lists why and rolls with disadvantage while the attacker swims', () => {
    const onRoll = open({ moving: 'swim' });
    expect(pills()).toHaveTextContent('No swimming speed underwater');
    rollIt();
    expect(onRoll).toHaveBeenCalledWith('2d20kl1+5', 'Longsword Attack (Disadvantage: No swimming speed underwater)');
  });

  it('reads an area of water the DM placed, not one a player drew', () => {
    open({ areas: [{ element: 'water' }] });
    expect(pills()).toHaveTextContent('No swimming speed underwater');
    cleanup();
    open({ areas: [{ element: 'water', authorId: 'ana' }] });
    expect(pills()).not.toHaveTextContent('underwater');
  });

  it('says a miss, logs it as one, and lets a tap overrule it', () => {
    let onRoll = open({ weapon: 'Longbow', attack: LONGBOW, orcAt: 40, moving: 'swim' });
    expect(screen.getByText('Automatic miss: Beyond normal range underwater.')).toBeInTheDocument();
    rollIt();
    expect(onRoll).toHaveBeenCalledWith('0', 'Longbow Attack (Automatic failure: Beyond normal range underwater)');
    cleanup();
    onRoll = open({ weapon: 'Longbow', attack: LONGBOW, orcAt: 40, moving: 'swim' });
    // Normal is the chosen segment already: a tap on it is the player's word all the same.
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Normal' }));
    expect(screen.getByText(/Your choice counts/)).toBeInTheDocument();
    rollIt();
    expect(onRoll).toHaveBeenCalledWith('1d20+5', 'Longbow Attack');
  });

  it.each(['suggest', 'manual'] as const)('%s only says the miss and leaves the roll to the player', (automation) => {
    const onRoll = open({ weapon: 'Longbow', attack: LONGBOW, orcAt: 40, moving: 'swim', automation });
    expect(screen.getByText('The rules say automatic miss: Beyond normal range underwater.')).toBeInTheDocument();
    rollIt();
    expect(onRoll.mock.calls[0][0]).toBe('1d20+5');
  });

  it('says nothing with Underwater combat off', () => {
    table.rules = { waterCombat: false };
    open({ moving: 'swim' });
    expect(pills()).not.toHaveTextContent('underwater');
  });
});

describe('unseen', () => {
  it('lists a target in magical darkness', () => {
    open({ areas: [{ effect: 'magicalDarkness', anchorX: 525 }], orcAt: 10, weapon: 'Longbow', attack: LONGBOW });
    expect(pills()).toHaveTextContent('Target unseen');
    expect(screen.getByRole('radio', { name: 'Disadvantage' })).toBeChecked();
  });

  // SRD 5.1: whoever stands in it sees nothing out of it either, so the two cancel.
  it('lists both reasons for an attacker in magical darkness, and rolls normally', () => {
    open({ areas: [{ effect: 'magicalDarkness' }], orcAt: 10, weapon: 'Longbow', attack: LONGBOW });
    expect(pills()).toHaveTextContent('Target unseen');
    expect(pills()).toHaveTextContent('Unseen by the target');
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
  });
});
