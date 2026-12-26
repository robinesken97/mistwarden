// Added for Mistwarden on 2026-12-12.
/**
 * The table's effects (services/effects.ts) over the socket: a GM and two
 * players.
 *
 * - The GM applies a counted effect to an NPC token and a character, and every
 *   client that may see them is sent both, again after a reconnect.
 * - What a player may apply: from their own character, to what they are sent,
 *   not hidden; on a creature they do not control, as the campaign's `effects`
 *   automation says (suggest holds it for the GM, auto applies it, manual
 *   refuses it).
 * - A proposal the GM leaves for ten minutes expires.
 * - The same spell again: from the same source it takes the place of its row, from another both stay.
 * - Who may end one, and what a player is never sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';
import { collectModifiers } from '../../utils/rules/effects/evaluate';
import type { Effect } from '../../utils/rules/effects/model';
import { EFFECTS_PER_TARGET_MAX, PENDING_TTL_MS, type EffectView } from '../../services/effects';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let p1Id: string;
let p2Id: string;
let campaignId: string;
let charA: string;
let charB: string;
const cookies: Record<string, string> = {};
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; applied?: string[]; pending?: string[] };
interface Seat { socket: ClientSocket; state: () => EffectView[]; raw: () => string }

const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const effect = (name: string, extra: Record<string, unknown> = {}) => ({
  name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], ...extra,
});
const setMode = (mode: 'auto' | 'suggest' | 'manual' | null) =>
  prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { effects: mode } : {} } });
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i += 1) {
    if (ok(read())) return read();
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(read())}`);
}
/** A client that keeps the last effects.state it was sent, and everything it was sent as text. */
const seat = async (who: string): Promise<Seat> => {
  const socket = await server.connectAndAuth(cookies[who], campaignId);
  open.push(socket);
  let latest: EffectView[] = [];
  let seen = '';
  socket.on('effects.state', (s: { effects: EffectView[] }) => { latest = s.effects; seen += JSON.stringify(s); });
  return { socket, state: () => latest, raw: () => seen };
};
const names = (s: Seat) => s.state().map((e) => e.effect.name).sort();

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p1', 'p2'].map((name) =>
    prisma.user.create({ data: { email: `effects-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Fx ${name}` } })));
  [gmId, p1Id, p2Id] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Effects ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  const sheet = (name: string) => toJson({ characterName: name, hp: { current: 10, maximum: 10, temporary: 0 } });
  charA = (await prisma.character.create({ data: { userId: p1Id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: sheet('Aria') } })).id;
  charB = (await prisma.character.create({ data: { userId: p2Id, campaignId, name: 'Bram', gameSystem: 'FIFTH_EDITION', data: sheet('Bram') } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [charA] },
    { userId: p2Id, campaignId, role: 'PLAYER', characterIds: [charB] },
  ] });
  const here = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([
      tok('tokA', { characterId: charA, controlledBy: p1Id, type: 'player' }),
      tok('tokB', { characterId: charB, controlledBy: p2Id, type: 'player' }),
      tok('gob'),
      tok('lurker', { visible: false }),
      tok('shade', { obscured: true }),
    ]),
  } })).id;
  const far = (await prisma.map.create({ data: {
    campaignId, name: 'Elsewhere', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([tok('stranger'), ...Array.from({ length: 20 }, (_, i) => tok(`foe${i}`))]),
  } })).id;
  void far;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: here } });
  server = await createWsTestServer();
  for (const [who, id] of [['gm', gmId], ['p1', p1Id], ['p2', p2Id]] as const) cookies[who] = await server.loginAs(id);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setMode(null);
});

afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id, p2Id] } } });
});

