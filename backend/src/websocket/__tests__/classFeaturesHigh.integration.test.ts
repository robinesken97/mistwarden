// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features from 11th level on that the server works out, over real sockets:
 *
 * - Relentless Rage: the save against 0 hit points, its DC until a rest, by hand under suggest and manual.
 * - Whirlwind Attack, Volley: the whole action for one attack against each creature near, and nothing after it.
 * - Holy Nimbus: 10 radiant damage as an enemy starts its turn near. Purity of Spirit, Protection from Evil and Good: disadvantage
 *   for an attacker of the types they name, its reason for the DM alone.
 * - Hurl Through Hell: offered on a hit, the damage at the end of the warlock's next turn, none for a fiend.
 * - Sanctuary, Tranquility, Nature's Sanctuary: a save before the attack. Neither charmed nor frightened by the types a feature names.
 * - Quivering Palm: set on a hit for ki, ended by an action, 0 hit points or the damage.
 * - Draconic Presence: points, concentration, a save as a turn starts. Holy Nimbus: advantage against the spells of fiends and undead.
 *   Stand Against the Tide: a missed attack repeated against another creature.
 * - Cleansing Touch (`feature.heal`): one spell ended for a use. Use Magic Device: a scroll of no class of the reader's.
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
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { switchableStates } from '../../utils/rules/effects/evaluate';
import { onTurnChange, runHook } from '../../services/effectClock';
import { afterTokenMoved } from '../../services/tokenMoved';
import type { Effect } from '../../utils/rules/effects/model';
import { readEffects } from '../../utils/rules/effects/model';
import { endConcentrationOf } from '../../services/concentration';
import { settleIncapacitated } from '../../services/bindingConditions';
import * as wards from '../../services/wards';
import { syncStandIns } from '../../services/standIn';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import type { CombatEvent, CombatSavePrompt } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState } from '../initiativeState';
import type { Token } from '../shared';

jest.setTimeout(40000);

const { clearWards } = wards;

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
const switchOn = async (data: unknown, key: string, socket = player): Promise<string> => {
  const { effect } = switchableStates(data).find((s) => s.key === key)!;
  const answer = await call(socket, 'effect.apply', { targets: [{ characterId: heroId }], effect, sourceCharacterId: heroId });
  expect(answer).toMatchObject({ ok: true });
  return answer.applied![0];
};
const rowsOn = (target: Prisma.ActiveEffectWhereInput) => prisma.activeEffect.findMany({ where: { campaignId, ...target } });
const turn = (prev: string, next: string, roundWrapped = false) => onTurnChange(server.io, campaignId, { prev, next, roundWrapped } as never);
const tokenNow = async (id: string) => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: { current: number } | null; conditions: string[] }>).find((t) => t.id === id)!;
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const fightOf = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null })) } as never);
const economy = () => getState(campaignId).combatants.find((c) => c.tokenId === 'hero')?.economy;
/** The last copy of an event the DM was sent. */
const eventAt = async (id: string, stage: string) => (await eventually(() => events.filter((e) => e.id === id).at(-1), (e) => e?.stage === stage))!;
const hero = (x = 1) => tok('hero', x, { characterId: heroId, controlledBy: playerId, type: 'player' });
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 90, max: 90, temp: 0 }, statBlock: { ac: 10, creatureType: 'Medium humanoid' }, ...extra });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: `classhigh-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `classhigh-p-${runId}@test.mistwarden.local` })];
  [gmId, playerId] = [g.id, p.id];
  http = request.agent(app);
  expect((await http.post('/api/auth/login').send({ email: p.email, password: TEST_PASSWORD })).status).toBe(200);
  campaignId = (await prisma.campaign.create({ data: { name: `High features ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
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

describe('Relentless Rage (SRD 5.1)', () => {
  type Stored = { hp: { current: number }; featuresAndTraits?: Array<{ uses?: { used: number } }>; zeroHpSaves?: Record<string, number>; deathSaves?: { failures: number } };
  const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, stat(10)]));
  const barbarian = (over: object = {}) => ({
    ...sheet('Barbarian', 11), hp: { current: 10, maximum: 30, temporary: 0 }, stats, savingThrows: {},
    activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }], ...over,
  });
  const now = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as Stored;
  /** A hit of `amount` with every d20 showing `face`; what is stored after it, the saves rolled and what the player is told. */
  const hurt = async (amount: number, face: number, over: object | null = {}, mode?: string, hit: object = {}, rules: object = {}) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { deathSaves: mode } : {}, rules: toJson(rules) } });
    if (over) await prisma.character.update({ where: { id: heroId }, data: { data: toJson(barbarian(over)) } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    seenByPlayer.length = 0;
    const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
    expect(await call(gm, 'character.hp.update', { characterId: heroId, delta: -amount, ...hit })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 150));
    random.mockRestore();
    const told = seenByPlayer.map((t) => JSON.parse(t) as [string, { text: string }]).filter(([e]) => e === 'effect.hook').map(([, p]) => p.text).filter((t) => /^(Relentless|Oath-Kept|Grave Ward|Barrow Will)/.test(t));
    const { hp, zeroHpSaves, featuresAndTraits } = await now();
    return { hp: hp.current, saves: zeroHpSaves, used: featuresAndTraits?.[0]?.uses?.used, rolls: (await prisma.diceRoll.findMany({ where: { campaignId } })).map((r) => r.purpose), told };
  };
  const ENDURANCE = { featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max: 1, used: 0, recharge: 'long' } }] };
  const SAVE = 'Constitution Save (Relentless Rage)';
  afterAll(() => prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }));

  it('stands at 1 hit point on a save against DC 10, and 5 more each time until a rest', async () => {
    expect(await hurt(10, 10)).toEqual({ hp: 1, saves: { 'Relentless Rage': 1 }, used: undefined, rolls: [SAVE], told: ['Relentless Rage: 1 hit point instead of 0'] });
    // DC 15 now: 14 is not enough, and the failure counts as well.
    expect(await hurt(1, 14, null)).toMatchObject({ hp: 0, saves: { 'Relentless Rage': 2 }, rolls: [SAVE], told: [] });
    expect(await hurt(10, 19, { zeroHpSaves: { 'Relentless Rage': 2 } })).toMatchObject({ hp: 0, saves: { 'Relentless Rage': 3 } });
    expect(await hurt(10, 20, { zeroHpSaves: { 'Relentless Rage': 2 } })).toMatchObject({ hp: 1, saves: { 'Relentless Rage': 3 } });
  });

  it('adds the Constitution save, and counts a rage the table put on', async () => {
    expect(await hurt(10, 6, { savingThrows: { constitution: { proficient: true, bonus: 4 } } })).toMatchObject({ hp: 1 });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: toJson({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } }) } });
    expect(await hurt(10, 10, { activeEffects: [] })).toMatchObject({ hp: 1 });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('is one save however often it is listed, by the class or by hand', async () => {
    const twice = { featuresAndTraits: ['Relentless Rage', 'Relentless Rage'].map((name) => ({ name, description: '' })) };
    expect(await hurt(10, 10, twice)).toMatchObject({ hp: 1, saves: { 'Relentless Rage': 1 }, rolls: [SAVE] });
  });

  it.each<[string, number, object]>([
    ['no rage', 10, { activeEffects: [] }],
    ['barbarian level 10, another class beside it', 10, { classes: [{ name: 'Barbarian', level: 10 }, { name: 'Fighter', level: 5 }] }],
    ['a blow that kills outright', 40, {}],
    ['damage that leaves a hit point', 9, {}],
    ['damage at 0', 5, { hp: { current: 0, maximum: 30, temporary: 0 } }],
  ])('asks no save for %s', async (_what, amount, over) => {
    expect(await hurt(amount, 20, over)).toMatchObject({ saves: undefined, rolls: [], told: [] });
  });

  it('comes before Relentless Endurance, which is spent only where the save fails', async () => {
    expect(await hurt(10, 10, ENDURANCE)).toMatchObject({ hp: 1, used: 0 });
    expect(await hurt(10, 9, ENDURANCE)).toMatchObject({ hp: 1, used: 1, saves: { 'Relentless Rage': 1 }, told: ['Relentless Endurance: 1 hit point instead of 0, used until a long rest'] });
  });

  describe('by what a feature\'s own effects say', () => {
    const NO_RAGE = { activeEffects: [] };
    const own = (name: string, modifier: object, rest: object) => ({ name, ...rest, effects: [{ name, source: { kind: 'feature', name }, modifiers: [modifier] }] });
    const OATH = (used = 0) => own('Oath-Kept', { kind: 'zeroHpStay' }, { uses: { max: 1, used, recharge: 'long' } });
    const WARD = () => own('Grave Ward', { kind: 'zeroHpStay', cost: { from: 'Breath' }, outright: true }, {});
    const BREATH = (used = 0) => ({ name: 'Breath', uses: { max: 3, used, recharge: 'short' } });
    const WILL = (used = 0) => own('Barrow Will', { kind: 'zeroHpSave', ability: 'cha', dc: 5, dcDamage: true, notFrom: ['radiant'], notCritical: true, spends: true, outright: true }, { uses: { max: 1, used, recharge: 'long' } });
    const WILL_SAVE = 'Charisma Save (Barrow Will)';
    const uses = async (name: string) => ((await now()).featuresAndTraits as Array<{ name: string; uses?: { used: number } }>).find((f) => f.name === name)?.uses?.used;

    it('stands at 1 by a use of its own, once, and not where the blow kills outright', async () => {
      expect(await hurt(10, 10, { ...NO_RAGE, featuresAndTraits: [OATH()] })).toEqual({ hp: 1, saves: undefined, used: 1, rolls: [], told: ['Oath-Kept: 1 hit point instead of 0, used until a long rest'] });
      expect(await hurt(1, 10, null)).toMatchObject({ hp: 0, used: 1, told: [] });
      expect(await hurt(40, 10, { ...NO_RAGE, featuresAndTraits: [OATH()] })).toMatchObject({ hp: 0, used: 0, told: [] });
    });

    it('stands at 1 for what another feature pays, as often as it can, after the uses that cost nothing', async () => {
      expect(await hurt(10, 10, { ...NO_RAGE, featuresAndTraits: [WARD(), OATH(), BREATH(1)] })).toMatchObject({ hp: 1, told: ['Oath-Kept: 1 hit point instead of 0, used until a long rest'] });
      expect(await uses('Breath')).toBe(1);
      for (const spent of [2, 3]) {
        expect(await hurt(5, 10, null)).toMatchObject({ hp: 1, told: ['Grave Ward: 1 hit point instead of 0, for 1 Breath'] });
        expect(await uses('Breath')).toBe(spent);
      }
      expect(await hurt(5, 10, null)).toMatchObject({ hp: 0, told: [] });
    });

    it('stops an instant death where its text does not leave it out, and nothing else does', async () => {
      const blow = async (featuresAndTraits: object[], face = 10, mode?: string) => [(await hurt(40, face, { ...NO_RAGE, featuresAndTraits }, mode, {}, { instantDeath: true })).hp, (await now()).deathSaves?.failures];
      expect(await blow([WARD(), BREATH()])).toEqual([1, 0]);
      expect(await blow([WILL()], 20)).toEqual([0, 3]);
      expect(await blow([OATH()])).toEqual([0, 3]);
      // Where the table keeps death saves by hand the DM is told of both.
      expect(await blow([WARD(), BREATH()], 10, 'suggest')).toEqual([0, 0]);
    });

    it('asks a save against 5 and the damage taken, and spends the use only where it is made', async () => {
      const at = (used = 0) => ({ ...NO_RAGE, featuresAndTraits: [WILL(used)] });
      expect(await hurt(12, 17, at())).toEqual({ hp: 1, saves: undefined, used: 1, rolls: [WILL_SAVE], told: ['Barrow Will: 1 hit point instead of 0, used until a long rest'] });
      expect(await hurt(12, 16, at())).toEqual({ hp: 0, saves: undefined, used: 0, rolls: [WILL_SAVE], told: [] });
      // The damage that temporary hit points took counts too.
      expect(await hurt(14, 18, { ...at(), hp: { current: 10, maximum: 30, temporary: 4 } })).toMatchObject({ hp: 0, used: 0 });
      expect(await hurt(12, 20, at(1))).toMatchObject({ hp: 0, used: 1, rolls: [] });
    });

    it.each<[string, object, string[]]>([
      ['fire damage', { damageType: 'fire' }, [WILL_SAVE]],
      ['radiant damage', { damageType: 'radiant' }, []],
      ['a critical hit', { critical: true }, []],
      ['some radiant damage', { delta: undefined, parts: [{ amount: 9, type: 'slashing' }, { amount: 1, type: 'radiant' }] }, []],
      ['no radiant damage among two kinds', { delta: undefined, parts: [{ amount: 9, type: 'slashing' }, { amount: 1, type: 'cold' }] }, [WILL_SAVE]],
    ])('asks that save by the kind of damage: %s', async (_what, hit, rolls) => {
      expect(await hurt(10, 20, { ...NO_RAGE, featuresAndTraits: [WILL()] }, undefined, hit)).toMatchObject({ hp: rolls.length, rolls });
    });

    it.each(['suggest', 'manual'])('is only said under %s', async (mode) => {
      expect(await hurt(10, 20, { ...NO_RAGE, featuresAndTraits: [WILL(), OATH(), WARD(), BREATH()] }, mode)).toEqual({
        hp: 0, saves: undefined, used: 0, rolls: [],
        told: ['Barrow Will: a Charisma saving throw, DC 15, may keep it at 1 hit point instead of 0', 'Oath-Kept: may stand at 1 hit point instead of 0, once per long rest'],
      });
      expect(await uses('Breath')).toBe(0);
    });
  });

  it('says for how long the use is spent as the feature recharges', async () => {
    const endurance = (max: number, recharge: string) => ({ activeEffects: [], featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max, used: 0, recharge } }] });
    for (const [max, recharge, spent, may] of [
      [1, 'short', 'used until a short rest', 'once per short rest'], [1, 'dawn', 'used until dawn', 'once per day'], [1, 'none', 'for one use', 'for one use'], [2, 'long', 'for one use', 'for one use'],
    ] as const) {
      expect((await hurt(10, 10, endurance(max, recharge))).told).toEqual([`Relentless Endurance: 1 hit point instead of 0, ${spent}`]);
      expect((await hurt(10, 10, endurance(max, recharge), 'suggest')).told).toEqual([`Relentless Endurance: may stand at 1 hit point instead of 0, ${may}`]);
    }
  });

  describe('by an effect the DM hides', () => {
    const SECRET = 'Unseen Grip';
    const hide = async (modifier: object, hidden = true) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, hidden, effect: toJson({ name: SECRET, source: { kind: 'feature', name: SECRET }, modifiers: [modifier] }) } });
    };
    const heardByGm = async (run: () => Promise<unknown>) => {
      const lines: string[] = [];
      const hear = (p: { text: string }) => { lines.push(p.text); };
      gm.on('effect.hook', hear);
      await run();
      gm.off('effect.hook', hear);
      return lines.filter((t) => t.startsWith(SECRET));
    };
    const SAVES = { kind: 'zeroHpSave', ability: 'con', dc: 10, dcStep: 5 };
    afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

    it.each<[string, object, string | undefined, string]>([
      ['a save', SAVES, undefined, 'instead of 0'],
      ['a save left to the table', SAVES, 'suggest', 'saving throw'],
      ['points of a feature', { kind: 'zeroHpStay', cost: { from: 'Breath' } }, undefined, 'instead of 0'],
      ['points of a feature, left to the table', { kind: 'zeroHpStay', cost: { from: 'Breath' } }, 'manual', 'may stand'],
    ])('tells the DM alone: %s', async (_what, modifier, mode, says) => {
      const sheetNow = { activeEffects: [], featuresAndTraits: [{ name: 'Breath', uses: { max: 3, used: 0, recharge: 'short' } }] };
      await hide(modifier);
      let done: Awaited<ReturnType<typeof hurt>>;
      const lines = await heardByGm(async () => { done = await hurt(10, 20, sheetNow, mode); });
      expect(done!.hp).toBe(mode ? 0 : 1);
      expect(lines).toEqual([expect.stringContaining(says)]);
      expect(seenByPlayer.join()).not.toContain(SECRET);
      expect(JSON.stringify(await now())).not.toContain(SECRET);
      // Shown, its owner is told as before.
      await hide(modifier, false);
      await hurt(10, 20, sheetNow, mode);
      expect(seenByPlayer.join()).toContain(SECRET);
    });
  });

  it.each(['suggest', 'manual'])('is only said under %s: nothing is rolled or counted', async (mode) => {
    expect(await hurt(10, 20, { zeroHpSaves: { 'Relentless Rage': 1 } }, mode)).toEqual({
      hp: 0, saves: { 'Relentless Rage': 1 }, used: undefined, rolls: [], told: ['Relentless Rage: a Constitution saving throw, DC 15, may keep it at 1 hit point instead of 0'],
    });
  });
});

