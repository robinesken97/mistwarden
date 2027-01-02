// The log's foot: what a key sends, who may roll, and who sees a secret roll's result.
import { it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CampaignRole, type DiceMacro, type DiceRollAck, type DiceRollEvent, type DiceRolledEvent } from '@/types';
import { cardKey, useCombatEvents } from '@/stores/combatEventsStore';
import { clearTour, saveTour } from '@/components/campaign/tour/tourSteps';
import { shownOnCard } from '@/stores/tableCardsStore';
import LogFoot from '../LogFoot';

// One stable component: a new one per render would remount the dialog under the test's hands.
vi.mock('framer-motion', () => {
  const Plain = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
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

const foot = (over: { role?: CampaignRole; connected?: boolean; onFlood?: (flooded: boolean) => void; onAskCheck?: () => void; userId?: string; children?: React.ReactNode } = {}) => render(
  <LogFoot
    campaign={{ id: 'c1' }}
    role={over.role ?? CampaignRole.PLAYER}
    user={{ id: over.userId ?? 'me', displayName: 'Me' }}
    socket={socket}
    connected={over.connected ?? true}
    onAskCheck={over.onAskCheck}
    saved={saved}
    onFlood={over.onFlood}
  >{over.children}</LogFoot>
);

const key = (name: string | RegExp) => screen.getByRole('button', { name });
const calculator = () => fireEvent.click(key(/^(Write a roll|Calculator)/));
const type = (label: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
const sent = () => rollDice.mock.calls.map(([roll]) => roll);
const rolled = (over: Partial<DiceRolledEvent>): DiceRolledEvent => ({
  userId: 'me', username: 'Me', displayName: 'Me', expression: '2d6+3', result: 13, purpose: null, characterName: null,
  breakdown: {
    expression: '2d6+3', formula: '2d6+3', total: 13,
    rolls: [{ type: 'dice', notation: '2d6', count: 2, sides: 6, results: [4, 6], total: 10 }, { type: 'modifier', value: 3 }],
  },
  timestamp: '2026-12-23T20:00:00Z', secret: true, ...over,
} as DiceRolledEvent);
const arrive = (roll: DiceRolledEvent) => act(() => { listeners.forEach((cb) => cb(roll)); });

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.clearAllMocks();
  useCombatEvents.getState().reset();
  listeners.clear();
  window.localStorage.clear();
  rollDice.mockResolvedValue({ ok: true, id: 'x' });
});

it('sends a dice key with the calculator\'s character and purpose', async () => {
  foot();
  expect(saved.load).toHaveBeenCalled();
  calculator();
  type('Character', 'Odo');
  type('Purpose', 'Perception');
  calculator();
  // The closed calculator says what it still adds.
  expect(key('Calculator: 2 things set.')).toBeInTheDocument();
  fireEvent.click(key('d20'));
  await waitFor(() => expect(sent()).toEqual([{ expression: '1d20', characterName: 'Odo', purpose: 'Perception', secret: false }]));
});

it('keeps every roll secret from one press of Secret rolls to the next, through a reload too', async () => {
  const view = foot();
  const secret = () => key('Secret rolls');
  expect(secret()).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(secret());
  expect(secret()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Your rolls from here are hidden from other players. The DM sees them.')).toBeInTheDocument();
  for (const die of ['d20', 'd6']) { await act(async () => { fireEvent.click(key(die)); }); }
  expect(sent().map((r) => r.secret)).toEqual([true, true]);
  view.unmount();
  foot({ role: CampaignRole.GM });
  expect(secret()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Your rolls from here are hidden from the players.')).toBeInTheDocument();
  fireEvent.click(secret());
  await act(async () => { fireEvent.click(key('d8')); });
  expect(sent()[2].secret).toBe(false);
});

it('keeps Secret rolls to the account that pressed it', () => {
  const view = foot();
  fireEvent.click(key('Secret rolls'));
  view.unmount();
  foot({ userId: 'other' });
  expect(key('Secret rolls')).toHaveAttribute('aria-pressed', 'false');
});

it('offers Ask for a check where it may be asked, and a spectator neither', () => {
  const onAskCheck = vi.fn();
  const view = foot({ role: CampaignRole.GM, onAskCheck });
  fireEvent.click(key('Ask for a check'));
  expect(onAskCheck).toHaveBeenCalledTimes(1);
  view.unmount();
  foot({ role: CampaignRole.SPECTATOR });
  for (const name of ['Ask for a check', 'Secret rolls']) expect(screen.queryByRole('button', { name })).toBeNull();
});

it('shows the seven dice in their order', () => {
  foot();
  const dice = within(screen.getByRole('group', { name: 'Dice' })).getAllByRole('button', { name: /^d\d+$/ });
  expect(dice.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['d20', 'd4', 'd6', 'd8', 'd10', 'd12', 'd100']);
  // A finger's 44 px.
  for (const die of dice) expect(die).toHaveClass('h-11');
});

it('stops the calculator\'s boxes at the longest the server takes, and holds them while a roll is on its way', () => {
  rollDice.mockReturnValue(new Promise(() => {}));
  foot();
  calculator();
  const box = (name: string) => screen.getByRole('textbox', { name });
  expect(box('Character')).toHaveAttribute('maxLength', '200');
  expect(box('Purpose')).toHaveAttribute('maxLength', '300');
  type('Dice expression', '1d20');
  fireEvent.click(key('Roll'));
  for (const name of ['Dice expression', 'Character', 'Purpose']) expect(box(name)).toHaveAttribute('readonly');
});

it('says why it cannot roll what the server would refuse', () => {
  foot();
  calculator();
  type('Dice expression', '1d20 5');
  fireEvent.click(key('Roll'));
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid dice expression: Missing an operator between "1d20" and "5"');
  expect(rollDice).not.toHaveBeenCalled();
});

it('rolls a saved roll as the typed character', async () => {
  foot();
  calculator();
  type('Character', 'Grik');
  const pick = () => {
    fireEvent.click(screen.getByRole('combobox', { name: 'Saved rolls' }));
    fireEvent.click(screen.getByRole('option', { name: /^Longsword/ }));
  };
  pick();
  await waitFor(() => expect(sent()[0]).toMatchObject({ characterName: 'Grik', purpose: 'Longsword' }));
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
  expect(screen.getByText('You are watching this campaign.')).toBeInTheDocument();
  for (const name of ['d20', 'd100', 'Write a roll']) expect(key(name)).toBeDisabled();
  fireEvent.click(key('d20'));
  expect(rollDice).not.toHaveBeenCalled();
});

it('is off without a connection, and says so', () => {
  foot({ connected: false });
  expect(screen.getByText('Not connected to server.')).toBeInTheDocument();
  for (const name of ['d20', 'd100', 'Write a roll']) expect(key(name)).toBeDisabled();
});

it('waits out the server\'s rate limit', async () => {
  rollDice.mockResolvedValue({ ok: false, error: 'Rate limit exceeded.' });
  const onFlood = vi.fn();
  foot({ onFlood });
  calculator();
  type('Dice expression', '1d20');
  fireEvent.click(key('Roll'));
  // One line: the countdown in place of the server's words.
  expect(await screen.findByText('Wait 20 s to roll again.')).toBeInTheDocument();
  expect(screen.queryByText('Rate limit exceeded.')).not.toBeInTheDocument();
  expect(key('Roll')).toBeDisabled();
  expect(onFlood).toHaveBeenLastCalledWith(true);
});

it('names a saved roll\'s purpose in the menu\'s second line', () => {
  foot();
  calculator();
  fireEvent.click(screen.getByRole('combobox', { name: 'Saved rolls' }));
  expect(screen.getByRole('option', { name: /Weather/ })).toHaveTextContent('Sky');
});

it('opens the result window for your own secret roll only, until the foot goes', () => {
  const { unmount } = foot();
  arrive(rolled({ secret: false }));
  arrive(rolled({ userId: 'gm' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  arrive(rolled({}));
  const window_ = screen.getByRole('dialog', { name: 'Secret roll' });
  expect(within(window_).getByText('Hidden from other players. Your DM can still see it.')).toBeInTheDocument();
  expect(within(window_).getByText('13')).toBeInTheDocument();
  expect(within(window_).getByRole('img', { name: 'd6, rolled 4' })).toBeInTheDocument();
  expect(within(window_).getByRole('img', { name: 'd6, rolled 6' })).toBeInTheDocument();
  expect(within(window_).getByText('+3')).toBeInTheDocument();
  fireEvent.click(within(window_).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(listeners.size).toBe(1);
  unmount();
  expect(listeners.size).toBe(0);
});

it('names the DM\'s own secret roll after the creature, not the name the table reads', () => {
  foot({ role: CampaignRole.GM });
  arrive(rolled({ characterName: 'Unknown creature', realName: 'Goblin' }));
  const window_ = screen.getByRole('dialog', { name: 'Secret roll' });
  expect(within(window_).getByText('Goblin')).toBeInTheDocument();
  expect(within(window_).queryByText('Unknown creature')).not.toBeInTheDocument();
});

it('leaves out the roll a table card sent and shows itself, and no other', async () => {
  foot({ role: CampaignRole.GM });
  let answer = () => {};
  const sent = shownOnCard(new Promise<void>((done) => { answer = done; }));
  arrive(rolled({}));
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => { answer(); await sent; });
  arrive(rolled({}));
  expect(screen.getByRole('dialog', { name: 'Secret roll' })).toBeInTheDocument();
});

it.each([
  ['a result to apply', { id: 'e1', stage: 'resolved', targets: [] }],
  ['saves to come', { id: 'e1', stage: 'rolled', targets: [{ pending: true }] }],
])('holds the result window back while the DM\'s card with %s stands', (_what, event) => {
  foot({ role: CampaignRole.GM });
  const cards = (events: object) => act(() => useCombatEvents.setState({ events: events as never }));
  const dialog = () => screen.queryByRole('dialog');
  arrive(rolled({}));
  expect(dialog()).toBeInTheDocument();
  cards({ e1: event });
  expect(dialog()).not.toBeInTheDocument();
  arrive(rolled({ result: 4, breakdown: { ...rolled({}).breakdown, total: 4 } }));
  expect(dialog()).not.toBeInTheDocument();
  // Put aside with Later the card is out of the way; brought back it is not.
  act(() => useCombatEvents.getState().setLater(new Set([cardKey(event as never)])));
  expect(within(screen.getByRole('dialog')).getByText('4')).toBeInTheDocument();
  act(() => useCombatEvents.getState().setLater(new Set()));
  expect(dialog()).not.toBeInTheDocument();
  cards({});
  expect(dialog()).toBeInTheDocument();
  // Another roll of one's own since, another member's aside: the one that waited is not shown.
  cards({ e1: event });
  arrive(rolled({ userId: 'gm', secret: false }));
  cards({});
  expect(dialog()).toBeInTheDocument();
  cards({ e1: event });
  arrive(rolled({ secret: false }));
  cards({});
  expect(dialog()).not.toBeInTheDocument();
});

it('stays closed while this campaign’s tour runs', () => {
  foot({ role: CampaignRole.GM });
  saveTour('c1', 'fight', 2);
  arrive(rolled({ id: 'r1' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  clearTour();
  arrive(rolled({ id: 'r2' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('does not open again after Apply for a save the DM saw on the card', () => {
  foot({ role: CampaignRole.GM });
  const cards = (events: object) => act(() => useCombatEvents.setState({ events: events as never }));
  // The roll is here before its card, as the server sends them.
  arrive(rolled({ id: 'r1' }));
  cards({ e1: { id: 'e1', stage: 'resolved', targets: [{ roll: { rollId: 'r1' } }] } });
  cards({});
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps a secret save of a card queued behind the shown one, which the DM has not seen', () => {
  foot({ role: CampaignRole.GM });
  const cards = (events: object) => act(() => useCombatEvents.setState({ events: events as never }));
  const shown = { id: 'e1', stage: 'resolved', createdAt: '1', targets: [] };
  arrive(rolled({ id: 'r1' }));
  cards({ e1: shown, e2: { id: 'e2', stage: 'resolved', createdAt: '2', targets: [{ roll: { rollId: 'r1' } }] } });
  // The queued card goes without ever being shown.
  cards({ e1: shown });
  cards({});
  expect(screen.getByRole('dialog', { name: 'Secret roll' })).toBeInTheDocument();
});

it('keeps a secret save of the saves card behind a "not set" card, which the DM has not seen until that one closes', () => {
  foot({ role: CampaignRole.GM });
  const cards = (events: object) => act(() => useCombatEvents.setState({ events: events as never }));
  const refused = { id: 'e1', stage: 'applied', createdAt: '1', targets: [{ creature: { tokenId: 'imp', name: 'Imp' }, consequences: [{ kind: 'condition', condition: 'paralyzed', status: 'proposed' }] }] };
  const saves = { id: 'e2', stage: 'rolled', createdAt: '2', targets: [{ roll: { rollId: 'r1' } }, { pending: true }] };
  arrive(rolled({ id: 'r1' }));
  cards({ e1: refused, e2: saves });
  cards({ e1: refused });
  expect(screen.getByRole('dialog', { name: 'Secret roll' })).toBeInTheDocument();
  // The "not set" card closed, the saves card is the shown one: seen there, it does not come back.
  cards({ e1: refused, e2: saves });
  act(() => useCombatEvents.getState().close('e1'));
  cards({});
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

it('loads the saved rolls again for their window and takes the typed formula along', () => {
  foot();
  calculator();
  type('Dice expression', ' 3d8+1 ');
  saved.load.mockClear();
  fireEvent.click(screen.getByRole('combobox', { name: 'Saved rolls' }));
  fireEvent.click(screen.getByRole('option', { name: 'Manage rolls' }));
  expect(saved.load).toHaveBeenCalledTimes(1);
  expect(within(screen.getByRole('dialog', { name: 'Saved rolls' })).getByRole('textbox', { name: 'Formula' })).toHaveValue('3d8+1');
});

it('shows each saved roll with its symbol, its name and its term', () => {
  foot();
  calculator();
  fireEvent.click(screen.getByRole('combobox', { name: 'Saved rolls' }));
  const option = (name: RegExp) => screen.getByRole('option', { name });
  // A weapon by its name, and the die of its dice where the name says nothing.
  expect(option(/^Longsword/).querySelector('[data-symbol]')).not.toBeNull();
  expect(option(/^Weather/).querySelector('[data-die="20"]')).not.toBeNull();
  expect(option(/^Ability score/).querySelector('[data-die="6"]')).not.toBeNull();
  expect(option(/^Longsword/).querySelector('[data-dice-term]')).toHaveTextContent('1d20 + 5');
  expect(option(/^Weather/)).toHaveTextContent('Sky');
  expect(option(/^Manage rolls/).querySelector('[data-dice-term]')).toBeNull();
});
