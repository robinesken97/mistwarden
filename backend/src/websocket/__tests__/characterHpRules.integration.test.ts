/**
 * Hit points changed at the table follow the rules, and the REST rule for
 * which characters belong to the campaign.
 *
 * - Damage from the roster's minus button came straight off current hit
 *   points. In 5E and Fantasy d20 damage takes temporary hit points
 *   first, and only what is left comes off the rest (checked against the
 *   SRD 5.1 and the Fantasy d20 rules); healing does not restore
 *   temporary hit points.
 * - A change of half a hit point was stored as 7.5, which the sheet's schema
 *   then refused on every save. A change must be a whole number.
 * - The socket decided "in this campaign" from the members' lists of
 *   character ids, the REST routes from the character's own campaign and
 *   its owner still being a member. The socket now asks the same as REST.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import fs from 'fs';
import path from 'path';
import { toJson } from '../../utils/prisma-json';
import { isOldHorrorD100Sheet } from '../../legacy/horrorD100Sheet';

jest.setTimeout(20000);

/** A Horror d100 sheet as versions before 1.7.0 stored it, from the server's fixtures of that shape. */
function oldHorrorD100Sheet(name: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../legacy/__fixtures__/horror-d100-sheets/${name}.json`), 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${name}.json holds no sheet`);
  return { ...parsed };
}

const runId = randomUUID().slice(0, 8);
const email = (name: string) => `hprules-${name}-${runId}@test.mistwarden.local`;

let server: WsTestServer;
let gmId: string;
let playerId: string;
let leftId: string;
let campaignId: string;
let characterId: string;
let strayId: string;
let horrorId: string;
let gmCookie: string;

type Hp = { current: number; maximum: number; temporary: number };
const sheet = (hp: Hp) => ({ hp, hitDice: [{ class: 'fighter', die: 'd10', maximum: 3, remaining: 3 }] });
const storedHp = async (id = characterId): Promise<Hp> =>
  ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as { hp: Hp }).hp;

