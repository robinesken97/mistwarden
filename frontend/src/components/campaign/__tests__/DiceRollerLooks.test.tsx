/**
 * The dice panel's two looks under review (DiceRoller `look`): every function
 * of today's buttons is still there, and sends what it sent.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { DiceRollAck, DiceRollEvent } from '@/types';
import { LayoutProvider } from '@/contexts/LayoutContext';

const state = vi.hoisted(() => ({ status: 'ACTIVE', macros: [] as unknown[], role: 'PLAYER', history: [] as unknown[], manager: null as null | { isOpen: boolean; initialExpression?: string } }));

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ userRole: state.role, campaign: { id: 'campaign-1', status: state.status, memberships: [], characters: [] } }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }) }));
const rollDice = vi.fn<(roll: DiceRollEvent) => Promise<DiceRollAck>>();
const socket = {
  onDiceRolled: vi.fn(), onDiceRolledSecret: vi.fn(), onDiceHistoryCleared: vi.fn(), on: vi.fn(), off: vi.fn(),
  isConnected: () => true, rollDice: (roll: DiceRollEvent) => rollDice(roll),
};
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, status: 'connected', reconnectCount: 0, joinedEpoch: 1 }) }));
vi.mock('@/services/dice.service', () => ({ getDiceRolls: vi.fn(async () => state.history) }));
vi.mock('@/services/api', () => {
  const client = { listDiceMacros: vi.fn(async () => ({ macros: state.macros })) };
  return { api: client, default: client };
});
vi.mock('../DiceMacroManager', () => ({ default: (props: { isOpen: boolean; initialExpression?: string }) => { state.manager = props; return null; } }));

import DiceRoller from '../DiceRoller';

const macro = (i: number, name: string, extra = {}) => ({ id: `m${i}`, userId: 'me', campaignId: 'campaign-1', name, expression: `1d20+${i}`, characterName: null, purpose: null, createdAt: '', updatedAt: '', ...extra });

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: () => undefined, configurable: true });
});
beforeEach(() => {
  rollDice.mockReset().mockResolvedValue({ ok: true, id: 'r1' });
  state.status = 'ACTIVE';
  state.role = 'PLAYER';
  state.history = [];
  state.macros = [macro(1, 'Longsword'), macro(2, 'Goblin', { characterName: 'Hobgoblin', purpose: 'Longsword attack' }), macro(3, 'Dagger'), macro(4, 'Club')];
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const sent = async (n = 1) => {
  await waitFor(() => expect(rollDice).toHaveBeenCalledTimes(n));
  // The answer ends "Rolling", which holds every control.
  await waitFor(() => expect((screen.getByRole('button', { name: 'd20' }) as HTMLButtonElement).disabled).toBe(false));
  return rollDice.mock.calls[n - 1][0];
};
const expression = () => screen.getByRole('textbox', { name: 'Dice expression' }) as HTMLInputElement;

describe.each([['a', true], ['a', false], ['b', true], ['b', false]] as const)('look %s, compact %s', (look, compact) => {
  const show = () => {
    render(<LayoutProvider compact={compact}><DiceRoller look={look} /></LayoutProvider>);
    if (compact || look === 'a') press('More options');
    if (look === 'b') press(/^Details/);
  };
  const menu = look === 'a' ? 'All saved rolls' : 'Saved rolls';
  const openMenu = async () => fireEvent.click(await screen.findByRole('combobox', { name: menu }));

  it('rolls each die and leaves its expression in the field', async () => {
    show();
    press('d100');
    expect(await sent()).toMatchObject({ expression: '1d100' });
    expect(expression().value).toBe('1d100');
  });

  it('sends Character, Purpose and Secret Roll with a typed roll, and Secret Roll counts once', async () => {
    show();
    fireEvent.change(screen.getByRole('textbox', { name: 'Character name' }), { target: { value: 'Brann' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Purpose' }), { target: { value: 'Stealth' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Secret Roll' }));
    fireEvent.change(expression(), { target: { value: '2d6+3' } });
    press('Roll');
    expect(await sent()).toMatchObject({ expression: '2d6+3', characterName: 'Brann', purpose: 'Stealth', secret: true });
    expect(screen.getByRole('switch', { name: 'Secret Roll' }).getAttribute('aria-checked')).toBe('false');
  });

  it('clears all fields from the field, and offers it only while a formula is typed', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Clear all fields' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Purpose' }), { target: { value: 'Stealth' } });
    expect(screen.queryByRole('button', { name: 'Clear all fields' })).toBeNull();
    fireEvent.change(expression(), { target: { value: '2d6' } });
    press('Clear all fields');
    expect(expression().value).toBe('');
    expect((screen.getByRole('textbox', { name: 'Purpose' }) as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(expression());
  });

  it('rolls every saved roll from the menu as itself, 4d6kh3 first as Ability score', async () => {
    show();
    await openMenu();
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Ability score4d6kh3', 'Longsword1d20+1', 'Goblin1d20+2', 'Dagger1d20+3', 'Club1d20+4', 'Add or edit rolls']);
    fireEvent.click(screen.getByRole('option', { name: /Goblin/ }));
    expect(await sent()).toMatchObject({ expression: '1d20+2', characterName: 'Hobgoblin', purpose: 'Longsword attack' });
    expect(screen.queryByRole('listbox')).toBeNull();
    await openMenu();
    fireEvent.click(screen.getByRole('option', { name: /Ability score/ }));
    expect(await sent(2)).toMatchObject({ expression: '4d6kh3', purpose: 'Ability score' });
  });

  it('opens the Saved rolls dialog with what is typed', async () => {
    show();
    fireEvent.change(expression(), { target: { value: '3d8' } });
    await openMenu();
    fireEvent.click(screen.getByRole('option', { name: 'Add or edit rolls' }));
    expect(state.manager).toMatchObject({ isOpen: true, initialExpression: '3d8' });
  });

  it('goes by the keys, also from the search field it has from 8 rolls on', async () => {
    state.macros = Array.from({ length: 7 }, (_, i) => macro(i + 1, i === 5 ? 'Club' : `Roll ${i + 1}`));
    show();
    await openMenu();
    const search = screen.getByRole('searchbox', { name: 'Search saved rolls' });
    search.focus();
    fireEvent.change(search, { target: { value: 'clu' } });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(await sent()).toMatchObject({ expression: '1d20+6', purpose: 'Club' });
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: menu }));
    await openMenu();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

it('a: rolls advantage with one press, and a row with one', async () => {
  render(<DiceRoller look="a" />);
  press('Disadvantage');
  expect(await sent()).toMatchObject({ expression: '2d20kl1' });
  fireEvent.click(await screen.findByRole('button', { name: 'Goblin' }));
  expect(await sent(2)).toMatchObject({ expression: '1d20+2', characterName: 'Hobgoblin' });
  // A die on the desktop does not open what More options hides.
  fireEvent.focus(screen.getByRole('button', { name: 'd20' }));
  expect(screen.getByRole('button', { name: 'More options' }).getAttribute('aria-expanded')).toBe('false');
});

it.each(['ACTIVE', 'PAUSED'])('b: advantage counts for the next d20 alone (%s)', async (status) => {
  state.status = status;
  render(<DiceRoller look="b" />);
  const on = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked');
  fireEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
  press('d6');
  if (status === 'ACTIVE') expect(await sent()).toMatchObject({ expression: '1d6' });
  expect(on('Advantage')).toBe('true');
  press('d20');
  if (status === 'ACTIVE') expect(await sent(2)).toMatchObject({ expression: '2d20kh1' });
  expect(expression().value).toBe('2d20kh1');
  expect(on('Normal')).toBe('true');
});

it('b: a closed Details says what is set, and a closed More options counts it', () => {
  render(<LayoutProvider compact><DiceRoller look="b" /></LayoutProvider>);
  press('More options');
  press(/^Details/);
  fireEvent.change(screen.getByRole('textbox', { name: 'Character name' }), { target: { value: 'Brann' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Secret Roll' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Advantage' }));
  press(/^Details/);
  expect(screen.getByRole('button', { name: /^Details/ }).textContent).toBe('DetailsBrannSecret');
  press(/^Details/);
  expect(screen.getByRole('button', { name: /^Details/ }).textContent).toBe('DetailsCharacter, purpose, secret roll');
  press(/^Details/);
  press('More options');
  expect(screen.getByRole('button', { name: 'More options: Character, Secret, Advantage' })).toBeTruthy();
});

it.each(['a', 'b'] as const)('%s: keeps the box being typed in in sight when a tablet is turned', (look) => {
  const at = (compact: boolean) => <LayoutProvider compact={compact}><DiceRoller look={look} /></LayoutProvider>;
  const { rerender } = render(at(false));
  press(look === 'a' ? 'More options' : /^Details/);
  const box = screen.getByRole('textbox', { name: 'Purpose' });
  box.focus();
  rerender(at(true));
  expect(screen.getByRole('textbox', { name: 'Purpose' })).toBe(box);
  expect(document.activeElement).toBe(box);
  rerender(at(false));
  expect(screen.getByRole('textbox', { name: 'Purpose' })).toBe(box);
});

it.each(['a', 'b'] as const)("%s: keeps the eye and the GM's Clear behind More options where no header holds them", async (look) => {
  state.role = 'GM';
  state.history = [{ id: 's1', userId: 'me', userName: 'Me', characterName: null, expression: '1d20', result: 9, breakdown: { expression: '1d20', total: 9, formula: '', rolls: [] }, purpose: null, timestamp: new Date().toISOString(), secret: true }];
  render(<LayoutProvider compact><DiceRoller look={look} /></LayoutProvider>);
  press('More options');
  expect(await screen.findByRole('button', { name: 'Clear' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Secret' })).toBeTruthy();
});
