// Added for Mistwarden on 2027-01-01.
/**
 * What a 5E sheet's ability scores are made of (utils/scoreParts.ts) where a sheet is saved: a player in a campaign changes the
 * base, a bonus they change is put back and the answer says so; the DM, and an owner outside a campaign, change all. A level gained
 * brings its increases and one undone takes them along. Created, copied, made a template and joining a campaign, a sheet
 * keeps its parts as they are.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import type { ScoreBonus } from '../../utils/rules/scoreParts';

type Sheet = Record<string, unknown> & { level: number; stats: Record<string, { score: number; modifier: number }>; scoreParts?: Record<string, { base: number; bonuses: ScoreBonus[] }>; levelUps?: unknown[] };
type Agent = ReturnType<typeof request.agent>;

const app = createTestApp();
let gm: Agent;
let player: Agent;
let gmId: string;
let playerId: string;
let campaignId: string;
let id: string;

const ELF: ScoreBonus = { kind: 'race', source: 'High Elf', what: 'Ability Score Increase', amount: 2 };
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = (over: Record<string, unknown> = {}): Sheet => {
  const blank = getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Sheet;
  return { ...blank, characterName: 'Elowen', level: 3, stats: { ...blank.stats, intelligence: score(17) }, scoreParts: { intelligence: { base: 15, bonuses: [ELF] } }, ...over } as Sheet;
};
const withInt = (total: number, base: number, bonuses: ScoreBonus[], over: Record<string, unknown> = {}) => sheet({ stats: { ...sheet().stats, intelligence: score(total) }, scoreParts: { intelligence: { base, bonuses } }, ...over });
const stored = async (of = id) => (await prisma.character.findUniqueOrThrow({ where: { id: of } })).data as unknown as Sheet;
const put = (who: Agent, data: unknown, extra: object = {}, of = id) => who.put(`/api/characters/${of}`).send({ data, ...extra });
const int = (s: Sheet) => [s.stats.intelligence.score, s.scoreParts?.intelligence];

const IMPROVED: ScoreBonus = { kind: 'improvement', source: 'Wizard 4', what: 'Ability Score Improvement', amount: 2, level: 4 };
/** The sheet with level 4 taken, as the level-up writes it. */
const levelled = (bonus: ScoreBonus = IMPROVED) => withInt(17 + bonus.amount, 15, [ELF, bonus], {
  level: 4,
  levelUps: [{ at: '2027-01-01T00:00:00.000Z', className: 'Wizard', classLevel: 4, level: 4, hpGain: 5, changes: [
    { path: 'level', before: 3, after: 4 }, { path: 'stats.intelligence.score', before: 17, after: 17 + bonus.amount },
    { path: 'scoreParts.intelligence.bonuses', added: [bonus] },
  ] }],
});

async function signedIn(displayName: string): Promise<[string, Agent]> {
  const user = await createTestUser({ displayName });
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return [user.id, agent];
}

beforeAll(async () => {
  [gmId, gm] = await signedIn('Parts DM');
  [playerId, player] = await signedIn('Parts player');
  campaignId = (await createTestCampaign(gmId, { gameSystem: GameSystem.FIFTH_EDITION })).id;
  id = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Elowen', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [id] },
  ] });
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { requireLevelUpApproval: false } });
  await prisma.character.update({ where: { id }, data: { campaignId, levelUpApproved: false, data: toJson(sheet()) } });
});

