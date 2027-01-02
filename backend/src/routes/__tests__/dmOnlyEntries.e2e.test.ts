// Added for Mistwarden on 2027-01-01.
/**
 * DM only entries of the server's library (services/librarySources.ts): an
 * administrator keeps a source, or one entry, from players. Every route that
 * returns library entries is asked by a player and a spectator of the
 * campaign, its DM, the DM of another campaign, the DM of a practice campaign
 * (which everybody may have), somebody without a campaign, and an
 * administrator. Then what a sheet has of them, and the campaign's DM showing
 * one on purpose. The live events are in
 * websocket/__tests__/roleLeakSweep.integration.test.ts.
 *
 * The books, their entries and their names are invented for these tests.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { GameSystem } from '@prisma/client';
import { Server } from 'socket.io';
import request from 'supertest';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { NewAreaSchema } from '../../validators/areas';
import { addArea } from '../../services/mapAreas';
import { requestAsked, spellRowOf, spellSaveEffect } from '../../services/combatEvents';
import { readSpellScroll } from '../../services/itemUse';
import { askedByMember, askedByToken } from '../../services/heldEntries';
import { openSpells, prepareSpell, type LibrarySpell } from '../../utils/rules/classSpells';
import { rowsInPlay, spellRowsInPlay } from '../../services/featureMappings';
import { listClasses } from '../campaignClasses';
import { setSocketInstance } from '../../websocket/utils';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

jest.setTimeout(60000);

const app = createTestApp();
// Nobody is connected: what is sent goes nowhere.
const io = new Server();
setSocketInstance(io);
const run = randomUUID().slice(0, 8);
/** A book of the DMs: all of it is marked, but for one spell taken out. */
const SECRET = `custom:s${run}`;
/** An open book: one spell of it is marked. */
const OPEN = `custom:o${run}`;
/** A DM only book of which nothing is left for players. */
const SEALED = `custom:z${run}`;
const TAGS = [SECRET, OPEN, SEALED];

type Who = 'player' | 'spectator' | 'dm' | 'otherDm' | 'practiceDm' | 'nobody' | 'admin';
const WHO: Who[] = ['player', 'spectator', 'dm', 'otherDm', 'practiceDm', 'nobody', 'admin'];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
let table: string;
let other: string;
let practice: string;
const campaigns: string[] = [];

const progression = { hitDie: 8, primaryAbilities: [], saves: [], casterKind: 'none', levels: [{ features: ['Veiled Start'] }] };
type Kind = 'creature' | 'spell' | 'item' | 'class' | 'subclass' | 'species' | 'background' | 'feat';
/** The ids of a book's rows, by kind. */
const rows = {} as Record<string, Record<Kind, string>>;
const nameOf = (tag: string, kind: string) => `${kind} ${tag.slice(7, 8)} ${run}`;
/** In SECRET and in OPEN both. */
const SHARED = `Shared ${run}`;
/** SECRET's spell players may see, OPEN's spell they may not. */
let takenOut: string;
let singled: string;

async function book(tag: string) {
  const row = (kind: string) => ({ id: randomUUID(), name: nameOf(tag, kind), source: tag, gameSystem: 'FIFTH_EDITION' as const });
  const made = { creature: row('creature'), spell: row('spell'), item: row('item'), class: row('class'), subclass: row('subclass'), species: row('species'), background: row('background'), feat: row('feat') };
  await prisma.creatureTemplate.create({ data: { ...made.creature, statBlock: {}, challengeRating: '1/4', creatureType: 'Medium beast' } });
  await prisma.spellTemplate.create({ data: { ...made.spell, level: 1 } });
  await prisma.itemTemplate.create({ data: { ...made.item, kind: 'wondrous', rarity: 'rare', description: 'A relic.' } });
  await prisma.classTemplate.create({ data: { ...made.class, progression } });
  await prisma.subclassTemplate.create({ data: { ...made.subclass, className: nameOf(OPEN, 'class'), progression: { features: [{ name: `Gift of ${tag}`, level: 3 }] } } });
  await prisma.speciesTemplate.create({ data: { ...made.species, data: { traits: ['Veil'], subspecies: [{ name: `Sub ${made.species.name}`, traits: [] }] } } });
  // One species told by every book, each with a subspecies of its own: rows that a list may merge into one.
  await prisma.speciesTemplate.create({ data: { ...row('x'), name: SHARED, data: { size: 'Medium', speed: 30, traits: [`Trait ${tag}`], subspecies: [{ name: `Branch ${tag}`, traits: [] }] }, description: `Told by ${tag}`, featureTexts: { [`Trait ${tag}`]: 'x' } } });
  await prisma.subclassTemplate.create({ data: { ...row('x'), name: SHARED, className: nameOf(OPEN, 'class'), progression: { features: [{ name: `Path ${tag}`, level: 3 }] } } });
  await prisma.backgroundTemplate.create({ data: { ...made.background, data: {} } });
  await prisma.featTemplate.createMany({ data: [{ ...made.feat, data: {} }, { ...row('x'), name: SHARED, data: {} }] });
  rows[tag] = Object.fromEntries(Object.entries(made).map(([kind, r]) => [kind, r.id])) as Record<Kind, string>;
}

