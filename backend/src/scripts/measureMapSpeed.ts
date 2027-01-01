// Added for Mistwarden on 2027-01-01.
/**
 * What one token move costs on a large map: from the drop (token.move.end) to
 * the last answer any page gets, at a table of the DM and five players.
 *
 *   LOG_LEVEL=error DATABASE_URL=postgresql://…/cozyvtt_test npx ts-node -T src/scripts/measureMapSpeed.ts \
 *     [--walls 500,2000,5000] [--moves 4] [--top 0] [--json]
 *
 * It makes its own accounts, campaign and castle (castleMap.ts: 100 lights, 60
 * tokens, doors, two secret ones to find near the mover, a few spell areas)
 * in a database with `test` in its name, and removes them at the end. The
 * pages are sockets of a second process, so reading what they are sent costs
 * the server nothing. Three moves are measured, each `--moves` times after a
 * warm-up: a player's own token with a torch, a creature the DM moves, and
 * the acting character's move in a fight with the movement rule on.
 *
 * Per move: `last` the milliseconds to the last event, `own` those to the mover's
 * confirmation, `cpu` the server's processor time, the events sent and their
 * size, the database questions and the size of their answers. The server's
 * processor time is then shared out by the code it was spent in (a CPU
 * profile); `--top n` lists the n functions it was spent under
 * and the n largest questions as well.
 */

import { fork, type ChildProcess } from 'child_process';
import { randomUUID } from 'crypto';
import { Session } from 'inspector/promises';
import type { Profiler } from 'inspector';
import { cpus } from 'os';
import { parseArgs } from 'util';
import { Client } from 'pg';
import { io as connect, type Socket } from 'socket.io-client';
import { prisma } from '../config/database';
import { testDatabaseRefusal } from '../__tests__/helpers/testDatabaseGuard';
import { createWsTestServer } from '../__tests__/helpers/websocket-test-server';
import { backgroundWork } from '../utils/backgroundWork';
import { toJson } from '../utils/prisma-json';
import { clearState, setState } from '../websocket/initiativeState';
import { clearCeilings } from '../websocket/shared';
import { castleMap, type Castle } from './castleMap';

interface Move { page: number; tokenId: string; mapId: string; x: number; y: number }
interface Measured { last: number; own: number; events: number; bytes: number; byEvent: Record<string, [number, number]>; errors: string[] }

/** Nothing heard for this long: the move is over. The second send of a lit map waits 150 ms (websocket/shared.ts). */
const QUIET_MS = 700;

// ── The pages, in a process of their own ──

async function pages(): Promise<void> {
  const sockets: Socket[] = [];
  let heard: (event: string, bytes: number, page: number, body: unknown) => void = () => {};
  const tell = (message: unknown) => process.send!(message);
  process.on('message', (message: { join?: { url: string; cookies: string[]; campaignId: string }; move?: Move }) => {
    void (async () => {
      if (message.join) {
        const { url, cookies, campaignId } = message.join;
        for (const [page, cookie] of cookies.entries()) {
          const socket = connect(url, { transports: ['websocket'], extraHeaders: { cookie }, forceNew: true, reconnection: false });
          sockets.push(socket);
          await new Promise((done) => { socket.once('connected', done); });
          socket.io.engine.on('packet', (packet: { type: string; data?: string }) => {
            if (packet.type !== 'message' || typeof packet.data !== 'string' || !packet.data.startsWith('2[')) return;
            const name = /^2\["([^"]+)"/.exec(packet.data)?.[1] ?? '?';
            heard(name, packet.data.length, page, name === 'error' || name === 'token.move.refused' || name === 'token.moved' ? packet.data : null);
          });
          await new Promise((done) => { socket.once('authenticated', done); socket.emit('authenticate', { campaignId, keepsWalls: true }); });
        }
        await new Promise((done) => setTimeout(done, 1000));
        tell({ joined: true });
      }
      if (message.move) {
        const { page, ...drop } = message.move;
        const measured: Measured = { last: 0, own: 0, events: 0, bytes: 0, byEvent: {}, errors: [] };
        const start = performance.now();
        await new Promise<void>((done) => {
          let quiet = setTimeout(done, 20_000);
          heard = (event, bytes, by, body) => {
            measured.last = performance.now() - start;
            if (by === page && event === 'token.moved' && !measured.own) measured.own = measured.last;
            if (body && event !== 'token.moved') measured.errors.push(String(body));
            measured.events += 1;
            measured.bytes += bytes;
            const sum = measured.byEvent[event] ??= [0, 0];
            sum[0] += 1;
            sum[1] += bytes;
            clearTimeout(quiet);
            quiet = setTimeout(done, QUIET_MS);
          };
          sockets[page].emit('token.move.end', drop);
        });
        heard = () => {};
        tell({ measured });
      }
    })();
  });
  tell({ ready: true });
}

