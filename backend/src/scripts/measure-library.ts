// Added for Mistwarden on 2027-01-01.
/**
 * Measures the library's list routes: how long each takes, how many
 * statements it sends the database and how many bytes it answers, also as
 * nginx sends them (gzip, level 5).
 *
 * Fills a throwaway database with a library of the size of a well-used server
 * (about 660 items, 2000 creatures, 700 spells, the character options of a
 * few books, 600 pictures and 200 saved tokens), starts the app in this
 * process and asks each route as the DM and as a player, each request alone.
 * The rows are invented, and the same on every run. What is filled in is
 * taken out again at the end.
 *
 * Usage, with a database whose name has `test` in it as a word, laid out by
 * `npx prisma db push`:
 *   DATABASE_URL=postgresql://cozyvtt:cozyvtt@localhost:55500/cozyvtt_test \
 *     npx ts-node -T src/scripts/measure-library.ts [--runs 30] [--only items] [--json] [--sql]
 *
 * The times are this machine's: compare two runs on one machine, never a run
 * with another machine's.
 */

import 'dotenv/config';
import { randomBytes, randomUUID } from 'crypto';
import type { AddressInfo } from 'net';
import http from 'http';
import { gzipSync } from 'zlib';
import { Client } from 'pg';
import type { Prisma } from '@prisma/client';
import { createTestApp } from '../__tests__/helpers/test-app';
import { testDatabaseRefusal } from '../__tests__/helpers/testDatabaseGuard';
import { prisma } from '../config/database';
import { hashPassword } from '../services/auth';
import { transformClass, transformSubclasses, type Open5eClass } from '../services/classSeed';
import { transformBackground, transformFeat, transformSpecies, type Open5eBackground, type Open5eFeat, type Open5eRace } from '../services/characterOptionSeed';
import classFixture from '../services/__tests__/fixtures/open5eSrdClasses.json';
import optionFixture from '../services/__tests__/fixtures/open5eSrdCharacterOptions.json';

const BOOKS = ['measure-a', 'measure-b', 'measure-c', 'measure-d', 'measure-e'].map((tag) => `custom:${tag}`);
/** A book the campaign does not list. */
const OFF = 'custom:measure-off';
const SYSTEM = 'FIFTH_EDITION' as const;

const argument = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const runs = Math.max(1, Number(argument('runs') ?? 30) || 30);
const only = argument('only');
const asJson = process.argv.includes('--json');
/** Also what each statement of a route took, the slowest first. */
const withSql = process.argv.includes('--sql');

const pad = (n: number) => String(n).padStart(4, '0');
const of = <T>(list: readonly T[], n: number): T => list[n % list.length]!;
const WORDS = 'the creature makes a saving throw and takes damage on a failed one or half as much on a success while it stands within reach of the lantern at the end of its turn'.split(' ');
/** `length` characters of plain text, different for each `n` so the database cannot store it as nothing. */
const prose = (n: number, length: number): string => {
  let text = '';
  for (let i = 0; text.length < length; i++) text += `${WORDS[(n * 7 + i * (1 + (n % 11))) % WORDS.length]} `;
  return text.slice(0, length);
};
const json = (value: unknown) => value as Prisma.InputJsonValue;
/** Every sixth row the server's SRD, the rest from the books; one in twenty from the book that is off. */
const sourceOf = (n: number) => (n % 20 === 19 ? OFF : n % 6 === 0 ? 'srd' : of(BOOKS, n));

// ── The rows ──

