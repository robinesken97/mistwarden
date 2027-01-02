// Added for Mistwarden on 2027-01-02.
/**
 * The DM's Undo of a hit whose concentration save failed (services/concentrationHits.ts, services/takeBack.ts): the concentration is back with the
 * effects, areas and summoned creatures it held and the rounds they have left, however the save was answered; nothing of it where the caster
 * concentrates on something else or another hit ended it too; and the same again ends it without a roll.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { TEST_PASSWORD, createTestUser } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { clearOffers } from '../../services/reactions';
import { readCreatureState } from '../../utils/creatureState';
import { readTokens, toJson } from '../../utils/prisma-json';
import { GameSystem } from '../../game-systems';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, mapId: string, wizardId: string, rogueId: string;

const CAST = '2027-01-01T10:00:00.000Z';
type Save = { dc: number; damage: number; total?: number | null };
type Held = { spell: string; startedAt?: string; holding?: string; pendingSaves?: Save[] };
type Sheet = { hp: { current: number }; concentration?: Held | null };
const bless = (over: object = {}): Held => ({ spell: 'Bless', startedAt: CAST, ...over });
/** With +2 every save below fails against DC 25; `sure` makes it pass. */
const blank = getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
const caster = (over: object = {}) => ({
  ...blank,
  characterName: 'Aldra', classes: [{ name: 'Wizard', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2, spellcastingAbility: 'intelligence', acMode: 'manual', armorClass: 10,
  stats: { strength: { score: 10, modifier: 0 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 14, modifier: 2 }, intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 } },
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, concentration: bless(), ...over,
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { creatureType: 'Medium humanoid', ac: 10, savingThrows: { con: -10 }, abilities: { str: 10, dex: 10, con: 1, int: 10, wis: 10, cha: 10 } };
const npc = (id: string, name: string, x: number, more: object = {}) => ({ ...base, id, name, position: { x, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 300, max: 300, temp: 0 }, statBlock: block, ...more });
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: rogueId, controlledBy: ids.bob, type: 'player', hp: null },
  npc('ogre', 'Ogre', 3), npc('mage', 'Mage', 4), npc('orc', 'Orc', 5),
];
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null });

type Answer = { ok: boolean; error?: string; eventId?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const quiet = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
/** Wait until `done` holds, then until what ran beside it is over. */
const until = async (done: () => Promise<boolean>) => { for (let i = 0; i < 100 && !(await done()); i++) await quiet(30); await quiet(150); };
const mode = (concentration: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', deathSaves: 'auto', concentration } } });
const put = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
const sheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const sheetNow = async (id = wizardId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Sheet;
const held = async () => (await sheetNow()).concentration ?? null;
const token = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id);
const mageHolds = async () => readCreatureState((await token('mage'))?.creatureState).concentration ?? null;
const rows = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } })).filter((r) => !['Sure', 'At 0 hit points'].includes((r.effect as { name: string }).name)).map((r) => [(r.effect as { name: string }).name, r.targetCharacterId ?? r.targetTokenId, r.remainingRounds]);
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent).at(-1);
const target = (id: string) => last('gm', id)!.targets[0];

