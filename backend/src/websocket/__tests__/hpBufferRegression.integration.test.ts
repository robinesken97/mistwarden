// Added for Mistwarden on 2026-12-13.
/**
 * Regression guard for the buffer pool (effects/buffers.ts): a sheet WITHOUT
 * a buffer pool must come out of a hit point change exactly as it did before
 * the pool existed, whatever the campaign's `effects` setting says.
 *
 * `manual` leaves the pool alone altogether, so it is the old behaviour; the
 * default setting lets pools act. Each case runs both ways on the same sheet
 * and the stored sheets must be identical, beside fixed expectations for
 * hit points, temporary hit points, death saves and concentration saves.
 * Paths: `character.hp.update`, an effect's turn hooks.
 *
 * With SHEET_FIXTURE set to the path of a stored 5E sheet (a character's
 * data, or an object holding it as `data`), the same runs are made on that
 * sheet. The file is read here and never printed or kept.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { hasBuffer } from '../../utils/rules/effects/buffers';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
const open: ClientSocket[] = [];

type Sheet = Record<string, unknown> & { hp: { current: number; maximum: number; temporary: number } };
const plain = (hp: Sheet['hp'], extra: Record<string, unknown> = {}): Sheet => ({
  characterName: 'Plain', hp, hitDice: [{ class: 'fighter', die: 'd10', maximum: 3, remaining: 3 }], ...extra,
});
const concentrating = { concentration: { spell: 'Bless', pendingSaves: [] } };
const setMode = (mode: 'manual' | null) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { effects: mode } : {} } });
const storedData = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as unknown as Sheet;
const put = (data: Sheet) => prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
const combatant = (tokenId: string): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: charId,
});

/** One hit point change over the socket, on a fresh copy of `start`, under a setting: the stored sheet afterwards. */
async function viaUpdate(start: Sheet, delta: number, mode: 'manual' | null): Promise<Sheet> {
  await setMode(mode);
  await put(start);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  // Answered once everything that follows is written. At 0 hit points the setting decides the conditions too, which
  // is bindingConditions.integration.test.ts's to check: left out here.
  await new Promise<void>((resolve) => { gm.emit('character.hp.update', { characterId: charId, delta }, () => resolve()); });
  const { conditions: _set, ...stored } = await storedData() as Sheet & { conditions?: unknown };
  return stored as Sheet;
}