beforeAll(async () => {
  const users = await Promise.all(['dm', 'player', 'left'].map((name) =>
    prisma.user.create({ data: { email: email(name), passwordHash: 'not-used-by-socket-auth', displayName: `HP ${name}` } })));
  [gmId, playerId, leftId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `HP rules ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  characterId = (await prisma.character.create({
    data: { userId: playerId, campaignId, name: 'Corvel', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ current: 20, maximum: 30, temporary: 8 })) },
  })).id;
  // A character whose owner has left the campaign, though a member's list
  // still names it, as data from before removals took characters out could.
  strayId = (await prisma.character.create({
    data: { userId: leftId, campaignId, name: 'Stray', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ current: 10, maximum: 10, temporary: 0 })) },
  })).id;
  horrorId = (await prisma.character.create({
    data: { userId: playerId, campaignId, name: 'Wren', gameSystem: 'HORROR_D100', data: toJson({ characterName: 'Wren', hitPoints: { maximum: 12, current: 9 } }) },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [strayId] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [characterId, horrorId] },
    ],
  });
  server = await createWsTestServer();
  gmCookie = await server.loginAs(gmId);
});

beforeEach(async () => {
  await prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet({ current: 20, maximum: 30, temporary: 8 })) } });
});

afterAll(async () => {
  await server?.close();
  await prisma.character.deleteMany({ where: { id: { in: [characterId, strayId, horrorId] } } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, leftId] } } });
  await prisma.$disconnect();
});

describe('damage and healing', () => {
  it('takes damage from temporary hit points first', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const updated = waitForEvent<{ hp: { current: number; max: number; temp: number } }>(gm, 'character.hp.updated');

    gm.emit('character.hp.update', { characterId, delta: -5 });

    expect((await updated).hp).toEqual({ current: 20, max: 30, temp: 3 });
    expect(await storedHp()).toEqual({ current: 20, maximum: 30, temporary: 3 });
  });

  it('carries damage past the temporary hit points over to the rest', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const updated = waitForEvent(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, delta: -12 });
    await updated;
    expect(await storedHp()).toEqual({ current: 16, maximum: 30, temporary: 0 });
  });

  it('heals current hit points alone', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const updated = waitForEvent(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, delta: 4 });
    await updated;
    expect(await storedHp()).toEqual({ current: 24, maximum: 30, temporary: 8 });
  });

  it('sets current hit points to a typed number, leaving temporary hit points as they are', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const updated = waitForEvent<{ hp: { current: number; max: number; temp: number } }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, current: 7 });
    expect((await updated).hp).toEqual({ current: 7, max: 30, temp: 8 });
    expect(await storedHp()).toEqual({ current: 7, maximum: 30, temporary: 8 });

    const capped = waitForEvent(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, current: 99 });
    await capped;
    expect(await storedHp()).toEqual({ current: 30, maximum: 30, temporary: 8 });
  });

  it.each([0.5, -2.25, 1e9])('refuses a change of %d hit points', async (delta) => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const refused = waitForEvent<{ message: string }>(gm, 'error');
    gm.emit('character.hp.update', { characterId, delta });
    expect((await refused).message).toMatch(/whole number/);
    expect(await storedHp()).toEqual({ current: 20, maximum: 30, temporary: 8 });
  });
});

// The open d100 rules have a character lose more hit points than they have
// and keep track of the number below 0, so damage does not stop at 0 as it
// does in 5E and Fantasy d20. Healing still stops at the maximum.
describe('Relentless Endurance (SRD 5.1)', () => {
  type Stored = { hp: Hp; featuresAndTraits?: Array<{ uses?: { used: number } }>; concentration?: { pendingSaves?: Array<{ damage: number }> } };
  const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as Stored;
  /** Damage by hand to a character that stands at 10 of 30; its hit points, the uses spent and what the GM and its player are told. */
  const hurt = async (delta: number, { used = 0, over = {}, mode }: { used?: number; over?: object; mode?: string } = {}) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { deathSaves: mode } : {} } });
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet({ current: 10, maximum: 30, temporary: 0 }), featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max: 1, used, recharge: 'long' } }], ...over }) } });
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
    const hooks: Array<[string, string]> = [];
    gm.on('effect.hook', (p: { text: string }) => hooks.push(['gm', p.text]));
    player.on('effect.hook', (p: { text: string }) => hooks.push(['player', p.text]));
    await gm.timeout(5000).emitWithAck('character.hp.update', { characterId, delta });
    await new Promise((r) => setTimeout(r, 150));
    gm.disconnect(); player.disconnect();
    const now = await stored();
    return { hp: now.hp.current, used: now.featuresAndTraits?.[0]?.uses?.used, told: hooks.sort(), saves: now.concentration?.pendingSaves?.map((s) => s.damage) };
  };
  const both = (text: string) => [['gm', `Relentless Endurance: ${text}`], ['player', `Relentless Endurance: ${text}`]];
  afterAll(() => prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }));

  it('leaves 1 hit point in place of 0 and spends the use', async () => {
    expect(await hurt(-10)).toEqual({ hp: 1, used: 1, told: both('1 hit point instead of 0, used until a long rest'), saves: undefined });
    // The most that does not kill outright: 29 left over, below the maximum of 30.
    expect(await hurt(-39)).toMatchObject({ hp: 1, used: 1 });
  });

  it('counts all the damage for the concentration save', async () => {
    expect(await hurt(-35, { over: { concentration: { spell: 'Bless', pendingSaves: [] } } })).toMatchObject({ hp: 1, saves: [35] });
  });

  it('counts temporary hit points first', async () => {
    expect(await hurt(-45, { over: { hp: { current: 10, maximum: 30, temporary: 6 } } })).toMatchObject({ hp: 1, used: 1 });
  });

  it.each([
    ['instant death', -40, {}],
    ['a use already spent', -10, { used: 1 }],
    ['no such feature', -10, { over: { featuresAndTraits: [] } }],
    ['a maximum of 0', -10, { over: { hp: { current: 10, maximum: 0, temporary: 0 } } }],
    ['damage at 0', -5, { over: { hp: { current: 0, maximum: 30, temporary: 0 } } }],
  ])('does nothing for %s', async (_what, delta, given: { used?: number; over?: object }) => {
    const { hp, used, told } = await hurt(delta, given);
    expect([hp, told]).toEqual([0, []]);
    if (used !== undefined) expect(used).toBe(given.used ?? 0);
  });

  it.each(['suggest', 'manual'])('only says so under %s', async (mode) => {
    expect(await hurt(-10, { mode })).toMatchObject({ hp: 0, used: 0, told: both('may stand at 1 hit point instead of 0, once per long rest') });
  });
});

describe('instant death (SRD 5.1), where the table plays it', () => {
  type Stored = { hp: Hp & { form?: unknown }; deathSaves?: { successes: number; failures: number } };
  /** Damage by hand (or a typed number) to a character with a maximum of 30; what is stored, and what the GM and its player are told. */
  const after = async (change: { delta: number } | { current: number }, { hp = {}, mode, on = true, over = {} }: { hp?: object; mode?: string; on?: boolean; over?: object } = {}) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { instantDeath: on }, automation: mode ? { deathSaves: mode } : {} } });
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet({ current: 10, maximum: 30, temporary: 0 }), hp: { current: 10, maximum: 30, temporary: 0, ...hp }, deathSaves: { successes: 1, failures: 0 }, ...over }) } });
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
    const hooks: Array<[string, string]> = [];
    gm.on('effect.hook', (p: { text: string }) => hooks.push(['gm', p.text]));
    player.on('effect.hook', (p: { text: string }) => hooks.push(['player', p.text]));
    await gm.timeout(5000).emitWithAck('character.hp.update', { characterId, ...change });
    await new Promise((r) => setTimeout(r, 150));
    gm.disconnect(); player.disconnect();
    const now = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as Stored;
    return { hp: now.hp.current, failures: now.deathSaves?.failures, told: hooks };
  };
  const dead = { hp: 0, failures: 3, told: [] };
  const form = { form: { name: 'Bear', current: 12, maximum: 34 } };
  afterAll(() => prisma.campaign.update({ where: { id: campaignId }, data: { automation: {}, rules: {} } }));

  it('kills where what is left over equals the maximum, not one point below it', async () => {
    expect(await after({ delta: -40 })).toEqual(dead);
    expect(await after({ delta: -39 })).toEqual({ ...dead, failures: 0 });
  });

  it('counts temporary hit points and a form\'s first', async () => {
    expect(await after({ delta: -45 }, { hp: { temporary: 5 } })).toEqual(dead);
    expect(await after({ delta: -44 }, { hp: { temporary: 5 } })).toMatchObject({ failures: 0 });
    expect(await after({ delta: -52 }, { hp: form })).toEqual(dead);
    expect(await after({ delta: -51 }, { hp: form })).toMatchObject({ hp: 0, failures: 0 });
  });

  it('kills at 0 hit points by as much damage as the maximum; less is a failed death save', async () => {
    expect(await after({ delta: -30 }, { hp: { current: 0 } })).toEqual(dead);
    expect(await after({ delta: -29 }, { hp: { current: 0 } })).toMatchObject({ failures: 1 });
  });

  it('changes nothing while the rule is off, for healing, for a typed number, or for one dead already', async () => {
    expect(await after({ delta: -400 }, { on: false })).toEqual({ ...dead, failures: 0 });
    expect(await after({ delta: 400 })).toMatchObject({ hp: 30, failures: 0 });
    expect(await after({ current: 0 })).toEqual({ ...dead, failures: 0 });
    expect(await after({ delta: -400 }, { hp: { current: 0 }, mode: 'suggest', over: { deathSaves: { successes: 0, failures: 3 } } })).toEqual(dead);
  });

  it('is not stopped by Relentless Endurance, which holds only where it does not kill outright', async () => {
    const over = { featuresAndTraits: ['Relentless Endurance'] };
    expect(await after({ delta: -40 }, { over })).toEqual(dead);
    expect(await after({ delta: -39 }, { over })).toMatchObject({ hp: 1, failures: 0 });
  });

  it.each(['suggest', 'manual'])('is told to the GM alone under %s', async (mode) => {
    const { failures, told } = await after({ delta: -40 }, { mode });
    expect(failures).toBe(0);
    expect(told).toEqual([['gm', 'Instant death: the damage left over at 0 hit points reaches the hit point maximum: the rules say the character dies']]);
  });
});

describe('one hit of two damage types (`parts`)', () => {
  type Stored = { hp: Hp; deathSaves?: { failures: number }; concentration?: { pendingSaves?: unknown[] } };
  type Told = { hp: { current: number }; defense?: { line: string; from: number; to: number } };
  const parts = [{ amount: 5, type: 'piercing' }, { amount: 6, type: 'poison' }];
  /** The hit sent by the DM (or its player): the answer, the refusal said, what the table is told and what is stored. */
  const hit = async (change: object, { hp = {}, over = {}, as = 'gm' }: { hp?: object; over?: object; as?: 'gm' | 'player' } = {}) => {
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet({ current: 5, maximum: 30, temporary: 0 }), hp: { current: 5, maximum: 30, temporary: 0, ...hp }, deathSaves: { successes: 0, failures: 0 }, ...over }) } });
    const socket = await server.connectAndAuth(as === 'gm' ? gmCookie : await server.loginAs(playerId), campaignId);
    const told: Told[] = [];
    const refused: string[] = [];
    socket.on('character.hp.updated', (p: Told) => told.push(p));
    socket.on('error', (p: { message: string }) => refused.push(p.message));
    const answer = await socket.timeout(5000).emitWithAck('character.hp.update', { characterId, ...change });
    await new Promise((r) => setTimeout(r, 100));
    socket.disconnect();
    const now = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as Stored;
    return { ok: answer.ok as boolean, refused, told, hp: now.hp, failures: now.deathSaves?.failures, saves: now.concentration?.pendingSaves };
  };

  it('takes 5 hit points to 0 with no failed death save, in one change', async () => {
    const done = await hit({ parts, critical: true });
    expect(done).toMatchObject({ ok: true, refused: [], hp: { current: 0 }, failures: 0 });
    expect(done.told).toHaveLength(1);
  });

  it('is one failure at 0 hit points, two on a critical hit', async () => {
    expect(await hit({ parts }, { hp: { current: 0 } })).toMatchObject({ failures: 1 });
    expect(await hit({ parts, critical: true }, { hp: { current: 0 } })).toMatchObject({ failures: 2 });
  });

  it('owes one concentration save, by the whole hit', async () => {
    expect(await hit({ parts: [{ amount: 14, type: 'piercing' }, { amount: 12, type: 'poison' }] }, { hp: { current: 30 }, over: { concentration: { spell: 'Bless' } } }))
      .toMatchObject({ hp: { current: 4 }, saves: [{ dc: 13, damage: 26 }] });
  });

  it('spends Relentless Endurance once, on the whole hit', async () => {
    expect(await hit({ parts }, { over: { featuresAndTraits: ['Relentless Endurance'] } })).toMatchObject({ hp: { current: 1 }, failures: 0 });
  });

  it('meets a resistance to one of the types with that part alone, and none where the hit is magical', async () => {
    const over = { activeEffects: [{ name: 'Stoneskin' }] };
    const done = await hit({ parts }, { hp: { current: 30 }, over });
    expect(done.hp.current).toBe(22);
    expect(done.told[0].defense).toMatchObject({ from: 11, to: 8, line: 'Resisted: piercing ×½ (5 → 2)' });
    const magical = await hit({ parts, magical: true }, { hp: { current: 30 }, over });
    expect(magical.hp.current).toBe(19);
    expect(magical.told[0].defense).toBeUndefined();
  });

  it('takes a part without a type as sent, and one from the character\'s own player', async () => {
    expect(await hit({ parts: [{ amount: 3 }, { amount: 4, type: 'fire' }] }, { hp: { current: 30 }, as: 'player' })).toMatchObject({ ok: true, hp: { current: 23 } });
  });

  it('is refused where it is malformed, has too many parts or stands beside another form, and changes nothing', async () => {
    const before = await storedHp();
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const malformed = 'parts must be 1 to 4 amounts of damage, each with a damage type or none';
    const beside = 'parts takes the place of delta, current and damageType';
    const cases: Array<[object, string]> = [
      [{ parts: Array.from({ length: 5 }, () => ({ amount: 1, type: 'fire' })) }, malformed],
      [{ parts: [] }, malformed],
      [{ parts: { amount: 5 } }, malformed],
      [{ parts: [{ amount: 5, type: 'sharp' }] }, malformed],
      [{ parts: [{ amount: 2.5, type: 'fire' }] }, malformed],
      [{ parts: [{ amount: 9, type: 'fire' }, { amount: -5, type: 'cold' }] }, malformed],
      [{ parts: [{ amount: 5, type: 'fire', magical: true }] }, malformed],
      [{ parts: [{ amount: 0, type: 'fire' }] }, malformed],
      [{ parts: [{ amount: 100000 }, { amount: 1 }] }, 'delta must be a whole number of hit points from -100000 to 100000'],
      [{ parts, delta: -5 }, beside],
      [{ parts, current: 5 }, beside],
      [{ parts, damageType: 'fire' }, beside],
    ];
    for (const [change, message] of cases) {
      const refused = waitForEvent<{ message: string }>(gm, 'error');
      expect(await gm.timeout(5000).emitWithAck('character.hp.update', { characterId, ...change })).toMatchObject({ ok: false });
      expect((await refused).message).toBe(message);
    }
    gm.disconnect();
    expect(await storedHp()).toEqual(before);
  });
});

describe('a Horror d100 character', () => {
  type Sent = { hp: { current: number; max: number; temp: number } };
  const stored = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: horrorId } })).data as { hitPoints: unknown }).hitPoints;

  it('takes damage on its hit points, below 0 when it is more than it has left', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);

    const hurt = waitForEvent<Sent>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: horrorId, delta: -4 });
    expect((await hurt).hp).toEqual({ current: 5, max: 12, temp: 0 });
    expect(await stored()).toEqual({ maximum: 12, current: 5 });

    const downed = waitForEvent<Sent>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: horrorId, delta: -8 });
    expect((await downed).hp).toEqual({ current: -3, max: 12, temp: 0 });
    expect(await stored()).toEqual({ maximum: 12, current: -3 });
    gm.disconnect();
  });

  it('heals from below 0 a point at a time, and no higher than the maximum', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);

    const tended = waitForEvent<Sent>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: horrorId, delta: 1 });
    expect((await tended).hp).toEqual({ current: -2, max: 12, temp: 0 });
    expect(await stored()).toEqual({ maximum: 12, current: -2 });

    const healed = waitForEvent<Sent>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: horrorId, delta: 20 });
    expect((await healed).hp).toEqual({ current: 12, max: 12, temp: 0 });
    expect(await stored()).toEqual({ maximum: 12, current: 12 });
    gm.disconnect();
  });
});

describe('a Horror d100 character still stored in the shape before 1.7.0', () => {
  it('is converted when its hit points change, keeping the damage it had taken', async () => {
    // CON 60 and SIZ 65 give 13 hit points on the open rules' scale; 12 of 7
    // on the old one was 5 taken, so 8 of 13, and 4 more damage leaves 4.
    const old = oldHorrorD100Sheet('v1.6.0-detective-played');
    const id = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Old Wren', gameSystem: 'HORROR_D100', data: toJson(old) } })).id;
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { characterIds: { push: id } } });
    const gm = await server.connectAndAuth(gmCookie, campaignId);

    const hurt = waitForEvent<{ hp: { current: number; max: number; temp: number } }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: id, delta: -4 });
    expect((await hurt).hp).toEqual({ current: 4, max: 13, temp: 0 });
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
    expect(isOldHorrorD100Sheet(stored)).toBe(false);
    expect(stored).toMatchObject({ hitPoints: { maximum: 13, current: 4 }, converted: { from: 1, hitPoints: { maximum: 12, current: 7 } } });
    gm.disconnect();
    await prisma.character.delete({ where: { id } });
  });
});

describe('which characters are the campaign\'s', () => {
  it('refuses a character whose owner has left, though a member\'s list names it', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    for (const [event, payload] of [['character.hp.update', { characterId: strayId, delta: -1 }], ['character.hitdice.spend', { characterId: strayId, index: 0 }]] as const) {
      const refused = waitForEvent<{ message: string }>(gm, 'error');
      gm.emit(event, payload);
      expect((await refused).message).toBe('Character is not in this campaign');
    }
    expect(await storedHp(strayId)).toEqual({ current: 10, maximum: 10, temporary: 0 });
  });

  it('accepts a character of the campaign that no member\'s list names', async () => {
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { characterIds: [] } });
    try {
      const gm = await server.connectAndAuth(gmCookie, campaignId);
      const updated = waitForEvent(gm, 'character.hp.updated');
      gm.emit('character.hp.update', { characterId, delta: 2 });
      await updated;
      expect((await storedHp()).current).toBe(22);
    } finally {
      await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { characterIds: [characterId] } });
    }
  });
});
