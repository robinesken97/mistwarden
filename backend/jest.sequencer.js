/**
 * Splits the suite for `jest --shard=N/M` (CI) in two ways the default does not.
 *
 * 1. The tests listed in cross-project-tests.txt are left out of every shard.
 *    CI runs them in their own always-on job, so they still run when a pull
 *    request touches only frontend/src and the sharded jobs are skipped.
 * 2. The rest are dealt out largest file first, each to the shard holding the
 *    least so far. The default hands every shard the same NUMBER of files by
 *    a hash of the path, which put 1444 s of test time in one shard and 634 s
 *    in another. File size is only a rough guide to run time, but it needs no
 *    table of timings to keep up to date.
 *
 * Without --shard nothing here applies: `jest` runs every test.
 */
const fs = require('fs');
const path = require('path');
const Sequencer = require('@jest/test-sequencer').default;

const listPath = path.join(__dirname, 'cross-project-tests.txt');

function crossProjectTests() {
  return fs
    .readFileSync(listPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((rel) => {
      const abs = path.join(__dirname, rel);
      if (!fs.existsSync(abs)) throw new Error(`cross-project-tests.txt lists ${rel}, which does not exist`);
      return abs;
    });
}

class ShardSequencer extends Sequencer {
  shard(tests, { shardIndex, shardCount }) {
    const left = new Set(crossProjectTests());
    const sized = tests
      .filter((test) => !left.has(test.path))
      .map((test) => ({ test, size: fs.statSync(test.path).size }))
      .sort((a, b) => b.size - a.size || (a.test.path < b.test.path ? -1 : 1));
    const shards = Array.from({ length: shardCount }, () => ({ size: 0, tests: [] }));
    for (const item of sized) {
      const lightest = shards.reduce((min, s) => (s.size < min.size ? s : min));
      lightest.size += item.size;
      lightest.tests.push(item.test);
    }
    return shards[shardIndex - 1].tests;
  }
}

module.exports = ShardSequencer;
