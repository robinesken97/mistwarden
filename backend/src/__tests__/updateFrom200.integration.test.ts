// Added for Mistwarden on 2027-01-02.
/**
 * An instance of 2.0.0 brought up to this version: nothing anybody has is lost or changed but for what
 * scripts/update-check/expected.json lists with its reason.
 *
 * fixtures/database-2.0.0.sql.gz was filled by 2.0.0 itself through its own API (scripts/update-check/fill.mjs), with a row in
 * every table, a fight in progress and effects running; its SRD library is cut to a few entries. The migrations run on it as
 * they do at a start, once with a failure half-way, and the server itself is started on the result and asked for everything.
 * A new migration that changes a stored value fails here until the change is listed there.
 *
 * Databases of its own beside the one DATABASE_URL names, dropped at the end.
 */

import { execFile, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { gunzipSync } from 'zlib';
import { Client } from 'pg';

jest.setTimeout(120_000);

const BACKEND = path.resolve(__dirname, '../..');
const MIGRATIONS = path.join(BACKEND, 'prisma/migrations');
const CHECK = path.join(BACKEND, 'scripts/update-check');
/** The last migration 2.0.0 has. */
const LAST_OF_200 = '20261227000000';

const base = new URL(process.env.DATABASE_URL!);
const named = (suffix: string): string => `${base.pathname.slice(1)}_update_${suffix}`;
const urlOf = (suffix: string): string => { const url = new URL(base); url.pathname = `/${named(suffix)}`; url.search = ''; return url.toString(); };
const OLD = urlOf('old'), NEW = urlOf('new'), MIGRATED = urlOf('migrated');

interface Ran { code: number; out: string }
const run = async (command: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<Ran> => promisify(execFile)(command, args, { cwd: BACKEND, env: { ...process.env, ...env }, maxBuffer: 1 << 26 })
  .then(({ stdout, stderr }) => ({ code: 0, out: stdout + stderr }), (e: { code?: number; stdout?: string; stderr?: string }) => ({ code: e.code ?? -1, out: `${e.stdout}${e.stderr}` }));
const prisma = (...args: string[]) => run('node_modules/.bin/prisma', args, { DATABASE_URL: NEW });
const compare = (before: string, after: string, section?: string) => run('node', [path.join(CHECK, 'compare.mjs'), before, after, ...(section ? [section] : [])]);

async function on<T>(url: string, work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: url });
  await db.connect();
  try { return await work(db); } finally { await db.end(); }
}
const fresh = (suffix: string, template?: string) => on(base.toString(), async (db) => {
  await db.query(`DROP DATABASE IF EXISTS "${named(suffix)}" WITH (FORCE)`);
  await db.query(`CREATE DATABASE "${named(suffix)}"${template ? ` TEMPLATE "${named(template)}"` : ''}`);
});

