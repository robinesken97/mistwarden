// Added for Mistwarden on 2026-12-26.
/**
 * "Use" on a feature that puts its holder into a state (services/featureStates.ts), over the socket: Rage from its use to its end, the
 * other states the same way, Undo, and what a player is not told.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { toJson } from '../../utils/prisma-json';
import { switchableStates } from '../../utils/rules/effects/evaluate';
import { modifierSchema } from '../../validators/effects';
import { clearOffers } from '../../services/reactions';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState } from '../initiativeState';
import { getSocketInstance } from '../utils';
import { appearSaves } from '../../services/areaZones';
import { auraSaveOnEntry, coverGiven, rollRowSave, runHook } from '../../services/effectClock';
import { clearWards } from '../../services/wards';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; ask?: string; eventId?: string; id?: string; applied?: string[]; warning?: string };
const app = createTestApp();
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, heroId: string, friendId: string;
let gm: ClientSocket, player: ClientSocket;
let http: ReturnType<typeof request.agent>;
const events: CombatEvent[] = [];
const seenByPlayer: string[] = [];

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (name: string, level: number, extra: Extra = {}) => ({
  ...blank, characterName: 'Vela', class: name, level, classes: [{ name, level }], proficiencyBonus: 4, hp: { current: 40, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [],
  stats: { strength: stat(14), dexterity: stat(16), constitution: stat(12), intelligence: stat(10), wisdom: stat(14), charisma: stat(18) }, ...extra,
});
const store = (data: Extra, id = heroId) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function eventually<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const rowsOn = (target: Prisma.ActiveEffectWhereInput) => prisma.activeEffect.findMany({ where: { campaignId, ...target } });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const fightOf = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null })) } as never);
const economy = () => getState(campaignId).combatants.find((c) => c.tokenId === 'hero')?.economy;
const hero = (x = 1) => tok('hero', x, { characterId: heroId, controlledBy: playerId, type: 'player' });
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 90, max: 90, temp: 0 }, statBlock: { ac: 10, creatureType: 'Medium humanoid' }, ...extra });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: `fstates-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `fstates-p-${runId}@test.mistwarden.local` })];
  [gmId, playerId] = [g.id, p.id];
  http = request.agent(app);
  expect((await http.post('/api/auth/login').send({ email: p.email, password: TEST_PASSWORD })).status).toBe(200);
  campaignId = (await prisma.campaign.create({ data: { name: `Feature states ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const make = async (name: string) => (await prisma.character.create({ data: { userId: playerId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Fighter', 3)) } })).id;
  [heroId, friendId] = [await make('Vela'), await make('Tam')];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId, friendId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => { events.push(e); });
  player.onAny((event: string, payload: unknown) => { seenByPlayer.push(JSON.stringify([event, payload])); });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
  await store(sheet('Fighter', 3), friendId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }),
    tok('friend', 5, { characterId: friendId, controlledBy: playerId, type: 'player' }),
    tok('orc', 2, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { ac: 15 } }),
  ]) } });
  events.length = 0;
  seenByPlayer.length = 0;
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId]);
});

const rager = (extra: Extra = {}, level = 5, used = 0) => sheet('Barbarian', level, {
  hp: { current: 40, maximum: 40, temporary: 0 }, featuresAndTraits: [{ name: 'Rage', description: '', uses: { max: 3, used, recharge: 'long' } }], ...extra,
});
const heroSheet = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as Extra & { featuresAndTraits: Array<{ uses?: { used: number }; pool?: { used: number } }>; conditions?: string[]; concentration?: { spell: string } | null; exhaustionLevel?: number };
const used = async (at = 0) => { const f = (await heroSheet()).featuresAndTraits[at]; return f.pool?.used ?? f.uses?.used; };
const use = (data: unknown, key: string, socket = player) =>
  call(socket, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(data).find((s) => s.key === key)!.effect, sourceCharacterId: heroId });
const undo = (id: string, socket = player) => call(socket, 'effect.end', { id, undo: true });
const heroRows = () => rowsOn({ targetCharacterId: heroId });
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', ...value } as never } });
const begin = async (data: Extra = rager()) => { await store(data); await place(hero(), foe('orc', 2), foe('pal', 3, { disposition: 'friendly' })); fightOf('hero', 'orc', 'pal'); };
const attack = (targetTokenId: string, more: Extra = {}) => call(player, 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId, weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [], ability: 'str' }, roll: { expression: '1d20+5' }, ...more,
});

describe('a rage of a surprised barbarian (Feral Instinct)', () => {
  const startle = () => { const s = getState(campaignId); s.combatants.find((c) => c.tokenId === 'hero')!.surprised = true; setState(campaignId, s); };
  const surprised = () => getState(campaignId).combatants.find((c) => c.tokenId === 'hero')?.surprised === true;

  it('from 7th level it can rage first, and then act; taken back, it is surprised again', async () => {
    const data = rager({}, 7);
    await begin(data);
    startle();
    expect((await attack('orc')).error).toMatch(/^Surprised/);
    const { applied } = await use(data, 'rage');
    expect([surprised(), await used()]).toEqual([false, 1]);
    expect(await undo(applied![0])).toMatchObject({ ok: true });
    expect([surprised(), await used()]).toEqual([true, 0]);
    expect((await attack('orc')).error).toMatch(/^Surprised/);
    expect((await use(data, 'rage')).ok).toBe(true);
    expect((await attack('orc')).ok).toBe(true);
  });

  it('not below 7th level, and not before its own turn', async () => {
    await begin(rager({}, 6));
    startle();
    expect((await use(rager({}, 6), 'rage')).error).toMatch(/^Surprised/);
    await begin(rager({}, 7));
    fightOf('orc', 'hero');
    startle();
    expect((await use(rager({}, 7), 'rage')).ok).toBe(false);
    expect([surprised(), await used()]).toEqual([true, 0]);
  });

  it('by hand the mark stays, and whoever rages is told', async () => {
    await automation({ effects: 'manual' });
    await begin(rager({}, 7));
    startle();
    expect(await use(rager({}, 7), 'rage')).toMatchObject({ ok: true, warning: expect.stringContaining('take the Surprised mark off by hand') });
    expect(surprised()).toBe(true);
  });
});

describe('Rage', () => {
  it('Use takes one use and the bonus action, and starts one rage of a minute, whoever presses again', async () => {
    await begin();
    const first = await use(rager(), 'rage');
    expect(first).toMatchObject({ ok: true, applied: [expect.any(String)] });
    // The player's second device, and the DM: on already.
    expect(await use(rager(), 'rage')).toMatchObject({ ok: true, applied: first.applied });
    expect(await use(rager(), 'rage', gm)).toMatchObject({ ok: true, applied: first.applied });
    expect(await heroRows()).toEqual([expect.objectContaining({ id: first.applied![0], remainingRounds: 10, clockTokenId: 'hero', effect: expect.objectContaining({ name: 'Rage' }) })]);
    expect(await used()).toBe(1);
    expect(economy()).toMatchObject({ bonus: true, action: false });
  });

  it('two presses at once spend one use', async () => {
    await begin();
    const answers = await Promise.all([use(rager(), 'rage'), use(rager(), 'rage', gm)]);
    expect(answers.map((a) => a.ok)).toEqual([true, true]);
    expect(await heroRows()).toHaveLength(1);
    expect(await used()).toBe(1);
  });

  it('is on for the resistance, wherever the damage comes from, and not in heavy armor', async () => {
    const hit = async () => {
      const before = (await heroSheet()).hp as { current: number };
      await call(gm, 'character.hp.update', { characterId: heroId, delta: -10, damageType: 'slashing' });
      return before.current - ((await heroSheet()).hp as { current: number }).current;
    };
    await automation({ damageDefenses: 'auto' });
    await begin();
    expect(await hit()).toBe(10);
    await use(rager(), 'rage');
    expect(await hit()).toBe(5);
    const plate = rager({ inventory: [{ name: 'Plate', equipped: true, quantity: 1, armor: { kind: 'heavy', base: 18 } }] });
    await store(plate);
    expect(await hit()).toBe(10);
  });

  it('Undo ends it and gives back the use and the bonus action, once', async () => {
    await begin();
    const { applied: [id] = [] } = await use(rager(), 'rage');
    expect((await Promise.all([undo(id), undo(id, gm)])).filter((a) => a.ok)).toHaveLength(1);
    expect(await heroRows()).toEqual([]);
    expect(await used()).toBe(0);
    expect(economy()).toMatchObject({ bonus: false });
    // Ended by hand, it is spent.
    const again = await use(rager(), 'rage');
    expect(await call(player, 'effect.end', { id: again.applied![0] })).toMatchObject({ ok: true });
    expect([await used(), economy()?.bonus, (await heroRows()).length]).toEqual([1, true, 0]);
  });

  it('cannot be taken back once its clock has run', async () => {
    await begin();
    const { applied: [id] = [] } = await use(rager(), 'rage');
    await prisma.activeEffect.update({ where: { id }, data: { remainingRounds: 9 } });
    expect(await undo(id)).toMatchObject({ ok: false, error: expect.stringMatching(/too late/) });
    expect(await used()).toBe(1);
  });

  it('refuses a player without a use or with the bonus action spent, and spends nothing then; the DM goes on', async () => {
    await automation({ standardActions: 'auto' });
    await begin(rager({}, 5, 3));
    expect(await use(rager(), 'rage')).toMatchObject({ ok: false, error: expect.stringMatching(/Rage/) });
    expect(!!economy()?.bonus).toBe(false);
    expect(await use(rager(), 'rage', gm)).toMatchObject({ ok: true, warning: expect.stringMatching(/Rage/) });
    expect(await used()).toBe(3);

    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await begin();
    await call(gm, 'economy.set', { tokenId: 'hero', patch: { bonus: true } });
    expect(await use(rager(), 'rage')).toMatchObject({ ok: false, error: expect.stringMatching(/bonus action/) });
    expect([await used(), (await heroRows()).length]).toEqual([0, 0]);
    // Suggest says it and goes on; by hand counts nothing.
    await automation({ standardActions: 'suggest' });
    expect(await use(rager(), 'rage')).toMatchObject({ ok: true, warning: expect.stringMatching(/bonus action/) });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await begin();
    await automation({ standardActions: 'manual' });
    expect(await use(rager(), 'rage')).toMatchObject({ ok: true });
    expect(!!economy()?.bonus).toBe(false);
  });

  it('kept by hand on the sheet it is on: Use spends nothing', async () => {
    const raging = rager({ activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }] });
    await begin(raging);
    expect(await use(raging, 'rage')).toMatchObject({ ok: true, applied: [], warning: 'Rage is on already' });
    expect([await used(), (await heroRows()).length]).toEqual([0, 0]);
  });

  it('ends a concentration on Auto, and leaves it in suggest', async () => {
    const concentrating = rager({ concentration: { spell: 'Bless', startedAt: '2026-01-01T00:00:00.000Z' } });
    await automation({ concentration: 'auto' });
    await begin(concentrating);
    await use(concentrating, 'rage');
    expect((await heroSheet()).concentration ?? null).toBeNull();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await automation({ concentration: 'suggest' });
    await begin(concentrating);
    await use(concentrating, 'rage');
    expect((await heroSheet()).concentration).toMatchObject({ spell: 'Bless' });
  });

  it('is over as its holder falls unconscious', async () => {
    await begin();
    await use(rager(), 'rage');
    await call(gm, 'character.hp.update', { characterId: heroId, delta: -40 });
    await eventually(heroRows, (rows) => rows.every((r) => (r.effect as { name: string }).name !== 'Rage'));
  });

  describe('at the end of its turn', () => {
    const raging = async () => (await heroRows()).some((r) => (r.effect as { name: string }).name === 'Rage');
    const settled = () => new Promise((r) => setTimeout(r, 300));
    /** The DM's Next. */
    const pass = async () => { gm.emit('initiative.next'); await settled(); };
    /** The player's own End turn, with what their device says of the dice. */
    const end = async (dice?: 'screen' | 'hand') => { expect(await call(player, 'initiative.endTurn', { tokenId: 'hero', turnId: getState(campaignId).turnId, ...(dice && { dice }) })).toMatchObject({ ok: true }); await settled(); };
    /** The others' turns, up to the hero's next. */
    const round = async () => { await pass(); await pass(); };
    const dash = (dice?: 'screen' | 'hand') => call(player, 'economy.use', { tokenId: 'hero', action: 'dash', ...(dice && { dice }) });
    const hints = () => seenByPlayer.filter((e) => e.includes('Rage: ends now unless you attacked')).map((e) => (JSON.parse(e) as [string, { ends?: string }])[1]);
    /** A rage begun in a fight in which the hero has made an attack roll on screen, on an earlier turn; `seen` false: none yet. */
    const start = async (data: Extra = rager(), seen = true) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await begin(data);
      if (seen) setState(campaignId, { ...getState(campaignId), dice: { hero: 'screen' } });
      const { applied: [id] = [] } = await use(data, 'rage');
      seenByPlayer.length = 0;
      return id;
    };

    const standard = (action: string, more: Extra = {}) => call(player, 'economy.use', { tokenId: 'hero', action, ...more });

    it('ends by itself where its player passes a turn known to be idle, after an attack roll on screen in this fight', async () => {
      await start(rager(), false);
      expect(await attack('orc')).toMatchObject({ ok: true });
      await end();
      expect(await raging()).toBe(true);
      await round();
      await end();
      await eventually(raging, (on) => !on);
      expect(hints()).toEqual([]);
    });

    it('and after a die added to an attack was rolled alone, as Bardic Inspiration is', async () => {
      await start();
      expect(await call(player, 'dice.roll', { expression: '1d8', purpose: 'Bardic Inspiration', kind: 'attack', tokenId: 'hero', mapId })).toMatchObject({ ok: true });
      await end();
      expect(await raging()).toBe(true);
      await round();
      await end();
      await eventually(raging, (on) => !on);
      expect(hints()).toEqual([]);
    });

    it.each<[string, Extra]>([['dash', {}], ['disengage', {}], ['dodge', {}], ['help', {}], ['hide', {}], ['search', {}], ['useObject', {}], ['ready', { trigger: 'the door opens' }]])('and where the DM presses Next after the action went on %s', async (action, more) => {
      await start();
      expect(await standard(action, more)).toMatchObject({ ok: true });
      await pass();
      await eventually(raging, (on) => !on);
      expect(hints()).toEqual([]);
    });

    it('the evidence is gone at the next fight, and so is the word of real dice', async () => {
      for (const word of ['screen', 'hand'] as const) {
        await start();
        setState(campaignId, { ...getState(campaignId), dice: { hero: word }, stirred: ['hero'], elsewhere: { hero: ['action'] } });
        gm.emit('initiative.start');
        await eventually(() => getState(campaignId), (state) => state.dice === undefined && state.stirred === undefined && state.elsewhere === undefined);
      }
      await end('screen');
      await eventually(hints, (h) => h.length === 1);
      expect(await raging()).toBe(true);
    });

    it('a rage kept by hand on the sheet can be ended by one press too, by its player or the DM alone', async () => {
      const byHand = rager({ activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }, { id: 'b', name: 'Bless', until: 'manual' }] });
      const names = async () => ((await heroSheet()).activeEffects as Array<{ name: string }>).map((e) => e.name);
      for (const socket of [player, gm]) {
        await begin(byHand);
        seenByPlayer.length = 0;
        await end();
        await eventually(hints, (h) => h.length === 1);
        expect(hints()[0]).toMatchObject({ ends: 'sheet:rage', characterId: heroId });
        expect(await call(socket, 'effect.end', { id: 'sheet:rage', characterId: heroId })).toMatchObject({ ok: true });
        expect(await names()).toEqual(['Bless']);
        expect(await call(socket, 'effect.end', { id: 'sheet:rage', characterId: heroId })).toEqual({ ok: false, error: 'Effect not found' });
      }
      // The DM's own sheet, for the player: as if there were none.
      const theirs = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Gorm', gameSystem: 'FIFTH_EDITION', data: toJson(byHand) } });
      expect(await call(player, 'effect.end', { id: 'sheet:rage', characterId: theirs.id })).toEqual({ ok: false, error: 'Effect not found' });
      expect(((await prisma.character.findUniqueOrThrow({ where: { id: theirs.id } })).data as { activeEffects: unknown[] }).activeEffects).toHaveLength(2);
      // One with numbers of its own the server does not take off: no button.
      await begin(rager({ activeEffects: [{ id: 'r', name: 'Rage', until: 'manual', acBonus: 1 }] }));
      seenByPlayer.length = 0;
      await end();
      await eventually(hints, (h) => h.length === 1);
      expect(hints()[0].ends).toBeUndefined();
    });

    it.each<[string, Extra, () => Promise<unknown>]>([
      ['real dice, said as the turn ends', {}, () => end('hand')],
      ['real dice, said by another device before', {}, async () => { await dash('hand'); await end('screen'); }],
      ['a check typed in', {}, async () => { await call(player, 'dice.roll', { expression: '17', purpose: 'Athletics', kind: 'check', tokenId: 'hero', mapId }); await end('screen'); }],
      ['a reaction marked by hand', {}, async () => { await call(gm, 'economy.set', { tokenId: 'hero', patch: { reaction: true } }); await end('screen'); }],
      ['dice at the table', { dice: 'table' }, () => end('screen')],
      ['damage by hand', { attackDamage: 'manual' }, () => end('screen')],
      ['standard actions by hand', { standardActions: 'manual' }, () => end('screen')],
      ['an action marked by hand', {}, async () => { await call(player, 'economy.set', { tokenId: 'hero', patch: { action: true } }); await end('screen'); }],
      ['the DM\'s Next with nothing spent but the rage', {}, () => pass()],
      ['Next round', {}, async () => { await dash('screen'); gm.emit('initiative.nextRound'); await settled(); }],
      ['a surprised creature\'s turn', {}, async () => { await dash('screen'); setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'hero' ? { ...c, surprised: true } : c)) }); await pass(); }],
      ['durations that only suggest', { effectClock: 'suggest' }, () => end('screen')],
      ['durations by hand', { effectClock: 'manual' }, () => end('screen')],
    ])('else it is only said, with the effect one press ends: %s', async (_when, rules, finish) => {
      await automation(rules);
      const id = await start();
      await finish();
      await eventually(hints, (h) => h.length === 1);
      expect(hints()[0].ends).toBe(id);
      expect(await raging()).toBe(true);
      expect(await call(player, 'effect.end', { id: hints()[0].ends })).toMatchObject({ ok: true });
      expect(await raging()).toBe(false);
    });

    it('without an attack roll on screen in this fight it is only said, whatever its device says', async () => {
      const id = await start(rager(), false);
      await standard('dash', { dice: 'screen' });
      await end('screen');
      await eventually(hints, (h) => h.length === 1);
      expect([hints()[0].ends, await raging()]).toEqual([id, true]);
    });

    it.each<[string, () => Promise<unknown>]>([
      ['an attack, whomever it is made at', () => attack('pal')],
      ['damage typed for it', () => call(gm, 'character.hp.update', { characterId: heroId, delta: -3 })],
      ['hit points set lower', () => call(player, 'character.hp.update', { characterId: heroId, current: 30 })],
      ['temporary hit points a save lowers', async () => http.put(`/api/characters/${heroId}`).send({ data: { ...(await heroSheet()), hp: { current: 40, maximum: 40, temporary: 2 } } })],
      ['damage entered by hand with it as the attacker, on a creature', () => call(gm, 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 5 }], attackerCharacterId: heroId })],
      ['and on a character', () => call(gm, 'character.hp.update', { characterId: friendId, delta: -5, attackerCharacterId: heroId })],
    ])('goes on, with no word, after %s; once', async (_what, act) => {
      await start(rager({ hp: { current: 40, maximum: 40, temporary: 6 } }));
      await act();
      await end('screen');
      expect([await raging(), hints()]).toEqual([true, []]);
      await round();
      await end('screen');
      await eventually(raging, (on) => !on);
    });

    it('an attack on a villain with a sheet keeps it up', async () => {
      await start();
      await place(hero(), tok('villain', 2, { type: 'player', characterId: friendId }), foe('orc', 5), foe('pal', 6));
      expect(await attack('villain')).toMatchObject({ ok: true });
      await end('screen');
      expect(await raging()).toBe(true);
    });

    it('Persistent Rage goes on, with no word', async () => {
      await start(rager({}, 15));
      await end('screen');
      expect([await raging(), hints()]).toEqual([true, []]);
    });
  });

  it('a frenzy ends with it, with its exhaustion; taken back there was none', async () => {
    const frenzied = () => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: { name: 'Frenzy', source: { kind: 'feature', name: 'Frenzy' }, modifiers: [], duration: { until: 'manual' } } } });
    await begin();
    const first = await use(rager(), 'rage');
    await frenzied();
    expect(await undo(first.applied![0])).toMatchObject({ ok: true });
    expect([await heroRows(), (await heroSheet()).exhaustionLevel ?? 0]).toEqual([[], 0]);
    const second = await use(rager(), 'rage');
    await frenzied();
    await call(player, 'effect.end', { id: second.applied![0] });
    await eventually(async () => (await heroSheet()).exhaustionLevel, (level) => level === 1);
    expect(await heroRows()).toEqual([]);
  });

  it('a frenzy that ends in the sixth level says that its holder is dead', async () => {
    await begin(rager({ exhaustionLevel: 5 }));
    const { applied: [id] = [] } = await use(rager({ exhaustionLevel: 5 }), 'rage');
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: { name: 'Frenzy', source: { kind: 'feature', name: 'Frenzy' }, modifiers: [], duration: { until: 'manual' } } } });
    seenByPlayer.length = 0;
    await call(player, 'effect.end', { id });
    await eventually(() => seenByPlayer, (seen) => seen.some((e) => e.startsWith('["character.hp.updated"') && e.includes('"dead":true')));
  });
});

