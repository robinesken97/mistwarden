// Added for Mistwarden on 2026-12-20.
/**
 * The copy of its creature a form keeps on the sheet (`hp.form.creature`, services/transform.ts): only what the form's
 * page, its values and its defenses read (rules/transform.ts formCreatureCopy), never the rest of the library row (its
 * notes, its picture, a key the rules do not know), whoever reads it and by whatever path: the start answer,
 * `character.form.view`, the sheet's REST read (which an export writes as it is), the update event and a copy. Only
 * the server writes it: a created or imported sheet, a copy and a template bring no form along, and a save keeps the
 * stored one. A backup restored goes through the same pick-list (trimStoredFormCopies). An older form without a copy
 * reads as before.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { trimStoredFormCopies } from '../../services/transform';

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `formcopy-${name}-${runId}@test.mistwarden.local`;
type Who = 'gm' | 'owner' | 'member' | 'spec';
const WHO: Who[] = ['gm', 'owner', 'member', 'spec'];
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const updates: Record<Who, unknown[]> = { gm: [], owner: [], member: [], spec: [] };
let server: WsTestServer;
let campaignId: string;
let druid: string;
let creatureId: string;

/** Text of the library row no copy may hold: the DM's notes, a key the rules do not read, the picture's address. */
const NOTE = `Lair under the mill ${runId}`;
const UNKNOWN = `unknownKey${runId}`;
const PICTURE = `/api/assets/tokens/${randomUUID()}`;
/** The stat block keys a copy may hold: what formPrinted, formView and the defenses read. */
const PICKED = [
  'ac', 'armorDescription', 'hpMax', 'hitDice', 'speed', 'abilities', 'savingThrows', 'skills', 'damageVulnerabilities', 'damageResistances',
  'damageImmunities', 'conditionImmunities', 'senses', 'languages', 'challengeRating', 'xp', 'creatureType', 'alignment', 'traits', 'actions',
  'bonusActions', 'reactions', 'legendaryActions', 'legendaryDescription',
];

/** A creature with every field of a stat block filled, and more the library may hold. */
const fullBlock = () => ({
  ac: 14, armorDescription: 'natural armor', hpMax: 30, hitDice: '4d10+8', speed: '40 ft., climb 30 ft.',
  abilities: { str: 16, dex: 12, con: 15, int: 3, wis: 12, cha: 7 }, savingThrows: { con: 4 }, skills: { perception: 3 },
  proficiencies: { saves: { con: 'proficient' } }, damageVulnerabilities: 'fire', damageResistances: 'cold', damageImmunities: 'poison',
  conditionImmunities: 'poisoned', senses: 'darkvision 60 ft., passive Perception 13', languages: '—', challengeRating: '1', xp: 200,
  level: 3, attributeModifiers: { str: 3, dex: 1, con: 2, int: -4, wis: 1, cha: -2 },
  traits: [{ name: 'Keen Smell', description: 'Advantage on Wisdom (Perception) checks that rely on smell.' }],
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) piercing damage.' }],
  bonusActions: [{ name: 'Dash', description: 'It moves.' }], reactions: [{ name: 'Snap', description: 'It snaps.' }],
  legendaryActions: [{ name: 'Lunge', description: 'It lunges.' }], legendaryDescription: 'It can take 1 legendary action.',
  lairActions: [{ name: 'Mud', description: NOTE }], regionalEffects: [{ name: 'Fog', description: NOTE }],
  creatureType: 'Large beast', alignment: 'unaligned', gameSystem: 'FIFTH_EDITION', notes: NOTE, imageUrl: PICTURE, [UNKNOWN]: NOTE,
});

const druidSheet = () => toJson({
  characterName: 'Fern', class: 'Druid', level: 8, race: 'Human', proficiencyBonus: 3, classes: [{ name: 'Druid', level: 8 }],
  stats: {
    strength: { score: 8, modifier: -1 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 13, modifier: 1 },
    intelligence: { score: 12, modifier: 1 }, wisdom: { score: 16, modifier: 3 }, charisma: { score: 10, modifier: 0 },
  },
  hp: { current: 50, maximum: 50, temporary: 0 },
});

