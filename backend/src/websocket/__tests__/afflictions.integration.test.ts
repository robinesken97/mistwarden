/**
 * Diseases, poisons and madness over the socket (services/afflictions.ts): the
 * DM applies and advances them, a player may not; immunity keeps one off; a
 * hidden one is sent to no player.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';
import { RateLimiter } from '../shared';
import { getSocketInstance } from '../utils';
import { passTime } from '../../services/effectClock';
import type { EffectView } from '../../services/effects';
import type { AfflictedTarget } from '../../services/afflictions';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let hero: string;
let paladin: string;
const cookies: Record<string, string> = {};
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; targets?: AfflictedTarget[]; recovered?: boolean; id?: string; save?: { total: number | null; passed: boolean }; text?: string[] };
interface Seat { socket: ClientSocket; state: () => EffectView[]; heard: () => string }

const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const block = (extra: Record<string, unknown> = {}) => ({ ac: 10, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, ...extra });
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const seat = async (who: string): Promise<Seat> => {
  const socket = await server.connectAndAuth(cookies[who], campaignId);
  open.push(socket);
  let latest: EffectView[] = [];
  let heard = '';
  socket.onAny((event: string, payload: unknown) => {
    heard += `${event} ${JSON.stringify(payload)}\n`;
    if (event === 'effects.state') latest = (payload as { effects: EffectView[] }).effects;
  });
  return { socket, state: () => latest, heard: () => heard };
};
/** Once a socket has its own effects request answered, everything sent to it before has arrived. */
const settled = async (s: Seat) => {
  const answered = new Promise((resolve) => s.socket.once('effects.state', resolve));
  s.socket.emit('effects.request_state');
  await answered;
};
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const sourceIds = async () => (await rows()).map((r) => (r.effect as { source: { id: string } }).source.id);
const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { conditions?: string[] };
const tokenConditions = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.conditions;
const sheet = (name: string, extra: Record<string, unknown> = {}) => toJson({
  characterName: name, hp: { current: 10, maximum: 10, temporary: 0 }, conditions: [], stats: { constitution: { score: 10 } }, ...extra,
});

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `afflict-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: name } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Afflictions ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  hero = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: sheet('Hero') } })).id;
  paladin = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Oath', gameSystem: 'FIFTH_EDITION', data: sheet('Oath', {
    class: 'Paladin', level: 3, classes: [{ name: 'Paladin', level: 3 }], features: [{ name: 'Divine Health', origin: { kind: 'class', owner: 'Paladin', level: 3 } }],
  }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [hero, paladin] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Sewer', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const [who, id] of [['gm', gmId], ['player', playerId]] as const) cookies[who] = await server.loginAs(id);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('heroTok', { characterId: hero, controlledBy: playerId, type: 'player' }),
    tok('rat', { statBlock: block() }),
    tok('golem', { statBlock: block({ damageImmunities: 'poison, psychic', conditionImmunities: 'charmed, poisoned' }) }),
    tok('statue', { conditions: ['Petrified'], statBlock: block() }),
  ]) } });
  await prisma.character.update({ where: { id: hero }, data: { data: sheet('Hero') } });
});

afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('affliction.apply', () => {
  it('is the DM\'s alone', async () => {
    const player = await seat('player');
    expect(await call(player.socket, 'affliction.apply', { affliction: 'cackle-fever', targets: [{ characterId: hero }] })).toMatchObject({ ok: false });
    expect(await call(player.socket, 'affliction.advance', { id: randomUUID() })).toMatchObject({ ok: false });
    expect(await rows()).toEqual([]);
  });

  it('keeps a disease hidden unless told otherwise, and names it to no player', async () => {
    const [gm, player] = [await seat('gm'), await seat('player')];
    const answer = await call(gm.socket, 'affliction.apply', { affliction: 'cackle-fever', targets: [{ characterId: hero }] });
    expect(answer.targets).toEqual([{ target: { characterId: hero }, id: (await rows())[0].id, text: expect.arrayContaining([expect.stringContaining('DC 13')]) }]);
    expect((await rows())[0].hidden).toBe(true);
    await settled(player);
    await settled(gm);
    expect(gm.state().map((e) => e.effect.name)).toEqual(['Cackle Fever']);
    expect(player.state()).toEqual([]);
    expect(player.heard()).not.toMatch(/cackle/i);
  });

  it('shows one the DM shows, and gives it once only', async () => {
    const [gm, player] = [await seat('gm'), await seat('player')];
    await call(gm.socket, 'affliction.apply', { affliction: 'sewer-plague', targets: [{ characterId: hero }], hidden: false });
    const again = await call(gm.socket, 'affliction.apply', { affliction: 'sewer-plague', targets: [{ tokenId: 'heroTok' }] });
    expect(again.targets).toEqual([{ target: { characterId: hero }, text: ['Already has Sewer Plague.'] }]);
    await settled(player);
    expect(player.state().map((e) => e.effect.name)).toEqual(['Sewer Plague']);
  });

  it('keeps off who is immune to disease: Divine Health and a petrified creature', async () => {
    const gm = await seat('gm');
    const answer = await call(gm.socket, 'affliction.apply', { affliction: 'sight-rot', targets: [{ characterId: paladin }, { tokenId: 'statue' }, { tokenId: 'rat' }] });
    expect(answer.targets!.map((t) => [t.immune, !!t.id])).toEqual([
      ['Immune to disease (Divine Health)', false], ['Immune to disease (Petrified)', false], [undefined, true],
    ]);
    expect(await rows()).toHaveLength(1);
  });

  it('takes Purity of Body as immunity to disease and poison', async () => {
    const gm = await seat('gm');
    await prisma.character.update({ where: { id: hero }, data: { data: sheet('Hero', {
      class: 'Monk', level: 10, classes: [{ name: 'Monk', level: 10 }], features: [{ name: 'Purity of Body', origin: { kind: 'class', owner: 'Monk', level: 10 } }],
    }) } });
    for (const affliction of ['sewer-plague', 'torpor', 'serpent-venom']) {
      const answer = await call(gm.socket, 'affliction.apply', { affliction, targets: [{ characterId: hero }] });
      expect(answer.targets![0].immune).toContain('Purity of Body');
    }
    expect(await rows()).toEqual([]);
  });

  it('counts immunity to poison and to being poisoned', async () => {
    const gm = await seat('gm');
    const golem = async (affliction: string) => (await call(gm.socket, 'affliction.apply', { affliction, targets: [{ tokenId: 'golem' }] })).targets![0];
    expect((await golem('malice')).immune).toContain('Immune');
    expect((await golem('wyvern-poison')).immune).toContain('Immune');
    expect((await golem('pale-tincture')).immune).toContain('Immune');
    expect(await rows()).toEqual([]);
  });

  it('only tells a poison that does nothing but hurt', async () => {
    const gm = await seat('gm');
    const answer = await call(gm.socket, 'affliction.apply', { affliction: 'purple-worm-poison', targets: [{ tokenId: 'rat' }] });
    expect(answer.targets![0].text).toEqual(expect.arrayContaining([expect.stringContaining('42 (12d6)')]));
    expect(await rows()).toEqual([]);
  });

  it('ticks a poison\'s conditions, and ending the row takes them off', async () => {
    const gm = await seat('gm');
    const answer = await call(gm.socket, 'affliction.apply', { affliction: 'malice', targets: [{ characterId: hero }] });
    expect((await rows())[0]).toMatchObject({ hidden: false, remainingRounds: 600 });
    expect((await sheetOf(hero)).conditions).toEqual(expect.arrayContaining(['poisoned', 'blinded']));
    expect(await call(gm.socket, 'effect.end', { id: answer.targets![0].id })).toMatchObject({ ok: true });
    expect((await sheetOf(hero)).conditions).toEqual([]);
  });

  it('rolls a madness for each creature, or takes the roll given', async () => {
    const gm = await seat('gm');
    const given = await call(gm.socket, 'affliction.apply', { affliction: 'madness-short', targets: [{ tokenId: 'rat' }], roll: 85 });
    expect(given.targets![0].text.join(' ')).toContain('Stunned.');
    expect(await tokenConditions('rat')).toContain('Stunned');
    const [row] = await rows();
    expect(row.remainingRounds).toBeGreaterThanOrEqual(10);
    expect(row.remainingRounds).toBeLessThanOrEqual(100);
    await call(gm.socket, 'affliction.apply', { affliction: 'madness-indefinite', targets: [{ tokenId: 'rat' }, { characterId: hero }] });
    expect((await sourceIds()).filter((id) => /^aff:madness-indefinite;r=\d+$/.test(id))).toHaveLength(2);
  });

  it('refuses an unknown affliction', async () => {
    const gm = await seat('gm');
    expect(await call(gm.socket, 'affliction.apply', { affliction: 'nothing', targets: [{ tokenId: 'rat' }] })).toMatchObject({ ok: false });
  });
});

describe('affliction.advance', () => {
  const afflict = async (gm: Seat, affliction: string, extra: Record<string, unknown> = {}): Promise<string> =>
    (await call(gm.socket, 'affliction.apply', { affliction, targets: [{ tokenId: 'rat' }], ...extra })).targets![0].id!;

  it('takes a result by hand, keeps the row hidden, and ends it at recovery', async () => {
    const gm = await seat('gm');
    const first = await afflict(gm, 'cackle-fever');
    const worse = await call(gm.socket, 'affliction.advance', { id: first, result: 'failure' });
    expect(worse).toMatchObject({ ok: true, recovered: false, save: { total: null, passed: false } });
    expect(await sourceIds()).toEqual(['aff:cackle-fever;dc=13;f=1']);
    expect((await rows())[0]).toMatchObject({ id: worse.id, hidden: true });
    const better = await call(gm.socket, 'affliction.advance', { id: worse.id, result: 'success', d6: 6 });
    expect(await sourceIds()).toEqual(['aff:cackle-fever;dc=7;f=1']);
    const nearly = await call(gm.socket, 'affliction.advance', { id: better.id, result: 'success', d6: 6 });
    expect(await call(gm.socket, 'affliction.advance', { id: nearly.id, result: 'success', d6: 1 })).toMatchObject({ ok: true, recovered: true });
    expect(await rows()).toEqual([]);
  });

  it('rolls the save itself, secret for a hidden row', async () => {
    const [gm, player] = [await seat('gm'), await seat('player')];
    const id = (await call(gm.socket, 'affliction.apply', { affliction: 'sewer-plague', targets: [{ characterId: hero }] })).targets![0].id!;
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    const answer = await call(gm.socket, 'affliction.advance', { id });
    expect(answer.save).toEqual({ total: expect.any(Number), passed: answer.save!.total! >= 11 });
    expect(answer.recovered).toBe(answer.save!.passed);
    expect((await prisma.diceRoll.findMany({ where: { campaignId } })).map((r) => r.secret)).toEqual([true]);
    await settled(player);
    expect(player.heard()).not.toMatch(/sewer/i);
    expect(player.heard()).not.toContain('dice.rolled');
  });

  it('names the token menu, not an event, on Cackle Fever\'s third failed save', async () => {
    const gm = await seat('gm');
    let id = await afflict(gm, 'cackle-fever');
    let told = '';
    for (let rest = 0; rest < 3; rest++) {
      const answer = await call(gm.socket, 'affliction.advance', { id, result: 'failure' });
      id = answer.id!;
      told = (answer as unknown as { text: string[] }).text.join(' ');
    }
    expect(told).toContain('Put it on the creature with Affliction (Madness) in its token menu.');
    expect(told).not.toContain('affliction.apply');
  });

  it('works Sight Rot to blindness without a save', async () => {
    const gm = await seat('gm');
    let id = await afflict(gm, 'sight-rot');
    for (let rest = 0; rest < 4; rest++) {
      const answer = await call(gm.socket, 'affliction.advance', { id });
      expect(answer.save).toBeUndefined();
      id = answer.id!;
    }
    expect(await sourceIds()).toEqual(['aff:sight-rot;p=5;d=0']);
    expect(await tokenConditions('rat')).toContain('Blinded');
    // Cured by magic: the DM ends the row, and the blindness with it.
    expect(await call(gm.socket, 'effect.end', { id })).toMatchObject({ ok: true });
    expect(await tokenConditions('rat')).toEqual([]);
  });

  it('ends a poison on its last successful save and keeps the rounds left until then', async () => {
    const gm = await seat('gm');
    const id = await afflict(gm, 'crawler-mucus');
    await prisma.activeEffect.update({ where: { id }, data: { remainingRounds: 7 } });
    const failed = await call(gm.socket, 'affliction.advance', { id, result: 'failure' });
    expect((await rows())[0]).toMatchObject({ id: failed.id, remainingRounds: 7, hidden: false });
    expect(await call(gm.socket, 'affliction.advance', { id: failed.id, result: 'success' })).toMatchObject({ ok: true, recovered: true });
    expect(await rows()).toEqual([]);
    expect(await tokenConditions('rat')).toEqual([]);
  });

  it('takes one of two requests for the same step', async () => {
    const gm = await seat('gm');
    const id = await afflict(gm, 'sewer-plague');
    const answers = await Promise.all([1, 2].map(() => call(gm.socket, 'affliction.advance', { id, result: 'failure' })));
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    const { text } = answers.find((a) => a.ok) as unknown as { text: string[] };
    expect(text.filter((t) => t.startsWith('Exhaustion level 2'))).toHaveLength(1);
    expect(await sourceIds()).toEqual(['aff:sewer-plague;x=2']);
  });

  it('keeps the disease where the new row is refused', async () => {
    const gm = await seat('gm');
    const id = await afflict(gm, 'sewer-plague');
    const before = await rows();
    // The database itself refuses any new effect of this campaign for one step.
    const name = `refuse_effect_${runId}`;
    await prisma.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$`);
    try {
      await prisma.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON "ActiveEffect" FOR EACH ROW WHEN (NEW."campaignId" = '${campaignId}') EXECUTE FUNCTION ${name}()`);
      expect(await call(gm.socket, 'affliction.advance', { id, result: 'failure' })).toMatchObject({ ok: false });
      expect(await rows()).toEqual(before);
    } finally {
      await prisma.$executeRawUnsafe(`DROP FUNCTION ${name}() CASCADE`);
    }
    expect(await call(gm.socket, 'affliction.advance', { id, result: 'failure' })).toMatchObject({ ok: true });
  });

  it('cures Sight Rot at -5 with the third dose and leaves the blindness until the DM ends it', async () => {
    const gm = await seat('gm');
    let id = await afflict(gm, 'sight-rot');
    for (let rest = 0; rest < 4; rest++) id = (await call(gm.socket, 'affliction.advance', { id })).id!;
    for (let dose = 0; dose < 2; dose++) id = (await call(gm.socket, 'affliction.advance', { id, ointment: true })).id!;
    const cured = await call(gm.socket, 'affliction.advance', { id, ointment: true });
    expect(cured).toMatchObject({ ok: true, recovered: true, id: expect.any(String) });
    expect((await rows()).map((r) => [r.id, r.hidden, (r.effect as { name: string }).name])).toEqual([[cured.id, true, 'Blinded (Sight Rot)']]);
    expect((await rows())[0].effect).toMatchObject({ modifiers: [{ kind: 'condition', condition: 'blinded' }] });
    expect(await tokenConditions('rat')).toContain('Blinded');
    expect(await call(gm.socket, 'affliction.advance', { id: cured.id })).toMatchObject({ ok: false });
    expect(await call(gm.socket, 'effect.end', { id: cured.id })).toMatchObject({ ok: true });
    expect(await tokenConditions('rat')).toEqual([]);
  });

  it('leaves a condition the DM unticked off as the poison goes on', async () => {
    const gm = await seat('gm');
    const id = await afflict(gm, 'crawler-mucus');
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === 'rat' ? { ...t, conditions: ['Poisoned'] } : t))) } });
    await call(gm.socket, 'affliction.advance', { id, result: 'failure' });
    expect(await tokenConditions('rat')).toEqual(['Poisoned']);
  });

  it('refuses what has nothing to advance', async () => {
    const gm = await seat('gm');
    const mad = await afflict(gm, 'madness-indefinite');
    expect(await call(gm.socket, 'affliction.advance', { id: mad })).toMatchObject({ ok: false });
    expect(await call(gm.socket, 'affliction.advance', { id: randomUUID() })).toMatchObject({ ok: false });
    expect(await rows()).toHaveLength(1);
  });
});

/** Time passes (services/timePassing.ts dueSaves): the DM alone is told which saves are due, and nothing is rolled or changed. */
describe('saves that come due as time passes', () => {
  const pass = (gm: Seat, more: object) => call(gm.socket, 'time.pass', more);
  const lines = async (s: Seat) => { await settled(s); return s.heard().split('\n').filter((l) => l.startsWith('effect.hook ')).map((l) => JSON.parse(l.slice('effect.hook '.length)) as { text: string; saves?: unknown[]; characterId?: string; tokenId?: string }); };
  const give = async (gm: Seat, affliction: string, target: object, more: object = {}) => (await call(gm.socket, 'affliction.apply', { affliction, targets: [target], ...more })).targets![0].id!;
  beforeEach(async () => {
    // Each read of the lines asks for the state, more often than one user may.
    jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
    await prisma.timeClock.deleteMany({ where: { campaignId } });
  });

  it('tells the DM one line for each creature after a long rest, with what asks for the save', async () => {
    const [gm, player] = [await seat('gm'), await seat('player')];
    const fever = await give(gm, 'cackle-fever', { characterId: hero });
    const plague = await give(gm, 'sewer-plague', { characterId: hero }, { hidden: false });
    const rat = await give(gm, 'sewer-plague', { tokenId: 'rat' });
    const before = await sourceIds();
    await pass(gm, { rest: 'short' });
    await pass(gm, { minutes: 480 });
    expect(await lines(gm)).toEqual([]);
    await pass(gm, { rest: 'long', anyway: true });
    const told = await lines(gm);
    expect(told).toHaveLength(2);
    expect(told.find((l) => l.characterId === hero)).toEqual({
      effect: 'Save due', text: 'Hero: save due against Cackle Fever (DC 13 Constitution) and Sewer Plague (DC 11 Constitution).', characterId: hero,
      saves: [
        { effectId: fever, affliction: 'cackle-fever', name: 'Cackle Fever', ability: 'con', dc: 13, count: 1, hidden: true },
        { effectId: plague, affliction: 'sewer-plague', name: 'Sewer Plague', ability: 'con', dc: 11, count: 1, hidden: false },
      ],
    });
    expect(told.find((l) => l.tokenId === 'rat')).toMatchObject({ text: 'rat: save due against Sewer Plague (DC 11 Constitution).', saves: [{ effectId: rat }] });
    expect(await sourceIds()).toEqual(before);
    expect(await lines(player)).toEqual([]);
    // The id it names is what the button sends.
    expect(await call(gm.socket, 'affliction.advance', { id: fever, result: 'failure' })).toMatchObject({ ok: true });
  });

  it('says nothing of one that incubates, asks no save or is suspended', async () => {
    const gm = await seat('gm');
    await give(gm, 'cackle-fever', { characterId: hero }, { incubating: true });
    await give(gm, 'sight-rot', { characterId: hero });
    await give(gm, 'sewer-plague', { tokenId: 'rat' });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('heroTok', { characterId: hero }), tok('rat', { conditions: ['Petrified'] })]) } });
    await pass(gm, { rest: 'long', anyway: true });
    expect(await lines(gm)).toEqual([]);
  });

  it('counts a day for a poison that asks each day, over its steps and by hand too', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
    const gm = await seat('gm');
    const id = await give(gm, 'pale-tincture', { tokenId: 'rat' });
    await pass(gm, { minutes: 1000 });
    expect(await lines(gm)).toEqual([]);
    const next = (await call(gm.socket, 'affliction.advance', { id, result: 'success' })).id;
    await pass(gm, { minutes: 440 });
    expect(await lines(gm)).toMatchObject([{ text: 'rat: save due against Pale Tincture (DC 16 Constitution).', saves: [{ effectId: next, count: 1 }] }]);
    await passTime(getSocketInstance(), campaignId, { minutes: 1440 * 2 + 5 });
    expect((await lines(gm))[1]).toMatchObject({ text: 'rat: 2 saves due against Pale Tincture (DC 16 Constitution).', saves: [{ count: 2 }] });
    // Cured and poisoned anew, the day starts over.
    await call(gm.socket, 'effect.end', { id: next });
    await give(gm, 'pale-tincture', { tokenId: 'rat' });
    await pass(gm, { minutes: 1438 });
    expect(await lines(gm)).toHaveLength(2);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  });
});