describe('Whirlwind Attack and Volley (Hunter)', () => {
  const hunter = (extra: Extra = {}) => sheet('Ranger', 11, { featuresAndTraits: [{ name: 'Whirlwind Attack', description: '' }, { name: 'Volley', description: '' }], ...extra });
  const strike = (target: string, extra: Extra = {}, socket = player) => call(socket, 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: target, roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 }, sweep: 'Whirlwind Attack', ...extra,
  });
  const shoot = (target: string) => strike(target, { weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: ['Ammunition'] }, sweep: 'Volley' });
  beforeEach(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto', effects: 'auto', attackDamage: 'suggest' } } });
    await store(hunter());
    await place(hero(4), foe('a', 3), foe('b', 5), { ...foe('c', 4), position: { x: 4, y: 2 } }, foe('far', 12), foe('farther', 18));
    fightOf('hero', 'a');
  });

  it('is one attack against each creature within 5 feet, more than Extra Attack gives, for the whole action', async () => {
    for (const id of ['a', 'b', 'c']) expect(await strike(id)).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: true, bonus: false, attacks: { left: 0 } });
    expect(await strike('a')).toMatchObject({ ok: false, error: 'Whirlwind Attack makes one attack against each creature' });
    expect(await strike('far')).toMatchObject({ ok: false, error: 'Whirlwind Attack reaches creatures within 5 feet' });
    expect(await strike('b', { sweep: undefined })).toMatchObject({ ok: false, error: 'The attacks of this turn are used' });
    // It was no Attack action: no two-weapon fighting after it.
    expect(await strike('b', { sweep: undefined, bonus: 'offHand', weaponAttack: { range: 5, properties: ['Light'] } })).toMatchObject({ ok: false });
  });

  it('takes a free action: not after an attack of the Attack action, but with Action Surge\'s', async () => {
    expect(await strike('a', { sweep: undefined })).toMatchObject({ ok: true });
    expect(await strike('b')).toMatchObject({ ok: false, error: 'The action is used this turn' });
    await store(hunter({ classes: [{ name: 'Ranger', level: 11 }, { name: 'Fighter', level: 2 }] }));
    fightOf('hero', 'a');
    expect(await strike('a')).toMatchObject({ ok: true });
    expect(await call(player, 'economy.use', { tokenId: 'hero', action: 'actionSurge' })).toMatchObject({ ok: true });
    expect(await strike('a')).toMatchObject({ ok: true });
    expect(await strike('a')).toMatchObject({ ok: false });
  });

  it('gives the action back once every one of its attacks is taken back', async () => {
    const ids = [(await strike('a')).eventId!, (await strike('b')).eventId!];
    expect(await call(gm, 'economy.set', { tokenId: 'hero', patch: { undo: { event: ids[0] } } })).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: true, attacks: { left: 0 } });
    expect(await call(gm, 'economy.set', { tokenId: 'hero', patch: { undo: { event: ids[1] } } })).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: false });
    expect(economy()?.attacks).toBeUndefined();
  });

  it('Volley: targets near one point, with a ranged weapon', async () => {
    expect(await shoot('b')).toMatchObject({ ok: true });
    expect(await shoot('c')).toMatchObject({ ok: true });
    expect(await shoot('farther')).toMatchObject({ ok: false, error: 'The targets of Volley stand within 10 feet of one point' });
    fightOf('hero', 'a');
    expect(await strike('a', { sweep: 'Volley' })).toMatchObject({ ok: false, error: 'Volley is no feature of this creature for that attack' });
  });

  it('Volley with a crossbow is one shot, as any action with one is', async () => {
    const bolt = { weapon: { name: 'Light Crossbow' }, weaponAttack: { range: 80, properties: ['Ammunition', 'Loading'] }, sweep: 'Volley' };
    expect(await strike('b', bolt)).toMatchObject({ ok: true });
    expect(await strike('c', bolt)).toMatchObject({ ok: false, error: expect.stringContaining('loading property') });
  });

  it('is refused without the feature, told to the DM, and counts nothing by hand', async () => {
    await store(hunter({ featuresAndTraits: [] }));
    expect(await strike('a')).toMatchObject({ ok: false, error: 'Whirlwind Attack is no feature of this creature for that attack' });
    expect(await strike('a', {}, gm)).toMatchObject({ ok: true, warning: expect.stringContaining('no feature of this creature') });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'manual' } } });
    await store(hunter());
    fightOf('hero', 'a');
    for (const id of ['a', 'a', 'far']) expect(await strike(id)).toMatchObject({ ok: true });
    expect(economy()?.action ?? false).toBe(false);
  });
});

describe('Holy Nimbus (Oath of Devotion)', () => {
  const paladin = () => sheet('Paladin', 20, { classes: [{ name: 'Paladin', level: 20, subclass: 'Oath of Devotion' }], featuresAndTraits: [{ name: 'Holy Nimbus', description: '', uses: { max: 1, used: 0, recharge: 'long' } }] });
  it('burns an enemy that starts its turn within 30 feet for 10, no friend, none farther, and nobody once it is over', async () => {
    await store(paladin());
    await place(hero(), foe('near', 4), foe('far', 12), foe('pal', 3, { disposition: 'friendly' }));
    fightOf('hero', 'near', 'far', 'pal');
    const id = await switchOn(paladin(), 'holy-nimbus');
    await eventually(() => rowsOn({ targetTokenId: 'near' }), (r) => r.length === 1);
    await turn('hero', 'near');
    await turn('near', 'far');
    await turn('far', 'pal');
    expect([(await tokenNow('near')).hp!.current, (await tokenNow('far')).hp!.current, (await tokenNow('pal')).hp!.current]).toEqual([80, 90, 90]);
    expect(await call(player, 'effect.end', { id })).toMatchObject({ ok: true });
    await eventually(() => rowsOn({ targetTokenId: 'near' }), (r) => r.length === 0);
    await turn('hero', 'near');
    expect((await tokenNow('near')).hp!.current).toBe(80);
  });
});

describe('Purity of Spirit and Protection from Evil and Good', () => {
  const pure = () => sheet('Paladin', 15, { featuresAndTraits: [{ name: 'Purity of Spirit', description: '' }] });
  const attack = async (from: string, roll: Extra = { expression: '1d20+5' }) => {
    const { eventId } = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: from, targetTokenId: 'hero', roll });
    const event = await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.roll);
    return [event!.roll!.mode, event!.targets[0].byTraits];
  };
  beforeEach(() => place(hero(), foe('orc', 2), foe('imp', 0, { statBlock: { ac: 10, creatureType: 'Tiny fiend (devil), lawful evil' } })));

  it('a fiend attacks at a disadvantage, a humanoid does not, and only the DM reads why', async () => {
    await store(pure());
    expect(await attack('imp')).toEqual(['disadvantage', ['Protected against creatures of its type']]);
    expect(await attack('orc')).toEqual([undefined, undefined]);
    // An advantage it has cancels out; a d20 its roller settled stands.
    expect((await attack('imp', { expression: '2d20kh1+5' }))[0]).toBeUndefined();
    expect((await attack('imp', { expression: '1d20+5', settled: true }))[0]).toBeUndefined();
    await new Promise((r) => setTimeout(r, 200));
    expect(seenByPlayer.join()).not.toMatch(/byTraits|of its type|fiend/i);
  });

  it('of an NPC sheet, which names no type, the DM alone is told, and the attack is rolled as it stands', async () => {
    await store(pure());
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Quasil', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Fighter', 3)) } });
    await place(hero(), foe('npc', 2, { characterId: npc.id, hp: null }));
    const told: string[] = [];
    const hear = (p: { text: string }) => { told.push(p.text); };
    gm.on('effect.hook', hear);
    expect(await attack('npc')).toEqual([undefined, undefined]);
    await eventually(() => told, (t) => t.some((x) => /^Purity of Spirit: npc attacks hero\. Its creature type is not known/.test(x)));
    gm.off('effect.hook', hear);
    expect(seenByPlayer.join()).not.toMatch(/creature type is not known/);
    // A player's character is a humanoid: nothing to say.
    await place(hero(), tok('friend', 2, { characterId: friendId, controlledBy: playerId, type: 'player' }));
    told.length = 0;
    await attack('friend');
    await new Promise((r) => setTimeout(r, 200));
    expect(told).toEqual([]);
  });

  it('the spell on another creature does the same while it lasts', async () => {
    await store(sheet('Fighter', 3));
    expect((await attack('imp'))[0]).toBeUndefined();
    const put = await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: srdSpellEffect('protection from evil and good'), sourceCharacterId: friendId });
    expect(put).toMatchObject({ ok: true });
    expect((await attack('imp'))[0]).toBe('disadvantage');
    expect(await call(gm, 'effect.end', { id: put.applied![0] })).toMatchObject({ ok: true });
    expect((await attack('imp'))[0]).toBeUndefined();
  });
});

