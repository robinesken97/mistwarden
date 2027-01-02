// Added for Mistwarden on 2027-01-01.
/**
 * The initiative variants and the second turn of the first round over the
 * initiative events (services/initiative.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, deathSaveRolledNow, getState, markDeathSaveRolled, playerHasRolled, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;

const ask = (event: string, payload: Record<string, unknown> = {}) => gm.timeout(8000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string }>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (ok: () => boolean) => {
  const end = Date.now() + 8000;
  while (!ok() && Date.now() < end) await sleep(50);
};
const variant = (initiativeVariant: string) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: { initiativeVariant } } });
const entry = (tokenId: string, initiative: number | null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: tokenId === 'thief' ? 'player' : 'npc', disposition: null, characterId: tokenId === 'thief' ? charId : null,
});
const order = (...entries: Array<[string, number | null]>) => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: entries.map(([id, n]) => entry(id, n)) });
const now = () => {
  const state = getState(campaignId);
  return `${state.round} ${state.currentTokenId}`;
};
const values = () => Object.fromEntries(getState(campaignId).combatants.map((c) => [c.tokenId, c.initiative]));
/** Passes the turn. Answered once all it asks for is done, so the next step finds nothing of it under way. */
const step = async (event: 'initiative.next' | 'initiative.previous') => {
  expect(await ask(event, { turnId: getState(campaignId).turnId })).toMatchObject({ ok: true });
  return now();
};
/** Rolls, which nothing answers: the order the DM is sent with the new value (`keeps`: with the one it has) comes once the roll is stored. */
const roll = async (tokenId: string, by = gm, keeps = false) => {
  const before = values()[tokenId] ?? null;
  const sent = new Promise<void>((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`No order with a roll of ${tokenId}`)), 8000);
    const heard = ({ combatants }: { combatants: CombatantEntry[] }) => {
      if ((combatants.find((c) => c.tokenId === tokenId)?.initiative ?? null) === before && !keeps) return;
      clearTimeout(late);
      gm.off('initiative.state', heard);
      resolve();
    };
    gm.on('initiative.state', heard);
  });
  by.emit('initiative.roll', { tokenId, mapId });
  await sent;
};
const start = async () => {
  expect(await ask('initiative.start')).toEqual({ ok: true });
};

