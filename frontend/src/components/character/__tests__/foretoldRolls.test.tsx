/** Foretold rolls through useSheetActions: a long rest refills them, a re-roll and a hand entry store them, a value is used once, and the table is told. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions, type SheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn(), spendForetold: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter, spendForetold: mocks.spendForetold } }));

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
  // The spend endpoint: takes one occurrence out of the stored list, refuses a value not held (400).
  mocks.spendForetold.mockImplementation(async (_id: string, value: number) => {
    const data = stored.data as FifthEditionCharacterData;
    const held = data.foretoldRolls ?? [];
    const at = held.indexOf(value);
    if (at === -1) throw Object.assign(new Error(`The character holds no foretold ${value}`), { response: { status: 400, data: { message: `The character holds no foretold ${value}` } } });
    const rest = held.filter((_: number, i: number) => i !== at);
    stored = { ...stored, data: { ...data, foretoldRolls: rest.length ? rest : undefined } };
    version += 1;
    return { character: { ...stored, updatedAt: `v${version}` } };
  });
  return {
    data: () => stored.data as FifthEditionCharacterData,
    bump: (data: FifthEditionCharacterData) => { stored = { ...stored, data }; version += 1; },
  };
}

let actions: SheetActions;
let shown: () => FifthEditionCharacterData;

function Harness(props: { srv: ReturnType<typeof server>; canEdit?: boolean; logLine: () => Promise<boolean> } & Record<string, unknown>) {
  const { srv, canEdit = true, logLine, ...rest } = props;
  const [held, setCharacter] = useState(() => character(srv.data()));
  shown = () => held.data as FifthEditionCharacterData;
  actions = useSheetActions({ character: held, setCharacter, canEdit, isGm: false, logLine, ownsCharacter: true, campaign: { id: 'camp' } as never, ...rest });
  return <>{actions.dialogs}</>;
}

function setup(opts: { data?: FifthEditionCharacterData; canEdit?: boolean; dice?: number[] | null; made?: boolean } = {}) {
  const srv = server(opts.data ?? sheet());
  const logLine = vi.fn().mockResolvedValue(true);
  const rollForetoldDice = vi.fn().mockResolvedValue(opts.dice === undefined ? [14, 6] : opts.dice);
  const rollForetold = vi.fn().mockResolvedValue(opts.made === undefined ? true : opts.made);
  render(<Harness srv={srv} canEdit={opts.canEdit} logLine={logLine} rollForetold={rollForetold} rollForetoldDice={rollForetoldDice} />);
  return { srv, logLine, rollForetoldDice, rollForetold };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); mocks.spendForetold.mockReset(); });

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
    await waitFor(() => expect(logLine.mock.calls).toEqual([['rolls 2 foretold d20']]));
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
    await waitFor(() => expect(logLine.mock.calls).toEqual([['rolls 2 foretold d20']]));
  });

  it('stores what was rolled by hand, with no line in the log', async () => {
    const { srv, logLine } = setup();
    act(() => actions.sheetProps.foretold!.set([14, 3]));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([14, 3]));
    expect(logLine).not.toHaveBeenCalled();
  });
});

describe('using a value', () => {
  it('on a roll shows it gone at once, the roll having spent it at the server', async () => {
    const { rollForetold } = setup({ data: sheet({ foretoldRolls: [17, 17, 4] }) });
    act(() => actions.sheetProps.foretold!.use!(17, '1d20+5', 'Longsword Attack'));
    await waitFor(() => expect(shown().foretoldRolls).toEqual([17, 4]));
    expect(rollForetold).toHaveBeenCalledWith(17, '1d20+5', 'Longsword Attack');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });

  it('keeps it when the roll was not made', async () => {
    setup({ made: false });
    act(() => actions.sheetProps.foretold!.use!(17, '1d20+5', 'Longsword Attack'));
    await flush();
    expect(shown().foretoldRolls).toEqual([3, 17]);
  });

  it('on someone else\'s roll is spent by the server, then said in the log', async () => {
    const { srv, logLine } = setup();
    act(() => actions.sheetProps.foretold!.spend(17));
    await waitFor(() => expect(srv.data().foretoldRolls).toEqual([3]));
    expect(mocks.spendForetold).toHaveBeenCalledWith('c1', 17);
    // The server has stored it before the sheet re-renders and the log line is said.
    await waitFor(() => expect(shown().foretoldRolls).toEqual([3]));
    await waitFor(() => expect(logLine.mock.calls).toEqual([['replaces the d20 with 17']]));
  });

  it('is used once when two taps land together: the server refuses the second, which says nothing', async () => {
    const { srv, logLine } = setup({ data: sheet({ foretoldRolls: [17] }) });
    act(() => { actions.sheetProps.foretold!.spend(17); actions.sheetProps.foretold!.spend(17); });
    await waitFor(() => expect(actions.sheetProblem).toMatch(/no foretold 17/));
    await waitFor(() => expect(logLine.mock.calls).toEqual([['replaces the d20 with 17']]));
    expect(srv.data().foretoldRolls).toBeUndefined();
  });

  it('is refused for a value the sheet does not hold, with nothing in the log', async () => {
    const { logLine } = setup();
    act(() => actions.sheetProps.foretold!.spend(9));
    await waitFor(() => expect(actions.sheetProblem).toMatch(/no foretold 9/));
    expect(logLine).not.toHaveBeenCalled();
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
