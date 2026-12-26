// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { FEATURE_LINE_KEYS, FEATURE_LINE_MAX, featureLine, lineFromText, shortOf, TEXT_LINE_MAX } from '../featureLines';
import { mappingKeyParts, SRD_FEATURES, type FeatureKind } from '../rules/effects/srdFeatures';

/**
 * Every feature the app ships, as it reaches a sheet: the SRD 5.1 seed (Open5e, wotc-srd) read by backend/src/services/classSeed.ts and
 * characterOptionSeed.ts, `name@level`. Every class has Ability Score Improvement on top. Human brings no trait.
 */
const SHIPPED: Partial<Record<FeatureKind, Record<string, string>>> = {
  class: {
    Barbarian: `Rage@1 | Unarmored Defense@1 | Reckless Attack@2 | Danger Sense@2 | Primal Path@3 | Extra Attack@5 | Fast Movement@5 | Feral Instinct@7 | Brutal Critical (1 die)@9 | Relentless@11 | Brutal Critical (2 dice)@13 | Persistent Rage@15 | Brutal Critical (3 dice)@17 | Indomitable Might@18 | Primal Champion@20`,
    Bard: `Spellcasting@1 | Bardic Inspiration (d6)@1 | Jack of All Trades@2 | Song of Rest (d6)@2 | Bard College@3 | Expertise@3 | Bardic Inspiration (d8)@5 | Font of Inspiration@5 | Countercharm@6 | Song of Rest (d8)@9 | Bardic Inspiration (d10)@10 | Expertise@10 | Magical Secrets@10 | Song of Rest (d10)@13 | Magical Secrets@14 | Bardic Inspiration (d12)@15 | Song of Rest (d12)@17 | Magical Secrets@18 | Superior Inspiration@20`,
    Cleric: `Spellcasting@1 | Divine Domain@1 | Channel Divinity (1/rest)@2 | Destroy Undead (CR 1/2)@5 | Channel Divinity (2/rest)@6 | Destroy Undead (CR 1)@8 | Divine Intervention@10 | Destroy Undead (CR 2)@11 | Destroy Undead (CR 3)@14 | Destroy Undead (CR 4)@17 | Channel Divinity (3/rest)@18 | Divine Intervention improvement@20`,
    Druid: `Druidic@1 | Spellcasting@1 | Wild Shape@2 | Druid Circle@2 | Wild Shape Improvement@4 | Wild Shape Improvement@8 | Timeless Body@18 | Beast Spells@18 | Archdruid@20`,
    Fighter: `Fighting Style@1 | Second Wind@1 | Action Surge (one use)@2 | Martial Archetype@3 | Extra Attack@5 | Indomitable (one use)@9 | Extra Attack (2)@11 | Indomitable (two uses)@13 | Action Surge (two uses)@17 | Indomitable (three uses)@17 | Extra Attack (3)@20`,
    Monk: `Unarmored Defense@1 | Martial Arts@1 | Ki@2 | Unarmored Movement@2 | Monastic Tradition@3 | Deflect Missiles@3 | Slow Fall@4 | Extra Attack@5 | Stunning Strike@5 | Ki-Empowered Strikes@6 | Evasion@7 | Stillness of Mind@7 | Unarmored Movement improvement@9 | Purity of Body@10 | Tongue of the Sun and Moon@13 | Diamond Soul@14 | Timeless Body@15 | Empty Body@18 | Perfect Self@20`,
    Paladin: `Divine Sense@1 | Lay on Hands@1 | Fighting Style@2 | Spellcasting@2 | Divine Smite@2 | Divine Health@3 | Sacred Oath@3 | Extra Attack@5 | Aura of Protection@6 | Aura of Courage@10 | Improved Divine Smite@11 | Cleansing Touch@14 | Aura improvements@18`,
    Ranger: `Favored Enemy@1 | Natural Explorer@1 | Fighting Style@2 | Spellcasting@2 | Ranger Archetype@3 | Primeval Awareness@3 | Extra Attack@5 | Favored Enemy and Natural Explorer improvements@6 | Land's Stride@8 | Natural Explorer improvement@10 | Hide in Plain Sight@10 | Favored Enemy improvement@14 | Vanish@14 | Feral Senses@18 | Foe Slayer@20`,
    Rogue: `Expertise@1 | Sneak Attack@1 | Thieves' Cant@1 | Cunning Action@2 | Roguish Archetype@3 | Uncanny Dodge@5 | Expertise@6 | Evasion@7 | Reliable Talent@11 | Blindsense@14 | Slippery Mind@15 | Elusive@18 | Stroke of Luck@20`,
    Sorcerer: `Spellcasting@1 | Sorcerous Origin@1 | Font of Magic@2 | Metamagic@3 | Metamagic@10 | Metamagic@17 | Sorcerous Restoration@20`,
    Warlock: `Otherworldly Patron@1 | Pact Magic@1 | Eldritch Invocations@2 | Pact Boon@3 | Mystic Arcanum (6th level)@11 | Mystic Arcanum (7th level)@13 | Mystic Arcanum (8th level)@15 | Mystic Arcanum (9th level)@17 | Eldritch Master@20`,
    Wizard: `Spellcasting@1 | Arcane Recovery@1 | Arcane Tradition@2 | Spell Mastery@18 | Signature Spell@20`,
  },
  subclass: {
    'Path of the Berserker': `Frenzy@3 | Mindless Rage@6 | Intimidating Presence@10 | Retaliation@14`,
    'College of Lore': `Bonus Proficiencies@3 | Cutting Words@3 | Additional Magical Secrets@6 | Peerless Skill@14`,
    'Life Domain': `Bonus Proficiency@1 | Disciple of Life@1 | Channel Divinity: Preserve Life@2 | Blessed Healer@6 | Divine Strike@8 | Supreme Healing@17`,
    'Circle of the Land': `Bonus Cantrip@2 | Natural Recovery@2 | Circle Spells@3 | Land's Stride@6 | Nature's Ward@10 | Nature's Sanctuary@14`,
    Champion: `Improved Critical@3 | Remarkable Athlete@7 | Additional Fighting Style@10 | Superior Critical@15 | Survivor@18`,
    'Way of the Open Hand': `Open Hand Technique@3 | Wholeness of Body@6 | Tranquility@11 | Quivering Palm@17`,
    'Oath of Devotion': `Tenets of Devotion@3 | Oath Spells@3 | Channel Divinity@3 | Aura of Devotion@7 | Purity of Spirit@15 | Holy Nimbus@20`,
    Hunter: `Hunter's Prey@3 | Defensive Tactics@7 | Multiattack@11 | Superior Hunter's Defense@15`,
    Thief: `Fast Hands@3 | Second-Story Work@3 | Supreme Sneak@9 | Use Magic Device@13 | Thief's Reflexes@17`,
    'Draconic Bloodline': `Dragon Ancestor@1 | Draconic Resilience@1 | Elemental Affinity@6 | Dragon Wings@14 | Draconic Presence@18`,
    'The Fiend': `Expanded Spell List@1 | Dark One's Blessing@1 | Dark One's Own Luck@6 | Fiendish Resilience@10 | Hurl Through Hell@14`,
    'School of Evocation': `Evocation Savant@2 | Sculpt Spells@2 | Potent Cantrip@6 | Empowered Evocation@10 | Overchannel@14`,
  },
  species: {
    Dragonborn: `Draconic Ancestry | Breath Weapon | Damage Resistance`,
    Dwarf: `Darkvision | Dwarven Resilience | Dwarven Combat Training | Tool Proficiency | Stonecunning`,
    'Hill Dwarf': `Dwarven Toughness`,
    Elf: `Darkvision | Keen Senses | Fey Ancestry | Trance`,
    'High Elf': `Elf Weapon Training | Cantrip | Extra Language`,
    Gnome: `Darkvision | Gnome Cunning`,
    'Rock Gnome': `Artificer's Lore | Tinker`,
    'Half-Elf': `Darkvision | Fey Ancestry | Skill Versatility`,
    'Half-Orc': `Darkvision | Menacing | Relentless Endurance | Savage Attacks`,
    Halfling: `Lucky | Brave | Halfling Nimbleness`,
    Lightfoot: `Naturally Stealthy`,
    Tiefling: `Darkvision | Hellish Resistance | Infernal Legacy`,
  },
  background: {
    Acolyte: `Shelter of the Faithful`,
  },
  feat: {
    Grappler: `Grappler`,
  },
};

