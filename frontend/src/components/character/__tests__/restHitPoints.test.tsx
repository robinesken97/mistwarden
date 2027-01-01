// Added for Mistwarden on 2026-12-22.
/**
 * A long rest at the table: the sheet is saved, then the server brings the hit
 * points to its own maximum, which an effect the player is not shown may raise.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useGameStore } from '@/stores/gameStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { useSheetActions, type SheetActions } from '../useSheetActions';
import { spellSymbol } from '@/utils/libraryRowContent';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const score = { score: 10, modifier: 0 };
const sheet = (current: number, over: Record<string, unknown> = {}): FifthEditionCharacterData => ({
  characterName: 'Liora', class: 'Fighter', level: 4, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 40, current, temporary: 0 },
  ...over,
}) as unknown as FifthEditionCharacterData;
const character = (data: FifthEditionCharacterData) => ({ id: 'c1', userId: 'u', campaignId: 'camp', updatedAt: 'v1', data }) as unknown as Character;
const aid = { name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }] };

let actions: SheetActions;
const rolled = vi.fn();

interface Table { data: FifthEditionCharacterData; joined?: string | null; answer?: unknown; rules?: unknown; isGm?: boolean }
function setup({ data, joined = 'camp', answer = { ok: true, regained: 15 }, rules, isGm = false }: Table) {
  const order: string[] = [];
  mocks.getCharacter.mockResolvedValue({ character: character(data) });
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData }) => {
    order.push('saved');
    return { character: character(body.data) };
  });
  const changeCharacterHp = vi.fn(async () => { order.push('healed'); return answer; });
  const calls: Record<string, unknown> = {
    isAtTable: (campaignId?: string) => joined !== null && (campaignId === undefined || campaignId === joined),
    changeCharacterHp,
    viewForm: vi.fn().mockResolvedValue({ ok: false, error: 'none' }),
  };
  const socket = new Proxy(calls, { get: (t, k: string) => (t[k] ??= vi.fn()) }) as never;
  const logLine = vi.fn().mockResolvedValue(true);
  function Harness() {
    const [held, setCharacter] = useState(() => character(data));
    actions = useSheetActions({ character: held, setCharacter, canEdit: true, isGm, socket, logLine, rollForetoldDice: rolled, campaign: { id: 'camp', rules } as never });
    return <>{actions.dialogs}</>;
  }
  render(<Harness />);
  const open = (kind: 'short' | 'long' = 'long') => {
    act(() => actions.sheetProps.onRest!(kind));
    return screen.getByRole('dialog', { name: kind === 'long' ? 'Long rest' : 'Short rest' });
  };
  const lines = (dialog: HTMLElement) => within(dialog).queryAllByRole('listitem').map((li) => li.textContent);
  const rest = async (dialog: HTMLElement, kind: 'short' | 'long' = 'long') => {
    await userEvent.click(within(dialog).getByRole('button', { name: kind === 'long' ? 'Long rest' : 'Short rest' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };
  const saved = () => (mocks.updateCharacter.mock.calls[0][1] as { data: FifthEditionCharacterData }).data;
  return { open, lines, rest, saved, order, changeCharacterHp, logLine };
}
/** The save asks the server to fill the hit points to its own maximum. */
const filled = () => mocks.updateCharacter.mock.calls[0][1].healHitPoints;

beforeEach(() => {
  mocks.getCharacter.mockReset();
  mocks.updateCharacter.mockReset();
  rolled.mockReset();
  useGameStore.setState({ effects: [] });
  useTableCards.getState().reset(true);
});

describe('the rest window\'s words', () => {
  it('heads what comes back and what ends', () => {
    const t = setup({ data: sheet(30, { hp: { maximum: 40, current: 30, temporary: 5 } }) });
    const dialog = t.open();
    expect(within(dialog).getByText('Comes back')).toBeTruthy();
    expect(within(dialog).getByText('Ends')).toBeTruthy();
    expect(dialog.textContent).not.toContain('Nothing on the sheet changes.');
  });

  it('says so when nothing on the sheet changes', () => {
    const t = setup({ data: sheet(40) });
    const dialog = t.open();
    expect(dialog.textContent).toContain('Nothing on the sheet changes.');
    expect(within(dialog).queryByText('Comes back')).toBeNull();
    expect(within(dialog).queryByText('Ends')).toBeNull();
  });
});

