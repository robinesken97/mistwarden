// Added for Mistwarden on 2026-11-28.
// The tools against a stub of the REST API: which are registered under which
// switch, and what the guards let through to the server.
import { mkdir, mkdtemp, readdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Settings } from '../src/config.ts';
import { inMap, Manifest } from '../src/guards.ts';
import { Api } from '../src/http.ts';
import { registerTools } from '../src/tools.ts';
import { gridPng } from './png.ts';

const C = '11111111-2222-4333-8444-555555555555';
const MAP = '66666666-7777-4888-9999-000000000000';
const TOKEN = 'aaaaaaaa-0000-4000-8000-000000000001';
const DOOR = 'bbbbbbbb-0000-4000-8000-000000000001';
const WALL = 'bbbbbbbb-0000-4000-8000-000000000002';
const token = { id: TOKEN, name: 'Rat', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, visible: false, controlledBy: null, hp: { current: 10, max: 10, temp: 0 } };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'mistwarden-tools-'));
});

type Route = (body: Record<string, unknown> | undefined, url?: string) => unknown;

function harness(switches: Partial<Settings> = {}, extra: Record<string, Route> = {}) {
  const routes: Record<string, Route> = {
    [`GET /api/campaigns/${C}`]: () => ({ campaign: { id: C, name: 'Mistvale', userRole: 'GM', currentMapId: MAP, memberships: [], maps: [] } }),
    [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({
      map: {
        id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, tokens: [token],
        wallSegments: [{ id: DOOR, x1: 0, y1: 0, x2: 50, y2: 0, type: 'door-closed' }, { id: WALL, x1: 0, y1: 0, x2: 0, y2: 50, type: 'wall' }],
      },
    }),
    [`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`]: (b) => ({ token: { ...token, ...b } }),
    [`DELETE /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`]: () => ({}),
    [`PATCH /api/campaigns/${C}/maps/${MAP}/walls/${DOOR}`]: (b) => ({ segment: { id: DOOR, ...b } }),
    [`POST /api/campaigns/${C}/dice-rolls`]: (b) => ({ roll: { total: 7, secret: b?.secret ?? false } }),
    'POST /api/creatures/import-markdown': (b) => ({ dryRun: b?.dryRun, rows: [] }),
    // A test's own routes win over these.
    ...extra,
  };
  const calls: Array<{ route: string; body?: Record<string, unknown> }> = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const route = `${init?.method} ${new URL(url).pathname}`;
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>)
      // A form's text fields (the file left out).
      : init?.body instanceof FormData ? Object.fromEntries([...init.body].filter(([, v]) => typeof v === 'string')) : undefined;
    calls.push({ route, body });
    const answer = routes[route] as Route | undefined;
    const answered = answer?.(body, url);
    // A route may answer with its own Response, a refusal for one.
    if (answered instanceof Response) return answered;
    return new Response(JSON.stringify(answer !== undefined ? answered : { message: `no route ${route}` }), { status: answer !== undefined ? 200 : 404, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  const handlers = new Map<string, (args: unknown) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>>();
  const inputs = new Map<string, z.ZodRawShape>();
  const server = {
    registerTool: (name: string, meta: { inputSchema: z.ZodRawShape }, fn: never) => { inputs.set(name, meta.inputSchema); handlers.set(name, fn); },
  } as unknown as McpServer;
  const settings: Settings = {
    sessionFile: path.join(dir, 'session.json'), stateDir: dir, backupDir: path.join(dir, 'backups'), fileRoot: path.join(dir, 'files'),
    allowAnyEdit: false, playerVisible: false, coGm: false, backupMaxAgeHours: 6, ...switches,
  };
  const names = registerTools(server, { api: new Api({ baseUrl: 'http://mistwarden.test', cookie: 'sid=x' }, { fetch: fetchImpl }), settings });
  const call = async (name: string, args: Record<string, unknown>) => {
    const fn = handlers.get(name);
    if (!fn) throw new Error(`${name} is not registered`);
    const r = await fn(args);
    return { isError: !!r.isError, text: r.content[0].text };
  };
  const sent = (route: string) => calls.filter((c) => c.route === route);
  /** A tool's arguments as the MCP client's call is checked against its schema, unknown keys dropped. */
  const parsed = (name: string, args: Record<string, unknown>) => z.object(inputs.get(name)!).parse(args);
  return { names, call, sent, parsed };
}

const TABLE_TOOLS = ['send_chat', 'send_whisper', 'start_combat', 'next_turn', 'roll_initiative', 'set_vibe', 'queue_music', 'start_session', 'end_session', 'update_campaign'];

describe('switches', () => {
  it('registers no table tool without co-GM or player-visible; reading and secret rolls are always there', () => {
    const { names } = harness();
    for (const t of TABLE_TOOLS) expect(names).not.toContain(t);
    for (const t of ['roll_dice', 'get_initiative', 'get_music_queue', 'get_messages', 'list_sessions', 'read_file', 'import_creatures_markdown']) expect(names).toContain(t);
    expect(new Set(names).size).toBe(names.length);
    for (const switches of [{ coGm: true }, { playerVisible: true }]) {
      const on = harness(switches).names;
      for (const t of TABLE_TOOLS) expect(on).toContain(t);
    }
  });

  it('rolls in secret without a switch, refuses a public roll', async () => {
    const h = harness();
    const pub = await h.call('roll_dice', { campaignId: C, expression: '1d20' });
    expect(pub.isError).toBe(true);
    expect(pub.text).toMatch(/whole table/);
    expect((await h.call('roll_dice', { campaignId: C, expression: '1d20', secret: true })).isError).toBe(false);
    expect(h.sent(`POST /api/campaigns/${C}/dice-rolls`).map((c) => c.body?.secret)).toEqual([true]);
  });
});

describe('local files', () => {
  it('share_document takes .md and .txt only, and no hidden file or folder', async () => {
    const files = path.join(dir, 'files');
    await mkdir(path.join(files, '.private'), { recursive: true });
    await writeFile(path.join(files, '.private', 'a.md'), 'text');
    await writeFile(path.join(files, '.b.md'), 'text');
    await writeFile(path.join(files, 'c.json'), '{}');
    await writeFile(path.join(files, 'd.TXT'), 'text');
    await symlink(path.join(files, '.b.md'), path.join(files, 'link.md'));
    await symlink(path.join(files, 'c.json'), path.join(files, 'json.md'));
    const h = harness({ playerVisible: true }, {
      'POST /api/assets/documents': () => ({ asset: { id: TOKEN } }),
      [`POST /api/campaigns/${C}/documents`]: () => ({}),
    });
    const share = (file: string) => h.call('share_document', { campaignId: C, name: 'Handout', path: file });
    for (const file of ['.private/a.md', '.b.md', 'link.md']) expect((await share(file)).text).toMatch(/hidden/);
    for (const file of ['c.json', 'json.md']) expect((await share(file)).text).toMatch(/only \.md and \.txt/);
    expect(h.sent('POST /api/assets/documents')).toEqual([]);
    expect((await share('d.TXT')).isError).toBe(false);
    expect(h.sent('POST /api/assets/documents').map((c) => c.body?.content)).toEqual(['text']);
  });
});

describe('queue_music', () => {
  const refusal = () => new Response(JSON.stringify({ error: 'Validation Error', message: 'YouTube is switched off on this server' }), { status: 400, headers: { 'content-type': 'application/json' } });

  it('is a table tool, and passes on the server refusing a video while YouTube is off', async () => {
    expect(harness().names).not.toContain('queue_music');
    const h = harness({ coGm: true }, { [`POST /api/campaigns/${C}/atmosphere/queue`]: refusal });
    const r = await h.call('queue_music', { campaignId: C, videoId: 'abcdefghijk', title: 'Rain' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/YouTube is switched off/);
    expect(h.sent(`POST /api/campaigns/${C}/atmosphere/queue`).map((c) => c.body)).toEqual([{ videoId: 'abcdefghijk', title: 'Rain' }]);
  });

  it('refuses neither or both of a file and a video before asking the server', async () => {
    const h = harness({ playerVisible: true });
    expect((await h.call('queue_music', { campaignId: C })).isError).toBe(true);
    expect((await h.call('queue_music', { campaignId: C, videoId: 'abcdefghijk', audioAssetId: TOKEN })).isError).toBe(true);
    expect(h.sent(`POST /api/campaigns/${C}/atmosphere/queue`)).toEqual([]);
  });
});

describe('co-GM mode on a token this server did not create, on the map players see', () => {
  it('without it, refuses even hit points', async () => {
    const h = harness();
    const r = await h.call('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, hp: { current: 3 } });
    expect(r.isError).toBe(true);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`)).toEqual([]);
  });

  it('changes game state, keeping the hit points it was not given', async () => {
    const h = harness({ coGm: true });
    const r = await h.call('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, hp: { current: 3 }, conditions: ['prone'], x: 2, y: 3 });
    expect(r.isError).toBe(false);
    const [put] = h.sent(`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`);
    expect(put.body).toEqual({ hp: { current: 3, max: 10, temp: 0 }, conditions: ['prone'], position: { x: 2, y: 3 } });
  });

  it('keeps a carried light\'s flicker setting unless one is given', async () => {
    const lit = { ...token, light: { brightRadius: 4, dimRadius: 8, color: '#ffaa00', enabled: true, flicker: false } };
    const h = harness({ allowAnyEdit: true, playerVisible: true }, { [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, tokens: [lit] } }) });
    const change = (light: Record<string, unknown>) => h.call('update_token', h.parsed('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, light }));
    await change({ brightRadius: 2, dimRadius: 4 });
    await change({ brightRadius: 2, dimRadius: 4, flicker: true });
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`).map((c) => (c.body?.light as { flicker?: boolean }).flicker)).toEqual([false, true]);
  });

  it('refuses a rename, a mixed change, and a delete', async () => {
    const h = harness({ coGm: true });
    expect((await h.call('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, name: 'Big rat' })).text).toMatch(/not created by this MCP server/);
    expect((await h.call('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, hp: { current: 3 }, size: 2 })).isError).toBe(true);
    expect((await h.call('delete_token', { campaignId: C, mapId: MAP, tokenId: TOKEN })).text).toMatch(/not created by this MCP server/);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`)).toEqual([]);
    expect(h.sent(`DELETE /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`)).toEqual([]);
  });

  it('opens a door, but does not turn a wall into one', async () => {
    const h = harness({ coGm: true });
    expect((await h.call('update_wall', { campaignId: C, mapId: MAP, wallId: DOOR, type: 'door-open' })).isError).toBe(false);
    expect((await h.call('update_wall', { campaignId: C, mapId: MAP, wallId: WALL, type: 'door-open' })).isError).toBe(true);
    expect(h.sent(`PATCH /api/campaigns/${C}/maps/${MAP}/walls/${DOOR}`)).toHaveLength(1);
  });
});

describe('backup before deleting', () => {
  it('refuses to delete its own token until create_backup has succeeded recently', async () => {
    const h = harness({ playerVisible: true });
    const manifest = await Manifest.load(dir, C);
    await manifest.add('token', [inMap(MAP, TOKEN)]);
    expect((await h.call('delete_token', { campaignId: C, mapId: MAP, tokenId: TOKEN })).text).toMatch(/Call create_backup first/);
    await manifest.recordBackup();
    expect((await h.call('delete_token', { campaignId: C, mapId: MAP, tokenId: TOKEN })).isError).toBe(false);
    expect(h.sent(`DELETE /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`)).toHaveLength(1);
  });
});

describe('instance imports', () => {
  it('is a dry run unless asked otherwise', async () => {
    await mkdir(path.join(dir, 'files'));
    await writeFile(path.join(dir, 'files', 'beasts.md'), '### Thrumwing Drake\n');
    const row = { line: 1, name: 'Thrumwing Drake', status: 'imported', warnings: [], lairActionItems: 3, regionalEffectItems: 2, descriptionLength: 40 };
    const h = harness({}, { 'POST /api/creatures/import-markdown': () => ({ rows: [row] }) });
    expect(JSON.parse((await h.call('import_creatures_markdown', { path: 'beasts.md', sourceTag: 'mcp-test', edition: '2014' })).text).rows).toEqual([row]);
    await h.call('import_creatures_markdown', { path: 'beasts.md', sourceTag: 'mcp-test', edition: '2014', dryRun: false });
    expect(h.sent('POST /api/creatures/import-markdown').map((c) => [c.body?.dryRun, c.body?.markdown, c.body?.edition])).toEqual([
      [true, '### Thrumwing Drake\n', '2014'],
      [false, '### Thrumwing Drake\n', '2014'],
    ]);
  });

  it('imports species, backgrounds and feats as a dry run unless asked otherwise, and deletes them by tag', async () => {
    await mkdir(path.join(dir, 'files'));
    await writeFile(path.join(dir, 'files', 'options.md'), '## Feats\n\n### Lantern Ward\n\nYou keep a lamp lit.\n');
    const h = harness({}, {
      'POST /api/character-options/species/import-markdown': () => ({ rows: [] }),
      'POST /api/character-options/backgrounds/import-markdown': () => ({ rows: [] }),
      'POST /api/character-options/feats/import-markdown': () => ({ rows: [] }),
    });
    for (const [tool, kind] of [['import_species_markdown', 'species'], ['import_backgrounds_markdown', 'backgrounds'], ['import_feats_markdown', 'feats']]) {
      await h.call(tool, { path: 'options.md', sourceTag: 'mcp-test', edition: '2024', name: 'Notes', onlyUnderHeading: 'Feats' });
      expect(h.sent(`POST /api/character-options/${kind}/import-markdown`).map((c) => c.body)).toEqual([{
        markdown: '## Feats\n\n### Lantern Ward\n\nYou keep a lamp lit.\n', sourceTag: 'mcp-test', edition: '2024', name: 'Notes', onlyUnderHeading: 'Feats', dryRun: true,
      }]);
    }
    await h.call('delete_imported_feats', { sourceTag: 'mcp-test', confirm: true });
    expect(h.sent('DELETE /api/character-options/feats/imported/mcp-test')).toHaveLength(1);
  });

  it('deletes a whole library source by its tag', async () => {
    const h = harness({}, { 'DELETE /api/admin/library/custom%3Amcp-test': () => ({ tag: 'custom:mcp-test', deleted: { spells: 2 } }) });
    const r = await h.call('delete_library_source', { tag: 'custom:mcp-test', confirm: true });
    expect(JSON.parse(r.text)).toEqual({ tag: 'custom:mcp-test', deleted: { spells: 2 } });
    expect(h.sent('DELETE /api/admin/library/custom%3Amcp-test')).toHaveLength(1);
  });

  it('writes and lists the instance\'s feature mappings', async () => {
    const h = harness({}, { 'PUT /api/admin/feature-mappings': () => ({ mapping: { kind: 'class', owner: 'rogue', name: 'sneak attack' } }), 'GET /api/admin/feature-mappings': () => ({ mappings: [] }) });
    const mapping = { rider: { dice: { count: 1, sides: 6 } } };
    await h.call('set_feature_mapping', { kind: 'class', owner: 'rogue', name: 'sneak attack', mapping });
    expect(h.sent('PUT /api/admin/feature-mappings').map((c) => c.body)).toEqual([{ kind: 'class', owner: 'rogue', name: 'sneak attack', mapping }]);
    expect(JSON.parse((await h.call('list_feature_mappings', {})).text)).toEqual({ mappings: [] });
  });

  it('writes a spell mapping without an owner', async () => {
    const h = harness({}, { 'PUT /api/admin/feature-mappings': () => ({ mapping: { kind: 'spell', owner: '*', name: 'warding glow' } }) });
    const mapping = { effects: [{ name: 'Warding Glow', source: { kind: 'spell', name: 'Warding Glow' }, modifiers: [{ kind: 'acFloor', value: 15 }] }] };
    await h.call('set_feature_mapping', { kind: 'spell', name: 'warding glow', mapping });
    expect(h.sent('PUT /api/admin/feature-mappings').map((c) => c.body)).toEqual([{ kind: 'spell', name: 'warding glow', mapping }]);
  });
});

describe('items', () => {
  const CHAR = 'cccccccc-0000-4000-8000-000000000009';
  const ITEM = 'eeeeeeee-0000-4000-8000-000000000001';
  const give = { [`POST /api/campaigns/${C}/characters/${CHAR}/inventory`]: () => ({ message: 'Item given', added: true, quantity: 2, character: { data: {} } }) };

  it('gives an item only in co-GM mode, without echoing the sheet', async () => {
    const off = harness({}, give);
    expect((await off.call('give_item', { campaignId: C, characterId: CHAR, itemId: ITEM, quantity: 2 })).text).toMatch(/MISTWARDEN_MCP_COGM/);
    expect(off.sent(`POST /api/campaigns/${C}/characters/${CHAR}/inventory`)).toEqual([]);
    const on = harness({ coGm: true }, give);
    const r = await on.call('give_item', { campaignId: C, characterId: CHAR, itemId: ITEM, quantity: 2 });
    expect(JSON.parse(r.text)).toEqual({ message: 'Item given', added: true, quantity: 2 });
    expect(on.sent(`POST /api/campaigns/${C}/characters/${CHAR}/inventory`)[0].body).toEqual({ itemId: ITEM, quantity: 2 });
  });

  it('gives an item its player does not know, with what the DM says of it and of its curse', async () => {
    const h = harness({ coGm: true }, give);
    for (const unidentified of [{ name: 'Slim sword' }, { name: 'Odd axe', notes: 'Notched', looksLike: ITEM, curse: { text: 'Kept close', bindsAttunement: true } }, { name: 'Black plate', curse: false }]) {
      expect(JSON.parse((await h.call('give_item', { campaignId: C, characterId: CHAR, itemId: ITEM, unidentified })).text)).toMatchObject({ added: true });
      expect(h.sent(`POST /api/campaigns/${C}/characters/${CHAR}/inventory`).at(-1)!.body).toEqual({ itemId: ITEM, quantity: 1, unidentified });
    }
  });

  it('imports items as a dry run unless asked otherwise', async () => {
    await mkdir(path.join(dir, 'files'));
    await writeFile(path.join(dir, 'files', 'gear.md'), '## Reed Rope\n');
    const h = harness({}, { 'POST /api/items/import-markdown': (b) => ({ dryRun: b?.dryRun, rows: [] }) });
    await h.call('import_items_markdown', { path: 'gear.md', sourceTag: 'mcp-test', edition: '2014' });
    expect(h.sent('POST /api/items/import-markdown').map((c) => c.body?.dryRun)).toEqual([true]);
  });
});

describe('update_character', () => {
  const CHAR = 'cccccccc-0000-4000-8000-000000000001';
  const ME = 'dddddddd-0000-4000-8000-000000000001';
  const PLAYER = 'dddddddd-0000-4000-8000-000000000002';
  const at = '2026-11-28T10:00:00.000Z';
  const routesFor = (owner: string): Record<string, Route> => ({
    'GET /api/auth/me': () => ({ user: { id: ME } }),
    [`GET /api/characters/${CHAR}`]: () => ({ character: { id: CHAR, userId: owner, campaignId: C, name: 'Wren', updatedAt: at, data: { hp: 9, notes: 'old', level: 3 } } }),
    [`PUT /api/characters/${CHAR}`]: (b) => ({ character: { id: CHAR, ...b } }),
  });

  it('reads a sheet whole, its pact slots kept apart with it, and names them in its description', async () => {
    const pact = { total: 2, expended: 1, level: 3 };
    const h = harness({}, { [`GET /api/characters/${CHAR}`]: () => ({ character: { id: CHAR, userId: PLAYER, campaignId: C, name: 'Wren', updatedAt: at, data: { spellcasting: { slots: { 1: { total: 4, expended: 0 } }, pactSlots: pact } } } }) });
    const r = await h.call('get_character', { campaignId: C, characterId: CHAR });
    expect(JSON.parse(r.text).data.spellcasting.pactSlots).toEqual(pact);
  });

  it('merges only the named fields, after saving the sheet as it was to a private file', async () => {
    const h = harness({ coGm: true }, routesFor(ME));
    const r = await h.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { hp: 4 } });
    expect(r.isError).toBe(false);
    expect(h.sent(`PUT /api/characters/${CHAR}`)[0].body).toEqual({ data: { hp: 4, notes: 'old', level: 3 }, updatedAt: at });
    const folder = path.join(dir, 'backups', 'characters', C);
    const [file] = await readdir(folder);
    expect(JSON.parse(r.text).previousSheetSavedTo).toBe(path.join(folder, file));
    expect(JSON.parse(await readFile(path.join(folder, file), 'utf8')).data).toEqual({ hp: 9, notes: 'old', level: 3 });
    expect((await stat(path.join(folder, file))).mode & 0o777).toBe(0o600);
  });

  it('marks an armorClass or speed it sets as typed where the sheet followed the sheet, and adds nothing to any other sheet', async () => {
    const followed: Record<string, Route> = { ...routesFor(ME), [`GET /api/characters/${CHAR}`]: () => ({ character: { id: CHAR, userId: ME, campaignId: C, name: 'Wren', updatedAt: at, data: { armorClass: 14, acMode: 'computed', speed: 30, speedMode: 'computed' } } }) };
    const h = harness({ coGm: true }, followed);
    await h.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { armorClass: 17 } });
    expect(h.sent(`PUT /api/characters/${CHAR}`)[0].body?.data).toEqual({ armorClass: 17, acMode: 'manual', speed: 30, speedMode: 'computed' });
    const plain = harness({ coGm: true }, routesFor(ME));
    await plain.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { armorClass: 17 } });
    expect(plain.sent(`PUT /api/characters/${CHAR}`)[0].body?.data).toEqual({ hp: 9, notes: 'old', level: 3, armorClass: 17 });
    // A preparedMax sets the typed mode, which an absent mode would otherwise ignore.
    await plain.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { preparedMax: 7 } });
    expect(plain.sent(`PUT /api/characters/${CHAR}`)[1].body?.data).toEqual({ hp: 9, notes: 'old', level: 3, preparedMax: 7, preparedMaxMode: 'manual' });
  });

  it("needs the edit override for another member's character, and a current updatedAt", async () => {
    const cogm = harness({ coGm: true }, routesFor(PLAYER));
    expect((await cogm.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { hp: 4 } })).text).toMatch(/ALLOW_ANY_EDIT/);
    expect(cogm.sent(`PUT /api/characters/${CHAR}`)).toEqual([]);
    expect((await harness({}, routesFor(ME)).call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { hp: 4 } })).isError).toBe(true);
    const any = harness({ allowAnyEdit: true }, routesFor(PLAYER));
    expect((await any.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: '2026-11-27T00:00:00.000Z', fields: { hp: 4 } })).text).toMatch(/changed at/);
    expect((await any.call('update_character', { campaignId: C, characterId: CHAR, updatedAt: at, fields: { hp: 4 } })).isError).toBe(false);
  });
});

// Mistwarden, 2026-11-28: a copy of a scene, and the grid's look.
describe('duplicate_scene', () => {
  const COPY = '77777777-7777-4777-8777-000000000000';
  const COPIED_TOKEN = 'cccccccc-0000-4000-8000-000000000001';
  const walls = [{ id: DOOR, x1: 0, y1: 0, x2: 50, y2: 0, type: 'door-closed' }, { id: WALL, x1: 0, y1: 0, x2: 0, y2: 50, type: 'wall' }];
  const copyRoute = {
    [`POST /api/campaigns/${C}/maps/${MAP}/duplicate`]: () => ({
      map: { id: COPY, name: 'Crypt (copy)', width: 10, height: 10, gridSize: 50, tokens: [{ ...token, id: COPIED_TOKEN }], wallSegments: walls, lights: [] },
    }),
  };

  it('copies the map players see, with no switch and no backup, and owns on the copy what it owned on the original', async () => {
    const h = harness({}, copyRoute);
    const manifest = await Manifest.load(dir, C);
    await manifest.add('wall', [inMap(MAP, DOOR)]);
    const r = await h.call('duplicate_scene', { campaignId: C, mapId: MAP, fog: false });
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.text)).toMatchObject({ mapId: COPY, name: 'Crypt (copy)', tokens: 1, walls: 2, current: false });
    expect(h.sent(`POST /api/campaigns/${C}/maps/${MAP}/duplicate`)[0].body).toEqual({ fog: false });
    expect(manifest.has('map', COPY)).toBe(true);
    expect(manifest.has('wall', inMap(COPY, DOOR))).toBe(true);
    expect(manifest.has('wall', inMap(COPY, WALL))).toBe(false);
    // The rat was not this server's on the original, so it is not on the copy.
    expect(manifest.has('token', inMap(COPY, COPIED_TOKEN))).toBe(false);
  });

  it("owns the copy of a token that was this server's", async () => {
    const h = harness({}, copyRoute);
    const manifest = await Manifest.load(dir, C);
    await manifest.add('token', [inMap(MAP, TOKEN)]);
    expect((await h.call('duplicate_scene', { campaignId: C, mapId: MAP, name: 'Crypt, later' })).isError).toBe(false);
    expect(h.sent(`POST /api/campaigns/${C}/maps/${MAP}/duplicate`)[0].body).toEqual({ name: 'Crypt, later' });
    expect(manifest.has('token', inMap(COPY, COPIED_TOKEN))).toBe(true);
  });
});

// Mistwarden, 2026-11-28: scene templates, and the creature size setting.
describe('scene templates', () => {
  const COPY = '77777777-7777-4777-8777-000000000001';
  const copied = (isTemplate: boolean) => () => ({ map: { id: COPY, name: 'Crypt', width: 10, height: 10, gridSize: 50, tokens: [], wallSegments: [], lights: [], isTemplate } });

  it('saves a map as a template and makes a scene from one through their routes, owning the copy', async () => {
    const h = harness({}, {
      [`POST /api/campaigns/${C}/maps/${MAP}/save-as-template`]: copied(true),
      [`POST /api/campaigns/${C}/maps/${MAP}/create-from-template`]: copied(false),
    });
    const saved = await h.call('save_scene_as_template', { campaignId: C, mapId: MAP, tokens: false });
    expect(JSON.parse(saved.text)).toMatchObject({ mapId: COPY, isTemplate: true, current: false });
    expect(h.sent(`POST /api/campaigns/${C}/maps/${MAP}/save-as-template`)[0].body).toEqual({ tokens: false });
    const made = await h.call('create_scene_from_template', { campaignId: C, mapId: MAP });
    expect(JSON.parse(made.text)).toMatchObject({ mapId: COPY, isTemplate: false });
    expect((await Manifest.load(dir, C)).has('map', COPY)).toBe(true);
  });

  it('lists maps with isTemplate', async () => {
    const h = harness({}, {
      [`GET /api/campaigns/${C}/maps`]: () => ({ maps: [{ id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50 }, { id: COPY, name: 'Inn', width: 10, height: 10, gridSize: 50, isTemplate: true }] }),
    });
    const listed = JSON.parse((await h.call('list_maps', { campaignId: C })).text);
    expect(listed.map((m: { isTemplate: boolean }) => m.isTemplate)).toEqual([false, true]);
  });
});

describe('place_creature and useCreatureSize', () => {
  const CREATURE = 'dddddddd-0000-4000-8000-000000000001';
  const placed = (useCreatureSize: boolean | undefined) => harness({ coGm: true }, {
    [`GET /api/campaigns/${C}`]: () => ({ campaign: { id: C, name: 'Mistvale', userRole: 'GM', currentMapId: null, useCreatureSize, memberships: [], maps: [] } }),
    [`GET /api/campaigns/${C}/creatures/${CREATURE}`]: () => ({ id: CREATURE, name: 'Ogre', size: { width: 2, height: 2 }, statBlock: { hpMax: 59 }, disposition: 'hostile' }),
    [`POST /api/campaigns/${C}/maps/${MAP}/tokens`]: (b) => ({ token: { ...token, ...b, id: TOKEN } }),
  });
  const sentSize = async (useCreatureSize: boolean | undefined) => {
    const h = placed(useCreatureSize);
    expect((await h.call('place_creature', { campaignId: C, mapId: MAP, creatureId: CREATURE, x: 2, y: 2 })).isError).toBe(false);
    return h.sent(`POST /api/campaigns/${C}/maps/${MAP}/tokens`)[0].body?.size;
  };

  it("places 1x1 while the setting is off or absent, and the stat block's size while it is on", async () => {
    expect(await sentSize(false)).toEqual({ width: 1, height: 1 });
    expect(await sentSize(undefined)).toEqual({ width: 1, height: 1 });
    expect(await sentSize(true)).toEqual({ width: 2, height: 2 });
  });

  it('sets it with update_campaign', async () => {
    const h = harness({ coGm: true }, { [`PUT /api/campaigns/${C}`]: (b) => ({ campaign: { id: C, ...b } }) });
    await h.call('update_campaign', { campaignId: C, useCreatureSize: true });
    expect(h.sent(`PUT /api/campaigns/${C}`)[0].body).toEqual({ useCreatureSize: true });
  });
});

describe('update_campaign and the time of day', () => {
  it("keeps a period's lights decide through the tool's schema and sends it", async () => {
    const h = harness({ coGm: true }, { [`PUT /api/campaigns/${C}`]: (b) => ({ campaign: { id: C, ...b } }) });
    const periods = [{ name: 'day', hue: '#FFFFFF', filter: '' }, { name: 'dark', hue: '#1A1A2E', filter: '', picture: 'night', lightsDecide: true }];
    const args = h.parsed('update_campaign', { campaignId: C, vibeSettings: { periods } });
    expect((args.vibeSettings as { periods: Array<{ lightsDecide?: boolean }> }).periods.map((p) => p.lightsDecide)).toEqual([undefined, true]);
    await h.call('update_campaign', args);
    expect((h.sent(`PUT /api/campaigns/${C}`)[0].body?.vibeSettings as { periods: unknown[] }).periods).toEqual(periods);
  });
});

describe('update_map_settings and the grid look', () => {
  it("sends the look and answers with it", async () => {
    const look = { gridColor: '#ffffff', gridOpacity: 0.6, gridLineWidth: 1 };
    const h = harness({ playerVisible: true }, {
      [`PUT /api/campaigns/${C}/maps/${MAP}`]: (b) => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, ...b } }),
    });
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const r = await h.call('update_map_settings', { campaignId: C, mapId: MAP, ...look });
    expect(r.isError).toBe(false);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}`)[0].body).toEqual(look);
    expect(JSON.parse(r.text).gridLook).toEqual({ ...look, gridLinesHidden: false });
  });

  it('hides the grid lines for a picture with a grid of its own', async () => {
    const h = harness({ playerVisible: true }, {
      [`PUT /api/campaigns/${C}/maps/${MAP}`]: (b) => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, ...b } }),
    });
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const r = await h.call('update_map_settings', { campaignId: C, mapId: MAP, gridLinesHidden: true });
    expect(r.isError).toBe(false);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}`)[0].body).toEqual({ gridLinesHidden: true });
    expect(JSON.parse(r.text).gridLook.gridLinesHidden).toBe(true);
  });
});

describe('night pictures', () => {
  const NIGHT = 'dddddddd-0000-4000-8000-000000000001';

  it('create_map_from_image refuses a night picture of another size before uploading anything', async () => {
    const h = harness();
    await mkdir(path.join(dir, 'files'));
    await writeFile(path.join(dir, 'files', 'day.png'), gridPng(200, 100));
    await writeFile(path.join(dir, 'files', 'night.png'), gridPng(200, 120));
    const r = await h.call('create_map_from_image', { campaignId: C, path: 'day.png', nightPath: 'night.png', name: 'Yard', gridPx: 50 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/200 x 120 pixels, the picture 200 x 100/);
    expect(h.sent('POST /api/assets/upload')).toEqual([]);
  });

  it('create_map_from_image uploads both and names the night picture on the map', async () => {
    let uploads = 0;
    const h = harness({}, {
      'POST /api/assets/upload': () => ({ asset: { id: uploads++ === 0 ? MAP : NIGHT } }),
      'GET /api/config': () => ({ mapPictureMaxSide: 4096 }),
      [`POST /api/campaigns/${C}/maps`]: (b) => ({ map: { id: MAP, name: b?.name, width: b?.width, height: b?.height, gridSize: b?.gridSize, nightImageUrl: b?.nightImageUrl } }),
    });
    await mkdir(path.join(dir, 'files'));
    await writeFile(path.join(dir, 'files', 'day.png'), gridPng(200, 100));
    await writeFile(path.join(dir, 'files', 'night.png'), gridPng(200, 100));
    const r = await h.call('create_map_from_image', { campaignId: C, path: 'day.png', nightPath: 'night.png', name: 'Yard', gridPx: 50 });
    expect(r.isError).toBe(false);
    expect(h.sent(`POST /api/campaigns/${C}/maps`)[0].body).toMatchObject({ imageUrl: MAP, nightImageUrl: NIGHT });
    expect(JSON.parse(r.text).hasNightPicture).toBe(true);
  });

  it('update_map_settings uploads a night picture, or removes it with null', async () => {
    const h = harness({ playerVisible: true }, {
      'POST /api/assets/upload': () => ({ asset: { id: NIGHT } }),
      [`PUT /api/campaigns/${C}/maps/${MAP}`]: (b) => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, ...b } }),
    });
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    await mkdir(path.join(dir, 'files'));
    await writeFile(path.join(dir, 'files', 'night.png'), gridPng(500, 500));
    const set = await h.call('update_map_settings', { campaignId: C, mapId: MAP, nightPicturePath: 'night.png' });
    expect(JSON.parse(set.text).hasNightPicture).toBe(true);
    const off = await h.call('update_map_settings', { campaignId: C, mapId: MAP, nightPicturePath: null });
    expect(JSON.parse(off.text).hasNightPicture).toBe(false);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}`).map((c) => c.body)).toEqual([{ nightImageUrl: NIGHT }, { nightImageUrl: null }]);
  });
});

