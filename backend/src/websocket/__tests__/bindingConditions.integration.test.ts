// Added for Mistwarden on 2026-12-25.
/**
 * Conditions that bind (services/bindingConditions.ts, services/turnEconomy.ts incapacitatedRefusal), end to end:
 * - 0 hit points: unconscious and prone by every path that writes hit points, awake again on the first healing, only
 *   the Unconscious that 0 hit points set coming off;
 * - an incapacitated creature's concentration and grapples end, by `automation.concentration`, with no loop;
 * - no action, bonus action or contest while incapacitated, the DM only told; a speed of 0;
 * - petrified: half damage, poison and disease suspended, new ones without effect.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { backgroundWork } from '../../utils/backgroundWork';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { AT_ZERO, settleHitPoints, settleIncapacitated } from '../../services/bindingConditions';
import { onTurnChange } from '../../services/effectClock';
import { damageToken } from '../handlers/damage';
import { changeCharacterHitPoints } from '../handlers/characters';
import { getSocketInstance } from '../utils';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { clearContests, incapacitatedRefusal } from '../../services/turnEconomy';
import { openProposals } from '../../services/deathSaveProposals';

jest.setTimeout(40000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `bind-${name}-${runId}@test.mistwarden.local`;
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string;
let cleric: string, fighter: string, warden: string;
let gm: ClientSocket, player: ClientSocket;
let playerWeb: ReturnType<typeof request.agent>, gmWeb: ReturnType<typeof request.agent>;
const heard: Array<{ who: 'gm' | 'player'; event: string; payload: unknown }> = [];

type Answer = { ok: boolean; error?: string; warning?: string; applied?: string[]; targets?: Array<{ id?: string; immune?: string }>; id?: string; text?: string[]; economy?: { action: boolean; bonus: boolean } };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const until = async (what: string, test: () => Promise<boolean> | boolean) => {
  const end = Date.now() + 5000;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`waited for ${what}`);
    await new Promise((r) => { setTimeout(r, 20); });
  }
};
/** Whatever the last change set off is written: long enough for a loop to show. */
const quiet = () => new Promise((resolve) => { setTimeout(resolve, 250); });

const sheet = (name: string, extra: Record<string, unknown> = {}) => ({
  characterName: name, class: 'Cleric', level: 5, race: 'Human', proficiencyBonus: 3, baseSpeed: 30, speed: 30,
  stats: {
    strength: { score: 10, modifier: 0 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 10, modifier: 0 }, wisdom: { score: 16, modifier: 3 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum: 20, current: 20, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  hitDice: [{ class: 'Cleric', die: 'd8', total: '5d8', remaining: 5 }], conditions: [] as string[], exhaustionLevel: 0, concentration: null, ...extra,
});
const hp = (current: number, extra: object = {}) => ({ hp: { maximum: 20, current, temporary: 0, ...extra } });
type Stored = ReturnType<typeof sheet> & { concentration: { spell: string; pendingSaves?: unknown[] } | null };
const put = (id: string, extra: Record<string, unknown> = {}) => prisma.character.update({ where: { id }, data: { data: toJson(sheet(id === cleric ? 'Mira' : id === fighter ? 'Tarn' : 'Warden', extra)) } });
const stored = async (id = cleric) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Stored;
const conditions = async (id = cleric) => [...(await stored(id)).conditions].sort();
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { ac: 10, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
const tokens = () => [
  { ...base, id: 'mira', name: 'Mira', position: { x: 1, y: 1 }, characterId: cleric, controlledBy: playerId, type: 'player', hp: null },
  { ...base, id: 'tarn', name: 'Tarn', position: { x: 2, y: 1 }, characterId: fighter, controlledBy: playerId, type: 'player', hp: null },
  { ...base, id: 'warden', name: 'Warden', position: { x: 6, y: 6 }, characterId: warden, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
  { ...base, id: 'ogre', name: 'Ogre', position: { x: 3, y: 1 }, characterId: null, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 59, max: 59, temp: 0 }, statBlock: block },
  { ...base, id: 'wolf', name: 'Wolf', position: { x: 1, y: 2 }, characterId: null, controlledBy: playerId, type: 'npc', disposition: 'friendly', hp: { current: 11, max: 11, temp: 0 }, statBlock: block },
];
const place = (changes: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });
const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const named = async (name: string) => (await rows()).filter((r) => (r.effect as { name: string }).name === name);
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const damage = (id: string, amount: number) => call(gm, 'character.hp.update', { characterId: id, delta: -amount });
const heal = (id: string, amount: number) => call(gm, 'character.hp.update', { characterId: id, delta: amount });
const bless = { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] };
const holding = (spell: string, extra: object = {}) => ({ concentration: { spell, startedAt: new Date(Date.now() - 1000).toISOString(), ...extra } });
const condition = (name: string, given: string) => ({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'condition', condition: given }] });
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});
const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'mira', combatants: [combatant('mira', cleric), combatant('tarn', fighter), combatant('ogre'), combatant('wolf')] });
const notices = (who: 'gm' | 'player') => heard.filter((h) => h.who === who && h.event === 'effect.hook').map((h) => (h.payload as { text: string }).text);

