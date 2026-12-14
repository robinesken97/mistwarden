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
  toggleItemStatus: vi.fn(), followSheet: vi.fn(), setPrepared: vi.fn(), drinkItem: vi.fn(), changeCoins: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn(), ...over,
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
const openCast = async () => {
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Cast Detect Magic' }));
  return screen.getByText('Cast at').closest('[data-cast-picker]') as HTMLElement;
};

beforeEach(() => {
  cleanup();
  connected = false;
  socket.emitEffectDispel.mockReset();
  useGameStore.getState().clearGameState();
});

describe('ritual casting (SRD 5.1: a class feature or a feat gives it, from prepared spells, or a wizard\'s spellbook)', () => {
  it('a wizard may cast an unprepared ritual from the book as a ritual, but not with a slot', async () => {
    render(<FifthEditionCharacterView character={caster('Wizard', false)} live={live()} />);
    const picker = await openCast();
    expect(within(picker).getByRole('radio', { name: 'Ritual' })).toBeEnabled();
    expect(within(picker).getByRole('radio', { name: '1st' })).toBeDisabled();
  });

  it('a cleric casts a ritual only once it is prepared', async () => {
    render(<FifthEditionCharacterView character={caster('Cleric', false)} live={live()} />);
    const picker = await openCast();
    expect(within(picker).queryByRole('radio', { name: 'Ritual' })).toBeNull();
  });

  it('a sorcerer has no ritual casting: a ritual spell is cast with a slot only', async () => {
    render(<FifthEditionCharacterView character={caster('Sorcerer', true)} live={live()} />);
    const picker = await openCast();
    expect(within(picker).queryByRole('radio', { name: 'Ritual' })).toBeNull();
    expect(within(picker).getByRole('radio', { name: '1st' })).toBeEnabled();
  });
});

describe('a double click on a button that spends', () => {
  it('Spend one hit die asks once while the first spend is on its way', () => {
    const spend = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ hp: { current: 3, maximum: 12, temporary: 0 } })} live={live()} onRoll={vi.fn()} onSpendHitDie={spend} />);
    const button = screen.getByTitle(/^Spend one hit die/);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(spend).toHaveBeenCalledTimes(1);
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
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} />);
    const button = screen.getByRole('button', { name: 'Dispel Shield of Faith' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(socket.emitEffectDispel).toHaveBeenCalledTimes(1);
  });
});
