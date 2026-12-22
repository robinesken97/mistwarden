/**
 * Combat events in the two dice logs (Mistwarden, 2026-12-19): the Dice tab (newest first in its state) and the sheet's roll log (oldest
 * first) draw an event as one entry with its rolls in it, each viewer from the copy they were sent (pages/dev/eventSample.ts, by hand after
 * the server's projectCombatEvent), live and after a reload; every other roll stays the entry it was.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DiceRolledEvent } from '@/types';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

vi.mock('framer-motion', () => ({
  useReducedMotionConfig: () => false,
  motion: new Proxy({}, { get: () => (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  } }),
  AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
}));
const table = vi.hoisted(() => ({ role: 'GM', history: [] as unknown[], rolled: null as ((roll: unknown) => void) | null, cleared: null as (() => void) | null }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: table.role, campaign: { id: 'campaign-1', status: 'ACTIVE', memberships: [], characters: [] } }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', displayName: 'Me' } }) }));
vi.mock('@/contexts/WebSocketContext', () => {
  const socket = {
    onDiceRolled: (fn: (roll: unknown) => void) => { table.rolled = fn; }, onDiceRolledSecret: vi.fn(), onDiceHistoryCleared: (fn: () => void) => { table.cleared = fn; },
    on: vi.fn(), off: vi.fn(), rollDice: vi.fn(),
  };
  return { useWebSocket: () => ({ socket, status: 'connected', reconnectCount: 0, joinedEpoch: 1 }) };
});
vi.mock('@/services/dice.service', () => ({ getDiceRolls: vi.fn(async () => table.history) }));
vi.mock('@/services/api', () => {
  const client = { listDiceMacros: vi.fn().mockResolvedValue({ macros: [] }) };
  return { api: client, default: client };
});
vi.mock('../../DiceMacroManager', () => ({ default: () => null }));

import DiceRoller from '../../DiceRoller';
import EventEntry from '../EventLog';
import { combatColumns } from '@/utils/combatEventRows';
import { PlayRollLog } from '@/components/character/play/PlayRollLog';
import { SAMPLE_VIEWERS, sampleEvents, sampleRolls, type SampleViewer } from '@/pages/dev/eventSample';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';

beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: () => undefined, configurable: true }); });
beforeEach(() => { table.role = 'GM'; table.history = []; act(() => useCombatEvents.getState().reset()); });

/** The log's entries from the top, oldest first: "event:<id>", or the label of an ordinary roll. */
const entriesOf = (log: HTMLElement) => [...log.querySelectorAll<HTMLElement>('[data-combat-event], [data-dice-card]')]
  .filter((el) => !el.closest('.hidden'))
  .map((el) => (el.dataset.combatEvent ? `event:${el.dataset.combatEvent}` : el.querySelector('b')!.textContent));
const ORDER = ['Perception', 'event:ev-hit', 'event:ev-miss', 'event:ev-fire', 'Athletics', 'event:ev-hold'];
/** An event's head and its rows by target. */
function eventIn(log: HTMLElement, id: string) {
  const entry = [...log.querySelectorAll<HTMLElement>(`[data-combat-event="${id}"]`)].find((el) => !el.closest('.hidden'))!;
  const rows = [...entry.querySelectorAll<HTMLElement>('[data-log-entry="target"]')];
  return { head: entry.querySelector<HTMLElement>('[data-log-entry="head"]')!, rows, row: (key: string) => rows.find((r) => r.dataset.target === key)! };
}

async function diceTab(viewer: SampleViewer) {
  table.role = viewer === 'gm' ? 'GM' : 'PLAYER';
  render(<DiceRoller />);
  const log = screen.getByRole('log', { name: 'Dice rolls' });
  await waitFor(() => expect(log.getAttribute('aria-live')).toBe('polite'));
  return log;
}
/** Live: each roll as it is made, then the events. */
async function liveDiceTab(viewer: SampleViewer) {
  const log = await diceTab(viewer);
  act(() => { for (const roll of sampleRolls(viewer)) table.rolled!(roll); });
  act(() => { for (const event of Object.values(sampleEvents(viewer))) useCombatEvents.getState().eventArrived(event); });
  return log;
}
/** After a reload: the history (newest first) and the events sent again. */
async function reloadedDiceTab(viewer: SampleViewer) {
  table.history = [...sampleRolls(viewer)].reverse();
  act(() => { for (const event of Object.values(sampleEvents(viewer))) useCombatEvents.getState().eventArrived(event); });
  const log = await diceTab(viewer);
  await waitFor(() => expect(log.querySelector('[data-dice-card]')).not.toBeNull());
  return log;
}
async function sheetLog(viewer: SampleViewer) {
  const entries = sampleRolls(viewer).map((roll) => ({ key: roll.id!, kind: 'roll' as const, roll }));
  render(<PlayRollLog entries={entries} events={sampleEvents(viewer)} viewerIsGm={viewer === 'gm'} userId="me" where="Here." />);
  fireEvent.click(screen.getByRole('button', { name: /roll log/i }));
  return screen.getByRole('log');
}
const LOGS = [['the Dice tab, live', liveDiceTab], ['the Dice tab, after a reload', reloadedDiceTab], ['the sheet\'s log', sheetLog]] as const;

