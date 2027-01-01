// Added for Mistwarden on 2027-01-01.
/**
 * The three sheets of the practice yard (services/practiceCampaign.ts), the
 * GM's: each feature is there to try one thing the table can do. The "Sample:"
 * features are made up, with their effects written on the sheet, so nothing
 * touches the instance's feature mappings; the others are SRD 5.1's.
 */

const ability = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });

const stats = (str: number, dex: number, con: number, int: number, wis: number, cha: number) => ({
  strength: ability(str), dexterity: ability(dex), constitution: ability(con),
  intelligence: ability(int), wisdom: ability(wis), charisma: ability(cha),
});

const slots = (first: number) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: i === 0 ? first : 0, expended: 0 }]));

const spell = (name: string, level: number, concentration = false) => ({ name, level, ritual: false, concentration, prepared: true });

const effect = (name: string, modifiers: object[], more: object = {}) => ({ name, source: { kind: 'feature', name }, modifiers, ...more });

/** A made-up feature: `description` says how to try it. */
const sample = (title: string, description: string, modifiers: object[], more: object = {}, effectMore: object = {}) => {
  const name = `Sample: ${title}`;
  return { name, description, effects: [effect(name, modifiers, effectMore)], ...more };
};

const reaction = (hook: object) => ({ kind: 'reaction', reaction: hook });

const aura = (reach: 'allies' | 'enemies', grants: object, feet = 10) => ({ kind: 'aura', feet, reach, grants });

const uses = (max: number) => ({ uses: { max, used: 0, recharge: 'long' } });

const RESERVE = 'Sample: Reserve';

const GUARDIAN = {
  class: 'Fighter',
  level: 5,
  race: 'Human',
  proficiencyBonus: 3,
  armorClass: 18,
  hp: { maximum: 44, current: 44, temporary: 0 },
  stats: stats(16, 12, 16, 10, 12, 14),
  inventory: [{ name: 'Longsword', quantity: 1, weight: 3, equipped: true }],
  featuresAndTraits: [
    sample('Covering Stance', 'Allies within 10 ft have half cover.', [aura('allies', { cover: 'half' })]),
    sample('Cold Dread', 'A foe that moves within 10 ft saves (Wisdom, DC 13) or is frightened.', [aura('enemies', { save: { ability: 'wis', dc: 13, gives: 'frightened', on: 'enter' } })]),
    sample('Tinder Air', 'Foes within 30 ft have disadvantage on saves against fire damage.', [aura('enemies', { saveDisadvantage: { damage: ['fire'] } }, 30)]),
    sample('Challenge', 'Foes within 10 ft have disadvantage on attacks against others. Melee attacks on a prone one there have advantage.', [
      aura('enemies', { attackOthersDisadvantage: true }), aura('enemies', { attackedAdvantage: { melee: true }, onlyIf: 'prone' }),
    ]),
    sample('Answering Blow', 'After an attack on you, hit or miss: attack the attacker.', [reaction({ on: 'attackOver', do: 'attack', feet: 5 })]),
    sample('Opening', 'After an ally hits a foe next to you: attack that foe.', [reaction({ on: 'foeHit', do: 'attack', feet: 5, sees: true })]),
    sample('Turn the Fear', 'After a save against charm or fear: turn it on another creature.', [
      reaction({ on: 'savePassed', do: 'save', ability: 'wis', dc: 'cha', gives: ['charmed', 'frightened'], feet: 30, sees: true }),
    ]),
    sample('Spell Rebuke', 'When a spell is cast near you: the caster saves or the spell fails.', [reaction({ on: 'castSpell', do: 'save', ability: 'cha', dc: 'cha', feet: 30, sees: true })]),
    sample('Intercept', 'When an ally next to you is hit: raise its Armor Class or halve the damage.', [
      reaction({ on: 'allyHit', do: 'ac', amount: 2, feet: 5, sees: true }), reaction({ on: 'allyHit', do: 'halve', feet: 5, sees: true }),
    ]),
    sample('Answering Spark', 'When you take damage: 3 lightning damage back.', [reaction({ on: 'damaged', do: 'damage', amount: 3, type: 'lightning', feet: 30, sees: true })]),
    sample('Thorn Skin', 'Whoever hits you with a melee attack takes 2 piercing damage.', [{ kind: 'reflect', on: 'hit', melee: true, amount: 2, type: 'piercing' }]),
    sample('Last Stand', 'At 0 hit points, a Constitution save keeps you at 1.', [{ kind: 'zeroHpSave', ability: 'con', dc: 10, dcStep: 5, notFrom: ['radiant'], notCritical: true }]),
    sample('Watchful', 'A foe that moves within your reach provokes an opportunity attack.', [{ kind: 'opportunity', rule: { do: 'onMove' } }]),
  ],
};

