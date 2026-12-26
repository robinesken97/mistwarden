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


/** The casters (utils/creatureSpells.ts), cut to their spellcasting traits and what else counts their uses. */
export const ACOLYTE = {
  "hpMax": 9,
  "traits": [
    {
      "name": "Spellcasting",
      "description": "The acolyte is a 1st-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). The acolyte has following cleric spells prepared:\n\n* Cantrips (at will): light, sacred flame, thaumaturgy\n* 1st level (3 slots): bless, cure wounds, sanctuary"
    }
  ]
};

export const MAGE = {
  "hpMax": 40,
  "traits": [
    {
      "name": "Spellcasting",
      "description": "The mage is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The mage has the following wizard spells prepared:\n\n* Cantrips (at will): fire bolt, light, mage hand, prestidigitation\n* 1st level (4 slots): detect magic, mage armor, magic missile, shield\n* 2nd level (3 slots): misty step, suggestion\n* 3rd level (3 slots): counterspell, fireball, fly\n* 4th level (3 slots): greater invisibility, ice storm\n* 5th level (1 slot): cone of cold"
    }
  ]
};

export const ARCHMAGE = {
  "hpMax": 99,
  "traits": [
    {
      "name": "Spellcasting",
      "description": "The archmage is an 18th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 17, +9 to hit with spell attacks). The archmage can cast disguise self and invisibility at will and has the following wizard spells prepared:\n\n* Cantrips (at will): fire bolt, light, mage hand, prestidigitation, shocking grasp\n* 1st level (4 slots): detect magic, identify, mage armor*, magic missile\n* 2nd level (3 slots): detect thoughts, mirror image, misty step\n* 3rd level (3 slots): counterspell,fly, lightning bolt\n* 4th level (3 slots): banishment, fire shield, stoneskin*\n* 5th level (3 slots): cone of cold, scrying, wall of force\n* 6th level (1 slot): globe of invulnerability\n* 7th level (1 slot): teleport\n* 8th level (1 slot): mind blank*\n* 9th level (1 slot): time stop\n* The archmage casts these spells on itself before combat."
    }
  ]
};

export const LICH = {
  "hpMax": 135,
  "traits": [
    {
      "name": "Legendary Resistance (3/Day)",
      "description": "If the lich fails a saving throw, it can choose to succeed instead."
    },
    {
      "name": "Spellcasting",
      "description": "The lich is an 18th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 20, +12 to hit with spell attacks). The lich has the following wizard spells prepared:\n\n* Cantrips (at will): mage hand, prestidigitation, ray of frost\n* 1st level (4 slots): detect magic, magic missile, shield, thunderwave\n* 2nd level (3 slots): detect thoughts, invisibility, acid arrow, mirror image\n* 3rd level (3 slots): animate dead, counterspell, dispel magic, fireball\n* 4th level (3 slots): blight, dimension door\n* 5th level (3 slots): cloudkill, scrying\n* 6th level (1 slot): disintegrate, globe of invulnerability\n* 7th level (1 slot): finger of death, plane shift\n* 8th level (1 slot): dominate monster, power word stun\n* 9th level (1 slot): power word kill"
    }
  ]
};

export const DROW = {
  "hpMax": 13,
  "traits": [
    {
      "name": "Innate Spellcasting",
      "description": "The drow's spellcasting ability is Charisma (spell save DC 11). It can innately cast the following spells, requiring no material components:\nAt will: dancing lights\n1/day each: darkness, faerie fire"
    }
  ]
};

export const COUATL = {
  "hpMax": 97,
  "traits": [
    {
      "name": "Innate Spellcasting",
      "description": "The couatl's spellcasting ability is Charisma (spell save DC 14). It can innately cast the following spells, requiring only verbal components:\n\nAt will: detect evil and good, detect magic, detect thoughts\n3/day each: bless, create food and water, cure wounds, lesser restoration, protection from poison, sanctuary, shield\n1/day each: dream, greater restoration, scrying"
    }
  ]
};

