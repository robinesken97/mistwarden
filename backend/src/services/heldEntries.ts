// Added for Mistwarden on 2027-01-01.
/**
 * What a sheet has of the library's DM only entries (services/librarySources.ts):
 * they stay readable to whoever may read the sheet, and to nobody else.
 *
 * An item and a spell are linked by id, and a sheet takes no link its editor
 * may not see (services/itemLinks.ts refuseUnknownLinks): only the link counts.
 * A class, subclass, species, background and feat a sheet knows by name. The
 * name alone counts only where no entry players may see has it, as it then
 * means that one; else the sheet must name the very source with the feature
 * (`origin.source`).
 *
 * A name somebody typed proves nothing. A save by who may not see DM only
 * entries notes on the sheet (`typedNames`, withTypedNames) every name it adds
 * that is none of an entry they may see, whether or not a DM only one has it,
 * so the note tells nothing. A noted name never counts. One without a note was
 * there before the notes, was open as it was taken, or is the DM's, and counts.
 *
 * Only a 5E sheet has any: the links, sources and names on another are checked
 * by nobody as it is saved (VOUCHES).
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { mappingName, type MappingRow } from '../utils/rules/effects/resync';
import { mappingsOnSheet } from '../utils/rules/effects/mappingsOnSheet';
import { ownerStillIn } from '../utils/characterCampaign';
import { playedBy, playsSheet } from '../utils/standIns';
import { sheetOriginNames } from './featureMappings';
import { nameKey } from '../utils/onePerName';
import { readFeatureEntries } from '../utils/featureEntries';
import { SRD_FEATURES } from '../utils/rules/effects/srdFeatures';
import { sheetItemLinks, sheetSpellLinks } from './itemLinks';
import { dmOnlyRule, type DmOnlyRule, type LibraryReader } from './librarySources';
import { sheetReadRule } from './sheetHp';
import { readChoicePicks } from '../utils/rules/effects/choices';
import type { ChoiceChange } from '../validators/characterChoices';

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A name as names are compared (utils/onePerName.ts): case and punctuation aside. */
const text = (v: unknown): string => (typeof v === 'string' ? nameKey({ name: v }).trim() : '');

/** The sheets that may say they have an entry: see the file's comment. */
export const VOUCHES = { gameSystem: 'FIFTH_EDITION' } as const;

/** The 5E sheets of the reader's own characters in the campaign, or with null of those in none. */
export async function ownSheets(campaignId: string | null, userId: string): Promise<unknown[]> {
  return (await prisma.character.findMany({ where: { AND: [playedBy(userId), { campaignId }, VOUCHES] }, select: { data: true } })).map((c) => c.data);
}

/** Whether a 5E sheet the reader may read whole, in the campaign or their own in none, `has` something. */
export async function heldOnReadableSheet(campaignId: string | null, reader: Pick<LibraryReader, 'userId'>, has: (sheet: unknown) => boolean): Promise<boolean> {
  if (!campaignId) return (await ownSheets(null, reader.userId)).some(has);
  const holding = (await prisma.character.findMany({ where: { campaignId, ...VOUCHES }, select: { id: true, userId: true, npc: true, data: true } })).filter((c) => has(c.data));
  if (holding.length === 0) return false;
  const member = await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: reader.userId, campaignId } }, select: { role: true } });
  if (!member) return false;
  const who = { userId: reader.userId, role: member.role };
  const { whole } = await sheetReadRule(campaignId, holding, [who]);
  for (const sheet of holding) if (whole(who, sheet) && (await ownerStillIn(sheet.userId, campaignId))) return true;
  return false;
}

