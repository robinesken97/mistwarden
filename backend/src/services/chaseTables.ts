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
  { from: 1, to: 6, text: 'Nothing is in the way.' },
  { from: 7, to: 8, text: 'Washing lines hang low across the lane.', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 10 }, feet: 10 } } },
  { from: 9, to: 9, text: 'A painter and the ladder take up the only gap.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 11 }, feet: 5 }, damage: [{ dice: '1d4', type: 'bludgeoning' }] } },
  { from: 10, to: 11, text: 'Three lanes look the same, and one leads back.', gives: { hindrance: { check: { kind: 'skill', skill: 'investigation', dc: 12 }, feet: 15 } } },
  { from: 12, to: 12, text: 'The drawbridge over the canal is on its way up.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 13 }, feet: 20 } } },
  { from: 13, to: 14, text: 'The alley ends at a garden wall.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 12 }, feet: 15 } } },
  { from: 15, to: 15, text: 'Scaffolding sways and sheds its roof tiles.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 12 } }, damage: [{ dice: '1d6', type: 'bludgeoning' }] } },
  { from: 16, to: 16, text: 'A clerk takes the runner for a witness who is late, and holds on to the sleeve.', gives: { hindrance: { check: { kind: 'skill', skill: 'persuasion', dc: 11 }, feet: 10 } } },
  { from: 17, to: 18, text: 'The new paving is still wet mortar.', gives: { hindrance: { check: { kind: 'save', ability: 'str', dc: 11 }, feet: 10 } } },
  { from: 19, to: 19, text: 'Dye vats fill the yard, and only planks lead across.', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 13 }, feet: 15 } } },
  { from: 20, to: 20, text: 'A cellar hatch gives way underfoot.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 13 }, feet: 5 }, damage: [{ dice: '1d4', type: 'bludgeoning' }], effects: PRONE } },
];
const WILD: Row[] = [
  { from: 1, to: 6, text: 'Nothing is in the way.' },
  { from: 7, to: 8, text: 'The ford is deeper than it looked.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 11 }, feet: 15 } } },
  { from: 9, to: 9, text: 'Under a crust of ash an old charcoal pit still glows.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 12 }, feet: 5 }, damage: [{ dice: '1d4', type: 'fire' }] } },
  { from: 10, to: 11, text: 'The firm grass turns out to be bog.', gives: { hindrance: { check: { kind: 'save', ability: 'str', dc: 12 }, feet: 15 } } },
  { from: 12, to: 12, text: 'Mist in the hollow hides every landmark.', gives: { hindrance: { check: { kind: 'skill', skill: 'survival', dc: 12 }, feet: 15 } } },
  { from: 13, to: 14, text: 'A fallen trunk bars the only gap in the thicket.', gives: { hindrance: { check: { kind: 'skill', skill: 'athletics', dc: 12 }, feet: 10 } } },
  { from: 15, to: 15, text: 'The wind throws dead branches down.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 12 } }, damage: [{ dice: '1d6', type: 'bludgeoning' }] } },
  { from: 16, to: 16, text: 'Young birches stand too close to run between.', gives: { hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 12 }, feet: 10 } } },
  { from: 17, to: 18, text: 'The grass of the meadow is taller than a person.', gives: { hindrance: { check: { kind: 'skill', skill: 'perception', dc: 12 }, feet: 10 } } },
  { from: 19, to: 19, text: 'Hot springs steam across the rocks.', gives: { hindrance: { check: { kind: 'save', ability: 'con', dc: 11 }, feet: 5 }, damage: [{ dice: '1d4', type: 'fire' }] } },
  { from: 20, to: 20, text: 'Ice lies under the first snow.', gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 11 }, feet: 5 }, effects: PRONE } },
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