describe('the DM applies', () => {
  it('a 10-round effect to an NPC token and a player character, shown to every client, kept across a reconnect', async () => {
    const [gm, p1, p2] = [await seat('gm'), await seat('p1'), await seat('p2')];
    const answer = await call(gm.socket, 'effect.apply', {
      targets: [{ tokenId: 'gob' }, { characterId: charA }], effect: effect('Shield of Faith', { duration: { rounds: 10 } }), sourceCharacterId: charB,
    });
    expect(answer).toMatchObject({ ok: true, pending: [] });
    expect(answer.applied).toHaveLength(2);
    for (const s of [gm, p1, p2]) {
      await eventually(() => s.state(), (rows) => rows.length === 2);
      expect(s.state().map((e) => e.remainingRounds)).toEqual([10, 10]);
      expect(s.state().map((e) => e.targetTokenId ?? e.targetCharacterId).sort()).toEqual([charA, 'gob'].sort());
    }
    // The row is stored, not held in a socket: a new connection asks for it.
    const again = await seat('p2');
    again.socket.emit('effects.request_state');
    await eventually(() => again.state(), (rows) => rows.length === 2);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(2);
  });

  it('puts an effect on a token bound to a character on the character, so every token of it shows it', async () => {
    const gm = await seat('gm');
    const answer = await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'tokA' }], effect: effect('Bless') });
    expect(answer.ok).toBe(true);
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } });
    expect(row).toMatchObject({ targetCharacterId: charA, targetTokenId: null });
  });

  it('sends a hidden row, or one on a token the player is not sent, to the DM alone', async () => {
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    await call(gm.socket, 'effect.apply', { targets: [{ characterId: charB }], effect: effect('Curse'), hidden: true });
    await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'lurker' }, { tokenId: 'stranger' }], effect: effect('Haste') });
    await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bane') });
    await eventually(() => gm.state(), (rows) => rows.length === 4);
    await eventually(() => p1.state(), (rows) => rows.length === 1);
    expect(names(p1)).toEqual(['Bane']);
    expect(gm.state().find((e) => e.effect.name === 'Curse')?.hidden).toBe(true);
  });

  it('lets the DM mark an effect DM only and show it again; a player is sent it only while shown', async () => {
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    const answer = await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bane'), sourceTokenId: 'gob' });
    const id = answer.applied![0];
    await eventually(() => p1.state(), (rows) => rows.length === 1);
    // The source is a token the player is sent, so they are told which: the map links it.
    expect(p1.state()[0]).toMatchObject({ sourceTokenId: 'gob' });
    expect(await call(p1.socket, 'effect.hide', { id, hidden: true })).toMatchObject({ ok: false });
    expect(await call(gm.socket, 'effect.hide', { id, hidden: true })).toMatchObject({ ok: true });
    await eventually(() => p1.state(), (rows) => rows.length === 0);
    expect(gm.state().find((e) => e.id === id)?.hidden).toBe(true);
    expect(await call(gm.socket, 'effect.hide', { id, hidden: false })).toMatchObject({ ok: true });
    await eventually(() => p1.state(), (rows) => rows.length === 1);
  });

  it('refuses what is not there or not valid', async () => {
    const gm = await seat('gm');
    expect(await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'nobody' }], effect: effect('Bane') })).toMatchObject({ ok: false, error: 'Token not found' });
    expect(await call(gm.socket, 'effect.apply', { targets: [{ characterId: randomUUID() }], effect: effect('Bane') })).toMatchObject({ ok: false, error: 'Character not found' });
    expect((await call(gm.socket, 'effect.apply', { targets: [], effect: effect('Bane') })).ok).toBe(false);
    expect((await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: { name: 'Bane' } })).ok).toBe(false);
    expect(await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bless'), concentration: true }))
      .toMatchObject({ ok: false, error: expect.stringContaining('needs a source') });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });
});