beforeAll(async () => {
  [gmId, playerId] = (await Promise.all(['gm', 'player'].map((n) => createTestUser({ email: email(n), displayName: `Bind ${n}` })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Bind ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(name)) } })).id;
  cleric = await make(playerId, 'Mira');
  fighter = await make(playerId, 'Tarn');
  warden = await make(gmId, 'Warden');
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [cleric, fighter] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 12, height: 12, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((event: string, payload: unknown) => { heard.push({ who: 'gm', event, payload }); });
  player.onAny((event: string, payload: unknown) => { heard.push({ who: 'player', event, payload }); });
  const signIn = async (name: string) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(name), password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  playerWeb = await signIn('player');
  gmWeb = await signIn('gm');
});

beforeEach(async () => {
  await quiet();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({ effects: 'auto', concentration: 'auto', deathSaves: 'auto' });
  await Promise.all([put(cleric), put(fighter), put(warden)]);
  await place();
  clearState(campaignId);
  clearContests();
  heard.length = 0;
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

const DOWN = ['prone', 'unconscious'];

describe('a character at 0 hit points', () => {
  it('20 of 20, 25 damage: unconscious and prone on the sheet and its token; 3 healed: awake, still prone', async () => {
    expect((await damage(cleric, 25)).ok).toBe(true);
    expect((await stored()).hp.current).toBe(0);
    expect(await conditions()).toEqual(DOWN);
    expect([...(await tokenOf('mira')).conditions!].sort()).toEqual(['Prone', 'Unconscious']);
    expect((await named(AT_ZERO.name)).map((r) => r.setConditions)).toEqual([['unconscious']]);
    expect((await heal(cleric, 3)).ok).toBe(true);
    expect(await conditions()).toEqual(['prone']);
    expect((await tokenOf('mira')).conditions).toEqual(['Prone']);
    expect(await rows()).toEqual([]);
    expect(heard.filter((h) => h.event === 'effects.state').length).toBeGreaterThan(0);
  });

  it('fails a Strength and a Dexterity save by itself', async () => {
    await damage(cleric, 20);
    const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['mira'], ability: 'dex', dc: 5 }) as unknown as { eventId: string };
    await call(gm, 'combat.resolve', { eventId });
    const event = (await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId } })).data as unknown as { targets: Array<{ outcome: string }> };
    expect(event.targets[0].outcome).toBe('fail');
  });

  const paths: Array<[string, () => Promise<unknown>, () => Promise<unknown>]> = [
    ['a combat event or a turn hook', () => changeCharacterHitPoints(getSocketInstance(), campaignId, cleric, -30), () => changeCharacterHitPoints(getSocketInstance(), campaignId, cleric, 1)],
    ['a number typed', () => call(gm, 'character.hp.update', { characterId: cleric, current: 0 }), () => call(gm, 'character.hp.update', { characterId: cleric, current: 7 })],
    ['a sheet saved whole', async () => expect((await playerWeb.put(`/api/characters/${cleric}`).send({ data: { ...await stored(), ...hp(0) } })).status).toBe(200),
      async () => expect((await playerWeb.put(`/api/characters/${cleric}`).send({ data: { ...await stored(), ...hp(4) } })).status).toBe(200)],
    ['a Hit Die', () => damage(cleric, 20), () => call(player, 'character.hitdice.spend', { characterId: cleric, index: 0, heal: true })],
    ['a natural 20', () => damage(cleric, 20), async () => {
      player.emit('deathSave.roll', { characterId: cleric, result: 20 });
      await until('1 hit point', async () => (await stored()).hp.current === 1);
      // Written after the hit points, and nothing answers the roll.
      await until('the conditions of 0 hit points to go', async () => (await named(AT_ZERO.name)).length === 0 && !(await conditions()).includes('unconscious'));
      await quiet();
    }],
    ['a natural 20 accepted from its proposal', async () => { await automation({ effects: 'auto', deathSaves: 'suggest' }); await damage(cleric, 20); }, async () => {
      player.emit('deathSave.roll', { characterId: cleric, result: 20 });
      // Open once the d20 is in it: the row is there before, held for the roll.
      await until('the proposal', async () => (await openProposals(campaignId, cleric)).length > 0);
      const [{ id }] = await openProposals(campaignId, cleric);
      player.emit('deathSave.accept', { characterId: cleric, proposalId: id });
      await until('1 hit point', async () => (await stored()).hp.current === 1);
      // Written after the hit points, and nothing answers the roll.
      await until('the conditions of 0 hit points to go', async () => (await named(AT_ZERO.name)).length === 0 && !(await conditions()).includes('unconscious'));
      await quiet();
    }],
  ];
  it.each(paths)('to 0 and back by %s', async (_how, fall, rise) => {
    await fall();
    expect(await conditions()).toEqual(DOWN);
    await rise();
    expect((await stored()).hp.current).toBeGreaterThan(0);
    expect(await conditions()).toEqual(['prone']);
    expect(await named(AT_ZERO.name)).toEqual([]);
  });

  it('a whole sheet saved is answered as it stands afterwards, so the next save is no conflict', async () => {
    const res = await playerWeb.put(`/api/characters/${cleric}`).send({ data: sheet('Mira', hp(0)) });
    expect([...res.body.character.data.conditions].sort()).toEqual(DOWN);
    const again = await playerWeb.put(`/api/characters/${cleric}`).send({ data: { ...res.body.character.data, notes: 'x' }, updatedAt: res.body.character.updatedAt });
    expect(again.status).toBe(200);
  });

  it('healing takes off only its own: one ticked by hand before stays', async () => {
    await put(cleric, { ...hp(5), conditions: ['unconscious'] });
    await damage(cleric, 5);
    expect((await named(AT_ZERO.name))[0].setConditions).toEqual([]);
    await heal(cleric, 5);
    expect(await conditions()).toEqual(DOWN);
  });

  it('one a spell gives as well stays until the spell ends, whichever came first', async () => {
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: condition('Sleep', 'unconscious') });
    await damage(cleric, 20);
    await heal(cleric, 5);
    expect(await conditions()).toEqual(DOWN);
    await call(gm, 'effect.end', { id: (await named('Sleep'))[0].id });
    expect(await conditions()).toEqual(['prone']);
    // The spell over first, the character still at 0: unconscious all the same.
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: condition('Sleep of Ages', 'unconscious') });
    await damage(cleric, 20);
    await call(gm, 'effect.end', { id: (await named('Sleep of Ages'))[0].id });
    expect(await conditions()).toEqual(DOWN);
    await heal(cleric, 1);
    expect(await conditions()).toEqual(['prone']);
  });

  it('stable is still unconscious, the dead keep the conditions they have', async () => {
    await damage(cleric, 20);
    await prisma.character.update({ where: { id: cleric }, data: { data: toJson({ ...await stored(), deathSaves: { successes: 3, failures: 0 } }) } });
    await settleHitPoints(campaignId, cleric);
    expect(await conditions()).toEqual(DOWN);
    await put(fighter, { ...hp(0), deathSaves: { successes: 0, failures: 3 }, conditions: ['poisoned'] });
    await settleHitPoints(campaignId, fighter, 20);
    expect(await conditions(fighter)).toEqual(['poisoned']);
  });

  it('three failures left on a living character, marked by hand, end no concentration', async () => {
    const concentration = { spell: 'Bless' };
    await put(fighter, { ...hp(5), deathSaves: { successes: 0, failures: 3 }, concentration });
    await settleIncapacitated(campaignId, { characterId: fighter });
    expect((await stored(fighter)).concentration).toMatchObject(concentration);
    await put(fighter, { ...hp(0), deathSaves: { successes: 0, failures: 3 }, concentration });
    await settleIncapacitated(campaignId, { characterId: fighter });
    expect((await stored(fighter)).concentration ?? null).toBeNull();
  });

  it('more damage at 0 sets nothing again: what the DM took off stays off', async () => {
    await damage(cleric, 20);
    await prisma.character.update({ where: { id: cleric }, data: { data: toJson({ ...await stored(), conditions: [] }) } });
    await damage(cleric, 3);
    expect(await conditions()).toEqual([]);
    await call(gm, 'effect.end', { id: (await named(AT_ZERO.name))[0].id });
    await quiet();
    expect(await named(AT_ZERO.name)).toEqual([]);
    expect((await stored()).deathSaves.failures).toBe(1);
  });

  it('a form at 0 is not the character at 0; damage past both ends the form once and leaves it unconscious', async () => {
    const form = { name: 'Wolf', creatureId: 'none', source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', maximum: 11, current: 11, looks: [] };
    await put(cleric, hp(20, { form }));
    await damage(cleric, 14);
    expect((await stored()).hp).toMatchObject({ current: 17 });
    expect((await stored()).hp).not.toHaveProperty('form');
    expect(await conditions()).toEqual([]);
    await put(cleric, hp(20, { form }));
    await damage(cleric, 40);
    await quiet();
    expect(await conditions()).toEqual(DOWN);
    expect(await named(AT_ZERO.name)).toHaveLength(1);
  });

  it('where the campaign keeps effects by hand, nothing is set', async () => {
    await automation({ effects: 'manual' });
    await damage(cleric, 20);
    expect(await conditions()).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it('an NPC sheet the players do not read: the DM alone is told, its token says nothing', async () => {
    await damage(warden, 20);
    await quiet();
    expect((await tokenOf('warden')).conditions).toEqual([]);
    expect(notices('gm').some((t) => t.startsWith('At 0 hit points: unconscious and prone'))).toBe(true);
    expect(notices('player')).toEqual([]);
  });

  it('a creature without a sheet at 0 keeps its conditions', async () => {
    await call(gm, 'token.damage', { mapId, tokenId: 'ogre', parts: [{ amount: 80 }] });
    expect((await tokenOf('ogre')).hp).toMatchObject({ current: 0 });
    expect((await tokenOf('ogre')).conditions).toEqual([]);
  });
});

describe('a character at 0 hit points copied, or gone from its campaign', () => {
  let elsewhere: string, traveller: string;
  const made: string[] = [];
  beforeAll(async () => {
    elsewhere = (await prisma.campaign.create({ data: { name: `Bind elsewhere ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
    await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId: elsewhere, role: 'GM', characterIds: [] }, { userId: playerId, campaignId: elsewhere, role: 'PLAYER', characterIds: [] }] });
  });
  afterAll(async () => {
    await prisma.character.deleteMany({ where: { id: { in: made } } });
    await prisma.campaign.deleteMany({ where: { id: elsewhere } });
  });
  beforeEach(async () => {
    traveller = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Rook', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Rook')) } })).id;
    made.push(traveller);
    await prisma.campaignMembership.updateMany({ where: { userId: playerId, campaignId }, data: { characterIds: [cleric, fighter, traveller] } });
    await damage(traveller, 20);
    expect(await conditions(traveller)).toEqual(DOWN);
  });
  const join = async (id: string, to: string) => expect((await playerWeb.post(`/api/characters/${id}/assign`).send({ campaignId: to })).status).toBe(200);
  const rowsOf = (id: string) => prisma.activeEffect.count({ where: { targetCharacterId: id } });

  it('a copy joins, is healed by 10 and may act; the original stays unconscious', async () => {
    const copy = (await playerWeb.post(`/api/characters/${traveller}/copy`).expect(201)).body as { character: { id: string } };
    made.push(copy.character.id);
    expect(await conditions(copy.character.id)).toEqual(['prone']);
    await join(copy.character.id, campaignId);
    await heal(copy.character.id, 10);
    await place({ mira: { characterId: copy.character.id } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'mira', combatants: [combatant('mira', copy.character.id)] });
    expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' })).ok).toBe(true);
    expect(await conditions(traveller)).toEqual(DOWN);
    expect(await rowsOf(traveller)).toBe(1);
  });

  it('one that leaves for another campaign takes neither the row nor its Unconscious along, and healed it is awake', async () => {
    await join(traveller, elsewhere);
    expect(await rowsOf(traveller)).toBe(0);
    expect(await conditions(traveller)).toEqual(['prone']);
    await changeCharacterHitPoints(getSocketInstance(), elsewhere, traveller, 10);
    expect(await conditions(traveller)).toEqual(['prone']);
    expect(await incapacitatedRefusal(elsewhere, 'PLAYER', { id: 'none', characterId: traveller, conditions: [] })).toEqual({});
  });

  it('one ticked by hand goes along', async () => {
    await put(traveller, { ...hp(5), conditions: ['unconscious'] });
    await prisma.activeEffect.deleteMany({ where: { targetCharacterId: traveller } });
    await damage(traveller, 5);
    await join(traveller, elsewhere);
    expect(await conditions(traveller)).toEqual(DOWN);
  });

  it('a campaign deleted leaves its characters without it as well', async () => {
    const doomed = (await prisma.campaign.create({ data: { name: `Bind doomed ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
    await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId: doomed, role: 'GM', characterIds: [] }, { userId: playerId, campaignId: doomed, role: 'PLAYER', characterIds: [] }] });
    await join(traveller, doomed);
    await changeCharacterHitPoints(getSocketInstance(), doomed, traveller, 10);
    await changeCharacterHitPoints(getSocketInstance(), doomed, traveller, -10);
    expect(await conditions(traveller)).toEqual(DOWN);
    // Nor with a condition its hidden effects gave, however the sheet spells it.
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: traveller } });
    await prisma.character.update({ where: { id: traveller }, data: { data: { ...(data as object), conditions: ['Poisoned', ...DOWN], hiddenConditions: ['poisoned'] } } });
    expect((await gmWeb.delete(`/api/campaigns/${doomed}`)).status).toBe(200);
    expect(await conditions(traveller)).toEqual(['prone']);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: traveller } })).data).not.toHaveProperty('hiddenConditions');
  });
});