describe('a rest the DM passed', () => {
  const offer = (rest: 'short' | 'long') => act(() => useTableCards.getState().restOffered({ offerId: 'o1', characterId: 'c1', name: 'Liora', rest }));
  const sentRest = () => { const { rest, restOffer } = mocks.updateCharacter.mock.calls[0][1]; return { rest, restOffer }; };

  it('names its card in the save, so that the server counts it once', async () => {
    const t = setup({ data: sheet(30) });
    offer('long');
    const dialog = t.open();
    // Closed on another device meanwhile: the save still names it, and the server decides.
    act(() => useTableCards.getState().restOver('o1'));
    await t.rest(dialog);
    expect(sentRest()).toEqual({ rest: 'long', restOffer: 'o1' });
  });

  it('names no card for another rest, or without one', async () => {
    const t = setup({ data: sheet(30) });
    offer('short');
    await t.rest(t.open());
    expect(sentRest()).toEqual({ rest: 'long', restOffer: undefined });
  });

  const gone = (code: string) => ({ response: { status: 410, data: { code, message: 'No longer.' } } });

  it('goes on as a rest like any other where the card is over, and drops it', async () => {
    const t = setup({ data: sheet(30) });
    offer('long');
    const dialog = t.open();
    mocks.updateCharacter.mockRejectedValueOnce(gone('REST_NOT_OFFERED'));
    await t.rest(dialog);
    expect(mocks.updateCharacter.mock.calls.map(([, body]) => body.restOffer)).toEqual(['o1', undefined]);
    expect(mocks.updateCharacter.mock.calls[1][1]).toMatchObject({ rest: 'long', healHitPoints: true });
    expect(useTableCards.getState().rests).toEqual({});
  });

  it('is not taken twice after a lost answer: the retry reads the sheet and is done', async () => {
    const t = setup({ data: sheet(30) });
    offer('long');
    const dialog = t.open();
    mocks.updateCharacter.mockRejectedValueOnce(new Error('Network Error')).mockRejectedValueOnce(gone('REST_TAKEN'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Long rest' }));
    expect(await within(dialog).findByText('Network Error')).toBeTruthy();
    const read = mocks.getCharacter.mock.calls.length;
    await t.rest(dialog);
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(2);
    expect(mocks.getCharacter.mock.calls.length).toBe(read + 2);
    expect(t.changeCharacterHp).not.toHaveBeenCalled();
    expect(actions.sheetProblem).toBeNull();
  });

  it('warns of no second long rest in 24 hours, which the DM was asked about', () => {
    const t = setup({ data: sheet(30, { longRest: { minutes: 60, passed: true } }) });
    offer('long');
    expect(t.open().textContent).not.toContain('One long rest in 24 hours');
  });
});

describe('the rest window\'s symbols', () => {
  it('draws the spell\'s own symbol for a spell that ends', () => {
    const t = setup({ data: sheet(40, { concentration: { spell: 'Bless', level: 1 } }) });
    const symbol = t.open().querySelector('[data-symbol]')?.getAttribute('data-symbol');
    expect(symbol).toBe(spellSymbol({ name: 'Bless' }).src);
    expect(symbol).not.toBe(spellSymbol(null).src);
  });
});

describe('a long rest at 0 hit points', () => {
  const press = (dialog: HTMLElement) => userEvent.click(within(dialog).getByRole('button', { name: 'Long rest' }));

  it('is refused to a player, whatever it would bring back: nothing is saved, rolled or healed', async () => {
    const t = setup({ data: sheet(0, { exhaustionLevel: 1, featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 2 } }] }) });
    const dialog = t.open();
    expect(t.lines(dialog)).toEqual(['A long rest needs at least 1 hit point at its start: it gives nothing.']);
    await press(dialog);
    expect(actions.sheetProblem).toBe('A long rest needs at least 1 hit point at its start: it gives nothing.');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(t.changeCharacterHp).not.toHaveBeenCalled();
    expect(rolled).not.toHaveBeenCalled();
  });

  it('is refused on the sheet as stored now, when it fell to 0 behind an open window', async () => {
    const t = setup({ data: sheet(10) });
    const dialog = t.open();
    mocks.getCharacter.mockResolvedValue({ character: character(sheet(0)) });
    await press(dialog);
    await waitFor(() => expect(actions.sheetProblem).toMatch(/at least 1 hit point/));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(t.changeCharacterHp).not.toHaveBeenCalled();
  });

  it('is the DM\'s to give all the same', async () => {
    const t = setup({ data: sheet(0), isGm: true });
    await t.rest(t.open());
    expect(t.saved().hp!.current).toBe(40);
  });
});