/** A character's sheet as the reader may read it whole (GET /api/characters/:id), with the campaign it is read in and their place there; null where they may not. */
export async function sheetForReader(characterId: string, reader: LibraryReader) {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true, npc: true, campaignId: true, gameSystem: true, data: true } });
  if (!character) return null;
  const { campaignId, gameSystem, data } = character;
  const member = campaignId
    ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: reader.userId, campaignId } }, select: { role: true } })
    : null;
  const who = { userId: reader.userId, role: member?.role };
  const reads = playsSheet(reader.userId, character)
    || (!!campaignId && !!member && (await ownerStillIn(character.userId, campaignId)) && (await sheetReadRule(campaignId, [character], [who])).whole(who, character));
  // One whose owner left its campaign is read as in none.
  return reads ? { data, gameSystem, campaignId: member ? campaignId : null, isGm: member?.role === 'GM' } : null;
}

/** The names a sheet has of each kind it knows by name, lower case. */
export function namesOnSheet(sheet: unknown) {
  const s = rec(sheet);
  const entries = list(s.featuresAndTraits);
  const origins = entries.map((e) => rec(rec(e).origin));
  const from = (kind: string) => origins.flatMap((o) => (o.kind === kind ? [text(o.owner)] : []));
  const names = sheetOriginNames(sheet);
  const set = (...of: string[]) => new Set(of.map(text).filter(Boolean));
  return {
    classes: set(...names.classes, ...from('class')),
    subclasses: set(...names.subclasses, ...from('subclass')),
    species: set(names.race ?? '', ...from('species')),
    backgrounds: set(names.background ?? '', ...from('background')),
    // An entry's own name is a feat's only where it says it came from one, or does not say: a class feature of the name is none.
    feats: set(...from('feat'), ...entries.filter((e) => [undefined, 'feat'].includes(rec(rec(e).origin).kind as string | undefined)).map((e) => (typeof e === 'string' ? e : String(rec(e).name ?? '')))),
  };
}
export type NamedKind = keyof ReturnType<typeof namesOnSheet>;

type NamedRow = { name: string; source: string; data?: unknown };
/** The names a sheet may know a row by: its own; for a species also each subspecies', alone and before the species'. */
const namesOf = (row: { name: string; data?: unknown }): string[] =>
  [text(row.name), ...list(rec(row.data).subspecies).flatMap((s) => { const sub = text(rec(s).name); return sub ? [sub, `${sub} ${text(row.name)}`] : []; })];

const ORIGIN_KIND: Record<NamedKind, string> = { classes: 'class', subclasses: 'subclass', species: 'species', backgrounds: 'background', feats: 'feat' };
/** The sources a sheet's features name for the owner they came from, as "kind|owner|source". */
const sourcesOnSheet = (sheet: unknown): Set<string> => new Set(list(rec(sheet).featuresAndTraits)
  .map((e) => rec(rec(e).origin)).flatMap((o) => (typeof o.source === 'string' ? [`${text(o.kind)}|${text(o.owner)}|${o.source}`] : [])));

/** The names a save added that are of no entry its editor might see, as "kind|name". */
const typedOnSheet = (sheet: unknown): Set<string> => new Set(list(rec(sheet).typedNames).filter((n): n is string => typeof n === 'string'));
/** What a sheet says by name, as `typedNames` holds it: of each kind, each feature by its own name whatever it came from, and each option picked. A feature's word is not a feat's, which says what an entry is. */
function wordsOnSheet(sheet: unknown): Set<string> {
  const names = namesOnSheet(sheet);
  return new Set([
    ...(Object.keys(names) as NamedKind[]).flatMap((kind) => [...names[kind]].map((n) => `${kind}|${n}`)),
    ...optionWords(sheet),
  ]);
}
/** The names of a sheet's features, of the old `features` field too. */
const featureNames = (sheet: unknown): string[] => [...readFeatureEntries(rec(sheet).featuresAndTraits), ...readFeatureEntries(rec(sheet).features)].map((e) => e.name);
/** The words that say which options of a choice a sheet has (services/featureMappings.ts choiceRowsFor). */
const optionWords = (sheet: unknown): string[] => [
  ...featureNames(sheet).flatMap((name) => featureWord(name) ?? []),
  ...readChoicePicks(rec(sheet).choices).map(pickWord),
];
/** The parts of a feature's name an option is read off: all of it, what follows a prefix, and each in its parenthesis. "Uncanny Dodge" has no part "Dodge". */
const partsOf = (name: string): Set<string> => new Set([name, mappingName(name), name.slice(name.indexOf(':') + 1), ...name.split(/[(),:]/)].map(text));
const featureWord = (name: unknown): string | null => (text(name) ? `features|${text(name)}` : null);
const pickWord = (pick: { feature: string; option: string }): string => `choices|${pick.feature}|${pick.option}`;
/** Whether a feature of this name, or this pick, was typed onto the sheet (services/featureMappings.ts choiceRowsFor). */
export function typedRule(sheet: unknown): { feature: (name: string) => boolean; pick: (pick: { feature: string; option: string }) => boolean } {
  const typed = typedOnSheet(sheet);
  return { feature: (name) => typed.has(featureWord(name) ?? ''), pick: (pick) => typed.has(pickWord(pick)) };
}

