// Added for Mistwarden on 2026-12-12.
/**
 * utils/rules/effects/ is a duplicated directory: every file in it exists in
 * the backend and the frontend, byte for byte. One test over the directory,
 * so a new file needs no new test.
 */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';

const backend = path.resolve(__dirname, '../effects');
const frontend = path.resolve(__dirname, '../../../../../frontend/src/utils/rules/effects');
const files = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.ts')).sort();

describe('utils/rules/effects parity with the frontend copy', () => {
  it('has the same files on both sides', () => {
    expect(files(backend)).toEqual(files(frontend));
    expect(files(backend).length).toBeGreaterThan(0);
  });

  it.each(files(backend))('%s is byte-for-byte identical', (file) => {
    expect(readFileSync(path.join(backend, file), 'utf8')).toBe(readFileSync(path.join(frontend, file), 'utf8'));
  });
});

describe('utils/termElement.ts parity with the frontend copy', () => {
  it('is byte-for-byte identical (the effects files import it)', () => {
    const at = (root: string) => path.resolve(__dirname, root, 'utils/termElement.ts');
    expect(readFileSync(at('../../..'), 'utf8')).toBe(readFileSync(at('../../../../../frontend/src'), 'utf8'));
  });
});