beforeAll(async () => {
  for (const who of WHO) {
    const user = await createTestUser({ displayName: `Dm only ${who}`, role: who === 'admin' ? 'ADMIN' : 'USER' });
    ids[who] = user.id;
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
  const campaign = async (owner: Who, name: string) => {
    const { id } = await createTestCampaign(ids[owner], { name: `${name} ${run}`, gameSystem: 'FIFTH_EDITION' });
    campaigns.push(id);
    await prisma.campaignMembership.create({ data: { userId: ids[owner], campaignId: id, role: 'GM', characterIds: [] } });
    return id;
  };
  table = await campaign('dm', 'Table');
  other = await campaign('otherDm', 'Elsewhere');
  practice = await campaign('practiceDm', 'Practice');
  await prisma.campaign.update({ where: { id: practice }, data: { isPractice: true } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.player, campaignId: table, role: 'PLAYER', characterIds: [] },
    { userId: ids.otherDm, campaignId: table, role: 'PLAYER', characterIds: [] },
    { userId: ids.spectator, campaignId: table, role: 'SPECTATOR', characterIds: [] },
  ] });
  for (const tag of TAGS) {
    await prisma.librarySource.create({ data: { tag, edition: '2014', name: `Book ${tag}` } });
    await book(tag);
  }
  takenOut = (await prisma.spellTemplate.create({ data: { name: `Taken out ${run}`, source: SECRET, level: 1, gameSystem: 'FIFTH_EDITION' } })).id;
  singled = (await prisma.spellTemplate.create({ data: { name: `Singled ${run}`, source: OPEN, level: 1, gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.featureMapping.createMany({ data: [
    { kind: 'item', owner: '*', name: nameOf(SECRET, 'item').toLowerCase(), source: SECRET, mapping: { effects: [] } },
    { kind: 'item', owner: '*', name: nameOf(OPEN, 'item').toLowerCase(), source: OPEN, mapping: { effects: [] } },
    { kind: 'item', owner: '*', name: nameOf(SEALED, 'item').toLowerCase(), source: SEALED, mapping: { effects: [] } },
  ] });
  // The marks, set as the administrator sets them.
  for (const tag of [SECRET, SEALED]) expect((await agents.admin.patch(`/api/admin/library/${encodeURIComponent(tag)}`).send({ dmOnly: true })).status).toBe(200);
  expect((await agents.admin.put(`/api/admin/library/entries/spells/${takenOut}`).send({ dmOnly: false })).body).toMatchObject({ dmOnly: false, ownMark: true });
  expect((await agents.admin.put(`/api/admin/library/entries/spells/${singled}`).send({ dmOnly: true })).body).toMatchObject({ dmOnly: true, ownMark: true });
});

afterAll(async () => {
  await prisma.character.deleteMany({ where: { userId: { in: Object.values(ids) } } });
  await cleanupCampaigns(campaigns);
  const where = { where: { source: { in: TAGS } } };
  await Promise.all([
    prisma.creatureTemplate.deleteMany(where), prisma.spellTemplate.deleteMany(where), prisma.itemTemplate.deleteMany(where), prisma.classTemplate.deleteMany(where),
    prisma.subclassTemplate.deleteMany(where), prisma.speciesTemplate.deleteMany(where), prisma.backgroundTemplate.deleteMany(where), prisma.featTemplate.deleteMany(where),
    prisma.featureMapping.deleteMany(where),
  ]);
  await prisma.librarySource.deleteMany({ where: { tag: { in: TAGS } } });
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
});

/** A 5E sheet that checks. */
const wholeSheet = { ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as unknown as Record<string, unknown>), characterName: 'Edda' };

const openOnly = (names: string[]) => names.sort();
const OPEN_SPELLS = [nameOf(OPEN, 'spell'), `Taken out ${run}`];
const ALL_SPELLS = [...[SECRET, OPEN, SEALED].map((t) => nameOf(t, 'spell')), `Taken out ${run}`, `Singled ${run}`];
const ALL = (kind: Kind) => TAGS.map((t) => nameOf(t, kind));
const mine = (list: Array<{ name: string }>) => list.map((r) => r.name).filter((n) => n.includes(run)).sort();

/** What the lists under `base` ("/api" or a campaign's address) hold of this test's books. */
async function lists(who: Who, base: string) {
  const get = async (path: string) => {
    const res = await agents[who].get(`${base}/${path}`);
    expect(res.status).toBe(200);
    return res.body;
  };
  const [spells, items, classes, options] = [await get('spells'), await get('items'), await get('classes?all=1'), await get('character-options?all=1')];
  return {
    spell: mine(spells.spells), item: mine(items.items), class: mine(classes.classes), subclass: mine(classes.subclasses).filter((n) => n !== SHARED),
    species: mine(options.species).filter((n) => n !== SHARED), background: mine(options.backgrounds), feat: mine(options.feats).filter((n) => n !== SHARED),
    text: JSON.stringify([spells, items, classes, options]),
  };
}
const open = { spell: openOnly(OPEN_SPELLS), ...Object.fromEntries((['item', 'class', 'subclass', 'species', 'background', 'feat'] as const).map((k) => [k, [nameOf(OPEN, k)]])) };
const everything = { spell: openOnly(ALL_SPELLS), ...Object.fromEntries((['item', 'class', 'subclass', 'species', 'background', 'feat'] as const).map((k) => [k, openOnly(ALL(k))])) };

describe('the lists', () => {
  it.each(['player', 'spectator', 'dm', 'otherDm', 'practiceDm', 'nobody'] as const)('outside a campaign leave them out for the %s', async (who) => {
    const { text, ...found } = await lists(who, '/api');
    expect(found).toEqual(open);
    expect(text).not.toMatch(/"(dmOnly|shownToPlayers)"/);
    expect(text).not.toContain(SECRET.slice(7) + '"}'); // no row says where a hidden one is from
  });

  it('outside a campaign hold them for an administrator, and say so', async () => {
    const { text, ...found } = await lists('admin', '/api');
    expect(found).toEqual(everything);
    expect(text).toContain('"dmOnly":true');
  });

  it.each(['player', 'spectator', 'otherDm'] as const)('in the campaign leave them out for the %s, who does not run it', async (who) => {
    const { text, ...found } = await lists(who, `/api/campaigns/${table}`);
    expect(found).toEqual(open);
    expect(text).not.toMatch(/"(dmOnly|shownToPlayers)"/);
  });

  it('in the campaign hold them for its DM, and say so', async () => {
    const { text: _text, ...found } = await lists('dm', `/api/campaigns/${table}`);
    expect(found).toEqual(everything);
    const spells = (await agents.dm.get(`/api/campaigns/${table}/spells`)).body.spells as Array<{ id: string; dmOnly?: true; shownToPlayers?: boolean }>;
    expect(spells.find((s) => s.id === rows[SECRET].spell)).toMatchObject({ dmOnly: true, shownToPlayers: false });
    expect(spells.find((s) => s.id === takenOut)).not.toHaveProperty('dmOnly');
    const items = (await agents.dm.get(`/api/campaigns/${table}/items`)).body.items as Array<{ id: string }>;
    expect(items.find((i) => i.id === rows[SECRET].item)).toMatchObject({ dmOnly: true, hidden: true });
  });

  it('do not open to the DM of a practice campaign, which everybody may have', async () => {
    const { text: _text, ...found } = await lists('practiceDm', `/api/campaigns/${practice}`);
    expect(found).toEqual(open);
    const creatures = await agents.practiceDm.get(`/api/campaigns/${practice}/creatures`).query({ search: run, limit: 100 });
    expect(mine(creatures.body.creatures)).toEqual([nameOf(OPEN, 'creature')]);
    expect(creatures.body.total).toBe(1);
    expect(creatures.body.importedSources).not.toContain(SECRET);
    const byType = await agents.practiceDm.get(`/api/campaigns/${practice}/creatures`).query({ search: run, type: 'Beast', sort: 'cr' });
    expect(mine(byType.body.creatures)).toEqual([nameOf(OPEN, 'creature')]);
    for (const path of ['', '/duplicate', '/favorite']) {
      const url = `/api/campaigns/${practice}/creatures/${rows[SECRET].creature}${path}`;
      expect((await (path ? agents.practiceDm.post(url) : agents.practiceDm.get(url))).status).toBe(404);
    }
    expect((await agents.practiceDm.post(`/api/campaigns/${practice}/items/${rows[SECRET].item}/override`).send({ hidden: false })).status).toBe(404);
  });

  it('give the creatures to the campaign\'s DM, and to nobody who plays there', async () => {
    const res = await agents.dm.get(`/api/campaigns/${table}/creatures`).query({ search: run, limit: 100 });
    expect(mine(res.body.creatures)).toEqual(openOnly(ALL('creature')));
    expect(res.body.creatures.find((c: { id: string }) => c.id === rows[SECRET].creature)).toMatchObject({ dmOnly: true, shownToPlayers: false });
    for (const who of ['player', 'otherDm', 'spectator'] as const) expect((await agents[who].get(`/api/campaigns/${table}/creatures`)).status).toBe(403);
  });

  it('let no DM only version stand in for, or hide, another of its name', async () => {
    for (const all of ['', '?all=1']) {
      const res = await agents.player.get(`/api/campaigns/${table}/character-options${all}`);
      expect((res.body.feats as Array<{ name: string; source: string }>).filter((f) => f.name === SHARED).map((f) => f.source)).toEqual([OPEN]);
      // Nor does anything of it come with a row that several books are merged into: no subspecies, trait, text or source.
      const classes = await agents.player.get(`/api/campaigns/${table}/classes${all}`);
      const shared = JSON.stringify([res.body.species, classes.body.subclasses].map((list) => list.filter((r: { name: string }) => r.name === SHARED)));
      expect(shared).toContain(`Branch ${OPEN}`);
      expect(shared).toContain(`Path ${OPEN}`);
      for (const tag of [SECRET, SEALED]) expect(shared).not.toContain(tag);
    }
  });
});

describe('a name several books tell (one row per name)', () => {
  interface Row { id: string; name: string; source: string; dmOnly?: true; pinned?: true; versions?: Row[]; data?: { subspecies: Array<{ name: string; from?: { source: string; dmOnly?: true } }> } }
  const shared = (list: Row[]) => list.filter((r) => r.name === SHARED);
  const sources = (list: Row[]) => list.map((r) => r.source).sort();
  const PLAIN = ['player', 'spectator', 'otherDm'] as const;
  const key = { kind: 'species', name: SHARED, edition: '2014' } as const;
  const show = (source: string | null) => agents.admin.put('/api/admin/library/versions').send({ ...key, source });
  const listed = async (name = SHARED) => ((await agents.admin.get('/api/admin/library')).body.duplicates as Array<{ kind: string; name: string; sources: string[]; shown: string[]; dmOnly?: string[]; versions?: object[] }>).filter((d) => d.name === name);

  it('gives a sheet\'s defaults the numbers of no DM only row, but to the DM of the campaign and an administrator', async () => {
    const numbers = async (who: Who, base: string) => {
      const res = await agents[who].get(`${base}/character-options`).query({ numbers: '1' });
      expect(res.status).toBe(200);
      return { species: sources(shared(res.body.species)), background: mine(res.body.backgrounds), text: JSON.stringify(res.body) };
    };
    const inTable = `/api/campaigns/${table}`;
    for (const [who, base] of [...PLAIN.map((w) => [w, inTable] as const), ['practiceDm', `/api/campaigns/${practice}`], ...(['player', 'dm', 'otherDm', 'practiceDm', 'nobody'] as const).map((w) => [w, '/api'] as const)] as Array<[Who, string]>) {
      const got = await numbers(who, base);
      expect([who, base, got.species, got.background]).toEqual([who, base, [OPEN], [nameOf(OPEN, 'background')]]);
      for (const tag of [SECRET, SEALED]) expect(got.text).not.toContain(tag);
    }
    for (const [who, base] of [['dm', inTable], ['admin', '/api']] as const) expect((await numbers(who, base)).species).toEqual([...TAGS].sort());
  });

  it('gives a class no DM only version of its subclass, merged or beside it', async () => {
    const read = async (who: Who, base: string) => (await agents[who].get(`${base}/classes/${rows[OPEN].class}`).expect(200)).body as { subclasses: Row[]; sameNamed: Row[] };
    for (const [who, base] of [...PLAIN.map((w) => [w, `/api/campaigns/${table}`] as const), ['nobody', '/api'], ['dm', '/api'], ['practiceDm', `/api/campaigns/${practice}`]] as Array<[Who, string]>) {
      const body = await read(who, base);
      expect([who, sources(shared(body.subclasses)), body.sameNamed]).toEqual([who, [OPEN], []]);
      for (const tag of [SECRET, SEALED]) expect(JSON.stringify(body)).not.toContain(tag);
    }
    const [row, ...more] = shared((await read('dm', `/api/campaigns/${table}`)).subclasses);
    expect([more, row.source, sources(row.versions ?? [])]).toEqual([[], OPEN, [SECRET, SEALED].sort()]);
  });

  it('gives a character that has the DM only version its row beside the merged ones, and only its readers', async () => {
    const data = { ...wholeSheet, classes: [{ name: nameOf(OPEN, 'class'), level: 3, subclass: SHARED }], featuresAndTraits: [{ name: 'Path', description: '', origin: { kind: 'subclass', owner: SHARED, source: SECRET } }] };
    const { id } = await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: data as never } });
    try {
      // The source stays on the sheet as it is saved.
      expect((await agents.player.put(`/api/characters/${id}`).send({ data })).status).toBe(200);
      const body = (await agents.player.get(`/api/campaigns/${table}/classes/${rows[OPEN].class}`)).body as { subclasses: Row[]; sameNamed: Row[] };
      const [row, ...more] = shared(body.subclasses);
      expect([more, row.source, row.versions]).toEqual([[], OPEN, undefined]);
      expect(sources(body.sameNamed)).toContain(SECRET);
      expect(JSON.stringify(body)).not.toContain(SEALED);
      expect(JSON.stringify((await agents.player.get(`/api/classes/${rows[OPEN].class}`)).body)).not.toContain(SECRET);
    } finally {
      await prisma.character.delete({ where: { id } });
    }
  });

  it('shows the DM what players get, with the DM only ones as its versions', async () => {
    const [row, ...more] = shared((await agents.dm.get(`/api/campaigns/${table}/character-options`)).body.species);
    expect([more, row.source, row.dmOnly, sources(row.versions ?? [])]).toEqual([[], OPEN, undefined, [SECRET, SEALED].sort()]);
    expect(row.versions!.every((v) => v.dmOnly)).toBe(true);
    // A subspecies that came from one of them says so.
    expect(row.data!.subspecies.flatMap((s) => (s.from ? [[s.from.source, s.from.dmOnly]] : [])).sort()).toEqual([[SECRET, true], [SEALED, true]].sort());
  });

  it('names a DM only book in the administrator\'s list as such, never as the one shown or one to choose', async () => {
    const found = await listed();
    expect(found.map((d) => d.kind).sort()).toEqual(['feats', 'species', 'subclasses']);
    for (const d of found) expect(d).toEqual(expect.objectContaining({ sources: [...TAGS].sort(), shown: [OPEN], dmOnly: [SECRET, SEALED].sort() }));
    expect(found.every((d) => !d.versions)).toBe(true);
    for (const source of [SECRET, SEALED, 'players']) expect([source, (await show(source)).status]).toEqual([source, 400]);
    for (const who of ['dm', 'player'] as const) expect((await agents[who].put('/api/admin/library/versions').send({ ...key, source: OPEN })).status).toBe(403);
  });

  it('a book chosen before it was marked, or left to the players, does not come through', async () => {
    const extra = `custom:e${run}`;
    await prisma.librarySource.create({ data: { tag: extra, edition: '2014' } });
    const { id } = await prisma.speciesTemplate.create({ data: { name: SHARED, source: extra, gameSystem: 'FIFTH_EDITION', data: { size: 'Small', speed: 25, traits: ['Another'], subspecies: [] } } });
    const read = async (who: Who) => shared((await agents[who].get(`/api/campaigns/${table}/character-options`)).body.species)[0];
    const mark = (dmOnly: boolean) => agents.admin.patch(`/api/admin/library/${encodeURIComponent(extra)}`).send({ dmOnly });
    try {
      expect((await show(extra)).status).toBe(200);
      expect(await read('player')).toMatchObject({ source: extra, pinned: true });
      await mark(true);
      for (const who of ['player', 'dm'] as const) expect([who, (await read(who)).source]).toEqual([who, OPEN]);
      expect(JSON.stringify(await read('player'))).not.toContain(extra);
      expect((await listed()).find((d) => d.kind === 'species')).toMatchObject({ shown: [OPEN], dmOnly: [SECRET, SEALED, extra].sort() });
      await mark(false);
      expect((await show('players')).status).toBe(200);
      const open = await read('player');
      expect([open.source, ...sources(open.versions ?? [])].sort()).toEqual([OPEN, extra].sort());
      expect((await listed()).find((d) => d.kind === 'species')!.versions).toEqual([expect.objectContaining({ sources: [OPEN, extra].sort(), shown: 'players' })]);
      await mark(true);
      expect((await read('player')).versions).toBeUndefined();
    } finally {
      await prisma.shownVersion.deleteMany({ where: { key: { contains: run } } });
      await prisma.speciesTemplate.delete({ where: { id } });
      await prisma.librarySource.delete({ where: { tag: extra } });
    }
  });

  it('counts a source for a player by the rows they may see, though a name of it is merged', async () => {
    const counts = async (who: Who) => Object.fromEntries(((await agents[who].get(`/api/campaigns/${table}/sources`)).body.sources as Array<{ tag: string; counts: { species: number } }>).filter((s) => TAGS.includes(s.tag)).map((s) => [s.tag, s.counts.species]));
    // Of SECRET one spell is left to them, of SEALED nothing.
    expect(await counts('player')).toEqual({ [SECRET]: 0, [OPEN]: 2 });
    expect(await counts('dm')).toEqual({ [SECRET]: 2, [OPEN]: 2, [SEALED]: 2 });
  });
});

describe('one entry by its id', () => {
  const byId = (base: string, tag: string): Array<[Kind, string]> => [
    ['spell', `${base}/spells/${rows[tag].spell}`], ['item', `${base}/items/${rows[tag].item}`], ['class', `${base}/classes/${rows[tag].class}`],
  ];

  it.each(['player', 'spectator', 'dm', 'otherDm', 'practiceDm', 'nobody', 'admin'] as const)('outside a campaign, asked by the %s', async (who) => {
    for (const [, url] of byId('/api', SECRET)) expect([url, (await agents[who].get(url)).status]).toEqual([url, who === 'admin' ? 200 : 404]);
    for (const [, url] of byId('/api', OPEN)) expect([url, (await agents[who].get(url)).status]).toEqual([url, 200]);
  });

  it.each(['player', 'spectator', 'otherDm', 'dm'] as const)('in the campaign, asked by the %s', async (who) => {
    const base = `/api/campaigns/${table}`;
    for (const [, url] of byId(base, SECRET)) expect([url, (await agents[who].get(url)).status]).toEqual([url, who === 'dm' ? 200 : 404]);
    for (const [, url] of byId(base, OPEN)) expect([url, (await agents[who].get(url)).status]).toEqual([url, 200]);
    // An open class is read without a DM only subclass of it.
    const cls = await agents[who].get(`${base}/classes/${rows[OPEN].class}`);
    expect(mine(cls.body.subclasses).filter((n) => n !== SHARED)).toEqual(who === 'dm' ? openOnly(ALL('subclass')) : [nameOf(OPEN, 'subclass')]);
  });
});

