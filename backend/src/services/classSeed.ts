// Added for Mistwarden on 2026-12-06.
/**
 * Seeds the class library with the twelve SRD 5.1 classes and their SRD
 * subclass each, from Open5e, as spellSeed.ts does the spells, through the
 * same pager. Nothing about a class is written here by hand: the numbers and
 * feature names are read from the class's own table, the texts from its
 * headings, and a subclass's feature levels from its own words. Open5e lists
 * other publishers' subclasses under the SRD classes; only those of the SRD
 * document are kept.
 *
 * SRD 5.1 content is used under CC BY 4.0, and reaches us through Open5e.
 * GAME_CONTENT_NOTICES.md has the attribution that licence asks for.
 */

import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { fetchOpen5eList, OPEN5E_ORIGIN, type SeedOptions } from './creatureSeed';
import { CreateClassSchema, CreateSubclassSchema, type CreateClass, type CreateSubclass } from '../validators/classes';
import { toJson } from '../utils/prisma-json';
import { sameFields } from '../utils/sameFields';
import { FIFTH_EDITION_SKILLS } from '../utils/rules/fifthEdition';
import logger from '../utils/logger';
import { recordLibrarySource } from './librarySources';

/** The fields of an Open5e v1 class the seed reads. */
export interface Open5eClass {
  name: string;
  desc: string;
  hit_dice: string;
  hp_at_1st_level?: string;
  hp_at_higher_levels?: string;
  prof_armor?: string;
  prof_weapons?: string;
  prof_tools?: string;
  prof_saving_throws: string;
  prof_skills?: string;
  equipment?: string;
  table: string;
  spellcasting_ability: string;
  subtypes_name: string;
  archetypes: Array<{ name: string; desc: string; document__slug?: string }>;
}

const FIRST_PAGE = `${OPEN5E_ORIGIN}/v1/classes/?format=json&limit=50&document__slug=wotc-srd`;
const SRD_DOCUMENT = 'wotc-srd';
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
/** Columns read into fields of their own; every other is kept as the table prints it. */
const READ_COLUMNS = new Set(['Level', 'Proficiency Bonus', 'Features', 'Cantrips Known', 'Spells Known', 'Spell Slots', 'Slot Level', ...ORDINALS]);

const isEmpty = (cell: string | undefined) => cell === undefined || /^[-–—]?$/.test(cell.trim());
const ordinal = (text: string): number | null => {
  const m = /^(\d+)(?:st|nd|rd|th)$/.exec(text.trim());
  return m ? Number(m[1]) : null;
};

/** A Markdown table's header and body rows, cells trimmed. */
function tableRows(table: string): { header: string[]; rows: string[][] } {
  const lines = table.trim().split('\n').map((l) => l.trim()).filter((l) => l.startsWith('|'));
  const cells = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const [header, , ...rows] = lines.map(cells);
  return { header: header ?? [], rows };
}

/** Text under each heading of the given depth, nested headings kept, by heading. */
export function sectionsByHeading(markdown: string, depth: RegExp): { intro: string; sections: Array<[string, string]> } {
  const parts = markdown.split(new RegExp(`^${depth.source} (.+?)\\s*$`, 'm'));
  const sections: Array<[string, string]> = [];
  for (let i = 1; i < parts.length; i += 2) sections.push([parts[i].trim(), parts[i + 1].trim()]);
  return { intro: parts[0].trim(), sections };
}

/** The first level a section names: "At 3rd, 5th, 7th, and 9th level" is 3. */
export function firstLevelNamed(text: string): number | null {
  const m = /(\d+)(?:st|nd|rd|th)(?:,? (?:and )?\d+(?:st|nd|rd|th))* level/.exec(text);
  return m ? Number(m[1]) : null;
}

const abilityName = (s: string) => s.trim().toLowerCase();

