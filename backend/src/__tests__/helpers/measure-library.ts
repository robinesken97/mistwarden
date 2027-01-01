// Added for Mistwarden on 2027-01-01.
/**
 * Measures the lists a page loads: how long each takes, how many statements
 * it sends the database and how many bytes it answers, also as nginx sends
 * them (gzip, level 5). The library's routes, and the scenes, one scene, the
 * pictures, notes, gallery and playlists of the campaign.
 *
 * Fills a throwaway database with one campaign of the size of a well-used
 * server (measure-library-seed.ts says how many of each), starts the app in
 * this process and asks each route as the DM and as a player, each request
 * alone. The rows are invented, and the same on every run. What is filled in
 * is taken out again at the end.
 *
 * Usage, with a database whose name has `test` in it as a word, laid out by
 * `npx prisma db push`:
 *   DATABASE_URL=postgresql://cozyvtt:cozyvtt@localhost:55500/cozyvtt_test \
 *     npx ts-node -T src/__tests__/helpers/measure-library.ts [--size owner|double|fresh] [--runs 20] [--only items] [--json] [--sql]
 *
 * It stands with the test helpers, as it starts the tests' app: the production
 * image is built without them.
 *
 * The times are this machine's: compare two runs on one machine, never a run
 * with another machine's.
 */

import 'dotenv/config';
import { randomBytes } from 'crypto';
import type { AddressInfo } from 'net';
import http from 'http';
import { gzipSync } from 'zlib';
import { Client } from 'pg';
import { createTestApp } from './test-app';
import { testDatabaseRefusal } from './testDatabaseGuard';
import { prisma } from '../../config/database';
import { BOOKS, empty, fill, SIZES, SYSTEM, type Filled } from './measure-library-seed';

const argument = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const runs = Math.max(1, Number(argument('runs') ?? 20) || 20);
const only = argument('only');
const size = argument('size') ?? 'owner';
const asJson = process.argv.includes('--json');
/** Also what each statement of a route took, the slowest first. */
const withSql = process.argv.includes('--sql');

// ── Asking ──

/** Statements sent since the last reset, by way of the driver every query goes through. */
const sent = { count: 0, times: new Map<string, number>() };
function countStatements(): void {
  const proto = Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
  const query = proto.query;
  proto.query = function counted(this: unknown, ...args: unknown[]) {
    sent.count += 1;
    // The pool asks with a callback at the end.
    const done = args.at(-1);
    if (withSql && typeof done === 'function') {
      const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text: string }).text;
      const from = performance.now();
      args[args.length - 1] = (...answer: unknown[]) => {
        sent.times.set(text, (sent.times.get(text) ?? 0) + performance.now() - from);
        done(...answer);
      };
    }
    return query.apply(this, args);
  };
}

