/**
 * Seeds the Item Library with the SRD 5.1 weapons, armor and magic items, and
 * with its gear, packs and tools (srdGear.ts), from Open5e, as spellSeed.ts
 * does the spells, through the same pager. Each entry is read as the Markdown import reads it (itemMarkdown.ts): a weapon or an
 * armor as a row of an equipment table, a magic item by its type line. So the
 * fields, the structured ones included (rules/effects/itemFields.ts), are the
 * ones an imported book would give.
 *
 * SRD 5.1 content is used under CC BY 4.0, and reaches us through Open5e.
 * GAME_CONTENT_NOTICES.md has the attribution that licence asks for.
 */

import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { fetchOpen5eList, OPEN5E_ORIGIN, type SeedOptions } from './creatureSeed';
import { readItemMarkdown } from './itemMarkdown';
import { GEAR_SECTIONS, readSrdGear, type Open5eSection } from './srdGear';
import { isItemFamily } from '../utils/rules/effects/itemVariants';
import { UpdateItemSchema, type CreateItem } from '../validators/items';
import logger from '../utils/logger';
import { sameFields } from '../utils/sameFields';
import { recordLibrarySource } from './librarySources';

const DOCUMENT = 'wotc-srd';
const firstPage = (list: string) => `${OPEN5E_ORIGIN}/v1/${list}/?format=json&limit=50&document__slug=${DOCUMENT}`;

/** The fields of an Open5e v1 weapon the seed reads. */
export interface Open5eWeapon {
  name: string;
  document__slug: string;
  category: string;
  cost: string;
  damage_dice: string;
  damage_type: string;
  weight: string;
  properties: string[] | null;
}

/** The fields of an Open5e v1 armor row the seed reads. */
export interface Open5eArmor {
  name: string;
  document__slug: string;
  category: string;
  ac_string: string;
  strength_requirement: number | null;
  cost: string;
  weight: string;
  stealth_disadvantage: boolean;
}

/** The fields of an Open5e v1 magic item the seed reads. */
export interface Open5eMagicItem {
  name: string;
  document__slug: string;
  type: string;
  rarity: string;
  requires_attunement: string;
  desc: string;
}

/** Rows of Open5e's armor list that are no armor: ways to work out an AC without any. */
const NOT_ARMOR = new Set(['Class Feature', 'Spell', 'No Armor']);

/**
 * Where Open5e's lists differ from SRD 5.1 or lack what it has, by name.
 * The type lines, as Open5e's v2 SRD list bears them out: it has Armor of
 * Resistance on every armor, hide included, and Adamantine and Mithral Armor
 * on every medium or heavy one but hide.
 */
const TYPE_CORRECTIONS: Record<string, string> = {
  'Armor of Resistance': 'Armor (light, medium, or heavy)',
  'Adamantine Armor': 'Armor (medium or heavy, but not hide)',
  'Mithral Armor': 'Armor (medium or heavy, but not hide)',
};

/** Pounds, from the SRD's Armor table (Open5e's "Armor" section); its armor list leaves every weight empty. */
const ARMOR_WEIGHTS: Record<string, number> = {
  padded: 8, leather: 10, 'studded leather': 13,
  hide: 12, 'chain shirt': 20, 'scale mail': 45, breastplate: 20, 'half plate': 40,
  'ring mail': 40, 'chain mail': 55, splint: 60, plate: 65,
  shield: 6,
};

/** What any shield adds to AC (the SRD's "Armor", Shields), a magic one too. */
const SHIELD_AC = 2;

/**
 * The family entries no Open5e list has (its weapon one it does). The shield
 * one's type line is not read from the SRD itself: TO CONFIRM against its
 * "Magic Items" entry. No description: none was fetched.
 */
export const MISSING_FAMILIES: Open5eMagicItem[] = [
  { name: 'Armor, +1, +2, or +3', type: 'Armor (light, medium, or heavy)', rarity: 'rare (+1), very rare (+2), or legendary (+3)' },
  { name: '+1, +2, or +3 Shield', type: 'Armor (shield)', rarity: 'uncommon (+1), rare (+2), or very rare (+3)' },
  { name: 'Ammunition, +1, +2, or +3', type: 'Weapon (any ammunition)', rarity: 'uncommon (+1), rare (+2), or very rare (+3)' },
].map((family) => ({ ...family, document__slug: DOCUMENT, requires_attunement: '', desc: '' }));