describe('the spells open to a class (rules/classSpells.ts)', () => {
  const cleric = { ...wholeSheet, class: 'Cleric', level: 1, classes: [{ name: 'Cleric', level: 1 }] };
  beforeAll(() => prisma.spellTemplate.updateMany({ where: { id: { in: [takenOut, singled, rows[SECRET].spell] } }, data: { classes: ['Cleric'] } }));
  const offered = async (who: Who) => {
    const { spells } = (await agents[who].get(`/api/campaigns/${table}/spells`)).body as { spells: LibrarySpell[] };
    return openSpells(cleric, spells).classes[0].levels.flatMap((l) => l.spells);
  };

  it('are for a player those the library shows them, and for the DM the others too', async () => {
    const ids = async (who: Who) => (await offered(who)).flatMap((s) => (s.spell && [takenOut, singled, rows[SECRET].spell].includes(s.spell.id) ? [s.spell.id] : [])).sort();
    expect(await ids('player')).toEqual([takenOut]);
    expect(await ids('dm')).toEqual([takenOut, singled, rows[SECRET].spell].sort());
  });

  it('are prepared by a player with a row the server stores, but for one they may not see', async () => {
    const made = await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: cleric as never } });
    const way = { name: 'Cleric', way: 'list' as const };
    const save = (data: unknown) => agents.player.put(`/api/characters/${made.id}`).send({ data });
    const shown = (await offered('player')).find((s) => s.spell?.id === takenOut)!;
    expect((await save(prepareSpell(cleric, way, shown, true))).status).toBe(200);
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: made.id } })).data as unknown as typeof cleric;
    expect(openSpells(stored, [shown.spell!]).classes[0].levels[0].spells).toMatchObject([{ state: 'prepared', spell: { id: takenOut } }]);
    expect(prepareSpell(stored, way, shown, false)).toMatchObject({ spellcasting: { spells: [] } });
    const hidden = (await offered('dm')).find((s) => s.spell?.id === singled)!;
    const answer = await save(prepareSpell(cleric, way, hidden, true));
    const after = JSON.stringify((await prisma.character.findUniqueOrThrow({ where: { id: made.id } })).data);
    expect([answer.status === 200, after.includes(singled)]).not.toEqual([true, true]);
    await prisma.character.delete({ where: { id: made.id } });
  });
});

describe('the names of sources, and what they count', () => {
  const sources = async (who: Who) => {
    const res = await agents[who].get(`/api/campaigns/${table}/sources`);
    expect(res.status).toBe(200);
    return new Map((res.body.sources as Array<{ tag: string; counts: Record<string, number>; dmOnly?: true }>).filter((s) => TAGS.includes(s.tag)).map((s) => [s.tag, s]));
  };

  it('tell a player of a DM only source only while something of it is left, and count that alone', async () => {
    for (const who of ['player', 'spectator', 'otherDm'] as const) {
      const seen = await sources(who);
      expect([...seen.keys()].sort()).toEqual([OPEN, SECRET].sort());
      expect(seen.get(SECRET)).toMatchObject({ counts: { spells: 1, creatures: 0, items: 0, classes: 0, feats: 0, tables: 0 } });
      expect(seen.get(SECRET)).not.toHaveProperty('dmOnly');
      expect(seen.get(OPEN)!.counts.spells).toBe(1);
    }
  });

  it('tell the DM of every source', async () => {
    const seen = await sources('dm');
    expect([...seen.keys()].sort()).toEqual([...TAGS].sort());
    expect(seen.get(SEALED)).toMatchObject({ dmOnly: true, counts: { spells: 1, items: 1 } });
    expect(seen.get(OPEN)!.counts.spells).toBe(2);
  });
});

describe('the feature rules', () => {
  const ruled = async (who: Who, campaignId?: string) => {
    const res = await agents[who].get('/api/feature-mappings').query(campaignId ? { campaignId } : {});
    return res.status === 200 ? (res.body.mappings as Array<{ name: string }>).map((m) => m.name).filter((n) => n.includes(run)).sort() : res.status;
  };
  const openRule = [nameOf(OPEN, 'item').toLowerCase()];
  const allRules = TAGS.map((tag) => nameOf(tag, 'item')).map((n) => n.toLowerCase()).sort();

  it('name a DM only entry to its DM and an administrator alone', async () => {
    for (const who of ['player', 'dm', 'otherDm', 'nobody'] as const) expect([who, await ruled(who)]).toEqual([who, openRule]);
    expect(await ruled('player', table)).toEqual(openRule);
    expect(await ruled('otherDm', table)).toEqual(openRule);
    expect(await ruled('practiceDm', practice)).toEqual(openRule);
    expect(await ruled('dm', table)).toEqual(allRules);
    expect(await ruled('admin')).toEqual(allRules);
    expect(await ruled('nobody', table)).toBe(403);
  });

  it('and the origins of a sheet\'s names hold none for a player', async () => {
    const origins = async (who: Who) => {
      const query = { class: nameOf(SECRET, 'class'), subclass: nameOf(SECRET, 'subclass'), race: nameOf(SECRET, 'species'), background: nameOf(SECRET, 'background'), campaignId: table };
      return JSON.stringify((await agents[who].get('/api/feature-mappings/origins').query(query).expect(200)).body);
    };
    for (const kind of ['class', 'subclass', 'species', 'background', 'feat'] as const) {
      expect(await origins('player')).not.toContain(nameOf(SECRET, kind));
      expect(await origins('dm')).toContain(nameOf(SECRET, kind));
    }
  });
});

describe('what a sheet has', () => {
  const sheet = (more: object = {}) => ({ ...wholeSheet, ...more });
  let holder: string;
  let free: string;

  beforeAll(async () => {
    const inventory = [{ id: 'i1', name: nameOf(SECRET, 'item'), quantity: 1, libraryItemId: rows[SECRET].item, libraryAppliedId: rows[SECRET].item }];
    const spells = [{ name: nameOf(SECRET, 'spell'), level: 1, prepared: true, ritual: false, concentration: false, librarySpellId: rows[SECRET].spell }];
    const data = sheet({
      race: `Sub ${nameOf(SECRET, 'species')}`, background: nameOf(SECRET, 'background'), classes: [{ name: nameOf(SECRET, 'class'), level: 3, subclass: nameOf(SECRET, 'subclass') }],
      featuresAndTraits: [{ name: 'Veiled Gift', description: '', origin: { kind: 'feat', owner: nameOf(SECRET, 'feat') } }], inventory, spellcasting: { spells },
    });
    const make = async (who: Who, campaignId: string | null) => (await prisma.character.create({ data: { userId: ids[who], campaignId, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: data as never } })).id;
    holder = await make('player', table);
    free = await make('nobody', null);
  });
  afterAll(async () => { await prisma.character.deleteMany({ where: { id: { in: [holder, free] } } }); });

  it('stays readable by its id to everybody who may read the sheet, and is in no list', async () => {
    for (const who of ['player', 'otherDm', 'spectator', 'dm'] as const) {
      const base = `/api/campaigns/${table}`;
      for (const url of [`${base}/items/${rows[SECRET].item}`, `${base}/spells/${rows[SECRET].spell}`, `${base}/classes/${rows[SECRET].class}`]) {
        expect([who, url, (await agents[who].get(url)).status]).toEqual([who, url, 200]);
      }
      // Of what no sheet has, nothing.
      expect((await agents[who].get(`${base}/items/${rows[SEALED].item}`)).status).toBe(who === 'dm' ? 200 : 404);
    }
    const { text: _text, ...found } = await lists('player', `/api/campaigns/${table}`);
    expect(found).toEqual(open);
    expect((await agents.nobody.get(`/api/items/${rows[SECRET].item}`)).status).toBe(200);
    expect((await agents.nobody.get(`/api/spells/${rows[SECRET].spell}`)).status).toBe(200);
    // Nobody reads it by a sheet they may not read.
    expect((await agents.otherDm.get(`/api/items/${rows[SECRET].item}`)).status).toBe(404);
    expect((await agents.player.get(`/api/items/${rows[SECRET].item}`)).status).toBe(404);
  });

  it('comes with the sheet: its class, subclass, species, background and feat, and their rules', async () => {
    for (const [who, id] of [['player', holder], ['otherDm', holder], ['dm', holder], ['nobody', free]] as const) {
      const res = await agents[who].get(`/api/characters/${id}/library`);
      expect([who, res.status]).toEqual([who, 200]);
      for (const [list, kind] of [['classes', 'class'], ['subclasses', 'subclass'], ['species', 'species'], ['backgrounds', 'background'], ['feats', 'feat']] as const) {
        expect(mine(res.body[list])).toEqual([nameOf(SECRET, kind)]);
      }
      expect(res.body.mappings.map((m: { name: string }) => m.name)).toEqual([nameOf(SECRET, 'item').toLowerCase()]);
      expect(JSON.stringify(res.body)).not.toContain('Shared');
      if (who !== 'dm') expect(JSON.stringify(res.body)).not.toContain('"dmOnly"');
    }
    const query = { class: nameOf(SECRET, 'class'), campaignId: table };
    const features = async (who: Who, more: object) => JSON.stringify((await agents[who].get('/api/feature-mappings/origins').query({ ...query, ...more }).expect(200)).body);
    expect(await features('player', { characterId: holder })).toContain('Veiled Start');
    expect(await features('player', {})).not.toContain('Veiled Start');
    expect(await features('player', { characterId: free })).not.toContain('Veiled Start');
    for (const [who, id] of [['practiceDm', holder], ['nobody', holder], ['player', free]] as const) expect((await agents[who].get(`/api/characters/${id}/library`)).status).toBe(404);
  });

  it('is saved again with the sheet, but no link to another is taken from a player', async () => {
    const stored = (await agents.player.get(`/api/characters/${holder}`)).body.character.data;
    expect((await agents.player.put(`/api/characters/${holder}`).send({ data: stored })).body).not.toHaveProperty('error');
    const withItem = { ...stored, inventory: [...stored.inventory, { name: 'Relic', quantity: 1, libraryItemId: rows[SEALED].item }] };
    expect((await agents.player.put(`/api/characters/${holder}`).send({ data: withItem })).body.message).toMatch(/^The sheet links to a library item or spell/);
    const withSpell = { ...stored, spellcasting: { ...stored.spellcasting, spells: [...stored.spellcasting.spells, { name: 'Word', level: 1, prepared: true, ritual: false, concentration: false, librarySpellId: rows[SEALED].spell }] } };
    expect((await agents.player.put(`/api/characters/${holder}`).send({ data: withSpell })).body.message).toMatch(/^The sheet links to a library item or spell/);
    expect((await agents.dm.put(`/api/characters/${holder}`).send({ data: withSpell })).status).toBe(200);
    await prisma.character.update({ where: { id: holder }, data: { data: stored } });
  });

  it('a new character keeps no link its maker may not see', async () => {
    const data = sheet({ inventory: [{ name: 'Relic', quantity: 1, libraryItemId: rows[SEALED].item }] });
    for (const [who, kept] of [['nobody', false], ['otherDm', false], ['admin', true]] as const) {
      const res = await agents[who].post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data });
      expect(res.status).toBe(201);
      expect([who, 'libraryItemId' in res.body.character.data.inventory[0]]).toEqual([who, kept]);
    }
  });

  it('is had by no sheet of no or another game system, whose links and names nobody checks', async () => {
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: holder } })).data as { featuresAndTraits: object[] };
    const hidden = (await prisma.itemTemplate.create({ data: { name: `Kept back ${run}`, source: 'custom', gameSystem: 'FIFTH_EDITION', kind: 'wondrous', campaignId: table, hidden: true } })).id;
    const named = { ...stored, race: nameOf(SEALED, 'species'), background: nameOf(SEALED, 'background'), class: nameOf(SEALED, 'class'), classes: [{ name: nameOf(SEALED, 'class'), level: 3, subclass: nameOf(SEALED, 'subclass') }],
      featuresAndTraits: (['class', 'subclass', 'species', 'background', 'feat'] as const).map((kind) => ({ name: `Of the ${kind}`, description: '', origin: { kind, owner: nameOf(SEALED, kind), source: SEALED } })),
      inventory: [rows[SEALED].item, hidden].map((libraryItemId) => ({ name: 'Relic', quantity: 1, libraryItemId, libraryAppliedId: libraryItemId })),
      spellcasting: { spells: [{ name: 'Word', level: 1, librarySpellId: rows[SEALED].spell }] } };
    const made: string[] = [];
    try {
      // One through the app, and as a script or another way in might leave one in the campaign.
      const posted = await agents.player.post('/api/characters').send({ name: 'Edda', data: named });
      expect([posted.status, posted.body.character?.data.inventory?.[0].libraryItemId]).toEqual([201, rows[SEALED].item]);
      made.push(posted.body.character.id);
      for (const campaignId of [table, null]) {
        for (const gameSystem of ['FANTASY_D20', 'HORROR_D100', null] as const) made.push((await prisma.character.create({ data: { userId: ids.player, campaignId, name: 'Edda', gameSystem, data: named } })).id);
      }
      for (const who of ['player', 'otherDm'] as const) {
        for (const base of ['/api', `/api/campaigns/${table}`]) {
          for (const path of [`items/${rows[SEALED].item}`, `spells/${rows[SEALED].spell}`, `classes/${rows[SEALED].class}`, ...(base === '/api' ? [] : [`items/${hidden}`])]) {
            expect([who, base, path, (await agents[who].get(`${base}/${path}`)).status]).toEqual([who, base, path, 404]);
          }
        }
        for (const query of [{}, { campaignId: table }]) expect(JSON.stringify((await agents[who].get('/api/feature-mappings').query(query).expect(200)).body)).not.toContain(nameOf(SEALED, 'item').toLowerCase());
      }
      const query = { class: named.class, subclass: nameOf(SEALED, 'subclass'), race: named.race, background: named.background };
      for (const id of made) {
        const { body } = await agents.player.get(`/api/characters/${id}/library`).expect(200);
        expect([body.classes, body.subclasses, body.species, body.backgrounds, body.feats, body.mappings]).toEqual([[], [], [], [], [], []]);
        const origins = JSON.stringify((await agents.player.get('/api/feature-mappings/origins').query({ ...query, campaignId: table, characterId: id }).expect(200)).body);
        for (const kind of ['class', 'subclass', 'species', 'background', 'feat'] as const) expect(origins).not.toContain(nameOf(SEALED, kind));
      }
      // Nor does one vouch for what its player puts on a 5E sheet, or casts.
      const spell = { id: rows[SEALED].spell, name: nameOf(SEALED, 'spell') };
      expect((await askedByMember(table, spell, false, ids.player)).id).toBeUndefined();
      for (const characterId of made) expect((await askedByToken(table, spell, false, characterId)).id).toBeUndefined();
      const fifth = await agents.player.post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data: sheet({ race: named.race, background: named.background, classes: named.classes, inventory: named.inventory }) });
      expect(fifth.status).toBe(201);
      made.push(fifth.body.character.id);
      expect(JSON.stringify(fifth.body.character.data)).not.toContain(rows[SEALED].item);
      const { body } = await agents.player.get(`/api/characters/${fifth.body.character.id}/library`).expect(200);
      expect([body.classes, body.subclasses, body.species, body.backgrounds]).toEqual([[], [], [], []]);
    } finally {
      await prisma.character.deleteMany({ where: { id: { in: made } } });
      await prisma.itemTemplate.delete({ where: { id: hidden } });
    }
  });

  it('goes with the character into a campaign', async () => {
    await prisma.campaignMembership.create({ data: { userId: ids.nobody, campaignId: other, role: 'PLAYER', characterIds: [] } });
    expect((await agents.nobody.post(`/api/characters/${free}/assign`).send({ campaignId: other })).status).toBe(200);
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: free } });
    expect(JSON.stringify(data)).toContain(rows[SECRET].item);
    expect((await agents.nobody.get(`/api/campaigns/${other}/items/${rows[SECRET].item}`)).status).toBe(200);
    await prisma.character.update({ where: { id: free }, data: { campaignId: null } });
    await prisma.campaignMembership.deleteMany({ where: { userId: ids.nobody, campaignId: other } });
  });
});