export type HoldsRow = (sheet: unknown, kind: NamedKind, row: NamedRow) => boolean;

/** Whether a sheet has a DM only row it knows by name: see the file's comment. Reads the names of the rows the campaign's players may see once. */
export async function heldRule(campaignId: string | null, rule: DmOnlyRule): Promise<HoldsRow> {
  const where = { AND: [{ OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])] }, rule.without] };
  const select = { name: true } as const;
  const [classes, subclasses, species, backgrounds, feats] = await Promise.all([
    prisma.classTemplate.findMany({ where, select }), prisma.subclassTemplate.findMany({ where, select }), prisma.speciesTemplate.findMany({ where, select: { name: true, data: true } }),
    prisma.backgroundTemplate.findMany({ where, select }), prisma.featTemplate.findMany({ where, select }),
  ]);
  const names = (rows: Array<{ name: string; data?: unknown }>) => new Set(rows.flatMap(namesOf));
  const open: Record<NamedKind, Set<string>> = { classes: names(classes), subclasses: names(subclasses), species: names(species), backgrounds: names(backgrounds), feats: names(feats) };
  return (sheet, kind, row) => {
    const has = namesOnSheet(sheet)[kind];
    const named = sourcesOnSheet(sheet);
    const typed = typedOnSheet(sheet);
    return namesOf(row).some((n) => named.has(`${ORIGIN_KIND[kind]}|${n}|${row.source}`) || (has.has(n) && !open[kind].has(n) && !typed.has(`${kind}|${n}`)));
  };
}

/**
 * A sheet as its editor may save it, with the note of what was typed (`typedNames`; see the file's comment), which is the
 * server's: what the client sends of it is ignored. `before`: the stored sheet, null for a new one. The editor's own sheets
 * vouch for a name as well, so a character brought in again from its file keeps what the first one has.
 */
export async function withTypedNames<T>(campaignId: string | null, reader: LibraryReader, before: unknown, after: T): Promise<T> {
  if (!after || typeof after !== 'object' || Array.isArray(after)) return after;
  const { typedNames: _sent, ...sheet } = rec(after);
  const words = wordsOnSheet(sheet);
  const [had, noted] = [wordsOnSheet(before), typedOnSheet(before)];
  const typed = new Set([...noted].filter((w) => words.has(w)));
  const added = [...words].filter((w) => !had.has(w));
  const rule = added.length > 0 ? await dmOnlyRule(campaignId, reader) : null;
  if (rule && !rule.sees) {
    const known = await knownWords(reader.userId, campaignId, rule);
    for (const word of added) if (!known.has(word)) typed.add(word);
  }
  return { ...sheet, ...(typed.size > 0 && { typedNames: [...typed].sort() }) } as T;
}

/**
 * A sheet whose choices were changed (services/characterChoices.ts), with its note as withTypedNames leaves it. A feature may be
 * named anew for its picks, with what was typed into it and a pick's own text, so each new name of one is noted for who may not
 * see DM only entries, and for who may where it takes the place of a noted one. A pick among `changes` is not noted, and loses
 * the note it had: it was held to the options its maker is shown. Any other new pick was read off a feature's name (sheetPicks
 * in rules/effects/choices.ts), whoever makes the change, and is as much typed as that name is.
 */
