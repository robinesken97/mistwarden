// Added for Mistwarden on 2027-01-01.
/**
 * Fills a throwaway database for frontend/scripts/measure-tabs.mjs and measure-table.mjs: the campaign measure-library-seed.ts makes, of the size
 * of a real, well-used server (`owner`), of twice that (`double`) or a fresh install (`fresh`), and with it what the tabs
 * at the table show: the largest scene on the table (1486 wall pieces, 137 lights, 48 tokens) with a picture, a level 10
 * wizard's sheet with a book of 130 spells, and a log of 500 entries. Every name and text is invented.
 *
 * Usage, with a database whose name has `test` in it as a word, laid out by `npx prisma db push`:
 *   DATABASE_URL=postgresql://cozyvtt:cozyvtt@localhost:55500/cozyvtt_test_tabs \
 *     npx ts-node -T src/__tests__/helpers/measure-tabs-seed.ts --size owner --creds /tmp/creds.json
 *
 * It empties the database of what an earlier run filled in, writes the DM's, the player's and an administrator's sign-in to --creds, as the measuring scripts
 * read them, and prints the campaign's id. Start the backend with the same DATABASE_URL (and UPLOAD_DIR) afterwards.
 */

import 'dotenv/config';
import { randomBytes, randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { getUploadsDirectory } from '../../utils/fileUtils';
import { empty, fill, SIZES, SYSTEM } from './measure-library-seed';
import { testDatabaseRefusal } from './testDatabaseGuard';

const argument = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const LOG = 500;
const SPELLS = 130;
const json = (value: unknown) => value as Prisma.InputJsonValue;

/** The caster: the example character at level 10, with a full book and forty things carried. */
function caster(spells: ReadonlyArray<{ name: string; level: number; ritual: boolean; concentration: boolean }>) {
  const example = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../Examples/5e_character.json'), 'utf8')) as { character: { data: Record<string, unknown> & { inventory: object[]; spellcasting: object } } };
  const { data } = example.character;
  return json({
    ...data, characterName: 'Sample Caster', level: 10, proficiencyBonus: 4, experiencePoints: 64000, hp: { maximum: 52, current: 50, temporary: 0 },
    hitDice: [{ class: 'Wizard', die: 'd6', maximum: 10, remaining: 10 }],
    inventory: [...data.inventory, ...Array.from({ length: 40 }, (_, n) => ({ ...data.inventory[0], name: `Sample thing ${n}` }))],
    spellcasting: {
      ...data.spellcasting, slots: Object.fromEntries([4, 3, 3, 3, 2, 0, 0, 0, 0].map((total, i) => [i + 1, { total, expended: 0 }])),
      spells: spells.map((s, n) => ({ level: s.level, name: s.name, prepared: n % 4 === 0, ritual: s.ritual, concentration: s.concentration })),
    },
  });
}

async function main(): Promise<void> {
  const refusal = testDatabaseRefusal(process.env.DATABASE_URL);
  if (refusal) throw new Error(refusal);
  const size = SIZES[argument('size') ?? 'owner'];
  const creds = argument('creds');
  if (!size || !creds) throw new Error('Usage: measure-tabs-seed.ts --size owner|double|fresh --creds <file to write>');
  // As the library's seed names its pictures, which is how `empty` finds them.
  await prisma.$executeRaw`UPDATE "Asset" SET "filePath" = regexp_replace("filePath", '^.*/measure/', 'measure/') WHERE "filePath" LIKE '%/measure/%'`;
  await empty();
  const password = `Measured-${randomBytes(9).toString('base64url')}1!`;
  const { dm, player, campaignId, largestMapId } = await fill(password, size);
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: dm.id } });
  const admin = await prisma.user.create({ data: { email: 'admin@measure.invalid', displayName: 'admin', passwordHash, isApproved: true, platformRole: 'ADMIN' } });
  // Set up already; the backend makes this row as it starts, if there is none.
  if (!(await prisma.systemSettings.updateMany({ data: { setupCompleted: true } })).count) await prisma.systemSettings.create({ data: { setupCompleted: true } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: largestMapId, status: 'ACTIVE' } });

  // Small pictures where the rows say there are some, and one of the scene's own size for the table.
  const folder = path.join(getUploadsDirectory(), 'measure');
  fs.mkdirSync(folder, { recursive: true });
  const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#8a8f86' } }).webp().toBuffer();
  const small = await picture(128, 96);
  for (let n = 0; n < size.assets; n++) fs.writeFileSync(path.join(folder, `${n}.webp`), small);
  const shown = await prisma.asset.create({ data: {
    type: 'MAP', scope: 'CAMPAIGN', uploadedById: dm.id, campaignId, filename: 'table.webp', originalName: 'table.webp', mimeType: 'image/webp', filePath: 'measure/table.webp', fileSize: small.length, name: 'Sample table', tags: [],
  } });
  fs.writeFileSync(path.join(folder, 'table.webp'), await picture(2000, 1500));
  const url = `/api/assets/maps/${shown.id}`;
  await prisma.map.update({ where: { id: largestMapId }, data: { imageUrl: url, baseLayerUrl: url } });

  // The pictures are there to be read, wherever the uploads folder is.
  await prisma.$executeRaw`UPDATE "Asset" SET "filePath" = ${`${getUploadsDirectory()}/`} || "filePath" WHERE "filePath" LIKE 'measure/%'`;

  const book = await prisma.spellTemplate.findMany({ where: { level: { gte: 1, lte: 5 } }, orderBy: [{ level: 'asc' }, { name: 'asc' }], take: SPELLS });
  const { id: casterId } = await prisma.character.create({ data: { name: 'Sample Caster', userId: player.id, campaignId, gameSystem: SYSTEM, data: caster(book) } });

  const from = Date.now() - LOG * 60_000;
  const at = (n: number) => new Date(from + n * 60_000);
  const ROLLS = [
    { expression: '1d20+7', kind: 'attack', label: 'Sample bolt', purpose: 'Sample bolt Attack', dice: [20, 12] },
    { expression: '1d8+3', kind: 'damage', label: 'Sample blade', purpose: 'Sample blade Damage', dice: [8, 5] },
    { expression: '1d20+3', kind: 'save', label: 'Wisdom', purpose: 'Wisdom Saving Throw', dice: [20, 9] },
  ];
  const all = Array.from({ length: LOG }, (_, n) => n);
  await prisma.message.createMany({ data: all.filter((n) => n % 5 === 0).map((n) => ({
    campaignId, userId: n % 2 ? dm.id : player.id, type: n % 2 ? 'GM' as const : 'PLAYER' as const, content: `Sample message ${n}, long enough to take a second line in the width of the panel.`, createdAt: at(n),
  })) });
  await prisma.diceRoll.createMany({ data: all.filter((n) => n % 5 !== 0).map((n) => {
    const { dice: [sides, face], ...roll } = ROLLS[n % ROLLS.length]!;
    const modifier = Number(roll.expression.split('+')[1]);
    return {
      id: randomUUID(), campaignId, userId: player.id, characterName: 'Sample Caster', ...roll, result: face! + modifier, rolledAt: at(n),
      breakdown: json({
        rolls: [{ type: 'dice', count: 1, sides, results: [face], kept: [face], total: face, notation: `1d${sides}` }, { type: 'modifier', value: modifier }],
        total: face! + modifier, formula: `${face} + ${modifier}`, expression: roll.expression,
      }),
    };
  }) });
  fs.writeFileSync(creds, JSON.stringify({ gmEmail: dm.email, gmPassword: password, playerEmail: player.email, playerPassword: password, adminEmail: admin.email, adminPassword: password }), { mode: 0o600 });
  console.log(`campaign ${campaignId}\nsheet ${casterId}`);
}

main().then(() => prisma.$disconnect(), async (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