describe('a name a player types', () => {
  const made: string[] = [];
  const LIST = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats' } as const;
  const KINDS = Object.keys(LIST) as Array<keyof typeof LIST>;
  /** A sheet with the names of a book's five entries. */
  const named = (tag: string) => ({
    ...wholeSheet, race: nameOf(tag, 'species'), background: nameOf(tag, 'background'), class: nameOf(tag, 'class'), level: 3, classes: [{ name: nameOf(tag, 'class'), level: 3, subclass: nameOf(tag, 'subclass') }],
    featuresAndTraits: [{ name: nameOf(tag, 'feat'), description: '' }],
  });
  const character = async (who: Who, data: object, campaignId: string | null = table) => {
    const { id } = await prisma.character.create({ data: { userId: ids[who], campaignId, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: data as never } });
    made.push(id);
    return id;
  };
  const save = async (who: Who, id: string, data: object) => expect([who, (await agents[who].put(`/api/characters/${id}`).send({ data })).status]).toEqual([who, 200]);
  const data = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
  /** The kinds of SECRET's entries the sheet opens to who reads it, and whether its class answers by its id. */
  const opened = async (who: Who, id: string) => {
    const { body } = await agents[who].get(`/api/characters/${id}/library`).expect(200);
    return KINDS.filter((kind) => mine(body[LIST[kind]]).includes(nameOf(SECRET, kind)));
  };
  const byId = async (who: Who) => (await agents[who].get(`/api/campaigns/${table}/classes/${rows[SECRET].class}`)).status;

  afterEach(async () => { await prisma.character.deleteMany({ where: { id: { in: made.splice(0) } } }); });

  it('opens no DM only entry to them, nor to another player who reads the sheet', async () => {
    const id = await character('player', wholeSheet);
    await save('player', id, named(SECRET));
    for (const who of ['player', 'otherDm', 'spectator'] as const) expect([who, await opened(who, id), await byId(who)]).toEqual([who, [], 404]);
    // Nor once it is saved again, by them or by the DM, whose page sends the whole sheet.
    await save('player', id, await data(id));
    await save('dm', id, { ...(await data(id)), notes: 'seen' });
    for (const who of ['player', 'otherDm'] as const) expect([who, await opened(who, id), await byId(who)]).toEqual([who, [], 404]);
    const origins = await agents.player.get('/api/feature-mappings/origins').query({ class: nameOf(SECRET, 'class'), campaignId: table, characterId: id }).expect(200);
    expect(JSON.stringify(origins.body)).not.toContain('Veiled Start');
  });

  it('opens none on a new character, a copy of it, or one in a campaign of no such entry', async () => {
    for (const campaignId of [table, undefined]) {
      const res = await agents.player.post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data: { ...named(SECRET), typedNames: [] }, campaignId });
      expect(res.status).toBe(201);
      const copy = await agents.player.post(`/api/characters/${res.body.character.id}/copy`).send({});
      made.push(res.body.character.id, copy.body.character.id);
      for (const id of [res.body.character.id, copy.body.character.id]) expect(await opened('player', id)).toEqual([]);
    }
  });

  it('opens none on a sheet of no or another game system, saved twice as its page does', async () => {
    for (const gameSystem of ['FANTASY_D20', null] as const) {
      const first = { race: nameOf(SECRET, 'species'), background: nameOf(SECRET, 'background'), classes: [{ name: nameOf(SECRET, 'class'), level: 1 }] };
      const id = (await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem, data: (gameSystem ? getBlankCharacterTemplate(gameSystem) : {}) as never } })).id;
      made.push(id);
      const whole = { ...(await data(id)), ...first };
      const saved = await agents.player.put(`/api/characters/${id}`).send({ data: whole });
      expect([gameSystem, saved.status, (await data(id)).background]).toEqual([gameSystem, 200, first.background]);
      await save('player', id, await data(id));
      expect([gameSystem, await opened('player', id)]).toEqual([gameSystem, []]);
    }
  });

  it('opens none that is added to the library after it was typed', async () => {
    const LATER = `Later ${run}`;
    const id = await character('player', wholeSheet);
    await save('player', id, { ...wholeSheet, background: LATER });
    const row = await prisma.backgroundTemplate.create({ data: { name: LATER, source: SECRET, gameSystem: 'FIFTH_EDITION', data: {} } });
    try {
      expect((await agents.player.get(`/api/characters/${id}/library`)).body.backgrounds).toEqual([]);
    } finally {
      await prisma.backgroundTemplate.delete({ where: { id: row.id } });
    }
  });

  it('tells nothing of whether there is such an entry', async () => {
    const note = async (name: string) => {
      const id = await character('player', wholeSheet);
      await save('player', id, { ...wholeSheet, background: name });
      return JSON.stringify((await data(id)).typedNames).replace(name.toLowerCase(), 'NAME');
    };
    expect(await note(nameOf(SECRET, 'background'))).toBe(await note(`Nobody knows ${run}`));
  });

  it('still counts where the sheet had it before, whoever saves the sheet and with no note on it', async () => {
    const id = await character('player', named(SECRET));
    expect(await opened('player', id)).toEqual(KINDS);
    await save('player', id, { ...named(SECRET), notes: 'mine' });
    await save('dm', id, { ...named(SECRET), notes: 'ours' });
    for (const who of ['player', 'otherDm'] as const) expect([who, await opened(who, id), await byId(who)]).toEqual([who, KINDS, 200]);
    // Its copy, and its own file brought in again.
    const copy = await agents.player.post(`/api/characters/${id}/copy`).send({});
    const again = await agents.player.post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data: named(SECRET), campaignId: table });
    made.push(copy.body.character.id, again.body.character.id);
    for (const one of [copy, again]) expect(await opened('player', one.body.character.id)).toEqual(KINDS);
  });

  it('counts where the DM wrote it', async () => {
    const id = await character('player', wholeSheet);
    await save('dm', id, named(SECRET));
    await save('player', id, { ...named(SECRET), notes: 'mine' });
    expect(await opened('player', id)).toEqual(KINDS);
  });

  it('is not opened by the DM saving the sheet, but by the DM writing it anew', async () => {
    const id = await character('player', wholeSheet);
    await save('player', id, named(SECRET));
    await save('dm', id, { ...(await data(id)), notes: 'seen' });
    expect(await opened('player', id)).toEqual([]);
    await save('dm', id, wholeSheet);
    await save('dm', id, named(SECRET));
    expect(await opened('player', id)).toEqual(KINDS);
  });

  it('counts where the entry was open as they took it, and was hidden after', async () => {
    const id = await character('player', wholeSheet);
    await save('player', id, { ...wholeSheet, background: nameOf(OPEN, 'background') });
    await prisma.librarySource.update({ where: { tag: OPEN }, data: { dmOnly: true } });
    try {
      expect(mine((await agents.player.get(`/api/characters/${id}/library`)).body.backgrounds)).toEqual([nameOf(OPEN, 'background')]);
    } finally {
      await prisma.librarySource.update({ where: { tag: OPEN }, data: { dmOnly: false } });
    }
  });
});