describe('the other features, the same way', () => {
  const uses = (name: string, max = 1) => ({ name, description: '', uses: { max, used: 0, recharge: 'long' } });
  const points = (name: string, max: number) => ({ name, description: '', pool: { max, used: 0, recharge: 'short' } });
  const monk = sheet('Monk', 18, { featuresAndTraits: [points('Ki', 18)] });
  const paladin = sheet('Paladin', 20, { classes: [{ name: 'Paladin', level: 20, subclass: 'Oath of Devotion' }], featuresAndTraits: [uses('Channel Divinity'), uses('Holy Nimbus')] });
  const sorcerer = sheet('Sorcerer', 18, { classes: [{ name: 'Sorcerer', level: 18, subclass: 'Draconic Bloodline' }], featuresAndTraits: [points('Sorcery Points', 18), { name: 'Dragon Ancestor (Red)', description: '' }, { name: 'Elemental Affinity', description: '' }, { name: 'Draconic Presence', description: '' }] });
  const openHand = sheet('Monk', 11, { featuresAndTraits: [points('Ki', 11), uses('Tranquility')] });
  const bard = sheet('Bard', 6);

  it.each([
    ['Empty Body', monk, 'empty-body', 0, 4, 'action'],
    ['Sacred Weapon', paladin, 'sacred-weapon', 0, 1, 'action'],
    ['Holy Nimbus', paladin, 'holy-nimbus', 1, 1, 'action'],
    ['Draconic Presence', sorcerer, 'draconic-awe', 0, 5, 'action'],
    ['Elemental Affinity', sorcerer, 'elemental-affinity', 0, 1, null],
    ['Tranquility', openHand, 'tranquility', 1, 1, null],
    ['Countercharm', bard, 'countercharm', null, 0, 'action'],
  ] as Array<[string, Extra, string, number | null, number, 'action' | 'bonus' | null]>)('%s: takes its use, its points and its action once, and Undo gives them back', async (_name, data, key, at, amount, slot) => {
    await begin(data);
    const on = await use(data, key);
    expect(on).toMatchObject({ ok: true, applied: [expect.any(String)] });
    expect(await use(data, key)).toMatchObject({ ok: true });
    expect((await heroRows()).filter((r) => (r.effect as { inState?: { key: string } }).inState?.key === key)).toHaveLength(1);
    if (at !== null) expect(await used(at)).toBe(amount);
    expect([!!economy()?.action, !!economy()?.bonus]).toEqual([slot === 'action', slot === 'bonus']);
    expect(await undo(on.applied![0])).toMatchObject({ ok: true });
    if (at !== null) expect(await used(at)).toBe(0);
    expect([!!economy()?.action, !!economy()?.bonus]).toEqual([false, false]);
    expect((await heroSheet()).concentration ?? null).toBeNull();
  });

  it('Empty Body: invisible while it is on, and no more once it is taken back', async () => {
    await begin(monk);
    const { applied: [id] = [] } = await use(monk, 'empty-body');
    await eventually(async () => (await heroSheet()).conditions, (c) => c?.some((x) => /invisible/i.test(x)) === true);
    await undo(id);
    await eventually(async () => (await heroSheet()).conditions, (c) => !c?.some((x) => /invisible/i.test(x)));
  });

  it('Bardic Inspiration takes the bonus action with its use, and neither where the die is refused', async () => {
    const singer = sheet('Bard', 5, { featuresAndTraits: [{ ...uses('Bardic Inspiration', 4), grant: { die: { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] } } }] });
    await begin(singer);
    const give = () => call(player, 'character.die.grant', { fromCharacterId: heroId, featureIndex: 0, featureName: 'Bardic Inspiration', toCharacterId: friendId });
    expect(await give()).toMatchObject({ ok: true });
    expect([await used(), economy()?.bonus]).toEqual([1, true]);
    await call(gm, 'economy.set', { tokenId: 'hero', patch: { bonus: false } });
    expect(await give()).toMatchObject({ ok: false });
    expect([await used(), economy()?.bonus]).toEqual([1, false]);
  });
});

