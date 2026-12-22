/**
 * The play page's roll log: every entry is a card. A roll is the dice panel's own dense DiceResult, a sheet line (a cast, an
 * item used) a card built like it with its total, when the text carries one, at the right.
 */

import { it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { PlayRollLog } from '../PlayRollLog';
import { lineText } from '@/utils/logLine';
import { castText } from '@/utils/sheetMechanics';
import { CampaignRole, type DiceRolledEvent } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import type { PlayLogEntry } from '../usePlayRolls';

vi.mock('framer-motion', () => ({
  useReducedMotionConfig: () => false,
  motion: new Proxy({}, {
    get: () => ({ children, ...rest }: { children?: unknown }) => {
      const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition)$/.test(k)));
      return createElement('div', plain, children as never);
    },
  }),
}));

const roll: DiceRolledEvent = {
  id: 'r1', userId: 'me', userName: 'Ilse', characterName: 'Tamsin', expression: '1d20+3', result: 17, purpose: 'Initiative', timestamp: new Date().toISOString(),
  breakdown: { expression: '1d20+3', total: 17, formula: '', rolls: [{ type: 'dice', notation: '1d20', sides: 20, count: 1, results: [14] }, { type: 'modifier', value: 3 }] },
} as unknown as DiceRolledEvent;

const entries: PlayLogEntry[] = [
  { key: 'r1', kind: 'roll', roll },
  { key: 'l1', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('casts', 'Fireball', '3rd level', '8d6 = 27')}`, timestamp: new Date().toISOString() },
  { key: 'l2', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('regains', '5 HP', 'Second Wind')}`, timestamp: new Date().toISOString() },
];

async function open(list: PlayLogEntry[] = entries, gmUserIds?: ReadonlySet<string>) {
  render(<PlayRollLog entries={list} userId="me" gmUserIds={gmUserIds} where="Rolls stay here." />);
  await userEvent.click(screen.getByRole('button', { name: /roll log/i }));
  return within(screen.getByRole('log'));
}

it('draws a roll as the dice panel\'s dense DiceResult in a framed card', async () => {
  const log = await open();
  const card = log.getAllByRole('listitem')[0];
  expect(card.className).toMatch(/border-hairline/);
  expect(card.querySelector('[data-dice-card]')).not.toBeNull();
  expect(card).toHaveTextContent('Initiative');
  expect(card).toHaveTextContent('17');
});

it('draws a cast as a card with its total at the right and its expression on its own line', async () => {
  const log = await open();
  const card = log.getAllByRole('listitem')[1];
  expect(card.className).toMatch(/border-hairline/);
  expect(card).toHaveTextContent('Tamsin');
  expect(card).toHaveTextContent('casts');
  expect(card.querySelector('b')).toHaveTextContent('Fireball');
  expect(card.querySelector('.row-trail')).toHaveTextContent('27');
  expect(card).toHaveTextContent('8d6');
  expect(card).not.toHaveTextContent('8d6 = 27');
  // The cast head of the dice log (round 13d): the level after the short hairline, glued to the spell's name, no brackets.
  expect(card.querySelector('.row-line')).toHaveTextContent('casts Fireball 3rd level');
  expect(card.querySelector('.row-line')).not.toHaveTextContent('(');
  expect(card.querySelector('.row-line .whitespace-nowrap')).toHaveTextContent('Fireball 3rd level');
});

it('reads the sheet\'s own cast line (castText): the level alone becomes the head\'s level, any other filler stays as written', async () => {
  const log = await open([
    line('c0', castText('Fireball', { level: 4 }, '9d6 = 31')),
    line('c1', castText('Light', null, '1d4 = 3')),
    line('c2', castText('Detect Magic', 'ritual')),
    line('c3', castText('Hellish Rebuke', { source: 'Infernal Legacy', level: 2 })),
  ]);
  const [fireball, light, ritual, rebuke] = log.getAllByRole('listitem');
  expect(fireball.querySelector('.row-line')).toHaveTextContent('casts Fireball 4th level');
  expect(fireball.querySelector('.row-line .whitespace-nowrap')).toHaveTextContent('Fireball 4th level');
  expect(light.querySelector('.row-line')).toHaveTextContent('casts Light');
  expect(ritual.querySelector('.row-line')).toHaveTextContent('casts Detect Magic (ritual, 10 minutes longer)');
  expect(rebuke.querySelector('.row-line')).toHaveTextContent('casts Hellish Rebuke (2nd level, Infernal Legacy)');
});

