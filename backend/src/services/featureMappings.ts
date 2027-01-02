// Added for Mistwarden on 2026-12-12.
/**
 * The instance's feature mappings (the FeatureMapping table) and the feature
 * re-sync of one character (rules/effects/resync.ts).
 *
 * - Mappings: read by everyone's re-sync, written by a platform admin only
 *   (routes/admin.ts, the MCP's set_feature_mapping). Keyed by kind, owner
 *   and name, never by a template row, so they outlast a book's deletion,
 *   re-import and an SRD re-seed.
 * - Re-sync: the character's owner, or the GM of its campaign (while the owner
 *   is still in it), never a spectator; a 5E sheet. The items of its
 *   inventory get their mapping's effects with it. A dry run answers what
 *   would change and writes nothing; otherwise the change is made on the row
 *   read afresh under its lock.
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { ownerStillIn } from '../utils/characterCampaign';
import { resyncFeatures, type MappingRow, type OriginLibrary, type ResyncResult } from '../utils/rules/effects';
import { sheetClassLevels } from '../utils/rules/fifthEdition';
import { SRD_FEATURES, type FeatureMapping } from '../utils/rules/effects/srdFeatures';
import { readChoicePicks } from '../utils/rules/effects/choices';
import { readFeatureEntries } from '../utils/featureEntries';
import { mappingsOnSheet } from '../utils/rules/effects/mappingsOnSheet';
import { fifthEditionFeatureEntrySchema } from '../validators/game-systems/featureEntry.schema';
import { mappingName } from '../utils/rules/effects/resync';
import { heldRule, holdsMapping, typedRule, type NamedKind } from './heldEntries';
import { dmOnlyRule, type DmOnlyRule, type LibraryReader } from './librarySources';
import { featureMappingSchema, riderWarnings, type FeatureMappingWrite } from '../validators/featureMappings';

export { mappingsOnSheet };

// ── Mappings ──

/** Each row's mapping as it was read last, null where it is no valid one. Checking hundreds of them costs more than reading them, and a fight asks at most of its steps. */
let checked = new Map<string, { updatedAt: number; mapping: FeatureMapping | null }>();

/** Every mapping of the instance, as the re-sync reads them; a row that no longer checks is left out. */
export async function mappingRows(): Promise<MappingRow[]> {
  // shortcut: the whole table per re-sync; it holds one row per mapped feature (about a thousand with many books). Filter by the sheet's names if it grows.
  const rows = await prisma.featureMapping.findMany({ orderBy: [{ kind: 'asc' }, { owner: 'asc' }, { name: 'asc' }] });
  const now: typeof checked = new Map();
  const listed = rows.flatMap((r) => {
    const updatedAt = r.updatedAt.getTime();
    const before = checked.get(r.id);
    const mapping = before?.updatedAt === updatedAt ? before.mapping : (featureMappingSchema.safeParse(r.mapping).data as FeatureMapping | undefined) ?? null;
    now.set(r.id, { updatedAt, mapping });
    // Shared by all who ask, as the SRD's own (SRD_FEATURES) are: nobody changes one.
    return mapping ? [{ kind: r.kind, owner: r.owner, name: r.name, mapping }] : [];
  });
  checked = now;
  return listed;
}

/** Every kind of row a mapping can be of, with the names it may be keyed by. */
async function mappedRows(where: DmOnlyRule['marked'] | { campaignId: null } = { campaignId: null }) {
  const select = { id: true, name: true, campaignId: true, source: true, dmOnly: true } as const;
  const [classes, subclasses, species, backgrounds, feats, items, spells] = await Promise.all([
    prisma.classTemplate.findMany({ where, select }),
    prisma.subclassTemplate.findMany({ where, select }),
    prisma.speciesTemplate.findMany({ where, select: { ...select, data: true } }),
    prisma.backgroundTemplate.findMany({ where, select }),
    prisma.featTemplate.findMany({ where, select }),
    prisma.itemTemplate.findMany({ where, select }),
    prisma.spellTemplate.findMany({ where, select }),
  ]);
  const withSubspecies = species.map(({ data, ...row }) => {
    const { subspecies } = rec(data);
    return { ...row, also: (Array.isArray(subspecies) ? subspecies : []).map((s) => String(rec(s).name ?? '')) };
  });
  return { class: classes, subclass: subclasses, species: withSubspecies, background: backgrounds, feat: feats, item: items, spell: spells } as
    Record<string, Array<(typeof classes)[number] & { also?: string[] }> | undefined>;
}