beforeAll(async () => {
  await fresh('old');
  await on(OLD, (db) => db.query(gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures/database-2.0.0.sql.gz'))).toString('utf8')));
  // As if it had been played just now: an open session or an unanswered card of long ago is closed when a server starts.
  await on(OLD, async (db) => {
    const { rows } = await db.query<{ t: string; c: string }>(`SELECT table_name AS t, column_name AS c FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type LIKE 'timestamp%' AND table_name <> '_prisma_migrations'`);
    const { rows: [{ late }] } = await db.query<{ late: string }>(`SELECT (now() AT TIME ZONE 'UTC' - max("createdAt"))::text AS late FROM "SystemLog"`);
    for (const { t, c } of rows) await db.query(`UPDATE "${t}" SET "${c}" = "${c}" + $1::interval`, [late]);
  });
  await fresh('new', 'old');
});

afterAll(async () => {
  for (const suffix of ['old', 'new', 'migrated']) await on(base.toString(), (db) => db.query(`DROP DATABASE IF EXISTS "${named(suffix)}" WITH (FORCE)`));
});

it('holds a row of 2.0.0 in every table it has', async () => {
  const empty = await on(OLD, async (db) => {
    const { rows } = await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
    const found: string[] = [];
    for (const { t } of rows) if ((await db.query(`SELECT 1 FROM "${t}" LIMIT 1`)).rowCount === 0) found.push(t);
    return found;
  });
  // The sign-ins, which a backup leaves out.
  expect(empty).toEqual(['session']);
});

describe('the migrations since 2.0.0', () => {
  // Prisma 7 sends each statement of a file on its own, and each is kept as it is done: a file of several that fails half-way
  // leaves the first ones behind, and then cannot run again. One DO block is one statement, and the log names the cause.
  it('are one statement each, so that one which fails is undone whole', () => {
    const several = fs.readdirSync(MIGRATIONS).filter((name) => /^\d{14}_/.test(name) && name > `${LAST_OF_200}~`).filter((name) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');
      const bare = sql.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, '').replace(/--.*$/gm, '').replace(/'(?:[^']|'')*'/g, '');
      return bare.split(';').filter((statement) => statement.trim()).length > 1;
    });
    expect(several).toEqual([]);
  });

  it('leave every row as it was where one fails half-way, and run to the end once the cause is gone', async () => {
    await on(NEW, async (db) => {
      await db.query(`CREATE FUNCTION stop() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''no room, made up''; END'`);
      await db.query('CREATE TRIGGER stop BEFORE UPDATE ON "AtmosphereMood" FOR EACH STATEMENT EXECUTE FUNCTION stop()');
    });
    const failed = await prisma('migrate', 'deploy');
    expect(failed.code).not.toBe(0);
    expect(failed.out).toContain('no room, made up');
    const kept = await compare(OLD, NEW, 'migrations');
    expect(kept.out).not.toMatch(/Campaign\.vibeSettings|Map: .*weather/);
    expect(kept).toMatchObject({ code: 0 });

    await on(NEW, async (db) => { await db.query('DROP TRIGGER stop ON "AtmosphereMood"'); await db.query('DROP FUNCTION stop'); });
    expect(await prisma('migrate', 'resolve', '--rolled-back', '20270101120000_scene_weather')).toMatchObject({ code: 0 });
    expect(await prisma('migrate', 'deploy')).toMatchObject({ code: 0 });
  });

  it('change only what expected.json lists, and everything it lists', async () => {
    const { code, out } = await compare(OLD, NEW, 'migrations');
    expect(out.split('\n').filter((line) => line.startsWith('!'))).toEqual([]);
    expect(code).toBe(0);
    const { migrations } = JSON.parse(fs.readFileSync(path.join(CHECK, 'expected.json'), 'utf8')) as { migrations: { changed: Record<string, string> } };
    expect(Object.keys(migrations.changed).filter((column) => !out.includes(`${column}:`))).toEqual([]);
    await fresh('migrated', 'new');
  });

  it('give each member of a campaign a colour of their own, and the weather to the scene it was on', async () => {
    await on(NEW, async (db) => {
      expect((await db.query('SELECT 1 FROM "CampaignMembership" WHERE color IS NULL')).rowCount).toBe(0);
      const { rows } = await db.query(`SELECT m.weather->>'kind' AS kind FROM "Map" m JOIN "Campaign" c ON c."currentMapId" = m.id WHERE c.name = 'The Drowned Bell'`);
      expect(rows).toEqual([{ kind: 'leaves' }]);
    });
  });
});

describe('this version\'s server on that database', () => {
  let server: ChildProcess;
  let address: string;
  let printed = '';
  const files = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-update-'));

  beforeAll(async () => {
    const port = await new Promise<number>((resolve) => { const probe = net.createServer().listen(0, () => { const { port: free } = probe.address() as net.AddressInfo; probe.close(() => resolve(free)); }); });
    address = `http://localhost:${port}`;
    server = spawn('node', ['-r', 'ts-node/register/transpile-only', 'src/server.ts'], {
      cwd: BACKEND,
      env: { ...process.env, DATABASE_URL: NEW, PORT: String(port), NODE_ENV: 'development', LOG_LEVEL: 'warn', UPLOAD_DIR: path.join(files, 'uploads'), BACKUP_DIR: path.join(files, 'backups'), SESSION_SECRET: 'the-secret-of-a-throw-away-test-server', RATE_LIMIT_MAX_REQUESTS: '1000000' },
    });
    for (const stream of [server.stdout!, server.stderr!]) stream.on('data', (chunk: Buffer) => { printed += chunk.toString(); });
    for (let n = 0; n < 300; n++) {
      if (await fetch(`${address}/health`).then((r) => r.ok, () => false)) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`The server did not start: ${printed.slice(-2000)}`);
  });

  afterAll(async () => {
    const ended = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await ended;
    fs.rmSync(files, { recursive: true, force: true });
  });

  it('starts and writes nothing', async () => {
    expect((await compare(MIGRATED, NEW)).out.split('\n').filter((line) => line.startsWith('!'))).toEqual([]);
  });

  it('reads every sheet, scene, effect, event and fight of it without an error, and writes none of them', async () => {
    const state = path.join(files, 'state.json');
    fs.writeFileSync(state, JSON.stringify({ password: 'Throw-Away-Pass1!' }));
    const read = await run('node', [path.join(CHECK, 'read.mjs'), address, state], { DATABASE_URL: NEW });
    expect(read.out.split('\n').filter((line) => line.startsWith('!'))).toEqual([]);
    expect(read.code).toBe(0);
    expect((await compare(MIGRATED, NEW, 'reading')).out.split('\n').filter((line) => line.startsWith('!'))).toEqual([]);
    // The fixture is the database alone, so its pictures and documents have no files.
    const noFile = /Asset file not found on disk|could not be read for the pictures it shows/;
    // eslint-disable-next-line no-control-regex -- the log's colours
    expect(printed.replace(/\u001b\[\d+m/g, '').split('\n').filter((line) => /\[(error|warn)\]/.test(line) && !noFile.test(line))).toEqual([]);
  });
});
