/**
 * CI runs the tests in cross-project-tests.txt in their own job, which always
 * runs, and leaves them out of the sharded run (jest.sequencer.js). A pull
 * request into dev that changes only the frontend's source, CHANGELOG.md and
 * THIRD_PARTY_CREDITS.md skips the sharded jobs, so a test that reads one of
 * those and is not on the list would stop running for exactly the change that
 * can break it.
 */

import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const backend = path.resolve(__dirname, '../..');
const NAMES_SKIPPABLE = /frontend\/(src|e2e)|CHANGELOG\.md|THIRD_PARTY_CREDITS\.md/;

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

  it('lists every test that names a file whose change may skip the backend jobs', () => {
    const naming = testFiles(path.join(backend, 'src')).filter((rel) => NAMES_SKIPPABLE.test(fs.readFileSync(path.join(backend, rel), 'utf8')));
    // Add each to cross-project-tests.txt, keeping the list sorted.
    expect(naming.filter((rel) => !listed.includes(rel))).toEqual([]);
    expect(naming.length).toBeGreaterThan(20);
  });
});

describe('the "Changed paths" job', () => {
  const workflow = fs.readFileSync(path.join(backend, '../.github/workflows/ci.yml'), 'utf8');
  const script = /- id: paths\n[\s\S]*?run: \|\n((?: {10}.*\n)+)/.exec(workflow)![1];

  /** The job's script, with a git that prints `files`, or fails for null. */
  function skips(files: string[] | null, base = 'dev', event = 'pull_request'): boolean {
    const git = 'git() { [ "$FILES" != fail ] && printf %s "$FILES"; }';
    const env = { PATH: process.env.PATH, EVENT: event, BASE: base, FILES: files?.join('\n') ?? 'fail', GITHUB_OUTPUT: '/dev/null' };
    const run = spawnSync('bash', ['-e', '-c', `${git}\n${script}`], { env, encoding: 'utf8' });
    expect(run.status).toBe(0);
    return /backend_skip=(true|false)$/m.exec(run.stdout)![1] === 'true';
  }

  const source = 'frontend/src/App.tsx';

  it('skips only for files whose backend readers are in the job that always runs', () => {
    expect(skips([source])).toBe(true);
    expect(skips([source, 'CHANGELOG.md', 'THIRD_PARTY_CREDITS.md'])).toBe(true);
    expect(skips(['CHANGELOG.md'])).toBe(true);
  });

  it.each([
    ['a backend file', [source, 'CHANGELOG.md', 'backend/src/index.ts']],
    ['a file of the same name elsewhere', ['backend/CHANGELOG.md']],
    ['any other file', [source, 'README.md']],
    ['no difference', []],
    ['an unreadable difference', null],
  ])('runs the backend jobs for %s', (_what, files) => {
    expect(skips(files)).toBe(false);
  });

  it('runs them for a pull request into main and for a push', () => {
    expect(skips([source], 'main')).toBe(false);
    expect(skips([source], '', 'push')).toBe(false);
  });
});
