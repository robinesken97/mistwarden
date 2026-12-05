// Added for Mistwarden on 2026-12-04.
/**
 * UI fixtures: fills a test campaign so the side panels have something to
 * lay out before a screenshot or a geometry sweep (scripts/geometry-sweep.mjs).
 *
 *   node scripts/seed-ui-fixtures.mjs --base http://localhost:3160 \
 *     --creds creds.json --campaign <id>
 *
 * --creds is the sweep's JSON file of `<role>Email` / `<role>Password` pairs;
 * it needs gm and one player (the first other role, e.g. ana). Only the API
 * is used, as those two members. It adds, each only once, so it can be run
 * again: two gallery pictures (drawn here) shown to that one player; tokens in
 * every roster group on the campaign's current map, long names and a hidden
 * one among them; chat messages and a whisper; a combat with combatants; GM
 * notes (one long) and a player's own note; three scenes (a blank one drawn
 * here, which offers Mapmaker; one with a long title) and a scene template;
 * two creatures, two token templates and a spell for the Library; a campaign
 * document with a long name; and dice rolls that stress the dice log
 * (a long roller name and purpose, many dice, a d20 crit and fumble, a
 * secret roll), and one roll of each kind the log colours: advantage,
 * disadvantage, a natural 20 and 1 on one d20, a d100, a long label, a hidden
 * token's secret roll, initiative, a hit die and a free roll of many terms. It never deletes or changes what is already there, and it
 * does not switch the current map.
 */

import { request } from '@playwright/test';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: { base: { type: 'string' }, creds: { type: 'string' }, campaign: { type: 'string' } },
});
if (!args.base || !args.creds || !args.campaign) {
  console.error('Usage: node scripts/seed-ui-fixtures.mjs --base <url> --creds <file.json> --campaign <id>');
  process.exit(2);
}
const creds = JSON.parse(fs.readFileSync(args.creds, 'utf8'));
const playerRole = Object.keys(creds).filter((k) => k.endsWith('Email')).map((k) => k.slice(0, -5)).find((r) => r !== 'gm');
if (!creds.gmEmail || !playerRole) throw new Error('--creds needs gm and one player');
const C = `/api/campaigns/${args.campaign}`;
/** The scene Mapmaker opens on; the geometry sweep looks for it by name. */
const BLANK_SCENE = 'Fixture: blank scene for Mapmaker';

/** A member's API session; every call throws on a refusal, naming it. */
async function signIn(role) {
  const ctx = await request.newContext({ baseURL: args.base });
  const r = await ctx.post('/api/auth/login', { data: { email: creds[`${role}Email`], password: creds[`${role}Password`] } });
  if (!r.ok()) throw new Error(`${role} sign-in: ${r.status()}`);
  const call = async (method, url, options = {}) => {
    for (let attempt = 0; ; attempt++) {
      const res = await ctx.fetch(url, { method, ...options });
      // The chat cooldown and the GM action limit: wait and try again.
      if ((res.status() === 429 || res.status() === 403) && attempt < 5 && method !== 'GET') {
        const text = await res.text();
        if (/cooldown|too many|wait/i.test(text)) { await new Promise((ok) => setTimeout(ok, 2000 * (attempt + 1))); continue; }
        throw new Error(`${method} ${url}: ${res.status()} ${text.slice(0, 200)}`);
      }
      if (!res.ok()) throw new Error(`${method} ${url}: ${res.status()} ${(await res.text()).slice(0, 200)}`);
      return res.json();
    }
  };
  return { ctx, call };
}

/** A small PNG drawn here (a two-colour gradient), so no picture file is needed. */
function gradientPng(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = 40 + (150 * x) / w; raw[o + 1] = 90 + (100 * y) / h; raw[o + 2] = 70;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, sum]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const gm = await signIn('gm');
const player = await signIn(playerRole);
const { campaign } = await gm.call('GET', C);
// The campaign's members carry no email: the player is who their own session says.
const me = await player.call('GET', '/api/auth/me');
const playerMember = campaign.memberships.find((m) => m.userId === (me.user ?? me).id);
if (!playerMember) throw new Error(`${playerRole} is not a member of the campaign`);
const mapId = campaign.currentMapId;
if (!mapId) throw new Error('The campaign has no current map');
const done = [];