export async function withWrittenNames(campaignId: string | null, reader: LibraryReader, changes: readonly ChoiceChange[], before: unknown, after: Record<string, unknown>, db?: Prisma.TransactionClient): Promise<Record<string, unknown>> {
  const { typedNames: _was, ...sheet } = after;
  const [had, words] = [wordsOnSheet(before), wordsOnSheet(sheet)];
  const rule = typedRule(before);
  const names = featureNames(before);
  const noted = names.filter(rule.feature);
  const asked = new Set(readChoicePicks(changes.filter((c) => c.action === 'pick' || c.action === 'swap').map((c) => ({ feature: c.feature, option: c.option }))).map(pickWord));
  // By whole words, as names are compared; one that is a whole part of a name nobody typed too is held by that.
  const says = (name: string, option: string) => ` ${text(name)} `.includes(` ${text(option)} `);
  const readOff = readChoicePicks(sheet.choices).filter((p) => !had.has(pickWord(p)) && !asked.has(pickWord(p))
    && noted.some((n) => says(n, p.option)) && !names.some((n) => !rule.feature(n) && partsOf(n).has(text(p.option))));
  const typed = new Set([...[...typedOnSheet(before)].filter((w) => words.has(w) && !asked.has(w)), ...readOff.map(pickWord)]);
  const added = featureNames(sheet).filter((n) => !had.has(featureWord(n) ?? ''));
  const sees = added.length === 0 || (await dmOnlyRule(campaignId, reader, db)).sees;
  const left = new Set(noted.filter((n) => !words.has(featureWord(n) ?? '')).map(mappingName));
  for (const name of added) if (!sees || left.has(mappingName(name))) typed.add(featureWord(name) ?? '');
  typed.delete('');
  return { ...sheet, ...(typed.size > 0 && { typedNames: [...typed].sort() }) };
}

/** The words of the server's entries a player may see, of the DM only ones a 5E sheet of their own has, and the options such a sheet has with no note. */
async function knownWords(userId: string, campaignId: string | null, rule: DmOnlyRule): Promise<Set<string>> {
  const args = { where: { campaignId: null }, select: { id: true, name: true, campaignId: true, source: true, dmOnly: true } } as const;
  const [classes, subclasses, species, backgrounds, feats, own, holds] = await Promise.all([
    prisma.classTemplate.findMany(args), prisma.subclassTemplate.findMany(args), prisma.speciesTemplate.findMany({ ...args, select: { ...args.select, data: true } }),
    prisma.backgroundTemplate.findMany(args), prisma.featTemplate.findMany(args),
    prisma.character.findMany({ where: { userId, ...VOUCHES }, select: { data: true } }), heldRule(campaignId, rule),
  ]);
  const rows = { classes, subclasses, species, backgrounds, feats } as Record<NamedKind, Array<(typeof feats)[number]>>;
  const options = own.flatMap((c) => { const typed = typedOnSheet(c.data); return optionWords(c.data).filter((word) => !typed.has(word)); });
  return new Set([...options, ...(Object.keys(rows) as NamedKind[]).flatMap((kind) => rows[kind]
    .filter((row) => !rule.kept(row) || own.some((c) => holds(c.data, kind, row)))
    .flatMap((row) => namesOf(row).map((n) => `${kind}|${n}`)))]);
}

/** `rows` with what the sheet has of DM only ones first, each in place of the rows of its name: the sheet means that one. */
export function heldFirst<T extends { id: string; name: string; className?: string }>(rows: T[], held: T[]): T[] {
  const key = (r: T) => nameKey(r);
  const taken = new Set(held.map(key));
  return held.length ? [...held, ...rows.filter((r) => !taken.has(key(r)))] : rows;
}

