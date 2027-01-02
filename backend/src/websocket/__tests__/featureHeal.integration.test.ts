/**
 * Features that heal, over real sockets (services/featureHeal.ts): what is spent and healed together, once, at once; range,
 * undead, half of the maximum, diseases and poisons, the turn's action, and what a player is told.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import * as wsUtils from '../utils';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { afflictionById, afflictionEffect, startState } from '../../utils/afflictions';
import { clearState, getState, setState } from '../initiativeState';
import * as damage from '../handlers/damage';
import { changeEconomy } from '../../services/turnEconomy';
import { takeTurn } from '../../services/turnCosts';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, healerId: string, friendId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const hooks: Array<{ to: string; text: string }> = [];
const rolls: Array<{ kind?: string; purpose?: string; result?: number }> = [];

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; ask?: string; total?: number; points?: { spent: number; left: number }; healed?: Array<Extra>; warning?: string };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
const uses = (max: number, used = 0) => ({ max, used, recharge: 'short' });
const LAY = { name: 'Lay on Hands', description: '', pool: { max: { class: 'paladin', times: 5 }, used: 0, recharge: 'long' } };
const CHANNEL = { name: 'Channel Divinity', description: '', uses: uses(2) };
const PRESERVE = { name: 'Channel Divinity: Preserve Life', description: '' };
const hp = (current: number, maximum = 40) => ({ current, maximum, temporary: 0 });
const paladin = (extra: Extra = {}) => ({ characterName: 'Oda', level: 6, classes: [{ name: 'Paladin', level: 6 }], hp: hp(20), featuresAndTraits: [LAY], ...extra });
const cleric = (extra: Extra = {}) => ({ characterName: 'Oda', level: 6, classes: [{ name: 'Cleric', level: 6, subclass: 'Life Domain' }], hp: hp(20), featuresAndTraits: [CHANNEL, PRESERVE], ...extra });
const setSheet = (id: string, data: Extra) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const read = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number; temporary: number }; deathSaves?: Extra; conditions?: string[]; featuresAndTraits: Array<{ pool?: { used: number }; uses?: { used: number } }> };
const poolUsed = async () => (await read(healerId)).featuresAndTraits[0].pool!.used;
const conditionsOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.conditions;
const tokenHp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.hp!.current;

const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'neutral', hp: { current: 10, max: 60, temp: 0 }, ...extra,
});
const place = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('oda', 1, { controlledBy: playerId, characterId: healerId, type: 'player', hp: null, ...changes.oda }),
  tok('finn', 2, { controlledBy: otherId, characterId: friendId, type: 'player', hp: null, ...changes.finn }),
  tok('wolf', 2, { position: { x: 1, y: 2 }, statBlock: { creatureType: 'Medium beast' }, ...changes.wolf }),
  tok('husk', 2, { position: { x: 2, y: 2 }, statBlock: { creatureType: 'Medium undead' }, ...changes.husk }),
  tok('far', 12, changes.far),
  tok('lurker', 3, { visible: false, ...changes.lurker }),
]) } });
const use = (targets: Extra[] | undefined, extra: Extra = {}, socket = player) =>
  call(socket, 'feature.heal', { requestId: randomUUID(), characterId: healerId, featureIndex: 0, featureName: 'Lay on Hands', ...(targets && { targets }), ...extra });
const preserve = (targets: Extra[], extra: Extra = {}, socket = player) => use(targets, { featureIndex: 1, featureName: PRESERVE.name, ...extra }, socket);
const affliction = (id: string, target: Extra, more: { hidden?: boolean; incubating?: boolean } = {}) => {
  const found = afflictionById(id)!;
  return prisma.activeEffect.create({ data: { campaignId, ...target, hidden: more.hidden ?? false, effect: toJson(afflictionEffect(found, startState(found, { incubating: more.incubating })).effect) } });
};
/** The diseases and poisons left: a paladin's aura has rows of its own. */
const effects = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).filter((r) => (r.effect as { source: { id?: string } }).source.id?.startsWith('aff:')).length;
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(value) } });
function fight(current = 'oda'): void {
  setState(campaignId, { active: true, round: 1, currentTokenId: current, turnId: randomUUID(), combatants: ['oda', 'finn', 'wolf'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: null })) });
}
const economy = () => getState(campaignId).combatants.find((c) => c.tokenId === 'oda')?.economy;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `heal-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Heal ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Heal ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(paladin()) } })).id;
  healerId = await make(playerId, 'Oda');
  friendId = await make(otherId, 'Finn');
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [healerId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [friendId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Ward', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const connect = async (who: string, id: string) => {
    const socket = await server.connectAndAuth(await server.loginAs(id), campaignId);
    socket.on('effect.hook', ({ text }: { text: string }) => { hooks.push({ to: who, text }); });
    return socket;
  };
  gm = await connect('gm', gmId);
  player = await connect('player', playerId);
  other = await connect('other', otherId);
  gm.on('dice.rolled', (roll) => { rolls.push(roll); });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({ standardActions: 'auto' });
  await setSheet(healerId, paladin());
  await setSheet(friendId, { characterName: 'Finn', level: 6, classes: [{ name: 'Fighter', level: 6 }], hp: hp(5), featuresAndTraits: [] });
  await place();
  clearState(campaignId);
  hooks.length = 0;
  rolls.length = 0;
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('Lay on Hands', () => {
  it('heals another at once from the pool, with a line in the log and a word to the DM alone', async () => {
    expect(await use([{ tokenId: 'finn', points: 12 }])).toEqual({ ok: true, total: 12, points: { spent: 12, left: 18 }, healed: [{ tokenId: 'finn', gained: 12 }] });
    expect((await read(friendId)).hp.current).toBe(17);
    expect(await poolUsed()).toBe(12);
    expect(rolls).toContainEqual(expect.objectContaining({ kind: 'heal', purpose: 'Lay on Hands healing', result: 12 }));
    expect(hooks).toEqual([{ to: 'gm', text: 'Lay on Hands: finn: 12 hit points' }]);
  });

  it('heals its user, where the sheet healed and the sheet that spends are one', async () => {
    expect(await use(undefined, { targets: [{ characterId: healerId, points: 9 }] })).toMatchObject({ ok: true });
    expect((await read(healerId)).hp.current).toBe(29);
    expect(await poolUsed()).toBe(9);
  });

  it('wakes a creature at 0 hit points and clears its death saves', async () => {
    await setSheet(friendId, { characterName: 'Finn', level: 6, classes: [{ name: 'Fighter', level: 6 }], hp: hp(0), deathSaves: { successes: 1, failures: 2 }, featuresAndTraits: [] });
    await automation({ standardActions: 'auto', deathSaves: 'auto' });
    expect((await use([{ tokenId: 'finn', points: 1 }])).ok).toBe(true);
    expect(await read(friendId)).toMatchObject({ hp: { current: 1 }, deathSaves: { successes: 0, failures: 0 } });
  });

  it('is answered as done where telling of it fails, so nobody is asked to try again', async () => {
    const before = (await read(friendId)).hp.current;
    const failing = jest.spyOn(wsUtils, 'emitCharacterUpdated').mockImplementation(async (_campaign, character) => { if (character.id === healerId) throw new Error('no connection'); });
    try {
      const requestId = randomUUID();
      const answer = await use([{ tokenId: 'finn', points: 5 }], { requestId });
      expect(answer).toMatchObject({ ok: true, total: 5, points: { spent: 5, left: 25 }, warning: expect.stringContaining('It counted') });
      expect(await use([{ tokenId: 'finn', points: 5 }], { requestId })).toEqual({ ...answer, repeated: true });
    } finally { failing.mockRestore(); }
    expect([await poolUsed(), (await read(friendId)).hp.current]).toEqual([5, before + 5]);
  });

  it('spends and heals once for one request id, also at the same moment, and two at once never spend a point twice', async () => {
    const requestId = randomUUID();
    const answers = await Promise.all([1, 2, 3].map(() => use([{ tokenId: 'finn', points: 5 }], { requestId })));
    expect(answers.map((a) => (a as { repeated?: true }).repeated)).toEqual([undefined, true, true]);
    expect(new Set(answers.map((a) => JSON.stringify({ ...a, repeated: undefined }))).size).toBe(1);
    expect(await poolUsed()).toBe(5);
    expect((await read(friendId)).hp.current).toBe(10);
    const both = await Promise.all([1, 2].map(() => use([{ tokenId: 'finn', points: 20 }])));
    expect(both.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await poolUsed()).toBe(25);
    expect((await read(friendId)).hp.current).toBe(30);
  });

  it('two paladins who heal each other at the same moment both do', async () => {
    await setSheet(friendId, paladin({ hp: hp(5) }));
    const back = call(other, 'feature.heal', { requestId: randomUUID(), characterId: friendId, featureIndex: 0, featureName: 'Lay on Hands', targets: [{ tokenId: 'oda', points: 4 }] });
    const [a, b] = await Promise.all([use([{ tokenId: 'finn', points: 3 }]), back]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect([(await read(healerId)).hp.current, (await read(friendId)).hp.current]).toEqual([24, 8]);
  });

  it('refuses more than the pool holds, no points, a stranger\'s character and a feature that moved, and spends nothing', async () => {
    fight();
    expect((await use([{ tokenId: 'finn', points: 31 }])).error).toBe('Lay on Hands has only 30 points to give');
    expect((await use([{ tokenId: 'finn', points: 31 }], {}, gm)).ok).toBe(false);
    expect((await use([{ tokenId: 'finn' }])).ok).toBe(false);
    expect((await use([{ tokenId: 'finn', points: 1 }, { tokenId: 'oda', points: 1 }])).ok).toBe(false);
    expect((await use([{ tokenId: 'finn', points: 1 }], {}, other)).ok).toBe(false);
    expect((await use([{ tokenId: 'finn', points: 1 }], { featureName: 'Divine Sense' })).ok).toBe(false);
    expect(await poolUsed()).toBe(0);
    expect(economy()).toBeUndefined();
    expect(rolls).toEqual([]);
  });

  it('asks a player back past a touch, tells the DM, and answers a hidden creature as one that is not there', async () => {
    expect(await use([{ tokenId: 'far', points: 3 }])).toMatchObject({ ok: false, ask: 'range' });
    expect(await poolUsed()).toBe(0);
    expect((await use([{ tokenId: 'far', points: 3 }], { anyway: true })).ok).toBe(true);
    expect(await use([{ tokenId: 'far', points: 3 }], {}, gm)).toMatchObject({ ok: true, warning: expect.stringMatching(/feet away/) });
    expect(await tokenHp('far')).toBe(16);
    expect(await use([{ tokenId: 'lurker', points: 3 }])).toEqual(await use([{ tokenId: 'nobody', points: 3 }]));
  });

  it('gives an undead nothing and answers the player as for any creature; only the DM is told', async () => {
    const wolf = await use([{ tokenId: 'wolf', points: 5 }]);
    const husk = await use([{ tokenId: 'husk', points: 5 }]);
    expect(wolf.healed).toEqual([{ tokenId: 'wolf' }]);
    expect(husk).toEqual({ ...wolf, points: { spent: 5, left: 20 }, healed: [{ tokenId: 'husk' }] });
    expect([await tokenHp('wolf'), await tokenHp('husk')]).toEqual([15, 10]);
    await place({ wolf: { hp: { current: 60, max: 60, temp: 0 } } });
    expect(await use([{ tokenId: 'wolf', points: 5 }])).toEqual({ ...wolf, points: { spent: 5, left: 15 } });
    expect(hooks.map((h) => h.to)).toEqual(['gm', 'gm', 'gm']);
    expect(hooks[1].text).toContain('no effect on an undead');
  });

  it('takes the action in a fight: a second use that turn is refused and spends nothing', async () => {
    fight();
    expect((await use([{ tokenId: 'finn', points: 2 }])).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: false });
    expect((await use([{ tokenId: 'finn', points: 2 }])).error).toBe('The action is used this turn');
    expect(await poolUsed()).toBe(2);
    await automation({ standardActions: 'suggest' });
    expect(await use([{ tokenId: 'finn', points: 2 }])).toMatchObject({ ok: true, warning: 'The action is used this turn' });
  });

  it('does nothing for a healer that cannot act', async () => {
    await setSheet(healerId, paladin({ conditions: ['stunned'] }));
    expect((await use([{ tokenId: 'finn', points: 2 }])).error).toBe('Stunned: no actions');
    expect(await poolUsed()).toBe(0);
  });
});

describe('5 points for a disease or a poison', () => {
  it('end those the table sees, each for itself, and heal beside', async () => {
    await affliction('sight-rot', { targetCharacterId: friendId });
    await affliction('sewer-plague', { targetCharacterId: friendId });
    expect(await use([{ tokenId: 'finn', cures: 2, points: 3 }])).toMatchObject({ ok: true, points: { spent: 13 }, healed: [{ gained: 3 }] });
    expect(await effects()).toBe(0);
    expect((await read(friendId)).hp.current).toBe(8);
  });

  it('take off the poisoned condition, given by an effect or ticked by hand', async () => {
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'finn' }], effect: { name: 'Venom', source: { kind: 'condition', name: 'Venom' }, modifiers: [{ kind: 'condition', condition: 'poisoned' }], duration: { until: 'manual' } } });
    expect((await read(friendId)).conditions?.map((c) => c.toLowerCase())).toContain('poisoned');
    expect((await use([{ tokenId: 'finn', cures: 1 }])).ok).toBe(true);
    expect((await read(friendId)).conditions ?? []).toEqual([]);
    await place({ wolf: { conditions: ['Poisoned'] } });
    expect((await use([{ tokenId: 'wolf', cures: 1 }])).ok).toBe(true);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'wolf')!.conditions).toEqual([]);
    expect(await poolUsed()).toBe(10);
  });

  it('ask and answer the same with and without a disease only the DM knows of, end it all the same, and tell the DM alone', async () => {
    const clean = await use([{ tokenId: 'wolf', cures: 1 }]);
    expect(clean).toMatchObject({ ok: false, ask: 'cures' });
    const spent = await use([{ tokenId: 'wolf', cures: 1 }], { anyway: true });
    await setSheet(healerId, paladin());
    await affliction('sewer-plague', { targetTokenId: 'wolf' }, { hidden: true, incubating: true });
    expect(await use([{ tokenId: 'wolf', cures: 1 }])).toEqual(clean);
    expect(await use([{ tokenId: 'wolf', cures: 1 }], { anyway: true })).toEqual(spent);
    expect(await effects()).toBe(0);
    expect(hooks.at(-1)).toEqual({ to: 'gm', text: expect.stringContaining('ended Sewer Plague') });
    expect(hooks.every((h) => h.to === 'gm')).toBe(true);
  });

  it('end the poison ticked by hand before a disease only the DM knows of, and count it beside a visible one', async () => {
    await place({ wolf: { conditions: ['Poisoned'] } });
    await affliction('sewer-plague', { targetTokenId: 'wolf' }, { hidden: true, incubating: true });
    expect((await use([{ tokenId: 'wolf', cures: 1 }])).ok).toBe(true);
    expect(await effects()).toBe(1);
    expect(await conditionsOf('wolf')).toEqual([]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place({ wolf: { conditions: ['Poisoned'] } });
    await affliction('sight-rot', { targetTokenId: 'wolf' });
    // Two are seen, so two are not asked about; both end.
    expect(await use([{ tokenId: 'wolf', cures: 2 }])).toMatchObject({ ok: true, points: { spent: 10 } });
    expect(await effects()).toBe(0);
    expect(await conditionsOf('wolf')).toEqual([]);
  });

  it('ask the same of a creature a hidden effect poisons as of one with nothing', async () => {
    const clean = await use([{ tokenId: 'finn', cures: 1 }]);
    expect(clean).toMatchObject({ ok: false, ask: 'cures' });
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'finn' }], hidden: true, effect: { name: 'Venom', source: { kind: 'condition', name: 'Venom' }, modifiers: [{ kind: 'condition', condition: 'poisoned' }], duration: { until: 'manual' } } });
    expect((await read(friendId)).conditions?.map((c) => c.toLowerCase())).toContain('poisoned');
    expect(await use([{ tokenId: 'finn', cures: 1 }])).toEqual(clean);
    // Marked DM only on the token: as little.
    await place({ wolf: { conditions: ['Poisoned'], hiddenConditions: ['Poisoned'] } });
    expect(await use([{ tokenId: 'wolf', cures: 1 }])).toEqual(clean);
  });

  it('do nothing for an undead', async () => {
    await affliction('sight-rot', { targetTokenId: 'husk' });
    expect((await use([{ tokenId: 'husk', cures: 1 }])).ok).toBe(true);
    expect(await effects()).toBe(1);
  });
});

describe('Preserve Life', () => {
  beforeEach(() => setSheet(healerId, cleric()));
  const channel = async () => (await read(healerId)).featuresAndTraits[0].uses!.used;

  it('shares out 30 points at cleric 6, to no more than half of a maximum, for a use of Channel Divinity, twice', async () => {
    expect(await preserve([{ tokenId: 'finn', points: 20 }, { tokenId: 'wolf', points: 10 }])).toMatchObject({ ok: true, points: { spent: 30, left: 0 }, healed: [{ tokenId: 'finn', gained: 15 }, { tokenId: 'wolf' }] });
    expect((await read(friendId)).hp.current).toBe(20);
    expect(await tokenHp('wolf')).toBe(20);
    expect(await channel()).toBe(1);
    expect((await preserve([{ tokenId: 'wolf', points: 30 }])).ok).toBe(true);
    expect(await tokenHp('wolf')).toBe(30);
    expect((await preserve([{ tokenId: 'wolf', points: 1 }])).ok).toBe(false);
    expect(await channel()).toBe(2);
  });

  it('refuses 31 points, reaches 30 feet, and leaves an old pool of its own alone', async () => {
    await setSheet(healerId, cleric({ featuresAndTraits: [CHANNEL, { ...PRESERVE, pool: { max: { class: 'cleric', times: 5 }, used: 30, recharge: 'short' } }] }));
    expect((await preserve([{ tokenId: 'finn', points: 31 }])).ok).toBe(false);
    expect(await preserve([{ tokenId: 'far', points: 5 }])).toMatchObject({ ask: 'range' });
    expect((await preserve([{ tokenId: 'finn', points: 5 }])).ok).toBe(true);
    expect((await read(healerId)).featuresAndTraits[1].pool!.used).toBe(30);
    expect(await channel()).toBe(1);
  });

  it('gives a character named twice, by two of its tokens, both shares once', async () => {
    await place({ far: { characterId: friendId, position: { x: 3, y: 1 }, hp: null } });
    expect((await preserve([{ tokenId: 'finn', points: 4 }, { tokenId: 'far', points: 4 }])).ok).toBe(true);
    expect((await read(friendId)).hp.current).toBe(13);
  });
});

describe('what goes out, and what goes wrong', () => {
  it('sends the healer\'s sheet with the hit points it has, also healed after another', async () => {
    await setSheet(healerId, cleric({ hp: hp(4) }));
    const sheets: Array<{ hp: { current: number } }> = [];
    const listen = ({ character }: { character?: { id: string; data: { hp: { current: number } } } }) => { if (character?.id === healerId) sheets.push(character.data); };
    player.on('character.updated', listen);
    expect((await preserve([{ tokenId: 'finn', points: 3 }, { tokenId: 'oda', points: 7 }])).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    player.off('character.updated', listen);
    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets.at(-1)!.hp.current).toBe(11);
  });

  it('a healer whose token is on another map is out of range', async () => {
    const all = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(all.filter((t) => t.id !== 'oda')) } });
    const elsewhere = await prisma.map.create({ data: {
      campaignId, name: 'Attic', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(all.filter((t) => t.id === 'oda')),
    } });
    expect(await use([{ tokenId: 'finn', points: 1 }])).toMatchObject({ ok: false, ask: 'range', error: expect.stringMatching(/another map/) });
    expect(await use([{ tokenId: 'finn', points: 1 }], {}, gm)).toMatchObject({ ok: true, warning: expect.stringMatching(/another map/) });
    await prisma.map.delete({ where: { id: elsewhere.id } });
  });

  it('measures for a player only to a token they are sent', async () => {
    // Finn's hidden token stands first and far, the one that is sent beside Oda; then the hidden one alone is near.
    const at = async (hidden: number, shown: number) => {
      const all = readTokens((await place({ finn: { position: { x: hidden, y: 1 }, visible: false } })).tokens);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...all, { ...all.find((t) => t.id === 'finn')!, id: 'finn2', visible: true, position: { x: shown, y: 1 } }]) } });
    };
    const heal = () => use(undefined, { targets: [{ characterId: friendId, points: 1 }] });
    await at(15, 2);
    expect((await heal()).ok).toBe(true);
    await at(2, 9);
    expect(await heal()).toMatchObject({ ok: false, ask: 'range', error: expect.stringMatching(/40 feet away/) });
    // One under the map's manual fog counts as one that is not sent.
    const revealed = new Array(200).fill(true);
    revealed[(9 - 1) * 20 + 2] = false;
    await prisma.map.updateMany({ where: { campaignId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 10, cellPx: 50, revealed }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => ({ ...t, visible: true }))) } });
    expect(await heal()).toMatchObject({ ok: false, ask: 'range', error: expect.stringMatching(/40 feet away/) });
    await prisma.map.updateMany({ where: { campaignId }, data: { fogEnabled: false } });
    expect((await heal()).ok).toBe(true);
  });

  it('a send that fails after the healing keeps the use, the total and the other creatures', async () => {
    await setSheet(healerId, cleric());
    const real = damage.healToken;
    const spy = jest.spyOn(damage, 'healToken').mockImplementationOnce(async (...args) => { await real(...args); throw new Error('boom'); }).mockImplementation(real);
    const answer = await preserve([{ tokenId: 'wolf', points: 5 }, { tokenId: 'finn', points: 6 }]);
    spy.mockRestore();
    expect(answer).toEqual({ ok: true, total: 11, points: { spent: 11, left: 19 }, healed: [{ tokenId: 'wolf' }, { tokenId: 'finn', gained: 6 }] });
    expect(await tokenHp('wolf')).toBe(15);
    expect((await read(healerId)).featuresAndTraits[0].uses!.used).toBe(1);
  });

  it('a creature that could not be healed is told, the others are healed', async () => {
    await setSheet(healerId, cleric());
    const spy = jest.spyOn(damage, 'healToken').mockRejectedValueOnce(new Error('boom'));
    const answer = await preserve([{ tokenId: 'finn', points: 6 }, { tokenId: 'wolf', points: 5 }]);
    spy.mockRestore();
    expect(answer).toMatchObject({ ok: true, total: 11, warning: 'Not every creature was healed' });
    expect(await tokenHp('wolf')).toBe(10);
    expect((await read(friendId)).hp.current).toBe(11);
  });

  it('where nothing was written, nothing is spent', async () => {
    fight();
    const spy = jest.spyOn(damage, 'healToken').mockRejectedValueOnce(new Error('boom'));
    expect((await use([{ tokenId: 'wolf', points: 5 }])).ok).toBe(false);
    spy.mockRestore();
    expect(await poolUsed()).toBe(0);
    expect(economy()).toMatchObject({ action: false });
  });

  it('where nothing was written, gives back nothing of an earlier act with the same request id', async () => {
    fight();
    changeEconomy(campaignId, 'oda', (e) => takeTurn(e, 'seen-before', { kind: 'slot', slot: 'bonus' }, undefined).economy);
    const before = economy();
    const spy = jest.spyOn(damage, 'healToken').mockRejectedValueOnce(new Error('boom'));
    expect((await use([{ tokenId: 'wolf', points: 5 }], { requestId: 'seen-before' })).ok).toBe(false);
    spy.mockRestore();
    expect(economy()).toEqual(before);
  });

  it('a dead character gains nothing, and the DM and its owner are told why', async () => {
    await setSheet(friendId, { characterName: 'Finn', level: 6, classes: [{ name: 'Fighter', level: 6 }], hp: hp(0), deathSaves: { successes: 0, failures: 3 }, featuresAndTraits: [] });
    expect((await use([{ tokenId: 'finn', points: 5 }])).ok).toBe(true);
    expect((await read(friendId)).hp.current).toBe(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(hooks.filter((h) => h.text.startsWith('Healing: ')).map((h) => h.to).sort()).toEqual(['gm', 'other']);
  });

  it('a sheet that lists Lay on Hands without its pool is told to update its features', async () => {
    await setSheet(healerId, paladin({ featuresAndTraits: ['Lay on Hands'] }));
    expect((await use([{ tokenId: 'finn', points: 5 }])).error).toMatch(/update the character's features first/);
  });
});

describe('healing oneself by a roll or a number', () => {
  it('Second Wind takes the bonus action and its use, and gives 1d10 + the fighter level as logged', async () => {
    await setSheet(healerId, { characterName: 'Oda', level: 6, classes: [{ name: 'Fighter', level: 6 }], hp: hp(5), featuresAndTraits: [{ name: 'Second Wind', description: '', uses: uses(1) }] });
    fight();
    const answer = await use(undefined, { featureName: 'Second Wind' });
    expect(answer.ok).toBe(true);
    expect(answer.total).toBeGreaterThanOrEqual(7);
    expect(answer.total).toBeLessThanOrEqual(16);
    expect((await read(healerId)).hp.current).toBe(5 + answer.total!);
    expect(rolls.map((r) => r.result)).toEqual([answer.total]);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    expect((await use(undefined, { featureName: 'Second Wind' })).error).toBe('No uses of Second Wind left');
    expect((await use([{ tokenId: 'finn' }], { featureName: 'Second Wind' })).error).toBe('That heals only its user');
  });

  it('a healing reroll rule holds for the first throw too: the sheet, the answer and the log agree, with a token and without', async () => {
    const features = [{ name: 'Second Wind', description: '', uses: uses(1) }, { name: 'Test Mender', description: '', reroll: { type: 'reroll', on: ['heal'], atMost: 9 } }];
    for (const placed of [true, false]) {
      await setSheet(healerId, { characterName: 'Oda', level: 6, classes: [{ name: 'Fighter', level: 6 }], hp: hp(5), featuresAndTraits: features });
      if (!placed) await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([]) } });
      rolls.length = 0;
      // A 1 first, a 10 on the reroll: 10 + the fighter level.
      const random = jest.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.95);
      const answer = await use(undefined, { featureName: 'Second Wind' });
      random.mockRestore();
      expect(answer).toMatchObject({ ok: true, total: 16 });
      expect((await read(healerId)).hp.current).toBe(21);
      await new Promise((r) => setTimeout(r, 100));
      expect(rolls.map((r) => r.result)).toEqual([16]);
    }
  });

  it('Wholeness of Body gives three times the monk level', async () => {
    await setSheet(healerId, { characterName: 'Oda', level: 6, classes: [{ name: 'Monk', level: 6, subclass: 'Way of the Open Hand' }], hp: hp(5), featuresAndTraits: [{ name: 'Wholeness of Body', description: '', uses: uses(1) }] });
    expect(await use(undefined, { featureName: 'Wholeness of Body' })).toMatchObject({ ok: true, total: 18, healed: [{ gained: 18 }] });
    expect((await read(healerId)).hp.current).toBe(23);
  });
});

describe('a feature of the book of feats: a kit, Hit Dice, and several creatures at once', () => {
  const own = (name: string, heal: Extra) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'heal', ...heal }] }] });
  const mend = own('Test Mend', { amount: 4, hitDice: true, kit: true, to: 'one', feet: 5, action: 'action', oncePerTarget: 'short' });
  const rally = own('Test Rally', { amount: 8, temp: true, to: 'several', atMost: 2, feet: 30, action: 'action', oncePerTarget: 'short' });
  const using = (name: string, targets: Extra[], socket = player) => use(targets, { featureName: name }, socket);
  const kit = (used: number) => ({ name: "Healer's Kit", quantity: 1, charges: { max: 10, used, recharge: 'none' } });
  const kitUsed = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: healerId } })).data as unknown as { inventory: Array<{ charges: { used: number } }> }).inventory[0].charges.used;

  it('adds the healed creature\'s own Hit Dice, takes one of the kit, and works on each once', async () => {
    await setSheet(healerId, paladin({ featuresAndTraits: [mend], inventory: [kit(3)] }));
    await place({ wolf: { statBlock: { creatureType: 'Medium beast', hitDice: '2d8 + 2' } } });
    expect(await using('Test Mend', [{ tokenId: 'finn' }])).toMatchObject({ ok: true, total: 4, healed: [{ gained: 10 }] });
    expect((await read(friendId)).hp.current).toBe(15);
    expect(await using('Test Mend', [{ tokenId: 'wolf' }])).toMatchObject({ ok: true });
    expect(await tokenHp('wolf')).toBe(16);
    expect(await kitUsed()).toBe(5);
    expect(await using('Test Mend', [{ tokenId: 'finn' }])).toMatchObject({ ok: false });
    expect(await kitUsed()).toBe(5);
  });

  it('is refused without a kit, the DM warned', async () => {
    await setSheet(healerId, paladin({ featuresAndTraits: [mend], inventory: [{ ...kit(10) }] }));
    expect(await using('Test Mend', [{ tokenId: 'finn' }])).toEqual({ ok: false, error: "No use of a healer's kit left" });
    expect(await using('Test Mend', [{ tokenId: 'finn' }], gm)).toMatchObject({ ok: true, warning: expect.stringContaining("healer's kit") });
  });

  it('gives several creatures the whole amount as temporary hit points, no more of them than it says', async () => {
    await setSheet(healerId, paladin({ featuresAndTraits: [rally] }));
    expect(await using('Test Rally', [{ tokenId: 'oda' }, { tokenId: 'finn' }, { tokenId: 'wolf' }])).toEqual({ ok: false, error: 'That reaches at most 2 creatures' });
    expect(await using('Test Rally', [{ tokenId: 'oda' }, { tokenId: 'finn' }])).toMatchObject({ ok: true });
    expect([(await read(healerId)).hp.temporary, (await read(friendId)).hp.temporary]).toEqual([8, 8]);
    expect(await using('Test Rally', [{ tokenId: 'finn' }])).toMatchObject({ ok: false });
  });
});

describe('a feature that gives an effect', () => {
  const NAME = 'Test Blessing';
  const giving = (heal: Extra = {}, gives: Extra = {}, more: Extra = {}) => paladin({ featuresAndTraits: [{ name: NAME, description: '', uses: uses(3), ...more, effects: [{ name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [
    { kind: 'heal', to: 'one', feet: 5, action: 'action', gives: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 10 }, ...gives }, ...heal },
  ] }] }] });
  const bless = (targets: Extra[] | undefined, extra: Extra = {}, socket = player) => use(targets, { featureName: NAME, ...extra }, socket);
  const used = async () => (await read(healerId)).featuresAndTraits[0].uses!.used;
  const rows = async () => (await prisma.activeEffect.findMany({ where: { campaignId, effect: { path: ['source', 'name'], equals: NAME } }, orderBy: { createdAt: 'asc' } }))
    .map((r) => ({ on: r.targetCharacterId === friendId ? 'finn' : r.targetCharacterId === healerId ? 'oda' : r.targetTokenId, pending: r.pending, name: (r.effect as { name: string }).name, rounds: r.remainingRounds, state: (r.effect as { inState?: { key: string } }).inState?.key }));

  it('goes on with its time for one use and its action, once for one request id, with no roll', async () => {
    await automation({ standardActions: 'auto', effects: 'auto' });
    await setSheet(healerId, giving({}, { name: 'Test Light', state: 'test-light' }));
    fight();
    const requestId = randomUUID();
    const twice = await Promise.all([bless([{ characterId: friendId }], { requestId }), bless([{ characterId: friendId }], { requestId })]);
    for (const answer of twice) expect(answer).toMatchObject({ ok: true, total: 0 });
    expect(await rows()).toEqual([{ on: 'finn', pending: false, name: 'Test Light', rounds: 10, state: 'test-light' }]);
    expect(await used()).toBe(1);
    expect(economy()).toMatchObject({ action: true });
    expect(rolls).toEqual([]);
    expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: false });
    expect(await used()).toBe(1);
  });

  it('used again at once takes the place of its earlier one there; one that holds only once ends everywhere else', async () => {
    await automation({ standardActions: 'auto', effects: 'auto' });
    await setSheet(healerId, giving());
    for (const on of [{ characterId: friendId }, { characterId: friendId }, { characterId: healerId }]) expect(await bless([on])).toMatchObject({ ok: true });
    expect((await rows()).map((r) => r.on)).toEqual(['finn', 'oda']);
    expect(await used()).toBe(3);
    await setSheet(healerId, giving({ free: true }, { single: true }, { uses: uses(1, 1) }));
    expect(await bless([{ tokenId: 'wolf' }])).toMatchObject({ ok: true });
    expect((await rows()).map((r) => r.on)).toEqual(['wolf']);
    expect(await used()).toBe(1);
  });

  it('waits for the DM where the campaign suggests, and is refused where effects are kept by hand, with nothing spent', async () => {
    await automation({ standardActions: 'auto', effects: 'suggest' });
    await setSheet(healerId, giving({ to: 'several', atMost: 2 }));
    expect(await bless([{ characterId: friendId }, { characterId: healerId }])).toMatchObject({ ok: true, warning: `${NAME} waits for the DM` });
    expect((await rows()).map((r) => [r.on, r.pending]).sort()).toEqual([['finn', true], ['oda', false]]);
    expect(await used()).toBe(1);
    await automation({ standardActions: 'auto', effects: 'manual' });
    fight();
    expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: false, error: expect.stringMatching(/by hand/) });
    expect(await used()).toBe(1);
    expect(economy()?.action ?? false).toBe(false);
  });

  it('an earlier effect runs on while the new one waits, stays when that is declined, and ends when it is accepted', async () => {
    const all = async () => (await rows()).map((r) => [r.on, r.pending]);
    const waiting = async () => (await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, pending: true } })).id;
    for (const single of [false, true]) {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await automation({ standardActions: 'auto', effects: 'suggest' });
      await setSheet(healerId, giving({}, single ? { single: true } : {}));
      const first = single ? 'oda' : 'finn';
      expect(await bless([{ characterId: single ? healerId : friendId }])).toMatchObject({ ok: true });
      if (!single) expect(await call(gm, 'effect.accept', { id: await waiting() })).toMatchObject({ ok: true });
      expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: true });
      expect(await all()).toEqual([[first, false], ['finn', true]]);
      expect(await call(gm, 'effect.end', { id: await waiting() })).toMatchObject({ ok: true });
      expect(await all()).toEqual([[first, false]]);
      expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: true });
      expect(await call(gm, 'effect.accept', { id: await waiting() })).toMatchObject({ ok: true });
      expect(await all()).toEqual([['finn', false]]);
    }
  });

  it('gives its temporary hit points as it takes force, once: at once, or when the DM accepts it', async () => {
    const temporary = async () => (await read(friendId)).hp.temporary;
    const gives = { modifiers: [{ kind: 'tempHp', amount: 7 }], single: true };
    await setSheet(friendId, paladin({ hp: hp(10) }));
    await setSheet(healerId, giving({}, gives));
    await automation({ standardActions: 'auto', effects: 'suggest' });
    expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: true });
    expect(await temporary()).toBe(0);
    expect(await call(gm, 'effect.accept', { id: (await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, pending: true } })).id })).toMatchObject({ ok: true });
    expect(await temporary()).toBe(7);
    await automation({ standardActions: 'auto', effects: 'auto' });
    // The earlier one ends with its points, on whoever it was.
    expect(await bless([{ characterId: healerId }])).toMatchObject({ ok: true });
    expect([await temporary(), (await read(healerId)).hp.temporary]).toEqual([0, 7]);
  });

  it('reaches as many as it says, only others where it says so, asks past its range, and knows nothing of a creature not in sight', async () => {
    await automation({ standardActions: 'auto', effects: 'auto' });
    await setSheet(healerId, giving({ to: 'several', atMost: { ability: 'cha', min: 1 }, others: true }));
    expect(await bless([{ characterId: friendId }, { tokenId: 'wolf' }])).toMatchObject({ ok: false, error: 'That reaches at most 1 creature' });
    for (const self of [undefined, [{ characterId: healerId }], [{ tokenId: 'oda' }]]) expect(await bless(self)).toMatchObject({ ok: false, error: 'That is for another creature, not its user' });
    expect(await bless([{ tokenId: 'far' }])).toMatchObject({ ok: false, ask: 'range' });
    expect(await bless([{ tokenId: 'lurker' }])).toEqual(await bless([{ tokenId: 'nobody' }]));
    expect(await rows()).toEqual([]);
    expect(await used()).toBe(0);
  });

  it('is refused with no use left, and two at once never take the last one twice', async () => {
    await automation({ standardActions: 'manual', effects: 'auto' });
    await setSheet(healerId, giving({}, {}, { uses: uses(1) }));
    const both = await Promise.all([bless([{ characterId: friendId }]), bless([{ characterId: healerId }])]);
    expect(both.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await used()).toBe(1);
    expect(await rows()).toHaveLength(1);
  });

  describe('bound to its user\'s rage', () => {
    const gift = (gives: Extra = {}) => giving({ to: 'several', atMost: 5, others: true, action: undefined }, { duration: { rounds: 100 }, whileRage: true, userTempHp: 5, ...gives });
    const rage = (to: Extra = { targetCharacterId: healerId }) => prisma.activeEffect.create({ data: { campaignId, ...to, appliedById: gmId, effect: toJson({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } }) } });

    it('is refused while its user does not rage, with nothing spent', async () => {
      await automation({ standardActions: 'auto', effects: 'auto' });
      await setSheet(healerId, gift());
      expect(await bless([{ characterId: friendId }])).toEqual({ ok: false, error: `${NAME} works only while raging` });
      await rage({ targetCharacterId: friendId });
      expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: false });
      expect([await used(), (await rows()).length]).toEqual([0, 0]);
    });

    it('takes no action, gives its user temporary hit points for each creature, and ends with that rage', async () => {
      await automation({ standardActions: 'auto', effects: 'auto' });
      await setSheet(healerId, gift());
      fight();
      const { id } = await rage();
      expect(await bless([{ characterId: friendId }, { tokenId: 'wolf' }])).toMatchObject({ ok: true });
      expect((await rows()).map((r) => r.on).sort()).toEqual(['finn', 'wolf']);
      expect([(await read(healerId)).hp.temporary, economy()?.action ?? false, economy()?.bonus ?? false, await used()]).toEqual([10, false, false, 1]);
      expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
      for (let i = 0; i < 60 && (await rows()).length > 0; i += 1) await new Promise((r) => setTimeout(r, 50));
      expect(await rows()).toEqual([]);
    });

    it('gives its user nothing before the DM accepts it, then for each creature accepted', async () => {
      await automation({ standardActions: 'auto', effects: 'suggest' });
      await setSheet(healerId, gift());
      await rage();
      const temporary = async () => (await read(healerId)).hp.temporary;
      expect(await bless([{ characterId: friendId }, { tokenId: 'wolf' }])).toMatchObject({ ok: true });
      expect(await temporary()).toBe(0);
      const waiting = await prisma.activeEffect.findMany({ where: { campaignId, pending: true } });
      expect(waiting).toHaveLength(2);
      for (const [i, { id }] of waiting.entries()) {
        expect(await call(gm, 'effect.accept', { id })).toMatchObject({ ok: true });
        expect(await temporary()).toBe(5 * (i + 1));
      }
    });

    it('gives its user for a creature accepted later its own share alone, once the first is spent', async () => {
      await automation({ standardActions: 'auto', effects: 'suggest' });
      await setSheet(healerId, gift());
      await rage();
      expect(await bless([{ characterId: friendId }, { tokenId: 'wolf' }])).toMatchObject({ ok: true });
      const [first, second] = await prisma.activeEffect.findMany({ where: { campaignId, pending: true } });
      expect(await call(gm, 'effect.accept', { id: first.id })).toMatchObject({ ok: true });
      await call(gm, 'character.hp.update', { characterId: healerId, delta: -5 });
      expect((await read(healerId)).hp.temporary).toBe(0);
      expect(await call(gm, 'effect.accept', { id: second.id })).toMatchObject({ ok: true });
      expect((await read(healerId)).hp.temporary).toBe(5);
    });

    it('that holds only once ends the earlier one everywhere, and with that rage', async () => {
      await automation({ standardActions: 'auto', effects: 'auto' });
      await setSheet(healerId, gift({ single: true }));
      const { id } = await rage();
      expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: true });
      expect(await bless([{ tokenId: 'wolf' }])).toMatchObject({ ok: true });
      expect((await rows()).map((r) => r.on)).toEqual(['wolf']);
      await call(gm, 'effect.end', { id });
      for (let i = 0; i < 60 && (await rows()).length > 0; i += 1) await new Promise((r) => setTimeout(r, 50));
      expect(await rows()).toEqual([]);
    });

    it('ends what still waits for the DM too, and leaves what another feature gave', async () => {
      await automation({ standardActions: 'auto', effects: 'suggest' });
      await setSheet(healerId, giving());
      expect(await bless([{ characterId: healerId }])).toMatchObject({ ok: true });
      await setSheet(healerId, gift({ name: 'Test Hunt' }));
      const { id } = await rage();
      expect(await bless([{ characterId: friendId }])).toMatchObject({ ok: true });
      expect((await rows()).map((r) => r.pending)).toEqual([false, true]);
      await call(gm, 'effect.end', { id });
      for (let i = 0; i < 60 && (await rows()).length > 1; i += 1) await new Promise((r) => setTimeout(r, 50));
      expect((await rows()).map((r) => r.on)).toEqual(['oda']);
    });
  });

  it('puts half cover about a creature that has no sheet: an aura it carries', async () => {
    await automation({ standardActions: 'auto', effects: 'auto' });
    await setSheet(healerId, giving({}, { modifiers: [{ kind: 'aura', feet: 10, reach: 'allies', grants: { cover: 'half' } }], duration: { rounds: 600 } }));
    await place({ wolf: { disposition: 'friendly' } });
    expect(await bless([{ tokenId: 'wolf' }])).toMatchObject({ ok: true });
    for (let i = 0; i < 60 && (await rows()).length < 2; i += 1) await new Promise((r) => setTimeout(r, 50));
    // Its own row with the time, and the zone rows of who stands in it: the far ones are out.
    const reached = (await rows()).filter((r) => r.rounds === null).map((r) => r.on);
    expect(reached).toContain('finn');
    expect(reached).not.toContain('far');
  });
});

describe('a feature that brings a creature back', () => {
  const back = { kind: 'feat', owner: '*', name: 'test rekindle' };
  const cry = { kind: 'feat', owner: '*', name: 'test mend' };
  beforeAll(async () => {
    await prisma.featureMapping.create({ data: { ...back, mapping: { revives: { penalty: 4 } } } });
    await prisma.featureMapping.create({ data: { ...cry, mapping: { healsTransformedOnly: true } } });
  });
  afterAll(() => prisma.featureMapping.deleteMany({ where: { OR: [back, cry] } }));
  const heals = (name: string) => ({ name, description: '', uses: uses(1), effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'heal', amount: 3, to: 'several', atMost: 2, action: 'action' }] }] });
  const dead = { characterName: 'Finn', level: 6, classes: [{ name: 'Fighter', level: 6 }], hp: hp(0), deathSaves: { successes: 0, failures: 3 }, featuresAndTraits: [] };
  const rekindle = (name: string, socket = player) => use([{ tokenId: 'finn' }], { featureName: name }, socket);

  it('raises a dead character with the hit points it gives and the penalty, for its use', async () => {
    await setSheet(healerId, paladin({ featuresAndTraits: [heals('Test Rekindle')] }));
    await setSheet(friendId, dead);
    expect((await rekindle('Test Rekindle')).ok).toBe(true);
    const finn = (await read(friendId)) as unknown as { hp: { current: number }; deathSaves: object; activeEffects: Array<{ name: string; fades?: true }> };
    expect(finn).toMatchObject({ hp: { current: 3 }, deathSaves: { successes: 0, failures: 0 }, activeEffects: [{ name: 'Returned from death', fades: true }] });
    expect((await read(healerId)).featuresAndTraits[0].uses!.used).toBe(1);
  });

  it('heals only while its user is transformed, which the DM may set aside', async () => {
    await setSheet(healerId, paladin({ featuresAndTraits: [heals('Test Mend')] }));
    expect(await rekindle('Test Mend')).toMatchObject({ ok: false, error: 'Test Mend is used only while transformed' });
    expect((await read(healerId)).featuresAndTraits[0].uses!.used).toBe(0);
    expect(await rekindle('Test Mend', gm)).toMatchObject({ ok: true, warning: expect.stringMatching(/only while transformed/) });
  });
});
