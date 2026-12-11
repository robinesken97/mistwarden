// Added for Mistwarden on 2026-12-11.
// This file holds material from the System Reference Document 5.1 (CC BY 4.0), beside Mistwarden's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * The fifteen conditions of 5E as the Library's Options tab shows them: a few
 * words for the row's line 2, and the rules text (Markdown) for its details.
 * Keyed by the names of FIFTH_EDITION_CONDITIONS; a test holds the two
 * together. Rules reference: SRD 5.1, "Appendix PH-A: Conditions", reformatted
 * and in places reworded.
 */
export const CONDITION_TEXTS: Record<string, { summary: string; text: string }> = {
  Blinded: {
    summary: 'Cannot see',
    text: "- A blinded creature can't see and automatically fails any ability check that requires sight.\n- Attack rolls against the creature have advantage, and the creature's attack rolls have disadvantage.",
  },
  Charmed: {
    summary: 'Cannot harm the charmer',
    text: "- A charmed creature can't attack the charmer or target the charmer with harmful abilities or magical effects.\n- The charmer has advantage on any ability check to interact socially with the creature.",
  },
  Deafened: {
    summary: 'Cannot hear',
    text: "- A deafened creature can't hear and automatically fails any ability check that requires hearing.",
  },
  Exhausted: {
    summary: 'Six levels of strain',
    text: "Some special abilities and environmental hazards, such as starvation and the long-term effects of freezing or scorching temperatures, can lead to a special condition called exhaustion. Exhaustion is measured in six levels. An effect can give a creature one or more levels of exhaustion, as specified in the effect's description.\n\n"
      + '| Level | Effect |\n| --- | --- |\n| 1 | Disadvantage on ability checks |\n| 2 | Speed halved |\n| 3 | Disadvantage on attack rolls and saving throws |\n| 4 | Hit point maximum halved |\n| 5 | Speed reduced to 0 |\n| 6 | Death |\n\n'
      + "If an already exhausted creature suffers another effect that causes exhaustion, its current level of exhaustion increases by the amount specified in the effect's description.\n\n"
      + "A creature suffers the effect of its current level of exhaustion as well as all lower levels. An effect that removes exhaustion reduces its level as specified in the effect's description, and all exhaustion effects end if a creature's exhaustion level is reduced below 1.\n\n"
      + "Finishing a long rest reduces a creature's exhaustion level by 1, provided that the creature has also ingested some food and drink.",
  },
  Frightened: {
    summary: 'Disadvantage while it sees the source',
    text: "- A frightened creature has disadvantage on ability checks and attack rolls while the source of its fear is within line of sight.\n- The creature can't willingly move closer to the source of its fear.",
  },
  Grappled: {
    summary: 'Speed 0',
    text: "- A grappled creature's speed becomes 0, and it can't benefit from any bonus to its speed.\n- The condition ends if the grappler is incapacitated.\n- The condition also ends if an effect removes the grappled creature from the reach of the grappler or grappling effect, such as when a creature is hurled away by the thunderwave spell.",
  },
  Incapacitated: {
    summary: 'No actions or reactions',
    text: "- An incapacitated creature can't take actions or reactions.",
  },
  Invisible: {
    summary: 'Advantage on attacks, disadvantage against',
    text: "- An invisible creature is impossible to see without the aid of magic or a special sense. For the purpose of hiding, the creature is heavily obscured. The creature's location can be detected by any noise it makes or any tracks it leaves.\n- Attack rolls against the creature have disadvantage, and the creature's attack rolls have advantage.",
  },
  Paralyzed: {
    summary: 'Incapacitated, cannot move',
    text: "- A paralyzed creature is incapacitated and can't move or speak.\n- The creature automatically fails Strength and Dexterity saving throws.\n- Attack rolls against the creature have advantage.\n- Any attack that hits the creature is a critical hit if the attacker is within 5 feet of the creature.",
  },
  Petrified: {
    summary: 'Turned to stone',
    text: "- A petrified creature is transformed, along with any nonmagical object it is wearing or carrying, into a solid inanimate substance (usually stone). Its weight increases by a factor of ten, and it ceases aging.\n- The creature is incapacitated, can't move or speak, and is unaware of its surroundings.\n- Attack rolls against the creature have advantage.\n- The creature automatically fails Strength and Dexterity saving throws.\n- The creature has resistance to all damage.\n- The creature is immune to poison and disease, although a poison or disease already in its system is suspended, not neutralized.",
  },
  Poisoned: {
    summary: 'Disadvantage on attacks and checks',
    text: '- A poisoned creature has disadvantage on attack rolls and ability checks.',
  },
  Prone: {
    summary: 'Crawls; attacks depend on range',
    text: "- A prone creature's only movement option is to crawl, unless it stands up and thereby ends the condition.\n- The creature has disadvantage on attack rolls.\n- An attack roll against the creature has advantage if the attacker is within 5 feet of the creature. Otherwise, the attack roll has disadvantage.",
  },
  Restrained: {
    summary: 'Speed 0, attacks against it have advantage',
    text: "- A restrained creature's speed becomes 0, and it can't benefit from any bonus to its speed.\n- Attack rolls against the creature have advantage, and the creature's attack rolls have disadvantage.\n- The creature has disadvantage on Dexterity saving throws.",
  },
  Stunned: {
    summary: 'Incapacitated, cannot move',
    text: "- A stunned creature is incapacitated, can't move, and can speak only falteringly.\n- The creature automatically fails Strength and Dexterity saving throws.\n- Attack rolls against the creature have advantage.",
  },
  Unconscious: {
    summary: 'Helpless, falls prone',
    text: "- An unconscious creature is incapacitated, can't move or speak, and is unaware of its surroundings.\n- The creature drops whatever it's holding and falls prone.\n- The creature automatically fails Strength and Dexterity saving throws.\n- Attack rolls against the creature have advantage.\n- Any attack that hits the creature is a critical hit if the attacker is within 5 feet of the creature.",
  },
};
