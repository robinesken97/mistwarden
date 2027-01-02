// Added for Mistwarden on 2027-01-02.
/**
 * The DM's Undo of an applied combat event (services/takeBack.ts) over real sockets: each kind of change, two hits in both orders, what somebody
 * changed since, the undo undone, two DMs at once, a reload, a token without a sheet, a sheet two tokens share and a hidden creature.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { holdOwnerCreates } from '../../utils/ownerLimit';
import { recordSpent } from '../../services/appliedChanges';
import { clearOffers } from '../../services/reactions';
import { takeSpellSlot } from '../../utils/featureSpend';
import { pastCombatEvents } from '../../services/combatEvents';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { lastingChanges } from '../../utils/rules/effects/lasting';
import { sheetAbilityScore } from '../../utils/rules/fifthEdition';
import { readTokens, toJson } from '../../utils/prisma-json';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'gm2' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'gm2', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, wizardId: string, rogueId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], gm2: [], alice: [], bob: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
};
const wizard = (over: object = {}) => ({
  characterName: 'Aldra', classes: [{ name: 'Wizard', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2, spellcastingAbility: 'intelligence', acMode: 'computed',
  stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [] as object[] }, ...over,
});
const rogue = (over: object = {}) => ({
  characterName: 'Brannoc', classes: [{ name: 'Fighter', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14,
  stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...over,
});

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { creatureType: 'Medium humanoid', ac: 13, savingThrows: { wis: 0, dex: 0 }, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
const npc = (id: string, name: string, x: number, more: object = {}) => ({ ...base, id, name, position: { x, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 15, max: 15, temp: 0 }, statBlock: block, ...more });
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: rogueId, controlledBy: ids.bob, type: 'player', hp: null },
  npc('orc', 'Orc', 3), npc('orc2', 'Orc two', 4), npc('lurker', 'Lurker', 5, { visible: false }),
  { ...base, id: 'crate', name: 'Crate', position: { x: 6, y: 1 }, controlledBy: null, type: 'object', disposition: null, hp: { current: 18, max: 18, temp: 0 }, object: { substance: 'wood' } },
];
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null });

type Answer = { ok: boolean; error?: string; eventId?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent).at(-1);
const quiet = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const put = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
const changed = (changes: Record<string, object>) => put(tokens().map((t) => ({ ...t, ...changes[t.id] })));
const sheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
type Sheet = ReturnType<typeof wizard> & { hp: { current: number; temporary: number; form?: { current: number } }; concentration?: { spell: string; pendingSaves?: unknown[] } | null; conditions?: string[] };
const sheetNow = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Sheet;
const token = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const rows = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } })).map((r) => [(r.effect as { name: string }).name, r.targetCharacterId ?? r.targetTokenId]);

/** An attack that hits for this much, applied at once. */
const hit = async (target: string, amount: number, over: object = {}): Promise<string> => {
  const done = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc2', targetTokenId: target, roll: { expression: '1d1+29' }, damage: { expression: `1d1+${amount - 1}`, parts: [{ expression: `1d1+${amount - 1}`, type: 'fire' }] }, ...over });
  expect(done).toMatchObject({ ok: true });
  return done.eventId!;
};
/** A form as services/transform.ts keeps it on the sheet. */
const FORM = { creatureId: 'gone', name: 'Bear', current: 9, maximum: 20, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [] as object[] };
/** Fire that Brannoc lets happen to him, whatever his Armor Class is in a form. */
const burn = async (amount: number): Promise<string> => {
  const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc2', targetTokenIds: ['bob'], ability: 'dex', dc: 35, damage: { expression: `1d1+${amount - 1}`, parts: [{ expression: `1d1+${amount - 1}`, type: 'fire' }] } });
  expect(await ask('gm', 'combat.save', { eventId, tokenId: 'bob', choice: 'fail' })).toMatchObject({ ok: true });
  return eventId!;
};
const undo = (eventId: string, more: object = {}, who: Who = 'gm') => ask(who, 'combat.undo', { eventId, ...more });

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `takeback-${who}-${runId}@test.mistwarden.local`, displayName: `Takeback ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Takeback ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
  rogueId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(rogue()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.gm2, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [rogueId] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  setState(campaignId, { active: true, round: 1, currentTokenId: 'orc2', combatants: [combatant('orc2', 'npc'), combatant('orc', 'npc'), combatant('pc', 'player'), combatant('bob', 'player')] });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await put(tokens());
  await sheet(wizardId, wizard());
  await sheet(rogueId, rogue());
  await automation({ effects: 'auto', deathSaves: 'auto', concentration: 'auto' });
  await quiet(700);
  for (const who of WHO) heard[who] = [];
});

describe('hit points', () => {
  it('of a token without a sheet: back, and on again', async () => {
    const id = await hit('orc', 8);
    expect((await token('orc')).hp).toMatchObject({ current: 7 });
    expect(last('gm', id)).toMatchObject({ stage: 'applied', undoable: true });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 15 });
    expect(last('gm', id)).toMatchObject({ stage: 'applied', targets: [{ takenBack: true, damage: { amount: 8 } }] });
    expect(await undo(id)).toMatchObject({ ok: false, error: 'That is taken back already' });
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 7 });
    expect(last('gm', id)!.targets[0].takenBack).toBeUndefined();
    expect(await undo(id)).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 15 });
  });

  it.each([['the first first', 0], ['the second first', 1]])('two hits past 0, %s', async (_, first) => {
    const hits = [await hit('orc', 10), await hit('orc', 10)];
    expect((await token('orc')).hp).toMatchObject({ current: 0 });
    expect(await undo(hits[first])).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 5 });
    expect(await undo(hits[1 - first])).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 15 });
    expect(await undo(hits[first], { again: true })).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 5 });
  });

  it('healing, held by the maximum, with temporary hit points left alone', async () => {
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 25, temporary: 4 } }));
    const done = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], heal: { expression: '1d1+9' }, spell: { name: 'Cure Wounds', slotLevel: 1 } });
    expect(done).toMatchObject({ ok: true });
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 30, temporary: 4 });
    expect(await undo(done.eventId!)).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 25, temporary: 4 });
  });

  it('temporary hit points and the pool of a form', async () => {
    const form = FORM;
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 30, temporary: 3, form } }));
    const id = await burn(7);
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 30, temporary: 0, form: { current: 5 } });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 30, temporary: 3, form: { current: 9 } });
  });

  it('a form the hit ended is back: its hit points, its look on the map and the row that times it', async () => {
    const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: rogueId, sourceCharacterId: rogueId, remainingRounds: 50, effect: toJson({ name: 'Wild Shape', source: { kind: 'feature', name: 'Wild Shape' }, modifiers: [] }) } });
    const form = { ...FORM, effectId: row.id, looks: [{ tokenId: 'bob', imageUrl: '', size: { width: 1, height: 1 } }] };
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 30, temporary: 0, form } }));
    await changed({ bob: { size: { width: 2, height: 2 } } });
    const id = await burn(12);
    await quiet();
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 27 });
    expect((await sheetNow(rogueId)).hp.form).toBeUndefined();
    expect([(await token('bob')).size.width, await rows()]).toEqual([1, []]);
    expect(await undo(id)).toEqual({ ok: true });
    expect(last('gm', id)!.targets[0].leftAsIs).toBeUndefined();
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 30, form: { current: 9, maximum: 20, name: 'Bear', effectId: row.id } });
    expect([(await token('bob')).size.width, await rows()]).toEqual([2, [['Wild Shape', rogueId]]]);
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.form).toBeUndefined();
    expect([(await sheetNow(rogueId)).hp.current, (await token('bob')).size.width, await rows()]).toEqual([27, 1, []]);
  });

  it('of an object', async () => {
    const id = await hit('crate', 18);
    expect((await token('crate')).hp).toMatchObject({ current: 0 });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await token('crate')).hp).toMatchObject({ current: 18 });
  });

  it('a character felled: out of unconscious and prone, its death saves as they were, whichever of two hits goes', async () => {
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 6, temporary: 0 } }));
    const felled = await hit('bob', 8);
    await quiet();
    expect((await sheetNow(rogueId)).conditions).toEqual(expect.arrayContaining(['unconscious']));
    const more = await hit('bob', 3);
    expect((await sheetNow(rogueId)).deathSaves.failures).toBeGreaterThan(0);
    expect(await undo(more)).toEqual({ ok: true });
    expect(await sheetNow(rogueId)).toMatchObject({ hp: { current: 0 }, deathSaves: { failures: 0 } });
    expect(await undo(more, { again: true })).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).deathSaves.failures).toBeGreaterThan(0);
    expect(await undo(felled)).toEqual({ ok: true });
    await quiet();
    expect(await sheetNow(rogueId)).toMatchObject({ hp: { current: 3 }, deathSaves: { successes: 0, failures: 0 } });
    expect((await sheetNow(rogueId)).conditions ?? []).not.toContain('unconscious');
    expect(await rows()).toEqual([]);
  });

  it('a kill is no longer down in the order of the fight', async () => {
    const id = await hit('orc', 15);
    const shown = () => (heard.gm.filter(([e]) => e === 'initiative.state').at(-1)![1] as { combatants: Array<{ tokenId: string; hp: { current: number } | null }> }).combatants.find((c) => c.tokenId === 'orc')!.hp;
    expect(shown()).toMatchObject({ current: 0 });
    expect(await undo(id)).toEqual({ ok: true });
    expect(shown()).toMatchObject({ current: 15 });
  });
});

describe('what hangs on it', () => {
  it.each([
    ['Relentless (Recharges after a Short or Long Rest)', { spent: ['Relentless'] }], ['Relentless (1/Day)', { dailyUsed: { Relentless: 1 } }],
  ])('a hit that %s survived gives its use back, and takes it again', async (name, used) => {
    const keeps = { statBlock: { ...block, traits: [{ name, description: 'If the orc takes 14 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.' }] } };
    await changed({ orc: { ...keeps, hp: { current: 12, max: 15, temp: 0 } } });
    const id = await hit('orc', 13);
    expect(await token('orc')).toMatchObject({ hp: { current: 1 }, creatureState: used });
    expect(await undo(id)).toEqual({ ok: true });
    const back = await token('orc');
    expect(back.hp).toMatchObject({ current: 12 });
    expect(JSON.stringify(back.creatureState ?? {})).not.toContain('Relentless');
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    expect(await token('orc')).toMatchObject({ hp: { current: 1 }, creatureState: used });
    expect(await undo(id)).toEqual({ ok: true });
    // It holds once more.
    await hit('orc', 13);
    expect((await token('orc')).hp).toMatchObject({ current: 1 });
    await hit('orc', 2);
    expect((await token('orc')).hp).toMatchObject({ current: 0 });
  });

  const twice = { statBlock: { ...block, traits: [{ name: 'Relentless (2/Day)', description: 'If the orc takes 14 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.' }] }, hp: { current: 5, max: 15, temp: 0 } };
  const usesOf = async () => ((await token('orc')).creatureState as { dailyUsed?: Record<string, number> } | null | undefined)?.dailyUsed?.Relentless ?? 0;
  it.each([['first', 0, {}], ['second', 1, {}], ['first, with other uses spent before', 0, { dailyUsed: { Howl: 1 } }]])('of two hits that Relentless (2/Day) survived, the %s gives one use back, and the other the other', async (_, at, spent) => {
    await changed({ orc: { ...twice, creatureState: spent } });
    const hits = [await hit('orc', 7), await hit('orc', 7)];
    expect([await usesOf(), (await token('orc')).hp!.current]).toEqual([2, 1]);
    expect(await undo(hits[at])).toEqual({ ok: true });
    expect(await usesOf()).toBe(1);
    expect(await undo(hits[at], { again: true })).toEqual({ ok: true });
    expect(await usesOf()).toBe(2);
    expect(await undo(hits[at])).toEqual({ ok: true });
    expect(await undo(hits[1 - at])).toEqual({ ok: true });
    expect([await usesOf(), (await token('orc')).hp!.current]).toEqual([0, 5]);
    expect(((await token('orc')).creatureState as { dailyUsed?: unknown } | null)?.dailyUsed ?? {}).toEqual((spent as { dailyUsed?: unknown }).dailyUsed ?? {});
  });

  it('a use that comes back after a rest comes back too where something else was spent since', async () => {
    await changed({ orc: { ...twice, statBlock: { ...block, traits: [{ ...twice.statBlock.traits[0], name: 'Relentless (Recharges after a Long Rest)' }], actions: [{ name: 'Breath (Recharge 5-6)', description: 'It breathes.' }] } } });
    const id = await hit('orc', 7);
    expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'orc', recharge: { key: 'Breath', ready: false } })).toMatchObject({ ok: true });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await token('orc')).creatureState).toMatchObject({ spent: ['Breath'] });
  });

  it('the hit before one that Relentless survived: nobody is left above or below what the second one leaves', async () => {
    await changed({ orc: { statBlock: { ...block, traits: [{ name: 'Relentless (1/Day)', description: 'If the orc takes 14 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.' }] } } });
    const first = await hit('orc', 5);
    const second = await hit('orc', 12);
    expect((await token('orc')).hp).toMatchObject({ current: 1 });
    expect(await undo(first)).toEqual({ ok: true });
    expect((await token('orc')).hp).toMatchObject({ current: 3 });
    expect(await undo(second)).toEqual({ ok: true });
    const back = await token('orc');
    expect(back.hp).toMatchObject({ current: 15 });
    expect(JSON.stringify(back.creatureState ?? {})).not.toContain('Relentless');
  });

  it('a save owed for the damage goes, each hit its own', async () => {
    await sheet(wizardId, wizard({ concentration: { spell: 'Bless', startedAt: '2027-01-01T10:00:00.000Z' } }));
    const [a] = [await hit('pc', 5), await hit('pc', 24)];
    expect((await sheetNow(wizardId)).concentration!.pendingSaves).toHaveLength(2);
    expect(await undo(a)).toEqual({ ok: true });
    expect((await sheetNow(wizardId)).concentration!.pendingSaves).toEqual([expect.objectContaining({ damage: 24 })]);
  });

  it('a concentration that ended at 0 hit points is back with the effects it held', async () => {
    await sheet(wizardId, wizard({ hp: { maximum: 30, current: 10, temporary: 0 }, concentration: { spell: 'Hold Person', startedAt: '2027-01-01T10:00:00.000Z' } }));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: wizardId, concentrationOf: wizardId, remainingRounds: 10, effect: toJson(srdSpellEffect('hold person')), setConditions: ['paralyzed'] } });
    await changed({ orc: { conditions: ['Paralyzed'] } });
    const id = await hit('pc', 10);
    await quiet();
    expect((await sheetNow(wizardId)).concentration ?? null).toBeNull();
    expect((await token('orc')).conditions).toEqual([]);
    expect(await undo(id)).toEqual({ ok: true });
    await quiet();
    expect((await sheetNow(wizardId)).concentration).toMatchObject({ spell: 'Hold Person' });
    expect(await rows()).toEqual([['Hold Person', 'orc']]);
    expect((await token('orc')).conditions).toEqual(['Paralyzed']);
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    await quiet();
    expect((await sheetNow(wizardId)).concentration ?? null).toBeNull();
    expect((await token('orc')).conditions).toEqual([]);
  });

  it('another concentration since stays, with what the old one held gone, until the DM takes that back too', async () => {
    await sheet(wizardId, wizard({ hp: { maximum: 30, current: 10, temporary: 0 }, concentration: { spell: 'Hold Person', startedAt: '2027-01-01T10:00:00.000Z' } }));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: wizardId, concentrationOf: wizardId, effect: toJson(srdSpellEffect('hold person')) } });
    const id = await hit('pc', 10);
    await quiet();
    await sheet(wizardId, { ...(await sheetNow(wizardId)), concentration: { spell: 'Bless', startedAt: '2027-01-01T11:00:00.000Z' } });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await sheetNow(wizardId)).concentration).toMatchObject({ spell: 'Bless' });
    expect((await rows()).filter(([name]) => name === 'Hold Person')).toEqual([]);
    expect(last('gm', id)!.targets[0]).toMatchObject({ takenBack: true, leftAsIs: [{ what: 'Aldra: concentration', now: 'Bless', back: 'Hold Person' }], ranOn: ['Hold Person hung on a concentration that is not back.'] });
    expect(await undo(id, { changedToo: true })).toEqual({ ok: true });
    expect((await sheetNow(wizardId)).concentration).toMatchObject({ spell: 'Hold Person' });
    expect(await rows()).toEqual([['Hold Person', 'orc']]);
    expect(last('gm', id)!.targets[0].leftAsIs).toBeUndefined();
  });

  it('effects with their conditions, for one target and for the rest', async () => {
    const done = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc', 'orc2'], ability: 'wis', dc: 35, spell: { name: 'Hold Person', slotLevel: 2 } });
    await quiet();
    expect((await token('orc')).conditions).toEqual(['Paralyzed']);
    expect(await undo(done.eventId!, { targetTokenId: 'orc' })).toEqual({ ok: true });
    expect((await token('orc')).conditions).toEqual([]);
    expect((await token('orc2')).conditions).toEqual(['Paralyzed']);
    expect(last('gm', done.eventId!)!.targets.map((t) => t.takenBack)).toEqual([true, undefined]);
    expect(await undo(done.eventId!)).toEqual({ ok: true });
    expect(await rows()).toEqual([]);
    expect((await token('orc2')).conditions).toEqual([]);
    expect(await undo(done.eventId!, { again: true })).toEqual({ ok: true });
    expect((await token('orc')).conditions).toEqual(['Paralyzed']);
    expect((await token('orc2')).conditions).toEqual(['Paralyzed']);
  });

  it('a target that made its save is not taken back, as nothing is on it', async () => {
    await changed({ orc: { statBlock: { ...block, savingThrows: { wis: 90 } } } });
    const done = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc', 'orc2'], ability: 'wis', dc: 35, spell: { name: 'Hold Person', slotLevel: 2 } });
    expect(await undo(done.eventId!)).toEqual({ ok: true });
    expect(last('gm', done.eventId!)!.targets.map((t) => t.takenBack)).toEqual([undefined, true]);
    expect(await undo(done.eventId!, { targetTokenId: 'orc' })).toMatchObject({ ok: false });
  });

  it('a condition another effect gives too stays', async () => {
    const cast = () => ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'wis', dc: 35, spell: { name: 'Hold Person', slotLevel: 2 } });
    const first = await cast();
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', effect: toJson({ name: 'Ghoul claws', source: { kind: 'feature', name: 'Claws' }, modifiers: [{ kind: 'condition', condition: 'paralyzed' }] }) } });
    expect(await undo(first.eventId!)).toEqual({ ok: true });
    expect((await token('orc')).conditions).toEqual(['Paralyzed']);
  });

  /** The target's own card is answered with the one reaction on it. */
  const react = async (who: Who) => {
    await quiet();
    const offer = heard[who].find(([e]) => e === 'reaction.offer')?.[1] as { id: string; options: Array<{ key: string }> } | undefined;
    expect(offer).toBeDefined();
    expect(await ask(who, 'reaction.resolve', { id: offer!.id, choice: 'use', option: offer!.options[0].key })).toMatchObject({ ok: true });
    await quiet();
  };
  const reacted = (id: string) => getState(campaignId).combatants.find((c) => c.tokenId === id)!.economy?.reaction === true;

  it('what the target spent against it: its reaction and a slot', async () => {
    await sheet(rogueId, rogue({ classes: [{ name: 'Rogue', level: 5 }], spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [] } }));
    const id = await hit('bob', 8);
    await react('bob');
    expect((await sheetNow(rogueId)).hp.current).toBe(26);
    expect(reacted('bob')).toBe(true);
    // As a reaction that costs a slot pays it (services/combatEvents.ts payReaction).
    const event = (await prisma.combatEvent.findUniqueOrThrow({ where: { id } })).data as unknown as CombatEvent;
    await recordSpent(campaignId, event, 'bob', () => prisma.$transaction((tx) => takeSpellSlot(tx, rogueId, 1)));
    const slots = async () => (await sheetNow(rogueId)).spellcasting.slots[1].expended;
    expect(await slots()).toBe(1);
    expect(await undo(id)).toEqual({ ok: true });
    expect([(await sheetNow(rogueId)).hp.current, await slots(), reacted('bob')]).toEqual([30, 0, false]);
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    expect([(await sheetNow(rogueId)).hp.current, await slots(), reacted('bob')]).toEqual([26, 1, true]);
    // A new turn of its own has given the reaction back already, and it is another one it has used since.
    setState(campaignId, { ...getState(campaignId), turnsBegun: { bob: 1 } });
    expect(await undo(id)).toEqual({ ok: true });
    expect(reacted('bob')).toBe(true);
  });

  it('a hit that Shield turned into a miss put nothing on: there is nothing to take back', async () => {
    await sheet(wizardId, wizard({ spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] } }));
    const id = await hit('pc', 5, { roll: { expression: '1d1+12' } });
    await react('alice');
    expect(last('gm', id)).toMatchObject({ targets: [{ outcome: 'miss' }] });
    expect(last('gm', id)!.undoable).toBeUndefined();
    expect(await undo(id)).toMatchObject({ ok: false });
  });
});

describe('what the review of the numbers asked for', () => {
  const ward = (points: number, more: object = {}) => ({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'absorb', points }], ...more });
  const warded = (points: number, on: object = { targetTokenId: 'orc' }) => prisma.activeEffect.create({ data: { campaignId, effect: toJson(ward(points)), ...on } });
  const absorbed = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).filter((r) => (r.effect as { name: string }).name === 'Test Ward').map((r) => (r.effect as { absorbed?: number }).absorbed ?? 0);

  it.each([['the first first', 0], ['the second first', 1]])('a ward gives back what each hit took, %s', async (_, first) => {
    await warded(20);
    const hits = [await hit('orc', 5), await hit('orc', 6)];
    expect(await absorbed()).toEqual([11]);
    expect(await undo(hits[first])).toEqual({ ok: true });
    expect(await absorbed()).toEqual([[6, 5][first]]);
    expect(await undo(hits[1 - first])).toEqual({ ok: true });
    expect(await absorbed()).toEqual([0]);
    expect((await token('orc')).hp).toMatchObject({ current: 15 });
  });

  it.each([['the first first', 0], ['the second first', 1]])('a ward that was used up is back with what is left of it, %s', async (_, first) => {
    await warded(10);
    const hits = [await hit('orc', 8), await hit('orc', 8)];
    expect([await absorbed(), (await token('orc')).hp!.current]).toEqual([[], 9]);
    // Either one alone would have stopped at the ward.
    expect(await undo(hits[first])).toEqual({ ok: true });
    expect([await absorbed(), (await token('orc')).hp!.current]).toEqual([[8], 15]);
    expect(await undo(hits[1 - first])).toEqual({ ok: true });
    expect([await absorbed(), (await token('orc')).hp!.current]).toEqual([[0], 15]);
    expect(await undo(hits[0], { again: true })).toEqual({ ok: true });
    expect(await undo(hits[1], { again: true })).toEqual({ ok: true });
    expect([await absorbed(), (await token('orc')).hp!.current]).toEqual([[], 9]);
  });

  it('an effect that changed and has ended since: what it was is put right where it is kept, else the DM is told', async () => {
    const id = await hit('orc', 1);
    const later = await hit('orc', 1);
    const effect = { name: 'Test Mark', source: { kind: 'feature', name: 'Test Mark' }, modifiers: [] };
    const row = { id: randomUUID(), campaignId, targetTokenId: 'orc', hidden: false, pending: false, setConditions: [], conditionsDue: false, createdAt: new Date().toISOString(), effect: { ...effect, absorbed: 5 } };
    await prisma.appliedChange.create({ data: { campaignId, eventId: id, targetId: 'orc', kind: 'effect', rowId: row.id, change: { differences: [{ path: ['effect', 'absorbed'], is: 3 }] } } });
    const end = await prisma.appliedChange.create({ data: { campaignId, eventId: later, targetId: 'orc', kind: 'effect', rowId: row.id, change: { was: row, is: null } } });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await prisma.appliedChange.findUniqueOrThrow({ where: { id: end.id } })).change).toMatchObject({ was: { effect: { absorbed: 2 } } });
    expect(await undo(later)).toEqual({ ok: true });
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id: row.id } })).effect).toMatchObject({ absorbed: 2 });
    expect(last('gm', id)!.targets[0].ranOn).toBeUndefined();
    // Ended by nobody's event: said.
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    await prisma.activeEffect.delete({ where: { id: row.id } });
    expect(await undo(id)).toEqual({ ok: true });
    expect(last('gm', id)!.targets[0].ranOn).toEqual([expect.stringContaining('Test Mark')]);
  });

  it('after a full rest nothing is asked, and nobody stands above the maximum', async () => {
    const id = await hit('bob', 8);
    await sheet(rogueId, rogue());
    expect(await undo(id)).toEqual({ ok: true });
    expect(last('gm', id)!.targets[0].leftAsIs).toBeUndefined();
    expect((await sheetNow(rogueId)).hp.current).toBe(30);
  });

  it('a maximum halved by exhaustion since holds', async () => {
    const id = await hit('bob', 18);
    await sheet(rogueId, { ...(await sheetNow(rogueId)), exhaustionLevel: 4 });
    expect(await undo(id)).toEqual({ ok: true });
    expect(last('gm', id)!.targets[0].leftAsIs).toBeUndefined();
    expect((await sheetNow(rogueId)).hp.current).toBe(15);
  });

  it('a maximum raised by an effect that is over since holds', async () => {
    const aid = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: rogueId, effect: toJson({ name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }] }) } });
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 35, temporary: 0 } }));
    const id = await hit('bob', 8);
    expect((await sheetNow(rogueId)).hp.current).toBe(27);
    await prisma.activeEffect.delete({ where: { id: aid.id } });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.current).toBe(30);
  });

  it('a slot and a level of exhaustion go back by one, whatever was spent since', async () => {
    await sheet(rogueId, rogue({ exhaustionLevel: 0, spellcasting: { slots: { 1: { total: 4, expended: 0 } }, spells: [] } }));
    const id = await hit('bob', 1);
    const event = (await prisma.combatEvent.findUniqueOrThrow({ where: { id } })).data as unknown as CombatEvent;
    const slots = async () => (await sheetNow(rogueId)).spellcasting.slots[1].expended;
    await recordSpent(campaignId, event, 'bob', () => prisma.$transaction((tx) => takeSpellSlot(tx, rogueId, 1)));
    await recordSpent(campaignId, event, 'bob', async () => sheet(rogueId, { ...(await sheetNow(rogueId)), exhaustionLevel: 1 }));
    await prisma.$transaction((tx) => takeSpellSlot(tx, rogueId, 1));
    await sheet(rogueId, { ...(await sheetNow(rogueId)), exhaustionLevel: 2 });
    expect(await undo(id)).toEqual({ ok: true });
    expect([await slots(), ((await sheetNow(rogueId)) as { exhaustionLevel?: number }).exhaustionLevel]).toEqual([1, 1]);
  });

  it('temporary hit points given since: the higher stay, they never add up, and nothing is asked', async () => {
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 30, temporary: 5 } }));
    const id = await hit('bob', 7);
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 28, temporary: 0 });
    const now = await sheetNow(rogueId);
    await sheet(rogueId, { ...now, hp: { ...now.hp, temporary: 8 } });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 30, temporary: 8 });
    expect(last('gm', id)!.targets[0].leftAsIs).toBeUndefined();
  });
});

describe('hit, a change outside, hit, and the first taken back', () => {
  const aid = () => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: rogueId, effect: toJson({ name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }] }) } });
  const merge = async (more: object) => sheet(rogueId, { ...(await sheetNow(rogueId)), ...more });
  it.each([
    ['a full rest', 30, 8, async () => merge({ hp: { maximum: 30, current: 30, temporary: 0 } }), 25],
    ['a potion', 30, 8, async () => { expect(await ask('gm', 'character.hp.update', { characterId: rogueId, delta: 10 })).toMatchObject({ ok: true }); }, 25],
    ['an Aid that ended', 35, 8, async () => prisma.activeEffect.deleteMany({ where: { campaignId } }), 25],
    ['exhaustion 4', 30, 18, async () => merge({ exhaustionLevel: 4 }), 10],
  ])('%s', async (what, from, amount, outside, right) => {
    if (what === 'an Aid that ended') await aid();
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: from, temporary: 0 } }));
    const first = await hit('bob', amount);
    await outside();
    await hit('bob', 5);
    expect(await undo(first)).toEqual({ ok: true });
    const { leftAsIs } = last('gm', first)!.targets[0];
    // Asked where the two differ: with the right number, and that one is stored.
    if (leftAsIs) {
      expect(leftAsIs).toMatchObject([{ back: String(right) }]);
      expect(await undo(first, { changedToo: true })).toEqual({ ok: true });
    }
    expect((await sheetNow(rogueId)).hp.current).toBe(right);
  });
});

describe('a heal, the maximum falls, and the heal taken back', () => {
  it.each([
    ['an Aid that ended', 22, 13, async () => prisma.activeEffect.deleteMany({ where: { campaignId } }), 30, 22],
    ['exhaustion 4', 12, 18, async () => sheet(rogueId, { ...(await sheetNow(rogueId)), exhaustionLevel: 4 }), 15, 12],
  ])('%s', async (what, from, amount, outside, found, right) => {
    if (what === 'an Aid that ended') await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: rogueId, effect: toJson({ name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }] }) } });
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: from, temporary: 0 } }));
    const healed = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], heal: { expression: `1d1+${amount - 1}` }, spell: { name: 'Cure Wounds', slotLevel: 2 } });
    expect((await sheetNow(rogueId)).hp.current).toBe(from + amount);
    await outside();
    await sheet(rogueId, { ...(await sheetNow(rogueId)), hp: { maximum: 30, current: found, temporary: 0 } });
    expect(await undo(healed.eventId!)).toEqual({ ok: true });
    if (last('gm', healed.eventId!)!.targets[0].leftAsIs) {
      expect(last('gm', healed.eventId!)!.targets[0].leftAsIs).toMatchObject([{ back: String(right) }]);
      expect(await undo(healed.eventId!, { changedToo: true })).toEqual({ ok: true });
    }
    expect((await sheetNow(rogueId)).hp.current).toBe(right);
  });
});

describe('what is told, with nothing changed', () => {
  const laugh = async () => (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'wis', dc: 35, spell: { name: 'Hideous Laughter', slotLevel: 1 } })).eventId!;
  const older = () => prisma.$executeRaw`UPDATE "ActiveEffect" SET "createdAt" = "createdAt" - interval '6 seconds' WHERE "campaignId" = ${campaignId}`;
  /** All that is stored of the two creatures, their effects and the event. */
  const all = async () => JSON.stringify([await sheetNow(rogueId), (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens, await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { id: 'asc' } }),
    (await prisma.combatEvent.findMany({ where: { campaignId }, orderBy: { id: 'asc' } })).map((e) => e.data), await prisma.appliedChange.findMany({ where: { campaignId }, orderBy: { id: 'asc' } })]);
  const told = async (press: () => Promise<Answer>, sentence: string) => {
    const before = await all();
    expect(await press()).toMatchObject({ ok: false, error: sentence });
    expect(await all()).toBe(before);
  };

  it('a form that began since the hit, and one that ended since', async () => {
    const hp = { maximum: 30, current: 30, temporary: 0 };
    await sheet(rogueId, rogue({ hp }));
    const first = await hit('bob', 8);
    await sheet(rogueId, rogue({ hp: { ...hp, current: 22, form: FORM } }));
    await told(() => undo(first), 'Brannoc has changed shape since. Set the hit points by hand.');
    await sheet(rogueId, rogue({ hp: { ...hp, form: FORM } }));
    const second = await burn(4);
    await sheet(rogueId, rogue({ hp }));
    await told(() => undo(second), 'Brannoc has changed shape since. Set the hit points by hand.');
  });

  it('a form that a later hit ended', async () => {
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 30, temporary: 0, form: FORM } }));
    const [first, second] = [await burn(4), await burn(8)];
    await told(() => undo(first), 'Brannoc has changed shape since. Set the hit points by hand.');
    // The hit that ended it gives it back, and then the first is free.
    expect(await undo(second)).toEqual({ ok: true });
    expect(await undo(first)).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp).toMatchObject({ current: 30, form: { current: 9 } });
  });

  it('an effect with a maximum, where the maximum changed since', async () => {
    await automation({ effects: 'auto', deathSaves: 'auto', concentration: 'manual' });
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 20, temporary: 0 } }));
    const done = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], heal: { expression: '1d1+4' }, spell: { name: 'Aid', slotLevel: 2 } });
    expect(await rows()).toEqual([['Aid', rogueId]]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await told(() => undo(done.eventId!), 'The hit point maximum of Brannoc has changed since. Set the hit points and the maximum by hand.');
  });

  it('not for what changed before the cast: a rest, and another maximum', async () => {
    await automation({ effects: 'auto', deathSaves: 'auto', concentration: 'manual' });
    await sheet(rogueId, rogue({ hp: { maximum: 30, current: 30, temporary: 0 } }));
    await hit('bob', 12);
    await sheet(rogueId, rogue({ hp: { maximum: 40, current: 25, temporary: 0 } }));
    const done = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], heal: { expression: '1d1+4' }, spell: { name: 'Aid', slotLevel: 2 } });
    expect((await sheetNow(rogueId)).hp.current).toBe(30);
    expect(await undo(done.eventId!)).toEqual({ ok: true });
    expect(last('gm', done.eventId!)!.targets[0].leftAsIs).toBeUndefined();
    expect([(await sheetNow(rogueId)).hp.current, await rows()]).toEqual([25, []]);
  });

  it('two casts of one spell, undone out of order', async () => {
    const first = await laugh();
    await older();
    const second = await laugh();
    expect(await rows()).toHaveLength(1);
    await told(() => undo(first), 'Hideous Laughter was cast on Orc again since. Undo the later cast first.');
    expect(await undo(second)).toEqual({ ok: true });
    expect(await undo(first)).toEqual({ ok: true });
    expect([await rows(), (await token('orc')).conditions]).toEqual([[], []]);
    await told(() => undo(second, { again: true }), 'The earlier cast of Hideous Laughter on Orc is taken back. Apply that one again first.');
    expect(await undo(first, { again: true })).toEqual({ ok: true });
    expect(await undo(second, { again: true })).toEqual({ ok: true });
    expect(await rows()).toHaveLength(1);
  });

  it('a cast put on again under a later one, and one that found the effect there', async () => {
    const first = await laugh();
    await older();
    expect(await undo(first)).toEqual({ ok: true });
    const second = await laugh();
    await told(() => undo(first, { again: true }), 'Hideous Laughter was cast on Orc again since. Undo the later cast first.');
    await laugh();
    await told(() => undo(second), 'Hideous Laughter on Orc comes from another cast too. End it by hand.');
  });

  it('a ward made anew after it ran out', async () => {
    const ward = () => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', effect: toJson({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'absorb', points: 10 }] }) } });
    await ward();
    const first = await hit('orc', 12);
    await ward();
    await told(() => undo(first), 'Test Ward was made anew on Orc since. Set what is left of it and the hit points by hand.');
  });
});

describe('two events on one thing', () => {
  it('a hit that would not have felled it without the other: the concentration it ended is said', async () => {
    await sheet(wizardId, wizard({ hp: { maximum: 30, current: 20, temporary: 0 }, concentration: { spell: 'Bless', startedAt: '2027-01-01T10:00:00.000Z' } }));
    const [first] = [await hit('pc', 15), await hit('pc', 10)];
    await quiet();
    expect(await undo(first)).toEqual({ ok: true });
    await quiet();
    expect((await sheetNow(wizardId)).hp.current).toBe(10);
    expect((await sheetNow(wizardId)).conditions ?? []).not.toContain('unconscious');
    expect(last('gm', first)!.targets[0].ranOn).toEqual(expect.arrayContaining([expect.stringContaining('still concentrate on Bless')]));
  });
});

describe('any hits, healing and effects with undos in any order', () => {
  type Act = { on: 'bob' | 'orc'; do: 'hit' | 'heal' | 'laughter' | 'aid'; amount: number };
  const WARD = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'absorb', points: 9 }] };
  const begin = async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await changed({ orc: { hp: { current: 15, max: 20, temp: 3 } } });
    await sheet(rogueId, rogue({ hp: { maximum: 20, current: 15, temporary: 4 }, concentration: { spell: 'Bless', startedAt: '2027-01-01T10:00:00.000Z' } }));
    for (const on of [{ targetTokenId: 'orc' }, { targetCharacterId: rogueId }]) await prisma.activeEffect.create({ data: { campaignId, effect: toJson(WARD), ...on } });
  };
  /** One event, applied at once. Past the server's ceiling a second it waits. */
  const act = async ({ on, do: what, amount }: Act): Promise<string> => {
    await quiet(110);
    // The same cast within five seconds is the same request again (services/effects.ts APPLY_REPEAT_MS): here each is one of its own.
    await prisma.$executeRaw`UPDATE "ActiveEffect" SET "createdAt" = "createdAt" - interval '6 seconds' WHERE "campaignId" = ${campaignId}`;
    // What is remembered of a row grows older with it, or a row put back would look younger than a cast made after it.
    for (const side of ['was', 'is']) await prisma.$executeRaw`UPDATE "AppliedChange" SET "change" = jsonb_set("change", ARRAY[${side}, 'createdAt'], to_jsonb(replace("change"->${side}->>'createdAt', 'Z', '')::timestamp - interval '6 seconds')) WHERE "campaignId" = ${campaignId} AND "kind" IN ('effect', 'ward') AND "change"->${side}->>'createdAt' IS NOT NULL`;
    if (what === 'hit') return hit(on, amount);
    const done = await ask('gm', 'combat.request', what === 'laughter'
      ? { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: [on], ability: 'wis', dc: 35, spell: { name: 'Hideous Laughter', slotLevel: 1 } }
      : { kind: 'heal', mapId, actorTokenId: 'pc', targetTokenIds: [on], heal: { expression: `1d1+${(what === 'aid' ? 5 : amount) - 1}` }, spell: { name: what === 'aid' ? 'Aid' : 'Cure Wounds', slotLevel: 2 } });
    expect(done).toMatchObject({ ok: true });
    if (on === 'bob' && what === 'laughter') await ask('gm', 'combat.save', { eventId: done.eventId, tokenId: 'bob', choice: 'fail' });
    return done.eventId!;
  };
  const stands = async () => {
    await quiet();
    const [orc, bob] = [await token('orc'), await sheetNow(rogueId)];
    const effects = (await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => { const e = r.effect as { name: string; absorbed?: number }; return [e.name, r.targetCharacterId ? 'bob' : r.targetTokenId, e.absorbed ?? 0].join(); }).sort();
    return { orc: orc.hp, orcs: [...orc.conditions].sort(), bob: { ...bob.hp, temporary: bob.hp.temporary ?? 0 }, bobs: [...bob.conditions ?? []].sort(), saves: bob.deathSaves, owed: bob.concentration?.pendingSaves ?? [], held: bob.concentration?.spell ?? null, effects };
  };

  it.each([11, 12, 21, 35, 38, 44, 139])('end as if the undone ones had never been (%i)', async (seed) => {
    // What a later cast does to an earlier concentration is the cast's, not the application's.
    await automation({ effects: 'auto', deathSaves: 'auto', concentration: 'manual' });
    let n = seed;
    const upTo = (most: number) => { n = (n * 1664525 + 1013904223) >>> 0; return Math.floor((n / 2 ** 32) * most); };
    const acts: Act[] = Array.from({ length: 7 }, () => ({ on: upTo(2) ? 'bob' : 'orc', do: (['hit', 'hit', 'hit', 'heal', 'laughter', 'aid'] as const)[upTo(6)], amount: 2 + upTo(12) }));
    await begin();
    const ids: string[] = [];
    const undone = new Set<number>();
    for (const one of acts) {
      ids.push(await act(one));
      if (upTo(2) === 0) continue;
      const at = upTo(ids.length);
      const again = undone.has(at);
      const done = await undo(ids[at], again ? { again: true } : {});
      // Nothing was put on (a heal at full hit points), or it is one of those that are told: then nothing changed.
      if (!done.ok) { expect({ at, one: acts[at], error: done.error }).toMatchObject({ error: expect.stringMatching(/^Nothing of that|cast/) }); continue; }
      expect(last('gm', ids[at])!.targets[0].leftAsIs).toBeUndefined();
      if (again) undone.delete(at); else undone.add(at);
    }
    const ended = await stands();
    await begin();
    for (const [i, one] of acts.entries()) if (!undone.has(i)) await act(one);
    expect({ acts, undone: [...undone], ...ended }).toEqual({ acts, undone: [...undone], ...(await stands()) });
  });
});

describe('what somebody changed since', () => {
  it('hit points typed in stay, the DM is told, and may take the hit back all the same', async () => {
    const id = await hit('bob', 8);
    await ask('gm', 'character.hp.update', { characterId: rogueId, current: 15 });
    expect(await undo(id)).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.current).toBe(15);
    expect(last('gm', id)!.targets[0]).toMatchObject({ takenBack: true, leftAsIs: [{ what: 'Brannoc: hit points', now: '15', back: '23' }] });
    expect(await undo(id, { changedToo: true })).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.current).toBe(23);
    expect(last('gm', id)!.targets[0].leftAsIs).toBeUndefined();
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.current).toBe(15);
  });

  it('left as it is, the same again does not deal it twice', async () => {
    const id = await hit('bob', 8);
    await ask('gm', 'character.hp.update', { characterId: rogueId, current: 15 });
    await undo(id);
    expect(await undo(id, { again: true })).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.current).toBe(15);
  });

  it('a creature gone from the map is said, not failed on', async () => {
    const id = await hit('orc', 8);
    await put(tokens().filter((t) => t.id !== 'orc'));
    expect(await undo(id)).toEqual({ ok: true });
    expect(last('gm', id)!.targets[0].ranOn).toEqual([expect.stringContaining('Orc is no longer there')]);
  });
});

describe('what lasts, and another plane', () => {
  const until = async (is: () => Promise<boolean>) => { for (let i = 0; i < 60 && !(await is()); i++) await quiet(50); };
  const spell = (name: string, targetTokenIds: string[], ability: string, slotLevel: number) => ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds, ability, dc: 35, spell: { name, slotLevel } });

  it('Feeblemind, on a sheet and on a creature without one: gone with the cast, and back with the same again', async () => {
    const borne = async () => lastingChanges(await sheetNow(rogueId)).map((e) => e.name);
    const mind = async () => sheetAbilityScore(await sheetNow(rogueId), 'intelligence', 16);
    const { eventId } = await spell('Feeblemind', ['bob', 'orc'], 'int', 8);
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(async () => (await borne()).length === 1 && (await rows()).length === 1);
    const [entry] = lastingChanges(await sheetNow(rogueId));
    expect(await undo(eventId!)).toEqual({ ok: true });
    expect([await borne(), await mind(), await rows()]).toEqual([[], 16, []]);
    expect(last('gm', eventId!)!.targets.map((t) => [t.takenBack, t.leftAsIs, t.ranOn])).toEqual([[true, undefined, undefined], [true, undefined, undefined]]);
    expect(await undo(eventId!, { again: true })).toEqual({ ok: true });
    expect([await mind(), await rows()]).toEqual([1, [['Feeblemind', 'orc']]]);
    expect(lastingChanges(await sheetNow(rogueId))).toEqual([entry]);
  });

  it('Contagion: gone with its saves, and back with them', async () => {
    const { eventId } = await spell('Contagion (seizure)', ['orc'], 'con', 5);
    await until(async () => (await rows()).length === 1);
    const was = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } });
    expect(JSON.stringify(was.effect)).toContain('"save"');
    expect(await undo(eventId!)).toEqual({ ok: true });
    expect(await rows()).toEqual([]);
    expect(await undo(eventId!, { again: true })).toEqual({ ok: true });
    expect(await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } })).toMatchObject({ id: was.id, targetTokenId: 'orc', remainingRounds: was.remainingRounds, effect: was.effect });
  });

  describe('Etherealness', () => {
    const go = async () => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], spell: { name: 'Etherealness', slotLevel: 7 } });
      await until(async () => (await token('bob')).layer === 'spirit');
      const [{ id }] = await prisma.activeEffect.findMany({ where: { campaignId } });
      expect(await token('bob')).toMatchObject({ layer: 'spirit', away: { by: id } });
      return { eventId: eventId!, id };
    };

    it('back in the world with the undo, and away with the same again', async () => {
      const { eventId, id } = await go();
      expect(await undo(eventId)).toEqual({ ok: true });
      await until(async () => (await token('bob')).layer === 'token');
      expect(await rows()).toEqual([]);
      expect(await token('bob')).toMatchObject({ layer: 'token', position: { x: 2, y: 1 } });
      expect((await token('bob')).away).toBeUndefined();
      expect(last('gm', eventId)!.targets[0]).toMatchObject({ takenBack: true });
      expect(last('gm', eventId)!.targets[0].ranOn).toBeUndefined();
      expect(last('gm', eventId)!.targets[0].leftAsIs).toBeUndefined();
      expect(await undo(eventId, { again: true })).toEqual({ ok: true });
      await until(async () => (await token('bob')).layer === 'spirit');
      expect(await token('bob')).toMatchObject({ layer: 'spirit', away: { by: id } });
      expect(await undo(eventId)).toEqual({ ok: true });
      await until(async () => (await token('bob')).layer === 'token');
      expect(await token('bob')).toMatchObject({ layer: 'token' });
    });

    it('beside who stands there since, without the damage of a spell that ends', async () => {
      const { eventId } = await go();
      await put(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'orc' ? { ...t, position: { x: 2, y: 1 } } : t)));
      expect(await undo(eventId)).toEqual({ ok: true });
      await until(async () => (await token('bob')).layer === 'token');
      await quiet();
      const back = await token('bob');
      expect(back.layer).toBe('token');
      expect(Math.max(Math.abs(back.position.x - 2), Math.abs(back.position.y - 1))).toBe(1);
      expect((await sheetNow(rogueId)).hp.current).toBe(30);
    });

    it('on the same square in a closed closet somebody else stands in, never behind its wall', async () => {
      const { eventId } = await go();
      const wall = (id: string, x1: number, y1: number, x2: number, y2: number) => ({ id, x1, y1, x2, y2, type: 'wall' });
      // Around the square at 2, 1: rows count from the bottom, pixels from the top.
      const closet = [wall('left', 100, 400, 100, 450), wall('right', 150, 400, 150, 450), wall('top', 100, 400, 150, 400), wall('bottom', 100, 450, 150, 450)];
      const now = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
      await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson(closet), tokens: toJson(now.map((t) => (t.id === 'orc' ? { ...t, position: { x: 2, y: 1 } } : t))) } });
      try {
        expect(await undo(eventId)).toEqual({ ok: true });
        await until(async () => (await token('bob')).layer === 'token');
        expect(await token('bob')).toMatchObject({ layer: 'token', position: { x: 2, y: 1 } });
      } finally {
        await prisma.map.update({ where: { id: mapId }, data: { wallSegments: [] } });
      }
    });
  });
});

describe('who and when', () => {
  it('two DMs at once: one undo', async () => {
    const id = await hit('orc', 8);
    const answers = await Promise.all([undo(id), undo(id, {}, 'gm2')]);
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    expect((await token('orc')).hp).toMatchObject({ current: 15 });
  });

  it('two hits taken back at the same moment', async () => {
    const hits = [await hit('orc', 10), await hit('orc', 10)];
    expect(await Promise.all([undo(hits[0]), undo(hits[1], {}, 'gm2')])).toEqual([{ ok: true }, { ok: true }]);
    expect((await token('orc')).hp).toMatchObject({ current: 15 });
  });

  describe('an effect that changes at the same moment', () => {
    /** Somebody else's transaction, held open while `meanwhile` begins; what that answers once it is let go. */
    const beside = async <T>(write: (tx: Prisma.TransactionClient) => Promise<unknown>, meanwhile: () => Promise<T>): Promise<T> => {
      let answer!: Promise<T>;
      let answered = false;
      await prisma.$transaction(async (tx) => {
        await write(tx);
        answer = meanwhile().finally(() => { answered = true; });
        await quiet(600);
        expect(answered).toBe(false);
      }, { timeout: 10_000 });
      return answer;
    };
    const held = { name: 'Hunter\'s Mark', source: { kind: 'spell', name: 'Hunter\'s Mark' }, modifiers: [] };

    it('keeps both changes of a row that stands', async () => {
      const id = await hit('orc', 8);
      const row = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', remainingRounds: 4, effect: toJson({ ...held, note: 'hit' }) } });
      await prisma.appliedChange.create({ data: { campaignId, eventId: id, targetId: 'orc', kind: 'effect', rowId: row.id, change: { differences: [{ path: ['effect', 'note'], was: 'before', is: 'hit' }] } } });
      expect(await beside((tx) => tx.$executeRaw`UPDATE "ActiveEffect" SET "effect" = jsonb_set("effect", '{markTargetId}', '"orc2"'), "remainingRounds" = 3 WHERE id = ${row.id}`, () => undo(id))).toEqual({ ok: true });
      expect(await prisma.activeEffect.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ remainingRounds: 3, effect: { note: 'before', markTargetId: 'orc2' } });
    });

    it('a row put back waits for whoever is putting effects on', async () => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'wis', dc: 35, spell: { name: 'Hold Person', slotLevel: 2 } });
      expect(await undo(eventId!)).toEqual({ ok: true });
      expect(await beside((tx) => holdOwnerCreates(tx, 'activeEffect', campaignId), () => undo(eventId!, { again: true }))).toEqual({ ok: true });
      expect(await rows()).toEqual([['Hold Person', 'orc']]);
    });
  });

  it('no player', async () => {
    const id = await hit('orc', 8);
    expect(await undo(id, {}, 'alice')).toMatchObject({ ok: false });
    expect((await token('orc')).hp).toMatchObject({ current: 7 });
  });

  it('a reload: the DM is sent it with its Undo, also in a later round; the log reads the same entry, taken back', async () => {
    const id = await hit('bob', 8);
    setState(campaignId, { ...getState(campaignId), round: 2 });
    heard.gm = [];
    await sockets.gm.emit('reactions.request_state');
    await quiet(600);
    expect(last('gm', id)).toMatchObject({ undoable: true });
    expect(await undo(id)).toEqual({ ok: true });
    const stored = await prisma.combatEvent.findMany({ where: { id } });
    const past = await pastCombatEvents(campaignId, { userId: ids.bob, role: 'PLAYER' }, stored);
    expect(past.sent.get(id)).toMatchObject({ targets: [{ takenBack: true }] });
    expect(past.sent.get(id)).not.toHaveProperty('undoable');
  });

  it('a sheet two tokens share: one undo for both', async () => {
    await put([...tokens(), { ...tokens()[1], id: 'bob2', position: { x: 7, y: 1 } }]);
    const done = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc2', targetTokenIds: ['bob', 'bob2'], ability: 'dex', dc: 35, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] } });
    await ask('gm', 'combat.resolve', { eventId: done.eventId });
    await quiet();
    expect((await sheetNow(rogueId)).hp.current).toBeLessThan(30);
    expect(await undo(done.eventId!, { targetTokenId: 'bob2' })).toEqual({ ok: true });
    expect((await sheetNow(rogueId)).hp.current).toBe(30);
    expect(last('gm', done.eventId!)!.targets.map((t) => t.takenBack)).toEqual([true, true]);
  });

  it('a hidden creature: the players are sent nothing of it', async () => {
    const id = await hit('lurker', 8);
    for (const who of ['alice', 'bob'] as const) heard[who] = [];
    expect(await undo(id)).toEqual({ ok: true });
    await quiet();
    expect((await token('lurker')).hp).toMatchObject({ current: 15 });
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(heard[who])).not.toMatch(/lurker/i);
    for (const who of ['alice', 'bob'] as const) expect(last(who, id)).toBeUndefined();
  });

  it('nothing of it is applied yet, or nothing at all: refused', async () => {
    await automation({ effects: 'suggest' });
    const id = await hit('orc', 8);
    expect(await undo(id)).toMatchObject({ ok: false, error: 'That event is not applied yet' });
    expect(await ask('gm', 'combat.apply', { eventId: id })).toEqual({ ok: true });
    expect(await undo(id)).toEqual({ ok: true });
  });
});
