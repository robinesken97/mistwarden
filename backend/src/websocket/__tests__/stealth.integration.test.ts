// Added for Mistwarden on 2026-12-25.
/**
 * Hiding and surprise over the socket (services/stealth.ts): who may ask what, what is kept and when it goes.
 * What players are never sent stands in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import * as rollRequests from '../../services/rollRequests';
import * as stealth from '../../services/stealth';
import { clearAllStealth, clearStealth, NOT_YOURS, type HiddenAgainst } from '../../services/stealth';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, specId: string, campaignId: string, mapId: string, otherMapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, spec: ClientSocket;

type Answer = { ok: boolean; error?: string; total?: number; rollId?: string; expression?: string; hidden?: HiddenAgainst[]; surprised?: string[]; unknown?: string[] };
const call = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(5000).emitWithAck(event, payload) as Promise<Answer>;
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const tokens = () => [
  tok('brann', { controlledBy: playerId, characterId: charId, type: 'player', disposition: null }),
  tok('goblin', { statBlock: { senses: 'passive Perception 9', skills: { stealth: 6 } } }),
  tok('ooze', { statBlock: { senses: 'blindsight 60 ft.' } }),
  tok('crate', { type: 'object' }),
  tok('kept', { controlledBy: playerId, visible: false, statBlock: { skills: { stealth: 1 } } }),
];
const place = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
const order = (...ids: string[]) => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: ids.map(combatant) });
const hiding = async () => (await call(gm, 'stealth.compare')).hidden!.map((h) => h.tokenId);
const rules = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: value } });
/** A bonus no passive Perception of these creatures reaches, whatever the d20 shows. */
const hideWell = () => prisma.character.update({ where: { id: charId }, data: { data: toJson(data(30)) } });
const data = (stealth: number) => ({
  characterName: 'Brann', proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 },
  stats: { dexterity: { score: 14 }, wisdom: { score: 14 } }, skills: { stealth: { bonus: stealth }, perception: { proficient: true } },
});

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 's'].map((name) =>
    prisma.user.create({ data: { email: `stealth-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Stealth ${name}` } })));
  [gmId, playerId, specId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Stealth ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(data(5)) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  const map = (name: string) => prisma.map.create({ data: { campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } });
  mapId = (await map('Crypt')).id;
  otherMapId = (await map('Road')).id;
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  spec = await server.connectAndAuth(await server.loginAs(specId), campaignId);
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, rules: {}, automation: {} } });
  await prisma.character.update({ where: { id: charId }, data: { data: toJson(data(5)) } });
  await place(tokens());
  clearStealth(campaignId);
  clearState(campaignId);
});

afterAll(async () => {
  for (const s of [gm, player, spec]) s?.disconnect();
  await server?.close();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, specId] } } });
});

describe('stealth.roll', () => {
  it('rolls for the player\'s own token from its sheet, secret, and answers with the total alone', async () => {
    const answer = await call(player, 'stealth.roll', { tokenId: 'brann' });
    expect(answer).toEqual({ ok: true, tokenId: 'brann', total: expect.any(Number), rollId: expect.any(String) });
    const row = await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } });
    expect(row).toMatchObject({ expression: '1d20+5', result: answer.total, secret: true, kind: 'check', userId: playerId });
    expect(await hiding()).toEqual(['brann']);
  });

  it('rolls for a creature from its stat block, with the mode the DM picked, and keeps the latest', async () => {
    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    const answer = await call(gm, 'stealth.roll', { tokenId: 'goblin', mode: 'disadvantage' });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).toMatchObject({ expression: '2d20kl1+6', secret: true });
    expect((await call(gm, 'stealth.compare')).hidden).toEqual([expect.objectContaining({ tokenId: 'goblin', total: answer.total })]);
  });

  it('asks the DM for a bonus it cannot read, and takes it from nobody else', async () => {
    expect((await call(gm, 'stealth.roll', { tokenId: 'ooze' })).error).toMatch(/no Stealth bonus/);
    const answer = await call(gm, 'stealth.roll', { tokenId: 'ooze', bonus: -2 });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).toMatchObject({ expression: '1d20-2' });
    expect(await call(player, 'stealth.roll', { tokenId: 'brann', bonus: 30 })).toEqual({ ok: false, error: 'Only the DM can give the Stealth bonus' });
  });

  it('tells a player the same of another\'s token, a hidden one and none at all', async () => {
    for (const event of ['stealth.roll', 'stealth.clear']) {
      for (const tokenId of ['goblin', 'kept', 'nothing-here']) expect(await call(player, event, { tokenId })).toEqual({ ok: false, error: NOT_YOURS });
    }
    expect(await hiding()).toEqual([]);
  });

  it('refuses a spectator, an object, a token on no shown map and an unknown field', async () => {
    expect((await call(spec, 'stealth.roll', { tokenId: 'brann' })).error).toBe('Spectators cannot act in a fight');
    expect((await call(gm, 'stealth.roll', { tokenId: 'crate' })).ok).toBe(false);
    expect((await call(gm, 'stealth.roll', { tokenId: 'nothing-here' })).ok).toBe(false);
    expect((await call(player, 'stealth.roll', { tokenId: 'brann', total: 40 })).ok).toBe(false);
  });
});

