/**
 * Combat events in the sheet's roll log (Mistwarden, 2026-12-19): it draws an event as one entry with its rolls in it, each viewer from the
 * copy they were sent (pages/dev/eventSample.ts, by hand after the server's projectCombatEvent); every other roll stays the entry it was.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DiceRolledEvent } from '@/types';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

import EventEntry, { EventTargets } from '../EventLog';
import { combatColumns } from '@/utils/combatEventRows';
import { PlayRollLog } from '@/components/character/play/PlayRollLog';
import { SAMPLE_VIEWERS, sampleEvents, sampleRolls, type SampleViewer } from '@/pages/dev/eventSample';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';

beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: () => undefined, configurable: true }); });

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

async function sheetLog(viewer: SampleViewer) {
  const entries = sampleRolls(viewer).map((roll) => ({ key: roll.id!, kind: 'roll' as const, roll }));
  render(<PlayRollLog entries={entries} events={sampleEvents(viewer)} viewerIsGm={viewer === 'gm'} userId="me" where="Here." />);
  fireEvent.click(screen.getByRole('button', { name: /roll log/i }));
  return screen.getByRole('log');
}
describe('the sheet\'s log, open', () => {
  it.each(SAMPLE_VIEWERS)('shows the %s each event once, in its place between the ordinary rolls', async (viewer) => {
    expect(entriesOf(await sheetLog(viewer))).toEqual(ORDER);
  });

  it('gives the GM the DC, every save, the Armor Class and what each target took', async () => {
    const log = await sheetLog('gm');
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
    const log = await sheetLog('caster');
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
    const log = await sheetLog('target');
    const { head, rows, row } = eventIn(log, 'ev-fire');
    expect(head).toHaveTextContent('DC 15 DEX');
    expect(rows).toHaveLength(2);
    expect(row('odo')).toHaveTextContent('1d20 + 1');
    expect(row('odo').querySelector('[data-consequence="damage"]')).toHaveTextContent('7');
    expect(row('goblin')).toHaveTextContent(/fail$/);
    expect(row('goblin').textContent).not.toMatch(/\d/);
  });

  it('gives an onlooker no DC and no Armor Class, the dice on the table still', async () => {
    const log = await sheetLog('onlooker');
    const { head } = eventIn(log, 'ev-fire');
    expect(head).not.toHaveTextContent('DC');
    expect(head).toHaveTextContent('DEX');
    expect(head).toHaveTextContent(/28$/);
    expect(log.querySelector('[data-ac]')).toBeNull();
  });

  it('draws an attack: its damage in the head, its d20 against the target, a critical written out', async () => {
    const log = await sheetLog('gm');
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
    const { rows } = eventIn(await sheetLog('gm'), 'ev-hold');
    expect(rows.map((r) => r.querySelector('[data-outcome]')!.textContent)).toEqual(['Waiting', 'DM\'s call']);
  });
});

it('keeps the rolls of an event it does not have as ordinary rolls', () => {
  const rolls = sampleRolls('gm');
  render(<PlayRollLog entries={rolls.map((roll) => ({ key: roll.id!, kind: 'roll', roll }))} events={{}} viewerIsGm userId="me" where="Here." />);
  fireEvent.click(screen.getByRole('button', { name: /roll log/i }));
  const log = screen.getByRole('log');
  expect(entriesOf(log)).toHaveLength(rolls.length);
  expect(log.querySelector('[data-combat-event]')).toBeNull();
});

describe('what a row says (r2)', () => {
  it('says "No damage rolled." only where an attack could have rolled damage: every target missed', async () => {
    const log = await sheetLog('gm');
    expect(eventIn(log, 'ev-miss').head).toHaveTextContent('No damage rolled.');
    expect(eventIn(log, 'ev-hold').head).not.toHaveTextContent('No damage rolled');
    expect(eventIn(log, 'ev-hit').head).not.toHaveTextContent('No damage rolled');
  });

  it('keeps every total of a list with events on the result column', async () => {
    const withEvents = await sheetLog('gm');
    const trailing = (log: HTMLElement) => [...log.querySelectorAll<HTMLElement>('[data-dice-card] [data-dice-right] > span')].map((e) => e.className);
    expect(trailing(withEvents).length).toBeGreaterThan(0);
    for (const className of trailing(withEvents)) expect(className).toContain('w-(--roll-result');
    expect(withEvents.firstElementChild).toHaveClass('@container');
  });

  it('leaves an ordinary list as it was: no result column with no event in it, so names keep their width', () => {
    render(<PlayRollLog entries={sampleRolls('gm').filter((r) => !r.combatEventId).map((roll) => ({ key: roll.id!, kind: 'roll', roll }))} events={{}} viewerIsGm userId="me" where="Here." />);
    fireEvent.click(screen.getByRole('button', { name: /roll log/i }));
    const log = screen.getByRole('log');
    const cards = log.querySelectorAll<HTMLElement>('[data-dice-card] [data-dice-right] > span');
    expect(cards.length).toBeGreaterThan(0);
    for (const el of cards) expect(el.className).not.toContain('w-(--roll-result');
    expect(log.firstElementChild).toHaveClass('@container');
  });

  it('writes names lilac in the log and in ink on the DM\'s cards, which share the target rows', () => {
    const event = sampleEvents('gm')['ev-hit'];
    const { container } = render(<><EventEntry event={event} rolls={[]} columns={combatColumns([event])} viewerIsGm form="narrow" /><EventTargets event={event} /></>);
    // The target's name, once in the log's row and once on the card.
    const name = container.querySelector('[data-log-entry="target"] .text-brand-ink')!.textContent!;
    const [inLog, inCard] = screen.getAllByText(name, { selector: '[data-log-entry="target"] span' });
    expect(container.querySelector('[data-log-entry="head"] .text-brand-ink')).not.toBeNull();
    expect(inLog).toHaveClass('text-brand-ink');
    expect(inCard).toHaveClass('text-ink');
    expect(inCard).not.toHaveClass('text-brand-ink');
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

  it('centres an amount with no marks alone: no empty marks line under it', async () => {
    const log = await sheetLog('gm');
    const alone = eventIn(log, 'ev-fire').row('goblin').querySelector('[data-consequence="damage"]')!;
    expect(alone.querySelector('[aria-hidden="true"].h-4')).toBeNull();
    const marked = eventIn(log, 'ev-fire').row('imp').querySelector('[data-consequence="damage"]')!;
    expect(marked.querySelectorAll('[data-mark]')).toHaveLength(2);
  });
});

describe('a cast with neither an attack nor a save', () => {
  const plain = (more: Partial<CombatEventSent>): CombatEventSent => ({
    id: 'p1', kind: 'cast', stage: 'applied', groupId: null, actor: { tokenId: 'maren', mapId: 'm1', name: 'Maren' }, against: null, targets: [], round: 1, turn: null, secret: false, createdAt: '2026-12-19T10:00:00.000Z', ...more,
  });
  const draw = (event: CombatEventSent, form: 'narrow' | 'wide', viewerIsGm = true) => {
    cleanup();
    render(<EventEntry event={event} rolls={[]} columns={combatColumns([event])} viewerIsGm={viewerIsGm} form={form} />);
    return [...document.querySelectorAll('[data-log-entry]')].map((el) => el.textContent);
  };
  it.each(['narrow', 'wide'] as const)('is a plain line, never a save or an attack (%s)', (form) => {
    const orc = { tokenId: 'orc', mapId: 'm1', name: 'Orc' };
    const healed = draw(plain({ kind: 'heal', heal: { rollId: 'r', total: 12 }, targets: [{ creature: orc, heal: { applied: true, amount: 5 } }, { creature: { ...orc, tokenId: 'z', name: 'Zombie' }, heal: { applied: false, amount: 12, withheld: 'undead' } }] }), form);
    expect(healed[0]).toMatch(/Maren.*Healing.*Heals 12/);
    expect(healed.slice(1)).toEqual([expect.stringContaining('Orc'), expect.stringContaining('Not healed: undead.')]);
    const masked = draw(plain({ kind: 'effect', actor: { masked: true, name: UNKNOWN_CREATURE }, targets: [{ creature: orc }] }), form);
    expect(masked[0]).toMatch(/Unknown creature.*Effect/);
    const told = draw(plain({ spell: { id: null, name: 'Misty Step', slotLevel: 2 } }), form);
    expect(told).toEqual([expect.stringMatching(/casts.*Misty Step.*2nd level/)]);
    for (const text of [...healed, ...masked, ...told]) expect(text).not.toMatch(/saving throw|attack|DM's call/i);
  });

  it('tells the DM alone that healing did not go on, once the event is applied', () => {
    const lost = plain({ kind: 'heal', heal: { rollId: 'r', total: 12 }, targets: [{ creature: { tokenId: 'orc', mapId: 'm1', name: 'Orc' }, heal: { applied: false, amount: 12 } }] });
    expect(draw(lost, 'narrow')[1]).toContain('Not healed.');
    expect(draw({ ...lost, stage: 'resolved' }, 'narrow')[1]).not.toContain('Not healed');
    expect(draw(lost, 'narrow', false)[1]).not.toContain('Not healed');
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
