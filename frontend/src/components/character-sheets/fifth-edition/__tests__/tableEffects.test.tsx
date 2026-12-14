// Added for Mistwarden on 2026-12-12.
/**
 * The table's effects on the sheet (ActiveEffects, the Armor Class tile): each
 * listed under the hand effects with the rounds it has left and an End, a
 * proposal waiting for the GM said so and counting in no number, Accept in a
 * slot of its own for the GM. Where the sheet is read outside a table there
 * are no buttons.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import type { Token } from '@/types';
import { forgetCasts, noteDispelCast } from '@/utils/spellTurn';

const socket = { emitEffectEnd: vi.fn(), emitEffectAccept: vi.fn(), emitEffectDispel: vi.fn() };
let connected = true;
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => (connected ? { socket } : undefined) }));

const shield: EffectView = {
  id: 'fx-shield', targetCharacterId: 'char-1', remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 } },
};
const proposal: EffectView = {
  id: 'fx-bane', targetCharacterId: 'char-1', remainingRounds: null, pending: true, concentration: false, canEnd: true, canAccept: true,
  effect: { name: 'Haste', source: { kind: 'spell', name: 'Haste' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }, { kind: 'bonus', target: 'speed.walk', amount: 30 }] },
};
const tile = (label: string) => screen.getByText(label, { selector: '[data-tile-label]' }).parentElement as HTMLElement;
const character = () => fifthEditionCharacter({ armorClass: 10, acMode: 'computed', speedMode: 'computed', baseSpeed: 30 });
const list = () => screen.getByText('Active Effects').closest('section')!;

beforeEach(() => {
  cleanup();
  connected = true;
  socket.emitEffectEnd.mockClear();
  socket.emitEffectAccept.mockClear();
  socket.emitEffectDispel.mockReset();
  useGameStore.getState().clearGameState();
  forgetCasts();
});

describe('the list', () => {
  it('shows each table effect with its rounds left, and ends one on its End', async () => {
    useGameStore.setState({ effects: [shield] });
    render(<FifthEditionCharacterView character={character()} />);
    const row = within(list()).getByText('Shield of Faith').closest('li')!;
    expect(row.textContent).toContain('10 rounds');
    await userEvent.click(within(row).getByRole('button', { name: 'End Shield of Faith' }));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-shield');
  });

  it('puts every row\'s End in one column, the hand effects\' too', () => {
    useGameStore.setState({ effects: [shield] });
    const hand = fifthEditionCharacter({ activeEffects: [{ id: 'h1', name: 'Mage Armor', until: 'long' }] });
    render(<FifthEditionCharacterView character={hand} live={{ endEffect: vi.fn(), addEffect: vi.fn() } as never} />);
    const rows = [...list().querySelectorAll('li')];
    expect(rows).toHaveLength(2);
    // Effect rows (ui/EffectRow): one set of slot widths for the whole list.
    expect(new Set(rows.map((li) => (li.firstElementChild as HTMLElement).style.getPropertyValue('--slots'))).size).toBe(1);
  });

  it('says a proposal waits for the DM, lets the DM accept it in a slot of its own, and lists no button where the sheet is read outside a table', async () => {
    useGameStore.setState({ effects: [proposal] });
    const { unmount } = render(<FifthEditionCharacterView character={character()} />);
    const row = within(list()).getByText('Haste').closest('li')!;
    expect(row.textContent).toContain('Waiting for the DM');
    await userEvent.click(within(row).getByRole('button', { name: 'Accept Haste' }));
    expect(socket.emitEffectAccept).toHaveBeenCalledWith('fx-bane');
    await userEvent.click(within(row).getByRole('button', { name: 'Decline Haste' }));
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-bane');
    unmount();

    connected = false;
    render(<FifthEditionCharacterView character={character()} />);
    expect(within(list()).getByText('Haste')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Haste/ })).toBeNull();
  });

  it('shows no End where the viewer may not end it', () => {
    useGameStore.setState({ effects: [{ ...shield, canEnd: false }] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(screen.queryByRole('button', { name: 'End Shield of Faith' })).toBeNull();
  });

  it('casts Dispel Magic on a spell\'s effect from this character, and says a check that failed', async () => {
    useGameStore.setState({ effects: [shield, { ...shield, id: 'fx-rage', effect: { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [] } }] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: false, check: { dc: 14, total: 9, bonus: 3 } });
    render(<FifthEditionCharacterView character={character()} />);
    // A feature's effect is no spell: no Dispel on its row.
    expect(within(within(list()).getByText('Rage').closest('li')!).queryByRole('button', { name: /Dispel/ })).toBeNull();
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
    expect((await screen.findByRole('alert')).textContent).toBe('Shield of Faith holds: 9 against DC 14');
  });

  it('says why Dispel Magic was refused', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: false, error: 'Name the level the spell was cast at' });
    render(<FifthEditionCharacterView character={character()} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Shield of Faith was not dispelled: Name the level the spell was cast at');
  });

  it('casts Dispel Magic as this sheet\'s character, never a creature selected on the map (logic audit 2026-12-14)', async () => {
    useGameStore.setState({ effects: [shield], tokens: { pc: { id: 'pc', characterId: 'pc-2', name: 'Brann' } as unknown as Token }, selectedTokenId: 'pc' });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    render(<FifthEditionCharacterView character={character()} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
  });

  it('asks the slot level where more than one is left, and casts at the one picked', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    const caster = fifthEditionCharacter({ spellcasting: { ability: 'intelligence', spellSaveDC: 15, spellAttackBonus: 7, slots: { '3': { total: 3, expended: 0 }, '4': { total: 1, expended: 1 }, '5': { total: 1, expended: 0 } }, spells: [] } });
    render(<FifthEditionCharacterView character={caster} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).not.toHaveBeenCalled();
    const picker = document.querySelector('[data-dispel-picker]') as HTMLElement;
    // The spent 4th-level slot is not offered: the app spends the slot (auto).
    expect(within(picker).getAllByRole('radio').map((r) => r.textContent)).toEqual(['3rd', '5th']);
    await userEvent.click(within(picker).getByRole('radio', { name: '5th' }));
    await userEvent.click(within(picker).getByRole('button', { name: 'Dispel' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 5, casterCharacterId: 'char-1' });
  });

  it('right after Dispel Magic was cast from the spell list, is that cast: its level, and no second slot', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    noteDispelCast('char-1', 4);
    render(<FifthEditionCharacterView character={character()} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 4, casterCharacterId: 'char-1', slotSpent: true });
    // Used once: the next Dispel is a cast of its own.
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).toHaveBeenLastCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
  });

  it('is not shown for another character\'s effects', () => {
    useGameStore.setState({ effects: [{ ...shield, targetCharacterId: 'someone-else' }] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(screen.queryByText('Shield of Faith')).toBeNull();
  });
});

describe('the numbers', () => {
  it('counts an effect in force in the Armor Class and the speed, named after its source', async () => {
    useGameStore.setState({ effects: [shield, { ...proposal, id: 'fx-haste', pending: false }] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(within(tile('Armor Class')).getByText('14')).toBeTruthy();
    expect(within(tile('Speed')).getByText('60')).toBeTruthy();
    await userEvent.click(tile('Armor Class'));
    expect(screen.getByRole('group', { name: 'How Armor Class is worked out' }).textContent).toContain('Shield of Faith 2');
  });

  it('counts a proposal waiting for the DM in nothing', () => {
    useGameStore.setState({ effects: [proposal] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(within(tile('Armor Class')).getByText('10')).toBeTruthy();
    expect(within(tile('Speed')).getByText('30')).toBeTruthy();
  });

  it('leaves out an effect the owner switched off', () => {
    useGameStore.setState({ effects: [{ ...shield, effect: { ...shield.effect, off: true } }] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(within(tile('Armor Class')).getByText('10')).toBeTruthy();
  });
});

describe('the hit point maximum (Mistwarden, 2026-12-13)', () => {
  const aid: EffectView = {
    id: 'fx-aid', targetCharacterId: 'char-1', remainingRounds: 4800, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }], duration: { rounds: 4800 } },
  };
  const hpTile = () => document.querySelector('[data-hit-points]') as HTMLElement;

  it('shows the stored maximum plus Aid while it is in force, and the stored one without it', () => {
    useGameStore.setState({ effects: [aid] });
    const { unmount } = render(<FifthEditionCharacterView character={character()} />);
    expect(hpTile().textContent).toContain('12 / 17');
    unmount();
    useGameStore.setState({ effects: [{ ...aid, pending: true }] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(hpTile().textContent).toContain('12 / 12');
  });
});