/** The mappings of DM only entries (services/librarySources.ts) a reader may not see, and which of them a sheet has; null where there are none for this reader. */
async function keptMappings(campaignId: string | null, reader: LibraryReader, rows: readonly MappingRow[]): Promise<null | { kept: ReadonlyMap<MappingRow, { rows: ReadonlyArray<{ id: string }> }>; of: (sheet: unknown) => MappingRow[] }> {
  const rule = await dmOnlyRule(campaignId, reader);
  if (rule.sees) return null;
  const [marked, stored] = await Promise.all([mappedRows(rule.marked), prisma.featureMapping.findMany({ select: { kind: true, owner: true, name: true, source: true } })]);
  const sourceOf = new Map(stored.map((m) => [`${m.kind}:${m.owner}:${m.name}`, m.source]));
  const isOf = (m: MappingRow) => (r: { name: string; also?: string[] }) => [r.name, ...(r.also ?? [])].some((n) => n.trim().toLowerCase() === m.owner || mappingName(n) === m.name);
  const ofBook = (source: string | null) => !!source && rule.is({ id: '', campaignId: null, source, dmOnly: null });
  // Most sheets and most libraries have none: only then the whole library's names are read.
  const candidates = rows.filter((m) => ofBook(sourceOf.get(`${m.kind}:${m.owner}:${m.name}`) ?? null) || (marked[m.kind] ?? []).some(isOf(m)));
  if (candidates.length === 0) return null;
  const library = await mappedRows();
  // A mapping is an entry's by its name and, where it says one, its source; of a DM only source whose entry is gone it stays out too.
  const found = new Map(candidates.flatMap((m) => {
    const source = sourceOf.get(`${m.kind}:${m.owner}:${m.name}`) ?? null;
    const named = (library[m.kind] ?? []).filter(isOf(m));
    const own = named.filter((r) => r.source === source);
    const keep = own.length > 0 ? own.every(rule.kept)
      : ofBook(source) || (named.length > 0 && named.every(rule.kept));
    return keep ? [[m, { source, rows: source ? own : named, alone: named.length === 0 }] as const] : [];
  }));
  if (found.size === 0) return null;
  const holds = await heldRule(campaignId, rule);
  return { kept: found, of: (sheet) => [...found].filter(([m, f]) => holdsMapping(sheet, m, f.rows, f.source, f.alone, holds)).map(([m]) => m) };
}

/**
 * The mappings a reader is sent: for one who may not see DM only entries
 * without those of such an entry, as a mapping names it and says what it
 * does; `sheets` are theirs to read, and what one of them has stays.
 */
export async function mappingRowsFor(campaignId: string | null, reader: LibraryReader, sheets: () => Promise<readonly unknown[]>): Promise<MappingRow[]> {
  const rows = await mappingRows();
  const dmOnly = await keptMappings(campaignId, reader, rows);
  if (!dmOnly) return rows;
  const held = new Set((await sheets()).flatMap(dmOnly.of));
  return rows.filter((m) => !dmOnly.kept.has(m) || held.has(m));
}

/** Nobody the library's DM only entries are for: what a typed name may find in play. */
const ANYBODY: LibraryReader = { userId: '', isGm: false };

/** `rows` (mappingRows) for what this sheet does in play: a DM only entry's mapping only where the sheet has the entry, whatever name was typed on it. */
export async function rowsInPlay(campaignId: string | null, sheet: unknown, rows?: readonly MappingRow[]): Promise<readonly MappingRow[]> {
  const all = rows ?? await mappingRows();
  const text = JSON.stringify(sheet ?? null).toLowerCase();
  const named = all.filter((m) => (m.kind === 'item' || m.kind === 'spell' ? text.includes(m.name) : mappingsOnSheet(sheet, [m], (mapping) => mapping === m.mapping).length > 0));
  const dmOnly = named.length ? await keptMappings(campaignId, ANYBODY, named) : null;
  if (!dmOnly) return all;
  const held = new Set(dmOnly.of(sheet));
  return all.filter((m) => !dmOnly.kept.has(m) || held.has(m));
}

