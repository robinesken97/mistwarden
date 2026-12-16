// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// The text units the pilot sets, cut from the samples' own text without changing a word: each has an id the hand-made marks (marks.ts) are filed under.

import { formatSkillList } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import { FIGHTER, FIREBALL, SHIELD, GIANT_SPIDER, FLAME_TONGUE } from './srdSamples';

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
  return Object.entries(texts).map(([name, text]) => ({ name, text, ...place(name) })).sort((a, b) => a.level - b.level || a.order - b.order);
}

const fighter = classParts(FIGHTER.description);

/** Every unit's text by id, for the marks and for the test that the marks change no word. */
export const UNITS: Record<string, string> = {
  ...Object.fromEntries(fighter.facts.map(([label, value]) => [`fighter:fact:${label}`, value])),
  'fighter:equipment': fighter.equipment,
  ...Object.fromEntries(Object.entries(FIGHTER.featureTexts).map(([name, text]) => [`fighter:feature:${name}`, text])),
  'flame-tongue': FLAME_TONGUE.description,
  fireball: FIREBALL.description,
  shield: SHIELD.description,
  'spider:fact:Hit Points': `${GIANT_SPIDER.hpMax} (${GIANT_SPIDER.hitDice})`,
  'spider:fact:Speed': GIANT_SPIDER.speed,
  'spider:fact:Skills': formatSkillList(GIANT_SPIDER.skills),
  'spider:fact:Senses': GIANT_SPIDER.senses,
  ...Object.fromEntries(GIANT_SPIDER.traits.map((t) => [`spider:trait:${t.name}`, t.description])),
  ...Object.fromEntries(GIANT_SPIDER.actions.map((a) => [`spider:action:${a.name}`, a.description])),
};