afterAll(async () => {
  await prisma.characterTemplate.deleteMany({ where: { createdById: playerId } });
  await prisma.character.deleteMany({ where: { userId: { in: [gmId, playerId] } } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

describe('a player in a campaign', () => {
  it('changes the base', async () => {
    const res = await put(player, withInt(18, 16, [ELF]));
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([18, { base: 16, bonuses: [ELF] }]);
  });

  it.each<[string, ScoreBonus[], number]>([
    ['raised', [{ ...ELF, amount: 5 }], 20], ['taken away', [], 15], ['added', [ELF, { kind: 'own', source: 'Mine', amount: 3 }], 20],
  ])('a bonus %s is put back with its total; the rest of the save stands and the answer says so', async (_how, bonuses, total) => {
    const res = await put(player, withInt(total, 15, bonuses, { backstory: 'Born in a mill.' }));
    expect(res.status).toBe(200);
    expect(res.body.scoreBonusesKept).toEqual(['intelligence']);
    const now = await stored();
    expect(int(now)).toEqual([17, { base: 15, bonuses: [ELF] }]);
    expect(now.stats.intelligence.modifier).toBe(3);
    expect(now.backstory).toBe('Born in a mill.');
  });

  it('a total that is not base plus bonuses counts, the difference as base, and the answer says so', async () => {
    const res = await put(player, withInt(19, 15, [ELF]));
    expect(res.body.scoreBonusesKept).toEqual(['intelligence']);
    expect(int(await stored())).toEqual([19, { base: 17, bonuses: [ELF] }]);
  });

  it('a save from an older page, without the field, keeps the parts', async () => {
    const { scoreParts: _gone, ...older } = sheet({ backstory: 'Older.' });
    const res = await put(player, older);
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect(await stored()).toMatchObject({ backstory: 'Older.', scoreParts: sheet().scoreParts });
    // Its changed total is a changed base.
    expect((await put(player, { ...older, stats: { ...older.stats as object, intelligence: score(16) } })).body.scoreBonusesKept).toEqual(['intelligence']);
    expect(int(await stored())).toEqual([16, { base: 14, bonuses: [ELF] }]);
  });

  it('gives a sheet without parts no bonus, and a save of one writes none', async () => {
    const { scoreParts: _gone, ...older } = sheet();
    await prisma.character.update({ where: { id }, data: { data: toJson(older) } });
    expect((await put(player, older)).status).toBe(200);
    expect(await stored()).not.toHaveProperty('scoreParts');
    expect((await put(player, sheet())).body.scoreBonusesKept).toEqual(['intelligence']);
    expect(await stored()).toMatchObject({ stats: { intelligence: score(15) } });
    expect(await stored()).not.toHaveProperty('scoreParts');
  });

  it('of two saves at once from one version one is stored, and the bonuses stand', async () => {
    const { updatedAt } = await prisma.character.findUniqueOrThrow({ where: { id } });
    const both = await Promise.all([put(player, withInt(18, 16, [ELF]), { updatedAt }), put(gm, withInt(18, 15, [{ ...ELF, amount: 3 }]), { updatedAt })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect([[18, { base: 16, bonuses: [ELF] }], [18, { base: 15, bonuses: [{ ...ELF, amount: 3 }] }]]).toContainEqual(int(await stored()));
  });

  it('a save without a version, after the DM changed a bonus, keeps the DM\'s', async () => {
    const corrected = { ...ELF, amount: 1, standard: 2 };
    expect((await put(gm, withInt(16, 15, [corrected]))).status).toBe(200);
    expect((await put(player, sheet())).body.scoreBonusesKept).toEqual(['intelligence']);
    expect(int(await stored())).toEqual([16, { base: 15, bonuses: [corrected] }]);
  });
});

describe('who may change all', () => {
  const own: ScoreBonus = { kind: 'own', source: 'Blessing', amount: 1 };
  it('the DM', async () => {
    const res = await put(gm, withInt(17, 15, [{ ...ELF, removed: true }, { ...own, amount: 2 }]));
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([17, { base: 15, bonuses: [{ ...ELF, removed: true }, { ...own, amount: 2 }] }]);
  });

  it('the owner of a character in no campaign; joining one, it brings its parts as they are', async () => {
    await prisma.character.update({ where: { id }, data: { campaignId: null } });
    expect((await put(player, withInt(18, 15, [ELF, own]))).status).toBe(200);
    expect(int(await stored())).toEqual([18, { base: 15, bonuses: [ELF, own] }]);
    expect((await player.post(`/api/characters/${id}/assign`).send({ campaignId })).status).toBe(200);
    expect(int(await stored())).toEqual([18, { base: 15, bonuses: [ELF, own] }]);
    expect((await put(player, withInt(17, 15, [ELF]))).body.scoreBonusesKept).toEqual(['intelligence']);
  });
});

describe('a player\'s level-up', () => {
  it('brings the increase it records, with approval where the campaign asks for it, and its undo takes it back', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { requireLevelUpApproval: true } });
    expect((await put(player, levelled())).body.code).toBe('LEVEL_UP_APPROVAL_REQUIRED');
    await prisma.character.update({ where: { id }, data: { levelUpApproved: true } });
    const res = await put(player, levelled());
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([19, { base: 15, bonuses: [ELF, IMPROVED] }]);
    const undone = await put(player, sheet());
    expect(undone.body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([17, { base: 15, bonuses: [ELF] }]);
  });

  it.each<[string, ScoreBonus]>([
    ['more than an improvement gives', { ...IMPROVED, amount: 3 }], ['a bonus of one\'s own', { ...IMPROVED, kind: 'own' }], ['another level\'s', { ...IMPROVED, level: 8 }],
  ])('does not bring %s', async (_what, bonus) => {
    expect((await put(player, levelled(bonus))).body.scoreBonusesKept).toEqual(['intelligence']);
    expect(await stored()).toMatchObject({ level: 4, stats: { intelligence: score(17) }, scoreParts: { intelligence: { base: 15, bonuses: [ELF] } } });
  });

  it('an entry without a level gained brings nothing', async () => {
    expect((await put(player, { ...levelled(), level: 3 })).body.scoreBonusesKept).toEqual(['intelligence']);
    expect(int(await stored())).toEqual([17, { base: 15, bonuses: [ELF] }]);
  });
});

describe('what a level-up entry may say', () => {
  const entryWith = (added: unknown[], over: object = {}) => ({ at: '2027-01-01T00:00:00.000Z', className: 'Wizard', classLevel: 4, level: 4, hpGain: 5, changes: [{ path: 'scoreParts.intelligence.bonuses', added }], ...over });

  it.each<[string, unknown]>([
    ['no number', { ...IMPROVED, amount: 'two' }], ['a part of a point', { ...IMPROVED, amount: 1.5 }], ['no source', { ...IMPROVED, source: '' }], ['a kind there is none of', { ...IMPROVED, kind: 'wish' }], ['nothing', null], ['text', 'a bonus'],
  ])('a recorded increase with %s is left out, and the stored sheet can be saved again', async (_what, bonus) => {
    expect((await put(player, sheet({ level: 4, levelUps: [entryWith([bonus])] }))).status).toBe(200);
    expect(int(await stored())).toEqual([17, { base: 15, bonuses: [ELF] }]);
    expect((await put(player, await stored())).status).toBe(200);
  });

  it('keys a bonus does not have are not stored', async () => {
    const extra = { ...IMPROVED, note: 'x'.repeat(50) };
    expect((await put(player, withInt(19, 15, [ELF, IMPROVED], { level: 4, levelUps: [entryWith([extra])] }))).body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([19, { base: 15, bonuses: [ELF, IMPROVED] }]);
  });

  it('a bonus the DM set never goes with a level taken back, nor one of a level never reached', async () => {
    const blessing: ScoreBonus = { kind: 'own', source: 'Blessing', amount: 1 };
    const later = { ...IMPROVED, source: 'Wizard 9', level: 9 };
    const set = { stats: { ...sheet().stats, intelligence: score(20) }, scoreParts: { intelligence: { base: 15, bonuses: [ELF, blessing, later] } } };
    await prisma.character.update({ where: { id }, data: { data: toJson(sheet({ ...set, level: 4, levelUps: [entryWith([blessing, ELF]), entryWith([later], { level: 9, classLevel: 9 })] })) } });
    expect((await put(player, sheet({ level: 3 }))).body.scoreBonusesKept).toEqual(['intelligence']);
    expect((await stored()).scoreParts?.intelligence.bonuses).toEqual([ELF, blessing, later]);
  });

  it('an increase the DM corrected goes with its level', async () => {
    const corrected = { ...IMPROVED, amount: 1, standard: 2 };
    await prisma.character.update({ where: { id }, data: { data: toJson(withInt(18, 15, [ELF, corrected], { level: 4, levelUps: [entryWith([IMPROVED])] })) } });
    expect((await put(player, sheet())).body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([17, { base: 15, bonuses: [ELF] }]);
  });

  it('Level typed higher by hand and the level undone: the increase goes with the class\'s level', async () => {
    await prisma.character.update({ where: { id }, data: { data: toJson({ ...levelled(), level: 5, classes: [{ name: 'Wizard', level: 4 }] }) } });
    const res = await put(player, sheet({ level: 5, classes: [{ name: 'Wizard', level: 3 }] }));
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([17, { base: 15, bonuses: [ELF] }]);
  });

  it('an entry left out with no level taken back keeps its increase', async () => {
    const classes = [{ name: 'Wizard', level: 4 }];
    await prisma.character.update({ where: { id }, data: { data: toJson({ ...levelled(), classes }) } });
    expect((await put(player, sheet({ level: 4, classes }))).body.scoreBonusesKept).toEqual(['intelligence']);
    expect((await stored()).scoreParts?.intelligence.bonuses).toEqual([ELF, IMPROVED]);
  });

  it('Level typed lower by hand, with the classes as they were, and gained again brings the increase', async () => {
    const classes = [{ name: 'Wizard', level: 4 }];
    await prisma.character.update({ where: { id }, data: { data: toJson(sheet({ classes })) } });
    const res = await put(player, { ...levelled(), classes: [{ name: 'Wizard', level: 5 }] });
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect(int(await stored())).toEqual([19, { base: 15, bonuses: [ELF, IMPROVED] }]);
  });

  it('a feature of a DM\'s own book that raises a score by more than 4 is taken', async () => {
    const res = await put(player, levelled({ kind: 'feature', source: 'Wizard 4', what: 'Testing Might', amount: 6, level: 4 }));
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).stats.intelligence.score).toBe(23);
  });
});

describe('a sheet that goes elsewhere', () => {
  it('keeps its parts made anew from a file, copied and as a template', async () => {
    const made = await player.post('/api/characters').send({ name: 'Elowen', gameSystem: 'FIFTH_EDITION', campaignId, data: await stored() });
    expect(made.status).toBe(201);
    expect(int(await stored(made.body.character.id))).toEqual([17, { base: 15, bonuses: [ELF] }]);
    const copy = await player.post(`/api/characters/${id}/copy`);
    expect(int(copy.body.character.data)).toEqual([17, { base: 15, bonuses: [ELF] }]);
    const template = await player.post('/api/character-templates').send({ name: 'Elowen', gameSystem: 'FIFTH_EDITION', data: await stored() });
    expect(template.status).toBe(201);
    expect(int(template.body.data)).toEqual([17, { base: 15, bonuses: [ELF] }]);
  });
});
