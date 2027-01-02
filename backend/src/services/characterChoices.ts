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
  changeChoices, imbueItem, levelUpChoices, readChoicePicks, sheetChoices, withClassLevel,
  type ChoiceStep, type ChoiceView, type LearnSpells, type LevelUpChoice,
} from '../utils/rules/effects';
import { sheetChanges } from '../utils/rules/sheetChanges';
import { castingClasses } from '../utils/rules/spellAbility';
import { fifthEditionCharacterDataSchema } from '../validators/game-systems/fifthEdition.schema';
import { fifthEditionFeatureEntrySchema } from '../validators/game-systems/featureEntry.schema';
import type { ChoiceChange, ImbueRequest } from '../validators/characterChoices';
import { choiceRowsFor } from './featureMappings';
import { hiddenRows, tellSecretsChanged, writeHiddenRow } from './itemSecrets';
import { campaignLibrary, dmOnlyRule, SERVER, type LibraryReader } from './librarySources';
import { withWrittenNames } from './heldEntries';
import { sheetSpellLinks } from './itemLinks';
import { visibleFrom } from './spellLibrary';

type Refusal = { ok: false; status: 400 | 404; error: string };
const notHere: Refusal = { ok: false, status: 404, error: 'Character not found.' };

/** The choices of a stored character; with `levelUp`, what taking that class to that level opens. */
export async function listChoices(characterId: string, reader: LibraryReader, levelUp?: { className: string; level: number }): Promise<{ ok: true; choices: ChoiceView[]; levelUp?: LevelUpChoice[] } | Refusal> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true, campaignId: true } });
  if (!character) return notHere;
  const rows = await choiceRowsFor(character.campaignId, reader, character.data);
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
async function librarySpell(tx: Prisma.TransactionClient, campaignId: string | null, reader: LibraryReader, spellId: string) {
  const where: Prisma.SpellTemplateWhereInput = campaignId
    ? { AND: [{ id: spellId }, visibleFrom(campaignId), (await campaignLibrary(campaignId, reader)).hidden] }
    : { AND: [{ id: spellId }, visibleFrom(null), (await dmOnlyRule(null, reader)).where] };
  const spell = await tx.spellTemplate.findFirst({ where, select: { id: true, name: true, level: true, classes: true, ritual: true, concentration: true } });
  return spell && { name: spell.name, level: spell.level, classes: spell.classes, ritual: spell.ritual, concentration: spell.concentration, librarySpellId: spell.id };
}

/** The rows a pick wrote by name (a land's Circle Spells), with the library's level, ritual and concentration where it has the spell. */
async function withLibrarySpells(tx: Prisma.TransactionClient, campaignId: string | null, reader: LibraryReader, sheet: Record<string, unknown>): Promise<Record<string, unknown>> {
  const casting = rec(sheet.spellcasting);
  const spells = Array.isArray(casting.spells) ? casting.spells.map(rec) : [];
  const bare = (s: Record<string, unknown>) => !!s.fromChoice && s.alwaysPrepared === true && !s.librarySpellId && typeof s.name === 'string';
  const names = spells.filter(bare).map((s) => s.name as string);
  if (names.length === 0) return sheet;
  const found = await tx.spellTemplate.findMany({
    where: { AND: [{ name: { in: names, mode: 'insensitive' } }, visibleFrom(campaignId), campaignId ? (await campaignLibrary(campaignId, reader)).hidden : (await dmOnlyRule(null, reader)).where] },
    select: { id: true, name: true, level: true, ritual: true, concentration: true }, orderBy: { id: 'asc' },
  });
  const of = (name: unknown) => found.find((f) => f.name.toLowerCase() === String(name).toLowerCase());
  return { ...sheet, spellcasting: { ...casting, spells: spells.map((s) => {
    const lib = bare(s) ? of(s.name) : undefined;
    return lib ? { ...s, level: lib.level, ritual: lib.ritual, concentration: lib.concentration, librarySpellId: lib.id } : s;
  }) } };
}

