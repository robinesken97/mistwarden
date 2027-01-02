// Added for Mistwarden on 2027-01-02.
/**
 * The effect blocks for class and subclass features over the socket: a form picked from several, what goes with a state, a table of a
 * feature's own, a spell slot spent in another shape, a spirit with a start, a given die on Armor Class, a companion.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { cleanupUsers, createTestUser } from '../../__tests__/helpers/db';
import { readZip } from '../../__tests__/helpers/zipFixtures';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { readTokens, toJson } from '../../utils/prisma-json';
import { effectSchema } from '../../validators/effects';
import type { Effect, Modifier } from '../../utils/rules/effects/model';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { companionsAfterCharacter } from '../../services/companions';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { fifthEditionArmorClass } from '../../utils/rules/fifthEdition';
import { collectModifiers, collectTriggers, sheetStates } from '../../utils/rules/effects/evaluate';
import { clearState, getState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; warning?: string; repeated?: true } & Extra;
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, heroId: string, allyId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const said: Record<'gm' | 'player' | 'other', string[]> = { gm: [], player: [], other: [] };
const offers: Record<'player' | 'other', ReactionOffer[]> = { player: [], other: [] };
const sent: Record<'player' | 'other', string[]> = { player: [], other: [] };

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
/** A feature of a DM's own book: what its effect holds, checked as a save of the sheet would. */
const feature = (name: string, modifiers: Modifier[], entry: Extra = {}, more: Partial<Effect> = {}) => ({
  name, description: '', effects: [effectSchema.parse({ name, source: { kind: 'feature', name }, modifiers, ...more })], ...entry,
});
const uses = (max: number, used = 0, recharge = 'long') => ({ uses: { max, used, recharge } });
const slots = (...levels: Array<[total: number, expended: number]>) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: levels[i]?.[0] ?? 0, expended: levels[i]?.[1] ?? 0 }]));
const sheet = (name: string, features: unknown[], extra: Extra = {}) => ({
  ...blank, characterName: name, class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5 }], proficiencyBonus: 3, hp: { current: 20, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [],
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(16), wisdom: stat(10), charisma: stat(10) }, featuresAndTraits: features, ...extra,
});
const store = (features: unknown[], extra?: Extra) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet('Vela', features, extra)) } });
type Sheet = { hp: { current: number; temporary: number }; featuresAndTraits: Array<{ uses?: { used: number }; pool?: { used: number } }>; spellcasting: { slots: Record<string, { total: number; expended: number }>; pactSlots?: { expended: number }; createdSlots?: Extra }; inventory?: Array<Extra & { name: string }> };
const read = async (id = heroId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Sheet;
const spentOf = async (at = 0) => { const f = (await read()).featuresAndTraits[at]; return f.pool?.used ?? f.uses?.used; };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
const use = (what: Extra, featureName: string, featureIndex = 0, socket = player) => call(socket, 'feature.use', { requestId: randomUUID(), characterId: heroId, featureIndex, featureName, ...what });
async function eventually<T>(readIt: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i += 1) {
    const value = await readIt();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await readIt())}`);
}
const settled = () => new Promise((r) => setTimeout(r, 300));
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 30, max: 30, temp: 0 }, statBlock: { ac: 1, creatureType: 'Medium humanoid', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, ...extra });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }), tok('ally', 3, { characterId: allyId, controlledBy: otherId, type: 'player' }), ...tokens]) } });
const fight = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, ...(tokenId === 'hero' && { characterId: heroId }), ...(tokenId === 'ally' && { characterId: allyId }) })) } as never);
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', playerResults: 'auto', standardActions: 'auto', ...value } as never } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((who) => createTestUser({ email: `last-blocks-${who}-${runId}@test.mistwarden.local` })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Last blocks ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(name, [])) } })).id;
  [heroId, allyId] = [await character(playerId, 'Vela'), await character(otherId, 'Oda')];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: otherId, campaignId, role: 'PLAYER', characterIds: [allyId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  const spell = (title: string, level: number) => ({ campaignId, name: title, level, school: 'Evocation', classes: ['Wizard'], castingTime: '1 action', range: '60 feet', source: 'custom' });
  await prisma.spellTemplate.createMany({ data: [spell('Test Spark', 0), spell('Test Gleam', 1)] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  for (const [who, socket] of [['gm', gm], ['player', player], ['other', other]] as const) socket.on('effect.hook', (e: { text: string }) => { said[who].push(e.text); });
  for (const [who, socket] of [['player', player], ['other', other]] as const) {
    socket.on('reaction.offer', (o: ReactionOffer) => { offers[who].push(o); });
    socket.onAny((event: string, payload: unknown) => { sent[who].push(JSON.stringify([event, payload])); });
  }
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await automation({});
  await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [])) } });
  await place(foe('orc', 2));
  for (const list of [...Object.values(said), ...Object.values(offers), ...Object.values(sent)]) list.length = 0;
});

afterAll(async () => {
  for (const socket of [gm, player, other]) socket?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.itemTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId, otherId]);
});

/** A state of a feature: its effect's. */
const inState = (name: string, state: Extra, modifiers: Modifier[] = [], more: Extra = {}) => effectSchema.parse({ name, source: { kind: 'feature', name }, modifiers, state, ...more });
const entry = (name: string, effects: Effect[], more: Extra = {}) => ({ name, description: '', effects, ...more });
const switchTo = (effect: Effect, key: string, socket = player) => call(socket, 'effect.apply', { targets: [{ characterId: heroId }], sourceCharacterId: heroId, effect: { ...effect, state: undefined, trigger: undefined, modifiers: [], duration: effect.state!.duration, inState: { key } } });
/** What the features under test give the sheet, without what its class does. */
const given = (data: unknown, applied: Effect[]) => collectModifiers({ sheet: data, applied }).flatMap(({ source, modifier }) => (source.name.startsWith('Test') ? [modifier] : []));
const undo = (id: string) => call(player, 'effect.end', { id, undo: true });
const end = (id: string) => call(player, 'effect.end', { id });
const keys = async () => (await rows()).flatMap((r) => (r.effect as unknown as Effect).inState?.key ?? []);
const card = () => eventually(() => offers.player.at(-1), (o) => !!o).then((o) => o!);
const answer = (id: string, option?: string, choice: 'use' | 'skip' = 'use') => call(player, 'reaction.resolve', { id, choice, ...(option && { option }) });

describe('a form picked from several', () => {
  const FORMS = (change?: Extra) => [
    inState('Test Form (Bow)', { key: 'bow', duration: { rounds: 100 }, group: 'form', action: 'bonus', light: 10, ...(change && { change }) },
      [{ kind: 'attack', attack: { name: 'Bright Arrow', abilities: ['wis'], die: { count: 1, sides: 8 }, damageType: 'radiant', range: 60 }, when: ['state:bow'] }]),
    inState('Test Form (Cup)', { key: 'cup', duration: { rounds: 100 }, group: 'form', action: 'bonus', ...(change && { change }) }, [{ kind: 'spellMod', mod: { do: 'heal', flat: 0, amount: { ability: 'wis' }, to: 'target' }, when: ['state:cup'] }]),
    inState('Test Form (Wyrm)', { key: 'wyrm', duration: { rounds: 100 }, group: 'form', action: 'bonus', ...(change && { change }) }, [{ kind: 'minRoll', on: { kind: 'check', ability: 'int' }, value: 10, when: ['state:wyrm'] }]),
  ];
  const areas = () => prisma.mapArea.findMany({ where: { mapId } });
  const begin = (change?: Extra, more: Extra = uses(2)) => { const forms = FORMS(change); return store([entry('Test Form', forms, more)]).then(() => { fight('hero', 'orc'); return forms; }); };
  const nextTurn = () => { const s = getState(campaignId); setState(campaignId, { ...s, turnId: randomUUID(), combatants: s.combatants.map((c) => ({ ...c, economy: undefined })) } as never); };

  it('gives what its form gives alone, and a light that goes with it', async () => {
    const [bow] = await begin();
    expect(await switchTo(bow, 'bow')).toMatchObject({ ok: true });
    expect([await keys(), await spentOf(), economy('hero')?.bonus]).toEqual([['bow'], 1, true]);
    expect(await areas()).toMatchObject([{ effect: 'light', sizeFt: 10, followTokenId: 'hero', audience: 'ALL' }]);
    const data = await read();
    const on = (await rows()).map((r) => r.effect as unknown as Effect);
    expect(given(data, on).map((m) => m.kind)).toEqual(['attack']);
    // The browser is never sent the light's bookkeeping.
    expect(sent.player.join()).not.toMatch(/"lights"|"switched"/);
    await end((await rows())[0].id);
    expect([await areas(), given(data, [])]).toEqual([[], []]);
  });

  it('ends the one before, which costs a use again, where no change is allowed', async () => {
    const [bow, cup] = await begin();
    await switchTo(bow, 'bow');
    nextTurn();
    expect(await switchTo(cup, 'cup')).toMatchObject({ ok: true });
    expect([await keys(), await spentOf(), await areas()]).toEqual([['cup'], 2, []]);
  });

  it('changes for no use and with the time that is left, and taking it back brings the one before', async () => {
    const [bow, , wyrm] = await begin({});
    await switchTo(bow, 'bow');
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 42 } });
    expect(await switchTo(wyrm, 'wyrm')).toMatchObject({ ok: true });
    const [changed] = await rows();
    expect([await keys(), await spentOf(), changed.remainingRounds, await areas()]).toEqual([['wyrm'], 1, 42, []]);
    expect(await undo(changed.id)).toMatchObject({ ok: true });
    const [back] = await rows();
    expect([await keys(), await spentOf(), back.remainingRounds]).toEqual([['bow'], 1, 42]);
    expect(await eventually(areas, (a) => a.length === 1)).toMatchObject([{ effect: 'light', followTokenId: 'hero' }]);
  });

  it('brings the one before back with the age it has, so that its own use stays spent, and keeps one step alone', async () => {
    const forms = FORMS({}).map((f) => ({ ...f, state: { ...f.state!, duration: { until: 'long' as const } } }));
    await store([entry('Test Form', forms, uses(2))]);
    const [bow, cup, wyrm] = forms;
    await switchTo(bow, 'bow');
    const long = new Date(Date.now() - 3_600_000);
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { createdAt: long } });
    await switchTo(cup, 'cup');
    await switchTo(wyrm, 'wyrm');
    const held = (await rows())[0].effect as unknown as Effect;
    expect(held.switched?.changed?.effect.inState?.key).toBe('cup');
    expect(held.switched?.changed?.effect.switched).not.toHaveProperty('changed');
    await end((await rows())[0].id);
    await store([entry('Test Form', forms, uses(2))]);
    await switchTo(bow, 'bow');
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { createdAt: long } });
    await switchTo(cup, 'cup');
    expect(await undo((await rows())[0].id)).toMatchObject({ ok: true });
    const [back] = await rows();
    expect([await keys(), back.createdAt, await spentOf()]).toEqual([['bow'], long, 1]);
    expect(await undo(back.id)).toMatchObject({ ok: false, error: expect.stringContaining('too late') });
    expect([await keys(), await spentOf()]).toEqual([['bow'], 1]);
  });

  it('brings the one before back too where the other cost a use of its own, which is given back', async () => {
    const [bow, cup] = await begin();
    await switchTo(bow, 'bow');
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 42 } });
    nextTurn();
    await switchTo(cup, 'cup');
    const [anew] = await rows();
    expect([await keys(), anew.remainingRounds, await spentOf()]).toEqual([['cup'], 100, 2]);
    expect(await undo(anew.id)).toMatchObject({ ok: true });
    const [back] = await rows();
    expect([await keys(), back.remainingRounds, await spentOf(), economy('hero')?.bonus]).toEqual([['bow'], 42, 1, false]);
    // Its clock has run: what it cost itself stays spent.
    expect(await undo(back.id)).toMatchObject({ ok: false });
    expect(await spentOf()).toBe(1);
  });

  it('leaves its light out of an archive, which takes no effect along', async () => {
    const [bow] = await begin();
    await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 20, effect: 'light', label: 'Lamp' } });
    await switchTo(bow, 'bow');
    expect(await areas()).toHaveLength(2);
    const file = path.join(os.tmpdir(), `last-blocks-${runId}.zip`);
    try {
      await (await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false })).writeTo(fs.createWriteStream(file));
      const map = JSON.parse((await readZip(file)).find((e) => e.path === 'maps/map-0.json')!.data.toString()) as { areas: Array<{ label: string }> };
      expect(map.areas.map((a) => a.label)).toEqual(['Lamp']);
    } finally { fs.rmSync(file, { force: true }); }
  });

  it('takes the action a change names, and none below its level', async () => {
    const [bow, cup] = await begin({ action: 'bonus', level: 10 });
    await switchTo(bow, 'bow');
    nextTurn();
    expect(await switchTo(cup, 'cup')).toMatchObject({ ok: true });
    expect(await spentOf()).toBe(2);
    const [, , wyrm] = await begin({ action: 'bonus', level: 5 }, uses(2, 1));
    expect(await switchTo(wyrm, 'wyrm')).toMatchObject({ ok: true });
    expect([await spentOf(), economy('hero')?.bonus]).toEqual([1, true]);
    expect(await switchTo(bow, 'bow')).toMatchObject({ ok: false });
    expect(await keys()).toEqual(['wyrm']);
  });
});

describe('natural weapons picked as a state begins', () => {
  const WILD = inState('Test Fury', { key: 'fury', duration: { rounds: 10 }, action: 'bonus' });
  const weapon = (name: string, sides: 6 | 8, damageType: 'piercing' | 'slashing', change?: true): Effect[] => {
    const key = name.toLowerCase();
    return [inState(`Test Maw (${name})`, { key, duration: { rounds: 10 }, group: 'maw', with: 'fury', ...(change && { change: {} }) }, [{ kind: 'attack', attack: { name, abilities: ['str'], die: { count: 1, sides }, damageType }, when: [`state:${key}`] }])];
  };
  const maw = (change?: true) => [
    ...weapon('Fangs', 8, 'piercing', change), ...weapon('Claws', 6, 'slashing', change),
    effectSchema.parse({ name: 'Test Maw (Fangs)', source: { kind: 'feature', name: 'Test Maw' }, modifiers: [], trigger: { on: 'hit', weapon: 'Fangs', when: ['state:fangs'], action: { healDealt: 'half' } } }),
  ];
  const begin = async (change?: true) => { await store([entry('Test Fury', [WILD], uses(2)), entry('Test Maw', maw(change))]); fight('hero', 'orc'); };

  it.each(['auto', 'suggest'])('asks which by a card (%s), gives that one alone, and is over with the state', async (effects) => {
    await automation({ effects });
    await begin();
    expect(await switchTo(WILD, 'fury')).toMatchObject({ ok: true });
    const asked = await card();
    expect([asked.text, asked.options!.map((o) => o.name)]).toEqual(['Test Maw: which weapon?', ['Fangs', 'Claws']]);
    expect(await answer(asked.id, 'fangs')).toMatchObject({ ok: true });
    expect(await keys()).toEqual(['fury', 'fangs']);
    const applied = (await rows()).map((r) => r.effect as unknown as Effect);
    const data = await read();
    expect(given(data, applied).map((m) => m.kind === 'attack' && m.attack.name)).toEqual(['Fangs']);
    expect(collectTriggers({ sheet: data, applied }, 'hit')).toHaveLength(1);
    // Picked: it stays for as long as the state does.
    expect(await switchTo(maw()[1], 'claws')).toMatchObject({ ok: false, error: expect.stringContaining('picked already') });
    await end((await rows())[0].id);
    expect(await eventually(keys, (k) => k.length === 0)).toEqual([]);
  });

  it('is refused without the state, goes with the state taken back, and counts for nothing once that is off', async () => {
    await begin();
    expect(await switchTo(maw()[0], 'fangs')).toMatchObject({ ok: false, error: expect.stringContaining('fury') });
    await switchTo(WILD, 'fury');
    await answer((await card()).id, 'claws');
    const applied = (await rows()).map((r) => r.effect as unknown as Effect);
    expect(sheetStates(await read(), applied.slice(1)).size).toBe(0);
    expect(await undo((await rows())[0].id)).toMatchObject({ ok: true });
    expect([await eventually(keys, (k) => k.length === 0), await spentOf()]).toEqual([[], 0]);
  });

  it('is said, not asked, with effects by hand and outside a fight, and the sheet switches it on', async () => {
    await begin();
    clearState(campaignId);
    await switchTo(WILD, 'fury');
    await eventually(() => said.player, (s) => s.some((t) => t.includes('Fangs, Claws')));
    expect(offers.player).toEqual([]);
    expect(await switchTo(maw()[1], 'claws')).toMatchObject({ ok: true });
    expect(await keys()).toEqual(['fury', 'claws']);
  });
});

describe('a spirit placed with a start', () => {
  const name = 'Test Spirit';
  const spirit = (block: Extra = {}) => store([feature(name, [{ kind: 'placesArea', feet: 10, range: 60, lasts: { rounds: 10 }, tempHp: 7, grants: { saveAdvantage: 'all' }, move: { feet: 60, cost: 'bonus' }, action: 'bonus', ...block } as Modifier], uses(5))]);
  const put = (more: Extra = {}) => use({ do: 'place', mapId, at: { x: 4 * 50 + 25, y: 9 * 50 - 25 }, ...more }, name);
  const tempOf = async (id: string) => (await read(id)).hp.temporary;
  const tokenTemp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.hp?.temp;
  const friend = (x: number) => foe('pal', x, { disposition: 'friendly' });

  it('gives its temporary hit points to its side in it, characters and creatures, once', async () => {
    await spirit();
    await place(foe('orc', 4), friend(5));
    expect(await put()).toMatchObject({ ok: true });
    await eventually(() => tokenTemp('pal'), (t) => t === 7);
    expect([await tempOf(allyId), await tempOf(heroId), await tokenTemp('orc')]).toEqual([7, 0, 0]);
    // Who comes later has the aura alone.
    gm.emit('token.move.end', { mapId, tokenId: 'hero', x: 5, y: 1 });
    await eventually(rows, (all) => all.some((r) => r.targetCharacterId === heroId && (r.effect as unknown as Effect).source.kind === 'area'));
    expect(await tempOf(heroId)).toBe(0);
  });

  it('keeps the higher of what a creature has, and takes what real dice showed', async () => {
    await spirit({ tempHp: { count: 2, sides: 4 } });
    await place(friend(5));
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { hp: { current: 20, maximum: 40, temporary: 9 } })) } });
    expect(await put({ typed: { total: 9 } })).toMatchObject({ ok: false, error: expect.stringContaining('2 to 8') });
    expect(await spentOf()).toBe(0);
    expect(await put({ typed: { total: 6 } })).toMatchObject({ ok: true });
    expect([await eventually(() => tokenTemp('pal'), (t) => t === 6), await tempOf(allyId)]).toEqual([6, 9]);
  });

  it('asks by one card on Suggest, and is said by hand, the spirit there all the same', async () => {
    await automation({ effects: 'suggest' });
    await spirit();
    await place(friend(5));
    fight('hero', 'orc');
    expect(await put()).toMatchObject({ ok: true, asked: true });
    const asked = await card();
    expect([asked.text, offers.player.length, await tempOf(allyId), await prisma.mapArea.count({ where: { mapId } })]).toEqual([expect.stringMatching(/7 temporary hit points: .*ally, pal/), 1, 0, 1]);
    expect(await answer(asked.id)).toMatchObject({ ok: true });
    await eventually(() => tempOf(allyId), (t) => t === 7);
    await automation({ effects: 'manual' });
    clearState(campaignId);
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [])) } });
    await put();
    await eventually(() => said.player, (s) => s.some((t) => t.includes('by hand')));
    expect(await tempOf(allyId)).toBe(0);
  });
});

describe('a spell slot spent, and another shape', () => {
  const name = 'Test Mending';
  const mend = (block: Extra = {}, extra: Extra = {}) => store([feature(name, [{ kind: 'chosenCost', slot: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 }, action: 'bonus', ...block } as Modifier])], { spellcasting: { slots: slots([4, 1], [2, 0]) }, ...extra });
  const spend = (points: number) => use({ do: 'spend', points }, name);
  const form = { hp: { current: 20, maximum: 40, temporary: 0, form: { creatureId: 'x', name: 'Wolf', current: 3, maximum: 30, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [] } } };

  it('heals by the level of the slot, which it takes with the bonus action', async () => {
    await mend();
    fight('hero', 'orc');
    expect(await spend(2)).toMatchObject({ ok: true });
    const now = await eventually(read, (s) => s.hp.current > 20);
    expect(now.hp.current).toBeGreaterThanOrEqual(22);
    expect(now.hp.current).toBeLessThanOrEqual(36);
    expect([now.spellcasting.slots['2'], now.spellcasting.slots['1'], economy('hero')?.bonus]).toEqual([{ total: 2, expended: 1 }, { total: 4, expended: 1 }, true]);
  });

  it('takes what the dice of that level showed on the table, and spends nothing on a total they cannot show', async () => {
    await mend();
    for (const total of [1, 17]) expect(await use({ do: 'spend', points: 2, typed: { total } }, name)).toMatchObject({ ok: false, error: expect.stringContaining('2 to 16') });
    expect((await read()).spellcasting.slots['2'].expended).toBe(0);
    expect(await use({ do: 'spend', points: 2, typed: { total: 11 } }, name)).toMatchObject({ ok: true });
    const now = await eventually(read, (s) => s.hp.current > 20);
    expect([now.hp.current, now.spellcasting.slots['2'].expended]).toEqual([31, 1]);
  });

  it('takes nothing without such a slot, nor outside another shape where it asks for one', async () => {
    await mend();
    expect(await spend(3)).toMatchObject({ ok: false, error: 'No level 3 slot left' });
    await mend({ inForm: true });
    expect(await spend(1)).toMatchObject({ ok: false, error: expect.stringContaining('another shape') });
    expect([(await read()).spellcasting.slots['1'].expended, (await read()).hp.current]).toEqual([1, 20]);
  });

  it('asks for a shape a feature gave, not for one a spell put it in', async () => {
    await mend({ inForm: true }, { hp: { ...form.hp, form: { ...form.hp.form, source: { kind: 'spell', name: 'Polymorph' } } } });
    expect(await spend(1)).toMatchObject({ ok: false, error: expect.stringContaining('another shape') });
    expect((await read()).spellcasting.slots['1'].expended).toBe(1);
  });

  it('heals the shape its user is in', async () => {
    await mend({ inForm: true }, form);
    expect(await spend(1)).toMatchObject({ ok: true });
    const now = await eventually(read, (s) => (s.hp as unknown as { form: { current: number } }).form.current > 3);
    expect([now.hp.current, now.spellcasting.slots['1'].expended]).toEqual([20, 2]);
  });
});

describe('a small table a feature rolls on as a state begins', () => {
  const WILD = inState('Test Fury', { key: 'fury', duration: { rounds: 10 }, action: 'bonus' });
  const surge = (rows: Extra[], sides = 4): Effect => effectSchema.parse({ name: 'Test Surge', source: { kind: 'feature', name: 'Test Surge' }, modifiers: [], trigger: { on: 'used', used: 'Test Fury', action: { table: { sides, rows } } } });
  const begin = async (rows: Extra[], sides?: number) => { await store([entry('Test Fury', [WILD], uses(3)), entry('Test Surge', [surge(rows, sides)])]); await place(foe('orc', 2), foe('far', 20)); fight('hero', 'orc', 'far'); return switchTo(WILD, 'fury'); };
  const names = async () => (await rows()).map((r) => (r.effect as unknown as Effect).name);
  const hpOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.hp?.current;

  it('rolls, says the row and gives what it does for as long as the state lasts', async () => {
    expect(await begin([{ upTo: 4, text: 'A shell of light', does: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] } }, { upTo: 6, text: 'Nothing' }], 6).catch(() => null)).not.toBeNull();
    await eventually(() => said.player, (t) => t.some((x) => /^Test Surge: [1-6]: /.test(x)));
    const shown = Number(/^Test Surge: (\d)/.exec(said.player.find((t) => /^Test Surge: \d: /.test(t))!)![1]);
    expect(await eventually(names, (n) => n.length === (shown <= 4 ? 2 : 1))).toEqual(shown <= 4 ? ['Test Fury', 'Test Surge (A shell of light)'] : ['Test Fury']);
    await end((await rows())[0].id);
    expect(await eventually(names, (n) => n.length === 0)).toEqual([]);
  });

  it('harms the foes near, with a save or at once, and none farther off', async () => {
    await begin([{ upTo: 1, text: 'Cold fire', foesWithin: 10, does: { damage: 5, type: 'cold' } }, { upTo: 4, text: 'Cold fire', foesWithin: 10, does: { damage: 5, type: 'cold' } }]);
    expect(await eventually(() => hpOf('orc'), (hp) => hp === 25)).toBe(25);
    expect(await hpOf('far')).toBe(30);
  });

  it('goes with the state taken back', async () => {
    await begin([{ upTo: 2, text: 'A haze', duration: { rounds: 5 }, does: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] } }, { upTo: 4, text: 'A haze', duration: { rounds: 5 }, does: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] } }]);
    await eventually(names, (n) => n.length === 2);
    expect(await undo((await rows())[0].id)).toMatchObject({ ok: true });
    expect([await eventually(names, (n) => n.length === 0), await spentOf()]).toEqual([[], 0]);
  });

  it.each([['suggest', {}], ['auto', { dice: 'table' }]])('asks by a card that takes the die thrown at the table (%s, %o)', async (effects, more) => {
    await automation({ effects, ...more });
    await begin([{ upTo: 3, text: 'Warm rain', does: { tempHp: 6 } }, { upTo: 4, text: 'Nothing' }]);
    const asked = await card();
    expect(asked.options).toMatchObject([{ name: 'Test Surge', dice: '1d4' }]);
    expect(await call(player, 'reaction.resolve', { id: asked.id, choice: 'use', typed: { total: 5 } })).toMatchObject({ ok: false });
    expect(await call(player, 'reaction.resolve', { id: asked.id, choice: 'use', typed: { total: 3 } })).toMatchObject({ ok: true });
    expect((await eventually(read, (s) => s.hp.temporary === 6)).hp.temporary).toBe(6);
    expect(said.player).toContain('Test Surge: 3 (typed): Warm rain');
  });

  it('is said whole by hand', async () => {
    await automation({ effects: 'manual' });
    await begin([{ upTo: 3, text: 'Warm rain', does: { tempHp: 6 } }, { upTo: 4, text: 'Nothing' }]);
    await eventually(() => said.player, (t) => t.some((x) => x === 'Test Surge: roll 1d4: 1 to 3, Warm rain; 4, Nothing (apply it by hand)'));
    expect((await read()).hp.temporary).toBe(0);
  });
});

describe('a given die', () => {
  const VERSE = { ...feature('Test Verse', [{ kind: 'grantMore', of: 'Test Verse', ac: true, plus: 2 }], uses(3)), grant: { die: 6 } };
  const give = () => call(player, 'character.die.grant', { fromCharacterId: heroId, featureIndex: 0, featureName: 'Test Verse', toCharacterId: allyId });
  const held = async () => ((await read(allyId)) as unknown as { grantedDice?: Extra[] }).grantedDice ?? [];
  const begin = async () => { await automation({ reactions: 'auto' }); await store([VERSE]); await give(); fight('orc', 'ally', 'hero'); };
  const attack = (total: number) => call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'ally', roll: { expression: `1d1+${total - 1}` }, weapon: { name: 'Club' }, damage: { expression: '5', parts: [{ expression: '5', type: 'slashing' }] } });
  const offered = () => eventually(() => offers.other.at(-1), (o) => !!o).then((o) => o!);
  const acOf = async () => fifthEditionArmorClass((await read(allyId)) as never).value!;
  const take = (id: string, more: Extra = {}) => call(other, 'reaction.resolve', { id, choice: 'use', ...more });
  const hpNow = async () => (await read(allyId)).hp.current;

  it('goes on the Armor Class against one attack, as a reaction, and turns the hit into a miss', async () => {
    await begin();
    expect(await held()).toEqual([{ die: 6, from: 'Vela', featureName: 'Test Verse', plus: 2, ac: true }]);
    await attack(await acOf());
    const asked = await offered();
    expect(asked.options).toMatchObject([{ name: 'Test Verse: d6+2 on Armor Class', dice: '1d6+2' }]);
    expect(await take(asked.id)).toMatchObject({ ok: true });
    await settled();
    expect([await held(), economy('ally')?.reaction, await hpNow()]).toEqual([[], true, 20]);
  });

  it('takes what the die showed on the table, and a hit stays one where it is not enough', async () => {
    await begin();
    await attack((await acOf()) + 5);
    const asked = await offered();
    for (const total of [2, 9]) expect(await take(asked.id, { typed: { total } })).toMatchObject({ ok: false, error: expect.stringContaining('3 to 8') });
    expect(await held()).toHaveLength(1);
    expect(await take(asked.id, { typed: { total: 4 } })).toMatchObject({ ok: true });
    expect([await eventually(hpNow, (hp) => hp === 15), await held()]).toEqual([15, []]);
  });

  it('comes back with the hit it did not turn, once the DM takes that back', async () => {
    await begin();
    const { eventId } = await attack((await acOf()) + 5);
    expect(await take((await offered()).id, { typed: { total: 4 } })).toMatchObject({ ok: true });
    await eventually(hpNow, (hp) => hp === 15);
    await settled();
    expect(await call(gm, 'combat.undo', { eventId })).toEqual({ ok: true });
    expect([await hpNow(), await held(), !!economy('ally')?.reaction]).toEqual([20, [{ die: 6, from: 'Vela', featureName: 'Test Verse', plus: 2, ac: true }], false]);
    expect(await call(gm, 'combat.undo', { eventId, again: true })).toEqual({ ok: true });
    expect([await hpNow(), await held(), economy('ally')?.reaction]).toEqual([15, [], true]);
  });

  it.each([[0, 1], [1, 0]])('of two equal dice each comes back with its own hit, number %i first', async (...order) => {
    await begin();
    await give();
    const hits: string[] = [];
    for (const left of [1, 0]) {
      offers.other.length = 0;
      fight('orc', 'ally', 'hero');
      hits.push((await attack((await acOf()) + 5)).eventId as string);
      const asked = await offered();
      expect(await take(asked.id, { option: asked.options![0].key, typed: { total: 4 } })).toMatchObject({ ok: true });
      await eventually(hpNow, (hp) => hp === 10 + 5 * left);
      await settled();
      expect(await held()).toHaveLength(left);
    }
    for (const [i, at] of order.entries()) {
      expect(await call(gm, 'combat.undo', { eventId: hits[at] })).toEqual({ ok: true });
      expect([await hpNow(), (await held()).length]).toEqual([15 + 5 * i, i + 1]);
    }
  });

  it('is kept where the card is let pass, and goes on a damage roll instead', async () => {
    await begin();
    await attack(await acOf());
    await call(other, 'reaction.resolve', { id: (await offered()).id, choice: 'skip' });
    expect(await held()).toHaveLength(1);
    expect(await call(other, 'dice.roll', { expression: '1d8', kind: 'damage', grantedDie: { characterId: allyId, index: 0, die: 6, from: 'Vela', featureName: 'Test Verse' } })).toMatchObject({ ok: true });
    expect([(await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } })).expression, await held()]).toEqual(['1d8+1d6+2', []]);
  });

  it('offers nothing for a die that is not given for it, nor by hand', async () => {
    await automation({ reactions: 'auto' });
    await store([{ ...VERSE, effects: [] }]);
    await give();
    fight('orc', 'ally', 'hero');
    await attack(await acOf());
    await eventually(hpNow, (hp) => hp === 15);
    expect(offers.other).toEqual([]);
    await automation({ reactions: 'manual' });
    await store([VERSE]);
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [])) } });
    await give();
    await attack(await acOf());
    await eventually(hpNow, (hp) => hp === 15);
    expect([offers.other, (await held()).length]).toEqual([[], 1]);
  });
});

describe('a companion bound to its owner', () => {
  const BOND = { turn: 'owner', command: 'bonus', returns: 'long' };
  const beast = (x: number, more: Extra = {}, bond: Extra = BOND) => tok('beast', x, {
    disposition: 'friendly', controlledBy: playerId, hp: { current: 4, max: 10, temp: 0 }, ...more,
    statBlock: { ac: 10, hpMax: 10, creatureType: 'Medium beast', abilities: { str: 14, dex: 10, con: 10, int: 2, wis: 10, cha: 4 }, actions: [{ name: 'Maul', description: 'Melee Weapon Attack: +0 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage.' }],
      growth: { owner: heroId, ac: { sum: [13, { proficiency: true }] }, hpMax: { totalLevel: true, times: 5 }, attack: { sum: [{ proficiency: true }, { ability: 'int' }] }, bond } },
  });
  const maul = (socket = player, more: Extra = {}) => call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'beast', targetTokenId: 'orc', roll: { expression: '1d1+29' }, weapon: { name: 'Maul' }, damage: { expression: '1', parts: [{ expression: '1', type: 'slashing' }] }, ...more });
  const act = (action: string, socket = player) => call(socket, 'economy.use', { tokenId: 'beast', action });
  const order = () => getState(campaignId).combatants.map((c) => c.tokenId);
  const pass = (currentTokenId: string) => setState(campaignId, { ...getState(campaignId), currentTokenId, turnId: randomUUID() });
  const beastNow = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'beast')!;
  const begin = async (bond?: Extra) => { await store([]); await place(foe('orc', 3), beast(2, {}, bond)); fight('hero', 'beast', 'orc'); };

  it('stands right behind its owner in the order, with the same number, whatever is rolled for it', async () => {
    await store([]);
    await place(foe('orc', 3), beast(2));
    for (const tokenId of ['beast', 'orc', 'hero']) gm.emit('initiative.add', { tokenId, mapId });
    await eventually(order, (o) => o.length === 3);
    for (const [tokenId, value] of [['hero', 12], ['orc', 15], ['beast', 20]] as const) gm.emit('initiative.set', { tokenId, mapId, value });
    await eventually(() => getState(campaignId).combatants.map((c) => [c.tokenId, c.initiative]), (o) => JSON.stringify(o) === JSON.stringify([['orc', 15], ['hero', 12], ['beast', 12]]));
    expect(sent.other.join()).not.toMatch(/"follows"|"commanded"/);
  });

  it('acts for its owner\'s bonus action, once for the turn, on the owner\'s turn or its own', async () => {
    await begin();
    pass('beast');
    expect(await maul()).toMatchObject({ ok: true });
    expect([economy('hero')?.bonus, economy('beast')?.action]).toEqual([true, true]);
    // No second command in the round.
    pass('hero');
    expect(await maul()).toMatchObject({ ok: false, error: expect.stringContaining('no bonus action left') });
    await begin();
    expect(await maul()).toMatchObject({ ok: true });
    expect(economy('hero')?.bonus).toBe(true);
    pass('beast');
    expect(await act('dash')).toMatchObject({ ok: false });
    expect([economy('beast')?.action, economy('beast')?.dashed]).not.toContain(true);
  });

  it('dodges without one, and gives the bonus action back with the act taken back', async () => {
    await begin();
    pass('beast');
    expect(await act('dodge')).toMatchObject({ ok: true });
    expect(economy('hero')?.bonus).toBeFalsy();
    await begin();
    pass('beast');
    const { eventId } = await maul() as Answer & { eventId: string };
    expect(economy('hero')?.bonus).toBe(true);
    expect(await call(player, 'economy.set', { tokenId: 'beast', patch: { undo: { event: eventId } } })).toMatchObject({ ok: true });
    expect([economy('hero')?.bonus, economy('beast')?.action]).toEqual([false, false]);
  });

  it('gives the bonus action back where its attack waited and the target is gone', async () => {
    await automation({ reactions: 'auto' });
    await store([]);
    const shield = { inventory: [{ id: 'shield', name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } }], classes: [{ name: 'Fighter', level: 5 }] };
    const captain = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Captain', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(sheet('Captain', [{ name: 'Fighting Style: Protection' }], shield)) } });
    const guard = tok('guard', 4, { disposition: 'hostile', characterId: captain.id });
    const cards: ReactionOffer[] = [];
    gm.on('reaction.offer', (o: ReactionOffer) => { cards.push(o); });
    await place(beast(2), guard, foe('orc', 3));
    fight('beast', 'hero', 'orc', 'guard');
    const { ok, eventId } = await maul() as Answer & { eventId: string };
    expect(ok).toBe(true);
    expect([economy('hero')?.bonus, economy('beast')?.action]).toEqual([true, true]);
    const asked = await eventually(() => cards.find((o) => o.eventId === eventId), (o) => !!o);
    await place(beast(2), guard);
    expect(await call(gm, 'reaction.resolve', { id: asked!.id, choice: 'skip' })).toMatchObject({ ok: true });
    expect(await eventually(() => [!!economy('hero')?.bonus, !!economy('beast')?.action], ([bonus]) => !bonus)).toEqual([false, false]);
  });

  it('is told on Suggest, nothing by hand, and is never refused to the DM', async () => {
    await automation({ standardActions: 'suggest' });
    await begin();
    pass('beast');
    setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'hero' ? { ...c, economy: { action: false, bonus: true, reaction: false, movementFt: 0 } } : c)) } as never);
    expect(await maul()).toMatchObject({ ok: true, warning: expect.stringContaining('no bonus action left') });
    await automation({});
    expect(await maul(gm)).toMatchObject({ ok: true });
    await automation({ standardActions: 'manual' });
    await begin();
    pass('beast');
    expect(await maul()).toMatchObject({ ok: true });
    expect(economy('hero')?.bonus).toBeFalsy();
  });

  it('acts freely without the bond, and while its owner cannot act', async () => {
    await begin({});
    pass('beast');
    expect(await maul()).toMatchObject({ ok: true });
    expect(economy('hero')?.bonus).toBeFalsy();
    await begin();
    await store([], { conditions: ['Unconscious'], hp: { current: 0, maximum: 40, temporary: 0 } });
    pass('beast');
    expect(await maul()).toMatchObject({ ok: true });
    expect(economy('hero')?.bonus).toBeFalsy();
  });

  it('takes its numbers from its owner and has all its hit points after a long rest, not after a short one', async () => {
    await place(beast(2, { hp: { current: 0, max: 10, temp: 0 }, conditions: ['Unconscious'] }));
    await store([]);
    await companionsAfterCharacter(campaignId, heroId);
    const grown = (await beastNow()).statBlock as unknown as { ac: number; hpMax: number; actions: Array<{ description: string }> };
    expect([grown.ac, grown.hpMax, /\+6 to hit/.test(grown.actions[0].description)]).toEqual([16, 25, true]);
    await call(gm, 'time.pass', { rest: 'short' });
    expect((await beastNow()).hp?.current).toBe(0);
    await call(gm, 'time.pass', { rest: 'long' });
    await eventually(beastNow, (t) => t.hp?.current === 25);
    expect((await beastNow()).conditions).toEqual([]);
    await place(beast(2), );
    await automation({ effectClock: 'manual' });
    await call(gm, 'time.pass', { rest: 'long' });
    await eventually(() => said.gm, (t) => t.some((x) => x.includes('beast') && x.includes('by hand')));
    expect((await beastNow()).hp?.current).toBe(4);
  });
});