describe('where a creature can hide (SRD 5.1, Hiding)', () => {
  const lit = (more: object = {}) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, lights: toJson([]), wallSegments: toJson([]), ...more } });
  /** Brann at the left, the goblin at the right of one row, `between` them. */
  const row = (...between: object[]) => place([
    tok('brann', { controlledBy: playerId, characterId: charId, type: 'player', disposition: null, position: { x: 1, y: 1 } }),
    tok('goblin', { position: { x: 9, y: 1 }, statBlock: { senses: 'passive Perception 9', creatureType: 'Small humanoid (goblinoid)' } }), ...between,
  ]);
  const ogre = (y = 1) => tok('Ogre', { disposition: 'neutral', position: { x: 5, y }, size: { width: 2, height: 2 }, statBlock: { creatureType: 'Large giant' } });
  const traits = (featuresAndTraits: object[]) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...data(5), featuresAndTraits }) } });
  const knack = (name: string, does: string) => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'knack', does }] }] });
  /** What the DM reads of Brann hiding from the goblin, and what the DM was told as it was rolled. */
  async function hides() {
    const heard: Record<string, string[]> = { gm: [], player: [], spec: [] };
    const listen = ([who, socket]: [string, ClientSocket]) => { const on = (p: { text: string }) => heard[who].push(p.text); socket.on('effect.hook', on); return () => socket.off('effect.hook', on); };
    const stop = ([['gm', gm], ['player', player], ['spec', spec]] as Array<[string, ClientSocket]>).map(listen);
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await new Promise((resolve) => setTimeout(resolve, 250));
    stop.forEach((off) => off());
    const [{ inView, hiddenBy }] = (await call(gm, 'stealth.compare')).hidden![0].opponents.filter((o) => o.tokenId === 'goblin');
    return { inView, hiddenBy, heard };
  }
  afterAll(async () => { await lit({ lightingEnabled: false, globalIllumination: false, sceneConditions: [] }); });

  it('is not in clear view: the DM is told, the players are not, and the comparison stands', async () => {
    await lit();
    await row();
    const open = await hides();
    expect(open).toMatchObject({ inView: true, hiddenBy: undefined });
    expect(open.heard.gm).toEqual(['brann hides in clear view of goblin. Nobody can hide from a creature that sees it clearly: whether the check counts is yours to say.']);
    expect([open.heard.player, open.heard.spec]).toEqual([[], []]);
    // A wall between them.
    await lit({ wallSegments: toJson([{ id: 'w', x1: 300, y1: 0, x2: 300, y2: 500, type: 'wall' }]) });
    expect(await hides()).toMatchObject({ inView: undefined, hiddenBy: undefined, heard: { gm: [] } });
  });

  it('may be behind a creature one size larger for who has the feature, and only where that one is between', async () => {
    await lit();
    await row(ogre());
    expect(await hides()).toMatchObject({ inView: true });
    await traits([{ name: 'Naturally Stealthy' }]);
    expect(await hides()).toMatchObject({ inView: undefined, hiddenBy: 'Naturally Stealthy: behind Ogre', heard: { gm: [] } });
    await row(ogre(6));
    expect(await hides()).toMatchObject({ inView: true });
    await row(tok('Guard', { disposition: 'neutral', position: { x: 5, y: 1 }, statBlock: { creatureType: 'Medium humanoid' } }));
    expect(await hides()).toMatchObject({ inView: true });
    // Enlarged, that one is a size larger too.
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'Guard', effect: toJson({ name: 'Enlarge/Reduce', source: { kind: 'spell', name: 'Enlarge/Reduce' }, modifiers: [{ kind: 'size', steps: 1 }] }) } });
    try { expect(await hides()).toMatchObject({ inView: undefined, hiddenBy: 'Naturally Stealthy: behind Guard' }); } finally { await prisma.activeEffect.deleteMany({ where: { campaignId } }); }
  });

  it('may be where it is lightly obscured for who has such a feature: in dim light, and in the scene\'s rain', async () => {
    await lit({ globalIllumination: false, lights: toJson([{ id: 'l', x: 125, y: 425, brightRadius: 0, dimRadius: 3, color: '#ffffff', enabled: true }]) });
    await row();
    expect(await hides()).toMatchObject({ inView: true });
    await traits([knack('Test Veil', 'hidesInDim')]);
    expect(await hides()).toMatchObject({ inView: undefined, hiddenBy: 'Test Veil: lightly obscured' });
    await lit();
    expect(await hides()).toMatchObject({ inView: true });
    await lit({ sceneConditions: toJson([{ id: 'rain', label: 'Rain', shown: false, effects: ['sightPerceptionDisadvantage'] }]) });
    expect(await hides()).toMatchObject({ hiddenBy: 'Test Veil: lightly obscured' });
  });

  it('is not judged without dynamic lighting, nor said where the table runs its actions by hand', async () => {
    await lit({ lightingEnabled: false, sceneConditions: toJson([]) });
    await row();
    expect(await hides()).toMatchObject({ inView: undefined, hiddenBy: undefined, heard: { gm: [] } });
    await lit();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'manual' } } });
    expect(await hides()).toMatchObject({ inView: true, heard: { gm: [] } });
  });
});