describe('concentration', () => {
  const blessed = async (extra: object = {}) => {
    await put(cleric, { ...holding('Bless', extra) });
    const { applied } = await call(gm, 'effect.apply', { targets: [{ characterId: fighter }, { tokenId: 'wolf' }], effect: bless, sourceCharacterId: cleric, concentration: true });
    expect(applied).toHaveLength(2);
  };

  it('a stunned cleric loses Bless, and both allies the 1d4', async () => {
    await blessed();
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: condition('Stunning Strike', 'stunned') });
    await until('the end of the concentration', async () => (await stored()).concentration === null);
    expect(await named('Bless')).toEqual([]);
    expect(await conditions()).toEqual(['stunned']);
  });

  it.each([
    ['ticked on the sheet', async () => { await playerWeb.put(`/api/characters/${cleric}`).send({ data: { ...await stored(), conditions: ['paralyzed'] } }); }],
    ['set on its token', async () => { await gmWeb.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mira`).send({ conditions: ['Incapacitated'] }); }],
    ['dead of exhaustion', async () => { await playerWeb.put(`/api/characters/${cleric}`).send({ data: { ...await stored(), exhaustionLevel: 6 } }); }],
  ])('ends as well when it is %s', async (_how, act) => {
    await blessed();
    await act();
    await until('the end of the concentration', async () => (await stored()).concentration === null);
    expect(await named('Bless')).toEqual([]);
  });

  it('a blow to 0 leaves no Constitution save open, an earlier one neither', async () => {
    await blessed({ pendingSaves: [{ dc: 10, damage: 4 }] });
    await damage(cleric, 20);
    expect((await stored()).concentration).toBeNull();
    expect(await named('Bless')).toEqual([]);
    expect(JSON.stringify(heard.filter((h) => h.event === 'character.updated'))).not.toMatch(/"pendingSaves":\[\{/);
  });

  it.each(['suggest', 'manual'])('%s: nothing ends, the owner and the DM are told once, and no save is asked for', async (mode) => {
    await automation({ effects: 'auto', concentration: mode });
    await blessed({ pendingSaves: [{ dc: 10, damage: 4 }] });
    await damage(cleric, 20);
    await damage(cleric, 1);
    await quiet();
    expect((await stored()).concentration).toMatchObject({ spell: 'Bless', pendingSaves: [] });
    expect(await named('Bless')).toHaveLength(2);
    expect(notices('player')).toEqual(["Concentration: an incapacitated creature can't concentrate. End Bless on the sheet."]);
    expect(notices('gm')).toEqual([expect.stringMatching(/^(Unconscious|At 0 hit points): an incapacitated creature can't concentrate\. End Bless on the sheet\.$/)]);
  });

  it('no loop: a caster stunned while its own spell paralyzes two others, one of whom holds the stun', async () => {
    await put(cleric, holding('Hold Person'));
    await put(fighter, holding('Mind Lock'));
    await call(gm, 'effect.apply', { targets: [{ characterId: fighter }, { tokenId: 'ogre' }], effect: condition('Hold Person', 'paralyzed'), sourceCharacterId: cleric, concentration: true });
    // Tarn is paralyzed already: his own concentration is over.
    await until('Tarn\'s concentration to end', async () => (await stored(fighter)).concentration === null);
    // The end is sent, and that settles him once more: on a slow machine only after the next lines had him concentrate again, which it ended too.
    await backgroundWork.finished();
    await put(fighter, { ...holding('Mind Lock'), conditions: ['paralyzed'] });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: cleric, sourceCharacterId: fighter, concentrationOf: fighter, effect: toJson(condition('Mind Lock', 'stunned')), setConditions: ['stunned'] } });
    await gmWeb.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mira`).send({ conditions: ['Stunned'] });
    await until('both to end', async () => (await stored()).concentration === null);
    await until('the paralysis to go', async () => (await tokenOf('ogre')).conditions!.length === 0);
    await settleHitPoints(campaignId, fighter);
    await quiet();
    expect(await named('Hold Person')).toEqual([]);
    expect(await conditions(fighter)).toEqual([]);
    const sent = heard.length;
    await quiet();
    expect(heard.length).toBe(sent);
  });

  it('a creature without a sheet loses what it concentrates on, stunned or at 0 hit points', async () => {
    const cast = () => call(gm, 'effect.apply', { targets: [{ characterId: fighter }], effect: condition('Hold Person', 'paralyzed'), sourceTokenId: 'ogre', concentration: true });
    await cast();
    expect(await conditions(fighter)).toEqual(['paralyzed']);
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'ogre' }], effect: condition('Stunning Strike', 'stunned') });
    expect(await named('Hold Person')).toEqual([]);
    expect(await conditions(fighter)).toEqual([]);
    await place();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await cast();
    await damageToken(getSocketInstance(), campaignId, { mapId, tokenId: 'ogre', parts: [{ amount: 59, type: null }], traits: {} });
    expect(await named('Hold Person')).toEqual([]);
  });
});