describe('a player applies', () => {
  it('only from a character of their own, to what they are sent, never hidden', async () => {
    const p1 = await seat('p1');
    const from = { sourceCharacterId: charA };
    const refused = (targets: unknown[], extra: object = from) => call(p1.socket, 'effect.apply', { targets, effect: effect('Bane'), ...extra });
    expect(await refused([{ tokenId: 'lurker' }])).toMatchObject({ ok: false, error: 'You cannot see that token' });
    expect(await refused([{ tokenId: 'stranger' }])).toMatchObject({ ok: false, error: 'You cannot see that token' });
    expect(await refused([{ tokenId: 'no-such-token' }])).toMatchObject({ ok: false, error: 'You cannot see that token' });
    expect(await refused([{ characterId: randomUUID() }])).toMatchObject({ ok: false, error: 'You cannot see that character' });
    expect(await refused([{ tokenId: 'shade' }])).toMatchObject({ ok: false, error: 'You cannot see that token' });
    expect(await refused([{ tokenId: 'gob' }], { ...from, hidden: true })).toMatchObject({ ok: false, error: expect.stringContaining('hidden') });
    expect(await refused([{ tokenId: 'gob' }], {})).toMatchObject({ ok: false, error: expect.stringContaining('sourceCharacterId') });
    expect(await refused([{ tokenId: 'gob' }], { sourceCharacterId: charB })).toMatchObject({ ok: false, error: 'You can only apply effects from your own character' });
    expect(await refused([{ tokenId: 'gob' }], { ...from, sourceTokenId: 'gob' })).toMatchObject({ ok: false });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('on their own character at once, whatever the campaign says about others', async () => {
    await setMode('manual');
    const p1 = await seat('p1');
    const answer = await call(p1.socket, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Mage Armor', { duration: { until: 'long' } }), sourceCharacterId: charA });
    expect(answer).toMatchObject({ ok: true, pending: [] });
    expect(answer.applied).toHaveLength(1);
  });

  it('on a creature they do not control: suggest holds it for the DM, who accepts it', async () => {
    await setMode('suggest');
    const [gm, p1, p2] = [await seat('gm'), await seat('p1'), await seat('p2')];
    const answer = await call(p1.socket, 'effect.apply', { targets: [{ characterId: charB }, { tokenId: 'gob' }], effect: effect('Bless', { duration: { rounds: 10 } }), sourceCharacterId: charA });
    expect(answer).toMatchObject({ ok: true, applied: [] });
    expect(answer.pending).toHaveLength(2);
    await eventually(() => gm.state(), (rows) => rows.length === 2);
    expect(gm.state().every((e) => e.pending && e.canAccept)).toBe(true);
    await eventually(() => p1.state(), (rows) => rows.length === 2);
    expect(p1.state().every((e) => e.pending && !e.canAccept && e.canEnd)).toBe(true);
    // The other player is told nothing of a proposal.
    await sleep(200);
    expect(p2.state()).toEqual([]);

    expect(await call(p1.socket, 'effect.accept', { id: answer.pending![0] })).toMatchObject({ ok: false });
    expect(await call(gm.socket, 'effect.accept', { id: answer.pending![0] })).toMatchObject({ ok: true });
    await eventually(() => p2.state(), (rows) => rows.length === 1 && !rows[0].pending);
    expect(p2.state()[0].effect.name).toBe('Bless');
    // It counts down from now, and a proposal does not tick: still pending, so its rounds stay 10.
    expect((await prisma.activeEffect.findMany({ where: { campaignId, pending: true } })).map((r) => r.remainingRounds)).toEqual([10]);
  });

  it('on a creature they do not control: auto applies it, manual refuses it', async () => {
    const p1 = await seat('p1');
    await setMode('auto');
    expect(await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bane'), sourceCharacterId: charA })).toMatchObject({ ok: true, pending: [] });
    await setMode('manual');
    expect(await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bane'), sourceCharacterId: charA }))
      .toMatchObject({ ok: false, error: expect.stringContaining('by hand') });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);
  });

  it('holds at most ten proposals waiting for the DM', async () => {
    const p1 = await seat('p1');
    for (let i = 0; i < 10; i += 1) expect((await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect(`Bane ${i}`), sourceCharacterId: charA })).ok).toBe(true);
    expect(await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('One too many'), sourceCharacterId: charA }))
      .toMatchObject({ ok: false, error: expect.stringContaining('too many') });
  });

  it('a proposal the DM leaves for ten minutes expires: not sent, not accepted, not counted', async () => {
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    const old = new Date(Date.now() - PENDING_TTL_MS - 1000);
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) ids.push(...(await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect(`Bane ${i}`), sourceCharacterId: charA })).pending!);
    await eventually(() => gm.state(), (rows) => rows.length === 10);
    await prisma.activeEffect.updateMany({ where: { id: { in: ids.slice(0, 9) } }, data: { createdAt: old } });

    // Accepting an expired one is refused, and it is gone.
    expect(await call(gm.socket, 'effect.accept', { id: ids[0] })).toMatchObject({ ok: false, error: 'That proposal has expired.' });
    expect(await prisma.activeEffect.count({ where: { id: ids[0] } })).toBe(0);
    // The state sent leaves the expired ones out (and deletes them); the fresh one stays.
    await eventually(() => gm.state(), (rows) => rows.length === 1 && rows[0].id === ids[9]);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);

    // The player's count ignores expired rows: with nine more backdated, nine fresh proposals still fit.
    await prisma.activeEffect.updateMany({ where: { id: ids[9] }, data: { createdAt: old } });
    for (let i = 0; i < 10; i += 1) expect((await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect(`Bless ${i}`), sourceCharacterId: charA })).ok).toBe(true);
    expect(await prisma.activeEffect.count({ where: { id: ids[9] } })).toBe(0);
    // A fresh one is still accepted.
    const fresh = (await prisma.activeEffect.findFirst({ where: { campaignId, pending: true } }))!.id;
    expect(await call(gm.socket, 'effect.accept', { id: fresh })).toMatchObject({ ok: true });
  });

  it('expired proposals dropped on a state request or a refused apply are dropped for the whole campaign', async () => {
    const old = new Date(Date.now() - PENDING_TTL_MS - 1000);
    // A state request: p2 asks, the GM and the proposer are sent the state without it.
    const [gm, p1, p2] = [await seat('gm'), await seat('p1'), await seat('p2')];
    const [stale] = (await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bane'), sourceCharacterId: charA })).pending!;
    await eventually(() => [gm.state().length, p1.state().length], (n) => n[0] === 1 && n[1] === 1);
    await prisma.activeEffect.update({ where: { id: stale }, data: { createdAt: old } });
    p2.socket.emit('effects.request_state');
    await eventually(() => [gm.state().length, p1.state().length], (n) => n[0] === 0 && n[1] === 0);

    // A refused apply: the target is full but for one expired proposal, rows added behind the GM's back. The drop commits with the refusal and the GM is sent the state.
    const base = { campaignId, targetTokenId: 'gob', appliedById: gmId, effect: toJson(effect('Bless')) };
    await prisma.activeEffect.createMany({ data: Array.from({ length: EFFECTS_PER_TARGET_MAX }, () => base) });
    await prisma.activeEffect.create({ data: { ...base, appliedById: p1Id, pending: true, createdAt: old } });
    expect(gm.state()).toHaveLength(0);
    expect(await call(p1.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bane'), sourceCharacterId: charA }))
      .toMatchObject({ ok: false, error: expect.stringContaining('at most') });
    await eventually(() => gm.state().length, (n) => n === EFFECTS_PER_TARGET_MAX);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(EFFECTS_PER_TARGET_MAX);
  });
});

describe('the same spell again', () => {
  // Past the ceiling of fifty applies a second, which the proposals above come close to.
  beforeAll(() => sleep(1000));

  const aid = (level: number, extra: object = {}) => effect('Aid', { modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 * (level - 1) }], duration: { rounds: 4800 }, spellLevel: level, ...extra });
  /** Past the five seconds in which the same request is the same request. */
  const later = () => prisma.activeEffect.updateMany({ where: { campaignId }, data: { createdAt: new Date(Date.now() - 60_000) } });
  const rowsNow = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
  const put = async (s: Seat, payload: object): Promise<Answer> => {
    const answer = await call(s.socket, 'effect.apply', payload);
    expect(answer).toEqual(expect.objectContaining({ ok: true }));
    return answer;
  };
  const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown> & { hp: { temporary: number; temporaryFrom?: { effectId: string } } };

  it('from the same source, whoever applies it, leaves the new row, also at another slot level', async () => {
    await setMode('auto');
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    for (const [who, level] of [[p1, 2], [gm, 4], [p1, 3]] as const) {
      const { applied } = await put(who, { targets: [{ characterId: charB }], effect: aid(level), sourceCharacterId: charA });
      const rows = await rowsNow();
      expect(rows.map((r) => r.id)).toEqual(applied);
      expect(rows[0].effect).toMatchObject({ spellLevel: level });
      await later();
    }
  });

  it('cast again by the DM, a hidden one stays hidden, on that target alone; a player’s cast is open as before', async () => {
    await setMode('auto');
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    await put(gm, { targets: [{ characterId: charB }], effect: aid(2), sourceCharacterId: charA, hidden: true });
    await later();
    await put(gm, { targets: [{ characterId: charB }, { tokenId: 'gob' }], effect: aid(3), sourceCharacterId: charA });
    const rows = await rowsNow();
    expect(rows.map((r) => [r.targetCharacterId ?? r.targetTokenId, r.hidden]).sort()).toEqual([[charB, true], ['gob', false]].sort());
    await later();
    await put(p1, { targets: [{ characterId: charB }], effect: aid(2), sourceCharacterId: charA });
    expect((await rowsNow()).filter((r) => r.targetCharacterId === charB).map((r) => r.hidden)).toEqual([false]);
  });

  it('within five seconds answers with the old row', async () => {
    const gm = await seat('gm');
    const cast = { targets: [{ characterId: charB }], effect: aid(2), sourceCharacterId: charA };
    const first = await put(gm, cast);
    expect((await put(gm, cast)).applied).toEqual(first.applied);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);
  });

  it('within five seconds at another level is a new cast: the last one counts, and its own double send stays one', async () => {
    await setMode('auto');
    const p1 = await seat('p1');
    const at = (level: number) => ({ targets: [{ characterId: charA }], effect: aid(level), sourceCharacterId: charA });
    const low = await put(p1, at(2));
    const high = await put(p1, at(3));
    expect(high.applied).not.toEqual(low.applied);
    expect((await put(p1, at(3))).applied).toEqual(high.applied);
    const rows = await rowsNow();
    expect(rows.map((r) => r.id)).toEqual(high.applied);
    expect(rows[0].effect).toMatchObject({ spellLevel: 3 });
  });

  it('keeps both rows from two sources, from no source named, of another name, and on another target', async () => {
    const gm = await seat('gm');
    const on = [{ characterId: charB }];
    for (const payload of [
      { targets: on, effect: aid(2), sourceCharacterId: charA },
      { targets: on, effect: aid(2), sourceCharacterId: charB },
      { targets: on, effect: effect('Bless', { duration: { rounds: 10 } }), sourceCharacterId: charA },
      { targets: [{ tokenId: 'gob' }], effect: aid(2), sourceCharacterId: charA },
      { targets: on, effect: aid(2) },
      { targets: on, effect: aid(2) },
    ]) {
      await put(gm, payload);
      await later();
    }
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(6);
  });

  it('adds up what is no spell, and a change with no duration', async () => {
    const gm = await seat('gm');
    const drain = (kind: string, extra: object = {}) => ({ name: `Drain ${kind}`, source: { kind, name: 'Bite' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: -5 }], ...extra });
    for (const e of [drain('spell'), drain('spell'), drain('feature', { duration: { rounds: 10 } }), drain('feature', { duration: { rounds: 10 } })]) {
      await put(gm, { targets: [{ characterId: charB }], effect: e, sourceTokenId: 'gob' });
      await later();
    }
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(4);
  });

  it('cast again with concentration: its condition stays on, the concentration too, and no end hook runs', async () => {
    const gm = await seat('gm');
    const before = await sheetOf(charA);
    await prisma.character.update({ where: { id: charA }, data: { data: toJson({ ...before, concentration: { spell: 'Hold Person', pendingSaves: [] } }) } });
    const cast = {
      targets: [{ tokenId: 'gob' }], sourceCharacterId: charA, concentration: true,
      effect: effect('Hold Person', { modifiers: [{ kind: 'condition', condition: 'paralyzed' }], duration: { rounds: 10 }, concentration: true, onEnd: effect('Afterwards', { duration: { rounds: 1 } }) }),
    };
    const gobHas = async () => (await prisma.map.findMany({ where: { campaignId } })).flatMap((m) => m.tokens as unknown as Array<{ id: string; conditions: string[] }>).find((t) => t.id === 'gob')!.conditions;
    const said: unknown[] = [];
    for (const event of ['effect.hook', 'chat.message', 'concentration.result']) gm.socket.on(event, (m: unknown) => said.push(m));
    try {
      await put(gm, cast);
      await later();
      const { applied } = await put(gm, cast);
      const rows = await rowsNow();
      expect(rows.map((r) => r.id)).toEqual(applied);
      expect(rows[0]).toMatchObject({ concentrationOf: charA, remainingRounds: 10, setConditions: ['paralyzed'] });
      expect(await gobHas()).toEqual(['Paralyzed']);
      expect((await sheetOf(charA)).concentration).toMatchObject({ spell: 'Hold Person' });
      expect(said).toEqual([]);
      // The new row holds the condition now, so it comes off with it.
      expect(await call(gm.socket, 'effect.end', { id: applied![0] })).toMatchObject({ ok: true });
      expect(await gobHas()).toEqual([]);
    } finally {
      await prisma.character.update({ where: { id: charA }, data: { data: toJson(before) } });
    }
  });

  it('never lowers the temporary hit points still there, takes a higher roll, and takes them along when it ends', async () => {
    const gm = await seat('gm');
    const told: Array<{ character?: { data: { hp: unknown } } }> = [];
    gm.socket.on('character.updated', (m: (typeof told)[number]) => told.push(m));
    let last = '';
    for (const [roll, held] of [[8, 8], [5, 8], [11, 11]]) {
      last = (await put(gm, { targets: [{ characterId: charB }], sourceCharacterId: charA, effect: effect('False Life', { modifiers: [{ kind: 'tempHp', amount: roll }], duration: { rounds: 600 } }) })).applied![0];
      expect((await sheetOf(charB)).hp).toMatchObject({ temporary: held, temporaryFrom: { effectId: last, amount: held } });
      // An open sheet is told the new mark, so its next save does not bring the old one back.
      if (roll === 5) await eventually(() => told.at(-1)?.character?.data.hp, (hp) => (hp as { temporaryFrom?: { effectId: string } } | undefined)?.temporaryFrom?.effectId === last);
      await later();
    }
    expect(await call(gm.socket, 'effect.end', { id: last })).toMatchObject({ ok: true });
    expect((await sheetOf(charB)).hp.temporary).toBe(0);
  });

  it('a proposal accepted keeps the higher temporary hit points too', async () => {
    await setMode('suggest');
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    const cast = (roll: number) => ({ targets: [{ characterId: charB }], sourceCharacterId: charA, effect: effect('False Life', { modifiers: [{ kind: 'tempHp', amount: roll }], duration: { rounds: 600 } }) });
    await put(gm, cast(8));
    await later();
    const [proposal] = (await put(p1, cast(5))).pending!;
    expect(await call(gm.socket, 'effect.accept', { id: proposal })).toMatchObject({ ok: true });
    expect((await sheetOf(charB)).hp).toMatchObject({ temporary: 8, temporaryFrom: { effectId: proposal } });
    expect(await call(gm.socket, 'effect.end', { id: proposal })).toMatchObject({ ok: true });
    expect((await sheetOf(charB)).hp.temporary).toBe(0);
  });

  it('a concentration named beside the effect makes it a running spell, without a duration too', async () => {
    const gm = await seat('gm');
    for (const source of [charA, charA, charB]) {
      await put(gm, { targets: [{ tokenId: 'gob' }], effect: effect('Bless'), sourceCharacterId: source, concentration: true });
      await later();
    }
    const rows = await rowsNow();
    expect(rows.map((r) => r.sourceCharacterId).sort()).toEqual([charA, charB].sort());
    // Stored on the effect, where the rules read it: the two casters' rows count once.
    expect(collectModifiers({ applied: rows.map((r) => r.effect as unknown as Effect) })).toHaveLength(1);
  });

  it('grants its temporary hit points anew, never the sum', async () => {
    const gm = await seat('gm');
    const cast = { targets: [{ characterId: charB }], sourceCharacterId: charA, effect: effect('False Life', { modifiers: [{ kind: 'tempHp', amount: 6 }], duration: { rounds: 600 } }) };
    await put(gm, cast);
    await later();
    const { applied } = await put(gm, cast);
    expect((await sheetOf(charB)).hp).toMatchObject({ temporary: 6, temporaryFrom: { effectId: applied![0] } });
    expect(await call(gm.socket, 'effect.end', { id: applied![0] })).toMatchObject({ ok: true });
    expect((await sheetOf(charB)).hp.temporary).toBe(0);
  });

  it('keeps the mark unless the new cast names one', async () => {
    const p1 = await seat('p1');
    const cast = { targets: [{ characterId: charA }], sourceCharacterId: charA, effect: effect("Hunter's Mark", { modifiers: [{ kind: 'rider', rider: { dice: { count: 1, sides: 6 }, onlyMarked: true } }], duration: { rounds: 600 } }) };
    for (const [markTarget, expected] of [[{ tokenId: 'gob' }, 'gob'], [undefined, 'gob'], [{ characterId: charB }, charB]] as const) {
      await put(p1, { ...cast, ...(markTarget && { markTarget }) });
      const rows = await rowsNow();
      expect(rows).toHaveLength(1);
      expect(rows[0].effect).toMatchObject({ markTargetId: expected });
      await later();
    }
  });

  it('a proposal replaces nothing until the DM accepts it', async () => {
    await setMode('suggest');
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    const old = (await put(gm, { targets: [{ tokenId: 'gob' }], effect: aid(2), sourceCharacterId: charA })).applied![0];
    await prisma.activeEffect.updateMany({ where: { id: old }, data: { createdAt: new Date(Date.now() - 60_000) } });
    const [proposal] = (await put(p1, { targets: [{ tokenId: 'gob' }], effect: aid(3), sourceCharacterId: charA })).pending!;
    expect((await rowsNow()).map((r) => [r.id, r.pending])).toEqual([[old, false], [proposal, true]]);
    expect(await call(gm.socket, 'effect.accept', { id: proposal })).toMatchObject({ ok: true });
    expect((await rowsNow()).map((r) => [r.id, r.pending])).toEqual([[proposal, false]]);
  });

  it('on twenty targets at once, some of them full: every row is replaced, none refused', async () => {
    const gm = await seat('gm');
    const cast = { targets: Array.from({ length: 20 }, (_, i) => ({ tokenId: `foe${i}` })), effect: aid(2), sourceTokenId: 'gob' };
    const first = (await put(gm, cast)).applied!;
    await prisma.activeEffect.createMany({ data: Array.from({ length: EFFECTS_PER_TARGET_MAX - 1 }, (_, i) => ({ campaignId, targetTokenId: 'foe0', appliedById: gmId, effect: toJson(effect(`Other ${i}`)) })) });
    await later();
    const { applied } = await put(gm, cast);
    expect(applied).toHaveLength(20);
    const rows = (await rowsNow()).filter((r) => (r.effect as { name: string }).name === 'Aid');
    expect(rows.map((r) => r.id).sort()).toEqual([...applied!].sort());
    expect(rows.some((r) => first.includes(r.id))).toBe(false);
    // One more spell is still one too many, and the refusal takes nothing off.
    await later();
    expect(await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'foe0' }, { tokenId: 'foe1' }], effect: aid(2), sourceTokenId: 'stranger' })).toMatchObject({ ok: false, error: expect.stringContaining('at most') });
    expect(await prisma.activeEffect.count({ where: { id: { in: applied! } } })).toBe(20);
  });
});