describe('token picture framing', () => {
  const PICTURE = 'cccccccc-0000-4000-8000-000000000001';
  const framing = { focusX: 0.3, focusY: 0.2, zoom: 2 };

  it('set_token_framing sends the framing and answers the saved one', async () => {
    const h = harness({}, {
      [`PATCH /api/assets/${PICTURE}/framing`]: (b) => ({ asset: { id: PICTURE, name: 'Rat', ...b } }),
    });
    const r = await h.call('set_token_framing', { assetId: PICTURE, ...framing });
    expect(r.isError).toBe(false);
    expect(h.sent(`PATCH /api/assets/${PICTURE}/framing`)[0].body).toEqual(framing);
    expect(JSON.parse(r.text)).toEqual({ assetId: PICTURE, name: 'Rat', ...framing });
  });

  it("set_token_framing passes on the server's refusal", async () => {
    const h = harness();
    const r = await h.call('set_token_framing', { assetId: PICTURE, ...framing });
    expect(r.isError).toBe(true);
  });

  it('list_tokens gives each picture its asset id and framing, and null for a token with none', async () => {
    const pictured = { ...token, id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Fox', imageUrl: `/api/assets/tokens/${PICTURE}` };
    const h = harness({}, {
      [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, tokens: [token, pictured] } }),
      'GET /api/assets/framing': () => ({ framings: { [PICTURE]: framing } }),
    });
    const tokens = JSON.parse((await h.call('list_tokens', { campaignId: C, mapId: MAP })).text);
    expect(tokens.map((t: { picture: unknown }) => t.picture)).toEqual([null, { assetId: PICTURE, ...framing }]);
    expect(h.sent('GET /api/assets/framing')).toHaveLength(1);
  });

  it('list_tokens gives the darkvision that holds now: the form\'s in a form, and what an effect gives', async () => {
    const wolf = { ...token, sightRadius: 12, formSight: { darkvision: 0, blindsight: 0, truesight: 0 } };
    const lit = { ...wolf, id: 'aaaaaaaa-0000-4000-8000-000000000002', effectSightRadius: 6 };
    const h = harness({}, {
      [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, tokens: [wolf, lit] } }),
      'GET /api/assets/framing': () => ({ framings: {} }),
    });
    const tokens = JSON.parse((await h.call('list_tokens', { campaignId: C, mapId: MAP })).text);
    expect(tokens.map((t: { darkvision: number }) => t.darkvision)).toEqual([0, 6]);
  });
});

