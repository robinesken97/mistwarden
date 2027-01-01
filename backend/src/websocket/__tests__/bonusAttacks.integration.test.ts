/**
 * Bonus action attacks, shoves and grapples that something done this turn opens (utils/rules/effects/bonusAttacks.ts,
 * services/turnCosts.ts, services/turnEvents.ts), over real sockets: what opens one and for whom, what it takes, whom it is
 * told to, a straight walk after Dash.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearAllState, clearState, flushCombatStates, getState, loadCombatStates, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';
import { clearContests } from '../../services/turnEconomy';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const orders: Record<'gm' | 'player' | 'other', Array<{ combatants: Array<{ tokenId: string; economy: TurnEconomy }> }>> = { gm: [], player: [], other: [] };

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string; groupId?: string | null; warning?: string; economy?: TurnEconomy };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function until<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; ; i++) {
    const value = await read();
    if (ok(value) || i > 60) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const classes = (name: string, level: number, extra: Extra = {}) => ({ level, classes: [{ name, level, ...extra }] });
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = (extra: Extra = {}) => ({
  characterName: 'Brann', race: 'Human', proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 },
  stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(16), wisdom: score(12), charisma: score(14) },
  ...classes('Fighter', 5), ...extra,
});
const setSheet = (extra: Extra) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet(extra)) } });
const automation = (standardActions: string, more: Extra = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ standardActions, ...more }) } });

const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 900, max: 900, temp: 0 }, ...extra,
});
const place = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, hp: null, ...changes.brann }),
  tok('troll', 2, { statBlock: { ac: 10 }, ...changes.troll }),
  tok('mira', 3, { disposition: 'friendly', controlledBy: otherId, statBlock: { ac: 10 }, ...changes.mira }),
]) } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
/** A new fight, or none, with `current` acting. */
function fight(current = 'brann', active = true): void {
  setState(campaignId, { active, round: 1, currentTokenId: active ? current : null, combatants: ['brann', 'troll', 'mira'].map(combatant), turnId: randomUUID() });
}
const economy = (id = 'brann') => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy;

const swing = (extra: Extra = {}, socket = player) =>
  call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId: 'troll', roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5, properties: ['Versatile'] }, ...extra });
