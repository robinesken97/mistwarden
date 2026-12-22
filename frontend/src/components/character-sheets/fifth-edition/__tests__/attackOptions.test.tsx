// Added for Mistwarden on 2026-12-14.
/**
 * Attack options on the sheet's attacks (utils/rules/effects/attacks.ts attackOptions): a switch row under the attack,
 * off by default, offered only on the weapons it fits; on, it changes the roll and the damage. Reckless Attack is the
 * table's Reckless effect on the character: switched on it is put there, switched off it ends. The feat-like option is
 * a feature entry's own effect under an invented name, as an instance's mapping gives one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttacksList } from '../components/AttacksList';
import { useGameStore } from '@/stores/gameStore';
import { sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { recklessEffect } from '@/utils/rules/effects';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const socket = { emitEffectEnd: vi.fn(), emitEffectApply: vi.fn(async () => ({ ok: true, applied: ['fx-reckless'], pending: [] })) };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));

const stats = { strength: { score: 16 }, dexterity: { score: 12 } };
// Every sheet lists an Unarmed Strike (deriveAttacks); a stored one keeps these tests to the weapons.
const attacks = [{ name: 'Unarmed Strike', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning' }];
const inventory = [{ name: 'Greatsword', equipped: true }, { name: 'Longbow', equipped: true }];
const heavySwing = {
  name: 'Heavy Swing',
  effects: [{ name: 'Heavy Swing', source: { kind: 'feature', name: 'Heavy Swing' }, modifiers: [
    { kind: 'attackOption', on: 'heavyMelee', toHit: -5, damage: 10, proficient: true },
    { kind: 'attackNote', on: 'melee', text: 'Bonus action: one melee weapon attack', after: 'critOrKill' },
  ] }],
};
const fighter = { level: 5, proficiencyBonus: 3, stats, classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [heavySwing], inventory, attacks } as unknown as FifthEditionCharacterData;
const barbarian = { level: 2, proficiencyBonus: 2, stats, classes: [{ name: 'Barbarian', level: 2 }], inventory, attacks } as unknown as FifthEditionCharacterData;

const list = (data: FifthEditionCharacterData, extra: Partial<React.ComponentProps<typeof AttacksList>> = {}) => (
  <AttacksList attacks={[]} derived={sheetDerivedAttacks(data, [], { applied: extra.applied })} mods={sheetAttackModifiers(data, extra.applied)} {...extra} />
);

beforeEach(() => {
  cleanup();
  socket.emitEffectEnd.mockClear();
  socket.emitEffectApply.mockClear();
  useGameStore.getState().clearGameState();
});

describe('a −5 / +10 option on an attack', () => {
  it('is offered off on the heavy melee weapon only, and on takes 5 from the roll and adds 10 to the damage', async () => {
    const onRollAttack = vi.fn();
    const onRollDamage = vi.fn();
    render(list(fighter, { onRollAttack, onRollDamage }));
    const toggle = screen.getByRole('switch', { name: 'Heavy Swing on Greatsword' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('switch', { name: 'Heavy Swing on Longbow' })).toBeNull();
    expect(screen.getByText('−5 to hit')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'To hit +6' }));
    expect(onRollAttack).toHaveBeenLastCalledWith('1d20+6', 'Greatsword Attack');

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'To hit +1' }));
    expect(onRollAttack).toHaveBeenLastCalledWith('1d20+1', 'Greatsword Attack');
    await userEvent.click(screen.getByRole('button', { name: 'Damage 2d6+3+10' }));
    expect(onRollDamage).toHaveBeenLastCalledWith('2d6+3+10', 'Greatsword Damage (slashing, Heavy Swing +10)', [{ expression: '2d6+3', type: 'slashing' }, { expression: '10', type: 'slashing' }], true);
  });

  it('says the bonus attack after a critical hit, and doubles the dice but not the 10', async () => {
    const onRollDamage = vi.fn();
    render(list(fighter, { onRollAttack: vi.fn(), onRollDamage, critFor: 'Greatsword' }));
    expect(screen.getByText('Bonus action: one melee weapon attack (Heavy Swing)')).toBeTruthy();
    expect(screen.queryByText(/after a critical hit or a kill/)).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: 'Heavy Swing on Greatsword' }));
    await userEvent.click(screen.getByRole('button', { name: 'Crit damage 4d6+3+10' }));
    expect(onRollDamage.mock.calls[0][0]).toBe('4d6+3+10');
  });
});

describe('Reckless Attack', () => {
  const recklessView: EffectView = {
    id: 'fx-reckless', remainingRounds: 1, pending: false, concentration: false, canEnd: true, canAccept: false,
    targetCharacterId: 'char-barb', sourceCharacterId: 'char-barb', effect: recklessEffect('Reckless Attack'),
  };

  it('is offered on the Strength melee attack and puts Reckless on the character when switched on', async () => {
    render(list(barbarian, { characterId: 'char-barb', onRollAttack: vi.fn() }));
    expect(screen.queryByRole('switch', { name: 'Reckless Attack on Longbow' })).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' }));
    expect(socket.emitEffectApply).toHaveBeenCalledWith({ targets: [{ characterId: 'char-barb' }], effect: recklessEffect('Reckless Attack'), sourceCharacterId: 'char-barb' });
  });

  it('is on while the character is Reckless, and switched off ends it', async () => {
    render(list(barbarian, { characterId: 'char-barb', applied: [recklessView], onRollAttack: vi.fn() }));
    const toggle = screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-reckless');
  });

  it('held back as a GM-only effect, its switch is off and not to press: no second one is put on', async () => {
    socket.emitEffectApply.mockClear();
    render(list(barbarian, { characterId: 'char-barb', heldBack: [recklessView], onRollAttack: vi.fn() }));
    const toggle = screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toBeDisabled();
    expect(toggle.closest('li')).toHaveTextContent('Hidden, not counted in open rolls.');
    // The switch still says what it does: the reason comes after the facts, as a part of its own.
    expect(toggle.closest('li')!.textContent).toMatch(/Advantage.*Attacks on you too.*Hidden, not counted in open rolls\./);
    await userEvent.click(toggle);
    expect(socket.emitEffectApply).not.toHaveBeenCalled();
  });

  it('says on its row why the table refused it', async () => {
    socket.emitEffectApply.mockResolvedValueOnce({ ok: false, error: 'A creature carries at most 20 effects' } as never);
    render(list(barbarian, { characterId: 'char-barb', onRollAttack: vi.fn() }));
    await userEvent.click(screen.getByRole('switch', { name: 'Reckless Attack on Greatsword' }));
    expect(await screen.findByText('A creature carries at most 20 effects')).toBeTruthy();
  });

  it('is not offered where it cannot be put on the character', () => {
    render(list(barbarian, { onRollAttack: vi.fn() }));
    expect(screen.queryByRole('switch', { name: 'Reckless Attack on Greatsword' })).toBeNull();
  });
});