describe('more with a die granted to another', () => {
  const singer = (more: Extra, of = 'Bardic Inspiration', when?: string[]) => sheet('Bard', 5, { featuresAndTraits: [
    { name: 'Bardic Inspiration', description: '', uses: { max: 4, used: 0, recharge: 'long' }, grant: { die: 8 } },
    { name: 'Test Chorus', description: '', effects: [{ name: 'Test Chorus', source: { kind: 'feature', name: 'Test Chorus' }, modifiers: [modifierSchema.parse({ kind: 'grantMore', of, ...more, ...(when && { when }) })] }] },
  ] });
  const give = () => call(player, 'character.die.grant', { fromCharacterId: heroId, featureIndex: 0, featureName: 'Bardic Inspiration', toCharacterId: friendId });
  const friend = async () => (await prisma.character.findUniqueOrThrow({ where: { id: friendId } })).data as { grantedDice?: unknown[]; hp: { temporary: number } };
  const said: string[] = [];
  beforeAll(() => { player.on('effect.hook', (e: { text: string }) => { said.push(e.text); }); });
  beforeEach(() => { said.length = 0; });

  it('its number is kept with the die, and rolled with it', async () => {
    await begin(singer({ plus: { ability: 'cha' } }));
    expect(await give()).toMatchObject({ ok: true });
    expect((await friend()).grantedDice).toEqual([{ die: 8, from: 'Vela', featureName: 'Bardic Inspiration', plus: 4 }]);
    const die = { characterId: friendId, index: 0, die: 8, from: 'Vela', featureName: 'Bardic Inspiration' };
    await call(player, 'dice.roll', { expression: '1d20+1', kind: 'check', grantedDie: die });
    expect((await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } })).expression).toBe('1d20+1+1d8+4');
    expect((await friend()).grantedDice ?? []).toEqual([]);
  });

  it('temporary hit points and an effect come to who got it as it is granted', async () => {
    await begin(singer({ tempHp: 5, gives: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }], duration: { rounds: 1 } } }));
    await give();
    await eventually(friend, (f) => f.hp.temporary === 5);
    await eventually(() => rowsOn({ targetCharacterId: friendId }), (r) => r.length === 1 && (r[0].effect as { name?: string }).name === 'Test Chorus');
  });

  it('not with another feature\'s die, nor while its state is off', async () => {
    for (const data of [singer({ plus: 2, tempHp: 5 }, 'Cutting Words'), singer({ plus: 2, tempHp: 5 }, 'Bardic Inspiration', ['state:test-stance'])]) {
      await store(sheet('Fighter', 3), friendId);
      await begin(data);
      await give();
      await new Promise((r) => setTimeout(r, 300));
      expect(await friend()).toMatchObject({ grantedDice: [{ die: 8, from: 'Vela', featureName: 'Bardic Inspiration' }], hp: { temporary: 0 } });
      expect((await friend()).grantedDice![0]).not.toHaveProperty('plus');
    }
  });

  it('by hand it is said, and asked on suggest', async () => {
    await automation({ effects: 'manual' });
    await begin(singer({ tempHp: 5 }));
    await give();
    await eventually(() => said, (s) => s.includes('Test Chorus: gains 5 temporary hit points (apply it by hand)'));
    await automation({ effects: 'suggest' });
    await store(sheet('Fighter', 3), friendId);
    await begin(singer({ tempHp: 5 }));
    await give();
    const [card] = await eventually(() => seenByPlayer.flatMap((s) => { const [event, offer] = JSON.parse(s) as [string, { id: string; text: string }]; return event === 'reaction.offer' ? [offer] : []; }), (o) => o.length === 1);
    expect([card.text, (await friend()).hp.temporary]).toEqual(['Test Chorus: Tam gains 5 temporary hit points?', 0]);
    expect(await call(player, 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
    expect((await friend()).hp.temporary).toBe(5);
  });
});

