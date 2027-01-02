// Added for Mistwarden on 2026-12-12.
/**
 * The table's effects on the sheet (the Effects tab and the head): who gets
 * Dispel Magic on an effect, what it casts, and which effects count in the
 * head's numbers. The rows themselves are tabEffects.test's.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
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
const character = () => fifthEditionCharacter({ armorClass: 10, acMode: 'computed', speedMode: 'computed', baseSpeed: 30 });
// Dispel Magic prepared, two 3rd-level slots left: this character can cast it.
const DISPEL = { level: 3, name: 'Dispel Magic', prepared: true };
const slots3 = (expended: number) => ({ '3': { total: 2, expended } });
const dispeller = (spellcasting: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  fifthEditionCharacter({ spellcasting: { ability: 'intelligence', spellSaveDC: 15, spellAttackBonus: 7, slots: slots3(0), spells: [DISPEL], ...spellcasting }, ...over });
const title = (name: string) => screen.getByText(name, { selector: '[data-row-item] *' });
const row = (name: string) => title(name).closest('[data-row-item]') as HTMLElement;
const open = (name: string) => userEvent.click(title(name));
const dispelOn = (name: string) => within(row(name)).queryByRole('button', { name: `Dispel Magic: ${name}` }) as HTMLButtonElement | null;
const dispel = async () => { await open('Shield of Faith'); await userEvent.click(dispelOn('Shield of Faith')!); };
/** Dispel on Shield of Faith is active. */
const active = async () => {
  await open('Shield of Faith');
  expect(dispelOn('Shield of Faith')?.disabled).toBe(false);
};
/** Dispel on Shield of Faith is greyed out and its row says `reason`. */
const greyedOut = async (reason: string) => {
  await open('Shield of Faith');
  expect(dispelOn('Shield of Faith')!.disabled).toBe(true);
  expect(row('Shield of Faith').textContent).toContain(reason);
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

describe('a state that names a creature', () => {
  it('may be moved only where the server says it names none', async () => {
    const oath: EffectView = { ...shield, id: 'fx-oath', effect: { name: 'Test Oath', source: { kind: 'feature', name: 'Test Oath' }, modifiers: [], inState: { key: 'test-oath', foe: true } } };
    // No name is sent for a creature that is merely out of sight either.
    useGameStore.setState({ effects: [{ ...oath, marked: true }, { ...oath, id: 'fx-free', markFree: true, effect: { ...oath.effect, name: 'Test Vow', source: { kind: 'feature', name: 'Test Vow' } } }] });
    render(<WideSheet character={character()} />);
    await open('Test Oath');
    expect(screen.queryByRole('button', { name: /^Move Test Oath/ })).toBeNull();
    await open('Test Vow');
    expect(screen.getByRole('button', { name: /^Move Test Vow/ })).toBeInTheDocument();
  });
});

describe('Dispel from the sheet', () => {
  it('is not offered on a feature\'s effect, and a failed check is said without its DC where the server answers none', async () => {
    useGameStore.setState({ effects: [shield, { ...shield, id: 'fx-rage', effect: { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [] } }] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: false, check: { total: 9, bonus: 3 } });
    render(<WideSheet character={dispeller()} />);
    await open('Rage');
    expect(within(row('Rage')).queryByRole('button', { name: /Dispel/ })).toBeNull();
    await dispel();
    expect(await within(row('Shield of Faith')).findByRole('status')).toHaveTextContent('Shield of Faith holds: 9');
    expect(row('Shield of Faith').textContent).not.toContain('DC');
  });

  it('casts Dispel Magic as this sheet\'s character, never a creature selected on the map (logic audit 2026-12-14)', async () => {
    useGameStore.setState({ effects: [shield], tokens: { pc: { id: 'pc', characterId: 'pc-2', name: 'Brann' } as unknown as Token }, selectedTokenId: 'pc' });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    render(<WideSheet character={dispeller()} />);
    await dispel();
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
  });

  it('spends the cast from the spell list once: the next Dispel is a cast of its own', async () => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue({ ok: true, ended: true });
    noteDispelCast('char-1', 4);
    render(<WideSheet character={dispeller()} />);
    await dispel();
    expect(socket.emitEffectDispel).toHaveBeenLastCalledWith({ id: 'fx-shield', slotLevel: 4, casterCharacterId: 'char-1', slotSpent: true });
    await userEvent.click(dispelOn('Shield of Faith')!);
    expect(socket.emitEffectDispel).toHaveBeenLastCalledWith({ id: 'fx-shield', slotLevel: 3, casterCharacterId: 'char-1' });
  });
});

