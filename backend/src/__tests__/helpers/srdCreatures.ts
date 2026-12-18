// Added for Mistwarden on 2026-12-18.
/**
 * SRD 5.1 creatures, as the Creature Library's seed stores them
 * (services/creatureSeed.ts transformMonster), cut to the entries the tests
 * read. The text is the SRD 5.1's, as api.open5e.com serves its `wotc-srd`
 * document (CC BY 4.0, GAME_CONTENT_NOTICES.md), word for word.
 */

export const ADULT_RED_DRAGON = {
  "hpMax": 256,
  "traits": [
    {
      "name": "Legendary Resistance (3/Day)",
      "description": "If the dragon fails a saving throw, it can choose to succeed instead."
    }
  ],
  "actions": [
    {
      "name": "Multiattack",
      "description": "The dragon can use its Frightful Presence. It then makes three attacks: one with its bite and two with its claws."
    },
    {
      "name": "Bite",
      "description": "Melee Weapon Attack: +14 to hit, reach 10 ft., one target. Hit: 19 (2d10 + 8) piercing damage plus 7 (2d6) fire damage."
    },
    {
      "name": "Claw",
      "description": "Melee Weapon Attack: +14 to hit, reach 5 ft., one target. Hit: 15 (2d6 + 8) slashing damage."
    },
    {
      "name": "Tail",
      "description": "Melee Weapon Attack: +14 to hit, reach 15 ft., one target. Hit: 17 (2d8 + 8) bludgeoning damage."
    },
    {
      "name": "Frightful Presence",
      "description": "Each creature of the dragon's choice that is within 120 ft. of the dragon and aware of it must succeed on a DC 19 Wisdom saving throw or become frightened for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to the dragon's Frightful Presence for the next 24 hours."
    },
    {
      "name": "Fire Breath (Recharge 5-6)",
      "description": "The dragon exhales fire in a 60-foot cone. Each creature in that area must make a DC 21 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much damage on a successful one."
    }
  ],
  "legendaryDescription": "The dragon can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The dragon regains spent legendary actions at the start of its turn.",
  "legendaryActions": [
    {
      "name": "Detect",
      "description": "The dragon makes a Wisdom (Perception) check."
    },
    {
      "name": "Tail Attack",
      "description": "The dragon makes a tail attack."
    },
    {
      "name": "Wing Attack (Costs 2 Actions)",
      "description": "The dragon beats its wings. Each creature within 10 ft. of the dragon must succeed on a DC 22 Dexterity saving throw or take 15 (2d6 + 8) bludgeoning damage and be knocked prone. The dragon can then fly up to half its flying speed."
    }
  ]
};

export const TROLL = {
  "hpMax": 84,
  "traits": [
    {
      "name": "Keen Smell",
      "description": "The troll has advantage on Wisdom (Perception) checks that rely on smell."
    },
    {
      "name": "Regeneration",
      "description": "The troll regains 10 hit points at the start of its turn. If the troll takes acid or fire damage, this trait doesn't function at the start of the troll's next turn. The troll dies only if it starts its turn with 0 hit points and doesn't regenerate."
    }
  ],
  "actions": [
    {
      "name": "Multiattack",
      "description": "The troll makes three attacks: one with its bite and two with its claws."
    },
    {
      "name": "Bite",
      "description": "Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage."
    },
    {
      "name": "Claw",
      "description": "Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage."
    }
  ]
};

export const VAMPIRE = {
  "hpMax": 144,
  "traits": [
    {
      "name": "Legendary Resistance (3/Day)",
      "description": "If the vampire fails a saving throw, it can choose to succeed instead."
    },
    {
      "name": "Regeneration",
      "description": "The vampire regains 20 hit points at the start of its turn if it has at least 1 hit point and isn't in sunlight or running water. If the vampire takes radiant damage or damage from holy water, this trait doesn't function at the start of the vampire's next turn."
    },
    {
      "name": "Spider Climb",
      "description": "The vampire can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check."
    }
  ],
  "actions": [
    {
      "name": "Multiattack (Vampire Form Only)",
      "description": "The vampire makes two attacks, only one of which can be a bite attack."
    },
    {
      "name": "Unarmed Strike (Vampire Form Only)",
      "description": "Melee Weapon Attack: +9 to hit, reach 5 ft., one creature. Hit: 8 (1d8 + 4) bludgeoning damage. Instead of dealing damage, the vampire can grapple the target (escape DC 18)."
    },
    {
      "name": "Bite (Bat or Vampire Form Only)",
      "description": "Melee Weapon Attack: +9 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained. Hit: 7 (1d6 + 4) piercing damage plus 10 (3d6) necrotic damage. The target's hit point maximum is reduced by an amount equal to the necrotic damage taken, and the vampire regains hit points equal to that amount. The reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0. A humanoid slain in this way and then buried in the ground rises the following night as a vampire spawn under the vampire's control."
    }
  ],
  "legendaryDescription": "The vampire can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The vampire regains spent legendary actions at the start of its turn.",
  "legendaryActions": [
    {
      "name": "Move",
      "description": "The vampire moves up to its speed without provoking opportunity attacks."
    },
    {
      "name": "Unarmed Strike",
      "description": "The vampire makes one unarmed strike."
    },
    {
      "name": "Bite (Costs 2 Actions)",
      "description": "The vampire makes one bite attack."
    }
  ]
};

export const HYDRA = {
  "hpMax": 172,
  "actions": [
    {
      "name": "Multiattack",
      "description": "The hydra makes as many bite attacks as it has heads."
    },
    {
      "name": "Bite",
      "description": "Melee Weapon Attack: +8 to hit, reach 10 ft., one target. Hit: 10 (1d10 + 5) piercing damage."
    }
  ]
};

