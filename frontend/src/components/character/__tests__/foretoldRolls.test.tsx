/** Foretold rolls through useSheetActions: a long rest refills them, a re-roll and a hand entry store them, a value is used once, and the table is told. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions, type SheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

const score = { score: 10, modifier: 0 };
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Liora', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 },
  featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 2 } }],
  foretoldRolls: [3, 17],
  ...over,
});
const character = (data: FifthEditionCharacterData) => ({ id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data }) as unknown as Character;

/** The server: stores what it is sent, answers 409 when the version it is sent is not the stored one. */
function server(initial: FifthEditionCharacterData) {
  let stored = character(initial);
  let version = 1;
  mocks.getCharacter.mockImplementation(async () => ({ character: { ...stored, updatedAt: `v${version}` } }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData; updatedAt: string }) => {
    if (body.updatedAt !== `v${version}`) throw Object.assign(new Error('stale'), { response: { status: 409 } });
    version += 1;
    stored = { ...stored, data: body.data };
    return { character: { ...stored, updatedAt: `v${version}` } };
  });
  return {
    data: () => stored.data as FifthEditionCharacterData,
    bump: (data: FifthEditionCharacterData) => { stored = { ...stored, data }; version += 1; },
  };
}

let actions: SheetActions;
let shown: () => FifthEditionCharacterData;

function Harness(props: { srv: ReturnType<typeof server>; canEdit?: boolean; logLine: () => Promise<boolean>; rollForetold?: never } & Record<string, unknown>) {
  const { srv, canEdit = true, logLine, ...rest } = props;
  const [held, setCharacter] = useState(() => character(srv.data()));
  shown = () => held.data as FifthEditionCharacterData;
  actions = useSheetActions({ character: held, setCharacter, canEdit, isGm: false, logLine, ownsCharacter: true, campaign: { id: 'camp' } as never, ...rest });
  return <>{actions.dialogs}</>;
}

function setup(opts: { data?: FifthEditionCharacterData; canEdit?: boolean; dice?: number[] | null; where?: 'table' | 'here' | null } = {}) {
  const srv = server(opts.data ?? sheet());
  const logLine = vi.fn().mockResolvedValue(true);
  const rollForetoldDice = vi.fn().mockResolvedValue(opts.dice === undefined ? [14, 6] : opts.dice);
  const rollForetold = vi.fn().mockResolvedValue(opts.where === undefined ? 'here' : opts.where);
  render(<Harness srv={srv} canEdit={opts.canEdit} logLine={logLine} rollForetold={rollForetold} rollForetoldDice={rollForetoldDice} />);
  return { srv, logLine, rollForetoldDice, rollForetold };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });

describe('a long rest', () => {
  it('rolls the new d20s, stores them in place of the old ones and tells the table how many, not which', async () => {
    const { srv, logLine, rollForetoldDice } = setup();
    act(() => actions.sheetProps.onRest!('long'));
    const dialog = screen.getByRole('dialog', { name: 'Take a long rest?' });
    expect(within(dialog).getByText('Foretold rolls: 2 new d20s')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Long rest' }));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([14, 6]));
    expect(rollForetoldDice).toHaveBeenCalledWith(2);
    expect(rollForetoldDice).toHaveBeenCalledTimes(1);
    expect(logLine.mock.calls).toEqual([['rolls 2 foretold d20']]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Take a long rest?' })).toBeNull());
  });

  it('rolls once even when the save is tried again after a 409', async () => {
    const { srv, rollForetoldDice } = setup();
    mocks.updateCharacter.mockImplementationOnce(async () => { srv.bump({ ...srv.data(), hp: { maximum: 20, current: 9, temporary: 0 } }); throw Object.assign(new Error('stale'), { response: { status: 409 } }); });
    act(() => actions.sheetProps.onRest!('long'));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Long rest' }));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([14, 6]));
    expect(rollForetoldDice).toHaveBeenCalledTimes(1);
  });

  it('keeps the old d20s and says so when nothing could be rolled', async () => {
    const { srv, logLine } = setup({ dice: null });
    act(() => actions.sheetProps.onRest!('long'));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Long rest' }));
    await waitFor(() => expect(actions.sheetProblem).toMatch(/not rolled/));
    expect(srv.data().foretoldRolls).toEqual([3, 17]);
    expect(logLine).not.toHaveBeenCalled();
  });

  it('is no business of a short rest', async () => {
    const { rollForetoldDice } = setup();
    act(() => actions.sheetProps.onRest!('short'));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Short rest' }));
    await flush();
    expect(rollForetoldDice).not.toHaveBeenCalled();
  });
});

describe('re-rolling and typing in', () => {
  it('rolls the count again, stores it and says so', async () => {
    const { srv, logLine } = setup();
    act(() => actions.sheetProps.foretold!.reroll!());
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([14, 6]));
    expect(logLine.mock.calls).toEqual([['rolls 2 foretold d20']]);
  });

  it('stores what was rolled by hand, with no line in the log', async () => {
    const { srv, logLine } = setup();
    act(() => actions.sheetProps.foretold!.set([14, 3]));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([14, 3]));
    expect(logLine).not.toHaveBeenCalled();
  });
});

