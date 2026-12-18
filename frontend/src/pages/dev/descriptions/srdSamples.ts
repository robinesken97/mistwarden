// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// ============================================
// The pilot's samples: the SRD 5.1 text of five records, word for word, in the shapes the seeds write (backend/src/services/classSeed.ts, spellSeed.ts,
// creatureSeed.ts). Generated from Open5e v1 answers (https://api.open5e.com/v1/, document__slug=wotc-srd), none typed by hand.
// _source: Material from the System Reference Document 5.1 (SRD 5.1), licensed under CC BY 4.0
// (https://creativecommons.org/licenses/by/4.0/legalcode); GAME_CONTENT_NOTICES.md gives the attribution in full. As Open5e's v1 API served it on 2026-12-16
// (classes, spells, monsters and magicitems with name=Fighter, Fireball, Shield, Giant Spider, Flame Tongue). Changes: the Fighter keeps the features of its
// levels 1, 2, 4 and 5 (its level 3 feature names subclasses this repository carries no text of) and the subclass is left out; its featureTexts are in the order Postgres' jsonb column returns keys (shortest first, then bytewise), as the
// server sends them; the item has no seed, so its fields are set by hand from the record and it has no price (the SRD gives none).
// ============================================

export const FIGHTER = {
  "name": "Fighter",
  "description": "**Hit Dice:** 1d10 per fighter level\n**Hit Points at 1st Level:** 10 + your Constitution modifier\n**Hit Points at Higher Levels:** 1d10 (or 6) + your Constitution modifier per fighter level after 1st\n**Armor:** All armor, shields\n**Weapons:** Simple weapons, martial weapons\n**Tools:** None\n**Saving Throws:** Strength, Constitution\n**Skills:** Choose two skills from Acrobatics, Animal, Handling, Athletics, History, Insight, Intimidation, Perception, and Survival\n\n**Equipment**\n\nYou start with the following equipment, in addition to the equipment granted by your background: \n \n* (*a*) chain mail or (*b*) leather armor, longbow, and 20 arrows \n* (*a*) a martial weapon and a shield or (*b*) two martial weapons \n* (*a*) a light crossbow and 20 bolts or (*b*) two handaxes \n* (*a*) a dungeoneer's pack or (*b*) an explorer's pack",
  "featureTexts": {
    "Second Wind": "You have a limited well of stamina that you can draw on to protect yourself from harm. On your turn, you can use a bonus action to regain hit points equal to 1d10 + your fighter level. Once you use this feature, you must finish a short or long rest before you can use it again.",
    "Action Surge": "Starting at 2nd level, you can push yourself beyond your normal limits for a moment. On your turn, you can take one additional action on top of your regular action and a possible bonus action. \n \nOnce you use this feature, you must finish a short or long rest before you can use it again. Starting at 17th level, you can use it twice before a rest, but only once on the same turn.",
    "Extra Attack": "Beginning at 5th level, you can attack twice, instead of once, whenever you take the Attack action on your turn. \n \nThe number of attacks increases to three when you reach 11th level in this class and to four when you reach 20th level in this class.",
    "Fighting Style": "You adopt a particular style of fighting as your specialty. Choose one of the following options. You can't take a Fighting Style option more than once, even if you later get to choose again. \n \n#### Archery \n \nYou gain a +2 bonus to attack rolls you make with ranged weapons. \n \n#### Defense \n \nWhile you are wearing armor, you gain a +1 bonus to AC. \n \n#### Dueling \n \nWhen you are wielding a melee weapon in one hand and no other weapons, you gain a +2 bonus to damage rolls with that weapon. \n \n#### Great Weapon Fighting \n \nWhen you roll a 1 or 2 on a damage die for an attack you make with a melee weapon that you are wielding with two hands, you can reroll the die and must use the new roll, even if the new roll is a 1 or a 2. The weapon must have the two-handed or versatile property for you to gain this benefit. \n \n#### Protection \n \nWhen a creature you can see attacks a target other than you that is within 5 feet of you, you can use your reaction to impose disadvantage on the attack roll. You must be wielding a shield. \n \n#### Two-Weapon Fighting \n \nWhen you engage in two-weapon fighting, you can add your ability modifier to the damage of the second attack.",
    "Ability Score Improvement": "When you reach 4th level, and again at 6th, 8th, 12th, 14th, 16th, and 19th level, you can increase one ability score of your choice by 2, or you can increase two ability scores of your choice by 1. As normal, you can't increase an ability score above 20 using this feature."
  },
  "progression": {
    "hitDie": 10,
    "savingThrows": [
      "strength",
      "constitution"
    ],
    "casterKind": "none",
    "subclassTitle": "Martial Archetype",
    "subclassLevel": 3,
    "levels": [
      { "features": ["Fighting Style", "Second Wind"] },
      { "features": ["Action Surge (one use)"] },
      { "features": ["Martial Archetype"] },
      { "features": ["Ability Score Improvement"] },
      { "features": ["Extra Attack"] },
      { "features": ["Ability Score Improvement"] },
      { "features": [] },
      { "features": ["Ability Score Improvement"] },
      { "features": ["Indomitable (one use)"] },
      { "features": [] },
      { "features": ["Extra Attack (2)"] },
      { "features": ["Ability Score Improvement"] },
      { "features": ["Indomitable (two uses)"] },
      { "features": ["Ability Score Improvement"] },
      { "features": [] },
      { "features": ["Ability Score Improvement"] },
      { "features": ["Action Surge (two uses)", "Indomitable (three uses)"] },
      { "features": [] },
      { "features": ["Ability Score Improvement"] },
      { "features": ["Extra Attack (3)"] }
    ]
  }
} as const;

