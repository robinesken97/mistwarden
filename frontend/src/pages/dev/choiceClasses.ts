// Added for Mistwarden on 2026-12-25.
// Dev only: classes whose features bring a choice, for /dev/levelup and /dev/builder with ?cls=Warlock&lv=3.

export const CHOICE_FEATURES: Record<string, Record<number, string[]>> = {
  Fighter: { 1: ['Fighting Style', 'Second Wind'], 2: ['Action Surge'], 3: ['Martial Archetype'] },
  Ranger: { 1: ['Favored Enemy', 'Natural Explorer'], 2: ['Fighting Style', 'Spellcasting'], 3: ['Ranger Archetype', 'Primeval Awareness'] },
  Sorcerer: { 1: ['Spellcasting', 'Sorcerous Origin'], 2: ['Font of Magic'], 3: ['Metamagic'] },
  Warlock: { 1: ['Otherworldly Patron', 'Pact Magic'], 2: ['Eldritch Invocations'], 3: ['Pact Boon'] },
};

export const CHOICE_SUBCLASSES: Record<string, { name: string; at: number; features: { level: number; name: string }[] }> = {
  Fighter: { name: 'Champion', at: 3, features: [{ level: 3, name: 'Improved Critical' }, { level: 7, name: 'Remarkable Athlete' }, { level: 10, name: 'Additional Fighting Style' }] },
  Ranger: { name: 'Hunter', at: 3, features: [{ level: 3, name: 'Hunter’s Prey' }] },
  Sorcerer: { name: 'Draconic Bloodline', at: 1, features: [{ level: 1, name: 'Dragon Ancestor' }] },
  Warlock: { name: 'The Fiend', at: 1, features: [] },
};
