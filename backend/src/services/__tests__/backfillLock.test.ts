// Added for Mistwarden on 2026-12-26.
/**
 * A backfill run while the table is in use: what is saved between its first
 * read of a row and its write stands.
 */
import { prisma, createTestUser } from '../../__tests__/helpers/db';
import { backfillChargedItems } from '../chargedItemsBackfill';
import { backfillInventoryLibraryData } from '../inventoryLibraryBackfill';
import { backfillSpellMechanics } from '../spellMechanicsBackfill';

const run = `lock-${Date.now()}`;
let userId: string;

beforeAll(async () => { userId = (await createTestUser({ displayName: run })).id; });
afterAll(async () => {
  await prisma.character.deleteMany({ where: { userId } });
  await prisma.itemTemplate.deleteMany({ where: { source: run } });
  await prisma.spellTemplate.deleteMany({ where: { source: run } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

/** `backfill` started while another writer holds the row, which `save` changes once the backfill waits on it. */
async function savedMeanwhile(table: 'Character' | 'SpellTemplate', id: string, save: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<unknown>, backfill: () => Promise<unknown>) {
  let running: Promise<unknown> = Promise.resolve();
  await prisma.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
    running = backfill();
    for (let waiting = 0, tries = 0; !waiting; tries++) {
      if (tries > 2000) throw new Error('the backfill never waited on the row');
      [{ waiting }] = await prisma.$queryRaw<[{ waiting: number }]>`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    }
    await save(tx);
  }, { timeout: 15_000 });
  await running;
}

const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { inventory: Array<Record<string, unknown>>; notes?: string };
const sheet = async (row: object) => (await prisma.character.create({ data: { userId, name: run, gameSystem: 'FIFTH_EDITION', data: { inventory: [row] } } })).id;

it('the charged items backfill keeps a save made after its first read', async () => {
  const id = await sheet({ name: 'Wand of Fireballs' });
  await savedMeanwhile('Character', id, (tx) => tx.character.update({ where: { id }, data: { data: { inventory: [{ name: 'Wand of Fireballs' }], notes: 'saved' } } }), () => backfillChargedItems());
  expect(await sheetOf(id)).toMatchObject({ notes: 'saved', inventory: [{ useRoll: '8d6' }] });
});

it('the inventory library backfill keeps a save made after its first read', async () => {
  const item = await prisma.itemTemplate.create({ data: { name: run, source: run, kind: 'weapon', damage: '1d8 slashing' } });
  const row = { name: run, libraryItemId: item.id };
  const id = await sheet(row);
  await savedMeanwhile('Character', id, (tx) => tx.character.update({ where: { id }, data: { data: { inventory: [row], notes: 'saved' } } }), () => backfillInventoryLibraryData());
  expect(await sheetOf(id)).toMatchObject({ notes: 'saved', inventory: [{ kind: 'weapon' }] });
});

it('the spell mechanics backfill leaves a spell edited meanwhile to the next run', async () => {
  const { id } = await prisma.spellTemplate.create({ data: { name: run, source: run, level: 1, school: 'Evocation', castingTime: '1 action', range: '60 feet', duration: 'Instantaneous', components: 'V', description: 'A creature takes 2d6 fire damage.' } });
  await savedMeanwhile('SpellTemplate', id, (tx) => tx.spellTemplate.update({ where: { id }, data: { damage: '9d9 cold' } }), () => backfillSpellMechanics());
  expect((await prisma.spellTemplate.findUniqueOrThrow({ where: { id } })).damage).toBe('9d9 cold');
});
