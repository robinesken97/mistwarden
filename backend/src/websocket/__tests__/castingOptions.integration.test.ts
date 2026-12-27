// Added for Mistwarden on 2026-12-18.
/**
 * A cast's options on a combat event (services/combatEvents.ts, rules/effects/castingOptions.ts), over real sockets:
 * a player's caster with Metamagic picked, Sculpt Spells and Overchannel on the sheet, against creatures the server
 * rolls for (Dexterity 1, so they fail the caster's DC 16 unless something lets them pass).
 * - Careful Spell: the creature named passes with no roll and takes half; Empowered Spell joins it.
 * - Heightened Spell: the creature named rolls its save with disadvantage.
 * - Sculpt Spells: on an evocation, the creatures named pass and take nothing; refused on another school.
 * - Overchannel: the damage at its most; refused above 5th level.
 * - Refusals: an option the sheet does not know, two options at once, more creatures than allowed, Twinned on three.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import * as dice from '../../services/dice';
import { prisma } from '../../config/database';
import { createWsTestServer, emitPatiently, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, aliceId: string, campaignId: string, mapId: string, casterId: string;
let gm: ClientSocket, alice: ClientSocket;
const heard: CombatEventSent[] = [];
const BLAST = `Blast ${runId}`;
const CHARM = `Charm ${runId}`;
const HIGH = `Flare ${runId}`;
/** Asks for neither a save nor an attack. */
const WARD = `Ward ${runId}`;

// Charisma 20 (+5): a spell save DC of 16 or more, Careful Spell protects up to 5.
const caster = {
  characterName: 'Ysolde', classes: [{ name: 'Sorcerer', level: 10 }, { name: 'Wizard', level: 4 }], level: 14, proficiencyBonus: 3, spellcasting: { ability: 'charisma' }, armorClass: 12,
  stats: {
    strength: { score: 10 }, dexterity: { score: 12 }, constitution: { score: 14 }, intelligence: { score: 16 }, wisdom: { score: 12 }, charisma: { score: 20 },
  },
  hp: { maximum: 80, current: 80, temporary: 0 },
  choices: ['careful spell', 'empowered spell', 'heightened spell', 'twinned spell'].map((option) => ({ feature: 'class:sorcerer:metamagic', option, level: 3 })),
  featuresAndTraits: [
    { name: 'Font of Magic', description: '', pool: { max: 10, used: 0, recharge: 'long' } },
    { name: 'Sculpt Spells', description: '' },
    { name: 'Overchannel', description: '' },
  ],
};
const creature = (id: string, x: number) => ({
  id, name: id, imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[],
  position: { x, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 500, max: 500, temp: 0 }, statBlock: { ac: 10, abilities: { dex: 1 } },
});
const tokens = () => [
  { ...creature('pc', 1), name: 'Ysolde', characterId: casterId, controlledBy: aliceId, type: 'player', disposition: 'friendly', hp: null, statBlock: undefined },
  creature('a', 3), creature('b', 4), creature('c', 5),
];

type Ack = { ok: boolean; error?: string; eventId?: string };
// Spaced out: a socket may send 10 requests a second (websocket/shared.ts).
const ask = async (payload: Record<string, unknown>) => {
  await new Promise((r) => setTimeout(r, 120));
  return emitPatiently<Ack>(alice, 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', ability: 'dex', ...payload });
};
const fire = { expression: '4d6', parts: [{ expression: '4d6', type: 'fire' }] };
// Thirty dice: at least five of them low, all but certainly (Empowered Spell's five).
const many = { expression: '30d4', parts: [{ expression: '30d4', type: 'fire' }] };
async function resolved(id: string): Promise<CombatEventSent> {
  for (let i = 0; i < 100; i++) {
    const event = heard.filter((e) => e.id === id).at(-1);
    if (event && event.stage !== 'rolled') return event;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`event ${id} never resolved`);
}
const targetOf = (event: CombatEventSent, id: string) => event.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === id)!;