describe('a save before the attack (Sanctuary, Tranquility, Nature\'s Sanctuary)', () => {
  const strike = (from: string, to: string, extra: Extra = {}, socket = gm) => call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: from, targetTokenId: to, roll: { expression: '1d20+5' }, ...extra });
  const sanctuary = async (target: Extra = { characterId: heroId }, extra: Extra = {}) => {
    const put = await call(gm, 'effect.apply', { targets: [target], effect: srdSpellEffect('sanctuary'), sourceCharacterId: friendId, ...extra });
    expect(put).toMatchObject({ ok: true });
  };
  const saves = async () => (await prisma.diceRoll.findMany({ where: { campaignId }, select: { purpose: true } })).filter((r) => /Save \(/.test(r.purpose ?? '')).length;
  const auto = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects, attackDamage: 'suggest' } } });
  const [weak, firm] = [{ wis: -40 }, { wis: 60 }];
  const beast = (savingThrows: Extra, creatureType = 'Large beast') => ({ statBlock: { ac: 10, creatureType, savingThrows } });
  const told: string[] = [];
  const listen = (p: { text: string }) => { told.push(p.text); };
  beforeAll(() => { gm.on('effect.hook', listen); });
  afterAll(() => { gm.off('effect.hook', listen); });
  beforeEach(async () => {
    clearWards(campaignId);
    told.length = 0;
    await store(sheet('Fighter', 3));
    await store({ ...sheet('Cleric', 5), spellcasting: { ability: 'wisdom', spells: [] } }, friendId);
    await place(hero(), tok('friend', 5, { characterId: friendId, controlledBy: playerId, type: 'player', disposition: 'friendly' }), foe('weak', 2, beast(weak)), foe('firm', 0, beast(firm)), foe('other', 3));
  });

  it('a failed save keeps the attacker off, at no cost, and once until something of its turn is spent', async () => {
    await sanctuary();
    fightOf('weak', 'hero', 'friend');
    const first = await strike('weak', 'hero');
    expect(first).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary: weak failed the save to attack hero\. Choose a new target/) });
    expect(getState(campaignId).combatants[0].economy?.action ?? false).toBe(false);
    expect(await saves()).toBe(1);
    // A new target is free; the DM who asks again has decided.
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true, warning: expect.stringContaining('Sanctuary: weak failed') });
    expect(await saves()).toBe(1);
    // That attack is made: the next one asks for a save of its own.
    expect(await strike('weak', 'hero')).toMatchObject({ ok: false });
    expect(await saves()).toBe(2);
    expect(await strike('weak', 'friend')).toMatchObject({ ok: true });
    expect(seenByPlayer.join()).not.toMatch(/DC \d|failed the save/);
  });

  it('one that succeeds attacks, and each attack has its own save', async () => {
    await sanctuary();
    expect(await strike('firm', 'hero')).toMatchObject({ ok: true });
    expect(await strike('firm', 'hero')).toMatchObject({ ok: true });
    expect(await saves()).toBe(2);
    expect(await rowsOn({ targetTokenId: 'firm' })).toEqual([]);
  });

  it('holds against a harmful spell at the creature, not against an area or a kind spell', async () => {
    await sanctuary();
    const cast = (more: Extra) => call(gm, 'combat.request', { mapId, actorTokenId: 'weak', ...more });
    expect(await cast({ kind: 'save', targetTokenIds: ['hero'], ability: 'wis', dc: 12, spell: { name: 'Hold Person' } })).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary/) });
    expect(await cast({ kind: 'heal', targetTokenIds: ['hero'], heal: { expression: '1d4' }, spell: { name: 'Healing Word' } })).toMatchObject({ ok: true });
    expect(await cast({ kind: 'save', targetTokenIds: ['hero'], ability: 'dex', dc: 12, spell: { name: 'Fireball' }, area: { shape: 'sphere', anchorX: 75, anchorY: 75, sizeFt: 20, exact: true } })).toMatchObject({ ok: true });
  });

  it('is over as the warded creature attacks, or casts at an enemy; not as it helps a friend', async () => {
    await sanctuary();
    const left = async () => (await rowsOn({ targetCharacterId: heroId, effect: { path: ['name'], equals: 'Sanctuary' } })).length;
    await call(player, 'combat.request', { kind: 'heal', mapId, actorTokenId: 'hero', targetTokenIds: ['friend'], heal: { expression: '1d4' }, spell: { name: 'Healing Word' } });
    expect(await left()).toBe(1);
    expect(await strike('hero', 'other', {}, player)).toMatchObject({ ok: true });
    expect(await left()).toBe(0);
    await sanctuary();
    expect(await call(player, 'combat.request', { kind: 'save', mapId, actorTokenId: 'hero', targetTokenIds: ['other'], ability: 'wis', spell: { name: 'Bane' } })).toMatchObject({ ok: true });
    expect(await left()).toBe(0);
    await sanctuary();
    expect(await call(player, 'contest.start', { mapId, tokenId: 'hero', targetTokenId: 'other', kind: 'shove' })).toMatchObject({ ok: true });
    expect(await left()).toBe(0);
  });

  it('a grapple is an attack: the same save', async () => {
    await sanctuary();
    expect(await call(gm, 'contest.start', { mapId, tokenId: 'weak', targetTokenId: 'hero', kind: 'grapple' })).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary/) });
  });

  it('is not asked for an attack that is refused for something else', async () => {
    await sanctuary({ tokenId: 'other' });
    fightOf('hero', 'other');
    // Dice nobody rolls; an action that is used.
    expect(await strike('hero', 'other', { roll: { expression: '1d20+1d0' } }, player)).toMatchObject({ ok: false, error: expect.not.stringContaining('Sanctuary') });
    getState(campaignId).combatants[0].economy = { action: true, bonus: true, reaction: false, movementFt: 0 };
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', standardActions: 'auto' } } });
    expect(await strike('hero', 'other', {}, player)).toMatchObject({ ok: false, error: expect.not.stringContaining('Sanctuary') });
    expect(await call(player, 'contest.start', { mapId, tokenId: 'hero', targetTokenId: 'other', kind: 'shove' })).toMatchObject({ ok: false, error: expect.not.stringContaining('Sanctuary') });
    expect(await saves()).toBe(0);
  });

  it('a refused attack gives the turn back as it was, a shove too', async () => {
    await sanctuary();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', standardActions: 'auto' } } });
    for (const ask of [() => strike('weak', 'hero'), () => call(gm, 'contest.start', { mapId, tokenId: 'weak', targetTokenId: 'hero', kind: 'shove' })]) {
      clearWards(campaignId);
      fightOf('weak', 'hero');
      expect(await ask()).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary/) });
      expect(getState(campaignId).combatants[0].economy).toMatchObject({ action: false });
      expect(getState(campaignId).combatants[0].economy?.attacks).toBeUndefined();
      expect(getState(campaignId).combatants[0].economy?.counted).toBeUndefined();
    }
  });

  it('a refused reaction and a refused flask come back', async () => {
    await sanctuary();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', standardActions: 'auto', opportunityAttacks: 'manual', ammoCharges: 'auto' } } });
    fightOf('hero', 'weak');
    const weak = () => getState(campaignId).combatants[1].economy;
    expect(await strike('weak', 'hero', { reaction: true })).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary/) });
    expect(weak()?.reaction ?? false).toBe(false);
    clearWards(campaignId);
    expect(await strike('weak', 'other', { reaction: true })).toMatchObject({ ok: true });
    expect(weak()).toMatchObject({ reaction: true });
    // The friend, foolish enough, at a warded creature.
    const flasks = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: friendId } })).data as unknown as { inventory: Array<{ name: string; quantity: number }> }).inventory;
    await store({ ...sheet('Fighter', 1), stats: { ...sheet('Fighter', 1).stats, wisdom: stat(1) }, inventory: [{ name: 'Acid (vial)', quantity: 1 }] }, friendId);
    await sanctuary({ tokenId: 'other' });
    fightOf('friend', 'other');
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    const thrown = await strike('friend', 'other', { weapon: { name: 'Acid (vial)' } }, player);
    dice.mockRestore();
    expect(thrown).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary/) });
    expect(await flasks()).toEqual([expect.objectContaining({ name: 'Acid (vial)', quantity: 1 })]);
    expect(getState(campaignId).combatants[0].economy?.action ?? false).toBe(false);
  });

  it('a refused shove gives back its own alone: what else of the turn went meanwhile stays spent', async () => {
    await sanctuary();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', standardActions: 'auto' } } });
    const shove = (tokenId: string) => call(gm, 'contest.start', { mapId, tokenId, targetTokenId: 'hero', kind: 'shove' });
    const own = () => getState(campaignId).combatants.find((c) => c.tokenId === 'weak')!;
    // While its save is asked for, the creature's reaction goes and it moves.
    const real = wards.againstWard;
    const spy = jest.spyOn(wards, 'againstWard').mockImplementation(async (...args) => {
      expect(own().economy).toMatchObject({ action: true });
      own().economy = { ...own().economy!, reaction: true, movementFt: 10 };
      return real(...args);
    });
    try {
      for (const order of [['weak', 'hero'], ['hero', 'weak']]) {
        clearWards(campaignId);
        fightOf(...order);
        expect(await shove('weak')).toMatchObject({ ok: false, error: expect.stringMatching(/^Sanctuary/) });
        expect(own().economy).toMatchObject({ action: false, reaction: true, movementFt: 10 });
        expect(own().economy).not.toHaveProperty('attacks');
        expect(own().economy).not.toHaveProperty('counted');
      }
    } finally { spy.mockRestore(); }
  });

  it('counted by hand, a refused shove leaves the straight walk before it', async () => {
    await sanctuary();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', standardActions: 'manual' } } });
    fightOf('weak', 'hero');
    const straight = { from: { x: 0, y: 1 }, feet: 20 } as never;
    getState(campaignId).combatants[0].economy = { action: false, bonus: false, reaction: false, movementFt: 20, straight };
    expect(await call(gm, 'contest.start', { mapId, tokenId: 'weak', targetTokenId: 'hero', kind: 'shove' })).toMatchObject({ ok: false });
    expect(getState(campaignId).combatants[0].economy).toMatchObject({ movementFt: 20, straight });
  });

  it('suggest: an attack that came to nothing keeps its answer for the repeat, and one that is made uses it up', async () => {
    await sanctuary();
    await auto('suggest');
    const [weak, warded] = await Promise.all([tokenNow('weak'), tokenNow('hero')]) as unknown as [Token, Token];
    const ask = () => wards.againstWard(server.io, { campaignId, userId: gmId, role: 'GM' }, weak, [warded]);
    const said = { warning: expect.stringContaining('Sanctuary: weak failed the save') };
    expect([await ask(), await ask()]).toEqual([said, said]);
    expect(await saves()).toBe(1);
    // The same attack, now made: with that answer.
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true, ...said });
    expect(await saves()).toBe(1);
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true, ...said });
    expect(await saves()).toBe(2);
  });

  it('two attacks at once leave one mark', async () => {
    await store(sheet('Druid', 14, { classes: [{ name: 'Druid', level: 14, subclass: 'Circle of the Land' }], featuresAndTraits: [{ name: "Nature's Sanctuary", description: '' }] }));
    const both = await Promise.all([strike('firm', 'hero'), strike('firm', 'hero')]);
    expect(both.map((b) => b.ok)).toEqual([true, true]);
    expect(await rowsOn({ targetTokenId: 'firm' })).toHaveLength(1);
  });

  it('suggest rolls and only says it, manual rolls nothing', async () => {
    await sanctuary();
    await auto('suggest');
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true, warning: expect.stringContaining('failed the save') });
    expect(await saves()).toBe(1);
    clearWards(campaignId);
    await auto('manual');
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true, warning: expect.stringMatching(/first a Wisdom save, DC \d+/) });
    expect(await saves()).toBe(1);
  });

  it('a player is refused without a number, and learns nothing of a ward the DM hides', async () => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    await sanctuary({ tokenId: 'other' });
    expect(await strike('hero', 'other', {}, player)).toEqual({ ok: false, error: 'Sanctuary: you failed the save to attack that creature. Choose a new target, or the attack is lost' });
    expect(await strike('hero', 'other', {}, player)).toMatchObject({ ok: false });
    dice.mockRestore();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    clearWards(campaignId);
    const plain = Object.keys(await strike('hero', 'other', {}, player));
    await sanctuary({ tokenId: 'other' }, { hidden: true });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    seenByPlayer.length = 0;
    expect(Object.keys(await strike('hero', 'other', {}, player))).toEqual(plain);
    expect(await saves()).toBe(0);
    await eventually(() => told, (t) => t.some((x) => /^Sanctuary: hero attacks other: first a Wisdom save, DC \d+/.test(x)));
    expect(seenByPlayer.join()).not.toMatch(/sanctuary/i);
  });

  it('Tranquility is switched on for its use, with a DC of its own', async () => {
    const monk = sheet('Monk', 11, { classes: [{ name: 'Monk', level: 11, subclass: 'Way of the Open Hand' }], featuresAndTraits: [{ name: 'Tranquility', description: '', uses: { max: 1, used: 0, recharge: 'long' } }] });
    await store(monk);
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true });
    await switchOn(monk, 'tranquility');
    expect(await strike('weak', 'hero')).toMatchObject({ ok: false, error: expect.stringMatching(/^Tranquility/) });
    expect(await strike('hero', 'other', {}, player)).toMatchObject({ ok: true });
    expect(await rowsOn({ targetCharacterId: heroId })).toEqual([]);
    expect(await strike('weak', 'hero')).toMatchObject({ ok: true });
  });

  it('Nature\'s Sanctuary: a beast or a plant alone, and one that succeeds is safe from it', async () => {
    await store(sheet('Druid', 14, { classes: [{ name: 'Druid', level: 14, subclass: 'Circle of the Land' }], featuresAndTraits: [{ name: "Nature's Sanctuary", description: '' }] }));
    expect(await strike('other', 'hero')).toMatchObject({ ok: true });
    expect(await saves()).toBe(0);
    expect(await strike('weak', 'hero')).toMatchObject({ ok: false, error: expect.stringMatching(/^Nature's Sanctuary/) });
    // The druid's own attack ends nothing.
    await strike('hero', 'other', {}, player);
    expect(await strike('firm', 'hero')).toMatchObject({ ok: true });
    expect(await strike('firm', 'hero')).toMatchObject({ ok: true });
    expect(await saves()).toBe(2);
    expect(await rowsOn({ targetTokenId: 'firm' })).toMatchObject([{ hidden: true, sourceCharacterId: heroId, remainingRounds: 14400 }]);
    expect(seenByPlayer.join()).not.toMatch(/Safe from/);
  });
});

describe('neither charmed nor frightened by some creatures', () => {
  const PURE = { featuresAndTraits: [{ name: 'Purity of Spirit', description: '' }] };
  const put = (name: string, sourceTokenId?: string) => call(gm, 'effect.apply', { targets: [{ characterId: heroId }], ...(sourceTokenId && { sourceTokenId }), effect: { name, source: { kind: 'manual', name }, modifiers: [{ kind: 'condition', condition: 'frightened' }], tone: 'harmful' } });
  const has = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as { conditions: string[] }).conditions;
  const told: string[] = [];
  const listen = (p: { text: string }) => { told.push(p.text); };
  beforeAll(() => { gm.on('effect.hook', listen); });
  afterAll(() => { gm.off('effect.hook', listen); });
  beforeEach(async () => {
    told.length = 0;
    // No paladin: its own Aura of Courage would keep the fear off.
    await store(sheet('Fighter', 15, PURE));
    await place(hero(), foe('orc', 2), foe('imp', 3, { statBlock: { ac: 10, creatureType: 'Tiny fiend (devil), lawful evil' } }));
  });

  it('the condition of a fiend does not hold, a humanoid\'s does', async () => {
    await put('Test Dread', 'imp');
    expect(await has()).toEqual([]);
    await eventually(() => told, (t) => t.some((x) => /Immune to Frightened \(Purity of Spirit\)/.test(x)));
    await put('Test Fear', 'orc');
    await eventually(has, (c) => c.join() === 'frightened');
    expect(seenByPlayer.join()).not.toMatch(/Immune to/);
  });

  it('where nothing says what it comes from it holds, and the DM alone is told', async () => {
    await put('Test Gloom');
    await eventually(has, (c) => c.join() === 'frightened');
    await eventually(() => told, (t) => t.some((x) => /Purity of Spirit: frightened does not hold if it comes from aberration/.test(x)));
    expect(seenByPlayer.join()).not.toMatch(/does not hold if/);
  });

  it('Nature\'s Ward does so for elementals and fey', async () => {
    await store(sheet('Druid', 14, { featuresAndTraits: [{ name: "Nature's Ward", description: '' }], classes: [{ name: 'Druid', level: 14, subclass: 'Circle of the Land' }] }));
    await place(hero(), foe('dryad', 2, { statBlock: { ac: 10, creatureType: 'Medium fey, neutral' } }), foe('imp', 3, { statBlock: { ac: 10, creatureType: 'Tiny fiend (devil), lawful evil' } }));
    await put('Test Awe', 'dryad');
    expect(await has()).toEqual([]);
    await put('Test Terror', 'imp');
    await eventually(has, (c) => c.join() === 'frightened');
  });
});

