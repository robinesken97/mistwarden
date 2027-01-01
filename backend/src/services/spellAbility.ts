// Added for Mistwarden on 2026-12-25.
/**
 * The sheet as it casts a spell a client names (utils/rules/spellAbility.ts), read from the stored sheet and the
 * library: a client says at most which of its same-named spells it means, never the ability's number or the DC.
 * The class lists are looked up as the sheet looks them up (LibraryLink.tsx useLinkedSpells), so both show one number:
 * a linked row by its id, a spell a feature gives by its name, a row typed by hand not at all.
 */

import { prisma } from '../config/database';
import type { AbilityKey } from '../utils/rules/fifthEdition';
import { castingClasses, sheetSpellsNamed, withNamedSpellAbility, type SheetSpell } from '../utils/rules/spellAbility';
import { campaignLibrary, dmOnlyRule, SERVER } from './librarySources';
import { visibleFrom } from './spellLibrary';

async function classLists(campaignId: string, spell: SheetSpell): Promise<string[] | undefined> {
  const named = spell.byName && { AND: [visibleFrom(campaignId), (await campaignLibrary(campaignId, SERVER)).hidden, { name: { equals: spell.byName, mode: 'insensitive' as const } }] };
  const where = named || (spell.librarySpellId ? { id: spell.librarySpellId, ...visibleFrom(campaignId) } : undefined);
  if (!where) return undefined;
  const rows = await prisma.spellTemplate.findMany({ where, select: { id: true, campaignId: true, source: true, dmOnly: true, classes: true }, orderBy: [{ source: 'asc' }, { id: 'asc' }] });
  const { kept } = await dmOnlyRule(campaignId, SERVER);
  // By name alone a DM only row is not known.
  return rows.find((r) => !spell.byName || !kept(r))?.classes;
}

/** The sheet with the ability it casts `spell` with; `wanted` where the sheet has the name with more than one. */
export async function castingSheet<T>(campaignId: string, sheet: T, spell: { name: string; id?: string | null } | undefined, wanted?: AbilityKey): Promise<T> {
  if (!spell) return sheet;
  const spells = sheetSpellsNamed(sheet, spell);
  // Only a character of several casting classes reads the lists.
  const lists = castingClasses(sheet).length > 1 ? await Promise.all(spells.map((s) => classLists(campaignId, s))) : [];
  return withNamedSpellAbility(sheet, spells, lists, wanted);
}
