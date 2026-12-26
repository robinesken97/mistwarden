// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 undead, as the Creature Library's seed stores them (services/creatureSeed.ts transformMonster), without their
 * actions, senses and speeds. The text is the SRD 5.1's, as api.open5e.com serves its `wotc-srd` document (CC BY 4.0,
 * GAME_CONTENT_NOTICES.md), word for word. Keyed by the creature's name, which a stat block does not hold.
 */

export const SRD_UNDEAD = {
  "Skeleton": {
    "ac": 13,
    "hpMax": 13,
    "abilities": {
      "str": 10,
      "dex": 14,
      "con": 15,
      "int": 6,
      "wis": 8,
      "cha": 5
    },
    "damageVulnerabilities": "bludgeoning",
    "damageResistances": "poison",
    "conditionImmunities": "exhaustion, poisoned",
    "challengeRating": "1/4",
    "creatureType": "Medium Undead",
    "traits": []
  },
  "Shadow": {
    "ac": 12,
    "hpMax": 16,
    "abilities": {
      "str": 6,
      "dex": 14,
      "con": 13,
      "int": 6,
      "wis": 10,
      "cha": 8
    },
    "damageVulnerabilities": "radiant",
    "damageResistances": "acid, cold, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical attacks",
    "damageImmunities": "necrotic, poison",
    "conditionImmunities": "exhaustion, frightened, grappled, paralyzed, petrified, poisoned, prone, restrained",
    "challengeRating": "1/2",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Amorphous",
        "description": "The shadow can move through a space as narrow as 1 inch wide without squeezing."
      },
      {
        "name": "Shadow Stealth",
        "description": "While in dim light or darkness, the shadow can take the Hide action as a bonus action."
      },
      {
        "name": "Sunlight Weakness",
        "description": "While in sunlight, the shadow has disadvantage on attack rolls, ability checks, and saving throws."
      }
    ]
  },
  "Specter": {
    "ac": 12,
    "hpMax": 22,
    "abilities": {
      "str": 1,
      "dex": 14,
      "con": 11,
      "int": 10,
      "wis": 10,
      "cha": 11
    },
    "damageResistances": "acid, cold, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical attacks",
    "damageImmunities": "necrotic, poison",
    "conditionImmunities": "charmed, exhaustion, grappled, paralyzed, petrified, poisoned, prone, restrained, unconscious",
    "challengeRating": "1",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Incorporeal Movement",
        "description": "The specter can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object."
      },
      {
        "name": "Sunlight Sensitivity",
        "description": "While in sunlight, the specter has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight."
      }
    ]
  },
  "Ghoul": {
    "ac": 12,
    "hpMax": 22,
    "abilities": {
      "str": 13,
      "dex": 15,
      "con": 10,
      "int": 7,
      "wis": 10,
      "cha": 6
    },
    "damageImmunities": "poison",
    "conditionImmunities": "charmed, exhaustion, poisoned",
    "challengeRating": "1",
    "creatureType": "Medium Undead",
    "traits": []
  },
  "Ghast": {
    "ac": 13,
    "hpMax": 36,
    "abilities": {
      "str": 16,
      "dex": 17,
      "con": 10,
      "int": 11,
      "wis": 10,
      "cha": 8
    },
    "damageResistances": "necrotic",
    "damageImmunities": "poison",
    "conditionImmunities": "charmed, exhaustion, poisoned",
    "challengeRating": "2",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Stench",
        "description": "Any creature that starts its turn within 5 ft. of the ghast must succeed on a DC 10 Constitution saving throw or be poisoned until the start of its next turn. On a successful saving throw, the creature is immune to the ghast's Stench for 24 hours."
      },
      {
        "name": "Turn Defiance",
        "description": "The ghast and any ghouls within 30 ft. of it have advantage on saving throws against effects that turn undead."
      }
    ]
  },
  "Ogre Zombie": {
    "ac": 8,
    "hpMax": 85,
    "abilities": {
      "str": 19,
      "dex": 6,
      "con": 18,
      "int": 3,
      "wis": 6,
      "cha": 5
    },
    "savingThrows": {
      "wis": 0
    },
    "damageImmunities": "poison",
    "conditionImmunities": "poisoned",
    "challengeRating": "2",
    "creatureType": "Large Undead",
    "traits": [
      {
        "name": "Undead Fortitude",
        "description": "If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5+the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead."
      }
    ]
  },
  "Zombie": {
    "ac": 8,
    "hpMax": 22,
    "abilities": {
      "str": 13,
      "dex": 6,
      "con": 16,
      "int": 3,
      "wis": 6,
      "cha": 5
    },
    "savingThrows": {
      "wis": 0
    },
    "conditionImmunities": "poisoned",
    "challengeRating": "1/4",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Undead Fortitude",
        "description": "If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5+the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead."
      }
    ]
  },
  "Wight": {
    "ac": 14,
    "hpMax": 45,
    "abilities": {
      "str": 15,
      "dex": 14,
      "con": 16,
      "int": 10,
      "wis": 13,
      "cha": 15
    },
    "damageImmunities": "necrotic; bludgeoning, piercing, and slashing from nonmagical attacks not made with silvered weapons",
    "conditionImmunities": "poisoned",
    "challengeRating": "3",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Sunlight Sensitivity",
        "description": "While in sunlight, the wight has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight."
      }
    ]
  },
  "Ghost": {
    "ac": 11,
    "hpMax": 45,
    "abilities": {
      "str": 7,
      "dex": 13,
      "con": 10,
      "int": 10,
      "wis": 12,
      "cha": 17
    },
    "damageResistances": "acid, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical attacks",
    "damageImmunities": "cold, necrotic, poison",
    "conditionImmunities": "charmed, exhaustion, frightened, grappled, paralyzed, petrified, poisoned, prone, restrained",
    "challengeRating": "4",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Ethereal Sight",
        "description": "The ghost can see 60 ft. into the Ethereal Plane when it is on the Material Plane, and vice versa."
      },
      {
        "name": "Incorporeal Movement",
        "description": "The ghost can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object."
      }
    ]
  },
  "Vampire Spawn": {
    "ac": 15,
    "hpMax": 82,
    "abilities": {
      "str": 16,
      "dex": 16,
      "con": 16,
      "int": 11,
      "wis": 10,
      "cha": 12
    },
    "savingThrows": {
      "dex": 6,
      "wis": 3
    },
    "damageResistances": "necrotic; bludgeoning, piercing, and slashing from nonmagical attacks",
    "challengeRating": "5",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Regeneration",
        "description": "The vampire regains 10 hit points at the start of its turn if it has at least 1 hit point and isn't in sunlight or running water. If the vampire takes radiant damage or damage from holy water, this trait doesn't function at the start of the vampire's next turn."
      },
      {
        "name": "Spider Climb",
        "description": "The vampire can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check."
      },
      {
        "name": "Vampire Weaknesses",
        "description": "The vampire has the following flaws:\nForbiddance. The vampire can't enter a residence without an invitation from one of the occupants.\nHarmed by Running Water. The vampire takes 20 acid damage when it ends its turn in running water.\nStake to the Heart. The vampire is destroyed if a piercing weapon made of wood is driven into its heart while it is incapacitated in its resting place.\nSunlight Hypersensitivity. The vampire takes 20 radiant damage when it starts its turn in sunlight. While in sunlight, it has disadvantage on attack rolls and ability checks."
      }
    ]
  },
  "Vampire": {
    "ac": 16,
    "hpMax": 144,
    "abilities": {
      "str": 18,
      "dex": 18,
      "con": 18,
      "int": 17,
      "wis": 15,
      "cha": 18
    },
    "savingThrows": {
      "dex": 9,
      "wis": 7,
      "cha": 9
    },
    "damageResistances": "necrotic; bludgeoning, piercing, and slashing from nonmagical attacks",
    "challengeRating": "13",
    "creatureType": "Medium Undead (shapechanger)",
    "traits": [
      {
        "name": "Shapechanger",
        "description": "If the vampire isn't in sun light or running water, it can use its action to polymorph into a Tiny bat or a Medium cloud of mist, or back into its true form.\nWhile in bat form, the vampire can't speak, its walking speed is 5 feet, and it has a flying speed of 30 feet. Its statistics, other than its size and speed, are unchanged. Anything it is wearing transforms with it, but nothing it is carrying does. It reverts to its true form if it dies.\nWhile in mist form, the vampire can't take any actions, speak, or manipulate objects. It is weightless, has a flying speed of 20 feet, can hover, and can enter a hostile creature's space and stop there. In addition, if air can pass through a space, the mist can do so without squeezing, and it can't pass through water. It has advantage on Strength, Dexterity, and Constitution saving throws, and it is immune to all nonmagical damage, except the damage it takes from sunlight."
      },
      {
        "name": "Legendary Resistance (3/Day)",
        "description": "If the vampire fails a saving throw, it can choose to succeed instead."
      },
      {
        "name": "Misty Escape",
        "description": "When it drops to 0 hit points outside its resting place, the vampire transforms into a cloud of mist (as in the Shapechanger trait) instead of falling unconscious, provided that it isn't in sunlight or running water. If it can't transform, it is destroyed.\nWhile it has 0 hit points in mist form, it can't revert to its vampire form, and it must reach its resting place within 2 hours or be destroyed. Once in its resting place, it reverts to its vampire form. It is then paralyzed until it regains at least 1 hit point. After spending 1 hour in its resting place with 0 hit points, it regains 1 hit point."
      },
      {
        "name": "Regeneration",
        "description": "The vampire regains 20 hit points at the start of its turn if it has at least 1 hit point and isn't in sunlight or running water. If the vampire takes radiant damage or damage from holy water, this trait doesn't function at the start of the vampire's next turn."
      },
      {
        "name": "Spider Climb",
        "description": "The vampire can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check."
      },
      {
        "name": "Vampire Weaknesses",
        "description": "The vampire has the following flaws:\nForbiddance. The vampire can't enter a residence without an invitation from one of the occupants.\nHarmed by Running Water. The vampire takes 20 acid damage if it ends its turn in running water.\nStake to the Heart. If a piercing weapon made of wood is driven into the vampire's heart while the vampire is incapacitated in its resting place, the vampire is paralyzed until the stake is removed.\nSunlight Hypersensitivity. The vampire takes 20 radiant damage when it starts its turn in sunlight. While in sunlight, it has disadvantage on attack rolls and ability checks."
      }
    ]
  },
  "Lich": {
    "ac": 17,
    "hpMax": 135,
    "abilities": {
      "str": 11,
      "dex": 16,
      "con": 16,
      "int": 20,
      "wis": 14,
      "cha": 16
    },
    "savingThrows": {
      "con": 10,
      "int": 12,
      "wis": 9
    },
    "damageResistances": "cold, lightning, necrotic",
    "damageImmunities": "poison; bludgeoning, piercing, and slashing from nonmagical attacks",
    "conditionImmunities": "charmed, exhaustion, frightened, paralyzed, poisoned",
    "challengeRating": "21",
    "creatureType": "Medium Undead",
    "traits": [
      {
        "name": "Legendary Resistance (3/Day)",
        "description": "If the lich fails a saving throw, it can choose to succeed instead."
      },
      {
        "name": "Rejuvenation",
        "description": "If it has a phylactery, a destroyed lich gains a new body in 1d10 days, regaining all its hit points and becoming active again. The new body appears within 5 feet of the phylactery."
      },
      {
        "name": "Spellcasting",
        "description": "The lich is an 18th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 20, +12 to hit with spell attacks). The lich has the following wizard spells prepared:\n\n* Cantrips (at will): mage hand, prestidigitation, ray of frost\n* 1st level (4 slots): detect magic, magic missile, shield, thunderwave\n* 2nd level (3 slots): detect thoughts, invisibility, acid arrow, mirror image\n* 3rd level (3 slots): animate dead, counterspell, dispel magic, fireball\n* 4th level (3 slots): blight, dimension door\n* 5th level (3 slots): cloudkill, scrying\n* 6th level (1 slot): disintegrate, globe of invulnerability\n* 7th level (1 slot): finger of death, plane shift\n* 8th level (1 slot): dominate monster, power word stun\n* 9th level (1 slot): power word kill"
      },
      {
        "name": "Turn Resistance",
        "description": "The lich has advantage on saving throws against any effect that turns undead."
      }
    ]
  }
} as const;
