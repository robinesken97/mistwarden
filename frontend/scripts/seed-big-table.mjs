// Added for Mistwarden on 2027-01-01.
/**
 * A big table for scripts/tabs-speed.mjs: a campaign with about 2000 creatures, 660 items, a map with 1500 wall pieces and
 * 40 tokens, a level 10 caster's sheet and a log of 500 entries.
 *
 *   node scripts/seed-big-table.mjs --base http://localhost:4173 --creds creds.json
 *
 * --creds is the JSON file scripts/geometry-sweep.mjs reads; the administrator `gm` of an instance that can be thrown away
 * is enough, with the SRD imported. Only the API is used. It prints the campaign's id and adds only what is missing, so it
 * can be run again. The log takes about five minutes: the server lets a DM act 120 times a minute.
 */

import { request } from '@playwright/test';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { base: { type: 'string' }, creds: { type: 'string' } } });
if (!args.base || !args.creds) {
  console.error('Usage: node scripts/seed-big-table.mjs --base <url> --creds <file.json>');
  process.exit(2);
}
const NAME = 'Speed: a big table';
const CREATURES = 2000;
const ITEMS = 660;
const WALLS = 1500;
const TOKENS = 40;
const LOG = 500;
const GRID = 50;
const [WIDTH, HEIGHT] = [60, 40];

const creds = JSON.parse(fs.readFileSync(args.creds, 'utf8'));
const ctx = await request.newContext({ baseURL: args.base });
async function call(method, url, options = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await ctx.fetch(url, { method, ...options });
    if (res.ok()) return res.json();
    if (res.status() === 429 && attempt < 30) { await new Promise((ok) => setTimeout(ok, 3000)); continue; }
    throw new Error(`${method} ${url}: ${res.status()} ${(await res.text()).slice(0, 300)}`);
  }
}
/** `run` for each of `list`, eight at a time. */
async function each(list, run) {
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < list.length) await run(list[next++]); }));
}
const count = (n) => Array.from({ length: Math.max(0, n) }, (_, i) => i);

