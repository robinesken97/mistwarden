// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * The material components of one cast (rules/spellComponents.ts), read off the caster's 5E sheet: what is missing, and
 * which inventory rows a consumed material is taken from. The campaign's `materialComponents` rule says which materials
 * are asked for (rules/tableRules.ts). A spell without a component line is asked for nothing.
 */

import { attacksWithoutRow } from '../itemUse';
import { isArchdruid } from '../transform';
import { castingClasses, spellClass, type AbilitySpell } from '../spellAbility';
import { componentCheck, materialOf, type CarriedItem, type ComponentMode, type MissingComponent } from '../spellComponents';

/** A spell as the sheet lists it: a component line of its own comes before the library's. */
export type MaterialSpell = AbilitySpell & { components?: string | null };
/** What is read of the library's row. */
export interface MaterialRow { components?: string | null; classes?: readonly string[] | null }

export interface CastMaterials {
  /** What the caster lacks, in words; null where nothing is missing. */
  missing: string | null;
  /** The rows the spell uses up, and how many of each. */
  takes: Array<{ index: number; count: number }>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** The class whose focus serves the cast: the spell's own, else the only one that casts, else the one the sheet names. */
function classOf(sheet: unknown, spell: MaterialSpell, row: MaterialRow | null | undefined): string | undefined {
  const casting = castingClasses(sheet);
  return spellClass(sheet, spell, row?.classes) ?? (casting.length === 1 ? casting[0].name : undefined) ?? text(rec(rec(sheet).spellcasting).class) ?? text(rec(sheet).class);
}

/**
 * Archdruid (SRD 5.1, Druid 20): "you can ignore the verbal and somatic components of your druid spells, as well as any material
 * components that lack a cost and aren't consumed by a spell", in beast shape too.
 */
export const ignoresComponents = (sheet: unknown, spell: MaterialSpell, row: MaterialRow | null | undefined): boolean =>
  isArchdruid(sheet) && classOf(sheet, spell, row)?.trim().toLowerCase() === 'druid';

/** Whether a druid in beast shape can give this spell's material components: by Archdruid alone, and only those without a price that are not used up. */
export function castsInBeastShape(sheet: unknown, spell: MaterialSpell, row: MaterialRow | null | undefined): boolean {
  const material = materialOf(row?.components);
  return ignoresComponents(sheet, spell, row) && !!material && material.costCp === null && !material.consumed;
}

const price = (cp: number): string => (cp % 100 === 0 ? `${cp / 100} gp` : cp % 10 === 0 ? `${cp / 10} sp` : `${cp} cp`);

/** "Missing material component: a diamond worth at least 300 gp (300 gp not covered)". It names the spell's text, never an item. */
export function missingWords({ text: of, costCp, pouchOrFocus }: MissingComponent): string {
  const more = costCp !== null ? ` (${price(costCp)} not covered)` : pouchOrFocus ? ' (a component pouch or a focus would do)' : '';
  return `Missing material component: ${of || 'the spell does not say which'}${more}`;
}

export function castMaterials(sheet: unknown, spell: MaterialSpell, row: MaterialRow | null | undefined, mode: ComponentMode): CastMaterials {
  const line = text(spell.components) ?? row?.components;
  if (mode === 'off' || !line) return { missing: null, takes: [] };
  const { inventory } = rec(sheet);
  // The check answers with names alone, and two rows may share one: each carries its place in brackets, which it does not read.
  const carried = (Array.isArray(inventory) ? inventory : []).flatMap((raw: unknown, index): CarriedItem[] => {
    const { name, quantity, value } = rec(raw) as CarriedItem;
    return text(name) ? [{ name: `${name} (${index})`, quantity, value }] : [];
  });
  const answer = componentCheck(line, mode === 'all' && ignoresComponents(sheet, spell, row) ? 'costly' : mode, carried, classOf(sheet, spell, row));
  if (answer.missing) return { missing: missingWords(answer.missing), takes: [] };
  return { missing: null, takes: answer.usedUp ? answer.materials.map(({ name, count }) => ({ index: Number(/\((\d+)\)$/.exec(name)![1]), count })) : [] };
}

/** The sheet with the materials taken: a row used up is gone, and the attacks go with their rows. */
export function withoutMaterials<T extends object>(sheet: T, takes: CastMaterials['takes']): T {
  return [...takes].sort((a, b) => b.index - a.index).reduce<T>((now, { index, count }) => {
    const { inventory, attacks } = now as { inventory?: unknown; attacks?: unknown };
    const rows = Array.isArray(inventory) ? (inventory as Array<{ quantity?: number }>) : [];
    const left = (rows[index]?.quantity ?? 1) - count;
    if (left > 0) return { ...now, inventory: rows.map((row, i) => (i === index ? { ...row, quantity: left } : row)) };
    return { ...now, inventory: rows.filter((_, i) => i !== index), ...(Array.isArray(attacks) && { attacks: attacksWithoutRow(attacks, index) }) };
  }, sheet);
}