// ── Gallery: two pictures shown to the one player (one has a long name) ──
const GALLERY = [['Fixture: the long-named sketch of the old watchtower ruins', 'fixture-sketch'], ['Fixture: ferry crossing', 'fixture-ferry']];
const { pictures } = await gm.call('GET', `${C}/gallery`);
for (const [name, file] of GALLERY) {
  if (pictures.some((p) => p.name === name)) continue;
  // The type first: the server reads the parts in order.
  const { asset } = await gm.call('POST', '/api/assets/upload', {
    multipart: { type: 'MAP', scope: 'CAMPAIGN', campaignId: args.campaign, name: file, tags: 'gallery', file: { name: `${file}.png`, mimeType: 'image/png', buffer: gradientPng(320, 240) } },
  });
  const { picture } = await gm.call('POST', `${C}/gallery`, { data: { assetId: asset.id, name, folder: 'Fixtures' } });
  await gm.call('PATCH', `${C}/gallery/${picture.id}`, { data: { shownToAll: false, shownTo: [playerMember.userId] } });
  done.push(`gallery picture ${name}`);
}

// ── Tokens: every roster group, long names, one hidden ──
const TOKENS = [
  { name: 'Fixture Ranger', type: 'player', disposition: 'friendly', hp: 18 },
  { name: 'Brother Aldwin of the Seventh Lantern, Keeper of Quiet Roads', type: 'player', disposition: 'friendly', hp: 22 },
  { name: 'Fixture Guard', type: 'npc', disposition: 'friendly', hp: 11 },
  { name: 'Captain Imelda Sorrowgate of the Harbour Watch', type: 'npc', disposition: 'friendly', hp: 30 },
  { name: 'Fixture Innkeeper', type: 'npc', disposition: 'neutral' },
  { name: 'Old Pell the Ferryman Who Remembers Every Crossing', type: 'npc', disposition: 'neutral', hp: 9 },
  { name: 'Fixture Bandit', type: 'npc', disposition: 'hostile', hp: 11 },
  { name: 'Fixture Lurker', type: 'npc', disposition: 'hostile', hp: 27, visible: false },
  { name: 'The Unspeakably Patient Thing Beneath the Well', type: 'npc', disposition: 'hostile', hp: 85, obscured: true },
  { name: 'Fixture Chest', type: 'object' },
  { name: 'Fixture Lever by the Rusted Portcullis', type: 'object' },
];
const { map } = await gm.call('GET', `${C}/maps/${mapId}`);
const taken = new Set(map.tokens.map((t) => `${t.position.x},${t.position.y}`));
const free = [];
for (let y = map.height - 2; y >= 1 && free.length < TOKENS.length; y--) {
  for (let x = Math.floor(map.width / 2); x < map.width - 1 && free.length < TOKENS.length; x++) if (!taken.has(`${x},${y}`)) free.push({ x, y });
}
const tokenIds = {};
for (const t of map.tokens) tokenIds[t.name] = t.id;
for (const [i, t] of TOKENS.entries()) {
  if (tokenIds[t.name]) continue;
  const { token } = await gm.call('POST', `${C}/maps/${mapId}/tokens`, {
    data: {
      name: t.name, type: t.type, disposition: t.type === 'object' ? undefined : t.disposition,
      position: free[i], size: { width: 1, height: 1 },
      visible: t.visible ?? true, obscured: t.obscured ?? false,
      hp: t.hp ? { current: Math.ceil(t.hp * 0.6), max: t.hp, temp: 0 } : undefined,
    },
  });
  tokenIds[t.name] = token.id;
  done.push(`token ${t.name}`);
}

