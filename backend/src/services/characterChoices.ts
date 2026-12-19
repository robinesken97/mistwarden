// Added for Mistwarden on 2026-12-18.
/**
 * A character's choices (rules/effects/choices.ts): the options picked for a
 * feature that lets the character choose from a list, read and changed on the
 * server, which holds the instance's mappings (services/featureMappings.ts).
 *
 * - List: every choice the sheet has, the open ones included; with a class
 *   and a level, also what that level opens (the level-up's choice step),
 *   read off the sheet as it would be.
 * - Change: pick, take back, or replace one (where the choice allows it), on
 *   the row read afresh under its lock. The touched feature entries and the
 *   picks are checked as a sheet save checks them.
 *
 * Who: the character's owner, or the GM of its campaign while the owner is in
 * it; never a spectator; a 5E sheet (featureMappings.ts syncAccess).
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import {
  levelUpChoices, pickChoice, readChoicePicks, sheetChoices, swapChoice, unpickChoice, withClassLevel,
  type ChoiceResult, type ChoiceView, type LearnSpells, type LevelUpChoice,
} from '../utils/rules/effects';
import { fifthEditionCharacterDataSchema } from '../validators/game-systems/fifthEdition.schema';
import { fifthEditionFeatureEntrySchema } from '../validators/game-systems/featureEntry.schema';
import type { ChoiceChange } from '../validators/characterChoices';
import { mappingRows } from './featureMappings';

type Refusal = { ok: false; status: 400 | 404; error: string };
const notHere: Refusal = { ok: false, status: 404, error: 'Character not found' };

/** The choices of a stored character; with `levelUp`, what taking that class to that level opens. */
export async function listChoices(characterId: string, levelUp?: { className: string; level: number }): Promise<{ ok: true; choices: ChoiceView[]; levelUp?: LevelUpChoice[] } | Refusal> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } });
  if (!character) return notHere;
  const rows = await mappingRows();
  return {
    ok: true,
    choices: sheetChoices(character.data, rows),
    ...(levelUp && { levelUp: levelUpChoices(character.data, withClassLevel(character.data, levelUp.className, levelUp.level), rows) }),
  };
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The written sheet's new or renamed feature entries and its picks, checked as a save checks them; the first refusal, or null. */
function writeRefusal(before: unknown, after: Record<string, unknown>): string | null {
  const old = new Set((Array.isArray(rec(before).featuresAndTraits) ? (rec(before).featuresAndTraits as unknown[]) : []).map((e) => JSON.stringify(e)));
  for (const entry of Array.isArray(after.featuresAndTraits) ? after.featuresAndTraits : []) {
    if (old.has(JSON.stringify(entry))) continue;
    const parsed = fifthEditionFeatureEntrySchema.safeParse(entry);
    if (!parsed.success) return `${rec(entry).name ?? 'A feature'}: ${parsed.error.issues[0]?.message ?? 'does not check'}`;
  }
  const lists = fifthEditionCharacterDataSchema.pick({ choices: true, featuresAndTraits: true }).safeParse({ choices: after.choices, featuresAndTraits: after.featuresAndTraits });
  return lists.success ? null : (lists.error.issues[0]?.message ?? 'The choices do not check');
}

/** One change to a character's choices, made on the row under its lock. */
type Changed = { ok: true; character: Character; view: ChoiceView; learn?: LearnSpells };
export async function changeChoice(characterId: string, change: ChoiceChange): Promise<Changed | Refusal> {
  const rows = await mappingRows();
  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<Changed | Refusal> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return notHere;
    let result: ChoiceResult;
    if (change.action === 'pick') result = pickChoice(fresh.data, rows, change);
    else if (change.action === 'unpick') result = unpickChoice(fresh.data, rows, change);
    else result = swapChoice(fresh.data, rows, change);
    if (!result.ok) return { ok: false, status: 400, error: result.error };
    // A sheet with no picks left keeps no empty list.
    const sheet = readChoicePicks(result.sheet.choices).length ? result.sheet : (({ choices: _none, ...rest }) => rest)(result.sheet);
    const refusal = writeRefusal(fresh.data, sheet);
    if (refusal) return { ok: false, status: 400, error: refusal };
    const character = await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheet) } });
    return { ok: true, character, view: result.view, ...(result.learn && { learn: result.learn }) };
  });
}
