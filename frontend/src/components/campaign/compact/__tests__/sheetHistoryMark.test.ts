/**
 * The mark on the history entry a sheet or dialog holds. It was named
 * cozyvttSheet before the rename; a tab open across the upgrade still has
 * entries marked so, and Back must still close what they hold.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { onSheetEntry } from '../sheetHistory';

afterEach(() => window.history.replaceState(null, ''));

describe('a marked history entry', () => {
  it.each([
    ['the mark', { mistwardenSheet: true }, true],
    ["the mark's old name", { cozyvttSheet: true }, true],
    ['no mark', { page: 1 }, false],
  ])('is one with %s', (_what, state, marked) => {
    window.history.replaceState(state, '');
    expect(onSheetEntry()).toBe(marked);
  });
});
