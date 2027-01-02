// Added for Mistwarden on 2027-01-01.
/**
 * The party and the creatures of the tests that play an evening, worked out by hand from SRD 5.1 (not by the app's rules
 * code, which these numbers are there to check). Sheets have the fields the character builder writes at level 1 and the
 * level-up adds after it. Standard array 15, 14, 13, 12, 10, 8; the average of the Hit Die on level-up.
 */

type Ability = 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
const ABILITIES: Ability[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const SKILLS: Record<string, Ability> = {
  acrobatics: 'dexterity', animalHandling: 'wisdom', arcana: 'intelligence', athletics: 'strength', deception: 'charisma', history: 'intelligence',
  insight: 'wisdom', intimidation: 'charisma', investigation: 'intelligence', medicine: 'wisdom', nature: 'intelligence', perception: 'wisdom',
  performance: 'charisma', persuasion: 'charisma', religion: 'intelligence', sleightOfHand: 'dexterity', stealth: 'dexterity', survival: 'wisdom',
};

interface Hero {
  name: string; race: string; className: string; subclass: string; background: string;
  /** With the species' bonus. */
  scores: [number, number, number, number, number, number];
  die: number; saves: Ability[]; skills: string[]; expertise?: string[];
  /** Hit points at level 1, 2 and 3. */
  hp: [number, number, number];
  armorClass: number; speed: number; darkvisionFeet?: number;
  inventory: object[]; currency: number;
  /** Features by the level they come at. */
  features: Array<[level: 1 | 2 | 3, entry: string | object]>;
  tools?: string; customSkills?: object[];
  spells?: { ability: Ability; cantrips: string[]; known: Array<[level: 1 | 2 | 3, name: string, spellLevel: number, more?: object]> };
}

const mod = (score: number) => Math.floor((score - 10) / 2);
/** SRD 5.1, Cleric and Wizard: slots of 1st and 2nd level at level 1, 2, 3. */
const SLOTS: Array<[number, number]> = [[2, 0], [3, 0], [4, 2]];

export function heroSheet(hero: Hero, level: 1 | 2 | 3): Record<string, unknown> {
  const stats = Object.fromEntries(ABILITIES.map((a, i) => [a, { score: hero.scores[i], modifier: mod(hero.scores[i]) }])) as Record<Ability, { score: number; modifier: number }>;
  const wis = stats.wisdom.modifier;
  const hp = hero.hp[level - 1];
  const spells = hero.spells;
  const casting = spells && stats[spells.ability].modifier;
  return {
    characterName: hero.name, class: hero.className, level, race: hero.race, background: hero.background, proficiencyBonus: 2, stats,
    classes: [{ name: hero.className, level, ...((level === 3 || hero.className === 'Cleric' || (hero.className === 'Wizard' && level > 1)) && { subclass: hero.subclass }) }],
    savingThrows: Object.fromEntries(ABILITIES.map((a) => [a, { proficient: hero.saves.includes(a), bonus: stats[a].modifier + (hero.saves.includes(a) ? 2 : 0) }])),
    skills: Object.fromEntries(Object.entries(SKILLS).map(([skill, a]) => {
      const expertise = hero.expertise?.includes(skill) ?? false;
      const proficient = expertise || hero.skills.includes(skill);
      return [skill, { proficient, expertise, bonus: stats[a].modifier + (expertise ? 4 : proficient ? 2 : 0) }];
    })),
    passivePerception: 10 + wis + (hero.expertise?.includes('perception') ? 4 : hero.skills.includes('perception') ? 2 : 0),
    armorClass: hero.armorClass, acMode: 'computed', initiative: stats.dexterity.modifier, speed: hero.speed, baseSpeed: hero.speed, speedMode: 'computed',
    darkvisionFeet: hero.darkvisionFeet ?? 0,
    hp: { maximum: hp, current: hp, temporary: 0 },
    hitDice: [{ class: hero.className, die: `d${hero.die}`, maximum: level, remaining: level }],
    deathSaves: { successes: 0, failures: 0 }, exhaustionLevel: 0, conditions: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: hero.currency, pp: 0 },
    inventory: hero.inventory,
    proficiencies: { armor: '', weapons: 'Simple weapons, Martial weapons', tools: hero.tools ?? '', languages: 'Common' },
    ...(hero.customSkills && { customSkills: hero.customSkills }),
    featuresAndTraits: hero.features.filter(([from]) => from <= level).map(([, entry]) => (typeof entry === 'string' ? { name: entry, description: '' } : entry)),
    experiencePoints: [0, 300, 900][level - 1],
    ...(spells && casting !== undefined && { spellcasting: {
      class: hero.className, ability: spells.ability, spellSaveDC: 8 + 2 + casting, spellAttackBonus: 2 + casting, cantrips: spells.cantrips,
      slots: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: SLOTS[level - 1][i] ?? 0, expended: 0 }])),
      spells: [
        ...spells.cantrips.map((name) => ({ name, level: 0, prepared: true, ritual: false, concentration: false, class: hero.className })),
        ...spells.known.filter(([from]) => from <= level).map(([, name, spellLevel, more]) => ({ name, level: spellLevel, prepared: true, ritual: false, concentration: false, class: hero.className, ...more })),
      ],
    } }),
  };
}

