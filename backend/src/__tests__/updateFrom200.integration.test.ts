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
import { createHash } from 'crypto';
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

/**
 * Migrations that servers ran before each was made one statement, and the checksum Prisma noted there of the text they ran.
 * `invite_link` ran on the released line too.
 */
const RAN_BEFORE: Record<string, string> = {
  '20270101000000_member_color': '948658d6c09b5f8b0d732eda0e657c81fa29f91bafbc00c7340be9c4314adbdf',
  '20270101060000_time_clock': 'dc28cf5ccf31ad697cf11765096936bfad6b370fc730ccbdb8d096f6f0f8d5fe',
  '20270101120000_invite_link': '9f5af8d49ccf103d1470134d9acdd4938e93128ba643b1cd54956f67b0ed4d82',
  '20270101120000_scene_weather': '7a5673fc0207f9c5b8911f5b2a16378955c73d50f9f054ac0de670487ea42a98',
  '20270101140000_dm_only_entries': '672317cafc9060eb552f5e67de1d75e36d45090177494681b9c18fef7f5c6d43',
  '20270101140000_invite_link_joined': '16e94ecc5bc9549585eda98dbfc8e2fc61eeca173005382c46825e23d8f56c71',
  '20270101140000_rest_cards_taken': 'c731d68b21a55c7a2e904aaccc4f84470ab2e4a07f283b801509f35b9efe5620',
};
/** The text of a migration before its block, which has to be the one servers ran. */
function textRunBefore(name: string): string {
  const now = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');
  const [, head, body] = /^([\s\S]*?)-- One statement, [^\n]*\nDO \$migration\$ BEGIN\n\n([\s\S]*)\n\nEND \$migration\$;\n$/.exec(now) ?? [];
  const text = ['', '\n'].flatMap((gap) => ['\n', '\n\n'].map((end) => `${head}${gap}${body}${end}`)).find((t) => createHash('sha256').update(t).digest('hex') === RAN_BEFORE[name]);
  if (text === undefined) throw new Error(`${name} no longer does what it did on the servers that ran it: a change belongs in a migration of its own`);
  return text;
}

