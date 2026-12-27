// Added for Mistwarden on 2026-12-06.
/**
 * A 5E character as the values of a fillable 5E character sheet form: which
 * form field gets which text, which check boxes are ticked, and what did not
 * fit (more spells or attacks than the form has rows, longer text than a box
 * holds), which goes on a plain page added at the end.
 *
 * The field names are those of the common fillable 5E character sheet form
 * (three pages: the character, the details, spellcasting). A field another
 * form lacks is skipped when filling, so a different form fills in part.
 * Reads the sheet through the helpers the on-screen sheet uses, so the
 * numbers match it, and hand-entered extras fill like the rest.
 */

import type { FifthEditionCharacterData } from '@/types/game-systems';
import {
  FIFTH_EDITION_SKILLS,
  sheetAbilityModifier,
  sheetAbilityScore,
  fifthEditionCustomSkillBonus,
  fifthEditionSaveBonus,
  fifthEditionSkillBonus,
  fifthEditionSpellAttackBonus,
  fifthEditionSpellSaveDC,
  formatModifier,
  hasSpellcasting,
  passiveScore,
  readCustomSkills,
  fifthEditionArmorClass,
  fifthEditionSpeed,
} from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { hitDiceMaximum } from '@/utils/hitDice';
import { collectPrintSpells, otherCastingSheets } from '@/utils/printSpells';
import { inspirationCount } from '@/utils/inspiration';
import { listedAttacks } from '@/utils/sheetAttacks';
import type { DerivedAttack } from '@/utils/rules/effects';

export interface SheetFormValues {
  /** Form field name (as the form spells it, trimmed) → text. */
  text: Record<string, string>;
  /** Check boxes to tick. */
  checks: string[];
  /** What did not fit, for the added page: a heading and its text. */
  overflow: Array<{ title: string; text: string }>;
  /** A box field's heading, for the added page when the form's box is smaller than its text. */
  titles: Record<string, string>;
}

const ABILITIES = [
  ['strength', 'STR', 'STRmod', 'ST Strength', 'Check Box 11'],
  ['dexterity', 'DEX', 'DEXmod', 'ST Dexterity', 'Check Box 18'],
  ['constitution', 'CON', 'CONmod', 'ST Constitution', 'Check Box 19'],
  ['intelligence', 'INT', 'INTmod', 'ST Intelligence', 'Check Box 20'],
  ['wisdom', 'WIS', 'WISmod', 'ST Wisdom', 'Check Box 21'],
  ['charisma', 'CHA', 'CHamod', 'ST Charisma', 'Check Box 22'],
] as const;

/** Skill key → [bonus field, proficiency check box]. */
const SKILL_FIELDS: Record<string, [string, string]> = {
  acrobatics: ['Acrobatics', 'Check Box 23'],
  animalHandling: ['Animal', 'Check Box 24'],
  arcana: ['Arcana', 'Check Box 25'],
  athletics: ['Athletics', 'Check Box 26'],
  deception: ['Deception', 'Check Box 27'],
  history: ['History', 'Check Box 28'],
  insight: ['Insight', 'Check Box 29'],
  intimidation: ['Intimidation', 'Check Box 30'],
  investigation: ['Investigation', 'Check Box 31'],
  medicine: ['Medicine', 'Check Box 32'],
  nature: ['Nature', 'Check Box 33'],
  perception: ['Perception', 'Check Box 34'],
  performance: ['Performance', 'Check Box 35'],
  persuasion: ['Persuasion', 'Check Box 36'],
  religion: ['Religion', 'Check Box 37'],
  sleightOfHand: ['SleightofHand', 'Check Box 38'],
  stealth: ['Stealth', 'Check Box 39'],
  survival: ['Survival', 'Check Box 40'],
};

const ATTACK_ROWS = [
  ['Wpn Name', 'Wpn1 AtkBonus', 'Wpn1 Damage'],
  ['Wpn Name 2', 'Wpn2 AtkBonus', 'Wpn2 Damage'],
  ['Wpn Name 3', 'Wpn3 AtkBonus', 'Wpn3 Damage'],
] as const;

const DEATH_SAVES = { successes: ['Check Box 12', 'Check Box 13', 'Check Box 14'], failures: ['Check Box 15', 'Check Box 16', 'Check Box 17'] };