// ── The server ──

const answer = <T>(child: ChildProcess, key: string): Promise<T> => new Promise((resolve) => {
  const on = (message: Record<string, unknown>) => {
    if (!(key in message)) return;
    child.off('message', on);
    resolve(message[key] as T);
  };
  child.on('message', on);
});

/** Where a sample belongs: the innermost frame one of these names. */
const SHARES: Array<[string, (fn: string, url: string) => boolean]> = [
  ['garbage collection', (fn) => fn === '(garbage collector)'],
  ['sight and light polygons (raycasting.ts)', (_f, url) => /utils\/(raycasting|spatialIndex)\.ts/.test(url)],
  ['walls fingerprint (spirit-layer.ts)', (fn) => fn === 'wallsFingerprint' || fn === 'wallsKeyOf'],
  ['who sees what (spirit-layer, visibilityRule, tokenMask)', (_f, url) => /utils\/(spirit-layer|visibilityRule|tokenMask|areaGeometry|tokenCentre)\.ts/.test(url)],
  ['way and walls of a walk (movementCost.ts)', (_f, url) => /utils\/movementCost\.ts/.test(url)],
  ['secret doors and traps (trapDetection.ts)', (_f, url) => /services\/trapDetection\.ts/.test(url)],
  ['encounters.ts', (_f, url) => /services\/encounters\.ts/.test(url)],
  ['stealth.ts', (_f, url) => /services\/stealth\.ts/.test(url)],
  ['areas (areaZones, areaTriggers, mapAreas)', (_f, url) => /services\/(area[A-Z]\w+|mapAreas|sceneWeather)\.ts/.test(url)],
  ['events written out (socket.io, ws)', (_f, url) => /node_modules\/(socket\.io|engine\.io|ws|socket\.io-parser|socket\.io-adapter|engine\.io-parser)\//.test(url)],
  ['database rows read and written (pg, prisma)', (_f, url) => /node_modules\/(@prisma|pg|pg-[a-z]+|postgres-[a-z]+)\//.test(url) || /config\/prisma/.test(url)],
  ['other server code', (_f, url) => /\/src\//.test(url)],
];

function shareOut(profile: Profiler.Profile, top: number): { shares: Record<string, number>; functions: Array<[string, number]> } {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const shares: Record<string, number> = {};
  const under = new Map<string, number>();
  const idle = new Set(['(idle)', '(program)', '(root)']);
  profile.samples!.forEach((id, i) => {
    const ms = (profile.timeDeltas![i] ?? 0) / 1000;
    if (idle.has(byId.get(id)!.callFrame.functionName)) return;
    let share = 'the rest (Node itself)';
    const seen = new Set<string>();
    let found = false;
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const { functionName, url, lineNumber } = byId.get(at)!.callFrame;
      const named = found ? undefined : SHARES.find(([, is]) => is(functionName, url));
      if (named) { share = named[0]; found = true; }
      if (url) seen.add(`${functionName || '(anonymous)'} ${url.replace(/^.*\/(src|node_modules)\//, '$1/')}:${lineNumber + 1}`);
    }
    // Starting and stopping the profile is no part of a move.
    if ([...seen].some((key) => key.startsWith('post node:inspector'))) return;
    shares[share] = (shares[share] ?? 0) + ms;
    for (const key of seen) under.set(key, (under.get(key) ?? 0) + ms);
  });
  return { shares, functions: [...under].sort((a, b) => b[1] - a[1]).slice(0, top) };
}

const median = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const kb = (bytes: number): string => `${Math.round(bytes / 1024)} kB`;

/** Every question to the database, and the size of the answers' values, counted while `on`. */
const asked = { on: false, queries: 0, bytes: 0, by: new Map<string, [number, number]>() };
function countQueries(): void {
  const proto = Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
  const real = proto.query;
  proto.query = function query(this: unknown, ...args: unknown[]) {
    if (!asked.on) return real.apply(this, args);
    asked.queries += 1;
    const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string }).text ?? '?';
    const sum = asked.by.get(text) ?? [0, 0];
    asked.by.set(text, sum);
    sum[0] += 1;
    const weigh = (answer: { rows?: unknown[] } | undefined) => {
      for (const row of answer?.rows ?? []) {
        for (const value of Object.values(row as object)) {
          const size = typeof value === 'string' ? value.length : 8;
          asked.bytes += size;
          sum[1] += size;
        }
      }
    };
    // Through the pool an answer comes by callback, in a transaction by promise.
    const back = args.at(-1);
    if (typeof back === 'function') args[args.length - 1] = (err: unknown, answer: { rows?: unknown[] }) => { weigh(answer); (back as (...a: unknown[]) => void)(err, answer); };
    const result = real.apply(this, args);
    if (result instanceof Promise) void result.then(weigh, () => {});
    return result;
  };
}