/** The mappings a spell's name is looked up in as it is cast: a DM only spell's only for the spell of its id, which the asker may cast (services/heldEntries.ts askedSpell). */
export async function spellRowsInPlay(campaignId: string, spell: { id?: string | null }): Promise<readonly MappingRow[]> {
  const all = await mappingRows();
  const dmOnly = await keptMappings(campaignId, ANYBODY, all.filter((m) => m.kind === 'spell'));
  return dmOnly ? all.filter((m) => dmOnly.kept.get(m)?.rows.some((r) => r.id === spell.id) ?? true) : all;
}

/**
 * The mappings a sheet's choices are made from (rules/effects/choices.ts), for this reader: mappingRowsFor, and of a DM only
 * mapping the sheet does not have the options it has all the same. Such a one may add options to a feature everybody has (a
 * book's Fighting Styles): that the feature is on the sheet says nothing of them.
 */
export async function choiceRowsFor(campaignId: string | null, reader: LibraryReader, sheet: unknown): Promise<MappingRow[]> {
  const rows = await mappingRows();
  const dmOnly = await keptMappings(campaignId, reader, rows);
  if (!dmOnly) return rows;
  const held = new Set(dmOnly.of(sheet));
  // What was typed onto the sheet is no option it has (services/heldEntries.ts).
  const typed = typedRule(sheet);
  const picks = readChoicePicks(rec(sheet).choices).filter((p) => !typed.pick(p));
  const entries = [...readFeatureEntries(rec(sheet).featuresAndTraits), ...readFeatureEntries(rec(sheet).features)].map((e) => e.name).filter((name) => !typed.feature(name));
  return rows.flatMap((m) => {
    if (!dmOnly.kept.has(m) || held.has(m)) return [m];
    // The rule of an option picked before: what it does stays with it.
    if (picks.some((p) => mappingName(p.option) === m.name)) return [m];
    const { choice } = m.mapping;
    if (!choice) return [];
    const key = `${m.kind}:${m.owner}:${m.name}`.toLowerCase();
    const inside = entries.filter((e) => mappingName(e) === mappingName(choice.name)).flatMap((e) => (/\(([^()]*)\)\W*$/.exec(e)?.[1] ?? '').split(',').map((part) => lower(part.split(':')[0])));
    const options = choice.options.filter((o) => picks.some((p) => p.feature === key && p.option === lower(o.name)) || entries.some((e) => mappingName(e) === mappingName(o.name)) || inside.includes(lower(o.name)));
    // Beside the SRD's own options, never in their place.
    return options.length ? [{ ...m, mapping: { ...m.mapping, choice: { ...choice, options, ...(SRD_FEATURES[key]?.choice && { extend: true as const }) } } }] : [];
  });
}

/** The mappings as listed to an admin, with where each came from and when it last changed. */
export async function listFeatureMappings() {
  return prisma.featureMapping.findMany({ orderBy: [{ kind: 'asc' }, { owner: 'asc' }, { name: 'asc' }], select: { kind: true, owner: true, name: true, source: true, mapping: true, updatedAt: true } });
}

/** Write one mapping (create or replace), or delete it with `mapping: null`. */
export async function setFeatureMapping(input: FeatureMappingWrite): Promise<{ status: 200 | 404; body: object }> {
  const key = { kind: input.kind, owner: input.owner, name: input.name };
  if (input.mapping === null) {
    const { count } = await prisma.featureMapping.deleteMany({ where: key });
    return count ? { status: 200, body: { deleted: key } } : { status: 404, body: { error: 'Not Found', message: 'No mapping with that kind, owner and name' } };
  }
  const data = { source: input.source ?? null, mapping: toJson(input.mapping) };
  const row = await prisma.featureMapping.upsert({ where: { kind_owner_name: key }, create: { ...key, ...data }, update: data });
  // A spell's rider without a type is the weapon's by its own text (Hunter's Mark).
  const warnings = input.kind === 'spell' ? [] : riderWarnings(input.mapping);
  return { status: 200, body: { mapping: { kind: row.kind, owner: row.owner, name: row.name, source: row.source, mapping: row.mapping, updatedAt: row.updatedAt }, ...(warnings.length > 0 && { warnings }) } };
}

// ── The library a sheet's origins are read from ──

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
const named = (names: string[]) => ({ OR: names.map((n) => ({ name: { equals: n, mode: 'insensitive' as const } })) });

/** The names a sheet holds that the library is read by. */
export interface OriginNames { classes: string[]; subclasses: string[]; race?: string; background?: string }