const MAPPED_KIND: Record<string, NamedKind | undefined> = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats' };

/**
 * Whether the sheet has the DM only entry a mapping (services/featureMappings.ts) is of. `rows`: the DM only library rows it
 * names; `alone`: no library row has the name at all (the entry was deleted, its rule stayed).
 */
export function holdsMapping(sheet: unknown, mapping: MappingRow, rows: ReadonlyArray<NamedRow & { id: string }>, source: string | null, alone: boolean, holds: HoldsRow): boolean {
  if (mapping.kind === 'item' || mapping.kind === 'spell') {
    const links = mapping.kind === 'item' ? sheetItemLinks(sheet) : sheetSpellLinks(sheet);
    return rows.some((r) => links.includes(r.id));
  }
  const kind = MAPPED_KIND[mapping.kind];
  if (!kind || !mappingsOnSheet(sheet, [mapping], (m) => m === mapping.mapping).length) return false;
  if (rows.length > 0) return rows.some((r) => holds(sheet, kind, r));
  const entries = list(rec(sheet).featuresAndTraits).map(rec).filter((e) => mappingName(String(e.name ?? '')) === mapping.name);
  if (source && entries.some((e) => rec(e.origin).source === source)) return true;
  // What the SRD has is in code, listed or not: a book's rule for it is the book's own.
  const srd = Object.keys(SRD_FEATURES).some((key) => key.startsWith(`${mapping.kind}:${mapping.owner}:`));
  return alone && !srd && mapping.owner !== '*' && holds(sheet, kind, { name: mapping.owner, source: source ?? '' });
}

/**
 * A spell as a client names it, for the lookups that follow (services/combatEvents.ts spellRowOf): a DM only row is found by its
 * id alone, so here the id of one is taken from who may not cast it, and given to who may and sent the name only. The DM may
 * (not of a practice campaign); anybody else where the row is among `linked`: what a sheet links, an item on it too (services/itemLinks.ts linkItemSpells). For the rest it is a name the library does not know.
 */
export async function askedSpell<T extends { id?: string | null; name?: string | null }>(campaignId: string, spell: T, gm: boolean, linked: () => Promise<readonly string[]>): Promise<T> {
  const named = spell.name?.trim();
  const rule = await dmOnlyRule(campaignId, { userId: '', isGm: gm });
  const either = [...(spell.id ? [{ id: spell.id }] : []), ...(named ? [{ name: { equals: named, mode: 'insensitive' as const } }] : [])];
  if (either.length === 0) return spell;
  const rows = (await prisma.spellTemplate.findMany({ where: { AND: [rule.marked, { OR: either }] }, select: { id: true, name: true, campaignId: true, source: true, dmOnly: true }, orderBy: [{ source: 'asc' }, { id: 'asc' }] })).filter(rule.kept);
  if (rows.length === 0) return spell;
  const links = rule.sees ? [] : await linked();
  const may = rows.filter((r) => rule.sees || links.includes(r.id));
  if (may.some((r) => r.id === spell.id)) return spell;
  const { id, ...rest } = spell;
  const asked = (rows.some((r) => r.id === id) ? rest : spell) as T;
  if (asked.id || !named || may.length === 0) return asked;
  // Sent by name alone: the DM's means a row players may see first, a sheet's the one it links.
  if (rule.sees && (await prisma.spellTemplate.findFirst({ where: { AND: [{ OR: [{ campaignId: null }, { campaignId }] }, rule.without, { name: { equals: named, mode: 'insensitive' } }] }, select: { id: true } }))) return asked;
  return { ...asked, id: may[0].id };
}

/** How long a spell read from a scroll stays its reader's to cast: the scroll is gone before the cast is asked for. */
const READ_MS = 10 * 60 * 1000;
let read: Array<{ campaignId: string; characterId: string; userId: string; spellId: string; until: number }> = [];