const gear = (name: string, more: object = {}) => ({ name, quantity: 1, ...more });
const armor = (name: string, kind: string, base: number, more: object = {}) => gear(name, { kind: 'armor', equippable: true, equipped: true, armor: { kind, base, ...more } });
const weapon = (name: string, damage: string, properties: string[], equipped = true) => gear(name, { kind: 'weapon', equippable: true, equipped, damage, properties });

/** Hill dwarf: Constitution +2, Wisdom +1, 1 hit point more a level. 8+3+1, then 5+3+1 a level. Chain mail 16 and a shield. */
export const CLERIC: Hero = {
  name: 'Sister Halda', race: 'Hill Dwarf', className: 'Cleric', subclass: 'Life Domain', background: 'Acolyte',
  scores: [14, 10, 15, 8, 16, 12], die: 8, saves: ['wisdom', 'charisma'], skills: ['insight', 'religion', 'medicine', 'persuasion'],
  hp: [11, 19, 27], armorClass: 18, speed: 25, darkvisionFeet: 60, currency: 15,
  inventory: [armor('Chain Mail', 'heavy', 16, { strengthReq: 13, stealthDisadvantage: true }), armor('Shield', 'shield', 2), weapon('Mace', '1d6 bludgeoning', []), gear('Holy Symbol'), gear('Component Pouch')],
  features: [[1, 'Dwarven Resilience'], [1, 'Dwarven Toughness'], [1, 'Disciple of Life'], [2, { name: 'Channel Divinity', description: '', uses: { max: 1, used: 0, recharge: 'short' } }], [2, 'Turn Undead'], [2, 'Preserve Life']],
  spells: {
    ability: 'wisdom', cantrips: ['Sacred Flame', 'Guidance', 'Light'],
    known: [
      [1, 'Bless', 1, { alwaysPrepared: true, concentration: true }], [1, 'Cure Wounds', 1, { alwaysPrepared: true }], [1, 'Healing Word', 1], [1, 'Guiding Bolt', 1], [1, 'Shield of Faith', 1, { concentration: true }],
      [1, 'Sanctuary', 1], [3, 'Lesser Restoration', 2, { alwaysPrepared: true }], [3, 'Spiritual Weapon', 2, { alwaysPrepared: true }], [3, 'Hold Person', 2, { concentration: true }],
    ],
  },
};

