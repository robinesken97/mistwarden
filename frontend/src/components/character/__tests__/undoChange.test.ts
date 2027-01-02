// Added for Mistwarden on 2027-01-02.
/** The undo of a change called with nothing but a way to save: it asks by its answer, and its own question is the yes. */
import { expect, it, vi } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { undoChange, type UndoAsked } from '../changeOrigin/undoChange';

type Sheet = FifthEditionCharacterData;
const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }]));
const before = { class: 'Fighter', level: 1, stats, hp: { maximum: 12, current: 12, temporary: 0 }, inventory: [] } as unknown as Sheet;
const after = { ...before, class: 'Wizard' } as Sheet;

it('asks without saving where something was changed since, and goes back with that question as the yes', async () => {
  let stored = { ...after, backstory: 'Born at sea.' } as Sheet;
  const save = vi.fn(async (change: (sheet: Sheet) => Sheet) => { stored = change(stored); });
  const { ask } = await undoChange(save, { before, after }) as { ask: UndoAsked };
  expect(ask).toMatchObject({ parts: ['Backstory'], gear: false, traded: false });
  expect(stored.class).toBe('Wizard');
  expect(await undoChange(save, { before, after }, ask)).toEqual({ gear: false, kept: [] });
  expect(stored).toEqual(before);
});

it('throws what the save throws', async () => {
  await expect(undoChange(async () => { throw new Error('Network Error'); }, { before, after })).rejects.toThrow('Network Error');
});
