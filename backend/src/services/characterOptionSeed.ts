// Added for Mistwarden on 2026-12-06.
/**
 * Seeds the character-option library with the SRD 5.1 species (Open5e calls
 * them races) and their subspecies, its background and its feat, from
 * Open5e, through the class seed's pager and in the same way: the numbers
 * and names are read from the SRD's own words, nothing is written here by
 * hand. Open5e lists other publishers' subspecies under the SRD species;
 * only those of the SRD document are kept.
 *
 * SRD 5.1 content is used under CC BY 4.0, and reaches us through Open5e.
 * GAME_CONTENT_NOTICES.md has the attribution that licence asks for.
 */

import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { fetchOpen5eList, OPEN5E_ORIGIN, type SeedOptions } from './creatureSeed';
import { skillsNamed } from './classSeed';
import {
  CreateBackgroundSchema,
  CreateFeatSchema,
  CreateSpeciesSchema,
  type CreateBackground,
  type CreateFeat,
  type CreateSpecies,
} from '../validators/characterOptions';
import { toJson } from '../utils/prisma-json';
import { sameFields } from '../utils/sameFields';
import logger from '../utils/logger';
import { recordLibrarySource } from './librarySources';

const SRD_DOCUMENT = 'wotc-srd';
const page = (list: string) => `${OPEN5E_ORIGIN}/v1/${list}/?format=json&limit=50&document__slug=${SRD_DOCUMENT}`;

/** The SRD's standard and exotic languages. */
export const LANGUAGES = ['Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc',
  'Abyssal', 'Celestial', 'Draconic', 'Deep Speech', 'Infernal', 'Primordial', 'Sylvan', 'Undercommon', 'Aquan', 'Auran', 'Ignan', 'Terran'];
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
const ABILITY_NAMES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;

interface Open5eAsi { attributes: string[]; value: number }
interface Open5eSubrace { name: string; desc?: string; traits?: string; asi?: Open5eAsi[]; document__slug?: string }
export interface Open5eRace {
  name: string;
  desc?: string;
  asi?: Open5eAsi[];
  age?: string;
  alignment?: string;
  size?: string;
  size_raw?: string;
  speed?: { walk?: number };
  languages?: string;
  vision?: string;
  traits?: string;
  subraces?: Open5eSubrace[];
}
export interface Open5eBackground {
  name: string;
  desc?: string;
  skill_proficiencies?: string | null;
  tool_proficiencies?: string | null;
  languages?: string | null;
  equipment?: string | null;
  feature?: string | null;
  feature_desc?: string | null;
  suggested_characteristics?: string | null;
}
export interface Open5eFeat { name: string; desc?: string; prerequisite?: string | null; effects_desc?: string[] }

/** "**_Keen Senses._** text" sections as trait name to text, in order; a name given twice (a table's title, then its trait) is one trait. */
export function traitsFrom(markdown: string | undefined): Array<[string, string]> {
  const parts = (markdown ?? '').split(/^\*\*_?([^*\n]+?)\.?_?\*\*[ \t]*/m);
  const out = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) {
    const [name, text] = [parts[i].trim(), parts[i + 1].trim()];
    out.set(name, [out.get(name), text].filter(Boolean).join('\n\n'));
  }
  return [...out];
}

/** The numbers a species' or subspecies' words give: skills, languages, proficiencies, ability bonuses. */
export function speciesNumbers(asi: Open5eAsi[] | undefined, traits: Array<[string, string]>, languageText: string) {
  const all = traits.map(([, t]) => t).join('\n');
  const named = (asi ?? []).flatMap((a) => a.attributes.map((name) => ({ ability: name.toLowerCase(), value: a.value })));
  const skillChoice = /proficiency in (\w+) skills of your choice/i.exec(all);
  const languageChoice = /(\w+) extra language/i.exec(`${languageText}\n${all}`);
  // A subspecies' own sight, under either name ("Superior Darkvision"); left out where there is none, so the species' stands.
  const sight = ['superior darkvision', 'darkvision'].flatMap((wanted) => traits.filter(([name]) => name.toLowerCase() === wanted))[0]?.[1];
  const darkvision = Number(/(\d+)\s*(?:feet|ft)/i.exec(sight ?? '')?.[1]) || undefined;
  return {
    ...(darkvision ? { darkvision } : {}),
    abilityBonuses: named.filter((b) => (ABILITY_NAMES as readonly string[]).includes(b.ability)),
    // Open5e's "Other": a bonus the player places.
    abilityChoices: named.filter((b) => b.ability === 'other').length || undefined,
    skills: [...all.matchAll(/proficiency in the ([\w ]+?) skill\b/gi)].flatMap((m) => skillsNamed(m[1])),
    skillChoices: skillChoice ? COUNTS[skillChoice[1].toLowerCase()] : undefined,
    // The first sentence names them; the rest is about them.
    languages: LANGUAGES.filter((l) => new RegExp(`\\b${l}\\b`).test(languageText.replace(/^\*\*_?[^*]+\*\*\s*/, '').replace(/\.[^]*$/, ''))),
    languageChoices: languageChoice ? COUNTS[languageChoice[1].toLowerCase()] : undefined,
    proficiencies: [...all.matchAll(/(?:have|gain) proficiency with (?:the )?([^.]+)\./gi)].map((m) => m[1].charAt(0).toUpperCase() + m[1].slice(1)),
    traits: traits.map(([name]) => name),
  };
}

