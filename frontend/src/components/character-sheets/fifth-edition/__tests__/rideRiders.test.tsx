// Added for Mistwarden on 2026-12-14.
/**
 * A running spell's riders on the sheet's attacks (ride mock, cards 1 to 5): on against the marked creature, off with
 * the reason against another, the switch the player's; the damage roll carries the riders' dice, its purpose the types
 * and riders for the log; a one-hit rider ends its effect on the hit; Move puts a mark on the creature selected on the map.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { drawAttacks, redrawAttacks } from '@/test/attacksTab';
import { useGameStore } from '@/stores/gameStore';
import { dieRollKind } from '@/utils/featureBlocks';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import type { EffectView } from '@/types/effects';
import type { Token } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const socket = { emitEffectEnd: vi.fn(), emitEffectAccept: vi.fn(), emitEffectMark: vi.fn(async () => ({ ok: true, markTargetId: 'captain' })) };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));

// Every sheet lists an Unarmed Strike (deriveAttacks); a stored one keeps these tests to the weapons.
const sheet = { attacks: [{ name: 'Unarmed Strike', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning' }], level: 5, proficiencyBonus: 3, stats: { dexterity: { score: 18 } }, inventory: [{ name: 'Longbow', equipped: true }] } as unknown as FifthEditionCharacterData;
const view = (id: string, name: string, extra: Partial<EffectView['effect']> = {}): EffectView => ({
  id, remainingRounds: 8, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'char-1',
  effect: { ...srdSpellEffect(name)!, ...extra },
});
const mark = view('fx-mark', "Hunter's Mark", { markTargetId: 'fanatic' });
const favor = view('fx-favor', 'Divine Favor');
const token = (id: string, name: string) => ({ id, name, characterId: null }) as unknown as Token;

/** The creature selected on the map. */
const aimAt = (id: string | null) => act(() => useGameStore.setState({ selectedTokenId: id }));
const damage = (expression: string) => screen.getByRole('button', { name: `Roll Longbow: damage ${expression}` });
const markSwitch = (name = "Hunter's Mark") => screen.getByRole('switch', { name: `${name} on Longbow` });
const markButton = () => row().queryByRole('button', { name: "Mark Bandit Captain with Hunter's Mark" });
const row = () => within(document.querySelector('[data-attack-entry="Longbow"]') as HTMLElement);

const initial = useGameStore.getState();
beforeEach(() => {
  cleanup();
  socket.emitEffectEnd.mockClear();
  socket.emitEffectMark.mockClear();
  useGameStore.setState({ tokens: {
    fanatic: token('fanatic', 'Cult Fanatic'), captain: token('captain', 'Bandit Captain'), other: token('other', 'Bandit Captain'),
    shape: { ...token('shape', ''), obscured: true },
  } });
});
afterEach(() => act(() => useGameStore.setState(initial, true)));

