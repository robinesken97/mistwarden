/**
 * Importing a file again gives a stored creature the description and the lair it has none of, and touches nothing else. The
 * database is mocked here; routes/__tests__/creatureImport.e2e.test.ts runs the same against a real one.
 */

const db = {
  creatureTemplate: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn(), createMany: jest.fn() },
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
};
db.$transaction.mockImplementation(async (run: (tx: unknown) => unknown) => run(db));
jest.mock('../../config/database', () => ({ prisma: db }));
jest.mock('../librarySources', () => ({ recordLibrarySource: jest.fn(), forgetEmptySource: jest.fn() }));

import { importCreatureMarkdown } from '../creatureImport';

const FILE = `### Moss Toad

*Medium beast, unaligned*

**Armor Class** 12

**Hit Points** 11 (2d8 + 2)

**Speed** 30 ft.

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 12 (+1) | 14 (+2) | 12 (+1) | 3 (-4) | 10 (+0) | 5 (-3) |

**Challenge** 1/4 (50 XP)

**Actions**

**Bite.** Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.

It waits under fallen leaves.
`;

const STORED = { ac: 18, speed: '5 ft.', notes: 'corrected by hand' };
const run = async (stored: object, extra: object = {}) => {
  db.creatureTemplate.findMany.mockResolvedValue([{ id: 'toad', name: 'Moss Toad' }]);
  db.creatureTemplate.findUnique.mockResolvedValue({ statBlock: stored });
  const out = await importCreatureMarkdown({ markdown: FILE, sourceTag: 'notes', edition: '2014', ...extra });
  return out.body as { counts: Record<string, number>; rows: Array<{ status: string; warnings: string[] }> };
};

beforeEach(() => jest.clearAllMocks());

it('adds the description to a stored creature that has none, and changes nothing else', async () => {
  const body = await run(STORED);
  expect(body.counts).toMatchObject({ updated: 1, kept: 0, descriptions: 1 });
  expect(db.creatureTemplate.update).toHaveBeenCalledWith({ where: { id: 'toad' }, data: { statBlock: { ...STORED, description: 'It waits under fallen leaves.' } } });
});

it.each(['Written by the DM.', ''])('leaves one that holds %j', async (description) => {
  const body = await run({ ...STORED, description });
  expect(body.counts).toMatchObject({ updated: 0, kept: 1, descriptions: 1 });
  expect(db.creatureTemplate.update).not.toHaveBeenCalled();
});

it('writes nothing in a dry run, and says what it would do', async () => {
  const body = await run(STORED, { dryRun: true });
  expect(body.counts).toMatchObject({ updated: 1, kept: 0, descriptions: 1 });
  expect(db.creatureTemplate.update).not.toHaveBeenCalled();
});

it('keeps a creature too large to take it', async () => {
  const body = await run({ ...STORED, filler: 'x'.repeat(65_500) });
  expect(body.counts).toMatchObject({ updated: 0, kept: 1 });
  expect(db.creatureTemplate.update).not.toHaveBeenCalled();
});

describe('replacing a stored creature', () => {
  const BARE = FILE.replace('It waits under fallen leaves.\n', '');
  const replaced = () => db.creatureTemplate.update.mock.calls[0][0].data.statBlock;

  it.each(['Written by the DM.', ''])('keeps the stored description %j where the file has none', async (description) => {
    await run({ ...STORED, description }, { markdown: BARE, replaceExisting: true });
    expect(replaced()).toMatchObject({ ac: 12, description });
  });

  it('takes the file\'s where it has one', async () => {
    await run({ ...STORED, description: 'Written by the DM.' }, { replaceExisting: true });
    expect(replaced()).toMatchObject({ description: 'It waits under fallen leaves.' });
  });

  it.each([false, true])('says when the stored one no longer fits (dry run: %s)', async (dryRun) => {
    const body = await run({ ...STORED, description: 'x'.repeat(65_500) }, { markdown: BARE, replaceExisting: true, dryRun });
    expect(body.rows[0].warnings).toContain('Left out the stored description: with it the stat block is too large');
    if (!dryRun) expect(replaced()).not.toHaveProperty('description');
  });
});

describe('the lair', () => {
  const WITH_LAIR = `${FILE}\n**Lair Actions**\n\nOne of these:\n\n- Moss grows.\n\n- Mud rises.\n\n**Regional Effects**\n\n- Frogs sing.\n`;
  const lairActions = [{ name: 'Lair Actions', description: 'One of these:\n- Moss grows.\n- Mud rises.' }];
  const regionalEffects = [{ name: 'Regional Effects', description: '- Frogs sing.' }];
  const written = () => db.creatureTemplate.update.mock.calls[0][0].data.statBlock;

  it('is added to a stored creature that has none, and nothing else is touched', async () => {
    const body = await run({ ...STORED, description: 'Written by the DM.' }, { markdown: WITH_LAIR });
    expect(written()).toEqual({ ...STORED, description: 'Written by the DM.', lairActions, regionalEffects });
    expect(body.rows[0]).toMatchObject({ status: 'updated', warnings: expect.arrayContaining(['Added the lair actions and the regional effects; the rest stays as stored']) });
  });

  it('stays where there is one, an emptied one too, and the second import changes nothing', async () => {
    const kept = { ...STORED, description: '', lairActions: [], regionalEffects: [{ name: 'Mine', description: 'Mine.' }] };
    expect((await run(kept, { markdown: WITH_LAIR })).rows[0].status).toBe('kept');
    await run(STORED, { markdown: WITH_LAIR, dryRun: true });
    expect(db.creatureTemplate.update).not.toHaveBeenCalled();
    await run(STORED, { markdown: WITH_LAIR });
    const once = written();
    db.creatureTemplate.update.mockClear();
    expect((await run(once, { markdown: WITH_LAIR })).rows[0].status).toBe('kept');
    expect(db.creatureTemplate.update).not.toHaveBeenCalled();
  });

  it.each([true, false])('is counted in the row, with the description (dry run: %s)', async (dryRun) => {
    const counts = { lairActionItems: 2, regionalEffectItems: 1, descriptionLength: 'It waits under fallen leaves.'.length };
    expect((await run(STORED, { markdown: WITH_LAIR, dryRun })).rows[0]).toMatchObject({ status: 'updated', ...counts });
    expect((await run(STORED, { markdown: WITH_LAIR, dryRun, replaceExisting: true })).rows[0]).toMatchObject({ status: 'updated', ...counts });
    db.creatureTemplate.findMany.mockResolvedValue([]);
    const fresh = (await importCreatureMarkdown({ markdown: WITH_LAIR, sourceTag: 'notes', edition: '2014', dryRun })).body as { rows: unknown[] };
    expect(fresh.rows[0]).toMatchObject({ status: 'imported', ...counts });
  });
});
