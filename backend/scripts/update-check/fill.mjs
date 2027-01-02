// Added for Mistwarden on 2027-01-02.
/**
 * Fills a running, empty instance through its own HTTP and live API with a campaign of every kind of thing, for the
 * update check (run.sh). Works against any version since 2.0.0: what a version refuses is printed and left out.
 *
 *   node scripts/update-check/fill.mjs <base url> <Examples folder> <state.json>
 *
 * The state file gets the accounts and ids the later steps sign in with. Throw-away instances only.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { io } = createRequire(import.meta.url)('socket.io-client');
const sharp = createRequire(import.meta.url)('sharp');
const [base, examples, stateFile] = process.argv.slice(2);
const PASSWORD = 'Throw-Away-Pass1!';
const refused = { push(line) { console.log(`refused: ${line}`); } };

/** A member: signed-in requests, and a live connection to a campaign. */
class Member {
  constructor(name) { this.name = name; this.email = `${name}@test.invalid`; this.cookie = ''; }
  async call(method, url, body, { form, soft } = {}) {
    const headers = { cookie: this.cookie };
    if (body && !form) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}/api${url}`, { method, headers, body: form ? body : body && JSON.stringify(body) });
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0]);
    if (set.length) this.cookie = set.join('; ');
    const text = await res.text();
    if (!res.ok) {
      const line = `${method} ${url}: ${res.status} ${text.slice(0, 220)}`;
      if (!soft) throw new Error(line);
      refused.push(line);
      return null;
    }
    return text ? JSON.parse(text) : {};
  }
  post(url, body) { return this.call('POST', url, body); }
  put(url, body) { return this.call('PUT', url, body); }
  patch(url, body) { return this.call('PATCH', url, body); }
  /** The same, where a refusal is noted and the filling goes on. */
  try(method, url, body) { return this.call(method, url, body, { soft: true }); }
  async signIn(password = PASSWORD) { await this.post('/auth/login', { email: this.email, password }); this.id = (await this.call('GET', '/auth/me')).user?.id; }
  async upload(fields, file, name, type) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([file], { type }), name);
    return (await this.call('POST', '/assets/upload', form, { form: true })).asset;
  }
  async join(campaignId) {
    this.socket = io(base, { extraHeaders: { cookie: this.cookie }, transports: ['websocket'] });
    this.heard = [];
    this.socket.onAny((event, data) => { this.heard.push([event, data]); if (/error|refused/i.test(event)) refused.push(`${this.name} heard ${event}: ${JSON.stringify(data).slice(0, 200)}`); });
    await new Promise((ok, no) => { this.socket.on('connect', ok); this.socket.on('connect_error', no); });
    for (let n = 0; n < 20 && !this.last('authenticated'); n++) { if (n % 5 === 0) this.socket.emit('authenticate', { campaignId }); await pause(200); }
    if (!this.last('authenticated')) throw new Error(`${this.name} could not join the table`);
  }
  async emit(event, data, ms = 250) { this.socket.emit(event, data); await pause(ms); }
  last(event) { return this.heard.findLast(([e]) => e === event)?.[1]; }
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const picture = (r, g, b, w = 1000, h = 800) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
/** A second of silence, a valid WAV. */
function silence() {
  const data = Buffer.alloc(8000, 128); const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(8000, 24); h.writeUInt32LE(8000, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const example = (file) => JSON.parse(fs.readFileSync(path.join(examples, file), 'utf8')).character;

// ── The server and its people ──
const admin = new Member('admin'), dm = new Member('dm'), ana = new Member('ana'), ben = new Member('ben'), cy = new Member('cy');
await admin.post('/setup/init', { setupToken: 'throwaway-token', email: admin.email, password: PASSWORD, displayName: 'Admin', instanceName: 'Update check', allowRegistration: true, requireAdminApproval: false });
await admin.signIn();
for (const m of [dm, ana, ben, cy]) {
  const { temporaryPassword } = await admin.post('/admin/users', { email: m.email, displayName: m.name, platformRole: 'USER' });
  await m.signIn(temporaryPassword);
  await m.post('/auth/change-password', { currentPassword: temporaryPassword, newPassword: PASSWORD });
  await m.signIn();
}
await admin.try('PUT', '/admin/settings', { instanceName: 'The long table', timezone: 'Europe/Berlin', allowRegistration: false });
await admin.try('PUT', '/admin/library-tables', { sourceTag: 'house', edition: '2014', tables: [{ key: 'weather', name: 'Weather', die: '1d6', rows: [{ from: 1, to: 3, text: 'Dry' }, { from: 4, to: 6, text: 'Rain' }] }] });
const levels = Array.from({ length: 20 }, (_, i) => i + 1);
await admin.try('PUT', '/admin/encounter-table', { steps: ['One', 'Two', 'Three', 'Four'], thresholds: levels.map((l) => [l * 10, l * 20, l * 30, l * 40]), factors: [1, 2], counts: [{ from: 1, to: 2, rung: 0 }, { from: 3, to: null, rung: 1 }] });
await admin.try('PUT', '/admin/feature-mappings', { kind: 'class', owner: 'fighter', name: 'Second Wind', mapping: { uses: { max: 1, recharge: 'short' } } });
await admin.try('PUT', '/users/' + admin.id + '/preferences', { fontId: 'default' });
await ana.upload({ type: 'AVATAR', scope: 'USER' }, await picture(90, 60, 30, 128, 128), 'ana.png', 'image/png').catch((e) => refused.push(e.message));

// The SRD library arrives by itself after the setup; wait until it stands still.
for (let last = -1, n = 0; n !== last; ) { last = n; await pause(2500); n = JSON.stringify(await admin.call('GET', '/spells?limit=1000').catch(() => '')).length; }
await admin.try('POST', '/spells', { name: 'House Spark', gameSystem: 'FIFTH_EDITION', level: 1, school: 'Evocation', castingTime: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', description: 'A spark deals 1d8 lightning damage.', classes: ['Wizard'] });
await admin.try('POST', '/items', { name: 'House Lantern', gameSystem: 'FIFTH_EDITION', kind: 'gear', description: 'A lantern of this server.' });
await admin.try('POST', '/spells/import-markdown', { sourceTag: 'house-book', name: 'House book', edition: '2014', markdown: '#### Ember Ring\n*2nd-level evocation*\n\n**Casting Time:** 1 action\n**Range:** Self\n**Components:** V, S\n**Duration:** Instantaneous\n\nA ring of embers deals 2d6 fire damage.\n' });
await admin.try('POST', '/creatures/import-markdown', { sourceTag: 'house-book', name: 'House book', edition: '2014', markdown: '## Marsh Walker\n*Medium beast, unaligned*\n\n**Armor Class** 12\n**Hit Points** 11 (2d8 + 2)\n**Speed** 30 ft.\n\n| STR | DEX | CON | INT | WIS | CHA |\n|---|---|---|---|---|---|\n| 12 (+1) | 14 (+2) | 12 (+1) | 3 (-4) | 10 (+0) | 5 (-3) |\n\n**Senses** passive Perception 10\n**Languages** -\n**Challenge** 1/4 (50 XP)\n\n### Actions\n***Bite.*** *Melee Weapon Attack:* +3 to hit, reach 5 ft., one target. *Hit:* 4 (1d6 + 1) piercing damage.\n' });

// ── A campaign of each system, the first of them with everything ──
const mk = async (name, gameSystem, extra = {}) => (await dm.post('/campaigns', { name, gameSystem, description: `${name}, for the update`, ...extra })).campaign;
const camp = await mk('The Drowned Bell', 'FIFTH_EDITION');
const others = [await mk('Fantasy table', 'FANTASY_D20'), await mk('Horror table', 'HORROR_D100'), await mk('No system', null)];
const C = `/campaigns/${camp.id}`;
for (const m of [ana, ben]) {
  await dm.post(`${C}/invite`, { userId: m.id });
  const list = await m.call('GET', '/invitations');
  await m.post(`/invitations/${(list.invitations ?? list)[0].id}/accept`);
  await pause(20);
}
await dm.try('POST', `${C}/invite`, { userId: cy.id }); // stays open
await dm.try('POST', `/campaigns/${others[0].id}/invite`, { userId: cy.id });
const declined = await cy.call('GET', '/invitations');
await cy.try('POST', `/invitations/${(declined.invitations ?? declined).find((i) => (i.campaign?.id ?? i.campaignId) === others[0].id)?.id}/decline`);
if ((await dm.call('GET', `${C}/invite-link`).catch(() => null))) { // since 2.0.0: a link, and a member taken out
  await dm.try('POST', `${C}/invite-link`, { expiresInDays: 30, maxUses: 5 });
  await dm.try('POST', `/campaigns/${others[1].id}/invite`, { userId: ben.id });
  const open = await ben.call('GET', '/invitations');
  await ben.try('POST', `/invitations/${(open.invitations ?? open)[0]?.id}/accept`);
  await dm.try('DELETE', `/campaigns/${others[1].id}/members/${ben.id}`);
}
await dm.try('PUT', C, { playersMayDraw: true, endSessionAfterHours: 48, chatCooldownEnabled: true, chatCooldownSeconds: 1, trackEncumbrance: true, requireLevelUpApproval: true, optionalRules: { flanking: true }, automation: { effects: 'auto', deathSaves: 'suggest' }, rules: { freeWeaponChanges: 2 }, spiritLayerEnabled: true, playersMayUseAi: false });

const upload = (type, name, buf, mime, campaignId = camp.id) => dm.upload({ type, scope: 'CAMPAIGN', campaignId, name }, buf, name, mime);
const mapPic = await upload('MAP', 'cellar.png', await picture(60, 80, 60), 'image/png');
const spiritPic = await upload('MAP', 'spirit.png', await picture(40, 40, 90), 'image/png');
const tokenPic = await upload('TOKEN', 'guard.png', await picture(160, 60, 60, 200, 200), 'image/png');
const song = await upload('AUDIO', 'rain.wav', silence(), 'audio/wav');
await dm.try('PATCH', `/assets/${tokenPic.id}/framing`, { focusX: 0.4, focusY: 0.3, zoom: 1.4 });
const personal = await ana.upload({ type: 'TOKEN', scope: 'USER', name: 'mine' }, await picture(20, 120, 160, 200, 200), 'mine.png', 'image/png');

// ── Characters of every system ──
const sheets = {};
const makeCharacter = async (owner, file, campaignId, key) => {
  const c = example(file);
  const made = await owner.try('POST', '/characters', { name: c.name, gameSystem: c.gameSystem, data: c.data, campaignId });
  if (made) sheets[key] = (made.character ?? made).id;
};
await makeCharacter(ana, '5e_character.json', camp.id, 'ana5e');
await makeCharacter(ben, '5e_character.json', camp.id, 'ben5e');
await makeCharacter(dm, '5e_character_minimal.json', camp.id, 'npc5e');
await makeCharacter(ana, '5e_character.json', null, 'loose');
for (const [i, f] of [[0, 'fantasy_d20_character.json'], [0, 'fantasy_d20_character_minimal.json'], [1, 'horror_d100_character.json'], [1, 'horror_d100_character_minimal.json']]) await makeCharacter(dm, f, others[i].id, f);
await ana.try('POST', '/character-templates', { name: 'My start', description: 'A beginning', gameSystem: 'FIFTH_EDITION', data: example('5e_character_minimal.json').data });
await dm.try('PUT', `${C}/characters/${sheets.ana5e}/level-up-approval`, { approved: true });
await dm.try('PUT', `${C}/characters/${sheets.ben5e}/stand-in`, { userId: ana.id, until: 'manual' });

// ── Scenes ──
const scene = async (name, extra) => (await dm.post(`${C}/maps`, { name, width: 20, height: 16, gridSize: 50, imageUrl: `/api/assets/maps/${mapPic.id}`, ...extra })).map;
const cellar = await scene('The cellar', { folder: 'Under town', spiritLayerUrl: `/api/assets/maps/${spiritPic.id}` });
const wilds = await scene('The wilds', { gridType: 'hexPointy' });
const M = `${C}/maps/${cellar.id}`;
await dm.try('PUT', M, { folder: 'Under town', nightImageUrl: `/api/assets/maps/${spiritPic.id}`, feetPerSquare: 5, difficultCells: [{ x: 3, y: 3 }, { x: 3, y: 4 }], globalIllumination: true, explorationEnabled: true, fogEnabled: true, sceneConditions: [{ id: 'damp', label: 'Damp', shown: true, effects: [] }] });
await dm.try('PUT', `${M}/lighting`, { enabled: true });
await dm.try('PUT', `${M}/set-current`);
await dm.try('POST', `${M}/walls`, { x1: 100, y1: 100, x2: 400, y2: 100, type: 'wall' });
const door = await dm.try('POST', `${M}/walls`, { x1: 400, y1: 100, x2: 450, y2: 100, type: 'door-closed', lockDc: 15 });
await dm.try('POST', `${M}/lights`, { x: 300, y: 300, dimRadius: 8, brightRadius: 4, color: '#ffcc88', enabled: true });
await dm.try('POST', `${M}/fog/operation`, { op: 'reveal', cells: [1, 2, 3, 21, 22, 23] });
const token = async (body) => (await dm.try('POST', `${M}/tokens`, { size: { width: 1, height: 1 }, type: 'npc', disposition: 'hostile', ...body }))?.token;
const tAna = await token({ name: 'Elara', type: 'player', disposition: 'friendly', position: { x: 3, y: 5 }, characterId: sheets.ana5e, controlledBy: ana.id });
const tBen = await token({ name: 'Ben', type: 'player', disposition: 'friendly', position: { x: 4, y: 5 }, characterId: sheets.ben5e, controlledBy: ben.id });
const creatures = (await dm.call('GET', `${C}/creatures?search=goblin&limit=5`));
const goblin = (creatures.creatures ?? []).find((c) => c.name === 'Goblin');
const tGob = await token({ name: 'Goblin', position: { x: 5, y: 5 }, hp: { current: 7, max: 7, temp: 2 }, imageUrl: `/api/assets/tokens/${tokenPic.id}`, ...(goblin && { creatureTemplateId: goblin.id, statBlock: goblin.statBlock }) });
await token({ name: 'Lurker', position: { x: 9, y: 9 }, hp: { current: 20, max: 20, temp: 0 }, visible: false });
await token({ name: 'Chest', type: 'object', disposition: undefined, position: { x: 8, y: 2 } });
await dm.try('POST', `${C}/maps/${wilds.id}/save-as-template`, { name: 'Wild template' });

// ── Words, pictures, sound ──
await dm.try('POST', `${C}/notes`, { title: 'The plan', content: 'The bell rings **twice**.', folder: 'Plot' });
await ana.try('POST', `${C}/notes`, { title: 'Suspects', content: '- The ferryman' });
await dm.try('PUT', `${C}/notes/folders`, { folders: ['Plot'] });
await ana.try('POST', `${C}/macros`, { name: 'Sneak', expression: '1d20+7', purpose: 'Stealth' });
const doc = await dm.try('POST', '/assets/documents', { name: 'Letter', format: 'md', content: `# A letter\n\nCome alone.\n\n![A map](/api/assets/maps/${mapPic.id})`, scope: 'USER' });
if (doc) { const id = (doc.asset ?? doc.document ?? doc).id; await dm.try('POST', `${C}/documents`, { assetId: id, visibility: 'all' }); await dm.try('PATCH', `${C}/documents/${id}`, { shownTo: [ana.id] }); }
const pic = await dm.try('POST', `${C}/gallery`, { assetId: mapPic.id, name: 'Sketch', folder: 'Clues' });
if (pic) await dm.try('PATCH', `${C}/gallery/${pic.picture.id}`, { shownToAll: false, shownTo: [ana.id] });
await dm.try('PUT', `${C}/gallery/folders`, { folders: ['Clues'] });
await dm.try('PUT', `${C}/maps/folders`, { folders: ['Under town'] });
const list = await dm.try('POST', `${C}/playlists`, { name: 'Rainy', shuffle: true, tracks: [{ assetId: song.id, durationSeconds: 1 }] });
const mine = await dm.upload({ type: 'AUDIO', scope: 'USER', name: 'own' }, silence(), 'own.wav', 'audio/wav');
await dm.try('POST', '/playlists', { name: 'My own', tracks: [{ assetId: mine.id, durationSeconds: 1 }] });
await dm.try('GET', `${C}/moods`);
await dm.try('POST', `${C}/moods`, { name: 'Gale', hue: '#335577', effect: 'wind', playlistId: list?.playlist?.id ?? null });
await dm.try('PUT', `${C}/vibe/current`, { period: 'night' });
await dm.try('PUT', `${C}/atmosphere/effect`, { effect: 'wind' });
await dm.try('PUT', `/campaigns/${others[1].id}/atmosphere/effect`, { effect: 'mist' }); // a campaign with no current scene
await dm.try('PUT', `${C}/atmosphere/audio`, { assetId: song.id, volume: 0.4, loop: true });
const table = await dm.try('POST', `${C}/tables`, { name: 'Rumours', die: '1d4', rows: [{ from: 1, to: 2, text: 'A light' }, { from: 3, to: 4, text: 'A bell' }] });
await dm.try('PUT', `${C}/event-prompts`, { prompts: [{ label: 'Wound', when: 'half', who: 'characters', on: true, tableId: table?.table?.id }] });

// ── The campaign's own library ──
await dm.try('POST', `${C}/creatures`, { name: 'Bell Ghoul', creatureType: 'Medium undead', challengeRating: '1', gameSystem: 'FIFTH_EDITION', statBlock: { ac: 12, hp: { current: 22, max: 22 }, speed: '30 ft.', abilities: { str: 12, dex: 14, con: 12, int: 4, wis: 10, cha: 6 } } });
if (goblin) await dm.try('POST', `${C}/creatures/${goblin.id}/favorite`);
await dm.try('POST', `${C}/spells`, { name: 'Bell Toll', gameSystem: 'FIFTH_EDITION', level: 2, school: 'Necromancy', castingTime: '1 action', range: '60 feet', components: 'V', duration: '1 minute', description: 'The target must make a Wisdom saving throw or take 2d8 necrotic damage.', classes: ['Cleric'] });
await dm.try('POST', `${C}/items`, { name: 'Bell Clapper', gameSystem: 'FIFTH_EDITION', kind: 'gear', description: 'Heavy.', rarity: 'rare' });
await dm.try('POST', `${C}/token-templates`, { name: 'Guard', type: 'npc', disposition: 'neutral', size: { width: 1, height: 1 }, imageUrl: `/api/assets/tokens/${tokenPic.id}`, hp: { current: 11, max: 11, temp: 0 } });
await dm.try('PUT', `${C}/sources/custom:house-book`, { allowed: false });
const items = await dm.try('GET', `${C}/items?search=ring of protection`);
const ring = (items?.items ?? []).find((i) => /ring of protection/i.test(i.name));
if (ring) await dm.try('POST', `${C}/characters/${sheets.ana5e}/inventory`, { itemId: ring.id, quantity: 1, unidentified: { name: 'A dull ring', notes: 'Cold to the touch' } });

// ── At the table: a session, chat, rolls, effects, a fight that is never finished ──
const past = await dm.try('POST', `${C}/sessions`, { name: 'The first evening' });
if (past) { const s = (past.session ?? past).id; await dm.try('PUT', `${C}/sessions/${s}/end`); await dm.try('PUT', `${C}/sessions/${s}/notes`, { notes: 'They found the bell.' }); }
await dm.try('POST', `${C}/sessions`, { name: 'The second evening' });
for (const m of [dm, ana, ben]) await m.join(camp.id);
await ana.emit('chat.message', { content: 'Is anybody there?', type: 'PLAYER' }, 1200);
await ana.emit('chat.message', { content: 'I hide the key', type: 'PLAYER', recipientId: dm.id }, 1200);
await dm.emit('dice.roll', { expression: '1d20+5', purpose: 'Perception' });
await dm.emit('dice.roll', { expression: '1d20', purpose: 'Listening', secret: true });
await ana.emit('drawing:add', { mapId: cellar.id, drawing: { kind: 'line', color: '#ff0000', width: 4, points: [[10, 10], [200, 200]], audience: 'ALL', layer: 'MARKUP' } });
await dm.emit('area:add', { mapId: cellar.id, area: { shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 10, element: 'fire', label: 'Coals', damage: '1d6', damageType: 'fire', saveAbility: 'dex', saveDc: 12, effect: 'damage', remainingRounds: 20 } });
await dm.emit('area:add', { mapId: cellar.id, area: { kind: 'trigger', shape: 'cube', anchorX: 700, anchorY: 300, sizeFt: 5, label: 'Loose tile', hiddenFromPlayers: true, damage: '2d6', damageType: 'piercing', detectDc: 14, disableDc: 13 } });
await dm.emit('effect.apply', { targets: [{ characterId: sheets.ana5e }], sourceTokenId: tGob.id, effect: { name: 'Shaken', source: { kind: 'spell', name: 'Bane' }, duration: { rounds: 10 }, modifiers: [] } });
if (tGob) await dm.emit('effect.apply', { targets: [{ tokenId: tGob.id }], hidden: true, effect: { name: 'Marked', source: { kind: 'feature', name: 'Marked' }, duration: { rounds: 5 }, modifiers: [] } });
await ana.emit('exploration:request', { mapId: cellar.id }, 500);
{ const m = (await dm.call('GET', M)).map; await ana.emit('exploration:reveal', { mapId: cellar.id, frame: [m.width, m.height, m.gridSize, m.pictureWidth ?? '-', m.pictureHeight ?? '-'].join(' '), runs: [5, 40, 120, 30] }, 800); }
const tile = dm.heard.findLast(([e, d]) => e === 'area:added' && d.area?.kind === 'trigger')?.[1].area;
if (tile && tBen) await dm.emit('trigger.fire', { mapId: cellar.id, areaId: tile.id, tokenId: tBen.id }, 600);
if (tAna) await ana.emit('token.move', { mapId: cellar.id, tokenId: tAna.id, position: { x: 3, y: 6 } }, 1500);
for (const [t, n] of [[tAna, 18], [tGob, 12], [tBen, 7]]) {
  await dm.try('POST', `${C}/initiative/combatants`, { tokenId: t.id, mapId: cellar.id });
  await dm.try('PUT', `${C}/initiative/combatants/${t.id}`, { value: n });
}
await dm.try('POST', `${C}/initiative/start`);
await pause(500);
await dm.try('POST', `${C}/initiative/next`, {});
await pause(500);
if (tGob && tAna) await dm.emit('combat.request', { kind: 'attack', mapId: cellar.id, actorTokenId: tGob.id, targetTokenId: tAna.id, roll: { expression: '1d20+30' }, weapon: { name: 'Scimitar' }, damage: { expression: '1d6+2', parts: [{ expression: '1d6+2', type: 'slashing' }], weapon: true } }, 800);
// Ben lies at 0 hit points with a death save nobody has accepted, and another save is still to roll.
if (tGob && tBen) await dm.emit('combat.request', { kind: 'save', mapId: cellar.id, actorTokenId: tGob.id, targetTokenIds: [tBen.id], ability: 'dex', dc: 13, damage: { expression: '1d6' }, onSuccess: 'half' }, 600);
await dm.emit('character.hp.update', { characterId: sheets.ben5e, current: 0 }, 600);
await ben.emit('deathSave.roll', { characterId: sheets.ben5e }, 800);
await dm.emit('deathSave.propose', { characterId: sheets.ben5e, reason: 'damage' }, 300);

// ── The app's own practice campaign, with its second fight, forms, companions and every kind of area ──
const practice = await dm.try('POST', '/campaigns/practice');
if (practice?.campaign) {
  const P = `/campaigns/${practice.campaign.id}`;
  await dm.try('POST', `${P}/invite`, { userId: ben.id });
  const inv = await ben.call('GET', '/invitations');
  const one = (inv.invitations ?? inv)[0];
  if (one) await ben.try('POST', `/invitations/${one.id}/accept`);
  await dm.try('POST', `${P}/practice/reset`);
}
await pause(2500); // what is written a moment after (the fight, explored squares)
for (const m of [dm, ana, ben]) m.socket.close();
// The two kinds of row that need an outside service (the AI, the mail server) to come about: written as the app writes them.
if (process.env.DATABASE_URL) {
  const db = new (createRequire(import.meta.url)('pg').Client)({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(`INSERT INTO "AiDraft" (id, "campaignId", "userId", kind, label, text) VALUES (gen_random_uuid(), $1, $2, 'backstory', 'Elara', 'Born by the river.')`, [camp.id, ana.id]);
  await db.query(`INSERT INTO "PasswordResetToken" (id, "userId", token, "expiresAt") VALUES (gen_random_uuid(), $1, 'not-a-real-token', now() + interval '1 hour')`, [cy.id]);
  await db.end();
}
fs.writeFileSync(stateFile, JSON.stringify({ password: PASSWORD, campaign: camp.id, others: others.map((c) => c.id), practice: practice?.campaign?.id, maps: [cellar.id, wilds.id], sheets, door: door?.wall?.id, personal: personal.id }, null, 1));
console.log('Filled.');
process.exit(0);