const spellRows = (numbers: number[]) => numbers.map((n) => `Spells ${n}`);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Per spell level (0 = cantrips), its rows top to bottom, as the form numbers them. */
export const SPELL_ROWS: readonly string[][] = [
  spellRows([1014, ...range(1016, 1022)]),
  spellRows([1015, ...range(1023, 1033)]),
  spellRows([1046, ...range(1034, 1045)]),
  spellRows([1048, 1047, ...range(1049, 1059)]),
  spellRows([1061, 1060, ...range(1062, 1072)]),
  spellRows([1074, 1073, ...range(1075, 1081)]),
  spellRows([1083, 1082, ...range(1084, 1090)]),
  spellRows([1092, 1091, ...range(1093, 1099)]),
  spellRows([10101, 10100, ...range(10102, 10106)]),
  spellRows([10108, 10107, 10109, 101010, 101011, 101012, 101013]),
];

/** The check boxes beside the rows of levels 1 to 9, in SPELL_ROWS order. */
const PREPARED_BOXES: string[] = [
  251, 309, ...range(3010, 3019),
  313, 310, ...range(3020, 3030),
  315, 314, ...range(3031, 3041),
  317, 316, ...range(3042, 3052),
  319, 318, ...range(3053, 3059),
  321, 320, ...range(3060, 3066),
  323, 322, ...range(3067, 3073),
  325, 324, ...range(3074, 3078),
  327, 326, ...range(3079, 3083),
].map((n) => `Check Box ${n}`);

/** A spell row → its "prepared" check box (cantrips have none). */
const PREPARED_BOX: Record<string, string> = Object.fromEntries(
  SPELL_ROWS.slice(1).flat().map((row, i) => [row, PREPARED_BOXES[i]]),
);

/** How much text a multi-line box holds at the size it is filled at (8 pt); the rest overflows. */
export const BOX_CHARS: Record<string, number> = {
  AttacksSpellcasting: 480,
  ProficienciesLang: 540,
  Equipment: 480,
  'Features and Traits': 1500,
  'Feat+Traits': 1800,
  PersonalityTraits: 190,
  Ideals: 110,
  Bonds: 110,
  Flaws: 110,
  Allies: 900,
  Backstory: 1500,
  Treasure: 1300,
};

/** Every field this mapping can fill, for counting how many a form has. */
export function sheetFormFieldNames(): string[] {
  return [
    'CharacterName', 'CharacterName 2', 'ClassLevel', 'Background', 'PlayerName', 'Race', 'Alignment', 'XP', 'Inspiration',
    'ProfBonus', 'AC', 'Initiative', 'Speed', 'HPMax', 'HPCurrent', 'HPTemp', 'HDTotal', 'HD', 'Passive',
    'CP', 'SP', 'EP', 'GP', 'PP', 'Age', 'Height', 'Weight', 'Eyes', 'Skin', 'Hair', 'FactionName',
    'Spellcasting Class 2', 'SpellcastingAbility 2', 'SpellSaveDC 2', 'SpellAtkBonus 2',
    ...ABILITIES.flatMap(([, score, mod, save, box]) => [score, mod, save, box]),
    ...Object.values(SKILL_FIELDS).flat(),
    ...ATTACK_ROWS.flat(),
    ...DEATH_SAVES.successes, ...DEATH_SAVES.failures,
    ...Object.keys(BOX_CHARS),
    ...range(19, 27).flatMap((n) => [`SlotsTotal ${n}`, `SlotsRemaining ${n}`]),
    ...SPELL_ROWS.flat(), ...PREPARED_BOXES,
  ];
}

/** Text cut to `max` characters at a line or a word; the rest is returned. */
export function splitText(text: string, max: number): [string, string] {
  if (text.length <= max) return [text, ''];
  const head = text.slice(0, max);
  const at = Math.max(head.lastIndexOf('\n'), head.lastIndexOf(' '));
  const cut = at > max / 2 ? at : max;
  return [text.slice(0, cut).trimEnd(), text.slice(cut).trimStart()];
}

const lines = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join('\n');