/** An Open5e race as the library stores a species, checked as an import is. */
export function transformSpecies(r: Open5eRace): CreateSpecies {
  const vision = traitsFrom(r.vision);
  const traits = [...vision, ...traitsFrom(r.traits)];
  const subraces = (r.subraces ?? []).filter((s) => s.document__slug === SRD_DOCUMENT);
  const subTraits = subraces.map((s) => traitsFrom(s.traits));
  const darkvision = Number(/within (\d+) feet/.exec(r.vision ?? '')?.[1]) || undefined;
  const intro = (r.desc ?? '').replace(/^#+ .*$/m, '').trim();
  return CreateSpeciesSchema.parse({
    name: r.name,
    gameSystem: 'FIFTH_EDITION',
    description: [intro, r.age, r.alignment, r.size].filter((t) => t && t.trim()).map((t) => t!.trim()).join('\n\n'),
    data: {
      size: r.size_raw?.trim() || undefined,
      speed: r.speed?.walk,
      darkvision,
      ...speciesNumbers(r.asi, traits, r.languages ?? ''),
      subspecies: subraces.map((s, i) => ({ name: s.name, ...speciesNumbers(s.asi, subTraits[i], '') })),
    },
    featureTexts: Object.fromEntries([
      ...traits,
      ...subraces.map((s) => [s.name, (s.desc ?? '').trim()] as [string, string]),
      ...subTraits.flat(),
    ]),
  });
}

/** Split a list at its top-level commas and its last "and": "A, b (c, d), and e" is three. */
function listItems(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let at = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { items.push(at); at = ''; } else at += ch;
  }
  items.push(at);
  return items.map((i) => i.trim().replace(/^and /, '').trim()).filter(Boolean).map((i) => i.charAt(0).toUpperCase() + i.slice(1));
}

/** An Open5e background as the library stores it. */
export function transformBackground(b: Open5eBackground): CreateBackground {
  const languages = b.languages ?? '';
  const feature = b.feature?.trim() || undefined;
  const equipment = listItems(b.equipment ?? '');
  return CreateBackgroundSchema.parse({
    name: b.name,
    gameSystem: 'FIFTH_EDITION',
    description: [b.desc, b.suggested_characteristics].filter((t) => t && t.trim()).map((t) => t!.trim()).join('\n\n'),
    data: {
      skills: skillsNamed(b.skill_proficiencies ?? ''),
      tools: b.tool_proficiencies?.trim() ? listItems(b.tool_proficiencies) : [],
      languages: LANGUAGES.filter((l) => new RegExp(`\\b${l}\\b`).test(languages)),
      languageChoices: COUNTS[/^(\w+)/.exec(languages.trim())?.[1].toLowerCase() ?? ''],
      equipment,
      gold: Number(/(\d+)\s*gp/.exec(b.equipment ?? '')?.[1]) || undefined,
      feature,
    },
    featureTexts: feature && b.feature_desc ? { [feature]: b.feature_desc.trim() } : {},
  });
}

/** An Open5e feat as the library stores it: its benefits as a list under its text. */
export function transformFeat(f: Open5eFeat): CreateFeat {
  const prerequisite = f.prerequisite?.replace(/^Prerequisite:\s*/i, '').trim() || undefined;
  return CreateFeatSchema.parse({
    name: f.name,
    gameSystem: 'FIFTH_EDITION',
    description: [f.desc?.trim(), ...(f.effects_desc ?? []).map((e) => `- ${e.trim()}`)].filter(Boolean).join('\n'),
    data: { prerequisite },
    featureTexts: {},
  });
}