const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** Skills named in the text, as the SRD writes them; "Animal, Handling" (Open5e's Fighter) still finds Animal Handling. */
export function skillsNamed(text: string): string[] {
  const flat = text.replace(/[,\s]+/g, ' ').toLowerCase();
  return FIFTH_EDITION_SKILLS.map((s) => s.label).filter((label) => flat.includes(label.toLowerCase()));
}

/** "Choose two from Arcana, History, ..." as a count and the skills; "Choose any three" as three of any (an empty list). */
export function skillChoicesFrom(text: string | undefined): { count: number; from: string[] } | undefined {
  const m = /choose (any )?(\w+)/i.exec(text ?? '');
  const count = m ? COUNTS[m[2].toLowerCase()] : undefined;
  if (!count) return undefined;
  return { count, from: m![1] ? [] : skillsNamed(text!.slice(m!.index + m![0].length)) };
}

/**
 * A class's starting equipment as lines of options: "(*a*) a greataxe or
 * (*b*) any martial melee weapon" is two options, a line without markers one.
 * The intro sentence is not a line.
 */
export function startingEquipmentFrom(text: string | undefined): string[][] {
  return (text ?? '').split('\n').map((l) => l.trim()).filter((l) => /^[*-]\s/.test(l)).map((line) => {
    const plain = line.replace(/^[*-]\s+/, '').replace(/[*_]/g, '').trim();
    const options = plain.split(/\(\s*[a-e]\s*\)/).map((o) => o.trim().replace(/(,?\s+or|,)$/, '').trim()).filter(Boolean);
    return options.map((o) => o.replace(/^an? /i, '')).map((o) => o.charAt(0).toUpperCase() + o.slice(1));
  }).filter((options) => options.length > 0);
}

const proficiency = (text: string | undefined) => (text && !/^none$/i.test(text.trim()) ? text.trim() : undefined);

/** An Open5e class as the library stores it, checked as an import is. Throws when its table cannot be read. */
export function transformClass(c: Open5eClass): CreateClass {
  const { header, rows } = tableRows(c.table);
  if (rows.length !== 20) throw new Error(`${c.name}: its table has ${rows.length} levels, not 20`);
  const col = (name: string) => header.indexOf(name);
  const features = col('Features');
  if (features < 0) throw new Error(`${c.name}: its table has no Features column`);

  const slotColumns = ORDINALS.filter((o) => header.includes(o));
  const casterKind = header.includes('Slot Level') ? 'pact'
    : header.includes('9th') ? 'full'
      : header.includes('5th') ? 'half'
        : slotColumns.length > 0 ? 'third' : 'none';

  const subclassTitle = c.subtypes_name.trim().replace(/s$/, '');
  const featuresAt = rows.map((row) => isEmpty(row[features]) ? [] : row[features].split(',').map((f) => f.trim()).filter(Boolean));
  const subclassLevel = featuresAt.findIndex((fs) => fs.some((f) => f.toLowerCase() === subclassTitle.toLowerCase())) + 1;
  if (subclassLevel === 0) throw new Error(`${c.name}: its table never names "${subclassTitle}"`);

  const number = (row: string[], name: string) => (col(name) < 0 || isEmpty(row[col(name)]) ? undefined : Number(row[col(name)]));
  const levels = rows.map((row, i) => {
    const pactCount = number(row, 'Spell Slots');
    const pactLevel = col('Slot Level') < 0 ? null : ordinal(row[col('Slot Level')]);
    const columns = Object.fromEntries(header
      .map((h, j) => [h, row[j]] as const)
      .filter(([h, v]) => h !== '' && !READ_COLUMNS.has(h) && !isEmpty(v)));
    return {
      // "Sacred Oath feature", "Path feature": the subclass's own features stand in for these.
      features: featuresAt[i].filter((f) => !/(^|\s)feature$/i.test(f)),
      cantripsKnown: number(row, 'Cantrips Known'),
      spellsKnown: number(row, 'Spells Known'),
      pactSlots: pactCount && pactLevel ? { count: pactCount, level: pactLevel } : undefined,
      columns: Object.keys(columns).length > 0 ? columns : undefined,
    };
  });

  const { sections } = sectionsByHeading(c.desc, /###/);
  const description = [
    ['Hit Dice', `${c.hit_dice} per ${c.name.toLowerCase()} level`],
    ['Hit Points at 1st Level', c.hp_at_1st_level],
    ['Hit Points at Higher Levels', c.hp_at_higher_levels],
    ['Armor', c.prof_armor],
    ['Weapons', c.prof_weapons],
    ['Tools', c.prof_tools],
    ['Saving Throws', c.prof_saving_throws],
    ['Skills', c.prof_skills],
  ].filter(([, v]) => v && v.trim() !== '').map(([k, v]) => `**${k}:** ${v!.trim()}`)
    .concat(c.equipment?.trim() ? ['', '**Equipment**', '', c.equipment.trim()] : [])
    .join('\n');

  return CreateClassSchema.parse({
    name: c.name,
    gameSystem: 'FIFTH_EDITION',
    description,
    progression: {
      hitDie: Number(/d(\d+)/.exec(c.hit_dice)?.[1]),
      savingThrows: c.prof_saving_throws.split(',').map(abilityName).filter(Boolean),
      casterKind,
      spellcastingAbility: c.spellcasting_ability.trim() ? abilityName(c.spellcasting_ability) : undefined,
      subclassTitle,
      subclassLevel,
      levels,
      skillChoices: skillChoicesFrom(c.prof_skills),
      proficiencies: { armor: proficiency(c.prof_armor), weapons: proficiency(c.prof_weapons), tools: proficiency(c.prof_tools) },
      startingEquipment: startingEquipmentFrom(c.equipment),
    },
    // A heading may come twice (Warlock's Eldritch Invocations); the first is the feature.
    featureTexts: Object.fromEntries([...sections].reverse()),
  });
}

/**
 * A subclass's spell table where the SRD prints it under no heading of its own ("**Life Domain Spells (table)**" in the
 * subclass's opening words), as a feature named without the subclass's first word ("Domain Spells"), which is the name the
 * SRD mappings know it by; and the opening words without it.
 */
function spellTableFrom(subclass: string, intro: string): { intro: string; table?: [string, string] } {
  const m = /^\*\*(.+? Spells) \(table\)\*\*[ \t]*\n((?:[ \t]*(?:\|.*)?\n?)+)/m.exec(intro);
  if (!m) return { intro };
  const first = `${subclass.split(' ')[0]} `;
  return { intro: intro.replace(m[0], '').trim(), table: [m[1].startsWith(first) ? m[1].slice(first.length) : m[1], m[2].trim()] };
}

/** The class's SRD subclasses as the library stores them. */
export function transformSubclasses(c: Open5eClass, subclassLevel: number): CreateSubclass[] {
  return c.archetypes.filter((a) => a.document__slug === SRD_DOCUMENT).map((a) => {
    const { intro: opening, sections: headed } = sectionsByHeading(a.desc, /#{2,6}/);
    const { intro, table } = spellTableFrom(a.name, opening);
    const sections = table ? [table, ...headed] : headed;
    return CreateSubclassSchema.parse({
      name: a.name,
      className: c.name,
      gameSystem: 'FIFTH_EDITION',
      description: intro,
      progression: {
        // A feature that names no level ("Tenets of Devotion") comes with the subclass.
        features: sections.map(([name, text]) => ({ level: Math.max(subclassLevel, firstLevelNamed(text) ?? subclassLevel), name })),
      },
      featureTexts: Object.fromEntries([...sections].reverse()),
    });
  });
}

export interface ClassSeedResult {
  fetched: number;
  created: number;
  updated: number;
  unchanged: number;
  /** Classes Open5e listed that could not be read, so not stored (nor their subclasses). */
  rejected: number;
}

/** Held while the SRD classes are read and written, by every seed in every process. */
export const CLASS_SEED_LOCK_KEY = 703_118_2031;
const SEED_WRITE_TIMEOUT_MS = 120_000;

type Row = { name: string; progression: Prisma.InputJsonValue; featureTexts: Prisma.InputJsonValue; description: string; gameSystem?: CreateClass['gameSystem'] };

/**
 * Seed the SRD classes and subclasses. Safe to run again, as the spell seed
 * is: each is found by name among the SRD ones (a subclass by its class's
 * name too), brought up to date, or left alone when already so. Custom rows
 * are never touched. Throws SeedSourceError, having written nothing, when
 * Open5e cannot be read.
 */
export async function seedSrdClasses(prisma: PrismaClient, options: SeedOptions = {}): Promise<ClassSeedResult> {
  const listed = await fetchOpen5eList<Open5eClass>(FIRST_PAGE, 'classes', options);

  let rejected = 0;
  const classes: CreateClass[] = [];
  const subclasses: CreateSubclass[] = [];
  for (const c of listed) {
    try {
      const data = transformClass(c);
      if (classes.some((k) => k.name === data.name)) continue;
      classes.push(data);
      subclasses.push(...transformSubclasses(c, data.progression.subclassLevel));
    } catch (err) {
      rejected++;
      logger.warn(`Left out SRD class "${String(c?.name)}": it could not be read`, { err });
    }
  }

  // Through JSON, as the column stores it: an undefined key is no key, so a second seed finds it unchanged.
  const stored = (value: unknown) => toJson(JSON.parse(JSON.stringify(value)));
  const row = (d: CreateClass | CreateSubclass): Row => ({
    name: d.name, gameSystem: d.gameSystem, description: d.description, progression: stored(d.progression), featureTexts: stored(d.featureTexts),
  });

  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<ClassSeedResult> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLASS_SEED_LOCK_KEY})`;
    const counts = { created: 0, updated: 0, unchanged: 0 };

    const storedClasses = new Map((await tx.classTemplate.findMany({ where: { source: 'srd' } })).map((e) => [e.name, e]));
    for (const data of classes.map(row)) {
      const stored = storedClasses.get(data.name);
      if (stored && sameFields(stored, data)) counts.unchanged++;
      else if (stored) { await tx.classTemplate.update({ where: { id: stored.id }, data }); counts.updated++; }
      else { await tx.classTemplate.create({ data: { ...data, id: randomUUID(), source: 'srd' } }); counts.created++; }
    }

    const storedSubclasses = new Map((await tx.subclassTemplate.findMany({ where: { source: 'srd' } })).map((e) => [`${e.className}\n${e.name}`, e]));
    for (const sub of subclasses) {
      const data = { ...row(sub), className: sub.className };
      const stored = storedSubclasses.get(`${sub.className}\n${sub.name}`);
      if (stored && sameFields(stored, data)) counts.unchanged++;
      else if (stored) { await tx.subclassTemplate.update({ where: { id: stored.id }, data }); counts.updated++; }
      else { await tx.subclassTemplate.create({ data: { ...data, id: randomUUID(), source: 'srd' } }); counts.created++; }
    }
    await recordLibrarySource(tx, 'srd', '2014', { builtIn: true });
    return { fetched: listed.length, ...counts, rejected };
  }, { timeout: SEED_WRITE_TIMEOUT_MS, maxWait: SEED_WRITE_TIMEOUT_MS });
}

/** How many SRD classes and subclasses this instance holds. */
export async function getClassSeedStatus(prisma: PrismaClient): Promise<{ srdClasses: number; srdSubclasses: number }> {
  const [srdClasses, srdSubclasses] = await Promise.all([
    prisma.classTemplate.count({ where: { source: 'srd' } }),
    prisma.subclassTemplate.count({ where: { source: 'srd' } }),
  ]);
  return { srdClasses, srdSubclasses };
}