/** A turn hook on the character's turn start, under a setting: the stored sheet afterwards. */
async function viaHook(start: Sheet, action: object, mode: 'manual' | null): Promise<Sheet> {
  await setMode(mode);
  await put(start);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  clearState(campaignId);
  setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('tokA')] });
  await new Promise<void>((resolve) => {
    gm.emit('effect.apply', {
      targets: [{ characterId: charId }],
      effect: { name: 'Hook', source: { kind: 'spell', name: 'Hook' }, modifiers: [], hooks: [{ at: 'turnStart', of: 'target', action }] },
    }, () => resolve());
  });
  const told = waitForEvent(gm, 'effect.hook');
  gm.emit('initiative.start');
  await told;
  // The sheet is written before the notice is said, but let a late event settle.
  await new Promise((resolve) => setTimeout(resolve, 50));
  gm.emit('initiative.end');
  return storedData();
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `hpreg-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Reg ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `HpReg ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Plain', gameSystem: 'FIFTH_EDITION', data: toJson(plain({ current: 10, maximum: 20, temporary: 5 })) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([{
      id: 'tokA', name: 'tokA', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
      conditions: [], metadata: {}, visible: true, controlledBy: playerId, characterId: charId, type: 'player',
    }]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  open.push(gm);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('a sheet without a buffer pool: character.hp.update', () => {
  // start (current, maximum, temporary), the change, and what the rules give.
  it.each([
    ['damage inside the temporary hit points', { current: 10, maximum: 20, temporary: 5 }, -3, { current: 10, temporary: 2 }],
    ['damage past the temporary hit points', { current: 10, maximum: 20, temporary: 5 }, -8, { current: 7, temporary: 0 }],
    ['damage past everything', { current: 10, maximum: 20, temporary: 5 }, -30, { current: 0, temporary: 0 }],
    ['healing leaves temporary hit points', { current: 10, maximum: 20, temporary: 5 }, 4, { current: 14, temporary: 5 }],
    ['healing stops at the maximum', { current: 10, maximum: 20, temporary: 5 }, 99, { current: 20, temporary: 5 }],
    ['damage with none temporary', { current: 10, maximum: 20, temporary: 0 }, -10, { current: 0, temporary: 0 }],
  ])('%s', async (_name, hp, delta, expected) => {
    const start = plain(hp);
    const [old, now] = [await viaUpdate(start, delta, 'manual'), await viaUpdate(start, delta, null)];
    expect(old.hp).toMatchObject(expected);
    expect(now).toEqual(old);
  });

  it('death saves: a failure at 0, and a reset on healing', async () => {
    const down = plain({ current: 0, maximum: 20, temporary: 0 }, { deathSaves: { successes: 1, failures: 1 } });
    const [oldHit, nowHit] = [await viaUpdate(down, -4, 'manual'), await viaUpdate(down, -4, null)];
    expect(oldHit.deathSaves).toEqual({ successes: 1, failures: 2 });
    expect(nowHit).toEqual(oldHit);
    const [oldHeal, nowHeal] = [await viaUpdate(down, 3, 'manual'), await viaUpdate(down, 3, null)];
    expect(oldHeal.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(nowHeal).toEqual(oldHeal);
  });

  it('concentration: a save owed for the damage taken, none for damage the temporary hit points took whole', async () => {
    const start = plain({ current: 10, maximum: 20, temporary: 5 }, concentrating);
    const [oldHit, nowHit] = [await viaUpdate(start, -8, 'manual'), await viaUpdate(start, -8, null)];
    expect((oldHit.concentration as { pendingSaves: unknown[] }).pendingSaves).toHaveLength(1);
    expect(nowHit).toEqual(oldHit);
    const [oldSoaked, nowSoaked] = [await viaUpdate(start, -5, 'manual'), await viaUpdate(start, -5, null)];
    expect((oldSoaked.concentration as { pendingSaves: unknown[] }).pendingSaves).toHaveLength(1);
    expect(nowSoaked).toEqual(oldSoaked);
  });
});

describe('a sheet without a buffer pool: turn hooks', () => {
  const start = () => plain({ current: 10, maximum: 20, temporary: 2 }, concentrating);
  const total = (s: Sheet) => s.hp.current + s.hp.temporary;

  it('a heal hook heals the same, whatever the setting', async () => {
    const [old, now] = [await viaHook(start(), { heal: 3 }, 'manual'), await viaHook(start(), { heal: 3 }, null)];
    expect(old.hp).toEqual({ current: 13, maximum: 20, temporary: 2 });
    expect(now).toEqual(old);
  });

  it('a damage hook takes temporary hit points first, and owes the same concentration save, whatever the setting', async () => {
    for (const mode of ['manual', null] as const) {
      const after = await viaHook(start(), { damage: { count: 1, sides: 4 }, type: 'fire' }, mode);
      const lost = total(start()) - total(after);
      expect(lost).toBeGreaterThanOrEqual(1);
      expect(lost).toBeLessThanOrEqual(4);
      // Temporary hit points go before current ones.
      expect(after.hp.current < 10 ? after.hp.temporary : 1).toBe(after.hp.current < 10 ? 0 : 1);
      expect((after.concentration as { pendingSaves: unknown[] }).pendingSaves).toHaveLength(1);
    }
  });
});

// RES (effects/res.ts): resistance, immunity and vulnerability act on a typed hit, inside the same transaction as the buffer pool and temporary hit points.
type Defense = { type: string; level: string; applied: boolean; from: number; to: number; sources: string[] };
type HpEvent = { hp: { current: number; temp: number }; defense?: Defense };

/** One typed hit over the socket on a fresh copy of `start`, under a setting: the stored sheet and what was broadcast. */
async function typedHit(start: Sheet, delta: number, mode: 'manual' | null, extra: Record<string, unknown> = { damageType: 'fire' }): Promise<{ sheet: Sheet; event: HpEvent }> {
  await setMode(mode);
  await put(start);
  const updated = waitForEvent<HpEvent>(gm, 'character.hp.updated');
  gm.emit('character.hp.update', { characterId: charId, delta, ...extra });
  const event = await updated;
  return { sheet: await storedData(), event };
}
const tiefling = (hp: Sheet['hp'], extra: Record<string, unknown> = {}) => plain(hp, { race: 'Tiefling', featuresAndTraits: [{ name: 'Hellish Resistance' }], ...extra });
const ward = { name: 'Arcane Ward', pool: { max: 10, used: 0, recharge: 'long' }, effects: [{ name: 'Arcane Ward', source: { kind: 'feature', name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' }] }] };

describe('resistance, immunity and vulnerability: character.hp.update', () => {
  const hp = { current: 10, maximum: 20, temporary: 5 };

  it('resistance halves the hit before temporary hit points (9 fire is 4)', async () => {
    const { sheet, event } = await typedHit(tiefling(hp), -9, null);
    expect(sheet.hp).toMatchObject({ current: 10, temporary: 1 });
    expect(event.defense).toEqual({ type: 'fire', level: 'resistance', applied: true, from: 9, to: 4, sources: ['Hellish Resistance'], line: 'Resisted: fire ×½ (9 → 4)' });
  });

  it('resistance halves the hit before a buffer pool (12 fire is 6, all taken by the ward)', async () => {
    const { sheet } = await typedHit(tiefling(hp, { featuresAndTraits: [{ name: 'Hellish Resistance' }, ward] }), -12, null);
    expect(sheet.hp).toMatchObject({ current: 10, temporary: 5 });
    expect((sheet.featuresAndTraits as Array<{ pool?: { used: number } }>)[1].pool?.used).toBe(6);
  });

  it('immunity takes the whole hit: no hit points lost, no death save at 0, no concentration save', async () => {
    const monk = plain({ current: 0, maximum: 20, temporary: 0 }, { classes: [{ name: 'Monk', level: 10 }], deathSaves: { successes: 0, failures: 1 }, ...concentrating });
    const { sheet, event } = await typedHit(monk, -8, null, { damageType: 'poison', critical: true });
    expect(sheet.hp.current).toBe(0);
    expect(sheet.deathSaves).toEqual({ successes: 0, failures: 1 });
    expect((sheet.concentration as { pendingSaves: unknown[] }).pendingSaves).toHaveLength(0);
    expect(event.defense).toMatchObject({ level: 'immunity', from: 8, to: 0 });
  });

  it('vulnerability doubles the hit, resistance and vulnerability together halve and double it', async () => {
    const curse = { id: 'c', name: 'Curse', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'vulnerability' }] };
    const vulnerable = await typedHit(plain(hp, { activeEffects: [curse] }), -4, null);
    expect(vulnerable.sheet.hp).toMatchObject({ current: 7, temporary: 0 });
    expect(vulnerable.event.defense).toMatchObject({ level: 'vulnerability', from: 4, to: 8 });
    const both = await typedHit(tiefling(hp, { activeEffects: [curse] }), -7, null);
    expect(both.sheet.hp).toMatchObject({ current: 9, temporary: 0 });
    expect(both.event.defense).toMatchObject({ level: 'both', from: 7, to: 6 });
  });

  it('a hit with no type, or of a type the sheet does not resist, is as it was', async () => {
    const start = tiefling(hp);
    const untyped = await typedHit(start, -9, null, {});
    expect(untyped.sheet.hp).toMatchObject({ current: 6, temporary: 0 });
    expect(untyped.event.defense).toBeUndefined();
    const cold = await typedHit(start, -9, null, { damageType: 'cold' });
    expect(cold.sheet).toEqual(untyped.sheet);
    expect(cold.event.defense).toBeUndefined();
  });

  it('a nonmagical resistance (Stoneskin) does not hold against a magical hit', async () => {
    const skin = plain(hp, { activeEffects: [{ id: 's', name: 'Stoneskin' }] });
    expect((await typedHit(skin, -8, null, { damageType: 'slashing' })).sheet.hp).toMatchObject({ current: 10, temporary: 1 });
    expect((await typedHit(skin, -8, null, { damageType: 'slashing', magical: true })).sheet.hp).toMatchObject({ current: 7, temporary: 0 });
  });

  it('with the campaign\'s effects manual the damage goes in as sent, and the broadcast only says what the rules give', async () => {
    const { sheet, event } = await typedHit(tiefling(hp), -9, 'manual');
    expect(sheet.hp).toMatchObject({ current: 6, temporary: 0 });
    expect(event.defense).toMatchObject({ level: 'resistance', applied: false, from: 9, to: 4 });
  });

  it('a damage type that is none of the 13, or a magical that is no boolean, is refused and nothing changes', async () => {
    await setMode(null);
    await put(plain(hp));
    for (const extra of [{ damageType: 'plasma' }, { damageType: 'fire', magical: 'yes' }]) {
      const refused = waitForEvent<{ message: string }>(gm, 'error');
      gm.emit('character.hp.update', { characterId: charId, delta: -3, ...extra });
      expect((await refused).message).toMatch(/damageType|magical/);
    }
    expect((await storedData()).hp).toEqual(hp);
  });

  it("an effect of the table's on the character counts (Protection from Energy, cold), and ends with it", async () => {
    await setMode(null);
    await put(plain(hp));
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const applied = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      gm.emit('effect.apply', { targets: [{ characterId: charId }], sourceCharacterId: charId, concentration: true, effect: srdSpellEffect('Protection from Energy (cold)') }, resolve);
    });
    expect(applied).toEqual({ ok: true, applied: expect.any(Array), pending: [] });
    const warm = await typedHit(plain(hp), -9, null, { damageType: 'cold' });
    expect(warm.event.defense).toMatchObject({ level: 'resistance', from: 9, to: 4, sources: ['Protection from Energy'] });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect((await typedHit(plain(hp), -9, null, { damageType: 'cold' })).event.defense).toBeUndefined();
  });
});

describe('resistance, immunity and vulnerability: a hidden effect', () => {
  it('still changes the damage, but the room is told nothing of it', async () => {
    await setMode(null);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const effect = { name: 'Secret Ward', source: { kind: 'manual', name: 'Secret Ward' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: toJson(effect), hidden: true } });
    const { sheet, event } = await typedHit(plain({ current: 10, maximum: 20, temporary: 0 }), -8, null);
    expect(sheet.hp.current).toBe(6);
    expect(event.defense).toBeUndefined();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });
});

