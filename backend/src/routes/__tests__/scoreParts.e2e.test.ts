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

describe('another species or class, for a player in a campaign', () => {
  const race = (source: string, amount: number): ScoreBonus => ({ kind: 'race', source, what: 'Ability Score Increase', amount });
  const levels = (asi: number[], more: Record<number, string[]> = {}) => Array.from({ length: 20 }, (_, i) => ({ features: [...(asi.includes(i + 1) ? ['Ability Score Improvement'] : []), ...(more[i + 1] ?? [])] }));
  const species = (name: string, data: Record<string, unknown>) => ({ name, source: 'custom', campaignId, gameSystem: GameSystem.FIFTH_EDITION, description: '', featureTexts: {}, data: toJson({ abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], subspecies: [], ...data }) });
  const classRow = (name: string, progression: Record<string, unknown>) => ({ name, source: 'custom', campaignId, gameSystem: GameSystem.FIFTH_EDITION, description: '', featureTexts: {}, progression: toJson({ hitDie: 8, savingThrows: [], casterKind: 'none', subclassLevel: 3, ...progression }) });

  beforeAll(async () => {
    await prisma.speciesTemplate.createMany({ data: [
      species('Elf', { abilityBonuses: [{ ability: 'dexterity', value: 2 }], subspecies: [{ name: 'High Elf', abilityBonuses: [{ ability: 'intelligence', value: 1 }], skills: [], languages: [], proficiencies: [], traits: [] }] }),
      species('Half-Orc', { abilityBonuses: [{ ability: 'strength', value: 2 }, { ability: 'constitution', value: 1 }] }),
      species('Half-Elf', { abilityBonuses: [{ ability: 'charisma', value: 2 }], abilityChoices: 2 }),
    ] });
    await prisma.classTemplate.createMany({ data: [
      classRow('Wizard', { levels: levels([4, 8, 12, 16, 19]) }), classRow('Fighter', { levels: levels([4, 6, 8, 12, 14, 16, 19]) }), classRow('Barbarian', { levels: levels([4, 8, 12, 16, 19], { 20: ['Primal Champion'] }) }),
    ] });
  });
  afterAll(async () => {
    await prisma.speciesTemplate.deleteMany({ where: { campaignId } });
    await prisma.classTemplate.deleteMany({ where: { campaignId } });
  });

  type Parts = Record<string, [number, ScoreBonus[]]>;
  const sum = (bonuses: ScoreBonus[]) => bonuses.reduce((n, b) => n + b.amount, 0);
  const made = (parts: Parts, over: Record<string, unknown> = {}) => sheet({
    stats: { ...sheet().stats, ...Object.fromEntries(Object.entries(parts).map(([a, [base, bonuses]]) => [a, score(base + sum(bonuses))])) },
    scoreParts: Object.fromEntries(Object.entries(parts).map(([a, [base, bonuses]]) => [a, { base, bonuses }])), ...over,
  });
  const keep = async (data: Sheet) => { await prisma.character.update({ where: { id }, data: { data: toJson(data) } }); return data; };
  const elf = () => keep(made({ dexterity: [14, [race('High Elf', 2)]], intelligence: [15, [race('High Elf', 1)]], strength: [10, []] }, { race: 'High Elf' }));

  it('lets through exactly what the new species gives', async () => {
    await elf();
    const orc = made({ dexterity: [14, []], intelligence: [15, []], strength: [10, [race('Half-Orc', 2)]], constitution: [10, [race('Half-Orc', 1)]] }, { race: 'Half-Orc' });
    const res = await put(player, orc);
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    const now = await stored();
    expect(now.scoreParts).toEqual(orc.scoreParts);
    expect([now.stats.strength.score, now.stats.dexterity.score]).toEqual([12, 14]);
  });

  it.each<[string, string, Parts]>([
    ['more than it gives', 'Half-Orc', { strength: [10, [race('Half-Orc', 4)]], constitution: [10, [race('Half-Orc', 1)]], dexterity: [14, []], intelligence: [15, []] }],
    ['a bonus to another score', 'Half-Orc', { strength: [10, [race('Half-Orc', 2)]], constitution: [10, [race('Half-Orc', 1)]], dexterity: [14, []], intelligence: [15, [race('Half-Orc', 1)]] }],
    ['the old one’s beside its own', 'Half-Orc', { strength: [10, [race('Half-Orc', 2)]], constitution: [10, [race('Half-Orc', 1)]], dexterity: [14, [race('High Elf', 2)]], intelligence: [15, []] }],
    ['three of its two free ones', 'Half-Elf', { charisma: [10, [race('Half-Elf', 2)]], strength: [10, [race('Half-Elf', 1)]], dexterity: [14, [race('Half-Elf', 1)]], intelligence: [15, [race('Half-Elf', 1)]] }],
    ['a bonus of a species the library lacks', 'Star Child', { strength: [10, [race('Star Child', 2)]], dexterity: [14, []], intelligence: [15, []] }],
  ])('puts the old bonuses back for %s', async (_what, name, parts) => {
    await elf();
    const res = await put(player, made(parts, { race: name }));
    expect(res.status).toBe(200);
    expect(res.body.scoreBonusesKept).toEqual(expect.arrayContaining(['strength']));
    const now = await stored();
    expect(now.stats.strength.score).toBe(10);
    expect([now.scoreParts!.dexterity.bonuses, now.scoreParts!.intelligence.bonuses]).toEqual([[race('High Elf', 2)], [race('High Elf', 1)]]);
  });

  it('beside bonuses placed by Custom origin none of a species comes', async () => {
    const own: ScoreBonus = { kind: 'own', source: 'Custom origin', what: 'Ability Score Increase', amount: 2 };
    await keep(made({ strength: [10, [own]] }, { race: 'High Elf' }));
    const both = made({ strength: [10, [race('Half-Orc', 2), own]], constitution: [10, [race('Half-Orc', 1)]] }, { race: 'Half-Orc' });
    expect((await put(player, both)).body.scoreBonusesKept).toEqual(expect.arrayContaining(['strength']));
    expect((await stored()).stats.strength.score).toBe(12);
    const alone = made({ strength: [10, [own]] }, { race: 'Half-Orc' });
    expect((await put(player, alone)).body).not.toHaveProperty('scoreBonusesKept');
  });

  it('lets a Custom origin move what the new species gives, and no more', async () => {
    const own = (amount: number): ScoreBonus => ({ kind: 'own', source: 'Custom origin', what: 'Ability Score Increase', amount });
    await elf();
    const moved = (parts: Parts) => made({ dexterity: [14, []], intelligence: [15, []], strength: [10, []], ...parts }, { race: 'Half-Elf' });
    for (const parts of [{ wisdom: [10, [own(2)]], strength: [10, [own(2)]] }, { wisdom: [10, [own(2), own(1)]] }, { wisdom: [10, [own(2)]], charisma: [10, [race('Half-Elf', 2)]] }] as Parts[]) {
      expect((await put(player, moved(parts))).body.scoreBonusesKept).toEqual(expect.arrayContaining(['wisdom']));
      await elf();
    }
    const all = moved({ wisdom: [10, [own(2)]], strength: [10, [own(1)]], dexterity: [14, [own(1)]] });
    expect((await put(player, all)).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).scoreParts).toEqual(all.scoreParts);
    // Switched off with the next species, its own come in their place.
    const orc = made({ wisdom: [10, []], dexterity: [14, []], intelligence: [15, []], strength: [10, [race('Half-Orc', 2)]], constitution: [10, [race('Half-Orc', 1)]] }, { race: 'Half-Orc' });
    expect((await put(player, orc)).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).stats.strength.score).toBe(12);
  });

  it('a DM only species is one the library lacks, to a player', async () => {
    await elf();
    const [open, hidden] = ['Parts Lampling', 'Parts Ashling'];
    await prisma.speciesTemplate.createMany({ data: [open, hidden].map((name) => ({ ...species(name, { abilityBonuses: [{ ability: 'strength', value: 2 }] }), campaignId: null, dmOnly: name === hidden })) });
    try {
      const as = (name: string) => made({ dexterity: [14, []], intelligence: [15, []], strength: [10, [race(name, 2)]] }, { race: name });
      expect((await put(player, as(hidden))).body.scoreBonusesKept).toEqual(expect.arrayContaining(['strength']));
      await elf();
      expect((await put(player, as(open))).body).not.toHaveProperty('scoreBonusesKept');
    } finally {
      await prisma.speciesTemplate.deleteMany({ where: { campaignId: null, name: { in: [open, hidden] } } });
    }
  });

  it('takes the free ones within their number, and a name alone moves nothing', async () => {
    await elf();
    const half = made({ charisma: [10, [race('Half-Elf', 2)]], dexterity: [14, [race('Half-Elf', 1)]], intelligence: [15, []], strength: [10, []] }, { race: 'Half-Elf' });
    expect((await put(player, half)).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).scoreParts).toEqual(half.scoreParts);
    expect((await put(player, { ...half, race: 'Half-Orc' })).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).scoreParts).toEqual(half.scoreParts);
  });

  it('beside the same species no bonus moves', async () => {
    const was = await elf();
    const res = await put(player, { ...was, stats: { ...was.stats, strength: score(12) }, scoreParts: { ...was.scoreParts, strength: { base: 10, bonuses: [race('High Elf', 2)] } } });
    expect(res.body.scoreBonusesKept).toEqual(['strength']);
    expect((await stored()).stats.strength.score).toBe(10);
  });

  it('the DM changes them as they like', async () => {
    await elf();
    const any = made({ strength: [10, [race('Half-Orc', 5)]] }, { race: 'Half-Orc' });
    expect((await put(gm, any)).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).stats.strength.score).toBe(15);
  });

  const better = (source: string, amount = 2): ScoreBonus => ({ kind: 'improvement', source, what: 'Ability Score Improvement', amount, level: Number(source.split(' ')[1]) });
  const fighter = () => keep(made({ strength: [15, [better('Fighter 4'), better('Fighter 6')]] }, { class: 'Fighter', level: 6, classes: [{ name: 'Fighter', level: 6 }], levelUps: [] }));
  const asWizard = (bonuses: ScoreBonus[]) => made({ strength: [15, bonuses] }, { class: 'Wizard', level: 6, classes: [{ name: 'Wizard', level: 6 }], levelUps: [] });

  it('a class change is no level-up: it needs no approval and uses none up', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { requireLevelUpApproval: true } });
    await fighter();
    await prisma.character.update({ where: { id }, data: { levelUpApproved: true } });
    const res = await put(player, asWizard([better('Wizard 4')]));
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).scoreParts!.strength).toEqual({ base: 15, bonuses: [better('Wizard 4')] });
    expect((await prisma.character.findUniqueOrThrow({ where: { id } })).levelUpApproved).toBe(true);
    // And a level does not come along with one.
    await prisma.character.update({ where: { id }, data: { levelUpApproved: false } });
    const more = await put(player, { ...asWizard([better('Wizard 4')]), class: 'Fighter', level: 7, classes: [{ name: 'Fighter', level: 7 }] });
    expect(more.body).toMatchObject({ code: 'LEVEL_UP_APPROVAL_REQUIRED' });
  });

  it('a class change brings an improvement only at a level the old class had none, and two points of it', async () => {
    await keep(asWizard([better('Wizard 4')]));
    const asFighter = (bonuses: ScoreBonus[]) => made({ strength: [15, bonuses] }, { class: 'Fighter', level: 6, classes: [{ name: 'Fighter', level: 6 }], levelUps: [] });
    expect((await put(player, asFighter([better('Fighter 4'), better('Fighter 6', 3)]))).body.scoreBonusesKept).toEqual(['strength']);
    expect((await stored()).stats.strength.score).toBe(17);
    await keep(asWizard([better('Wizard 4')]));
    expect((await put(player, asFighter([better('Fighter 4'), better('Fighter 6')]))).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).stats.strength.score).toBe(19);
    await keep(asWizard([]));
    expect((await put(player, asFighter([better('Fighter 4')]))).body.scoreBonusesKept).toEqual(['strength']);
  });

  it('a class change brings the raise of a feature the new class has', async () => {
    const twenty = { level: 20, levelUps: [] };
    const might = (amount: number): ScoreBonus => ({ kind: 'feature', source: 'Barbarian 20', what: 'Primal Champion', amount, level: 20 });
    const barbarian = (amount: number) => made({ strength: [15, [might(amount)]] }, { ...twenty, class: 'Barbarian', classes: [{ name: 'Barbarian', level: 20 }] });
    const before = made({ strength: [15, []] }, { ...twenty, class: 'Fighter', classes: [{ name: 'Fighter', level: 20 }] });
    await keep(before);
    expect((await put(player, barbarian(8))).body.scoreBonusesKept).toEqual(['strength']);
    await keep(before);
    expect((await put(player, barbarian(4))).body).not.toHaveProperty('scoreBonusesKept');
    expect((await stored()).stats.strength.score).toBe(19);
  });
});