describe('a grapple', () => {
  const grappled = { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }], duration: { until: 'manual' } };

  it('ends when the ogre holding Tarn is stunned, and he is free', async () => {
    await call(gm, 'effect.apply', { targets: [{ characterId: fighter }], effect: grappled, sourceTokenId: 'ogre' });
    expect(await conditions(fighter)).toEqual(['grappled']);
    expect((await gmWeb.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/ogre`).send({ conditions: ['Prone'] })).status).toBe(200);
    expect(await named('Grappled')).toHaveLength(1);
    expect((await gmWeb.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/ogre`).send({ conditions: ['Prone', 'Stunned'] })).status).toBe(200);
    expect(await named('Grappled')).toEqual([]);
    expect(await conditions(fighter)).toEqual([]);
  });

  it('ends when the character holding the ogre falls to 0; another\'s grapple stays', async () => {
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'ogre' }], effect: grappled, sourceCharacterId: cleric });
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'wolf' }], effect: grappled, sourceCharacterId: fighter });
    await damage(cleric, 20);
    expect((await named('Grappled')).map((r) => r.targetTokenId)).toEqual(['wolf']);
    expect((await tokenOf('ogre')).conditions).toEqual([]);
  });
});

describe('an incapacitated creature acts no more', () => {
  const attack = { kind: 'attack', actorTokenId: 'mira', targetTokenId: 'ogre', roll: { expression: '1d20+5' }, weapon: { name: 'Mace' } };
  const stunned = { ok: false, error: 'Stunned: no actions' };
  beforeEach(async () => { await put(cleric, { conditions: ['stunned'] }); fight(); });

  it('a player is refused every action, bonus action and contest, with the reason; nothing is spent', async () => {
    expect(await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' })).toEqual(stunned);
    expect(await call(player, 'economy.use', { tokenId: 'mira', action: 'dash', slot: 'bonus' })).toEqual(stunned);
    expect(await call(player, 'contest.start', { tokenId: 'mira', targetTokenId: 'ogre', mapId, kind: 'shove', shove: 'prone' })).toEqual(stunned);
    expect(await call(player, 'combat.request', { ...attack, mapId })).toEqual(stunned);
    const equip = await call(player, 'economy.equip', { tokenId: 'mira', change: 'shield' });
    expect(equip).toMatchObject({ ok: true, spent: false, economy: { action: false, bonus: false } });
    expect(equip.warning).toContain('Stunned: no actions');
  });

  it('the token\'s own conditions count where the sheet has none', async () => {
    await put(cleric);
    await place({ wolf: { conditions: ['Paralyzed'] } });
    expect(await call(player, 'economy.use', { tokenId: 'wolf', action: 'dodge' })).toEqual({ ok: false, error: 'Paralyzed: no actions' });
    expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' })).ok).toBe(true);
  });

  it('the DM acts all the same and is told', async () => {
    expect(await call(gm, 'economy.use', { tokenId: 'mira', action: 'dodge' })).toMatchObject({ ok: true, warning: 'Stunned: no actions', economy: { action: true } });
    expect(await call(gm, 'combat.request', { ...attack, mapId })).toMatchObject({ ok: true, warning: 'Stunned: no actions. The action is used this turn' });
    clearContests();
    fight();
    expect(await call(gm, 'contest.start', { tokenId: 'mira', targetTokenId: 'ogre', mapId, kind: 'shove', shove: 'prone' })).toMatchObject({ ok: true, warning: 'Stunned: no actions.' });
  });

  it('a condition only the DM knows of is not named: marked DM only, or given by a hidden effect', async () => {
    await put(cleric);
    await place({ wolf: { conditions: ['Stunned'], hiddenConditions: ['Stunned'] } });
    expect(await call(player, 'economy.use', { tokenId: 'wolf', action: 'dodge' })).toEqual({ ok: false, error: 'It cannot act now' });
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: condition('Secret Hold', 'paralyzed'), hidden: true });
    expect(await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' })).toEqual({ ok: false, error: 'It cannot act now' });
  });

  it('one the player sees is named, though a hidden effect gives it too', async () => {
    await put(cleric, { conditions: ['paralyzed'] });
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: condition('Secret Hold', 'paralyzed'), hidden: true });
    expect(await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' })).toEqual({ ok: false, error: 'Paralyzed: no actions' });
  });

  it('a death save and a saving throw stay possible; standing up fails on the speed of 0', async () => {
    await automation({ effects: 'auto', movement: 'auto', deathSaves: 'auto' });
    await damage(cleric, 20);
    player.emit('deathSave.roll', { characterId: cleric, result: 12 });
    await until('the success', async () => (await stored()).deathSaves.successes === 1);
    expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'standUp' })).error).toMatch(/speed/i);
    await put(cleric, { conditions: ['incapacitated', 'prone'] });
    await place({ mira: { conditions: ['Incapacitated', 'Prone'] } });
    expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'standUp' })).ok).toBe(true);
  });
});