async function measure(pieces: number, moves: number, top: number) {
  const castle: Castle = castleMap(pieces);
  const run = randomUUID().slice(0, 8);
  const users = await Promise.all(['dm', 'a', 'b', 'c', 'd', 'e'].map((n) => prisma.user.create({ data: { email: `speed-${n}-${run}@test.mistwarden.local`, passwordHash: 'x', displayName: `Speed ${n}` } })));
  const [dm, ...players] = users;
  const campaign = await prisma.campaign.create({ data: { name: `Speed ${run}`, ownerId: dm.id, vibeSettings: {}, status: 'ACTIVE' } });
  const campaignId = campaign.id;
  const sheets = await Promise.all(players.map((p, i) => prisma.character.create({ data: {
    userId: p.id, campaignId, name: `Hero ${i}`, gameSystem: 'FIFTH_EDITION',
    data: toJson({ characterName: `Hero ${i}`, hp: { current: 20, maximum: 20, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [] }),
  } })));
  await prisma.campaignMembership.createMany({ data: [
    { userId: dm.id, campaignId, role: 'GM', characterIds: [] },
    ...players.map((p, i) => ({ userId: p.id, campaignId, role: 'PLAYER' as const, characterIds: [sheets[i].id] })),
  ] });

  const side = castle.squares;
  /** A square of a room, counted from the top left, as a token's place (y from the bottom). */
  const inRoom = (index: number, dx: number, dy: number) => {
    const room = castle.rooms[index % castle.rooms.length];
    return { x: room.x + dx, y: side - 1 - (room.y + dy) };
  };
  const middle = Math.floor(castle.rooms.length / 2);
  const torch = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
  const token = (id: string, position: { x: number; y: number }, extra: Record<string, unknown>) => ({
    id, name: id, imageUrl: '', position, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
  });
  const tokens = [
    ...players.map((p, i) => token(`hero-${i}`, inRoom(middle + (i >> 1), i % 2, 4), { controlledBy: p.id, characterId: sheets[i].id, type: 'player', disposition: null, sightRadius: 12, ...(i < 2 && { light: torch }) })),
    ...Array.from({ length: 55 }, (_, i) => token(`beast-${i}`, inRoom(Math.floor((i * castle.rooms.length) / 55), 4, 4), { statBlock: { speed: '30 ft.', armorClass: 13 }, hp: { current: 11, max: 11 }, visible: i % 6 !== 0 })),
  ];
  const fog = new Array(side * side).fill(true);
  const map = await prisma.map.create({ data: {
    campaignId, name: 'Castle', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: side, height: side, gridSize: castle.gridSize, annotations: [],
    lightingEnabled: true, fogEnabled: false, fogData: toJson({ fogCols: side, fogRows: side, cellPx: castle.gridSize, revealed: fog }),
    wallSegments: toJson(castle.walls), lights: toJson(castle.lights), tokens: toJson(tokens),
  } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
  const room = castle.rooms[middle];
  await prisma.mapArea.createMany({ data: [
    { mapId: map.id, shape: 'circle', anchorX: (room.x + 20) * 50, anchorY: room.y * 50, sizeFt: 20, difficultTerrain: true, label: 'Web' },
    { mapId: map.id, shape: 'circle', anchorX: (room.x - 12) * 50, anchorY: room.y * 50, sizeFt: 15, effect: 'magicalDarkness', label: 'Darkness' },
  ] });

  const server = await createWsTestServer();
  const child = fork(__filename, ['--pages'], { execArgv: process.execArgv });
  try {
    await answer(child, 'ready');
    const cookies = [];
    for (const u of users) cookies.push(await server.loginAs(u.id));
    child.send({ join: { url: server.url, cookies, campaignId } });
    await answer(child, 'joined');

    /** A walk about the room, a new square each time: nothing kept from the move before is the answer. */
    const step = (from: { x: number; y: number }, i: number) => ({ x: from.x + (i % 4), y: from.y + 1 + Math.floor(i / 4) });
    const home = tokens[0].position;
    const beastRoom = { x: tokens[5 + 27].position.x - 4, y: tokens[5 + 27].position.y };
    const kinds: Array<{ name: string; move: (i: number) => Move; before?: () => Promise<void> }> = [
      { name: 'a player moves their own token', move: (i) => ({ page: 1, tokenId: 'hero-0', mapId: map.id, ...step(home, i) }) },
      { name: 'the DM moves a creature', move: (i) => ({ page: 0, tokenId: 'beast-27', mapId: map.id, ...step(beastRoom, i) }) },
      {
        name: 'the acting character moves in a fight',
        before: () => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { movement: 'auto' } } }).then(() => {}),
        move: (i) => {
          setState(campaignId, { active: true, round: 1 + i, currentTokenId: 'hero-0', combatants: tokens.slice(0, 20).map((t) => ({ tokenId: t.id, mapId: map.id, name: t.name, imageUrl: '', initiative: 10, hp: null, type: t.type as 'npc', disposition: null, characterId: t.characterId as string | null })) });
          return { page: 1, tokenId: 'hero-0', mapId: map.id, ...step(home, i) };
        },
      },
    ];
    const out = [];
    for (const kind of kinds) {
      await kind.before?.();
      const session = new Session();
      session.connect();
      const results: Array<Measured & { cpu: number; queries: number; read: number }> = [];
      const WARM_UP = 2;
      for (let i = 0; i < moves + WARM_UP; i++) {
        clearCeilings();
        if (i === WARM_UP) {
          await session.post('Profiler.enable');
          await session.post('Profiler.setSamplingInterval', { interval: 500 });
          await session.post('Profiler.start');
        }
        const move = kind.move(i);
        Object.assign(asked, { on: true, queries: 0, bytes: 0, by: new Map() });
        const cpu = process.cpuUsage();
        child.send({ move });
        const measured = await answer<Measured>(child, 'measured');
        const { user, system } = process.cpuUsage(cpu);
        asked.on = false;
        if (measured.errors.length > 0 || measured.own === 0) throw new Error(`${kind.name}: the move was not made: ${measured.errors[0] ?? 'no confirmation'}`);
        if (i >= WARM_UP) results.push({ ...measured, cpu: (user + system) / 1000, queries: asked.queries, read: asked.bytes });
      }
      const { profile } = await session.post('Profiler.stop');
      session.disconnect();
      const { shares, functions } = shareOut(profile, top);
      const of = (pick: (m: (typeof results)[number]) => number) => median(results.map(pick));
      const row = {
        walls: pieces, move: kind.name, last: of((m) => m.last), own: of((m) => m.own), cpu: of((m) => m.cpu), events: of((m) => m.events), bytes: of((m) => m.bytes), queries: of((m) => m.queries), read: of((m) => m.read),
        byEvent: results.at(-1)!.byEvent,
        // The last move's questions, the largest answers first, then the most asked.
        byQuery: [...asked.by].sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, top),
        shares: Object.fromEntries(Object.entries(shares).map(([k, ms]) => [k, ms / moves] as const).sort((a, b) => b[1] - a[1])),
        functions: functions.map(([name, ms]) => [name, ms / moves] as const),
      };
      out.push(row);
    }
    return out;
  } finally {
    child.kill();
    clearState(campaignId);
    await server.close();
    await backgroundWork.finished();
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { campaignId } });
    await prisma.character.deleteMany({ where: { campaignId } });
    await prisma.campaign.deleteMany({ where: { id: campaignId } });
    await prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  }
}

