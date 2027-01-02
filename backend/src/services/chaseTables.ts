// Added for Mistwarden on 2027-01-02.
/**
 * What may be in the way in a chase: a random table of the campaign's like any other (routes/campaignTables.ts), whose rows say with `hindrance`
 * what gets past and what a failure costs. Two to begin with, in the app's own words; one is added to the campaign as the DM first
 * chooses it, and is theirs to change from then on.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { MAX_TABLES, type RowGives } from '../validators/randomTables';
import type { StoredTable, TableRow } from './randomTables';

interface Row { from: number; to: number; text: string; gives?: RowGives }
const PRONE = [{ name: 'Fallen', conditions: ['prone' as const] }];

const TOWN: Row[] = [
  { from: 1, to: 1, text: 'A porter steps out of a doorway under a stack of crates.', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 10 }, feet: 10 } } },
  { from: 2, to: 2, text: 'Soapy wash water slicks the cobbles at the corner.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 10 }, feet: 5 }, effects: PRONE } },
  { from: 3, to: 3, text: 'A wedding party fills the street from wall to wall.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 12 }, feet: 15 } } },
  { from: 4, to: 4, text: 'The alley ends at a garden wall.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 12 }, feet: 20 } } },
  { from: 5, to: 5, text: 'A yard dog takes this personally.', gives: { hindrance: { check: { kind: 'skill', skill: 'animalHandling', dc: 11 }, feet: 5 }, damage: [{ dice: '1d4', type: 'piercing' }] } },
  { from: 6, to: 6, text: 'Three lanes look the same, and one leads back.', gives: { hindrance: { check: { kind: 'skill', skill: 'perception', dc: 12 }, feet: 15 } } },
  { from: 7, to: 7, text: 'Two of the watch want to know what the hurry is.', gives: { hindrance: { check: { kind: 'skill', skill: 'persuasion', dc: 12 }, feet: 10 } } },
  { from: 8, to: 8, text: 'Scaffolding sways and sheds its roof tiles.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 12 } }, damage: [{ dice: '1d6', type: 'bludgeoning' }] } },
  { from: 9, to: 9, text: 'A cart rolls backwards down the slope.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 13 }, feet: 10 }, damage: [{ dice: '1d6', type: 'bludgeoning' }], effects: PRONE } },
  { from: 10, to: 10, text: 'Dye vats block the yard, and the planks across them are wet.', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 13 }, feet: 15 } } },
  { from: 11, to: 20, text: 'Nothing is in the way.' },
];
const WILD: Row[] = [
  { from: 1, to: 1, text: 'Roots lie across the path under a cover of leaves.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 10 }, feet: 5 }, effects: PRONE } },
  { from: 2, to: 2, text: 'A brook has cut the ground deeper than it looked.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 11 }, feet: 15 } } },
  { from: 3, to: 3, text: 'Brambles close over the trail.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 11 }, feet: 5 }, damage: [{ dice: '1d4', type: 'slashing' }] } },
  { from: 4, to: 4, text: 'The slope gives way in a slide of loose stones.', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 12 }, feet: 10 }, damage: [{ dice: '1d6', type: 'bludgeoning' }] } },
  { from: 5, to: 5, text: 'The firm grass turns out to be bog.', gives: { hindrance: { check: { kind: 'save', ability: 'str', dc: 12 }, feet: 20 } } },
  { from: 6, to: 6, text: 'Startled deer break across the way.', gives: { hindrance: { check: { kind: 'skill', skill: 'animalHandling', dc: 11 }, feet: 10 } } },
  { from: 7, to: 7, text: 'Mist in the hollow hides every landmark.', gives: { hindrance: { check: { kind: 'skill', skill: 'survival', dc: 12 }, feet: 15 } } },
  { from: 8, to: 8, text: 'A wasp nest hangs at head height.', gives: { hindrance: { check: { kind: 'save', ability: 'con', dc: 11 } }, damage: [{ dice: '1d4', type: 'poison' }] } },
  { from: 9, to: 9, text: 'A fallen trunk bars the only gap in the thicket.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 12 }, feet: 10 } } },
  { from: 10, to: 10, text: 'The ground drops away behind a low hedge.', gives: { hindrance: { check: { kind: 'skill', skill: 'perception', dc: 13 }, feet: 10 }, damage: [{ dice: '1d6', type: 'bludgeoning' }], effects: PRONE } },
  { from: 11, to: 20, text: 'Nothing is in the way.' },
];
export const CHASE_TABLES: Readonly<Record<'town' | 'wild', { name: string; die: string; rows: Row[] }>> = {
  town: { name: 'Chase: town', die: 'd20', rows: TOWN },
  wild: { name: 'Chase: wild', die: 'd20', rows: WILD },
};

/** The id of the campaign's table: one of theirs, or the one of the app's name, added where there is none. Null for one that is not theirs, or where the campaign is full. */
export async function chaseTableId(campaignId: string, wanted: string): Promise<string | null> {
  const own = wanted === 'town' || wanted === 'wild' ? CHASE_TABLES[wanted] : null;
  if (!own) return (await prisma.campaignTable.findFirst({ where: { id: wanted, campaignId }, select: { id: true } }))?.id ?? null;
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // The lock the campaign's tables are written under (routes/campaignTables.ts).
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const tables = await tx.campaignTable.findMany({ where: { campaignId }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
    const there = tables.find((t) => t.name.trim().toLowerCase() === own.name.toLowerCase());
    if (there) return there.id;
    if (tables.length >= MAX_TABLES) return null;
    return (await tx.campaignTable.create({ data: { campaignId, name: own.name, die: own.die, rows: toJson(own.rows) } })).id;
  });
}

/** The chase's table with those its rows can go on to; null where it is gone. */
export async function chaseTable(campaignId: string, tableId: string | null): Promise<{ table: StoredTable; tables: Map<string, StoredTable> } | null> {
  if (!tableId) return null;
  const tables = new Map((await prisma.campaignTable.findMany({ where: { campaignId } })).map((t): [string, StoredTable] => [t.id, { id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[] }]));
  const table = tables.get(tableId);
  return table ? { table, tables } : null;
}
