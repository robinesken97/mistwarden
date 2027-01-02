// Added for Mistwarden on 2027-01-02.
/** A first set of spells for each casting class, for somebody who does not know them yet: fills what is open, never changes a choice. SRD 5.1 names only. */
import { listName, spellKey, spellTask, type Taught } from '@/utils/spellTask';
import type { OpenClassSpells, OpenSpell } from '@/utils/rules/classSpells';

/** By spell level, cantrips first, the most useful ones first. */
export const SUGGESTED_SPELLS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  bard: [['Vicious Mockery', 'Minor Illusion', 'Mage Hand', 'Light'], ['Healing Word', 'Faerie Fire', 'Hideous Laughter', 'Charm Person', 'Detect Magic'], ['Hold Person', 'Invisibility', 'Lesser Restoration'], ['Hypnotic Pattern', 'Dispel Magic'], ['Dimension Door', 'Greater Invisibility'], ['Mass Cure Wounds', 'Greater Restoration'], ['True Seeing'], ['Teleport'], ['Power Word Stun'], ['Foresight']],
  cleric: [['Sacred Flame', 'Guidance', 'Thaumaturgy', 'Light', 'Spare the Dying'], ['Bless', 'Cure Wounds', 'Guiding Bolt', 'Healing Word', 'Shield of Faith', 'Detect Magic'], ['Aid', 'Spiritual Weapon', 'Lesser Restoration', 'Hold Person'], ['Spirit Guardians', 'Revivify', 'Dispel Magic', 'Mass Healing Word'], ['Banishment', 'Death Ward', 'Guardian of Faith'], ['Flame Strike', 'Mass Cure Wounds', 'Greater Restoration'], ['Heal', 'Blade Barrier'], ['Fire Storm', 'Resurrection'], ['Holy Aura'], ['Mass Heal']],
  druid: [['Produce Flame', 'Shillelagh', 'Guidance', 'Druidcraft'], ['Entangle', 'Healing Word', 'Faerie Fire', 'Goodberry', 'Thunderwave', 'Cure Wounds'], ['Moonbeam', 'Pass without Trace', 'Flaming Sphere', 'Lesser Restoration'], ['Call Lightning', 'Conjure Animals', 'Dispel Magic'], ['Polymorph', 'Ice Storm', 'Wall of Fire'], ['Mass Cure Wounds', 'Greater Restoration'], ['Heal', 'Sunbeam'], ['Fire Storm', 'Regenerate'], ['Sunburst'], ['Foresight']],
  paladin: [[], ['Bless', 'Cure Wounds', 'Shield of Faith', 'Divine Favor', 'Command'], ['Aid', 'Lesser Restoration', 'Find Steed'], ['Revivify', 'Dispel Magic', 'Magic Circle'], ['Banishment', 'Death Ward'], ['Raise Dead', 'Geas']],
  ranger: [[], ['Hunter’s Mark', 'Cure Wounds', 'Goodberry', 'Fog Cloud'], ['Pass without Trace', 'Spike Growth', 'Lesser Restoration'], ['Conjure Animals', 'Water Breathing'], ['Freedom of Movement', 'Stoneskin'], ['Tree Stride']],
  sorcerer: [['Fire Bolt', 'Mage Hand', 'Light', 'Minor Illusion', 'Prestidigitation', 'Ray of Frost'], ['Magic Missile', 'Shield', 'Burning Hands', 'Sleep'], ['Scorching Ray', 'Misty Step', 'Mirror Image'], ['Fireball', 'Counterspell', 'Fly'], ['Polymorph', 'Dimension Door'], ['Cone of Cold', 'Telekinesis'], ['Disintegrate'], ['Teleport'], ['Sunburst'], ['Wish']],
  warlock: [['Eldritch Blast', 'Minor Illusion', 'Mage Hand', 'Prestidigitation'], ['Charm Person', 'Hellish Rebuke', 'Expeditious Retreat'], ['Misty Step', 'Hold Person', 'Invisibility'], ['Hypnotic Pattern', 'Counterspell', 'Fly'], ['Banishment', 'Dimension Door'], ['Hold Monster', 'Scrying'], ['True Seeing'], ['Finger of Death'], ['Power Word Stun'], ['Foresight']],
  wizard: [['Fire Bolt', 'Mage Hand', 'Light', 'Prestidigitation', 'Ray of Frost'], ['Magic Missile', 'Shield', 'Mage Armor', 'Sleep', 'Detect Magic', 'Find Familiar', 'Burning Hands', 'Thunderwave'], ['Misty Step', 'Scorching Ray', 'Web', 'Invisibility', 'Mirror Image'], ['Fireball', 'Counterspell', 'Fly', 'Haste', 'Dispel Magic'], ['Polymorph', 'Greater Invisibility', 'Dimension Door'], ['Wall of Force', 'Cone of Cold', 'Telekinesis'], ['Disintegrate', 'Chain Lightning'], ['Teleport', 'Forcecage'], ['Maze', 'Mind Blank'], ['Wish', 'Time Stop']],
};

/** One after the other from each list, until `count` are taken. */
function inTurn<T>(lists: readonly T[][], count: number): T[] {
  const out: T[] = [];
  for (let i = 0; out.length < count && lists.some((l) => i < l.length); i += 1) {
    for (const l of lists) if (i < l.length && out.length < count) out.push(l[i]);
  }
  return out;
}

/** What to add, and for a book which of its spells to prepare; null for a class the table does not know. */
export function suggestSpells(c: OpenClassSpells, taught?: Taught): { add: OpenSpell[]; prepare: string[] } | null {
  const table = SUGGESTED_SPELLS[listName(c).toLowerCase()];
  if (!table) return null;
  const task = spellTask(c, taught);
  const free = (spells: readonly OpenSpell[], level: number) => {
    // A spell on the sheet, one a lesson teaches and one of a school the class rarely learns are not suggested.
    const open = spells.filter((s) => s.state === 'open' && s.spell && !s.otherSchool && !taught?.all.has(spellKey(s.name)));
    const named = (table[level] ?? []).flatMap((name) => open.find((s) => spellKey(s.name).replace(/’/g, "'") === spellKey(name).replace(/’/g, "'")) ?? []);
    return [...named, ...open.filter((s) => !named.includes(s))];
  };
  const openOf = (limit: number | undefined, count: number) => Math.max(0, (limit ?? 0) - count);
  const counter = task.counters[0];
  const spells = inTurn(c.levels.map((l) => free(l.spells, l.level)), openOf(counter?.limit, counter?.count ?? 0));
  const add = [...free(c.cantripSpells, 0).slice(0, openOf(task.cantrips.limit, task.cantrips.count)), ...spells];
  if (c.way !== 'book') return { add, prepare: [] };
  const inBook = [...c.levels.flatMap((l) => l.spells.filter((s) => s.state === 'book')), ...spells];
  return { add, prepare: inBook.slice(0, openOf(task.counters[1].limit, task.counters[1].count)).map((s) => spellKey(s.name)) };
}