describe('Quivering Palm (Way of the Open Hand)', () => {
  const NAME = 'Quivering Palm';
  const monk = (ki = 17) => sheet('Monk', 17, { classes: [{ name: 'Monk', level: 17, subclass: 'Way of the Open Hand' }], featuresAndTraits: [{ name: NAME, description: '' }, { name: 'Ki', description: '', pool: { max: 17, used: 17 - ki, recharge: 'short' } }] });
  const kiUsed = async (id = heroId) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as { featuresAndTraits: Array<{ pool?: { used: number } }> }).featuresAndTraits[1].pool!.used;
  const offers: ReactionOffer[] = [];
  const hear = (o: ReactionOffer) => { offers.push(o); };
  beforeAll(() => { for (const s of [gm, player]) s.on('reaction.offer', hear); });
  afterAll(() => { for (const s of [gm, player]) s.off('reaction.offer', hear); });
  const blow = (target: string, weapon: string, socket = player, actor = 'hero') => call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: actor, targetTokenId: target, roll: { expression: '1d1+29' }, weapon: { name: weapon }, weaponAttack: { range: 5, properties: [] }, damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'bludgeoning' }] } });
  /** The card of this name for a hit; Stunning Strike's, offered before it, is skipped. */
  const cardFor = async (eventId: string, socket: ClientSocket, name: string) => {
    if (name === NAME) expect(await call(socket, 'reaction.resolve', { id: (await cardFor(eventId, socket, 'Stunning Strike')).id, choice: 'skip' })).toMatchObject({ ok: true });
    return (await eventually(() => offers.find((o) => o.eventId === eventId && o.text?.includes(name)), Boolean))!;
  };
  /** Hit, set for its ki and applied by the DM. */
  const set = async (target: string, socket = player, actor = 'hero') => {
    const hit = await blow(target, 'Unarmed Strike', socket, actor);
    expect(hit).toMatchObject({ ok: true });
    const { eventId } = hit;
    const offer = await cardFor(eventId!, socket, NAME);
    const answers = await Promise.all([1, 2].map(() => call(socket, 'reaction.resolve', { id: offer.id, choice: 'use' })));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    const { stage } = await eventually(() => events.filter((e) => e.id === eventId).at(-1)!, (e) => ['resolved', 'applied'].includes(e?.stage));
    if (stage === 'resolved') expect(await call(gm, 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await eventAt(eventId!, 'applied');
  };
  const release = (target: string, socket = player) => call(socket, 'combat.request', { requestId: randomUUID(), kind: 'save', mapId, actorTokenId: 'hero', targetTokenIds: [target], feature: { index: 0, name: NAME } });
  const marks = async () => (await rowsOn({ effect: { path: ['name'], equals: NAME } })).map((r) => [r.targetTokenId ?? r.targetCharacterId, r.remainingRounds, r.hidden]);
  const body = (con: number) => ({ statBlock: { ac: 10, creatureType: 'Medium humanoid', savingThrows: { con } }, hp: { current: 300, max: 300, temp: 7 } });
  beforeEach(async () => {
    offers.length = 0;
    await store(monk());
    await place(hero(), foe('orc', 2, body(-40)), foe('ogre', 0, body(60)));
    fightOf('hero', 'orc', 'ogre');
  });

  it('is set by an unarmed hit for 3 ki, for a day a level, in one creature at a time', async () => {
    const { eventId } = await blow('orc', 'Quarterstaff');
    await call(player, 'reaction.resolve', { id: (await cardFor(eventId!, player, 'Stunning Strike')).id, choice: 'skip' });
    await eventAt(eventId!, 'resolved');
    expect(offers.some((o) => o.text?.includes(NAME))).toBe(false);
    clearState(campaignId);
    fightOf('hero', 'orc', 'ogre');
    await set('orc');
    expect([await marks(), await kiUsed()]).toEqual([[['orc', 17 * 14400, false]], 3]);
    clearState(campaignId);
    fightOf('hero', 'orc', 'ogre');
    await set('ogre');
    expect([await marks(), await kiUsed()]).toEqual([[['ogre', 17 * 14400, false]], 6]);
  });

  it('a failed save takes the creature to 0 hit points, told as no number, and the mark is gone', async () => {
    await set('orc');
    clearState(campaignId);
    const done = await Promise.all([release('orc'), release('orc')]);
    expect(done.map((d) => d.ok).sort()).toEqual([false, true]);
    expect(await marks()).toEqual([]);
    const id = done.find((d) => d.ok)!.eventId!;
    expect(await eventAt(id, 'resolved')).toMatchObject({ onSuccess: { damage: 'full', from: 'feature' }, targets: [{ outcome: 'fail', consequences: [{ kind: 'killed', status: 'proposed' }] }] });
    expect((await tokenNow('orc')).hp!.current).toBe(300);
    expect(await call(gm, 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    expect((await eventAt(id, 'applied')).targets[0]).toMatchObject({ consequences: [{ kind: 'killed', status: 'applied' }] });
    expect((await tokenNow('orc')).hp!.current).toBe(0);
    expect(await kiUsed()).toBe(3);
    // The number itself, in a text too, not the milliseconds of a time.
    expect(seenByPlayer.join()).not.toMatch(/(?<![\w.])306(?!\w)|"toZero"/);
  });

  it('a success takes all of 10d10 necrotic damage', async () => {
    await set('ogre');
    clearState(campaignId);
    const { eventId } = await release('ogre');
    const { damage, targets } = await eventAt(eventId!, 'resolved');
    expect(damage).toMatchObject({ parts: [{ type: 'necrotic' }] });
    expect(targets[0]).toMatchObject({ outcome: 'success', damage: { amount: damage!.total } });
    expect(targets[0].consequences).toBeUndefined();
  });

  it('with attack damage by hand a failed save takes it to 0 hit points all the same', async () => {
    await set('orc');
    clearState(campaignId);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'manual' } } });
    const { eventId } = await release('orc');
    expect(await eventAt(eventId!, 'resolved')).toMatchObject({ targets: [{ outcome: 'fail', consequences: [{ kind: 'killed', status: 'proposed' }] }] });
    expect(await call(gm, 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await eventually(async () => (await tokenNow('orc')).hp!.current, (hp) => hp === 0);
  });

  it('a creature that does not bear it is refused to the player, and the DM goes on', async () => {
    clearState(campaignId);
    expect(await release('orc')).toMatchObject({ ok: false, error: 'Quivering Palm is not set in that creature' });
    expect(await release('orc', gm)).toMatchObject({ ok: true, warning: expect.stringContaining('is not set in that creature') });
  });

  it('set by a creature of the DM\'s, its player hears nothing of it', async () => {
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Sesh', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(monk()) } });
    await place(hero(), foe('sesh', 2, { characterId: npc.id, hp: null }));
    fightOf('sesh', 'hero');
    await set('hero', gm, 'sesh');
    expect(await marks()).toEqual([[heroId, 17 * 14400, true]]);
    await new Promise((r) => setTimeout(r, 200));
    expect(seenByPlayer.filter((t) => !t.startsWith('["character.updated"')).join()).not.toMatch(/quivering/i);
  });
});

