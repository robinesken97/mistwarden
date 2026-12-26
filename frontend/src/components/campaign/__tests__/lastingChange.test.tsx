// Added for Mistwarden on 2026-12-26.
/** The DM's "Lasting change" window and the card after Greater Restoration or Remove Curse (LastingChangeDialog.tsx, LastingOffers.tsx). */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LastingOffer } from '@/types/effects';
import LastingChangeDialog from '../LastingChangeDialog';
import LastingOffers, { type LastingSocket } from '../LastingOffers';
import { TableNoticeHost } from '../DeathSaveTurnNotice';

const io = vi.hoisted(() => ({ emitLastingGive: vi.fn() }));
vi.mock('@/services/socket', () => ({ default: io }));

const close = vi.fn();
const open = () => render(<LastingChangeDialog characterId="c1" name="Ilse" onClose={close} />);
const give = () => screen.getByRole('button', { name: 'Give change' });
const field = (name: string) => screen.queryByLabelText(name);
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const kind = async (word: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: 'What' }));
  await userEvent.click(screen.getByRole('option', { name: word }));
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  io.emitLastingGive.mockResolvedValue({ ok: true });
});

describe('the window', () => {
  it('is off until a number and a source are in, sends once while the answer is out, then closes', async () => {
    let answer: (a: object) => void = () => {};
    io.emitLastingGive.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    open();
    expect(give()).toBeDisabled();
    type('Lower by', '7');
    expect(give()).toBeDisabled();
    type('Source', 'Vampire bite');
    await userEvent.click(give());
    expect(give()).toBeDisabled();
    await userEvent.click(give());
    expect(io.emitLastingGive).toHaveBeenCalledTimes(1);
    expect(io.emitLastingGive).toHaveBeenCalledWith({ characterId: 'c1', change: { kind: 'hpMax', reduceBy: 7 }, source: 'Vampire bite', ends: 'longRest' });
    expect(close).not.toHaveBeenCalled();
    await act(async () => answer({ ok: true }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('has the fields of the chosen kind', async () => {
    open();
    expect([field('Lower by'), field('Ability'), field('Damage type'), field('Condition')].map(Boolean)).toEqual([true, false, false, false]);
    await kind('Ability score set to');
    expect([field('Set to'), field('Ability')].map(Boolean)).toEqual([true, true]);
    await kind('Damage resistance or immunity');
    expect([field('Set to'), field('Damage type')].map(Boolean)).toEqual([false, true]);
    await kind('Condition immunity');
    expect([field('Damage type'), field('Condition')].map(Boolean)).toEqual([false, true]);
    await kind('Curse');
    type('Source', 'Mummy');
    expect(give()).toBeDisabled();
    type('Name of the curse', 'Mummy rot');
    type('Lost each day (optional)', 'lots');
    expect(give()).toBeDisabled();
    type('Lost each day (optional)', '3d6');
    await userEvent.click(give());
    expect(io.emitLastingGive).toHaveBeenCalledWith({ characterId: 'c1', change: { kind: 'curse', name: 'Mummy rot', daily: '3d6' }, source: 'Mummy', ends: 'removeCurse' });
  });

  it('says a death to the DM, and stays open for it', async () => {
    io.emitLastingGive.mockResolvedValue({ ok: true, dies: true });
    open();
    type('Lower by', '999');
    type('Source', 'Wight');
    await userEvent.click(give());
    expect(screen.getByRole('alert')).toHaveTextContent('The hit point maximum of Ilse is 0, so Ilse dies.');
    expect(close).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(close).toHaveBeenCalled();
  });

  it('shows why the server refused', async () => {
    io.emitLastingGive.mockResolvedValue({ ok: false, error: 'Only the DM can give a lasting change' });
    open();
    type('Lower by', '1');
    type('Source', 'x');
    await userEvent.click(give());
    expect(screen.getByRole('alert')).toHaveTextContent('Only the DM');
    expect(close).not.toHaveBeenCalled();
  });
});

describe('the card after the spell', () => {
  let offered: (offer: LastingOffer) => void = () => {};
  const socket = { onLastingOffer: vi.fn((cb: typeof offered) => { offered = cb; }), off: vi.fn(), emitLastingEnd: vi.fn() } satisfies LastingSocket;
  const change = (id: string, name: string) => ({ id, name, source: 'Night hag' });
  const offer = (by: LastingOffer['by'], ...changes: LastingOffer['changes']): LastingOffer => ({ characterId: 'c1', name: 'Ilse', by, changes });
  const show = async (o: LastingOffer) => {
    render(<><TableNoticeHost /><LastingOffers socket={socket} /></>);
    await act(async () => offered(o));
  };
  beforeEach(() => { socket.emitLastingEnd.mockReset().mockResolvedValue({ ok: true }); });

  it('Greater Restoration ends the one chosen, and the card goes', async () => {
    await show(offer('greaterRestoration', change('a', 'Strength lower'), change('b', 'Curse of rot')));
    await userEvent.click(screen.getByRole('combobox', { name: 'Which change ends' }));
    await userEvent.click(screen.getByRole('option', { name: /Curse of rot/ }));
    await userEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(socket.emitLastingEnd).toHaveBeenCalledWith({ characterId: 'c1', id: 'b', by: 'greaterRestoration' });
    expect(screen.queryByText('Ilse')).not.toBeInTheDocument();
  });

  it('Remove Curse ends all it ends; a refusal keeps the card', async () => {
    socket.emitLastingEnd.mockResolvedValue({ ok: false, error: 'No answer from the server.' });
    await show(offer('removeCurse', change('a', 'Mummy rot'), change('b', 'Lycanthropy')));
    await userEvent.click(screen.getByRole('button', { name: 'End all' }));
    expect(socket.emitLastingEnd).toHaveBeenCalledWith({ characterId: 'c1', by: 'removeCurse' });
    expect(screen.getByRole('alert')).toHaveTextContent('No answer');
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByText('Ilse')).not.toBeInTheDocument();
  });
});