/** The library's class lists of the spells whose rows name no class, read only for a character of several casting classes: whose they are (withAlwaysPrepared). */
async function spellListsOf(tx: Prisma.TransactionClient, campaignId: string | null, reader: LibraryReader, data: unknown): Promise<(name: string) => string[] | undefined> {
  const spells = rec(rec(data).spellcasting).spells;
  const names = castingClasses(data).length < 2 || !Array.isArray(spells) ? [] : spells.map(rec).flatMap((s) => (!s.class && typeof s.name === 'string' ? [s.name] : []));
  const found = names.length === 0 ? [] : await tx.spellTemplate.findMany({
    where: { AND: [{ name: { in: names, mode: 'insensitive' } }, visibleFrom(campaignId), ...(campaignId ? [(await campaignLibrary(campaignId, SERVER)).hidden] : [])] },
    select: { id: true, campaignId: true, source: true, dmOnly: true, name: true, classes: true }, orderBy: { id: 'asc' },
  });
  const rule = await dmOnlyRule(campaignId, reader);
  const links = sheetSpellLinks(data);
  return (name) => rule.open(found.filter((f) => f.name.toLowerCase() === name.toLowerCase() && (rule.sees || !rule.kept(f) || links.includes(f.id))))[0]?.classes;
}

/** The DMs' open lists of its unidentified items are out of date, once the change is stored (services/itemSecrets.ts). */
async function toldSecrets<T extends Changed | Refusal>(done: T, wroteHidden: boolean): Promise<T> {
  if (done.ok && wroteHidden && done.character.campaignId) await tellSecretsChanged(done.character.campaignId, done.character.id);
  return done;
}

/**
 * `changes` made on a sheet in order, held to the choices' own rules and checked as a save checks them: all of them, or none.
 * `hidden`: the sheet with the rows behind its unidentified items (withHiddenRows); `whole` is that sheet changed, to store them.
 */
async function applyChoices(tx: Prisma.TransactionClient, campaignId: string | null, reader: LibraryReader, data: unknown, changes: readonly ChoiceChange[], rows: Awaited<ReturnType<typeof choiceRowsFor>>, hidden?: Pick<Awaited<ReturnType<typeof withHiddenRows>>, 'sheet' | 'off'>) {
  const steps: ChoiceStep[] = [];
  for (const change of changes) {
    if (change.action !== 'learn') { steps.push(change); continue; }
    const spell = await librarySpell(tx, campaignId, reader, change.spellId);
    if (!spell) return { ok: false, status: 400, error: 'That spell is not in the library.' } as const;
    steps.push({ action: 'learn', feature: change.feature, option: change.option, spell });
  }
  const result = changeChoices(hidden?.sheet ?? data, rows, steps as [ChoiceStep, ...ChoiceStep[]], await spellListsOf(tx, campaignId, reader, data));
  if (!result.ok) return { ok: false, status: 400, error: result.error } as const;
  const { sheet: changed, view } = hidden ? hidden.off(result.sheet, result.view) : result;
  // A sheet with no picks left keeps no empty list.
  const kept = readChoicePicks(changed.choices).length ? changed : (({ choices: _none, ...rest }) => rest)(changed);
  const sheet = await withWrittenNames(campaignId, reader, changes, data, await withLibrarySpells(tx, campaignId, reader, kept), tx);
  const refusal = writeRefusal(data, sheet);
  if (refusal) return { ok: false, status: 400, error: refusal } as const;
  return { ok: true, sheet, whole: result.sheet, view, learn: result.learn } as const;
}

/**
 * The picks a save brings (the level-up's, the builder's), made on the sheet it sends as the picker makes them
 * (routes/characters.ts). With `levelUp`, what they change is added to the sheet's last level-up entry, so that Undo
 * takes it back with the level.
 */
