// The log's foot: what a key sends, who may roll, and who sees a secret roll's result.
import { it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CampaignRole, CampaignStatus, type DiceMacro, type DiceRollAck, type DiceRollEvent, type DiceRolledEvent } from '@/types';
import LogFoot from '../LogFoot';

// One stable component: a new one per render would remount the dialog under the test's hands.
vi.mock('framer-motion', () => {
  const Plain = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useReducedMotionConfig: () => false,
    motion: new Proxy({}, { get: () => Plain }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});

const listeners = new Set<(data: DiceRolledEvent) => void>();
const rollDice = vi.fn<(roll: DiceRollEvent) => Promise<DiceRollAck>>();
const socket = {
  isConnected: () => true,
  rollDice: (roll: DiceRollEvent) => rollDice(roll),
  onDiceRolled: (cb: (data: DiceRolledEvent) => void) => { listeners.add(cb); },
  off: (_event: string, cb?: unknown) => { listeners.delete(cb as (data: DiceRolledEvent) => void); },
};
const macro = (id: string, name: string, expression: string, purpose: string | null = null): DiceMacro =>
  ({ id, userId: 'me', campaignId: 'c', name, expression, purpose, characterName: null, createdAt: '', updatedAt: '' });
const saved = {
  macros: [macro('m1', 'Longsword', '1d20+5'), macro('m2', 'Weather', '1d20', 'Sky')],
  loading: false, error: null, setError: vi.fn(), saving: false, deletingId: null,
  load: vi.fn(async () => {}), add: vi.fn(async () => true), update: vi.fn(async () => true), remove: vi.fn(async () => {}),
};
const addLocalRoll = vi.fn();

const foot = (over: { role?: CampaignRole; status?: CampaignStatus; children?: React.ReactNode } = {}) => render(
  <LogFoot
    campaign={{ status: over.status ?? CampaignStatus.ACTIVE }}
    role={over.role ?? CampaignRole.PLAYER}
    user={{ id: 'me', displayName: 'Me' }}
    socket={socket}
    connected
    addLocalRoll={addLocalRoll}
    saved={saved}
  >{over.children}</LogFoot>
);

const key = (name: string | RegExp) => screen.getByRole('button', { name });
const calculator = () => fireEvent.click(key(/^Write a roll/));
const type = (label: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
const sent = () => rollDice.mock.calls.map(([roll]) => roll);
const rolled = (over: Partial<DiceRolledEvent>): DiceRolledEvent => ({
  id: 'r', userId: 'me', displayName: 'Me', expression: '1d20+2', result: 12,
  breakdown: '1d20[10]+2 = 12', timestamp: '2026-12-23T20:00:00Z', secret: true, ...over,
} as DiceRolledEvent);
const arrive = (roll: DiceRolledEvent) => act(() => { listeners.forEach((cb) => cb(roll)); });

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  rollDice.mockResolvedValue({ ok: true, id: 'x' });
});

it('sends a dice key with the calculator\'s secret switch, character and purpose, and resets the switch', async () => {
  foot();
  expect(saved.load).toHaveBeenCalled();
  calculator();
  type('Character', 'Odo');
  type('Purpose', 'Perception');
  fireEvent.click(screen.getByRole('switch', { name: 'Secret roll' }));
  calculator();
  // The closed calculator says what it still adds.
  expect(key('Write a roll: Secret, Character, Purpose set.')).toBeInTheDocument();
  fireEvent.click(key('d20'));
  await waitFor(() => expect(sent()).toEqual([{ expression: '1d20', characterName: 'Odo', purpose: 'Perception', secret: true }]));
  expect(key('Write a roll: Character, Purpose set.')).toBeInTheDocument();
});

