// Added for Mistwarden on 2027-01-02.
/**
 * Reads everything a filled instance holds (fill.mjs) as each of its people, for the update check (run.sh): every GET route of
 * the route inventory with the ids the database holds, and the live state of every campaign. Ends with 1 where the server
 * answers an error of its own, or the DM cannot read what is theirs.
 *
 *   DATABASE_URL=... node scripts/update-check/read.mjs <base url> <state.json>
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const [base, stateFile] = process.argv.slice(2);
const { password } = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const { routes } = JSON.parse(fs.readFileSync(new URL('../../src/__tests__/helpers/routeInventory.expected.json', import.meta.url), 'utf8'));
const db = new (require('pg').Client)({ connectionString: process.env.DATABASE_URL });
await db.connect();
const q = async (sql, args) => (await db.query(sql, args)).rows;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** What stands for the last `:id` of a route, by what the path says before it. */
const TABLES = [
  ['/maps/:id', 'Map', true], ['/notes/:noteId', 'PersonalNote', true], ['/macros/:macroId', 'DiceMacro', true], ['/creatures/:creatureId', 'CreatureTemplate', true],
  ['/token-templates/:id', 'TokenTemplate', true], ['/campaigns/:campaignId/spells/:spellId', 'SpellTemplate', true], ['/campaigns/:campaignId/items/:itemId', 'ItemTemplate', true],
  ['/campaigns/:campaignId/classes/:classId', 'ClassTemplate', true], ['/characters/:characterId', 'Character', true],
  ['/characters/:id', 'Character'], ['/character-templates/:id', 'CharacterTemplate'], ['/spells/:spellId', 'SpellTemplate'], ['/items/:itemId', 'ItemTemplate'], ['/classes/:classId', 'ClassTemplate'],
  ['/users/:id', 'User'], ['/avatars/:userId', 'User'], ['/assets/', 'Asset'],
];
/** Left out: what starts work of its own, and what needs something the filling does not make. */
const SKIP = /import-zip|backups|campaigns\/left\/:campaignId|templates\/:gameSystem|ai\/player-help/;

/** Refused for a hex scene, and for a sheet that is no 5E one. */
const NOT_FOR_ALL = /export-uvtt|item-secrets/;

const campaigns = await q('SELECT id, "ownerId" FROM "Campaign"');
let asked = 0, wrong = 0;
const answers = new Map();
for (const { email, id: userId } of await q('SELECT id, email FROM "User" ORDER BY email')) {
  let cookie = '';
  const get = async (url, route, mine) => {
    asked++;
    const res = await fetch(base + url, { headers: { cookie } });
    const body = Buffer.from(await res.arrayBuffer());
    answers.set(res.status, (answers.get(res.status) ?? 0) + 1);
    if (res.status >= 500 || (mine && res.status >= 400 && !NOT_FOR_ALL.test(route))) { wrong++; console.log(`! ${email} ${url}: ${res.status} ${body.toString('utf8').slice(0, 200)}`); }
  };
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const own = campaigns.filter((c) => c.ownerId === userId).map((c) => c.id);
  for (const { path: route, method } of routes) {
    if (method !== 'GET' || SKIP.test(route)) continue;
    const inCampaign = route.includes(':campaignId');
    for (const campaignId of inCampaign ? campaigns.map((c) => c.id) : [null]) {
      const path = route.replace(':campaignId', campaignId).replace(':source/:key', 'custom:house/weather');
      const mine = email.startsWith('admin') ? /\/api\/(admin|users)/.test(route) : !!campaignId && own.includes(campaignId);
      if (!path.includes(':') || !/:\w*id\b/i.test(path)) { await get(path, route, mine && !/library-tables\/|notes\/download/.test(route)); continue; }
      const at = TABLES.find(([part, , scoped]) => route.includes(part) && !!scoped === !!campaignId);
      if (!at) { console.log(`  not read: ${route}`); continue; }
      const kind = /assets\/(maps|tokens|audio|documents)\//.exec(route)?.[1];
      const where = at[1] === 'PersonalNote' || at[1] === 'DiceMacro' ? `"campaignId" = '${campaignId}' AND "userId" = '${userId}'` : campaignId ? `"campaignId" = '${campaignId}'` : kind ? `type = '${kind === 'audio' ? 'AUDIO' : kind.slice(0, -1).toUpperCase()}'` : 'true';
      for (const { id } of await q(`SELECT id FROM "${at[1]}" WHERE ${where} ORDER BY id LIMIT 40`)) await get(path.replace(/:\w+/, id), route, mine);
    }
  }
  // At the table: every state a page asks for as it opens.
  const member = await q('SELECT "campaignId" FROM "CampaignMembership" WHERE "userId" = $1', [userId]);
  for (const { campaignId } of member) {
    const socket = io(base, { extraHeaders: { cookie }, transports: ['websocket'], forceNew: true });
    const heard = new Set();
    socket.onAny((event, data) => { heard.add(event); if (event === 'error') { wrong++; console.log(`! ${email} at ${campaignId}: ${JSON.stringify(data)}`); } });
    await new Promise((ok) => socket.on('connect', ok));
    for (let n = 0; n < 50 && !heard.has('authenticated'); n++) { if (n % 20 === 0) socket.emit('authenticate', { campaignId }); await pause(50); }
    const scene = await q('SELECT m.id FROM "Map" m JOIN "Campaign" c ON c."currentMapId" = m.id WHERE c.id = $1', [campaignId]);
    for (const event of ['initiative.request_state', 'effects.request_state', 'reactions.request_state', 'atmosphere.state.request', 'presence.request']) socket.emit(event, {});
    for (const { id: mapId } of scene) for (const event of ['areas:request', 'drawings:request', 'walls:request', 'lights:request', 'fog:request_state', 'exploration:request', 'weather:request']) socket.emit(event, { mapId });
    await pause(400);
    for (const event of ['initiative.state', 'effects.state', ...(scene.length ? ['areas:state', 'drawings:state'] : [])]) if (!heard.has(event)) { wrong++; console.log(`! ${email} at ${campaignId}: no ${event}`); }
    socket.close();
  }
}
await db.end();
console.log(`${asked} reads: ${[...answers].map(([s, n]) => `${s} ${n}x`).join(', ')}. ${wrong} wrong.`);
process.exit(wrong ? 1 : 0);