describe('an aura that gives half cover', () => {
  const apply = (target: object, modifiers: unknown[], extra: Extra = {}) => call(gm, 'effect.apply', { targets: [target], effect: { name: 'Test Bulwark', source: { kind: 'feature', name: 'Test Bulwark' }, modifiers }, ...extra });
  const struck = async (more: Extra = {}) => {
    const { eventId, ...answer } = await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'firm', roll: { expression: '1d1+4' }, weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: ['ammunition'] }, ...more });
    expect(answer).toMatchObject({ ok: true });
    return (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.roll))!.targets[0];
  };

  it('counts the larger of it and the cover of the attack, never both, and nothing where the attack ignores cover', async () => {
    await store(sheet('Fighter', 5));
    await place(hero(), foe('orc', 5, { visible: false }), foe('firm', 6));
    expect((await struck()).ac).toBe(10);
    expect(await apply({ tokenId: 'orc' }, [{ kind: 'aura', feet: 10, grants: { cover: 'half' } }])).toMatchObject({ ok: true });
    await eventually(() => rowsOn({ targetTokenId: 'firm' }), (r) => r.length === 1);
    // A holder the players are not sent: the number they read would tell of it.
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    seenByPlayer.length = 0;
    expect((await struck()).ac).toBe(10);
    expect(seenByPlayer.join()).toMatch(/"ac":10/);
    expect(seenByPlayer.join()).not.toMatch(/"ac":12|orc|Test Bulwark|cover/i);
    // One effect on the target the DM alone knows of, as well.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect(await apply({ tokenId: 'firm' }, [{ kind: 'cover', level: 'half' }], { hidden: true })).toMatchObject({ ok: true });
    expect((await struck()).ac).toBe(10);
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place(hero(), foe('orc', 5), foe('firm', 6));
    expect(await apply({ tokenId: 'orc' }, [{ kind: 'aura', feet: 10, grants: { cover: 'half' } }])).toMatchObject({ ok: true });
    await eventually(() => rowsOn({ targetTokenId: 'firm' }), (r) => r.length === 1);
    seenByPlayer.length = 0;
    const plain = await struck();
    expect([plain.ac, plain.cover]).toEqual([12, undefined]);
    // The attacker reads neither the number nor why.
    expect(seenByPlayer.filter((t) => t.startsWith('["combat.event"')).join()).not.toMatch(/"ac":\d|orc|Test Bulwark|cover/i);
    expect([(await struck({ cover: 'half' })).ac, (await struck({ cover: 'threeQuarters' })).ac]).toEqual([12, 15]);
    expect(await apply({ characterId: heroId }, [{ kind: 'attackIgnore', on: 'any', ignore: 'cover' }])).toMatchObject({ ok: true });
    expect((await struck()).ac).toBe(10);
  });
});

describe('Draconic Presence (Draconic Bloodline)', () => {
  const sorcerer = (points = 18) => sheet('Sorcerer', 18, { classes: [{ name: 'Sorcerer', level: 18, subclass: 'Draconic Bloodline' }], concentration: null, featuresAndTraits: [{ name: 'Draconic Presence', description: '' }, { name: 'Sorcery Points', description: '', pool: { max: 18, used: 18 - points, recharge: 'long' } }] });
  type Held = { concentration?: { spell: string } | null; featuresAndTraits: Array<{ pool?: { used: number } }> };
  const now = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as Held;
  const press = (key: string, data = sorcerer(), socket = player) => call(socket, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(data).find((s) => s.key === key)!.effect, sourceCharacterId: heroId });
  const on = async (id: string, name?: string) => (await rowsOn({ targetTokenId: id })).filter((r) => (r.effect as { source: { kind: string } }).source.kind !== 'area').map((r) => (r.effect as { name: string }).name).filter((n) => !name || n === name);
  const body = (wis: number, extra: Extra = {}) => ({ statBlock: { ac: 10, creatureType: 'Medium humanoid', savingThrows: { wis }, ...extra } });
  beforeEach(async () => {
    await store(sorcerer());
    await place(hero(), tok('friend', 5, { characterId: friendId, controlledBy: playerId, type: 'player' }), foe('weak', 2, body(-40)), foe('firm', 3, body(60)), foe('calm', 4, body(-40, { conditionImmunities: 'frightened' })));
    fightOf('hero', 'weak', 'firm', 'calm');
  });

  it('costs 5 sorcery points once, is held by concentration, and frightens who fails as its turn starts', async () => {
    const both = await Promise.all([press('draconic-fear'), press('draconic-fear')]);
    expect(both.map((b) => b.ok)).toEqual([true, true]);
    expect(await now()).toMatchObject({ concentration: { spell: 'Draconic Presence' }, featuresAndTraits: [{}, { pool: { used: 5 } }] });
    await turn('hero', 'weak');
    await eventually(async () => (await tokenNow('weak')).conditions, (c) => c.join() === 'Frightened');
    const rolls = await prisma.diceRoll.count({ where: { campaignId } });
    // Frightened already: no second save.
    await turn('hero', 'weak');
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(rolls);
    await turn('weak', 'firm');
    expect(await on('firm')).toEqual(['Safe from Draconic Presence']);
    expect((await rowsOn({ targetTokenId: 'firm', hidden: true }))[0].remainingRounds).toBe(14400);
    await turn('firm', 'calm');
    expect(await on('calm')).toEqual([]);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(rolls + 1);
    expect(seenByPlayer.join()).not.toMatch(/Safe from/);
    // Safe from the aura of awe as well: it is one aura.
    await press('draconic-awe');
    await turn('weak', 'firm');
    expect(await on('firm')).toEqual(['Safe from Draconic Presence']);
  });

  describe('an aura that asks its save on entering', () => {
    const rolls = () => prisma.diceRoll.count({ where: { campaignId } });
    /** What the DM's socket was sent: it arrives a moment after the server has said it, so it is waited for. */
    const said: string[] = [];
    const hear = (p: { text?: string }) => { if (p.text) said.push(p.text); };
    beforeAll(() => { gm.on('effect.hook', hear); });
    afterAll(() => { gm.off('effect.hook', hear); });
    const aura = async (on: 'enter' | 'both', extra: Extra = {}, reach = 'enemies') => {
      expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name: 'Test Dread', source: { kind: 'feature', name: 'Test Dread' }, modifiers: [{ kind: 'aura', feet: 10, reach, grants: { save: { ability: 'wis', dc: 15, gives: 'frightened', immuneRounds: 14400, on }, ...extra } }] } })).toMatchObject({ ok: true });
      said.length = 0;
    };
    /** The aura reaches two columns either side of its holder. */
    const stand = async (id: string, x: number, change: Extra = {}) => {
      const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((tokens as unknown as Array<{ id: string; position: object }>).map((t) => (t.id === id ? { ...t, ...change, position: { ...t.position, x } } : t))) } });
    };
    const yOf = async (id: string) => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; position: { y: number } }>).find((t) => t.id === id)!.position.y;
    const walk = async (id: string, from: number, to: number, path?: number[], group?: string[]) => {
      await stand(id, to);
      const y = await yOf(id);
      await afterTokenMoved({ campaignId, mapId, tokenId: id, from: { x: from, y }, to: { x: to, y }, kind: path ? 'push' : 'move', ...(path && { path: path.map((x) => ({ x, y })) }), ...(group && { group }) } as never);
    };
    beforeEach(async () => {
      await place(hero(), foe('weak', 12, body(-40)), foe('firm', 12, body(60)), tok('friend', 12, { characterId: friendId, controlledBy: playerId, type: 'player' }));
      fightOf('hero', 'weak', 'firm', 'friend');
    });

    it('has the condition on a failure and is safe for a day on a success; not as its turn starts, not for an ally or a step inside', async () => {
      await aura('enter');
      await walk('weak', 12, 3);
      await eventually(async () => (await tokenNow('weak')).conditions, (c) => c.join() === 'Frightened');
      await walk('firm', 12, 3);
      expect(await on('firm')).toEqual(['Safe from Test Dread']);
      expect(await rolls()).toBe(2);
      await turn('hero', 'firm');
      await walk('firm', 3, 12);
      await walk('firm', 12, 3);
      await walk('friend', 12, 3);
      expect(await rolls()).toBe(2);
      // Nothing is asked of who stands in it as its turn starts.
      await prisma.activeEffect.deleteMany({ where: { targetTokenId: 'firm', effect: { path: ['name'], equals: 'Safe from Test Dread' } } });
      await turn('hero', 'firm');
      await walk('firm', 3, 2);
      expect(await rolls()).toBe(2);
    });

    it('is asked once a turn, on a walk through it as well, and again on the next turn', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
      await stand('hero', 10);
      await aura('enter');
      await walk('weak', 5, 15, [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
      expect(await rolls()).toBe(1);
      await walk('weak', 15, 12, [14, 13, 12]);
      expect(await rolls()).toBe(1);
      expect(await eventually(() => said.filter((s) => s.includes('put it on by hand')), (list) => list.length > 0)).toHaveLength(1);
      setState(campaignId, { ...getState(campaignId), round: 2 });
      await walk('weak', 12, 15, [13, 14, 15]);
      await walk('weak', 15, 12, [14, 13, 12]);
      expect(await rolls()).toBe(2);
    });

    it('asks nothing of its own holder, pushed or not', async () => {
      await aura('enter', {}, 'all');
      await walk('hero', 9, 5, [8, 7, 6, 5]);
      expect(await rolls()).toBe(0);
      await walk('weak', 12, 6);
      expect(await rolls()).toBe(1);
    });

    it('is made with disadvantage where the holder\'s aura gives it against its own saves', async () => {
      expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name: 'Test Hex Ring', source: { kind: 'feature', name: 'Test Hex Ring' }, modifiers: [{ kind: 'aura', feet: 60, reach: 'enemies', grants: { saveDisadvantage: { ofHolder: true } } }] } })).toMatchObject({ ok: true });
      await aura('enter');
      await eventually(() => rowsOn({ targetTokenId: 'weak' }), (r) => r.length > 0);
      await walk('weak', 12, 3);
      expect((await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } })).expression).toMatch(/^2d20kl1/);
    });

    it('is only said where the way is a guess or the setting is manual', async () => {
      await stand('hero', 10);
      await aura('enter');
      await walk('weak', 5, 15);
      expect(await eventually(() => said.join(), (s) => /weak, may have gone through the aura: if it did, ask it for a DC 15 Wisdom save/.test(s))).toMatch(/weak, may have gone through the aura: if it did, ask it for a DC 15 Wisdom save/);
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'manual' } } });
      await walk('weak', 15, 12);
      expect(await eventually(() => said.join(), (s) => /make a Wisdom saving throw, DC 15, or be frightened/.test(s))).toMatch(/make a Wisdom saving throw, DC 15, or be frightened/);
      expect([await rolls(), (await tokenNow('weak')).conditions]).toEqual([0, []]);
    });

    it('asks nothing of who its holder comes to, of who moves along with it, or while its holder is unconscious', async () => {
      await aura('enter');
      await walk('hero', 1, 10);
      expect(await rolls()).toBe(0);
      await stand('hero', 2);
      await walk('weak', 12, 3, undefined, ['hero', 'weak']);
      expect(await rolls()).toBe(0);
      await walk('weak', 3, 12);
      await store({ ...sorcerer(), conditions: ['Unconscious'] });
      await walk('weak', 12, 3);
      expect(await rolls()).toBe(0);
    });

    it('tells the holder\'s player nothing of a hidden creature that enters', async () => {
      await aura('enter');
      await stand('weak', 12, { visible: false });
      seenByPlayer.length = 0;
      await walk('weak', 12, 3);
      await eventually(async () => (await tokenNow('weak')).conditions, (c) => c.join() === 'Frightened');
      expect(await rolls()).toBe(1);
      expect(seenByPlayer.join()).not.toMatch(/weak/);
      // The aura is its own effect; beside that, no message names it.
      expect(seenByPlayer.filter((s) => /Test Dread|frightened/i.test(s) && !s.startsWith('["effects.state"'))).toEqual([]);
    });

    it('asks at either with `both`, and waits for a condition where the aura does', async () => {
      await aura('both', { onlyIf: 'poisoned' });
      await walk('weak', 12, 3);
      expect(await rolls()).toBe(0);
      await stand('weak', 12, { conditions: ['Poisoned'] });
      await walk('weak', 12, 3);
      expect(await rolls()).toBe(1);
      await stand('firm', 12, { conditions: ['Poisoned'] });
      await walk('firm', 12, 3);
      expect(await rolls()).toBe(2);
      await prisma.activeEffect.deleteMany({ where: { targetTokenId: 'firm', effect: { path: ['name'], equals: 'Safe from Test Dread' } } });
      await turn('hero', 'firm');
      expect(await rolls()).toBe(3);
    });
  });

  it('the aura over, by a lost concentration or by hand, nobody is frightened any more', async () => {
    const { applied } = await press('draconic-fear');
    await turn('hero', 'weak');
    await eventually(async () => (await tokenNow('weak')).conditions, (c) => c.join() === 'Frightened');
    expect(await call(player, 'effect.end', { id: applied![0] })).toMatchObject({ ok: true });
    await eventually(async () => [(await tokenNow('weak')).conditions.length, (await now()).concentration ?? null], ([c, held]) => c === 0 && held === null);
    expect(await rowsOn({ targetCharacterId: heroId })).toEqual([]);
    await press('draconic-awe');
    await turn('hero', 'weak');
    await eventually(async () => (await tokenNow('weak')).conditions, (c) => c.join() === 'Charmed');
    await endConcentrationOf(campaignId, { characterId: heroId }, () => true);
    await eventually(async () => (await tokenNow('weak')).conditions, (c) => c.length === 0);
    expect(await rowsOn({ targetCharacterId: heroId })).toEqual([]);
  });

  // As the app places every sheet: a player's kind of token, controlled by nobody here.
  it.each(['hostile', null])('of a villain with a sheet (disposition %s): the party is frightened, its own side and a neutral creature are not', async (disposition) => {
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Vhar', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson({ ...sorcerer(), conditions: [] }) } });
    const conditions = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as { conditions?: string[] }).conditions ?? [];
    // A friend whose player is away: a player's character all the same.
    const friend = { ...sheet('Fighter', 1), stats: { ...sheet('Fighter', 1).stats, wisdom: stat(1) }, proficiencyBonus: 2, conditions: [] };
    await store(friend);
    await store(friend, friendId);
    const placed = { type: 'player', controlledBy: null };
    await place(hero(), tok('vhar', 2, { ...placed, characterId: npc.id, disposition }), tok('friend', 5, { ...placed, characterId: friendId }), foe('weak', 3, body(-40)), foe('trader', 4, { ...body(-40), disposition: 'neutral' }));
    fightOf('vhar', 'hero', 'friend', 'weak', 'trader');
    getState(campaignId).combatants[2].characterId = friendId;
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: npc.id }], effect: switchableStates(sorcerer()).find((s) => s.key === 'draconic-fear')!.effect, sourceCharacterId: npc.id })).toMatchObject({ ok: true });
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    for (const [a, b] of [['vhar', 'hero'], ['hero', 'friend'], ['friend', 'weak'], ['weak', 'trader']]) await turn(a, b);
    dice.mockRestore();
    for (const id of [heroId, friendId]) await eventually(() => conditions(id), (c) => c.join() === 'frightened');
    expect([(await tokenNow('weak')).conditions, (await tokenNow('trader')).conditions]).toEqual([[], []]);
    await store(sheet('Fighter', 3), friendId);
  });

  it('with too few points a player is refused and nothing is on; the DM goes on', async () => {
    await store(sorcerer(4));
    expect(await press('draconic-fear', sorcerer(4))).toMatchObject({ ok: false });
    expect([await rowsOn({ targetCharacterId: heroId }), (await now()).concentration]).toEqual([[], null]);
    expect(await press('draconic-fear', sorcerer(4), gm)).toMatchObject({ ok: true });
  });

  it('manual rolls nothing and says what is due', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'manual' } } });
    const told: string[] = [];
    const hear = (p: { text: string }) => { told.push(p.text); };
    gm.on('effect.hook', hear);
    await press('draconic-fear');
    await turn('hero', 'weak');
    gm.off('effect.hook', hear);
    expect(told.join()).toMatch(/Draconic Presence: make a Wisdom saving throw, DC \d+, or be frightened/);
    expect([await prisma.diceRoll.count({ where: { campaignId } }), (await tokenNow('weak')).conditions]).toEqual([0, []]);
  });
});