it('keeps the message draft and the fields when the calculator opens and closes', () => {
  foot({ children: <input aria-label="Message" /> });
  type('Message', 'Stay close.');
  calculator();
  type('Dice expression', '2d6+3');
  calculator();
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Stay close.');
  calculator();
  expect(screen.getByRole('textbox', { name: 'Dice expression' })).toHaveValue('2d6+3');
  fireEvent.click(key('Clear'));
  expect(screen.getByRole('textbox', { name: 'Dice expression' })).toHaveValue('');
});

it('rolls on Enter and Advantage, not on an Enter that only ends input composing', () => {
  foot();
  calculator();
  type('Dice expression', '2d6+3');
  const input = screen.getByRole('textbox', { name: 'Dice expression' });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(rollDice).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(sent()[0]).toMatchObject({ expression: '2d6+3' });
});

it('gives a spectator nothing to roll with', () => {
  foot({ role: CampaignRole.SPECTATOR });
  expect(screen.getByText(/You are watching this campaign/)).toBeInTheDocument();
  for (const name of ['d20', 'd100', 'Write a roll']) expect(key(name)).toBeDisabled();
  fireEvent.click(key('d20'));
  expect(rollDice).not.toHaveBeenCalled();
});

it('keeps a player\'s roll on their own screen while the session is paused', () => {
  foot({ status: CampaignStatus.PAUSED });
  fireEvent.click(key('d6'));
  expect(rollDice).not.toHaveBeenCalled();
  expect(addLocalRoll).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d6', userId: 'me' }));
});

it('waits out the server\'s rate limit', async () => {
  rollDice.mockResolvedValue({ ok: false, error: 'Rate limit exceeded.' });
  foot();
  calculator();
  type('Dice expression', '1d20');
  fireEvent.click(key('Roll'));
  expect(await screen.findByText('You may roll again in: 20 seconds.')).toBeInTheDocument();
  expect(key('Roll')).toBeDisabled();
});

it('opens the result window for your own secret roll only', () => {
  foot();
  arrive(rolled({ secret: false }));
  arrive(rolled({ userId: 'gm' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  arrive(rolled({}));
  const window_ = screen.getByRole('dialog', { name: 'Secret roll' });
  expect(within(window_).getByText('Hidden from other players. Your DM can still see it.')).toBeInTheDocument();
  expect(within(window_).getByText('12')).toBeInTheDocument();
  fireEvent.click(within(window_).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('rolls a saved roll under its name, and an ability score as 4d6 drop lowest', async () => {
  foot();
  calculator();
  const pick = (name: RegExp) => {
    fireEvent.click(screen.getByRole('combobox', { name: 'Saved rolls' }));
    fireEvent.click(screen.getByRole('option', { name }));
  };
  pick(/^Longsword/);
  await waitFor(() => expect(sent()[0]).toMatchObject({ expression: '1d20+5', purpose: 'Longsword' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Saved rolls' })).toBeEnabled());
  pick(/^Ability score/);
  await waitFor(() => expect(sent()[1]).toMatchObject({ expression: '4d6kh3' }));
});

it('adds and deletes saved rolls in their window', async () => {
  foot();
  calculator();
  fireEvent.click(screen.getByRole('combobox', { name: 'Saved rolls' }));
  fireEvent.click(screen.getByRole('option', { name: 'Manage rolls' }));
  const window_ = screen.getByRole('dialog', { name: 'Saved rolls' });
  expect(within(window_).getByRole('button', { name: 'Add' })).toBeDisabled();
  fireEvent.change(within(window_).getByRole('textbox', { name: 'Name' }), { target: { value: 'Potion' } });
  fireEvent.change(within(window_).getByRole('textbox', { name: 'Formula' }), { target: { value: '2d4+2' } });
  fireEvent.click(within(window_).getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(saved.add).toHaveBeenCalledWith({ name: 'Potion', expression: '2d4+2', characterName: '', purpose: '' }));
  fireEvent.click(within(window_).getByRole('button', { name: 'More for Longsword' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete saved roll' })).getByRole('button', { name: 'Delete' }));
  expect(saved.remove).toHaveBeenCalledWith(saved.macros[0]);
});
