// Added for Mistwarden on 2026-12-26.
/** Which of the DM's event prompts a moment calls for (utils/eventPrompts.ts), and what a list may hold (validators/eventPrompts.ts). */
import { promptsAfter, type PromptMoment } from '../eventPrompts';
import { EventPromptsSchema, type EventPrompt } from '../../validators/eventPrompts';

const prompt = (when: EventPrompt['when'], more: Partial<EventPrompt> = {}): EventPrompt => ({ id: when, label: when, when, who: 'both', on: true, ...(when === 'bigHit' && { amount: 10 }), ...more });
const ALL = (['half', 'zero', 'critical', 'bigHit', 'turnEnd'] as const).map((when) => prompt(when));
const hit = (before: number, after: number, more: Partial<Extract<PromptMoment, { kind: 'hitPoints' }>> = {}): PromptMoment =>
  ({ kind: 'hitPoints', who: 'character', before, after, max: 31, damage: Math.max(0, before - after), critical: false, ...more });
const labels = (moment: PromptMoment, list = ALL) => promptsAfter(list, moment).map((p) => p.label);

it.each([
  ['18 to 15: at half, rounded down', 18, 15, ['half']],
  ['15 to 9: below it already', 15, 9, []],
  ['healed from 9 to 20', 9, 20, []],
  ['20 to 12: below it again', 20, 12, ['half']],
  ['18 to 0: both', 18, 0, ['half', 'zero']],
])('half of 31, %s', (_name, before, after, called) => {
  // Without the damage, so that a big hit does not count here.
  expect(labels(hit(before, after, { damage: 0 }))).toEqual(called);
});

it('calls for zero as 0 is reached, below it too, and not again at 0', () => {
  expect(labels(hit(5, 0))).toEqual(['zero']);
  expect(labels(hit(5, -3))).toEqual(['zero']);
  expect(labels(hit(0, 0, { damage: 5 }))).toEqual([]);
});

it('calls for a critical hit, a hit of at least the amount, and the end of a turn', () => {
  expect(labels(hit(31, 30, { critical: true }))).toEqual(['critical']);
  expect([9, 10, 11].map((damage) => labels(hit(31, 25, { damage })))).toEqual([[], ['bigHit'], ['bigHit']]);
  expect(labels({ kind: 'turnEnd', who: 'creature' })).toEqual(['turnEnd']);
});

it('asks whom an entry is for, and leaves out one switched off', () => {
  const list = [prompt('zero', { label: 'pc', who: 'characters' }), prompt('zero', { label: 'npc', who: 'creatures' }), prompt('zero', { label: 'all' }), prompt('zero', { label: 'off', on: false })];
  expect(labels(hit(5, 0), list)).toEqual(['pc', 'all']);
  expect(labels(hit(5, 0, { who: 'creature' }), list)).toEqual(['npc', 'all']);
});

it('takes a list of at most ten, an amount for a big hit alone, and no id twice', () => {
  const entry = { label: 'A', when: 'half', who: 'both', on: true };
  const ok = (...prompts: object[]) => EventPromptsSchema.safeParse({ prompts }).success;
  expect(ok(...Array(10).fill(entry))).toBe(true);
  expect(ok(...Array(11).fill(entry))).toBe(false);
  expect(ok({ ...entry, when: 'bigHit' })).toBe(false);
  expect(ok({ ...entry, amount: 5 })).toBe(false);
  expect(ok({ ...entry, id: 'x' }, { ...entry, id: 'x' })).toBe(false);
  expect(ok({ ...entry, label: ' ' })).toBe(false);
  expect(ok({ ...entry, label: 'x'.repeat(81) })).toBe(false);
  expect(ok({ ...entry, note: 'x'.repeat(501) })).toBe(false);
  expect(ok({ ...entry, save: { ability: 'luck' } })).toBe(false);
});