describe('what only the DM knows of', () => {
  const spell = { name: 'Pass without Trace', source: { kind: 'spell', name: 'Pass without Trace' } };
  const onStealth = { kind: 'check', ability: 'dex', skill: 'stealth' };
  /** +10, a d4 and advantage, hidden from the players. */
  const hide = (target: object) => prisma.activeEffect.create({ data: {
    campaignId, ...target, hidden: true,
    effect: toJson({ ...spell, modifiers: [{ kind: 'bonus', target: 'skill.stealth', amount: 10 }, { kind: 'bonus', target: 'skill.stealth', dice: { count: 1, sides: 4 } }, { kind: 'roll', on: onStealth, mode: 'adv' }] }),
  } });
  const rolled = async (socket: ClientSocket, tokenId: string) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: (await call(socket, 'stealth.roll', { tokenId })).rollId } })).expression;
  beforeEach(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls: 'auto' } } }); });
  afterEach(async () => { await prisma.activeEffect.deleteMany({ where: { campaignId } }); });

  it('counts in the DM\'s roll: the bonus, the dice and the advantage', async () => {
    await hide({ targetTokenId: 'goblin' });
    expect(await rolled(gm, 'goblin')).toBe('2d20kh1+1d4+16');
  });

  it('a condition kept from the players counts in the DM\'s roll alone, one they see in both', async () => {
    const wolf = (extra: object) => place([...tokens(), tok('wolf', { controlledBy: playerId, statBlock: { skills: { stealth: 4 } }, conditions: ['Poisoned'], ...extra })]);
    await wolf({ hiddenConditions: ['poisoned'] });
    expect(await rolled(player, 'wolf')).toBe('1d20+4');
    expect(await rolled(gm, 'wolf')).toBe('2d20kl1+4');
    await wolf({});
    expect(await rolled(player, 'wolf')).toBe('2d20kl1+4');
  });

  it('counts in the DM\'s check of a creature under the painted fog, which is secret as for one hidden by hand', async () => {
    await hide({ targetTokenId: 'goblin' });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 10, cellPx: 50, revealed: new Array(200).fill(false) }) } });
    try {
      const { rollId } = await call(gm, 'check.roll', { tokenId: 'goblin', skill: 'stealth' });
      expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: rollId } })).toMatchObject({ expression: '2d20kh1+1d4+16', secret: true });
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('is left out of a player\'s own roll, which would tell them', async () => {
    await hide({ targetCharacterId: charId });
    expect(await rolled(player, 'brann')).toBe('1d20+5');
    expect(await rolled(gm, 'brann')).toBe('2d20kh1+1d4+15');
  });
});

