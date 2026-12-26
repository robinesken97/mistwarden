// Added for Mistwarden on 2026-12-14.
/**
 * Control an effect hands over (services/effectControl.ts): Dominate Person
 * on a Bandit Captain, given to Odo.
 *
 * - The GM's `effect.apply` with `control` sets the token's controller and
 *   keeps who had it; ending the effect gives it back, unless the GM has
 *   handed the token to someone else since.
 * - `effect.giveBack` from the controller ends the control alone; anyone
 *   else is refused, and so is a player's `control`.
 * - The control's own rounds run out on the effect's clock, mid-fight.
 * - With `endsOnDamage`, a hit owes the effect's save, and a success ends it.
 * - `effects.state` tells the controller they hold it and may give it back.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { takeControl } from '../../services/effectControl';
import { clearState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let odoId: string;
let ilseId: string;
let campaignId: string;
let mapId: string;
let heroId: string;
let wardenId: string;
const open: ClientSocket[] = [];
let gm: ClientSocket;
let odo: ClientSocket;
let ilse: ClientSocket;

type Answer = { ok: boolean; error?: string; applied?: string[]; pending?: string[] };
type View = { id: string; control?: { controlledBy: string | null; remainingRounds: number | null; endsOnDamage: boolean; returnsTo?: string | null }; canGiveBack?: true };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const dominate = (extra: Record<string, unknown> = {}) => ({
  name: 'Dominate Person', source: { kind: 'spell', name: 'Dominate Person' }, duration: { rounds: 10 },
  modifiers: [{ kind: 'condition', condition: 'charmed' }], ...extra,
});
const controller = async (tokenId = 'captain') => {
  const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; controlledBy: string | null }>;
  return tokens.find((t) => t.id === tokenId)!.controlledBy;
};
const setController = async (controlledBy: string | null, tokenId = 'captain') => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<Record<string, unknown>>).map((t) => (t.id === tokenId ? { ...t, controlledBy } : t))) } });
};
const apply = async (control: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'captain' }], effect: dominate(), control, ...extra });
  expect(answer).toMatchObject({ ok: true });
  await sleep(200);
  return answer.applied![0];
};
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'odo', 'ilse'].map((name) => createTestUser({ email: `control-${name}-${runId}@test.mistwarden.local`, displayName: `Control ${name}` })));
  [gmId, odoId, ilseId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Control ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  heroId = (await prisma.character.create({ data: { userId: ilseId, campaignId, name: 'Ilse', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Ilse', hp: { current: 27, maximum: 27, temporary: 0 } }) } })).id;
  // A sheet the GM keeps (an NPC), with a token bound to it.
  wardenId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Warden sheet', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Warden sheet', hp: { current: 30, maximum: 30, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [wardenId] },
    { userId: odoId, campaignId, role: 'PLAYER', characterIds: [] },
    { userId: ilseId, campaignId, role: 'PLAYER', characterIds: [heroId] },
  ] });
  const tok = (id: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
    conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
  });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([
      tok('captain', { hp: { current: 65, max: 65, temp: 0 }, statBlock: { savingThrows: { wis: 0 }, actions: [{ name: 'Scimitar', description: 'Melee Weapon Attack.' }] } }),
      tok('caster'),
      tok('hero', { characterId: heroId, controlledBy: ilseId, type: 'player' }),
      tok('warden', { characterId: wardenId }),
    ]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  odo = await server.connectAndAuth(await server.loginAs(odoId), campaignId);
  ilse = await server.connectAndAuth(await server.loginAs(ilseId), campaignId);
  open.push(gm, odo, ilse);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  await setController(null);
  await setController(ilseId, 'hero');
  await setController(null, 'warden');
  clearState(campaignId);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, odoId, ilseId] } } });
});

describe('taking and giving back control', () => {
  it('leaves the token to the DM where the one named stopped playing before it came into force', async () => {
    await setController(ilseId);
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'captain', appliedById: gmId, effect: toJson(dominate()), control: { controlledBy: odoId, endsOnDamage: false } } });
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: odoId, campaignId } }, data: { role: 'SPECTATOR' } });
    try {
      await takeControl(campaignId, [id]);
      expect(await controller()).toBeNull();
      expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).control).toEqual({ controlledBy: null, returnsTo: ilseId, endsOnDamage: false, held: true });
    } finally {
      await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: odoId, campaignId } }, data: { role: 'PLAYER' } });
    }
    // It goes back as any other does.
    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    await sleep(200);
    expect(await controller()).toBe(ilseId);
  });

  it('hands the token to the controller, and back to whoever had it when the effect ends', async () => {
    await setController(ilseId);
    const state = waitForEvent<{ effects: View[] }>(odo, 'effects.state');
    const id = await apply({ controlledBy: odoId, endsOnDamage: true });
    expect(await controller()).toBe(odoId);
    const row = await prisma.activeEffect.findUniqueOrThrow({ where: { id } });
    expect(row.control).toEqual({ controlledBy: odoId, returnsTo: ilseId, endsOnDamage: true, held: true });
    // Odo is told he holds it and may give it back; never who it returns to.
    const seen = (await state).effects.find((e) => e.id === id);
    expect(seen).toMatchObject({ control: { controlledBy: odoId, remainingRounds: null, endsOnDamage: true }, canGiveBack: true });
    expect(seen?.control).not.toHaveProperty('returnsTo');

    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    await sleep(200);
    expect(await controller()).toBe(ilseId);
  });

  it('returns to the one the DM names, and leaves a token the DM has handed to someone else since', async () => {
    const id = await apply({ controlledBy: odoId, returnsTo: ilseId });
    expect(await controller()).toBe(odoId);
    await setController(null); // the DM takes it by hand
    expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
    await sleep(200);
    expect(await controller()).toBeNull();
  });

  it('effect.giveBack: the controller ends the control alone, the effect stays; anyone else is refused', async () => {
    const id = await apply({ controlledBy: odoId, returnsTo: null });
    expect(await call(ilse, 'effect.giveBack', { id })).toMatchObject({ ok: false });
    expect(await call(odo, 'effect.giveBack', { id })).toMatchObject({ ok: true });
    await sleep(200);
    expect(await controller()).toBeNull();
    const row = await prisma.activeEffect.findUniqueOrThrow({ where: { id } });
    expect(row.control).toBeNull();
    expect(row.setConditions).toEqual(['charmed']);
    expect(await call(odo, 'effect.giveBack', { id })).toMatchObject({ ok: false });
  });

  it('refuses control from a player, to a non-member, and on a creature already controlled', async () => {
    expect(await call(odo, 'effect.apply', { targets: [{ tokenId: 'captain' }], effect: dominate(), control: { controlledBy: odoId } })).toMatchObject({ ok: false });
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: 'captain' }], effect: dominate(), control: { controlledBy: randomUUID() } })).toMatchObject({ ok: false });
    await apply({ controlledBy: odoId });
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: 'captain' }], effect: dominate(), control: { controlledBy: ilseId } })).toMatchObject({ ok: false });
    expect(await controller()).toBe(odoId);
  });

  it('the same spell again without control, or accepted from a proposal, is refused while someone holds the creature', async () => {
    const cast = { targets: [{ tokenId: 'captain' }], effect: dominate(), sourceCharacterId: heroId };
    const first = (await call(gm, 'effect.apply', { ...cast, control: { controlledBy: odoId } })).applied![0];
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { createdAt: new Date(Date.now() - 60_000) } });
    const refused = { ok: false, error: 'An effect already controls that creature. End it or give it back first.' };
    expect(await call(gm, 'effect.apply', cast)).toMatchObject(refused);
    // Ilse proposes it from her own character: held for the DM, whose accept is refused, and it still waits.
    const [proposal] = (await call(ilse, 'effect.apply', cast)).pending!;
    expect(await call(gm, 'effect.accept', { id: proposal })).toMatchObject(refused);
    expect(await controller()).toBe(odoId);
    expect((await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } })).map((r) => [r.id, r.pending])).toEqual([[first, false], [proposal, true]]);
    // Given back, the spell can be cast again.
    expect(await call(odo, 'effect.giveBack', { id: first })).toMatchObject({ ok: true });
    expect(await call(gm, 'effect.accept', { id: proposal })).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);
  });

  it('a row that sets no condition gives the creature back when it ends by itself', async () => {
    await apply({ controlledBy: odoId }, { effect: dominate({ modifiers: [] }) });
    expect(await controller()).toBe(odoId);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true }); // its ten rounds run out
    await sleep(300);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
    expect(await controller()).toBeNull();
  });

  it('a character: every token bound to it changes hands, and goes back to its owner', async () => {
    const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'hero' }], effect: dominate(), control: { controlledBy: odoId } });
    expect(answer.ok).toBe(true);
    await sleep(200);
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id: answer.applied![0] } })).targetCharacterId).toBe(heroId);
    expect(await controller('hero')).toBe(odoId);
    expect(await call(gm, 'effect.end', { id: answer.applied![0] })).toMatchObject({ ok: true });
    await sleep(200);
    expect(await controller('hero')).toBe(ilseId);
  });
});

describe('control of an NPC sheet\'s token by an effect', () => {
  const controlled = (socket: ClientSocket) => waitForEvent<{ action?: string; characterId?: string }>(socket, 'roster.updated', 1500);

  it('tells the new controller to refetch the sheets, and the one who loses it when it ends, as the GM setting control does', async () => {
    const taken = controlled(odo);
    const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'warden' }], effect: dominate(), control: { controlledBy: odoId } });
    expect(answer.ok).toBe(true);
    expect(await taken).toMatchObject({ action: 'character.controlled', characterId: wardenId });
    expect(await controller('warden')).toBe(odoId);

    // Ilse controls nothing of it and is told nothing.
    const quiet = controlled(ilse).then(() => true, () => false);
    const released = controlled(odo);
    expect(await call(gm, 'effect.end', { id: answer.applied![0] })).toMatchObject({ ok: true });
    expect(await released).toMatchObject({ action: 'character.controlled', characterId: wardenId });
    expect(await quiet).toBe(false);
    expect(await controller('warden')).toBe(null);
  });
});

describe('the control clock', () => {
  it('counts the control rounds on the effect\'s clock and ends the control at once, leaving the effect', async () => {
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('caster'), combatant('captain')] });
    const id = await apply({ controlledBy: odoId, rounds: 1 }, { clockTokenId: 'caster' });
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).controlRounds).toBe(1);
    gm.emit('initiative.start'); // the caster's turn starts: the control's last round is over
    await sleep(400);
    expect(await controller()).toBeNull();
    const row = await prisma.activeEffect.findUniqueOrThrow({ where: { id } });
    expect(row.control).toBeNull();
    expect(row.remainingRounds).toBe(9);
  });

  it('time.pass counts ten control rounds a minute', async () => {
    const id = await apply({ controlledBy: odoId, rounds: 15 }, { effect: dominate({ duration: { until: 'manual' } }) });
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true });
    await sleep(200);
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).controlRounds).toBe(5);
    expect(await controller()).toBe(odoId);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true });
    await sleep(200);
    expect(await controller()).toBeNull();
  });

  it('with the round clock by hand, counts the control rounds to 0 and leaves the control', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
    try {
      const id = await apply({ controlledBy: odoId, rounds: 5 }, { effect: dominate({ duration: { until: 'manual' } }) });
      expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true });
      await sleep(200);
      expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).controlRounds).toBe(0);
      expect(await controller()).toBe(odoId);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    }
  });

  it('with the round clock by hand, tells the DM once that the control\'s time is over', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
    const told: Array<{ effectId: string; text: string }> = [];
    const on = (payload: { effectId: string; text: string }) => { told.push(payload); };
    gm.on('effect.hook', on);
    try {
      const id = await apply({ controlledBy: odoId, rounds: 5 }, { effect: dominate({ duration: { until: 'manual' } }) });
      for (let i = 0; i < 2; i++) expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true });
      await sleep(300);
      expect(told).toMatchObject([{ effectId: id, text: 'Dominate Person: its control\'s time is over. Give back on the creature\'s card ends the control.' }]);
    } finally {
      gm.off('effect.hook', on);
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    }
  });

  it('a rest counts as long as the campaign\'s rest variant says', async () => {
    const rounds = async (restVariant: string, rest: string, given: number) => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { restVariant } } });
      const id = await apply({ controlledBy: odoId, rounds: given }, { effect: dominate({ duration: { until: 'manual' } }) });
      expect(await call(gm, 'time.pass', { rest })).toMatchObject({ ok: true });
      await sleep(200);
      const left = (await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).controlRounds;
      await call(gm, 'effect.end', { id });
      await sleep(200);
      return left;
    };
    try {
      // Five minutes are 50 rounds; seven days are more than any control lasts, eight hours are not.
      expect(await rounds('epic', 'short', 60)).toBe(10);
      expect(await rounds('gritty', 'long', 14400)).toBeNull();
      expect(await rounds('gritty', 'short', 14400)).toBe(9600);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    }
  });
});

describe('ends on damage', () => {
  // A save that cannot fail: DC -100.
  const sure = { hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: -100 }, onSuccess: 'end' } }] };

  it('a hit owes the save; in auto a success ends the effect and gives the creature back', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'captain' }], effect: dominate(sure), control: { controlledBy: odoId, endsOnDamage: true } });
    expect(answer.ok).toBe(true);
    await sleep(200);
    expect(await controller()).toBe(odoId);
    const told = waitForEvent<{ text: string }>(gm, 'effect.hook');
    expect(await call(gm, 'token.damage', { mapId, tokenId: 'captain', parts: [{ amount: 5, type: 'fire' }] })).toMatchObject({ ok: true });
    expect((await told).text).toMatch(/^Dominate Person: Wisdom saving throw, DC -100: -?\d+, a success\. It ends\.$/);
    await sleep(300);
    expect(await prisma.activeEffect.findUnique({ where: { id: answer.applied![0] } })).toBeNull();
    expect(await controller()).toBeNull();
  });

  it('suggest (the default): the save is rolled and said, and ending it is left to the DM', async () => {
    const id = await apply({ controlledBy: odoId, endsOnDamage: true }, { effect: dominate(sure) });
    const told = waitForEvent<{ text: string }>(gm, 'effect.hook');
    expect(await call(gm, 'token.damage', { mapId, tokenId: 'captain', parts: [{ amount: 5, type: 'fire' }] })).toMatchObject({ ok: true });
    expect((await told).text).toMatch(/a success: the DM may end it\.$/);
    await sleep(200);
    expect(await prisma.activeEffect.findUnique({ where: { id } })).not.toBeNull();
    expect(await controller()).toBe(odoId);
  });

  it('a character hit through character.hp.update owes it, and a success gives the tokens back', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const answer = await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: dominate(sure), control: { controlledBy: odoId, endsOnDamage: true } });
    expect(answer.ok).toBe(true);
    await sleep(200);
    expect(await controller('hero')).toBe(odoId);
    const told = waitForEvent<{ text: string }>(gm, 'effect.hook');
    gm.emit('character.hp.update', { characterId: heroId, delta: -3 });
    expect((await told).text).toMatch(/a success\. It ends\.$/);
    await sleep(300);
    expect(await prisma.activeEffect.findUnique({ where: { id: answer.applied![0] } })).toBeNull();
    expect(await controller('hero')).toBe(ilseId);
  });

  it('hit points the DM lowers on the token by hand owe it too', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const id = await apply({ controlledBy: odoId, endsOnDamage: true }, { effect: dominate(sure) });
    const dm = request.agent(createTestApp());
    expect((await dm.post('/api/auth/login').send({ email: `control-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const res = await dm.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/captain`).send({ hp: { current: 50, max: 65, temp: 0 } });
    expect(res.status).toBe(200);
    await sleep(400);
    expect(await prisma.activeEffect.findUnique({ where: { id } })).toBeNull();
    expect(await controller()).toBeNull();
  });

  it('owes nothing without endsOnDamage', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const id = await apply({ controlledBy: odoId }, { effect: dominate(sure) });
    expect(await call(gm, 'token.damage', { mapId, tokenId: 'captain', parts: [{ amount: 5, type: 'fire' }] })).toMatchObject({ ok: true });
    await sleep(300);
    expect(await prisma.activeEffect.findUnique({ where: { id } })).not.toBeNull();
    expect(await controller()).toBe(odoId);
  });
});