describe('a name that a DM only entry shares', () => {
  const NAME = `Twin ${run}`;
  const KINDS = ['class', 'subclass', 'species', 'background', 'feat'] as const;
  const LIST = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats' } as const;
  const made: Record<string, Record<(typeof KINDS)[number], string>> = {};
  /** A sheet that has all five of the name; `source`: the book its features say they are from. */
  const named = (source?: string) => ({
    ...wholeSheet, race: NAME, background: NAME, class: NAME, level: 3, classes: [{ name: NAME, level: 3, subclass: NAME }],
    featuresAndTraits: KINDS.map((kind) => ({ name: `Mark of ${kind}`, description: '', origin: { kind, owner: NAME, ...(source && { source }) } })),
  });
  const sheets: string[] = [];
  const character = async (who: Who, data: object, campaignId: string | null = table) => {
    const { id } = await prisma.character.create({ data: { userId: ids[who], campaignId, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: data as never } });
    sheets.push(id);
    return id;
  };

  beforeAll(async () => {
    for (const tag of [SECRET, OPEN]) {
      const row = { name: NAME, source: tag, gameSystem: 'FIFTH_EDITION' as const };
      const levels = { ...progression, minimums: {}, levels: [{ features: [`Start ${tag}`] }] };
      made[tag] = {
        class: (await prisma.classTemplate.create({ data: { ...row, progression: levels } })).id,
        subclass: (await prisma.subclassTemplate.create({ data: { ...row, className: NAME, progression: { features: [{ name: `Gift of ${tag}`, level: 3 }] } } })).id,
        species: (await prisma.speciesTemplate.create({ data: { ...row, data: { traits: [`Trait ${tag}`], subspecies: [] } } })).id,
        background: (await prisma.backgroundTemplate.create({ data: { ...row, data: {} } })).id,
        feat: (await prisma.featTemplate.create({ data: { ...row, data: {} } })).id,
      };
    }
  });
  afterEach(async () => { await prisma.character.deleteMany({ where: { id: { in: sheets.splice(0) } } }); });
  afterAll(async () => {
    const where = { where: { name: NAME, source: { in: TAGS } } };
    await Promise.all([prisma.classTemplate.deleteMany(where), prisma.subclassTemplate.deleteMany(where), prisma.speciesTemplate.deleteMany(where), prisma.backgroundTemplate.deleteMany(where), prisma.featTemplate.deleteMany(where)]);
  });

  it.each(KINDS)('is the open %s where the sheet has the name alone', async (kind) => {
    const inTable = await character('player', named());
    const alone = await character('nobody', named(), null);
    for (const [who, id] of [['player', inTable], ['otherDm', inTable], ['spectator', inTable], ['nobody', alone]] as const) {
      const res = await agents[who].get(`/api/characters/${id}/library`);
      expect([who, res.status, res.body[LIST[kind]]]).toEqual([who, 200, []]);
      if (kind !== 'class') continue;
      const base = who === 'nobody' ? '/api' : `/api/campaigns/${table}`;
      expect([who, (await agents[who].get(`${base}/classes/${made[SECRET].class}`)).status]).toEqual([who, 404]);
      expect([who, (await agents[who].get(`${base}/classes/${made[OPEN].class}`)).status]).toEqual([who, 200]);
    }
  });

  it('is no feat for a feature of the name that came from elsewhere', async () => {
    const alone = `Lone Gift ${run}`;
    const { id: feat } = await prisma.featTemplate.create({ data: { name: alone, source: SECRET, gameSystem: 'FIFTH_EDITION', data: {} } });
    try {
      const has = async (origin?: object) => {
        const id = await character('player', { ...wholeSheet, featuresAndTraits: [{ name: alone, description: '', ...(origin && { origin }) }] });
        return ((await agents.player.get(`/api/characters/${id}/library`)).body.feats as unknown[]).length;
      };
      for (const kind of ['class', 'subclass', 'species', 'background']) expect([kind, await has({ kind, owner: 'Fighter' })]).toEqual([kind, 0]);
      expect([await has(), await has({ kind: 'feat', owner: alone })]).toEqual([1, 1]);
    } finally {
      await prisma.featTemplate.delete({ where: { id: feat } });
    }
  });

  it.each(KINDS)('is the DM only %s where the sheet names its source, for who may read the sheet', async (kind) => {
    const inTable = await character('player', named(SECRET));
    for (const who of ['player', 'otherDm', 'spectator', 'dm'] as const) {
      const res = await agents[who].get(`/api/characters/${inTable}/library`);
      expect([who, res.body[LIST[kind]].map((r: { id: string }) => r.id)]).toEqual([who, [made[SECRET][kind]]]);
    }
    for (const who of ['nobody', 'practiceDm'] as const) expect((await agents[who].get(`/api/characters/${inTable}/library`)).status).toBe(404);
    if (kind === 'class') expect((await agents.player.get(`/api/campaigns/${table}/classes/${made[SECRET].class}`)).status).toBe(200);
  });

  it('takes the source of a DM only entry from a save of who may not see it, unless the sheet has it', async () => {
    type Saved = { featuresAndTraits: Array<{ origin: { source?: string } }> };
    const sourcesOf = async (id: string) => [...new Set(((await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Saved).featuresAndTraits.map((f) => f.origin.source ?? null))];
    const saved = async (who: Who, before: object, after: object) => {
      const id = await character('player', before);
      expect([who, (await agents[who].put(`/api/characters/${id}`).send({ data: after })).status]).toEqual([who, 200]);
      const held = (await agents.player.get(`/api/characters/${id}/library`)).body.species as unknown[];
      return [await sourcesOf(id), held.length];
    };
    expect(await saved('player', named(), named(SECRET))).toEqual([[null], 0]);
    expect(await saved('player', named(), named(OPEN))).toEqual([[OPEN], 0]);
    expect(await saved('player', named(SECRET), named(SECRET))).toEqual([[SECRET], 1]);
    expect(await saved('dm', named(), named(SECRET))).toEqual([[SECRET], 1]);
    for (const [who, kept] of [['nobody', null], ['otherDm', null], ['admin', SECRET]] as const) {
      const res = await agents[who].post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data: named(SECRET) });
      expect(res.status).toBe(201);
      sheets.push(res.body.character.id);
      expect([who, await sourcesOf(res.body.character.id)]).toEqual([who, [kept]]);
    }
  });

  it('gives a level-up the class players may see, and the DM only one where the sheet names its source', async () => {
    const levels = async (sheet: unknown) => {
      const { classes, subclasses } = await listClasses(table, { userId: '', isGm: false }, false, sheet);
      return JSON.stringify([classes, subclasses].map((list) => list.filter((r) => r.name === NAME)));
    };
    const byName = await levels(named());
    expect(byName).toContain(made[OPEN].class);
    expect(byName).toContain(made[OPEN].subclass);
    expect(byName).not.toContain(made[SECRET].class);
    expect(byName).not.toContain(made[SECRET].subclass);
    const bySource = await levels(named(SECRET));
    expect(bySource).toContain(made[SECRET].class);
    expect(bySource).toContain(made[SECRET].subclass);
    expect(bySource).not.toContain(made[OPEN].class);
  });

  it('gives a re-sync the features of the entry players may see, and the DM the names of both', async () => {
    const plain = { ...wholeSheet, class: NAME, level: 3, classes: [{ name: NAME, level: 3, subclass: NAME }], featuresAndTraits: [{ name: `Gift of ${SECRET}`, description: '' }] };
    const origin = async (who: Who) => {
      const id = await character('player', plain);
      const res = await agents[who].post(`/api/characters/${id}/feature-sync`).send({});
      expect([who, res.status]).toEqual([who, 200]);
      const { data } = await prisma.character.findUniqueOrThrow({ where: { id } });
      return (data as { featuresAndTraits: Array<{ origin?: unknown }> }).featuresAndTraits[0].origin ?? null;
    };
    expect(await origin('player')).toBeNull();
    expect(await origin('dm')).toMatchObject({ kind: 'subclass', owner: NAME });
  });
});

