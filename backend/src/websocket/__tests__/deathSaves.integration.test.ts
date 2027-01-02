/**
 * Death saves at the table (Mistwarden, 2026-12-12).
 *
 * - `character.hp.update` applies the death save rules to a 5E character as
 *   the campaign's `deathSaves` mode says: stored in auto, proposed in
 *   suggest, untouched in manual.
 * - `deathSave.roll` rolls the d20 on the server, or takes one rolled by
 *   hand: applied in auto, proposed for `deathSave.accept` in suggest, only
 *   reported in manual. The owner or the GM only.
 * - `deathSave.prompt` reaches the owner of a downed character and the GM
 *   when its turn begins, no other player, and nobody for a hidden token.
 * - A critical hit at 0 (`critical: true`) is two failures, in every mode.
 * - Suggest proposals are stored, so a restart keeps them, and go to the
 *   owner and the GM alone (`deathSave.proposals`), never to the room.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { withMapsLocked } from '../../utils/mapTokens';
import { initiativeForGM } from '../../services/initiative';
import { notifyCharacterChanged } from '../utils';
import { actingTurn, clearState, deathSaveRolledNow, deathSavesOwedNow, markDeathSaveRolled, oweDeathSave, setState, unmarkDeathSaveRolled, type CombatantEntry } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let characterId: string;
const cookies: Record<string, string> = {};
const open: ClientSocket[] = [];

type Saves = { successes: number; failures: number };
type HpUpdated = { characterId: string; hp: { current: number }; deathSaves?: Saves; deathSave?: { proposed: Saves; applied: boolean; reason: string; mode?: string; d20?: number; byHand?: boolean; proposalId?: string } };
type Proposals = { characterId: string; proposals: Array<{ id: string; d20?: number; change: { proposed: Saves; reason: string } }> };
const sheet = (current: number, deathSaves: Saves = { successes: 0, failures: 0 }) => ({ hp: { current, maximum: 20, temporary: 0 }, deathSaves });
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as { hp: { current: number }; deathSaves: Saves };
const setSheet = (current: number, deathSaves?: Saves) => prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet(current, deathSaves)) } });
const setMode = (deathSaves: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves } } });
const connect = async (who: string) => {
  const socket = await server.connectAndAuth(cookies[who], campaignId);
  open.push(socket);
  return socket;
};

const token = (id: string, visible = true) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible, controlledBy: ownerId, characterId, type: 'player',
});
const entry = (tokenId: string): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId,
});

beforeAll(async () => {
  const users = await Promise.all(['gm', 'owner', 'other'].map((name) =>
    prisma.user.create({ data: { email: `deathsave-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `DS ${name}` } })));
  [gmId, ownerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Death saves ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  characterId = (await prisma.character.create({
    data: { userId: ownerId, campaignId, name: 'Liora', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(0)) },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [characterId] },
      { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Crypt', fogEnabled: false, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson([token('seen'), { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' }]),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  cookies.gm = await server.loginAs(gmId);
  cookies.owner = await server.loginAs(ownerId);
  cookies.other = await server.loginAs(otherId);
});

beforeEach(async () => {
  await setMode('auto');
  await setSheet(0);
  await prisma.deathSaveProposal.deleteMany({ where: { campaignId } });
  clearState(campaignId);
});

afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { id: characterId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId] } } });
});

describe('hit point changes', () => {
  it('auto: damage at 0 stores a failure and says so', async () => {
    const gm = await connect('gm');
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, delta: -4 });
    const sent = await updated;
    expect(sent.deathSaves).toEqual({ successes: 0, failures: 1 });
    expect(sent.deathSave).toMatchObject({ reason: 'damage', applied: true });
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 1 });
  });

  it('auto: healing from 0, by a change or a typed number, resets both', async () => {
    await setSheet(0, { successes: 2, failures: 2 });
    const gm = await connect('gm');
    let updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, delta: 3 });
    expect((await updated).deathSaves).toEqual({ successes: 0, failures: 0 });

    await setSheet(0, { successes: 1, failures: 1 });
    updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, current: 7 });
    await updated;
    expect(await stored()).toMatchObject({ hp: { current: 7 }, deathSaves: { successes: 0, failures: 0 } });
  });

  it('suggest: proposes the failure and stores nothing', async () => {
    await setMode('suggest');
    const gm = await connect('gm');
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    // The handler proposes after it answers: wait for that, or it leaks into the next test.
    const proposed = waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000);
    gm.emit('character.hp.update', { characterId, delta: -4 });
    expect((await updated).deathSave).toMatchObject({ proposed: { failures: 1 }, applied: false });
    await proposed;
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('manual: never touches the counters, and says what to mark', async () => {
    await setMode('manual');
    const gm = await connect('gm');
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    const noProposal = expectNoEvent(gm, 'deathSave.proposals');
    gm.emit('character.hp.update', { characterId, delta: -4 });
    expect((await updated).deathSave).toMatchObject({ proposed: { failures: 1 }, applied: false, mode: 'manual' });
    await noProposal;
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it.each([
    ['auto', { successes: 0, failures: 2 }],
    ['suggest', { successes: 0, failures: 0 }],
    ['manual', { successes: 0, failures: 0 }],
  ] as const)('%s: a critical hit at 0 is two failures', async (mode, saves) => {
    await setMode(mode);
    const gm = await connect('gm');
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    const proposed = mode === 'suggest' ? waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000) : undefined;
    gm.emit('character.hp.update', { characterId, delta: -2, critical: true });
    expect((await updated).deathSave).toMatchObject({ reason: 'critical', proposed: { failures: 2 }, applied: mode === 'auto', mode });
    await proposed;
    expect((await stored()).deathSaves).toEqual(saves);
  });

  it.each([[true, 2], [false, 1]])('an effect that makes it a normal hit, hidden from the players (%s), leaves %i failures, and the DM reads of one left out', async (hidden, failures) => {
    await setMode('auto');
    const gm = await connect('gm');
    const told: string[] = [];
    gm.on('effect.hook', (h: { text: string }) => told.push(h.text));
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: characterId, hidden, effect: { name: 'Test Shell', source: { kind: 'feature', name: 'Test Shell' }, modifiers: [{ kind: 'knack', does: 'noCriticals' }] } } });
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, delta: -2, critical: true });
    expect((await updated).deathSave).toMatchObject({ proposed: { failures } });
    await new Promise((r) => setTimeout(r, 200));
    expect(told.some((t) => t.includes('Test Shell') && t.includes('left out'))).toBe(hidden);
    await prisma.activeEffect.delete({ where: { id } });
  });

  it('takes `critical` as true or false only, and never for a typed number', async () => {
    const gm = await connect('gm');
    const refused = waitForEvent<{ message: string }>(gm, 'error');
    gm.emit('character.hp.update', { characterId, delta: -2, critical: 'yes' });
    expect((await refused).message).toMatch(/critical must be true or false/);
    await setSheet(3);
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId, current: 0, critical: true });
    expect((await updated).deathSave).toBeUndefined();
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 0 });
  });
});

describe('deathSave.roll', () => {
  it.each([
    [1, { successes: 0, failures: 2 }, 0],
    [5, { successes: 0, failures: 1 }, 0],
    [15, { successes: 1, failures: 0 }, 0],
    [20, { successes: 0, failures: 0 }, 1],
  ])('takes a d20 of %i rolled by hand: %o, %i hit points', async (result, saves, hp) => {
    const owner = await connect('owner');
    const updated = waitForEvent<HpUpdated>(owner, 'character.hp.updated');
    owner.emit('deathSave.roll', { characterId, result });
    const sent = await updated;
    expect(sent.deathSave).toMatchObject({ d20: result, byHand: true, applied: true });
    expect(await stored()).toMatchObject({ hp: { current: hp }, deathSaves: saves });
  });

  it('tells the death with the hit points on the third failure', async () => {
    const owner = await connect('owner');
    for (const dead of [undefined, true]) {
      const updated = waitForEvent<HpUpdated>(owner, 'character.hp.updated');
      owner.emit('deathSave.roll', { characterId, result: 1 });
      expect(((await updated).hp as { dead?: boolean }).dead).toBe(dead);
    }
  });

  it.each([[1, 'Death Saving Throw (typed, natural 1)'], [12, 'Death Saving Throw (typed)']])('writes a %i rolled by hand into the log as a rolled one, marked typed', async (result, purpose) => {
    const gm = await connect('gm');
    const owner = await connect('owner');
    const rolled = waitForEvent(gm, 'dice.rolled');
    // Waited for as well, or it reaches the next test's listener.
    const updated = waitForEvent(gm, 'character.hp.updated');
    owner.emit('deathSave.roll', { characterId, result });
    expect(await rolled).toMatchObject({ expression: String(result), result, purpose, label: 'Death Save', characterName: expect.any(String) });
    await updated;
  });

  it('rolls the d20 on the server, logged as a roll, and applies it in auto mode', async () => {
    const owner = await connect('owner');
    const rolled = waitForEvent<{ expression: string; result: number; purpose: string }>(owner, 'dice.rolled');
    const updated = waitForEvent<HpUpdated>(owner, 'character.hp.updated');
    owner.emit('deathSave.roll', { characterId });
    const roll = await rolled;
    expect(roll).toMatchObject({ expression: '1d20', purpose: 'Death Saving Throw' });
    expect((await updated).deathSave).toMatchObject({ d20: roll.result, byHand: false });
    const saves = (await stored()).deathSaves;
    expect(saves.successes + saves.failures).toBeGreaterThanOrEqual(roll.result === 20 ? 0 : 1);
  });

  it('rolls a natural 1 again for a halfling (Lucky)', async () => {
    await prisma.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet(0), featuresAndTraits: [{ name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } }] }) } });
    const owner = await connect('owner');
    const result = waitForEvent<{ d20: number }>(owner, 'deathSave.result');
    // The 1, the die rolled again.
    const shown = [0, 0.5];
    const real = Math.random;
    const random = jest.spyOn(Math, 'random').mockImplementation(() => (shown.length ? shown.shift()! : real()));
    owner.emit('deathSave.roll', { characterId });
    expect((await result).d20).toBe(11);
    random.mockRestore();
  });

  it('counts the table\'s effects (Aura of Protection, Bless, Beacon of Hope), exhaustion 3 and the switch for conditions on rolls', async () => {
    const roll = async () => {
      const owner = await connect('owner');
      const rolled = waitForEvent<{ expression: string; result: number }>(owner, 'dice.rolled');
      const result = waitForEvent<{ d20: number; proposed: Saves }>(owner, 'deathSave.result');
      owner.emit('deathSave.roll', { characterId });
      return { roll: await rolled, said: await result };
    };
    const on = (modifiers: unknown[], hidden = false) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: characterId, hidden, effect: toJson({ name: randomUUID(), source: { kind: 'manual', name: randomUUID() }, modifiers }) } });
    try {
      // Aura of Protection's bonus and a die, the die never part of the natural d20; a hidden effect stays the DM's.
      await on([{ kind: 'bonus', target: 'save.all', amount: 3 }]);
      await on([{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }]);
      await on([{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 } }], true);
      const plain = await roll();
      expect(plain.roll.expression).toBe('1d20+1d4+3');
      expect(plain.roll.result - plain.said.d20).toBeGreaterThanOrEqual(4);
      expect(plain.said.d20).toBeLessThanOrEqual(20);

      await setSheet(0);
      // Set afresh before each roll: a natural 20 brings the character back up.
      const exhausted = () => prisma.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet(0), exhaustionLevel: 3 }) } });
      await exhausted();
      expect((await roll()).roll.expression).toBe('2d20kl1+1d4+3');
      await exhausted();
      // Advantage on death saves against it: a normal roll.
      await on([{ kind: 'roll', on: { kind: 'death' }, mode: 'adv' }]);
      expect((await roll()).roll.expression).toBe('1d20+1d4+3');
      await setSheet(0);
      expect((await roll()).roll.expression).toBe('2d20kh1+1d4+3');
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'auto', conditionsOnRolls: 'manual' } } });
      await setSheet(0);
      expect((await roll()).roll.expression).toBe('1d20+1d4+3');
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });

  it('manual: logs the roll and reports it, and leaves the counters to the player', async () => {
    await setMode('manual');
    const owner = await connect('owner');
    const rolled = waitForEvent<{ result: number }>(owner, 'dice.rolled');
    const result = waitForEvent<{ d20: number; applied: boolean; proposalId?: string; mode: string }>(owner, 'deathSave.result');
    owner.emit('deathSave.roll', { characterId });
    const roll = await rolled;
    expect(await result).toMatchObject({ d20: roll.result, applied: false, mode: 'manual' });
    expect((await result).proposalId).toBeUndefined();
    expect(await stored()).toMatchObject({ hp: { current: 0 }, deathSaves: { successes: 0, failures: 0 } });
  });

  it('suggest: proposes the outcome, and deathSave.accept applies it once, for the owner or the DM only', async () => {
    await setMode('suggest');
    const [owner, other] = [await connect('owner'), await connect('other')];
    const result = waitForEvent<{ proposalId?: string; proposed: Saves; applied: boolean }>(other, 'deathSave.result');
    const proposals = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    const notOther = expectNoEvent(other, 'deathSave.proposals');
    owner.emit('deathSave.roll', { characterId, result: 4 });
    // The room hears the outcome, never the proposal's id.
    expect(await result).toMatchObject({ proposed: { successes: 0, failures: 1 }, applied: false });
    expect((await result).proposalId).toBeUndefined();
    const open = (await proposals).proposals;
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ d20: 4, change: { proposed: { failures: 1 } } });
    await notOther;
    const proposal = { proposalId: open[0].id };
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 0 });

    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('deathSave.accept', { characterId, proposalId: proposal.proposalId });
    expect((await refused).message).toMatch(/permission/i);

    const applied = waitForEvent<HpUpdated>(owner, 'character.hp.updated');
    owner.emit('deathSave.accept', { characterId, proposalId: proposal.proposalId });
    expect((await applied).deathSaves).toEqual({ successes: 0, failures: 1 });
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 1 });

    const again = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.accept', { characterId, proposalId: proposal.proposalId });
    expect((await again).message).toMatch(/no longer open/);
  });

  it('suggest: the failure a hit at 0 proposes can be accepted too, and the accepted one is gone for everyone told', async () => {
    await setMode('suggest');
    const gm = await connect('gm');
    const proposals = waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000);
    gm.emit('character.hp.update', { characterId, delta: -3 });
    const proposalId = (await proposals).proposals[0].id;
    const owner = await connect('owner');
    const applied = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    const emptied = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    gm.emit('deathSave.accept', { characterId, proposalId });
    expect((await applied).deathSaves).toEqual({ successes: 0, failures: 1 });
    expect((await emptied).proposals).toEqual([]);
  });

  it('suggest: a sheet\'s own change at 0 is proposed through deathSave.propose, for the owner or the DM', async () => {
    await setMode('suggest');
    const [owner, other] = [await connect('owner'), await connect('other')];
    const proposals = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    const notOther = expectNoEvent(other, 'deathSave.proposals');
    owner.emit('deathSave.propose', { characterId, reason: 'critical' });
    expect((await proposals).proposals[0].change).toMatchObject({ reason: 'critical', proposed: { failures: 2 } });
    await notOther;
    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('deathSave.propose', { characterId, reason: 'damage' });
    expect((await refused).message).toMatch(/permission/i);
  });

  it('suggest: an open proposal survives a restart and is accepted on the new server', async () => {
    await setMode('suggest');
    const owner = await connect('owner');
    const proposals = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    owner.emit('deathSave.roll', { characterId, result: 15 });
    const proposalId = (await proposals).proposals[0].id;
    for (const socket of open.splice(0)) socket.disconnect();
    await server.close();
    server = await createWsTestServer();
    for (const who of ['gm', 'owner', 'other']) cookies[who] = await server.loginAs(who === 'gm' ? gmId : who === 'owner' ? ownerId : otherId);

    const again = await connect('owner');
    const listed = waitForEvent<Proposals>(again, 'deathSave.proposals');
    again.emit('deathSave.proposals.request', { characterId });
    expect((await listed).proposals.map((p) => p.id)).toEqual([proposalId]);
    const other = await connect('other');
    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('deathSave.proposals.request', { characterId });
    expect((await refused).message).toMatch(/permission/i);

    const applied = waitForEvent<HpUpdated>(again, 'character.hp.updated');
    again.emit('deathSave.accept', { characterId, proposalId });
    expect((await applied).deathSaves).toEqual({ successes: 1, failures: 0 });
  });

  it('suggest: two accepts of one proposal at once apply it exactly once', async () => {
    await setMode('suggest');
    await setSheet(0);
    const [owner, gm] = [await connect('owner'), await connect('gm')];
    const proposals = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    owner.emit('deathSave.roll', { characterId, result: 3 });
    const proposalId = (await proposals).proposals[0].id;
    const updates: unknown[] = [];
    const refusals: unknown[] = [];
    for (const s of [owner, gm]) { s.on('character.hp.updated', (e) => updates.push(e)); s.on('error', (e) => refusals.push(e)); }
    owner.emit('deathSave.accept', { characterId, proposalId });
    gm.emit('deathSave.accept', { characterId, proposalId });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 1 });
    // One apply, heard by both; one refusal, to the loser.
    expect(updates).toHaveLength(2);
    expect(refusals).toEqual([{ message: 'That proposal is no longer open' }]);
  });

  it('suggest: a dismissed proposal is dropped for everyone told, and can no longer be accepted', async () => {
    await setMode('suggest');
    const owner = await connect('owner');
    const proposals = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    owner.emit('deathSave.roll', { characterId, result: 3 });
    const proposalId = (await proposals).proposals[0].id;
    const gm = await connect('gm');
    const emptied = waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000);
    owner.emit('deathSave.dismiss', { characterId, proposalId });
    expect((await emptied).proposals).toEqual([]);
    expect(await prisma.deathSaveProposal.count({ where: { id: proposalId } })).toBe(0);
    const other = await connect('other');
    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('deathSave.dismiss', { characterId, proposalId });
    expect((await refused).message).toMatch(/permission/i);
  });

  it('suggest: a proposal past its time is neither listed nor accepted', async () => {
    await setMode('suggest');
    const owner = await connect('owner');
    const proposals = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    owner.emit('deathSave.roll', { characterId, result: 3 });
    const proposalId = (await proposals).proposals[0].id;
    await prisma.deathSaveProposal.update({ where: { id: proposalId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const listed = waitForEvent<Proposals>(owner, 'deathSave.proposals');
    owner.emit('deathSave.proposals.request', { characterId });
    expect((await listed).proposals).toEqual([]);
    const refused = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.accept', { characterId, proposalId });
    expect((await refused).message).toMatch(/no longer open/);
  });

  it('lets the DM roll for the character', async () => {
    const gm = await connect('gm');
    const updated = waitForEvent<HpUpdated>(gm, 'character.hp.updated');
    gm.emit('deathSave.roll', { characterId, result: 12 });
    await updated;
    expect((await stored()).deathSaves).toEqual({ successes: 1, failures: 0 });
  });

  it('refuses another player, and changes nothing', async () => {
    const other = await connect('other');
    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('deathSave.roll', { characterId, result: 12 });
    expect((await refused).message).toMatch(/permission/i);
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('refuses a result that is not a d20, and a character that makes no death save', async () => {
    const owner = await connect('owner');
    let refused = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.roll', { characterId, result: 21 });
    expect((await refused).message).toMatch(/1 to 20/);

    await setSheet(0, { successes: 3, failures: 0 });
    refused = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.roll', { characterId, result: 12 });
    expect((await refused).message).toMatch(/stable/);

    await setSheet(5);
    refused = waitForEvent<{ message: string }>(owner, 'error');
    const noLog = expectNoEvent(owner, 'dice.rolled');
    owner.emit('deathSave.roll', { characterId });
    expect((await refused).message).toMatch(/has hit points/);
    await noLog;
  });
});

describe('deathSave.prompt', () => {
  const startOn = async (tokenId: string) => {
    setState(campaignId, { active: true, round: 2, currentTokenId: 'goblin', combatants: [entry('goblin'), entry(tokenId)] });
  };

  it('reaches the owner and the DM when the downed character\'s turn begins, and no other player', async () => {
    await startOn('seen');
    const [gm, owner, other] = [await connect('gm'), await connect('owner'), await connect('other')];
    const toOwner = waitForEvent<{ characterId: string; tokenId: string; round: number }>(owner, 'deathSave.prompt');
    const toGm = waitForEvent(gm, 'deathSave.prompt');
    const notOther = expectNoEvent(other, 'deathSave.prompt', 600);
    gm.emit('initiative.next');
    expect(await toOwner).toEqual({ characterId, tokenId: 'seen', round: 2 });
    await toGm;
    await notOther;
  });

  it('is not sent for a character with hit points', async () => {
    await setSheet(3);
    await startOn('seen');
    const owner = await connect('owner');
    const gm = await connect('gm');
    const none = expectNoEvent(owner, 'deathSave.prompt', 600);
    gm.emit('initiative.next');
    await none;
  });

  it('is sent in manual mode too, where the roll is still made', async () => {
    await setMode('manual');
    await startOn('seen');
    const owner = await connect('owner');
    const gm = await connect('gm');
    const prompt = waitForEvent(owner, 'deathSave.prompt');
    gm.emit('initiative.next');
    await prompt;
  });

  it('marks the save made this turn in the order, in every mode, until the turn moves', async () => {
    await setMode('manual');
    setState(campaignId, { active: true, round: 2, currentTokenId: 'seen', combatants: [entry('goblin'), entry('seen')] });
    const [gm, owner] = [await connect('gm'), await connect('owner')];
    const marked = waitForEvent<{ deathSaveRolled?: boolean; currentTokenId: string }>(owner, 'initiative.state');
    owner.emit('deathSave.roll', { characterId, result: 12 });
    expect(await marked).toMatchObject({ currentTokenId: 'seen', deathSaveRolled: true });
    expect(deathSaveRolledNow(campaignId)).toBe(true);
    const moved = waitForEvent<{ deathSaveRolled?: boolean }>(owner, 'initiative.state');
    gm.emit('initiative.next');
    expect((await moved).deathSaveRolled).toBeUndefined();
    expect(deathSaveRolledNow(campaignId)).toBe(false);
  });

  it('applies one save a turn: a second request (another tab, the sheet and the table) is refused and logs no roll', async () => {
    setState(campaignId, { active: true, round: 2, currentTokenId: 'seen', combatants: [entry('goblin'), entry('seen')] });
    const [owner, tab] = [await connect('owner'), await connect('owner')];
    const refused = Promise.race([waitForEvent<{ message: string }>(owner, 'error'), waitForEvent<{ message: string }>(tab, 'error')]);
    owner.emit('deathSave.roll', { characterId, result: 5 });
    tab.emit('deathSave.roll', { characterId, result: 5 });
    expect((await refused).message).toBe('The death save for this turn is already made');
    // The refusal does not wait for the save that stands: that one is rolled and written after it. Then time for a second one to show.
    for (let i = 0; i < 100 && (await stored()).deathSaves.failures === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await stored()).deathSaves).toEqual({ successes: 0, failures: 1 });
    const again = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.roll', { characterId });
    expect((await again).message).toBe('The death save for this turn is already made');
  });

  describe('the marks of a round', () => {
    // Two downed characters are not needed: the two tokens stand for two players' turns.
    const order = (round: number, currentTokenId: string, ids = ['goblin', 'seen']) =>
      setState(campaignId, { active: true, round, currentTokenId, combatants: ids.map(entry) });
    const mark = () => markDeathSaveRolled(campaignId, characterId);

    it('keeps each turn\'s own: A rolls, B rolls, and back at A the save is made; a new round frees both', () => {
      order(2, 'goblin');
      expect(mark()).toBe('marked');
      order(2, 'seen');
      expect(mark()).toBe('marked');
      order(2, 'goblin');
      expect(mark()).toBe('already');
      order(3, 'goblin');
      expect(mark()).toBe('marked');
      order(3, 'seen');
      expect(mark()).toBe('marked');
    });

    it('leaves no mark of a token that left the order, and none after the fight', () => {
      order(2, 'seen');
      expect(mark()).toBe('marked');
      order(2, 'goblin', ['goblin']);
      order(2, 'seen');
      expect(mark()).toBe('marked');
      clearState(campaignId);
      order(2, 'seen');
      expect(mark()).toBe('marked');
    });

    it('takes back the mark of the turn that was rolled in, where the turn passed meanwhile', () => {
      order(2, 'goblin');
      const turn = actingTurn(campaignId);
      expect(mark()).toBe('marked');
      order(2, 'seen');
      expect(mark()).toBe('marked');
      unmarkDeathSaveRolled(campaignId, undefined, turn);
      expect(deathSaveRolledNow(campaignId)).toBe(true);
      order(2, 'goblin');
      expect(deathSaveRolledNow(campaignId)).toBe(false);
    });

    it('asks no second save where the order brings the turn back in the same round, and owes none by Next Round', async () => {
      order(2, 'seen', ['seen', 'goblin']);
      const [gm, owner] = [await connect('gm'), await connect('owner')];
      const updated = waitForEvent(owner, 'character.hp.updated');
      owner.emit('deathSave.roll', { characterId, result: 12 });
      await updated;
      order(2, 'goblin');
      const quiet = expectNoEvent(owner, 'deathSave.prompt', 600);
      const moved = waitForEvent<{ currentTokenId: string; deathSaveRolled?: boolean }>(gm, 'initiative.state');
      gm.emit('initiative.next');
      expect(await moved).toMatchObject({ currentTokenId: 'seen', deathSaveRolled: true });
      await quiet;
      const refused = waitForEvent<{ message: string }>(owner, 'error');
      owner.emit('deathSave.roll', { characterId, result: 12 });
      expect((await refused).message).toBe('The death save for this turn is already made');
      order(2, 'goblin');
      const round = new Promise<void>((resolve) => gm.on('initiative.state', (s: { round: number }) => { if (s.round === 3) resolve(); }));
      gm.emit('initiative.nextRound');
      await round;
      expect(deathSavesOwedNow(campaignId)).toEqual([]);
    });

    it('starts a fight begun again without an end with no save made or owed', async () => {
      order(1, 'seen', ['seen', 'goblin']);
      expect(mark()).toBe('marked');
      oweDeathSave(campaignId, characterId);
      const gm = await connect('gm');
      const prompted = waitForEvent(gm, 'deathSave.prompt');
      gm.emit('initiative.start');
      await prompted;
      expect(deathSaveRolledNow(campaignId)).toBe(false);
      expect(deathSavesOwedNow(campaignId)).toEqual([]);
    });
  });

  it('tells no player of a save made on a hidden combatant\'s turn: neither the turn nor the mark', async () => {
    // Under the map's lock: a write of the test before, still on its way, would put the shown token back.
    await withMapsLocked([mapId], (tx) => tx.map.update({ where: { id: mapId }, data: { tokens: toJson([token('seen', false), { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' }]) } }));
    try {
      setState(campaignId, { active: true, round: 2, currentTokenId: 'seen', combatants: [entry('goblin'), entry('seen')] });
      const [gm, other] = [await connect('gm'), await connect('other')];
      const toGm = waitForEvent<{ deathSaveRolled?: boolean }>(gm, 'initiative.state');
      const toOther = waitForEvent<{ deathSaveRolled?: boolean; currentTokenId: string | null; combatants: Array<{ tokenId: string }> }>(other, 'initiative.state');
      gm.emit('deathSave.roll', { characterId, result: 12 });
      expect((await toGm).deathSaveRolled).toBe(true);
      const seen = await toOther;
      expect(seen.deathSaveRolled).toBeUndefined();
      // Nor the server's list of marks, to the DM either.
      expect(JSON.stringify([seen, await toGm])).not.toContain('deathSaveTurn');
      expect(seen.currentTokenId).toBeNull();
      expect(seen.combatants.map((c) => c.tokenId)).toEqual(['goblin']);
    } finally {
      await withMapsLocked([mapId], (tx) => tx.map.update({ where: { id: mapId }, data: { tokens: toJson([token('seen'), { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' }]) } }));
    }
  });

  it('Next Round still asks the death save of every downed character whose turn it passes over: owed, taken after that turn, several at once', async () => {
    const secondId = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(0)) } })).id;
    const goblin = { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([token('seen'), { ...token('second'), characterId: secondId }, goblin]) } });
    try {
      setState(campaignId, { active: true, round: 2, currentTokenId: 'goblin', combatants: [{ ...entry('goblin'), characterId: null }, entry('seen'), { ...entry('second'), characterId: secondId }] });
      const [gm, owner, other] = [await connect('gm'), await connect('owner'), await connect('other')];
      const prompts: string[] = [];
      owner.on('deathSave.prompt', (p: { characterId: string }) => prompts.push(p.characterId));
      type Sent = { round: number; deathSavesOwed?: string[] };
      const roundThree = (s: ClientSocket) => new Promise<Sent>((resolve) => { s.on('initiative.state', (state: Sent) => { if (state.round === 3) resolve(state); }); });
      const [toGm, toOwner, toOther] = [roundThree(gm), roundThree(owner), roundThree(other)];
      gm.emit('initiative.nextRound');
      expect((await toGm).deathSavesOwed?.sort()).toEqual([characterId, secondId].sort());
      expect((await toOwner).deathSavesOwed?.sort()).toEqual([characterId, secondId].sort());
      // Another player is not told whose death save is owed.
      expect((await toOther).deathSavesOwed).toBeUndefined();
      expect(prompts.sort()).toEqual([characterId, secondId].sort());

      // The goblin's turn now: both saves are taken by their owner, each once.
      const told = waitForEvent<{ characterId: string; d20: number }>(owner, 'deathSave.result');
      owner.emit('deathSave.roll', { characterId, result: 12 });
      expect(await told).toMatchObject({ characterId, d20: 12 });
      const second = waitForEvent<{ characterId: string }>(owner, 'deathSave.result');
      owner.emit('deathSave.roll', { characterId: secondId, result: 4 });
      expect((await second).characterId).toBe(secondId);
      expect((await stored()).deathSaves).toEqual({ successes: 1, failures: 0 });
      expect(((await prisma.character.findUniqueOrThrow({ where: { id: secondId } })).data as { deathSaves: Saves }).deathSaves).toEqual({ successes: 0, failures: 1 });
      expect(deathSavesOwedNow(campaignId)).toEqual([]);
      const again = waitForEvent<{ message: string }>(owner, 'error');
      owner.emit('deathSave.roll', { characterId, result: 12 });
      expect((await again).message).toBe('A death save is rolled on that character\'s turn');
    } finally {
      clearState(campaignId);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([token('seen'), { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' }]) } });
      await prisma.character.deleteMany({ where: { id: secondId } });
    }
  });

  it('lets a death save owed from a passed turn lapse as that character\'s own turn begins: the turn asks its own', async () => {
    setState(campaignId, { active: true, round: 2, currentTokenId: 'goblin', combatants: [{ ...entry('goblin'), characterId: null }, entry('seen'), { ...entry('goblin2'), characterId: null }] });
    const gm = await connect('gm');
    const wrapped = new Promise<void>((resolve) => { gm.on('initiative.state', (state: { round: number }) => { if (state.round === 3) resolve(); }); });
    gm.emit('initiative.nextRound');
    await wrapped;
    expect(deathSavesOwedNow(campaignId)).toEqual([characterId]);
    // The GM's order over REST (GET /initiative) says so too.
    expect((await initiativeForGM(campaignId)).deathSavesOwed).toEqual([characterId]);
    const prompted = waitForEvent(gm, 'deathSave.prompt');
    gm.emit('initiative.next');
    await prompted;
    expect(deathSavesOwedNow(campaignId)).toEqual([]);
  });

  it('takes a save owed from a passed turn with the save of the character\'s own turn, where that turn came without a pass (the acting combatant removed): one save, not two', async () => {
    setState(campaignId, { active: true, round: 2, currentTokenId: 'goblin', combatants: [{ ...entry('goblin'), characterId: null }, entry('seen'), { ...entry('goblin2'), characterId: null }] });
    const gm = await connect('gm');
    const wrapped = new Promise<void>((resolve) => { gm.on('initiative.state', (state: { round: number }) => { if (state.round === 3) resolve(); }); });
    gm.emit('initiative.nextRound');
    await wrapped;
    expect(deathSavesOwedNow(campaignId)).toEqual([characterId]);
    // The goblin leaves the order: the downed character's turn begins without passTurn, its save owed still.
    const prompted = waitForEvent(gm, 'deathSave.prompt');
    gm.emit('initiative.remove', { tokenId: 'goblin' });
    await prompted;
    const owner = await connect('owner');
    const told = waitForEvent(owner, 'deathSave.result');
    owner.emit('deathSave.roll', { characterId, result: 12 });
    await told;
    expect(deathSavesOwedNow(campaignId)).toEqual([]);
    const moved = waitForEvent(gm, 'initiative.state');
    gm.emit('initiative.next');
    await moved;
    const again = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.roll', { characterId, result: 12 });
    expect((await again).message).toBe('A death save is rolled on that character\'s turn');
    expect((await stored()).deathSaves).toEqual({ successes: 1, failures: 0 });
  });

  it.each([
    ['healed', async (gm: ClientSocket) => { gm.emit('character.hp.update', { characterId, delta: 5 }); }],
    ['stable', async () => { await setSheet(0, { successes: 3, failures: 0 }); await notifyCharacterChanged(campaignId, characterId); }],
    ['dead', async () => { await setSheet(0, { successes: 0, failures: 3 }); await notifyCharacterChanged(campaignId, characterId); }],
  ])('owes no save once the creature is %s, and the order says so; a later drop owes none from before', async (_how, change) => {
    setState(campaignId, { active: true, round: 2, currentTokenId: 'goblin', combatants: [{ ...entry('goblin'), characterId: null }, entry('seen')] });
    const gm = await connect('gm');
    const sent: Array<{ deathSavesOwed?: string[] }> = [];
    gm.on('initiative.state', (state: { deathSavesOwed?: string[] }) => sent.push(state));
    const until = async (check: () => boolean) => { for (let i = 0; i < 100 && !check(); i += 1) await new Promise((r) => setTimeout(r, 50)); };
    oweDeathSave(campaignId, characterId);
    // Still down and dying: a change to the sheet keeps the debt.
    await notifyCharacterChanged(campaignId, characterId);
    await until(() => sent.some((s) => s.deathSavesOwed?.length === 1));
    expect(sent.at(-1)?.deathSavesOwed).toEqual([characterId]);
    await change(gm);
    await until(() => sent.length > 0 && sent.at(-1)?.deathSavesOwed === undefined);
    expect(sent.at(-1)?.deathSavesOwed).toBeUndefined();
    expect(deathSavesOwedNow(campaignId)).toEqual([]);
    await setSheet(0);
    const owner = await connect('owner');
    const refused = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.roll', { characterId, result: 12 });
    expect((await refused).message).toBe('A death save is rolled on that character\'s turn');
  });

  it('owes a refused roll\'s save again only while the fight runs and before that character\'s own turn', () => {
    const order = (currentTokenId: string) => setState(campaignId, { active: true, round: 2, currentTokenId, combatants: [{ ...entry('goblin'), characterId: null }, entry('seen')] });
    order('goblin');
    oweDeathSave(campaignId, characterId);
    expect(markDeathSaveRolled(campaignId, characterId)).toBe('owed');
    clearState(campaignId);
    unmarkDeathSaveRolled(campaignId, characterId);
    order('goblin');
    expect(deathSavesOwedNow(campaignId)).toEqual([]);
    oweDeathSave(campaignId, characterId);
    expect(markDeathSaveRolled(campaignId, characterId)).toBe('owed');
    order('seen');
    unmarkDeathSaveRolled(campaignId, characterId);
    expect(deathSavesOwedNow(campaignId)).toEqual([]);
    order('goblin');
    expect(markDeathSaveRolled(campaignId, characterId)).toBe('notTurn');
    oweDeathSave(campaignId, characterId);
    expect(markDeathSaveRolled(campaignId, characterId)).toBe('owed');
    unmarkDeathSaveRolled(campaignId, characterId);
    expect(deathSavesOwedNow(campaignId)).toEqual([characterId]);
    clearState(campaignId);
  });

  it('is sent to nobody for a hidden token', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([token('seen', false), { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' }]) } });
    try {
      await startOn('seen');
      const [gm, owner, other] = [await connect('gm'), await connect('owner'), await connect('other')];
      const quiet = Promise.all([gm, owner, other].map((s) => expectNoEvent(s, 'deathSave.prompt', 600)));
      const moved = waitForEvent(gm, 'initiative.state');
      gm.emit('initiative.next');
      await moved;
      await quiet;
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([token('seen'), { ...token('goblin'), characterId: null, controlledBy: null, type: 'npc' }]) } });
    }
  });
});
