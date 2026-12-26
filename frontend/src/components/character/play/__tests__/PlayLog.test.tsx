/**
 * The play page's log: the closed bar, and under it the table's log with what the page rolled and wrote (playLogBlocks has the shapes).
 */

import { beforeAll, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlayLog } from '../PlayLog';
import { lineText } from '@/utils/logLine';
import { rollDice } from '@/utils/dice-parser';
import { castText } from '@/utils/sheetMechanics';
import { CampaignRole, type DiceRolledEvent } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import type { PlayLogEntry } from '../usePlayRolls';

beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: () => undefined, configurable: true }); });

const roll: DiceRolledEvent = {
  id: 'r1', userId: 'me', userName: 'Ilse', characterName: 'Tamsin', expression: '1d20+3', result: 17, purpose: 'Initiative', timestamp: new Date().toISOString(),
  breakdown: { expression: '1d20+3', total: 17, formula: '', rolls: [{ type: 'dice', notation: '1d20', sides: 20, count: 1, results: [14] }, { type: 'modifier', value: 3 }] },
} as unknown as DiceRolledEvent;

const line = (key: string, text: string): PlayLogEntry => ({ key, kind: 'line', who: 'Tamsin', text: `Tamsin ${text}`, timestamp: new Date().toISOString() });

async function open(entries: PlayLogEntry[]) {
  render(<PlayLog entries={entries} userId="me" viewerIsGm where="Rolls stay here." />);
  await userEvent.click(screen.getByRole('button', { name: /roll log/i }));
  return screen.getByRole('log', { name: 'Rolls and casts' });
}

const entry = (log: HTMLElement, key: string) => log.querySelector<HTMLElement>(`[data-log-entry="${key}"]`)!;
const nameOf = (el: HTMLElement) => el.querySelector('[data-log-name]')?.textContent;
const total = (el: HTMLElement) => el.querySelector('[data-log-figure]')?.textContent;

it('says who rolled what, with its dice and total, and no round head', async () => {
  const log = await open([{ key: 'r1', kind: 'roll', roll }]);
  expect(within(log).getByRole('heading', { level: 4 })).toHaveTextContent('Tamsin');
  expect(entry(log, 'r1')).toHaveTextContent('Initiative');
  expect(total(entry(log, 'r1'))).toBe('17');
  expect(log.querySelector('h3')).toBeNull();
});

it('opens a roll to the table\'s ledger with the die that was rolled', async () => {
  const breakdown = rollDice('1d20+3');
  const log = await open([{ key: 'r2', kind: 'roll', roll: { ...roll, id: 'r2', result: breakdown.total, breakdown } }]);
  await userEvent.click(within(entry(log, 'r2')).getByRole('button', { expanded: false }));
  expect(entry(log, 'r2').querySelector('[data-log-formula]')!.textContent!.replace(/\s/g, '')).toContain(`${breakdown.total - 3}+3=${breakdown.total}`);
});

it('keeps a cast\'s name, level, dice and total', async () => {
  const log = await open([line('l1', lineText('casts', 'Fireball', '3rd level', '8d6 = 27'))]);
  const cast = entry(log, 'l1');
  expect(nameOf(cast)).toBe('Fireball');
  expect(cast).toHaveTextContent('3rd level');
  expect(cast.querySelector('[data-dice-term]')).toHaveTextContent('8d6');
  expect(total(cast)).toBe('27');
  expect(cast).not.toHaveTextContent('8d6 = 27');
});

it('reads the sheet\'s own cast lines: a level alone is the slot, a ritual is worded as the table words it', async () => {
  const log = await open([
    line('c0', castText('Fireball', { level: 4 }, '9d6 = 31')),
    line('c2', castText('Detect Magic', 'ritual')),
    line('c3', castText('Hellish Rebuke', { source: 'Infernal Legacy', level: 2 })),
  ]);
  expect(entry(log, 'c0')).toHaveTextContent('4th level');
  // A cast without dice is a row too (log-a6's Misty Step): the name, "Cast" and what else the line says.
  expect(nameOf(entry(log, 'c2'))).toBe('Detect Magic');
  expect(entry(log, 'c2')).toHaveTextContent('Ritual');
  expect(entry(log, 'c3')).toHaveTextContent('2nd level');
  expect(entry(log, 'c3')).toHaveTextContent('Infernal Legacy');
});

it('keeps a line without a roll as a system line, with no total', async () => {
  const log = await open([line('n1', lineText('regains', '5 HP', 'Second Wind'))]);
  expect(entry(log, 'n1')).toBeNull();
  expect(log).toHaveTextContent('Tamsin regains 5 HP (Second Wind).');
  expect(log.querySelector('[data-log-figure]')).toBeNull();
});