describe('a rage', () => {
  const raging = { activeEffects: [{ id: 'r', name: 'Rage' }, { id: 'b', name: 'Bless' }] };
  const sheetEffects = async () => ((await stored(fighter)) as unknown as { activeEffects: Array<{ name: string }> }).activeEffects.map((e) => e.name);
  const row = () => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: fighter, effect: toJson({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [{ kind: 'resist', damage: ['slashing'], level: 'resistance' }] }) } });

  it('ends for a barbarian whose sheet is saved at 0 hit points, on the sheet and at the table, and stays ended once healed', async () => {
    await put(fighter, { ...raging, class: 'Barbarian' });
    await row();
    const res = await playerWeb.put(`/api/characters/${fighter}`).send({ data: { ...await stored(fighter), ...hp(0) } });
    expect(res.status).toBe(200);
    expect(res.body.character.data.activeEffects.map((e: { name: string }) => e.name)).toEqual(['Bless']);
    expect(await named('Rage')).toEqual([]);
    expect(await conditions(fighter)).toEqual(DOWN);
    await heal(fighter, 5);
    expect(await sheetEffects()).toEqual(['Bless']);
    expect(await conditions(fighter)).toEqual(['prone']);
  });

  it('ends when a spell makes its bearer unconscious, not when one stuns it', async () => {
    await put(fighter, raging);
    await call(gm, 'effect.apply', { targets: [{ characterId: fighter }], effect: condition('Stunning Strike', 'stunned') });
    await quiet();
    expect(await sheetEffects()).toEqual(['Rage', 'Bless']);
    await call(gm, 'effect.apply', { targets: [{ characterId: fighter }], effect: condition('Sleep', 'unconscious') });
    await until('the end of the rage', async () => (await sheetEffects()).length === 1);
    expect(await sheetEffects()).toEqual(['Bless']);
  });

  const numbered = [{ id: 'r', name: 'Rage', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] }];
  const byHand = '. It has numbers of its own, so it is still on the sheet: take it off by hand';
  it.each([
    ['', 'an open unconsciousness', false, raging.activeEffects, ''],
    [', numbers of its own', 'an open unconsciousness', false, numbered, byHand],
    ['', 'a hidden one, and not why', true, raging.activeEffects, ''],
    [', numbers of its own', 'a hidden one, and not why', true, numbered, byHand],
  ])('is over%s: its player is told of %s', async (_which, _how, hidden, activeEffects, more) => {
    await put(fighter, { activeEffects });
    // Seen awake first: a fall is told once.
    await call(gm, 'effect.apply', { targets: [{ characterId: fighter }], effect: condition('Stunning Strike', 'stunned') });
    await quiet();
    expect((await call(gm, 'effect.apply', { targets: [{ characterId: fighter }], hidden, effect: condition('Sleep', 'unconscious') })).ok).toBe(true);
    const of = (who: 'gm' | 'player') => notices(who).filter((t) => t.startsWith('Rage'));
    await until('the end of the rage', async () => of('gm').length > 0);
    await quiet();
    expect([of('gm'), of('player')]).toEqual([[`Rage: is over: its holder fell unconscious${more}`], [`Rage: is over${hidden ? '' : ': its holder fell unconscious'}${more}`]]);
  });

  it('with numbers of its own stays on the sheet, and its player is told once for each time it falls', async () => {
    await put(fighter, { activeEffects: [{ id: 'r', name: 'Rage', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] }] });
    const said = () => notices('player').filter((t) => /^Rage: .*take it off by hand$/.test(t)).length;
    await damage(fighter, 20);
    await damage(fighter, 1);
    await quiet();
    expect(said()).toBe(1);
    await heal(fighter, 5);
    await damage(fighter, 5);
    await quiet();
    expect(said()).toBe(2);
  });
});