/** Lightfoot halfling: Dexterity +2, Charisma +1. 8+1, then 5+1 a level. Leather 11 + Dexterity 3. */
export const ROGUE: Hero = {
  name: 'Pip Underhedge', race: 'Lightfoot Halfling', className: 'Rogue', subclass: 'Thief', background: 'Criminal',
  scores: [8, 17, 13, 12, 14, 11], die: 8, saves: ['dexterity', 'intelligence'], skills: ['stealth', 'perception', 'investigation', 'acrobatics', 'deception', 'sleightOfHand'], expertise: ['stealth'],
  hp: [9, 15, 21], armorClass: 14, speed: 25, currency: 15, tools: "Thieves' Tools",
  customSkills: [{ name: "Thieves' Tools", ability: 'dexterity', proficient: true, expertise: true }],
  inventory: [armor('Leather Armor', 'light', 11), weapon('Shortsword', '1d6 piercing', ['Finesse', 'Light']), weapon('Dagger', '1d4 piercing', ['Finesse', 'Light', 'Thrown (20/60)'], false), weapon('Shortbow', '1d6 piercing', ['Ammunition (80/320)', 'Two-handed'], false), gear('Arrows', { quantity: 20 }), gear("Thieves' Tools")],
  features: [[1, { name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } }], [1, 'Brave'], [1, 'Halfling Nimbleness'], [1, 'Expertise'], [1, 'Sneak Attack'], [2, 'Cunning Action'], [3, 'Fast Hands'], [3, 'Second-Story Work']],
};

/** High elf: Dexterity +2, Intelligence +1. 6+1, then 4+1 a level. 10 + Dexterity 3. */
export const WIZARD: Hero = {
  name: 'Ilvane', race: 'High Elf', className: 'Wizard', subclass: 'School of Evocation', background: 'Sage',
  scores: [8, 16, 13, 16, 12, 10], die: 6, saves: ['intelligence', 'wisdom'], skills: ['arcana', 'history', 'investigation', 'insight', 'perception'],
  hp: [7, 12, 17], armorClass: 13, speed: 30, darkvisionFeet: 60, currency: 10,
  inventory: [weapon('Dagger', '1d4 piercing', ['Finesse', 'Light', 'Thrown (20/60)']), gear('Component Pouch'), gear('Spellbook')],
  features: [[1, 'Fey Ancestry'], [1, 'Trance'], [1, { name: 'Arcane Recovery', description: '', uses: { max: 1, used: 0, recharge: 'long' } }], [2, 'Evocation Savant'], [2, 'Sculpt Spells']],
  spells: {
    ability: 'intelligence', cantrips: ['Fire Bolt', 'Ray of Frost', 'Mage Hand', 'Light'],
    known: [
      [1, 'Magic Missile', 1], [1, 'Shield', 1], [1, 'Burning Hands', 1], [1, 'Sleep', 1], [2, 'Mage Armor', 1], [3, 'Web', 2, { concentration: true }],
    ],
  },
};

/** Human: 1 to each. 10+2, then 6+2 a level. Chain mail 16, a shield; the Dueling style adds 2 to a one-handed weapon's damage. */
export const FIGHTER: Hero = {
  name: 'Bram Oakfist', race: 'Human', className: 'Fighter', subclass: 'Champion', background: 'Soldier',
  scores: [16, 14, 15, 9, 13, 11], die: 10, saves: ['strength', 'constitution'], skills: ['athletics', 'perception', 'intimidation', 'survival'],
  hp: [12, 20, 28], armorClass: 18, speed: 30, currency: 10,
  inventory: [armor('Chain Mail', 'heavy', 16, { strengthReq: 13, stealthDisadvantage: true }), armor('Shield', 'shield', 2), weapon('Longsword', '1d8 slashing', ['Versatile (1d10)']), weapon('Light Crossbow', '1d8 piercing', ['Ammunition (80/320)', 'Loading', 'Two-handed'], false)],
  features: [[1, 'Fighting Style: Dueling'], [1, { name: 'Second Wind', description: '', uses: { max: 1, used: 0, recharge: 'short' } }], [2, { name: 'Action Surge', description: '', uses: { max: 1, used: 0, recharge: 'short' } }], [3, 'Improved Critical']],
};