it('gives a line without a roll no total', async () => {
  const log = await open();
  const card = log.getAllByRole('listitem')[2];
  expect(card).toHaveTextContent('regains');
  expect(card.querySelector('.row-trail')).toBeNull();
});

const line = (key: string, text: string): PlayLogEntry => ({ key, kind: 'line', who: 'Tamsin', text: `Tamsin ${text}`, timestamp: new Date().toISOString() });

it('gives a line without a roll one text line and no expression line', async () => {
  const log = await open([line('n1', lineText('regains', '5 HP', 'Second Wind'))]);
  const card = log.getAllByRole('listitem')[0];
  expect(card.querySelector('.row-trail')).toBeNull();
  expect(card.querySelector('.font-mono')).toBeNull();
  expect(card.querySelector('b')).toHaveTextContent('5 HP');
});

it('keeps a thing whose name holds an equals sign whole, and takes the total after the dot', async () => {
  const log = await open([line('e1', lineText('casts', 'Rod = Power', '2nd level', '1d6 = 4'))]);
  const card = log.getAllByRole('listitem')[0];
  // The cast head sets a name's words in bold apart from its last word (glued to the level): the whole name reads in one line.
  expect(card.querySelector('.row-line')).toHaveTextContent('casts Rod = Power 2nd level');
  expect(card.querySelector('.row-trail')).toHaveTextContent('4');
  expect(card).toHaveTextContent('1d6');
});

it('keeps a thing whose name holds a middle dot whole, with its roll', async () => {
  const log = await open([line('d1', lineText('uses', 'Orb · Lesser', '3 of 5 charges left', '1d4 = 2'))]);
  const card = log.getAllByRole('listitem')[0];
  expect(card.querySelector('b')).toHaveTextContent('Orb · Lesser');
  expect(card.querySelector('.row-trail')).toHaveTextContent('2');
});

it('shows a three-figure total on a long line, and sizes the total column for it', async () => {
  const long = lineText('casts', 'Meteor Swarm of the Unreasonably Long Name', '9th level', '40d6 = 140 · heals 3d8+12 = 25 and a long tail of words that has to wrap inside the card');
  const log = await open([line('t1', long), line('t2', lineText('casts', 'Light', null, '1d4 = 3'))]);
  const cards = log.getAllByRole('listitem');
  expect(cards[0].querySelector('.row-trail')).toHaveTextContent('140');
  expect(cards[0]).toHaveTextContent('40d6');
  expect(cards[1].querySelector('.row-trail')).toHaveTextContent('3');
  expect(cards[0].parentElement?.getAttribute('style')).toMatch(/--roll-widest: "[^"]*\b140\b/);
});

it('names who rolled, muted and short, when it is not the sheet\'s own player, and only then', async () => {
  const log = await open([
    { key: 'a', kind: 'roll', roll: { ...roll, id: 'a', userId: 'tomas', userName: 'Tomas', characterName: 'Brann' } },
    { key: 'c', kind: 'roll', roll: { ...roll, id: 'c', userId: 'dm', userName: 'Arlo' } },
    { key: 'b', kind: 'roll', roll: { ...roll, id: 'b' } },
  ], new Set(['dm']));
  const [other, dm, own] = log.getAllByRole('listitem');
  expect(within(other).getByText('Tomas')).not.toHaveClass('sr-only');
  expect(within(other).getByText('(rolled by Tomas)')).toHaveClass('sr-only');
  expect(within(dm).getByText(CAMPAIGN_ROLE_SHORT[CampaignRole.GM])).not.toHaveClass('sr-only');
  expect(within(dm).queryByText('Arlo')).toBeNull();
  expect(within(own).getByText('(you rolled)')).toHaveClass('sr-only');
  expect(within(own).queryByText('Ilse')).toBeNull();
});

const bar = (given: Partial<DiceRolledEvent>) => {
  render(<PlayRollLog entries={[{ key: 'r1', kind: 'roll', roll: { ...roll, ...given } }]} userId="me" sheetName="Tamsin" where="Here." />);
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
