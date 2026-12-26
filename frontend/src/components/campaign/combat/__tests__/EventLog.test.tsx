/**
 * Combat events (Mistwarden, 2026-12-19): the play page's log hands the table's log each event once, its rolls in it, each viewer from the
 * copy they were sent (pages/dev/eventSample.ts, by hand after the server's projectCombatEvent); every other roll stays the entry it was.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DiceRolledEvent } from '@/types';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

import EventEntry from '../EventLog';
import { combatColumns } from '@/utils/combatEventRows';
import { PlayLog } from '@/components/character/play/PlayLog';
import { SAMPLE_VIEWERS, sampleEvents, sampleRolls, type SampleViewer } from '@/pages/dev/eventSample';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';

beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: () => undefined, configurable: true }); });

/** The entries from the top, oldest first: "event:<id>", or the name of an ordinary roll. */
const entriesOf = (log: HTMLElement) => [...log.querySelectorAll<HTMLElement>('[data-log-entry]')]
  .map((el) => (el.dataset.logEntry!.startsWith('event:') ? el.dataset.logEntry : el.querySelector('[data-log-name]')!.textContent));
const ORDER = ['Perception', 'event:ev-hit', 'event:ev-miss', 'event:ev-fire', 'Athletics', 'event:ev-hold'];

const openLog = () => { fireEvent.click(screen.getByRole('button', { name: /roll log/i })); return screen.getByRole('log'); };
const asRolls = (rolls: DiceRolledEvent[]) => rolls.map((roll) => ({ key: roll.id!, kind: 'roll' as const, roll }));
const show = (rolls: DiceRolledEvent[], event: CombatEventSent, viewerIsGm: boolean) =>
  render(<PlayLog entries={asRolls(rolls)} events={{ [event.id]: event }} viewerIsGm={viewerIsGm} userId="me" where="Here." />);
const rowOf = (key: string) => document.querySelector<HTMLElement>(`[data-log-row="event:ev-fire:${key}"]`)!;
const d20 = (key: string) => rowOf(key).querySelector('[data-log-middle] [role="img"]');

describe('the play page\'s log with the table\'s events', () => {
  function sheetLog(viewer: SampleViewer) {
    render(<PlayLog entries={asRolls(sampleRolls(viewer))} events={sampleEvents(viewer)} viewerIsGm={viewer === 'gm'} userId="me" where="Here." />);
    return openLog();
  }

  it.each(SAMPLE_VIEWERS)('shows the %s each event once, in its place between the ordinary rolls', (viewer) => {
    expect(entriesOf(sheetLog(viewer))).toEqual(ORDER);
  });

  it('gives the GM the DC of a cast, an onlooker not', () => {
    expect(sheetLog('gm').querySelector('[data-log-row="event:ev-fire:head"]')).toHaveTextContent('DC 15');
    cleanup();
    expect(sheetLog('onlooker').querySelector('[data-log-row="event:ev-fire:head"]')).not.toHaveTextContent('DC');
  });

  it('keeps the rolls of an event it does not have as ordinary rolls', () => {
    const rolls = sampleRolls('gm');
    render(<PlayLog entries={asRolls(rolls)} events={{}} viewerIsGm userId="me" where="Here." />);
    const log = openLog();
    expect(log.querySelectorAll('[data-log-entry]')).toHaveLength(rolls.length);
    expect(log.querySelector('[data-log-entry^="event:"]')).toBeNull();
  });

  it('names the newest event on the closed bar, with its damage', () => {
    show(sampleRolls('gm').filter((r) => r.combatEventId === 'ev-fire'), sampleEvents('gm')['ev-fire'], true);
    expect(screen.getByRole('button', { name: /roll log/i })).toHaveTextContent('casts Fireball28');
  });

  it("names the newest event's actor on the closed bar unless it is the sheet's", () => {
    const event = sampleEvents('gm')['ev-fire'];
    const bar = (sheetName: string) => render(<PlayLog entries={[]} events={{ [event.id]: event }} viewerIsGm userId="me" sheetName={sheetName} where="Here." />).container.querySelector('button');
    expect(bar('Somebody Else')).toHaveTextContent(`${event.actor!.name} casts Fireball28`);
    cleanup();
    expect(bar(event.actor!.name!)?.textContent).toBe('Roll logcasts Fireball28');
  });

  it('leaves a roll of an event that this log does not hold (a secret one) as its outcome alone, on a GM\'s sheet', () => {
    show([], sampleEvents('gm')['ev-fire'], true);
    openLog();
    for (const key of ['goblin', 'imp']) {
      expect(rowOf(key).querySelector('[data-log-caption]')).toHaveTextContent(/Fail|Success/);
      expect(d20(key)).toBeNull();
    }
  });

  it('keeps a roll the log holds, and a player\'s public one, whole', () => {
    show(sampleRolls('gm').filter((r) => r.combatEventId === 'ev-fire'), sampleEvents('gm')['ev-fire'], true);
    openLog();
    expect(d20('goblin')).not.toBeNull();
  });

  it('strips a roll the server marks secret, for any viewer, when the log does not hold it', () => {
    const event = sampleEvents('gm')['ev-fire'];
    const marked: CombatEventSent = { ...event, targets: event.targets.map((t) => ('tokenId' in t.creature && t.creature.tokenId === 'odo' && t.roll ? { ...t, roll: { ...t.roll, secret: true } as typeof t.roll } : t)) };
    show([], marked, false);
    openLog();
    expect(rowOf('odo')).not.toBeNull();
    expect(d20('odo')).toBeNull();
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

/** An entry of the event component (combat/EventLog) on its own: its head and its rows by target. */
function entry(id: string, attackInHead = false) {
  const event = sampleEvents('gm')[id];
  const rolls = sampleRolls('gm').filter((r) => r.combatEventId === id);
  const { container } = render(<EventEntry event={event} rolls={rolls} columns={combatColumns([event])} viewerIsGm form="narrow" attackInHead={attackInHead} />);
  const row = (key: string) => container.querySelector<HTMLElement>(`[data-log-entry="target"][data-target="${key}"]`)!;
  return { head: container.querySelector<HTMLElement>('[data-log-entry="head"]')!, row };
}

describe('what an event entry says (r2)', () => {
  it('says "No damage rolled." only where an attack could have rolled damage: every target missed', () => {
    expect(entry('ev-miss').head).toHaveTextContent('No damage rolled.');
    cleanup();
    expect(entry('ev-hit').head).not.toHaveTextContent('No damage rolled');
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

  it('centres an amount with no marks alone: no empty marks line under it', () => {
    const { row } = entry('ev-fire');
    expect(row('goblin').querySelector('[data-consequence="damage"] [aria-hidden="true"].h-4')).toBeNull();
    expect(row('imp').querySelectorAll('[data-consequence="damage"] [data-mark]')).toHaveLength(2);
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