describe('Holy Nimbus: saves against the spells of fiends and undead', () => {
  const nimbus = sheet('Paladin', 20, { classes: [{ name: 'Paladin', level: 20, subclass: 'Oath of Devotion' }], featuresAndTraits: [{ name: 'Holy Nimbus', description: '', uses: { max: 1, used: 0, recharge: 'long' } }] });
  const cast = async (from: string) => {
    const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: from, targetTokenIds: ['hero'], ability: 'wis', dc: 15, spell: { name: 'Hold Person' } });
    await call(gm, 'combat.save', { eventId, tokenId: 'hero', choice: 'roll' });
    const { targets } = (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0].roll))!;
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: targets[0].roll!.rollId! } })).expression.split(/[+-]/)[0].trim();
  };
  const told: string[] = [];
  const listen = (p: { text: string }) => { told.push(p.text); };
  beforeAll(() => { gm.on('effect.hook', listen); });
  afterAll(() => { gm.off('effect.hook', listen); });
  beforeEach(async () => {
    told.length = 0;
    await store(nimbus);
    await place(hero(), foe('orc', 9), foe('lich', 10, { statBlock: { ac: 10, creatureType: 'Medium undead, any evil alignment' } }), foe('shade', 11, { visible: false, statBlock: { ac: 10, creatureType: 'Medium undead' } }), foe('odd', 12, { statBlock: { ac: 10 } }));
  });

  it('are made with advantage while it is on, and with none against others', async () => {
    expect(await cast('lich')).toBe('1d20');
    // The spell may have paralyzed the paladin: the DM is not refused for it.
    await switchOn(nimbus, 'holy-nimbus', gm);
    expect(await cast('lich')).toBe('2d20kh1');
    expect(await cast('orc')).toBe('1d20');
    expect(seenByPlayer.join()).not.toMatch(/undead|its type/i);
  });

  it('and with advantage against a caster within 5 feet where a feature says so', async () => {
    await store(sheet('Fighter', 5));
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: toJson({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsSpellWithin5ft'] }] }) } });
    await place(hero(), foe('orc', 2), foe('lich', 3), foe('shade', 0, { visible: false }));
    expect(await cast('orc')).toBe('2d20kh1');
    expect(await cast('lich')).toBe('1d20');
    // A hidden caster's event is the DM's alone, so is its roll.
    expect(await cast('shade')).toBe('2d20kh1');
    expect(seenByPlayer.join()).not.toMatch(/shade/);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('are made with disadvantage in the caster\'s own aura where it says so, for damage of the types it names alone', async () => {
    await store(sheet('Fighter', 5));
    const aura = (name: string, tokenId: string, saveDisadvantage: unknown) => call(gm, 'effect.apply', { targets: [{ tokenId }], effect: { name, source: { kind: 'feature', name }, modifiers: [{ kind: 'aura', feet: 60, reach: 'enemies', grants: { saveDisadvantage } }] } });
    const near = async (n: number) => eventually(() => rowsOn({ targetCharacterId: heroId }), (r) => r.length === n);
    const save = async (from: string, more: Record<string, unknown>) => {
      const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: from, targetTokenIds: ['hero'], ability: 'wis', dc: 15, ...more });
      await call(gm, 'combat.save', { eventId, tokenId: 'hero', choice: 'roll' });
      const { targets } = (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0].roll))!;
      return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: targets[0].roll!.rollId! } })).expression.split(/[+-]/)[0].trim();
    };
    await place(hero(), foe('orc', 2), foe('lich', 3), foe('shade', 4, { visible: false }));
    expect(await aura('Test Hex Ring', 'orc', { ofHolder: true })).toMatchObject({ ok: true });
    await near(1);
    expect([await cast('orc'), await cast('lich')]).toEqual(['2d20kl1', '1d20']);
    // A save with neither a spell nor a feature behind it is not the holder's to weaken.
    expect(await save('orc', {})).toBe('1d20');
    // A running effect of the holder's asks its own save later.
    const again = async (sourceTokenId: string) => {
      const effect = { name: 'Test Snare', source: { kind: 'spell', name: 'Test Snare' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 12 } } }] } as unknown as Effect;
      const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, sourceTokenId, effect: toJson(effect) } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      await runHook(server.io, campaignId, { row, effect, hook: effect.hooks![0] });
      await prisma.activeEffect.delete({ where: { id: row.id } });
      return (await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } })).expression.split(/[+-]/)[0].trim();
    };
    expect([await again('orc'), await again('lich')]).toEqual(['2d20kl1', '1d20']);

    // A holder the player is not sent: the player's roll stands, a cast of the DM's alone counts it, and the DM is told.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await aura('Test Veil', 'shade', { ofHolder: true });
    await near(1);
    expect([await cast('shade'), await again('shade')]).toEqual(['2d20kl1', '1d20']);

    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await aura('Test Embers', 'orc', { damage: ['fire', 'acid'] });
    await near(1);
    const hurts = (type: string) => save('lich', { damage: { expression: '1d4', parts: [{ expression: '1d4', type }] } });
    expect([await hurts('fire'), await hurts('cold')]).toEqual(['2d20kl1', '1d20']);

    // Against spells that deal the type alone: fire without a spell, and a spell without damage, are none.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await aura('Test Glare', 'orc', { spells: true, damage: ['fire'] });
    await near(1);
    const burns = { damage: { expression: '1d4', parts: [{ expression: '1d4', type: 'fire' }] } };
    expect([await save('lich', { ...burns, spell: { name: 'Fireball' } }), await hurts('fire'), await cast('lich')]).toEqual(['2d20kl1', '1d20', '1d20']);
    expect(seenByPlayer.join()).not.toMatch(/shade|Test Veil/);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('with the shield on a Dexterity save against what targets its holder alone, where a feature says so', async () => {
    const shield = { name: 'Shield +1', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } };
    await place(hero(), foe('orc', 9));
    const save = async (data: Record<string, unknown>, more: Record<string, unknown> = {}) => {
      await store(sheet('Fighter', 5, { inventory: [shield], featuresAndTraits: [{ name: 'Test Cover', description: '', effects: [{ name: 'Test Cover', source: { kind: 'feature', name: 'Test Cover' }, modifiers: [{ kind: 'shieldSave' }] }] }], ...data }));
      const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['hero'], ability: 'dex', dc: 15, ...more });
      await call(gm, 'combat.save', { eventId, tokenId: 'hero', choice: 'roll' });
      const { targets } = (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets.find((t) => t.creature.tokenId === 'hero')?.roll))!;
      const hit = targets.find((t) => t.creature.tokenId === 'hero')!;
      const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: hit.roll!.rollId! } });
      return Number(/([+-]\d+)$/.exec(roll.expression.replace(/\s/g, ''))?.[1] ?? 0);
    };
    const plain = await save({ inventory: [] });
    expect(await save({}) - plain).toBe(3);
    expect(await save({ conditions: ['incapacitated'] }) - plain).toBe(0);
    expect(await save({}, { targetTokenIds: ['hero', 'orc'] }) - plain).toBe(0);
    const [bolt, burst] = await Promise.all([null, { shape: 'circle', sizeFt: 20 }].map((area) => prisma.spellTemplate.create({
      data: { campaignId, name: area ? 'Test Burst' : 'Test Bolt', level: 1, school: 'evocation', castingTime: '1 action', range: '60 feet', components: 'V', duration: 'Instantaneous', description: '', ...(area && { area }) },
    })));
    expect(await save({}, { spell: { name: bolt.name } }) - plain).toBe(3);
    expect(await save({}, { spell: { name: burst.name } }) - plain).toBe(0);
    expect(await save({}, { ability: 'con' })).toBe(await save({ inventory: [] }, { ability: 'con' }));

    // Real dice: the player adds it to what they type, so the prompt says it, and where it does not count it says nothing.
    const asked = async (targetTokenIds: string[]) => {
      const told = waitForEvent<CombatSavePrompt>(player, 'combat.save.prompt', 5000);
      const { eventId } = await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds, ability: 'dex', dc: 15 });
      return { eventId, prompt: await told };
    };
    await store(sheet('Fighter', 5, { inventory: [shield], viewOptions: { realDice: true }, featuresAndTraits: [{ name: 'Test Cover', description: '', effects: [{ name: 'Test Cover', source: { kind: 'feature', name: 'Test Cover' }, modifiers: [{ kind: 'shieldSave' }] }] }] }));
    expect((await asked(['hero', 'orc'])).prompt.d20?.dex?.plus).toBeUndefined();
    const { eventId, prompt } = await asked(['hero']);
    expect(prompt.d20).toEqual({ dex: { plus: { label: 'Test Cover', amount: 3 } } });
    await call(player, 'combat.save', { eventId, tokenId: 'hero', choice: 'typed', total: 15 });
    const { targets } = (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.targets[0]?.roll))!;
    expect(targets[0]).toMatchObject({ outcome: 'success', roll: { total: 15 } });
  });

  it('where the type is not known the DM alone is told', async () => {
    await switchOn(nimbus, 'holy-nimbus');
    expect(await cast('odd')).toBe('1d20');
    await eventually(() => told, (t) => t.some((x) => /^Holy Nimbus: hero has advantage on this save if odd is a fiend or an undead/.test(x)));
    expect(seenByPlayer.join()).not.toMatch(/if odd is/);
  });
});