/** The feature under test, with its hooks as a sheet stores them. */
const feat = (...hooks: unknown[]) => setSheet({ featuresAndTraits: [{ name: 'Test Feat', description: '', effects: [{ name: 'Test Feat', source: { kind: 'feature', name: 'Test Feat' }, modifiers: hooks.map((hook) => ({ kind: 'bonusAttack', hook })) }] }] });
const HIT = { roll: { expression: '1d1+109' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } };
const MISS = { roll: { expression: '1d1' } };
const unlocked = (extra: Extra = {}, socket = player) => swing({ ...HIT, bonus: 'unlocked', ...extra }, socket);
const shove = (extra: Extra = {}, socket = player) => call(socket, 'contest.start', { tokenId: 'brann', targetTokenId: 'troll', mapId, kind: 'shove', shove: 'push', slot: 'bonus', ...extra });
const NOT_OPEN = 'Nothing this turn has opened that bonus action';
const sent = (who: 'gm' | 'player' | 'other') => orders[who].at(-1)?.combatants.find((c) => c.tokenId === 'brann')?.economy as (TurnEconomy & Extra) | undefined;
const openTo = async (who: 'gm' | 'player' | 'other', some = true) => (await until(() => sent(who), (e) => !some || !!e?.open))?.open;
async function drop(x: number, y = 1): Promise<void> {
  gm.emit('token.move.end', { tokenId: 'brann', mapId, x, y });
  await until(async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; position: { x: number; y: number } }>).find((t) => t.id === 'brann')!.position, (p) => p.x === x && p.y === y);
  await new Promise((r) => setTimeout(r, 60));
}
const lastDamage = async (eventId: string) => ((await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId } })).data as { damage?: { total: number; rollId: string } }).damage!;
const expressionOf = async (eventId: string) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: (await lastDamage(eventId)).rollId } })).expression;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `bonus-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Bonus ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Bonus ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Pit', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const connect = async (who: 'gm' | 'player' | 'other', id: string) => {
    const socket = await server.connectAndAuth(await server.loginAs(id), campaignId);
    socket.on('initiative.state', (state) => { orders[who].push(state); });
    return socket;
  };
  gm = await connect('gm', gmId);
  player = await connect('player', playerId);
  other = await connect('other', otherId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation('auto', { movement: 'auto', attackDamage: 'auto', effects: 'auto' });
  await setSheet({});
  await place();
  clearState(campaignId);
  fight();
  for (const list of Object.values(orders)) list.length = 0;
  clearContests();
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('what opens a bonus action attack', () => {
  const POLE = { on: 'attackAction', with: [{ names: ['glaive', 'halberd'] }], unlock: { do: 'attack', with: [{ names: ['glaive', 'halberd'] }], dice: { count: 1, sides: 4 } } };
  const glaive = { weapon: { name: 'Glaive +1' }, weaponAttack: { range: 10, properties: ['Heavy', 'Reach', 'Two-handed'] } };

  it('the Attack action with a named weapon: told to the holder and the DM alone, taken once with its own dice', async () => {
    await feat(POLE);
    expect(await swing(HIT)).toMatchObject({ ok: true });
    expect(await unlocked(glaive)).toEqual({ ok: false, error: NOT_OPEN });
    fight();
    expect(await swing({ ...HIT, ...glaive })).toMatchObject({ ok: true });
    const offer = [{ feature: 'Test Feat', do: 'attack', with: [{ names: ['glaive', 'halberd'] }], dice: { count: 1, sides: 4 } }];
    expect(await openTo('player')).toEqual(offer);
    expect(await openTo('gm')).toEqual(offer);
    for (const order of orders.other) for (const c of order.combatants) for (const key of ['open', 'events', 'straight']) expect(c.economy).not.toHaveProperty(key);
    for (const who of ['gm', 'player'] as const) for (const order of orders[who]) for (const c of order.combatants) for (const key of ['events', 'straight']) expect(c.economy).not.toHaveProperty(key);
    // Another weapon than the one it opens.
    expect(await unlocked()).toEqual({ ok: false, error: NOT_OPEN });
    const done = await unlocked({ ...glaive, damage: { expression: '1d10+4', parts: [{ expression: '1d10+4', type: 'slashing' }] } });
    expect(done).toMatchObject({ ok: true });
    expect(await expressionOf(done.eventId!)).toBe('1d4+4');
    // The Extra Attack is still there: the bonus action alone was spent.
    expect(economy()).toMatchObject({ bonus: true, attacks: { left: 1, of: 2 } });
    expect((await until(() => sent('player'), (e) => !e?.open))?.open).toBeUndefined();
    expect(await unlocked(glaive)).toMatchObject({ ok: false });
  });

  describe('a spell cast with the action', () => {
    const cast = (name: string, extra: Extra = {}) => call(player, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'brann', targetTokenIds: [], spell: { name: `${name} ${runId}`, ...(name !== 'Spark' && { slotLevel: 1 }) }, ...extra });
    beforeAll(async () => {
      const spell = (name: string, level: number, castingTime = '1 action') => ({ campaignId, name: `${name} ${runId}`, level, castingTime, classes: ['Wizard'] });
      await prisma.spellTemplate.createMany({ data: [spell('Spark', 0), spell('Blast', 1), spell('Quickstep', 1, '1 bonus action')] });
    });
    afterAll(() => prisma.spellTemplate.deleteMany({ where: { campaignId } }));

    it('opens an attack after a cantrip where the hook names cantrips, and after any spell where it names spells', async () => {
      const opened = async (on: string, name: string, more: Extra = {}, extra: Extra = {}) => {
        fight();
        await feat({ on, unlock: { do: 'attack' }, ...more });
        expect(await cast(name, extra)).toMatchObject({ ok: true });
        return (await unlocked()).ok;
      };
      expect(await opened('cantrip', 'Spark')).toBe(true);
      expect(await opened('cantrip', 'Blast')).toBe(false);
      expect(await opened('cast', 'Spark')).toBe(true);
      expect(await opened('cast', 'Blast')).toBe(true);
      expect(await opened('cast', 'Blast', { list: 'wizard' })).toBe(true);
      expect(await opened('cast', 'Blast', { list: 'Bard' })).toBe(false);
      // With the bonus action, or from an item: not the action's own spell.
      expect(await opened('cast', 'Quickstep')).toBe(false);
      expect(await opened('cast', 'Blast', {}, { castFrom: 'item' })).toBe(false);
    });

    it('any weapon takes what a spell opened where the hook names none, a bow too, and what an attack opened stays a melee one', async () => {
      const bow = { weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: ['Ammunition', 'Heavy', 'Two-handed'] } };
      for (const attack of [bow, {}, { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5, properties: [] } }]) {
        fight();
        await feat({ on: 'cantrip', unlock: { do: 'attack' } });
        expect(await cast('Spark')).toMatchObject({ ok: true });
        expect(await unlocked(attack)).toMatchObject({ ok: true });
      }
      fight();
      await feat({ on: 'hit', unlock: { do: 'attack' } });
      expect(await swing(HIT)).toMatchObject({ ok: true });
      expect(await unlocked(bow)).toEqual({ ok: false, error: NOT_OPEN });
    });

    it('stays open once a spell attack has hit or missed, and is no Attack action', async () => {
      for (const roll of [HIT, MISS]) {
        fight();
        await feat({ on: 'cantrip', unlock: { do: 'attack' } }, { on: 'attackAction', unlock: { do: 'shove' } });
        expect(await swing({ ...roll, weapon: undefined, weaponAttack: undefined, spell: { name: `Spark ${runId}` } })).toMatchObject({ ok: true });
        await new Promise((r) => setTimeout(r, 100));
        expect(await shove()).toMatchObject({ ok: false });
        expect(await unlocked()).toMatchObject({ ok: true });
      }
    });
  });

  it('counts one sent twice with one id once, and gives one of two clients at once the attack', async () => {
    await feat(POLE);
    await swing({ ...HIT, ...glaive });
    const requestId = randomUUID();
    const [a, b] = await Promise.all([unlocked({ ...glaive, requestId }), unlocked({ ...glaive, requestId })]);
    expect(a.ok && a.eventId === b.eventId).toBe(true);
    expect(economy()!.counted!.filter((c) => c.unlocked)).toHaveLength(1);
    fight();
    await swing({ ...HIT, ...glaive });
    const second = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
    const both = await Promise.all([unlocked(glaive), unlocked(glaive, second)]);
    second.disconnect();
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });

  it('a hit with an unarmed strike, not a miss and not a hit with a weapon', async () => {
    await feat({ on: 'hit', with: [{ kind: 'unarmed' }, { kind: 'improvised' }], unlock: { do: 'grapple' } });
    const grab = () => shove({ kind: 'grapple', shove: undefined });
    const fist = { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5, properties: [] } };
    await swing({ ...MISS, ...fist });
    expect(await grab()).toEqual({ ok: false, error: `${NOT_OPEN}.` });
    await swing(HIT);
    expect(await grab()).toMatchObject({ ok: false });
    fight();
    await swing({ ...HIT, ...fist });
    expect(await openTo('player')).toEqual([{ feature: 'Test Feat', do: 'grapple' }]);
    // Opened a grapple, no shove.
    expect(await shove()).toMatchObject({ ok: false });
    expect(await grab()).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ bonus: true, attacks: { left: 1, of: 2 } });
    expect(await grab()).toMatchObject({ ok: false });
  });

  it('a critical hit with a melee weapon, and a creature its damage reduced to 0 hit points once that is on', async () => {
    await feat({ on: 'meleeCritOrZero', unlock: { do: 'attack' } });
    await place({ troll: { conditions: ['Paralyzed'] } });
    await swing(HIT);
    expect(economy()!.events).toMatchObject([{ on: ['attackAction', 'hit'] }]);
    await swing({ ...HIT, autoCrit: true });
    expect(await openTo('player')).toEqual([{ feature: 'Test Feat', do: 'attack' }]);
    expect(await unlocked()).toMatchObject({ ok: true });

    fight();
    await place({ troll: { hp: { current: 3, max: 9, temp: 0 } } });
    const { eventId } = await swing(HIT);
    expect(await unlocked()).toEqual({ ok: false, error: NOT_OPEN });
    // A player's damage waits for the DM.
    expect(await call(gm, 'combat.apply', { eventId })).toMatchObject({ ok: true });
    expect(await unlocked({ targetTokenId: 'mira' })).toMatchObject({ ok: true });
  });

  it('of a creature the player is not sent: the critical hit of their own roll is told, as the event tells it', async () => {
    await feat({ on: 'meleeCritOrZero', unlock: { do: 'attack' } });
    await place({ troll: { visible: false, conditions: ['Paralyzed'] } });
    await swing({ ...HIT, autoCrit: true }, gm);
    expect(await openTo('player')).toEqual([{ feature: 'Test Feat', do: 'attack' }]);
    expect(await unlocked({ targetTokenId: 'mira' })).toMatchObject({ ok: true });
  });

  it('of a creature the player is not sent: a kill is told to the DM alone, and leaves no trace once the DM takes it', async () => {
    await feat({ on: 'meleeCritOrZero', unlock: { do: 'attack' } });
    await place({ troll: { visible: false, hp: { current: 3, max: 9, temp: 0 } } });
    orders.player.length = 0;
    const secret = /"(open|events|hidden|unlocked)"/;
    await swing(HIT, gm);
    expect(await openTo('gm')).toEqual([{ feature: 'Test Feat', do: 'attack', hidden: true }]);
    expect(economy()!.events).toMatchObject([{ on: ['attackAction', 'hit', 'meleeCritOrZero'], hidden: ['meleeCritOrZero'] }]);
    await new Promise((r) => setTimeout(r, 150));
    for (const order of orders.player) expect(JSON.stringify(order)).not.toMatch(secret);
    // Nor in an answer to a request of theirs.
    expect(JSON.stringify(await call(player, 'economy.equip', { tokenId: 'brann', change: 'weapon' }))).not.toMatch(secret);
    expect(await unlocked({ targetTokenId: 'mira' })).toEqual({ ok: false, error: NOT_OPEN });
    expect(await unlocked({ targetTokenId: 'mira' }, gm)).toMatchObject({ ok: true });
    // The bonus attack stood before everyone; by what it was opened is the DM's to know.
    expect((await until(() => sent('player'), (e) => e?.bonus === true))?.counted).toHaveLength(2);
    expect((await until(() => sent('gm'), (e) => e?.bonus === true))?.counted?.[1].unlocked).toBe('Test Feat');
    expect(JSON.stringify(await call(player, 'economy.equip', { tokenId: 'brann', change: 'weapon' }))).not.toMatch(secret);
    for (const order of orders.player) expect(JSON.stringify(order)).not.toMatch(secret);
  });

  it('never names to the player what opened one, a visible creature\'s neither, so that its absence says nothing', async () => {
    await feat({ on: 'attackAction', unlock: { do: 'attack' } });
    await swing(HIT);
    await unlocked();
    expect((await until(() => sent('gm'), (e) => e?.bonus === true))?.counted?.[1].unlocked).toBe('Test Feat');
    expect((await until(() => sent('player'), (e) => e?.bonus === true))?.counted?.[1]).not.toHaveProperty('unlocked');
  });

  it('is still open after a restart in the middle of the turn, and one that was taken stays taken', async () => {
    await feat({ on: 'attackAction', unlock: { do: 'attack' } });
    const restart = async () => { await flushCombatStates(); clearAllState(); await loadCombatStates(); };
    await swing(HIT);
    await restart();
    orders.player.length = 0;
    player.emit('initiative.request_state');
    expect(await openTo('player')).toEqual([{ feature: 'Test Feat', do: 'attack' }]);
    expect(await unlocked()).toMatchObject({ ok: true });
    await restart();
    expect(await unlocked()).toMatchObject({ ok: false });
    expect(economy()).toMatchObject({ bonus: true, counted: [{ took: 'attack' }, { took: 'bonus', unlocked: 'Test Feat' }] });
  });

  it('goes with the attack taken back, leaves none where it was refused or on another\'s turn, and ends with the turn', async () => {
    await feat({ on: 'attackAction', unlock: { do: 'attack' } });
    const { eventId } = await swing(HIT);
    expect(await call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { event: eventId } } })).toMatchObject({ ok: true });
    expect(economy()!.events).toBeUndefined();
    expect(await unlocked()).toEqual({ ok: false, error: NOT_OPEN });
    expect(await swing({ ...HIT, damage: { expression: 'nonsense' } })).toMatchObject({ ok: false });
    expect(economy()?.events).toBeUndefined();
    fight('mira');
    await swing(HIT);
    expect(economy()?.events).toBeUndefined();
    expect(await unlocked()).toEqual({ ok: false, error: NOT_OPEN });
    expect(await unlocked({}, gm)).toMatchObject({ ok: true, warning: NOT_OPEN });
    expect(economy()?.bonus ?? false).toBe(false);
    fight();
    await swing(HIT);
    expect(economy()!.events).toHaveLength(1);
    gm.emit('initiative.next', { turnId: getState(campaignId).turnId });
    await until(() => getState(campaignId).currentTokenId, (id) => id !== 'brann');
    expect(economy()!.events).toBeUndefined();
  });

  it('is warned about in suggest and to the DM, and by hand told and never refused, with nothing marked', async () => {
    await feat({ on: 'attackAction', unlock: { do: 'attack' } });
    expect(await unlocked({}, gm)).toMatchObject({ ok: true, warning: NOT_OPEN });
    await automation('suggest');
    fight();
    expect(await unlocked()).toMatchObject({ ok: true, warning: NOT_OPEN });
    await automation('manual');
    fight();
    expect(await unlocked()).toMatchObject({ ok: true, warning: NOT_OPEN });
    fight();
    await swing(HIT);
    expect(await openTo('player')).toEqual([{ feature: 'Test Feat', do: 'attack' }]);
    expect(await openTo('gm')).toHaveLength(1);
    const taken = await unlocked();
    expect(taken).toMatchObject({ ok: true });
    expect(taken.warning).toBeUndefined();
    expect(economy()).toMatchObject({ action: false, bonus: false });
    expect(await shove()).toMatchObject({ ok: true, warning: `${NOT_OPEN}.` });
  });

  it('records nothing for a creature without such a feature', async () => {
    await swing(HIT);
    expect(economy()).not.toHaveProperty('events');
    expect(await unlocked()).toEqual({ ok: false, error: NOT_OPEN });
  });
});

describe('after the Dash action', () => {
  const CHARGE = [{ on: 'dash', unlock: { do: 'attack', straight: { damage: 5 } } }, { on: 'dash', unlock: { do: 'shove', straight: { push: 10 } } }];
  const dash = (extra: Extra = {}) => call(player, 'economy.use', { tokenId: 'brann', action: 'dash', ...extra });
  beforeEach(async () => {
    await feat(...CHARGE);
    await place({ brann: { position: { x: 1, y: 5 } }, troll: { position: { x: 8, y: 5 } } });
  });

  it('10 feet straight add 5 to the damage, a bent walk nothing', async () => {
    const answer = await dash();
    expect(answer).toMatchObject({ ok: true, economy: { open: [{ do: 'attack' }, { do: 'shove' }] } });
    expect(answer.economy).not.toHaveProperty('events');
    await drop(2, 5);
    await drop(3, 5);
    expect(await until(() => sent('player')?.open, (o) => o?.[0].damage === 5)).toEqual([{ feature: 'Test Feat', do: 'attack', damage: 5 }, { feature: 'Test Feat', do: 'shove', push: 10 }]);
    const straight = await unlocked();
    expect(await lastDamage(straight.eventId!)).toMatchObject({ total: 10 });
    expect(economy()).toMatchObject({ action: true, bonus: true });

    fight();
    await dash();
    await drop(4, 5);
    await drop(4, 6);
    expect(await lastDamage((await unlocked()).eventId!)).toMatchObject({ total: 5 });
  });

  it('reads the walk with the movement by hand too, and one the DM places on the map as none', async () => {
    await automation('auto', { movement: 'manual', attackDamage: 'auto', effects: 'auto' });
    fight();
    await dash();
    await drop(4, 5);
    expect((await until(() => sent('player')?.open, (o) => o?.[0].damage === 5))?.[0].damage).toBe(5);
    gm.emit('token.move.end', { tokenId: 'brann', mapId, x: 6, y: 5, placeAnyway: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(await lastDamage((await unlocked()).eventId!)).toMatchObject({ total: 5 });
  });

  it('a move by hand that changes no copy of the order is told to the DM alone', async () => {
    await automation('auto', { movement: 'manual' });
    fight();
    for (const list of Object.values(orders)) list.length = 0;
    await drop(2, 5);
    expect(await until(() => orders.gm.length, (n) => n > 0)).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 300));
    expect({ player: orders.player.length, other: orders.other.length }).toEqual({ player: 0, other: 0 });
  });

  it.each([
    ['an attack', () => swing(HIT)],
    ['a bonus attack of another kind', () => swing({ ...HIT, bonus: 'feature' })],
    ['a cast', () => call(player, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'brann', targetTokenIds: [], spell: { name: 'Test Spell', slotLevel: 1 } })],
    ['a grapple', () => shove({ kind: 'grapple', shove: undefined, slot: undefined })],
  ])('by hand %s ends the straight walk before it, and is not counted', async (_name, act) => {
    await automation('manual', { attackDamage: 'auto', effects: 'auto', movement: 'auto' });
    fight();
    await dash();
    await drop(4, 5);
    expect((await until(() => sent('player')?.open, (o) => o?.[0].damage === 5))?.[0].damage).toBe(5);
    expect(await act()).toMatchObject({ ok: true });
    expect((await until(() => sent('player')?.open, (o) => !o?.[0].damage))?.[0]).toEqual({ feature: 'Test Feat', do: 'attack' });
    expect(economy()).not.toHaveProperty('counted');
    expect(await lastDamage((await unlocked()).eventId!)).toMatchObject({ total: 5 });
  });

  it('a secret attack of the DM\'s in between shows in nothing', async () => {
    await automation('manual', { attackDamage: 'auto', effects: 'auto', movement: 'auto' });
    fight();
    await dash();
    await drop(4, 5);
    await until(() => sent('player')?.open, (o) => o?.[0].damage === 5);
    expect(await swing({ ...HIT, secret: true }, gm)).toMatchObject({ ok: true });
    expect(economy()).toHaveProperty('straight');
  });

  it.each([[true, 10], [false, 5]])('a shove takes the bonus action and pushes further after a straight walk (%s: %i feet)', async (straight, feet) => {
    await dash();
    if (straight) await drop(7, 5);
    else { await drop(6, 5); await drop(7, 5); await drop(7, 4); }
    const { ok, contest } = await shove() as Answer & { contest: { id: string } };
    expect(ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: true });
    await call(player, 'contest.roll', { contestId: contest.id, side: 'attacker', skill: 'athletics', expression: '1d20+60' });
    const done = await call(gm, 'contest.roll', { contestId: contest.id, side: 'target', skill: 'athletics', expression: '1d20' }) as Answer & { contest: { result: { text: string } } };
    expect(done.contest.result.text).toContain(`${feet} feet away`);
  });

  it('is not open for a Dash taken back or taken as a bonus action, and a shove without it takes the Attack action', async () => {
    await dash();
    await call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { action: 'dash', of: 1 } } });
    expect(await unlocked()).toEqual({ ok: false, error: NOT_OPEN });
    await dash({ slot: 'bonus' });
    expect(await unlocked()).toMatchObject({ ok: false });
    fight();
    expect(await shove()).toEqual({ ok: false, error: `${NOT_OPEN}.` });
    expect(await shove({ slot: undefined })).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: true, bonus: false, attacks: { left: 1, of: 2 } });
  });
});

describe('a hit on a surprised creature', () => {
  const knack = () => setSheet({ featuresAndTraits: [{ name: 'Test Ambush', description: '', effects: [{ name: 'Test Ambush', source: { kind: 'feature', name: 'Test Ambush' }, modifiers: [{ kind: 'knack', does: 'critSurprised' }] }] }] });
  const surprise = () => { const entry = getState(campaignId).combatants.find((c) => c.tokenId === 'troll')!; entry.surprised = true; };
  const targetOf = async (extra: Extra = HIT) => {
    const { eventId } = await swing(extra);
    return ((await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId! } })).data as { targets: Array<{ outcome: string; critical?: true; automatic?: unknown }> }).targets[0];
  };

  it('is a critical one with the knack, on a hit alone, and only while the target is surprised', async () => {
    await knack();
    expect(await targetOf()).not.toHaveProperty('critical');
    fight();
    surprise();
    expect(await targetOf()).toMatchObject({ outcome: 'hit', critical: true, automatic: [{ result: 'critical', reason: 'Surprised' }] });
    fight();
    surprise();
    expect(await targetOf({ roll: { expression: '1d1+1' } })).toMatchObject({ outcome: 'miss' });
    fight();
    surprise();
    await setSheet({});
    expect(await targetOf()).not.toHaveProperty('critical');
  });
});

describe('a critical hit on a creature that takes none', () => {
  it('is a normal hit while its feature says so, which the DM alone reads', async () => {
    const struck = async () => {
      fight();
      await place({ troll: { conditions: ['Paralyzed'] } });
      const { eventId } = await swing({ ...HIT, autoCrit: true });
      return ((await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId! } })).data as { targets: Array<{ outcome: string; critical?: true; automatic?: unknown; byTraits?: string[] }> }).targets[0];
    };
    expect(await struck()).toMatchObject({ outcome: 'hit', critical: true });
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'troll', effect: { name: 'Test Shell', source: { kind: 'feature', name: 'Test Shell' }, modifiers: [{ kind: 'knack', does: 'noCriticals' }] } } });
    const plain = await struck();
    expect(plain).toMatchObject({ outcome: 'hit', byTraits: ['Test Shell: the critical hit is a normal one'] });
    expect(plain).not.toHaveProperty('critical');
    expect(plain).not.toHaveProperty('automatic');
    await prisma.activeEffect.delete({ where: { id } });
  });
});

describe('such a feature that is hidden from the players', () => {
  const hide = (hidden: boolean) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'troll', hidden, effect: { name: 'Test Shell', source: { kind: 'feature', name: 'Test Shell' }, modifiers: [{ kind: 'knack', does: 'noCriticals' }] } } });
  const told: string[] = [];
  const listen = (h: { text: string }) => { told.push(h.text); };
  const LEFT_OUT = /Test Shell: the critical hit on .* would be a normal hit, which is left out/;
  /** Paralyzed, so the hit is critical. `unseen`: by a creature no player is sent either, so the DM alone reads the roll. */
  const struck = async (unseen = false) => {
    told.length = 0;
    fight(unseen ? 'mira' : 'brann');
    await place({ troll: { conditions: ['Paralyzed'], visible: !unseen }, mira: { visible: !unseen, controlledBy: null } });
    const { eventId } = await swing({ ...HIT, autoCrit: true, ...(unseen && { actorTokenId: 'mira' }) }, unseen ? gm : player);
    await new Promise((r) => setTimeout(r, 200));
    return ((await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId! } })).data as { targets: Array<{ outcome: string; critical?: true; byTraits?: string[] }> }).targets[0];
  };
  beforeAll(() => { gm.on('effect.hook', listen); });
  afterEach(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));
  afterAll(() => { gm.off('effect.hook', listen); });

  it('stays out of a hit that players read, and the DM reads why', async () => {
    await hide(true);
    const target = await struck();
    expect(target).toMatchObject({ outcome: 'hit', critical: true });
    expect(JSON.stringify(target)).not.toContain('Test Shell');
    expect(told.join('\n')).toMatch(LEFT_OUT);
  });

  it('counts where the DM alone reads the roll', async () => {
    await hide(true);
    const target = await struck(true);
    expect(target).toMatchObject({ outcome: 'hit', byTraits: ['Test Shell: the critical hit is a normal one'] });
    expect(target).not.toHaveProperty('critical');
    expect(told.join('\n')).not.toMatch(LEFT_OUT);
  });

  it('tells the DM nothing where the players are shown it', async () => {
    await hide(false);
    expect(await struck()).not.toHaveProperty('critical');
    expect(told.join('\n')).not.toMatch(LEFT_OUT);
  });
});

describe('one more attack by a feature', () => {
  const USED = 'The attacks of this turn are used';
  const give = (extra: Extra, more: Extra = {}) => setSheet({ ...classes('Fighter', 1), featuresAndTraits: [{ name: 'Test Extra', description: '', effects: [{ name: 'Test Extra', source: { kind: 'feature', name: 'Test Extra' }, modifiers: [extra] }] }], ...more });
  const roundTwo = () => setState(campaignId, { ...getState(campaignId), round: 2 });
  const flurry = (targetTokenId: string) => swing({ ...HIT, bonus: 'flurry', weapon: { name: 'Unarmed Strike' }, targetTokenId });

  it('on the first turn of a fight, its dice on the hit, and never in a later round', async () => {
    await give({ kind: 'extraAttack', after: 'firstTurn', dice: { count: 1, sides: 8 } });
    expect(await swing(HIT)).toMatchObject({ ok: true });
    const more = await swing(HIT);
    expect(more).toMatchObject({ ok: true });
    expect(await expressionOf(more.eventId!)).toBe('1d1+4+1d8');
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
    fight();
    roundTwo();
    expect(await swing(HIT)).toMatchObject({ ok: true });
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
  });

  it('with real dice the die is told to roll', async () => {
    await give({ kind: 'extraAttack', after: 'firstTurn', dice: { count: 1, sides: 8 } });
    await swing(HIT);
    expect((await swing()).warning).toContain('Test Extra: on a hit, roll 1d8 more damage');
  });

  it('with the same weapon on another creature within 5 feet of the first', async () => {
    await give({ kind: 'extraAttack', after: 'nearTarget' });
    await swing(HIT);
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
    expect(await swing({ ...HIT, targetTokenId: 'mira', weapon: { name: 'Mace' } })).toEqual({ ok: false, error: USED });
    expect(await swing({ ...HIT, targetTokenId: 'mira', weaponAttack: { range: 10, properties: ['Reach'] } })).toMatchObject({ ok: true });
    fight();
    await place({ mira: { position: { x: 0, y: 1 } } });
    await swing(HIT);
    expect(await swing({ ...HIT, targetTokenId: 'mira' })).toEqual({ ok: false, error: USED });
  });

  it('never by a first target the player is no longer sent: the refusal says nothing of where it is', async () => {
    await give({ kind: 'extraAttack', after: 'nearTarget' });
    await swing(HIT);
    await place({ troll: { visible: false } });
    expect(await swing({ ...HIT, targetTokenId: 'mira', weaponAttack: { range: 10, properties: ['Reach'] } })).toEqual({ ok: false, error: USED });
  });

  it('after a miss, not after a hit', async () => {
    await give({ kind: 'extraAttack', after: 'miss' });
    await swing(HIT);
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
    fight();
    await swing(MISS);
    expect(await swing(HIT)).toMatchObject({ ok: true });
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
  });

  it('for the advantage given up, against that creature alone, and for nothing where there was none', async () => {
    await give({ kind: 'attackOption', on: 'any', forgo: true });
    const dice = async (id: string) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: ((await prisma.combatEvent.findUniqueOrThrow({ where: { id } })).data as { roll: { rollId: string } }).roll.rollId } })).expression;
    const first = await swing({ ...MISS, roll: { expression: '2d20kh1+5' }, forgo: 'Test Extra' });
    expect(await dice(first.eventId!)).toBe('1d20+5');
    expect(await swing({ ...HIT, targetTokenId: 'mira', weaponAttack: { range: 10, properties: ['Reach'] } })).toEqual({ ok: false, error: USED });
    expect(await swing({ ...HIT, roll: { expression: '2d20kh1+5' }, forgo: 'Test Extra' })).toMatchObject({ ok: true });
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
    fight();
    await swing({ roll: { expression: '1d20+5' }, forgo: 'Test Extra' });
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
    fight();
    expect(await swing({ ...HIT, forgo: 'Heavy Swing' })).toMatchObject({ ok: false });
  });

  it('for the advantage given up only once that attack is rolled, not while it waits for a reaction', async () => {
    await give({ kind: 'attackOption', on: 'any', forgo: true });
    const first = await swing({ ...MISS, roll: { expression: '2d20kh1+5' }, forgo: 'Test Extra' });
    const where = { id: first.eventId! };
    const { roll, ...data } = (await prisma.combatEvent.findUniqueOrThrow({ where })).data as Extra;
    await prisma.combatEvent.update({ where, data: { data: toJson({ ...data, stage: 'awaitingReaction' }) } });
    expect(await swing(HIT)).toEqual({ ok: false, error: USED });
    await prisma.combatEvent.update({ where, data: { data: toJson({ ...data, roll }) } });
    expect(await swing(HIT)).toMatchObject({ ok: true });
  });

  it('more strikes with Flurry of Blows for the one ki, each against another creature', async () => {
    await give({ kind: 'extraAttack', after: 'flurry', attacks: 3 }, { ...classes('Monk', 5), featuresAndTraits: [
      { name: 'Ki', description: '', pool: { max: 5, used: 0, recharge: 'short' } },
      { name: 'Test Extra', description: '', effects: [{ name: 'Test Extra', source: { kind: 'feature', name: 'Test Extra' }, modifiers: [{ kind: 'extraAttack', after: 'flurry', attacks: 3 }] }] }] });
    await place({ mira: { position: { x: 0, y: 1 } } });
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...(map.tokens as unknown[]), { ...tok('rat', 1), position: { x: 1, y: 2 } }]) } });
    await swing(HIT);
    for (const [target, ki] of [['troll', true], ['mira', false], ['rat', false]] as const) expect(await flurry(target)).toMatchObject({ ok: true, ki });
    for (const again of ['mira', 'rat']) expect(await flurry(again)).toMatchObject({ ok: false });
    expect(economy()!.flurry).toHaveLength(2);
  });

  it('tells no player whom an attack was against, by the order of the fight', async () => {
    await give({ kind: 'extraAttack', after: 'nearTarget' });
    await swing(HIT);
    expect((await until(() => sent('player'), (e) => !!e?.counted))?.counted?.[0]).not.toHaveProperty('aim');
    expect(JSON.stringify(orders.player)).not.toContain('"aim"');
    expect(JSON.stringify(orders.other)).not.toContain('"aim"');
  });
});