describe('petrified', () => {
  it('on a creature without a sheet: an attacker with a modifier of its own meets it, and one that ignores the resistance is not halved', async () => {
    const hitFor = async (attackerModifiers: object[]) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await automation({ effects: 'auto', attackDamage: 'auto' });
      await place({ ogre: { conditions: ['Petrified'] } });
      await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: { name: 'Test Edge', source: { kind: 'manual', name: 'Test Edge' }, modifiers: attackerModifiers } });
      const { eventId } = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'mira', targetTokenId: 'ogre', roll: { expression: '1d1+50' }, damage: { expression: '1d1+10', parts: [{ expression: '1d1+10', type: 'fire' }] } }) as unknown as { eventId: string };
      await until('the damage', async () => ((await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId } })).data as { stage?: string }).stage === 'applied');
      return 59 - (await tokenOf('ogre')).hp!.current;
    };
    // 11 fire: halved to 5 against an attacker whose modifier is of no use here, whole against one that ignores a resistance to fire.
    expect(await hitFor([{ kind: 'defensePierce', damage: ['cold'], pierce: 'ignoreResistance' }])).toBe(5);
    expect(await hitFor([{ kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance' }])).toBe(11);
  });

  it('halves all damage and takes none from poison, on a sheet and on a creature', async () => {
    await put(cleric, { conditions: ['petrified'] });
    await call(gm, 'character.hp.update', { characterId: cleric, delta: -11, damageType: 'force' });
    expect((await stored()).hp.current).toBe(15);
    await call(gm, 'character.hp.update', { characterId: cleric, delta: -11, damageType: 'poison' });
    expect((await stored()).hp.current).toBe(15);
    await place({ ogre: { conditions: ['Petrified'] } });
    await call(gm, 'token.damage', { mapId, tokenId: 'ogre', parts: [{ amount: 9, type: 'slashing' }, { amount: 7, type: 'fire' }, { amount: 8, type: 'poison' }] });
    // 59 less 4 (slashing) and 3 (fire).
    expect((await tokenOf('ogre')).hp).toMatchObject({ current: 52 });
  });

  it('suspends a poison and a disease it has, and both go on afterwards', async () => {
    const drow = (await call(gm, 'affliction.apply', { affliction: 'drow-poison', targets: [{ characterId: cleric }], hidden: false })).targets![0].id!;
    const fever = (await call(gm, 'affliction.apply', { affliction: 'cackle-fever', targets: [{ tokenId: 'ogre' }] })).targets![0].id!;
    const left = async () => (await prisma.activeEffect.findUniqueOrThrow({ where: { id: drow } })).remainingRounds;
    const wrap = () => onTurnChange(getSocketInstance(), campaignId, { prev: null, next: null, roundWrapped: true });
    expect(await left()).toBe(600);
    await wrap();
    expect(await left()).toBe(599);
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }, { tokenId: 'ogre' }], effect: condition('Flesh to Stone', 'petrified') });
    await wrap();
    await call(gm, 'time.pass', { minutes: 30 });
    expect(await left()).toBe(599);
    const step = await call(gm, 'affliction.advance', { id: fever });
    expect(step).toMatchObject({ ok: true, id: fever, text: ['Petrified: Cackle Fever is suspended and goes on when the petrification ends.'] });
    for (const row of await named('Flesh to Stone')) await call(gm, 'effect.end', { id: row.id });
    await call(gm, 'time.pass', { minutes: 30 });
    expect(await left()).toBe(299);
    expect((await call(gm, 'affliction.advance', { id: fever })).text).not.toContain('Petrified');
  });

  it('a new poison or disease does nothing', async () => {
    await put(cleric, { conditions: ['petrified'] });
    expect((await call(gm, 'affliction.apply', { affliction: 'cackle-fever', targets: [{ characterId: cleric }] })).targets![0].immune).toContain('Petrified');
    await call(gm, 'effect.apply', { targets: [{ characterId: cleric }], effect: condition('Ray of Sickness', 'poisoned') });
    expect(await conditions()).toEqual(['petrified']);
  });
});
