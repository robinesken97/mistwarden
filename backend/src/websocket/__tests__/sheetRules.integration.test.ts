// Added for Mistwarden on 2026-12-25.
/**
 * Hit points as SRD 5.1 has them, on the server: a dead character is healed by
 * nobody but the GM; exhaustion 4 halves the maximum and a Constitution item
 * moves it, wherever it is read, the stored maximum untouched; a maximum that
 * falls takes current hit points with it and is no damage.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupCampaigns, cleanupUsers, createTestCampaign, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { GameSystem } from '../../game-systems';
import { cappedCurrentHitPoints, followEffects } from '../../services/effectFollow';
import { hitPointsOf } from '../../services/combatEvents';
import { zeroConsequence } from '../../utils/rules/combatResolve';
import { toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { changeCharacterHitPoints } from '../handlers/characters';

jest.setTimeout(30000);

type Answer = { ok: boolean; error?: string; regained?: number };
type Stored = {
  hp: { current: number; maximum: number }; deathSaves: { successes: number; failures: number }; level: number; exhaustionLevel?: number;
  hitDice: Array<{ remaining: number }>; concentration?: { pendingSaves?: unknown[] } | null;
};
type Hp = { hp: { current: number; max: number } };

const app = createTestApp();
let server: WsTestServer;
let campaignId: string;
let characterId: string;
const users: Record<'gm' | 'p1', string> = { gm: '', p1: '' };
const http = {} as Record<'gm' | 'p1', ReturnType<typeof request.agent>>;
const ws = {} as Record<'gm' | 'p1', ClientSocket>;

const blank = getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
const stats = (constitution: number) => ({ ...(blank.stats as object), constitution: { score: constitution, modifier: Math.floor((constitution - 10) / 2) } });
const sheet = (hp: { current: number; maximum: number }, over: Record<string, unknown> = {}) => ({
  ...blank, characterName: 'Aria', class: 'Wizard', level: 10, classes: [{ name: 'Wizard', level: 10 }], stats: stats(14),
  hp: { temporary: 0, ...hp }, deathSaves: { successes: 0, failures: 0 }, hitDice: [{ class: 'Wizard', die: 'd6', maximum: 10, remaining: 4 }], ...over,
});
const DEAD = { deathSaves: { successes: 0, failures: 3 } };
const stone = { name: 'Ioun Stone of Fortitude', quantity: 1, equipped: true, attuned: true, requiresAttunement: true };
const concentrating = { concentration: { spell: 'Bless', level: 1, pendingSaves: [] } };

const store = (data: unknown) => prisma.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as Stored;
const call = (who: 'gm' | 'p1', event: string, payload: object) => new Promise<Answer>((resolve) => { ws[who].emit(event, { characterId, ...payload }, resolve); });
const put = (who: 'gm' | 'p1', data: unknown) => http[who].put(`/api/characters/${characterId}`).send({ data });

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  for (const who of ['gm', 'p1'] as const) {
    const user = await createTestUser({ email: `sheet-rules-${who}-${stamp}@test.mistwarden.local`, displayName: `Rules ${who}` });
    users[who] = user.id;
    http[who] = request.agent(app);
    expect((await http[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
  campaignId = (await createTestCampaign(users.gm, { name: `Sheet rules ${stamp}` })).id;
  characterId = (await prisma.character.create({ data: { userId: users.p1, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ current: 20, maximum: 40 })) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: users.gm, campaignId, role: 'GM', characterIds: [] },
    { userId: users.p1, campaignId, role: 'PLAYER', characterIds: [characterId] },
  ] });
  server = await createWsTestServer();
  for (const who of ['gm', 'p1'] as const) ws[who] = await server.connectAndAuth(await server.loginAs(users[who]), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {}, automation: {} } });
});

afterAll(async () => {
  for (const socket of Object.values(ws)) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(users));
});

describe('dead stays dead', () => {
  it.each([['three failures', DEAD], ['exhaustion 6', { exhaustionLevel: 6 }]])('by %s: a player heals nothing, by an amount or a typed number, and is told why', async (_name, over) => {
    await store(sheet({ current: 0, maximum: 40 }, over));
    for (const change of [{ delta: 5 }, { current: 5 }]) {
      const told = waitForEvent<{ message: string }>(ws.p1, 'error');
      expect(await call('p1', 'character.hp.update', change)).toMatchObject({ ok: false });
      expect((await told).message).toMatch(/dead: healing does not bring it back/);
    }
    expect((await stored()).hp.current).toBe(0);
  });

  it('is the GM\'s to undo, which clears the counters', async () => {
    await store(sheet({ current: 0, maximum: 40 }, DEAD));
    expect(await call('gm', 'character.hp.update', { delta: 5 })).toMatchObject({ ok: true, regained: 5 });
    expect(await stored()).toMatchObject({ hp: { current: 5 }, deathSaves: { successes: 0, failures: 0 } });
  });

  it('heals who is only dying, and who carries stale counters above 0', async () => {
    await store(sheet({ current: 0, maximum: 40 }, { deathSaves: { successes: 0, failures: 2 } }));
    expect(await call('p1', 'character.hp.update', { delta: 5 })).toMatchObject({ ok: true });
    await store(sheet({ current: 3, maximum: 40 }, DEAD));
    expect(await call('p1', 'character.hp.update', { delta: 5 })).toMatchObject({ ok: true });
    expect((await stored()).hp.current).toBe(8);
  });

  it('gives nothing to the healing of an effect or a spell', async () => {
    await store(sheet({ current: 0, maximum: 40 }, DEAD));
    const within = jest.fn();
    expect(await changeCharacterHitPoints(server.io, campaignId, characterId, 5, undefined, undefined, false, within)).toMatchObject({ gained: 0, taken: 0, dead: true });
    expect(within).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ gained: 0, told: 0 }));
    expect(await stored()).toMatchObject({ hp: { current: 0 }, ...DEAD });
  });

  it('keeps the Hit Die, and rolls none', async () => {
    await store(sheet({ current: 0, maximum: 40 }, DEAD));
    expect(await call('p1', 'character.hitdice.spend', { index: 0, heal: true })).toMatchObject({ ok: false, error: expect.stringMatching(/dead/) });
    expect(await stored()).toMatchObject({ hp: { current: 0 }, hitDice: [{ remaining: 4 }] });
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });

  it('refuses a player\'s saved sheet that heals it; Revive, the GM and a level-up pass', async () => {
    const dead = sheet({ current: 0, maximum: 40 }, DEAD);
    await store(dead);
    const refused = await put('p1', { ...dead, hp: { ...dead.hp, current: 5 } });
    expect({ status: refused.status, body: refused.body }).toMatchObject({ status: 403, body: { code: 'CHARACTER_DEAD', message: expect.stringMatching(/dead/) } });
    expect(await stored()).toMatchObject({ hp: { current: 0 }, ...DEAD });
    // Anything else about it may be saved.
    expect((await put('p1', { ...dead, race: 'Elf' })).status).toBe(200);

    const levelUp = { at: new Date().toISOString(), className: 'Wizard', classLevel: 11, level: 11, hpGain: 6, choices: { hp: 'average' }, changes: [] };
    const grown = { ...dead, level: 11, classes: [{ name: 'Wizard', level: 11 }], hp: { ...dead.hp, maximum: 46, current: 6 }, levelUps: [levelUp] };
    expect((await put('p1', grown)).status).toBe(200);
    expect(await stored()).toMatchObject({ level: 11, hp: { current: 0, maximum: 46 }, ...DEAD });

    await store(dead);
    expect((await put('p1', { ...dead, hp: { ...dead.hp, current: 1 }, deathSaves: { successes: 0, failures: 0 } })).status).toBe(200);
    expect((await stored()).hp.current).toBe(1);

    await store(dead);
    expect((await put('gm', { ...dead, hp: { ...dead.hp, current: 5 } })).status).toBe(200);
    expect(await stored()).toMatchObject({ hp: { current: 5 }, deathSaves: { failures: 0 } });
  });
});

describe('exhaustion 4 halves the maximum', () => {
  it('stops healing at 20 of 40, sends 20, and gives 40 back when it falls; the 2024 rule leaves it', async () => {
    await store(sheet({ current: 10, maximum: 40 }, { exhaustionLevel: 4 }));
    const sent = waitForEvent<Hp>(ws.p1, 'character.hp.updated');
    expect(await call('p1', 'character.hp.update', { delta: 30 })).toEqual({ ok: true, regained: 10 });
    expect((await sent).hp).toMatchObject({ current: 20, max: 20 });
    expect((await stored()).hp).toMatchObject({ current: 20, maximum: 40 });

    const eased = waitForEvent<Hp>(ws.p1, 'character.hp.updated');
    expect((await put('p1', { ...(await stored()), exhaustionLevel: 3 })).status).toBe(200);
    expect((await eased).hp).toMatchObject({ current: 20, max: 40 });

    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { exhaustion: '2024-stacking' } } });
    await store(sheet({ current: 10, maximum: 40 }, { exhaustionLevel: 4 }));
    expect(await call('p1', 'character.hp.update', { delta: 90 })).toEqual({ ok: true, regained: 30 });
  });

  it('halves after the effects: Aid makes 40 read 22', async () => {
    await store(sheet({ current: 10, maximum: 40 }, { exhaustionLevel: 4 }));
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: characterId, effect: toJson(srdSpellEffect('Aid')) } });
    expect(await call('p1', 'character.hp.update', { delta: 90 })).toEqual({ ok: true, regained: 12 });
  });

  it('takes current hit points to it in the save that reaches it, which is no damage: a caster owes no save', async () => {
    const caster = sheet({ current: 35, maximum: 40 }, concentrating);
    await store(caster);
    expect((await put('p1', { ...caster, exhaustionLevel: 4 })).status).toBe(200);
    expect(await stored()).toMatchObject({ hp: { current: 20, maximum: 40 }, concentration: { spell: 'Bless', pendingSaves: [] } });
    // Real damage in the same save counts, from where the maximum left them.
    await store(caster);
    expect((await put('p1', { ...caster, exhaustionLevel: 4, hp: { ...caster.hp, current: 8 } })).status).toBe(200);
    expect((await stored()).concentration?.pendingSaves).toEqual([{ dc: 10, damage: 12 }]);
  });

  it('caps a sheet stored above it, below its stored maximum, when effects change; damage counts from the cap', async () => {
    const above = sheet({ current: 35, maximum: 40 }, { exhaustionLevel: 4, ...concentrating });
    expect(cappedCurrentHitPoints(above, [])).toBe(20);
    expect(cappedCurrentHitPoints(above, [], '2024-stacking')).toBeNull();
    await store(above);
    await followEffects(server.io, campaignId);
    expect(await stored()).toMatchObject({ hp: { current: 20, maximum: 40 }, concentration: { pendingSaves: [] } });

    await store(above);
    expect(await call('p1', 'character.hp.update', { delta: -10 })).toEqual({ ok: true });
    expect(await stored()).toMatchObject({ hp: { current: 10 }, concentration: { pendingSaves: [{ dc: 10, damage: 10 }] } });
  });
});

describe('a sheet stored above its halved maximum', () => {
  it('is down by the damage that empties it: 40 of 40 at exhaustion 4, 25 damage', async () => {
    await store(sheet({ current: 40, maximum: 40 }, { exhaustionLevel: 4 }));
    const token = { id: 'aria', characterId } as Parameters<typeof hitPointsOf>[1];
    const now = await hitPointsOf(campaignId, token);
    expect(now?.hp).toEqual({ current: 20, max: 20, temp: 0 });
    expect(zeroConsequence(now!.hp, 25, 'character')).toBe('down');
    expect(await changeCharacterHitPoints(server.io, campaignId, characterId, -25)).toMatchObject({ taken: 25 });
    expect((await stored()).hp.current).toBe(0);
  });

  it('owes the save of the damage alone when the sheet saves it itself: 73 with 7 temporary, 10 damage, 33', async () => {
    const above = sheet({ current: 73, maximum: 73 }, { exhaustionLevel: 4, ...concentrating });
    await store({ ...above, hp: { ...above.hp, temporary: 7 } });
    expect((await put('p1', { ...above, hp: { ...above.hp, current: 33, temporary: 0 } })).status).toBe(200);
    expect(await stored()).toMatchObject({ hp: { current: 33 }, concentration: { pendingSaves: [{ dc: 10, damage: 10 }] } });
  });
});

describe('a save and an effect that ends at the same time', () => {
  it.each([['with the version it was loaded at', true], ['without one', false]])('is held to the maximum as it is once the sheet is free, %s', async (_name, versioned) => {
    await store(sheet({ current: 45, maximum: 40 }));
    const { id: aid } = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: characterId, effect: toJson(srdSpellEffect('Aid')) } });
    const { data, updatedAt } = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    let saving: Promise<{ status: number }> | undefined;
    // The effect ends while the save waits for the row: a bonus read before the lock would still be Aid's.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      saving = http.p1.put(`/api/characters/${characterId}`).send({ data, ...(versioned && { updatedAt }) }).then((r) => r);
      const waits = async () => (await prisma.$queryRaw<unknown[]>`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%"Character"%'`).length > 0;
      for (let i = 0; i < 200 && !(await waits()); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await waits()).toBe(true);
      await prisma.activeEffect.delete({ where: { id: aid } });
    }, { timeout: 15000 });
    expect((await saving!).status).toBe(200);
    expect((await stored()).hp.current).toBe(40);
  });
});

describe('a Constitution item', () => {
  it('makes 73 read 83 at level 10, and taken off takes current hit points back to 73 with no save owed', async () => {
    const worn = sheet({ current: 70, maximum: 73 }, { inventory: [stone], ...concentrating });
    await store(worn);
    expect(await call('p1', 'character.hp.update', { delta: 90 })).toEqual({ ok: true, regained: 13 });
    const now = await stored();
    expect(now.hp).toMatchObject({ current: 83, maximum: 73 });
    const sent = waitForEvent<Hp>(ws.p1, 'character.hp.updated');
    expect((await put('p1', { ...now, inventory: [{ ...stone, equipped: false }] })).status).toBe(200);
    expect((await sent).hp).toMatchObject({ current: 73, max: 73 });
    expect(await stored()).toMatchObject({ hp: { current: 73, maximum: 73 }, concentration: { pendingSaves: [] } });
  });
});