interface Shipped { kind: FeatureKind; owner: string; name: string; level: number }
const shipped: Shipped[] = Object.entries(SHIPPED).flatMap(([kind, owners]) => Object.entries(owners).flatMap(([owner, names]) =>
  [...names.split(' | '), ...(kind === 'class' ? ['Ability Score Improvement@4'] : [])].map((entry) => {
    const [name, level] = entry.split('@');
    return { kind: kind as FeatureKind, owner, name, level: Number(level ?? 1) };
  })));

const at = (kind: FeatureKind, owner: string, name: string, level: number, text?: string) => featureLine(name, { origin: { kind, owner }, level, text });

describe('featureLine: every shipped feature has a line', () => {
  it('names each class and subclass feature, species trait, background feature and feat without one', () => {
    expect(shipped.length).toBeGreaterThan(200);
    expect(shipped.filter((f) => !at(f.kind, f.owner, f.name, f.level)).map((f) => `${f.kind} ${f.owner}: ${f.name}`)).toEqual([]);
  });

  it('names each feature and each option the rules engine knows without one', () => {
    const missing: string[] = [];
    for (const [key, mapping] of Object.entries(SRD_FEATURES)) {
      const { kind, owner, name } = mappingKeyParts(key);
      // Items are no features, and what a second class is proficient with is on no sheet as a feature.
      if ((kind as string) === 'item' || name === 'multiclass proficiencies') continue;
      const owners = owner !== '*' ? [owner] : Object.keys(SHIPPED[kind] ?? {}).filter((o) => shipped.some((f) => f.kind === kind && f.owner === o && f.name.toLowerCase().startsWith(name)));
      for (const of of owners) {
        if (!at(kind, of, name, 20)) missing.push(key);
        for (const option of mapping.choice?.options ?? []) {
          const picked = typeof option === 'string' ? option : option.name;
          for (const written of [`${name}: ${picked}`, `${name} (${picked})`]) if (!at(kind, of, written, 20)) missing.push(`${key}: ${written}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('says it in one short sentence at every level', () => {
    const wrong: string[] = [];
    for (const key of FEATURE_LINE_KEYS) {
      const { kind, owner, name } = mappingKeyParts(key);
      for (let level = 1; level <= 20; level++) {
        const line = featureLine(name, { origin: owner === '*' ? undefined : { kind, owner }, level });
        if (line === null && level < 20) continue;
        if (!line || line.length > FEATURE_LINE_MAX || !/^[A-Z][^.;…]*\.$/.test(line) || /\b(?:feet|foot|NaN|undefined)\b|\d-ft|\b0\b(?! hit points)/.test(line)) wrong.push(`${key} at ${level}: ${line}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('featureLine: numbers that grow come from the rules engine', () => {
  it.each<[FeatureKind, string, string, number, string]>([
    ['class', 'Rogue', 'Sneak Attack', 5, 'Once a turn, +3d6 on a finesse or ranged hit with advantage or an ally near it.'],
    ['class', 'Rogue', 'Sneak Attack', 19, 'Once a turn, +10d6 on a finesse or ranged hit with advantage or an ally near it.'],
    ['class', 'Barbarian', 'Rage', 9, 'As a bonus action, +3 STR damage and resist bludgeoning, piercing, slashing.'],
    ['class', 'Barbarian', 'Brutal Critical (2 dice)', 13, 'Roll two more weapon dice on a critical hit with a melee attack.'],
    ['class', 'Bard', 'Bardic Inspiration (d8)', 5, 'As a bonus action, give a creature in 60 ft a d8 for a check, attack or save.'],
    ['class', 'Cleric', 'Channel Divinity (2/rest)', 6, 'Create one of your divine effects, twice per short or long rest.'],
    ['class', 'Fighter', 'Second Wind', 4, 'As a bonus action, regain 1d10 + 4 hit points, once per short or long rest.'],
    ['class', 'Fighter', 'Extra Attack (2)', 11, 'Attack three times when you take the Attack action on your turn.'],
    ['class', 'Monk', 'Slow Fall', 7, 'As a reaction when you fall, take 35 less damage.'],
    ['class', 'Paladin', 'Aura of Protection', 18, 'You and allies within 30 ft add your CHA to saves while you are conscious.'],
    ['class', 'Druid', 'Wild Shape', 4, 'As an action, be a beast of CR 1/2 or less that cannot fly for 2 hours.'],
    ['class', 'Wizard', 'Arcane Recovery', 5, 'Once a day on a short rest, regain spell slots worth 3 levels.'],
    ['subclass', 'Life Domain', 'Channel Divinity: Preserve Life', 3, 'As an action, share 15 healing within 30 ft, to at most half of each maximum.'],
    ['subclass', 'The Fiend', 'Dark One\u2019s Blessing', 3, 'When you drop a foe to 0 hit points, gain CHA + 3 temporary hit points.'],
    ['species', 'Dragonborn', 'Breath Weapon', 6, 'As an action, breathe for 3d6 damage, half on a save, once per rest.'],
    ['species', 'Tiefling', 'Infernal Legacy', 1, 'Cast Thaumaturgy at will.'],
    ['species', 'Tiefling', 'Infernal Legacy', 3, 'Cast Thaumaturgy at will and Hellish Rebuke once per long rest.'],
    ['species', 'Tiefling', 'Infernal Legacy', 5, 'Cast Thaumaturgy at will, Hellish Rebuke and Darkness once per long rest each.'],
  ])('%s %s: %s at %i', (kind, owner, name, level, line) => {
    expect(at(kind, owner, name, level)).toBe(line);
  });

  it('takes the number the engine lacks from the name on the sheet, or leaves it out', () => {
    expect(at('class', 'Cleric', 'Destroy Undead (CR 2)', 11)).toBe('Undead of CR 2 or lower that fail against Turn Undead are destroyed.');
    expect(at('class', 'Cleric', 'Destroy Undead', 11)).toBe('Weak undead that fail their save against your Turn Undead are destroyed.');
    expect(at('class', 'Fighter', 'Action Surge (two uses)', 17)).toBe('Take one more action on your turn, a use that returns on a short or long rest.');
  });
});

describe('featureLine: whose feature it is', () => {
  it('tells features of one name apart by their class', () => {
    expect(at('class', 'Barbarian', 'Unarmored Defense', 1)).toContain('CON');
    expect(at('class', 'Monk', 'Unarmored Defense', 1)).toContain('WIS');
  });

  it('reads the option picked, not the choice', () => {
    expect(at('class', 'Fighter', 'Fighting Style: Archery', 1)).toBe('You have +2 to attack rolls with ranged weapons.');
    expect(at('subclass', 'Hunter', "Hunter's Prey: Colossus Slayer", 3)).toBe('Once a turn, +1d8 damage to a creature below its hit point maximum.');
  });

  it('finds a name of the list without an origin, unless two features have it', () => {
    expect(featureLine('Cunning Action', { level: 2 })).toBe('Dash, Disengage or Hide as a bonus action.');
    expect(featureLine('Timeless Body', { level: 18 })).toBeNull();
  });

  it('gives a feature from elsewhere its own text, never the line of an SRD feature of the same name', () => {
    expect(at('feat', 'Lucky', 'Lucky', 4, 'You can reroll one save per day.')).toBe('You can reroll one save per day.');
    expect(at('species', 'Mossling', 'Darkvision', 1)).toBeNull();
  });

  it("takes a library entry's own short line before the list and before the text", () => {
    const own = { short: 'You glow while you sing.', text: 'As an action, you can shed light.' };
    expect(featureLine('Glowsong', { origin: { kind: 'subclass', owner: 'Order of the Ember' }, level: 3, ...own })).toBe(own.short);
    expect(featureLine('Glowsong', { origin: { kind: 'subclass', owner: 'Order of the Ember' }, level: 3, text: own.text, short: null })).toBe(own.text);
    expect(featureLine('Cunning Action', { origin: { kind: 'class', owner: 'Rogue' }, level: 2, ...own })).toBe(own.short);
    expect(featureLine('Cunning Action', { origin: { kind: 'class', owner: 'Rogue' }, level: 2, text: own.text, short: null })).toBe('Dash, Disengage or Hide as a bonus action.');
  });

  it("finds an entry's short line by the feature's exact name, not by its beginning", () => {
    const shorts = { 'Channel Divinity': 'Call on your deity.', 'Song of Rest': 'Sing while others rest.' };
    expect(shortOf(shorts, 'Song of Rest (d6)')).toBe('Sing while others rest.');
    expect([shortOf(shorts, 'Channel Divinity: Glow'), shortOf(shorts, 'Song'), shortOf(null, 'Song of Rest')]).toEqual([null, null, null]);
  });

  it('reads the text of a feature held before its first number', () => {
    expect(at('class', 'Fighter', 'Extra Attack', 3)).toBeNull();
    expect(at('class', 'Fighter', 'Extra Attack', 3, 'You can attack twice on your turn.')).toBe('You can attack twice on your turn.');
  });
});

describe('lineFromText', () => {
  it.each<[string, string, string | null]>([
    ['drops "Starting at"', 'Starting at 2nd level, you can hide as a bonus action.', 'You can hide as a bonus action.'],
    ['drops the choice of a subclass', 'Beginning when you choose this archetype at 3rd level, you gain proficiency with nets.', 'You gain proficiency with nets.'],
    ['drops "When you reach"', 'When you reach 6th level, and again at 10th level, your speed increases by 5 feet.', 'Your speed increases by 5 ft.'],
    ['passes over the mood', 'You have learned to listen to the moss. The forest hums in your bones. As an action, you can end one poison on yourself.', 'As an action, you can end one poison on yourself.'],
    ['reads past Markdown and headings', '### Ember Skin\n\n**_Warm Blood._** You have *resistance* to [cold damage](/rules).', 'You have resistance to cold damage.'],
    ['never cuts a long sentence, it takes the next', `As an action, you can call a lantern of pale fire that ${'drifts over the marsh and '.repeat(5)}goes out. You have advantage on saves against cold.`, 'You have advantage on saves against cold.'],
    ['does not end a sentence at "ft."', 'You can see through fog out to 30 ft. in every direction. It lasts all day.', 'You can see through fog out to 30 ft in every direction.'],
    ['takes no sentence that leans on another', 'The river knows you. If you do, the target takes 2d6 cold damage. This damage ignores resistance.', null],
    ['takes no list and no dots', 'You gain the following benefits:\n\n- Swim like an eel\n\nYou can cast Fog Cloud... sometimes.', null],
    ['gives nothing for a text that only tells a story', 'You have walked the salt road since childhood. Old songs follow you.', null],
  ])('%s', (_name, text, line) => {
    expect(lineFromText(text)).toBe(line);
    expect((lineFromText(text) ?? '').length).toBeLessThanOrEqual(TEXT_LINE_MAX);
  });

  it('writes the class of a spellcasting line with a capital', () => {
    for (const owner of ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Wizard']) {
      expect(featureLine('Spellcasting', { origin: { kind: 'class', owner }, level: 2 })).toContain(`Cast ${owner} spells with `);
    }
  });

  it('gives nothing without a text', () => {
    expect([lineFromText(undefined), lineFromText(null), lineFromText('')]).toEqual([null, null, null]);
  });
});