export interface CharacterOptionSeedResult {
  fetched: number;
  created: number;
  updated: number;
  unchanged: number;
  rejected: number;
}

/** Held while the SRD options are read and written, by every seed in every process. */
export const OPTION_SEED_LOCK_KEY = 703_118_2032;
const SEED_WRITE_TIMEOUT_MS = 120_000;

type Kind = 'species' | 'background' | 'feat';
type Data = CreateSpecies | CreateBackground | CreateFeat;

/** Each of a list read, the ones that cannot be left out and said in the log. */
function readAll<T extends { name?: unknown }>(list: T[], read: (row: T) => Data, kind: Kind): { rows: Data[]; rejected: number } {
  const rows: Data[] = [];
  let rejected = 0;
  for (const row of list) {
    try {
      const data = read(row);
      if (!rows.some((r) => r.name === data.name)) rows.push(data);
    } catch (err) {
      rejected++;
      logger.warn(`Left out SRD ${kind} "${String(row?.name)}": it could not be read`, { err });
    }
  }
  return { rows, rejected };
}

/**
 * Seed the SRD species, background and feat. Safe to run again, as the class
 * seed is: each is found by name among the SRD ones, brought up to date, or
 * left alone. Custom rows are never touched. Throws SeedSourceError, having
 * written nothing, when Open5e cannot be read.
 */
export async function seedSrdCharacterOptions(prisma: PrismaClient, options: SeedOptions = {}): Promise<CharacterOptionSeedResult> {
  const races = await fetchOpen5eList<Open5eRace>(page('races'), 'species', options);
  const backgrounds = await fetchOpen5eList<Open5eBackground>(page('backgrounds'), 'backgrounds', options);
  const feats = await fetchOpen5eList<Open5eFeat>(page('feats'), 'feats', options);

  const read = {
    species: readAll(races, transformSpecies, 'species'),
    background: readAll(backgrounds, transformBackground, 'background'),
    feat: readAll(feats, transformFeat, 'feat'),
  };
  const stored = (value: unknown) => toJson(JSON.parse(JSON.stringify(value)));
  const row = (d: Data) => ({ name: d.name, gameSystem: d.gameSystem, description: d.description, data: stored(d.data), featureTexts: stored(d.featureTexts) });

  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<CharacterOptionSeedResult> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OPTION_SEED_LOCK_KEY})`;
    const counts = { created: 0, updated: 0, unchanged: 0 };
    // One delegate per kind; their row shapes are the same.
    const tables = { species: tx.speciesTemplate, background: tx.backgroundTemplate, feat: tx.featTemplate } as unknown as Record<Kind, typeof tx.featTemplate>;
    for (const kind of ['species', 'background', 'feat'] as const) {
      const table = tables[kind];
      const existing = new Map((await table.findMany({ where: { source: 'srd' } })).map((e) => [e.name, e]));
      for (const data of read[kind].rows.map(row)) {
        const found = existing.get(data.name);
        if (found && sameFields(found, data)) counts.unchanged++;
        else if (found) { await table.update({ where: { id: found.id }, data }); counts.updated++; }
        else { await table.create({ data: { ...data, id: randomUUID(), source: 'srd' } }); counts.created++; }
      }
    }
    await recordLibrarySource(tx, 'srd', '2014', { builtIn: true });
    return {
      fetched: races.length + backgrounds.length + feats.length,
      ...counts,
      rejected: read.species.rejected + read.background.rejected + read.feat.rejected,
    };
  }, { timeout: SEED_WRITE_TIMEOUT_MS, maxWait: SEED_WRITE_TIMEOUT_MS });
}

/** How many SRD species, backgrounds and feats this instance holds. */
export async function getCharacterOptionSeedStatus(prisma: PrismaClient): Promise<{ srdSpecies: number; srdBackgrounds: number; srdFeats: number }> {
  const where = { source: 'srd' };
  const [srdSpecies, srdBackgrounds, srdFeats] = await Promise.all([
    prisma.speciesTemplate.count({ where }),
    prisma.backgroundTemplate.count({ where }),
    prisma.featTemplate.count({ where }),
  ]);
  return { srdSpecies, srdBackgrounds, srdFeats };
}
