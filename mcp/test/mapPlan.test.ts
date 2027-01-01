// Added for Mistwarden on 2027-01-01.
// apply_map_plan against a stand-in for the server that keeps one map, saves
// whole lists as the real routes do, and can fail or change in between.
import { readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../src/config.ts';
import { inMap, Manifest } from '../src/guards.ts';
import { Api } from '../src/http.ts';
import { registerTools } from '../src/tools.ts';

const C = '11111111-2222-4333-8444-555555555555';
const MAP = '66666666-7777-4888-9999-000000000000';
const OTHER = '66666666-7777-4888-9999-000000000001';
const wallId = (n: number) => `bbbbbbbb-0000-4000-8000-00000000000${n}`;
const lightId = (n: number) => `cccccccc-0000-4000-8000-00000000000${n}`;
const line = (n: number) => ({ x1: n * 10, y1: 0, x2: n * 10, y2: 50 });

type Row = Record<string, unknown> & { id: string };
interface World { name: string; width: number; role: string; shown: string; walls: Row[]; lights: Row[]; settings: Record<'lightingEnabled' | 'globalIllumination' | 'fogEnabled' | 'explorationEnabled', boolean>; fogData: unknown }

let dir: string;
let world: World;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'mistwarden-plan-'));
  await mkdir(path.join(dir, 'files'));
  world = {
    name: 'Crypt', width: 10, role: 'GM', shown: OTHER,
    walls: [
      { id: wallId(1), ...line(1), type: 'wall' },
      { id: wallId(2), ...line(2), type: 'wall' },
      // Every field a wall may have, on one the plan leaves alone.
      { id: wallId(3), ...line(3), type: 'door-locked', lockDc: 15, arcaneLock: true, lockPasses: ['a word'], secret: true, findDc: 18, breakDc: 20, stuck: true },
      { id: wallId(4), ...line(4), type: 'door-locked', lockDc: 12, breakDc: 14, stuck: true },
    ],
    lights: [
      { id: lightId(1), x: 5, y: 5, brightRadius: 2, dimRadius: 4, color: '#ffaa00', enabled: true },
      { id: lightId(2), x: 9, y: 9, brightRadius: 2, dimRadius: 4, color: '#ffaa00', enabled: false, flicker: false },
    ],
    settings: { lightingEnabled: false, globalIllumination: true, fogEnabled: true, explorationEnabled: false },
    fogData: { fogCols: 2, fogRows: 1, revealed: [true, false] },
  };
});

const plan = (over: Record<string, unknown> = {}) => ({
  mapId: MAP, mapName: 'Crypt', expect: { walls: 4, lights: 2 },
  removeWalls: [{ id: wallId(1), ...line(1), type: 'wall' }],
  retype: [{ id: wallId(2), from: 'wall', to: 'door-closed', secret: true, findDc: 15 }, { id: wallId(4), from: 'door-locked', to: 'door-closed' }],
  addWalls: [{ ...line(6), type: 'door-locked', lockDc: 13 }, { ...line(7), type: 'window' }],
  removeLights: [{ id: lightId(1), x: 5, y: 5 }],
  addLights: [{ x: 20, y: 20, brightRadius: 4, dimRadius: 8, color: '#ffcc66' }],
  settings: { lightingEnabled: true, globalIllumination: false },
  ...over,
});

/** `before` runs as a request arrives (throw a Response to refuse it), `after` once it is stored. */
interface Hooks { before?: (route: string) => void; after?: (route: string) => void; sleep?: (ms: number) => Promise<void> }