describe.each(LOGS)('%s', (_name, open) => {
  it.each(SAMPLE_VIEWERS)('shows the %s each event once, in its place between the ordinary rolls', async (viewer) => {
    expect(entriesOf(await open(viewer))).toEqual(ORDER);
  });

  it('gives the GM the DC, every save, the Armor Class and what each target took', async () => {
    const log = await open('gm');
    const fire = eventIn(log, 'ev-fire');
    expect(fire.head).toHaveTextContent('Ilse');
    expect(fire.head).toHaveTextContent('casts Fireball 3rd level');
    expect(fire.head).toHaveTextContent('DC 15 DEX');
    expect(fire.head).toHaveTextContent('8d6');
    expect(fire.head).toHaveTextContent(/28$/);
    expect(fire.rows).toHaveLength(3);
    // The GM's own name for a creature the table knows by another.
    expect(fire.row('goblin')).toHaveTextContent(/^Skarn \(hidden\)/);
    expect(fire.row('goblin')).toHaveTextContent('1d20 + 2');
    expect(within(fire.row('goblin')).getByText('fail')).toBeTruthy();
    expect(fire.row('goblin').querySelector('[data-consequence="damage"]')).toHaveTextContent('28');
    expect([...fire.row('imp').querySelectorAll('[data-mark]')].map((m) => m.getAttribute('data-mark'))).toEqual(['half', 'immunity']);
    expect(eventIn(log, 'ev-hit').head).toHaveTextContent('AC 15');
  });

  it('gives the caster the DC of their cast and the unseen creature by its placeholder, with its outcome alone', async () => {
    const log = await open('caster');
    const { head, rows, row } = eventIn(log, 'ev-fire');
    expect(head).toHaveTextContent('DC 15 DEX');
    expect(rows).toHaveLength(3);
    const unseen = row('masked:1');
    expect(unseen).toHaveTextContent(UNKNOWN_CREATURE);
    expect(unseen.querySelector('[data-outcome]')).toHaveTextContent('success');
    expect(unseen.textContent).not.toMatch(/\d/);
    expect(log).not.toHaveTextContent('Imp');
  });

  it('gives the target their own save whole and an NPC\'s outcome with no number', async () => {
    const log = await open('target');
    const { head, rows, row } = eventIn(log, 'ev-fire');
    expect(head).toHaveTextContent('DC 15 DEX');
    expect(rows).toHaveLength(2);
    expect(row('odo')).toHaveTextContent('1d20 + 1');
    expect(row('odo').querySelector('[data-consequence="damage"]')).toHaveTextContent('7');
    expect(row('goblin')).toHaveTextContent(/fail$/);
    expect(row('goblin').textContent).not.toMatch(/\d/);
  });

  it('gives an onlooker no DC and no Armor Class, the dice on the table still', async () => {
    const log = await open('onlooker');
    const { head } = eventIn(log, 'ev-fire');
    expect(head).not.toHaveTextContent('DC');
    expect(head).toHaveTextContent('DEX');
    expect(head).toHaveTextContent(/28$/);
    expect(log.querySelector('[data-ac]')).toBeNull();
  });

  it('draws an attack: its damage in the head, its d20 against the target, a critical written out', async () => {
    const log = await open('gm');
    const hit = eventIn(log, 'ev-hit');
    expect(hit.head).toHaveTextContent(/Brann.*makes an attack.*1d8Slashing \+ 3/);
    expect(hit.row('goblin').querySelector('[data-dice-mode]')).toHaveAttribute('data-dice-mode', 'advantage');
    expect(hit.row('goblin').querySelector('[data-die-row]')).toHaveTextContent('179 dropped');
    expect(hit.row('goblin').querySelector('[data-outcome]')).toHaveTextContent('hit');
    const miss = eventIn(log, 'ev-miss');
    expect(miss.head).toHaveTextContent('No damage rolled');
    expect(miss.row('brann').querySelector('[data-outcome="miss"]')).toHaveTextContent('Criticalmiss');
  });

  it('keeps a save that waits apart from one the server left to the DM', async () => {
    const { rows } = eventIn(await open('gm'), 'ev-hold');
    expect(rows.map((r) => r.querySelector('[data-outcome]')!.textContent)).toEqual(['Waiting', 'DM\'s call']);
  });
});