/** A scroll was read (services/itemUse.ts). Kept in this process, as the fight is. */
export function spellRead(campaignId: string, characterId: string, userId: string, spellId: string): void {
  const now = Date.now();
  read = [...read.filter((r) => r.until > now), { campaignId, characterId, userId, spellId, until: now + READ_MS }];
}
const justRead = (campaignId: string, by: { characterId: string } | { userId: string }): string[] =>
  read.filter((r) => r.campaignId === campaignId && r.until > Date.now() && ('userId' in by ? r.userId === by.userId : r.characterId === by.characterId)).map((r) => r.spellId);

/** askedSpell for a creature that casts: its own sheet is the one asked. */
export const askedByToken = <T extends { id?: string | null; name?: string | null }>(campaignId: string, spell: T, gm: boolean, characterId: string | null | undefined): Promise<T> =>
  askedSpell(campaignId, spell, gm, async () => (characterId
    ? [...(await prisma.character.findMany({ where: { id: characterId, campaignId, ...VOUCHES }, select: { data: true } })).flatMap((c) => sheetSpellLinks(c.data)), ...justRead(campaignId, { characterId })]
    : []));

/** askedSpell for what a member places themselves (an area): any sheet of theirs in the campaign. */
export const askedByMember = <T extends { id?: string | null; name?: string | null }>(campaignId: string, spell: T, gm: boolean, userId: string): Promise<T> =>
  askedSpell(campaignId, spell, gm, async () => [...(await ownSheets(campaignId, userId)).flatMap(sheetSpellLinks), ...justRead(campaignId, { userId })]);

/**
 * A sheet as its editor may save it: a feature's `origin.source` that names a DM only entry's book is taken off where the editor
 * may not see the entry and the stored sheet (`before`) does not name it so. That source is what makes a shared name mean the DM
 * only entry (heldRule), so nobody may write it onto a sheet to read one, as nobody may link an item so (services/itemLinks.ts).
 */
export async function withoutForeignSources<T>(campaignId: string | null, reader: LibraryReader, before: unknown, after: T): Promise<T> {
  const had = sourcesOnSheet(before);
  const added = [...sourcesOnSheet(after)].filter((s) => !had.has(s));
  if (added.length === 0) return after;
  const rule = await dmOnlyRule(campaignId, reader);
  if (rule.sees) return after;
  const sources = [...new Set(added.map((key) => key.split('|').slice(2).join('|')))];
  const args = { where: { campaignId: null, source: { in: sources } }, select: { id: true, name: true, campaignId: true, source: true, dmOnly: true } } as const;
  const [classes, subclasses, species, backgrounds, feats] = await Promise.all([
    prisma.classTemplate.findMany(args), prisma.subclassTemplate.findMany(args), prisma.speciesTemplate.findMany({ ...args, select: { ...args.select, data: true } }),
    prisma.backgroundTemplate.findMany(args), prisma.featTemplate.findMany(args),
  ]);
  const keys = (of: (row: (typeof feats)[number]) => boolean) => new Set(Object.entries({ classes, subclasses, species, backgrounds, feats }).flatMap(([kind, rows]) =>
    rows.filter(of).flatMap((r) => namesOf(r).map((n) => `${ORIGIN_KIND[kind as NamedKind]}|${n}|${r.source}`))));
  const [kept, open] = [keys(rule.kept), keys((r) => !rule.kept(r))];
  // A DM only book may say something of an owner it has no entry for (a rule of its own for an SRD class): that is its secret too.
  const ofBook = new Set(sources.filter((source) => rule.is({ id: '', campaignId: null, source, dmOnly: null })));
  const secret = (key: string, source: string) => !had.has(key) && !open.has(key) && (kept.has(key) || ofBook.has(source));
  const known = (entry: unknown) => {
    const { source, ...origin } = rec(rec(entry).origin);
    const key = `${text(origin.kind)}|${text(origin.owner)}|${source}`;
    return typeof source === 'string' && secret(key, source) ? { ...rec(entry), origin } : entry;
  };
  return { ...rec(after), featuresAndTraits: list(rec(after).featuresAndTraits).map(known) } as T;
}