describe('healing a dead character', () => {
  const dead = (over: Record<string, unknown> = {}) => sheet(0, { deathSaves: { successes: 0, failures: 3 }, ...over });
  it.each([['at the table', 'camp'], ['off it', null]])('is refused to a player %s, and said', (_name, joined) => {
    const t = setup({ data: dead(), joined });
    act(() => actions.sheetProps.live!.hitPoints('heal', 5));
    expect(actions.sheetProblem).toBe('This character is dead: healing does not bring it back. The DM can revive it.');
    expect(t.changeCharacterHp).not.toHaveBeenCalled();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });

  it('is the DM\'s to do', async () => {
    const t = setup({ data: dead(), isGm: true });
    act(() => actions.sheetProps.live!.hitPoints('heal', 5));
    await waitFor(() => expect(t.changeCharacterHp).toHaveBeenCalledWith({ characterId: 'c1', delta: 5 }));
  });
});

describe('a long rest at the table', () => {
  // The hidden effect is not in the player's store: the preview names the maximum shown, the server is asked all the same.
  it.each([
    [30, ['Hit points30 to 40']],
    [40, []],
  ])('asks the server to fill the hit points in the one save, from %i', async (current, shown) => {
    const t = setup({ data: sheet(current) });
    const dialog = t.open();
    expect(t.lines(dialog)).toEqual(shown);
    await t.rest(dialog);
    expect(t.saved().hp!.current).toBe(40);
    expect(t.order).toEqual(['saved']);
    expect(filled()).toBe(true);
    expect(t.logLine).not.toHaveBeenCalled();
    expect(actions.sheetProblem).toBeNull();
  });

  it('names the maximum a shown effect raises, and saves no lower hit points', async () => {
    useGameStore.setState({ effects: [{ targetCharacterId: 'c1', pending: false, effect: aid } as unknown as EffectView] });
    const t = setup({ data: sheet(42) });
    const dialog = t.open();
    expect(t.lines(dialog)).toEqual(['Hit points42 to 45']);
    await t.rest(dialog);
    expect(t.saved().hp!.current).toBe(42);
    expect(filled()).toBe(true);
  });

  it('does not count an effect the rest ends', async () => {
    const t = setup({ data: sheet(30, { activeEffects: [{ ...aid, id: 'e1', until: 'long' }] }) });
    const dialog = t.open();
    expect(t.lines(dialog)).toEqual(['Hit points30 to 40', 'Aid']);
    await t.rest(dialog);
    expect(filled()).toBe(true);
  });

  it('says the foretold rolls were not made, and saves once', async () => {
    rolled.mockResolvedValue(null);
    const t = setup({ data: sheet(30, { featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 2 } }] }) });
    await t.rest(t.open());
    expect(actions.sheetProblem).toBe('The foretold rolls were not rolled. Roll them again or enter them by hand.');
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
  });

  it('heals a form in the same save', async () => {
    const form = { creatureId: 'wolf', name: 'Wolf', current: 3, maximum: 11 };
    const t = setup({ data: sheet(30, { hp: { maximum: 40, current: 30, temporary: 0, form } }) });
    await t.rest(t.open());
    expect(filled()).toBe(true);
  });

  it.each([
    ['away from a table', { joined: null }],
    ['with another campaign\'s table joined', { joined: 'other' }],
    ['under slow healing', { rules: { longRestHealing: 'slow' } }],
  ])('asks nothing %s', async (_name, over) => {
    const t = setup({ data: sheet(30), ...over });
    await t.rest(t.open());
    expect(t.order).toEqual(['saved']);
    expect(filled()).toBeUndefined();
  });

  it('asks nothing for a short rest', async () => {
    const t = setup({ data: sheet(30) });
    await t.rest(t.open('short'), 'short');
    expect(filled()).toBeUndefined();
  });
});