describe('the Dice tab', () => {
  it('turns a waiting save into its result in place, its roll not twice', async () => {
    const waiting: CombatEventSent = { ...sampleEvents('target')['ev-fire'], stage: 'rolled', targets: [{ creature: { tokenId: 'odo', mapId: 'm1', name: 'Odo' }, pending: true }] };
    const log = await diceTab('target');
    act(() => useCombatEvents.getState().eventArrived(waiting));
    expect(eventIn(log, 'ev-fire').row('odo')).toHaveTextContent('Waiting');
    act(() => table.rolled!(sampleRolls('target').find((r) => r.id === 'r-odo')!));
    act(() => useCombatEvents.getState().eventArrived(sampleEvents('target')['ev-fire']));
    expect(entriesOf(log)).toEqual(['event:ev-fire']);
    expect(eventIn(log, 'ev-fire').row('odo')).toHaveTextContent('success');
  });

  it('keeps the rolls of an event it does not have as ordinary rolls', async () => {
    const log = await diceTab('gm');
    act(() => { for (const roll of sampleRolls('gm')) table.rolled!(roll); });
    expect(entriesOf(log)).toHaveLength(sampleRolls('gm').length);
    expect(log.querySelector('[data-combat-event]')).toBeNull();
  });

  it('leaves a secret event out with the secret rolls, and an event out once the history is cleared', async () => {
    const secret = { ...sampleEvents('gm')['ev-hold'], id: 'ev-secret', secret: true };
    const log = await diceTab('gm');
    act(() => { useCombatEvents.getState().eventArrived(secret); useCombatEvents.getState().eventArrived(sampleEvents('gm')['ev-hit']); });
    expect(entriesOf(log)).toEqual(['event:ev-hit', 'event:ev-secret']);
    expect(within(eventIn(log, 'ev-secret').head).getByText('Secret')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Secret' }));
    expect(entriesOf(log)).toEqual(['event:ev-hit']);
    act(() => table.cleared!());
    expect(entriesOf(log)).toEqual([]);
    expect(log).toHaveTextContent('No rolls yet');
  });
});

describe('what a row says (r2)', () => {
  it('says "No damage rolled." only where an attack could have rolled damage: every target missed', async () => {
    const log = await liveDiceTab('gm');
    expect(eventIn(log, 'ev-miss').head).toHaveTextContent('No damage rolled.');
    expect(eventIn(log, 'ev-hold').head).not.toHaveTextContent('No damage rolled');
    expect(eventIn(log, 'ev-hit').head).not.toHaveTextContent('No damage rolled');
  });

  // jsdom lays nothing out: what holds the one middle is one column width, taken by cards and events alike, and nothing that shifts either.
  it("puts the cards' numbers and words and the events' column on one middle", async () => {
    const log = await liveDiceTab('gm');
    const list = log.querySelector<HTMLElement>('[data-roll-log]')!;
    expect(list.style.getPropertyValue('--log-column')).toBe('5.0625rem');
    expect(list.className).toContain('[&_.row-trail]:[--roll-result:var(--log-column)]');
    expect(list.className).not.toMatch(/translate|-mr-/);
    const figures = [...log.querySelectorAll('[data-dice-card] [data-figure]')];
    expect(figures.length, 'figures').toBeGreaterThan(0);
    for (const figure of figures) expect(figure.className).toContain('w-(--log-column');
    const columns = [...log.querySelectorAll('[data-combat-event] .row-trail > span')];
    expect(columns.length, 'columns').toBeGreaterThan(0);
    for (const column of columns) expect(column.className).toContain('w-[var(--roll-result');
    expect(log.firstElementChild).toHaveClass('@container');
  });

  it('draws the attack\'s d20, total and outcome in the head, the damage in the target\'s row, with attackInHead', () => {
    const event = sampleEvents('gm')['ev-hit'];
    const rolls = sampleRolls('gm').filter((r) => r.combatEventId === 'ev-hit');
    const columns = combatColumns([event]);
    const { container, rerender } = render(<EventEntry event={event} rolls={rolls} columns={columns} viewerIsGm form="narrow" />);
    const row = () => container.querySelector<HTMLElement>('[data-log-entry="target"]')!;
    const head = () => container.querySelector<HTMLElement>('[data-log-entry="head"]')!;
    expect(row().querySelector('[data-outcome]')).not.toBeNull();
    expect(head().querySelector('[data-outcome]')).toBeNull();
    rerender(<EventEntry event={event} rolls={rolls} columns={columns} viewerIsGm form="narrow" attackInHead />);
    expect(head().querySelector('[data-outcome="hit"]')).not.toBeNull();
    expect(head()).toHaveTextContent('1d20 + 5');
    expect(head()).toHaveTextContent('22');
    expect(row().querySelector('[data-outcome]')).toBeNull();
    expect(row().querySelector('[data-consequence="damage"]')).toHaveTextContent('8');
    expect(row()).not.toHaveTextContent('1d20');
  });

  it('leaves the target row of a missed attack out with attackInHead: it would be a bare name', () => {
    const event = sampleEvents('gm')['ev-miss'];
    const rolls = sampleRolls('gm').filter((r) => r.combatEventId === 'ev-miss');
    const { container } = render(<EventEntry event={event} rolls={rolls} columns={combatColumns([event])} viewerIsGm form="narrow" attackInHead />);
    expect(container.querySelector('[data-log-entry="head"] [data-outcome]')).not.toBeNull();
    expect(container.querySelector('[data-log-entry="target"]')).toBeNull();
  });

  it('keeps the parts directly on their line where the line tells the time: a wrapper around them took their layout', () => {
    const event = sampleEvents('gm')['ev-fire'];
    const { container } = render(<EventEntry event={event} rolls={sampleRolls('gm')} columns={combatColumns([event])} viewerIsGm form="narrow" time={false} timeTip />);
    const line = container.querySelector('.row-line')!;
    expect(line.firstElementChild).toHaveClass('library-row-parts');
    expect(line.firstElementChild!.firstElementChild!.firstElementChild).toHaveClass('block!');
    // The bubble hangs below: the line lies over the next one, and a head with no row under it clips nothing.
    expect(line).toHaveClass('relative', 'z-10');
  });

  it('writes a cast\'s level on the second head line where it does not fit beside the spell', () => {
    const event = sampleEvents('gm')['ev-fire'];
    const levels = (deed: number) => {
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => deed });
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 200 });
      try {
        const { container, unmount } = render(<EventEntry event={event} rolls={sampleRolls('gm')} columns={combatColumns([event])} viewerIsGm form="narrow" />);
        const [first, second] = container.querySelectorAll<HTMLElement>('[data-log-entry="head"] .row-line');
        const shown = [first.querySelector<HTMLElement>('[data-level]')!.hidden, second.textContent!.includes('3rd level')];
        unmount();
        return shown;
      } finally {
        delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
        delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      }
    };
    expect(levels(150)).toEqual([false, false]);
    expect(levels(250)).toEqual([true, true]);
  });

  it('clips the group line at a head only where a row follows', () => {
    const event = sampleEvents('gm')['ev-fire'];
    const head = (e: typeof event) => render(<EventEntry event={e} rolls={sampleRolls('gm')} columns={combatColumns([e])} viewerIsGm form="narrow" time={false} />).container.querySelector('[data-log-entry="head"]')!;
    expect(head(event)).toHaveClass('overflow-clip');
    expect(head({ ...event, targets: [] })).not.toHaveClass('overflow-clip');
  });

  it('centres an amount with no marks alone: no empty marks line under it', async () => {
    const log = await liveDiceTab('gm');
    const alone = eventIn(log, 'ev-fire').row('goblin').querySelector('[data-consequence="damage"]')!;
    expect(alone.querySelector('[aria-hidden="true"].h-4')).toBeNull();
    const marked = eventIn(log, 'ev-fire').row('imp').querySelector('[data-consequence="damage"]')!;
    expect(marked.querySelectorAll('[data-mark]')).toHaveLength(2);
  });
});