describe('who gets Dispel (Robin 14.12.)', () => {
  // From another character: Dispel Magic may end it.
  const theirs: EffectView = { ...shield, sourceCharacterId: 'char-2' };

  it('shows Dispel active where the character can cast Dispel Magic and the effect is someone else\'s', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<WideSheet character={dispeller()} />);
    await active();
  });

  it('says "Not prepared" where no slot is left either', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<WideSheet character={dispeller({ slots: slots3(2), spells: [{ ...DISPEL, prepared: false }] })} />);
    await greyedOut('Not prepared.');
  });

  it('shows Dispel for an always-prepared Dispel Magic (a domain or oath spell)', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<WideSheet character={dispeller({ spells: [{ ...DISPEL, prepared: false, alwaysPrepared: true }] })} />);
    await active();
  });

  it('shows Dispel for a caster who knows its spells, with nothing to prepare', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<WideSheet character={dispeller({ spells: [{ ...DISPEL, prepared: false }] }, { class: 'Sorcerer' })} />);
    await active();
  });

  it('shows Dispel where only a pact slot of 3rd level is left', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<WideSheet character={dispeller({ slots: {}, pactSlots: { level: 3, total: 2, expended: 1 }, spells: [{ ...DISPEL, prepared: false }] }, { class: 'Warlock' })} />);
    await active();
  });

  it('greys Dispel out where the pact slots are below 3rd level', async () => {
    useGameStore.setState({ effects: [theirs] });
    render(<WideSheet character={dispeller({ slots: {}, pactSlots: { level: 2, total: 2, expended: 0 }, spells: [{ ...DISPEL, prepared: false }] }, { class: 'Warlock' })} />);
    await greyedOut('No 3rd-level slot left.');
  });

  it('still shows Dispel right after Dispel Magic was cast from the list with the last slot', async () => {
    useGameStore.setState({ effects: [theirs] });
    noteDispelCast('char-1', 3);
    render(<WideSheet character={dispeller({ slots: slots3(2) })} />);
    await active();
  });

  it('hides Dispel on an effect the character cast itself, and keeps its End', async () => {
    useGameStore.setState({ effects: [{ ...shield, sourceCharacterId: 'char-1' }] });
    render(<WideSheet character={dispeller()} />);
    await open('Shield of Faith');
    expect(dispelOn('Shield of Faith')).toBeNull();
    expect(within(row('Shield of Faith')).getByRole('button', { name: 'End Shield of Faith' })).toBeTruthy();
  });
});

/** A head figure: what it is called, then what a screen reader hears it is made of. */
const figure = (word: string) => {
  const fact = document.querySelector(`[data-head-facts] [aria-label^="${word} "]`)!;
  return `${fact.getAttribute('aria-label')} | ${fact.textContent}`;
};

describe('the numbers', () => {
  it('counts an effect in force in the Armor Class and the speed, named after its source', async () => {
    useGameStore.setState({ effects: [shield, { ...proposal, id: 'fx-haste', pending: false }] });
    render(<WideSheet character={character()} />);
    expect(figure('AC')).toContain('AC 14');
    expect(figure('Speed')).toContain('Speed 60');
    expect(figure('AC')).toContain('Shield of Faith +2');
  });

  it('counts a proposal waiting for the DM in nothing', () => {
    useGameStore.setState({ effects: [proposal] });
    render(<WideSheet character={character()} />);
    expect(figure('AC')).toContain('AC 10');
    expect(figure('Speed')).toContain('Speed 30');
  });

  it('leaves out an effect the owner switched off', () => {
    useGameStore.setState({ effects: [{ ...shield, effect: { ...shield.effect, off: true } }] });
    render(<WideSheet character={character()} />);
    expect(figure('AC')).toContain('AC 10');
  });
});

describe('the hit point maximum (Mistwarden, 2026-12-13)', () => {
  const aid: EffectView = {
    id: 'fx-aid', targetCharacterId: 'char-1', remainingRounds: 4800, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }], duration: { rounds: 4800 } },
  };
  const hp = () => screen.getByLabelText(/^Hit points \d/).getAttribute('aria-label');

  it('shows the stored maximum plus Aid while it is in force, and the stored one without it', () => {
    useGameStore.setState({ effects: [aid] });
    const { unmount } = render(<WideSheet character={character()} />);
    expect(hp()).toBe('Hit points 12, of 17');
    unmount();
    useGameStore.setState({ effects: [{ ...aid, pending: true }] });
    render(<WideSheet character={character()} />);
    expect(hp()).toBe('Hit points 12, of 12');
  });
});
