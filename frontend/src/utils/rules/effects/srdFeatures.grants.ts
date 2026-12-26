// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * SRD 5.1 features that give proficiencies or expertise, as data (`grants`),
 * merged into SRD_FEATURES by srdFeatures.ts. SRD names only.
 * Species traits the library's species data already carries as skills,
 * languages and proficiency texts (Skill Versatility, Extra Language) are not
 * repeated here: the builder reads those from the species row.
 *
 * `class:<class>:multiclass proficiencies` is the SRD's Multiclassing table
 * ("Proficiencies Gained"): what a first level in a class other than the
 * initial one gives. It is read by the level-up under that name, never a
 * feature on a sheet.
 */

import { INSTRUMENTS } from '../spellComponents';
import type { FeatureMapping, ProfGrant } from './srdFeatures';

const give = (what: ProfGrant['what'], ...names: string[]): ProfGrant => ({ what, give: names });
const expertise: ProfGrant = { what: 'skill', level: 'expertise', pick: { count: 2 } };
const multiclass = (...grants: ProfGrant[]): FeatureMapping => ({ grants });

export const SRD_GRANT_FEATURES: Record<string, FeatureMapping> = {
  // Expertise (Bard, 3rd and 10th level; Rogue, 1st and 6th): two skill proficiencies doubled. A Rogue's thieves' tools stay a hand entry.
  'class:bard:expertise': { grants: [expertise] },
  'class:barbarian:multiclass proficiencies': multiclass(give('armor', 'Shields'), give('weapon', 'Simple weapons', 'Martial weapons')),
  // "One musical instrument of your choice."
  'class:bard:multiclass proficiencies': multiclass(give('armor', 'Light armor'), { what: 'skill', pick: { count: 1 } }, { what: 'tool', pick: { count: 1, from: INSTRUMENTS.map((name) => name[0].toUpperCase() + name.slice(1)) } }),
  'class:cleric:multiclass proficiencies': multiclass(give('armor', 'Light armor', 'Medium armor', 'Shields')),
  'class:druid:multiclass proficiencies': multiclass(give('armor', 'Light armor', 'Medium armor', 'Shields')),
  'class:fighter:multiclass proficiencies': multiclass(give('armor', 'Light armor', 'Medium armor', 'Shields'), give('weapon', 'Simple weapons', 'Martial weapons')),
  'class:monk:multiclass proficiencies': multiclass(give('weapon', 'Simple weapons', 'Shortswords')),
  'class:paladin:multiclass proficiencies': multiclass(give('armor', 'Light armor', 'Medium armor', 'Shields'), give('weapon', 'Simple weapons', 'Martial weapons')),
  // "One skill from the class's skill list": `fromClassList` reads the class library's list.
  'class:ranger:multiclass proficiencies': multiclass(give('armor', 'Light armor', 'Medium armor', 'Shields'), give('weapon', 'Simple weapons', 'Martial weapons'), { what: 'skill', pick: { count: 1, fromClassList: true } }),
  'class:rogue:expertise': { grants: [expertise] },
  'class:rogue:multiclass proficiencies': multiclass(give('armor', 'Light armor'), { what: 'skill', pick: { count: 1, fromClassList: true } }, give('tool', "Thieves' tools")),
  'class:warlock:multiclass proficiencies': multiclass(give('armor', 'Light armor'), give('weapon', 'Simple weapons')),
  // Bonus Proficiencies (College of Lore, 3rd level): three skills of your choice.
  'subclass:college of lore:bonus proficiencies': { grants: [{ what: 'skill', pick: { count: 3 } }] },
  // Bonus Proficiency (Life Domain, 1st level): heavy armor.
  'subclass:life domain:bonus proficiency': { grants: [give('armor', 'Heavy armor')] },
  // Dwarven Combat Training (Dwarf), Tool Proficiency (Dwarf: one of three artisan's tools), Keen Senses (Elf), Menacing (Half-Orc), Elf Weapon Training (High Elf).
  'species:dwarf:dwarven combat training': { grants: [give('weapon', 'Battleaxe', 'Handaxe', 'Light hammer', 'Warhammer')] },
  'species:dwarf:tool proficiency': { grants: [{ what: 'tool', pick: { count: 1, from: ["Smith's tools", "Brewer's supplies", "Mason's tools"] } }] },
  'species:elf:keen senses': { grants: [give('skill', 'Perception')] },
  'species:half-orc:menacing': { grants: [give('skill', 'Intimidation')] },
  'species:high elf:elf weapon training': { grants: [give('weapon', 'Longsword', 'Shortsword', 'Shortbow', 'Longbow')] },
};