/** The names of a sheet's classes, subclasses, species and background. */
export function sheetOriginNames(sheet: unknown): OriginNames {
  const s = rec(sheet);
  const subclasses = (Array.isArray(s.classes) ? s.classes : []).map((c) => rec(c).subclass).filter((n): n is string => typeof n === 'string' && !!n.trim());
  return {
    classes: sheetClassLevels(s).map((c) => c.name), subclasses,
    ...(typeof s.race === 'string' && s.race.trim() && { race: s.race }),
    ...(typeof s.background === 'string' && s.background.trim() && { background: s.background.trim() }),
  };
}

/** The library rows an OriginLibrary is read from (the fields of each row it needs). */
export interface OriginRows {
  classes: Array<{ name: string; progression: unknown }>;
  subclasses: Array<{ name: string; progression: unknown }>;
  species: Array<{ name: string; data: unknown }>;
  backgrounds: Array<{ name: string; data: unknown }>;
  feats: Array<{ name: string }>;
}

/** What inferOrigin reads of those rows. One shape for the re-sync and for GET /api/feature-mappings/origins. */
export function shapeOriginLibrary(rows: OriginRows): OriginLibrary {
  return {
    classes: rows.classes.map((c) => ({
      name: c.name,
      features: [
        ...(Array.isArray(rec(c.progression).levels) ? (rec(c.progression).levels as unknown[]) : []).flatMap((l, i) => strings(rec(l).features).map((name) => ({ name, level: i + 1 }))),
        ...(Array.isArray(rec(c.progression).optionalFeatures) ? (rec(c.progression).optionalFeatures as unknown[]) : []).flatMap((f) => {
          const { name, level } = rec(f);
          return typeof name === 'string' && typeof level === 'number' ? [{ name, level }] : [];
        }),
      ],
    })),
    subclasses: rows.subclasses.map((c) => ({
      name: c.name,
      features: (Array.isArray(rec(c.progression).features) ? (rec(c.progression).features as unknown[]) : []).flatMap((f) => {
        const { name, level } = rec(f);
        return typeof name === 'string' && typeof level === 'number' ? [{ name, level }] : [];
      }),
    })),
    species: rows.species.map((row) => ({
      name: row.name,
      traits: strings(rec(row.data).traits),
      subspecies: (Array.isArray(rec(row.data).subspecies) ? (rec(row.data).subspecies as unknown[]) : []).flatMap((x) => (typeof rec(x).name === 'string' ? [{ name: rec(x).name as string, traits: strings(rec(x).traits) }] : [])),
    })),
    backgrounds: rows.backgrounds.map((b) => ({ name: b.name, ...(typeof rec(b.data).feature === 'string' && { feature: rec(b.data).feature as string }) })),
    feats: rows.feats.map((f) => f.name),
  };
}

const lower = (s: string) => s.trim().toLowerCase();
/** The rows the names point at: a class, subclass or background of a name, every species (the sheet's race may be a subspecies) where there is a race, every feat. */
export function pickOriginRows(all: OriginRows, names: OriginNames): OriginRows {
  const has = (list: string[]) => (row: { name: string }) => list.some((n) => lower(n) === lower(row.name));
  return {
    classes: all.classes.filter(has(names.classes)),
    subclasses: all.subclasses.filter(has(names.subclasses)),
    species: names.race ? all.species : [],
    backgrounds: all.backgrounds.filter(has(names.background ? [names.background] : [])),
    feats: all.feats,
  };
}