describe('riders on an attack', () => {
  it('adds the riders that are on to the damage, named with their types for the log, and drops one switched off', async () => {
    const onRoll = vi.fn();
    aimAt('fanatic');
    drawAttacks({ sheet, applied: [mark, favor], onRoll });
    expect(row().getByText('Cult Fanatic')).toBeTruthy();
    await userEvent.click(damage('1d8+4+1d6+1d4'));
    expect(onRoll).toHaveBeenLastCalledWith('1d8+4+1d6+1d4', "Longbow Damage (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)",
      [{ expression: '1d8+4', type: 'piercing' }, { expression: '1d6', type: 'piercing' }, { expression: '1d4', type: 'radiant' }]);

    await userEvent.click(markSwitch());
    await userEvent.click(damage('1d8+4+1d4'));
    expect(onRoll).toHaveBeenLastCalledWith('1d8+4+1d4', 'Longbow Damage (piercing, radiant, Divine Favor +1d4)',
      [{ expression: '1d8+4', type: 'piercing' }, { expression: '1d4', type: 'radiant' }]);
  });

  it('says in the opened attack where the damage dice come from, only of the riders that are on, and sends the parts bare', async () => {
    const onRoll = vi.fn();
    aimAt('fanatic');
    drawAttacks({ sheet, applied: [mark, favor], onRoll });
    await userEvent.click(screen.getByRole('button', { name: /^Longbow/ }));
    // The opened attack's sum names each rider with its die.
    const sum = () => document.querySelector('[data-attack-entry="Longbow"]')!.textContent;
    expect(sum()).toContain("Hunter's Mark +1d6Divine Favor +1d4");
    await userEvent.click(damage('1d8+4+1d6+1d4'));
    expect(onRoll.mock.lastCall![2]).toStrictEqual([{ expression: '1d8+4', type: 'piercing' }, { expression: '1d6', type: 'piercing' }, { expression: '1d4', type: 'radiant' }]);

    await userEvent.click(markSwitch());
    await userEvent.click(markSwitch('Divine Favor'));
    expect(sum()).not.toMatch(/(Hunter's Mark|Divine Favor) \+1d/);
  });

  it('is off against a creature the mark is not on, and says why', () => {
    aimAt('captain');
    drawAttacks({ sheet, applied: [mark] });
    expect(markSwitch()).not.toBeChecked();
    expect(row().getByText('Off: not the marked target')).toBeTruthy();
    expect(damage('1d8+4')).toBeTruthy();
  });

  it('puts a mark that is on nobody yet on the creature selected, from the row under the weapon', async () => {
    const unmarked = view('fx-mark', "Hunter's Mark");
    // Nobody selected, or a token the player may not name: the switch, off, saying what is missing. By hand it adds the die (a table without tokens), and no mark is sent.
    for (const [selected, reason] of [[null, 'No target selected'], ['shape', 'No mark yet']] as const) {
      aimAt(selected);
      drawAttacks({ sheet, applied: [unmarked] });
      expect(markSwitch()).not.toBeChecked();
      expect(row().getByText(reason)).toBeTruthy();
      expect(damage('1d8+4')).toBeTruthy();
      await userEvent.click(markSwitch());
      expect(damage('1d8+4+1d6')).toBeTruthy();
      expect(row().queryByText(reason)).toBeNull();
      await userEvent.click(markSwitch());
      expect(damage('1d8+4')).toBeTruthy();
      expect(socket.emitEffectMark).not.toHaveBeenCalled();
    }
    aimAt('captain');
    expect(screen.queryByRole('switch', { name: "Hunter's Mark on Longbow" })).toBeNull();
    await userEvent.click(markButton()!);
    expect(socket.emitEffectMark).toHaveBeenCalledWith('fx-mark', { tokenId: 'captain' });
    socket.emitEffectMark.mockResolvedValueOnce({ ok: false, error: 'You cannot move that mark' } as never);
    await userEvent.click(markButton()!);
    expect(row().getByText('You cannot move that mark')).toBeTruthy();
  });

  it('keeps the die switched on by hand when a creature is selected, and leaves it to the mark once there is one', async () => {
    drawAttacks({ sheet, applied: [view('fx-mark', "Hunter's Mark")] });
    await userEvent.click(markSwitch());
    aimAt('captain');
    expect(damage('1d8+4+1d6')).toBeTruthy();
    expect(row().getByText('On, no mark yet')).toBeTruthy();
    expect(markButton()).toBeTruthy();
    redrawAttacks({ applied: [view('fx-mark', "Hunter's Mark", { markTargetId: 'captain' })] });
    expect(markSwitch()).toBeChecked();
    // Another creature than the marked one: the choice made without a mark no longer holds.
    aimAt('other');
    expect(damage('1d8+4')).toBeTruthy();
  });

  it('with the marked one not selected, still switches on by hand', async () => {
    drawAttacks({ sheet, applied: [mark] });
    expect(row().getByText('No target selected')).toBeTruthy();
    await userEvent.click(markSwitch());
    expect(damage('1d8+4+1d6')).toBeTruthy();
  });

  it('says a mark is set where its creature is not one the player is sent, with the switch theirs and no Mark that would move it', async () => {
    aimAt('captain');
    drawAttacks({ sheet, applied: [{ ...view('fx-mark', "Hunter's Mark"), marked: true }] });
    expect(row().getByText('Marked.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Mark / })).toBeNull();
    expect(markSwitch()).not.toBeChecked();
    await userEvent.click(markSwitch());
    expect(damage('1d8+4+1d6')).toBeTruthy();
    expect(row().getByText('Marked.')).toBeTruthy();
  });

  it('rides on a stored attack row too, where the sheet works out no attack of its own', async () => {
    const onRoll = vi.fn();
    const stored = { name: 'Longbow', attackBonus: 7, damageRoll: '1d8+4', damageType: 'piercing', range: 150 };
    drawAttacks({ sheet: { ...sheet, inventory: [], attacks: [...sheet.attacks!, stored] }, applied: [favor], onRoll });
    await userEvent.click(damage('1d8+4+1d4'));
    const purpose = onRoll.mock.calls[0][1] as string;
    expect(purpose).toBe('Longbow Damage (piercing, radiant, Divine Favor +1d4)');
    // The roll menu still reads it as damage, so it offers the feature riders (Divine Smite, Sneak Attack) on it.
    expect(dieRollKind(purpose)).toBe('damage');
  });

  it('ends a one-hit rider\'s effect once its damage is rolled', async () => {
    drawAttacks({ sheet, applied: [view('fx-smite', 'Branding Smite')] });
    await userEvent.click(damage('1d8+4+2d6'));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-smite');
  });
});
