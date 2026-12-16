// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// ============================================
// The elements of the pilot's texts, marked BY HAND (no matcher): the exact words, in reading order, what they are (common/RulesText.tsx Mark). A bare
// word that is also an element's name stays unmarked on purpose (and the action economy, "bonus action" and "reaction", and the "Attack action", have no symbol in the app to mark with): the "fire" of "The fire spreads", the "force" of "magical force", "light" in bright
// light, a "shield" or "help" anywhere. descriptions.test.tsx holds every mark to its text.
// ============================================

import type { Mark } from '@/components/common/RulesText';

const abl = (find: string, key: string): Mark => ({ find, kind: 'abl', key });
const dmg = (find: string, key = find, skip?: number): Mark => ({ find, kind: 'dmg', key, skip });
const dice = (find: string, key: string): Mark => ({ find, kind: 'dice', key });
const skill = (find: string, key: string): Mark => ({ find, kind: 'skill', key });
const cond = (find: string, key: string): Mark => ({ find, kind: 'cond', key });
const num = (find: string): Mark => ({ find, kind: 'num' });
const lead = (find: string): Mark => ({ find, kind: 'lead' });
const dist = (find: string): Mark => ({ find, kind: 'dist' });
const area = (find: string): Mark => ({ find, kind: 'area' });

export const MARKS: Record<string, Mark[]> = {
  'fighter:fact:Saving Throws': [abl('Strength', 'str'), abl('Constitution', 'con')],
  // The fact's own symbol is the die, so its value is only bold.
  'fighter:fact:Hit Dice': [num('1d10')],
  'fighter:fact:Hit Points at 1st Level': [abl('Constitution', 'con')],
  'fighter:fact:Hit Points at Higher Levels': [dice('1d10', 'd10'), abl('Constitution', 'con')],
  'fighter:feature:Fighting Style:Archery': [num('+2')],
  'fighter:feature:Fighting Style:Defense': [num('+1')],
  'fighter:feature:Fighting Style:Dueling': [num('+2')],
  'fighter:feature:Fighting Style:Protection': [dist('5 feet')],
  'fighter:feature:Second Wind': [dice('1d10', 'd10')],

  // A light's radius is a distance. "within 5 feet", "reach", "range" and a sense's range are distances, a cone or a sphere an area.
  'flame-tongue': [dist('40-foot radius'), dist('40 feet'), dice('2d6', 'd6'), dmg('fire')],

  // "explosion of flame" and "The fire spreads" stay plain: the spell names no damage type there.
  fireball: [area('20-foot-radius sphere'), abl('dexterity', 'dex'), dice('8d6', 'd6'), dmg('fire'), dice('1d6', 'd6')],
  // "magical force" is no damage type here, "AC" has no symbol, "magic missile" is a spell's name.
  shield: [num('+5'), { find: 'magic missile', kind: 'spell' }],

  'spider:fact:Hit Points': [dice('26 (4d10+4)', 'd10')],
  // Speeds use the movement symbols (ActionIcon): a plain walking speed has none, the fact's own symbol says it.
  'spider:fact:Speed': [{ find: 'climb 30 ft', kind: 'act', key: 'climb' }],
  'spider:fact:Skills': [skill('Stealth', 'stealth')],
  'spider:sense:blindsight 10 ft.,': [dist('10 ft')],
  'spider:sense:darkvision 60 ft.,': [dist('60 ft')],
  'spider:sense:passive Perception 10': [skill('Perception', 'perception')],
  'spider:action:Bite': [
    lead('Melee Weapon Attack:'), num('+5 to hit'), dist('5 ft'), lead('Hit:'), dice('7 (1d8 + 3)', 'd8'), dmg('piercing'), num('DC 11'), abl('Constitution', 'con'),
    dice('9 (2d8)', 'd8'), dmg('poison'), dmg('poison'), cond('poisoned', 'poisoned'), cond('paralyzed', 'paralyzed'), cond('poisoned', 'poisoned'),
  ],
  'spider:action:Web (Recharge 5-6)': [
    lead('Ranged Weapon Attack:'), num('+5 to hit'), dist('30/60 ft'), lead('Hit:'), cond('restrained', 'restrained'), num('DC 12'), abl('Strength', 'str'),
    dmg('fire'), dmg('bludgeoning'), dmg('poison'), dmg('psychic'),
  ],
};

/** What a feature costs on a turn, by hand like the marks: its text says "use a bonus action", no field of the app holds it. */
export const FEATURE_ACTION: Record<string, string> = { 'Second Wind': 'Bonus action' };