export const DEVA = {
  "hpMax": 136,
  "traits": [
    {
      "name": "Innate Spellcasting",
      "description": "The deva's spellcasting ability is Charisma (spell save DC 17). The deva can innately cast the following spells, requiring only verbal components:\nAt will: detect evil and good\n1/day each: commune, raise dead"
    }
  ]
};

/** Shapechangers, for the reader of their forms (utils/creatureForms.ts): traits and actions word for word. */

export const VAMPIRE_FORMS = {
  "hpMax": 144,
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
    },
    {
      "name": "Charm",
      "description": "The vampire targets one humanoid it can see within 30 ft. of it. If the target can see the vampire, the target must succeed on a DC 17 Wisdom saving throw against this magic or be charmed by the vampire. The charmed target regards the vampire as a trusted friend to be heeded and protected. Although the target isn't under the vampire's control, it takes the vampire's requests or actions in the most favorable way it can, and it is a willing target for the vampire's bite attack.\nEach time the vampire or the vampire's companions do anything harmful to the target, it can repeat the saving throw, ending the effect on itself on a success. Otherwise, the effect lasts 24 hours or until the vampire is destroyed, is on a different plane of existence than the target, or takes a bonus action to end the effect."
    },
    {
      "name": "Children of the Night (1/Day)",
      "description": "The vampire magically calls 2d4 swarms of bats or rats, provided that the sun isn't up. While outdoors, the vampire can call 3d6 wolves instead. The called creatures arrive in 1d4 rounds, acting as allies of the vampire and obeying its spoken commands. The beasts remain for 1 hour, until the vampire dies, or until the vampire dismisses them as a bonus action."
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

export const VAMPIRE_SPAWN = {
  "hpMax": 82,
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
  ],
  "actions": [
    {
      "name": "Multiattack",
      "description": "The vampire makes two attacks, only one of which can be a bite attack."
    },
    {
      "name": "Bite",
      "description": "Melee Weapon Attack: +6 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained. Hit: 6 (1d6 + 3) piercing damage plus 7 (2d6) necrotic damage. The target's hit point maximum is reduced by an amount equal to the necrotic damage taken, and the vampire regains hit points equal to that amount. The reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0."
    },
    {
      "name": "Claws",
      "description": "Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 8 (2d4 + 3) slashing damage. Instead of dealing damage, the vampire can grapple the target (escape DC 13)."
    }
  ]
};