const NOUNS = ['Longsword', 'Shield', 'Chain Mail', 'Ring of Lanterns', 'Potion of Healing', 'Rope', 'Cloak of Mist', 'Shortsword', 'Wand of Embers', 'Scroll Case'];
const KINDS = ['weapon', 'shield', 'armor', 'ring', 'potion', 'gear', 'wondrous', 'weapon', 'wand', 'gear'];
const items = (count: number) => Array.from({ length: count }, (_, n) => {
  const weapon = of(KINDS, n) === 'weapon';
  return {
    name: `Sample ${of(NOUNS, n)} ${pad(n)}`, source: sourceOf(n), gameSystem: SYSTEM, kind: of(KINDS, n), subtype: weapon ? 'Martial melee weapons' : null,
    rarity: of([null, 'common', 'uncommon', 'rare', 'very rare'], n), requiresAttunement: n % 4 === 0, costCp: 100 * n, weightLb: n % 9, description: prose(n, 700),
    ...(weapon && { damage: '1d8 slashing', damageDice: '1d8', damageType: 'slashing', weaponCategory: 'martial', weaponRange: 'melee', hands: 'versatile', versatileDie: '1d10', properties: ['versatile (1d10)'] }),
  };
});

const SPELL_NOUNS = ['Fire Ward', 'Light', 'Mist Step', 'Healing Song', 'Stone Shape', 'Word of Frost', 'Lantern Bolt'];
const spells = (count: number) => Array.from({ length: count }, (_, n) => ({
  name: `Sample ${of(SPELL_NOUNS, n)} ${pad(n)}`, source: sourceOf(n), gameSystem: SYSTEM, level: n % 10, school: of(['evocation', 'abjuration', 'illusion'], n),
  castingTime: '1 action', castingTimeKind: 'action', range: '60 feet', components: 'V, S, M (a pinch of ash)', duration: 'Instantaneous', description: prose(n, 1100),
  damage: n % 2 ? '8d6 fire' : null, higherLevel: n % 2 ? '1d6' : null, saveAbility: n % 2 ? 'dexterity' : null, classes: ['Wizard', 'Sorcerer'],
}));

const CREATURE_NOUNS = ['Wolf', 'Ogre', 'Guard', 'Skeleton', 'Young Dragon', 'Giant Spider', 'Cultist'];
const TYPES = ['Medium beast', 'Large giant', 'Medium humanoid (any race)', 'Medium undead', 'Large dragon', 'Large beast', 'Medium humanoid (human)'];
const entries = (n: number, count: number, length: number) => Array.from({ length: count }, (_, i) => ({ name: `Sample trait ${i + 1}`, description: prose(n + i, length) }));
const creatures = (count: number) => Array.from({ length: count }, (_, n) => ({
  name: `Sample ${of(CREATURE_NOUNS, n)} ${pad(n)}`, source: sourceOf(n), gameSystem: SYSTEM, challengeRating: of(['1/8', '1/4', '1/2', '1', '2', '5', '11'], n), creatureType: of(TYPES, n), alignment: 'unaligned',
  statBlock: json({
    creatureType: of(TYPES, n), alignment: 'unaligned', challengeRating: of(['1/8', '1/4', '1/2', '1', '2', '5', '11'], n), ac: 12 + (n % 8), hpMax: 10 + n, hitDice: '4d8 + 4', speed: '40 ft.',
    abilities: { str: 14, dex: 12, con: 13, int: 6, wis: 10, cha: 8 }, senses: 'darkvision 60 ft.', languages: 'Common', description: prose(n, 500),
    traits: entries(n, 3, 260), actions: entries(n + 3, 4, 320), reactions: entries(n + 9, 1, 200), ...(n % 9 === 0 && { legendaryActions: entries(n, 3, 220) }),
  }),
}));

