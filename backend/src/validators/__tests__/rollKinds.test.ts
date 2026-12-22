// Added for Mistwarden on 2026-12-22.
/** The page reads a roll's kind off its purpose (rollKinds.ts rollKindLabel) and sends it with `dice.roll`: each must pass. */
import fs from 'fs';
import path from 'path';
import { DiceRollSchema } from '../dice';

const source = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/utils/rollKinds.ts'), 'utf8');
const kinds = [...(source.match(/export const ROLL_KINDS = \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);

it('takes every kind of roll the client sends', () => {
  expect(kinds).toContain('attack');
  expect(kinds.filter((kind) => !DiceRollSchema.safeParse({ expression: '1d8', kind }).success)).toEqual([]);
});
