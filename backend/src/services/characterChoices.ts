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
 *   the row read afresh under its lock; learn a spell through a picked option
 *   (Pact of the Tome's cantrips), read from the library the character's
 *   campaign shows, or forget one. One change, or a list of them (a picker's
 *   whole draft) written as one or not at all. The touched feature entries, the picks and
 *   the spellcasting are checked as a sheet save checks them.
 *
 * Who: the character's owner, or the GM of its campaign while the owner is in
 * it; never a spectator; a 5E sheet (featureMappings.ts syncAccess).
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import {
  changeChoices, levelUpChoices, readChoicePicks, sheetChoices, withClassLevel,
  type ChoiceStep, type ChoiceView, type LearnSpells, type LevelUpChoice,
} from '../utils/rules/effects';
import { sheetChanges } from '../utils/rules/sheetChanges';
import { castingClasses } from '../utils/rules/spellAbility';
import { fifthEditionCharacterDataSchema } from '../validators/game-systems/fifthEdition.schema';
import { fifthEditionFeatureEntrySchema } from '../validators/game-systems/featureEntry.schema';
import type { ChoiceChange } from '../validators/characterChoices';
import { mappingRows } from './featureMappings';
import { campaignLibrary } from './librarySources';
import { visibleFrom } from './spellLibrary';

type Refusal = { ok: false; status: 400 | 404; error: string };
const notHere: Refusal = { ok: false, status: 404, error: 'Character not found.' };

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
  // The spells only where the change wrote them (a learned cantrip): an old sheet's own spellcasting is not this change's to refuse.
  if (JSON.stringify(rec(before).spellcasting) !== JSON.stringify(after.spellcasting)) {
    const casting = fifthEditionCharacterDataSchema.pick({ spellcasting: true }).safeParse({ spellcasting: after.spellcasting });
    if (!casting.success) return casting.error.issues[0]?.message ?? 'The spells do not check';
  }
  const lists = fifthEditionCharacterDataSchema.pick({ choices: true, featuresAndTraits: true }).safeParse({ choices: after.choices, featuresAndTraits: after.featuresAndTraits });
  return lists.success ? null : (lists.error.issues[0]?.message ?? 'The choices do not check');
}

/** A spell of the library the character's campaign shows (the instance's alone for one in none), as a learned spell is written. */
async function librarySpell(tx: Prisma.TransactionClient, campaignId: string | null, spellId: string) {
  const where: Prisma.SpellTemplateWhereInput = campaignId
    ? { AND: [{ id: spellId }, visibleFrom(campaignId), (await campaignLibrary(campaignId)).hidden] }
    : { id: spellId, ...visibleFrom(null) };
  const spell = await tx.spellTemplate.findFirst({ where, select: { id: true, name: true, level: true, classes: true, ritual: true, concentration: true } });
  return spell && { name: spell.name, level: spell.level, classes: spell.classes, ritual: spell.ritual, concentration: spell.concentration, librarySpellId: spell.id };
}

/** The rows a pick wrote by name (a land's Circle Spells), with the library's level, ritual and concentration where it has the spell. */
async function withLibrarySpells(tx: Prisma.TransactionClient, campaignId: string | null, sheet: Record<string, unknown>): Promise<Record<string, unknown>> {
  const casting = rec(sheet.spellcasting);
  const spells = Array.isArray(casting.spells) ? casting.spells.map(rec) : [];
  const bare = (s: Record<string, unknown>) => !!s.fromChoice && s.alwaysPrepared === true && !s.librarySpellId && typeof s.name === 'string';
  const names = spells.filter(bare).map((s) => s.name as string);
  if (names.length === 0) return sheet;
  const found = await tx.spellTemplate.findMany({
    where: { AND: [{ name: { in: names, mode: 'insensitive' } }, visibleFrom(campaignId), ...(campaignId ? [(await campaignLibrary(campaignId)).hidden] : [])] },
    select: { id: true, name: true, level: true, ritual: true, concentration: true }, orderBy: { id: 'asc' },
  });
  const of = (name: unknown) => found.find((f) => f.name.toLowerCase() === String(name).toLowerCase());
  return { ...sheet, spellcasting: { ...casting, spells: spells.map((s) => {
    const lib = bare(s) ? of(s.name) : undefined;
    return lib ? { ...s, level: lib.level, ritual: lib.ritual, concentration: lib.concentration, librarySpellId: lib.id } : s;
  }) } };
}