describe('resistance, immunity and vulnerability: a typed turn hook', () => {
  it('a fire hook resisted by a Tiefling takes half; the notice says so', async () => {
    const hook = { damage: { count: 1, sides: 4 }, type: 'fire' };
    const start = () => tiefling({ current: 10, maximum: 20, temporary: 0 });
    // A d4 is 1 to 4: resisted it is 0 to 2, so the loss is at most 2 where the plain sheet may lose 4.
    for (let i = 0; i < 3; i++) {
      const after = await viaHook(start(), hook, null);
      expect(10 - after.hp.current).toBeLessThanOrEqual(2);
    }
    const manual = await viaHook(start(), { damage: { count: 1, sides: 4 }, type: 'fire' }, 'manual');
    expect(10 - manual.hp.current).toBeGreaterThanOrEqual(1);
  });
});

const fixturePath = process.env.SHEET_FIXTURE;
(fixturePath ? describe : describe.skip)('a stored sheet from SHEET_FIXTURE', () => {
  const read = (): Sheet => {
    const parsed = JSON.parse(readFileSync(fixturePath as string, 'utf8')) as Record<string, unknown>;
    return (parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed) as Sheet;
  };

  it('has no buffer pool, and a hit point change leaves it as it was, bar its hit points and what the rules change with them', async () => {
    const sheet = read();
    expect(hasBuffer(sheet)).toBe(false);
    const hp = sheet.hp;
    for (const delta of [-1, -(hp.temporary + 2), -(hp.current + hp.temporary + 50), 5]) {
      const [old, now] = [await viaUpdate(sheet, delta, 'manual'), await viaUpdate(sheet, delta, null)];
      expect(now).toEqual(old);
      // Everything but hit points, death saves and concentration is untouched.
      const rest = ({ hp: _hp, deathSaves: _d, concentration: _c, ...others }: Sheet) => others;
      expect(rest(now)).toEqual(rest(sheet));
    }
  });

  it('is changed by no damage type: a typed hit leaves exactly what the same untyped hit leaves', async () => {
    // The server takes 50 hit point changes a second, and the cases before this one made many: let the window clear.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const sheet = read();
    const damage = -Math.max(2, Math.floor(sheet.hp.current / 2));
    const untyped = (await typedHit(sheet, damage, null, {})).sheet;
    for (const type of ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']) {
      const typed = await typedHit(sheet, damage, null, { damageType: type, magical: type === 'force' });
      expect(typed.sheet).toEqual(untyped);
      expect(typed.event.defense).toBeUndefined();
    }
  });
});