describe('the options of a choice', () => {
  const STYLE = 'class:fighter:fighting style';
  const HIDDEN = `Veiled Guard ${run}`;
  const fighter = (more: object = {}) => ({ ...wholeSheet, class: 'Fighter', level: 1, classes: [{ name: 'Fighter', level: 1 }], featuresAndTraits: [{ name: 'Fighting Style', description: '', origin: { kind: 'class', owner: 'Fighter', level: 1 } }], ...more });
  let id: string;

  beforeAll(async () => {
    // A DM only book that adds an option to a feature everybody has.
    await prisma.featureMapping.create({ data: { kind: 'class', owner: 'fighter', name: 'fighting style', source: SECRET, mapping: { choice: { name: 'Fighting Style', count: 1, options: [{ name: HIDDEN }], extend: true } } } });
  });
  beforeEach(async () => { id = (await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: fighter() as never } })).id; });
  afterEach(async () => { await prisma.character.deleteMany({ where: { id } }); });
  afterAll(async () => { await prisma.featureMapping.deleteMany({ where: { kind: 'class', owner: 'fighter', name: 'fighting style', source: SECRET } }); });

  it('name none of a DM only source to a player, and to the DM all', async () => {
    const options = async (who: Who) => (await agents[who].get(`/api/characters/${id}/choices`).query({ class: 'Fighter', level: 2 }).expect(200)).body;
    const player = await options('player');
    expect(JSON.stringify(player)).toContain('Archery');
    expect(JSON.stringify(player)).not.toContain(HIDDEN);
    expect(JSON.stringify(await options('dm'))).toContain(HIDDEN);
    for (const who of ['otherDm', 'spectator', 'nobody', 'practiceDm'] as const) expect((await agents[who].get(`/api/characters/${id}/choices`)).status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify((await agents.player.get(`/api/characters/${id}/library`)).body)).not.toContain(HIDDEN);
  });

  it('cannot be picked in a save that names the book itself', async () => {
    const OWN = `Veiled Way ${run}`;
    await prisma.featureMapping.create({ data: { kind: 'class', owner: 'fighter', name: OWN.toLowerCase(), source: SECRET, mapping: { choice: { name: OWN, count: 1, options: [{ name: HIDDEN }] } } } });
    try {
      const forged = { ...fighter(), featuresAndTraits: [{ name: OWN, description: '', origin: { kind: 'class', owner: 'Fighter', level: 1, source: SECRET } }] };
      const choiceChanges = [{ action: 'pick', feature: `class:fighter:${OWN.toLowerCase()}`, option: HIDDEN }];
      const create = (who: Who, campaignId?: string) => agents[who].post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data: forged, choiceChanges, ...(campaignId && { campaignId }) });
      expect([(await create('player', table)).status, (await create('nobody')).status]).toEqual([400, 400]);
      expect((await create('dm', table)).status).toBe(201);
      const levelUps = [{ className: 'Fighter', classLevel: 2, level: 2, hpGained: 6, at: new Date().toISOString() }];
      const next = { ...forged, level: 2, classes: [{ name: 'Fighter', level: 2 }], levelUps };
      const saved = await agents.player.put(`/api/characters/${id}`).send({ data: next, choiceChanges });
      expect([saved.status, JSON.stringify(saved.body).includes(SECRET)]).toEqual([400, false]);
    } finally {
      await prisma.featureMapping.deleteMany({ where: { source: SECRET, name: OWN.toLowerCase() } });
    }
  });

  it('are not had by a pick or a feature typed onto the sheet', async () => {
    const origin = { kind: 'class', owner: 'Fighter', level: 1 };
    const style = { name: 'Fighting Style', description: '', origin };
    const view = async () => JSON.stringify((await agents.player.get(`/api/characters/${id}/choices`).expect(200)).body);
    for (const more of [{ featuresAndTraits: [style, { name: HIDDEN, description: '' }] }, { featuresAndTraits: [style, { name: HIDDEN, description: '', origin }] }, { featuresAndTraits: [{ ...style, name: `Fighting Style (${HIDDEN})` }] }]) {
      expect((await agents.player.put(`/api/characters/${id}`).send({ data: fighter(more) })).status).toBe(200);
      expect(await view()).not.toContain(HIDDEN);
    }
    // A pick is shown by its own words, as one of a name nobody knows is.
    const picked = async (option: string) => {
      expect((await agents.player.put(`/api/characters/${id}`).send({ data: fighter({ choices: [{ feature: STYLE, option }] }) })).status).toBe(200);
      return (await view()).split(option).join('NAME');
    };
    expect(await picked(HIDDEN.toLowerCase())).toBe(await picked(`nobody knows ${run}`));
  });

  it('are not had by a typed one once its feature is written with a pick', async () => {
    // Two picks, so that one is open beside what is typed.
    await prisma.featureMapping.create({ data: { kind: 'class', owner: 'fighter', name: 'second style', source: OPEN, mapping: { choice: { name: 'Second Style', count: 3, write: 'suffix', options: [{ name: 'Left' }, { name: 'Right', detail: 'required' }] } } } });
    await prisma.featureMapping.create({ data: { kind: 'class', owner: 'fighter', name: `veiled ${run}`, source: SECRET, mapping: { choice: { name: 'Second Style', count: 3, options: [{ name: HIDDEN }] } } } });
    const feature = 'class:fighter:second style';
    const origin = { kind: 'class', owner: 'Fighter', level: 1 };
    const entry = (name: string) => fighter({ featuresAndTraits: [{ name, description: '', origin }] });
    const library = async () => JSON.stringify((await agents.player.get(`/api/characters/${id}/library`).expect(200)).body);
    const pick = async (who: Who, more: object) => expect((await agents[who].post(`/api/characters/${id}/choices`).send({ action: 'pick', feature, ...more })).body.message).toBeUndefined();
    const names = async () => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { featuresAndTraits: Array<{ name: string }> }).featuresAndTraits.map((f) => f.name);
    try {
      // Typed beside the options, then the feature is named anew for a pick.
      expect((await agents.player.put(`/api/characters/${id}`).send({ data: entry(`Second Style (${HIDDEN})`) })).status).toBe(200);
      await pick('player', { option: 'Left' });
      expect(await names()).toEqual([`Second Style (Left, ${HIDDEN})`]);
      expect(await library()).not.toContain(HIDDEN);
      // Typed as the text of a pick.
      expect((await agents.player.put(`/api/characters/${id}`).send({ data: entry('Second Style') })).status).toBe(200);
      await pick('player', { option: 'Right', detail: `this, ${HIDDEN}` });
      expect(await names()).toEqual([`Second Style (Right: this, ${HIDDEN})`]);
      expect(await library()).not.toContain(HIDDEN);
      // The same with the picks of a level-up, and of a new character.
      await prisma.character.update({ where: { id }, data: { data: entry('Second Style') as never } });
      const choiceChanges = [{ action: 'pick', feature, option: 'Right', detail: `this, ${HIDDEN}` }];
      const levelUps = [{ className: 'Fighter', classLevel: 2, level: 2, hpGain: 6, at: new Date().toISOString(), changes: [] }];
      const saved = await agents.player.put(`/api/characters/${id}`).send({ data: { ...entry('Second Style'), level: 2, classes: [{ name: 'Fighter', level: 2 }], levelUps }, choiceChanges });
      expect([saved.status, saved.body.error && saved.body]).toEqual([200, undefined]);
      expect(await library()).not.toContain(HIDDEN);
      expect(JSON.stringify(saved.body.character.data.levelUps)).not.toContain('typedNames');
      const made = await agents.player.post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data: entry('Second Style'), choiceChanges, campaignId: table });
      expect(made.status).toBe(201);
      await prisma.character.delete({ where: { id } });
      id = made.body.character.id;
      expect(await library()).not.toContain(HIDDEN);
    } finally {
      await prisma.featureMapping.deleteMany({ where: { owner: 'fighter', name: { in: ['second style', `veiled ${run}`] } } });
    }
  });

  it('are not had by a typed one once the DM makes another pick, but once the DM picks it', async () => {
    const owner = 'fighter';
    const choice = (name: string, options: string[], more: object = {}) => ({ choice: { name, count: 2, options: options.map((o) => ({ name: o })), ...more } });
    await prisma.featureMapping.createMany({ data: [
      { kind: 'class', owner, name: 'alpha', source: SECRET, mapping: choice('Alpha', ['Left', 'Right', HIDDEN], { write: 'suffix' }) },
      { kind: 'class', owner, name: 'beta', source: OPEN, mapping: choice('Beta', ['One', 'Two']) },
    ] });
    const origin = { kind: 'class', owner: 'Fighter', level: 1 };
    const change = async (body: object) => expect((await agents.dm.post(`/api/characters/${id}/choices`).send(body)).body.message).toBeUndefined();
    const library = async () => JSON.stringify((await agents.player.get(`/api/characters/${id}/library`).expect(200)).body);
    try {
      for (const [typed, body] of [
        // By itself it is an option of the Fighting Style.
        [HIDDEN, { action: 'pick', feature: 'class:fighter:beta', option: 'One' }],
        [`Alpha (${HIDDEN})`, { action: 'pick', feature: 'class:fighter:beta', option: 'One' }],
        [`Alpha (${HIDDEN})`, { action: 'pick', feature: 'class:fighter:alpha', option: 'Left' }],
      ] as const) {
        await prisma.character.update({ where: { id }, data: { data: fighter() as never } });
        const entries = [...(typed === HIDDEN ? ['Alpha'] : []), typed, 'Beta'].map((name) => ({ name, description: '', origin }));
        expect((await agents.player.put(`/api/characters/${id}`).send({ data: fighter({ featuresAndTraits: [...fighter().featuresAndTraits, ...entries] }) })).status).toBe(200);
        await change(body);
        expect([typed, body, (await library()).includes(HIDDEN)]).toEqual([typed, body, false]);
      }
      // A name without a note holds an option only as a whole part of it: "Uncanny Dodge" is no word for the typed "Alpha (Dodge)".
      for (const [own, held] of [[`Greater ${HIDDEN}`, false], [`Guard (Left, ${HIDDEN}: both hands)`, true], [`Guard: ${HIDDEN} (2/rest)`, true]] as const) {
        const before = [...fighter().featuresAndTraits, { name: own, description: '', origin }, { name: 'Beta', description: '', origin }];
        await prisma.character.update({ where: { id }, data: { data: fighter({ featuresAndTraits: before }) as never } });
        expect((await agents.player.put(`/api/characters/${id}`).send({ data: fighter({ featuresAndTraits: [...before, { name: `Alpha (${HIDDEN})`, description: '', origin }] }) })).status).toBe(200);
        await change({ action: 'pick', feature: 'class:fighter:beta', option: 'One' });
        expect([own, (await library()).includes(HIDDEN)]).toEqual([own, held]);
      }
      await prisma.character.update({ where: { id }, data: { data: fighter() as never } });
      expect((await agents.player.put(`/api/characters/${id}`).send({ data: fighter({ featuresAndTraits: [...fighter().featuresAndTraits, ...[`Alpha (${HIDDEN})`, 'Beta'].map((name) => ({ name, description: '', origin }))] }) })).status).toBe(200);
      await change({ action: 'pick', feature: 'class:fighter:alpha', option: 'Left' });
      // The DM gives it: taken back and picked, in one go and one after the other.
      const given = { feature: 'class:fighter:alpha', option: HIDDEN };
      const typedOne = (await prisma.character.findUniqueOrThrow({ where: { id } })).data;
      await change({ changes: [{ action: 'unpick', ...given }, { action: 'pick', ...given }] });
      expect(await library()).toContain(HIDDEN);
      await prisma.character.update({ where: { id }, data: { data: typedOne as never } });
      await change({ action: 'unpick', feature: 'class:fighter:alpha', option: HIDDEN });
      expect(await library()).not.toContain(HIDDEN);
      await change({ action: 'pick', feature: 'class:fighter:alpha', option: HIDDEN });
      expect(await library()).toContain(HIDDEN);
      await change({ action: 'pick', feature: 'class:fighter:beta', option: 'Two' });
      expect(await library()).toContain(HIDDEN);
    } finally {
      await prisma.featureMapping.deleteMany({ where: { owner, name: { in: ['alpha', 'beta'] } } });
    }
  });

  it('stay beside a further pick of who has one rightly', async () => {
    await prisma.featureMapping.create({ data: { kind: 'class', owner: 'fighter', name: 'more styles', source: OPEN, mapping: { level: 1, morePicks: { choice: STYLE, count: 1 } } } });
    try {
      const whole = fighter({ featuresAndTraits: [...fighter().featuresAndTraits, { name: 'More Styles', description: '', origin: { kind: 'class', owner: 'Fighter', level: 1 } }] });
      await prisma.character.update({ where: { id }, data: { data: whole as never } });
      for (const [who, option] of [['dm', HIDDEN], ['player', 'Archery']] as const) expect((await agents[who].post(`/api/characters/${id}/choices`).send({ action: 'pick', feature: STYLE, option })).body).not.toHaveProperty('error');
      const { choices } = (await agents.player.get(`/api/characters/${id}/choices`).expect(200)).body;
      expect(choices[0].picked.map((p: { name: string }) => p.name)).toEqual([HIDDEN, 'Archery']);
      expect(JSON.stringify((await agents.player.get(`/api/characters/${id}/library`).expect(200)).body.mappings)).toContain(HIDDEN);
    } finally {
      await prisma.featureMapping.deleteMany({ where: { owner: 'fighter', name: 'more styles' } });
    }
  });

  it('stay with a character brought in again from its own file, and with no other', async () => {
    expect((await agents.dm.post(`/api/characters/${id}/choices`).send({ action: 'pick', feature: STYLE, option: HIDDEN })).status).toBe(200);
    const file = (await agents.player.get(`/api/characters/${id}`)).body.character.data;
    const again = async (who: Who, data: object) => {
      const res = await agents[who].post('/api/characters').send({ name: 'Edda', gameSystem: 'FIFTH_EDITION', data, campaignId: table });
      expect(res.status).toBe(201);
      const one = res.body.character.id;
      try {
        return [(await agents[who].get(`/api/characters/${one}/choices`).expect(200)).body, (await agents[who].get(`/api/characters/${one}/library`).expect(200)).body].map((b) => JSON.stringify(b));
      } finally {
        await prisma.character.delete({ where: { id: one } });
      }
    };
    const had = (await agents.player.get(`/api/characters/${id}/library`).expect(200)).body.mappings;
    expect(JSON.stringify(had)).toContain(HIDDEN);
    expect(JSON.parse((await again('player', file))[1]).mappings).toEqual(had);
    // By the pick alone and by the feature alone.
    expect((await again('player', { ...file, choices: [] }))[1]).toContain(HIDDEN);
    expect((await again('player', { ...file, featuresAndTraits: fighter().featuresAndTraits }))[1]).toContain(HIDDEN);
    expect((await again('otherDm', file))[1]).not.toContain(HIDDEN);
    // One typed onto another sheet of theirs vouches for nothing.
    await prisma.character.update({ where: { id }, data: { data: fighter() as never } });
    expect((await agents.player.put(`/api/characters/${id}`).send({ data: file })).status).toBe(200);
    expect((await again('player', file))[1]).not.toContain(HIDDEN);
  });

  it('cannot be picked by their name, and one the sheet has stays', async () => {
    const pick = (who: Who) => agents[who].post(`/api/characters/${id}/choices`).send({ action: 'pick', feature: STYLE, option: HIDDEN });
    const unknown = await agents.player.post(`/api/characters/${id}/choices`).send({ action: 'pick', feature: STYLE, option: 'No such style' });
    const refused = await pick('player');
    expect([refused.status, JSON.stringify(refused.body).replace(HIDDEN, 'No such style')]).toEqual([unknown.status, JSON.stringify(unknown.body)]);
    expect(refused.status).toBe(400);
    expect((await pick('dm')).status).toBe(200);
    // The DM gave it: the player reads and keeps it, and sees the SRD's own beside it.
    const body = JSON.stringify((await agents.player.get(`/api/characters/${id}/choices`)).body);
    expect(body).toContain(HIDDEN);
    expect(body).toContain('Archery');
  });
});