/** SRD 5.1, Goblin: Armor Class 15, 7 hit points, Stealth +6, darkvision 60 feet, passive Perception 9. */
export const GOBLIN = {
  ac: 15, hpMax: 7, hitDice: '2d6', speed: '30 ft.', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, skills: { stealth: 6 },
  senses: 'darkvision 60 ft., passive Perception 9', languages: 'Common, Goblin', challengeRating: '1/4', xp: 50, creatureType: 'humanoid', alignment: 'neutral evil',
  traits: [{ name: 'Nimble Escape', description: 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.' }],
  actions: [
    { name: 'Scimitar', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.' },
    { name: 'Shortbow', description: 'Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.' },
  ],
};

/** SRD 5.1, Ogre: Armor Class 11, 59 hit points, greatclub +6 to hit, 2d8 + 4. */
export const OGRE = {
  ac: 11, hpMax: 59, hitDice: '7d10+21', speed: '40 ft.', abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  senses: 'darkvision 60 ft., passive Perception 8', languages: 'Common, Giant', challengeRating: '2', xp: 450, creatureType: 'giant', alignment: 'chaotic evil',
  actions: [
    { name: 'Greatclub', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) bludgeoning damage.' },
    { name: 'Javelin', description: 'Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 11 (2d6 + 4) piercing damage.' },
  ],
};

/** SRD 5.1, Skeleton: Armor Class 13, 13 hit points, vulnerable to bludgeoning, immune to poison. */
export const SKELETON = {
  ac: 13, hpMax: 13, hitDice: '2d8+4', speed: '30 ft.', abilities: { str: 10, dex: 14, con: 15, int: 6, wis: 8, cha: 5 },
  damageVulnerabilities: 'bludgeoning', damageImmunities: 'poison', conditionImmunities: 'exhaustion, poisoned',
  senses: 'darkvision 60 ft., passive Perception 9', languages: 'understands all languages it knew in life but can\'t speak', challengeRating: '1/4', xp: 50, creatureType: 'undead', alignment: 'lawful evil',
  actions: [{ name: 'Shortsword', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.' }],
};

/** The spells the evening casts, as SRD 5.1 prints their figures: an instance seeds its library with them, the tests' database has none. */
export const SPELLS: Array<{ name: string; level: number } & Record<string, unknown>> = [
  { name: 'Fire Bolt', level: 0, school: 'Evocation', castingTime: '1 action', range: '120 feet', components: 'V, S', duration: 'Instantaneous', damage: '1d10 fire', attackType: 'ranged', classes: ['Sorcerer', 'Wizard'] },
  { name: 'Sacred Flame', level: 0, school: 'Evocation', castingTime: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', damage: '1d8 radiant', saveAbility: 'dexterity', saveEffect: 'none', classes: ['Cleric'] },
  { name: 'Bless', level: 1, school: 'Enchantment', castingTime: '1 action', range: '30 feet', components: 'V, S, M (a sprinkling of holy water)', duration: 'Concentration, up to 1 minute', concentration: true, classes: ['Cleric', 'Paladin'] },
  { name: 'Burning Hands', level: 1, school: 'Evocation', castingTime: '1 action', range: 'Self (15-foot cone)', components: 'V, S', duration: 'Instantaneous', damage: '3d6 fire', saveAbility: 'dexterity', saveEffect: 'half', area: { shape: 'cone', sizeFt: 15 }, element: 'fire', classes: ['Sorcerer', 'Wizard'] },
  { name: 'Healing Word', level: 1, school: 'Evocation', castingTime: '1 bonus action', range: '60 feet', components: 'V', duration: 'Instantaneous', healing: '1d4+mod', classes: ['Bard', 'Cleric', 'Druid'] },
  { name: 'Magic Missile', level: 1, school: 'Evocation', castingTime: '1 action', range: '120 feet', components: 'V, S', duration: 'Instantaneous', damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1, classes: ['Sorcerer', 'Wizard'] },
  { name: 'Shield', level: 1, school: 'Abjuration', castingTime: '1 reaction, which you take when you are hit by an attack or targeted by the magic missile spell', range: 'Self', components: 'V, S', duration: '1 round', classes: ['Sorcerer', 'Wizard'] },
  { name: 'Hold Person', level: 2, school: 'Enchantment', castingTime: '1 action', range: '60 feet', components: 'V, S, M (a small, straight piece of iron)', duration: 'Concentration, up to 1 minute', concentration: true, saveAbility: 'wisdom', classes: ['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock', 'Wizard'] },
];