beforeAll(async () => {
  gmId = (await prisma.user.create({ data: { email: `ivar-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'Ivar' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Ivar ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  playerId = (await prisma.user.create({ data: { email: `ivar-p-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'Ivar p' } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] }] });
  charId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Wren', gameSystem: 'FIFTH_EDITION', data: toJson({
    classes: [{ name: 'Rogue', level: 17 }], featuresAndTraits: [{ name: "Thief's Reflexes" }], stats: { dexterity: { score: 18 } }, hp: { current: 60, maximum: 60, temporary: 0 },
  }) } })).id;
  const tok = (id: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
    conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', statBlock: { abilities: { dex: 12 } }, ...extra,
  });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([tok('thief', { characterId: charId, type: 'player', statBlock: null }), tok('orc'), tok('ogre'),
      // Three of one library creature, the third with its name hidden.
      ...['imp1', 'imp2', 'imp3'].map((id) => tok(id, { creatureTemplateId: 'imp', nameHidden: id === 'imp3' })),
      tok('ally', { disposition: 'friendly', controlledBy: playerId }), tok('sick', { conditions: ['poisoned'], hiddenConditions: ['poisoned'] })]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  clearState(campaignId);
  await variant('standard');
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('Thief\'s Reflexes', () => {
  it('takes a second turn in the first round at initiative minus 10, and only there', async () => {
    order(['thief', 18], ['orc', 12], ['ogre', 5]);
    await start();
    expect(now()).toBe('1 thief');
    expect(await step('initiative.next')).toBe('1 orc');
    expect(values().thief).toBe(8);
    expect(await step('initiative.next')).toBe('1 thief');
    expect(await step('initiative.next')).toBe('1 ogre');
    expect(await step('initiative.next')).toBe('2 thief');
    expect(values().thief).toBe(18);
    expect(await step('initiative.next')).toBe('2 orc');
    expect(await step('initiative.next')).toBe('2 ogre');
    expect(await step('initiative.next')).toBe('3 thief');
  });

  it('goes back over both turns, and forward again', async () => {
    order(['thief', 18], ['orc', 12], ['ogre', 5]);
    await start();
    for (let i = 0; i < 4; i += 1) await step('initiative.next');
    expect(now()).toBe('2 thief');
    expect(await step('initiative.previous')).toBe('1 ogre');
    expect(await step('initiative.previous')).toBe('1 thief');
    expect(values().thief).toBe(8);
    expect(await step('initiative.previous')).toBe('1 orc');
    expect(await step('initiative.previous')).toBe('1 thief');
    expect(values().thief).toBe(18);
    expect(await step('initiative.next')).toBe('1 orc');
    expect(await step('initiative.next')).toBe('1 thief');
    expect(await step('initiative.next')).toBe('1 ogre');
  });

  it('has its second turn passed by Next round too', async () => {
    order(['thief', 18], ['orc', 12], ['ogre', 5]);
    await start();
    expect(await ask('initiative.nextRound')).toMatchObject({ ok: true });
    expect(now()).toBe('2 thief');
    expect(values().thief).toBe(18);
  });

  it('asks a death save again on its second turn, and not where it goes back to its first', async () => {
    order(['thief', 18], ['orc', 12]);
    await start();
    expect(markDeathSaveRolled(campaignId, charId)).toBe('marked');
    await step('initiative.next');
    await step('initiative.next');
    expect(now()).toBe('1 thief');
    expect(deathSaveRolledNow(campaignId)).toBe(false);
    await step('initiative.previous');
    await step('initiative.previous');
    expect(now()).toBe('1 thief');
    expect(deathSaveRolledNow(campaignId)).toBe(true);
  });

  it('gives none to one marked surprised after the start', async () => {
    order(['thief', 18], ['orc', 12]);
    await start();
    expect(await ask('economy.set', { tokenId: 'thief', patch: { surprised: true } })).toMatchObject({ ok: true });
    expect(await step('initiative.next')).toBe('1 orc');
    expect(values().thief).toBe(18);
    expect(await step('initiative.next')).toBe('2 thief');
  });

  it('goes back at its first turn where removing the last combatant ends the round', async () => {
    order(['thief', 18], ['orc', 5], ['ogre', 2]);
    await start();
    await step('initiative.next');
    await step('initiative.next');
    await step('initiative.next');
    expect(now()).toBe('1 ogre');
    gm.emit('initiative.remove', { tokenId: 'ogre' });
    await until(() => getState(campaignId).round === 2);
    expect(now()).toBe('2 thief');
    expect(values().thief).toBe(18);
  });

  it('goes twice in a row where nobody stands between, and not while surprised', async () => {
    order(['orc', 20], ['thief', 15], ['ogre', 2]);
    await start();
    expect(await step('initiative.next')).toBe('1 thief');
    expect(await step('initiative.next')).toBe('1 thief');
    expect(await step('initiative.next')).toBe('1 ogre');

    clearState(campaignId);
    order(['thief', 18], ['orc', 12]);
    expect(await ask('initiative.start', { surprised: ['thief'] })).toEqual({ ok: true });
    expect(await step('initiative.next')).toBe('1 orc');
    expect(await step('initiative.next')).toBe('2 thief');
  });
});

describe('fixed score', () => {
  it('places a creature by 10 plus its modifier', async () => {
    await variant('fixed');
    order(['orc', null]);
    await roll('orc');
    expect(values().orc).toBe(11);
  });
});

describe('a value the DM hides', () => {
  it('is no part of a fixed score', async () => {
    await variant('fixed');
    order(['sick', null]);
    await roll('sick');
    expect(values().sick).toBe(11);
  });
});

describe('side initiative', () => {
  it('rolls once for a side, never what the other side has', async () => {
    await variant('side');
    order(['thief', null], ['orc', null], ['ogre', null]);
    await roll('orc');
    const others = values().orc!;
    expect(values()).toEqual({ thief: null, orc: others, ogre: others });
    await roll('thief');
    expect(values().thief).not.toBe(others);
    expect(values().ogre).toBe(others);
  });

  it('leaves a side its value at a player\'s roll', async () => {
    await variant('side');
    order(['thief', null], ['orc', null], ['ally', null]);
    await roll('thief');
    // Not a number a d20 gives: only a kept value reads so afterwards.
    setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'orc' ? c : { ...c, initiative: 40 })) });
    await roll('ally', player, true);
    expect(playerHasRolled(campaignId, 'ally')).toBe(true);
    expect(values()).toEqual({ thief: 40, orc: null, ally: 40 });
  });

  it('rolls a side anew when the DM rolls for one that has its value', async () => {
    await variant('side');
    order(['thief', 40], ['orc', 50], ['ogre', 50]);
    await roll('ogre');
    const { thief, orc, ogre } = values();
    expect(thief).toBe(40);
    expect(ogre).toBeLessThanOrEqual(21);
    expect(orc).toBe(ogre);
  });

  it('keeps one that stands at its second turn there when an ally joins its side', async () => {
    await variant('side');
    order(['thief', 18], ['orc', 12], ['ally', null]);
    await start();
    await step('initiative.next');
    await roll('ally');
    expect(values()).toEqual({ thief: 8, orc: 12, ally: 18 });
  });

  it('a group roll gives each side one value', async () => {
    await variant('side');
    order(['thief', null], ['orc', null], ['ogre', null]);
    expect(await ask('initiative.rollGroup', { tokenIds: ['thief', 'orc', 'ogre'], mapId })).toMatchObject({ ok: true });
    await until(() => Object.values(values()).every((v) => v !== null));
    expect(values().orc).toBe(values().ogre);
    expect(values().thief).not.toBe(values().orc);
  });
});

describe('speed factor', () => {
  it('rolls an unnamed creature alone as a round begins, as a group roll does', async () => {
    await variant('speedFactor');
    order(['imp1', 30], ['imp2', 29], ['imp3', 28]);
    await start();
    let apart = false;
    for (let round = 0; round < 6 && !apart; round += 1) {
      for (let i = 0; i < 3; i += 1) await step('initiative.next');
      const { imp1, imp2, imp3 } = values();
      expect(imp1).toBe(imp2);
      apart = imp3 !== imp1;
    }
    expect(apart).toBe(true);
  });

  it('rolls anew for everyone as a round begins, and does not go back into the round before', async () => {
    await variant('speedFactor');
    order(['orc', 100], ['ogre', 99]);
    await start();
    expect(await step('initiative.next')).toBe('1 ogre');
    await step('initiative.next');
    expect(getState(campaignId).round).toBe(2);
    expect(Math.max(...Object.values(values()) as number[])).toBeLessThanOrEqual(21);
    expect(getState(campaignId).currentTokenId).toBe(getState(campaignId).combatants[0].tokenId);
    expect(await ask('initiative.previous', { turnId: getState(campaignId).turnId })).toMatchObject({ ok: false });
  });
});
