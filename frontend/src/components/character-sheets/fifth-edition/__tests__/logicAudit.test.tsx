// Added for Mistwarden on 2026-12-14.
/**
 * Logic audit of 2026-12-14 on the 5E sheet: a fast double click on a button
 * that spends, and who the cast menu offers a ritual. Each test states what
 * the rules or the app should do; several do not hold yet, and the audit
 * (logic-audit-2026-12-14) names the finding each one belongs to.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';

const socket = { emitEffectEnd: vi.fn(), emitEffectAccept: vi.fn(), emitEffectDispel: vi.fn() };
let connected = false;
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => (connected ? { socket } : undefined) }));

const live = (over: Partial<SheetLive> = {}): SheetLive => ({
  hitPoints: vi.fn(), setMaxHitPoints: vi.fn(), toggleDeathSave: vi.fn(), markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto',
  concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, applyHeal: vi.fn(), dismissHeal: vi.fn(), endConcentration: vi.fn(), concentrationCheck: null, dismissConcentrationCheck: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), addEffect: vi.fn(), endEffect: vi.fn(), recoverSlots: vi.fn(),
  pickEquipment: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(), drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), ...over,
});
const caster = (className: string, prepared: boolean) => fifthEditionCharacter({
  level: 5,
  classes: [{ name: className, level: 5 }],
  spellcasting: {
    ability: className === 'Wizard' ? 'intelligence' : className === 'Cleric' ? 'wisdom' : 'charisma', spellSaveDC: 13, spellAttackBonus: 5,
    slots: { '1': { total: 4, expended: 0 } },
    spells: [{ name: 'Detect Magic', level: 1, prepared, ritual: true, concentration: true }],
  },
});
/**
 * The ways the cast menu lets Detect Magic be cast: the names of its enabled choices ("1st", "Ritual"), none where
 * the Cast button is gone or disabled. Hidden or disabled both count as not offered: how is the mock's to decide.
 */
const offered = async (): Promise<string[]> => {
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  const cast = screen.queryByRole('button', { name: 'Cast Detect Magic' });
  if (!cast || (cast as HTMLButtonElement).disabled) return [];
  await userEvent.click(cast);
  const picker = document.querySelector('[data-cast-picker]') as HTMLElement | null;
  if (!picker) return [];
  return within(picker).queryAllByRole('radio').filter((radio) => !(radio as HTMLButtonElement).disabled && radio.getAttribute('aria-disabled') !== 'true').map((radio) => radio.textContent ?? '');
};

beforeEach(() => {
  cleanup();
  connected = false;
  socket.emitEffectDispel.mockReset();
  useGameStore.getState().clearGameState();
});

describe('ritual casting (SRD 5.1: a class feature or a feat gives it, from prepared spells, or a wizard\'s spellbook)', () => {
  it('a wizard may cast an unprepared ritual from the book as a ritual (holds)', async () => {
    render(<FifthEditionCharacterView character={caster('Wizard', false)} live={live()} />);
    expect(await offered()).toContain('Ritual');
  });

  // Skipped: the ritual and prepared rules change the cast menu, which needs a mock first (audit F5, out of the logic-fixes PR).
  it.skip('an unprepared spell is not cast with a slot (the prepared rule, not the ritual one)', async () => {
    render(<FifthEditionCharacterView character={caster('Wizard', false)} live={live()} />);
    expect(await offered()).not.toContain('1st');
  });

  // Skipped: the ritual and prepared rules change the cast menu, which needs a mock first (audit F5, out of the logic-fixes PR).
  it.skip('a cleric casts a ritual only once it is prepared', async () => {
    render(<FifthEditionCharacterView character={caster('Cleric', false)} live={live()} />);
    expect(await offered()).not.toContain('Ritual');
  });

  // Skipped: the ritual and prepared rules change the cast menu, which needs a mock first (audit F5, out of the logic-fixes PR).
  it.skip('a sorcerer has no ritual casting: a ritual spell is cast with a slot only', async () => {
    render(<FifthEditionCharacterView character={caster('Sorcerer', true)} live={live()} />);
    expect(await offered()).toEqual(['1st']);
  });

  it('manual enforces nothing: every way stays open, even unprepared and without ritual casting (holds; a fix must keep it)', async () => {
    render(<FifthEditionCharacterView character={caster('Sorcerer', false)} live={live({ slotsOnCast: 'manual' })} />);
    expect(await offered()).toEqual(['1st', 'Ritual']);
  });
});

describe('a double click on a button that spends', () => {
  it('Spend one hit die asks once while the first spend is on its way', () => {
    const spend = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ hp: { current: 3, maximum: 12, temporary: 0 } })} live={live()} onRoll={vi.fn()} onSpendHitDie={spend} />);
    const button = screen.getByRole('button', { name: /Spend one hit die/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(spend).toHaveBeenCalledTimes(1);
  });

  it('a cantrip\'s Cast casts once while the first cast is on its way', async () => {
    // Never settles within the test: the second click lands while the first cast is saving and logging.
    const cast = vi.fn(() => new Promise(() => undefined));
    const wizard = fifthEditionCharacter({
      level: 5, classes: [{ name: 'Wizard', level: 5 }],
      spellcasting: { ability: 'intelligence', spellSaveDC: 13, spellAttackBonus: 5, slots: {}, spells: [{ name: 'Fire Bolt', level: 0 }] },
    });
    render(<FifthEditionCharacterView character={wizard} live={live({ cast })} />);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    const button = screen.getByRole('button', { name: 'Cast Fire Bolt' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(cast).toHaveBeenCalledTimes(1);
  });

  it('Dispel sends one Dispel Magic while the first is unanswered', () => {
    connected = true;
    // Never answered within the test: the second click lands while the first is in flight.
    socket.emitEffectDispel.mockReturnValue(new Promise(() => undefined));
    const shield: EffectView = {
      id: 'fx-shield', targetCharacterId: 'char-1', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
      effect: { name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 } },
    };
    useGameStore.setState({ effects: [shield] });
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ spellcasting: { ability: 'intelligence', spellSaveDC: 15, spellAttackBonus: 7, slots: { '3': { total: 1, expended: 0 } }, spells: [{ level: 3, name: 'Dispel Magic', prepared: true }] } })} />);
    const button = screen.getByRole('button', { name: 'Dispel Shield of Faith' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(socket.emitEffectDispel).toHaveBeenCalledTimes(1);
  });
});
