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
// AC and HP are the words on the tiles (rules §5); the full names are in the tooltip and the accessible name.
const SHOWN: Record<string, string> = { 'Armor Class': 'AC', 'Hit Points': 'HP' };
const tile = (label: string) => screen.getByText(SHOWN[label] ?? label, { selector: '[data-tile-label] span' }).closest('[data-tile-label]')!.parentElement as HTMLElement;
const character = () => fifthEditionCharacter({ armorClass: 10, acMode: 'computed', speedMode: 'computed', baseSpeed: 30 });
const list = () => screen.getByText('Active effects').closest('section')!;
// Dispel Magic prepared, two 3rd-level slots left: this character can cast it.
const DISPEL = { level: 3, name: 'Dispel Magic', prepared: true };
const slots3 = (expended: number) => ({ '3': { total: 2, expended } });
const dispeller = (spellcasting: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  fifthEditionCharacter({ spellcasting: { ability: 'intelligence', spellSaveDC: 15, spellAttackBonus: 7, slots: slots3(0), spells: [DISPEL], ...spellcasting }, ...over });
const dispelOn = (name: string) => within(within(list()).getByText(name).closest('li')!).queryByRole('button', { name: `Dispel ${name}` });
/** Dispel on Shield of Faith is active. */
const active = () => {
  const button = dispelOn('Shield of Faith');
  expect(button).not.toBeNull();
  expect(button!.getAttribute('aria-disabled')).toBeNull();
};
/** Dispel on Shield of Faith is greyed out, still focusable, and a tap shows `reason` in the styled tooltip; it casts nothing. */
const greyedOut = async (reason: string) => {
  const button = dispelOn('Shield of Faith')!;
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect((button as HTMLButtonElement).disabled).toBe(false);
  await userEvent.click(button);
  expect(screen.getByRole('tooltip').textContent).toBe(reason);
  expect(socket.emitEffectDispel).not.toHaveBeenCalled();
};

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
    render(<FifthEditionCharacterView character={dispeller()} />);
    // A feature's effect is no spell: no Dispel on its row.
    expect(within(within(list()).getByText('Rage').closest('li')!).queryByRole('button', { name: /Dispel/ })).toBeNull();
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
    expect((await screen.findByRole('alert')).textContent).toBe('Shield of Faith holds: 9 against DC 14');
  });

  it('says a failed check without its DC where the server answers none', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: false, check: { total: 9, bonus: 3 } });
    render(<FifthEditionCharacterView character={dispeller()} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Shield of Faith holds: 9');
  });

  it('says why Dispel Magic was refused', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: false, error: 'Name the level the spell was cast at' });
    render(<FifthEditionCharacterView character={dispeller()} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Shield of Faith was not dispelled: Name the level the spell was cast at');
  });

  it('casts Dispel Magic as this sheet\'s character, never a creature selected on the map (logic audit 2026-12-14)', async () => {
    useGameStore.setState({ effects: [shield], tokens: { pc: { id: 'pc', characterId: 'pc-2', name: 'Brann' } as unknown as Token }, selectedTokenId: 'pc' });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    render(<FifthEditionCharacterView character={dispeller()} />);
    await userEvent.click(within(list()).getByRole('button', { name: 'Dispel Shield of Faith' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
  });

  it('asks the slot level where more than one is left, and casts at the one picked', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    const caster = fifthEditionCharacter({ spellcasting: { ability: 'intelligence', spellSaveDC: 15, spellAttackBonus: 7, slots: { '3': { total: 3, expended: 0 }, '4': { total: 1, expended: 1 }, '5': { total: 1, expended: 0 } }, spells: [DISPEL] } });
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
    render(<FifthEditionCharacterView character={dispeller()} />);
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

describe('who gets Dispel (Robin 14.12.)', () => {
  // From another character: Dispel Magic may end it.
  const theirs: EffectView = { ...shield, sourceCharacterId: 'char-2' };

  it('shows Dispel active where the character can cast Dispel Magic and the effect is someone else\'s', () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller()} />);
    active();
  });

  it('greys Dispel out where Dispel Magic is on the list but not prepared: "Not prepared"', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ spells: [{ ...DISPEL, prepared: false }] })} />);
    await greyedOut('Not prepared.');
  });

  it('says "Not prepared" where no slot is left either', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ slots: slots3(2), spells: [{ ...DISPEL, prepared: false }] })} />);
    await greyedOut('Not prepared.');
  });

  it('hides Dispel where Dispel Magic is not on the list at all', () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ spells: [] })} />);
    expect(dispelOn('Shield of Faith')).toBeNull();
  });

  it('shows Dispel for an always-prepared Dispel Magic (a domain or oath spell)', () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ spells: [{ ...DISPEL, prepared: false, alwaysPrepared: true }] })} />);
    active();
  });

  it('shows Dispel for a caster who knows its spells, with nothing to prepare', () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ spells: [{ ...DISPEL, prepared: false }] }, { class: 'Sorcerer' })} />);
    active();
  });

  it('greys Dispel out where no slot of 3rd level or higher and no pact slot is left: "No 3rd-level slot left"', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ slots: { '1': { total: 4, expended: 0 }, '2': { total: 3, expended: 0 }, ...slots3(2) } })} />);
    await greyedOut('No 3rd-level slot left.');
  });

  it('shows Dispel where only a pact slot of 3rd level is left', () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ slots: {}, pactSlots: { level: 3, total: 2, expended: 1 }, spells: [{ ...DISPEL, prepared: false }] }, { class: 'Warlock' })} />);
    active();
  });

  it('greys Dispel out where the pact slots are below 3rd level', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<FifthEditionCharacterView character={dispeller({ slots: {}, pactSlots: { level: 2, total: 2, expended: 0 }, spells: [{ ...DISPEL, prepared: false }] }, { class: 'Warlock' })} />);
    await greyedOut('No 3rd-level slot left.');
  });

  it('still shows Dispel right after Dispel Magic was cast from the list with the last slot', () => {
    useGameStore.setState({ effects: [theirs] });
    noteDispelCast('char-1', 3);
    render(<FifthEditionCharacterView character={dispeller({ slots: slots3(2) })} />);
    active();
  });

  it('hides Dispel on an effect the character cast itself, and keeps its End', () => {
    useGameStore.setState({ effects: [{ ...shield, sourceCharacterId: 'char-1' }] });
    render(<FifthEditionCharacterView character={dispeller()} />);
    expect(dispelOn('Shield of Faith')).toBeNull();
    expect(within(list()).getByRole('button', { name: 'End Shield of Faith' })).toBeTruthy();
    // No row shows Dispel: no empty Dispel column either (End's 64 alone).
    expect((list().querySelector('li')!.firstElementChild as HTMLElement).style.getPropertyValue('--slots')).toBe('4rem');
  });
});

describe('the numbers', () => {
  it('counts an effect in force in the Armor Class and the speed, named after its source', async () => {
    useGameStore.setState({ effects: [shield, { ...proposal, id: 'fx-haste', pending: false }] });
    render(<FifthEditionCharacterView character={character()} />);
    expect(within(tile('Armor Class')).getByText('14')).toBeTruthy();
    expect(within(tile('Speed')).getByText('60')).toBeTruthy();
    await userEvent.click(tile('Armor Class'));
    expect(screen.getByRole('group', { name: 'How Armor Class is worked out' }).textContent).toContain('Shield of Faith +2');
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