async function harness(switches: Partial<Settings> = {}, hooks: Hooks = {}, { owned = true, backup = true } = {}) {
  const manifest = await Manifest.load(dir, C);
  if (owned) {
    await manifest.add('wall', world.walls.map((w) => inMap(MAP, w.id)));
    await manifest.add('light', world.lights.map((l) => inMap(MAP, l.id)));
    await manifest.add('map', [MAP]);
  }
  if (backup) await manifest.recordBackup();

  const calls: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const base = `/api/campaigns/${C}`;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const route = `${init?.method} ${new URL(url).pathname.replace(`${base}/maps/${MAP}`, 'map').replace(base, 'campaign')}`;
    calls.push(route);
    const reply = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    try {
      hooks.before?.(route);
      const body = init?.body ? JSON.parse(init.body as string) as Record<string, unknown> : {};
      if (init?.method === 'PUT') bodies.push(body);
      let answer: unknown;
      if (route === 'GET campaign') answer = { campaign: { id: C, name: 'Mistvale', userRole: world.role, currentMapId: world.shown, memberships: [], maps: [] } };
      else if (route === 'GET map') answer = { map: { id: MAP, name: world.name, width: world.width, height: 500, gridSize: 50, tokens: [], wallSegments: world.walls, lights: world.lights, fogData: world.fogData, ...world.settings } };
      else if (route === 'PUT map/walls') {
        // As arcaneLocksApplied: a closed door newly under an Arcane Lock is locked as it is stored.
        const locked = new Set(world.walls.filter((w) => w.arcaneLock).map((w) => w.id));
        world.walls = (body.segments as Row[]).map((w) => (w.arcaneLock && !locked.has(w.id) && w.type === 'door-closed' ? { ...w, type: 'door-locked' } : w));
        answer = { segments: world.walls };
      } else if (route === 'PUT map/lights') {
        world.lights = body.lights as Row[];
        answer = { lights: world.lights };
      } else if (route === 'PUT map') {
        Object.assign(world.settings, body);
        answer = { map: {} };
      } else return new Response('{}', { status: 404 });
      const res = reply(answer);
      hooks.after?.(route);
      return res;
    } catch (err) {
      if (err instanceof Response) return err;
      throw err;
    }
  }) as typeof fetch;

  const handlers = new Map<string, (args: unknown) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>>();
  const server = { registerTool: (name: string, _meta: unknown, fn: never) => { handlers.set(name, fn); } } as unknown as McpServer;
  const settings: Settings = {
    sessionFile: path.join(dir, 'session.json'), stateDir: dir, backupDir: path.join(dir, 'backups'), fileRoot: path.join(dir, 'files'),
    allowAnyEdit: false, playerVisible: false, coGm: false, backupMaxAgeHours: 6, ...switches,
  };
  registerTools(server, { api: new Api({ baseUrl: 'http://mistwarden.test', cookie: 'sid=x' }, { fetch: fetchImpl, sleep: hooks.sleep ?? (async () => {}) }), settings });
  const call = async (args: Record<string, unknown>) => {
    const r = await handlers.get('apply_map_plan')!({ campaignId: C, ...args });
    return { isError: !!r.isError, text: r.content[0].text };
  };
  return {
    call, bodies,
    run: async (p: unknown, args: Record<string, unknown> = { dryRun: false }) => {
      await writeFile(path.join(dir, 'files', 'plan.json'), JSON.stringify(p));
      return call({ path: 'plan.json', ...args });
    },
    puts: () => calls.filter((c) => c.startsWith('PUT')),
  };
}

const refusal = (status: number) => new Response(JSON.stringify({ message: 'no' }), { status, headers: { 'content-type': 'application/json' } });
const undoFiles = () => readdir(path.join(dir, 'backups')).catch(() => [] as string[]);
const undoPath = async () => path.join(dir, 'backups', (await undoFiles())[0]);
const copy = () => structuredClone(world);