it('keeps a name that holds an equals sign or a middle dot whole', async () => {
  const log = await open([
    line('e1', lineText('casts', 'Rod = Power', '2nd level', '1d6 = 4')),
    line('d1', lineText('uses', 'Orb · Lesser', '3 of 5 charges left', '1d4 = 2')),
  ]);
  expect(nameOf(entry(log, 'e1'))).toBe('Rod = Power');
  expect(total(entry(log, 'e1'))).toBe('4');
  expect(nameOf(entry(log, 'd1'))).toBe('Orb · Lesser');
  expect(total(entry(log, 'd1'))).toBe('2');
});

it('shows a three-figure total of a long line and its second roll', async () => {
  const log = await open([line('t1', lineText('casts', 'Meteor Swarm of the Unreasonably Long Name', '9th level', '40d6 = 140 · heals 3d8+12 = 25'))]);
  expect([...log.querySelectorAll('[data-log-figure]')].map((e) => e.textContent)).toEqual(['140', '25']);
});

const bar = (given: Partial<DiceRolledEvent>) => {
  render(<PlayLog entries={[{ key: 'r1', kind: 'roll', roll: { ...roll, ...given } }]} userId="me" sheetName="Tamsin" where="Here." />);
  return screen.getByRole('button', { name: /roll log/i });
};

it.each([
  ['another creature\'s roll', { userId: 'dm', userName: 'Arlo', characterName: 'Hooded Stranger' }, 'Roll logHooded Stranger Initiative17'],
  ['the viewer\'s own roll for another creature', { characterName: 'Goblin' }, 'Roll logGoblin Initiative17'],
  ['the GM\'s copy of a hidden creature\'s', { userId: 'dm', characterName: 'Unknown creature', realName: 'Night Hag' }, 'Roll logNight Hag Initiative17'],
  ['another person\'s roll without a creature', { userId: 'tomas', userName: 'Tomas', characterName: null }, 'Roll logTomas Initiative17'],
])('names %s on the closed bar', (_what, given, read) => {
  expect(bar(given)).toHaveTextContent(read);
});

it.each([
  ['the sheet\'s own roll', {}],
  ['a roll another person made for the sheet', { userId: 'dm', userName: 'Arlo' }],
  ['the viewer\'s own roll without a creature', { characterName: null }],
])('puts no name before %s on the closed bar', (_what, given) => {
  expect(bar(given).textContent).toBe('Roll logInitiative17');
});

it('names who rolled, muted and short, when it is not the sheet\'s owner, and only then', async () => {
  const by = (key: string, given: Partial<DiceRolledEvent>): PlayLogEntry => ({ key, kind: 'roll', roll: { ...roll, id: key, ...given } });
  render(<PlayLog entries={[by('o', { userId: 'tomas', userName: 'Tomas', characterName: 'Brann' }), by('d', { userId: 'dm', userName: 'Arlo' }), by('m', {})]} userId="me" viewerIsGm ownerId="me" gmUserIds={new Set(['dm'])} where="Here." />);
  await userEvent.click(screen.getByRole('button', { name: /roll log/i }));
  const log = screen.getByRole('log');
  const head = (key: string) => entry(log, key).closest('[data-log-group]')!.querySelector('header')!;
  expect(head('o').querySelector('[data-log-by]')).toHaveTextContent(/^Tomas$/);
  expect(head('o')).toHaveTextContent('(rolled by Tomas)');
  expect(head('d').querySelector('[data-log-by]')).toHaveTextContent(new RegExp(`^${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}$`));
  expect(head('d')).not.toHaveTextContent('Arlo');
  expect(head('m').querySelector('[data-log-by]')).toBeNull();
  expect(head('m')).toHaveTextContent('(you rolled)');
  expect(head('m')).not.toHaveTextContent('Ilse');
});

it('says the shared empty line before anything is rolled, and clears only a log that has something', async () => {
  render(<PlayLog entries={[]} userId="me" where="Here." onClear={() => undefined} />);
  await userEvent.click(screen.getByRole('button', { name: /roll log/i }));
  expect(screen.getByRole('log')).toHaveTextContent('No messages yet.');
  expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
});

it('sets the last line\'s rolls apart with a hairline on the closed bar, no middle dot', () => {
  render(<PlayLog entries={[line('b1', lineText('casts', 'Orb · Lesser', '9th level', '40d6 = 140 · heals 3d8+1 = 9'))]} userId="me" where="Rolls stay here." />);
  const text = screen.getByRole('button', { name: /roll log/i }).textContent!;
  expect(text).toContain('Orb · Lesser');
  expect(text.replace('Orb · Lesser', '')).not.toContain('·');
  expect(text).toContain('40d6 = 140, heals 3d8+1 = 9');
});