describe('the GM\'s eye', () => {
  it('leaves an NPC\'s secret save as its outcome alone, no die, no total, no formula, as an onlooker reads it', async () => {
    const log = await liveDiceTab('gm');
    const fire = () => eventIn(log, 'ev-fire');
    // On: the GM's own copy of the roll, whole.
    expect(fire().row('goblin')).toHaveTextContent('9');
    expect(fire().row('goblin')).toHaveTextContent('11');
    expect(fire().row('goblin')).toHaveTextContent('1d20 + 2');
    fireEvent.click(screen.getByRole('button', { name: /secret/i }));
    for (const key of ['goblin', 'imp']) {
      const row = fire().row(key);
      expect(row.querySelector('[data-outcome]')).not.toBeNull();
      expect(row.querySelector('[data-die-row]')).toBeNull();
      expect(row.textContent).not.toContain('1d20');
      expect(row.querySelector('.font-extrabold')).toBeNull(); // the total's figure
    }
    // The bare die-face box (the d20's face, 9 and 15) is gone with the rest.
    expect(fire().row('goblin').textContent).not.toMatch(/(^|\D)9(\D|$)/);
    expect(fire().row('imp').textContent).not.toMatch(/(^|\D)15(\D|$)/);
    // A player character's save is no secret roll: it stays.
    expect(fire().row('odo')).toHaveTextContent('17');
    // The row's total no longer widens a column either: the list's totals are what it still shows.
    fireEvent.click(screen.getByRole('button', { name: /secret/i }));
    expect(fire().row('goblin')).toHaveTextContent('11');
  });
});

