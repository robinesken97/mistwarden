// Added for Mistwarden on 2027-01-02.
/**
 * A zone where no magic works (services/antimagic.ts): what pauses in it and comes back outside, casts, summoned creatures and the DM's list. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestUser, cleanupCampaigns, cleanupUsers } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { onTurnChange } from '../../services/effectClock';
import { afterTokenMoved } from '../../services/tokenMoved';
import { settleAntimagic, withoutMuted } from '../../services/antimagic';
import { syncZones, zoneDamage } from '../../services/areaZones';
import { setEffectConditions } from '../../services/effectConditions';
import type { Effect } from '../../utils/rules/effects/model';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { getSocketInstance } from '../utils';
import { clearState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, mapId: string, aldra: string, brannoc: string;

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheetOf = (name: string, over: object = {}) => ({
  characterName: name, classes: [{ name: 'Wizard', level: 15 }], level: 15, race: 'Human', proficiencyBonus: 5, spellcastingAbility: 'intelligence',
  stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(16), wisdom: score(10), charisma: score(14) },
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  spellcasting: { slots: { 1: { total: 4, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true }] }, ...over,
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] };
const block = () => ({ creatureType: 'Medium humanoid', ac: 13, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aldra, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: brannoc, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 90, max: 90, temp: 0 }, statBlock: block() },
];
type Answer = { ok: boolean; error?: string; id?: string; applied?: unknown; damage?: number; warning?: string; eventId?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const mode = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects, effectClock: 'auto' } } });
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const put = (effect: Effect, over: object) => prisma.activeEffect.create({ data: { campaignId, effect: toJson(effect), ...over } });
const gmLines = () => heard.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);
async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('timed out');
}
const io = () => getSocketInstance()!;
beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `quiet-${who}-${run}@test.mistwarden.local`, displayName: `Quiet ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Quiet ${run}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  aldra = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheetOf('Aldra')) } })).id;
  brannoc = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheetOf('Brannoc')) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aldra] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [brannoc] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});
beforeEach(async () => {
  clearState(campaignId);
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.timeClock.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheetOf('Aldra')) } });
  await prisma.character.update({ where: { id: brannoc }, data: { data: toJson(sheetOf('Brannoc')) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await mode('auto');
  for (const who of WHO) heard[who].length = 0;
});
afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
});


const token = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const change = async (id: string, over: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === id ? { ...t, ...over } : t))) } });
/** A token walks to a square, and what follows a move follows. */
const walk = async (id: string, x: number, y: number) => {
  const from = (await token(id)).position;
  await change(id, { position: { x, y } });
  await afterTokenMoved({ campaignId, mapId, tokenId: id, from, to: { x, y }, kind: 'move' });
};
/** A field of 10 feet around the middle of the square 7, 7 (rows count from the bottom), or around a token. */
const field = async (over: object = {}) => {
  const area = await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 375, anchorY: 125, sizeFt: 10, label: 'Antimagic Field', ...over } });
  await syncZones(io(), campaignId, mapId);
  return area;
};
const conditions = async (id: string) => (await token(id)).conditions;
const held = async () => {
  const row = await put(srdSpellEffect('hold person')!, { targetTokenId: 'orc', remainingRounds: 10 });
  await setEffectConditions(io(), campaignId, [row.id]);
  return row;
};
type Field = { areaId: string; paused: boolean; creatures: Array<{ tokenId: string; effects: Array<{ name: string }>; items: string[]; gone: boolean; byHand: string[] }> };
const list = async () => (await ask('gm', 'antimagic.list', {}) as unknown as { fields: Field[] }).fields;