const classRows = () => {
  const made = (classFixture.results as unknown as Open5eClass[]).map((c) => ({ whole: transformClass(c), subs: transformSubclasses(c, 3) }));
  const classes = Array.from({ length: 24 }, (_, n) => ({ ...of(made, n).whole, name: `Sample Class ${pad(n)}`, source: n % 2 ? of(BOOKS, n) : 'srd' }));
  const subclasses = Array.from({ length: 150 }, (_, n) => ({ ...made.flatMap((m) => m.subs)[n % made.flatMap((m) => m.subs).length]!, name: `Sample Path ${pad(n)}`, className: of(classes, n).name, source: sourceOf(n) }));
  return { classes, subclasses };
};
const options = () => ({
  species: Array.from({ length: 70 }, (_, n) => ({ ...transformSpecies(of(optionFixture.races as unknown as Open5eRace[], n)), name: `Sample Folk ${pad(n % 55)}`, source: sourceOf(n) })),
  backgrounds: Array.from({ length: 70 }, (_, n) => ({ ...transformBackground(of(optionFixture.backgrounds as unknown as Open5eBackground[], n)), name: `Sample Calling ${pad(n % 60)}`, source: sourceOf(n), description: prose(n, 900) })),
  feats: Array.from({ length: 130 }, (_, n) => ({ ...transformFeat(of(optionFixture.feats as unknown as Open5eFeat[], n)), name: `Sample Feat ${pad(n % 110)}`, source: sourceOf(n), description: prose(n, 600) })),
});

/** A played character's sheet: what the reader's own links are read from. */
const sheet = (links: string[]) => json({
  characterName: 'Sample Hero', class: 'Wizard', level: 9, notes: prose(1, 6000), backstory: prose(2, 6000),
  inventory: links.map((id, n) => ({ name: `Row ${n}`, quantity: 1, notes: prose(n, 200), libraryItemId: id })),
  spellcasting: { spells: Array.from({ length: 30 }, (_, n) => ({ name: `Spell ${n}`, level: n % 6, description: prose(n, 500) })) },
  features: entries(5, 25, 400),
});

// ── Filling and emptying ──

const made = { users: [] as string[], campaigns: [] as string[] };
const stamped = <T extends { name: string; source: string }>(rows: T[]) => rows.map((r) => ({ ...r, id: randomUUID(), campaignId: null }));