describe('who may end one', () => {
  it('the DM, whoever applied it, the owner of its source, the owner of its target: nobody else', async () => {
    await setMode('auto');
    const [gm, p1, p2] = [await seat('gm'), await seat('p1'), await seat('p2')];
    const put = async (socket: ClientSocket, targets: unknown[], extra: object = {}) =>
      (await call(socket, 'effect.apply', { targets, effect: effect('Bless'), ...extra })).applied![0];

    const byGm = await put(gm.socket, [{ tokenId: 'gob' }]);
    expect(await call(p1.socket, 'effect.end', { id: byGm })).toMatchObject({ ok: false, error: 'You cannot end that effect' });
    expect(await call(p2.socket, 'effect.end', { id: byGm })).toMatchObject({ ok: false });

    // p1's Bane on the goblin: p2 has no part in it.
    const byP1 = await put(p1.socket, [{ tokenId: 'gob' }], { sourceCharacterId: charA });
    expect(await call(p2.socket, 'effect.end', { id: byP1 })).toMatchObject({ ok: false, error: 'You cannot end that effect' });
    expect(await prisma.activeEffect.count({ where: { id: byP1 } })).toBe(1);
    expect(await call(p1.socket, 'effect.end', { id: byP1 })).toMatchObject({ ok: true });

    // On p2's character: p2 may end it, and so may the one it came from.
    const onB = await put(p1.socket, [{ characterId: charB }], { sourceCharacterId: charA });
    expect(await call(p2.socket, 'effect.end', { id: onB })).toMatchObject({ ok: true });
    const fromA = await put(gm.socket, [{ characterId: charB }], { sourceCharacterId: charA });
    expect(await call(p1.socket, 'effect.end', { id: fromA })).toMatchObject({ ok: true });

    expect(await call(gm.socket, 'effect.end', { id: byGm })).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
    expect(await call(gm.socket, 'effect.end', { id: byGm })).toMatchObject({ ok: false, error: 'Effect not found' });
  });

  it('a spectator ends nothing', async () => {
    const spectator = await prisma.user.create({ data: { email: `effects-spec-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'Fx spec' } });
    await prisma.campaignMembership.create({ data: { userId: spectator.id, campaignId, role: 'SPECTATOR', characterIds: [] } });
    try {
      cookies.spec = await server.loginAs(spectator.id);
      const [gm, spec] = [await seat('gm'), await seat('spec')];
      const id = (await call(gm.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bless') })).applied![0];
      expect(await call(spec.socket, 'effect.end', { id })).toMatchObject({ ok: false });
      expect(await call(spec.socket, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Bless'), sourceCharacterId: charA })).toMatchObject({ ok: false });
    } finally {
      await prisma.campaignMembership.deleteMany({ where: { userId: spectator.id } });
      await prisma.user.delete({ where: { id: spectator.id } });
    }
  });
});

describe('what a player is sent', () => {
  it('an allowlist: no hooks, no ids of who applied it or what holds it, and the source named Unknown (and no id) when its token is not sent', async () => {
    const [gm, p1] = [await seat('gm'), await seat('p1')];
    await call(gm.socket, 'effect.apply', {
      targets: [{ characterId: charB }], sourceTokenId: 'lurker', concentration: true,
      effect: effect('Hold Person', { duration: { rounds: 10 }, hooks: [{ at: 'turnEnd', of: 'target', action: { prompt: 'Save again' } }], source: { kind: 'spell', name: 'Hold Person', id: 'lib-secret' } }),
    });
    await call(gm.socket, 'effect.apply', { targets: [{ characterId: charB }], sourceTokenId: 'gob', effect: effect('Bane') });
    await eventually(() => p1.state(), (rows) => rows.length === 2);
    const hold = p1.state().find((e) => e.effect.name === 'Hold Person')!;
    expect(hold.effect.source).toEqual({ kind: 'spell', name: 'Unknown' });
    expect(hold.effect.hooks).toBeUndefined();
    expect(hold.concentration).toBe(true);
    expect(p1.state().find((e) => e.effect.name === 'Bane')!.effect.source.name).toBe('Bane');
    // The source's id only where the player is sent the source (the map links the two).
    expect(hold).not.toHaveProperty('sourceTokenId');
    expect(p1.state().find((e) => e.effect.name === 'Bane')).toMatchObject({ sourceTokenId: 'gob' });
    for (const secret of ['appliedById', 'concentrationOf', 'clockTokenId', 'lurker', 'lib-secret', 'Save again', gmId]) {
      expect(p1.raw()).not.toContain(secret);
    }
    // The GM is told all of it.
    await eventually(() => gm.state(), (rows) => rows.length === 2);
    expect(gm.state().find((e) => e.effect.name === 'Hold Person')).toMatchObject({ sourceTokenId: 'lurker', clockTokenId: 'lurker' });
  });
});