it('a condition a spell gave pauses in the field and comes back outside; one without magic stays', async () => {
  await held();
  const poison = await put({ name: 'Poisoned', source: { kind: 'manual', name: 'Poisoned' }, modifiers: [{ kind: 'condition', condition: 'poisoned' }] }, { targetTokenId: 'orc' });
  await setEffectConditions(io(), campaignId, [poison.id]);
  expect((await conditions('orc')).map((c) => c.toLowerCase()).sort()).toEqual(['paralyzed', 'poisoned']);
  await field();
  await walk('orc', 7, 7);
  expect((await conditions('orc')).map((c) => c.toLowerCase())).toEqual(['poisoned']);
  await walk('orc', 3, 1);
  expect((await conditions('orc')).map((c) => c.toLowerCase()).sort()).toEqual(['paralyzed', 'poisoned']);
  expect((await rows()).map((r) => (r.effect as { name: string }).name).sort()).toEqual(['Hold Person', 'Poisoned']);
});

it('it comes back as well when the field ends', async () => {
  await held();
  const area = await field();
  await walk('orc', 7, 7);
  expect(await conditions('orc')).toEqual([]);
  expect(await ask('gm', 'area:remove', { mapId, areaId: area.id })).toMatchObject({ ok: true });
  await until(async () => (await conditions('orc')).length === 1);
});

it('its turn hooks do not run there, and its clock does', async () => {
  const row = await held();
  await field();
  await walk('orc', 7, 7);
  setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: ['orc', 'pc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: tokenId === 'orc' ? 'npc' as const : 'player' as const, disposition: null, characterId: null })) });
  heard.gm.length = 0;
  await onTurnChange(io(), campaignId, { prev: 'orc', next: 'pc', roundWrapped: true });
  expect(gmLines().filter((t) => t.includes('Hold Person'))).toEqual([]);
  expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id: row.id } })).remainingRounds).toBe(9);
});

it('no spell is cast in it, into it or out of it; the DM is warned', async () => {
  await field();
  const cast = (who: Who, target: string) => ask(who, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [target], spell: { name: 'Water Breathing', slotLevel: 3 } });
  expect(await cast('alice', 'bob')).toMatchObject({ ok: true });
  await walk('bob', 7, 7);
  expect(await cast('alice', 'bob')).toMatchObject({ ok: false, error: 'No magic works where Brannoc is' });
  expect(await cast('gm', 'bob')).toMatchObject({ ok: true, warning: expect.stringContaining('No magic works') });
  await walk('bob', 2, 1);
  await walk('pc', 7, 7);
  expect(await cast('alice', 'bob')).toMatchObject({ ok: false, error: 'The caster cannot cast spells now' });
});

it('a field the players are not sent refuses nothing and tells the DM', async () => {
  await field({ audience: 'GM' });
  await walk('bob', 7, 7);
  const answer = await ask('alice', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], spell: { name: 'Water Breathing', slotLevel: 3 } });
  expect(answer.ok).toBe(true);
  expect(JSON.stringify(answer)).not.toMatch(/magic/i);
  await until(() => gmLines().some((t) => t.includes('no magic works')));
  expect(JSON.stringify(heard.alice.concat(heard.bob))).not.toMatch(/Antimagic|noMagic|no magic works/);
});

it('a summoned creature is gone while it stands in it, and back at the nearest free place', async () => {
  await change('orc', { summon: { casterCharacterId: aldra, casterTokenId: 'pc', spell: 'Conjure Animals', slotLevel: 3, concentration: false, effectId: null, castAt: null } });
  const area = await field();
  await walk('orc', 7, 7);
  expect(await token('orc')).toMatchObject({ visible: false, away: { hid: true } });
  await change('bob', { position: { x: 7, y: 7 } });
  await ask('gm', 'area:remove', { mapId, areaId: area.id });
  await until(async () => (await token('orc')).visible === true);
  const back = await token('orc');
  expect(back.away).toBeUndefined();
  expect(Math.max(Math.abs(back.position.x - 7), Math.abs(back.position.y - 7))).toBe(1);
});

it('a hidden summoned creature is not shown by it', async () => {
  await change('orc', { visible: false, summon: { casterCharacterId: aldra, casterTokenId: 'pc', spell: 'Conjure Animals', slotLevel: 3, concentration: false, effectId: null, castAt: null } });
  await field();
  await walk('orc', 7, 7);
  await walk('orc', 3, 1);
  expect(await token('orc')).toMatchObject({ visible: false });
});

