// Added for Mistwarden on 2027-01-02.
/**
 * What a failed save leaves for long (services/spellResults.ts): Feeblemind on a sheet and on a creature, its save after 30 days,
 * Contagion's three saves each way, a geas defied, and the spells that end them. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestUser, cleanupCampaigns, cleanupUsers } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { sheetAbilityScore } from '../../utils/rules/fifthEdition';
import { lastingChanges, lastingEntry } from '../../utils/rules/effects/lasting';
import type { Effect } from '../../utils/rules/effects/model';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { onTurnChange, passTime } from '../../services/effectClock';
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
const mode = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const data = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
const put = (effect: Effect, over: object) => prisma.activeEffect.create({ data: { campaignId, effect: toJson(effect), ...over } });
const gmLines = () => heard.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);
async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('timed out');
}
const io = () => getSocketInstance()!;
/** Feeblemind at Brannoc and the orc, its save failed by the DC. */
const feeble = (targetTokenIds: string[]) => ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds, ability: 'int', dc: 35, spell: { name: 'Feeblemind', slotLevel: 8 } });
const withDc = (name: string, dc: number): Effect => {
  const effect = srdSpellEffect(name)!;
  return { ...effect, hooks: effect.hooks?.map((h) => ('save' in h.action ? { ...h, action: { ...h.action, save: { ...h.action.save, dc } } } : h)) };
};

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `results-${who}-${run}@test.mistwarden.local`, displayName: `Results ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Results ${run}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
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

describe('Feeblemind', () => {
  it('sets both scores on a character\'s sheet, and is an effect on a creature without one', async () => {
    const { ok, eventId } = await feeble(['bob', 'orc']);
    expect(ok).toBe(true);
    // Brannoc's save is his player's to roll: the DM goes on without it.
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(async () => lastingChanges(await data(brannoc)).length === 1);
    const sheet = await data(brannoc);
    expect(sheetAbilityScore(sheet, 'intelligence', 16)).toBe(1);
    expect(sheetAbilityScore(sheet, 'charisma', 14)).toBe(1);
    expect(lastingChanges(sheet)[0]).toMatchObject({ name: 'Feeblemind', lasting: { ends: 'greaterRestoration', spell: { key: 'feeblemind', dc: 35, minutes: 0 } } });
    await until(async () => (await rows()).length === 1);
    expect((await rows())[0]).toMatchObject({ targetTokenId: 'orc', targetCharacterId: null });
    const event = await prisma.combatEvent.findFirstOrThrow({ where: { campaignId }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(event)).not.toContain('"proposed"');
  });

  it('by hand puts nothing on, and the DM gives and ends it', async () => {
    await mode('manual');
    expect(await feeble(['bob'])).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(lastingChanges(await data(brannoc))).toEqual([]);
    const given = await ask('gm', 'character.lasting.give', { characterId: brannoc, change: { kind: 'spell', spell: 'feeblemind', dc: 17 }, source: 'Feeblemind', ends: 'greaterRestoration' });
    expect(given).toMatchObject({ ok: true });
    expect(await ask('gm', 'character.lasting.end', { characterId: brannoc, id: given.id })).toMatchObject({ ok: true });
    expect(sheetAbilityScore(await data(brannoc), 'intelligence', 16)).toBe(16);
  });

  const mindless = (dc: number) => sheetOf('Aldra', { activeEffects: [lastingEntry({ kind: 'spell', spell: 'feeblemind', dc }, { id: 'f1', source: 'Feeblemind', ends: 'greaterRestoration', givenAt: '2027-01-02T10:00:00.000Z' })] });
  const castAt = (who: Who) => ask(who, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], spell: { name: 'Water Breathing', slotLevel: 3 } });

  it('keeps its bearer from casting: refused on auto, warned on suggest, the DM warned', async () => {
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson(mindless(15)) } });
    expect(await castAt('alice')).toMatchObject({ ok: false, error: 'The caster cannot cast spells now' });
    expect(await castAt('gm')).toMatchObject({ ok: true, warning: expect.stringContaining('cannot cast spells') });
    await mode('suggest');
    expect(await castAt('alice')).toMatchObject({ ok: true, warning: expect.stringContaining('cannot cast spells') });
  });

  it('a hidden effect that keeps it from casting is told to the DM alone', async () => {
    await put(srdSpellEffect('feeblemind')!, { targetCharacterId: aldra, hidden: true });
    expect(await castAt('alice')).toEqual(expect.not.objectContaining({ warning: expect.stringContaining('cannot cast') }));
    await until(() => gmLines().some((t) => t.includes('keeps it from')));
    expect(JSON.stringify(heard.alice.filter(([e]) => e === 'effect.hook'))).not.toContain('keeps it from');
  });

  it('asks its save again once 30 days have passed, and a success ends it', async () => {
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson(mindless(1)) } });
    await passTime(io(), campaignId, { minutes: 29 * 1440 });
    expect(lastingChanges(await data(aldra))[0].lasting.spell).toMatchObject({ minutes: 29 * 1440 });
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson({ ...(await data(aldra)), stats: { ...sheetOf('x').stats, intelligence: score(30) } }) } });
    const entry = lastingChanges(await data(aldra))[0];
    // A save of 1 - 5 can miss a DC of 1, so the DC is not known to be met by chance: proficiency makes it sure.
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson({ ...(await data(aldra)), savingThrows: { intelligence: { proficient: true } }, activeEffects: [{ ...entry, modifiers: entry.modifiers.slice(1) }] }) } });
    await passTime(io(), campaignId, { minutes: 1440 });
    await until(async () => lastingChanges(await data(aldra)).length === 0);
    expect(gmLines().some((t) => t.includes('Feeblemind on Aldra: 30 days have passed, and its save succeeds. It ends.'))).toBe(true);
  });

  it('a failed one leaves it, and on suggest a success is the DM\'s to carry out', async () => {
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson(mindless(40)) } });
    await passTime(io(), campaignId, { minutes: 30 * 1440 });
    await until(() => gmLines().some((t) => t.includes('its save fails')));
    expect(lastingChanges(await data(aldra))[0].lasting.spell).toMatchObject({ minutes: 0 });
  });
});

describe('Contagion', () => {
  const turn = () => onTurnChange(io(), campaignId, { prev: 'orc', next: 'pc', roundWrapped: false });
  const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: ['orc', 'pc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: tokenId === 'orc' ? 'npc' as const : 'player' as const, disposition: null, characterId: null })) });
  const effect = async () => (await rows())[0]?.effect as unknown as Effect | undefined;

  it('three failures end the saves, and it stays', async () => {
    fight();
    await put(withDc('contagion (filth fever)', 35), { targetTokenId: 'orc', remainingRounds: 100800 });
    for (let i = 1; i <= 3; i++) {
      await turn();
      expect((await effect())?.tallied).toEqual({ passed: 0, failed: i });
    }
    expect((await effect())?.hooks ?? []).toEqual([]);
    expect(gmLines().at(-1)).toContain('without more saves');
    await turn();
    expect((await effect())?.tallied).toEqual({ passed: 0, failed: 3 });
  });

  it('on suggest the third success ends the saves, and the DM ends it', async () => {
    fight();
    await put(withDc('contagion (seizure)', 1), { targetTokenId: 'orc', remainingRounds: 100800 });
    await turn();
    await turn();
    expect(await rows()).toHaveLength(1);
    await mode('suggest');
    await turn();
    expect(await rows()).toHaveLength(1);
    expect(gmLines().at(-1)).toContain('the DM may end it');
    // The count is over: no fourth save, whatever the mode is by then.
    const told = gmLines().length;
    await turn();
    await mode('auto');
    await turn();
    expect(gmLines()).toHaveLength(told);
    expect((await effect())?.tallied).toEqual({ passed: 3, failed: 0 });
    expect((await effect())?.hooks ?? []).toEqual([]);
  });

  it('three successes end it on auto', async () => {
    fight();
    await put(withDc('contagion (seizure)', 1), { targetTokenId: 'orc', remainingRounds: 100800 });
    for (let i = 0; i < 3; i++) await turn();
    expect(await rows()).toHaveLength(0);
  });

  it('by hand only says what is owed', async () => {
    fight();
    await mode('manual');
    await put(withDc('contagion (seizure)', 1), { targetTokenId: 'orc', remainingRounds: 100800 });
    await turn();
    expect((await effect())?.tallied).toBeUndefined();
    expect(gmLines().at(-1)).toContain('3 successes end it');
  });

  it('does not take hold of who is immune to disease, and the player is not told why', async () => {
    await put({ name: 'Hale', source: { kind: 'manual', name: 'Hale' }, modifiers: [{ kind: 'conditionImmunity', conditions: ['disease'] }] }, { targetTokenId: 'orc' });
    const apply = (who: Who) => ask(who, 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: srdSpellEffect('contagion (seizure)'), ...(who === 'alice' && { sourceCharacterId: aldra }) });
    expect(await apply('gm')).toMatchObject({ ok: false, error: expect.stringContaining('Immune to disease') });
    expect(await apply('alice')).toMatchObject({ ok: false, error: 'That creature cannot have this disease' });
  });
});

describe('Geas', () => {
  it('deals its damage once a day when the DM says it was defied', async () => {
    const row = await put(srdSpellEffect('geas')!, { targetCharacterId: brannoc, remainingRounds: 432000 });
    expect(await ask('alice', 'effect.defied', { id: row.id })).toMatchObject({ ok: false });
    const first = await ask('gm', 'effect.defied', { id: row.id });
    expect(first).toMatchObject({ ok: true, applied: true });
    expect((await data(brannoc)).hp).toMatchObject({ current: 300 - first.damage! });
    expect(await ask('gm', 'effect.defied', { id: row.id })).toMatchObject({ ok: false, error: expect.stringContaining('for the day') });
    await passTime(io(), campaignId, { minutes: 1440 });
    expect(await ask('gm', 'effect.defied', { id: row.id })).toMatchObject({ ok: true });
  });

  it('on a creature without a sheet too; by hand it is only told', async () => {
    const row = await put(srdSpellEffect('geas')!, { targetTokenId: 'orc', remainingRounds: 432000 });
    await mode('manual');
    expect(await ask('gm', 'effect.defied', { id: row.id })).toMatchObject({ ok: true, applied: false });
    await prisma.timeClock.deleteMany({ where: { campaignId } });
    await mode('auto');
    expect(await ask('gm', 'effect.defied', { id: row.id })).toMatchObject({ ok: true, applied: true });
  });

  it('refuses an effect that is no geas', async () => {
    const row = await put(srdSpellEffect('bless')!, { targetTokenId: 'orc', remainingRounds: 10 });
    expect(await ask('gm', 'effect.defied', { id: row.id })).toMatchObject({ ok: false, error: 'That effect is no geas' });
  });
});

describe('the spells that end them', () => {
  const cast = (who: Who, name: string, target: string) => ask(who, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [target], spell: { name, slotLevel: 5 } });

  it('Remove Curse ends a geas at once for the DM, and asks the DM for a player\'s cast', async () => {
    await put(srdSpellEffect('geas')!, { targetCharacterId: brannoc, remainingRounds: 432000 });
    await cast('gm', 'Remove Curse', 'bob');
    await until(async () => (await rows()).length === 0);
    const again = await put(srdSpellEffect('geas')!, { targetCharacterId: brannoc, remainingRounds: 432000 });
    await cast('alice', 'Remove Curse', 'bob');
    await until(() => heard.gm.some(([e]) => e === 'character.lasting.offer'));
    expect(heard.alice.concat(heard.bob).some(([e]) => e === 'character.lasting.offer')).toBe(false);
    const offer = heard.gm.find(([e]) => e === 'character.lasting.offer')![1] as { eventId: string; by: string; changes: Array<{ ids: string[] }> };
    expect(offer.changes.map((c) => c.ids)).toEqual([[again.id]]);
    expect(await ask('gm', 'character.lasting.end', { characterId: brannoc, ids: [again.id], by: offer.by, eventId: offer.eventId })).toMatchObject({ ok: true, ended: [again.id] });
    expect(await rows()).toHaveLength(0);
  });

  it('Lesser Restoration ends a Contagion, on a creature without a sheet too, and no geas', async () => {
    await put(srdSpellEffect('contagion (flesh rot)')!, { targetTokenId: 'orc', remainingRounds: 100 });
    await put(srdSpellEffect('geas')!, { targetTokenId: 'orc', remainingRounds: 100 });
    await cast('gm', 'Lesser Restoration', 'orc');
    await until(async () => (await rows()).length === 1);
    expect((await rows())[0].effect).toMatchObject({ name: 'Geas' });
  });
});