/** `derived`: the worked-out attacks, listed after the stored ones as the sheet does (utils/sheetAttacks.ts). */
export function sheetFormValues(data: FifthEditionCharacterData, derived: readonly DerivedAttack[] = [], /** The library's text of each feature the sheet holds as a pointer, by its place. */ featureTexts: ReadonlyArray<string | null | undefined> = []): SheetFormValues {
  const text: Record<string, string> = {};
  const checks: string[] = [];
  const overflow: SheetFormValues['overflow'] = [];
  /** Each box's heading, for text a form's box turns out too small for. */
  const titles: Record<string, string> = {};
  const put = (field: string, value: unknown) => {
    if (value === undefined || value === null || String(value).trim() === '') return;
    text[field] = String(value);
  };
  /** A multi-line box: what fits goes in, the rest onto the added page. */
  const box = (field: string, value: string, title: string) => {
    if (!value.trim()) return;
    const [fits, rest] = splitText(value.trim(), BOX_CHARS[field] ?? value.length);
    put(field, fits);
    titles[field] = title;
    if (rest) overflow.push({ title: `${title} (continued)`, text: rest });
  };

  const name = data.characterName;
  put('CharacterName', name);
  put('CharacterName 2', name);
  // A class text that names its own levels ("Fighter 5 / Wizard 3") is not followed by the total.
  put('ClassLevel', /\d/.test(data.class ?? '') ? data.class : [data.class, data.level].filter((v) => v !== undefined && v !== '').join(' '));
  put('Background', data.background);
  put('PlayerName', data.playerName);
  put('Race', data.race);
  put('Alignment', data.alignment);
  put('XP', data.experiencePoints);
  // The form's box is text: the count, empty for none.
  if (inspirationCount(data.inspiration) > 0) put('Inspiration', inspirationCount(data.inspiration));

  for (const [key, score, mod, save, saveBox] of ABILITIES) {
    const stat = data.stats?.[key];
    if (stat && typeof stat.score === 'number') {
      put(score, sheetAbilityScore(data, key, stat.score));
      put(mod, formatModifier(sheetAbilityModifier(data, key)));
    }
    if (data.stats) put(save, formatModifier(fifthEditionSaveBonus(data, key)));
    if (data.savingThrows?.[key]?.proficient) checks.push(saveBox);
  }
  for (const skill of FIFTH_EDITION_SKILLS) {
    const [field, skillBox] = SKILL_FIELDS[skill.key];
    if (data.stats) put(field, formatModifier(fifthEditionSkillBonus(data, skill.key)));
    const own = data.skills?.[skill.key as keyof NonNullable<typeof data.skills>];
    if (own?.proficient || own?.expertise) checks.push(skillBox);
  }

  put('ProfBonus', formatModifier(data.proficiencyBonus));
  put('AC', data.armorClass === undefined ? undefined : fifthEditionArmorClass(data).value);
  if (data.stats?.dexterity) put('Initiative', formatModifier(fifthEditionInitiativeModifier(data)));
  if (data.speed !== undefined) put('Speed', `${fifthEditionSpeed(data).value ?? data.speed} ft`);
  if (data.hp) {
    put('HPMax', data.hp.maximum);
    put('HPCurrent', data.hp.current);
    if (data.hp.temporary > 0) put('HPTemp', data.hp.temporary);
  }
  const hitDice = data.hitDice ?? [];
  put('HDTotal', hitDice.map((hd) => `${hitDiceMaximum(hd) ?? ''}${hd.die ?? hd.total ?? ''}`).join(', '));
  put('HD', hitDice.map((hd) => `${hd.remaining}${hd.die ?? ''}`).join(', '));
  DEATH_SAVES.successes.slice(0, data.deathSaves?.successes ?? 0).forEach((b) => checks.push(b));
  DEATH_SAVES.failures.slice(0, data.deathSaves?.failures ?? 0).forEach((b) => checks.push(b));
  put('Passive', passiveScore(fifthEditionSkillBonus(data, 'perception') + (data.passivePerceptionBonus ?? 0)));

  // Attacks: three rows, the rest (and every row's extras) in the box below them.
  const attacks = listedAttacks(data, derived);
  const damage = (roll?: string, type?: string) => [roll, type].filter(Boolean).join(' ');
  attacks.slice(0, ATTACK_ROWS.length).forEach((attack, i) => {
    const [n, hit, dmg] = ATTACK_ROWS[i];
    put(n, attack.name);
    put(hit, formatModifier(attack.attackBonus));
    put(dmg, damage(attack.damageRoll, attack.damageType));
  });
  box('AttacksSpellcasting', lines(
    ...attacks.slice(0, ATTACK_ROWS.length).flatMap((a) => [
      ...(a.additionalDamage ?? []).map((x) => `${a.name}: + ${damage(x.damageRoll, x.damageType)}${x.label ? ` (${x.label})` : ''}`),
      a.notes && `${a.name}: ${a.notes}`,
    ]),
    ...attacks.slice(ATTACK_ROWS.length).map((a) => `${a.name} ${formatModifier(a.attackBonus)}, ${damage(a.damageRoll, a.damageType)}${a.range != null ? `, ${a.range} ft` : ''}`),
  ), 'Attacks');

  const coins = data.currency;
  if (coins) (['cp', 'sp', 'ep', 'gp', 'pp'] as const).forEach((c) => put(c.toUpperCase(), coins[c]));

  // Proficiencies, with the player's own skills, which the form has no rows for.
  const groups = readProficiencyGroups(data);
  const custom = readCustomSkills(data);
  box('ProficienciesLang', lines(
    groups.armor.trim() && `Armor: ${groups.armor.trim()}`,
    groups.weapons.trim() && `Weapons: ${groups.weapons.trim()}`,
    groups.tools.trim() && `Tools: ${groups.tools.trim()}`,
    groups.languages.trim() && `Languages: ${groups.languages.trim()}`,
    custom.length > 0 && `Other skills: ${custom.map((s) => `${s.name} ${formatModifier(fifthEditionCustomSkillBonus(data, s))}`).join(', ')}`,
  ), 'Proficiencies & Languages');

  box('Equipment', lines(...(data.inventory ?? []).filter((i) => i?.name).map((i) =>
    `${i.quantity && i.quantity !== 1 ? `${i.quantity}× ` : ''}${i.name}${i.equipped ? ' (equipped)' : ''}${i.attuned ? ' (attuned)' : ''}`)), 'Equipment');
  box('Features and Traits', collectSheetFeatures(data).map((f, i) => {
    // A library text is Markdown, the form plain text.
    const told = featureTexts[i]?.replace(/[*_#`]+/g, '') || f.description;
    return told ? `${f.name}. ${told}` : f.name;
  }).join('\n'), 'Features & Traits');
  box('Feat+Traits', data.additionalFeaturesAndTraits ?? '', 'Additional Features & Traits');

  // Details page.
  const looks = data.appearance ?? {};
  (['Age', 'Height', 'Weight', 'Eyes', 'Skin', 'Hair'] as const).forEach((f) => put(f, looks[f.toLowerCase() as keyof typeof looks]));
  box('PersonalityTraits', data.personality?.traits ?? '', 'Personality Traits');
  box('Ideals', data.personality?.ideals ?? '', 'Ideals');
  box('Bonds', data.personality?.bonds ?? '', 'Bonds');
  box('Flaws', data.personality?.flaws ?? '', 'Flaws');
  put('FactionName', data.alliesAndOrganizations?.name);
  box('Allies', data.alliesAndOrganizations?.description ?? '', 'Allies & Organizations');
  box('Backstory', data.backstory ?? '', 'Backstory');
  box('Treasure', data.treasure ?? '', 'Treasure');

  // Spellcasting page.
  if (hasSpellcasting(data)) {
    put('Spellcasting Class 2', data.spellcasting?.class);
    put('SpellcastingAbility 2', data.spellcasting?.ability);
    put('SpellSaveDC 2', fifthEditionSpellSaveDC(data));
    put('SpellAtkBonus 2', formatModifier(fifthEditionSpellAttackBonus(data)));
    // One box each on the form: a further class's numbers go to the page added at the end.
    const others = otherCastingSheets(data);
    if (others.length > 0) {
      overflow.push({ title: 'More spellcasting', text: others.map(({ name, ability, sheet }) => `${name}: ${ability}, save DC ${fifthEditionSpellSaveDC(sheet)}, attack ${formatModifier(fifthEditionSpellAttackBonus(sheet))}`).join('\n') });
    }
    // The common form has no box for pact slots: they are counted in their level's, as a player writes them on paper.
    const pact = data.spellcasting?.pactSlots;
    for (const level of range(1, 9)) {
      const stored = data.spellcasting?.slots?.[String(level) as keyof NonNullable<NonNullable<typeof data.spellcasting>['slots']>];
      const withPact = pact && pact.level === level && pact.total > 0;
      const slot = withPact ? { total: (stored?.total ?? 0) + pact.total, expended: (stored?.expended ?? 0) + pact.expended } : stored;
      if (!slot || !(slot.total > 0)) continue;
      put(`SlotsTotal ${18 + level}`, slot.total);
      // The field's name says remaining, but the common form prints it as "slots expended".
      put(`SlotsRemaining ${18 + level}`, slot.expended ?? 0);
    }
    const spells = collectPrintSpells(data);
    const extra: string[] = [];
    SPELL_ROWS.forEach((rows, level) => {
      const atLevel = spells.filter((s) => s.level === level);
      atLevel.forEach((spell, i) => {
        if (i >= rows.length) {
          extra.push(`${level === 0 ? 'Cantrip' : `Level ${level}`}: ${spell.name}${spell.prepared ? ' (prepared)' : ''}`);
          return;
        }
        put(rows[i], spell.name);
        if (spell.prepared && PREPARED_BOX[rows[i]]) checks.push(PREPARED_BOX[rows[i]]);
      });
    });
    if (extra.length > 0) overflow.push({ title: 'More spells', text: extra.join('\n') });
  }

  return { text, checks, overflow, titles };
}
