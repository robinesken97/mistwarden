/**
 * Level training (the table rule levelUpTraining, services/downtime.ts) belongs to the campaign it was done in: a character
 * that leaves, moves or is taken out forgets what it finished (`trainedForLevel`) and what it had begun.
 */

import type { Prisma } from '@prisma/client';
import { toJson } from '../utils/prisma-json';
import { withoutLevelTraining } from '../utils/travelFields';

export async function forgetLevelTraining(tx: Prisma.TransactionClient, where: Prisma.CharacterWhereInput): Promise<void> {
  for (const { id, data, trainedForLevel } of await tx.character.findMany({ where, select: { id: true, data: true, trainedForLevel: true } })) {
    const sheet = withoutLevelTraining(data);
    if (sheet || trainedForLevel !== null) await tx.character.update({ where: { id }, data: { trainedForLevel: null, ...(sheet && { data: toJson(sheet) }) } });
  }
}
