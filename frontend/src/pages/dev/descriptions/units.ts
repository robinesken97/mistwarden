// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// The text units the pilot sets, cut from the samples' own text without changing a word: each has an id the hand-made marks (marks.ts) are filed under.

import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import { formatSkillList } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import { FIGHTER, FIREBALL, SHIELD, DETECT_MAGIC, GIANT_SPIDER, FLAME_TONGUE } from './srdSamples';

/** A class description's "**Label:** value" lines, then the rest (the equipment: a heading, a sentence and the choices). Every line the seed writes (classSeed.ts transformClass). */
export function classParts(description: string) {
  const lines = description.split('\n');
  const facts: Array<[string, string]> = [];
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^\*\*(.+?):\*\* (.*)$/.exec(lines[i]);
    if (!m) break;
    facts.push([m[1], m[2]]);
  }
  const rest = lines.slice(i).join('\n').trim();
  const equipment = rest.replace(/^\*\*Equipment\*\*\s*/, '').trim();
  return { facts, equipment };
}

/** A class's feature texts by the level its table first names them at, the order a player meets them. */
export function featuresByLevel(texts: Record<string, string>, levels: ReadonlyArray<{ features: readonly string[] }>) {
  const place = (name: string) => {
    const level = levels.findIndex((l) => l.features.some((f) => f.startsWith(name)));
    return { level: level + 1, order: level < 0 ? 0 : levels[level].features.findIndex((f) => f.startsWith(name)) };
  };
  /** Every level whose table row has the feature by the same name (the Ability Score Improvement comes again and again). */
  const again = (name: string) => levels.flatMap((l, i) => (l.features.includes(name) ? [i + 1] : []));
  return Object.entries(texts).map(([name, text]) => ({ name, text, again: again(name), ...place(name) })).sort((a, b) => a.level - b.level || a.order - b.order);
}

/** The equipment: the sentence above the choices, and each choice with its alternatives in one run of text; "or (b)" keeps together with the word after it (only two spaces become no-break spaces), so a line never ends on it. */
export function equipmentParts(equipment: string) {
  const [intro, ...lines] = equipment.split(/^\* /m).map((part) => part.trim());
  return { intro, choices: lines.map((line) => line.replace(/ or (\(\*\w\*\)) /g, ' or\u00a0$1\u00a0')) };
}

/** A feature's own text and the choices in it (its `####` headings, a Fighting Style's options); none when the text has no such heading. */
export function featureParts(text: string) {
  const [intro, ...parts] = text.split(/^#### (.+?)\s*$/m);
  const choices: Array<{ name: string; text: string }> = [];
  for (let i = 0; i < parts.length; i += 2) choices.push({ name: parts[i], text: parts[i + 1].trim() });
  return { intro: intro.trim(), choices };
}

/**
 * "Choose two skills from Acrobatics, Athletics, and Survival" as its words and the skills, by the sheet's keys; null when any word is left over, so the sentence stays a
 * sentence. "Animal, Handling" (Open5e's Fighter) is Animal Handling, as the class seed reads it (backend classSeed.ts skillsNamed).
 */
export function skillChoice(text: string) {
  const [, lead, list] = /^(Choose .+? from) (.+)$/.exec(text) ?? [];
  if (!list) return null;
  let rest = list.replace(/[,\s]+/g, ' ');
  const skills = FIFTH_EDITION_SKILLS.filter(({ label }) => {
    const named = rest.includes(label);
    rest = rest.replace(label, '');
    return named;
  });
  return /^(\s|and)*$/.test(rest) ? { lead, skills } : null;
}

const fighter = classParts(FIGHTER.description);
const equipment = equipmentParts(fighter.equipment);
export const FIGHTER_EQUIPMENT = { intro: equipment.intro, choices: equipment.choices.map((_, i) => `fighter:equipment:${i}`) };

/** The senses one by one, each with its comma, so a sense and its range can stay together on a line. */
export const SPIDER_SENSES = GIANT_SPIDER.senses.split(/(?<=,) /);

/** A longer list of senses, to try the wrapping at 360 (`?senses=long`). */
export const LONG_SENSES = ['blindsight 60 ft. (blind beyond this radius),', 'darkvision 120 ft.,', 'passive Perception 10'] as const;

/** Every unit's text by id, for the marks and for the test that the marks change no word. */
export const UNITS: Record<string, string> = {
  ...Object.fromEntries(fighter.facts.map(([label, value]) => [`fighter:fact:${label}`, value])),
  ...Object.fromEntries(equipment.choices.map((line, i) => [FIGHTER_EQUIPMENT.choices[i], line])),
  ...Object.fromEntries(Object.entries(FIGHTER.featureTexts).flatMap(([name, text]) => {
    const { intro, choices } = featureParts(text);
    return [[`fighter:feature:${name}`, intro], ...choices.map((c) => [`fighter:feature:${name}:${c.name}`, c.text])];
  })),
  'flame-tongue': FLAME_TONGUE.description,
  fireball: FIREBALL.description,
  shield: SHIELD.description,
  'detect-magic': DETECT_MAGIC.description,
  'spider:fact:Hit Points': `${GIANT_SPIDER.hpMax} (${GIANT_SPIDER.hitDice})`,
  'spider:fact:Speed': GIANT_SPIDER.speed,
  'spider:fact:Skills': formatSkillList(GIANT_SPIDER.skills),
  ...Object.fromEntries([...SPIDER_SENSES, ...LONG_SENSES].map((sense) => [`spider:sense:${sense}`, sense])),
  ...Object.fromEntries(GIANT_SPIDER.traits.map((t) => [`spider:trait:${t.name}`, t.description])),
  ...Object.fromEntries(GIANT_SPIDER.actions.map((a) => [`spider:action:${a.name}`, a.description])),
};