async function empty(): Promise<void> {
  const where = { campaignId: null, name: { startsWith: 'Sample ' } };
  await prisma.campaign.deleteMany({ where: { OR: [{ id: { in: made.campaigns } }, { name: { startsWith: 'Measured campaign' } }] } });
  await prisma.asset.deleteMany({ where: { name: { startsWith: 'Sample picture ' } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@measure.invalid' } } });
  await prisma.creatureTemplate.deleteMany({ where });
  await prisma.itemTemplate.deleteMany({ where });
  await prisma.spellTemplate.deleteMany({ where });
  await prisma.classTemplate.deleteMany({ where });
  await prisma.subclassTemplate.deleteMany({ where });
  await prisma.speciesTemplate.deleteMany({ where });
  await prisma.backgroundTemplate.deleteMany({ where });
  await prisma.featTemplate.deleteMany({ where });
  await prisma.librarySource.deleteMany({ where: { tag: { in: [...BOOKS, OFF] } } });
}

async function fill(password: string) {
  const passwordHash = await hashPassword(password);
  const user = async (who: string) => {
    const row = await prisma.user.create({ data: { email: `${who}@measure.invalid`, displayName: who, passwordHash, isApproved: true } });
    made.users.push(row.id);
    return row;
  };
  const [dm, player] = [await user('dm'), await user('player')];
  for (const tag of [...BOOKS, OFF]) await prisma.librarySource.create({ data: { tag, edition: '2014', name: `Book ${tag}` } });
  const campaign = await prisma.campaign.create({ data: { name: 'Measured campaign', ownerId: dm.id, gameSystem: SYSTEM, vibeSettings: {} } });
  made.campaigns.push(campaign.id);
  await prisma.campaignMembership.createMany({ data: [
    { userId: dm.id, campaignId: campaign.id, role: 'GM', characterIds: [] },
    { userId: player.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [] },
  ] });
  await prisma.campaignSource.create({ data: { campaignId: campaign.id, tag: OFF, allowed: false } });

  const itemRows = stamped(items(660));
  await prisma.itemTemplate.createMany({ data: itemRows });
  await prisma.spellTemplate.createMany({ data: stamped(spells(700)) });
  const creatureRows = stamped(creatures(2000));
  for (let at = 0; at < creatureRows.length; at += 250) await prisma.creatureTemplate.createMany({ data: creatureRows.slice(at, at + 250) });
  const { classes, subclasses } = classRows();
  await prisma.classTemplate.createMany({ data: stamped(classes) as unknown as Prisma.ClassTemplateCreateManyInput[] });
  await prisma.subclassTemplate.createMany({ data: stamped(subclasses) as unknown as Prisma.SubclassTemplateCreateManyInput[] });
  const { species, backgrounds, feats } = options();
  await prisma.speciesTemplate.createMany({ data: stamped(species) as unknown as Prisma.SpeciesTemplateCreateManyInput[] });
  await prisma.backgroundTemplate.createMany({ data: stamped(backgrounds) as unknown as Prisma.BackgroundTemplateCreateManyInput[] });
  await prisma.featTemplate.createMany({ data: stamped(feats) as unknown as Prisma.FeatTemplateCreateManyInput[] });

  // The campaign's own: changed items (some hidden), creatures, and the player's characters, one of which holds a hidden item.
  const own = itemRows.slice(0, 40).map(({ id, ...row }, n) => ({ ...row, id: randomUUID(), campaignId: campaign.id, baseItemId: id, hidden: n % 2 === 0 }));
  await prisma.itemTemplate.createMany({ data: own });
  await prisma.creatureTemplate.createMany({ data: creatures(40).map((c) => ({ ...c, source: 'custom', campaignId: campaign.id })) });
  await prisma.creatureFavorite.createMany({ data: creatureRows.slice(0, 15).map((c) => ({ campaignId: campaign.id, userId: dm.id, creatureId: c.id })) });
  for (let n = 0; n < 3; n++) {
    await prisma.character.create({ data: { name: `Sample Hero ${n}`, userId: player.id, campaignId: campaign.id, gameSystem: SYSTEM, data: sheet(own.slice(n, n + 30).map((i) => i.id)) } });
  }
  await prisma.tokenTemplate.createMany({ data: creatures(200).map((c) => ({ name: c.name, type: 'npc', campaignId: campaign.id, statBlock: c.statBlock, notes: prose(3, 200), createdById: dm.id })) });
  await prisma.asset.createMany({ data: Array.from({ length: 600 }, (_, n) => ({
    type: of(['TOKEN', 'MAP', 'TOKEN'] as const, n), scope: of(['GLOBAL', 'CAMPAIGN', 'USER'] as const, n), uploadedById: dm.id, campaignId: n % 3 === 1 ? campaign.id : null,
    filename: `measure-${n}.webp`, originalName: `measure-${n}.webp`, mimeType: 'image/webp', fileSize: 1000 + n, filePath: `measure/${n}.webp`, name: `Sample picture ${of(CREATURE_NOUNS, n)} ${pad(n)}`, tags: ['forest', of(['wolf', 'ogre'], n)],
  })) });
  await prisma.$executeRawUnsafe('ANALYZE');
  return { dm, player, campaignId: campaign.id };
}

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
function questions(campaignId: string): Array<{ what: string; path: string; dmOnly?: boolean }> {
  const c = `/api/campaigns/${campaignId}`;
  const searches = (what: string, base: string, filters: string, dmOnly: boolean) => [
    { what: `${what}, no search`, path: base, dmOnly }, { what: `${what}, one letter`, path: `${base}&search=o`, dmOnly },
    { what: `${what}, a word`, path: `${base}&search=ogre`, dmOnly }, { what: `${what}, all filters`, path: `${base}&search=ogre${filters}`, dmOnly },
  ];
  return [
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
  await empty();
  const server = http.createServer(createTestApp());
  try {
    const { dm, player, campaignId } = await fill(password);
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
    for (const { what, path, dmOnly } of questions(campaignId)) {
      for (const [as, who] of [['DM', dm], ['player', player]] as const) {
        if (dmOnly && as === 'player') continue;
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