async function main(): Promise<void> {
  const { values: args } = parseArgs({ options: {
    walls: { type: 'string', default: '500,2000,5000' }, moves: { type: 'string', default: '4' }, top: { type: 'string', default: '0' }, json: { type: 'boolean', default: false },
  } });
  const refusal = testDatabaseRefusal(process.env.DATABASE_URL);
  if (refusal || !process.env.DATABASE_URL) throw new Error(refusal ?? 'Set DATABASE_URL to a throwaway test database.');
  countQueries();
  if (!args.json) console.log(`${cpus()[0]?.model.trim()}, ${cpus().length} processors, Node ${process.version}`);
  for (const pieces of args.walls.split(',').map(Number)) {
    for (const row of await measure(pieces, Number(args.moves), Number(args.top))) {
      if (args.json) { console.log(JSON.stringify(row)); continue; }
      console.log(`\n${row.walls} wall pieces, ${row.move}: last answer ${row.last.toFixed(0)} ms, own ${row.own.toFixed(0)} ms, cpu ${row.cpu.toFixed(0)} ms, ${row.events} events of ${kb(row.bytes)}, ${row.queries} questions of ${kb(row.read)}`);
      for (const [name, [count, bytes]] of Object.entries(row.byEvent)) console.log(`    sent ${name} ×${count} ${kb(bytes)}`);
      for (const [name, ms] of Object.entries(row.shares)) if (ms >= 0.5) console.log(`  ${ms.toFixed(1).padStart(8)} ms  ${name}`);
      for (const [text, [count, bytes]] of row.byQuery) console.log(`    asked ×${count} ${kb(bytes)}  ${text.replace(/"public"\./g, '').replace(/"/g, '').replace(/\s+/g, ' ').slice(0, 230)}`);
      for (const [name, ms] of row.functions) console.log(`  ${ms.toFixed(1).padStart(8)} ms  under ${name}`);
    }
  }
}

if (process.argv.includes('--pages')) void pages();
else main().then(() => process.exit(0), (error: unknown) => { console.error(error); process.exit(1); });