describe('the sheet\'s log', () => {
  const show = (entries: DiceRolledEvent[], event: CombatEventSent, viewerIsGm: boolean) => render(
    <PlayRollLog entries={entries.map((roll) => ({ key: roll.id!, kind: 'roll', roll }))} events={{ [event.id]: event }} viewerIsGm={viewerIsGm} userId="me" where="Here." />,
  );

  it('names the newest event on the closed bar, with its damage', () => {
    show(sampleRolls('gm').filter((r) => r.combatEventId === 'ev-fire'), sampleEvents('gm')['ev-fire'], true);
    expect(screen.getByRole('button', { name: /roll log/i })).toHaveTextContent('casts Fireball28');
  });

  it("names the newest event's actor on the closed bar unless it is the sheet's", () => {
    const event = sampleEvents('gm')['ev-fire'];
    const bar = (sheetName: string) => render(<PlayRollLog entries={[]} events={{ [event.id]: event }} viewerIsGm userId="me" sheetName={sheetName} where="Here." />).container.querySelector('button');
    expect(bar('Somebody Else')).toHaveTextContent(`${event.actor!.name} casts Fireball28`);
    cleanup();
    expect(bar(event.actor!.name!)?.textContent).toBe('Roll logcasts Fireball28');
  });

  const openLog = () => fireEvent.click(screen.getByRole('button', { name: /roll log/i }));
  const rowOf = (key: string) => document.querySelector<HTMLElement>(`[data-log-entry="target"][data-target="${key}"]`)!;

  it('leaves a roll of an event that this log does not hold (a secret one) as its outcome alone, on a GM\'s sheet', () => {
    show([], sampleEvents('gm')['ev-fire'], true);
    openLog();
    for (const key of ['goblin', 'imp']) {
      expect(rowOf(key).querySelector('[data-outcome]')).not.toBeNull();
      expect(rowOf(key).textContent).not.toContain('1d20');
    }
  });

  it('keeps a roll the log holds, and a player\'s public one, whole', () => {
    const fire = sampleRolls('gm').filter((r) => r.combatEventId === 'ev-fire');
    show(fire, sampleEvents('gm')['ev-fire'], true);
    openLog();
    expect(rowOf('goblin')).toHaveTextContent('1d20 + 2');
  });

  it('strips a roll the server marks secret, for any viewer, when the log does not hold it', () => {
    const event = sampleEvents('gm')['ev-fire'];
    const marked: CombatEventSent = { ...event, targets: event.targets.map((t) => ('tokenId' in t.creature && t.creature.tokenId === 'odo' && t.roll ? { ...t, roll: { ...t.roll, secret: true } as typeof t.roll } : t)) };
    show([], marked, false);
    openLog();
    expect(rowOf('odo').textContent).not.toContain('1d20');
  });

  it('keeps a secret event off a GM\'s open page as it does the secret rolls, not off its actor\'s', () => {
    const secret = { ...sampleEvents('gm')['ev-fire'], secret: true };
    const { unmount } = show([], secret, true);
    expect(screen.getByRole('button', { name: /roll log/i })).toHaveTextContent('No rolls yet');
    unmount();
    show([], secret, false);
    expect(screen.getByRole('button', { name: /roll log/i })).toHaveTextContent('casts Fireball');
  });
});
