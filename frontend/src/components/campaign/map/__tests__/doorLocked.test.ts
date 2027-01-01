/** The server's words for a locked door, which a player's tap waits for (useDoorTool): reworded there alone, the menu would never open. */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { DOOR_LOCKED } from '../tools/useDoorTool';

it('is what the server answers', () => {
  const source = readFileSync(resolve(process.cwd(), '../backend/src/services/doorLocks.ts'), 'utf8');
  expect(source).toContain(`export const DOOR_LOCKED = '${DOOR_LOCKED}';`);
});