/** A plain grey PNG drawn here, so no picture file is needed. */
function greyPng(w, h) {
  const raw = Buffer.alloc((w + 1) * h, 150);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  const chunk = (type, data) => {
    const td = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

await call('POST', '/api/auth/login', { data: { email: creds.gmEmail, password: creds.gmPassword } });
const { campaigns } = await call('GET', '/api/campaigns');
const campaign = campaigns.find((c) => c.name === NAME) ?? (await call('POST', '/api/campaigns', { data: { name: NAME, gameSystem: 'FIFTH_EDITION' } })).campaign;
const C = `/api/campaigns/${campaign.id}`;
console.log(`campaign ${campaign.id}`);

// ── Library: the SRD's, and as many of the campaign's own as are missing ──
const { creatures, total } = await call('GET', `${C}/creatures?limit=100`);
const TYPES = ['beast', 'humanoid', 'undead', 'construct', 'fiend', 'dragon'];
await each(count(CREATURES - total), (i) => call('POST', `${C}/creatures`, {
  data: {
    name: `Speed creature ${total + i}`, challengeRating: String(1 + (i % 20)), creatureType: `Medium ${TYPES[i % TYPES.length]}`,
    statBlock: {
      ac: 12 + (i % 8), hpMax: 20 + i % 200, speed: '30 ft.', cr: String(1 + (i % 20)), abilities: { str: 14, dex: 14, con: 11, int: 6, wis: 10, cha: 4 },
      traits: [{ name: 'Keen senses', description: 'It has advantage on Wisdom (Perception) checks that rely on hearing or smell.' }],
      actions: [{ name: 'Claw', description: 'Melee weapon attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage.' }],
    },
  },
}));
const { items } = await call('GET', `${C}/items`);
await each(count(ITEMS - items.length), (i) => call('POST', `${C}/items`, {
  data: { name: `Speed item ${items.length + i}`, kind: 'gear', costCp: 100 + i, weightLb: 1, description: 'A thing of no particular use, made to fill a shelf.' },
}));

// ── The map: rooms of short walls, tokens of SRD creatures ──
const { maps } = await call('GET', `${C}/maps`);
let map = maps.find((m) => m.name === NAME);
if (!map) {
  const { asset } = await call('POST', '/api/assets/upload', {
    multipart: { type: 'MAP', scope: 'CAMPAIGN', campaignId: campaign.id, name: 'speed-map', file: { name: 'speed-map.png', mimeType: 'image/png', buffer: greyPng(WIDTH * GRID, HEIGHT * GRID) } },
  });
  map = (await call('POST', `${C}/maps`, { data: { name: NAME, imageUrl: asset.id, width: WIDTH, height: HEIGHT, gridSize: GRID } })).map;
}
const full = (await call('GET', `${C}/maps/${map.id}`)).map;
if ((full.wallSegments?.length ?? 0) < WALLS) {
  // Along the grid's lines, every third one left open: a maze of rooms.
  const segments = [];
  for (let y = 2; y < HEIGHT && segments.length < WALLS; y += 2) {
    for (let x = 0; x < WIDTH && segments.length < WALLS; x += 1) {
      if ((x + y) % 3 !== 0) segments.push({ x1: x * GRID, y1: y * GRID, x2: (x + 1) * GRID, y2: y * GRID, type: 'wall' });
      if (x % 4 === 0 && y % 4 !== 0) segments.push({ x1: x * GRID, y1: y * GRID, x2: x * GRID, y2: (y + 1) * GRID, type: 'wall' });
    }
  }
  for (let i = 0; segments.length < WALLS; i++) {
    const [x, y] = [(i * 7) % (WIDTH - 1), 1 + 2 * (i % (HEIGHT / 2 - 1))];
    segments.push({ x1: x * GRID, y1: y * GRID, x2: x * GRID + GRID / 2, y2: y * GRID + GRID / 2, type: 'wall' });
  }
  await call('POST', `${C}/maps/${map.id}/walls/batch`, { data: { segments: segments.slice(0, WALLS - (full.wallSegments?.length ?? 0)) } });
}
const srd = creatures.filter((c) => c.source === 'srd');
for (const i of count(TOKENS - full.tokens.length)) {
  const of = srd[(i * 13) % srd.length];
  await call('POST', `${C}/maps/${map.id}/tokens`, {
    data: {
      name: `${of.name} ${i}`, type: 'npc', disposition: 'hostile', position: { x: 2 + (i % 10) * 5, y: 3 + Math.floor(i / 10) * 8 }, size: { width: 1, height: 1 },
      visible: true, creatureTemplateId: of.id, statBlock: of.statBlock, hp: { current: 20, max: 30, temp: 0 },
    },
  });
}
await call('PUT', `${C}/maps/${map.id}/set-current`);

// ── A level 10 wizard with every SRD wizard spell up to level 5 in the book ──
const { characters } = await call('GET', '/api/characters');
if (!characters.some((c) => c.name === 'Speed wizard')) {
  const { character } = JSON.parse(fs.readFileSync(new URL('../../Examples/5e_character.json', import.meta.url), 'utf8'));
  const { spells } = await call('GET', `${C}/spells`);
  const known = spells.filter((s) => s.classes?.some((c) => /wizard/i.test(c)) && s.level >= 1 && s.level <= 5);
  const slots = Object.fromEntries([4, 3, 3, 3, 2, 0, 0, 0, 0].map((total, i) => [i + 1, { total, expended: 0 }]));
  const data = {
    ...character.data, characterName: 'Speed wizard', level: 10, proficiencyBonus: 4, experiencePoints: 64000, hp: { maximum: 52, current: 50, temporary: 0 },
    hitDice: [{ class: 'Wizard', die: 'd6', maximum: 10, remaining: 10 }],
    inventory: [...character.data.inventory, ...items.slice(0, 40).map((it) => ({ ...character.data.inventory[0], name: it.name }))],
    spellcasting: { ...character.data.spellcasting, slots, spells: known.map((s, i) => ({ level: s.level, name: s.name, prepared: i % 4 === 0, ritual: s.ritual, concentration: s.concentration })) },
  };
  await call('POST', '/api/characters', { data: { name: 'Speed wizard', gameSystem: 'FIFTH_EDITION', campaignId: campaign.id, data } });
}

// ── The log: messages and rolls in turn ──
const KINDS = [
  { expression: '1d20+7', characterName: 'Speed wizard', kind: 'attack', label: 'Fire Bolt', purpose: 'Fire Bolt Attack' },
  { expression: '8d6', characterName: 'Speed wizard', kind: 'damage', label: 'Fireball', purpose: 'Fireball Damage' },
  { expression: '1d20+3', characterName: 'Speed wizard', kind: 'save', label: 'Wisdom', purpose: 'Wisdom Saving Throw' },
];
const notes = (await call('GET', `${C}/notes`)).notes.length;
for (const i of count(20 - notes)) await call('POST', `${C}/notes`, { data: { title: `Speed note ${i}`, content: '## A heading\n\n- One thing.\n- Another thing.\n' } });
const { rolls } = await call('GET', `${C}/dice-rolls?limit=100`);
if (rolls.length < 100) {
  for (const i of count(LOG)) {
    if (i % 5 === 0) await call('POST', `${C}/messages`, { data: { content: `Speed: message ${i}, long enough to take a second line in the panel's width.` } });
    else await call('POST', `${C}/dice-rolls`, { data: KINDS[i % KINDS.length] });
  }
}
await ctx.dispose();
console.log('done');