export const WEREWOLF = {
  "hpMax": 58,
  "traits": [
    {
      "name": "Shapechanger",
      "description": "The werewolf can use its action to polymorph into a wolf-humanoid hybrid or into a wolf, or back into its true form, which is humanoid. Its statistics, other than its AC, are the same in each form. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    },
    {
      "name": "Keen Hearing and Smell",
      "description": "The werewolf has advantage on Wisdom (Perception) checks that rely on hearing or smell."
    }
  ],
  "actions": [
    {
      "name": "Multiattack (Humanoid or Hybrid Form Only)",
      "description": "The werewolf makes two attacks: two with its spear (humanoid form) or one with its bite and one with its claws (hybrid form)."
    },
    {
      "name": "Bite (Wolf or Hybrid Form Only)",
      "description": "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage. If the target is a humanoid, it must succeed on a DC 12 Constitution saving throw or be cursed with werewolf lycanthropy."
    },
    {
      "name": "Claws (Hybrid Form Only)",
      "description": "Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 7 (2d4 + 2) slashing damage."
    },
    {
      "name": "Spear (Humanoid Form Only)",
      "description": "Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one creature. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack."
    }
  ]
};

export const WEREBEAR = {
  "hpMax": 135,
  "traits": [
    {
      "name": "Shapechanger",
      "description": "The werebear can use its action to polymorph into a Large bear-humanoid hybrid or into a Large bear, or back into its true form, which is humanoid. Its statistics, other than its size and AC, are the same in each form. Any equipment it. is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    },
    {
      "name": "Keen Smell",
      "description": "The werebear has advantage on Wisdom (Perception) checks that rely on smell."
    }
  ],
  "actions": [
    {
      "name": "Multiattack",
      "description": "In bear form, the werebear makes two claw attacks. In humanoid form, it makes two greataxe attacks. In hybrid form, it can attack like a bear or a humanoid."
    },
    {
      "name": "Bite (Bear or Hybrid Form Only)",
      "description": "Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 15 (2d10 + 4) piercing damage. If the target is a humanoid, it must succeed on a DC 14 Constitution saving throw or be cursed with were bear lycanthropy."
    },
    {
      "name": "Claw (Bear or Hybrid Form Only)",
      "description": "Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) slashing damage."
    },
    {
      "name": "Greataxe (Humanoid or Hybrid Form Only)",
      "description": "Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 10 (1d12 + 4) slashing damage."
    }
  ]
};

export const WERERAT = {
  "hpMax": 33,
  "traits": [
    {
      "name": "Shapechanger",
      "description": "The wererat can use its action to polymorph into a rat-humanoid hybrid or into a giant rat, or back into its true form, which is humanoid. Its statistics, other than its size, are the same in each form. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    },
    {
      "name": "Keen Smell",
      "description": "The wererat has advantage on Wisdom (Perception) checks that rely on smell."
    }
  ],
  "actions": [
    {
      "name": "Multiattack (Humanoid or Hybrid Form Only)",
      "description": "The wererat makes two attacks, only one of which can be a bite."
    },
    {
      "name": "Bite (Rat or Hybrid Form Only).",
      "description": "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage. If the target is a humanoid, it must succeed on a DC 11 Constitution saving throw or be cursed with wererat lycanthropy."
    },
    {
      "name": "Shortsword (Humanoid or Hybrid Form Only)",
      "description": "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage."
    },
    {
      "name": "Hand Crossbow (Humanoid or Hybrid Form Only)",
      "description": "Ranged Weapon Attack: +4 to hit, range 30/120 ft., one target. Hit: 5 (1d6 + 2) piercing damage."
    }
  ]
};

export const IMP = {
  "hpMax": 10,
  "traits": [
    {
      "name": "Shapechanger",
      "description": "The imp can use its action to polymorph into a beast form that resembles a rat (speed 20 ft.), a raven (20 ft., fly 60 ft.), or a spider (20 ft., climb 20 ft.), or back into its true form. Its statistics are the same in each form, except for the speed changes noted. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    },
    {
      "name": "Devil's Sight",
      "description": "Magical darkness doesn't impede the imp's darkvision."
    },
    {
      "name": "Magic Resistance",
      "description": "The imp has advantage on saving throws against spells and other magical effects."
    },
    {
      "name": "Variant: Familiar",
      "description": "The imp can serve another creature as a familiar, forming a telepathic bond with its willing master. While the two are bonded, the master can sense what the imp senses as long as they are within 1 mile of each other. While the imp is within 10 feet of its master, the master shares the imp's Magic Resistance trait. At any time and for any reason, the imp can end its service as a familiar, ending the telepathic bond."
    }
  ],
  "actions": [
    {
      "name": "Sting (Bite in Beast Form)",
      "description": "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage, and the target must make on a DC 11 Constitution saving throw, taking 10 (3d6) poison damage on a failed save, or half as much damage on a successful one."
    },
    {
      "name": "Invisibility",
      "description": "The imp magically turns invisible until it attacks, or until its concentration ends (as if concentrating on a spell). Any equipment the imp wears or carries is invisible with it."
    }
  ]
};

export const DOPPELGANGER = {
  "hpMax": 52,
  "traits": [
    {
      "name": "Shapechanger",
      "description": "The doppelganger can use its action to polymorph into a Small or Medium humanoid it has seen, or back into its true form. Its statistics, other than its size, are the same in each form. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    },
    {
      "name": "Ambusher",
      "description": "The doppelganger has advantage on attack rolls against any creature it has surprised."
    },
    {
      "name": "Surprise Attack",
      "description": "If the doppelganger surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 10 (3d6) damage from the attack."
    }
  ],
  "actions": [
    {
      "name": "Multiattack",
      "description": "The doppelganger makes two melee attacks."
    },
    {
      "name": "Slam",
      "description": "Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) bludgeoning damage."
    },
    {
      "name": "Read Thoughts",
      "description": "The doppelganger magically reads the surface thoughts of one creature within 60 ft. of it. The effect can penetrate barriers, but 3 ft. of wood or dirt, 2 ft. of stone, 2 inches of metal, or a thin sheet of lead blocks it. While the target is in range, the doppelganger can continue reading its thoughts, as long as the doppelganger's concentration isn't broken (as if concentrating on a spell). While reading the target's mind, the doppelganger has advantage on Wisdom (Insight) and Charisma (Deception, Intimidation, and Persuasion) checks against the target."
    }
  ]
};

export const MIMIC = {
  "hpMax": 58,
  "traits": [
    {
      "name": "Shapechanger",
      "description": "The mimic can use its action to polymorph into an object or back into its true, amorphous form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    },
    {
      "name": "Adhesive (Object Form Only)",
      "description": "The mimic adheres to anything that touches it. A Huge or smaller creature adhered to the mimic is also grappled by it (escape DC 13). Ability checks made to escape this grapple have disadvantage."
    },
    {
      "name": "False Appearance (Object Form Only)",
      "description": "While the mimic remains motionless, it is indistinguishable from an ordinary object."
    },
    {
      "name": "Grappler",
      "description": "The mimic has advantage on attack rolls against any creature grappled by it."
    }
  ],
  "actions": [
    {
      "name": "Pseudopod",
      "description": "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) bludgeoning damage. If the mimic is in object form, the target is subjected to its Adhesive trait."
    },
    {
      "name": "Bite",
      "description": "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage plus 4 (1d8) acid damage."
    }
  ]
};

export const SUCCUBUS = {
  "hpMax": 66,
  "traits": [
    {
      "name": "Telepathic Bond",
      "description": "The fiend ignores the range restriction on its telepathy when communicating with a creature it has charmed. The two don't even need to be on the same plane of existence."
    },
    {
      "name": "Shapechanger",
      "description": "The fiend can use its action to polymorph into a Small or Medium humanoid, or back into its true form. Without wings, the fiend loses its flying speed. Other than its size and speed, its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies."
    }
  ],
  "actions": [
    {
      "name": "Claw (Fiend Form Only)",
      "description": "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage."
    },
    {
      "name": "Charm",
      "description": "One humanoid the fiend can see within 30 feet of it must succeed on a DC 15 Wisdom saving throw or be magically charmed for 1 day. The charmed target obeys the fiend's verbal or telepathic commands. If the target suffers any harm or receives a suicidal command, it can repeat the saving throw, ending the effect on a success. If the target successfully saves against the effect, or if the effect on it ends, the target is immune to this fiend's Charm for the next 24 hours.\nThe fiend can have only one target charmed at a time. If it charms another, the effect on the previous target ends."
    },
    {
      "name": "Draining Kiss",
      "description": "The fiend kisses a creature charmed by it or a willing creature. The target must make a DC 15 Constitution saving throw against this magic, taking 32 (5d10 + 5) psychic damage on a failed save, or half as much damage on a successful one. The target's hit point maximum is reduced by an amount equal to the damage taken. This reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0."
    },
    {
      "name": "Etherealness",
      "description": "The fiend magically enters the Ethereal Plane from the Material Plane, or vice versa."
    }
  ]
};