describe('the undo of a player\'s change of class: the earlier sheet sent whole (frontend utils/originUndo.ts)', () => {
  it('keeps what the DM alone sees, as the DM has it by then', async () => {
    const save = (damage: number) => ({ dc: Math.max(10, Math.floor(damage / 2)), damage, hidden: true });
    const secret = (hidden: string, damage: number) => ({ conditions: ['prone', hidden], hiddenConditions: [hidden], concentration: { spell: 'Bless', pendingSaves: [save(damage)] } });
    const seen = async () => (await player.get(`/api/characters/${id}`)).body.character.data as Sheet;
    await prisma.character.update({ where: { id }, data: { data: toJson(sheet({ class: 'Fighter', classes: [{ name: 'Fighter', level: 3 }], ...secret('poisoned', 12) })) } });
    const before = await seen();
    expect(JSON.stringify(before)).not.toMatch(/poisoned|"damage":12/);
    expect((await put(player, { ...before, class: 'Wizard', classes: [{ name: 'Wizard', level: 3 }] })).status).toBe(200);
    // The DM's own screen in between: another hidden condition, more damage, a bonus of theirs.
    await prisma.character.update({ where: { id }, data: { data: toJson({ ...await stored(), ...secret('charmed', 40), stats: { ...before.stats, intelligence: score(18) }, scoreParts: { intelligence: { base: 15, bonuses: [{ ...ELF, amount: 3 }] } } }) } });
    const now = await seen();
    expect((await put(player, { ...before, conditions: now.conditions })).status).toBe(200);
    expect(await stored()).toMatchObject({ class: 'Fighter', ...secret('charmed', 40), scoreParts: { intelligence: { base: 15, bonuses: [{ amount: 3 }] } } });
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
