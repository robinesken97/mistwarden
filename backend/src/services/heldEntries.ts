// Added for Mistwarden on 2027-01-01.
/**
 * What a sheet has of the library's DM only entries (services/librarySources.ts):
 * they stay readable to whoever may read the sheet, and to nobody else.
 *
 * An item and a spell are linked by id, and a sheet takes no link its editor
 * may not see (services/itemLinks.ts refuseUnknownLinks). A class, subclass,
 * species, background and feat a sheet knows by name alone, so one names what
 * it has.
 * shortcut: a player who knows such a name can type it on their sheet and
 * read the entry there; a record of what each sheet was given, if that is
 * ever too much.
 */

import { prisma } from '../config/database';
import { mappingName, type MappingRow } from '../utils/rules/effects/resync';
import { mappingsOnSheet } from '../utils/rules/effects/mappingsOnSheet';
import { ownerStillIn } from '../utils/characterCampaign';
import { playedBy, playsSheet } from '../utils/standIns';
import { sheetOriginNames } from './featureMappings';
import type { LibraryReader } from './librarySources';
import { sheetReadRule } from './sheetHp';

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** The sheets of the reader's own characters in the campaign, or with null of those in none. */
export async function ownSheets(campaignId: string | null, userId: string): Promise<unknown[]> {
  return (await prisma.character.findMany({ where: { AND: [playedBy(userId), { campaignId }] }, select: { data: true } })).map((c) => c.data);
}

/** Whether a sheet the reader may read whole, in the campaign or their own in none, `has` something. */
export async function heldOnReadableSheet(campaignId: string | null, reader: Pick<LibraryReader, 'userId'>, has: (sheet: unknown) => boolean): Promise<boolean> {
  if (!campaignId) return (await ownSheets(null, reader.userId)).some(has);
  const holding = (await prisma.character.findMany({ where: { campaignId }, select: { id: true, userId: true, npc: true, data: true } })).filter((c) => has(c.data));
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
    feats: set(...from('feat'), ...entries.map((e) => (typeof e === 'string' ? e : String(rec(e).name ?? '')))),
  };
}
export type NamedKind = keyof ReturnType<typeof namesOnSheet>;

/** Whether the sheet has this row, by its name; a species also by one of its subspecies'. */
export function onSheet(names: ReturnType<typeof namesOnSheet>, kind: NamedKind, row: { name: string; data?: unknown }): boolean {
  const has = names[kind];
  return has.has(text(row.name)) || (kind === 'species' && list(rec(row.data).subspecies).some((s) => has.has(text(rec(s).name))));
}

/** The mappings (services/featureMappings.ts) of what the sheet has: of its classes and features, its items and its spells. */
export function mappingsOfSheet(sheet: unknown, rows: readonly MappingRow[]): MappingRow[] {
  const s = rec(sheet);
  const named = (of: unknown) => new Set(list(of).map((r) => mappingName(String(rec(r).name ?? ''))));
  const items = named(s.inventory);
  const spells = named(rec(s.spellcasting).spells);
  const features = new Set(mappingsOnSheet(sheet, rows, () => true).map((m) => m.mapping));
  return rows.filter((r) => (r.kind === 'item' ? items.has(r.name) : r.kind === 'spell' ? spells.has(r.name) : features.has(r.mapping)));
}