describe('what a start changes on the sheet', () => {
  const warded = (extra: Extra = {}) => rager({
    concentration: { spell: 'Bless', startedAt: '2026-01-01T00:00:00.000Z' }, hp: { current: 40, maximum: 40, temporary: 3 },
    featuresAndTraits: [{ name: 'Rage', description: '', uses: { max: 3, used: 0, recharge: 'long' } }, { name: 'Battle Vigor', description: '', effects: [{ name: 'Battle Vigor', source: { kind: 'feature', name: 'Battle Vigor' }, modifiers: [{ kind: 'tempHp', amount: 10, on: 'rageStart' }] }] }], ...extra,
  });
  const temporary = async () => ((await heroSheet()).hp as { temporary: number }).temporary;

  it('one the DM starts hidden leaves the concentration and the temporary hit points alone', async () => {
    await automation({ concentration: 'auto' });
    await begin(warded());
    const { effect } = switchableStates(rager()).find((s) => s.key === 'rage')!;
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect, sourceCharacterId: heroId, hidden: true })).toMatchObject({ ok: true });
    expect([(await heroSheet()).concentration, await temporary()]).toEqual([expect.objectContaining({ spell: 'Bless' }), 3]);
  });

  it.each<[string, number | null, number]>([
    ['untouched: those held before are back', null, 3],
    ['partly lost: what damage took comes off those before', 8, 1],
    ['mostly lost: none are left', 4, 0],
    ['replaced by more: they stay', 15, 15],
  ])('Undo takes back the temporary hit points its start gave, %s', async (_what, now, left) => {
    await begin(warded());
    const { applied: [id] = [] } = await use(rager(), 'rage');
    expect(await temporary()).toBe(10);
    if (now !== null) { const sheetNow = await heroSheet(); await store({ ...sheetNow, hp: { ...(sheetNow.hp as object), temporary: now } }); }
    expect(await undo(id)).toMatchObject({ ok: true });
    expect([await temporary(), await used()]).toEqual([left, 0]);
  });
});