beforeAll(async () => {
  gmId = (await createTestUser({ email: `cast-gm-${runId}@test.mistwarden.local`, displayName: 'Cast GM' })).id;
  aliceId = (await createTestUser({ email: `cast-alice-${runId}@test.mistwarden.local`, displayName: 'Cast Alice' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Cast ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  casterId = (await prisma.character.create({ data: { userId: aliceId, campaignId, name: 'Ysolde', gameSystem: 'FIFTH_EDITION', data: toJson(caster) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [casterId] },
  ] });
  await prisma.spellTemplate.createMany({ data: [
    { name: BLAST, campaignId, level: 3, school: 'Evocation', classes: ['Sorcerer', 'Wizard'], range: '150 feet', duration: 'Instantaneous', castingTime: '1 action', components: 'V, S', saveAbility: 'dexterity', saveEffect: 'half' },
    { name: HIGH, campaignId, level: 6, school: 'Evocation', classes: ['Wizard'], range: '150 feet', duration: 'Instantaneous', castingTime: '1 action', components: 'V, S', saveAbility: 'dexterity', saveEffect: 'half' },
    { name: WARD, campaignId, level: 2, school: 'Abjuration', classes: ['Sorcerer', 'Wizard'], range: '60 feet', duration: '1 hour', castingTime: '1 action', components: 'V, S' },
    { name: CHARM, campaignId, level: 2, school: 'Enchantment', classes: ['Sorcerer', 'Wizard'], range: '60 feet', duration: 'Concentration, up to 1 minute', castingTime: '1 action', components: 'V, S', saveAbility: 'dexterity', saveEffect: 'none' },
  ] });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  alice = await server.connectAndAuth(await server.loginAs(aliceId), campaignId);
  gm.on('combat.event', (e: CombatEventSent) => { heard.push(e); });
});

afterAll(async () => {
  gm?.disconnect();
  alice?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId] } } });
});

describe('the options of a character its player only controls', () => {
  const REFUSED = { ok: false, error: 'You may spend feature uses of your own character only' };
  const blast = { targetTokenIds: ['a'], damage: fire, spell: { name: BLAST, slotLevel: 3 } };
  // The sheet is the DM's now, its token still Alice's to move.
  beforeAll(async () => { await prisma.character.update({ where: { id: casterId }, data: { userId: gmId } }); });
  afterAll(async () => { await prisma.character.update({ where: { id: casterId }, data: { userId: aliceId } }); });

  it.each([
    ['Metamagic', { metamagic: ['Empowered Spell'] }], ['Overchannel', { overchannel: true }], ['Sculpt Spells', { sculpt: ['a'] }],
  ])('%s is refused before anything is made of the cast', async (_name, casting) => {
    const events = () => prisma.combatEvent.count({ where: { campaignId } });
    const before = await events();
    expect(await ask({ ...blast, casting })).toEqual(REFUSED);
    expect(await events()).toBe(before);
  });

  it('is refused for a cast only told too, and the spell without options is cast', async () => {
    const told = { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [], spell: { name: BLAST, slotLevel: 3 } };
    expect(await emitPatiently<Ack>(alice, 'combat.request', { ...told, said: { options: ['Subtle Spell'] } })).toEqual(REFUSED);
    expect(await emitPatiently<Ack>(alice, 'combat.request', told)).toMatchObject({ ok: true });
    expect(await ask(blast)).toMatchObject({ ok: true });
  });
});