describe('Stand Against the Tide (Hunter)', () => {
  const hunter = sheet('Ranger', 15, { classes: [{ name: 'Ranger', level: 15, subclass: 'Hunter' }], armorClass: 60, featuresAndTraits: [{ name: "Superior Hunter's Defense: Stand Against the Tide", description: '' }] });
  const offers: ReactionOffer[] = [];
  const hear = (o: ReactionOffer) => { offers.push(o); };
  beforeAll(() => { player.on('reaction.offer', hear); });
  afterAll(() => { player.off('reaction.offer', hear); });
  const swing = async (extra: Extra = {}) => (await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', roll: { expression: '1d1+14' }, weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [] }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, ...extra })).eventId!;
  const card = (id: string) => eventually(() => offers.find((o) => o.eventId === id), Boolean);
  const last = () => events.filter((e) => e.targets[0]?.creature.tokenId === 'ogre').at(-1);
  beforeEach(async () => {
    offers.length = 0;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', reactions: 'auto' } } });
    await store(hunter);
    await place(hero(), foe('orc', 2), foe('ogre', 3), foe('far', 9), foe('lurker', 1, { position: { x: 2, y: 2 }, visible: false }));
    fightOf('orc', 'hero', 'ogre');
  });

  it('turns the missed attack on a creature beside the attacker, once, for the reaction and nothing of the attacker\'s turn', async () => {
    const id = await swing();
    const offer = (await card(id))!;
    // Neither the attacker nor the hunter, nobody out of reach, and nobody the player is not shown.
    expect(offer).toMatchObject({ text: 'orc missed you: Stand Against the Tide?', options: [{ name: 'Stand Against the Tide: ogre' }] });
    expect(offer.options).toHaveLength(1);
    const before = getState(campaignId).combatants[0].economy;
    const answers = await Promise.all([1, 2].map(() => call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    const again = (await eventually(last, (e) => e?.stage === 'applied'))!;
    expect(again).toMatchObject({ actor: { tokenId: 'orc' }, weapon: { name: 'Greataxe' }, targets: [{ outcome: 'hit', damage: { amount: 5 } }] });
    expect((await tokenNow('ogre')).hp!.current).toBe(85);
    expect(events.filter((e) => e.id === id).at(-1)).toMatchObject({ stage: 'applied', targets: [{ outcome: 'miss', reactions: [{ name: 'Stand Against the Tide' }] }] });
    const [orc, own] = getState(campaignId).combatants;
    expect([orc.economy, own.economy?.reaction]).toEqual([before, true]);
    expect(JSON.stringify(events)).not.toMatch(/"redirect/);
    expect(seenByPlayer.join()).not.toMatch(/lurker|"redirect/);
    // The reaction is spent.
    offers.length = 0;
    await eventAt(await swing(), 'applied');
    expect(offers).toEqual([]);
  });

  /** The missed attack as sent, turned on the ogre: the mode of its d20 and what the DM reads of it. */
  let dice: jest.SpyInstance | undefined;
  afterEach(() => { dice?.mockRestore(); });
  const turned = async (roll: Extra) => {
    events.length = 0;
    offers.length = 0;
    clearState(campaignId);
    fightOf('orc', 'hero', 'ogre');
    // Every d20 an 11: no natural 20 hits the hunter.
    dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    const id = await swing({ roll });
    expect(await call(player, 'reaction.resolve', { id: (await card(id))!.id, choice: 'use' })).toMatchObject({ ok: true });
    const again = (await eventually(last, (e) => !!e?.roll && e.stage === 'applied'))!;
    return [again.roll!.mode, again.targets[0].byTraits];
  };
  const effectOn = (tokenId: string, name: string, modifiers: unknown[]) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: tokenId, effect: toJson({ name, source: { kind: 'manual', name }, modifiers }) } });

  it('is rolled for the new target: the first one\'s part of the mode goes, the attacker\'s own stays, the new one\'s comes', async () => {
    // A hunter that dodges: the disadvantage was all its own.
    expect(await turned({ expression: '2d20kl1-40', own: {} })).toEqual([undefined, undefined]);
    // A restrained hunter gave advantage.
    expect(await turned({ expression: '2d20kh1-40', own: {} })).toEqual([undefined, undefined]);
    // The attacker is poisoned.
    expect(await turned({ expression: '2d20kl1-40', own: { dis: true } })).toEqual(['disadvantage', undefined]);
    // Cancelled against the hunter: its own disadvantage alone is left.
    expect(await turned({ expression: '1d20-40', settled: true, own: { dis: true } })).toEqual(['disadvantage', undefined]);
    await effectOn('ogre', 'Test Net', [{ kind: 'condition', condition: 'restrained' }]);
    expect(await turned({ expression: '1d20-40' })).toEqual(['advantage', undefined]);
    expect(await turned({ expression: '2d20kl1-40', own: {} })).toEqual(['advantage', undefined]);
    // The two cancel.
    expect(await turned({ expression: '2d20kl1-40', own: { dis: true } })).toEqual([undefined, undefined]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await effectOn('ogre', 'Dodging', [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis' }]);
    expect(await turned({ expression: '2d20kh1-40', own: {} })).toEqual(['disadvantage', undefined]);
  });

  it('takes the critical hit of the new target, paralyzed beside the attacker, and none of the first', async () => {
    const hit = async (extra: Extra = {}) => {
      events.length = 0;
      offers.length = 0;
      clearState(campaignId);
      fightOf('orc', 'hero', 'ogre');
      const id = await swing(extra);
      await call(player, 'reaction.resolve', { id: (await card(id))!.id, choice: 'use' });
      return (await eventually(last, (e) => e?.stage === 'applied'))!.targets[0];
    };
    // Said of the hunter, not of the ogre.
    expect(await hit({ autoCrit: true })).not.toHaveProperty('critical');
    expect(events.at(-1)!.targets[0].automatic).toBeUndefined();
    const held = (hidden: boolean) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'ogre', hidden, effect: toJson({ name: 'Test Hold', source: { kind: 'manual', name: 'Test Hold' }, modifiers: [{ kind: 'condition', condition: 'paralyzed' }] }) } });
    await held(false);
    expect(await hit()).toMatchObject({ outcome: 'hit', critical: true, automatic: [{ result: 'critical', reason: 'Paralyzed' }] });
    // Away from the attacker it is none.
    await place(hero(), foe('orc', 2, { statBlock: { ac: 10, actions: [{ name: 'Glaive', description: 'Melee Weapon Attack: +14 to hit, reach 10 ft., one target. Hit: 5 (1d1 + 4) slashing damage.' }] } }), foe('ogre', 4));
    expect(await hit({ weapon: { name: 'Glaive' }, weaponAttack: undefined })).not.toHaveProperty('critical');
  });

  it('an effect the DM hides on the new target stays out of the repeated d20 and its critical hit, and is not told', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'ogre', hidden: true, effect: toJson({ name: 'Zinnober Hold', source: { kind: 'manual', name: 'Zinnober Hold' }, modifiers: [{ kind: 'condition', condition: 'paralyzed' }] }) } });
    expect(await turned({ expression: '1d20-40' })).toEqual([undefined, undefined]);
    expect(await turned({ expression: '1d20+40', own: {} })).toEqual([undefined, undefined]);
    expect(last()!.targets[0]).not.toHaveProperty('critical');
    expect(seenByPlayer.join()).not.toMatch(/Zinnober|paralyzed/i);
  });

  it('an older client\'s d20, or one picked by hand, stands as sent, and the DM alone reads so', async () => {
    const said = ['The d20 is as it was rolled against the first target'];
    expect(await turned({ expression: '2d20kl1-40' })).toEqual(['disadvantage', said]);
    expect(await turned({ expression: '1d20-40', settled: true })).toEqual([undefined, said]);
    expect(await turned({ expression: '1d20-40' })).toEqual([undefined, undefined]);
    expect(seenByPlayer.join()).not.toMatch(/first target|"own"/);
  });

  it('reaches as far as the stat block says, which the client does not send', async () => {
    const giant = { statBlock: { ac: 10, creatureType: 'Huge giant', actions: [{ name: 'Greatclub', description: 'Melee Weapon Attack: +14 to hit, reach 10 ft., one target. Hit: 5 (1d1 + 4) bludgeoning damage.' }] } };
    await place(hero(1), foe('orc', 2, giant), foe('ogre', 3), foe('far', 4), foe('past', 5));
    const id = await swing({ weapon: { name: 'Greatclub' }, weaponAttack: undefined });
    expect((await card(id))!.options!.map((o) => o.name)).toEqual(['Stand Against the Tide: ogre', 'Stand Against the Tide: far']);
    expect(await call(player, 'reaction.resolve', { id: offers[0].id, choice: 'use', option: 'feature:stand against the tide>far' })).toMatchObject({ ok: true });
    expect(await eventually(() => events.filter((e) => e.targets[0]?.creature.tokenId === 'far').at(-1), (e) => e?.stage === 'applied')).toMatchObject({ weapon: { name: 'Greatclub' } });
  });

  it('offers no creature under the painted fog, which the player is not sent', async () => {
    await place(hero(), foe('orc', 2), foe('ogre', 3), foe('lurker', 1, { position: { x: 2, y: 2 } }));
    const names = async () => { offers.length = 0; return (await card(await swing()))!.options!.map((o) => o.name).sort(); };
    expect(await names()).toEqual(['Stand Against the Tide: lurker', 'Stand Against the Tide: ogre']);
    clearState(campaignId);
    fightOf('orc', 'hero', 'ogre');
    const revealed = Array.from({ length: 300 }, (_, i) => i !== (9 - 2) * 30 + 2);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 30, fogRows: 10, cellPx: 50, revealed }) } });
    try {
      expect(await names()).toEqual(['Stand Against the Tide: ogre']);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('offers a stand-in no creature that only the player is sent', async () => {
    await place(hero(), foe('orc', 2), foe('ogre', 3), foe('shade', 1, { position: { x: 2, y: 2 }, obscured: true, controlledBy: playerId }));
    const names = async () => { offers.length = 0; return (await card(await swing()))!.options!.map((o) => o.name).sort(); };
    expect(await names()).toEqual(['Stand Against the Tide: Unknown creature', 'Stand Against the Tide: ogre']);
    clearState(campaignId);
    fightOf('orc', 'hero', 'ogre');
    const other = (await createTestUser({ email: `classhigh-s-${runId}@test.mistwarden.local` })).id;
    try {
      await prisma.campaignMembership.create({ data: { userId: other, campaignId, role: 'PLAYER', characterIds: [] } });
      await prisma.characterStandIn.create({ data: { characterId: heroId, campaignId, ownerId: playerId, userId: other } });
      await syncStandIns(campaignId);
      expect(await names()).toEqual(['Stand Against the Tide: ogre']);
    } finally {
      await prisma.characterStandIn.deleteMany({ where: { campaignId } });
      await syncStandIns(campaignId);
      await cleanupUsers([other]);
    }
  });

  it('is not offered for a hit, a ranged attack, or with nobody beside the attacker; skipped, nothing follows', async () => {
    await eventAt(await swing({ roll: { expression: '1d1+99' } }), 'applied');
    await eventAt(await swing({ weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: [] } }), 'applied');
    expect(offers).toEqual([]);
    const id = await swing();
    expect(await call(player, 'reaction.resolve', { id: (await card(id))!.id, choice: 'skip' })).toMatchObject({ ok: true });
    await eventAt(id, 'applied');
    expect(last()).toBeUndefined();
    offers.length = 0;
    await place(hero(), foe('orc', 2), foe('far', 9), foe('lurker', 1, { position: { x: 2, y: 2 }, visible: false }));
    await eventAt(await swing(), 'applied');
    expect(offers).toEqual([]);
  });
});