describe('apply_map_plan', () => {
  it('is a dry run by default: counts before and after, nothing written', async () => {
    const was = copy();
    const h = await harness();
    const r = await h.run(plan(), {});
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.text)).toMatchObject({
      dryRun: true, mismatches: [], refusals: [],
      before: { walls: 4, lights: 2, wallsByType: { wall: 2, 'door-locked': 2 }, lightingEnabled: false },
      after: { walls: 5, lights: 2, wallsByType: { 'door-closed': 2, 'door-locked': 2, window: 1 }, lightingEnabled: true, globalIllumination: false },
    });
    expect(h.puts()).toEqual([]);
    expect(await undoFiles()).toEqual([]);
    expect(world).toEqual(was);
  });

  it('writes each list once, leaves every field of the rest as it was, and keeps the manifest', async () => {
    const was = copy();
    const h = await harness();
    const r = await h.run(plan());
    expect(r.text).toContain('"wallSegments": "written"');
    expect(r.isError).toBe(false);
    expect(h.puts()).toEqual(['PUT map/walls', 'PUT map/lights', 'PUT map']);
    expect(world.walls.slice(0, 3)).toEqual([
      { ...was.walls[1], type: 'door-closed', secret: true, findDc: 15 },
      was.walls[2],
      { id: wallId(4), ...line(4), type: 'door-closed', lockDc: 12, breakDc: 14 },
    ]);
    expect(world.walls.slice(3)).toEqual([
      { id: expect.any(String), ...line(6), type: 'door-locked', lockDc: 13 }, { id: expect.any(String), ...line(7), type: 'window' },
    ]);
    expect(world.lights).toEqual([was.lights[1], { id: expect.any(String), x: 20, y: 20, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true }]);
    expect(world.settings).toEqual({ ...was.settings, lightingEnabled: true, globalIllumination: false });
    const manifest = await Manifest.load(dir, C);
    for (const w of world.walls) expect(manifest.has('wall', inMap(MAP, w.id))).toBe(true);
    for (const l of world.lights) expect(manifest.has('light', inMap(MAP, l.id))).toBe(true);
    expect(manifest.has('wall', inMap(MAP, wallId(1)))).toBe(false);
    expect(manifest.has('light', inMap(MAP, lightId(1)))).toBe(false);
  });

  it('saves the map as it was first, for the owner alone', async () => {
    const was = copy();
    let savedFirst = false;
    const h = await harness({}, { before: (route) => { if (route === 'PUT map/walls') savedFirst = readdirSync(path.join(dir, 'backups')).length === 1; } });
    const r = await h.run(plan());
    const file = await undoPath();
    expect(savedFirst).toBe(true);
    expect(path.basename(file)).toMatch(new RegExp(`^map-${MAP}-.*\\.json$`));
    expect(JSON.parse(r.text).undoFile).toBe(file);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8')).before).toEqual({ wallSegments: was.walls, lights: was.lights, settings: was.settings });
  });

  it('writes nothing when the undo file cannot be saved', async () => {
    await writeFile(path.join(dir, 'blocked'), '');
    const h = await harness({ backupDir: path.join(dir, 'blocked') });
    const r = await h.run(plan());
    expect(r.text).toMatch(/undo file could not be saved/);
    expect(h.puts()).toEqual([]);
  });

  it('refuses a second run of the same plan, one that only retypes or sets too', async () => {
    const h = await harness();
    expect((await h.run(plan())).isError).toBe(false);
    const after = copy();
    expect((await h.run(plan())).text).toMatch(/is not on the map/);
    const settingsOnly = { mapId: MAP, mapName: 'Crypt', expect: { walls: 5, lights: 2 }, settings: { lightingEnabled: true } };
    expect((await h.run(settingsOnly)).text).toMatch(/changes nothing/);
    expect((await h.run({ ...settingsOnly, settings: {}, retype: [{ id: wallId(2), from: 'wall', to: 'door-closed' }] })).text).toMatch(/type is "door-closed", the plan says "wall"/);
    expect(world).toEqual(after);
    expect(await undoFiles()).toHaveLength(1);
  });

  const mismatches: Array<[string, Record<string, unknown>, RegExp]> = [
    ['another name', { mapName: 'Cellar' }, /is named "Crypt"/],
    ['another wall count', { expect: { walls: 5, lights: 2 } }, /has 4 walls, the plan expects 5/],
    ['another light count', { expect: { walls: 4, lights: 1 } }, /has 2 lights/],
    ['a wall that is gone', { removeWalls: [{ id: wallId(9), ...line(1), type: 'wall' }] }, /is not on the map/],
    ['a wall elsewhere', { removeWalls: [{ id: wallId(1), ...line(1), x1: 10.5, type: 'wall' }] }, /x1 is 10, the plan says 10.5/],
    ['a wall of another type', { removeWalls: [{ id: wallId(1), ...line(1), type: 'window' }] }, /type is "wall"/],
    ['a retype from another type', { retype: [{ id: wallId(2), from: 'window', to: 'wall' }] }, /type is "wall", the plan says "window"/],
    ['a light elsewhere', { removeLights: [{ id: lightId(1), x: 6, y: 5 }] }, /x is 5/],
    ['a wall named twice', { retype: [{ id: wallId(1), from: 'wall', to: 'window' }] }, /named twice/],
    ['a secret window', { addWalls: [{ ...line(6), type: 'window', secret: true }] }, /are for doors/],
    ['a wall far off the map', { addWalls: [{ ...line(6), x1: 90_000, type: 'wall' }] }, /outside the map/],
    ['an unknown key', { extra: 1 }, /Unrecognized key/],
    ['an unknown key in a wall', { addWalls: [{ ...line(6), type: 'wall', colour: 'red' }] }, /Unrecognized key/],
  ];
  it.each(mismatches)('writes nothing at all for %s', async (_what, over, message) => {
    const was = copy();
    const h = await harness();
    const r = await h.run(plan(over));
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(message);
    expect(h.puts()).toEqual([]);
    expect(await undoFiles()).toEqual([]);
    expect(world).toEqual(was);
  });

  it('refuses where the server would drop a field it does not know', async () => {
    world.walls[2].newField = 1;
    const h = await harness();
    expect((await h.run(plan())).text).toMatch(/would not keep the wallSegments as it is now whole: 2: Unrecognized key: "newField"/);
    expect(h.puts()).toEqual([]);
  });

  it('names every mismatch and refusal in a dry run', async () => {
    const h = await harness({}, {}, { owned: false, backup: false });
    world.shown = MAP;
    const r = JSON.parse((await h.run(plan({ mapName: 'Cellar', expect: { walls: 1, lights: 1 } }), {})).text);
    expect(r.mismatches).toHaveLength(3);
    expect(r.refusals.join('\n')).toMatch(/players currently see[^]*3 walls[^]*Call create_backup first/);
    expect(h.puts()).toEqual([]);
  });

  const guards: Array<[string, () => Promise<Awaited<ReturnType<typeof harness>>>, RegExp]> = [
    ['a player', async () => { world.role = 'PLAYER'; return harness(); }, /GM/],
    ['the map players see, with every switch on', async () => { world.shown = MAP; return harness({ allowAnyEdit: true, playerVisible: true, coGm: true }); }, /players currently see/],
    ['objects it did not create', () => harness({}, {}, { owned: false }), /not created by this/],
    ['no recent backup', () => harness({}, {}, { backup: false }), /Call create_backup first/],
  ];
  it.each(guards)('refuses %s', async (_what, make, message) => {
    const h = await make();
    const r = await h.run(plan());
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(message);
    expect(h.puts()).toEqual([]);
    expect(await undoFiles()).toEqual([]);
  });

  it('touches what it did not create with the override on, and reads plans only from the file folder', async () => {
    const h = await harness({ allowAnyEdit: true }, {}, { owned: false });
    await writeFile(path.join(dir, 'outside.json'), JSON.stringify(plan()));
    expect((await h.call({ path: '../outside.json', dryRun: false })).text).toMatch(/outside MISTWARDEN_MCP_FILE_ROOT/);
    expect((await h.run(plan())).isError).toBe(false);
  });
});

