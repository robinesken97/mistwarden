// Added for Mistwarden on 2026-12-14.
/**
 * A running spell's riders on the sheet's attacks (ride mock, cards 1 to 5): on against the marked creature, off with
 * the reason against another, the switch the player's; the damage roll carries the riders' dice, its purpose the types
 * and riders for the log; a one-hit rider ends its effect on the hit; Move puts a mark on the creature selected on the map.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttacksList } from '../components/AttacksList';
import { ActiveEffects } from '../components/ActiveEffects';
import { useGameStore } from '@/stores/gameStore';
import { sheetDerivedAttacks, sheetRiders } from '@/utils/sheetAttacks';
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

beforeEach(() => {
  cleanup();
  socket.emitEffectEnd.mockClear();
  socket.emitEffectMark.mockClear();
  useGameStore.getState().clearGameState();
  useGameStore.setState({ tokens: { fanatic: token('fanatic', 'Cult Fanatic'), captain: token('captain', 'Bandit Captain') } });
});

describe('riders on an attack', () => {
  it('adds the riders that are on to the damage, named with their types for the log, and drops one switched off', async () => {
    const applied = [mark, favor];
    const onRollDamage = vi.fn();
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied, target: { tokenId: 'fanatic' } })} applied={applied} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    const riders = screen.getByRole('list', { name: 'Can be added on Longbow' });
    expect(within(riders).getByText('Cult Fanatic')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d8+4+1d6+1d4' }));
    expect(onRollDamage).toHaveBeenLastCalledWith('1d8+4+1d6+1d4', "Longbow Damage (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)",
      [{ expression: '1d8+4', type: 'piercing' }, { expression: '1d6', type: 'piercing' }, { expression: '1d4', type: 'radiant' }]);

    await userEvent.click(within(riders).getByRole('switch', { name: "Hunter's Mark on Longbow" }));
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d8+4+1d4' }));
    expect(onRollDamage).toHaveBeenLastCalledWith('1d8+4+1d4', 'Longbow Damage (piercing, radiant, Divine Favor +1d4)',
      [{ expression: '1d8+4', type: 'piercing' }, { expression: '1d4', type: 'radiant' }]);
  });

  it('says under each group of the damage where its dice come from, only where there are two or more, and sends the parts bare', async () => {
    const applied = [mark, favor];
    const onRollDamage = vi.fn();
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied, target: { tokenId: 'fanatic' } })} applied={applied} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    const riders = screen.getByRole('list', { name: 'Can be added on Longbow' });
    // The term of Longbow's damage: the first that has dice.
    const term = () => [...document.querySelectorAll('[data-dice-term]')].find((e) => e.textContent!.includes('d8'))!.textContent;
    expect(term()).toBe("1d8 + 4Longbow+1d6Hunter's Mark+1d4Divine Favor");
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d8+4+1d6+1d4' }));
    expect(onRollDamage.mock.lastCall![2]).toStrictEqual([{ expression: '1d8+4', type: 'piercing' }, { expression: '1d6', type: 'piercing' }, { expression: '1d4', type: 'radiant' }]);

    await userEvent.click(within(riders).getByRole('switch', { name: "Hunter's Mark on Longbow" }));
    await userEvent.click(within(riders).getByRole('switch', { name: 'Divine Favor on Longbow' }));
    expect(term()).toBe('1d8 + 4');
  });

  it('is off against a creature the mark is not on, and says why', () => {
    const applied = [mark];
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied, target: { tokenId: 'captain' } })} applied={applied} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />);
    expect(screen.getByRole('switch', { name: "Hunter's Mark on Longbow" })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Off: not the marked target')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Damage 1d8+4' })).toBeTruthy();
  });

  it('puts a mark that is on nobody yet on the creature selected, from the row under the weapon', async () => {
    const unmarked = view('fx-mark', "Hunter's Mark");
    const draw = (target?: { tokenId: string; characterId: string | null; name: string; masked?: boolean }) => render(<AttacksList attacks={[]} applied={[unmarked]} onRollAttack={vi.fn()} onRollDamage={vi.fn()}
      derived={sheetDerivedAttacks(sheet, [], { applied: [unmarked], target })} turn={{ data: sheet, characterId: 'char-1', target }} />);
    // Nobody selected, or a token the player may not name: the switch, off, saying what is missing. By hand it adds the die (a table without tokens), and no mark is sent.
    for (const [target, reason] of [[undefined, 'No target selected'], [{ tokenId: 'shape', characterId: null, name: 'Token', masked: true }, 'No mark yet']] as const) {
      const { unmount } = draw(target);
      const toggle = screen.getByRole('switch', { name: "Hunter's Mark on Longbow" });
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByText(reason)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Damage 1d8+4' })).toBeTruthy();
      await userEvent.click(toggle);
      expect(screen.getByRole('button', { name: 'Damage 1d8+4+1d6' })).toBeTruthy();
      expect(screen.queryByText(reason)).toBeNull();
      await userEvent.click(toggle);
      expect(screen.getByRole('button', { name: 'Damage 1d8+4' })).toBeTruthy();
      expect(socket.emitEffectMark).not.toHaveBeenCalled();
      unmount();
    }
    draw({ tokenId: 'captain', characterId: null, name: 'Bandit Captain' });
    expect(screen.queryByRole('switch', { name: "Hunter's Mark on Longbow" })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: "Mark Bandit Captain with Hunter's Mark" }));
    expect(socket.emitEffectMark).toHaveBeenCalledWith('fx-mark', { tokenId: 'captain' });
    socket.emitEffectMark.mockResolvedValueOnce({ ok: false, error: 'You cannot move that mark' } as never);
    await userEvent.click(screen.getByRole('button', { name: "Mark Bandit Captain with Hunter's Mark" }));
    expect(screen.getByText('You cannot move that mark')).toBeTruthy();
  });

  it('keeps the die switched on by hand when a creature is selected, and leaves it to the mark once there is one', async () => {
    const list = (markTargetId?: string, tokenId?: string) => {
      const running = view('fx-mark', "Hunter's Mark", { markTargetId });
      const target = tokenId ? { tokenId, characterId: null, name: 'Bandit Captain' } : undefined;
      return <AttacksList attacks={[]} applied={[running]} derived={sheetDerivedAttacks(sheet, [], { applied: [running], target })} turn={{ data: sheet, characterId: 'char-1', target }} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />;
    };
    const { rerender } = render(list());
    await userEvent.click(screen.getByRole('switch', { name: "Hunter's Mark on Longbow" }));
    rerender(list(undefined, 'captain'));
    expect(screen.getByRole('button', { name: 'Damage 1d8+4+1d6' })).toBeTruthy();
    expect(screen.getByText('On, no mark yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: "Mark Bandit Captain with Hunter's Mark" })).toBeTruthy();
    rerender(list('captain', 'captain'));
    expect(screen.getByRole('switch', { name: "Hunter's Mark on Longbow" })).toHaveAttribute('aria-checked', 'true');
    // Another creature than the marked one: the choice made without a mark no longer holds.
    rerender(list('captain', 'other'));
    expect(screen.getByRole('button', { name: 'Damage 1d8+4' })).toBeTruthy();
  });

  it('with the marked one not selected, still switches on by hand', async () => {
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied: [mark] })} applied={[mark]} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />);
    expect(screen.getByText('No target selected')).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: "Hunter's Mark on Longbow" }));
    expect(screen.getByRole('button', { name: 'Damage 1d8+4+1d6' })).toBeTruthy();
  });

  it('says a mark is set where its creature is not one the player is sent, with the switch theirs and no Mark that would move it', async () => {
    const hidden = { ...view('fx-mark', "Hunter's Mark"), marked: true as const };
    const target = { tokenId: 'captain', characterId: null, name: 'Bandit Captain' };
    render(<AttacksList attacks={[]} applied={[hidden]} onRollAttack={vi.fn()} onRollDamage={vi.fn()}
      derived={sheetDerivedAttacks(sheet, [], { applied: [hidden], target })} turn={{ data: sheet, characterId: 'char-1', target }} />);
    expect(screen.getByText('Marked.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Mark / })).toBeNull();
    const toggle = screen.getByRole('switch', { name: "Hunter's Mark on Longbow" });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Damage 1d8+4+1d6' })).toBeTruthy();
    expect(screen.getByText('Marked.')).toBeTruthy();
  });

  it('rides on a stored attack row too, where the sheet works out no attack of its own', async () => {
    const onRollDamage = vi.fn();
    const stored = { name: 'Longbow', attackBonus: 7, damageRoll: '1d8+4', damageType: 'piercing', range: 150 };
    const riders = sheetRiders({ ...sheet, inventory: [] }, { applied: [favor] });
    render(<AttacksList attacks={[stored]} riders={riders} applied={[favor]} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d8+4+1d4' }));
    const purpose = onRollDamage.mock.calls[0][1] as string;
    expect(purpose).toBe('Longbow Damage (piercing, radiant, Divine Favor +1d4)');
    // The roll menu still reads it as damage, so it offers the feature riders (Divine Smite, Sneak Attack) on it.
    expect(dieRollKind(purpose)).toBe('damage');
  });

  it('ends a one-hit rider\'s effect once its damage is rolled', async () => {
    const smite = view('fx-smite', 'Branding Smite');
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied: [smite] })} applied={[smite]} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Damage 1d8+4+2d6' }));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-smite');
  });
});

describe('Move on a mark', () => {
  it('puts the mark on the creature selected on the map, and waits for one', async () => {
    const { unmount } = render(<ActiveEffects effects={[]} applied={[mark, favor]} characterId="char-1" />);
    expect(screen.getByRole('button', { name: "Move Hunter's Mark: select the new target on the map" })).toBeDisabled();
    // Divine Favor marks nothing: its Move slot stays empty, its End in the same column.
    expect(screen.queryByRole('button', { name: /Move Divine Favor/ })).toBeNull();
    unmount();

    useGameStore.setState({ selectedTokenId: 'captain', selectedTokenIds: ['captain'] });
    render(<ActiveEffects effects={[]} applied={[mark, favor]} characterId="char-1" />);
    await userEvent.click(screen.getByRole('button', { name: "Move Hunter's Mark to Bandit Captain" }));
    expect(socket.emitEffectMark).toHaveBeenCalledWith('fx-mark', { tokenId: 'captain' });
  });
});
