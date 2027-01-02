// Added for Mistwarden on 2026-12-25.
/**
 * The DM's roll requests over the socket (services/rollRequests.ts): who is asked and may answer, what is rolled, when a
 * request ends and with what verdict. What players are never sent stands in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { FACE_REFUSAL } from '../../services/typedRolls';
import * as dice from '../../services/dice';
import { clearRollRequests, NOT_ASKED, OPEN_REQUESTS_MAX, openRollRequests, REQUEST_TTL_MS, type CheckState } from '../../services/rollRequests';
import { RateLimiter } from '../shared';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'spec'];
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, Record<string, unknown>]>> = { gm: [], alice: [], bob: [], spec: [] };
let server: WsTestServer;
let campaignId: string, mapId: string, aliceId: string, bobId: string;

type Answer = { ok: boolean; error?: string; request?: CheckState; total?: number | null; success?: boolean; automatic?: true; rollId?: string };
const call = (who: Who, event: string, payload: unknown = {}) => sockets[who].timeout(5000).emitWithAck(event, payload) as Promise<Answer>;
const ask = async (targets: object[], check: object, extra: object = {}) => {
  const answer = await call('gm', 'check.request', { targets, check, ...extra });
  expect(answer).toEqual({ ok: true, request: expect.anything() });
  return answer.request!;
};
const answer = (who: Who, request: CheckState, creatureId: string, extra: object = {}) => call(who, 'check.answer', { requestId: request.requestId, creatureId, ...extra });
const expressionOf = async (a: Answer) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: a.rollId } })).expression;
/** What a socket has heard of requests, once everything sent before this call has arrived. */
const told = async (who: Who) => {
  await call(who, 'check.close', {});
  return heard[who].filter(([e]) => e.startsWith('check.'));
};
const automation = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
/** Every d20 of these answers shows this value. */
const showing = async <T>(face: number, run: () => Promise<T>): Promise<T> => {
  const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
  try { return await run(); } finally { random.mockRestore(); }
};