describe('fog and exploration', () => {
  const fog = { mapId: MAP, mapName: 'Crypt', expect: { walls: 4, lights: 2 }, settings: { fogEnabled: false, explorationEnabled: true } };

  it('shows both values in a dry run, sends only the flags, leaves the revealed squares, and goes back', async () => {
    const was = copy();
    const h = await harness();
    expect(JSON.parse((await h.run(fog, {})).text)).toMatchObject({ before: { fogEnabled: true, explorationEnabled: false }, after: { fogEnabled: false, explorationEnabled: true } });
    expect((await h.run(fog)).isError).toBe(false);
    expect(h.bodies).toEqual([{ fogEnabled: false, explorationEnabled: true }]);
    expect(world).toEqual({ ...was, settings: { ...was.settings, fogEnabled: false, explorationEnabled: true } });
    expect((await h.call({ path: await undoPath(), undo: true, dryRun: false })).isError).toBe(false);
    expect(world).toEqual(was);
  });

  it('refuses on a map too large to turn them on again, and reports revealed squares that changed', async () => {
    world.width = 600;
    const h = await harness();
    expect((await h.run(fog)).text).toMatch(/fogEnabled cannot be changed/);
    expect(h.puts()).toEqual([]);
    world.width = 10;
    const wiped = await harness({}, { after: (route) => { if (route === 'PUT map') world.fogData = null; } });
    const r = await wiped.run(fog);
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/fogData\) are not as they were/);
  });
});