const cell = (value: unknown) => String(value ?? '').replace(/[|\r\n]+/g, ' ').trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The one item the reader makes of this Markdown; throws where it makes none. */
function readOne(markdown: string): CreateItem {
  for (const row of readItemMarkdown(markdown)) {
    if (row.status === 'item') return row.item;
    if (row.status === 'error') throw new Error(row.errors.join('; '));
  }
  throw new Error('Not read as an item');
}

/** One row of an equipment table, under its group row ("Martial Melee Weapons"). */
function tableRow(heading: string, columns: string[], group: string, values: string[]): CreateItem {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return readOne([
    `## ${heading}`,
    line(columns),
    line(columns.map(() => '---')),
    line([`**${cell(group)}**`, ...columns.slice(1).map(() => '')]),
    line(values.map(cell)),
  ].join('\n'));
}

export function transformWeapon(w: Open5eWeapon): CreateItem {
  // The net deals no damage ("0", no type).
  const damage = w.damage_type ? `${w.damage_dice} ${w.damage_type}` : '';
  // "0 lb." is the table's dash (the sling): no weight.
  const weight = /^0 lb\.?$/.test(cell(w.weight)) ? '' : w.weight;
  return tableRow('Weapons', ['Name', 'Cost', 'Damage', 'Weight', 'Properties'], w.category,
    [w.name, w.cost, damage, weight, (w.properties ?? []).map(capital).join(', ')]);
}

/** Null for a row that is no armor. */
export function transformArmor(a: Open5eArmor): CreateItem | null {
  if (NOT_ARMOR.has(a.category)) return null;
  // A shield's is "0 +2": what it adds.
  const armorClass = a.category === 'Shield' ? /\+\d+$/.exec(a.ac_string)?.[0] ?? '' : a.ac_string;
  const pounds = ARMOR_WEIGHTS[a.name.toLowerCase()];
  return tableRow('Armor', ['Armor', 'Cost', 'Armor Class', 'Strength', 'Stealth', 'Weight'], a.category,
    [a.name, a.cost, armorClass, String(a.strength_requirement ?? ''), a.stealth_disadvantage ? 'Disadvantage' : '',
      a.weight || (pounds ? `${pounds} lb.` : '')]);
}

/**
 * A magic item: kind, rarity and attunement from its type line, its text as
 * the description. The text is not read for damage or an Armor Class, so one
 * that stands on a mundane item takes those from the base it is given on
 * (rules/effects/itemVariants.ts).
 */
export function transformMagicItem(m: Open5eMagicItem): CreateItem {
  const attunement = m.requires_attunement ? ` (${cell(m.requires_attunement)})` : '';
  const type = TYPE_CORRECTIONS[m.name] ?? m.type;
  const item = readOne(`## ${cell(m.name)}\n\n${cell(type)}, ${cell(m.rarity)}${attunement}\n`);
  const { description } = UpdateItemSchema.parse({ description: (m.desc ?? '').trim() });
  // A magic shield is a shield still: the plain one's weight, and without an AC it would add nothing when worn.
  const shield = item.kind === 'shield' && !isItemFamily(item.name)
    ? { armorClass: `+${SHIELD_AC}`, shieldAc: SHIELD_AC, weightLb: ARMOR_WEIGHTS.shield }
    : {};
  return { ...item, ...shield, description };
}

/** Every column the seed decides, so a run that reads less than the last one clears what is gone. */
function itemRow({ effects: _none, ...item }: CreateItem) {
  return {
    subtype: null, rarity: null, requiresAttunement: false, attunementNote: null, costCp: null, weightLb: null,
    damage: null, armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false, description: '',
    ...item,
    properties: item.properties ?? [],
    hidden: false,
  } satisfies Prisma.ItemTemplateCreateManyInput;
}

export interface ItemSeedResult {
  fetched: number;
  created: number;
  /** SRD items already stored, brought up to what Open5e and the reader give now. */
  updated: number;
  /** SRD items already stored as they would be written: not written. */
  unchanged: number;
  /** Entries the library would refuse, so not stored. */
  rejected: number;
  /** Armor rows that are no armor (a class feature, a spell, wearing none). */
  skipped: number;
}

