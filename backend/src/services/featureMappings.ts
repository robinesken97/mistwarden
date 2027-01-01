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
import type { FeatureMapping } from '../utils/rules/effects/srdFeatures';
export { mappingsOnSheet } from '../utils/rules/effects/mappingsOnSheet';
import { fifthEditionFeatureEntrySchema } from '../validators/game-systems/featureEntry.schema';
import { mappingName } from '../utils/rules/effects/resync';
import { mappingsOfSheet } from './heldEntries';
import { dmOnlyRule, type LibraryReader } from './librarySources';
import { featureMappingSchema, riderWarnings, type FeatureMappingWrite } from '../validators/featureMappings';

// ── Mappings ──

/** Every mapping of the instance, as the re-sync reads them; a row that no longer checks is left out. */
export async function mappingRows(): Promise<MappingRow[]> {
  // shortcut: the whole table per re-sync; it holds one row per mapped feature (hundreds at most). Filter by the sheet's names if it grows.
  const rows = await prisma.featureMapping.findMany({ orderBy: [{ kind: 'asc' }, { owner: 'asc' }, { name: 'asc' }] });
  return rows.flatMap((r) => {
    const parsed = featureMappingSchema.safeParse(r.mapping);
    return parsed.success ? [{ kind: r.kind, owner: r.owner, name: r.name, mapping: parsed.data as FeatureMapping }] : [];
  });
}

/** Every kind of row a mapping can be of, with the names it may be keyed by. */
async function mappedRows() {
  const where = { campaignId: null };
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

/**
 * The mappings a reader is sent: for one who may not see DM only entries
 * (services/librarySources.ts) without those of such an entry, as a mapping
 * names it and says what it does; `sheets` are theirs to read, and what one of
 * them has stays. A mapping is an entry's by its name and, where it says one,
 * its source; of a DM only source whose entry is gone it stays out too.
 * shortcut: reads every server row's name while anything is DM only.
 */
export async function mappingRowsFor(campaignId: string | null, reader: LibraryReader, sheets: () => Promise<readonly unknown[]>): Promise<MappingRow[]> {
  const rows = await mappingRows();
  const rule = await dmOnlyRule(campaignId, reader);
  if (rule.sees) return rows;
  const { marked } = rule;
  const first = { where: marked, select: { id: true } } as const;
  const some = await Promise.all([
    prisma.classTemplate.findFirst(first), prisma.subclassTemplate.findFirst(first), prisma.speciesTemplate.findFirst(first), prisma.backgroundTemplate.findFirst(first),
    prisma.featTemplate.findFirst(first), prisma.itemTemplate.findFirst(first), prisma.spellTemplate.findFirst(first), prisma.librarySource.findFirst({ where: { dmOnly: true }, select: { tag: true } }),
  ]);
  if (!some.some(Boolean)) return rows;
  const [library, stored] = await Promise.all([mappedRows(), prisma.featureMapping.findMany({ select: { kind: true, owner: true, name: true, source: true } })]);
  const sourceOf = new Map(stored.map((m) => [`${m.kind}:${m.owner}:${m.name}`, m.source]));
  const kept = rows.filter((m) => {
    const source = sourceOf.get(`${m.kind}:${m.owner}:${m.name}`) ?? null;
    const named = (library[m.kind] ?? []).filter((r) => [r.name, ...(r.also ?? [])].some((n) => n.trim().toLowerCase() === m.owner || mappingName(n) === m.name));
    const own = named.filter((r) => r.source === source);
    if (own.length > 0) return own.every(rule.kept);
    if (source && rule.is({ id: '', campaignId: null, source, dmOnly: null })) return true;
    return named.length > 0 && named.every(rule.kept);
  });
  if (kept.length === 0) return rows;
  const held = new Set((await sheets()).flatMap((sheet) => mappingsOfSheet(sheet, kept)));
  return rows.filter((m) => !kept.includes(m) || held.has(m));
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

/** The library rows the sheet names (its classes, subclasses, species, background) and every feat: the instance's and its campaign's own, as the re-sync reads them (the owner's own sheet: no source switch applies). */
export async function originLibrary(sheet: unknown, campaignId: string | null): Promise<OriginLibrary> {
  const names = sheetOriginNames(sheet);
  const scope = { OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])] };
  const { classes: classNames, subclasses: subclassNames } = names;
  const background = names.background ? [names.background] : [];
  const [classes, subclasses, species, backgrounds, feats] = await Promise.all([
    classNames.length ? prisma.classTemplate.findMany({ where: { AND: [scope, named(classNames)] }, select: { name: true, progression: true } }) : [],
    subclassNames.length ? prisma.subclassTemplate.findMany({ where: { AND: [scope, named(subclassNames)] }, select: { name: true, progression: true } }) : [],
    names.race ? prisma.speciesTemplate.findMany({ where: scope, select: { name: true, data: true } }) : [],
    background.length ? prisma.backgroundTemplate.findMany({ where: { AND: [scope, named(background)] }, select: { name: true, data: true } }) : [],
    prisma.featTemplate.findMany({ where: scope, select: { name: true } }),
  ]);
  return shapeOriginLibrary({ classes, subclasses, species, backgrounds, feats });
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
export async function syncFeatures(characterId: string, dryRun: boolean): Promise<SyncOutcome> {
  const rows = await mappingRows();
  const run = async (tx: Prisma.TransactionClient | typeof prisma, lock: boolean): Promise<SyncOutcome> => {
    if (lock) await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUnique({ where: { id: characterId } });
    if (!fresh) return notHere;
    const result = resyncFeatures(fresh.data, rows, await originLibrary(fresh.data, fresh.campaignId));
    const { sheet, ...summary } = result;
    if (dryRun || result.changes.length === 0) return { ok: true, result: summary, character: null };
    const refusal = entriesRefusal(result);
    if (refusal) return { ok: false, status: 400, error: refusal };
    const character = await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheet) } });
    return { ok: true, result: summary, character };
  };
  return dryRun ? run(prisma, false) : prisma.$transaction((tx) => run(tx, true));
}
