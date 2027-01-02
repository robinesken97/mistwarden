// Added for Mistwarden on 2026-12-18.
/**
 * GET and POST /api/characters/:id/choices (services/characterChoices.ts): who
 * may (the owner, the campaign's GM; another player and a spectator are told
 * it is not there), the list with its open picks and the level-up's step, a
 * pick written with its entry, a refusal that writes nothing, an instance's
 * own option (a FeatureMapping row), a swap, and a cantrip learned through
 * Pact of the Tome (a library spell by id).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { GameSystem } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { getBlankTemplate } from '../../utils/character-templates';
import { toJson } from '../../utils/prisma-json';

const app = createTestApp();
const blank = () => getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>;
const INVOCATIONS = 'class:warlock:eldritch invocations';

const warlockSheet = () => ({
  ...blank(),
  characterName: 'Mora',
  classes: [{ name: 'Warlock', level: 4 }],
  level: 4,
  spellcasting: { ...(blank().spellcasting as object), cantrips: ['Eldritch Blast'] },
  featuresAndTraits: [{ name: 'Eldritch Invocations', description: '' }],
});

type Who = { id: string; agent: request.Agent };
const users: string[] = [];
const campaigns: string[] = [];
let gm: Who;
let owner: Who;
let otherPlayer: Who;
let spectator: Who;
let warlockId: string;
const spellIds: string[] = [];
// Invented, as an instance's own data would be: never a book's name in the repository.
const ROW = { kind: 'class', owner: '*', name: 'testing glyph' };

async function signedIn(displayName: string): Promise<Who> {
  const user = await createTestUser({ displayName });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const list = (who: Who, query = '') => who.agent.get(`/api/characters/${warlockId}/choices${query}`);
const change = (who: Who, body: object) => who.agent.post(`/api/characters/${warlockId}/choices`).send(body);
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: warlockId } })).data as Record<string, unknown>;

beforeAll(async () => {
  [gm, owner, otherPlayer, spectator] = [await signedIn('Choice DM'), await signedIn('Choice owner'), await signedIn('Choice other'), await signedIn('Choice watcher')];
  const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
  campaigns.push(campaign.id);
  warlockId = (await prisma.character.create({ data: { userId: owner.id, campaignId: campaign.id, name: 'Mora', gameSystem: 'FIFTH_EDITION', data: toJson(warlockSheet()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId: campaign.id, role: 'GM', characterIds: [] },
      { userId: owner.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [warlockId] },
      { userId: otherPlayer.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [] },
      { userId: spectator.id, campaignId: campaign.id, role: 'SPECTATOR', characterIds: [] },
    ],
  });
});

beforeEach(async () => {
  await prisma.character.update({ where: { id: warlockId }, data: { data: toJson(warlockSheet()) } });
  await prisma.featureMapping.deleteMany({ where: ROW });
});

afterAll(async () => {
  await prisma.featureMapping.deleteMany({ where: ROW });
  await prisma.featureMapping.deleteMany({ where: { kind: 'class', owner: 'warlock', name: 'eldritch invocations' } });
  await prisma.spellTemplate.deleteMany({ where: { id: { in: spellIds } } });
  await prisma.character.deleteMany({ where: { id: warlockId } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('who may', () => {
  it('turns away another player, a spectator and a caller not signed in', async () => {
    expect((await list(otherPlayer)).status).toBe(404);
    expect((await list(spectator)).status).toBe(404);
    expect((await change(otherPlayer, { action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' })).status).toBe(404);
    expect((await change(spectator, { action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' })).status).toBe(404);
    expect((await request(app).get(`/api/characters/${warlockId}/choices`)).status).toBe(401);
    expect(await stored()).not.toHaveProperty('choices');
  });

  it('lets the GM pick', async () => {
    expect((await change(gm, { action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' })).status).toBe(200);
  });
});

describe('the list', () => {
  it('the open choices, and what the next level opens', async () => {
    const res = await list(owner, '?class=Warlock&level=5');
    expect(res.status).toBe(200);
    expect(res.body.choices.map((c: { feature: string; open: number }) => [c.feature, c.open])).toEqual([[INVOCATIONS, 2], ['class:warlock:pact boon', 1]]);
    expect(res.body.levelUp).toEqual([expect.objectContaining({ feature: INVOCATIONS, gained: 1, open: 3, swapOffered: false })]);
  });

  it('refuses a class without a level', async () => {
    expect((await list(owner, '?class=Warlock')).status).toBe(400);
  });
});

describe('a change', () => {
  it('a pick is stored with its entry; a refusal writes nothing', async () => {
    const res = await change(owner, { action: 'pick', feature: INVOCATIONS, option: 'Agonizing Blast' });
    expect(res.status).toBe(200);
    expect(res.body.choice).toMatchObject({ feature: INVOCATIONS, open: 1, picked: [{ option: 'agonizing blast', name: 'Agonizing Blast' }] });
    const data = await stored();
    expect(data.choices).toEqual([{ feature: INVOCATIONS, option: 'agonizing blast', level: 4 }]);
    expect((data.featuresAndTraits as Array<{ name: string }>).map((e) => e.name)).toEqual(['Eldritch Invocations', 'Agonizing Blast']);
    expect(res.body.character.data.choices).toEqual(data.choices);

    const refused = await change(owner, { action: 'pick', feature: INVOCATIONS, option: 'Agonizing Blast' });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe('Agonizing Blast is picked already.');
    expect(await stored()).toEqual(data);
  });

  it('takes a pick back, its entry with it, and drops the empty list', async () => {
    expect((await change(owner, { action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' })).status).toBe(200);
    expect((await change(owner, { action: 'unpick', feature: INVOCATIONS, option: 'Beast Speech' })).status).toBe(200);
    const data = await stored();
    expect(data).not.toHaveProperty('choices');
    expect(data.featuresAndTraits).toEqual(warlockSheet().featuresAndTraits);
  });

  it('a swap only once a level is gained, and once at that level', async () => {
    await change(owner, { action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' });
    await change(owner, { action: 'pick', feature: INVOCATIONS, option: 'Eldritch Sight' });
    // Called directly at the level both were picked at: refused, whatever the client shows.
    const sameLevel = await change(owner, { action: 'swap', feature: INVOCATIONS, out: 'Beast Speech', option: 'Misty Visions' });
    expect([sameLevel.status, sameLevel.body.message]).toEqual([400, 'Eldritch Invocations: none known from before level 4 to replace.']);
    expect((await list(owner)).body.choices[0]).toMatchObject({ feature: INVOCATIONS, swapOpen: false });
    // A level gained (warlock 5): now one, and only one.
    await prisma.character.update({ where: { id: warlockId }, data: { data: toJson({ ...(await stored()), classes: [{ name: 'Warlock', level: 5 }], level: 5 }) } });
    expect((await list(owner)).body.choices[0]).toMatchObject({ feature: INVOCATIONS, swapOpen: true });
    expect((await change(owner, { action: 'swap', feature: INVOCATIONS, out: 'Beast Speech', option: 'Misty Visions' })).status).toBe(200);
    const again = await change(owner, { action: 'swap', feature: INVOCATIONS, out: 'Eldritch Sight', option: 'Armor of Shadows' });
    expect(again.status).toBe(400);
    expect(((await stored()).choices as Array<{ option: string }>).map((p) => p.option)).toEqual(['eldritch sight', 'misty visions']);
  });

  it("an instance's own option added to an SRD list, its effects copied onto the entry", async () => {
    await prisma.featureMapping.create({ data: { ...ROW, mapping: toJson({ effects: [{ name: 'Testing Glyph', source: { kind: 'feature', name: 'Testing Glyph' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }] }) } });
    await prisma.featureMapping.upsert({
      where: { kind_owner_name: { kind: 'class', owner: 'warlock', name: 'eldritch invocations' } },
      create: { kind: 'class', owner: 'warlock', name: 'eldritch invocations', mapping: toJson({ choice: { name: 'x', count: 1, options: [{ name: 'Testing Glyph' }], extend: true } }) },
      update: {},
    });
    const res = await change(owner, { action: 'pick', feature: INVOCATIONS, option: 'Testing Glyph' });
    expect(res.status).toBe(200);
    expect((await stored()).featuresAndTraits).toEqual([
      { name: 'Eldritch Invocations', description: '' },
      expect.objectContaining({ name: 'Testing Glyph', effects: [expect.objectContaining({ name: 'Testing Glyph' })], blocksMode: { effects: 'computed' } }),
    ]);
  });

  it("Pact of the Tome: a campaign's cantrip by id lands in the cantrips and on the pick; a spell above a cantrip and another campaign's are refused", async () => {
    const campaignId = (await prisma.character.findUniqueOrThrow({ where: { id: warlockId } })).campaignId!;
    const elsewhere = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
    campaigns.push(elsewhere.id);
    // Invented names, the campaign's own spells.
    const [glint, bolt, foreign] = await Promise.all([
      prisma.spellTemplate.create({ data: { name: 'Testing Glint', level: 0, campaignId, classes: ['Wizard'] } }),
      prisma.spellTemplate.create({ data: { name: 'Testing Bolt', level: 1, campaignId, classes: ['Wizard'] } }),
      prisma.spellTemplate.create({ data: { name: 'Testing Spark', level: 0, campaignId: elsewhere.id, classes: ['Wizard'] } }),
    ]);
    spellIds.push(glint.id, bolt.id, foreign.id);
    await prisma.character.update({ where: { id: warlockId }, data: { data: toJson({ ...warlockSheet(), classes: [{ name: 'Warlock', level: 3 }], level: 3 }) } });
    const pact = 'class:warlock:pact boon';
    const picked = await change(owner, { action: 'pick', feature: pact, option: 'Pact of the Tome' });
    expect(picked.body.learn).toEqual({ pick: { count: 3, level: 0 } });

    const learned = await change(owner, { action: 'learn', feature: pact, option: 'Pact of the Tome', spellId: glint.id });
    expect(learned.status).toBe(200);
    expect(learned.body.choice.picked[0].learn).toEqual({ count: 3, level: 0, spells: ['Testing Glint'], open: 2 });
    const data = await stored();
    expect(data.spellcasting).toMatchObject({ cantrips: ['Eldritch Blast'], spells: [{ level: 0, name: 'Testing Glint', librarySpellId: glint.id, fromChoice: { feature: pact, option: 'pact of the tome' } }] });

    const above = await change(owner, { action: 'learn', feature: pact, option: 'Pact of the Tome', spellId: bolt.id });
    expect([above.status, above.body.message]).toEqual([400, 'Testing Bolt is not a cantrip.']);
    const other = await change(owner, { action: 'learn', feature: pact, option: 'Pact of the Tome', spellId: foreign.id });
    expect([other.status, other.body.message]).toEqual([400, 'That spell is not in the library.']);
    expect(await stored()).toEqual(data);

    expect((await change(owner, { action: 'forget', feature: pact, option: 'Pact of the Tome', spell: 'Testing Glint' })).status).toBe(200);
    expect((await stored()).spellcasting).toMatchObject({ cantrips: ['Eldritch Blast'], spells: [] });

    // The GM may learn one for the character too.
    const byGm = await change(gm, { action: 'learn', feature: pact, option: 'Pact of the Tome', spellId: glint.id });
    expect(byGm.status).toBe(200);
    expect(byGm.body.choice.picked[0].learn.spells).toEqual(['Testing Glint']);
  });

  it("Pact of the Tome: a spell of a source the campaign does not list is refused, as the player's library leaves it out", async () => {
    const campaignId = (await prisma.character.findUniqueOrThrow({ where: { id: warlockId } })).campaignId!;
    const tag = 'custom:testing-hidden-book';
    await prisma.librarySource.upsert({ where: { tag }, create: { tag, edition: '2014' }, update: {} });
    await prisma.campaignSource.create({ data: { campaignId, tag, allowed: false } });
    // Invented: an instance spell (campaignId null) of that source.
    const hidden = await prisma.spellTemplate.create({ data: { name: 'Testing Veiled Spark', level: 0, source: tag, classes: ['Wizard'] } });
    spellIds.push(hidden.id);
    try {
      await prisma.character.update({ where: { id: warlockId }, data: { data: toJson({ ...warlockSheet(), classes: [{ name: 'Warlock', level: 3 }], level: 3 }) } });
      const pact = 'class:warlock:pact boon';
      expect((await change(owner, { action: 'pick', feature: pact, option: 'Pact of the Tome' })).status).toBe(200);
      const before = await stored();
      for (const who of [owner, gm]) {
        const res = await change(who, { action: 'learn', feature: pact, option: 'Pact of the Tome', spellId: hidden.id });
        expect([res.status, res.body.message]).toEqual([400, 'That spell is not in the library.']);
      }
      expect(await stored()).toEqual(before);
    } finally {
      await prisma.librarySource.delete({ where: { tag } });
    }
  });

  it('refuses a malformed request', async () => {
    expect((await change(owner, { action: 'swap', feature: INVOCATIONS, option: 'Beast Speech' })).status).toBe(400);
    expect((await change(owner, { action: 'pick', feature: 'class:fighter:fighting style', option: 'Archery' })).status).toBe(400);
  });
});

describe("a picker's whole draft in one request (`changes`)", () => {
  const PACT = 'class:warlock:pact boon';
  const atLevel = async (level: number, extra: object = {}) => prisma.character.update({ where: { id: warlockId }, data: { data: toJson({ ...warlockSheet(), ...extra, classes: [{ name: 'Warlock', level }], level }) } });
  const all = (who: Who, changes: object[]) => change(who, { changes });

  it('takes one back and picks others, in order, and answers the choice as it then stands', async () => {
    await all(owner, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }, { action: 'pick', feature: INVOCATIONS, option: 'Eldritch Sight' }]);
    const res = await all(owner, [{ action: 'unpick', feature: INVOCATIONS, option: 'Beast Speech' }, { action: 'pick', feature: INVOCATIONS, option: 'Misty Visions' }]);
    expect(res.status).toBe(200);
    expect(res.body.choice).toMatchObject({ feature: INVOCATIONS, open: 0, picked: [{ name: 'Eldritch Sight' }, { name: 'Misty Visions' }] });
    expect(((await stored()).choices as Array<{ option: string }>).map((p) => p.option)).toEqual(['eldritch sight', 'misty visions']);
  });

  it('one refusal writes nothing of the list: the good picks before it neither', async () => {
    const before = await stored();
    const res = await all(owner, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }, { action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }]);
    expect([res.status, res.body.message]).toEqual([400, 'Beast Speech is picked already.']);
    expect(await stored()).toEqual(before);
  });

  it('a pick past the count and one without its prerequisite are written, and the choice says both', async () => {
    const res = await all(owner, ['Beast Speech', 'Eldritch Sight', 'Mire the Mind'].map((option) => ({ action: 'pick', feature: INVOCATIONS, option })));
    expect(res.status).toBe(200);
    expect(res.body.choice).toMatchObject({ count: 2, over: 1, picked: [{ name: 'Beast Speech' }, { name: 'Eldritch Sight' }, { name: 'Mire the Mind', unmet: ['level 5'] }] });
  });

  it('the same list sent twice (a lost answer) doubles nothing', async () => {
    const list = [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }, { action: 'pick', feature: INVOCATIONS, option: 'Eldritch Sight' }];
    expect((await all(owner, list)).status).toBe(200);
    const once = await stored();
    expect((await all(owner, list)).status).toBe(400);
    expect(await stored()).toEqual(once);
  });

  it('two swaps in one list are refused as two requests are: one per class level, nothing written', async () => {
    await all(owner, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }, { action: 'pick', feature: INVOCATIONS, option: 'Eldritch Sight' }]);
    await prisma.character.update({ where: { id: warlockId }, data: { data: toJson({ ...(await stored()), classes: [{ name: 'Warlock', level: 5 }], level: 5 }) } });
    const before = await stored();
    const twice = await all(owner, [
      { action: 'swap', feature: INVOCATIONS, out: 'Beast Speech', option: 'Misty Visions' },
      { action: 'swap', feature: INVOCATIONS, out: 'Eldritch Sight', option: 'Armor of Shadows' },
    ]);
    expect([twice.status, twice.body.message]).toEqual([400, 'Eldritch Invocations: one replaced already at level 5.']);
    expect(await stored()).toEqual(before);
    // One swap with the pick the level opened: both, in one request.
    const res = await all(owner, [{ action: 'swap', feature: INVOCATIONS, out: 'Beast Speech', option: 'Misty Visions' }, { action: 'pick', feature: INVOCATIONS, option: 'Armor of Shadows' }]);
    expect(res.status).toBe(200);
    expect(res.body.choice).toMatchObject({ open: 0, swapOpen: false });
  });

  it('Pact of the Tome with its cantrips in one request; one cantrip refused and the boon is not written either', async () => {
    await atLevel(3);
    const campaignId = (await prisma.character.findUniqueOrThrow({ where: { id: warlockId } })).campaignId!;
    const [ember, rune, storm] = await Promise.all([['Testing Ember', 0], ['Testing Rune', 0], ['Testing Storm', 1]].map(([name, level]) => prisma.spellTemplate.create({ data: { name: name as string, level: level as number, campaignId, classes: ['Wizard'] } })));
    spellIds.push(ember.id, rune.id, storm.id);
    const pact = { feature: PACT, option: 'Pact of the Tome' };
    // The list says beforehand what the option teaches.
    const options = (await list(owner)).body.choices.find((c: { feature: string }) => c.feature === PACT).options;
    expect(options.map((o: { name: string; learn?: object }) => [o.name, o.learn])).toEqual([['Pact of the Chain', undefined], ['Pact of the Blade', undefined], ['Pact of the Tome', { count: 3, level: 0 }]]);

    const before = await stored();
    const refused = await all(owner, [{ action: 'pick', ...pact }, { action: 'learn', ...pact, spellId: ember.id }, { action: 'learn', ...pact, spellId: storm.id }]);
    expect([refused.status, refused.body.message]).toEqual([400, 'Testing Storm is not a cantrip.']);
    expect(await stored()).toEqual(before);

    const res = await all(owner, [{ action: 'pick', ...pact }, { action: 'learn', ...pact, spellId: ember.id }, { action: 'learn', ...pact, spellId: rune.id }]);
    expect(res.status).toBe(200);
    expect(res.body.choice.picked[0].learn).toEqual({ count: 3, level: 0, spells: ['Testing Ember', 'Testing Rune'], open: 1 });
  });

  it('refuses an empty list, a list over two choices, and turns the others away as ever', async () => {
    await atLevel(3);
    expect((await all(owner, [])).status).toBe(400);
    expect((await all(owner, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }, { action: 'pick', feature: PACT, option: 'Pact of the Blade' }])).status).toBe(400);
    expect((await all(otherPlayer, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }])).status).toBe(404);
    expect((await all(spectator, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }])).status).toBe(404);
    expect(await stored()).not.toHaveProperty('choices');
    expect((await all(gm, [{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }])).status).toBe(200);
  });
});

describe('choices saved with a level-up or a new character (`choiceChanges`)', () => {
  /** Warlock 4 to 5 as the assistant sends it: the sheet with its entry, the picks apart. */
  const levelUp = () => ({
    ...warlockSheet(),
    classes: [{ name: 'Warlock', level: 5 }],
    level: 5,
    levelUps: [{ at: '2026-01-01T00:00:00.000Z', className: 'Warlock', classLevel: 5, level: 5, hpGain: 0, changes: [{ path: 'level', before: 4, after: 5 }, { path: 'classes.0.level', before: 4, after: 5 }] }],
  });
  const save = (who: Who, choiceChanges: object[], data: object = levelUp()) => who.agent.put(`/api/characters/${warlockId}`).send({ data, choiceChanges });
  const pick = (option: string) => ({ action: 'pick', feature: INVOCATIONS, option });

  it('writes them with the level-up, held to its level, and into its entry so that Undo takes them back', async () => {
    // Mire the Mind needs level 5: the new one.
    const res = await save(owner, [pick('Mire the Mind')]);
    expect([res.status, res.body.message]).toEqual([200, expect.anything()]);
    const data = await stored() as { choices: unknown; levelUps: Array<{ changes: Array<{ path: string }> }> };
    expect(data.choices).toEqual([{ feature: INVOCATIONS, option: 'mire the mind', level: 5 }]);
    expect(data.levelUps[0].changes.map((c) => c.path)).toEqual(expect.arrayContaining(['level', 'choices', 'featuresAndTraits']));
  });

  it('one refused pick refuses the whole save', async () => {
    const res = await save(owner, [pick('Beast Speech'), pick('Test Invocation')]);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/^Test Invocation is not an option of/);
    expect(await stored()).toEqual(warlockSheet());
  });

  it('is refused without a level-up, and for a spectator', async () => {
    expect((await save(owner, [pick('Beast Speech')], warlockSheet())).status).toBe(400);
    expect((await save(spectator, [pick('Beast Speech')])).status).toBe(403);
    expect(await stored()).toEqual(warlockSheet());
  });

  it('never writes them into the entry of the level before', async () => {
    // A level more without an entry of its own, on a sheet that has one already.
    await prisma.character.update({ where: { id: warlockId }, data: { data: levelUp() } });
    const sixth = { ...levelUp(), classes: [{ name: 'Warlock', level: 6 }], level: 6 };
    const res = await save(owner, [pick('Beast Speech')], sixth);
    expect([res.status, res.body.message]).toEqual([400, 'Choices are saved with a level-up, or through the choices route.']);
    expect(await stored()).toEqual(levelUp());
  });

  it("makes a new character's picks, or refuses the character", async () => {
    const create = (option: string) => owner.agent.post('/api/characters').send({ name: 'New Mora', gameSystem: 'FIFTH_EDITION', data: warlockSheet(), choiceChanges: [pick(option)] });
    expect((await create('Test Invocation')).status).toBe(400);
    const res = await create('Beast Speech');
    expect(res.status).toBe(201);
    expect(res.body.character.data.choices).toEqual([{ feature: INVOCATIONS, option: 'beast speech', level: 4 }]);
    await prisma.character.delete({ where: { id: res.body.character.id } });
  });
});
