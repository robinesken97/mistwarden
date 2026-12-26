// Added for Mistwarden on 2026-12-12.
/**
 * What a concentration holds (services/effects.ts endConcentration): a failed
 * Constitution save ends the sheet's concentration and, in the same
 * transaction, every effect it held on every character and token, and nothing
 * else. In the campaign's suggest mode the owner decides, so nothing ends;
 * a passed save ends nothing.
 *
 * The other way round (services/areaConcentration.ts endConcentrationOfEffects):
 * the last effect a spell held ends, by hand or otherwise, and the caster's
 * concentration on that cast ends with it where the effect is the whole spell
 * (srdSpells.ts effectIsWholeSpell) or the spell itself is over; a spell that
 * still holds another creature or an area, and a newer cast are left alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { endConcentrationOf } from '../../services/concentration';
import { takeOffCondition } from '../../services/effectConditions';
import { onTurnChange } from '../../services/effectClock';
import { getSocketInstance } from '../utils';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let campaignId: string;
let caster: string;
let ally: string;
let mapId: string;
let gm: ClientSocket;
let owner: ClientSocket;

type Answer = { ok: boolean; applied?: string[] };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const bless = (name: string) => ({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] });
const sheet = (dc: number) => toJson({
  characterName: 'Caster', hp: { current: 10, maximum: 10, temporary: 0 },
  concentration: { spell: 'Bless', pendingSaves: [{ dc, damage: dc * 2 }] },
});
const setUp = async (dc: number, mode: 'auto' | 'suggest') => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: mode } } });
  await prisma.character.update({ where: { id: caster }, data: { data: sheet(dc) } });
  // One concentration across a character and a token, an effect that is not held by it, and another caster's.
  const held = [
    ...(await call(gm, 'effect.apply', { targets: [{ characterId: ally }, { tokenId: 'gob' }], effect: bless('Bless'), sourceCharacterId: caster, concentration: true })).applied!,
  ];
  const free = (await call(gm, 'effect.apply', { targets: [{ characterId: ally }], effect: bless('Mage Armor'), sourceCharacterId: caster })).applied![0];
  const other = (await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: bless('Bane'), sourceCharacterId: ally, concentration: true })).applied![0];
  return { held, free, other };
};
const remaining = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, select: { id: true } })).map((r) => r.id).sort();
const storedSpell = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data as { concentration: { spell: string } | null }).concentration?.spell ?? null;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'owner'].map((name) =>
    prisma.user.create({ data: { email: `conc-fx-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Conc ${name}` } })));
  [gmId, ownerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Conc effects ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  caster = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Caster', gameSystem: 'FIFTH_EDITION', data: sheet(10) } })).id;
  ally = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Ally', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Ally', hp: { current: 9, maximum: 9, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [ally] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [caster] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([{ id: 'gob', name: 'Goblin', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc' }]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
});

afterAll(async () => {
  gm?.disconnect();
  owner?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId] } } });
});

it('a failed save ends the concentration and every effect it held, on characters and tokens, and no other', async () => {
  const { held, free, other } = await setUp(99, 'auto');
  expect(held).toHaveLength(2);
  const state = waitForEvent<{ effects: Array<{ id: string }> }>(gm, 'effects.state');
  const result = waitForEvent<{ passed: boolean; ended: boolean }>(owner, 'concentration.result');
  owner.emit('concentration.roll', { characterId: caster });
  expect(await result).toMatchObject({ passed: false, ended: true });
  expect((await state).effects.map((e) => e.id).sort()).toEqual([free, other].sort());
  expect(await remaining()).toEqual([free, other].sort());
  expect(await storedSpell()).toBeNull();
});

it('a passed save ends nothing', async () => {
  const { held, free, other } = await setUp(1, 'auto');
  const result = waitForEvent<{ passed: boolean }>(owner, 'concentration.result');
  owner.emit('concentration.roll', { characterId: caster });
  expect((await result).passed).toBe(true);
  expect(await remaining()).toEqual([...held, free, other].sort());
  expect(await storedSpell()).toBe('Bless');
});

it('in suggest mode a failed save leaves the owner to decide: nothing ends', async () => {
  const { held, free, other } = await setUp(99, 'suggest');
  const result = waitForEvent<{ passed: boolean; ended: boolean }>(owner, 'concentration.result');
  owner.emit('concentration.roll', { characterId: caster });
  expect(await result).toMatchObject({ passed: false, ended: false });
  expect(await remaining()).toEqual([...held, free, other].sort());
  expect(await storedSpell()).toBe('Bless');
});

describe('the last effect of the spell ends', () => {
  const at = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
  const concentrateOn = (spell: string, startedAt = at(), who = caster) => prisma.character.update({ where: { id: who }, data: { data: toJson({
    characterName: 'Caster', hp: { current: 10, maximum: 10, temporary: 0 }, concentration: { spell, startedAt },
  }) } });
  const spellOf = async (who: string) => ((await prisma.character.findUniqueOrThrow({ where: { id: who } })).data as { concentration?: { spell: string } | null }).concentration?.spell ?? null;
  const row = async (extra: object = {}, effect: object = bless('Bless')) => (await prisma.activeEffect.create({ data: {
    campaignId, targetTokenId: 'gob', sourceCharacterId: caster, concentrationOf: caster, effect: toJson(effect), ...extra,
  } })).id;
  const end = (socket: ClientSocket, id: string) => call(socket, 'effect.end', { id });
  /** What a socket hears of sheets and effects while `act` runs; a round trip of its own closes the window. */
  const heard = async (socket: ClientSocket, act: () => Promise<unknown>) => {
    const events: Array<[string, unknown]> = [];
    const listen = (event: string, payload: unknown) => { events.push([event, payload]); };
    socket.onAny(listen);
    await act();
    await call(socket, 'effect.end', { id: randomUUID() });
    socket.offAny(listen);
    return events;
  };

  beforeEach(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { map: { campaignId } } });
    await concentrateOn('Bless');
  });

  it.each([['the caster', () => owner], ['the GM', () => gm]])('ended by hand by %s: the concentration ends, and the sheet is sent', async (_who, socket) => {
    const id = await row();
    const updated = waitForEvent<{ characterId: string }>(owner, 'character.updated');
    expect(await end(socket(), id)).toMatchObject({ ok: true });
    expect(await storedSpell()).toBeNull();
    expect(await updated).toMatchObject({ characterId: caster });
  });

  it('while another creature still has it, it stays; a proposal still waiting counts', async () => {
    const [one, two, three] = [await row(), await row({ targetTokenId: null, targetCharacterId: ally }), await row({ targetTokenId: 'gob2', pending: true })];
    await end(owner, one);
    expect(await storedSpell()).toBe('Bless');
    expect(await remaining()).toEqual([two, three].sort());
    await prisma.activeEffect.delete({ where: { id: three } });
    await end(owner, two);
    expect(await storedSpell()).toBeNull();
  });

  it('while an area of the spell still lies, it stays', async () => {
    await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'circle', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 20, exact: true, label: 'Bless', concentrationOf: caster } });
    await end(owner, await row());
    expect(await storedSpell()).toBe('Bless');
    expect(await prisma.mapArea.count({ where: { mapId } })).toBe(1);
  });

  const spell = (name: string, rounds?: number) => ({ ...bless(name), ...(rounds && { duration: { rounds } }) });
  const clock = (name: string, rounds: number) => row({ remainingRounds: rounds }, spell(name, rounds));
  const pass = (minutes: number) => call(gm, 'time.pass', { minutes });

  it.each([
    ['Web, with its area held by nobody', 'Web', true],
    ['Web, with no area', 'Web', false],
    ['Hunter\'s Mark, whose mark can move', 'Hunter\'s Mark', false],
    ['Branding Smite, which still holds the creature it hit', 'Branding Smite', false],
    ['Heat Metal, whose table row is no concentration', 'Heat Metal', false],
    ['Eyebite, which the table lacks', 'Eyebite', false],
  ])('%s: the spell goes on without the effect, and the concentration stays', async (_what, name, area) => {
    if (area) await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'square', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 20, exact: true, label: name, concentrationOf: null } });
    await concentrateOn(name);
    await end(owner, await row({}, spell(name)));
    expect(await remaining()).toEqual([]);
    expect(await storedSpell()).toBe(name);
  });

  it.each(['Heat Metal', 'Bless'])('%s for one round out of its minute: the round run out, the concentration stays', async (name) => {
    await prisma.spellTemplate.create({ data: { campaignId, name: 'Heat Metal', level: 2, school: 'Transmutation', duration: 'Concentration, up to 1 minute', concentration: true, description: '' } });
    try {
      await concentrateOn(name);
      const applied = await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: { ...spell(name, 1), concentration: true }, sourceCharacterId: caster, concentration: true });
      expect(applied.ok).toBe(true);
      await onTurnChange(getSocketInstance(), campaignId, { prev: null, next: null, roundWrapped: true });
      expect(await remaining()).toEqual([]);
      expect(await storedSpell()).toBe(name);
      // The whole minute: the spell is over, whatever it is.
      await clock(name, 10);
      expect(await pass(1)).toMatchObject({ ok: true });
      expect(await storedSpell()).toBeNull();
    } finally {
      await prisma.spellTemplate.deleteMany({ where: { campaignId } });
    }
  });

  it.each([['Web', 600], ['Hunter\'s Mark', 600], ['Branding Smite', 10]] as const)('%s: its full duration run out, or dispelled, it ends', async (name, rounds) => {
    await concentrateOn(name);
    await clock(name, rounds);
    expect(await pass(rounds / 10)).toMatchObject({ ok: true });
    expect(await storedSpell()).toBeNull();
    await concentrateOn(name);
    expect(await call(gm, 'effect.dispel', { id: await row({}, spell(name)), slotLevel: 3, spellLevel: 1 })).toMatchObject({ ok: true, ended: true });
    expect(await storedSpell()).toBeNull();
  });

  it('a spell of an unknown duration: its rounds run out leave the concentration, a long rest ends it', async () => {
    await concentrateOn('Eyebite');
    await clock('Eyebite', 10);
    await pass(1);
    expect(await remaining()).toEqual([]);
    expect(await storedSpell()).toBe('Eyebite');
    await row({}, spell('Eyebite'));
    expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true });
    expect(await storedSpell()).toBeNull();
  });

  it('another spell, or a newer cast of the same one, is not touched', async () => {
    const old = await row({ createdAt: new Date(Date.now() - 600_000) });
    await concentrateOn('Bane');
    await end(owner, old);
    expect(await storedSpell()).toBe('Bane');
    const older = await row({ createdAt: new Date(Date.now() - 600_000) });
    await concentrateOn('Bless');
    await end(owner, older);
    expect(await storedSpell()).toBe('Bless');
  });

  it('the two last effects ended at once: once, no error', async () => {
    const ids = [await row(), await row({ targetTokenId: null, targetCharacterId: ally })];
    const sent = await heard(owner, async () => {
      expect(await Promise.all([end(owner, ids[0]), end(gm, ids[1])])).toEqual([{ ok: true }, { ok: true }]);
    });
    expect(await storedSpell()).toBeNull();
    expect(sent.filter(([event]) => event === 'character.updated')).toHaveLength(1);
    expect(sent.filter(([event]) => event === 'error')).toEqual([]);
  });

  it('ended from the sheet and by the effect at once: once, no error', async () => {
    const id = await row();
    const [answer, fromSheet] = await Promise.all([end(gm, id), endConcentrationOf(campaignId, { characterId: caster }, (data) => !!(data as { concentration?: unknown }).concentration)]);
    expect(answer.ok || (answer as { error?: string }).error === 'Effect not found').toBe(true);
    expect(fromSheet.character.id).toBe(caster);
    expect(await storedSpell()).toBeNull();
    expect(await remaining()).toEqual([]);
  });

  it('declined while it waited: the spell was cast, the concentration stays', async () => {
    await end(gm, await row({ pending: true }));
    expect(await remaining()).toEqual([]);
    expect(await storedSpell()).toBe('Bless');
  });

  it('its rounds run out, dispelled, or stood up from: the concentration ends', async () => {
    await clock('Bless', 10);
    expect(await pass(1)).toMatchObject({ ok: true });
    expect(await storedSpell()).toBeNull();

    await concentrateOn('Bless');
    expect(await call(gm, 'effect.dispel', { id: await row(), slotLevel: 3, spellLevel: 1 })).toMatchObject({ ok: true, ended: true });
    expect(await storedSpell()).toBeNull();

    await concentrateOn('Hideous Laughter');
    const prone = await row({}, { name: 'Hideous Laughter', source: { kind: 'spell', name: 'Hideous Laughter' }, modifiers: [{ kind: 'condition', condition: 'prone' }] });
    expect(await takeOffCondition(campaignId, { characterId: null, tokenId: 'gob' }, 'prone')).toEqual([prone]);
    expect(await storedSpell()).toBeNull();
  });

  it('the same spell put on again by the caster: it goes on', async () => {
    const cast = () => call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: { ...bless('Bless'), duration: { rounds: 10 }, concentration: true }, sourceCharacterId: caster, concentration: true });
    const [first] = (await cast()).applied!;
    // Past the window in which the same request counts as one sent twice.
    await prisma.activeEffect.update({ where: { id: first }, data: { createdAt: new Date(Date.now() - 10_000) } });
    const [second] = (await cast()).applied!;
    expect(first).not.toBe(second);
    expect(await remaining()).toEqual([second]);
    expect(await storedSpell()).toBe('Bless');
  });

  it('a hidden effect on a player\'s spell: the player hears nothing of its end, and the sheet stays as it is', async () => {
    const id = await row({ hidden: true });
    const sent = await heard(owner, () => end(gm, id));
    expect(sent.filter(([event]) => event === 'character.updated')).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain(id);
    expect(await storedSpell()).toBe('Bless');
  });

  it('a creature of the GM\'s: its concentration ends, and no player hears of it', async () => {
    await prisma.character.update({ where: { id: ally }, data: { npc: true } });
    await concentrateOn('Bane', at(), ally);
    const id = await row({ sourceCharacterId: ally, concentrationOf: ally, hidden: true }, bless('Bane'));
    const sent = await heard(owner, () => end(gm, id));
    expect(await spellOf(ally)).toBeNull();
    expect(sent.filter(([event]) => event === 'character.updated')).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain(ally);
  });

  it.each([
    ['is a player\'s own', () => ownerId, null],
    ['has a token a player controls', () => gmId, () => ownerId],
  ] as const)('a hidden effect of a creature whose sheet %s: that player hears nothing, and the sheet stays', async (_what, sheetOwner, controller) => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.character.update({ where: { id: ally }, data: { npc: true, userId: sheetOwner() } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...(tokens as object[]), { ...(tokens as object[])[0], id: 'ally', characterId: ally, controlledBy: controller?.() ?? null }]) } });
    try {
      await concentrateOn('Bane', at(), ally);
      const id = await row({ sourceCharacterId: ally, concentrationOf: ally, hidden: true }, bless('Bane'));
      const sent = await heard(owner, () => end(gm, id));
      expect(sent.filter(([event]) => event === 'character.updated')).toEqual([]);
      expect(await spellOf(ally)).toBe('Bane');
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
      await prisma.character.update({ where: { id: ally }, data: { userId: gmId } });
    }
  });
});
