// Added for Mistwarden on 2026-12-12.
/**
 * Concentration saves owed, from the server's side:
 * - damage on a concentrating 5E character (character.hp.update, or a whole
 *   sheet saved with fewer hit points) notes a save on the sheet, DC 10 or
 *   half the damage, with no sheet open anywhere;
 * - `concentration.roll` takes the oldest off, rolls it once (a second
 *   request finds none), logs the roll, and in `auto` a failure ends the
 *   concentration; `concentration.result` reaches the owner and the GM only;
 * - `concentration.dismiss` takes one off unrolled; another player can do
 *   neither.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { TEST_PASSWORD, createTestUser } from '../../__tests__/helpers/db';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import { fifthEditionSaveBreakdown, formatModifier } from '../../utils/rules/fifthEdition';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let otherId: string;
let ownerEmail: string;
let campaignId: string;
let characterId: string;
const cookies: Record<string, string> = {};
const open: ClientSocket[] = [];

type Owed = { dc: number; damage: number; total?: number };
type Sheet = { hp: { current: number }; concentration: { spell: string; pendingSaves?: Owed[] } | null; activeEffects?: Array<{ name: string }> };
const blank = getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
// Constitution 10 and no proficiency: the save is the d20 alone.
const sheet = (current: number, pendingSaves?: Owed[]) => ({
  ...blank, hp: { current, maximum: 40, temporary: 0 },
  concentration: { spell: 'Bless', ...(pendingSaves && { pendingSaves }) },
  activeEffects: [{ id: 'e1', name: 'Bless', until: 'concentration' }],
});
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as unknown as Sheet;
const setSheet = (data: unknown) => prisma.character.update({ where: { id: characterId }, data: { data: toJson(data) } });
const setMode = (concentration: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration } } });
const connect = async (who: string) => {
  const socket = await server.connectAndAuth(cookies[who], campaignId);
  open.push(socket);
  return socket;
};
/** Wait until `done` holds, checking every 20 ms, for at most 3 s. */
const until = async (done: () => Promise<boolean>) => {
  for (let i = 0; i < 150 && !(await done()); i++) await new Promise((r) => setTimeout(r, 20));
};