/** Held while the SRD items are read and written, by every seed in every process. */
export const ITEM_SEED_LOCK_KEY = 703_118_2033;
const SEED_WRITE_TIMEOUT_MS = 120_000;

/**
 * Seed the SRD items. Safe to run again: an item is found by its name among
 * the instance's SRD ones, under a lock. A second run brings each stored one
 * up to date in place, keeping its id (a campaign's override and a sheet's
 * link point at it), and leaves one already so untouched. Campaigns' items,
 * overrides of an SRD one included, and every other source are never
 * touched. Throws SeedSourceError, having written nothing, when Open5e
 * cannot be read.
 */
export async function seedSrdItems(prisma: PrismaClient, options: SeedOptions = {}): Promise<ItemSeedResult> {
  const weapons = await fetchOpen5eList<Open5eWeapon>(firstPage('weapons'), 'weapons', options);
  const armor = await fetchOpen5eList<Open5eArmor>(firstPage('armor'), 'armor', options);
  const magicItems = await fetchOpen5eList<Open5eMagicItem>(firstPage('magicitems'), 'magic items', options);
  const sections = await fetchOpen5eList<Open5eSection>(firstPage('sections'), 'sections', options);

  let rejected = 0;
  let skipped = 0;
  const ready = new Map<string, ReturnType<typeof itemRow>>();
  const read = <T extends { name: string; document__slug: string }>(entries: T[], transform: (entry: T) => CreateItem | null) => {
    for (const entry of entries) {
      // Only the SRD, whatever the server was asked for and answered.
      if (entry?.document__slug !== DOCUMENT) continue;
      try {
        const item = transform(entry);
        if (!item) skipped++;
        else if (!ready.has(item.name)) ready.set(item.name, itemRow(item));
      } catch (err) {
        rejected++;
        logger.warn(`Left out SRD item "${String(entry.name)}": it could not be read`, { err });
      }
    }
  };
  read(weapons, transformWeapon);
  read(armor, transformArmor);
  // After the list's own, which win by name should it ever carry them.
  read([...magicItems, ...MISSING_FAMILIES], transformMagicItem);
  const gear = readSrdGear(sections.filter((s) => s?.document__slug === DOCUMENT));
  const missing = Object.values(GEAR_SECTIONS).filter((slug) => !sections.some((s) => s?.slug === slug));
  if (missing.length) logger.warn(`Open5e sent no SRD section ${missing.join(', ')}: its gear was left out`);
  for (const item of gear) if (!ready.has(item.name)) ready.set(item.name, itemRow(item));

  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<ItemSeedResult> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ITEM_SEED_LOCK_KEY})`;
    // A campaign's override keeps source "srd": campaignId keeps it out.
    const existing = await tx.itemTemplate.findMany({ where: { source: 'srd', campaignId: null } });
    const byName = new Map(existing.map((e) => [e.name, e]));

    let updated = 0;
    let unchanged = 0;
    const toCreate: Prisma.ItemTemplateCreateManyInput[] = [];
    for (const row of ready.values()) {
      const stored = byName.get(row.name);
      if (stored && sameFields(stored, row)) {
        unchanged++;
      } else if (stored) {
        await tx.itemTemplate.update({ where: { id: stored.id }, data: row });
        updated++;
      } else {
        toCreate.push({ ...row, id: randomUUID(), source: 'srd', campaignId: null, createdById: null });
      }
    }
    if (toCreate.length > 0) await tx.itemTemplate.createMany({ data: toCreate });
    await recordLibrarySource(tx, 'srd', '2014', { builtIn: true });
    const fetched = weapons.length + armor.length + magicItems.length + gear.length;
    return { fetched, created: toCreate.length, updated, unchanged, rejected, skipped };
  }, { timeout: SEED_WRITE_TIMEOUT_MS, maxWait: SEED_WRITE_TIMEOUT_MS });
}

/** How many SRD items this instance holds, campaigns' overrides not counted. */
export async function getItemSeedStatus(prisma: PrismaClient): Promise<{ srdCount: number }> {
  return { srdCount: await prisma.itemTemplate.count({ where: { source: 'srd', campaignId: null } }) };
}