it('moves with its caster, who stands in it', async () => {
  await held();
  await field({ followTokenId: 'pc', anchorX: 75, anchorY: 425 });
  expect(await conditions('orc')).toEqual([]);
  await walk('pc', 8, 8);
  expect(await conditions('orc')).toHaveLength(1);
});

it('another spell\'s area does nothing to who stands in it', async () => {
  const slow = await field({ label: 'Spirit Guardians', effect: 'slowed' });
  await walk('orc', 7, 7);
  const zoneRows = async () => (await rows()).filter((r) => (r.effect as { source: { id?: string } }).source.id === slow.id).length;
  expect(await zoneRows()).toBe(1);
  await field();
  expect(await zoneRows()).toBe(0);
});

it('tells the DM what pauses, when it changes and when asked; a player is refused', async () => {
  await prisma.character.update({ where: { id: brannoc }, data: { data: toJson(sheetOf('Brannoc', { inventory: [{ name: '+1 Mace', equipped: true }, { name: 'Rope', equipped: true }] })) } });
  await put(srdSpellEffect('bless')!, { targetCharacterId: brannoc, remainingRounds: 10 });
  await field();
  heard.gm.length = 0;
  await walk('bob', 7, 7);
  const entry = { paused: true, creatures: [{ tokenId: 'bob', effects: [{ name: 'Bless' }], items: ['+1 Mace'], gone: false, byHand: [] }] };
  await until(() => heard.gm.some(([e]) => e === 'antimagic.state'));
  expect((heard.gm.filter(([e]) => e === 'antimagic.state').at(-1)![1] as { fields: Field[] }).fields).toMatchObject([entry]);
  expect(await list()).toMatchObject([entry]);
  expect(await ask('bob', 'antimagic.list', {})).toMatchObject({ ok: false });
  expect(heard.alice.concat(heard.bob).some(([e]) => e === 'antimagic.state')).toBe(false);
});

it('by hand pauses nothing and lists what would', async () => {
  await mode('manual');
  await held();
  await field();
  await walk('orc', 7, 7);
  expect(await conditions('orc')).toHaveLength(1);
  expect(await list()).toMatchObject([{ paused: false, creatures: [{ tokenId: 'orc', effects: [{ name: 'Hold Person' }] }] }]);
});

describe('whose label counts', () => {
  const quiet = async () => (await rows()).some((r) => JSON.stringify(r.effect).includes('noMagic'));

  it('a player\'s drawing with the name mutes nothing and is not on the list; a DM\'s and nobody\'s does', async () => {
    await walk('orc', 7, 7);
    await field({ authorId: ids.alice });
    expect(await quiet()).toBe(false);
    expect(await list()).toEqual([]);
    for (const authorId of [ids.gm, null]) {
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await field({ authorId });
      expect(await quiet()).toBe(true);
    }
  });

  it('a player\'s area cast from the spell counts', async () => {
    const spell = await prisma.spellTemplate.create({ data: { campaignId, name: 'Antimagic Field', level: 8, school: 'abjuration' } as never });
    await walk('orc', 7, 7);
    await field({ authorId: ids.alice, spellId: spell.id, label: 'Mine' });
    expect(await quiet()).toBe(true);
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await prisma.spellTemplate.delete({ where: { id: spell.id } });
  });
});