beforeAll(async () => {
  const owner = await createTestUser({ email: `conc-owner-${runId}@test.mistwarden.local`, displayName: 'CS owner' });
  ownerId = owner.id;
  ownerEmail = owner.email;
  const users = await Promise.all(['gm', 'other'].map((name) =>
    prisma.user.create({ data: { email: `conc-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `CS ${name}` } })));
  [gmId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Concentration ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  characterId = (await prisma.character.create({
    data: { userId: ownerId, campaignId, name: 'Liora', gameSystem: 'FIFTH_EDITION', data: toJson(sheet(30)) },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [characterId] },
      { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  server = await createWsTestServer();
  cookies.gm = await server.loginAs(gmId);
  cookies.owner = await server.loginAs(ownerId);
  cookies.other = await server.loginAs(otherId);
});

beforeEach(async () => {
  await setMode('suggest');
  await setSheet(sheet(30));
});

afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { id: characterId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId] } } });
});

describe('a save owed for damage', () => {
  it('is noted on the sheet by character.hp.update, with no sheet open, and sent as a sheet change', async () => {
    const gm = await connect('gm');
    const changed = waitForEvent<{ characterId: string; character: { data: Sheet } }>(gm, 'character.updated');
    gm.emit('character.hp.update', { characterId, delta: -24 });
    expect((await changed).character.data.concentration?.pendingSaves).toEqual([{ dc: 12, damage: 24 }]);
    expect((await stored()).concentration?.pendingSaves).toEqual([{ dc: 12, damage: 24 }]);
  });

  it('is noted for a whole sheet saved with fewer hit points (the sheet\'s own Damage, the editor)', async () => {
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: ownerEmail, password: TEST_PASSWORD })).status).toBe(200);
    const res = await agent.put(`/api/characters/${characterId}`).send({ data: { ...sheet(30), hp: { current: 25, maximum: 40, temporary: 0 } } });
    expect(res.status).toBe(200);
    expect((await stored()).concentration?.pendingSaves).toEqual([{ dc: 10, damage: 5 }]);
  });
});

describe('concentration.roll', () => {
  it('counts the table\'s effects on the character (Bless, Bane), and never tells a player of a hidden one', async () => {
    const effect = (spell: string) => toJson(srdSpellEffect(spell));
    // Put on one after the other: the roll adds them in that order, and rows of one statement share their time.
    const first = Date.now() - 1000;
    await prisma.activeEffect.createMany({ data: [
      { campaignId, targetCharacterId: characterId, effect: effect('bane') },
      { campaignId, targetCharacterId: characterId, effect: toJson({ name: 'Unseen curse', source: { kind: 'manual', name: 'Unseen curse' }, modifiers: [{ kind: 'minusDice', target: 'save.all', dice: { count: 1, sides: 6 } }] }), hidden: true },
    ].map((row, i) => ({ ...row, createdAt: new Date(first + i) })) });
    await setSheet({ ...sheet(30, [{ dc: 10, damage: 4 }, { dc: 10, damage: 4 }]), activeEffects: [] });
    const bonus = formatModifier(fifthEditionSaveBreakdown(await stored(), 'constitution').total);
    const owner = await connect('owner');
    const rolled = waitForEvent<{ expression: string }>(owner, 'dice.rolled');
    owner.emit('concentration.roll', { characterId, mode: 'advantage' });
    expect((await rolled).expression).toBe(`2d20kh1-1d4${bonus}`);
    const gm = await connect('gm');
    const secret = waitForEvent<{ expression: string }>(gm, 'dice.rolled');
    const unseen = expectNoEvent(owner, 'dice.rolled');
    gm.emit('concentration.roll', { characterId, secret: true });
    expect((await secret).expression).toBe(`1d20-1d4-1d6${bonus}`);
    await unseen;
    // A player's own secret roll is sent back to them: without the hidden effect.
    await setSheet({ ...sheet(30, [{ dc: 10, damage: 4 }]), activeEffects: [] });
    const own = waitForEvent<{ expression: string }>(owner, 'dice.rolled');
    // Told once the sheet is written: the next test's sheet must not be overwritten by this roll.
    const written = waitForEvent(owner, 'concentration.result');
    owner.emit('concentration.roll', { characterId, secret: true });
    expect((await own).expression).toBe(`1d20-1d4${bonus}`);
    await written;
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
  });

  it('counts what a feature gives this save and what the attacker takes from it, on auto alone the first', async () => {
    const holds = (modifier: object) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: characterId, effect: toJson({ name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, modifiers: [modifier] }) } });
    const owner = await connect('owner');
    const d20 = async (mode?: string) => {
      const rolled = waitForEvent<{ expression: string; purpose: string }>(owner, 'dice.rolled');
      // Told once the sheet is written: the next sheet must not be overwritten by this roll.
      const written = waitForEvent(owner, 'concentration.result');
      owner.emit('concentration.roll', { characterId, ...(mode && { mode }) });
      const { expression, purpose } = await rolled;
      await written;
      return [/^\dd20(?:k[hl]1)?/.exec(expression)?.[0], purpose];
    };
    const save = { dc: 10, damage: 4 };
    await holds({ kind: 'roll', on: { kind: 'save', ability: 'con' }, mode: 'adv', when: ['toConcentrate'] });
    await setSheet(sheet(30, [save]));
    expect(await d20()).toEqual(['2d20kh1', 'Constitution Save (Concentration) (Advantage)']);
    await setSheet(sheet(30, [save]));
    expect(await d20('disadvantage')).toEqual(['1d20', 'Constitution Save (Concentration)']);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'suggest', conditionsOnRolls: 'suggest' } } });
    await setSheet(sheet(30, [save]));
    expect(await d20()).toEqual(['1d20', 'Constitution Save (Concentration)']);
    // Whoever hits it hinders the save: noted with it, counted in every mode.
    await holds({ kind: 'concentrationHinder' });
    await setSheet(sheet(30));
    owner.emit('character.hp.update', { characterId, delta: -4, attackerCharacterId: characterId });
    await until(async () => !!(await stored()).concentration?.pendingSaves?.length);
    expect((await stored()).concentration?.pendingSaves).toEqual([{ ...save, disadvantage: true }]);
    expect(await d20()).toEqual(['2d20kl1', 'Constitution Save (Concentration) (Disadvantage)']);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
  });

  it('rolls the oldest once, logs it, and says the result to the owner and the DM only', async () => {
    await setSheet(sheet(30, [{ dc: 10, damage: 4 }]));
    const [owner, tab, other] = [await connect('owner'), await connect('owner'), await connect('other')];
    const result = waitForEvent<{ characterId: string; dc: number; total: number; passed: boolean; ended: boolean }>(owner, 'concentration.result');
    const notOther = expectNoEvent(other, 'concentration.result');
    owner.emit('concentration.roll', { characterId });
    tab.emit('concentration.roll', { characterId });
    const said = await result;
    expect(said).toMatchObject({ characterId, dc: 10, passed: said.total >= 10, ended: false });
    await notOther;
    // A failed one stays on the sheet, offered.
    expect((await stored()).concentration?.pendingSaves).toEqual(said.passed ? [] : [{ dc: 10, damage: 4, total: said.total }]);
    await until(async () => (await prisma.diceRoll.count({ where: { campaignId } })) > 0);
    expect(await prisma.diceRoll.count({ where: { campaignId, purpose: 'Constitution Save (Concentration)' } })).toBe(1);
  });

  it('auto: a failure ends the concentration and the effects on it', async () => {
    await setMode('auto');
    // A DC no d20 reaches.
    await setSheet(sheet(30, [{ dc: 40, damage: 80 }]));
    const owner = await connect('owner');
    const result = waitForEvent<{ passed: boolean; ended: boolean }>(owner, 'concentration.result');
    owner.emit('concentration.roll', { characterId });
    expect(await result).toMatchObject({ passed: false, ended: true });
    const after = await stored();
    expect(after.concentration).toBeNull();
    expect(after.activeEffects).toEqual([]);
  });

  it('suggest: a failure stays offered on the sheet until it is kept', async () => {
    await setSheet(sheet(30, [{ dc: 40, damage: 80 }]));
    const gm = await connect('gm');
    const result = waitForEvent<{ passed: boolean; ended: boolean }>(gm, 'concentration.result');
    gm.emit('concentration.roll', { characterId });
    expect(await result).toMatchObject({ passed: false, ended: false });
    expect((await stored()).concentration).toMatchObject({ spell: 'Bless', pendingSaves: [{ dc: 40, damage: 80, total: expect.any(Number) }] });
    // Offered, not owed: nothing rolls it again, and "keep" takes it off.
    const rolls = await prisma.diceRoll.count({ where: { campaignId } });
    gm.emit('concentration.roll', { characterId });
    const changed = waitForEvent(gm, 'character.updated');
    gm.emit('concentration.dismiss', { characterId });
    await changed;
    expect((await stored()).concentration).toMatchObject({ spell: 'Bless', pendingSaves: [] });
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(rolls);
  });

  describe('rolled by the DM in secret', () => {
    /** What the owner hears and may read once the DM has rolled a save that passes or fails, as the DM has it beside it. */
    const secretly = async (owed: { dc: number; damage: number }, more: object = {}) => {
      await setSheet({ ...sheet(30, [owed]), ...more });
      const [gm, owner] = [await connect('gm'), await connect('owner')];
      const heard: Array<[string, unknown]> = [];
      owner.onAny((event: string, payload: { character?: { data?: Sheet } }) => heard.push([event, payload?.character?.data ?? payload]));
      const result = waitForEvent<{ passed: boolean; ended: boolean }>(gm, 'concentration.result');
      gm.emit('concentration.roll', { characterId, secret: true });
      const said = await result;
      // A line of the DM's to everybody comes after all the save sent.
      const marked = waitForEvent(owner, 'dice.rolled');
      gm.emit('dice.roll', { expression: '1d4', purpose: 'Mark' });
      await marked;
      const agent = request.agent(createTestApp());
      expect((await agent.post('/api/auth/login').send({ email: ownerEmail, password: TEST_PASSWORD })).status).toBe(200);
      const read = (await agent.get(`/api/characters/${characterId}`)).body.character.data as Sheet;
      return { said, agent, read, heard: heard.filter(([event]) => event !== 'dice.rolled') };
    };
    afterEach(async () => { await prisma.activeEffect.deleteMany({ where: { campaignId } }); await prisma.diceRoll.deleteMany({ where: { campaignId } }); });

    it.each([['suggest', {}], ['auto', {}], ['manual', {}], ['auto', { concentration: { spell: 'Bless', holding: 'readied' } }]] as const)('reads the same to its player passed or failed (%s, %j)', async (mode, more) => {
      await setMode(mode);
      const held = (owed: Owed) => ('concentration' in more ? { concentration: { ...more.concentration, pendingSaves: [owed] } } : {});
      const pass = await secretly({ dc: 1, damage: 2 }, held({ dc: 1, damage: 2 }));
      expect(pass.said).toMatchObject({ passed: true });
      const fail = await secretly({ dc: 40, damage: 80 }, held({ dc: 40, damage: 80 }));
      expect(fail.said).toMatchObject({ passed: false, ended: false });
      // Only that no save is owed any more, as after one the DM put aside.
      expect(fail.heard).toEqual(pass.heard);
      expect(fail.heard.map(([event]) => event)).toEqual(['character.updated']);
      expect(fail.read).toEqual(pass.read);
      expect(fail.read.concentration).toMatchObject({ spell: 'Bless', pendingSaves: [] });
      // The DM has it, to end it or to let it go on.
      const offer = { dc: 40, damage: 80, total: null };
      expect((await stored()).concentration?.pendingSaves).toEqual([offer]);
      // And keeps it through a save of the sheet by its player, until they concentrate on something else.
      expect((await fail.agent.put(`/api/characters/${characterId}`).send({ data: { ...fail.read, personalityTraits: 'Calm' } })).status).toBe(200);
      expect((await stored()).concentration?.pendingSaves).toEqual([offer]);
      expect((await fail.agent.put(`/api/characters/${characterId}`).send({ data: { ...fail.read, concentration: { spell: 'Bane' } } })).status).toBe(200);
      expect((await stored()).concentration).toEqual({ spell: 'Bane' });
    });

    it('stays the DM\'s where its player puts a later save aside', async () => {
      const secret = { dc: 40, damage: 80, total: null } as unknown as Owed;
      await setSheet(sheet(30, [secret, { dc: 10, damage: 4 }]));
      const owner = await connect('owner');
      const changed = waitForEvent(owner, 'character.updated');
      owner.emit('concentration.dismiss', { characterId });
      await changed;
      expect((await stored()).concentration?.pendingSaves).toEqual([secret]);
      const gm = await connect('gm');
      const ended = waitForEvent(gm, 'character.updated');
      gm.emit('concentration.dismiss', { characterId, offer: true });
      await ended;
      expect((await stored()).concentration?.pendingSaves).toEqual([]);
    });

    it('spends no use of a feature that would keep it, which its player would see: the DM is told', async () => {
      await prisma.featureMapping.create({ data: { kind: 'class', owner: '*', name: `held mind ${runId}`, source: 'custom', mapping: { uses: { max: 1, recharge: 'long' }, keepsConcentration: {} } as never } });
      try {
        const features = { featuresAndTraits: [{ name: `Held Mind ${runId}`, description: '', origin: { kind: 'class', owner: 'Fighter' }, uses: { max: 1, used: 0, recharge: 'long' } }] };
        const gm = await connect('gm');
        const told = waitForEvent<{ text: string }>(gm, 'effect.hook');
        const fail = await secretly({ dc: 40, damage: 80 }, features);
        expect(fail.said).toMatchObject({ passed: false });
        expect((await told).text).toContain(`Held Mind ${runId}`);
        expect((fail.read as unknown as { featuresAndTraits: Array<{ uses: object }> }).featuresAndTraits[0].uses).toMatchObject({ used: 0 });
        expect(fail.heard.map(([event]) => event)).toEqual(['character.updated']);
      } finally {
        await prisma.featureMapping.deleteMany({ where: { name: `held mind ${runId}` } });
      }
    });

    it('rolled in secret by its player, a failure is offered to them and the DM, and no other reader of the sheet', async () => {
      await setSheet(sheet(30, [{ dc: 40, damage: 80 }]));
      const [owner, other] = [await connect('owner'), await connect('other')];
      const copies: Record<string, Sheet> = {};
      for (const [who, socket] of [['owner', owner], ['other', other]] as const) socket.on('character.updated', (p: { character: { data: Sheet } }) => { copies[who] = p.character.data; });
      const result = waitForEvent(owner, 'concentration.result');
      owner.emit('concentration.roll', { characterId, secret: true });
      expect(await result).toMatchObject({ passed: false, ended: false });
      await until(async () => !!copies.other);
      expect(copies.owner.concentration?.pendingSaves).toEqual([{ dc: 40, damage: 80, total: null, own: true }]);
      expect(copies.other.concentration?.pendingSaves).toEqual([]);
    });
  });

  it('goes as the character\'s hidden token rolls: secret, so another player hears nothing of it', async () => {
    const mapId = (await prisma.map.create({
      data: {
        campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
        tokens: toJson([{ id: 'hid', name: 'Hooded Figure', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: false, characterId, type: 'player' }]),
      },
    })).id;
    try {
      await setSheet(sheet(30, [{ dc: 10, damage: 4 }]));
      const [gm, other] = [await connect('gm'), await connect('other')];
      const result = waitForEvent(gm, 'concentration.result');
      const nothing = expectNoEvent(other, 'dice.rolled', 600);
      gm.emit('concentration.roll', { characterId, tokenId: 'hid', mapId });
      await result;
      await nothing;
      const roll = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } });
      expect(roll.secret).toBe(true);
    } finally {
      await prisma.map.deleteMany({ where: { id: mapId } });
    }
  });

  it('refuses another player, and leaves the save owed', async () => {
    await setSheet(sheet(30, [{ dc: 10, damage: 4 }]));
    const other = await connect('other');
    const refused = waitForEvent<{ message: string }>(other, 'error');
    other.emit('concentration.roll', { characterId });
    expect((await refused).message).toMatch(/permission/i);
    expect((await stored()).concentration?.pendingSaves).toHaveLength(1);
  });
});

describe('concentration.dismiss', () => {
  it('takes the oldest off unrolled, for the owner or the DM', async () => {
    await setSheet(sheet(30, [{ dc: 10, damage: 4 }, { dc: 11, damage: 22 }]));
    const rolls = await prisma.diceRoll.count({ where: { campaignId } });
    const owner = await connect('owner');
    const changed = waitForEvent<{ character: { data: Sheet } }>(owner, 'character.updated');
    owner.emit('concentration.dismiss', { characterId });
    expect((await changed).character.data.concentration?.pendingSaves).toEqual([{ dc: 11, damage: 22 }]);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(rolls);
  });

  it('answering an offer takes only the offer: a second answer at once loses no owed save', async () => {
    await setSheet(sheet(30, [{ dc: 10, damage: 4, total: 3 }, { dc: 11, damage: 22 }]));
    const [owner, gm] = [await connect('owner'), await connect('gm')];
    const both = [waitForEvent(owner, 'character.updated'), waitForEvent(gm, 'character.updated')];
    owner.emit('concentration.dismiss', { characterId, offer: true });
    await Promise.all(both);
    const nothing = expectNoEvent(gm, 'character.updated', 600);
    gm.emit('concentration.dismiss', { characterId, offer: true });
    await nothing;
    expect((await stored()).concentration?.pendingSaves).toEqual([{ dc: 11, damage: 22 }]);
  });
});

describe('a feature that keeps concentration', () => {
  const focus = { kind: 'feat', owner: '*', name: 'test focus' };
  const map = (mapping: object) => prisma.featureMapping.upsert({ where: { kind_owner_name: focus }, create: { ...focus, mapping }, update: { mapping } });
  const held = (used: number) => ({ ...sheet(30, [{ dc: 40, damage: 80 }]), featuresAndTraits: [{ name: 'Test Focus', description: '', uses: { max: 1, used, recharge: 'long' } }] });
  const roll = async () => {
    const owner = await connect('owner');
    const result = waitForEvent<{ passed: boolean; ended: boolean }>(owner, 'concentration.result');
    owner.emit('concentration.roll', { characterId });
    return result;
  };
  const used = async () => ((await stored()) as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  afterAll(() => prisma.featureMapping.deleteMany({ where: focus }));

  it('turns a failed save into a kept one for a use, and with none left lets it end', async () => {
    await map({ keepsConcentration: {}, uses: { max: 1, recharge: 'long' } });
    await setMode('auto');
    await setSheet(held(0));
    expect(await roll()).toMatchObject({ passed: true, ended: false });
    expect((await stored()).concentration).toMatchObject({ spell: 'Bless', pendingSaves: [] });
    expect(await used()).toBe(1);
    await setSheet(held(1));
    expect(await roll()).toMatchObject({ passed: false, ended: true });
  });

  it('keeps nothing in a form that replaces the mind', async () => {
    await map({ keepsConcentration: {}, uses: { max: 1, recharge: 'long' } });
    await setMode('auto');
    const owned = held(0);
    await setSheet({ ...owned, hp: { ...owned.hp, form: { current: 5, maximum: 5, name: 'Rat', creatureId: 'none', mind: 'form', source: { kind: 'spell', name: 'Polymorph' }, looks: [] } } });
    expect(await roll()).toMatchObject({ passed: false, ended: true });
    expect(await used()).toBe(0);
  });

  it('keeps only the spells it names, and spends nothing on another', async () => {
    await map({ keepsConcentration: { spells: ['Haste'] }, uses: { max: 1, recharge: 'long' } });
    await setMode('auto');
    await setSheet(held(0));
    expect(await roll()).toMatchObject({ passed: false, ended: true });
    expect(await used()).toBe(0);
  });
});