// ── Combat: a few combatants with values, started ──
const { state } = await gm.call('GET', `${C}/initiative`);
if (!state.active && state.combatants.length === 0) {
  const fighters = [['Fixture Ranger', 17], ['Brother Aldwin of the Seventh Lantern, Keeper of Quiet Roads', 12], ['Fixture Bandit', 14], ['Fixture Lurker', 20], ['Captain Imelda Sorrowgate of the Harbour Watch', 9]];
  for (const [name, value] of fighters) {
    await gm.call('POST', `${C}/initiative/combatants`, { data: { tokenId: tokenIds[name], mapId } });
    await gm.call('PUT', `${C}/initiative/combatants/${tokenIds[name]}`, { data: { value } });
  }
  await gm.call('POST', `${C}/initiative/start`);
  done.push('combat');
}

// ── Chat: messages, one long, and a whisper to the player ──
const { messages } = await gm.call('GET', `${C}/messages`);
const CHAT = [
  { content: 'Fixture: welcome back, everyone. We pick up at the ferry crossing.' },
  { content: 'Fixture: a long message to see how the chat wraps it. The fog rolls in off the river, thick and grey, and the ferryman will not cast off until the bell on the far bank has rung three times; nobody has heard it ring since the flood.' },
  { content: 'Fixture: a whisper only you can read.', recipientId: playerMember.userId },
];
for (const m of CHAT) {
  if (messages.some((x) => x.content === m.content)) continue;
  await gm.call('POST', `${C}/messages`, { data: m });
  done.push('chat message');
}

// ── Notes: the GM's own and the player's own ──
const GM_NOTE = 'Fixture: GM prep for the ferry crossing';
if (!(await gm.call('GET', `${C}/notes`)).notes.some((n) => n.title === GM_NOTE)) {
  await gm.call('POST', `${C}/notes`, { data: { title: GM_NOTE, content: '## Secrets\n\n- The bell was stolen.\n- The ferryman knows who took it.' } });
  done.push('GM note');
}
const LONG_NOTE = 'Fixture: everything the ferryman said about the bell, the flood and the lantern-keeper, in order';
if (!(await gm.call('GET', `${C}/notes`)).notes.some((n) => n.title === LONG_NOTE)) {
  await gm.call('POST', `${C}/notes`, { data: { title: LONG_NOTE, content: `## The bell\n\n${'The bell hung in the tower until the spring flood took the lower galleries. '.repeat(6)}\n\n## The lantern-keeper\n\n- Lights the lamps at dusk.\n- Has not been seen since the flood.\n- Kept a ledger of every crossing.\n` } });
  done.push('long GM note');
}
const PLAYER_NOTE = 'Fixture: what my character remembers';
if (!(await player.call('GET', `${C}/notes`)).notes.some((n) => n.title === PLAYER_NOTE)) {
  await player.call('POST', `${C}/notes`, { data: { title: PLAYER_NOTE, content: 'The ferryman owes us a favour.' } });
  done.push('player note');
}