describe('a Stealth check thrown by hand', () => {
  const rows = () => prisma.diceRoll.count({ where: { campaignId } });

  it('says what it would roll, rolling and keeping nothing', async () => {
    const before = await rows();
    expect(await call(player, 'stealth.roll', { tokenId: 'brann', ask: true, mode: 'advantage' })).toEqual({ ok: true, expression: '2d20kh1+5' });
    expect(await rows()).toBe(before);
    expect(await hiding()).toEqual([]);
  });

  it('keeps the typed total and logs it as typed', async () => {
    const answer = await call(player, 'stealth.roll', { tokenId: 'brann', typed: { total: 25, natural: 20 } });
    expect(answer).toMatchObject({ ok: true, total: 25 });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).toMatchObject({ expression: '25', secret: true, purpose: 'Stealth (typed, natural 20)' });
    expect(await hiding()).toEqual(['brann']);
  });

  it('asks and takes under the same rules: another\'s token answers as none', async () => {
    for (const extra of [{ ask: true }, { typed: { total: 12 } }]) {
      expect(await call(player, 'stealth.roll', { tokenId: 'goblin', ...extra })).toEqual({ ok: false, error: NOT_YOURS });
    }
    expect((await call(player, 'stealth.roll', { tokenId: 'brann', typed: { total: 100 } })).ok).toBe(false);
  });

  it('tells a player nothing of an effect kept from them', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls: 'auto' } } });
    await prisma.activeEffect.create({ data: {
      campaignId, targetCharacterId: charId, hidden: true, appliedById: gmId,
      effect: toJson({ name: 'Pass without Trace', source: { kind: 'spell', name: 'Pass without Trace' }, modifiers: [{ kind: 'bonus', target: 'skill.stealth', amount: 10 }] }),
    } });
    try {
      expect((await call(player, 'stealth.roll', { tokenId: 'brann', ask: true })).expression).toBe('1d20+5');
      expect((await call(gm, 'stealth.roll', { tokenId: 'brann', ask: true })).expression).toBe('1d20+15');
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });
});

describe('Reliable Talent', () => {
  const rogue = (level: number, proficient: boolean) => prisma.character.update({ where: { id: charId }, data: { data: toJson({
    ...data(9), level, class: 'Rogue', classes: [{ name: 'Rogue', level }], skills: { stealth: { bonus: 9, proficient }, perception: { proficient: true } },
  }) } });
  /** The total of Brann's Stealth where every d20 shows 3. */
  const withThrees = async () => {
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.11);
    try { return (await call(player, 'stealth.roll', { tokenId: 'brann' })).total; } finally { random.mockRestore(); }
  };

  it('counts a low d20 as 10 on the proficient Stealth of a rogue of level 11, and only there', async () => {
    await rogue(11, true);
    expect(await withThrees()).toBe(19);
    await rogue(11, false);
    expect(await withThrees()).toBe(12);
    await rogue(10, true);
    expect(await withThrees()).toBe(12);
  });
});

describe('stealth.clear and what else ends a total', () => {
  it('the token\'s player clears their own, the DM every one', async () => {
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    expect((await call(player, 'stealth.clear')).ok).toBe(false);
    expect(await call(player, 'stealth.clear', { tokenId: 'brann' })).toEqual({ ok: true });
    // The answer does not tell whether there was one.
    expect(await call(player, 'stealth.clear', { tokenId: 'brann' })).toEqual({ ok: true });
    expect(await hiding()).toEqual(['goblin']);
    expect((await call(gm, 'stealth.clear')).ok).toBe(true);
    expect(await hiding()).toEqual([]);
  });

  it('the end of the fight, another map shown, and the token taken off the map', async () => {
    order('brann', 'goblin');
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    // The event has no acknowledgement: the emptied order says it is done.
    const end = async () => {
      const ended = new Promise<void>((resolve) => { gm.on('initiative.state', (s: { combatants: unknown[] }) => { if (!s.combatants.length) resolve(); }); });
      gm.emit('initiative.end');
      await ended;
    };
    // An order that never started is only called off: who hid is still hidden.
    await end();
    expect(await hiding()).toEqual(['brann']);
    order('brann', 'goblin');
    setState(campaignId, { ...getState(campaignId)!, active: true });
    await end();
    expect(await hiding()).toEqual([]);

    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: otherMapId } });
    expect(await hiding()).toEqual([]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
    expect(await hiding()).toEqual([]);

    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    await place(tokens().filter((t) => t.id !== 'goblin'));
    expect(await hiding()).toEqual([]);
  });
});

describe('a campaign deleted, a server restored', () => {
  it('a deletion forgets the campaign\'s totals', async () => {
    const owner = await createTestUser({ email: `stealth-owner-${runId}@test.mistwarden.local`, displayName: 'Stealth owner' });
    const gone = (await prisma.campaign.create({ data: { name: `Gone ${runId}`, ownerId: owner.id, vibeSettings: {} } })).id;
    await prisma.campaignMembership.create({ data: { userId: owner.id, campaignId: gone, role: 'GM', characterIds: [] } });
    const cleared = jest.spyOn(stealth, 'clearStealth');
    const requests = jest.spyOn(rollRequests, 'clearRollRequests');
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: owner.email, password: TEST_PASSWORD })).status).toBe(200);
    expect((await agent.delete(`/api/campaigns/${gone}`)).status).toBe(200);
    expect(cleared).toHaveBeenCalledWith(gone);
    expect(requests).toHaveBeenCalledWith(gone);
    cleared.mockRestore();
    requests.mockRestore();
    await cleanupUsers([owner.id]);
  });

  it('clearAllStealth, which a restore calls, forgets every total', async () => {
    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    clearAllStealth();
    expect(await hiding()).toEqual([]);
  });
});