describe('what is found by a typed name in play', () => {
  const spellName = () => nameOf(SECRET, 'spell');
  const casting = (link?: string) => ({ ...wholeSheet, spellcasting: { spells: [{ name: spellName(), level: 1, prepared: true, ritual: false, concentration: false, ...(link && { librarySpellId: link }) }] } });
  let map: string;
  let typed: string;
  let linked: string;
  const token = (name: string, characterId: string) => ({ id: `tok-${name}`, name, characterId, position: { x: 100, y: 100 }, size: 'medium', type: 'player', controlledBy: ids.player, layer: 'token' });

  beforeAll(async () => {
    await prisma.spellTemplate.update({ where: { id: rows[SECRET].spell }, data: { saveEffect: 'none', saveAbility: 'dex', classes: ['Wizard'] } });
    await prisma.featureMapping.create({ data: { kind: 'spell', owner: '*', name: spellName().toLowerCase(), source: SECRET, mapping: { effects: [] } } });
    const make = async (data: object) => (await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: data as never } })).id;
    typed = await make(casting());
    linked = await make(casting(rows[SECRET].spell));
    map = (await prisma.map.create({ data: { campaignId: table, name: 'Hall', width: 1000, height: 1000, gridSize: 50, imageUrl: '/uploads/maps/x.webp', baseLayerUrl: '/uploads/maps/x.webp', annotations: [], tokens: [token('typed', typed), token('linked', linked)] as never } })).id;
    await prisma.campaign.update({ where: { id: table }, data: { currentMapId: map } });
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: table }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { id: map } });
    await prisma.character.deleteMany({ where: { id: { in: [typed, linked] } } });
  });

  const ask = async (who: 'player' | 'dm', actor: 'typed' | 'linked', id?: string) => {
    const spell = { name: spellName(), ...(id && { id }) };
    const asked = await requestAsked({ campaignId: table, userId: ids[who], role: who === 'dm' ? 'GM' : 'PLAYER' }, { kind: 'save', mapId: map, actorTokenId: `tok-${actor}`, targetTokenIds: [], spell } as never) as { spell: { name: string; id?: string } };
    return { id: asked.spell.id ?? null, row: (await spellRowOf(table, asked.spell))?.id ?? null, saved: await spellSaveEffect(table, asked.spell), rules: (await spellRowsInPlay(table, asked.spell)).some((m) => m.name === spellName().toLowerCase()) };
  };

  it('a spell cast is unknown to a player whose sheet has the name alone, whatever id they send', async () => {
    const unknown = { id: null, row: null, saved: { damage: 'half', from: 'default' }, rules: false };
    expect(await ask('player', 'typed')).toEqual(unknown);
    expect(await ask('player', 'typed', rows[SECRET].spell)).toEqual(unknown);
  });

  it('a spell cast is the DM only one for the DM, and for a player whose sheet links it', async () => {
    const known = { id: rows[SECRET].spell, row: rows[SECRET].spell, saved: { damage: 'none', from: 'spell' }, rules: true };
    expect(await ask('dm', 'typed')).toEqual(known);
    expect(await ask('player', 'linked')).toEqual(known);
    expect(await ask('player', 'linked', rows[SECRET].spell)).toEqual(known);
  });

  it('a name an open spell has too is that one, for the DM as well', async () => {
    const twin = await prisma.spellTemplate.create({ data: { name: spellName(), source: OPEN, level: 2, gameSystem: 'FIFTH_EDITION', saveEffect: 'half' } });
    try {
      for (const who of ['player', 'dm'] as const) expect([who, (await ask(who, 'typed')).row]).toEqual([who, twin.id]);
      expect((await ask('dm', 'typed', rows[SECRET].spell)).row).toBe(rows[SECRET].spell);
    } finally {
      await prisma.spellTemplate.delete({ where: { id: twin.id } });
    }
  });

  it('a Spell Scroll names a spell of no known level, but to the DM and to a reader whose sheet links it', async () => {
    const read = async (who: 'player' | 'dm', link?: string) => {
      const data = { ...casting(link), inventory: [{ name: `Spell Scroll (${spellName()})`, quantity: 1 }] };
      const { id } = await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: data as never } });
      try {
        const character = await prisma.character.findUniqueOrThrow({ where: { id } });
        return await readSpellScroll(io, { campaignId: table, userId: ids[who], role: who === 'dm' ? 'GM' : 'PLAYER' }, character, { characterId: id, itemIndex: 0, onClassList: true } as never);
      } finally {
        await prisma.character.deleteMany({ where: { id } });
      }
    };
    expect(await read('player')).toMatchObject({ ok: false, error: expect.stringContaining('is not known') });
    for (const answer of [await read('dm'), await read('player', rows[SECRET].spell)]) expect(JSON.stringify(answer)).not.toContain('is not known');
  });

  it('an area is of the spell only where who places it may cast it', async () => {
    const before = await prisma.campaign.findUniqueOrThrow({ where: { id: table }, select: { playersMayDraw: true, status: true } });
    await prisma.campaign.update({ where: { id: table }, data: { playersMayDraw: true, status: 'ACTIVE' } });
    const drawn = async (who: 'player' | 'dm' | 'otherDm') => {
      const area = NewAreaSchema.parse({ shape: 'sphere', anchorX: 300, anchorY: 300, sizeFt: 10, label: spellName(), spellId: rows[SECRET].spell });
      const done = await addArea({ campaignId: table, userId: ids[who], role: who === 'dm' ? 'GM' : 'PLAYER' }, map, area);
      expect([who, done]).toEqual([who, expect.objectContaining({ ok: true })]);
      const row = await prisma.mapArea.findFirstOrThrow({ where: { mapId: map } });
      await prisma.mapArea.deleteMany({ where: { mapId: map } });
      return row.spellId;
    };
    try {
      // The player has it on a sheet, the other member on none.
      expect([await drawn('dm'), await drawn('player'), await drawn('otherDm')]).toEqual([rows[SECRET].spell, rows[SECRET].spell, null]);
    } finally {
      await prisma.campaign.update({ where: { id: table }, data: before });
    }
  });

  it('an item typed on a sheet gets the effects of a DM only item from its DM alone', async () => {
    const key = { kind_owner_name: { kind: 'item', owner: '*', name: nameOf(SECRET, 'item').toLowerCase() } } as const;
    const effect = { name: 'Veil', source: { kind: 'item', name: nameOf(SECRET, 'item') }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] };
    await prisma.featureMapping.update({ where: key, data: { mapping: { effects: [effect] } } });
    try {
      for (const who of ['player', 'dm'] as const) {
        const { id } = await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Edda', gameSystem: 'FIFTH_EDITION', data: wholeSheet as never } });
        const res = await agents[who].put(`/api/characters/${id}`).send({ data: { ...wholeSheet, inventory: [{ name: nameOf(SECRET, 'item'), quantity: 1 }] } });
        expect([who, res.status, JSON.stringify(res.body).includes('"Veil"')]).toEqual([who, 200, who === 'dm']);
        await prisma.character.delete({ where: { id } });
      }
    } finally {
      await prisma.featureMapping.update({ where: key, data: { mapping: { effects: [] } } });
    }
  });

  describe('from an item', () => {
    const scrollName = () => `Spell Scroll (${spellName()})`;
    let scrollId: string;
    let holder: string;
    const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: holder } })).data as unknown as { inventory: Array<Record<string, unknown>> };
    const cast = async () => {
      const asked = await requestAsked({ campaignId: table, userId: ids.player, role: 'PLAYER' }, { kind: 'save', mapId: map, actorTokenId: 'tok-holder', targetTokenIds: [], spell: { name: spellName() } } as never) as { spell: { name: string; id?: string } };
      return (await spellRowOf(table, asked.spell))?.id ?? null;
    };
    beforeAll(async () => { scrollId = (await prisma.itemTemplate.create({ data: { name: scrollName(), source: SECRET, gameSystem: 'FIFTH_EDITION', kind: 'scroll', rarity: 'common' } })).id; });
    afterAll(async () => { await prisma.itemTemplate.delete({ where: { id: scrollId } }); });
    beforeEach(async () => {
      holder = (await prisma.character.create({ data: { userId: ids.player, campaignId: table, name: 'Holder', gameSystem: 'FIFTH_EDITION', data: wholeSheet as never } })).id;
      const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: map } });
      await prisma.map.update({ where: { id: map }, data: { tokens: [...(tokens as Array<{ id: string }>).filter((t) => t.id !== 'tok-holder'), token('holder', holder)] as never } });
    });
    afterEach(async () => { await prisma.character.deleteMany({ where: { id: holder } }); });

    it('a scroll the DM gives is read and its spell cast by the player, once it is used up too', async () => {
      expect((await agents.dm.post(`/api/campaigns/${table}/characters/${holder}/inventory`).send({ itemId: scrollId, quantity: 1 })).status).toBe(200);
      expect((await stored()).inventory[0]).toMatchObject({ name: scrollName(), itemSpellIds: [rows[SECRET].spell] });
      expect(await cast()).toBe(rows[SECRET].spell);
      // Its text is readable as anything on the sheet is, by who may read the sheet.
      expect((await agents.player.get(`/api/campaigns/${table}/spells/${rows[SECRET].spell}`)).status).toBe(200);
      const character = await prisma.character.findUniqueOrThrow({ where: { id: holder } });
      const read = await readSpellScroll(io, { campaignId: table, userId: ids.player, role: 'PLAYER' }, { ...character, data: { ...(character.data as object), class: 'Wizard', level: 1, classes: [{ name: 'Wizard', level: 1 }], spellcasting: { spells: [], slots: { 1: { total: 4, expended: 0 } } } } } as never, { characterId: holder, itemIndex: 0, onClassList: true } as never);
      expect(read).toMatchObject({ ok: true, usedUp: true, outcome: 'cast' });
      expect((await stored()).inventory).toEqual([]);
      expect(await cast()).toBe(rows[SECRET].spell);
    });

    it('a staff the DM writes on the sheet casts it, one the player writes does not', async () => {
      const staff = { name: 'Veiled Staff', quantity: 1, itemSpells: { from: 'wielder', spells: [{ name: spellName(), level: 1, charges: 1 }] } };
      const save = (who: Who, inventory: object[]) => agents[who].put(`/api/characters/${holder}`).send({ data: { ...wholeSheet, inventory } });
      expect((await save('player', [staff])).status).toBe(200);
      expect((await stored()).inventory[0]).not.toHaveProperty('itemSpellIds');
      expect(await cast()).toBeNull();
      // What the player wrote is not vouched for by a later save of the DM's.
      expect((await save('dm', [staff, { name: 'Rope', quantity: 1 }])).status).toBe(200);
      expect(await cast()).toBeNull();
      expect((await save('player', [{ ...staff, itemSpellIds: [rows[SEALED].spell] }])).status).toBe(400);
      expect((await save('player', [])).status).toBe(200);
      expect((await save('dm', [staff])).status).toBe(200);
      expect(await cast()).toBe(rows[SECRET].spell);
      // The player's next save keeps it.
      const { inventory } = await stored();
      expect((await save('player', [...inventory, { name: 'Rope', quantity: 1 }])).status).toBe(200);
      expect(await cast()).toBe(rows[SECRET].spell);
    });
  });

  it('the rule of an item or a feature counts in play only for a sheet that has it', async () => {
    const key = nameOf(SECRET, 'item').toLowerCase();
    const rules = async (sheet: object) => (await rowsInPlay(table, sheet)).some((m) => m.name === key);
    expect(await rules({ inventory: [{ name: nameOf(SECRET, 'item') }] })).toBe(false);
    expect(await rules({ inventory: [{ name: nameOf(SECRET, 'item'), libraryItemId: rows[SECRET].item }] })).toBe(true);
  });
});

describe('a practice campaign', () => {
  it('is made from the SRD\'s rows that players may see, and from no book\'s', async () => {
    const spells = ['Healing Word', 'Magic Missile', 'Fireball', 'Fire Bolt', 'Cure Wounds', 'Bless', 'Shield', 'Spike Growth', 'Moonbeam'];
    const made: string[] = [];
    const block = { ac: 10, hpMax: 77, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, traits: [{ name: `Veiled ${run}`, description: 'x' }] };
    // A DM only book's, an open book's, and SRD rows an administrator marked: the oldest of their names, so each would have come first.
    for (const row of [{ source: SECRET }, { source: OPEN }, { source: 'srd', dmOnly: true }]) {
      const old = { ...row, gameSystem: 'FIFTH_EDITION' as const, createdAt: new Date(0) };
      for (const name of spells) made.push((await prisma.spellTemplate.create({ data: { ...old, name, level: 9 } })).id);
      for (const name of ['Wolf', 'Skeleton', 'Ogre']) made.push((await prisma.creatureTemplate.create({ data: { ...old, name, statBlock: block } })).id);
    }
    try {
      const opened = await agents.nobody.post('/api/campaigns/practice');
      expect([200, 201]).toContain(opened.status);
      const campaignId = opened.body.campaign.id as string;
      campaigns.push(campaignId);
      const sheets = await prisma.character.findMany({ where: { campaignId }, select: { name: true, data: true } });
      const maps = await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } });
      const text = JSON.stringify([sheets, maps]);
      expect(text).toContain('Wolf');
      for (const id of made) expect(text).not.toContain(id);
      expect(text).not.toContain(`Veiled ${run}`);
    } finally {
      await prisma.spellTemplate.deleteMany({ where: { id: { in: made } } });
      await prisma.creatureTemplate.deleteMany({ where: { id: { in: made } } });
    }
  });
});

describe('a creature placed on a map', () => {
  const SPELL = 'Conjure Animals';
  const maps = {} as Record<'dm' | 'practiceDm', string>;
  const tables = () => ({ dm: table, practiceDm: practice });
  let casters: Record<'dm' | 'practiceDm', string>;

  beforeAll(async () => {
    const make = async (who: 'dm' | 'practiceDm') => {
      maps[who] = (await prisma.map.create({ data: { campaignId: tables()[who], name: 'Glade', width: 1000, height: 1000, gridSize: 50, imageUrl: '/uploads/maps/x.webp', baseLayerUrl: '/uploads/maps/x.webp', annotations: [], tokens: [] } })).id;
      return (await prisma.character.create({ data: { userId: ids[who], campaignId: tables()[who], name: 'Caster', gameSystem: 'FIFTH_EDITION', data: { ...wholeSheet, concentration: { spell: SPELL, startedAt: new Date().toISOString() }, spellcasting: { spells: [{ name: SPELL, level: 3, prepared: true, ritual: false, concentration: true }] } } as never } })).id;
    };
    casters = { dm: await make('dm'), practiceDm: await make('practiceDm') };
  });
  afterAll(async () => {
    await prisma.map.deleteMany({ where: { id: { in: Object.values(maps) } } });
    await prisma.character.deleteMany({ where: { id: { in: Object.values(casters) } } });
  });

  const body = (creatureTemplateId: string) => ({ name: 'Beast', position: { x: 50, y: 50 }, size: { width: 1, height: 1 }, type: 'npc', creatureTemplateId });

  it('is linked to a DM only creature by its DM, not by the DM of a practice campaign, nor by a player', async () => {
    await prisma.creatureTemplate.update({ where: { id: rows[SECRET].creature }, data: { statBlock: { hpMax: 11, description: 'A veiled beast.' } } });
    for (const who of ['dm', 'practiceDm'] as const) {
      const url = `/api/campaigns/${tables()[who]}/maps/${maps[who]}/tokens`;
      const { token } = (await agents[who].post(url).send({ name: 'Beast', position: { x: 50, y: 50 }, size: { width: 1, height: 1 }, type: 'npc' }).expect(201)).body;
      const res = await agents[who].put(`${url}/${token.id}`).send({ creatureTemplateId: rows[SECRET].creature });
      expect([who, res.status]).toEqual([who, who === 'dm' ? 200 : 404]);
      expect(JSON.stringify(res.body).includes('"hpMax":11')).toBe(who === 'dm');
      const added = await agents[who].post(url).send({ ...body(rows[SECRET].creature), statBlock: { ac: 10, hpMax: 11, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, description: 'A veiled beast.' } });
      // The text is the library's to read, so it is not kept with the token, and only for who may see that creature.
      expect([who, added.status, added.body.error ? added.body : added.body.token?.statBlock?.description ?? null]).toEqual([who, 201, who === 'dm' ? null : 'A veiled beast.']);
    }
    for (const who of ['player', 'otherDm', 'spectator'] as const) expect((await agents[who].post(`/api/campaigns/${table}/maps/${maps.dm}/tokens`).send(body(rows[SECRET].creature))).status).toBe(403);
  });

  it('is summoned from a DM only creature by its DM, and not in a practice campaign', async () => {
    for (const who of ['dm', 'practiceDm'] as const) {
      const send = (id: string) => agents[who].post(`/api/campaigns/${tables()[who]}/maps/${maps[who]}/summons`).send({ casterCharacterId: casters[who], spell: SPELL, slotLevel: 3, option: 3, tokens: [body(id)] });
      const shown = await send(rows[OPEN].creature);
      expect([who, shown.status, shown.body.error ? shown.body : null]).toEqual([who, 201, null]);
      const res = await send(rows[SECRET].creature);
      expect([who, res.status]).toEqual([who, who === 'dm' ? 201 : 400]);
      if (who !== 'dm') expect(res.body.message).toBe((await send(randomUUID())).body.message);
    }
  });
});