describe('Metamagic on a save', () => {
  it('Careful Spell: the creature named passes with no roll and takes half; Empowered Spell joins it', async () => {
    const ack = await ask({ targetTokenIds: ['a', 'b'], damage: many, spell: { name: BLAST, slotLevel: 3 }, casting: { metamagic: ['Careful Spell', 'Empowered Spell'], careful: ['a'] } });
    expect(ack).toMatchObject({ ok: true });
    const event = await resolved(ack.eventId!);
    expect(event.options).toEqual(['Careful Spell', 'Empowered Spell']);
    // Empowered Spell: up to the Charisma modifier (5) of the low dice rolled again, named in the roll.
    const damage = await prisma.diceRoll.findUniqueOrThrow({ where: { id: event.damage!.rollId! } });
    expect((damage.breakdown as { rolls: Array<{ rerolls?: Array<{ reason: string }> }> }).rolls[0].rerolls).toEqual(Array(5).fill(expect.objectContaining({ reason: 'Empowered Spell' })));
    expect(damage.purpose).toMatch(/Empowered Spell/);
    const careful = targetOf(event, 'a');
    expect(careful).toMatchObject({ outcome: 'success', passedBy: 'Careful Spell', damage: { half: true } });
    expect(careful.roll).toBeUndefined();
    expect(careful.damage!.amount).toBe(Math.floor(event.damage!.total / 2));
    expect(targetOf(event, 'b')).toMatchObject({ outcome: 'fail', damage: { amount: event.damage!.total } });
  });

  it('Heightened Spell: the creature named rolls its save with disadvantage', async () => {
    const ack = await ask({ targetTokenIds: ['a', 'b'], spell: { name: CHARM, slotLevel: 2 }, casting: { metamagic: ['Heightened Spell'], heightened: 'b' } });
    expect(ack).toMatchObject({ ok: true });
    const event = await resolved(ack.eventId!);
    const heightened = targetOf(event, 'b');
    expect(heightened.disadvantage).toBe('Heightened Spell');
    const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: heightened.roll!.rollId! } });
    expect(roll.expression).toMatch(/^2d20kl1/);
    const plain = await prisma.diceRoll.findUniqueOrThrow({ where: { id: targetOf(event, 'a').roll!.rollId! } });
    expect(plain.expression).toMatch(/^1d20/);
  });

  it('refuses an option the sheet does not know, two at once, too many creatures, and Twinned on three', async () => {
    const spell = { name: CHARM, slotLevel: 2 };
    expect(await ask({ targetTokenIds: ['a'], spell, casting: { metamagic: ['Subtle Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/not one of the sheet/) });
    expect(await ask({ targetTokenIds: ['a'], spell, casting: { metamagic: ['Careful Spell', 'Heightened Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/One Metamagic option/) });
    await prisma.character.update({ where: { id: casterId }, data: { data: toJson({ ...caster, stats: { ...caster.stats, charisma: { score: 10 } } }) } });
    expect(await ask({ targetTokenIds: ['a', 'b'], spell, casting: { metamagic: ['Careful Spell'], careful: ['a', 'b'] } })).toMatchObject({ ok: false, error: 'Careful Spell protects at most 1 creature' });
    await prisma.character.update({ where: { id: casterId }, data: { data: toJson(caster) } });
    expect(await ask({ targetTokenIds: ['a', 'b', 'c'], spell, casting: { metamagic: ['Twinned Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/two/) });
    // Healing and an effect are twinned as a save is; an effect on two goes through and names the option.
    expect(await ask({ kind: 'heal', ability: undefined, heal: { expression: '1d4' }, targetTokenIds: ['a', 'b', 'c'], spell, casting: { metamagic: ['Twinned Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/two/) });
    expect(await ask({ kind: 'effect', ability: undefined, targetTokenIds: ['a', 'b', 'c'], spell: { name: WARD, slotLevel: 2 }, casting: { metamagic: ['Twinned Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/two/) });
    const twinned = await ask({ kind: 'effect', ability: undefined, targetTokenIds: ['a', 'b'], spell: { name: WARD, slotLevel: 2 }, casting: { metamagic: ['Twinned Spell'] } });
    expect(twinned).toMatchObject({ ok: true });
    expect(await resolved(twinned.eventId!)).toMatchObject({ kind: 'effect', options: ['Twinned Spell'] });
    expect(await ask({ targetTokenIds: ['a'], casting: { metamagic: ['Careful Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/with a spell/) });
    // A spell the library has no row of: Twinned and Overchannel cannot be checked, so they are refused.
    const unknown = { name: `Nowhere ${runId}`, slotLevel: 2 };
    expect(await ask({ targetTokenIds: ['a'], spell: unknown, casting: { metamagic: ['Twinned Spell'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/Twinned Spell needs the spell in the library/) });
    expect(await ask({ targetTokenIds: ['a'], damage: fire, spell: unknown, casting: { overchannel: true } })).toMatchObject({ ok: false, error: expect.stringMatching(/Overchannel needs the spell in the library/) });
  });
});

describe('Sculpt Spells and Overchannel', () => {
  it('Sculpt Spells: on an evocation the creatures named pass and take nothing; refused on another school', async () => {
    const ack = await ask({ targetTokenIds: ['a', 'b', 'c'], damage: fire, spell: { name: BLAST, slotLevel: 3 }, casting: { sculpt: ['a', 'b'] } });
    expect(ack).toMatchObject({ ok: true });
    const event = await resolved(ack.eventId!);
    expect(event.options).toEqual(['Sculpt Spells']);
    for (const id of ['a', 'b']) {
      expect(targetOf(event, id)).toMatchObject({ outcome: 'success', passedBy: 'Sculpt Spells' });
      expect(targetOf(event, id).damage).toBeUndefined();
    }
    expect(targetOf(event, 'c')).toMatchObject({ outcome: 'fail', damage: { amount: event.damage!.total } });
    expect(await ask({ targetTokenIds: ['a'], damage: fire, spell: { name: CHARM, slotLevel: 2 }, casting: { sculpt: ['a'] } })).toMatchObject({ ok: false, error: expect.stringMatching(/evocation/) });
  });

  it('Overchannel: the damage at its most; refused above 5th level', async () => {
    const ack = await ask({ targetTokenIds: ['a'], damage: fire, spell: { name: BLAST, slotLevel: 3 }, casting: { overchannel: true } });
    expect(ack).toMatchObject({ ok: true });
    const event = await resolved(ack.eventId!);
    expect(event.options).toEqual(['Overchannel']);
    expect(event.damage).toMatchObject({ total: 24, parts: [{ amount: 24, type: 'fire' }] });
    expect(await ask({ targetTokenIds: ['a'], damage: fire, spell: { name: BLAST, slotLevel: 6 }, casting: { overchannel: true } })).toMatchObject({ ok: false, error: expect.stringMatching(/1st to 5th/) });
    // A 6th-level spell sent with a lower slot is still one of 6th level.
    expect(await ask({ targetTokenIds: ['a'], damage: fire, spell: { name: HIGH, slotLevel: 3 }, casting: { overchannel: true } })).toMatchObject({ ok: false, error: expect.stringMatching(/1st to 5th/) });
  });
});

describe('material components at a cast', () => {
  const MEND = `Opal Mending ${runId}`;
  const HUM = `Fork Hum ${runId}`;
  const opal = { name: 'Blue opal', value: 300, quantity: 2 };
  const missing = 'Missing material component: a blue opal worth 300 gp, which the spell consumes (300 gp not covered)';
  const carries = (inventory: unknown[]) => prisma.character.update({ where: { id: casterId }, data: { data: toJson({ ...caster, inventory }) } });
  const table = (materialComponents: string, effects?: string) =>
    prisma.campaign.update({ where: { id: campaignId }, data: { rules: { materialComponents }, automation: effects ? { effects } : {} } });
  const left = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: casterId } })).data as { inventory: Array<{ name: string; quantity?: number }> }).inventory.map((r) => [r.name, r.quantity]);
  const cast = (over: object = {}) => ask({ kind: 'effect', ability: undefined, targetTokenIds: ['a'], spell: { name: MEND, slotLevel: 3 }, ...over });
  const byGm = (over: object = {}) => emitPatiently<Ack>(gm, 'combat.request', { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['a'], spell: { name: MEND, slotLevel: 3 }, ...over });

  beforeAll(() => prisma.spellTemplate.createMany({ data: [
    { name: MEND, campaignId, level: 3, school: 'Necromancy', classes: ['Sorcerer', 'Wizard'], components: 'V, S, M (a blue opal worth 300 gp, which the spell consumes)' },
    { name: HUM, campaignId, level: 1, school: 'Evocation', classes: ['Sorcerer', 'Wizard'], components: 'V, S, M (a tuning fork)' },
  ] }));
  afterAll(async () => {
    await table('off');
    await prisma.character.update({ where: { id: casterId }, data: { data: toJson(caster) } });
  });

  it('are not asked for while the rule is off, and nothing is taken', async () => {
    await table('off', 'auto');
    await carries([]);
    expect(await cast()).toMatchObject({ ok: true });
    await carries([opal]);
    expect(await cast()).toMatchObject({ ok: true });
    expect(await left()).toEqual([['Blue opal', 2]]);
  });

  it('refuse the cast in auto, a player\'s even with anyway; the GM may pass it', async () => {
    await table('costly', 'auto');
    await carries([{ ...opal, value: 100, quantity: 1 }]);
    expect(await cast()).toEqual({ ok: false, error: missing });
    expect(await cast({ anyway: true })).toEqual({ ok: false, error: missing });
    expect(await byGm()).toEqual({ ok: false, error: missing, anyway: true });
    expect(await byGm({ anyway: true })).toMatchObject({ ok: true, warning: expect.stringContaining(missing) });
    expect(await left()).toEqual([['Blue opal', 1]]);
  });

  it('ask in suggest and are said in manual, where nothing is taken', async () => {
    await carries([]);
    await table('costly', 'suggest');
    expect(await cast()).toEqual({ ok: false, error: missing, anyway: true });
    expect(await cast({ anyway: true })).toMatchObject({ ok: true, warning: expect.stringContaining(missing) });
    await table('costly', 'manual');
    expect(await cast()).toMatchObject({ ok: true, warning: expect.stringContaining(missing) });
    await carries([opal]);
    expect(await cast()).toMatchObject({ ok: true, warning: expect.stringContaining('uses up its material component') });
    expect(await left()).toEqual([['Blue opal', 2]]);
  });

  it('take a consumed material once a cast, whatever is sent again, and the row with the last one', async () => {
    await table('costly', 'auto');
    await carries([opal, { name: 'Rope' }]);
    const requestId = `opal-${runId}`;
    const first = await cast({ requestId });
    expect(first).toMatchObject({ ok: true });
    expect(await cast({ requestId })).toEqual({ ...first, repeated: true });
    expect(await left()).toEqual([['Blue opal', 1], ['Rope', undefined]]);
    expect(await cast()).toMatchObject({ ok: true });
    expect(await left()).toEqual([['Rope', undefined]]);
    expect(await cast()).toEqual({ ok: false, error: missing });
  });

  it('are taken once by two casts at the same moment where there is one', async () => {
    await table('costly', 'auto');
    await carries([{ ...opal, quantity: 1 }]);
    const payload = { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['a'], spell: { name: MEND, slotLevel: 3 } };
    const answers = await Promise.all([1, 2].map(() => emitPatiently<Ack>(alice, 'combat.request', payload)));
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await left()).toEqual([]);
  });

  it.each([['a healing', { kind: 'heal', targetTokenIds: ['a'], heal: { expression: '1d4' } }], ['an attack', { kind: 'attack', targetTokenId: 'a', roll: { expression: '1d20+5' } }]])(
    'come back where %s could not be rolled after they were taken', async (_what, over) => {
      await table('costly', 'auto');
      const request = { mapId, actorTokenId: 'pc', spell: { name: MEND, slotLevel: 3 }, ...over };
      for (const quantity of [1, 2]) {
        await carries([{ ...opal, quantity }, { name: 'Rope' }]);
        const roll = jest.spyOn(dice, 'rollForMember').mockResolvedValueOnce({ ok: false, status: 400, error: 'no dice' });
        try {
          expect(await emitPatiently<Ack>(alice, 'combat.request', request)).toMatchObject({ ok: false, error: expect.stringContaining('could not be rolled') });
          expect(roll).toHaveBeenCalledTimes(1);
        } finally {
          roll.mockRestore();
        }
        expect((await left()).sort()).toEqual([['Blue opal', quantity], ['Rope', undefined]]);
      }
    });

  it('without a price are asked for by "all" alone, and a pouch stands in; not for a cast from an item, a spell gone on with, or by a creature without a sheet', async () => {
    await carries([]);
    const hum = { spell: { name: HUM, slotLevel: 1 } };
    await table('costly', 'auto');
    expect(await cast(hum)).toMatchObject({ ok: true });
    await table('all', 'auto');
    expect(await cast(hum)).toMatchObject({ ok: false, error: expect.stringContaining('a tuning fork') });
    expect(await cast({ ...hum, castFrom: 'scroll' })).toMatchObject({ ok: true });
    expect(await cast({ ...hum, goesOn: {} })).toMatchObject({ ok: true });
    expect(await byGm({ ...hum, actorTokenId: 'b' })).toMatchObject({ ok: true });
    await carries([{ name: 'Component pouch' }]);
    expect(await cast(hum)).toMatchObject({ ok: true });
    expect(await cast()).toMatchObject({ ok: false });
  });
});
