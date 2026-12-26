/**
 * Combat events (Mistwarden, 2026-12-19): the play page's log hands the table's log each event once, its rolls in it, each viewer from the
 * copy they were sent (pages/dev/eventSample.ts, by hand after the server's projectCombatEvent); every other roll stays the entry it was.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DiceRolledEvent } from '@/types';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

import { PlayLog } from '@/components/character/play/PlayLog';
import { EventTargets } from '../EventLog';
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

  const logRow = (event: string, key: string) => document.querySelector<HTMLElement>(`[data-log-row="event:${event}:${key}"]`)!;
  const fireRows = () => [...document.querySelectorAll<HTMLElement>('[data-log-row^="event:ev-fire:"]')].map((row) => row.dataset.logRow!.slice('event:ev-fire:'.length));

  it('writes a target\'s name in ink on the DM\'s cards, which are not the log', () => {
    const { container } = render(<EventTargets event={sampleEvents('gm')['ev-hit']} />);
    const row = container.querySelector('[data-log-entry="target"]')!;
    expect(row.querySelector('.text-brand-ink')).toBeNull();
    expect(row.querySelector('.row-title .text-ink')).not.toBeNull();
  });

  it('gives the GM every save and what each target took, a hidden creature under its own name and marked', () => {
    sheetLog('gm');
    expect(fireRows()).toEqual(['head', 'goblin', 'imp', 'odo']);
    expect(rowOf('goblin')).toHaveTextContent('Skarn (hidden)');
    expect(rowOf('goblin')).toHaveTextContent(/11.*Fail.*28 Fire damage/);
    expect(rowOf('imp')).toHaveTextContent(/Half.*Immune/);
    expect(logRow('ev-hold', 'odo')).toHaveTextContent('Waiting');
    expect(logRow('ev-hold', 'imp')).toHaveTextContent("DM's call");
  });

  it('gives the caster the unseen creature by its placeholder, with its outcome alone, and its name nowhere', () => {
    const log = sheetLog('caster');
    expect(logRow('ev-fire', 'head')).toHaveTextContent('DC 15');
    expect(fireRows()).toEqual(['head', 'goblin', 'masked:1', 'odo']);
    for (const key of ['goblin', 'masked:1']) {
      expect(rowOf(key)).toHaveTextContent(UNKNOWN_CREATURE);
      expect(rowOf(key).textContent).not.toMatch(/\d/);
      expect(d20(key)).toBeNull();
    }
    expect(rowOf('masked:1')).toHaveTextContent('Success');
    expect(log).not.toHaveTextContent(/Skarn|Imp\b/);
  });

  it.each(['target', 'onlooker'] as const)('gives the %s an NPC\'s outcome with no number, a player\'s save whole, and no hidden name', (viewer) => {
    const log = sheetLog(viewer);
    expect(fireRows()).toEqual(['head', 'goblin', 'odo']);
    expect(rowOf('goblin')).toHaveTextContent(UNKNOWN_CREATURE);
    expect(rowOf('goblin')).toHaveTextContent('Fail');
    expect(rowOf('goblin').textContent).not.toMatch(/\d/);
    expect(d20('goblin')).toBeNull();
    expect(rowOf('odo')).toHaveTextContent(/17.*Success.*7 Fire damage/);
    expect(d20('odo')).toHaveAttribute('aria-label', 'd20, rolled 16');
    expect(log).not.toHaveTextContent(/Skarn|Imp\b/);
    expect(log).not.toHaveTextContent('AC 15');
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