const ADEPT = {
  class: 'Warlock',
  level: 5,
  race: 'Halfling',
  speed: 25,
  proficiencyBonus: 3,
  armorClass: 14,
  hp: { maximum: 33, current: 33, temporary: 0 },
  stats: stats(8, 16, 14, 10, 12, 16),
  inventory: [{ name: 'Longsword', quantity: 1, weight: 3, equipped: true, chosenWeapon: true }],
  spellcasting: {
    class: 'Warlock', ability: 'charisma', slots: slots(0), pactSlots: { total: 2, expended: 0, level: 3 },
    spells: [spell('Eldritch Blast', 0), spell('Hypnotic Pattern', 3, true)],
  },
  featuresAndTraits: [
    { name: 'Halfling Nimbleness', description: 'Move through the space of any larger creature.', origin: { kind: 'species', owner: 'Halfling' } },
    { name: 'Mire the Mind', description: 'Slow, once per long rest, with a Warlock slot.', origin: { kind: 'class', owner: 'Warlock' }, ...uses(1) },
    { name: RESERVE, description: 'The points the next features spend.', pool: { max: 6, used: 0, recharge: 'long' } },
    { name: 'Sample: Sure Strike', description: 'Add 2, 4 or 6 to an attack seen to miss.', die: { do: 'add', on: ['attack'], flat: 2, picks: 3, whose: 'own', from: RESERVE } },
    { name: 'Sample: Clear Aim', description: 'Take the disadvantage off an attack or save.', die: { do: 'straight', on: ['attack', 'save'], whose: 'own', from: RESERVE } },
    sample('Rallying Call', 'Use: up to three creatures attack with advantage for a minute.', [{
      kind: 'heal', to: 'several', atMost: 3, feet: 30, action: 'bonus',
      gives: { modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv' }], duration: { rounds: 10 } },
    }], uses(2)),
    sample('Blink Step', 'Use: teleport up to 30 ft as a bonus action.', [{ kind: 'teleport', feet: 30, action: 'bonus' }], uses(3)),
    sample('Drive Off', 'Turn: beasts within 30 ft save or are turned.', [{ kind: 'turning', types: ['beast'], class: 'Warlock', cost: { from: RESERVE } }]),
    sample('Named Quarry', 'Switch it on and name a creature: 1d6 more damage against it alone.', [
      { kind: 'rider', rider: { dice: { count: 1, sides: 6 }, onlyMarked: true, when: ['state:sample-quarry'] } },
    ], {}, { state: { key: 'sample-quarry', duration: { rounds: 10 }, foeWithin: 60, noAdvantage: true } }),
    sample('Leaden Mark', 'A weapon hit marks: half damage to others, and the next hit by an ally adds 1d8.', [], {}, {
      trigger: { on: 'hit', weaponAttack: true, duration: { rounds: 1 }, action: { modifiers: [{ kind: 'halfToOthers' }, { kind: 'nextHitTaken', damage: { count: 1, sides: 8 }, type: 'psychic' }] } },
    }),
    sample('Siphon', 'A weapon hit gives 3 temporary hit points.', [], {}, { trigger: { on: 'hit', weaponAttack: true, action: { tempHp: 3 } } }),
    sample('Bound Blade', 'The weapon marked Chosen weapon attacks with Charisma.', [{ kind: 'weaponAs', onWeapon: 'chosenWeapon', ability: 'cha' }]),
  ],
};

const HUNTER = {
  class: 'Ranger',
  level: 3,
  race: 'Human',
  proficiencyBonus: 2,
  armorClass: 15,
  hp: { maximum: 28, current: 28, temporary: 0 },
  stats: stats(12, 16, 14, 10, 14, 10),
  inventory: [
    { name: 'Shortsword', quantity: 1, weight: 2, equipped: true },
    { name: 'Longbow', quantity: 1, weight: 2, equipped: true },
    { name: 'Arrows', quantity: 20, weight: 0.05 },
  ],
  spellcasting: { class: 'Ranger', ability: 'wisdom', slots: slots(3), spells: [spell('Hunter\'s Mark', 1, true)] },
  featuresAndTraits: [
    // A Hunter picks one of the two; the sample has both.
    { name: 'Colossus Slayer', description: '1d8 more on a hurt target.', origin: { kind: 'subclass', owner: 'Hunter' }, rider: { dice: { count: 1, sides: 8 }, oncePer: 'turn', needs: ['hurt'] } },
    { name: 'Horde Breaker', description: 'One more attack on a second creature next to the first.', origin: { kind: 'subclass', owner: 'Hunter' } },
  ],
};

export const PRACTICE_YARD_SHEETS = [
  { name: 'Practice Guardian', icon: 'fighter', sheet: GUARDIAN },
  { name: 'Practice Adept', icon: 'wizard', sheet: ADEPT },
  { name: 'Practice Hunter', icon: 'ranger', sheet: HUNTER },
];
