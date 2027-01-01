// Added for Mistwarden on 2026-12-11.
/**
 * The Markdown imports of species, backgrounds and feats (POST
 * /api/character-options/{species,backgrounds,feats}/import-markdown, DELETE
 * …/imported/:sourceTag): an administrator's alone, a dry run writes
 * nothing, each entry comes back with its line, importing again updates in
 * place, the source is recorded with its edition, and deleting a tag's rows
 * of one kind leaves its other kinds. The reader's layouts are
 * services/__tests__/optionMarkdown.test.ts.
 *
 * The species, background and feats are invented for these tests.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';

jest.setTimeout(60000);

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const tag = `o${run}`;
const source = `custom:${tag}`;
const users: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<request.Agent> {
  const user = await createTestUser({ role, displayName: `Option import ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

const SPECIES = [
  '## Peoples',
  `### Mossfolk ${run}`,
  `#### Mossfolk ${run} Traits`,
  '- **Ability Score Increase.** Your Wisdom score increases by 2.',
  '- **Speed.** Your base walking speed is 25 feet.',
  '- **Damp Skin.** You resist fire.',
].join('\n');
const BACKGROUNDS = [
  `### Lamplighter ${run}`,
  '- **Skill Proficiencies:** Perception, Stealth',
  '- **Equipment:** A long pole and a pouch containing 10 gp',
  '- **Feature: Night Rounds:** You know every lane after dark.',
].join('\n');
const FEATS = (text: string) => [
  '## Feats',
  `### Lantern Ward ${run}`,
  '*Prerequisite: Wisdom 13 or higher*',
  text,
  `### Quiet Step ${run}`,
  '',
  '## Other Rules',
  'Not a feat.',
].join('\n');

let admin: request.Agent;
let user: request.Agent;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  user = await signIn();
});

afterAll(async () => {
  const where = { where: { source } };
  await Promise.all([prisma.speciesTemplate.deleteMany(where), prisma.backgroundTemplate.deleteMany(where), prisma.featTemplate.deleteMany(where)]);
  await prisma.librarySource.deleteMany({ where: { tag: source } });
  await cleanupUsers(users);
  await prisma.$disconnect();
});

const feats = () => prisma.featTemplate.findMany({ where: { source }, orderBy: { name: 'asc' } });

describe('POST /api/character-options/feats/import-markdown', () => {
  const send = (agent: request.Agent, body: Record<string, unknown>) =>
    agent.post('/api/character-options/feats/import-markdown').send({ markdown: FEATS('You keep a lamp lit.'), sourceTag: tag, edition: '2024', onlyUnderHeading: 'Feats', ...body });

  it('is an administrator\'s alone, and checked', async () => {
    expect((await request(app).post('/api/character-options/feats/import-markdown').send({})).status).toBe(401);
    expect((await send(user, {})).status).toBe(403);
    expect((await send(admin, { sourceTag: 'Not a tag!' })).status).toBe(400);
    expect((await send(admin, { onlyUnderHeading: 'Nowhere' })).body.message).toBe('The file has no heading "Nowhere"');
    expect((await send(admin, { unknown: true })).status).toBe(400);
    expect(await feats()).toEqual([]);
  });

  it('reports a dry run with each entry\'s line, and writes nothing', async () => {
    const res = await send(admin, { dryRun: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sourceTag: tag, edition: '2024', dryRun: true, counts: { imported: 1, updated: 0, unchanged: 0, skipped: 1, errors: 0 } });
    expect(res.body.rows.map((r: { line: number; name: string; status: string }) => [r.line, r.name, r.status])).toEqual([
      [2, `Lantern Ward ${run}`, 'imported'], [5, `Quiet Step ${run}`, 'skipped'],
    ]);
    expect(await feats()).toEqual([]);
    expect(await prisma.librarySource.count({ where: { tag: source } })).toBe(0);
  });

  it('stores, records the source, keeps it on a second import, and updates in place when asked', async () => {
    expect((await send(admin, {})).body.counts).toMatchObject({ imported: 1 });
    const [first] = await feats();
    expect(first).toMatchObject({ name: `Lantern Ward ${run}`, campaignId: null, description: 'You keep a lamp lit.', data: { prerequisite: 'Wisdom 13 or higher' } });
    expect(await prisma.librarySource.findUnique({ where: { tag: source } })).toMatchObject({ edition: '2024' });

    expect((await send(admin, {})).body.counts).toMatchObject({ unchanged: 1 });
    const kept = await agentSend(FEATS('You keep two lamps lit.'));
    expect(kept.body.counts).toMatchObject({ updated: 0, kept: 1 });
    expect(await feats()).toEqual([expect.objectContaining({ id: first.id, description: 'You keep a lamp lit.' })]);
    const res = await agentSend(FEATS('You keep two lamps lit.'), true);
    expect(res.body.counts).toMatchObject({ updated: 1 });
    expect(await feats()).toEqual([expect.objectContaining({ id: first.id, description: 'You keep two lamps lit.' })]);
  });

  const agentSend = (markdown: string, replaceExisting?: boolean) =>
    admin.post('/api/character-options/feats/import-markdown').send({ markdown, sourceTag: tag, edition: '2024', onlyUnderHeading: 'Feats', replaceExisting });
});

describe('a short line of its own ("In short")', () => {
  const LONG = `You ${'glow and '.repeat(20)}shine.`;
  const importInto = (kind: string, markdown: string, more = {}) => admin.post(`/api/character-options/${kind}/import-markdown`).send({ markdown, sourceTag: tag, edition: '2024', ...more });
  const warningsOf = (body: { rows: Array<{ warnings?: string[] }> }) => body.rows.flatMap((r) => r.warnings ?? []);
  afterEach(async () => {
    const own = { where: { source, name: { startsWith: 'Short' } } };
    await Promise.all([prisma.speciesTemplate.deleteMany(own), prisma.featTemplate.deleteMany(own)]);
  });

  it('is stored apart from a trait\'s and a feat\'s text, and importing it again changes nothing', async () => {
    const kin = `## Shortkin ${run}\n### Shortkin ${run} Traits\n**Speed.** Your base walking speed is 25 feet.\n\n***Damp Skin.*** **In short:** You take half fire damage.\n\nYou have resistance to fire damage.\n\n**Mossy.**\n\n**In short:** You hide well in moss.\n\nYou have advantage on checks to hide in moss.`;
    const wards = `### Short Ward ${run}\n**In short:** You keep a lamp lit.\n\n*Prerequisite: Wisdom 13 or higher*\n\nYou can keep one lamp lit without oil.`;
    const species = await importInto('species', kin);
    expect([species.body.counts.imported, warningsOf(species.body)]).toEqual([1, []]);
    expect(await prisma.speciesTemplate.findFirst({ where: { source, name: `Shortkin ${run}` } })).toMatchObject({
      data: expect.objectContaining({ traits: ['Damp Skin', 'Mossy'] }),
      featureTexts: { 'Damp Skin': 'You have resistance to fire damage.', Mossy: 'You have advantage on checks to hide in moss.' },
      shorts: { 'Damp Skin': 'You take half fire damage.', Mossy: 'You hide well in moss.' },
    });
    const feat = await importInto('feats', wards);
    expect([feat.body.counts.imported, warningsOf(feat.body)]).toEqual([1, []]);
    expect(await prisma.featTemplate.findFirst({ where: { source, name: `Short Ward ${run}` } })).toMatchObject({
      description: 'You can keep one lamp lit without oil.', data: { prerequisite: 'Wisdom 13 or higher' }, shorts: { [`Short Ward ${run}`]: 'You keep a lamp lit.' },
    });
    expect((await importInto('species', kin)).body.counts).toMatchObject({ unchanged: 1 });
    expect((await importInto('feats', wards)).body.counts).toMatchObject({ unchanged: 1 });
  });

  it.each([
    ['too long', LONG, `has ${LONG.length} characters, at most 180 fit: not taken as the short line, the text is kept as it is`],
    ['two sentences', 'You glow. You shine.', 'is more than one sentence: not taken as the short line, the text is kept as it is'],
  ])('leaves the text as it is where the line is %s, and the preview says so', async (_what, line, said) => {
    const markdown = `### Short Ward ${run}\n*Prerequisite: Wisdom 13 or higher*\n\n**In short:** ${line}\n\nYou can keep one lamp lit without oil.`;
    const dry = await importInto('feats', markdown, { dryRun: true });
    expect(warningsOf(dry.body)).toEqual([`"Short Ward ${run}": "In short" ${said}`]);
    await importInto('feats', markdown);
    expect(await prisma.featTemplate.findFirst({ where: { source, name: `Short Ward ${run}` } })).toMatchObject({ description: `**In short:** ${line}\n\nYou can keep one lamp lit without oil.`, shorts: {} });
  });

  it('never empties a text: not one refused as a single paragraph, nor one that is the line alone', async () => {
    const feat = (text: string) => `### Short Ward ${run}\n*Prerequisite: Wisdom 13 or higher*\n\n${text}`;
    const read = () => prisma.featTemplate.findFirst({ where: { source, name: `Short Ward ${run}` } });
    await importInto('feats', feat('You can keep one lamp lit without oil.'));
    const paragraph = '**In short:** You glow.\nAs an action, you shed light for 1 hour.';
    await importInto('feats', feat(paragraph), { replaceExisting: true });
    expect(await read()).toMatchObject({ description: paragraph, shorts: {} });
    await importInto('feats', feat('**In short:** You glow.'), { replaceExisting: true });
    expect(await read()).toMatchObject({ description: 'You glow.', shorts: { [`Short Ward ${run}`]: 'You glow.' } });
  });
});

describe('a file that marks its feats', () => {
  const importInto = (kind: string, markdown: string) => admin.post(`/api/character-options/${kind}/import-markdown`).send({ markdown, sourceTag: tag, edition: '2024', dryRun: true });
  const KEEPER = `## Lamp Roads\nRoads.\n\n**Feat: Lantern Keeper ${run}**\n\n*Prerequisite: Wisdom 13 or higher*\n\nYou keep a lamp lit.\n\n## Inns\nInns are warm.`;

  it('says so in the report, so that they can be told from headings', async () => {
    const res = await importInto('feats', KEEPER);
    expect(res.body).toMatchObject({ marked: true, counts: { imported: 1, skipped: 2 } });
    expect((await importInto('feats', FEATS('You keep a lamp lit.'))).body).not.toHaveProperty('marked');
  });

  it('refuses no species for an overlong description', async () => {
    const res = await importInto('species', `## Longkin ${run}\n\n${'They tell tales. '.repeat(2_000)}\n\nThey sleep late.\n\n### Longkin ${run} Traits\n\n**Speed.** Your base walking speed is 30 feet.`);
    expect(res.body.counts).toMatchObject({ imported: 1, errors: 0 });
    expect(res.body.rows[0].warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^Description: .* over the limit/)]));
  });
});

describe('species and backgrounds', () => {
  it('never replaces a full species with a section that holds only its subraces', async () => {
    const send = (markdown: string) => admin.post('/api/character-options/species/import-markdown').send({ markdown, sourceTag: tag, edition: '2024', replaceExisting: true });
    const full = `## Reedkin ${run}\n### Reedkin ${run} Traits\n**Size.** Your size is Medium.\n**Speed.** Your base walking speed is 30 feet.`;
    const subraces = `## Reedkin ${run} Subraces\n### Subrace Traits\n#### Test Line\nOf the test line.\n\n**Ability Score Increase.** Your Wisdom score increases by 1.`;
    expect((await send(full)).body.counts).toMatchObject({ imported: 1 });
    const res = await send(subraces);
    expect(res.body.counts).toMatchObject({ updated: 0, kept: 1 });
    expect(res.body.rows.find((r: { status: string }) => r.status === 'kept').warnings).toEqual(['Holds only subspecies: import it under a source tag of its own.']);
    expect(await prisma.speciesTemplate.findFirst({ where: { source, name: `Reedkin ${run}` } })).toMatchObject({ data: expect.objectContaining({ speed: 30, subspecies: [] }) });
    await prisma.speciesTemplate.deleteMany({ where: { source, name: `Reedkin ${run}` } });
  });

  it('import under the same tag, each into its own table', async () => {
    const species = await admin.post('/api/character-options/species/import-markdown').send({ markdown: SPECIES, sourceTag: tag, edition: '2024' });
    expect(species.status).toBe(200);
    expect(species.body.rows.map((r: { name: string; status: string }) => [r.name, r.status])).toEqual([['Peoples', 'skipped'], [`Mossfolk ${run}`, 'imported']]);
    expect(await prisma.speciesTemplate.findFirst({ where: { source } })).toMatchObject({
      name: `Mossfolk ${run}`, data: expect.objectContaining({ speed: 25, abilityBonuses: [{ ability: 'wisdom', value: 2 }], traits: ['Damp Skin'] }),
    });
    const backgrounds = await admin.post('/api/character-options/backgrounds/import-markdown').send({ markdown: BACKGROUNDS, sourceTag: tag, edition: '2024' });
    expect(backgrounds.body.counts).toMatchObject({ imported: 1, errors: 0 });
    expect(await prisma.backgroundTemplate.findFirst({ where: { source } })).toMatchObject({
      data: expect.objectContaining({ skills: ['Perception', 'Stealth'], gold: 10, feature: 'Night Rounds' }),
      featureTexts: { 'Night Rounds': 'You know every lane after dark.' },
    });
  });
});

describe('PATCH /api/character-options/{species,feats}/:id/icon', () => {
  it('is an administrator\'s alone, takes its own keys, is sent with the options and survives a new import', async () => {
    const [feat] = await feats();
    const species = await prisma.speciesTemplate.findFirstOrThrow({ where: { source } });
    const patch = (agent: request.Agent, kind: 'species' | 'feats', id: string, icon: string | null) =>
      agent.patch(`/api/character-options/${kind}/${id}/icon`).send({ icon });

    expect((await request(app).patch(`/api/character-options/feats/${feat.id}/icon`).send({ icon: 'luck' })).status).toBe(401);
    expect((await patch(user, 'feats', feat.id, 'luck')).status).toBe(403);
    expect((await patch(admin, 'feats', feat.id, 'elf')).status).toBe(400);
    expect((await patch(admin, 'species', species.id, 'luck')).status).toBe(400);
    expect((await patch(admin, 'species', feat.id, 'elf')).status).toBe(404);
    expect((await patch(admin, 'feats', feat.id, 'luck')).body).toEqual({ id: feat.id, icon: 'luck' });
    expect((await patch(admin, 'species', species.id, 'elf')).status).toBe(200);

    const again = await admin.post('/api/character-options/feats/import-markdown')
      .send({ markdown: FEATS('You keep three lamps lit.'), sourceTag: tag, edition: '2024', onlyUnderHeading: 'Feats', replaceExisting: true });
    expect(again.body.counts).toMatchObject({ updated: 1 });
    const sent = (await user.get('/api/character-options?all=1')).body;
    expect(sent.feats.find((f: { id: string }) => f.id === feat.id).icon).toBe('luck');
    expect(sent.species.find((r: { id: string }) => r.id === species.id).icon).toBe('elf');
    expect((await patch(admin, 'feats', feat.id, null)).status).toBe(200);
    expect((await prisma.featTemplate.findUniqueOrThrow({ where: { id: feat.id } })).icon).toBeNull();
  });
});

describe('DELETE …/imported/:sourceTag', () => {
  it('is an administrator\'s alone, and deletes one kind of the tag', async () => {
    expect((await user.delete(`/api/character-options/species/imported/${tag}`)).status).toBe(403);
    expect((await admin.delete('/api/character-options/species/imported/Not%20a%20tag')).status).toBe(400);
    const res = await admin.delete(`/api/character-options/species/imported/${tag}`);
    expect(res.body).toEqual({ sourceTag: tag, deleted: 1 });
    expect(await prisma.speciesTemplate.count({ where: { source } })).toBe(0);
    expect(await prisma.backgroundTemplate.count({ where: { source } })).toBe(1);
    expect((await admin.delete(`/api/character-options/backgrounds/imported/${tag}`)).body.deleted).toBe(1);
    expect((await admin.delete(`/api/character-options/feats/imported/${tag}`)).body.deleted).toBe(1);
    expect(await feats()).toEqual([]);
  });
});