describe('the sides', () => {
  it('a hostile creature with a sheet is an opponent, a neutral bystander none', async () => {
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Baron', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(data(30)) } });
    await place([tokens()[0], tok('baron', { characterId: npc.id }), tok('merchant', { disposition: 'neutral', statBlock: { senses: 'passive Perception 10' } })]);
    order('brann', 'baron', 'merchant');
    const { total } = await call(gm, 'stealth.roll', { tokenId: 'baron' });
    expect((await call(gm, 'stealth.compare')).hidden).toEqual([{
      tokenId: 'baron', name: 'baron', total, opponents: [{ tokenId: 'brann', name: 'brann', passive: 14, mode: 'normal', notices: false }],
    }]);
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: ['brann'], unknown: [] });
    await prisma.character.delete({ where: { id: npc.id } });
  });

  it('an unconscious watcher is suggested as surprised, whoever stands in the open', async () => {
    await place(tokens().map((t) => (t.id === 'goblin' ? { ...t, conditions: ['unconscious'] } : t)));
    order('brann', 'goblin');
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: ['goblin'], unknown: [] });
  });
});

describe('stealth.compare', () => {
  it('sets each hidden token against the other side alone, with the DM\'s modes, and an unknown one as unknown', async () => {
    await hideWell();
    const { total } = await call(player, 'stealth.roll', { tokenId: 'brann' });
    const { hidden } = await call(gm, 'stealth.compare', { modes: { goblin: 'advantage' } });
    expect(hidden).toEqual([{
      tokenId: 'brann', name: 'brann', total, opponents: [
        { tokenId: 'goblin', name: 'goblin', passive: 14, mode: 'advantage', notices: false },
        { tokenId: 'ooze', name: 'ooze', passive: null, mode: 'normal', notices: null },
      ],
    }]);
  });

  it('changes no token and marks nobody', async () => {
    order('brann', 'goblin');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    const before = [(await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens, JSON.stringify(getState(campaignId))];
    await call(gm, 'stealth.compare');
    await call(gm, 'surprise.suggest');
    expect([(await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens, JSON.stringify(getState(campaignId))]).toEqual(before);
  });

  it('is the DM\'s alone, as surprise.suggest is, whatever is hidden', async () => {
    for (const event of ['stealth.compare', 'surprise.suggest']) {
      for (const socket of [player, spec]) {
        const none = await call(socket, event);
        expect(none).toEqual({ ok: false, error: expect.stringMatching(/^Only the DM/) });
        await call(gm, 'stealth.roll', { tokenId: 'goblin' });
        expect(await call(socket, event)).toEqual(none);
      }
    }
  });
});

describe('surprise.suggest', () => {
  it('names the combatants that notice no opponent, as initiative.start takes them', async () => {
    order('brann', 'goblin', 'ooze');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    const answer = await call(gm, 'surprise.suggest');
    expect(answer).toEqual({ ok: true, surprised: ['goblin'], unknown: ['ooze'] });
    expect((await call(gm, 'initiative.start', { surprised: answer.surprised })).ok).toBe(true);
    expect(getState(campaignId).combatants.filter((c) => c.surprised).map((c) => c.tokenId)).toEqual(['goblin']);
  });

  it('names nobody where nobody hides, and leaves a creature outside the order out', async () => {
    order('brann', 'goblin');
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
    order('brann');
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
  });

  it('leaves one out whose feature keeps it on its guard', async () => {
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Watch', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson({ ...data(0), activeEffects: [{ name: 'Test Guard', source: { kind: 'feature', name: 'Test Guard' }, modifiers: [{ kind: 'knack', does: 'neverSurprised' }] }] }) } });
    await place([...tokens(), tok('watch', { characterId: npc.id })]);
    order('brann', 'goblin', 'watch');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: ['goblin'], unknown: [] });
    await prisma.character.delete({ where: { id: npc.id } });
  });

  it('refuses an empty order, and names nobody under the 2024 rule', async () => {
    expect((await call(gm, 'surprise.suggest')).ok).toBe(false);
    order('brann', 'goblin');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await rules({ surprise: '2024-disadvantage-initiative' });
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
  });
});