/** An attack that hits for this much, applied at once: DC 25 to keep a concentration. */
const hit = async (on: string, amount = 50): Promise<string> => {
  const done = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'ogre', targetTokenId: on, roll: { expression: '1d1+29' }, damage: { expression: `1d1+${amount - 1}`, parts: [{ expression: `1d1+${amount - 1}`, type: 'bludgeoning' }] } });
  expect(done).toMatchObject({ ok: true });
  await quiet(100);
  return done.eventId!;
};
const undo = async (eventId: string, more: object = {}) => { expect(await ask('gm', 'combat.undo', { eventId, ...more })).toEqual({ ok: true }); await quiet(); };
const rolls = () => prisma.diceRoll.count({ where: { campaignId } });
/** The save rolled by the server, asked for by this member. */
const roll = async (who: Who = 'alice', more: object = {}) => {
  const before = heard[who].filter(([e]) => e === 'concentration.result').length;
  sockets[who].emit('concentration.roll', { characterId: wizardId, ...more });
  await until(async () => heard[who].filter(([e]) => e === 'concentration.result').length > before);
};
/** The whole sheet saved, as the pages do it. */
const save = async (who: Who, change: (sheet: Sheet) => object) => {
  const { data, updatedAt } = await prisma.character.findUniqueOrThrow({ where: { id: wizardId } });
  expect((await agents[who].put(`/api/characters/${wizardId}`).send({ data: change(data as unknown as Sheet), updatedAt: updatedAt.toISOString() })).status).toBe(200);
  await quiet();
};
const ended = (s: Sheet) => ({ ...s, concentration: null });
const firstSaveOff = (s: Sheet) => ({ ...s, concentration: { ...s.concentration, pendingSaves: s.concentration!.pendingSaves!.slice(1) } });
/** Bless of this holder on both, with ten rounds left. */
const blessed = async (holder: string) => {
  const now = Date.now();
  for (const [i, on] of [{ targetCharacterId: rogueId }, { targetTokenId: 'orc' }].entries()) {
    // Not in one millisecond: they are read in this order.
    await prisma.activeEffect.create({ data: { campaignId, createdAt: new Date(now + i), ...on, ...(holder === wizardId ? { sourceCharacterId: holder } : { sourceTokenId: holder }), concentrationOf: holder, remainingRounds: 10, effect: toJson(srdSpellEffect('bless')) } });
  }
};
const sure = () => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: wizardId, effect: toJson({ name: 'Sure', source: { kind: 'manual', name: 'Sure' }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 30 }] }) } });
const BOTH = (rounds: number | null) => [['Bless', rogueId, rounds], ['Bless', 'orc', rounds]];
const round = (n: number) => setState(campaignId, { ...getState(campaignId), round: n });

