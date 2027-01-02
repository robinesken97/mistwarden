// Added for Mistwarden on 2027-01-01.
/**
 * What the pages of a server in long use ask for, and what each answer costs: the lists a campaign's pages load, as the DM and
 * as a player, on a fresh install, on a campaign of the size in serverSize.ts and on one twice as large.
 *
 *   LOG_LEVEL=error DATABASE_URL=postgresql://…/cozyvtt_test npx ts-node -T src/__tests__/helpers/measureServerSize.ts [--times 0,1,2] [--json]
 *
 * In a database with `test` in its name. What it makes it removes. Medians of five requests over HTTP, one after the other.
 */

import { randomUUID } from 'crypto';
import type { AddressInfo } from 'net';
import { cpus } from 'os';
import { parseArgs } from 'util';
import { prisma } from '../../config/database';
import { asked, countQueries } from './askedQueries';
import { createTestUser, TEST_PASSWORD } from './db';
import { LARGEST_SCENE, removeServerSize, SERVER_SIZE, seedServerSize } from './serverSize';
import { createTestApp } from './test-app';
import { testDatabaseRefusal } from './testDatabaseGuard';

const median = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** What the pages ask for; `:c` the campaign, `:m` its largest scene, which the table is on. */
const LISTS: Array<[string, string, ('dm' | 'player')[]]> = [
  ['campaign', '/api/campaigns/:c', ['dm', 'player']], ['campaigns', '/api/campaigns', ['dm', 'player']],
  ['scenes', '/api/campaigns/:c/maps', ['dm', 'player']], ['the scene shown', '/api/campaigns/:c/maps/:m', ['dm', 'player']],
  ['characters', '/api/campaigns/:c/characters', ['dm', 'player']], ['party overview', '/api/campaigns/:c/characters/overview', ['dm']],
  ['notes', '/api/campaigns/:c/notes', ['dm', 'player']], ['documents', '/api/campaigns/:c/documents', ['dm', 'player']], ['gallery', '/api/campaigns/:c/gallery', ['dm', 'player']],
  ['playlists', '/api/campaigns/:c/playlists', ['dm']], ['assets, a page', '/api/assets?campaignId=:c&limit=50', ['dm', 'player']],
  ['creatures, a page', '/api/campaigns/:c/creatures?limit=50', ['dm']], ['creatures by CR', '/api/campaigns/:c/creatures?limit=50&sort=cr', ['dm']],
  ['items', '/api/campaigns/:c/items', ['dm', 'player']], ['spells', '/api/campaigns/:c/spells', ['dm', 'player']],
  ['classes', '/api/campaigns/:c/classes', ['dm', 'player']], ['origins and feats', '/api/campaigns/:c/character-options', ['dm', 'player']],
  ['sources', '/api/campaigns/:c/sources', ['dm', 'player']], ['feature mappings', '/api/feature-mappings', ['dm', 'player']],
  ['log', '/api/campaigns/:c/log', ['dm', 'player']],
];

interface Row { times: number; who: string; what: string; ms: number; kb: number; queries: number; readKb: number }

async function measure(times: number): Promise<Row[]> {
  const run = randomUUID().slice(0, 8);
  const [dm, player] = await Promise.all(['dm', 'player'].map((n) => createTestUser({ email: `size-${n}-${run}@test.mistwarden.local`, displayName: `Size ${n}` })));
  const campaign = await prisma.campaign.create({ data: { name: `Size ${run}`, ownerId: dm.id, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } });
  await prisma.campaignMembership.createMany({ data: [{ userId: dm.id, campaignId: campaign.id, role: 'GM', characterIds: [] }, { userId: player.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [] }] });
  const server = createTestApp().listen(0, '127.0.0.1');
  try {
    if (times > 0) await seedServerSize(campaign.id, dm.id, run, times);
    else await prisma.map.create({ data: { campaignId: campaign.id, name: 'First', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [] } });
    const [largest] = await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Map" WHERE "campaignId" = ${campaign.id} ORDER BY length("wallSegments"::text) DESC NULLS LAST LIMIT 1`;
    await prisma.campaign.update({ where: { id: campaign.id }, data: { currentMapId: largest.id } });
    await new Promise((done) => setTimeout(done, 200));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const rows: Row[] = [];
    for (const [who, user] of [['dm', dm], ['player', player]] as const) {
      const signedIn = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: user.email, password: TEST_PASSWORD }) });
      const cookie = signedIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      for (const [what, path, readers] of LISTS) {
        if (!readers.includes(who)) continue;
        const took: number[] = [];
        let bytes = 0;
        for (let i = 0; i < 6; i++) {
          Object.assign(asked, { on: true, queries: 0, bytes: 0, by: new Map() });
          const start = performance.now();
          const answer = await fetch(url + path.replace(':c', campaign.id).replace(':m', largest.id), { headers: { cookie } });
          const body = await answer.arrayBuffer();
          if (i > 0) took.push(performance.now() - start);
          asked.on = false;
          if (!answer.ok) throw new Error(`${path}: ${answer.status} ${Buffer.from(body).toString().slice(0, 200)}`);
          bytes = body.byteLength;
        }
        rows.push({ times, who, what, ms: median(took), kb: bytes / 1024, queries: asked.queries, readKb: asked.bytes / 1024 });
      }
    }
    return rows;
  } finally {
    await new Promise((done) => server.close(done));
    await removeServerSize(campaign.id, run);
    await prisma.campaign.deleteMany({ where: { id: campaign.id } });
    await prisma.user.deleteMany({ where: { id: { in: [dm.id, player.id] } } });
  }
}

async function main(): Promise<void> {
  const { values: args } = parseArgs({ options: { times: { type: 'string', default: '0,1,2' }, json: { type: 'boolean', default: false } } });
  const refusal = testDatabaseRefusal(process.env.DATABASE_URL);
  if (refusal || !process.env.DATABASE_URL) throw new Error(refusal ?? 'Set DATABASE_URL to a throwaway test database.');
  countQueries();
  const sizes = args.times.split(',').map(Number);
  const all: Row[] = [];
  for (const times of sizes) all.push(...await measure(times));
  if (args.json) return console.log(JSON.stringify(all));
  console.log(`${cpus()[0]?.model.trim()}, ${cpus().length} processors, Node ${process.version}. Size 1: ${JSON.stringify(SERVER_SIZE)}, largest scene ${JSON.stringify(LARGEST_SCENE)}`);
  console.log(`\n| who | asks for | ${sizes.map((n) => (n === 0 ? 'fresh install' : `size ${n}`)).join(' | ')} |\n|---|---|${sizes.map(() => '---|').join('')}`);
  for (const { who, what } of all.filter((r) => r.times === sizes[0])) {
    const cells = sizes.map((n) => { const r = all.find((x) => x.times === n && x.who === who && x.what === what)!; return `${r.ms.toFixed(0)} ms, ${r.kb.toFixed(0)} kB (read ${r.readKb.toFixed(0)} kB in ${r.queries})`; });
    console.log(`| ${who} | ${what} | ${cells.join(' | ')} |`);
  }
}

main().then(() => process.exit(0), (error: unknown) => { console.error(error); process.exit(1); });