const data = (extra: object = {}) => ({
  level: 5, proficiencyBonus: 3, hp: { current: 30, maximum: 30, temporary: 0 }, conditions: [],
  stats: { strength: { score: 18 }, dexterity: { score: 12 }, charisma: { score: 10 }, wisdom: { score: 14 } },
  skills: { intimidation: { proficient: true } }, savingThrows: { dexterity: { proficient: true } }, ...extra,
});
const sheet = (id: string, extra: object = {}) => prisma.character.update({ where: { id }, data: { data: toJson(data(extra)) } });
const tok = (id: string, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const ORC = { abilities: { str: 16, dex: 12, con: 16, int: 7, wis: 11, cha: 10 }, skills: { intimidation: 2 }, savingThrows: { con: 5 } };
const STRENGTH = { kind: 'ability', ability: 'str' };
const FORCE = { kind: 'skill', skill: 'intimidation', ability: 'str' };

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await prisma.user.create({ data: { email: `checks-${who}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Checks ${who}` } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Checks ${runId}`, ownerId: ids.gm, vibeSettings: {} } })).id;
  const pc = async (who: Who, name: string) => (await prisma.character.create({ data: { userId: ids[who], campaignId, name, npc: false, gameSystem: 'FIFTH_EDITION', data: toJson(data()) } })).id;
  aliceId = await pc('alice', 'Aldra');
  bobId = await pc('bob', 'Brannoc');
  await prisma.campaignMembership.createMany({ data: WHO.map((who) => ({ userId: ids[who], campaignId, role: ({ gm: 'GM', spec: 'SPECTATOR' } as const)[who as 'gm'] ?? 'PLAYER', characterIds: [] })) });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([
      tok('aldra', { characterId: aliceId, controlledBy: ids.alice, type: 'player' }), tok('orc', { statBlock: ORC }), tok('wolf', { statBlock: ORC, controlledBy: ids.bob }),
      tok('kept', { statBlock: ORC, controlledBy: ids.bob, visible: false }), tok('blank'), tok('crate', { type: 'object' }),
    ]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: Record<string, unknown>) => heard[who].push([event, payload]));
  }
});

beforeEach(async () => {
  // The cases together ask more than one user is allowed at once, and no limit is what this file is about.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  clearRollRequests();
  await automation({ conditionsOnRolls: 'auto' });
  await sheet(aliceId);
  await sheet(bobId);
  for (const who of WHO) { await told(who); heard[who] = []; }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearRollRequests();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('asking', () => {
  it('sends each player the prompt of their own character, the GM the whole, a spectator nothing', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }, { tokenId: 'orc' }], FORCE, { dc: 15 });
    expect(request).toMatchObject({ status: 'open', label: 'Strength (Intimidation) Check', dc: 15, showDc: false, successes: 0, verdict: null, missing: [aliceId, bobId, 'orc'] });
    expect(await told('alice')).toEqual([['check.prompt', {
      requestId: request.requestId, creatureId: aliceId, characterId: aliceId, tokenId: null, name: 'Aldra', check: { kind: 'skill', skill: 'intimidation', ability: 'str' }, label: 'Strength (Intimidation) Check',
    }]]);
    expect((await told('bob')).map(([, p]) => p.creatureId)).toEqual([bobId]);
    expect(await told('gm')).toEqual([['check.state', request]]);
    expect(await told('spec')).toEqual([]);
  });

  it('shows the DC with showDc', async () => {
    await ask([{ characterId: aliceId }], STRENGTH, { dc: 15, showDc: true });
    expect((await told('alice'))[0][1]).toMatchObject({ dc: 15 });
  });

  it('counts a character once, by its sheet and by its token', async () => {
    expect((await ask([{ characterId: aliceId }, { tokenId: 'aldra' }, { characterId: aliceId }], STRENGTH)).creatures).toEqual([expect.objectContaining({ creatureId: aliceId, characterId: aliceId, tokenId: 'aldra' })]);
  });

  it('prompts the player of a creature they control, not of one hidden from them', async () => {
    await ask([{ tokenId: 'wolf' }, { tokenId: 'kept' }], STRENGTH);
    expect((await told('bob')).map(([, p]) => p.creatureId)).toEqual(['wolf']);
  });

  it('names the token of the character only where its player is sent it', async () => {
    const place = async (visible: boolean) => {
      const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((tokens as Array<{ id: string }>).map((t) => (t.id === 'aldra' ? { ...t, visible } : t))) } });
    };
    await ask([{ tokenId: 'aldra' }], STRENGTH);
    expect((await told('alice')).at(-1)![1]).toMatchObject({ creatureId: aliceId, tokenId: 'aldra' });
    await place(false);
    try {
      await ask([{ tokenId: 'aldra' }], STRENGTH);
      expect((await told('alice')).at(-1)![1]).toMatchObject({ creatureId: aliceId, tokenId: null });
    } finally { await place(true); }
  });

  it('is forgotten with its campaign, another\'s kept', async () => {
    const request = await ask([{ characterId: aliceId }], STRENGTH);
    clearRollRequests(randomUUID());
    expect((await openRollRequests(campaignId, 'GM', ids.gm)).states.map((s) => s.requestId)).toEqual([request.requestId]);
    clearRollRequests(campaignId);
    expect((await openRollRequests(campaignId, 'GM', ids.gm)).states).toEqual([]);
  });

  it('is the DM\'s alone, of creatures there are', async () => {
    for (const who of ['alice', 'spec'] as const) {
      expect(await call(who, 'check.request', { targets: [{ characterId: aliceId }], check: STRENGTH })).toEqual({ ok: false, error: 'Only the DM can ask for a check' });
      expect(await call(who, 'check.close', { requestId: 'x' })).toEqual({ ok: false, error: 'Only the DM can close a request' });
    }
    for (const target of [{ characterId: 'nobody' }, { tokenId: 'nobody' }, { tokenId: 'crate' }]) expect((await call('gm', 'check.request', { targets: [target], check: STRENGTH })).ok).toBe(false);
  });

  it('keeps no more than its cap open, and drops one past its time', async () => {
    const first = await ask([{ characterId: aliceId }], STRENGTH);
    for (let i = 1; i < OPEN_REQUESTS_MAX; i++) await ask([{ characterId: aliceId }], STRENGTH);
    expect((await call('gm', 'check.request', { targets: [{ characterId: aliceId }], check: STRENGTH })).error).toMatch(/Too many/);
    // The clock is back before anything is awaited: the sockets read it too.
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + REQUEST_TTL_MS + 1000);
    const later = openRollRequests(campaignId, 'GM', ids.gm);
    now.mockRestore();
    expect((await later).states).toEqual([]);
    expect(await answer('alice', first, aliceId)).toEqual({ ok: false, error: NOT_ASKED });
    // The requests above count toward the 50 a second (shared.ts), which the tests after this one would reach.
    await new Promise((r) => setTimeout(r, 1000));
  });
});

describe('answering', () => {
  it('rolls once from the sheet, publicly, with the ability asked for', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }], FORCE);
    const rolled = await answer('alice', request, aliceId);
    expect(rolled).toEqual({ ok: true, creatureId: aliceId, total: expect.any(Number), rollId: expect.any(String) });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: rolled.rollId } })).toMatchObject({ expression: '1d20+7', secret: false, purpose: 'Strength (Intimidation) Check', characterName: 'Aldra', kind: 'check', userId: ids.alice });
    expect(await answer('alice', request, aliceId)).toEqual({ ok: false, error: NOT_ASKED });
    expect(await answer('gm', request, aliceId)).toEqual({ ok: false, error: 'That check is rolled already' });
    expect(await prisma.diceRoll.count({ where: { campaignId, userId: ids.alice, rolledAt: { gte: (await prisma.diceRoll.findUniqueOrThrow({ where: { id: rolled.rollId } })).rolledAt } } })).toBe(1);
    // The skill's own ability, a plain check and a save.
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], { kind: 'skill', skill: 'intimidation' }), aliceId))).toBe('1d20+3');
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], STRENGTH), aliceId))).toBe('1d20+4');
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], { kind: 'save', ability: 'dex' }), aliceId))).toBe('1d20+4');
  });

  it('makes one roll of two answers at once', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }], STRENGTH);
    const both = await Promise.all([answer('alice', request, aliceId), answer('gm', request, aliceId)]);
    expect(both.map((a) => a.ok).sort()).toEqual([false, true]);
  });

  it('is refused for another\'s creature, in the words of a request that is over', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }], STRENGTH);
    for (const [requestId, creatureId] of [[request.requestId, bobId], [request.requestId, 'orc'], ['gone', aliceId]]) {
      expect(await call('alice', 'check.answer', { requestId, creatureId })).toEqual({ ok: false, error: NOT_ASKED });
    }
    expect((await answer('spec', request, aliceId)).ok).toBe(false);
    expect((await answer('gm', request, aliceId)).ok).toBe(true);
    expect((await told('alice')).slice(-2)).toEqual([
      ['check.answered', { requestId: request.requestId, creatureId: aliceId, total: expect.any(Number) }], ['check.over', { requestId: request.requestId }],
    ]);
  });

  it('rolls a creature from its stat block, for the GM and its player alone', async () => {
    const orc = await answer('gm', await ask([{ tokenId: 'orc' }], FORCE), 'orc');
    // Listed +2, Charisma 10 (0) out, Strength 16 (+3) in.
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: orc.rollId } })).toMatchObject({ expression: '1d20+5', secret: true });
    expect(await expressionOf(await answer('gm', await ask([{ tokenId: 'orc' }], { kind: 'save', ability: 'con' }), 'orc'))).toBe('1d20+5');
    const wolf = await answer('gm', await ask([{ tokenId: 'wolf' }], STRENGTH), 'wolf');
    await Promise.all([told('alice'), told('bob')]);
    const rollsOf = (who: Who) => heard[who].filter(([e]) => e === 'dice.rolled').map(([, p]) => p.id);
    expect(rollsOf('bob')).toEqual([wolf.rollId]);
    expect(rollsOf('alice')).toEqual([]);
  });

  it('asks the DM for a bonus it cannot read, and takes it from nobody else', async () => {
    const request = await ask([{ tokenId: 'blank' }, { characterId: aliceId }], STRENGTH);
    expect((await answer('gm', request, 'blank')).error).toMatch(/no bonus to read/);
    expect(await expressionOf(await answer('gm', request, 'blank', { bonus: -1 }))).toBe('1d20-1');
    expect(await answer('alice', request, aliceId, { bonus: 30 })).toEqual({ ok: false, error: 'Only the DM can give the bonus' });
  });

  it('reads no +0 off a sheet with no scores', async () => {
    await sheet(aliceId, { stats: {}, savingThrows: {} });
    for (const check of [STRENGTH, FORCE, { kind: 'save', ability: 'dex' }]) {
      const request = await ask([{ characterId: aliceId }], check);
      expect((await answer('alice', request, aliceId)).error).toMatch(/no bonus to read/);
      expect(await expressionOf(await answer('gm', request, aliceId, { bonus: 2 }))).toBe('1d20+2');
    }
  });

  it('takes a d20 rolled at the table where the campaign rolls its dice there', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }], FORCE);
    expect(await answer('alice', request, aliceId, { face: 12 })).toEqual({ ok: false, error: FACE_REFUSAL });
    await automation({ conditionsOnRolls: 'auto', dice: 'table' });
    await sheet(aliceId, { conditions: ['poisoned'] });
    const rolled = await answer('alice', request, aliceId, { face: 12 });
    expect(rolled.total).toBe(19);
    expect(await expressionOf(rolled)).toBe('1d20+7');
  });

  it('takes the total of real dice in every campaign, from the creature\'s player or the DM alone', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }], FORCE, { dc: 15, showDc: true });
    for (const typed of [{ total: 100 }, { total: -21 }, { total: 12.5 }, { total: 12, natural: 2 }, { total: 12, more: 1 }]) expect((await answer('alice', request, aliceId, { typed })).ok).toBe(false);
    // One way of rolling at a time: no face, and no mode, beside a total.
    expect((await answer('alice', request, aliceId, { typed: { total: 12 }, face: 3 })).ok).toBe(false);
    expect((await answer('alice', request, aliceId, { typed: { total: 12 }, mode: 'advantage' })).ok).toBe(false);
    expect(await answer('alice', request, bobId, { typed: { total: 12 } })).toEqual({ ok: false, error: NOT_ASKED });
    expect((await answer('spec', request, aliceId, { typed: { total: 12 } })).ok).toBe(false);
    // A sheet with no scores needs none: the player added their own.
    await sheet(aliceId, { stats: {}, savingThrows: {} });
    const rolled = await answer('alice', request, aliceId, { typed: { total: 21, natural: 20 } });
    expect(rolled).toEqual({ ok: true, creatureId: aliceId, total: 21, success: true, rollId: expect.any(String) });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: rolled.rollId } })).toMatchObject({ expression: '21', purpose: 'Strength (Intimidation) Check (typed, natural 20)', kind: 'check', userId: ids.alice, secret: false });
  });

  it('takes a typed save below zero; a condition that fails it still does', async () => {
    const save = { kind: 'save', ability: 'dex' };
    const rolled = await answer('alice', await ask([{ characterId: aliceId }], save), aliceId, { typed: { total: -2 } });
    expect(rolled.total).toBe(-2);
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: rolled.rollId } })).toMatchObject({ purpose: 'Dexterity Save (typed)', kind: 'save' });
    await sheet(aliceId, { conditions: ['paralyzed'] });
    expect(await answer('alice', await ask([{ characterId: aliceId }], save), aliceId, { typed: { total: 25 } })).toEqual({ ok: true, creatureId: aliceId, total: null, success: false, automatic: true });
  });

  it('leaves the creature unanswered where the roll could not be made', async () => {
    const request = await ask([{ characterId: aliceId }], STRENGTH);
    const failed = jest.spyOn(dice, 'rollForMember').mockResolvedValueOnce({ ok: false, status: 400, error: 'No dice' });
    try { expect(await answer('alice', request, aliceId)).toEqual({ ok: false, error: 'No dice' }); } finally { failed.mockRestore(); }
    expect((await answer('alice', request, aliceId)).ok).toBe(true);
  });
});

describe('what counts on the roll', () => {
  const rolledFor = async (check: object, extra: object = {}) => answer('alice', await ask([{ characterId: aliceId }], check), aliceId, extra);

  it('conditions, with the mode picked weighed against them', async () => {
    await sheet(aliceId, { conditions: ['poisoned'] });
    expect(await expressionOf(await rolledFor(FORCE))).toBe('2d20kl1+7');
    expect(await expressionOf(await rolledFor(FORCE, { mode: 'advantage' }))).toBe('1d20+7');
    await sheet(aliceId, { conditions: ['restrained'] });
    expect(await expressionOf(await rolledFor({ kind: 'save', ability: 'dex' }))).toBe('2d20kl1+4');
    expect(await expressionOf(await rolledFor({ kind: 'save', ability: 'str' }, { mode: 'advantage' }))).toBe('2d20kh1+4');
  });

  it('effects on the ability used, not on the skill\'s own', async () => {
    const put = (name: string, ability: string) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, effect: toJson({
      name, source: { kind: 'spell', name }, modifiers: [{ kind: 'roll', on: { kind: 'check', ability }, mode: 'adv' }, { kind: 'bonus', target: `check.${ability}`, amount: 1 }],
    }) } });
    try {
      await put('On Charisma', 'cha');
      expect(await expressionOf(await rolledFor(FORCE))).toBe('1d20+7');
      await put('On Strength', 'str');
      expect(await expressionOf(await rolledFor(FORCE))).toBe('2d20kh1+8');
      expect(await expressionOf(await rolledFor(STRENGTH))).toBe('2d20kh1+5');
    } finally { await prisma.activeEffect.deleteMany({ where: { campaignId } }); }
  });

  it('Reliable Talent, on a proficient skill with any ability, a d20 rolled at the table too', async () => {
    await sheet(aliceId, { level: 11, class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }] });
    expect((await showing(3, () => rolledFor(FORCE))).total).toBe(17);
    expect((await showing(3, () => rolledFor(STRENGTH))).total).toBe(7);
    await automation({ conditionsOnRolls: 'auto', dice: 'table' });
    expect((await rolledFor(FORCE, { face: 3 })).total).toBe(17);
  });

  it('Lucky, on a 1 the server rolled', async () => {
    await sheet(aliceId, { featuresAndTraits: [{ name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['save', 'check'], atMost: 1 } }] });
    const purposeOf = async (a: Answer) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: a.rollId } })).purpose;
    for (const check of [FORCE, { kind: 'save', ability: 'dex' }]) expect(await purposeOf(await showing(1, () => rolledFor(check)))).toContain('(Lucky: 1 → 1)');
    await automation({ dice: 'table' });
    expect(await purposeOf(await rolledFor(FORCE, { face: 1 }))).not.toContain('Lucky');
  });

  it('a form\'s body: its scores and skills, its own mind\'s where it keeps it', async () => {
    const form = (mind: string) => ({ hp: { current: 30, maximum: 30, temporary: 0, form: {
      creatureId: 'gone', name: 'Ape', mind, current: 19, max: 19, maximum: 19,
      creature: { statBlock: { abilities: { str: 16, dex: 14, con: 14, int: 6, wis: 12, cha: 7 }, skills: { athletics: 5 } } },
    } } });
    // Wild Shape: its own Charisma 10 and proficiency, Charisma out and the ape's Strength 16 in.
    await sheet(aliceId, form('own'));
    expect(await expressionOf(await rolledFor(FORCE))).toBe('1d20+6');
    expect(await expressionOf(await rolledFor(STRENGTH))).toBe('1d20+3');
    expect(await expressionOf(await rolledFor({ kind: 'skill', skill: 'athletics', ability: 'dex' }))).toBe('1d20+4');
    // Polymorph: the ape's alone, which lists no Intimidation.
    await sheet(aliceId, form('form'));
    expect(await expressionOf(await rolledFor(FORCE))).toBe('1d20+3');
  });

  it('a condition only the DM knows of, in no save the creature\'s player reads', async () => {
    const wolf = async (conditions: string[], hiddenConditions: string[]) => {
      const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((tokens as Array<{ id: string }>).map((t) => (t.id === 'wolf' || t.id === 'orc' ? { ...t, conditions, hiddenConditions } : t))) } });
    };
    const save = async (who: Who, id: string) => answer(who, await ask([{ tokenId: id }], { kind: 'save', ability: 'dex' }), id);
    try {
      await wolf(['Paralyzed'], ['paralyzed']);
      expect(await expressionOf(await save('bob', 'wolf'))).toBe('1d20+1');
      expect(await save('gm', 'orc')).toMatchObject({ total: null, automatic: true, success: false });
      await wolf(['Restrained'], ['Restrained']);
      expect(await expressionOf(await save('bob', 'wolf'))).toBe('1d20+1');
      expect(await expressionOf(await save('gm', 'orc'))).toBe('2d20kl1+1');
      // One the player is shown counts.
      await wolf(['Restrained'], []);
      expect(await expressionOf(await save('bob', 'wolf'))).toBe('2d20kl1+1');
    } finally { await wolf([], []); }
  });

  it('a condition that fails a save without a roll', async () => {
    await sheet(aliceId, { conditions: ['paralyzed'] });
    expect(await rolledFor({ kind: 'save', ability: 'dex' })).toEqual({ ok: true, creatureId: aliceId, total: null, success: false, automatic: true });
  });
});

describe('the d20 a number window asks for (real dice)', () => {
  const promptFor = async (check: object) => {
    heard.alice = [];
    await ask([{ characterId: aliceId }], check);
    return (await told('alice'))[0][1].d20;
  };
  const effect = (name: string, modifiers: object[], extra: object = {}) => prisma.activeEffect.create({ data: {
    campaignId, targetCharacterId: aliceId, effect: toJson({ name, source: { kind: 'spell', name }, modifiers }), ...extra,
  } });
  const adv = { kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'adv' };
  afterEach(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
  });

  it('is plain where nothing changes it', async () => {
    expect(await promptFor(FORCE)).toBeUndefined();
    expect(await promptFor({ kind: 'save', ability: 'dex' })).toBeUndefined();
  });

  it('is kept low for a poisoned roller, without the reason, and not where the table rolls conditions by hand', async () => {
    await sheet(aliceId, { conditions: ['poisoned'] });
    expect(await promptFor(FORCE)).toEqual({ mode: 'disadvantage' });
    await automation({ conditionsOnRolls: 'manual' });
    expect(await promptFor(FORCE)).toBeUndefined();
  });

  it('is kept high by an effect with advantage, and plain where both cancel', async () => {
    await effect('Keen', [adv]);
    expect(await promptFor({ kind: 'save', ability: 'dex' })).toEqual({ mode: 'advantage' });
    await sheet(aliceId, { conditions: ['restrained'] });
    expect(await promptFor({ kind: 'save', ability: 'dex' })).toBeUndefined();
  });

  it('carries the number 2024 exhaustion takes off', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { exhaustion: '2024-stacking' } } });
    await sheet(aliceId, { exhaustionLevel: 2 });
    expect(await promptFor(FORCE)).toEqual({ modifier: -4 });
    expect(await promptFor({ kind: 'save', ability: 'dex' })).toEqual({ modifier: -4 });
  });

  it('says nothing of an effect only the DM knows of', async () => {
    await effect('Secret', [adv], { hidden: true });
    expect(await promptFor({ kind: 'save', ability: 'dex' })).toBeUndefined();
  });

  it('is there again after a reload', async () => {
    await sheet(aliceId, { conditions: ['poisoned'] });
    await ask([{ characterId: aliceId }], FORCE);
    await told('alice');
    heard.alice = [];
    sockets.alice.emit('reactions.request_state');
    await new Promise((done) => setTimeout(done, 300));
    expect((await told('alice'))[0][1].d20).toEqual({ mode: 'disadvantage' });
  });
});

describe('what only the table knows of the situation', () => {
  const HISTORY = { kind: 'skill', skill: 'history' };
  const knows = (does: string, name = 'Stonecunning') => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'situation', on: { kind: 'check', ability: 'int', skill: 'history' }, does, text: 'about old stonework' }] }] });
  const KEY = 'Stonecunning: about old stonework';
  const scholar = (extra: object = {}, does = 'expertise') => sheet(aliceId, { stats: { ...data().stats, intelligence: { score: 14 } }, featuresAndTraits: [knows(does)], ...extra });
  const promptOf = async (who: Who) => (await told(who)).filter(([e]) => e === 'check.prompt').at(-1)![1];

  it('is a switch in the prompt of the check it is for, and in no other', async () => {
    await scholar();
    await ask([{ characterId: aliceId }, { characterId: bobId }], HISTORY);
    expect(await promptOf('alice')).toMatchObject({ offers: [{ key: KEY, name: 'Stonecunning', text: 'about old stonework', does: 'expertise', plus: 6 }] });
    expect(await promptOf('bob')).not.toHaveProperty('offers');
    for (const check of [STRENGTH, { kind: 'save', ability: 'int' }]) {
      await ask([{ characterId: aliceId }], check);
      expect(await promptOf('alice')).not.toHaveProperty('offers');
    }
  });

  it('doubles the proficiency bonus where it is switched on, and only then; what is not offered counts for nothing', async () => {
    await scholar();
    for (const [extra, expression] of [[{}, '1d20+2'], [{ told: [KEY] }, '1d20+2+6'], [{ told: ['Stonecunning: about ships'] }, '1d20+2']] as const) {
      const rolled = await answer('alice', await ask([{ characterId: aliceId }], HISTORY), aliceId, extra);
      expect(await expressionOf(rolled)).toBe(expression);
      expect((await prisma.diceRoll.findUniqueOrThrow({ where: { id: rolled.rollId } })).purpose?.includes('Stonecunning')).toBe(expression.endsWith('+6'));
    }
  });

  it('gives advantage, which a disadvantage of its own cancels, and says both for real dice', async () => {
    await scholar({}, 'adv');
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], HISTORY), aliceId, { told: [KEY] }))).toBe('2d20kh1+2');
    expect(await promptOf('alice')).toMatchObject({ d20Told: { mode: 'advantage' } });
    await scholar({ conditions: ['Poisoned'] }, 'adv');
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], HISTORY), aliceId, { told: [KEY] }))).toBe('1d20+2');
    const prompt = await promptOf('alice');
    expect(prompt).toMatchObject({ d20: { mode: 'disadvantage' } });
    expect(prompt).not.toHaveProperty('d20Told');
  });
});

describe('the group\'s verdict', () => {
  const high = (who: Who, r: CheckState, id: string) => showing(20, () => answer(who, r, id));
  const low = (who: Who, r: CheckState, id: string) => showing(1, () => answer(who, r, id));

  it('comes when all have rolled: at least half succeeded', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }], STRENGTH, { dc: 15, showDc: true });
    expect(await high('alice', request, aliceId)).toMatchObject({ total: 24, success: true });
    expect((await told('gm')).at(-1)![1]).toMatchObject({ status: 'open', successes: 1, missing: [bobId], verdict: null });
    // Her part is over with her answer; the verdict is the DM's.
    expect((await told('alice')).slice(1)).toEqual([['check.answered', { requestId: request.requestId, creatureId: aliceId, total: 24, success: true }], ['check.over', { requestId: request.requestId }]]);
    expect(await low('bob', request, bobId)).toMatchObject({ total: 5, success: false });
    expect((await told('gm')).at(-1)![1]).toMatchObject({ status: 'done', successes: 1, missing: [], verdict: 'success' });
    for (const who of ['alice', 'bob'] as const) expect((await told(who)).map(([e]) => e)).toEqual(['check.prompt', 'check.answered', 'check.over']);
    expect((await call('gm', 'check.close', { requestId: request.requestId })).error).toBe('That request is over');
  });

  it('is the DM\'s alone, and nobody\'s without a DC or for a save', async () => {
    const hidden = await ask([{ characterId: aliceId }], STRENGTH, { dc: 15 });
    expect(await high('alice', hidden, aliceId)).not.toHaveProperty('success');
    expect((await told('gm')).at(-1)![1]).toMatchObject({ status: 'done', verdict: 'success' });
    expect((await told('alice')).map(([e]) => e)).toEqual(['check.prompt', 'check.answered', 'check.over']);
    await high('alice', await ask([{ characterId: aliceId }], STRENGTH), aliceId);
    expect((await told('gm')).at(-1)![1]).toMatchObject({ status: 'done', successes: null, verdict: null });
    await high('alice', await ask([{ characterId: aliceId }], { kind: 'save', ability: 'dex' }, { dc: 10, showDc: true }), aliceId);
    expect((await told('gm')).at(-1)![1]).toMatchObject({ status: 'done', successes: 1, verdict: null });
    expect(JSON.stringify(await told('alice'))).not.toContain('verdict');
  });

  it('comes when the DM closes, who has not rolled being no success', async () => {
    const request = await ask([{ characterId: aliceId }, { characterId: bobId }, { tokenId: 'orc' }], STRENGTH, { dc: 15 });
    await high('alice', request, aliceId);
    expect((await call('gm', 'check.close', { requestId: request.requestId })).request).toMatchObject({ status: 'closed', successes: 1, missing: [bobId, 'orc'], verdict: 'failure' });
    // Bob's prompt was open; Alice's was over with her answer, and she hears nothing.
    expect((await told('bob')).at(-1)).toEqual(['check.over', { requestId: request.requestId }]);
    expect((await told('alice')).map(([e]) => e)).toEqual(['check.prompt', 'check.answered', 'check.over']);
    expect(await answer('bob', request, bobId)).toEqual({ ok: false, error: NOT_ASKED });
  });

  it('waits for the last of a player\'s own creatures', async () => {
    const request = await ask([{ characterId: bobId }, { tokenId: 'wolf' }, { characterId: aliceId }], STRENGTH);
    await answer('bob', request, 'wolf');
    expect((await told('bob')).map(([e]) => e)).toEqual(['check.prompt', 'check.prompt', 'check.answered']);
    await answer('bob', request, bobId);
    expect((await told('bob')).map(([e]) => e).slice(3)).toEqual(['check.answered', 'check.over']);
  });

  it('ends the prompt of a creature hidden from its player since', async () => {
    const wolf = async (visible: boolean) => {
      const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((tokens as Array<{ id: string }>).map((t) => (t.id === 'wolf' ? { ...t, visible } : t))) } });
    };
    const both = () => ask([{ characterId: bobId }, { tokenId: 'wolf' }], STRENGTH, { dc: 15, showDc: true });
    try {
      // Bob has answered for his character; the DM hides the wolf and rolls for it.
      const rolled = await both();
      await answer('bob', rolled, bobId);
      await wolf(false);
      expect(await answer('bob', rolled, 'wolf')).toEqual({ ok: false, error: NOT_ASKED });
      await answer('gm', rolled, 'wolf');
      expect((await told('bob')).slice(-2)).toEqual([['check.answered', { requestId: rolled.requestId, creatureId: 'wolf' }], ['check.over', { requestId: rolled.requestId }]]);
      // Rolled before his own: that prompt alone ends.
      await wolf(true);
      const first = await both();
      await wolf(false);
      await answer('gm', first, 'wolf');
      expect((await told('bob')).at(-1)).toEqual(['check.answered', { requestId: first.requestId, creatureId: 'wolf' }]);
      await answer('bob', first, bobId);
      expect((await told('bob')).at(-1)).toEqual(['check.over', { requestId: first.requestId }]);
      // Closed instead.
      await wolf(true);
      const closed = await both();
      await answer('bob', closed, bobId);
      await wolf(false);
      await call('gm', 'check.close', { requestId: closed.requestId });
      expect((await told('bob')).at(-1)).toEqual(['check.over', { requestId: closed.requestId }]);
      expect((await told('alice'))).toEqual([]);
    } finally { await wolf(true); }
  });

  it('never comes of a request withdrawn', async () => {
    const request = await ask([{ characterId: aliceId }], STRENGTH, { dc: 15, showDc: true });
    expect((await call('gm', 'check.close', { requestId: request.requestId, withdraw: true })).request).toMatchObject({ status: 'withdrawn', verdict: null });
    expect((await told('alice')).at(-1)).toEqual(['check.over', { requestId: request.requestId, withdrawn: true }]);
  });
});

it('a reconnect sends the open prompts again, and the GM the open requests', async () => {
  const open = await ask([{ characterId: aliceId }, { characterId: bobId }], STRENGTH);
  await answer('bob', open, bobId);
  for (const who of WHO) { await told(who); heard[who] = []; sockets[who].emit('reactions.request_state'); }
  const wait = async (who: Who) => { for (let i = 0; i < 100 && !heard[who].some(([e]) => e.startsWith('check.')); i++) await new Promise((r) => setTimeout(r, 20)); };
  await Promise.all([wait('gm'), wait('alice')]);
  expect((await told('gm')).map(([e, p]) => [e, p.requestId, p.missing])).toEqual([['check.state', open.requestId, [aliceId]]]);
  expect((await told('alice')).map(([e, p]) => [e, p.creatureId])).toEqual([['check.prompt', aliceId]]);
  expect(await told('bob')).toEqual([]);
  expect(await told('spec')).toEqual([]);
});

describe('the optional check rules', () => {
  const rules = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: value } });
  afterEach(() => rules({}));

  it('refuses another ability where the campaign does not use it', async () => {
    await rules({ skillOtherAbility: false });
    expect((await call('gm', 'check.request', { targets: [{ characterId: aliceId }], check: FORCE })).error).toMatch(/own ability/);
    await ask([{ characterId: aliceId }], { kind: 'skill', skill: 'intimidation' });
  });

  it('rolls a die for the proficiency bonus', async () => {
    await rules({ proficiencyDie: true });
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], FORCE), aliceId))).toBe('1d20+1d6+4');
    expect(await expressionOf(await answer('alice', await ask([{ characterId: aliceId }], { kind: 'save', ability: 'dex' }), aliceId))).toBe('1d20+1d6+1');
  });

  it('passes an easy check with no roll where the DC is shown', async () => {
    await rules({ autoSuccess: true });
    const request = await ask([{ characterId: aliceId }], STRENGTH, { dc: 13, showDc: true });
    expect(await answer('alice', request, aliceId)).toEqual({ ok: true, creatureId: aliceId, total: null, success: true, automatic: true });
  });

  it('rolls as ever where the DC is hidden, and tells the DM alone', async () => {
    await rules({ autoSuccess: true });
    const request = await ask([{ characterId: aliceId }], STRENGTH, { dc: 13 });
    const rolled = await showing(2, () => answer('alice', request, aliceId));
    expect(rolled).toEqual({ ok: true, creatureId: aliceId, total: 6, rollId: expect.any(String) });
    expect((await told('gm')).at(-1)![1]).toMatchObject({ successes: 1, creatures: [{ result: { total: 6, success: true, byRule: true } }] });
    expect((await told('alice')).find(([e]) => e === 'check.answered')![1]).toEqual({ requestId: request.requestId, creatureId: aliceId, total: 6 });
  });
});

describe('a check that needs sight, of a blinded creature', () => {
  const SEE = { kind: 'skill', skill: 'perception', sight: true };
  const blind = { conditions: ['Blinded'] };
  const hooks = async (who: Who) => { await told(who); return heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [p.text] : [])); };
  const place = async (extra: object) => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((tokens as Array<{ id: string }>).map((t) => (t.id === 'orc' ? { ...t, conditions: [], hiddenConditions: [], ...extra } : t))) } });
  };
  afterEach(async () => {
    await place({});
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('fails with no roll, by its condition or an effect that gives it, with real dice too', async () => {
    await sheet(aliceId, blind);
    const request = await ask([{ characterId: aliceId }], SEE, { dc: 5 });
    expect((await told('alice'))[0][1]).toMatchObject({ check: { kind: 'skill', skill: 'perception', ability: 'wis', sight: true } });
    expect(await answer('alice', request, aliceId, { typed: { total: 25 } })).toEqual({ ok: true, creatureId: aliceId, total: null, success: false, automatic: true });
    await sheet(aliceId);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, appliedById: ids.gm, effect: toJson({ name: 'Ash', source: { kind: 'manual', name: 'Ash' }, modifiers: [{ kind: 'condition', condition: 'blinded' }] }) } });
    expect(await answer('alice', await ask([{ characterId: aliceId }], SEE), aliceId)).toMatchObject({ total: null, success: false });
    await place(blind);
    expect(await answer('gm', await ask([{ tokenId: 'orc' }], { kind: 'ability', ability: 'int', sight: true }), 'orc')).toMatchObject({ total: null, success: false });
  });

  it('is rolled where it sees, where the check needs no sight, and where the table says so by hand', async () => {
    expect((await answer('alice', await ask([{ characterId: aliceId }], SEE), aliceId)).rollId).toBeDefined();
    await sheet(aliceId, blind);
    expect((await answer('alice', await ask([{ characterId: aliceId }], { kind: 'skill', skill: 'perception' }), aliceId)).rollId).toBeDefined();
    await automation({ conditionsOnRolls: 'manual' });
    expect((await answer('alice', await ask([{ characterId: aliceId }], SEE), aliceId)).rollId).toBeDefined();
    expect(await hooks('gm')).toEqual([]);
  });

  it('is rolled and told to the DM alone where conditions are only suggested, or only the DM knows of it', async () => {
    await sheet(aliceId, blind);
    await automation({ conditionsOnRolls: 'suggest' });
    expect((await answer('alice', await ask([{ characterId: aliceId }], SEE), aliceId)).rollId).toBeDefined();
    expect(await hooks('gm')).toEqual(['Aldra is blinded: a check that needs sight fails.']);
    await automation({ conditionsOnRolls: 'auto' });
    await sheet(aliceId);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, appliedById: ids.gm, hidden: true, effect: toJson({ name: 'Ash', source: { kind: 'manual', name: 'Ash' }, modifiers: [{ kind: 'condition', condition: 'blinded' }] }) } });
    expect((await answer('alice', await ask([{ characterId: aliceId }], SEE), aliceId)).rollId).toBeDefined();
    expect(await hooks('gm')).toHaveLength(2);
    expect(await hooks('alice')).toEqual([]);
  });

  it('is no saving throw', async () => {
    expect((await call('gm', 'check.request', { targets: [{ characterId: aliceId }], check: { kind: 'save', ability: 'dex', sight: true } })).ok).toBe(false);
  });
});

describe('automatic success with real dice', () => {
  const rules = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: value } });
  afterEach(() => rules({}));

  it('passes a typed total too, and keeps it as typed', async () => {
    await rules({ autoSuccess: true });
    for (const showDc of [false, true]) {
      const request = await ask([{ characterId: aliceId }], STRENGTH, { dc: 13, showDc });
      expect(await answer('alice', request, aliceId, { typed: { total: 5 } })).toMatchObject({ ok: true, total: 5 });
      expect((await told('gm')).at(-1)![1]).toMatchObject({ successes: 1, creatures: [{ result: { total: 5, success: true, byRule: true } }] });
    }
  });
});