describe('a creature on another plane over the field', () => {
  const away = () => ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: srdSpellEffect('etherealness') }) as Promise<Answer & { applied: string[] }>;
  const zoned = async () => (await rows()).filter((r) => (r.effect as { source: { kind: string } }).source.kind === 'area').length;

  it('is in none of the world\'s zones, is listed as away, and is in them once it is back', async () => {
    await field({ label: 'Spirit Guardians', effect: 'slowed' });
    await walk('orc', 7, 7);
    expect(await zoned()).toBe(1);
    const { applied } = await away();
    expect(await zoned()).toBe(0);
    await field();
    expect(await zoned()).toBe(0);
    expect(await list()).toMatchObject([{ creatures: [{ tokenId: 'orc', away: true, effects: [{ name: 'Etherealness' }] }] }]);
    await ask('gm', 'effect.end', { id: applied[0] });
    expect(await token('orc')).toMatchObject({ layer: 'token' });
    expect(await zoned()).toBe(1);
  });

  it('is not hurt by a zone of the world', async () => {
    const area = await field({ label: 'Moonbeam', effect: 'damage', damage: '2d10', damageType: 'radiant' });
    await walk('orc', 7, 7);
    await away();
    await change('orc', { hp: { current: 90, max: 90, temp: 0 } });
    const row = { id: 'x', targetCharacterId: null, targetTokenId: 'orc', sourceCharacterId: null, sourceTokenId: null, hidden: false };
    heard.gm.length = 0;
    await zoneDamage(io(), campaignId, area, row as never, await token('orc'), undefined, 'turnStart' as never);
    expect(heard.gm.filter(([e]) => e.startsWith('dice.rolled'))).toEqual([]);
    expect((await token('orc')).hp).toMatchObject({ current: 90 });
  });

  /** The orc, away or here, goes through on the pc's turn of a fight, by a move that says no way: a crossing the server can only guess. */
  const through = async () => {
    setState(campaignId, { active: true, round: 1, turnId: randomUUID(), currentTokenId: 'pc', combatants: ['pc', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: null })) });
    await change('orc', { position: { x: 3, y: 7 } });
    heard.gm.length = 0;
    await walk('orc', 9, 7);
    // What was sent to the DM before this question's answer has arrived with it.
    await list();
    return heard.gm.filter(([e]) => e === 'trigger.fired' || e === 'effect.hook').length;
  };

  it('is asked nothing by a zone it goes through, nor proposed to the DM', async () => {
    await field({ label: 'Moonbeam', effect: 'damage', damage: '2d10', damageType: 'radiant', sizeFt: 5 });
    expect(await through()).toBe(1);
    await away();
    expect(await through()).toBe(0);
  });

  it('nor by an aura that asks a save of who enters it', async () => {
    await change('bob', { position: { x: 6, y: 7 } });
    const aura = { name: 'Dread', source: { kind: 'feature', name: 'Dread' }, modifiers: [{ kind: 'aura', feet: 5, reach: 'all', grants: { save: { ability: 'wis', dc: 10, gives: 'frightened', on: 'enter' } } }] };
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'bob' }], effect: aura })).toMatchObject({ ok: true });
    expect(await through()).toBe(1);
    await away();
    expect(await through()).toBe(0);
  });

  it('the hook that brings it back runs in a field, and the one that takes it away does not', () => {
    const on = (effect: unknown, id: string) => ({ id, targetCharacterId: aldra, targetTokenId: null, effect }) as never;
    const noMagic = { name: 'Antimagic Field', source: { kind: 'area', name: 'x', id: 'a' }, modifiers: [{ kind: 'knack', does: 'noMagic' }] };
    const left = withoutMuted([on(noMagic, 'f'), on(srdSpellEffect('blink'), 'b'), on(srdSpellEffect('hold person'), 'h')]) as Array<{ id: string; effect: Effect }>;
    expect(left.map((r) => r.id)).toEqual(['f', 'b']);
    expect(left[1].effect.hooks).toEqual([{ at: 'turnStart', of: 'target', action: { blink: 'back' } }]);
  });
});

it('reads no more than it has to where no field and nobody away is there', async () => {
  // A scene of its own: what the tests before set off may still read theirs.
  const still = await prisma.map.create({ data: { campaignId, name: 'Still', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } });
  const find = jest.spyOn(prisma.map, 'findUnique');
  await settleAntimagic(io(), campaignId, still.id, new Set(), false, readTokens(still.tokens));
  expect(find.mock.calls.filter(([asked]) => asked.where.id === still.id)).toEqual([]);
  find.mockRestore();
});