/** The library's class lists of the spells whose rows name no class, read only for a character of several casting classes: whose they are (withAlwaysPrepared). */
async function spellListsOf(tx: Prisma.TransactionClient, campaignId: string | null, data: unknown): Promise<(name: string) => string[] | undefined> {
  const spells = rec(rec(data).spellcasting).spells;
  const names = castingClasses(data).length < 2 || !Array.isArray(spells) ? [] : spells.map(rec).flatMap((s) => (!s.class && typeof s.name === 'string' ? [s.name] : []));
  const found = names.length === 0 ? [] : await tx.spellTemplate.findMany({
    where: { AND: [{ name: { in: names, mode: 'insensitive' } }, visibleFrom(campaignId), ...(campaignId ? [(await campaignLibrary(campaignId)).hidden] : [])] },
    select: { name: true, classes: true }, orderBy: { id: 'asc' },
  });
  return (name) => found.find((f) => f.name.toLowerCase() === name.toLowerCase())?.classes;
}

/** `changes` made on a sheet in order, held to the choices' own rules and checked as a save checks them: all of them, or none. */
async function applyChoices(tx: Prisma.TransactionClient, campaignId: string | null, data: unknown, changes: readonly ChoiceChange[], rows: Awaited<ReturnType<typeof mappingRows>>) {
  const steps: ChoiceStep[] = [];
  for (const change of changes) {
    if (change.action !== 'learn') { steps.push(change); continue; }
    const spell = await librarySpell(tx, campaignId, change.spellId);
    if (!spell) return { ok: false, status: 400, error: 'That spell is not in the library.' } as const;
    steps.push({ action: 'learn', feature: change.feature, option: change.option, spell });
  }
  const result = changeChoices(data, rows, steps as [ChoiceStep, ...ChoiceStep[]], await spellListsOf(tx, campaignId, data));
  if (!result.ok) return { ok: false, status: 400, error: result.error } as const;
  // A sheet with no picks left keeps no empty list.
  const kept = readChoicePicks(result.sheet.choices).length ? result.sheet : (({ choices: _none, ...rest }) => rest)(result.sheet);
  const sheet = await withLibrarySpells(tx, campaignId, kept);
  const refusal = writeRefusal(data, sheet);
  if (refusal) return { ok: false, status: 400, error: refusal } as const;
  return { ok: true, sheet, view: result.view, learn: result.learn } as const;
}

/**
 * The picks a save brings (the level-up's, the builder's), made on the sheet it sends as the picker makes them
 * (routes/characters.ts). With `levelUp`, what they change is added to the sheet's last level-up entry, so that Undo
 * takes it back with the level.
 */
export async function choicesOnSave(campaignId: string | null, data: unknown, changes: readonly ChoiceChange[], levelUp = false) {
  const made = await applyChoices(prisma, campaignId, data, changes, await mappingRows());
  if (!made.ok || !levelUp) return made;
  const { levelUps: _sent, ...was } = rec(data);
  const { levelUps, ...now } = made.sheet;
  const entries = [...(levelUps as Array<{ changes: unknown[] }>)];
  const last = entries[entries.length - 1];
  entries[entries.length - 1] = { ...last, changes: [...last.changes, ...sheetChanges(was, now)] };
  // The schema's own limit on what an entry holds, before a sheet is stored that no later save would take.
  const checked = fifthEditionCharacterDataSchema.pick({ levelUps: true }).safeParse({ levelUps: entries });
  if (!checked.success) return { ok: false, status: 400, error: checked.error.issues[0]?.message ?? 'The level-up does not check' } as const;
  return { ...made, sheet: { ...made.sheet, levelUps: entries } };
}

/** The changes to a character's choice, made in order on the row under its lock: all of them, or none. */
type Changed = { ok: true; character: Character; view: ChoiceView; learn?: LearnSpells };
export async function changeChoice(characterId: string, changes: readonly [ChoiceChange, ...ChoiceChange[]]): Promise<Changed | Refusal> {
  const rows = await mappingRows();
  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<Changed | Refusal> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return notHere;
    const made = await applyChoices(tx, fresh.campaignId, fresh.data, changes, rows);
    if (!made.ok) return made;
    const character = await tx.character.update({ where: { id: characterId }, data: { data: toJson(made.sheet) } });
    return { ok: true, character, view: made.view, ...(made.learn && { learn: made.learn }) };
  });
}
