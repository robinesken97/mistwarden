// Added for Mistwarden on 2026-12-25.
/**
 * What the server says a hit is of, for modifiers that ask (rules/effects/res.ts, rules/fifthEdition.ts rerollsFor):
 *
 * - a resistance to damage from spells holds against a spell's save and a spell's area, and against neither a creature's own
 *   action, an area of no spell, nor damage typed by hand that names no spell;
 * - a damage reroll for one type rolls again the dice of that part of the roll alone;
 * - a DM's spell of several effects (`spell` mapping) is stored, and a cast that names none leaves the choice to the DM.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { cleanupUsers, createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { rollForMember } from '../../services/dice';
import { zoneDamage } from '../../services/areaZones';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string };
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gm: ClientSocket;
let gmId: string, campaignId: string, mapId: string, heroId: string;
const events: CombatEvent[] = [];

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const hero = (features: Extra[] = []) => ({
  characterName: 'Vela', classes: [{ name: 'Fighter', level: 3 }], level: 3, proficiencyBonus: 2, hp: { current: 40, maximum: 40, temporary: 0 }, conditions: [], featuresAndTraits: features, inventory: [],
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(10), wisdom: stat(10), charisma: stat(10) },
});
const WARD = { name: 'Test Ward', description: '', effects: [{ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance', fromSpells: true }] }] };
const store = (data: Extra) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(data) } });
const hp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as { hp: { current: number } }).hp.current;
const call = (event: string, payload: unknown) => gm.timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
async function eventually<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  gmId = (await createTestUser({ email: `reach-gm-${runId}@test.mistwarden.local` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Reach ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', automation: { effects: 'auto', attackDamage: 'auto' } } })).id;
  heroId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Vela', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [heroId] } });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, annotations: [], tokens: toJson([tok('hero', 1, { characterId: heroId, type: 'player' }), tok('mage', 4, { disposition: 'hostile' })]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => { events.push(e); });
});

beforeEach(async () => {
  clearState(campaignId);
  events.length = 0;
  await store(hero([WARD]));
});

afterAll(async () => {
  gm?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.featureMapping.deleteMany({ where: { name: { startsWith: `test ${runId}` } } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId]);
});

describe('a resistance to damage from spells', () => {
  /** A save nobody makes against 10 fire. */
  const save = async (more: Extra) => {
    const asked = await call('combat.request', { kind: 'save', mapId, actorTokenId: 'mage', targetTokenIds: ['hero'], ability: 'dex', dc: 40, damage: { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'fire' }] }, ...more });
    expect(asked).toMatchObject({ ok: true });
    await eventually(() => events.filter((e) => e.id === asked.eventId).at(-1), (e) => e?.stage === 'applied');
    return 40 - await hp();
  };

  it('halves a spell\'s save and not a creature\'s own fire', async () => {
    expect(await save({ spell: { name: 'Test Blaze', slotLevel: 3 } })).toBe(5);
    await store(hero([WARD]));
    expect(await save({})).toBe(10);
  });

  it('halves a spell area\'s damage and not that of an area of no spell', async () => {
    const spell = await prisma.spellTemplate.create({ data: { campaignId, name: 'Test Blaze', level: 3, school: 'Evocation', classes: [], description: '', source: 'custom' } as never });
    const dealt = async (spellId: string | null) => {
      await store(hero([WARD]));
      const area = await prisma.mapArea.create({ data: { mapId, shape: 'sphere', anchorX: 75, anchorY: 75, angle: 0, sizeFt: 20, exact: true, label: 'Test Blaze', spellId, damage: '10', damageType: 'fire' } as never });
      await zoneDamage(server.io, campaignId, area, { targetCharacterId: heroId, targetTokenId: null, hidden: false, effect: {} }, tok('hero', 1, { characterId: heroId }) as never, undefined, 'enter', 'auto');
      return 40 - await hp();
    };
    expect([await dealt(spell.id), await dealt(null)]).toEqual([5, 10]);
    await prisma.spellTemplate.delete({ where: { id: spell.id } });
  });

  it('holds against damage by hand only where the sender names a spell', async () => {
    const typed = async (more: Extra) => {
      await store(hero([WARD]));
      gm.emit('character.hp.update', { characterId: heroId, delta: -10, damageType: 'fire', magical: true, ...more });
      return 40 - await eventually(hp, (now) => now < 40);
    };
    expect([await typed({ spell: true }), await typed({})]).toEqual([5, 10]);
  });
});

it('a damage reroll for fire rolls again the fire dice of a roll alone', async () => {
  await store(hero([{ name: 'Test Ember', description: '', reroll: { type: 'reroll', on: ['damage'], atMost: 1, damageType: 'fire' } }]));
  const roll = async (damageParts?: unknown) => {
    // Every die shows its lowest.
    const done = await rollForMember(server.io, { campaignId, userId: gmId, role: 'GM' }, { expression: '2d6+2d6', kind: 'damage', purpose: 'Test Damage', characterId: heroId, ...(damageParts !== undefined && { damageParts }) }, undefined, () => 0);
    if (!done.ok) throw new Error(done.error);
    return (done.roll.breakdown as unknown as { rolls: Array<{ rerolls?: Array<{ reason: string }> }> }).rolls.map((r) => r.rerolls?.length ?? 0);
  };
  expect(await roll([{ expression: '2d6', type: 'cold' }, { expression: '2d6', type: 'fire' }])).toEqual([0, 2]);
  expect(await roll()).toEqual([0, 0]);
});

it('a DM\'s spell of several effects leaves which one to the DM, and one of one effect is proposed as before', async () => {
  const name = `test ${runId} hex`;
  const effect = (n: string) => ({ name: n, source: { kind: 'spell', name }, modifiers: [{ kind: 'condition', condition: 'poisoned' }], tone: 'harmful', duration: { rounds: 10 } });
  const map = (effects: unknown[]) => prisma.featureMapping.upsert({
    where: { kind_owner_name: { kind: 'spell', owner: '*', name } }, create: { kind: 'spell', owner: '*', name, mapping: toJson({ effects }) }, update: { mapping: toJson({ effects }) },
  });
  const failed = async () => {
    const asked = await call('combat.request', { kind: 'save', mapId, actorTokenId: 'mage', targetTokenIds: ['hero'], ability: 'con', dc: 40, spell: { name, slotLevel: 1 } });
    expect(asked).toMatchObject({ ok: true });
    const done = await eventually(() => events.filter((e) => e.id === asked.eventId).at(-1), (e) => e?.stage === 'applied');
    expect(done!.targets[0].outcome).toBe('fail');
    return done!.targets[0].consequences?.map((c) => c.kind) ?? [];
  };
  await map([effect('Hex A'), effect('Hex B')]);
  expect(await failed()).toEqual([]);
  await map([effect('Hex A')]);
  expect(await failed()).toEqual(['condition']);
});