describe('a server that ran the migrations as they were before', () => {
  const SERVER = urlOf('server');
  const ran = () => on(SERVER, async (db) => (await db.query<{ migration_name: string }>('SELECT * FROM _prisma_migrations ORDER BY migration_name, started_at')).rows);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-migrations-'));
  const later = (name: string) => name > '20270101160000_users_create_campaigns' || name === '20270101160000_travel_map';

  afterAll(async () => {
    fs.rmSync(dir, { recursive: true, force: true });
    await on(base.toString(), (db) => db.query(`DROP DATABASE IF EXISTS "${named('server')}" WITH (FORCE)`));
  });

  it.each([
    ['the release line', (name: string) => name > '20270101120000_invite_link' || (name > `${LAST_OF_200}~` && !/spirit_layer_tool|invite_link$/.test(name))],
    ['the development line', later],
  ])('of %s updates with this version\'s files, runs only what is new, and holds the same', async (line, missing) => {
    const older = path.join(dir, line.replace(/ /g, '-'));
    fs.cpSync(MIGRATIONS, older, { recursive: true, filter: (from) => !(/^\d{14}_/.test(path.basename(from)) && missing(path.basename(from))) });
    for (const name of Object.keys(RAN_BEFORE)) if (!missing(name)) fs.writeFileSync(path.join(older, name, 'migration.sql'), textRunBefore(name));
    const config = path.join(older, 'prisma.config.mjs');
    fs.writeFileSync(config, `export default { schema: ${JSON.stringify(path.join(BACKEND, 'prisma/schema.prisma'))}, migrations: { path: ${JSON.stringify(older)} }, datasource: { url: process.env.DATABASE_URL } };`);
    const onServer = (...args: string[]) => run('node_modules/.bin/prisma', args, { DATABASE_URL: SERVER });
    await fresh('server', 'old');
    expect(await onServer('migrate', 'deploy', '--config', config)).toMatchObject({ code: 0 });
    const before = await ran();

    const updated = await onServer('migrate', 'deploy');
    expect(updated.out).not.toMatch(/warn|error|modified|checksum/i);
    expect(updated.code).toBe(0);
    const applied = [...updated.out.matchAll(/^Applying migration `(.+)`$/gm)].map((m) => m[1]);
    expect(applied).toEqual(fs.readdirSync(MIGRATIONS).filter((name) => /^\d{14}_/.test(name) && missing(name)).sort());
    expect(await onServer('migrate', 'status')).toMatchObject({ code: 0 });
    // What had run keeps its row as it was, its checksum and times included.
    expect((await ran()).filter((row) => !applied.includes(row.migration_name))).toEqual(before);
    expect((await compare(MIGRATED, SERVER)).out.split('\n').filter((l) => l.startsWith('!') && !l.includes('_prisma_migrations'))).toEqual([]);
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

  describe('deleting there', () => {
    type Rows = Map<string, Map<string, Record<string, unknown>>>;
    const snapshot = (): Promise<Rows> => on(NEW, async (db) => {
      const { rows } = await db.query<{ t: string; k: string[] }>(`SELECT p.table_name AS t, array_agg(k.column_name::text) AS k FROM information_schema.table_constraints p
        JOIN information_schema.key_column_usage k USING (constraint_schema, constraint_name)
        WHERE p.constraint_type = 'PRIMARY KEY' AND p.table_schema = 'public' AND p.table_name NOT IN ('session', 'SystemLog') GROUP BY 1`);
      const all: Rows = new Map();
      for (const { t, k } of rows) all.set(t, new Map((await db.query<{ j: Record<string, unknown> }>(`SELECT row_to_json(x) AS j FROM "${t}" x`)).rows.map(({ j }) => [k.map((c) => j[c]).join('|'), j])));
      return all;
    });
    const idOf = (sql: string, ...args: string[]) => on(NEW, async (db) => (await db.query<{ id: string }>(sql, args)).rows[0].id);
    const userId = (name: string) => idOf('SELECT id FROM "User" WHERE email = $1', `${name}@test.invalid`);
    const campaign = () => idOf(`SELECT id FROM "Campaign" WHERE name = 'The Drowned Bell'`);
    const signIn = async (name: string): Promise<string> => {
      const res = await fetch(`${address}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `${name}@test.invalid`, password: 'Throw-Away-Pass1!' }) });
      return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    };

    /**
     * Deletes `url` as `who`. Every row gone has to name `id`, or a row that went for that reason; of the rows that stay, the
     * columns that changed and those that still name `id` are answered.
     */
    async function deleted(who: string, url: string, id: string): Promise<{ strangers: string[]; changed: string[]; left: string[] }> {
      const cookie = await signIn(who);
      const before = await snapshot();
      expect((await fetch(`${address}/api${url}`, { method: 'DELETE', headers: { cookie } })).status).toBe(200);
      // What follows the answer: a deleted account's files.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const after = await snapshot();
      const gone = [...before].flatMap(([t, rows]) => [...rows].filter(([key]) => !after.get(t)?.has(key)).map(([key, row]) => ({ t, key, text: JSON.stringify(row), id: row.id as string | undefined })));
      const reasons = new Set([id]);
      for (let grew = true; grew;) {
        grew = false;
        for (const row of gone) if (row.id && !reasons.has(row.id) && [...reasons].some((r) => row.text.includes(r))) { reasons.add(row.id); grew = true; }
      }
      const changed = new Set<string>();
      const left = new Set<string>();
      for (const [t, rows] of after) for (const [key, row] of rows) for (const column of Object.keys(row)) {
        const was = before.get(t)?.get(key);
        if (was && column !== 'updatedAt' && JSON.stringify(was[column]) !== JSON.stringify(row[column])) changed.add(`${t}.${column}`);
        if (JSON.stringify(row[column])?.includes(id)) left.add(`${t}.${column}`);
      }
      return { strangers: gone.filter((row) => ![...reasons].some((r) => row.text.includes(r))).map((row) => `${row.t} ${row.key}`), changed: [...changed].sort(), left: [...left].sort() };
    }

    it('a character takes its own, and stays a name in what was played', async () => {
      const id = await idOf(`SELECT c.id FROM "Character" c JOIN "User" u ON u.id = c."userId" WHERE u.email = 'ana@test.invalid' AND c."campaignId" IS NOT NULL`);
      const campaignId = await campaign();
      await on(NEW, (db) => db.query(`INSERT INTO "TimeClock" ("campaignId", key, minutes) VALUES ($1, $2, 30)`, [campaignId, `stable:${id}`]));
      const { strangers, changed, left } = await deleted('ana', `/characters/${id}`, id);
      expect(strangers).toEqual([]);
      expect(changed).toEqual(['CampaignMembership.characterIds']);
      // Its token stays the DM's, with its place in the fight, the events and the saved state of a session.
      expect(left).toEqual(['Campaign.combatState', 'CombatEvent.data', 'Map.tokens', 'Session.savedState']);
    });

    it('a scene takes what lay on it', async () => {
      const campaignId = await campaign();
      const id = await idOf(`SELECT id FROM "Map" WHERE name = 'The wilds'`);
      expect(await deleted('dm', `/campaigns/${campaignId}/maps/${id}`, id)).toEqual({ strangers: [], changed: [], left: [] });
    });

    it('an account takes its own, and its words and drawings stay without a name', async () => {
      const id = await userId('ana');
      const { strangers, changed, left } = await deleted('admin', `/users/${id}`, id);
      expect(strangers).toEqual([]);
      // Who wrote or drew it is taken off, and the account off every list.
      expect(changed).toEqual(['CampaignDocument.shownAt', 'CampaignDocument.shownTo', 'CharacterTemplate.createdById', 'GalleryPicture.shownAt', 'GalleryPicture.shownTo', 'MapDrawing.authorId', 'Message.userId']);
      // An id nobody has any more: who moved a token, and whom an event of the fight was told.
      expect(left).toEqual(['CombatEvent.told', 'Map.tokens', 'Session.savedState']);
    });

    it('a campaign takes all of its own, and gives the characters and files back to their owners', async () => {
      const id = await campaign();
      const { strangers, changed, left } = await deleted('dm', `/campaigns/${id}`, id);
      expect(strangers).toEqual([]);
      expect(changed).toEqual(['Asset.campaignId', 'Asset.scope', 'Character.campaignId', 'Character.data']);
      // The folder a file lies in is named for the campaign it was uploaded to.
      expect(left).toEqual(['Asset.filePath', 'Asset.thumbnailPath']);
    });
  });
});