describe('Hurl Through Hell (The Fiend)', () => {
  const NAME = 'Hurl Through Hell';
  const warlock = () => sheet('Warlock', 14, { featuresAndTraits: [{ name: NAME, description: '', uses: { max: 1, used: 0, recharge: 'long' } }] });
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  const offers: ReactionOffer[] = [];
  const hear = (o: ReactionOffer) => { offers.push(o); };
  beforeAll(() => { player.on('reaction.offer', hear); });
  afterAll(() => { player.off('reaction.offer', hear); });
  const hit = async (target: string) => (await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: target, roll: { expression: '1d1+29' }, spell: { name: 'Eldritch Blast' } })).eventId!;
  /** Hit, hurled and applied by the DM. */
  const hurl = async (target: string) => {
    const id = await hit(target);
    const offer = (await eventually(() => offers.find((o) => o.eventId === id), Boolean))!;
    const answers = await Promise.all([1, 2].map(() => call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    await eventAt(id, 'resolved');
    expect(await call(gm, 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    return offer;
  };
  const told: string[] = [];
  const listen = (p: { text: string }) => { told.push(p.text); };
  beforeAll(() => { gm.on('effect.hook', listen); });
  afterAll(() => { gm.off('effect.hook', listen); });
  beforeEach(async () => {
    offers.length = 0;
    told.length = 0;
    await store(warlock());
    await place(hero(), foe('orc', 2), foe('imp', 3, { statBlock: { ac: 10, creatureType: 'Tiny fiend (devil), lawful evil' } }));
    fightOf('hero', 'orc', 'imp');
  });

  it('is offered on a hit, spent once, and hurts at the end of the warlock\'s next turn, not of this one', async () => {
    const offer = await hurl('orc');
    expect(offer).toMatchObject({ text: `You hit orc: ${NAME} for a use?`, options: [{ name: `${NAME} (a use)` }] });
    expect(await used()).toBe(1);
    expect((await tokenNow('orc')).conditions).toEqual(['Incapacitated']);
    await turn('hero', 'orc');
    await turn('orc', 'hero', true);
    expect(told).toEqual([]);
    await turn('hero', 'orc');
    await eventually(() => told, (t) => t.length === 2);
    expect(told[0]).toMatch(/takes \d+ psychic damage/);
    expect(told[1]).toMatch(/returns to the space it left/);
    expect([await rowsOn({ targetTokenId: 'orc' }), (await tokenNow('orc')).conditions]).toEqual([[], []]);
    // Used: the next hit offers nothing.
    const next = await hit('orc');
    await eventAt(next, 'resolved');
    expect(offers.filter((o) => o.eventId === next)).toEqual([]);
  });

  it('of an NPC sheet, which names no type, nothing is rolled: the DM is told; its concentration and grapple go on, and the DM is told of that too', async () => {
    const mage = { ...sheet('Wizard', 5), hp: { current: 90, maximum: 90, temporary: 0 }, concentration: { spell: 'Bless' } };
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Quasil', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(mage) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', concentration: 'auto' } } });
    await place(hero(), foe('npc', 2, { characterId: npc.id, hp: null }), foe('imp', 3));
    fightOf('hero', 'npc', 'imp');
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'imp', sourceCharacterId: npc.id, sourceTokenId: 'npc', effect: toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }) } });
    await hurl('npc');
    const now = async () => (await prisma.character.findUniqueOrThrow({ where: { id: npc.id } })).data as unknown as typeof mage & { conditions: string[] };
    await eventually(() => told, (t) => t.some((x) => x.startsWith('Gone: ')));
    expect(await now()).toMatchObject({ conditions: ['incapacitated'], concentration: { spell: 'Bless' } });
    expect(await rowsOn({ targetTokenId: 'imp' })).toHaveLength(1);
    const before = (await now()).hp.current;
    await turn('hero', 'npc');
    await turn('npc', 'hero', true);
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await turn('hero', 'npc');
    await eventually(() => told, (t) => t.some((x) => /creature type is not known\. Unless it is a fiend, it takes 10d10 psychic damage/.test(x)));
    expect(told.filter((x) => x.startsWith('Gone: '))).toHaveLength(1);
    expect((await now()).hp.current).toBe(before);
    expect(seenByPlayer.join()).not.toMatch(/creature type is not known|Gone: /);
  });

  it('really incapacitated besides, its concentration ends as ever', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', concentration: 'auto' } } });
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Quasil', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson({ ...sheet('Wizard', 5), concentration: { spell: 'Bless' } }) } });
    const put = (name: string, gone: boolean) => call(gm, 'effect.apply', { targets: [{ characterId: npc.id }], effect: { name, source: { kind: 'manual', name }, modifiers: [{ kind: 'condition', condition: 'incapacitated', ...(gone && { gone: true }) }] } });
    const spell = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: npc.id } })).data as { concentration?: { spell: string } | null }).concentration?.spell;
    await put('Test Away', true);
    await settleIncapacitated(campaignId, { characterId: npc.id });
    expect(await spell()).toBe('Bless');
    await put('Test Daze', false);
    await settleIncapacitated(campaignId, { characterId: npc.id });
    expect(await spell()).toBeUndefined();
  });

  it('a fiend is gone as long and takes no damage', async () => {
    await hurl('imp');
    await turn('hero', 'orc');
    await turn('orc', 'hero', true);
    await turn('hero', 'orc');
    await eventually(() => told, (t) => t.length > 0);
    expect(told.join()).not.toMatch(/damage/);
    expect(await rowsOn({ targetTokenId: 'imp' })).toEqual([]);
  });
});

describe('Fiendish Resilience (The Fiend)', () => {
  it('halves what a magic item does by itself, and gives way to a magic weapon', async () => {
    const hpNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number } }).hp.current;
    await store(sheet('Warlock', 14, { classes: [{ name: 'Warlock', level: 14, subclass: 'The Fiend' }], hp: { maximum: 90, current: 90, temporary: 0 }, featuresAndTraits: [{ name: 'Fiendish Resilience (Slashing)', description: '' }] }));
    const effect = { name: 'Test Thorn', source: { kind: 'item', name: 'Test Thorn' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { damage: 10, type: 'slashing' } }] };
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect })).toMatchObject({ ok: true });
    const [row] = await rowsOn({ targetCharacterId: heroId });
    const stored = readEffects([row.effect])![0];
    await runHook(server.io, campaignId, { row, effect: stored, hook: stored.hooks![0] });
    expect(await hpNow()).toBe(85);
    const hit = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', roll: { expression: '1d1+29' }, traits: { magical: true }, weapon: { name: 'Test Blade' }, damage: { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'slashing' }] } });
    await eventAt(hit.eventId!, 'applied');
    expect(await hpNow()).toBe(75);
  });
});

describe('Cleansing Touch', () => {
  const paladin = (used = 0) => sheet('Paladin', 14, { featuresAndTraits: [{ name: 'Cleansing Touch', description: '', uses: { max: 4, used, recharge: 'long' } }] });
  const touch = (extra: Extra = {}) => call(player, 'feature.heal', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: 'Cleansing Touch', targets: [{ characterId: heroId }], ...extra });
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  const put = (name: string, extra: Extra = {}, more: Extra = {}) => call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name, source: { kind: 'spell', name }, modifiers: [], ...extra }, ...more });
  const names = async () => (await rowsOn({ targetCharacterId: heroId })).flatMap(({ effect }) => { const e = effect as { name: string; source: { kind: string } }; return e.source.kind === 'area' ? [] : [e.name]; }).sort();
  beforeEach(() => store(paladin()));

  it('ends a harmful spell by itself, and nothing that is no spell', async () => {
    await put('Test Boon', { tone: 'beneficial' });
    await put('Test Hex', { tone: 'harmful' });
    await put('Test Venom', { source: { kind: 'manual', name: 'Test Venom' }, tone: 'harmful' });
    expect(await touch()).toMatchObject({ ok: true });
    expect([await names(), await used()]).toEqual([['Test Boon', 'Test Venom'], 1]);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });

  it('asks which of the others ends, by those in sight alone, and spends nothing before the pick', async () => {
    await put('Test Boon', { tone: 'beneficial' });
    await put('Test Aid', { tone: 'beneficial' });
    expect(await put('Whispered Hex', { tone: 'harmful' }, { hidden: true })).toMatchObject({ ok: true });
    const asked = await touch() as Answer & { spells: Array<{ id: string; name: string }> };
    expect(asked).toMatchObject({ ok: false, ask: 'spell', spells: [{ name: 'Test Boon' }, { name: 'Test Aid' }] });
    // "Use anyway" answers another question: it picks no spell.
    expect(await touch({ anyway: true })).toEqual(asked);
    const [hidden] = await rowsOn({ targetCharacterId: heroId, hidden: true });
    const gone = await touch({ spell: randomUUID() });
    expect(await touch({ spell: hidden.id })).toEqual(gone);
    expect([await names(), await used()]).toEqual([['Test Aid', 'Test Boon', 'Whispered Hex'], 0]);
    expect(await touch({ spell: asked.spells[1].id })).toMatchObject({ ok: true });
    expect([await names(), await used()]).toEqual([['Test Boon', 'Whispered Hex'], 1]);
    expect(seenByPlayer.join()).not.toMatch(/Whispered Hex/);
  });

  it('asks for a single helpful spell too: it never ends by itself', async () => {
    await put('Test Boon', { tone: 'beneficial' });
    expect(await touch()).toMatchObject({ ok: false, ask: 'spell', spells: [{ name: 'Test Boon' }] });
    expect(await used()).toBe(0);
  });

  it('is asked back where no spell is to be seen, the same for a hidden one, and is refused with no use left', async () => {
    const nothing = await touch();
    expect(nothing).toEqual({ ok: false, ask: 'cures', error: 'There is no spell to be seen on the target' });
    expect(await put('Whispered Hex', { tone: 'harmful' }, { hidden: true })).toMatchObject({ ok: true });
    expect(await put('Whispered Boon', { tone: 'beneficial' }, { hidden: true })).toMatchObject({ ok: true });
    expect(await names()).toEqual(['Whispered Boon', 'Whispered Hex']);
    expect(await touch()).toEqual(nothing);
    expect(await used()).toBe(0);
    // Gone on all the same: the harmful one ends, the helpful one never, and the answer says neither.
    expect(await touch({ anyway: true })).toEqual({ ok: true, total: 0, healed: expect.anything() });
    expect([await names(), await used()]).toEqual([['Whispered Boon'], 1]);
    expect(await touch({ anyway: true })).toEqual({ ok: true, total: 0, healed: expect.anything() });
    expect([await names(), await used()]).toEqual([['Whispered Boon'], 2]);
    await store(paladin(4));
    expect(await touch({ anyway: true })).toEqual({ ok: false, error: 'No uses of Cleansing Touch left' });
    expect(seenByPlayer.join()).not.toMatch(/Whispered/);
  });
});

it('Use Magic Device: a scroll of a spell on no list of the reader\'s is read, with the check its level asks', async () => {
  await prisma.spellTemplate.create({ data: { campaignId, name: `Test Flare ${runId}`, level: 3, castingTime: '1 action', classes: ['Wizard'] } as never });
  const inventory = [{ name: `Spell Scroll (Test Flare ${runId})`, quantity: 1, scroll: { spell: `Test Flare ${runId}`, level: 3 } }];
  const read = () => call(player, 'item.scroll.read', { characterId: heroId, itemIndex: 0 }) as Promise<Answer & { outcome?: string; check?: { dc: number } }>;
  await store(sheet('Rogue', 12, { inventory }));
  expect(await read()).toMatchObject({ ok: true, outcome: 'unintelligible' });
  await store(sheet('Rogue', 13, { inventory, featuresAndTraits: [{ name: 'Use Magic Device', description: '' }] }));
  const answer = await read();
  expect(['cast', 'failed']).toContain(answer.outcome);
  expect(answer.check).toMatchObject({ dc: 13 });
});