/** The library rows the sheet names (its classes, subclasses, species, background) and every feat: the instance's and its campaign's own, as the re-sync reads them (the owner's own sheet: no source switch applies), but no DM only one that the reader may not see and the sheet does not have. */
export async function originLibrary(sheet: unknown, campaignId: string | null, reader: LibraryReader): Promise<OriginLibrary> {
  const names = sheetOriginNames(sheet);
  const scope = { OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])] };
  const { classes: classNames, subclasses: subclassNames } = names;
  const background = names.background ? [names.background] : [];
  const mark = { id: true, campaignId: true, source: true, dmOnly: true, name: true } as const;
  const [classes, subclasses, species, backgrounds, feats] = await Promise.all([
    classNames.length ? prisma.classTemplate.findMany({ where: { AND: [scope, named(classNames)] }, select: { ...mark, progression: true } }) : [],
    subclassNames.length ? prisma.subclassTemplate.findMany({ where: { AND: [scope, named(subclassNames)] }, select: { ...mark, progression: true } }) : [],
    names.race ? prisma.speciesTemplate.findMany({ where: scope, select: { ...mark, data: true } }) : [],
    background.length ? prisma.backgroundTemplate.findMany({ where: { AND: [scope, named(background)] }, select: { ...mark, data: true } }) : [],
    prisma.featTemplate.findMany({ where: scope, select: mark }),
  ]);
  const rule = await dmOnlyRule(campaignId, reader);
  if (rule.sees || ![classes, subclasses, species, backgrounds, feats].some((rows) => rows.some(rule.kept))) return shapeOriginLibrary({ classes, subclasses, species, backgrounds, feats });
  const holds = await heldRule(campaignId, rule);
  const mine = <T extends (typeof feats)[number]>(kind: NamedKind, rows: T[]) => rows.filter((r) => !rule.kept(r) || holds(sheet, kind, r));
  return shapeOriginLibrary({
    classes: mine('classes', classes), subclasses: mine('subclasses', subclasses), species: mine('species', species), backgrounds: mine('backgrounds', backgrounds), feats: mine('feats', feats),
  });
}

// ── The re-sync of one character ──

type Refusal = { ok: false; status: 400 | 404; error: string };
export type SyncOutcome = { ok: true; result: Omit<ResyncResult, 'sheet'>; character: Character | null } | Refusal;

const notHere: Refusal = { ok: false, status: 404, error: 'Character not found' };

/** Whether `userId` may re-sync this character (or change what `what` names): its owner, or the GM of its campaign while the owner is in it; not a spectator; a 5E sheet. */
export async function syncAccess(characterId: string, userId: string, what = 'Feature re-sync'): Promise<{ ok: true; isGm: boolean } | Refusal> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { userId: true, campaignId: true, gameSystem: true } });
  const membership = character?.campaignId
    ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId: character.campaignId } }, select: { role: true } })
    : null;
  const mine = character?.userId === userId;
  const gmOf = membership?.role === 'GM' && !!character?.campaignId && (await ownerStillIn(character.userId, character.campaignId));
  // Anyone else is answered as if it were not there.
  if (!character || (!mine && !gmOf) || membership?.role === 'SPECTATOR') return notHere;
  if (character.gameSystem !== 'FIFTH_EDITION') return { ok: false, status: 400, error: `${what} is for 5E characters only` };
  return { ok: true, isGm: membership?.role === 'GM' };
}

/** The changed entries checked as a sheet save checks them; the first refusal, or null. */
function entriesRefusal(result: ResyncResult): string | null {
  const entries = rec(result.sheet).featuresAndTraits as unknown[];
  // An inventory row takes a mapping's effects, checked as the mapping was read.
  const changes = result.changes.filter((c) => !c.item);
  for (const index of new Set(changes.map((c) => c.index))) {
    const parsed = fifthEditionFeatureEntrySchema.safeParse(entries[index]);
    if (!parsed.success) return `${changes.find((c) => c.index === index)!.feature}: ${parsed.error.issues[0]?.message ?? 'does not check'}`;
  }
  return null;
}

/**
 * Re-sync the character's features (the caller has checked who may,
 * syncAccess). A dry run reads the row and writes nothing; otherwise the row
 * is locked and read afresh, and written only where something changes.
 */
export async function syncFeatures(characterId: string, reader: LibraryReader, dryRun: boolean): Promise<SyncOutcome> {
  const run = async (tx: Prisma.TransactionClient | typeof prisma, lock: boolean): Promise<SyncOutcome> => {
    if (lock) await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return notHere;
    // What a typed name finds of a DM only entry counts for nobody but who may see it (services/heldEntries.ts).
    const rows = await mappingRowsFor(fresh.campaignId, reader, async () => [fresh.data]);
    const result = resyncFeatures(fresh.data, rows, await originLibrary(fresh.data, fresh.campaignId, reader));
    const { sheet, ...summary } = result;
    if (dryRun || result.changes.length === 0) return { ok: true, result: summary, character: null };
    const refusal = entriesRefusal(result);
    if (refusal) return { ok: false, status: 400, error: refusal };
    const character = await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheet) } });
    return { ok: true, result: summary, character };
  };
  return dryRun ? run(prisma, false) : prisma.$transaction((tx) => run(tx, true));
}
