/**
 * CI runs the tests in cross-project-tests.txt in their own job, which always
 * runs, and leaves them out of the sharded run (jest.sequencer.js). A pull
 * request into dev that changes only the frontend's source skips the sharded
 * jobs, so a test that reads that source and is not on the list would stop
 * running for exactly the change that can break it.
 *
 * The path is spelled in pieces so that this file does not name it itself.
 */

import fs from 'fs';
import path from 'path';

const backend = path.resolve(__dirname, '../..');
const NAMES_FRONTEND = new RegExp(`${'frontend'}/(${'src'}|${'e2e'})`);

const listed = fs
  .readFileSync(path.join(backend, 'cross-project-tests.txt'), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));

/** What jest.config.js runs as a test: testMatch less the helpers folder. */
function testFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return testFiles(full);
    const rel = path.relative(backend, full).split(path.sep).join('/');
    const isTest = /\.ts$/.test(rel) && (/(^|\/)__tests__\//.test(rel) || /\.(test|spec)\.ts$/.test(rel));
    return isTest && !rel.includes('/__tests__/helpers/') ? [rel] : [];
  });
}

describe('cross-project-tests.txt', () => {
  it('lists only files that exist, each once, in order', () => {
    expect(listed.filter((rel) => !fs.existsSync(path.join(backend, rel)))).toEqual([]);
    expect(listed).toEqual([...new Set(listed)].sort());
  });

  it("lists every test that names the frontend's source or e2e folder", () => {
    const naming = testFiles(path.join(backend, 'src')).filter((rel) => NAMES_FRONTEND.test(fs.readFileSync(path.join(backend, rel), 'utf8')));
    // Add each to cross-project-tests.txt, keeping the list sorted.
    expect(naming.filter((rel) => !listed.includes(rel))).toEqual([]);
    expect(naming.length).toBeGreaterThan(20);
  });
});
