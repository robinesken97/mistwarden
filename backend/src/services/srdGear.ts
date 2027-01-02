// Added for Mistwarden on 2027-01-02.
/**
 * The SRD 5.1's adventuring gear, equipment packs and tools for the Item
 * Library (itemSeed.ts). Open5e has no list of them in its v1 API: they stand
 * in the text of three of its sections, a table of prices and weights with a
 * paragraph for what has rules of its own. The tables are read as the
 * Markdown import reads a book's (itemMarkdown.ts).
 *
 * A pack's entry lists what is in it, one thing a line, from the same data a
 * sheet unpacks it by (utils/rules/gearRules.ts PACK_CONTENTS), and weighs
 * what those weigh: the SRD gives a pack no weight.
 *
 * Mounts, vehicles and trade goods are not read.
 */

import { readCost, readItemMarkdown } from './itemMarkdown';
import { UpdateItemSchema, type CreateItem } from '../validators/items';
import { gearKey, packContentsOf } from '../utils/rules/gearRules';

/** The fields of an Open5e v1 section the seed reads. */
export interface Open5eSection {
  slug: string;
  name: string;
  document__slug: string;
  desc: string;
}

/** The sections read, by slug. */
export const GEAR_SECTIONS = { gear: 'adventuring-gear', packs: 'equipment-packs', tools: 'tools' } as const;

/** Where Open5e's text misprints an item's name, or its weight: the SRD's own, which Open5e's v2 list has too. */
const NAMES: Readonly<Record<string, string>> = { 'Components pouch': 'Component pouch', 'Fishing table': 'Fishing tackle' };
const WEIGHTS: Readonly<Record<string, number>> = { 'Lantern, bullseye': 2, Reliquary: 2 };
/** Rows of the SRD's Adventuring Gear table that Open5e's text leaves out; its v2 list has them. */
export const MISSING_GEAR = ['|Basket|4 sp|2 lb.|', '|Pot, iron|2 gp|10 lb.|', '|Pouch|5 sp|1 lb.|'];
/** Paragraphs that stand under another name than the table's row. */
const TEXT_KEYS: Readonly<Record<string, string>> = { "scales, merchant's": "scale, merchant's" };

/** One table of a section, by a word of its header, as the reader takes it: an item set in under a group as a row like any other. */
function tableLines(text: string, column: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const start = lines.findIndex((l) => l.startsWith('|') && l.toLowerCase().includes(column));
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && !l.startsWith('|'));
  return lines.slice(start, end < 0 ? undefined : end)
    .map((l) => l.replace(/&emsp;/g, '').replace(/&ast;|\\\*/g, '').replace(/^\|\s*-\s+(?=\S)/, '| '));
}

/** What a section says of its items, by name: "**_Acid._** As an action ...". */
function paragraphs(text: string): Map<string, string> {
  return new Map([...text.matchAll(/^\*\*_?([^*_]+?)\._?\*\*[ \t]*(.+)$/gm)].map((m) => [gearKey(m[1]), m[2].trim()]));
}

/** The names an item's text may stand under: its own, the word before the comma ("Rope, hempen"), its group's. */
const textKeys = (item: CreateItem): string[] => {
  const own = gearKey(item.name);
  return [TEXT_KEYS[own] ?? own, own.split(',')[0], ...(item.subtype ? [gearKey(item.subtype)] : [])];
};

const described = (item: CreateItem, description: string): CreateItem => ({ ...item, description: UpdateItemSchema.parse({ description }).description });

function readTable(heading: string, section: Open5eSection | undefined, more: string[] = []): CreateItem[] {
  if (!section) return [];
  const rows = tableLines(section.desc, 'cost');
  if (rows.length === 0) return [];
  const texts = paragraphs(section.desc);
  const capacity = new Map(tableLines(section.desc, 'capacity').slice(2)
    .map((l) => l.split('|').map((c) => c.trim())).map((c) => [gearKey(c[1]), c[2]] as const));
  // The missing rows come as a table of their own, so that none of them ends a group of the SRD's.
  const markdown = [`## ${heading}`, ...rows, ...(more.length ? ['', ...rows.slice(0, 2), ...more] : [])].join('\n');
  return readItemMarkdown(markdown).flatMap((row) => {
    // "Vehicles (land or water)" has no price and no weight: a proficiency, and no item.
    if (row.status !== 'item' || (row.item.costCp === null && row.item.weightLb === null)) return [];
    const name = NAMES[row.item.name] ?? row.item.name;
    const item = { ...row.item, name, ...(WEIGHTS[name] && { weightLb: WEIGHTS[name] }) };
    const keys = textKeys(item);
    const first = <T>(from: Map<string, T>) => keys.map((k) => from.get(k)).find((t) => t !== undefined);
    const holds = first(capacity);
    return [described(item, [first(texts), holds && `Capacity: ${holds}.`].filter(Boolean).join('\n\n'))];
  });
}

/** "**Priest's Pack (19 gp).** Includes ..." as an item with what is in it; one whose contents are not known is left out. */
function readPacks(section: Open5eSection | undefined, gear: readonly CreateItem[]): CreateItem[] {
  const weights = new Map(gear.map((item) => [item.name, item.weightLb ?? 0]));
  return [...(section?.desc ?? '').matchAll(/^\*\*([^*]+?) Pack \(([^)]+)\)\.\*\*/gm)].flatMap(([, whose, price]) => {
    const name = `${whose} pack`;
    const contents = packContentsOf(name);
    if (!contents) return [];
    const lines = contents.map((c) => `- ${c.quantity > 1 ? `${c.quantity} × ` : ''}${c.name}${c.outside ? ', strapped to the side' : ''}`);
    return [described({
      name, kind: 'gear', gameSystem: 'FIFTH_EDITION', subtype: 'Equipment pack', costCp: readCost(price) ?? null,
      weightLb: contents.reduce((sum, c) => sum + (weights.get(c.name) ?? 0) * c.quantity, 0),
    } as CreateItem, `What is in it:\n\n${lines.join('\n')}`)];
  });
}

/** Every item of the three sections; none of a section that is not there. */
export function readSrdGear(sections: readonly Open5eSection[]): CreateItem[] {
  const of = (slug: string) => sections.find((s) => s.slug === slug);
  const gear = [...readTable('Adventuring Gear', of(GEAR_SECTIONS.gear), MISSING_GEAR), ...readTable('Tools', of(GEAR_SECTIONS.tools))];
  return [...gear, ...readPacks(of(GEAR_SECTIONS.packs), gear)];
}