describe('a failure in the middle', () => {
  it('says what is written and what is not, and undo goes back from there', async () => {
    const was = copy();
    const h = await harness({}, { before: (route) => { if (route === 'PUT map/lights') throw refusal(500); } });
    const r = await h.run(plan());
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/"wallSegments": "written",\s+"lights": "not written",\s+"settings": "not written"/);
    expect(r.text).toContain(`undo: true, path: "${await undoPath()}", dryRun: false`);
    expect(h.puts()).toEqual(['PUT map/walls', 'PUT map/lights']);
    const manifest = await Manifest.load(dir, C);
    expect(manifest.has('wall', inMap(MAP, world.walls[3].id))).toBe(true);
    expect(manifest.has('light', inMap(MAP, lightId(1)))).toBe(true);

    expect((await h.call({ path: await undoPath(), undo: true, dryRun: false })).isError).toBe(false);
    expect(world).toEqual(was);
  });

  it('reads the map to tell a request that was stored though it answered with an error', async () => {
    const h = await harness({}, { after: (route) => { if (route === 'PUT map/walls') throw refusal(500); } });
    const r = await h.run(plan());
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/"wallSegments": "written",\s+"lights": "not written"/);
  });

  it('says so when it cannot tell', async () => {
    let down = false;
    const h = await harness({}, { before: (route) => { if (route === 'PUT map/lights') down = true; if (down) throw refusal(500); } });
    const r = await h.run(plan());
    expect(r.text).toMatch(/"wallSegments": "written \(the server said so; not read again\)",\s+"lights": "UNKNOWN[^"]*",\s+"settings": "not written"/);
  });

  it('reports a wall that is not as intended afterwards', async () => {
    const h = await harness({}, { after: (route) => { if (route === 'PUT map') world.walls[1].type = 'door-open'; } });
    const r = await h.run(plan());
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/"wallSegments": "differs/);
    expect(r.text).toContain(`wallSegments ${wallId(3)} is `);
  });
});