beforeAll(async () => {
  const emails = {} as Record<Who, string>;
  for (const who of WHO) {
    emails[who] = `tbconc-${who}-${runId}@test.mistwarden.local`;
    ids[who] = (await createTestUser({ email: emails[who], displayName: `Tbconc ${who}` })).id;
  }
  campaignId = (await prisma.campaign.create({ data: { name: `Tbconc ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(caster()) } })).id;
  rogueId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(caster({ characterName: 'Brannoc', concentration: null })) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [rogueId] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const app = createTestApp();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: emails[who], password: TEST_PASSWORD })).status).toBe(200);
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
  setState(campaignId, { active: true, round: 1, currentTokenId: 'ogre', combatants: [combatant('ogre', 'npc'), combatant('mage', 'npc'), combatant('pc', 'player'), combatant('bob', 'player')] });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await put(tokens());
  await sheet(wizardId, caster());
  await sheet(rogueId, caster({ characterName: 'Brannoc', concentration: null }));
  await mode('auto');
  await quiet(200);
  for (const who of WHO) heard[who] = [];
});

describe('a concentration lost to the save of a hit', () => {
  it('is back with its effects on every target, its areas and the rounds left, and goes again without a roll', async () => {
    await blessed(wizardId);
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 20, exact: true, label: 'Bless', concentrationOf: wizardId, remainingRounds: 10 } });
    const id = await hit('pc');
    await roll();
    expect([await held(), await rows(), await prisma.mapArea.count({ where: { mapId } })]).toEqual([null, [], 0]);
    round(3);
    await undo(id);
    expect((await sheetNow()).hp.current).toBe(300);
    expect(await held()).toMatchObject({ spell: 'Bless', startedAt: CAST });
    expect((await held())!.pendingSaves ?? []).toEqual([]);
    expect(await rows()).toEqual(BOTH(8));
    expect(await prisma.mapArea.findMany({ where: { mapId }, select: { label: true, remainingRounds: true } })).toEqual([{ label: 'Bless', remainingRounds: 8 }]);
    expect(target(id)).toMatchObject({ takenBack: true });
    expect([target(id).ranOn, target(id).leftAsIs]).toEqual([undefined, undefined]);
    const before = await rolls();
    await undo(id, { again: true });
    expect([await held(), await rows(), await prisma.mapArea.count({ where: { mapId } }), await rolls()]).toEqual([null, [], 0, before]);
    await undo(id);
    expect([(await held())?.spell, await rows()]).toEqual(['Bless', BOTH(8)]);
  });

  it.each([['Conjure Animals', null], ['Conjure Elemental', { controlledBy: null, disposition: 'hostile' }]])('%s: the creature is back as it was', async (spell, lost) => {
    await sheet(wizardId, caster({ concentration: { spell, startedAt: CAST } }));
    const clock = randomUUID();
    const summon = { casterCharacterId: wizardId, casterTokenId: 'pc', spell, slotLevel: 5, concentration: true, effectId: clock, castAt: CAST };
    await put([...tokens(), npc('wolf', 'Wolf', 7, { controlledBy: ids.alice, disposition: 'friendly', summon })]);
    await prisma.activeEffect.create({ data: { id: clock, campaignId, targetTokenId: 'wolf', hidden: true, remainingRounds: 600, effect: toJson({ name: spell, source: { kind: 'spell', name: spell, id: 'summon:wolf' }, modifiers: [], duration: { rounds: 600 } }) } });
    const id = await hit('pc');
    await roll();
    if (lost) expect(await token('wolf')).toMatchObject(lost);
    else expect(await token('wolf')).toBeUndefined();
    await undo(id);
    expect(await token('wolf')).toMatchObject({ controlledBy: ids.alice, disposition: 'friendly', summon: { spell } });
    expect((await token('wolf'))!.summon).not.toHaveProperty('released');
    expect((await rows())[0]?.[2]).toBe(600);
    await undo(id, { again: true });
    if (lost) expect(await token('wolf')).toMatchObject(lost);
    else expect(await token('wolf')).toBeUndefined();
  });

  it('who got on the creature that is back sits on nothing once it is gone again', async () => {
    await sheet(wizardId, caster({ concentration: { spell: 'Conjure Animals', startedAt: CAST } }));
    const summon = { casterCharacterId: wizardId, casterTokenId: 'pc', spell: 'Conjure Animals', slotLevel: 3, concentration: true, effectId: null, castAt: CAST };
    await put([...tokens(), npc('wolf', 'Wolf', 7, { controlledBy: ids.alice, disposition: 'friendly', summon })]);
    const id = await hit('pc');
    await roll();
    await undo(id);
    const { position } = (await token('wolf'))!;
    await put(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'bob' ? { ...t, position, mountedOn: 'wolf' } : t)));
    await undo(id, { again: true });
    expect(await token('wolf')).toBeUndefined();
    expect((await token('bob'))!.mountedOn ?? null).toBeNull();
  });

  it('whose time has run out meanwhile does not come back, and the DM is told', async () => {
    await blessed(wizardId);
    const id = await hit('pc');
    await roll();
    round(12);
    await undo(id);
    expect([await held(), await rows()]).toEqual([null, []]);
    expect(target(id).ranOn).toEqual(['Bless would be over by now.']);
  });

  it('nothing is put over what the caster concentrates on since, and the card says so', async () => {
    await blessed(wizardId);
    const id = await hit('pc');
    await roll();
    await sheet(wizardId, { ...(await sheetNow()), concentration: { spell: 'Web', startedAt: '2027-01-01T11:00:00.000Z' } });
    await undo(id);
    expect([(await held())?.spell, await rows()]).toEqual(['Web', []]);
    expect(target(id)).toMatchObject({ leftAsIs: [{ what: 'Aldra: concentration', now: 'Web', back: 'Bless' }], ranOn: ['Bless hung on a concentration that is not back.'] });
    await undo(id, { again: true });
    expect((await held())?.spell).toBe('Web');
  });
});

describe('however the save was answered', () => {
  it('a failed one still offered goes with the hit, and is offered again with it', async () => {
    await mode('suggest');
    const id = await hit('pc');
    await roll();
    const offered = (await held())!.pendingSaves;
    expect(offered).toEqual([expect.objectContaining({ dc: 25, total: expect.any(Number) })]);
    const before = await rolls();
    await undo(id);
    expect([(await held())?.spell, (await held())!.pendingSaves]).toEqual(['Bless', []]);
    await undo(id, { again: true });
    expect([(await held())!.pendingSaves, await rolls()]).toEqual([offered, before]);
  });

  it.each(['alice', 'gm'] as const)('a failed one whose end %s let happen on the card', async (who) => {
    await mode('suggest');
    await blessed(wizardId);
    const id = await hit('pc');
    await roll();
    // As the card does it: the offer is answered over the socket, the end is a save of the sheet.
    sockets[who].emit('concentration.dismiss', { characterId: wizardId, offer: true });
    await quiet();
    await save(who, ended);
    expect([await held(), await rows()]).toEqual([null, []]);
    await undo(id);
    expect([(await held())?.spell, (await held())?.pendingSaves ?? [], await rows()]).toEqual(['Bless', [], BOTH(10)]);
    await undo(id, { again: true });
    expect([await held(), await rows()]).toEqual([null, []]);
  });

  it('one rolled with real dice, which the page saves together with the end, or the end after it', async () => {
    await blessed(wizardId);
    const first = await hit('pc');
    await save('alice', ended);
    expect(await rows()).toEqual([]);
    await undo(first);
    expect([(await held())?.spell, await rows()]).toEqual(['Bless', BOTH(10)]);
    const second = await hit('pc', 60);
    await save('alice', firstSaveOff);
    await save('alice', ended);
    await undo(second);
    expect([(await held())?.spell, await rows()]).toEqual(['Bless', BOTH(10)]);
  });

  it('one the DM put aside or rolled in secret, and ended the concentration for', async () => {
    await blessed(wizardId);
    const first = await hit('pc');
    sockets.gm.emit('concentration.dismiss', { characterId: wizardId });
    await quiet();
    await save('gm', ended);
    await undo(first);
    expect([(await held())?.spell, await rows()]).toEqual(['Bless', BOTH(10)]);
    const second = await hit('pc', 60);
    await roll('gm', { secret: true });
    expect((await held())!.pendingSaves).toEqual([expect.objectContaining({ total: null })]);
    await save('gm', ended);
    await undo(second);
    expect([(await held())?.spell, (await held())?.pendingSaves ?? [], await rows()]).toEqual(['Bless', [], BOTH(10)]);
  });

  it('a creature without a sheet: rolled at once, and offered to the DM', async () => {
    const holds = () => put(tokens().map((t) => (t.id === 'mage' ? { ...t, creatureState: { concentration: bless() } } : t)));
    await holds();
    await blessed('mage');
    const id = await hit('mage');
    await until(async () => (await mageHolds()) === null);
    expect(await rows()).toEqual([]);
    await undo(id);
    expect([(await mageHolds())?.spell, await rows()]).toEqual(['Bless', BOTH(10)]);
    const before = await rolls();
    await undo(id, { again: true });
    expect([await mageHolds(), await rows(), await rolls()]).toEqual([null, [], before]);
    await undo(id);

    await mode('suggest');
    await holds();
    const second = await hit('mage', 60);
    expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'mage', concentration: { save: 'roll' } })).toMatchObject({ ok: true });
    expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'mage', concentration: { end: true } })).toMatchObject({ ok: true });
    await quiet();
    expect([await mageHolds(), await rows()]).toEqual([null, []]);
    await undo(second);
    expect([(await mageHolds())?.spell, (await mageHolds())?.pendingSaves ?? [], await rows()]).toEqual(['Bless', [], BOTH(10)]);
  });
});

describe('what is not the hit\'s', () => {
  it('a save that held: the concentration let go later stays so, and nothing is said of it', async () => {
    await sure();
    await blessed(wizardId);
    const id = await hit('pc');
    await roll();
    expect((await held())?.spell).toBe('Bless');
    await save('alice', ended);
    await undo(id);
    expect([await held(), await rows(), target(id).ranOn]).toEqual([null, [], undefined]);
  });

  it('of two hits, the one whose save failed brings it back, without the save of the other that is taken back', async () => {
    await blessed(wizardId);
    const [failed, other] = [await hit('pc', 50), await hit('pc', 60)];
    await roll();
    expect(await held()).toBeNull();
    await undo(other);
    expect([await held(), target(other).ranOn]).toEqual([null, undefined]);
    await undo(failed);
    expect([(await held())?.spell, (await held())?.pendingSaves ?? [], await rows()]).toEqual(['Bless', [], BOTH(10)]);
  });

  it('the save of the other hit that stands is owed again with the concentration', async () => {
    const [failed] = [await hit('pc', 50), await hit('pc', 60)];
    await roll();
    await undo(failed);
    expect((await held())?.pendingSaves).toEqual([expect.objectContaining({ dc: 30, damage: 60 })]);
  });

  it('two hits that each ended it: only with both taken back it returns', async () => {
    await blessed(wizardId);
    const first = await hit('pc', 50);
    await roll();
    await undo(first);
    const second = await hit('pc', 60);
    await roll();
    await undo(first, { again: true });
    await undo(second);
    expect([await held(), await rows()]).toEqual([null, []]);
    expect(target(second).ranOn).toEqual(['Aldra lost its concentration on Bless to another hit too.']);
    await undo(first);
    expect([(await held())?.spell, await rows()]).toEqual(['Bless', BOTH(10)]);
  });

  it('a caster that another hit took to 0 hit points meanwhile: not until it stands again', async () => {
    await blessed(wizardId);
    const first = await hit('pc', 50);
    await roll();
    const second = await hit('pc', 310);
    await undo(first);
    expect([await held(), await rows()]).toEqual([null, []]);
    expect(target(first).leftAsIs).toEqual([{ what: 'Aldra: concentration', now: 'none at 0 hit points', back: 'Bless' }]);
    await undo(second);
    await undo(first, { changedToo: true });
    expect([(await held())?.spell, await rows(), target(first).leftAsIs]).toEqual(['Bless', BOTH(10), undefined]);
  });

  it('damage typed in by hand, beside a hit of the same size', async () => {
    await sure();
    const id = await hit('pc');
    await roll();
    expect((await held())?.spell).toBe('Bless');
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    sockets.gm.emit('character.hp.update', { characterId: wizardId, delta: -50 });
    await until(async () => !!(await held())?.pendingSaves?.length);
    await roll();
    expect(await held()).toBeNull();
    await undo(id);
    expect(await held()).toBeNull();
  });

  it('another spell cast while the save was open, and let go by hand: that one does not come back', async () => {
    const id = await hit('pc');
    await save('alice', (s) => ({ ...s, concentration: { spell: 'Web', startedAt: '2027-01-01T11:00:00.000Z' } }));
    await save('alice', ended);
    await undo(id);
    expect(await held()).toBeNull();
  });

  /** The first hit's save failed by the DM's secret roll, which its player is not sent; the second's is still owed. */
  const unseenAndOwed = async () => {
    await mode('suggest');
    const first = await hit('pc', 50);
    await roll('gm', { secret: true });
    const second = await hit('pc', 60);
    expect((await held())!.pendingSaves).toEqual([expect.objectContaining({ damage: 50, total: null }), expect.objectContaining({ damage: 60 })]);
    return { first, second };
  };

  it('beside a save failed in secret, one its player makes with real dice: the end is the secret one\'s', async () => {
    const { first, second } = await unseenAndOwed();
    await save('alice', (s) => ({ ...s, concentration: { ...s.concentration, pendingSaves: [] } }));
    expect((await held())!.pendingSaves).toEqual([expect.objectContaining({ total: null })]);
    await save('gm', ended);
    await undo(second);
    expect(await held()).toBeNull();
    await undo(first);
    expect((await held())?.spell).toBe('Bless');
  });

  it('beside a save failed in secret, one its player fails with real dice: the end is that one\'s', async () => {
    const { first, second } = await unseenAndOwed();
    await save('alice', ended);
    await undo(first);
    expect(await held()).toBeNull();
    await undo(second);
    expect([(await held())?.spell, (await held())?.pendingSaves]).toEqual(['Bless', []]);
  });

  it('two equal hits whose failed saves are both offered: the end is the later one\'s, and the offer of the other goes with its hit', async () => {
    await mode('suggest');
    const [first, second] = [await hit('pc'), await hit('pc')];
    await roll('gm', { secret: true });
    await roll('gm', { secret: true });
    await save('gm', ended);
    await undo(first);
    expect([await held(), target(first).ranOn]).toEqual([null, undefined]);
    await undo(second);
    expect([(await held())?.spell, (await held())?.pendingSaves]).toEqual(['Bless', []]);
  });

  it('a hit taken back whose hit points were left as they are: an end by hand after it is not its doing', async () => {
    const id = await hit('pc');
    sockets.gm.emit('character.hp.update', { characterId: wizardId, delta: 10 });
    await quiet();
    await undo(id);
    expect(target(id).leftAsIs).toEqual([expect.objectContaining({ what: 'Aldra: hit points' })]);
    await save('alice', ended);
    await undo(id, { changedToo: true });
    expect(await held()).toBeNull();
  });

  it.each([['a failed save', 50], ['0 hit points', 300]])('after %s, Undo that too while the caster holds another spell ends that one with all it held', async (_name, amount) => {
    await blessed(wizardId);
    const id = await hit('pc', amount);
    if (amount === 50) await roll();
    await until(async () => (await held()) === null);
    await sheet(wizardId, { ...(await sheetNow()), concentration: { spell: 'Hold Person', startedAt: '2027-01-01T11:00:00.000Z' } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: wizardId, concentrationOf: wizardId, remainingRounds: 10, effect: toJson(srdSpellEffect('hold person')), setConditions: ['paralyzed'] } });
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 20, exact: true, label: 'Hold Person', concentrationOf: wizardId } });
    await put(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'orc' ? { ...t, conditions: ['Paralyzed'] } : t)));
    await undo(id);
    expect((await held())?.spell).toBe('Hold Person');
    await undo(id, { changedToo: true });
    expect([(await held())?.spell, await rows(), (await token('orc'))!.conditions, await prisma.mapArea.count({ where: { mapId } })]).toEqual(['Bless', BOTH(10), [], 0]);
    expect(target(id).ranOn).toEqual(['Aldra no longer concentrates on Hold Person: what that held is over.']);
  });

  it.each([['at once', 12], ['between the two presses', 1]])('a spell whose time is up %s leaves the one held now alone', async (_name, then) => {
    await blessed(wizardId);
    const id = await hit('pc');
    await roll();
    await sheet(wizardId, { ...(await sheetNow()), concentration: { spell: 'Hold Person', startedAt: '2027-01-01T11:00:00.000Z' } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: wizardId, concentrationOf: wizardId, remainingRounds: 10, effect: toJson(srdSpellEffect('hold person')) } });
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 20, exact: true, label: 'Hold Person', concentrationOf: wizardId } });
    round(then);
    await undo(id);
    if (then === 1) {
      expect(target(id).leftAsIs).toHaveLength(1);
      round(12);
      await undo(id, { changedToo: true });
    }
    expect([(await held())?.spell, await rows(), await prisma.mapArea.count({ where: { mapId } })]).toEqual(['Hold Person', [['Hold Person', 'orc', 10]], 1]);
    expect([target(id).leftAsIs, target(id).ranOn]).toEqual([undefined, ['Bless would be over by now.']]);
  });

  it('Undo that too of the same summoning cast twice: the creatures of the second go as those of the first return', async () => {
    const cast = (startedAt: string) => ({ spell: 'Conjure Animals', startedAt });
    const wolf = (id: string, castAt: string) => npc(id, id, 7, { controlledBy: ids.alice, disposition: 'friendly', summon: { casterCharacterId: wizardId, casterTokenId: 'pc', spell: 'Conjure Animals', slotLevel: 3, concentration: true, effectId: null, castAt } });
    await sheet(wizardId, caster({ concentration: cast(CAST) }));
    await put([...tokens(), wolf('first', CAST)]);
    const id = await hit('pc');
    await roll();
    expect(await token('first')).toBeUndefined();
    const again = '2027-01-01T11:00:00.000Z';
    await sheet(wizardId, { ...(await sheetNow()), concentration: cast(again) });
    await put([...tokens(), wolf('second', again)]);
    await undo(id);
    expect([!!(await token('first')), !!(await token('second'))]).toEqual([false, true]);
    await undo(id, { changedToo: true });
    expect((await held())?.startedAt).toBe(CAST);
    expect([!!(await token('first')), !!(await token('second'))]).toEqual([true, false]);
  });

  it('a feature\'s use spent to keep the concentration is given back, and spent again without a roll', async () => {
    const name = `Held Mind ${runId}`;
    await prisma.featureMapping.create({ data: { kind: 'class', owner: '*', name: name.toLowerCase(), source: 'custom', mapping: { uses: { max: 1, recharge: 'long' }, keepsConcentration: {} } } });
    try {
      await sheet(wizardId, caster({ featuresAndTraits: [{ name, source: 'class', description: '', uses: { max: 1, used: 0, recharge: 'long' } }] }));
      const used = async () => ((await sheetNow()) as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
      const id = await hit('pc');
      await roll();
      expect([(await held())?.spell, await used()]).toEqual(['Bless', 1]);
      await undo(id);
      expect(await used()).toBe(0);
      const before = await rolls();
      await undo(id, { again: true });
      expect([(await held())?.spell, await used(), await rolls()]).toEqual(['Bless', 1, before]);
    } finally {
      await prisma.featureMapping.deleteMany({ where: { name: name.toLowerCase() } });
    }
  });

  it('a spell only held for its casting: what was prepared is over, and the DM is told', async () => {
    await sheet(wizardId, caster({ concentration: bless({ holding: 'readied' }) }));
    const id = await hit('pc');
    await roll();
    expect(await held()).toBeNull();
    await undo(id);
    expect(await held()).toBeNull();
    expect(target(id).ranOn).toEqual(['Aldra no longer holds Bless ready: cast it again by hand.']);
  });
});