// Mistwarden, 2026-12-05: folders for scenes and notes.
describe('folders', () => {
  const NOTE = 'eeeeeeee-0000-4000-8000-000000000001';
  const OTHER = 'eeeeeeee-0000-4000-8000-000000000002';
  const row = (id: string, name: string, folder: string | null, isTemplate = false) => ({ id, name, width: 10, height: 10, gridSize: 50, folder, isTemplate });

  it('lists maps with their folder and place in it, counting scenes and templates apart', async () => {
    const h = harness({}, {
      [`GET /api/campaigns/${C}/maps`]: () => ({ maps: [
        row(MAP, 'Crypt', null), row(TOKEN, 'Inn', 'Act I'), row(DOOR, 'Mill', 'Act I'), row(WALL, 'Ruin', 'Act I', true),
      ] }),
    });
    const listed = JSON.parse((await h.call('list_maps', { campaignId: C })).text) as Array<{ folder: string | null; position: number }>;
    expect(listed.map((m) => [m.folder, m.position])).toEqual([[null, 0], ['Act I', 0], ['Act I', 1], ['Act I', 0]]);
  });

  it('lists notes with their folder and place in it, without the stored index', async () => {
    const h = harness({}, {
      [`GET /api/campaigns/${C}/notes`]: () => ({ notes: [
        { id: NOTE, title: 'Rumours', updatedAt: 'x', folder: null, sortIndex: null },
        { id: OTHER, title: 'Inn keeper', updatedAt: 'x', folder: 'People', sortIndex: 4 },
      ] }),
    });
    const listed = JSON.parse((await h.call('list_notes', { campaignId: C })).text);
    expect(listed).toEqual([
      { id: NOTE, title: 'Rumours', updatedAt: 'x', folder: null, position: 0, createdByThisServer: false },
      { id: OTHER, title: 'Inn keeper', updatedAt: 'x', folder: 'People', position: 0, createdByThisServer: false },
    ]);
  });

  it('sends folder and position when creating and moving a note, and leaves them out otherwise', async () => {
    const h = harness({}, {
      [`GET /api/campaigns/${C}/notes`]: () => ({ notes: [] }),
      [`POST /api/campaigns/${C}/notes`]: (b) => ({ note: { id: NOTE, title: b?.title, folder: b?.folder ?? null } }),
      [`PUT /api/campaigns/${C}/notes/${NOTE}`]: (b) => ({ note: { id: NOTE, title: 'Rumours', updatedAt: 'x', folder: b?.folder ?? null } }),
    });
    const made = JSON.parse((await h.call('create_note', { campaignId: C, title: 'Rumours', markdown: '', folder: 'Act I/Town', position: 0 })).text);
    expect(made.folder).toBe('Act I/Town');
    expect(h.sent(`POST /api/campaigns/${C}/notes`)[0].body).toEqual({ title: 'Rumours', content: '', folder: 'Act I/Town', position: 0 });
    await h.call('update_note', { campaignId: C, noteId: NOTE, folder: null });
    await h.call('update_note', { campaignId: C, noteId: NOTE, markdown: 'more' });
    expect(h.sent(`PUT /api/campaigns/${C}/notes/${NOTE}`).map((c) => c.body)).toEqual([{ folder: null }, { content: 'more' }]);
  });

  it('filters list_notes by kind', async () => {
    const h = harness({}, {
      [`GET /api/campaigns/${C}/notes`]: () => ({ notes: [
        { id: NOTE, title: 'A', updatedAt: 'x', kind: 'lore', shared: false },
        { id: OTHER, title: 'B', updatedAt: 'x' },
      ] }),
    });
    const only = JSON.parse((await h.call('list_notes', { campaignId: C, kind: 'lore' })).text);
    expect(only.map((x: { id: string }) => x.id)).toEqual([NOTE]);
    expect(JSON.parse((await h.call('list_notes', { campaignId: C, kind: 'note' })).text).map((x: { id: string }) => x.id)).toEqual([OTHER]);
  });

  it('sends kind and shared on create and update, returns them, and lists them', async () => {
    const h = harness({}, {
      [`GET /api/campaigns/${C}/notes`]: () => ({ notes: [{ id: NOTE, title: 'The Mist', updatedAt: 'x', folder: null, sortIndex: null, kind: 'lore', shared: true, fromGm: false }] }),
      [`POST /api/campaigns/${C}/notes`]: (b) => ({ note: { id: NOTE, title: b?.title, kind: b?.kind ?? 'note', shared: !!b?.shared } }),
      [`PUT /api/campaigns/${C}/notes/${NOTE}`]: (b) => ({ note: { id: NOTE, title: 'Rumours', updatedAt: 'x', kind: b?.kind ?? 'lore', shared: !!b?.shared } }),
    });
    expect(JSON.parse((await h.call('list_notes', { campaignId: C })).text)[0]).toMatchObject({ kind: 'lore', shared: true });
    const made = JSON.parse((await h.call('create_note', { campaignId: C, title: 'Mist lore', markdown: '', kind: 'lore', shared: true })).text);
    expect(made).toMatchObject({ kind: 'lore', shared: true });
    expect(h.sent(`POST /api/campaigns/${C}/notes`)[0].body).toEqual({ title: 'Mist lore', content: '', kind: 'lore', shared: true });
    const changed = JSON.parse((await h.call('update_note', { campaignId: C, noteId: NOTE, shared: false })).text);
    expect(changed.shared).toBe(false);
    expect(h.sent(`PUT /api/campaigns/${C}/notes/${NOTE}`)[0].body).toEqual({ shared: false });
  });

  it('files a map through update_map_settings and a copy through duplicate_scene', async () => {
    const h = harness({}, {
      [`PUT /api/campaigns/${C}/maps/${MAP}`]: (b) => ({ map: { ...row(MAP, 'Crypt', null), ...b } }),
      [`POST /api/campaigns/${C}/maps/${MAP}/duplicate`]: (b) => ({ map: { ...row(TOKEN, 'Crypt (copy)', null), folder: b?.folder, tokens: [], wallSegments: [], lights: [] } }),
    });
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    // MAP is the map players see; filing it still needs the player-visible switch, as every change to it does.
    expect((await h.call('update_map_settings', { campaignId: C, mapId: MAP, folder: 'Act I' })).isError).toBe(true);
    const on = harness({ playerVisible: true }, {
      [`PUT /api/campaigns/${C}/maps/${MAP}`]: (b) => ({ map: { ...row(MAP, 'Crypt', null), ...b } }),
    });
    const filed = JSON.parse((await on.call('update_map_settings', { campaignId: C, mapId: MAP, folder: 'Act I', position: 2 })).text);
    expect(on.sent(`PUT /api/campaigns/${C}/maps/${MAP}`)[0].body).toEqual({ folder: 'Act I', position: 2 });
    expect(filed.folder).toBe('Act I');
    const copy = JSON.parse((await h.call('duplicate_scene', { campaignId: C, mapId: MAP, folder: 'Act II' })).text);
    expect(h.sent(`POST /api/campaigns/${C}/maps/${MAP}/duplicate`)[0].body).toEqual({ folder: 'Act II' });
    expect(copy.folder).toBe('Act II');
  });

  // Mistwarden, 2026-12-05: pinned scenes.
  it('lists whether each map is pinned, and pins one through update_map_settings', async () => {
    const h = harness({ playerVisible: true }, {
      [`GET /api/campaigns/${C}/maps`]: () => ({ maps: [
        { ...row(MAP, 'Crypt', null), pinnedAt: '2026-12-05T12:00:00.000Z' }, row(TOKEN, 'Inn', null),
      ] }),
      [`PUT /api/campaigns/${C}/maps/${MAP}`]: (b) => ({ map: { ...row(MAP, 'Crypt', null), pinnedAt: b?.pinned ? '2026-12-05T12:00:00.000Z' : null } }),
    });
    const listed = JSON.parse((await h.call('list_maps', { campaignId: C })).text) as Array<{ pinned: boolean }>;
    expect(listed.map((m) => m.pinned)).toEqual([true, false]);
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const unpinned = JSON.parse((await h.call('update_map_settings', { campaignId: C, mapId: MAP, pinned: false })).text);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}`)[0].body).toEqual({ pinned: false });
    expect(unpinned.pinned).toBe(false);
    expect(JSON.parse((await h.call('update_map_settings', { campaignId: C, mapId: MAP, pinned: true })).text).pinned).toBe(true);
  });

  it('sends folder and position as form fields with a Universal VTT import', async () => {
    await mkdir(path.join(dir, 'files'), { recursive: true });
    await writeFile(path.join(dir, 'files', 'cellar.dd2vtt'), '{}');
    const h = harness({}, {
      [`POST /api/campaigns/${C}/maps/import-uvtt`]: () => ({ map: row(MAP, 'cellar', 'Act I'), wallCount: 0, portalCount: 0, lightCount: 0 }),
    });
    expect((await h.call('import_uvtt', { campaignId: C, path: 'cellar.dd2vtt', folder: null, position: 1 })).isError).toBe(false);
    expect(h.sent(`POST /api/campaigns/${C}/maps/import-uvtt`)[0].body).toMatchObject({ name: 'cellar', folder: '', position: '1' });
  });
});

describe('token vision on or off', () => {
  it('reports it on list_tokens and get_map, on unless the token says false', async () => {
    const blind = { ...token, id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Owl', visionEnabled: false };
    const h = harness({}, {
      [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, tokens: [token, blind] } }),
    });
    const listed = JSON.parse((await h.call('list_tokens', { campaignId: C, mapId: MAP })).text) as Array<{ name: string; visionEnabled: boolean }>;
    expect(listed.map((t) => [t.name, t.visionEnabled])).toEqual([['Rat', true], ['Owl', false]]);
    const map = JSON.parse((await h.call('get_map', { campaignId: C, mapId: MAP })).text) as { tokens: Array<{ name: string; visionEnabled: boolean }> };
    expect(map.tokens.map((t) => [t.name, t.visionEnabled])).toEqual([['Rat', true], ['Owl', false]]);
  });

  it('sends it with update_token and update_tokens; co-GM mode may not change it, as with darkvision', async () => {
    const h = harness({ allowAnyEdit: true, playerVisible: true });
    expect((await h.call('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, visionEnabled: false })).isError).toBe(false);
    expect((await h.call('update_tokens', { campaignId: C, mapId: MAP, changes: [{ tokenId: TOKEN, visionEnabled: true }] })).isError).toBe(false);
    expect(h.sent(`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`).map((c) => c.body)).toEqual([{ visionEnabled: false }, { visionEnabled: true }]);

    const coGm = harness({ coGm: true });
    expect((await coGm.call('update_token', { campaignId: C, mapId: MAP, tokenId: TOKEN, visionEnabled: false })).text).toMatch(/not created by this MCP server/);
    expect(coGm.sent(`PUT /api/campaigns/${C}/maps/${MAP}/tokens/${TOKEN}`)).toEqual([]);
  });
});

describe('next_turn and an open reaction card', () => {
  it('passes the turn as asked, and sends skipCards only when the GM passes anyway', async () => {
    const h = harness({ coGm: true }, { [`POST /api/campaigns/${C}/initiative/next`]: () => ({ state: { round: 1 } }) });
    await h.call('next_turn', h.parsed('next_turn', { campaignId: C }));
    await h.call('next_turn', h.parsed('next_turn', { campaignId: C, skipCards: true }));
    expect(h.sent(`POST /api/campaigns/${C}/initiative/next`).map((c) => c.body)).toEqual([undefined, { skipCards: true }]);
  });
});

describe('the grid on the picture', () => {
  const PUT = `PUT /api/campaigns/${C}/maps/${MAP}`;
  const route = { [PUT]: (b: Record<string, unknown> | undefined) => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, ...b } }) };
  // Two neighbours of a row, 117.35 picture pixels apart.
  const line = { campaignId: C, mapId: MAP, gridType: 'square', imageWidth: 4000, imageHeight: 3000, first: { x: 82.075, y: 70.375 }, second: { x: 1020.875, y: 70.375 }, cells: 8 };

  it('align_grid sends the fields the app would', async () => {
    const h = harness({ playerVisible: true }, route);
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const r = await h.call('align_grid', line);
    expect(r.isError).toBe(false);
    expect(h.sent(PUT)[0].body).toEqual({ gridType: 'square', gridSize: 117.35, gridOffsetX: 23.4, gridOffsetY: 11.7, width: 35, height: 26, pictureWidth: 4000, pictureHeight: 3000 });
    expect(JSON.parse(r.text).offAxisDegrees).toBe(0);
  });

  it('align_grid keeps off the map the players see, and others\' maps', async () => {
    const live = harness({}, route);
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    expect((await live.call('align_grid', line)).text).toMatch(/players currently see/);
    const other = harness({ playerVisible: true });
    const r = await other.call('align_grid', { ...line, mapId: TOKEN });
    expect(r.isError).toBe(true);
    expect(live.sent(PUT)).toEqual([]);
  });

  it('align_grid refuses a line off the grid with its angle, and one point twice', async () => {
    const h = harness({ playerVisible: true }, route);
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const off = await h.call('align_grid', { ...line, second: { x: 1020.875, y: 220 } });
    expect(off.text).toMatch(/9\.1 degrees off a line of cells of a square grid/);
    expect((await h.call('align_grid', { ...line, second: line.first })).isError).toBe(true);
    expect(h.sent(PUT)).toEqual([]);
  });

  it('update_map_settings takes decimals and both picture sides, or neither', async () => {
    const h = harness({ playerVisible: true }, route);
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const set = { campaignId: C, mapId: MAP, gridSize: 117.35, pictureWidth: 4000, pictureHeight: 3000 };
    expect(h.parsed('update_map_settings', set)).toEqual(set);
    expect(JSON.parse((await h.call('update_map_settings', set)).text).pictureWidth).toBe(4000);
    expect((await h.call('update_map_settings', { campaignId: C, mapId: MAP, pictureWidth: null, pictureHeight: null })).isError).toBe(false);
    for (const half of [{ pictureWidth: 4000 }, { pictureWidth: 4000, pictureHeight: null }]) {
      expect((await h.call('update_map_settings', { campaignId: C, mapId: MAP, ...half })).text).toMatch(/together/);
    }
    expect(h.sent(PUT)).toHaveLength(2);
  });

  it('does not move the grid under painted terrain unless told to', async () => {
    const h = harness({ playerVisible: true }, {
      ...route,
      [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 10, gridSize: 50, difficultCells: [{ x: 1, y: 1 }] } }),
    });
    await (await Manifest.load(dir, C)).add('map', [MAP]);
    const settings = { campaignId: C, mapId: MAP };
    for (const [tool, args] of [['align_grid', line], ['update_map_settings', { ...settings, gridOffsetX: 5 }], ['update_map_settings', { ...settings, width: 12 }]] as const) {
      expect((await h.call(tool, args)).text).toMatch(/1 squares of difficult terrain.*keepTerrain: true/);
    }
    expect(h.sent(PUT)).toEqual([]);
    // What the map already has moves nothing.
    expect((await h.call('update_map_settings', { ...settings, gridSize: 50, gridOffsetX: 0, gridType: 'square' })).isError).toBe(false);
    expect((await h.call('update_map_settings', { ...settings, gridSize: 60, keepTerrain: true })).isError).toBe(false);
    expect((await h.call('align_grid', { ...line, keepTerrain: true })).isError).toBe(false);
    expect(h.sent(PUT).map((c) => c.body?.keepTerrain)).toEqual([undefined, undefined, undefined]);
  });
});

describe('traps and triggers', () => {
  const AREAS_PATH = `/api/campaigns/${C}/maps/${MAP}/areas`;
  const OLD = 'eeeeeeee-0000-4000-8000-000000000001';
  const NEW = 'eeeeeeee-0000-4000-8000-000000000002';
  const stored = { id: OLD, authorId: 'gm', kind: 'trigger', shape: 'cube', anchorX: 75, anchorY: 75, sizeFt: 5, onceOnly: true, hiddenFromPlayers: true, damage: '2d6', damageType: 'piercing', saveAbility: 'dex', saveDc: 12 };
  const routes = {
    [`GET ${AREAS_PATH}`]: () => ({ areas: [stored, { id: NEW, kind: 'area' }] }),
    [`POST ${AREAS_PATH}`]: () => ({ id: NEW }),
    [`DELETE ${AREAS_PATH}/${OLD}`]: () => ({}),
    'GET /api/auth/me': () => ({ user: { id: 'gm' } }),
  };
  const base = { campaignId: C, mapId: MAP };
  const made = async () => {
    const m = await Manifest.load(dir, C);
    await m.add('map', [MAP]);
    await m.add('area', [inMap(MAP, OLD)]);
    return m;
  };

  it('adds one as the app places it: one square, hidden, once only', async () => {
    const h = harness({ playerVisible: true }, routes);
    await made();
    const r = await h.call('add_trigger', { ...base, anchorX: 75, anchorY: 75, damage: '2d6', damageType: 'piercing', saveAbility: 'dex', saveDc: 12 });
    expect(r.isError).toBe(false);
    expect(h.sent(`POST ${AREAS_PATH}`)[0].body?.area).toMatchObject({ shape: 'cube', sizeFt: 5, exact: false, kind: 'trigger', hiddenFromPlayers: true, onceOnly: true, triggerFiresOn: 'any', damage: '2d6' });
  });

  it('lists triggers alone, and changes one by placing it anew before removing the old', async () => {
    const h = harness({ playerVisible: true }, routes);
    await made();
    expect(JSON.parse((await h.call('list_triggers', base)).text).map((a: { id: string }) => a.id)).toEqual([OLD]);
    const r = await h.call('update_trigger', { ...base, areaId: OLD, saveDc: 15 });
    expect(JSON.parse(r.text)).toEqual({ areaId: NEW, replaced: OLD });
    expect(h.sent(`POST ${AREAS_PATH}`)[0].body?.area).toMatchObject({ damage: '2d6', saveDc: 15, anchorX: 75 });
    expect(h.sent(`DELETE ${AREAS_PATH}/${OLD}`)).toHaveLength(1);
  });

  it('changes another person\'s trigger only when told to take it over', async () => {
    const h = harness({ playerVisible: true }, { ...routes, 'GET /api/auth/me': () => ({ user: { id: 'other' } }) });
    await made();
    expect((await h.call('update_trigger', { ...base, areaId: OLD, saveDc: 15 })).text).toMatch(/another person made this trigger/i);
    expect(h.sent(`POST ${AREAS_PATH}`)).toEqual([]);
    expect((await h.call('update_trigger', { ...base, areaId: OLD, saveDc: 15, takeOver: true })).isError).toBe(false);
    expect(h.sent(`POST ${AREAS_PATH}`)[0].body?.area).not.toHaveProperty('takeOver');
  });

  it('keeps the old one when the server refuses the changed one', async () => {
    const h = harness({ playerVisible: true }, { ...routes, [`POST ${AREAS_PATH}`]: () => new Response(JSON.stringify({ message: 'Invalid area' }), { status: 400, headers: { 'content-type': 'application/json' } }) });
    await made();
    expect((await h.call('update_trigger', { ...base, areaId: OLD, saveDc: 15 })).isError).toBe(true);
    expect(h.sent(`DELETE ${AREAS_PATH}/${OLD}`)).toEqual([]);
  });

  it('keeps off the map the players see and others\' triggers, and deletes only with a backup', async () => {
    const live = harness({}, routes);
    const manifest = await made();
    expect((await live.call('add_trigger', { ...base, anchorX: 1, anchorY: 1 })).text).toMatch(/players currently see/);
    const h = harness({ playerVisible: true }, routes);
    expect((await h.call('update_trigger', { ...base, areaId: NEW })).text).toMatch(/not created by this MCP server/);
    expect((await h.call('delete_trigger', { ...base, areaId: OLD })).text).toMatch(/backup/);
    await manifest.recordBackup();
    expect((await h.call('delete_trigger', { ...base, areaId: OLD })).isError).toBe(false);
    expect(live.sent(`POST ${AREAS_PATH}`)).toEqual([]);
  });

  it('refuses what the app\'s editor would not send', async () => {
    const h = harness({ playerVisible: true }, routes);
    await made();
    for (const bad of [{ damage: '2d6' }, { saveAbility: 'dex', condition: 'prone', conditionLasts: 'removed' }]) {
      expect((await h.call('add_trigger', { ...base, anchorX: 1, anchorY: 1, ...bad })).isError).toBe(true);
    }
    expect(() => h.parsed('add_trigger', { ...base, anchorX: 1, anchorY: 1, saveDc: 31 })).toThrow();
    expect(() => h.parsed('add_trigger', { ...base, anchorX: 1, anchorY: 1, damage: '2d7' })).toThrow();
    expect(h.sent(`POST ${AREAS_PATH}`)).toEqual([]);
  });
});

describe('sheltered areas from walls', () => {
  const PUT = `PUT /api/campaigns/${C}/maps/${MAP}`;
  const base = { campaignId: C, mapId: MAP };
  const hut = (x: number, secret?: boolean) => [[x, 50, x + 100, 50], [x + 100, 50, x + 100, 150], [x + 100, 150, x, 150], [x, 150, x, 50]]
    .map(([x1, y1, x2, y2], i) => ({ id: `${x}-${i}`, x1, y1, x2, y2, type: i === 0 && secret ? 'door-closed' : 'wall', ...(i === 0 && secret && { secret }) }));
  const there = { id: 'mine', x: 50, y: 50, width: 100, height: 100 };
  const routes = (wallSegments: unknown, shelteredAreas: unknown = [there]) => ({
    [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 8, gridSize: 50, wallSegments, shelteredAreas } }),
    [PUT]: () => ({ map: {} }),
  });
  const mine = async () => (await Manifest.load(dir, C)).add('map', [MAP]);

  it('adds the closed rooms to the areas there are, and says how many', async () => {
    const h = harness({ playerVisible: true }, routes([...hut(50), ...hut(250)]));
    await mine();
    const r = JSON.parse((await h.call('shelter_rooms', base)).text);
    expect(r).toMatchObject({ dryRun: false, added: 1, areasBefore: 1, rooms: 2, message: '1 area added.', areas: [{ x: 250, y: 50, width: 100, height: 100 }] });
    expect(h.sent(PUT).map((c) => c.body)).toEqual([{ shelteredAreasFrom: [there], shelteredAreas: [there, { id: expect.any(String), x: 250, y: 50, width: 100, height: 100 }] }]);
  });

  it('leaves out a room behind a secret door, and says so', async () => {
    const h = harness({ playerVisible: true }, routes(hut(250, true)));
    await mine();
    const r = JSON.parse((await h.call('shelter_rooms', base)).text);
    expect(r).toMatchObject({ added: 0, secretRoomsLeftOut: 1, message: 'No areas added. 1 room behind secret doors left out.' });
    expect(h.sent(PUT)).toEqual([]);
  });

  it('loses no area drawn while it worked', async () => {
    const drawn = { id: 'drawn', x: 250, y: 50, width: 100, height: 100 };
    const all = routes([...hut(50), ...hut(150 + 100), ...hut(375)], []);
    let reads = 0;
    const read = `GET /api/campaigns/${C}/maps/${MAP}`;
    const h = harness({ playerVisible: true }, { ...all, [read]: () => { const { map } = all[read]() as { map: object }; return { map: { ...map, shelteredAreas: reads++ === 0 ? [] : [drawn] } }; } });
    await mine();
    expect(JSON.parse((await h.call('shelter_rooms', base)).text)).toMatchObject({ added: 2, areasBefore: 1 });
    expect(h.sent(PUT).map((c) => (c.body?.shelteredAreas as Array<{ x: number }>).map((a) => a.x))).toEqual([[250, 50, 375]]);
  });

  it('changes nothing in a dry run, which needs no switch, nor where there is nothing to add', async () => {
    const h = harness({}, routes([...hut(50), ...hut(250)]));
    const r = JSON.parse((await h.call('shelter_rooms', { ...base, dryRun: true })).text);
    expect(r).toMatchObject({ dryRun: true, added: 1, message: 'Dry run, nothing was changed. 1 area added.' });
    const open = harness({ playerVisible: true }, routes([]));
    await mine();
    expect(JSON.parse((await open.call('shelter_rooms', base)).text)).toMatchObject({ added: 0, message: 'No closed rooms found.' });
    expect([...h.sent(PUT), ...open.sent(PUT)]).toEqual([]);
  });

  it('keeps off maps of others, the map the players see and campaigns of another GM', async () => {
    const all = routes(hut(250));
    expect((await harness({ playerVisible: true }, all).call('shelter_rooms', base)).text).toMatch(/not created by this MCP server/);
    await mine();
    expect((await harness({}, all).call('shelter_rooms', base)).text).toMatch(/players currently see/);
    const player = harness({ playerVisible: true }, { ...all, [`GET /api/campaigns/${C}`]: () => ({ campaign: { id: C, name: 'Mistvale', userRole: 'PLAYER', currentMapId: null, memberships: [], maps: [] } }) });
    expect((await player.call('shelter_rooms', { ...base, dryRun: true })).text).toMatch(/not the GM/);
    expect(player.sent(PUT)).toEqual([]);
  });
});

describe('difficult terrain', () => {
  const PUT = `PUT /api/campaigns/${C}/maps/${MAP}`;
  const map = (difficultCells: unknown) => ({
    [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 8, gridSize: 50, gridType: 'square', difficultCells } }),
    [PUT]: () => ({ map: { id: MAP } }),
  });
  const base = { campaignId: C, mapId: MAP };
  const made = async () => (await Manifest.load(dir, C)).add('map', [MAP]);

  it('paints rectangles and cells onto what is there, and clears them', async () => {
    const h = harness({ playerVisible: true }, map([{ x: 0, y: 0 }]));
    await made();
    const r = await h.call('paint_difficult_terrain', { ...base, rects: [{ x: 1, y: 0, width: 2, height: 2 }], cells: [{ x: 9, y: 7 }] });
    expect(JSON.parse(r.text)).toEqual({ mapId: MAP, difficultCells: 6, runs: [{ x: 0, y: 0, width: 3 }, { x: 1, y: 1, width: 2 }, { x: 9, y: 7, width: 1 }] });
    await h.call('clear_difficult_terrain', { ...base, cells: [{ x: 0, y: 0 }] });
    expect(h.sent(PUT)[1].body).toEqual({ difficultCells: [] });
    await h.call('clear_difficult_terrain', { ...base, all: true });
    expect(h.sent(PUT)[2].body).toEqual({ difficultCells: [] });
  });

  it('reads them without a switch and writes only where it may', async () => {
    const h = harness({}, map([{ x: 2, y: 3 }]));
    expect(JSON.parse((await h.call('get_difficult_terrain', base)).text).difficultCells).toBe(1);
    expect((await h.call('paint_difficult_terrain', { ...base, cells: [{ x: 1, y: 1 }] })).text).toMatch(/not created by this MCP server/);
    await made();
    expect((await h.call('paint_difficult_terrain', { ...base, cells: [{ x: 1, y: 1 }] })).text).toMatch(/players currently see/);
    expect(h.sent(PUT)).toEqual([]);
  });

  it('refuses nothing to paint and cells off the map', async () => {
    const h = harness({ playerVisible: true }, map(null));
    await made();
    expect((await h.call('paint_difficult_terrain', base)).text).toMatch(/rects or cells/);
    expect((await h.call('paint_difficult_terrain', { ...base, rects: [{ x: 8, y: 0, width: 3, height: 1 }] })).text).toMatch(/10 wide and 8 high/);
    expect(() => h.parsed('paint_difficult_terrain', { ...base, cells: [{ x: -1, y: 0 }] })).toThrow();
    expect(h.sent(PUT)).toEqual([]);
  });

  it('paints nothing on a hex map, which counts none, but still clears', async () => {
    const h = harness({ playerVisible: true }, {
      ...map([]),
      [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 8, gridSize: 50, gridType: 'hexFlat', difficultCells: [{ x: 1, y: 1 }] } }),
    });
    await made();
    expect((await h.call('paint_difficult_terrain', { ...base, cells: [{ x: 2, y: 2 }] })).text).toMatch(/hex map counts no difficult terrain/);
    expect(h.sent(PUT)).toEqual([]);
    expect((await h.call('clear_difficult_terrain', { ...base, all: true })).isError).toBe(false);
  });

  it('drops squares left off the map, and runs two edits of a map one after the other', async () => {
    let stored = [{ x: 0, y: 0 }, { x: 20, y: 0 }];
    const h = harness({ playerVisible: true }, {
      [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({ map: { id: MAP, name: 'Crypt', width: 10, height: 8, gridSize: 50, difficultCells: stored } }),
      [PUT]: (b) => {
        stored = b?.difficultCells as typeof stored;
        return { map: { id: MAP } };
      },
    });
    await made();
    await Promise.all([1, 2].map((x) => h.call('paint_difficult_terrain', { ...base, cells: [{ x, y: 0 }] })));
    expect(stored).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]);
  });
});

describe('what players see', () => {
  const [ANN, BEN] = ['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2'];
  const VIEW = `GET /api/campaigns/${C}/maps/${MAP}/player-view`;
  const guard = { id: TOKEN, name: 'Guard', position: { x: 1, y: 2 }, size: { width: 1, height: 1 }, visible: true, controlledBy: null };
  const routes = (players: string[]) => ({
    [`GET /api/campaigns/${C}`]: () => ({
      campaign: {
        id: C, name: 'Test', userRole: 'GM', currentMapId: MAP, maps: [],
        memberships: players.map((userId, i) => ({ userId, role: 'PLAYER', user: { displayName: ['Ann', 'Ben'][i] } })),
      },
    }),
    [`GET /api/campaigns/${C}/maps/${MAP}`]: () => ({
      map: {
        id: MAP, name: 'Crypt', width: 10, height: 8, gridSize: 50, fogEnabled: true, fogData: null, lightingEnabled: true,
        tokens: [{ ...guard, nameHidden: true }], lights: [], wallSegments: [{ id: 's1', type: 'door-closed', secret: true }, { id: 's2', type: 'door-open', secret: true }],
      },
    }),
    // Ann controls the token and is sent its name and hit points; Ben is not.
    [VIEW]: (_body: unknown, url?: string) => ({
      map: {
        tokens: [url?.includes(ANN) ? { ...guard, hp: { current: 5, max: 9, temp: 0 } } : { ...guard, name: '' }],
        wallSegments: [{ id: 's1', type: 'wall' }, { id: 's2', type: 'door-open' }],
      },
      areas: [], drawings: [{ id: 'd1', kind: 'text', text: 'Read me' }, { id: 'd2', kind: 'pen', text: null }], globalLight: false,
    }),
  });

  it('merges the server\'s answer for each player and warns, with no switch set', async () => {
    const h = harness({}, routes([ANN, BEN]));
    const view = JSON.parse((await h.call('get_player_view', { campaignId: C, mapId: MAP })).text);
    expect(h.sent(VIEW)).toHaveLength(2);
    expect(view.players).toEqual(['Ann', 'Ben']);
    expect(view.tokens.map((t: { name: string; seenBy: string[] }) => [t.name, t.seenBy])).toEqual([['Guard', ['Ann']], ['', ['Ben']]]);
    expect(view.texts).toEqual([{ drawingId: 'd1', text: 'Read me' }]);
    expect(view.otherDrawings).toBe(1);
    expect(view.doors).toEqual([{ wallId: 's2', type: 'door-open' }]);
    expect(view.secretDoors).toEqual({ showing: ['s2'], hidden: 1 });
    expect(view.fog).toEqual({ enabled: true, revealedPercent: 0 });
    expect(view.warnings.join(' ')).toMatch(/Nothing is revealed.*no light is switched on.*name kept from them: Guard/);
  });

  it('asks for a player with no token where none has joined, and refuses a bad user id', async () => {
    const h = harness({}, routes([]));
    const view = JSON.parse((await h.call('get_player_view', { campaignId: C, mapId: MAP })).text);
    expect(view.warnings[0]).toMatch(/No player has joined/);
    expect((await h.call('get_player_view', { campaignId: C, mapId: MAP, userId: 'x&y' })).text).toMatch(/userId/);
    expect(h.sent(VIEW)).toHaveLength(1);
  });
});

describe('playlists and moods', () => {
  const [LIST, TRACK, MOOD] = ['00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c3'];
  const P = `/api/campaigns/${C}/playlists`;
  const M = `/api/campaigns/${C}/moods`;
  const playlist = { id: LIST, name: 'Tavern', shuffle: false, tracks: [{ assetId: TRACK, name: 'Lute', durationSeconds: 60 }] };
  const routes = (playing: string | null = null) => ({
    [`GET ${P}`]: () => ({ playlists: [playlist] }),
    [`POST ${P}`]: (body: Record<string, unknown> | undefined) => ({ playlist: { ...playlist, name: body?.name } }),
    [`PATCH ${P}/${LIST}`]: () => ({ playlist }),
    [`DELETE ${P}/${LIST}`]: () => new Response(null, { status: 204 }),
    'GET /api/assets': () => ({
      assets: [{ id: TRACK, name: 'Lute', scope: 'USER', campaignId: null }, { id: WALL, name: 'Lute', scope: 'CAMPAIGN', campaignId: MAP }],
      pagination: { total: 2 },
    }),
    [`GET /api/campaigns/${C}/atmosphere/queue`]: () => ({ state: { source: playing ? 'playlist' : null, playlistId: playing, mood: null, resume: null } }),
    [`GET ${M}`]: () => ({ moods: [{ id: MOOD, name: 'Dread', hue: '#223344', effect: 'mist', playlistId: null }] }),
    [`POST ${M}`]: () => ({ mood: { id: MOOD, name: 'Calm' } }),
  });
  const made = async (kind: 'playlist' | 'mood', one: string) => (await Manifest.load(dir, C)).add(kind, [one]);

  it('creates from file names of the audio this campaign may play, and appends', async () => {
    const h = harness({}, routes());
    const r = await h.call('create_playlist', { campaignId: C, name: 'Road', tracks: ['lute'] });
    expect(JSON.parse(r.text)).toEqual({ playlistId: LIST, name: 'Road', tracks: 1 });
    expect(h.sent(`POST ${P}`)[0].body).toEqual({ name: 'Road', tracks: [{ assetId: TRACK }] });
    await h.call('update_playlist', { campaignId: C, playlistId: LIST, addTracks: [WALL] });
    expect(h.sent(`PATCH ${P}/${LIST}`)[0].body).toEqual({ tracks: [{ assetId: TRACK, durationSeconds: 60 }, { assetId: WALL }] });
    expect([...h.sent(`PUT /api/campaigns/${C}/atmosphere/audio`), ...h.sent(`POST /api/campaigns/${C}/atmosphere/queue`)]).toEqual([]);
  });

  it('refuses a taken name, an unknown file, another\'s playlist, the one playing and a delete without a backup', async () => {
    const h = harness({}, routes(LIST));
    expect((await h.call('create_playlist', { campaignId: C, name: 'tavern' })).text).toMatch(/already exists/);
    expect((await h.call('create_playlist', { campaignId: C, name: 'Road', tracks: ['Drums'] })).text).toMatch(/No audio file named "Drums"/);
    expect((await h.call('update_playlist', { campaignId: C, playlistId: LIST, shuffle: true })).text).toMatch(/not created by this MCP server/);
    await made('playlist', LIST);
    expect((await h.call('update_playlist', { campaignId: C, playlistId: LIST, shuffle: true })).text).toMatch(/playlist playing now/);
    expect((await h.call('update_playlist', { campaignId: C, playlistId: LIST, tracks: [], addTracks: [] })).text).toMatch(/one of them/);
    await made('mood', MOOD);
    expect((await h.call('delete_mood', { campaignId: C, moodId: MOOD })).text).toMatch(/needs a backup/);
    expect(() => h.parsed('create_mood', { campaignId: C, name: 'Calm', hue: 'blue' })).toThrow(/#RRGGBB/);
    expect([...h.sent(`POST ${P}`), ...h.sent(`PATCH ${P}/${LIST}`), ...h.sent(`DELETE ${M}/${MOOD}`), ...h.sent(`POST ${M}`)]).toEqual([]);
  });

  it('deletes with a backup, and lists and creates moods', async () => {
    const h = harness({}, routes());
    await made('playlist', LIST);
    await (await Manifest.load(dir, C)).recordBackup();
    expect(JSON.parse((await h.call('delete_playlist', { campaignId: C, playlistId: LIST })).text)).toEqual({ deleted: LIST });
    expect(JSON.parse((await h.call('list_moods', { campaignId: C })).text)[0].moodId).toBe(MOOD);
    await h.call('create_mood', { campaignId: C, name: 'Calm', hue: '#aabbcc', effect: null });
    expect(h.sent(`POST ${M}`)[0].body).toEqual({ name: 'Calm', hue: '#aabbcc', effect: null });
  });
});


describe('set_creature_picture', () => {
  const CREATURE = 'dddddddd-0000-4000-8000-000000000001';
  const ASSET = 'dddddddd-0000-4000-8000-000000000002';
  const PUT_OWN = `PUT /api/campaigns/${C}/creatures/${CREATURE}`;
  const PUT_IMPORTED = `PUT /api/creatures/imported/${CREATURE}/picture`;
  const set = async (creature: Record<string, unknown>, args: Record<string, unknown> = {}, file: Buffer | string = gridPng(50, 50), extra: Record<string, Route> = {}) => {
    const h = harness({}, {
      'GET /api/auth/me': () => ({ user: { id: 'gm', platformRole: 'ADMIN' } }),
      [`GET /api/campaigns/${C}/creatures/${CREATURE}`]: () => ({ id: CREATURE, name: 'Ogre', imageUrl: null, ...creature }),
      'POST /api/assets/upload': () => ({ asset: { id: ASSET } }),
      [PUT_OWN]: (b) => ({ id: CREATURE, imageUrl: b?.imageUrl }),
      [PUT_IMPORTED]: (b) => ({ id: CREATURE, imageUrl: b?.assetId }),
      ...extra,
    });
    await mkdir(path.join(dir, 'files'), { recursive: true });
    await writeFile(path.join(dir, 'files', 'ogre.png'), file);
    const result = await h.call('set_creature_picture', { campaignId: C, creatureId: CREATURE, imagePath: 'ogre.png', ...args });
    return { h, result };
  };

  it('uploads into the campaign for its own creature, and as a global picture for an imported one', async () => {
    const own = await set({ source: 'custom', campaignId: C });
    expect(own.result.isError).toBe(false);
    expect(own.h.sent('POST /api/assets/upload')[0].body).toMatchObject({ type: 'TOKEN', scope: 'CAMPAIGN', campaignId: C });
    expect(own.h.sent(PUT_OWN)[0].body).toEqual({ imageUrl: ASSET });

    const imported = await set({ source: 'custom:marsh', campaignId: null });
    expect(imported.result.isError).toBe(false);
    expect(imported.h.sent('POST /api/assets/upload')[0].body).toEqual({ type: 'TOKEN', scope: 'GLOBAL', name: 'Ogre' });
    expect(imported.h.sent(PUT_IMPORTED)[0].body).toEqual({ assetId: ASSET });
  });

  it('refuses an SRD creature, and replaces a picture only when told to, before uploading', async () => {
    for (const creature of [{ source: 'srd', campaignId: null }, { source: 'custom:marsh', campaignId: null, imageUrl: '/api/assets/tokens/old' }]) {
      const { h, result } = await set(creature);
      expect(result.isError).toBe(true);
      expect(h.sent('POST /api/assets/upload')).toEqual([]);
    }
    const replaced = await set({ source: 'custom:marsh', campaignId: null, imageUrl: '/api/assets/tokens/old' }, { replace: true });
    expect(replaced.result.isError).toBe(false);
    expect(replaced.result.text).toContain('/api/assets/tokens/old');
  });

  it('uploads nothing for an imported creature without an admin account, and names what it uploaded when the creature refuses it', async () => {
    const imported = { source: 'custom:marsh', campaignId: null };
    const gm = await set(imported, {}, gridPng(50, 50), { 'GET /api/auth/me': () => ({ user: { id: 'gm', platformRole: 'USER' } }) });
    expect(gm.result.text).toMatch(/only a platform admin/);
    expect(gm.h.sent('POST /api/assets/upload')).toEqual([]);
    const refused = () => new Response(JSON.stringify({ message: 'No' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const { result } = await set(imported, {}, gridPng(50, 50), { [PUT_IMPORTED]: refused });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(`global asset ${ASSET}`);
  });

  it('refuses a file that is no picture, and one outside the file root', async () => {
    for (const args of [{}, { imagePath: '../session.json' }]) {
      const { h, result } = await set({ source: 'custom', campaignId: C }, args, 'not a picture');
      expect(result.isError).toBe(true);
      expect(h.sent('POST /api/assets/upload')).toEqual([]);
    }
  });
});