describe('what a player is sent of a state', () => {
  it('neither what it took nor that one the DM hides is on', async () => {
    await begin();
    const { applied: [id] = [] } = await use(rager(), 'rage', gm);
    await eventually(() => seenByPlayer.join('\n'), (t) => t.includes(`"id":"${id}"`));
    expect(seenByPlayer.join('\n')).not.toContain('switched');
    expect(seenByPlayer.join('\n')).toContain('"canUndo":true');
    expect(await call(gm, 'effect.hide', { id, hidden: true })).toMatchObject({ ok: true });
    seenByPlayer.length = 0;
    // As if none were there: the player's own starts, and the hidden one is answered as one that is not there.
    expect(await undo(id)).toEqual({ ok: false, error: 'Effect not found' });
    await call(gm, 'economy.set', { tokenId: 'hero', patch: { bonus: false } });
    const own = await use(rager(), 'rage');
    expect(own).toMatchObject({ ok: true, applied: [expect.any(String)] });
    expect(own.applied).not.toContain(id);
    expect(own.warning).toBeUndefined();
    expect(seenByPlayer.join('\n')).not.toMatch(new RegExp(`"effects":[^\\n]*${id}`));
  });

  it('nothing of one the DM starts hidden: no use, no action, no event', async () => {
    await begin();
    seenByPlayer.length = 0;
    const { effect } = switchableStates(rager()).find((s) => s.key === 'rage')!;
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect, sourceCharacterId: heroId, hidden: true })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(await heroRows()).toHaveLength(1);
    expect([await used(), !!economy()?.bonus]).toEqual([0, false]);
    expect(seenByPlayer.join('\n')).not.toMatch(/rage"/i);
    expect(seenByPlayer.filter((e) => /^\["character\.updated/.test(e))).toEqual([]);
  });
});

describe('a state that names one creature', () => {
  const oath = { name: 'Test Oath', source: { kind: 'feature', name: 'Test Oath' }, tone: 'beneficial', state: { key: 'test-oath', duration: { rounds: 10 }, action: 'bonus', cost: { from: 'Test Pool' }, foeWithin: 10 }, modifiers: [] };
  const sworn = (level = 5) => sheet('Paladin', level, { featuresAndTraits: [{ name: 'Test Pool', description: '', uses: { max: 1, used: 0, recharge: 'short' } }, { name: 'Test Oath', description: '', effects: [oath] }] });
  const swear = (tokenId?: string, socket = player) => call(socket, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(sworn()).find((s) => s.key === 'test-oath')!.effect, sourceCharacterId: heroId, ...(tokenId && { markTarget: { tokenId } }) });
  const markOf = async () => ((await heroRows())[0]?.effect as { markTargetId?: string } | undefined)?.markTargetId;

  it('asks for the creature, and keeps it beside what the use took', async () => {
    await begin(sworn());
    expect(await swear()).toEqual({ ok: false, error: 'Choose the creature for Test Oath first' });
    expect([await used(), (await heroRows()).length]).toEqual([0, 0]);
    expect(await swear('orc')).toMatchObject({ ok: true });
    expect([await used(), economy()?.bonus, await markOf()]).toEqual([1, true, 'orc']);
  });

  it('cannot be moved to another creature', async () => {
    await begin(sworn());
    const { applied: [id] = [] } = await swear('orc');
    expect(await call(player, 'effect.mark', { id, target: { tokenId: 'pal' } })).toMatchObject({ ok: false });
    expect(await markOf()).toBe('orc');
  });

  it('refuses a player one out of reach, and only warns the DM', async () => {
    await begin(sworn());
    await place(hero(), foe('orc', 5));
    expect(await swear('orc')).toEqual({ ok: false, error: 'Test Oath reaches 10 feet, and the creature is 20 feet away' });
    expect([await used(), economy()?.bonus ?? false, (await heroRows()).length]).toEqual([0, false, 0]);
    expect(await swear('orc', gm)).toMatchObject({ ok: true, warning: expect.stringContaining('20 feet away') });
    expect(await markOf()).toBe('orc');
  });

  it('tells a player no distance to a creature they are not sent', async () => {
    await begin(sworn());
    await place(hero(), foe('orc', 5, { visible: false }));
    expect((await swear('orc')).error).not.toContain('feet');
  });

  it('ends as that creature\'s token is deleted, not as another\'s is', async () => {
    await begin(sworn());
    await swear('orc');
    const dm = request.agent(app);
    expect((await dm.post('/api/auth/login').send({ email: `fstates-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    expect((await dm.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/pal`)).status).toBe(200);
    expect(await heroRows()).toHaveLength(1);
    expect((await dm.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/orc`)).status).toBe(200);
    expect(await heroRows()).toHaveLength(0);
  });

  it('ends as that creature falls, not as another does; the player is not told why', async () => {
    await begin(sworn());
    await swear('orc');
    seenByPlayer.length = 0;
    await call(gm, 'token.damage', { mapId, tokenId: 'pal', parts: [{ amount: 200 }] });
    await new Promise((r) => setTimeout(r, 400));
    expect(await heroRows()).toHaveLength(1);
    await call(gm, 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 200 }] });
    await eventually(heroRows, (rows) => rows.length === 0);
    await eventually(() => seenByPlayer.join('\n'), (t) => t.includes('Test Oath is over'));
    expect(seenByPlayer.join('\n')).not.toContain('its target fell');
  });

  describe('with a feature that lets it move', () => {
    const moving = (waits = 'state:test-oath') => {
      const data = sworn() as unknown as Extra & { featuresAndTraits: Extra[] };
      return { ...data, featuresAndTraits: [...data.featuresAndTraits, { name: 'Test Pursuit', description: '', effects: [{ name: 'Test Pursuit', source: { kind: 'feature', name: 'Test Pursuit' }, modifiers: [{ kind: 'knack', does: 'markMoves', when: [waits] }] }] }] };
    };
    /** The oath as the player was last sent it. */
    const sent = () => (seenByPlayer.map((t) => JSON.parse(t) as [string, { effects: Array<{ marked?: true; markFree?: true; effect: { name: string; markTargetId?: string } }> }]).filter(([e]) => e === 'effects.state').at(-1)?.[1].effects ?? []).find((v) => v.effect.name === 'Test Oath') ?? {} as { marked?: true; markFree?: true };
    const free = () => ('effect' in sent() ? sent().markFree : null);
    const fell = async () => { await call(gm, 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 200 }] }); };

    it('stays as that creature falls, naming nobody, and then names another within its feet, for no use', async () => {
      await begin(moving());
      const { applied: [id] = [] } = await swear('orc');
      expect(await call(player, 'effect.mark', { id, target: { tokenId: 'pal' } })).toMatchObject({ ok: false });
      // Out of sight is not fallen: the player is told that it names one still.
      await place(hero(), foe('orc', 2, { visible: false }), foe('pal', 3));
      player.emit('effects.request_state');
      await eventually(() => sent().marked, (told) => told === true);
      expect(free()).toBeUndefined();
      await place(hero(), foe('orc', 2), foe('pal', 3));
      await fell();
      await eventually(markOf, (mark) => mark === undefined);
      await eventually(free, (told) => told === true);
      await eventually(() => seenByPlayer.join('\n'), (t) => t.includes('Test Oath can move to another creature'));
      expect(seenByPlayer.join('\n')).not.toContain('its target fell');
      await place(hero(), foe('orc', 2), foe('pal', 9));
      expect(await call(player, 'effect.mark', { id, target: { tokenId: 'pal' } })).toMatchObject({ ok: false, error: expect.stringContaining('reaches 10 feet') });
      expect(await markOf()).toBeUndefined();
      await place(hero(), foe('orc', 2), foe('pal', 3));
      expect(await call(player, 'effect.mark', { id, target: { tokenId: 'pal' } })).toMatchObject({ ok: true });
      expect([await markOf(), await used()]).toEqual(['pal', 1]);
      expect(await call(player, 'effect.mark', { id, target: { tokenId: 'orc' } })).toMatchObject({ ok: false });
    });

    it('keeps what was written to the effect while that creature fell', async () => {
      await begin(moving());
      const { applied: [id] = [] } = await swear('orc');
      const read = prisma.activeEffect.findMany.bind(prisma.activeEffect);
      const late = jest.spyOn(prisma.activeEffect, 'findMany').mockImplementation((async (args: Parameters<typeof read>[0]) => {
        const found = await read(args);
        // Only the read of the states that name the fallen one; then another write lands.
        if (JSON.stringify(args?.where ?? {}).includes('markTargetId')) await prisma.$executeRaw`UPDATE "ActiveEffect" SET "effect" = jsonb_set("effect", '{name}', '"Test Oath, renewed"') WHERE "id" = ${id}`;
        return found;
      }) as never);
      try {
        await fell();
        await eventually(markOf, (mark) => mark === undefined);
      } finally {
        late.mockRestore();
      }
      expect((await heroRows())[0].effect).toMatchObject({ name: 'Test Oath, renewed' });
    });

    it('moves without undoing what was written to the effect meanwhile', async () => {
      await begin(moving());
      const { applied: [id] = [] } = await swear('orc');
      await fell();
      await eventually(markOf, (mark) => mark === undefined);
      const read = prisma.activeEffect.findFirst.bind(prisma.activeEffect);
      const late = jest.spyOn(prisma.activeEffect, 'findFirst').mockImplementation((async (args: Parameters<typeof read>[0]) => {
        const found = await read(args);
        // The read the mark is written after; the one before it also asks for the character.
        if (!args?.include) await prisma.$executeRaw`UPDATE "ActiveEffect" SET "effect" = jsonb_set("effect", '{name}', '"Test Oath, renewed"') WHERE "id" = ${id}`;
        return found;
      }) as never);
      try {
        expect(await call(player, 'effect.mark', { id, target: { tokenId: 'pal' } })).toMatchObject({ ok: true });
        expect(late).toHaveBeenCalled();
      } finally {
        late.mockRestore();
      }
      expect((await heroRows())[0].effect).toMatchObject({ name: 'Test Oath, renewed', markTargetId: 'pal' });
    });

    it('ends as ever where that feature speaks of another state', async () => {
      await begin(moving('state:rage'));
      await swear('orc');
      await fell();
      await eventually(heroRows, (rows) => rows.length === 0);
    });
  });
});

describe('an effect that one roll ends', () => {
  const ready = async (...once: Extra[]) => {
    await begin(sheet('Rogue', 9));
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson({ name: 'Test Opening', source: { kind: 'feature', name: 'Test Opening' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv' }], once }) } });
  };
  const stands = async () => (await heroRows()).length === 1;
  const check = (purpose: string, more: Extra = {}, socket = player) => call(socket, 'dice.roll', { expression: '1d20+5', purpose, kind: 'check', tokenId: 'hero', mapId, ...more });
  const shot = { weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: ['Ammunition'], ability: 'dex' } };

  it('ends with the check it waits for, not with another one', async () => {
    await ready({ kind: 'check', skill: 'acrobatics' }, { kind: 'check', skill: 'athletics' });
    expect(await check('Stealth')).toMatchObject({ ok: true });
    expect(await stands()).toBe(true);
    expect(await check('Athletics')).toMatchObject({ ok: true });
    await eventually(stands, (on) => !on);
  });

  it('ends with the melee attack it waits for, not with a shot or a check', async () => {
    await ready({ kind: 'attack', melee: true });
    expect(await attack('pal', shot)).toMatchObject({ ok: true });
    expect(await check('Acrobatics')).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(await stands()).toBe(true);
    expect(await attack('orc')).toMatchObject({ ok: true });
    await eventually(stands, (on) => !on);
  });

  it('ends with the roll for initiative', async () => {
    await ready({ kind: 'check', skill: 'initiative' });
    expect(await check('Acrobatics')).toMatchObject({ ok: true });
    expect(await stands()).toBe(true);
    gm.emit('initiative.roll', { tokenId: 'hero', mapId, expression: '1d20+3' });
    await eventually(stands, (on) => !on);
  });

  it('stays after a secret roll of the DM\'s, which its end would show, and an attack says so to the DM', async () => {
    await ready({ kind: 'attack', melee: true }, { kind: 'check' });
    expect(await check('Acrobatics', { secret: true }, gm)).toMatchObject({ ok: true });
    expect(await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'orc', weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [], ability: 'str' }, roll: { expression: '1d20+5' }, secret: true }))
      .toMatchObject({ ok: true, warning: expect.stringContaining('Test Opening still stands') });
    await new Promise((r) => setTimeout(r, 300));
    expect(await stands()).toBe(true);
  });

  it('stays after a hidden token\'s attack, which no player is sent', async () => {
    await ready({ kind: 'attack', melee: true });
    await place({ ...hero(), visible: false }, foe('orc', 2));
    expect(await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'orc', weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [], ability: 'str' }, roll: { expression: '1d20+5' } }))
      .toMatchObject({ ok: true, warning: expect.stringContaining('Test Opening still stands') });
    await new Promise((r) => setTimeout(r, 300));
    expect(await stands()).toBe(true);
  });

  it('is sent to a player without the roll that ends it', async () => {
    await ready({ kind: 'attack' });
    await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name: 'Test Glow', source: { kind: 'manual', name: 'Test Glow' }, modifiers: [] } });
    await eventually(() => seenByPlayer.join('\n'), (t) => t.includes('Test Opening'));
    expect(seenByPlayer.join('\n')).not.toContain('"once"');
  });
});

describe('Multiattack Defense', () => {
  const ranger = () => sheet('Ranger', 7, { classes: [{ name: 'Ranger', level: 7, subclass: 'Hunter' }], armorClass: 10, acMode: 'manual', featuresAndTraits: [{ name: 'Multiattack Defense', description: '' }] });
  const strike = async (actorTokenId = 'orc', more: Extra = {}) => {
    const { eventId } = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId, targetTokenId: 'hero', roll: { expression: '1d1+29' }, ...more });
    return (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0]?.ac))!.targets[0];
  };
  const waiting = { damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'slashing' }] }, stopAfterHit: true };

  it('counts a hit whose damage is not rolled yet, and one of an earlier turn for nothing', async () => {
    await begin(ranger());
    const first = await strike('orc', waiting);
    expect((await strike()).ac).toBe(first.ac! + 4);
    // Its damage comes once the next creature's turn runs.
    await prisma.combatEvent.deleteMany({ where: { campaignId } });
    fightOf('orc', 'hero', 'pal');
    await strike('orc', waiting);
    const { id: eventId } = events.at(-1)!;
    fightOf('pal', 'hero', 'orc');
    expect(await call(gm, 'combat.damage', { eventId, additions: [] })).toMatchObject({ ok: true });
    await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => ['resolved', 'applied'].includes(e!.stage));
    expect((await strike()).ac).toBe(first.ac);
  });

  it('adds 4 to the Armor Class against the creature that hit, for the rest of the turn', async () => {
    await automation({ attackDamage: 'manual' });
    await begin(ranger());
    const first = await strike();
    expect(first.outcome).toBe('hit');
    const again = await strike();
    expect(again.ac).toBe(first.ac! + 4);
    expect(again.byTraits).toEqual([expect.stringContaining('+4 Armor Class')]);
    expect((await strike('pal')).ac).toBe(first.ac);
    fightOf('orc', 'hero', 'pal');
    expect((await strike()).ac).toBe(first.ac);
    expect(seenByPlayer.join('\n')).not.toContain('+4 Armor Class');
  });

  it('is not there without the feature', async () => {
    await automation({ attackDamage: 'manual' });
    await begin(sheet('Ranger', 7, { armorClass: 10, acMode: 'manual' }));
    expect((await strike()).ac).toBe((await strike()).ac);
  });
});

describe('dice on an attack against the creature a state names', () => {
  const pressing = () => sheet('Paladin', 7, { featuresAndTraits: [{ name: 'Test Zeal', description: '', effects: [{ name: 'Test Zeal', source: { kind: 'feature', name: 'Test Zeal' }, modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 6 }, when: ['state:test-oath', 'vsMarked'] }], state: { key: 'test-oath', duration: { rounds: 10 }, foeWithin: 60, noAdvantage: true } }] }] });
  const rolled = async (targetTokenId: string, socket = player) => {
    const { eventId } = await call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId, weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [], ability: 'str' }, roll: { expression: '1d20+5' } });
    const event = await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.roll?.rollId);
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: event!.roll!.rollId! } })).expression;
  };

  it('are rolled against that one alone, and in a DM\'s public roll only where its player is sent it', async () => {
    await automation({ standardActions: 'manual' });
    await begin(pressing());
    expect(await call(player, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(pressing()).find((s) => s.key === 'test-oath')!.effect, sourceCharacterId: heroId, markTarget: { tokenId: 'orc' } })).toMatchObject({ ok: true });
    expect(await rolled('orc')).toContain('1d6');
    expect(await rolled('pal')).not.toContain('1d6');
    expect(await rolled('orc', gm)).toContain('1d6');
    await place(hero(), foe('orc', 2, { visible: false }), foe('pal', 3));
    expect(await rolled('orc', gm)).not.toContain('1d6');
  });

  it('tell a player nothing of which of two mere shapes is the one named: the DM alone is told', async () => {
    const told: string[] = [];
    const listen = (e: { text: string }) => { told.push(e.text); };
    gm.on('effect.hook', listen);
    await automation({ standardActions: 'manual' });
    await begin(pressing());
    const shape = { obscured: true };
    await place(hero(), foe('orc', 2, shape), foe('pal', 2, shape));
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson({
      name: 'Test Oath', source: { kind: 'feature', name: 'Test Oath' }, inState: { key: 'test-oath', foe: true }, markTargetId: 'orc',
      modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }, { kind: 'critRange', min: 2, when: ['vsMarked'] }],
    }) } });
    /** What the player is sent of an attack that shows a 10, without the ids and times that differ every time. */
    const heardOf = async (target: string) => {
      seenByPlayer.length = 0;
      const ten = jest.spyOn(Math, 'random').mockReturnValue(0.46);
      const expression = await rolled(target).finally(() => ten.mockRestore());
      expect(expression).not.toContain('1d6');
      await new Promise((r) => setTimeout(r, 300));
      const uuid = /[0-9a-f]{8}-[0-9a-f-]{27}/g;
      return seenByPlayer.map((t) => t.replace(uuid, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time').replaceAll(`"${target}"`, '"shape"')).sort();
    };
    const named = await heardOf('orc');
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this attack') && t.includes('would be a critical hit'));
    told.length = 0;
    expect(named.length).toBeGreaterThan(0);
    expect(named.join('\n')).not.toMatch(/adds dice|critical/);
    expect(await heardOf('pal')).toEqual(named);
    expect(told.join('\n')).not.toMatch(/adds dice|critical/);
    gm.off('effect.hook', listen);
    // Seen whole, both count.
    await place(hero(), foe('orc', 2), foe('pal', 3));
    expect(await rolled('orc')).toContain('1d6');
  });
});

describe('dice on a save against the creature a state names', () => {
  const warded = () => sheet('Ranger', 7, { featuresAndTraits: [{ name: 'Test Ward', description: '', effects: [{ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 }, when: ['state:test-oath', 'vsMarked'] }], state: { key: 'test-oath', duration: { rounds: 10 }, foeWithin: 60, noAdvantage: true } }] }] });
  const saveAgainst = async (actorTokenId: string | null, more: Extra = {}) => {
    const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['hero'], ability: 'dex', dc: 12, ...more });
    await call(gm, 'combat.resolve', { eventId });
    const event = await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0]?.roll?.rollId);
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: event!.targets[0].roll!.rollId! } })).expression;
  };
  const name = async () => expect(await call(player, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(warded()).find((s) => s.key === 'test-oath')!.effect, sourceCharacterId: heroId, markTarget: { tokenId: 'orc' } })).toMatchObject({ ok: true });

  it('are rolled against that creature alone', async () => {
    await begin(warded());
    await name();
    expect(await saveAgainst('orc')).toContain('1d6');
    expect(await saveAgainst('pal')).not.toContain('1d6');
    expect(await saveAgainst(null)).not.toContain('1d6');
  });

  it('of two states that name different creatures count each against its own', async () => {
    await begin(sheet('Ranger', 7));
    const named = (name: string, markTargetId: string, sides: number) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson({
      name, source: { kind: 'feature', name }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides }, when: ['vsMarked'] }], inState: { key: name.toLowerCase().replace(' ', '-'), foe: true }, markTargetId,
    }) } });
    await named('Test Ward', 'orc', 6);
    await named('Test Guard', 'pal', 8);
    expect(await saveAgainst('orc')).toMatch(/^(?!.*1d8).*1d6/);
    expect(await saveAgainst('pal')).toMatch(/^(?!.*1d6).*1d8/);
  });

  it('count on a save a hit asks for', async () => {
    await begin(warded());
    await place(hero(), foe('orc', 2, { statBlock: { ac: 10, creatureType: 'Medium beast', actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.' }] } }), foe('pal', 3));
    await name();
    await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', weapon: { name: 'Bite' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d1+29' }, damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'piercing' }] } });
    const save = await eventually(() => prisma.diceRoll.findFirst({ where: { campaignId, kind: 'save' } }), (r) => !!r);
    expect(save!.expression).toContain('1d6');
  });

  it('stay out of a save a hit asks for where the player is not sent who hit: the DM alone is told', async () => {
    const told: string[] = [];
    const listen = (e: { text: string }) => { told.push(e.text); };
    gm.on('effect.hook', listen);
    await begin(warded());
    await name();
    await place(hero(), foe('orc', 2, { obscured: true, statBlock: { ac: 10, creatureType: 'Medium beast', actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.' }] } }));
    await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', weapon: { name: 'Bite' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d1+29' }, damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'piercing' }] }, secret: false });
    const save = await eventually(() => prisma.diceRoll.findFirst({ where: { campaignId, kind: 'save' } }), (r) => !!r);
    gm.off('effect.hook', listen);
    expect(save!.expression).not.toContain('1d6');
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this save'));
    expect(seenByPlayer.join('\n')).not.toContain('adds dice');
  });

  it('are named in the prompt alone, without the other dice of the sheet, and only where there are any', async () => {
    await begin(warded());
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson({ name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] }) } });
    const prompted = async (actorTokenId: string) => {
      const sent = new Promise<{ dice?: unknown }>((resolve) => { player.once('combat.save.prompt', resolve); });
      const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['hero'], ability: 'dex', dc: 12, secret: false });
      const { dice } = await sent;
      await call(gm, 'combat.resolve', { eventId });
      return dice;
    };
    expect(await prompted('orc')).toBeUndefined();
    await name();
    expect(await prompted('orc')).toEqual({ dex: '+1d6' });
    expect(await prompted('pal')).toBeUndefined();
  });

  it('stay out of a save whose asker the player is not sent: the DM alone is told', async () => {
    const told: string[] = [];
    const listen = (e: { text: string }) => { told.push(e.text); };
    gm.on('effect.hook', listen);
    await begin(warded());
    await name();
    await place(hero(), foe('orc', 2, { visible: false }), foe('pal', 3));
    seenByPlayer.length = 0;
    expect(await saveAgainst('orc', { secret: false })).not.toContain('1d6');
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this save'));
    gm.off('effect.hook', listen);
    // A save only the DM reads counts them.
    expect(await saveAgainst('orc')).toContain('1d6');
    expect(seenByPlayer.join('\n')).not.toMatch(/adds dice|"marked"|1d6\+/);
  });
});

describe('saves against the spells of a creature that hinders them', () => {
  const feature = (when?: string[]) => sheet('Wizard', 7, { featuresAndTraits: [{ name: 'Test Focus', description: '', effects: [{ name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, modifiers: [{ kind: 'spellMod', mod: { do: 'saveHinder' }, ...(when && { when }) }] }] }] });
  const start = async (data: Extra) => { await begin(data); await place(hero(), foe('orc', 2, { statBlock: { ac: 10, creatureType: 'Medium humanoid', savingThrows: { wis: 1 } } }), foe('pal', 3)); };
  const saved = async (targetTokenId: string, more: Extra = {}) => {
    const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'hero', targetTokenIds: [targetTokenId], ability: 'wis', dc: 12, spell: { name: 'Test Dread' }, ...more });
    await call(gm, 'combat.resolve', { eventId });
    const event = await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0]?.roll?.rollId);
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: event!.targets[0].roll!.rollId! } })).expression;
  };

  it('have disadvantage for others, not for the caster, and not against what is no spell', async () => {
    await start(feature());
    expect(await saved('orc')).toMatch(/^2d20kl1/);
    expect(await saved('hero')).toMatch(/^1d20/);
    expect(await saved('orc', { spell: undefined })).toMatch(/^1d20/);
  });

  it('only while the state it waits for is on, one hidden from the players for the DM\'s rolls alone', async () => {
    await start(feature(['state:test-stance']));
    expect(await saved('orc')).toMatch(/^1d20/);
    const on = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, hidden: true, effect: toJson({ name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, modifiers: [], inState: { key: 'test-stance' } }) } });
    expect(await saved('orc', { secret: true })).toMatch(/^2d20kl1/);
    expect(await saved('orc', { secret: false })).toMatch(/^1d20/);
    await prisma.activeEffect.update({ where: { id: on.id }, data: { hidden: false } });
    expect(await saved('orc', { secret: false })).toMatch(/^2d20kl1/);
  });

  it('is weighed in the choice between two abilities', async () => {
    await start(feature());
    await place(hero(), foe('orc', 2, { statBlock: { ac: 10, creatureType: 'Medium humanoid', savingThrows: { str: 3, wis: 1 } } }), foe('pal', 3));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', appliedById: gmId, effect: toJson({ name: 'Test Drain', source: { kind: 'spell', name: 'Test Drain' }, modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'str' }, mode: 'dis' }] }) } });
    // Hindered in both, the better bonus; else the one without disadvantage.
    expect(await saved('orc', { abilities: ['wis', 'str'] })).toBe('2d20kl1+3');
    expect(await saved('orc', { abilities: ['wis', 'str'], spell: undefined })).toBe('1d20+1');
  });

  it('a save made again as a turn ends, which the DM alone reads, has it too', async () => {
    await start(feature());
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceTokenId: 'hero', appliedById: gmId, effect: toJson({ name: 'Test Dread', source: { kind: 'spell', name: 'Test Dread' }, modifiers: [], duration: { rounds: 10 }, hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 12 }, onSuccess: 'none' } }] }) } });
    const count = () => prisma.diceRoll.findMany({ where: { campaignId, kind: 'save' } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    fightOf('orc', 'hero', 'pal');
    expect(await call(gm, 'initiative.endTurn', { tokenId: 'orc', turnId: getState(campaignId).turnId })).toMatchObject({ ok: true });
    expect((await eventually(count, (r) => r.length > 0))[0].expression).toMatch(/^2d20kl1/);
  });
});

describe('a character of another creature type', () => {
  it('is healed by no spell as an undead, and is as any other', async () => {
    const healed = async (type: string) => {
      await begin(sheet('Cleric', 7, { featuresAndTraits: [{ name: 'Test Blood', description: '', effects: [{ name: 'Test Blood', source: { kind: 'feature', name: 'Test Blood' }, modifiers: [{ kind: 'creatureType', type }] }] }] }));
      const { eventId } = await call(gm, 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pal', targetTokenIds: ['hero'], heal: { expression: '1d1' }, spell: { name: 'Cure Wounds' } });
      return (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0]?.heal))!.targets[0].heal!.withheld;
    };
    expect(await healed('undead')).toBe('undead');
    expect(await healed('fey')).toBeUndefined();
  });
});

describe('a spell its caster casts without concentration', () => {
  const held = async (spell: string, data: Extra) => {
    await begin(data);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const { eventId } = await call(gm, 'combat.request', { kind: 'effect', mapId, actorTokenId: 'hero', targetTokenIds: ['pal'], spell: { name: spell } });
    await call(gm, 'combat.apply', { eventId });
    return (await eventually(() => rowsOn({ targetTokenId: 'pal' }), (r) => r.length === 1))[0].concentrationOf;
  };
  it('is held by nothing, and any other of its spells is', async () => {
    const data = sheet('Cleric', 7, { featuresAndTraits: [{ name: 'Test Focus', description: '', effects: [{ name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, modifiers: [{ kind: 'spellMod', mod: { do: 'noConcentration', spell: 'bless' } }] }] }] });
    expect(await held('Bless', data)).toBeNull();
    expect(await held('Shield of Faith', data)).toBe(heroId);
    expect(await held('Bless', sheet('Cleric', 7))).toBe(heroId);
  });
});

describe('a save another player reads too, against a creature that one is not sent', () => {
  const BITE = { ac: 10, creatureType: 'Medium beast', actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.' }] };
  const told: string[] = [];
  const listen = (e: { text: string }) => { told.push(e.text); };
  let otherId: string;
  const role = (userId: string, as: 'PLAYER' | 'SPECTATOR') => prisma.campaignMembership.update({ where: { userId_campaignId: { userId, campaignId } }, data: { role: as } });
  /** The orc is a mere shape to all but the hero's player, where `known`. The hero's state names it, and the hero stands in its aura. */
  const setUp = async (known: boolean) => {
    await begin(sheet('Ranger', 7));
    await place(hero(), foe('orc', 2, { obscured: true, statBlock: BITE, ...(known && { controlledBy: playerId }) }));
    await prisma.activeEffect.createMany({ data: [
      { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true }, markTargetId: 'orc' },
      { name: 'Test Dread', source: { kind: 'area', name: 'Test Dread', id: 'aura:orc:orc:x' }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'dis', when: ['vsAuraHolder'] }] },
    ].map((effect) => ({ campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson(effect) })) });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    told.length = 0;
  };
  /** The save of an event, and one that a hit asks for beside its own. */
  const saves = {
    event: async () => {
      const asked = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['hero'], ability: 'dex', dc: 12, spell: { name: 'Test Dread' }, secret: false });
      expect(asked).toMatchObject({ ok: true });
      // Of a creature no player has, it is rolled already.
      await call(gm, 'combat.resolve', { eventId: asked.eventId });
    },
    hit: () => call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', weapon: { name: 'Bite' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d1+29' }, damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'piercing' }] }, secret: false }),
  };
  const rolledBy = async (kind: keyof typeof saves) => {
    await saves[kind]();
    return (await eventually(() => prisma.diceRoll.findFirst({ where: { campaignId, kind: 'save' } }), (r) => !!r))!.expression;
  };

  beforeAll(async () => {
    otherId = (await createTestUser({ email: `fstates-o-${runId}@test.mistwarden.local` })).id;
    gm.on('effect.hook', listen);
  });
  afterEach(async () => {
    await prisma.campaignMembership.deleteMany({ where: { campaignId, userId: otherId } });
    await role(playerId, 'PLAYER');
  });
  afterAll(async () => {
    gm.off('effect.hook', listen);
    await cleanupUsers([otherId]);
  });
  const join = () => prisma.campaignMembership.create({ data: { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] } });

  it.each(['event', 'hit'] as const)('counts neither its dice nor its aura, and tells the DM (%s)', async (kind) => {
    await setUp(true);
    // Who reads it is the hero's player alone, and they are sent the creature.
    expect(await rolledBy(kind)).toMatch(/^2d20kl1.*1d6/);
    expect(told.join('\n')).not.toContain('Test');
    await join();
    await setUp(true);
    expect(await rolledBy(kind)).toMatch(/^1d20(?!.*1d6)/);
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this save') && /disadvantage on this save/.test(t));
  });

  it('nor where the creature\'s own player is one no more', async () => {
    await join();
    await role(playerId, 'SPECTATOR');
    await setUp(false);
    expect(await rolledBy('event')).toMatch(/^1d20(?!.*1d6)/);
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this save'));
  });
});

describe('who reads a save or a check decides what counts in it', () => {
  const told: string[] = [];
  const listen = (e: { text: string }) => { told.push(e.text); };
  let io: ReturnType<typeof getSocketInstance>;
  let extra: string[];
  const WARD = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }, { kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }], inState: { key: 'test-ward', foe: true } };
  const DREAD = { name: 'Test Dread', source: { kind: 'area', name: 'Test Dread', id: 'aura:orc:orc:x' }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'dis', when: ['vsAuraHolder'] }] };
  const give = (effect: object, on: object, more: object = {}) => prisma.activeEffect.create({ data: { campaignId, appliedById: gmId, effect: toJson(effect), ...on, ...more } });
  const friend = (more: Extra = {}) => tok('friend', 1, { characterId: friendId, controlledBy: extra[0], type: 'player', position: { x: 1, y: 3 }, ...more });
  /** Everybody in light; `wall`: between the friend and the orc, and not between the friend and the hero. */
  const light = (on: boolean, wall = false) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: on, globalIllumination: on, wallSegments: toJson(wall ? [{ id: 'w', x1: 150, y1: 95, x2: 150, y2: 500, type: 'wall' }] : []) } });
  const lastRoll = (kind: string, who?: string) => eventually(() => prisma.diceRoll.findFirst({ where: { campaignId, kind, ...(who && { characterName: who }) }, orderBy: { rolledAt: 'desc' } }), (r) => !!r);

  beforeAll(async () => {
    io = getSocketInstance();
    extra = [];
    for (const name of ['two', 'spec']) extra.push((await createTestUser({ email: `fstates-${name}-${runId}@test.mistwarden.local` })).id);
    await prisma.campaignMembership.createMany({ data: [{ userId: extra[0], campaignId, role: 'PLAYER', characterIds: [] }, { userId: extra[1], campaignId, role: 'SPECTATOR', characterIds: [] }] });
    gm.on('effect.hook', listen);
  });
  beforeEach(async () => {
    await begin(sheet('Ranger', 7));
    told.length = 0;
  });
  afterEach(() => light(false));
  afterAll(async () => {
    gm.off('effect.hook', listen);
    await prisma.campaignMembership.deleteMany({ where: { campaignId, userId: { in: extra } } });
    await cleanupUsers(extra);
  });

  /** A save at a turn's end, and one an aura asks: both of the orc's. */
  const hooks: Record<'hook' | 'aura', () => Promise<void>> = {
    hook: () => runHook(io!, campaignId, {
      row: { id: randomUUID(), targetCharacterId: heroId, targetTokenId: 'hero', sourceCharacterId: null, sourceTokenId: 'orc', hidden: false },
      effect: { name: 'Test Hold', source: { kind: 'feature', name: 'Test Hold' }, modifiers: [] } as never,
      hook: { at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 12 }, onSuccess: 'none' } },
    }),
    aura: () => auraSaveOnEntry(io!, campaignId, { id: randomUUID(), targetCharacterId: heroId, targetTokenId: 'hero', sourceCharacterId: null, sourceTokenId: 'orc', hidden: false },
      { ...DREAD, modifiers: [] } as never, { ability: 'wis', dc: 12, gives: 'frightened' }),
  };

  it.each(['hook', 'aura'] as const)('a spectator on a lit map, who is sent neither, takes nothing from the save; a player not sent the creature does (%s)', async (kind) => {
    await place(hero(), friend(), foe('orc', 6));
    const both = async () => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await give({ ...WARD, markTargetId: 'orc' }, { targetCharacterId: heroId });
      await give(DREAD, { targetCharacterId: heroId });
      told.length = 0;
      await hooks[kind]();
      return (await lastRoll('save'))!;
    };
    await light(true);
    const counted = await both();
    expect(counted.expression).toMatch(/^2d20kl1.*1d6/);
    // The players who are sent the hero read it, and the spectator, who is not, does not.
    expect([...(counted.breakdown as { sentTo: string[] }).sentTo].sort()).toEqual([playerId, extra[0]].sort());
    expect(told.join('\n')).not.toContain('left out');
    await light(true, true);
    const kept = await both();
    expect(kept.expression).toMatch(/^1d20(?!.*1d6)/);
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this save') && /disadvantage on this save/.test(t));
  });

  it('a save stays public where everybody is sent the creature that makes it, and where it stands on no map', async () => {
    await place(hero(), foe('orc', 6));
    await hooks.hook();
    expect((await lastRoll('save'))!.secret).toBe(false);
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await place(foe('orc', 6));
    await hooks.hook();
    expect((await lastRoll('save'))!.secret).toBe(false);
  });

  it('half cover that stays out is told to the DM, for a save and for an Armor Class', async () => {
    const bulwark = { name: 'Test Bulwark', source: { kind: 'area', name: 'Test Bulwark', id: 'aura:orc:orc:y' }, modifiers: [{ kind: 'cover', level: 'half' }] };
    const row = { targetCharacterId: heroId, targetTokenId: 'hero', hidden: false };
    await place(hero(), foe('rival', 3), foe('orc', 2, { obscured: true }));
    await give(bulwark, { targetCharacterId: heroId });
    const token = hero() as unknown as Parameters<typeof coverGiven>[2];
    await rollRowSave(io!, campaignId, row, 'dex', 'Test', 12, undefined, { coverOn: token });
    expect((await lastRoll('save'))!.purpose).not.toContain('cover');
    await eventually(() => told.join('\n'), (t) => /Test Bulwark: hero has half cover.*left out/.test(t));
    told.length = 0;
    await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'rival', targetTokenId: 'hero', weapon: { name: 'Claw' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d20+5' } });
    await eventually(() => told.join('\n'), (t) => /Test Bulwark: hero has half cover.*left out/.test(t));
    // Shown: it counts, and there is nothing to tell.
    told.length = 0;
    await place(hero(), foe('orc', 2));
    expect(await coverGiven(campaignId, row, token, () => true)).toBe(true);
    expect(told).toEqual([]);
  });

  it('a contest counts the dice of each side against the other, where who reads the check is sent that one', async () => {
    const contest = async (orc: Extra) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await place(hero(), foe('orc', 2, { statBlock: { ac: 10, abilities: { str: 10, dex: 10 } }, ...orc }));
      await give({ ...WARD, markTargetId: 'orc' }, { targetCharacterId: heroId });
      await give({ ...WARD, markTargetId: 'hero' }, { targetTokenId: 'orc' });
      told.length = 0;
      const { contest: c } = await call(gm, 'contest.start', { tokenId: 'hero', targetTokenId: 'orc', mapId, kind: 'grapple' }) as Answer & { contest: { id: string } };
      await call(gm, 'contest.roll', { contestId: c.id, side: 'attacker', skill: 'athletics', expression: '1d20' });
      await call(gm, 'contest.roll', { contestId: c.id, side: 'target', skill: 'athletics', expression: '1d20' });
      const rolls = await eventually(() => prisma.diceRoll.findMany({ where: { campaignId, kind: 'check' }, orderBy: { rolledAt: 'asc' } }), (r) => r.length === 2);
      return rolls.map((r) => r.expression.includes('1d6'));
    };
    expect(await contest({})).toEqual([true, true]);
    expect(told.join('\n')).not.toContain('left out');
    // A shape to every player: who reads the hero's check is not sent it. Those who read the orc's are sent the hero.
    expect(await contest({ obscured: true })).toEqual([false, true]);
    await eventually(() => told.join('\n'), (t) => t.includes('Test Ward: hero adds dice to this check, which are left out'));
  });

  it('a save against a ward counts what the attacker has against the creature whose ward it is', async () => {
    const ward = async (orc: Extra) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await place(hero(), foe('orc', 2, orc));
      await give({ name: 'Sanctuary', source: { kind: 'spell', name: 'Sanctuary' }, modifiers: [{ kind: 'ward', ability: 'wis', dc: 12 }] }, { targetTokenId: 'orc' });
      await give({ ...WARD, markTargetId: 'orc' }, { targetCharacterId: heroId });
      await give(DREAD, { targetCharacterId: heroId });
      told.length = 0;
      clearWards(campaignId);
      await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'orc', weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [], ability: 'str' }, roll: { expression: '1d20+5' } });
      return (await lastRoll('save'))!.expression;
    };
    expect(await ward({})).toMatch(/^2d20kl1.*1d6/);
    expect(told.join('\n')).not.toContain('left out');
    expect(await ward({ obscured: true })).toMatch(/^1d20(?!.*1d6)/);
    await eventually(() => told.join('\n'), (t) => t.includes('adds dice to this save') && /disadvantage on this save/.test(t));
  });

  it('the ability of a save players read is not picked by an effect the DM alone knows of', async () => {
    const pick = async (secret: boolean) => {
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      const asked = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['hero'], ability: 'dex', abilities: ['dex', 'str'], dc: 12, spell: { name: 'Test Bolt' }, secret });
      expect(asked).toMatchObject({ ok: true });
      await call(gm, 'combat.resolve', { eventId: asked.eventId });
      return (await lastRoll('save'))!.purpose;
    };
    await place(hero(), foe('orc', 2));
    await give({ name: 'Test Poise', source: { kind: 'feature', name: 'Test Poise' }, modifiers: [{ kind: 'bonus', target: 'save.dex', amount: 5 }] }, { targetCharacterId: heroId });
    await give({ name: 'Test Boon', source: { kind: 'feature', name: 'Test Boon' }, modifiers: [{ kind: 'bonus', target: 'save.str', amount: 20 }] }, { targetCharacterId: heroId }, { hidden: true });
    expect(await pick(false)).toMatch(/^Dexterity Save/);
    expect(await pick(true)).toMatch(/^Strength Save/);
  });

  it('a zone over 30 creatures reads the map once for each save, and again only for a creature that has something against who asks it', async () => {
    const ORCS = 30;
    await place(...Array.from({ length: ORCS }, (_, i) => foe(`orc${i}`, 0, { position: { x: 1 + (i % 10), y: 1 + Math.floor(i / 10) }, statBlock: { ac: 10, abilities: { wis: 10 } } })), hero(20));
    await automation({ effects: 'suggest' });
    /** The queries for every map's tokens, by which a save finds its creature and who asks it. */
    const reads = async () => {
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      const { id } = await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'sphere', anchorX: 300, anchorY: 125, sizeFt: 60, exact: true, label: 'Blaze', effect: 'damage', damage: '7', damageType: 'fire', damageWhen: 'appear', saveAbility: 'wis', saveDc: 12, concentrationOf: heroId } });
      const maps = jest.spyOn(prisma.map, 'findMany');
      await appearSaves(io!, campaignId, id);
      const count = maps.mock.calls.filter(([a]) => a?.select?.tokens).length;
      maps.mockRestore();
      await prisma.mapArea.delete({ where: { id } });
      expect(await prisma.diceRoll.count({ where: { campaignId, kind: 'save' } })).toBe(ORCS);
      return count;
    };
    expect(await reads()).toBe(ORCS);
    // One of them stands in an aura of the caster's: who asks is looked up, and its save worked out again with that.
    await give({ ...DREAD, source: { ...DREAD.source, id: 'aura:hero:hero:x' } }, { targetTokenId: 'orc0' });
    expect(await reads()).toBe(ORCS + 2);
    expect((await prisma.diceRoll.findMany({ where: { campaignId, kind: 'save', expression: { startsWith: '2d20kl1' } } }))).toHaveLength(1);
  });
});