type Answer = { ok: boolean; error?: string; form?: Record<string, unknown> | null; view?: Record<string, unknown> | null; picture?: string | null };
const ask = (who: Who, event: string, payload: unknown) => new Promise<Answer>((resolve) => { sockets[who].emit(event, payload, resolve); });
const stored = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { form?: Record<string, unknown> & { creature?: Record<string, unknown> } } };

/** A copy as it may be: three fields, its stat block only the picked keys, nothing of the row's notes, unknown keys or picture. */
function expectPicked(copy: unknown) {
  expect(copy).toBeDefined();
  const c = copy as Record<string, unknown>;
  expect(Object.keys(c).sort()).toEqual(['challengeRating', 'creatureType', 'statBlock']);
  const keys = Object.keys(c.statBlock as Record<string, unknown>);
  expect(keys.filter((k) => !PICKED.includes(k))).toEqual([]);
  expect(keys.sort()).toEqual([...PICKED].sort());
}
const expectClean = (value: unknown) => {
  const text = JSON.stringify(value);
  for (const t of [NOTE, UNKNOWN, PICTURE]) expect({ t, found: text.includes(t) }).toEqual({ t, found: false });
};

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Copy ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Form copy ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  druid = (await prisma.character.create({ data: { userId: ids.owner, campaignId, name: 'Fern', gameSystem: 'FIFTH_EDITION', npc: false, data: druidSheet() } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
    { userId: ids.owner, campaignId, role: 'PLAYER', characterIds: [druid] },
    { userId: ids.member, campaignId, role: 'PLAYER', characterIds: [] },
    { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  creatureId = (await prisma.creatureTemplate.create({ data: {
    name: `Mire Bear ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1', creatureType: 'Large beast', imageUrl: PICTURE,
    size: { width: 2, height: 2 }, statBlock: fullBlock(),
  } })).id;
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].on('character.updated', (payload: unknown) => updates[who].push(payload));
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { OR: [{ campaignId }, { userId: { in: Object.values(ids) } }] } });
  await prisma.characterTemplate.deleteMany({ where: { createdById: { in: Object.values(ids) } } });
  await prisma.creatureTemplate.deleteMany({ where: { id: creatureId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('the copy of its creature a form keeps', () => {
  let started: Answer;
  beforeAll(async () => {
    started = await ask('gm', 'character.form.start', { characterId: druid, creatureId, source: { kind: 'spell', name: 'Polymorph' } });
    expect(started).toMatchObject({ ok: true });
    const deadline = Date.now() + 5000;
    while (WHO.some((who) => updates[who].length === 0) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  });

  it('is stored with the picked keys alone: no notes, no unknown key, no picture', async () => {
    const form = (await stored(druid)).hp.form!;
    expectPicked(form.creature);
    expectClean(form);
  });

  it('is in no start answer: the form returned leaves it out', () => {
    expect(started.form).not.toHaveProperty('creature');
    expectClean(started);
  });

  it.each(WHO)('reaches %s by character.form.view without the copy, and through the REST read and the update event only picked', async (who) => {
    const page = await ask(who, 'character.form.view', { characterId: druid });
    expect(page).toMatchObject({ ok: true, form: { name: `Mire Bear ${runId}` } });
    expect(page.form).not.toHaveProperty('creature');
    // The picture names no asset of the instance: nobody is served it.
    expect(page.picture).toBeNull();
    expect((page.view as { printed: object }).printed).not.toHaveProperty('notes');
    expectClean(page);

    const res = await agents[who].get(`/api/characters/${druid}`);
    expect(res.status).toBe(200);
    expectPicked(res.body.character.data.hp.form.creature);
    expectClean(res.body);

    expect(updates[who].length).toBeGreaterThan(0);
    for (const update of updates[who]) expectClean(update);
  });

  it('a copy of the character brings no form along', async () => {
    const res = await agents.owner.post(`/api/characters/${druid}/copy`);
    expect(res.status).toBe(201);
    expect(res.body.character.data.hp).toEqual({ current: 50, maximum: 50, temporary: 0 });
  });

  it('a created or imported sheet that brings a form along is stored without it', async () => {
    const exported = (await agents.owner.get(`/api/characters/${druid}`)).body.character.data;
    expect(exported.hp.form).toBeDefined();
    for (const [name, data] of [['Imported', exported], ['Created', { ...exported, hp: { current: 9, maximum: 9, temporary: 0, form: { ...exported.hp.form, creature: { statBlock: fullBlock() } } } }]] as const) {
      const res = await agents.owner.post('/api/characters').send({ name, gameSystem: 'FIFTH_EDITION', data });
      expect({ name, status: res.status }).toEqual({ name, status: 201 });
      const created = await stored(res.body.character.id);
      expect(created.hp).not.toHaveProperty('form');
    }
  });

  it('a template brings no form along', async () => {
    const exported = (await agents.owner.get(`/api/characters/${druid}`)).body.character.data;
    const res = await agents.owner.post('/api/character-templates').send({ name: `Fern template ${runId}`, gameSystem: 'FIFTH_EDITION', data: exported });
    expect(res.status).toBe(201);
    const template = await prisma.characterTemplate.findUniqueOrThrow({ where: { id: res.body.id } });
    expect((template.data as { hp?: Record<string, unknown> }).hp).not.toHaveProperty('form');
  });

  it('a save of the sheet keeps the stored form and copy, whatever it sends', async () => {
    const before = (await stored(druid)).hp.form;
    const sent = (await agents.owner.get(`/api/characters/${druid}`)).body.character.data;
    sent.hp.form = { ...sent.hp.form, current: 1, creature: { challengeRating: '30', creatureType: 'dragon', statBlock: { notes: NOTE } } };
    expect((await agents.owner.put(`/api/characters/${druid}`).send({ data: sent })).status).toBe(200);
    expect((await stored(druid)).hp.form).toEqual(before);
  });

  it('a backup restored keeps a stored copy through the same pick-list', async () => {
    const form = (await stored(druid)).hp.form!;
    const sheet = await stored(druid);
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, hp: { ...sheet.hp, form: { ...form, creature: { ...form.creature, imageUrl: PICTURE, statBlock: fullBlock() } } } }) } });
    expect(JSON.stringify(await stored(druid))).toContain(NOTE);
    await trimStoredFormCopies(prisma);
    const after = (await stored(druid)).hp.form!;
    expectPicked(after.creature);
    expectClean(after);
    expect({ ...after, creature: undefined }).toEqual({ ...form, creature: undefined });
  });
});

describe('an older form, stored before it kept a copy', () => {
  it('reads its creature from the library, and with the creature deleted has no page, as before', async () => {
    await ask('gm', 'character.form.revert', { characterId: druid });
    const gone = await prisma.creatureTemplate.create({ data: {
      name: `Old Wolf ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1/4', creatureType: 'Medium beast', size: { width: 1, height: 1 },
      statBlock: { ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } },
    } });
    const sheet = await stored(druid);
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, hp: { ...sheet.hp, form: {
      creatureId: gone.id, name: `Old Wolf ${runId}`, current: 11, maximum: 11, source: { kind: 'spell', name: 'Polymorph' }, mind: 'form', looks: [],
    } } }) } });
    expect(await ask('owner', 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, view: { ac: 13 } });
    await prisma.creatureTemplate.delete({ where: { id: gone.id } });
    expect(await ask('owner', 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, form: { current: 11 }, view: null });
    expect(await ask('owner', 'character.form.revert', { characterId: druid })).toEqual({ ok: true });
    expect((await stored(druid)).hp).not.toHaveProperty('form');
  });
});
