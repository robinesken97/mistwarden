// Added for Mistwarden on 2027-01-01.
// The room finder is the app's own file: what it finds is tested in frontend/src/utils/__tests__/shelterFromWalls.test.ts.
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

it('is the same file as the app\'s', async () => {
  const read = (file: string) => readFile(new URL(file, import.meta.url), 'utf8');
  expect(await read('../src/shelterFromWalls.ts')).toBe(await read('../../frontend/src/utils/shelterFromWalls.ts'));
});