// ── Scenes: a blank one Mapmaker opens on, a long title, a template ──
// None is made active: the table stays on its map. The blank scene's picture
// is tagged as one drawn here (constants/assetLimits.ts DRAWN_MAP_TAG), which
// is what offers Mapmaker on it.
const { maps } = await gm.call('GET', `${C}/maps`);
const upload = async (name, buffer, tags) => (await gm.call('POST', '/api/assets/upload', {
  multipart: { type: 'MAP', scope: 'CAMPAIGN', campaignId: args.campaign, name, tags, file: { name: `${name}.png`, mimeType: 'image/png', buffer } },
})).asset;
const SCENES = [
  { name: BLANK_SCENE, width: 24, height: 18, drawn: true },
  { name: 'The Lantern-Keeper\u2019s Flooded Undercroft \u2013 Lower Galleries', width: 30, height: 20 },
  { name: 'Fixture: ferry landing', width: 20, height: 14 },
  // Enough scenes that the list scrolls, to show where Templates sits after it.
  { name: 'Fixture: salt marsh causeway', width: 20, height: 14 },
  { name: 'Fixture: night market under the bridge', width: 20, height: 14 },
  { name: 'Fixture: bell tower, upper floor', width: 20, height: 14 },
];
const sceneIds = {};
for (const m of maps) sceneIds[m.name] = m.id;
for (const s of SCENES) {
  if (sceneIds[s.name]) continue;
  const asset = s.drawn
    ? await upload('Drawn map', gradientPng(s.width, s.height), 'mistwarden-drawn-map')
    : await upload('fixture-scene', gradientPng(s.width * 10, s.height * 10), 'fixture');
  const { map: made } = await gm.call('POST', `${C}/maps`, {
    data: { name: s.name, imageUrl: asset.id, width: s.width, height: s.height, gridSize: s.drawn ? 1 : 10, ...(s.drawn ? { drawnBackground: '#e8dcc0' } : {}) },
  });
  sceneIds[s.name] = made.id;
  done.push(`scene ${s.name}`);
}
const TEMPLATE = 'Fixture template: the moss-choked watch post on the ferry road';
if (!maps.some((m) => m.isTemplate && m.name === TEMPLATE)) {
  await gm.call('POST', `${C}/maps/${sceneIds['Fixture: ferry landing']}/save-as-template`, { data: { name: TEMPLATE } });
  done.push('scene template');
}

// ── Library: creatures, token templates and a spell, one long name each ──
const { creatures } = await gm.call('GET', `${C}/creatures`);
for (const name of ['Fixture Ferry Rat', 'Fixture: the marsh wight of the drowned bell tower']) {
  if (creatures.some((c) => c.name === name)) continue;
  await gm.call('POST', `${C}/creatures`, { data: { name, statBlock: { ac: 12, speed: '30 ft.', abilities: { str: 8, dex: 14, con: 11, int: 6, wis: 10, cha: 4 } } } });
  done.push(`creature ${name}`);
}
const tokenTemplates = await gm.call('GET', `${C}/token-templates`);
const tokenTemplateList = Array.isArray(tokenTemplates) ? tokenTemplates : tokenTemplates.templates ?? [];
for (const name of ['Fixture Lantern Post', 'Fixture: the long rope bridge over the drowned mill race']) {
  if (tokenTemplateList.some((t) => t.name === name)) continue;
  await gm.call('POST', `${C}/token-templates`, { data: { name } });
  done.push(`token template ${name}`);
}
const { spells = [] } = await gm.call('GET', `${C}/spells`);
const SPELL = 'Fixture: the lantern-keeper\u2019s drifting ward';
if (!spells.some((s) => s.name === SPELL)) {
  await gm.call('POST', `${C}/spells`, { data: { name: SPELL, level: 2 } });
  done.push('spell');
}

// ── Documents: one the campaign owns, with a long name, for the Documents tab ──
const DOCUMENT = 'Fixture: the ferryman\u2019s ledger of every crossing since the spring flood';
if (!(await gm.call('GET', `${C}/documents`)).documents.some((d) => d.name === DOCUMENT)) {
  await gm.call('POST', '/api/assets/documents', { data: { name: DOCUMENT, format: 'md', content: '# Crossings\n\n- Spring: the bell taken.\n- Summer: the lantern-keeper gone.\n', scope: 'CAMPAIGN', campaignId: args.campaign } });
  done.push('document');
}