describe('using a value', () => {
  it('on a roll made here takes it out of the sheet, once of two equal ones', async () => {
    const { srv, rollForetold } = setup({ data: sheet({ foretoldRolls: [17, 17, 4] }) });
    act(() => actions.sheetProps.foretold!.use!(17, '1d20+5', 'Longsword Attack'));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([17, 4]));
    expect(rollForetold).toHaveBeenCalledWith(17, '1d20+5', 'Longsword Attack');
  });

  it('on a roll at the table leaves it to the server and shows it gone at once', async () => {
    const { srv } = setup({ where: 'table' });
    act(() => actions.sheetProps.foretold!.use!(17, '1d20+5', 'Longsword Attack'));
    await waitFor(() => expect(shown().foretoldRolls).toEqual([3]));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(srv.data().foretoldRolls).toEqual([3, 17]);
  });

  it('keeps it when the roll was not made', async () => {
    const { srv } = setup({ where: null });
    act(() => actions.sheetProps.foretold!.use!(17, '1d20+5', 'Longsword Attack'));
    await flush();
    expect(shown().foretoldRolls).toEqual([3, 17]);
    expect(srv.data().foretoldRolls).toEqual([3, 17]);
  });

  it('on someone else\'s roll takes it out and says which d20 it replaces', async () => {
    const { srv, logLine } = setup();
    act(() => actions.sheetProps.foretold!.spend(17));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([3]));
    expect(logLine.mock.calls).toEqual([['replaces the d20 with 17']]);
  });

  it('is used once when two taps land together: the second finds it gone and says nothing', async () => {
    const { srv, logLine } = setup({ data: sheet({ foretoldRolls: [17] }) });
    act(() => { actions.sheetProps.foretold!.spend(17); actions.sheetProps.foretold!.spend(17); });
    await flush();
    expect(srv.data().foretoldRolls).toBeUndefined();
    expect(logLine.mock.calls).toEqual([['replaces the d20 with 17']]);
    expect(actions.sheetProblem).toMatch(/no foretold 17/);
  });

  it('is applied again to what is stored when another client saved first', async () => {
    const { srv } = setup();
    srv.bump({ ...srv.data(), hp: { maximum: 20, current: 4, temporary: 0 } });
    act(() => actions.sheetProps.foretold!.spend(3));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([17]));
    expect(srv.data().hp?.current).toBe(4);
  });
});

describe('who is offered it', () => {
  it('is nobody who may not edit the sheet, and no sheet whose feature foretells none', () => {
    setup({ canEdit: false });
    expect(actions.sheetProps.foretold).toBeUndefined();
    setup({ data: sheet({ featuresAndTraits: [{ name: 'Darkvision', description: '' }] }) });
    expect(actions.sheetProps.foretold).toBeUndefined();
  });
});
