// Added for Mistwarden on 2026-12-26.
/**
 * Breaking free over the socket (services/escape.ts): the check against an effect's DC and against a grappler, the action
 * it takes, who may ask, and that one request is one roll.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import * as dice from '../../services/dice';
import { toJson } from '../../utils/prisma-json';
import { clearCeilings } from '../shared';
import * as prismaJson from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;
let other: ClientSocket;

interface Answer { ok: boolean; error?: string; free?: boolean; total?: number; dc?: number; warning?: string }
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const escape = (socket: ClientSocket, effectId: string, extra: object = {}) => call(socket, 'effect.escape', { effectId, tokenId: 'brann', requestId: randomUUID(), ...extra });

/** A score that decides the roll: 30 gives +10, 1 gives -5. */
const sheet = (str: number, dex: number, more: object = {}) => ({
  characterName: 'Brann', level: 1, hp: { current: 10, maximum: 10, temporary: 0 },
  stats: { strength: { score: str }, dexterity: { score: dex }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } }, ...more,
});
const setSheet = (data: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
const block = (athletics: number) => ({ ac: 12, abilities: { str: 14, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, skills: { athletics } });
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id === 'brann' ? 'Brann' : 'Ogre', imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const place = (brann: object = {}, ogre: object = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, ...brann }), tok('ogre', 2, { statBlock: block(3), ...ogre }),
]) } });
const held = async (effect: object, row: object = {}) => (await prisma.activeEffect.create({ data: {
  campaignId, targetCharacterId: charId, appliedById: gmId,
  effect: toJson({ name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], tone: 'harmful', ...effect }), ...row,
} })).id;
const net = (dc: number, row: object = {}) => held({ escape: { dc, ability: 'str' } }, row);
const grapple = (row: object = { sourceTokenId: 'ogre' }) => held({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }, row);
const stands = async (id: string) => !!(await prisma.activeEffect.findUnique({ where: { id } }));
const rolls = () => prisma.diceRoll.findMany({ where: { campaignId }, orderBy: { rolledAt: 'asc' } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
const fight = (more: Partial<CombatantEntry> = {}) => setState(campaignId, { active: true, round: 1, currentTokenId: 'brann', combatants: [{ ...combatant('brann'), ...more }, combatant('ogre')] });
const action = () => getState(campaignId).combatants.find((c) => c.tokenId === 'brann')?.economy?.action ?? false;
const settings = (data: object) => prisma.campaign.update({ where: { id: campaignId }, data });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `esc-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Esc ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Escape ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(10, 10)) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await settings({ currentMapId: mapId });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
});

beforeEach(async () => {
  clearCeilings();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await settings({ automation: {}, playersSeeTargetNumbers: false });
  await setSheet(sheet(30, 10));
  await place();
  clearState(campaignId);
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await settings({ currentMapId: null });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('a check against an effect\'s DC', () => {
  it('ends the effect on a success, with its condition, and says so', async () => {
    const id = await net(10);
    expect(await escape(player, id)).toMatchObject({ ok: true, free: true, dc: 10, total: expect.any(Number) });
    expect(await stands(id)).toBe(false);
    const [roll] = await rolls();
    expect(roll).toMatchObject({ purpose: 'Escape (Strength)', label: 'Escape', kind: 'check', userId: playerId });
    expect(roll.expression).toMatch(/^1d20\s*\+\s*10$/);
  });

  it('leaves it on a failure', async () => {
    const id = await net(40);
    expect(await escape(player, id)).toMatchObject({ ok: true, free: false, dc: 40 });
    expect(await stands(id)).toBe(true);
  });

  it('is made with the higher of Athletics and Acrobatics where no ability is named', async () => {
    await setSheet(sheet(10, 30));
    await escape(player, await held({ escape: { dc: 10 } }));
    expect((await rolls())[0].purpose).toBe('Escape (Acrobatics)');
  });

  it('names the DC in the log only while players see the target numbers', async () => {
    await settings({ playersSeeTargetNumbers: true });
    await escape(player, await net(10));
    expect((await rolls())[0].label).toBe('Escape · DC 10');
  });

  it('rolls and spends once for one request, however often it is sent', async () => {
    fight();
    const id = await net(40);
    const requestId = randomUUID();
    const [a, b] = await Promise.all([escape(player, id, { requestId }), escape(player, id, { requestId })]);
    expect(a).toEqual(b);
    expect(await escape(player, id, { requestId })).toEqual(a);
    expect(await rolls()).toHaveLength(1);
  });
});

describe('its check thrown by hand', () => {
  it('says what it would roll, rolling and spending nothing', async () => {
    fight();
    const id = await net(12);
    expect(await escape(player, id, { ask: true })).toEqual({ ok: true, expression: '1d20+10', purpose: 'Escape (Strength)' });
    expect(await rolls()).toEqual([]);
    expect(action()).toBe(false);
    expect(await stands(id)).toBe(true);
  });

  it('asks for no number once the action is used', async () => {
    fight();
    const id = await net(40);
    expect((await escape(player, id)).ok).toBe(true);
    expect(await escape(player, id, { ask: true })).toEqual({ ok: false, error: 'The action is used this turn.' });
  });

  it('takes the typed total against the DC, and logs it as typed', async () => {
    fight();
    const id = await net(12);
    expect(await escape(player, id, { typed: { total: 11 } })).toMatchObject({ ok: true, free: false, total: 11 });
    fight();
    expect(await escape(player, id, { typed: { total: 12 } })).toMatchObject({ ok: true, free: true, total: 12 });
    expect((await rolls()).map((r) => [r.expression, r.purpose])).toEqual([['11', 'Escape (Strength) (typed)'], ['12', 'Escape (Strength) (typed)']]);
  });

  it('rolls who holds the creature at the server still', async () => {
    await place({}, { statBlock: block(3) });
    const id = await grapple();
    expect(await escape(player, id, { typed: { total: 30 } })).toMatchObject({ ok: true, free: true });
    expect((await rolls()).map((r) => [r.purpose, r.expression])).toEqual([['Escape (Athletics) (typed)', '30'], ['Athletics (Grapple)', '1d20+3']]);
  });

  it('answers no other player, asked or thrown', async () => {
    const id = await net(12);
    for (const extra of [{ ask: true }, { typed: { total: 20 } }]) expect((await escape(other, id, extra)).ok).toBe(false);
    expect(await stands(id)).toBe(true);
  });
});

describe('a grapple won in a contest', () => {
  it('is rolled against the Athletics of the creature that holds it', async () => {
    const id = await grapple();
    // +10 against -20: free whatever falls.
    await place({}, { statBlock: block(-20) });
    expect(await escape(player, id)).toMatchObject({ ok: true, free: true });
    expect(await stands(id)).toBe(false);
    expect((await rolls()).map((r) => r.purpose)).toEqual(['Escape (Athletics)', 'Athletics (Grapple)']);
  });

  it('holds on against a stronger one, and answers a player no number of theirs', async () => {
    await place({}, { statBlock: block(40) });
    const id = await grapple();
    const answer = await escape(player, id);
    expect(answer).toMatchObject({ ok: true, free: false });
    expect(Object.keys(answer).sort()).toEqual(['free', 'ok', 'total']);
    expect(await stands(id)).toBe(true);
  });

  it('adds the dice against a creature its state names, where that one holds it and the player is sent it', async () => {
    const ward = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true } };
    const named = async (markTargetId: string, ogre: object = {}, socket = player) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await place({}, ogre);
      await held({ ...ward, markTargetId });
      await escape(socket, await grapple());
      return (await rolls()).filter((r) => r.purpose?.startsWith('Escape')).map((r) => r.expression.includes('1d6'));
    };
    expect(await named('ogre')).toEqual([true]);
    expect(await named('someone')).toEqual([false]);
    const told: string[] = [];
    const listen = (e: { text: string }) => { told.push(e.text); };
    gm.on('effect.hook', listen);
    expect(await named('ogre', { visible: false })).toEqual([false]);
    for (let i = 0; i < 40 && told.length === 0; i += 1) await new Promise((r) => setTimeout(r, 50));
    gm.off('effect.hook', listen);
    expect(told.join('\n')).toContain('Test Ward: Brann adds dice to this check');
    // Nor by the DM's own roll, which that player reads: the holder in fog, or a mere shape to them.
    expect(await named('ogre', {}, gm)).toEqual([true]);
    expect(await named('ogre', { obscured: true }, gm)).toEqual([false]);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 10, cellPx: 50, revealed: Array.from({ length: 200 }, (_, i) => i % 20 !== 2) }) } });
    try {
      expect(await named('ogre', {}, gm)).toEqual([false]);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('counts the grappler\'s dice against who tries to get free, and leaves them out where who reads its check is not sent that one', async () => {
    const told: string[] = [];
    const listen = (e: { text: string }) => { told.push(e.text); };
    gm.on('effect.hook', listen);
    const opposed = async (brann: object) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await place(brann);
      await held({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }, { kind: 'roll', on: { kind: 'check' }, mode: 'dis', when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true }, markTargetId: 'brann' }, { targetCharacterId: null, targetTokenId: 'ogre' });
      await settings({ automation: { conditionsOnRolls: 'auto' } });
      await escape(player, await grapple());
      return (await rolls()).find((r) => r.purpose?.startsWith('Athletics (Grapple)'))?.expression;
    };
    try {
      expect(await opposed({})).toMatch(/^2d20kl1.*1d6/);
      expect(told.join('\n')).not.toContain('left out');
      // A shape to all but its own player; the other player reads the ogre's check.
      expect(await opposed({ obscured: true })).toMatch(/^1d20(?!.*1d6)/);
      for (let i = 0; i < 100 && told.length < 2; i += 1) await new Promise((r) => setTimeout(r, 25));
      expect(told.join('\n')).toContain('adds dice to this check');
      expect(told.join('\n')).toContain('has disadvantage on this check');
    } finally {
      gm.off('effect.hook', listen);
    }
  });

  it('leaves them out where another player reads the check and is not sent who holds it, asked or made, and where its own player is a GM by now', async () => {
    const ward = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true }, markTargetId: 'ogre' };
    const member = { userId_campaignId: { userId: otherId, campaignId } };
    const both = async (ogre: object, socket = player) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await place({}, ogre);
      await held(ward);
      const id = await grapple();
      const asked = await escape(socket, id, { ask: true }) as Answer & { expression?: string };
      await escape(socket, id);
      return [asked.expression, (await rolls()).find((r) => r.purpose?.startsWith('Escape'))?.expression].map((x) => x?.includes('1d6'));
    };
    // A shape to all but its own player.
    const own = { obscured: true, controlledBy: playerId };
    expect(await both(own)).toEqual([false, false]);
    await prisma.campaignMembership.delete({ where: member });
    try {
      expect(await both(own)).toEqual([true, true]);
    } finally {
      await prisma.campaignMembership.create({ data: { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] } });
    }
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { role: 'GM' } });
    try {
      expect(await both({ obscured: true }, gm)).toEqual([false, false]);
    } finally {
      await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { role: 'PLAYER' } });
    }
  });

  it('of a creature no player has, adds them only where every player is sent who holds it', async () => {
    const on = { targetCharacterId: null, targetTokenId: 'brann' };
    const rolledWith = async (ogre: object) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await place({ controlledBy: null, characterId: null, type: 'npc', statBlock: block(3) }, ogre);
      await held({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true }, markTargetId: 'ogre' }, on);
      expect(await escape(gm, await grapple({ ...on, sourceTokenId: 'ogre' }))).toMatchObject({ ok: true });
      return (await rolls()).filter((r) => r.purpose?.startsWith('Escape')).map((r) => r.expression.includes('1d6'));
    };
    expect(await rolledWith({})).toEqual([true]);
    expect(await rolledWith({ obscured: true })).toEqual([false]);
  });

  it('spends and rolls nothing where who holds the creature, or its bonus, is not known', async () => {
    fight();
    for (const setUp of [() => grapple({}), async () => { await place({}, { statBlock: null }); return grapple(); }]) {
      expect(await escape(player, await setUp())).toMatchObject({ ok: false, error: expect.stringMatching(/the DM decides/) });
    }
    expect(action()).toBe(false);
    expect(await rolls()).toHaveLength(0);
  });
});

describe('the action it takes', () => {
  it('is marked in a fight, and refused once it is used', async () => {
    fight();
    const id = await net(40);
    expect((await escape(player, id)).ok).toBe(true);
    expect(action()).toBe(true);
    expect(await escape(player, id)).toEqual({ ok: false, error: 'The action is used this turn.' });
    expect(await rolls()).toHaveLength(1);
  });

  it('is given back where the holder\'s dice are refused after its own fell', async () => {
    fight();
    const id = await grapple();
    const original = dice.rollForMember;
    const spy = jest.spyOn(dice, 'rollForMember').mockImplementation((...args) => ((args[2] as { purpose: string }).purpose === 'Athletics (Grapple)'
      ? Promise.resolve({ ok: false, status: 400, error: 'No dice' }) : original(...args)));
    try {
      expect(await escape(player, id)).toEqual({ ok: false, error: 'No dice' });
    } finally {
      spy.mockRestore();
    }
    expect(action()).toBe(false);
    expect(await stands(id)).toBe(true);
  });

  it('is the table\'s own to mark in manual', async () => {
    await settings({ automation: { standardActions: 'manual' } });
    fight();
    const id = await net(40);
    expect((await escape(player, id)).ok).toBe(true);
    expect((await escape(player, id)).ok).toBe(true);
    expect(action()).toBe(false);
  });

  it('is not there for a creature that cannot act: a player is refused, the DM only told', async () => {
    fight();
    await setSheet(sheet(30, 10, { conditions: ['Stunned'] }));
    const id = await net(40);
    expect(await escape(player, id)).toMatchObject({ ok: false, error: expect.stringMatching(/no actions/) });
    expect(await rolls()).toHaveLength(0);
    expect(await escape(gm, id)).toMatchObject({ ok: true, warning: expect.stringMatching(/no actions/) });
    fight({ surprised: true });
    expect(await escape(gm, id)).toMatchObject({ ok: false, error: expect.stringMatching(/^Surprised/) });
  });
});

describe('who may ask', () => {
  const gone = { ok: false, error: 'Effect not found' };

  it('is the DM and who controls the token; anyone else hears the plain not found, as of an effect they may not see', async () => {
    const id = await net(40);
    const hidden = await net(40, { hidden: true });
    // More tries than one user has a second.
    const fresh = () => { clearCeilings(); return true; };
    const elsewhere = await net(40, { targetCharacterId: null, targetTokenId: 'ogre' });
    expect(await escape(other, id)).toEqual(gone);
    expect(await escape(player, hidden)).toEqual(gone);
    expect(await escape(player, elsewhere)).toEqual(gone);
    expect(await escape(player, elsewhere, { tokenId: 'ogre' })).toEqual(gone);
    expect(fresh() && await escape(player, randomUUID())).toEqual(gone);
    expect(await escape(player, id, { tokenId: 'nobody' })).toEqual(gone);
    expect(await rolls()).toHaveLength(0);
    // The DM tries for it: the DMs' roll alone, and no player hears of it.
    const heard: string[] = [];
    const listen = (event: string, payload: unknown) => { heard.push(`${event} ${JSON.stringify(payload)}`); };
    for (const s of [player, other]) s.onAny(listen);
    expect((await escape(gm, hidden)).ok).toBe(true);
    const held = await grapple({ sourceTokenId: 'ogre', hidden: true });
    expect((await escape(gm, held)).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    for (const s of [player, other]) s.offAny(listen);
    expect((await rolls()).map((r) => [r.purpose, r.secret, r.userId])).toEqual([['Escape (Strength)', true, gmId], ['Escape (Athletics)', true, gmId], ['Athletics (Grapple)', true, gmId]]);
    expect(heard.filter((h) => /dice\.|Escape|Grapple/.test(h))).toEqual([]);
  });

  it("rolls a hidden hold by a player's own creature as the DM's too, never as that player's", async () => {
    await place({}, { controlledBy: otherId });
    const shown = await grapple();
    await escape(player, shown);
    expect((await rolls()).map((r) => r.userId)).toEqual([playerId, otherId]);
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await escape(gm, await grapple({ sourceTokenId: 'ogre', hidden: true }));
    expect((await rolls()).map((r) => [r.userId, r.secret])).toEqual([[gmId, true], [gmId, true]]);
  });

  it('reads no map for an effect that is not there, nor for one hidden from the player', async () => {
    const hidden = await net(40, { hidden: true });
    const read = jest.spyOn(prismaJson, 'readTokens');
    try {
      expect(await escape(player, randomUUID())).toEqual(gone);
      expect(await escape(player, hidden)).toEqual(gone);
      expect(await escape(gm, randomUUID())).toEqual(gone);
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it('is refused past five tries in a second', async () => {
    const tries = await Promise.all(Array.from({ length: 6 }, () => escape(player, randomUUID())));
    expect(tries.filter((t) => /at once/.test(t.error ?? ''))).toHaveLength(1);
  });

  it('refuses a proposal, an effect that says nothing of it, and a malformed request', async () => {
    expect(await escape(player, await net(10, { pending: true }))).toEqual(gone);
    expect(await escape(player, await held({}))).toMatchObject({ ok: false, error: 'Nothing says how to get free of that' });
    expect((await call(player, 'effect.escape', { effectId: 'x', tokenId: 'brann' })).ok).toBe(false);
  });
});

describe('letting go of a grapple', () => {
  const end = (socket: ClientSocket, id: string) => call(socket, 'effect.end', { id });
  const letGo = { ok: false, error: 'Only the one who grapples can let go.' };
  const notTheirs = { ok: false, error: 'You cannot end that effect' };
  /** What `socket` is told it may end of `id` after the table is sent the effects again. */
  const told = async (socket: ClientSocket, id: string) => {
    const sent = waitForEvent<{ effects: Array<{ id: string; canEnd: boolean }> }>(socket, 'effects.state');
    await end(gm, await net(10));
    return (await sent).effects.find((e) => e.id === id)?.canEnd;
  };

  it('is for who grapples and the DM: the one held escapes, whoever applied the row', async () => {
    await place({}, { controlledBy: otherId });
    const id = await grapple({ sourceTokenId: 'ogre', appliedById: playerId });
    expect(await told(player, id)).toBe(false);
    expect(await told(other, id)).toBe(true);
    expect(await end(player, id)).toEqual(letGo);
    expect((await end(other, id)).ok).toBe(true);
    expect(await stands(id)).toBe(false);
  });

  it('says no more of a grappler the player is not sent', async () => {
    await place({}, { visible: false });
    const id = await grapple();
    expect(await end(player, id)).toEqual(letGo);
    expect(await end(other, id)).toEqual(notTheirs);
    expect((await end(gm, id)).ok).toBe(true);
  });

  it("holds for a character that grapples a creature another player controls", async () => {
    await place({}, { controlledBy: otherId });
    const id = await grapple({ sourceCharacterId: charId, targetCharacterId: null, targetTokenId: 'ogre' });
    expect(await told(other, id)).toBe(false);
    expect(await end(other, id)).toEqual(letGo);
    expect((await end(player, id)).ok).toBe(true);
  });

  it('leaves the side held free to end it once the grappler is on no map', async () => {
    const id = await grapple({ sourceTokenId: 'long-gone' });
    expect(await told(player, id)).toBe(true);
    expect((await end(player, id)).ok).toBe(true);
    expect(await stands(id)).toBe(false);
  });

  it('leaves the side held free to end it where standard actions are kept by hand', async () => {
    await settings({ automation: { standardActions: 'manual' } });
    const id = await grapple();
    expect(await told(player, id)).toBe(true);
    expect((await end(player, id)).ok).toBe(true);
  });
});