// Mistwarden (2026-12-26): Arcane Recovery is chosen as the short rest is taken, once a day.
describe('Arcane Recovery at a short rest', () => {
  const wizard = (used: number) => sheet(30, {
    class: 'Wizard', level: 3, classes: [{ name: 'Wizard', level: 3 }],
    featuresAndTraits: [{ name: 'Arcane Recovery', description: '', uses: { max: 1, used, recharge: 'long' }, origin: { kind: 'class', owner: 'Wizard', level: 1 } }],
    spellcasting: { class: 'Wizard', ability: 'Intelligence', slots: { '1': { total: 4, expended: 3 }, '2': { total: 2, expended: 1 } } },
  });

  it('gives the chosen slots back, up to half the level rounded up, and counts the use', async () => {
    const t = setup({ data: wizard(0) });
    const dialog = t.open('short');
    const group = within(dialog).getByRole('group', { name: 'Arcane Recovery' });
    await userEvent.click(within(group).getByRole('button', { name: /level 2 slot/ }));
    // Two slot levels in all at 3rd level: nothing more fits.
    expect(within(group).getByRole('button', { name: /level 1 slot/ })).toBeDisabled();
    await t.rest(dialog, 'short');
    expect(t.saved().spellcasting!.slots!['2']!.expended).toBe(0);
    expect(t.saved().spellcasting!.slots!['1']!.expended).toBe(3);
    expect((t.saved().featuresAndTraits![0] as { uses: { used: number } }).uses.used).toBe(1);
  });

  it('is not offered once used, or at a long rest', () => {
    const used = setup({ data: wizard(1) });
    expect(within(used.open('short')).queryByRole('group', { name: 'Arcane Recovery' })).toBeNull();
  });
});

// Mistwarden (2026-12-26): the window's words and the log with Arcane Recovery, and a use spent elsewhere meanwhile.
describe('Arcane Recovery in the rest window, followed up', () => {
  const wizard = (used: number) => sheet(40, {
    class: 'Wizard', level: 3, classes: [{ name: 'Wizard', level: 3 }],
    featuresAndTraits: [{ name: 'Arcane Recovery', description: '', uses: { max: 1, used, recharge: 'long' }, origin: { kind: 'class', owner: 'Wizard', level: 1 } }],
    spellcasting: { class: 'Wizard', ability: 'Intelligence', slots: { '1': { total: 4, expended: 3 } } },
  });
  const choose = async (dialog: HTMLElement) => userEvent.click(within(within(dialog).getByRole('group', { name: 'Arcane Recovery' })).getByRole('button', { name: /level 1 slot/ }));

  it('does not say nothing changes over the chooser', () => {
    const t = setup({ data: wizard(0) });
    expect(t.open('short').textContent).not.toContain('Nothing on the sheet changes.');
  });

  it('logs the recovery as the Spells tab does', async () => {
    const t = setup({ data: wizard(0) });
    const dialog = t.open('short');
    await choose(dialog);
    await t.rest(dialog, 'short');
    await waitFor(() => expect(JSON.stringify(t.logLine.mock.calls)).toContain('slots back: 1st'));
  });

  it('lets a chosen slot go where the use was spent elsewhere meanwhile, and the rest is still taken', async () => {
    const t = setup({ data: wizard(0) });
    mocks.getCharacter.mockResolvedValue({ character: character(wizard(1)) });
    mocks.updateCharacter.mockRejectedValueOnce(Object.assign(new Error('stale'), { response: { status: 409 } }));
    const dialog = t.open('short');
    await choose(dialog);
    await t.rest(dialog, 'short');
    expect(JSON.stringify(t.logLine.mock.calls)).not.toContain('slots back');
  });
});