export const FIREBALL = {
  "name": "Fireball",
  "level": 3,
  "school": "Evocation",
  "castingTime": "1 action",
  "range": "150 feet",
  "components": "V, S, M (A tiny ball of bat guano and sulfur)",
  "duration": "Instantaneous",
  "concentration": false,
  "ritual": false,
  "description": "A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a 20-foot-radius sphere centered on that point must make a dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one. The fire spreads around corners. It ignites flammable objects in the area that aren't being worn or carried.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.",
  "area": {
    "shape": "sphere",
    "sizeFt": 20
  },
  "element": "fire"
} as const;

export const SHIELD = {
  "name": "Shield",
  "level": 1,
  "school": "Abjuration",
  "castingTime": "1 reaction",
  "range": "Self",
  "components": "V, S",
  "duration": "1 round",
  "concentration": false,
  "ritual": false,
  "description": "An invisible barrier of magical force appears and protects you. Until the start of your next turn, you have a +5 bonus to AC, including against the triggering attack, and you take no damage from magic missile.",
  "area": null,
  "element": "none"
} as const;

export const DETECT_MAGIC = {
  "name": "Detect Magic",
  "level": 1,
  "school": "Divination",
  "castingTime": "1 action",
  "range": "Self",
  "components": "V, S",
  "duration": "Up to 10 minutes",
  "concentration": true,
  "ritual": true,
  "description": "For the duration, you sense the presence of magic within 30 feet of you. If you sense magic in this way, you can use your action to see a faint aura around any visible creature or object in the area that bears magic, and you learn its school of magic, if any. The spell can penetrate most barriers, but it is blocked by 1 foot of stone, 1 inch of common metal, a thin sheet of lead, or 3 feet of wood or dirt.",
  "area": null,
  "element": "none"
} as const;

export const GIANT_SPIDER = {
  "ac": 14,
  "hpMax": 26,
  "hitDice": "4d10+4",
  "speed": "30 ft., climb 30 ft.",
  "abilities": {
    "str": 14,
    "dex": 16,
    "con": 12,
    "int": 2,
    "wis": 11,
    "cha": 4
  },
  "skills": {
    "stealth": 7
  },
  "senses": "blindsight 10 ft., darkvision 60 ft., passive Perception 10",
  "challengeRating": "1",
  "xp": 200,
  "traits": [
    {
      "name": "Spider Climb",
      "description": "The spider can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check."
    },
    {
      "name": "Web Sense",
      "description": "While in contact with a web, the spider knows the exact location of any other creature in contact with the same web."
    },
    {
      "name": "Web Walker",
      "description": "The spider ignores movement restrictions caused by webbing."
    }
  ],
  "actions": [
    {
      "name": "Bite",
      "description": "Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, even after regaining hit points, and is paralyzed while poisoned in this way."
    },
    {
      "name": "Web (Recharge 5-6)",
      "description": "Ranged Weapon Attack: +5 to hit, range 30/60 ft., one creature. Hit: The target is restrained by webbing. As an action, the restrained target can make a DC 12 Strength check, bursting the webbing on a success. The webbing can also be attacked and destroyed (AC 10; hp 5; vulnerability to fire damage; immunity to bludgeoning, poison, and psychic damage)."
    }
  ],
  "creatureType": "Large Beast",
  "alignment": "unaligned",
  "gameSystem": "FIFTH_EDITION"
} as const;

export const FLAME_TONGUE = {
  "name": "Flame Tongue",
  "type": "Weapon (any sword)",
  "rarity": "rare",
  "attunement": "requires attunement",
  "description": "You can use a bonus action to speak this magic sword's command word, causing flames to erupt from the blade. These flames shed bright light in a 40-foot radius and dim light for an additional 40 feet. While the sword is ablaze, it deals an extra 2d6 fire damage to any target it hits. The flames last until you use a bonus action to speak the command word again or until you drop or sheathe the sword."
} as const;