interface Answer { status: number; body: Buffer; ms: number; cookie?: string }
function ask(port: number, path: string, cookie?: string, body?: unknown): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const from = process.hrtime.bigint();
    const request = http.request({ host: '127.0.0.1', port, path, method: body ? 'POST' : 'GET', headers: { ...(cookie && { cookie }), ...(body !== undefined && { 'content-type': 'application/json' }) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => { chunks.push(chunk); });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, ms: Number(process.hrtime.bigint() - from) / 1e6, body: Buffer.concat(chunks), cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }));
    });
    request.on('error', reject);
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** The routes, and how each is asked. Items, spells, classes and options take no search: the browser searches the list it has. */
function questions({ campaignId, largestMapId, shownMapId }: Filled): Array<{ what: string; path: string; dmOnly?: boolean }> {
  const c = `/api/campaigns/${campaignId}`;
  const searches = (what: string, base: string, filters: string, dmOnly: boolean) => [
    { what: `${what}, no search`, path: base, dmOnly }, { what: `${what}, one letter`, path: `${base}&search=o`, dmOnly },
    { what: `${what}, a word`, path: `${base}&search=ogre`, dmOnly }, { what: `${what}, all filters`, path: `${base}&search=ogre${filters}`, dmOnly },
  ];
  return [
    { what: 'campaign', path: c }, { what: 'scenes', path: `${c}/maps` },
    { what: 'scene, the largest', path: `${c}/maps/${largestMapId}`, dmOnly: true }, { what: 'scene, the one shown', path: `${c}/maps/${shownMapId}` },
    { what: 'notes', path: `${c}/notes` }, { what: 'gallery', path: `${c}/gallery` }, { what: 'playlists', path: `${c}/playlists`, dmOnly: true },
    { what: 'feature mappings', path: '/api/feature-mappings' },
    // A sound list is read whole, 100 at a time; a picture picker reads 50.
    { what: 'assets, sounds', path: '/api/assets?limit=100&type=AUDIO' }, { what: 'assets, map picker', path: '/api/assets?limit=50&usable=true&type=MAP' }, { what: 'assets, token picker', path: '/api/assets?limit=50&usable=true&type=TOKEN' },
    { what: 'items', path: `${c}/items` }, { what: 'items of the server', path: '/api/items' },
    { what: 'spells', path: `${c}/spells` }, { what: 'spells of the server', path: '/api/spells' },
    // As the browser asks while somebody types: the filter menus' entries are left out (an older server sends them all the same).
    { what: 'creatures, a word typed', path: `${c}/creatures?limit=30&gameSystem=${SYSTEM}&search=ogre&menus=0`, dmOnly: true },
    ...searches('creatures', `${c}/creatures?limit=30&gameSystem=${SYSTEM}`, `&cr=1/4&type=giant&source=campaign,${BOOKS.join(',')}&sort=cr`, true),
    { what: 'creatures, by rating', path: `${c}/creatures?limit=30&gameSystem=${SYSTEM}&sort=cr`, dmOnly: true },
    { what: 'creatures, favorites', path: `${c}/creatures/favorites/list`, dmOnly: true },
    { what: 'classes', path: `${c}/classes` }, { what: 'classes, every book', path: `${c}/classes?all=1` },
    { what: 'options', path: `${c}/character-options` }, { what: 'options, every book', path: `${c}/character-options?all=1` }, { what: 'options, numbers', path: `${c}/character-options?numbers=1` },
    { what: 'sources', path: `${c}/sources` },
    ...searches('saved tokens', `${c}/token-templates?limit=100`, '&type=npc', true),
    ...searches('assets', '/api/assets?limit=24&usable=true', '&type=TOKEN&scope=GLOBAL&sort=name', false),
  ].filter((q) => !only || q.what.startsWith(only));
}

const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!;

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const refusal = url ? testDatabaseRefusal(url) : 'Set DATABASE_URL to a throwaway test database.';
  if (refusal) throw new Error(refusal);
  const password = `Aa1!${randomBytes(12).toString('hex')}`;
  if (!SIZES[size]) throw new Error(`--size takes ${Object.keys(SIZES).join(', ')}`);
  await empty();
  const server = http.createServer(createTestApp());
  try {
    const filled = await fill(password, SIZES[size]!);
    const { dm, player } = filled;
    countStatements();
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as AddressInfo;
    const cookies = new Map<string, string>();
    for (const who of [dm, player]) {
      const answer = await ask(port, '/api/auth/login', undefined, { email: who.email, password });
      if (answer.status !== 200 || !answer.cookie) throw new Error(`Signing in answered ${answer.status}`);
      cookies.set(who.id, answer.cookie);
    }
    const rows = [];
    for (const { what, path, dmOnly } of questions(filled)) {
      for (const [as, who] of [['dm', dm], ['player', player]] as const) {
        if (dmOnly && as !== 'dm') continue;
        const cookie = cookies.get(who.id);
        for (let i = 0; i < 5; i++) await ask(port, path, cookie);
        const times: number[] = [];
        let last: Answer | undefined;
        sent.count = 0;
        sent.times.clear();
        for (let i = 0; i < runs; i++) {
          last = await ask(port, path, cookie);
          if (last.status !== 200) throw new Error(`${what} as ${as} answered ${last.status}`);
          times.push(last.ms);
        }
        times.sort((a, b) => a - b);
        if (withSql) {
          console.log(`\n${what}, as ${as}`);
          for (const [text, ms] of [...sent.times].sort((a, b) => b[1] - a[1])) console.log(`  ${(ms / runs).toFixed(1)} ms  ${text.replace(/\s+/g, ' ').replace(/"public"\./g, '').replace(/^SELECT .{80,}? FROM/, 'SELECT ... FROM').slice(0, 220)}`);
        }
        rows.push({ route: what, as, 'median ms': Number(at(times, 0.5).toFixed(1)), 'p95 ms': Number(at(times, 0.95).toFixed(1)), statements: Number((sent.count / runs).toFixed(1)), kB: Number((last!.body.length / 1000).toFixed(1)), 'kB sent': Number((gzipSync(last!.body, { level: 5 }).length / 1000).toFixed(1)) });
      }
    }
    if (asJson) console.log(JSON.stringify(rows));
    else console.table(rows);
  } finally {
    server.close();
    await empty();
    await prisma.$disconnect();
  }
}

main().then(() => process.exit(0), (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