// ── Dice: rolls that stress the dice log ──
const { rolls } = await gm.call('GET', `${C}/dice-rolls?limit=100`);
const rolled = (purpose) => rolls.filter((r) => r.purpose === purpose);
const roll = (body) => gm.call('POST', `${C}/dice-rolls`, { data: body });
const LONG = { expression: '1d20+7', characterName: 'Brother Aldwin of the Seventh Lantern, Keeper of Quiet Roads', purpose: 'Fixture: Wisdom saving throw against the whispering fog that rolls in off the river at dusk' };
if (!rolled(LONG.purpose).length) { await roll(LONG); done.push('long roll'); }
const MANY = { expression: '10d6+4d8+3', characterName: 'Fixture Ranger', purpose: 'Fixture: fireball and a volley' };
if (!rolled(MANY.purpose).length) { await roll(MANY); done.push('many dice'); }
const SECRET = { expression: '1d20+3', purpose: 'Fixture: secret perception check', secret: true };
if (!rolled(SECRET.purpose).length) { await roll(SECRET); done.push('secret roll'); }
// A crit and a fumble: one d20 kept of many, rolled again until it lands
// (each try is about 80 % likely; the misses stay in the log under the same purpose).
const keptD20 = (r) => (r.breakdown?.rolls ?? r.result?.breakdown?.rolls ?? r.rolls ?? []).filter((g) => g.sides === 20).map((g) => g.kept ?? g.results).find((k) => k?.length === 1)?.[0];
for (const [purpose, expression, want] of [['Fixture: attack (a natural 20)', '30d20kh1+5', 20], ['Fixture: attack (a natural 1)', '30d20kl1+5', 1]]) {
  if (rolled(purpose).some((r) => keptD20(r) === want)) continue;
  for (let tries = 0; tries < 10; tries++) {
    const { roll: r } = await roll({ expression, characterName: 'Fixture Bandit', purpose });
    if (keptD20(r) === want) { done.push(`d20 ${want}`); break; }
    if (keptD20(r) === undefined) throw new Error(`Cannot read the kept d20 of a roll: ${JSON.stringify(r).slice(0, 300)}`);
  }
}

// One roll per kind, as the sheets send them (kind and label beside the purpose).
// `want` rolls one d20 again until it lands (about 1 in 20 a try; the misses stay in the log).
const lurker = tokenIds['Fixture Lurker'];
const KINDS = [
  { expression: '2d20kh1+5', characterName: 'Fixture Ranger', kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack (Advantage)' },
  { expression: '2d20kl1+3', characterName: 'Fixture Guard', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Saving Throw (Disadvantage)' },
  { expression: '1d20+4', characterName: 'Fixture Ranger', kind: 'check', label: 'Perception', purpose: 'Perception Check', want: 20 },
  { expression: '8d6+5', characterName: 'Fixture Ranger', kind: 'damage', label: 'Fireball', purpose: 'Fireball Damage' },
  { expression: '1d20+6', characterName: 'Fixture Guard', kind: 'attack', label: 'Shortbow', purpose: 'Shortbow Attack', want: 20 },
  { expression: '1d20+1', kind: 'save', label: 'Wisdom', purpose: 'Wisdom Saving Throw', tokenId: lurker, mapId, want: 1 },
  { expression: '1d100', characterName: 'Old Pell the Ferryman Who Remembers Every Crossing', kind: 'check', label: 'Climb · target 45 %', purpose: 'Climb — target: 45%' },
  { expression: '2d20kh1+7', characterName: 'Fixture Ranger', kind: 'attack', label: 'Flame-tongued Longsword (Two-handed, versatile)', purpose: 'Flame-tongued Longsword (Two-handed, versatile) Attack (Advantage)' },
  { expression: '1d20+2', characterName: 'Fixture Bandit', kind: 'initiative', label: 'Fixture Bandit', purpose: 'Fixture Bandit Initiative' },
  { expression: '1d10+2', characterName: 'Fixture Guard', kind: 'hitdie', label: 'Fighter', purpose: 'Spend a Hit Die (Fighter)' },
  { expression: '2d6+1d4+2', characterName: null, purpose: 'Free roll' },
];
for (const { want, ...body } of KINDS) {
  if (rolled(body.purpose).some((r) => want === undefined || keptD20(r) === want)) continue;
  for (let tries = 0; tries < (want ? 40 : 1); tries++) {
    const { roll: r } = await roll(body);
    if (want === undefined || keptD20(r) === want) { done.push(`${body.kind ?? 'free'} ${body.label ?? body.purpose}`); break; }
  }
}

console.log(done.length ? `Added: ${done.join(', ')}` : 'Nothing to add: the fixtures are there.');
await gm.ctx.dispose();
await player.ctx.dispose();