describe('a list held back by the rate limit', () => {
  afterEach(() => { vi.useRealTimers(); });

  /** The first walls request is answered with "wait 30 s"; `meanwhile` happens during that wait. */
  async function held(meanwhile: () => void) {
    vi.useFakeTimers({ toFake: ['Date'] });
    let hit = false;
    const h = await harness({}, {
      before: (route) => {
        if (route !== 'PUT map/walls' || hit) return;
        hit = true;
        throw new Response('{}', { status: 429, headers: { 'retry-after': '30' } });
      },
      sleep: async (ms) => { vi.setSystemTime(Date.now() + ms); meanwhile(); },
    });
    return { h, r: await h.run(plan()) };
  }

  it('goes out after a new read when the map is still the same', async () => {
    const { h, r } = await held(() => {});
    expect(r.isError).toBe(false);
    expect(h.puts()).toEqual(['PUT map/walls', 'PUT map/walls', 'PUT map/lights', 'PUT map']);
  });

  it('is not sent over walls somebody changed meanwhile, nor to the map now shown', async () => {
    const changed = await held(() => { world.walls.push({ id: wallId(8), ...line(8), type: 'wall' }); });
    expect(changed.r.text).toMatch(/changed by someone else/);
    expect(changed.h.puts()).toEqual(['PUT map/walls']);
    expect(world.walls).toHaveLength(5);
    world.walls.pop();
    const shown = await held(() => { world.shown = MAP; });
    expect(shown.r.text).toMatch(/players currently see/);
    expect(shown.h.puts()).toEqual(['PUT map/walls']);
  });
});

describe('undo', () => {
  it('puts everything back, the manifest too, and not twice', async () => {
    const was = copy();
    const h = await harness();
    await h.run(plan());
    const added = world.walls[3].id;
    const args = { path: path.basename(await undoPath()), undo: true };
    const applied = copy();
    expect(JSON.parse((await h.call(args)).text)).toMatchObject({ dryRun: true, mismatches: [], refusals: [], after: { walls: 4 } });
    expect(world).toEqual(applied);

    expect((await h.call({ ...args, dryRun: false })).isError).toBe(false);
    expect(world).toEqual(was);
    const manifest = await Manifest.load(dir, C);
    expect(manifest.has('wall', inMap(MAP, wallId(1)))).toBe(true);
    expect(manifest.has('light', inMap(MAP, lightId(1)))).toBe(true);
    expect(manifest.has('wall', inMap(MAP, added))).toBe(false);
    expect((await h.call({ ...args, dryRun: false })).text).toMatch(/already as it was/);
  });

  it('refuses once the map was changed, is the one shown, or has no recent backup', async () => {
    const h = await harness();
    await h.run(plan());
    const args = { path: await undoPath(), undo: true, dryRun: false };
    const puts = h.puts().length;
    world.shown = MAP;
    expect((await h.call(args)).text).toMatch(/players currently see/);
    world.shown = OTHER;
    world.lights[0].enabled = true;
    const r = await h.call(args);
    expect(r.text).toMatch(/changed since the plan was applied/);
    expect(r.text).toContain(lightId(2));
    world.lights[0].enabled = false;
    const late = await harness({ backupMaxAgeHours: -1 });
    expect((await late.call(args)).text).toMatch(/Call create_backup first/);
    expect(h.puts()).toHaveLength(puts);
    expect(late.puts()).toEqual([]);
  });

  it('takes undo files from the backup folder only, and no plan as one', async () => {
    const h = await harness();
    await h.run(plan());
    const file = path.join(dir, 'files', 'undo.json');
    await writeFile(file, await readFile(await undoPath(), 'utf8'));
    expect((await h.call({ path: file, undo: true, dryRun: false })).text).toMatch(/outside the backup folder/);
    await writeFile(path.join(dir, 'backups', 'plan.json'), JSON.stringify(plan()));
    expect((await h.call({ path: 'plan.json', undo: true, dryRun: false })).text).toMatch(/undo file is not as it must be/);
  });

  it('puts back a door under an Arcane Lock that stood unlocked', async () => {
    Object.assign(world.walls[2], { type: 'door-closed', stuck: undefined });
    world = JSON.parse(JSON.stringify(world)) as World;
    const was = copy();
    const h = await harness();
    expect((await h.run(plan({ removeWalls: [{ id: wallId(3), ...line(3), type: 'door-closed' }] }))).isError).toBe(false);
    expect((await h.call({ path: await undoPath(), undo: true, dryRun: false })).isError).toBe(false);
    expect(world).toEqual(was);
  });
});