export async function choicesOnSave(campaignId: string | null, reader: LibraryReader, data: unknown, changes: readonly ChoiceChange[], levelUp = false) {
  const made = await applyChoices(prisma, campaignId, reader, data, changes, await choiceRowsFor(campaignId, reader, data));
  if (!made.ok || !levelUp) return made;
  // The note of typed names is the server's, and no change of the level's.
  const { levelUps: _sent, typedNames: _noted, ...was } = rec(data);
  const { levelUps, typedNames: _notes, ...now } = made.sheet;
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

/**
 * The sheet with the true rows behind its unidentified items at the end of its inventory, so that an option in one of them
 * counts (services/itemSecrets.ts); `off` takes them off again, out of the answer too, and `write` stores those that changed and says whether any did.
 */
async function withHiddenRows(tx: Prisma.TransactionClient, fresh: Character) {
  const hidden = await hiddenRows(tx, fresh.campaignId, fresh.id);
  const { inventory } = rec(fresh.data);
  const shown = Array.isArray(inventory) ? inventory.length : 0;
  if (hidden.length === 0) return { sheet: fresh.data as unknown, shown, off: (sheet: Record<string, unknown>, view: ChoiceView) => ({ sheet, view }), write: async () => false };
  return {
    sheet: { ...rec(fresh.data), inventory: [...(shown > 0 ? (inventory as unknown[]) : []), ...hidden.map((h) => h.row)] } as unknown, shown,
    write: async (sheet: Record<string, unknown>) => {
      const all = sheet.inventory as Record<string, unknown>[];
      const changed = hidden.flatMap(({ id, row }, i) => (JSON.stringify(all[shown + i]) === JSON.stringify(row) ? [] : [{ id, row: all[shown + i] }]));
      for (const { id, row } of changed) await writeHiddenRow(tx, id, row);
      return changed.length > 0;
    },
    off: (sheet: Record<string, unknown>, view: ChoiceView) => {
      const all = sheet.inventory as Record<string, unknown>[];
      const { inventory: _all, ...rest } = sheet;
      return {
        sheet: inventory === undefined ? rest : { ...sheet, inventory: Array.isArray(inventory) ? all.slice(0, shown) : inventory },
        view: view.imbue ? { ...view, imbue: { ...view.imbue, items: view.imbue.items.filter((item) => item.index < shown) } } : view,
      };
    },
  };
}

/** A picked option put into an item, or taken out of it (rules/effects/choices.ts imbueItem), on the row under its lock. */
export async function imbue(characterId: string, reader: LibraryReader, change: ImbueRequest): Promise<Changed | Refusal> {
  let wroteHidden = false;
  const done = await prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<Changed | Refusal> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return notHere;
    const rows = await choiceRowsFor(fresh.campaignId, reader, fresh.data);
    const hidden = await withHiddenRows(tx, fresh);
    // A place past the inventory the asker sees is no row, whatever lies behind it.
    const result = imbueItem(change.item && change.item.index >= hidden.shown ? fresh.data : hidden.sheet, rows, change);
    if (!result.ok) return { ok: false, status: 400, error: result.error };
    const { sheet, view } = hidden.off(result.sheet, result.view);
    const checked = fifthEditionCharacterDataSchema.pick({ inventory: true }).safeParse({ inventory: sheet.inventory });
    const refusal = checked.success ? writeRefusal(fresh.data, sheet) : checked.error.issues[0]?.message ?? 'The inventory does not check';
    if (refusal) return { ok: false, status: 400, error: refusal };
    if (!(change.item && change.item.index >= hidden.shown)) wroteHidden = await hidden.write(result.sheet);
    return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheet) } }), view };
  });
  return toldSecrets(done, wroteHidden);
}

/** The changes to a character's choice, made in order on the row under its lock: all of them, or none. */
export async function changeChoice(characterId: string, reader: LibraryReader, changes: readonly [ChoiceChange, ...ChoiceChange[]]): Promise<Changed | Refusal> {
  let wroteHidden = false;
  const done = await prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<Changed | Refusal> => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return notHere;
    const rows = await choiceRowsFor(fresh.campaignId, reader, fresh.data);
    const hidden = await withHiddenRows(tx, fresh);
    const made = await applyChoices(tx, fresh.campaignId, reader, fresh.data, changes, rows, hidden);
    if (!made.ok) return made;
    wroteHidden = await hidden.write(made.whole);
    const character = await tx.character.update({ where: { id: characterId }, data: { data: toJson(made.sheet) } });
    return { ok: true, character, view: made.view, ...(made.learn && { learn: made.learn }) };
  });
  return toldSecrets(done, wroteHidden);
}