describe('the DM shows one on purpose', () => {
  it('an item with the switch every item has: hidden until then, and hidden again', async () => {
    const list = async () => mine((await agents.player.get(`/api/campaigns/${table}/items`)).body.items);
    const url = `/api/campaigns/${table}/items`;
    // A version of it made for a change of price alone stays hidden.
    const made = await agents.dm.post(`${url}/${rows[SECRET].item}/override`).send({});
    expect(made.body).toMatchObject({ hidden: true });
    expect(await list()).toEqual([nameOf(OPEN, 'item')]);
    expect((await agents.dm.put(`${url}/${made.body.id}`).send({ hidden: false })).status).toBe(200);
    expect(await list()).toEqual(openOnly([nameOf(OPEN, 'item'), nameOf(SECRET, 'item')]));
    const told = (await agents.player.get(`${url}/${made.body.id}`)).body;
    expect(told).not.toHaveProperty('dmOnly');
    expect((await agents.dm.get(`${url}/${made.body.id}`)).body).toMatchObject({ dmOnly: true, shownToPlayers: true, hidden: false });
    // In this campaign alone.
    expect(mine((await agents.player.get('/api/items')).body.items)).toEqual([nameOf(OPEN, 'item')]);
    expect((await agents.dm.put(`${url}/${made.body.id}`).send({ hidden: true })).status).toBe(200);
    expect(await list()).toEqual([nameOf(OPEN, 'item')]);
    await agents.dm.delete(`${url}/${made.body.id}`);
  });

  it('any other entry, in this campaign alone', async () => {
    const url = `/api/campaigns/${table}/sources/entries/shown`;
    const body = (shown: boolean) => ({ kind: 'spells', id: rows[SECRET].spell, shown });
    for (const who of ['player', 'otherDm', 'spectator', 'nobody', 'admin'] as const) expect([who, (await agents[who].put(url).send(body(true))).status]).toEqual([who, 403]);
    expect((await agents.dm.put(url).send(body(true))).body).toEqual(body(true));
    const spells = async (who: Who, base: string) => mine((await agents[who].get(`${base}/spells`)).body.spells);
    expect(await spells('player', `/api/campaigns/${table}`)).toEqual(openOnly([...OPEN_SPELLS, nameOf(SECRET, 'spell')]));
    const told = await agents.player.get(`/api/campaigns/${table}/spells/${rows[SECRET].spell}`);
    expect(told.status).toBe(200);
    expect(told.body).not.toHaveProperty('dmOnly');
    expect(await spells('player', '/api')).toEqual(openOnly(OPEN_SPELLS));
    expect(await prisma.campaignShownEntry.count({ where: { campaignId: other } })).toBe(0);
    expect((await agents.dm.put(url).send(body(false))).status).toBe(200);
    expect(await spells('player', `/api/campaigns/${table}`)).toEqual(openOnly(OPEN_SPELLS));
  });

  it('no DM only entry or source to the DM of a practice campaign, whatever they ask of its sources', async () => {
    const url = `/api/campaigns/${practice}/sources`;
    const tags = ((await agents.practiceDm.get(url)).body.sources as Array<{ tag: string }>).map((s) => s.tag);
    expect(tags).toContain(OPEN);
    expect(tags).not.toContain(SEALED);
    const put = (path: string, body: object) => agents.practiceDm.put(`${url}/${path}`).send(body);
    const nothing = await put('entries/shown', { kind: 'spells', id: randomUUID(), shown: true });
    expect(nothing.status).toBe(404);
    for (const shown of [true, false]) {
      const res = await put('entries/shown', { kind: 'spells', id: rows[SECRET].spell, shown });
      expect([res.status, res.body]).toEqual([404, nothing.body]);
    }
    expect(await prisma.campaignShownEntry.count({ where: { campaignId: practice } })).toBe(0);
    expect(mine((await agents.practiceDm.get(`/api/campaigns/${practice}/spells`)).body.spells)).toEqual(openOnly(OPEN_SPELLS));
    const gone = await put(encodeURIComponent(`custom:none${run}`), { allowed: false });
    expect(gone.status).toBe(404);
    const sealed = await put(encodeURIComponent(SEALED), { allowed: false });
    expect([sealed.status, sealed.body]).toEqual([404, gone.body]);
    expect((await put(encodeURIComponent(OPEN), { allowed: true })).status).toBe(200);
    // The DM of an ordinary campaign chooses among all.
    expect((await agents.dm.put(`/api/campaigns/${table}/sources/${encodeURIComponent(SEALED)}`).send({ allowed: true })).status).toBe(200);
  });

  it('no random table of a DM only source to the DM of a practice campaign: not listed, read, rolled, copied, or come to from another table', async () => {
    const range = (text: string, more: object = {}) => [{ from: 1, to: 4, text, ...more }];
    const kept = `Kept words ${run}`;
    await prisma.libraryTable.createMany({ data: [
      { source: SEALED, key: 'kept', name: `Kept ${run}`, die: 'd4', rows: range(kept) },
      { source: OPEN, key: 'open', name: `Open ${run}`, die: 'd4', rows: range('Open words', { libraryTable: { source: SEALED, key: 'kept' } }) },
    ] });
    const keys = async (who: Who, id: string) => ((await agents[who].get(`/api/campaigns/${id}/library-tables`)).body.tables as Array<{ source: string; key: string }>).filter((t) => TAGS.includes(t.source)).map((t) => t.key).sort();
    expect([await keys('dm', table), await keys('practiceDm', practice)]).toEqual([['kept', 'open'], ['open']]);
    const at = (id: string, source: string, key: string) => `/api/campaigns/${id}/library-tables/${encodeURIComponent(source)}/${key}`;
    const missing = await agents.practiceDm.get(at(practice, SEALED, 'none'));
    const own = at(practice, SEALED, 'kept');
    for (const res of [await agents.practiceDm.get(own), await agents.practiceDm.post(`${own}/roll`).send({}), await agents.practiceDm.post(`${own}/copy`).send({})]) expect([res.status, res.body]).toEqual([404, missing.body]);
    // An open table, and one of the campaign's own, that go on to it: as where the table is gone.
    const made = await agents.practiceDm.post(`/api/campaigns/${practice}/tables`).send({ name: 'Mine', die: 'd4', rows: range('Mine', { libraryTable: { source: SEALED, key: 'kept' } }) });
    expect(made.status).toBe(201);
    for (const url of [at(practice, OPEN, 'open'), `/api/campaigns/${practice}/tables/${made.body.table.id}`]) {
      const res = await agents.practiceDm.post(`${url}/roll`).send({});
      expect(res.status).toBe(200);
      // Told as missing, by what the row itself says.
      expect(res.text).not.toMatch(new RegExp(`Kept (?:words )?${run}`));
    }
    // The DM of an ordinary campaign, and an administrator.
    expect((await agents.dm.post(`${at(table, OPEN, 'open')}/roll`).send({})).text).toContain(kept);
    expect((await agents.dm.get(at(table, SEALED, 'kept'))).status).toBe(200);
  });

  it('is checked', async () => {
    const url = `/api/campaigns/${table}/sources/entries/shown`;
    for (const bad of [{ kind: 'items', id: rows[SECRET].item, shown: true }, { kind: 'spells', id: takenOut, shown: true }, { kind: 'spells', id: rows[SECRET].spell }]) expect((await agents.dm.put(url).send(bad)).status).toBe(400);
    expect((await agents.dm.put(url).send({ kind: 'spells', id: randomUUID(), shown: true })).status).toBe(404);
  });
});

describe('the marks', () => {
  it('are an administrator\'s to read and set, checked', async () => {
    for (const who of ['dm', 'player'] as const) {
      expect((await agents[who].get('/api/admin/library/entries')).status).toBe(403);
      expect((await agents[who].put(`/api/admin/library/entries/spells/${singled}`).send({ dmOnly: false })).status).toBe(403);
      expect((await agents[who].patch(`/api/admin/library/${encodeURIComponent(SECRET)}`).send({ dmOnly: false })).status).toBe(403);
    }
    const put = (path: string, body: object) => agents.admin.put(`/api/admin/library/entries/${path}`).send(body);
    expect((await put(`spells/${singled}`, { dmOnly: 'yes' })).status).toBe(400);
    expect((await put(`tables/${singled}`, { dmOnly: true })).status).toBe(400);
    expect((await put(`spells/${randomUUID()}`, { dmOnly: true })).status).toBe(404);
  });

  it('are listed: what has one of its own, and any entry by its name', async () => {
    const own = (await agents.admin.get('/api/admin/library/entries')).body.entries as Array<{ id: string }>;
    expect(own.filter((e) => [takenOut, singled, rows[SECRET].spell].includes(e.id)).map((e) => e.id).sort()).toEqual([takenOut, singled].sort());
    const found = (await agents.admin.get('/api/admin/library/entries').query({ search: nameOf(SECRET, 'spell') })).body;
    expect(found).toEqual({ entries: [{ kind: 'spells', id: rows[SECRET].spell, name: nameOf(SECRET, 'spell'), source: SECRET, dmOnly: true, ownMark: false }], more: false });
  });

  it('back at what the source says, an entry has none of its own, and its time of change stays', async () => {
    const before = await prisma.spellTemplate.findUniqueOrThrow({ where: { id: singled } });
    expect((await agents.admin.put(`/api/admin/library/entries/spells/${singled}`).send({ dmOnly: false })).body).toMatchObject({ dmOnly: false, ownMark: false });
    expect((await agents.admin.put(`/api/admin/library/entries/spells/${singled}`).send({ dmOnly: true })).body).toMatchObject({ dmOnly: true, ownMark: true });
    expect((await prisma.spellTemplate.findUniqueOrThrow({ where: { id: singled } })).updatedAt).toEqual(before.updatedAt);
  });

  it('of a source can come with its import, so that no player ever finds it open', async () => {
    const tag = `atonce${run}`;
    TAGS.push(`custom:${tag}`);
    const send = (title: string, more: object) => agents.admin.post('/api/spells/import-markdown').send({
      markdown: `### ${title}\n*1st-level evocation*\n**Casting Time:** 1 action\n**Range:** 30 feet\n**Components:** V\n**Duration:** Instantaneous\n\nA spark.\n`, sourceTag: tag, edition: '2014', ...more,
    });
    const marked = async () => (await prisma.librarySource.findUnique({ where: { tag: `custom:${tag}` } }))?.dmOnly;
    expect((await send(`Atonce one ${run}`, { dmOnly: true, dryRun: true })).status).toBe(200);
    expect(await marked()).toBeUndefined();
    expect((await send(`Atonce one ${run}`, { dmOnly: true })).status).toBe(200);
    expect(await marked()).toBe(true);
    expect(mine((await agents.player.get('/api/spells')).body.spells).filter((n) => n.startsWith('Atonce'))).toEqual([]);
    // Left out, the mark stays; said, it is set.
    await send(`Atonce two ${run}`, {});
    expect(await marked()).toBe(true);
    await send(`Atonce two ${run}`, { dmOnly: false });
    expect(await marked()).toBe(false);
  });

  it('of a source cover what is imported into it later, also once all of it was deleted', async () => {
    const markdown = (title: string) => `### ${title}\n*1st-level evocation*\n**Casting Time:** 1 action\n**Range:** 30 feet\n**Components:** V\n**Duration:** Instantaneous\n\nA spark.\n`;
    const tag = `later${run}`;
    const send = (title: string) => agents.admin.post('/api/spells/import-markdown').send({ markdown: markdown(title), sourceTag: tag, edition: '2014' });
    const seen = async () => mine((await agents.player.get('/api/spells')).body.spells).filter((n) => n.startsWith('Later'));
    TAGS.push(`custom:${tag}`);
    expect((await send(`Later one ${run}`)).status).toBe(200);
    // Nothing is marked by default.
    expect(await seen()).toEqual([`Later one ${run}`]);
    await agents.admin.patch(`/api/admin/library/${encodeURIComponent(`custom:${tag}`)}`).send({ dmOnly: true });
    await send(`Later two ${run}`);
    expect(await seen()).toEqual([]);
    expect((await agents.admin.delete(`/api/spells/imported/${tag}`)).status).toBe(200);
    await send(`Later three ${run}`);
    expect(await seen()).toEqual([]);
  });
});
