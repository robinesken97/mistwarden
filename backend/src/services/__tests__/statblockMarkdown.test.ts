/**
 * Reading 5e-style stat blocks from Markdown (statblockMarkdown.ts).
 *
 * The Goblin is SRD 5.1 text (CC BY 4.0, GAME_CONTENT_NOTICES.md); every
 * other creature here is invented for these tests.
 */

import {
  readStatBlockMarkdown,
  normaliseCreatureName,
  HeadingNotFoundError,
  SKIPPED_NO_ARMOR_CLASS,
  SKIPPED_ONE_LINE_FORMAT,
  SKIPPED_OUTSIDE_BLOCK,
  type MarkdownBlockRow,
} from '../statblockMarkdown';

const GOBLIN = `### Goblin

*Small humanoid (goblinoid), neutral evil*

**Armor Class** 15 (leather armor, shield)

**Hit Points** 7 (2d6)

**Speed** 30 ft.

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 8 (-1) | 14 (+2) | 10 (+0) | 10 (+0) | 8 (-1) | 8 (-1) |

**Skills** Stealth +6

**Senses** darkvision 60 ft., passive Perception 9

**Languages** Common, Goblin

**Challenge** 1/4 (50 XP)

**Nimble Escape.** The goblin can take the Disengage or Hide action as a bonus action on each of its turns.

**Actions**

**Scimitar.** Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.

**Shortbow.** Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
`;

const DRAKE = `### Thrumwing Drake

*Large dragon, chaotic neutral*

**Armor Class** 17 (natural armor)

**Hit Points** 136 (16d10 + 48)

**Speed** 40 ft., fly 80 ft.

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 19 (+4) | 12 (+1) | 17 (+3) | 9 (−1) | 13 (+1) | 14 (+2) |

**Saving Throws** Dex +5, Con +7, Wis +5

**Skills** Perception +9, Sleight of Hand +5

**Damage Vulnerabilities** cold

**Damage Resistances** lightning, thunder

**Damage Immunities** fire

**Condition Immunities** frightened, prone

**Senses** blindsight 30 ft., darkvision 120 ft., passive Perception 19

**Languages** Draconic

**Challenge** 8 (3,900 XP)

**Proficiency Bonus** +4

**Actions**

**Multiattack.** The drake makes two claw attacks.

**Claw.** Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.

**Breath Weapons (Recharge 5–6).** The drake uses one of the following breath weapons:

**Ember Breath.** The drake exhales embers in a 30-foot cone. Each creature in that area must make a DC 15 Dexterity saving throw, taking 35 (10d6) fire damage on a failed save, or half as much on a successful one.

**Dust Breath.** The drake exhales grit in a 30-foot cone. Each creature in that area must succeed on a DC 15 Constitution saving throw or be blinded for 1 minute.

**Reactions**

**Wing Flick.** When a creature the drake can see hits it with a melee attack, the drake moves 10 feet without provoking opportunity attacks.

**Legendary Actions**

The drake can take 2 legendary actions, choosing from the options below. It regains spent legendary actions at the start of its turn.

**Tail Sweep.** The drake makes a claw attack.

**Rise (Costs 2 Actions).** The drake flies up to half its flying speed.

Thrumwing drakes nest in the hollow tops of old towers and hum when they sleep.

Their eggs are warm to the touch for a century.

<!-- p. 12 -->
`;

const LANTERN = `### Ninefold Lantern

*Small construct, unaligned*

**Armor Class** 13

**Hit Points** 27 (6d6 + 6)

**Speed** 0 ft., fly 30 ft. (hover)

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 3 (-4) | 16 (+3) | 12 (+1) | 6 (-2) | 10 (+0) | 5 (-3) |

**Senses** passive Perception 10

**Languages** -

**Challenge** 2 (450 XP)

**Actions**

**Lantern Beams.** The lantern shines two of the following beams at random, at targets it can see within 60 feet of it:

1. Glare Beam. The target must succeed on a DC 12 Constitution saving throw or be blinded until the end of its next turn.

2. Chill Beam. The target takes 7 (2d6) cold damage.

If the target is an object, it is coated in frost instead.

3. Pull Beam. The target is pulled up to 10 feet toward the lantern.

A ninefold lantern is a cage of glass and brass that drifts through old mines.
`;

const ADEPT = `### Coilborn Adept

*Medium monstrosity (shapechanger, coilborn); neutral evil*

**Armor Class** 12 (15 with mage armor)

**Hit Points** 66 (12d8 + 12)

**Speed** 30 ft.

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 10 (+0) | 14 (+2) | 12 (+1) | 18 (+4) | 13 (+1) | 11 (+0) |

**Saving Throws** Int +7, Wis +4

**Damage Resistance** damage from spells

**Senses** passive Perception 11

**Languages** --

**Challenge** 6 (2,300 XP)

**Spellcasting.** The adept is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 15). It has the following wizard spells prepared:

Cantrips (at will): fire bolt, light, mage hand

1st level (4 slots): mage armor,* magic missile, shield

2nd level (3 slots): misty step

*The adept casts mage armor on itself before combat.

**Form Shift.** The adept has one of the following forms:

Form 1: Coiled lower body

Form 2: Coils for arms

**Actions for Form 1**

**Constrict.** Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) bludgeoning damage.

**Actions for Form 2**

**Lash.** Melee Weapon Attack: +4 to hit, reach 10 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage.

**Bonus Actions**

**Slither.** The adept moves up to half its speed.
`;

const HOUND = `### Pebble Hound
*Small beast, unaligned*

- **Armor Class:** 12
- **Hit Points:** 19 ($3\\text{d}8 + 6$)
- **Speed:** 40 ft.

| STR | DEX | CON | INT | WIS | CHA |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 13 (+1) | 14 (+2) | 14 (+2) | 3 (-4) | 12 (+1) | 6 (-2) |

- **Skills:** Perception +3
- **Senses:** Passive Perception 13
- **Languages:** —
- **Challenge:** 1/2 (100 XP)

***Stubborn.*** If damage reduces the hound to 0 hit points, it must make a Constitution saving throw with a DC of $5 + \\text{the damage taken}$.

#### Actions
***Bite.*** *Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 6 ($1\\text{d}8 + 2$) piercing damage.

---

### Pebble Hound Pack

A pack of pebble hounds uses the pebble hound statistics.
`;

const OLD = `## MARSH LURKER

Small beast, unaligned

Armor Class 12 Hit Points 9 (2d8) Speed 30 ft.

STR DEX CON INT WIS CHA
`;

function only<T extends MarkdownBlockRow['status']>(rows: MarkdownBlockRow[], status: T): Extract<MarkdownBlockRow, { status: T }>[] {
  return rows.filter((r): r is Extract<MarkdownBlockRow, { status: T }> => r.status === status);
}

function creature(markdown: string) {
  const { rows } = readStatBlockMarkdown(markdown);
  const [row] = only(rows, 'creature');
  if (!row) throw new Error(`no creature in ${JSON.stringify(rows)}`);
  return row;
}

/** Each bold Armor Class line is one row: a creature, a refusal, or one not read. */
function accountsForEveryArmorClass(markdown: string, options = {}) {
  const { rows, armorClassLines } = readStatBlockMarkdown(markdown, options);
  const carrying = rows.filter((r) => r.status !== 'skipped' || r.reason === SKIPPED_OUTSIDE_BLOCK).length;
  expect(carrying).toBe(armorClassLines);
}

describe('readStatBlockMarkdown', () => {
  it('reads a plain block into the stat block the SRD seed stores', () => {
    const { creature: c, warnings } = creature(GOBLIN);
    expect(warnings).toEqual([]);
    expect(c.name).toBe('Goblin');
    expect(c.creatureType).toBe('Small humanoid (goblinoid)');
    expect(c.alignment).toBe('neutral evil');
    expect(c.challengeRating).toBe('1/4');
    expect(c.size).toEqual({ width: 1, height: 1 });
    expect(c.statBlock).toMatchObject({
      ac: 15,
      armorDescription: 'leather armor, shield',
      hpMax: 7,
      hitDice: '2d6',
      speed: '30 ft.',
      abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
      skills: { stealth: 6 },
      senses: 'darkvision 60 ft., passive Perception 9',
      languages: 'Common, Goblin',
      xp: 50,
      gameSystem: 'FIFTH_EDITION',
      traits: [{ name: 'Nimble Escape', description: expect.stringMatching(/^The goblin can take/) }],
    });
    expect(c.statBlock.actions?.map((a) => a.name)).toEqual(['Scimitar', 'Shortbow']);
  });

  it('reads saves, skills, damage and condition fields, a recharge action, breath options, reactions and legendary actions', () => {
    const { creature: c } = creature(DRAKE);
    expect(c.size).toEqual({ width: 2, height: 2 });
    expect(c.statBlock.abilities.int).toBe(9);
    expect(c.statBlock.savingThrows).toEqual({ dex: 5, con: 7, wis: 5 });
    expect(c.statBlock.skills).toEqual({ perception: 9, sleightOfHand: 5 });
    expect(c.statBlock).toMatchObject({
      damageVulnerabilities: 'cold',
      damageResistances: 'lightning, thunder',
      damageImmunities: 'fire',
      conditionImmunities: 'frightened, prone',
      xp: 3900,
      // Printed +4 where challenge 8 gives +3.
      proficiencies: { bonusOverride: 4 },
    });
    expect(c.statBlock.actions?.map((a) => a.name)).toEqual([
      'Multiattack', 'Claw', 'Breath Weapons (Recharge 5–6)', 'Ember Breath', 'Dust Breath',
    ]);
    expect(c.statBlock.reactions?.map((a) => a.name)).toEqual(['Wing Flick']);
    expect(c.statBlock.legendaryActions?.map((a) => a.name)).toEqual(['Legendary Actions', 'Tail Sweep', 'Rise (Costs 2 Actions)']);
    expect(c.statBlock.legendaryActions?.[0].description).toMatch(/^The drake can take 2 legendary actions/);
  });

  it('keeps the paragraphs after the last action as the description, and says so', () => {
    const row = creature(DRAKE);
    const rise = row.creature.statBlock.legendaryActions?.at(-1);
    expect(rise?.description).toBe('The drake flies up to half its flying speed.');
    expect(row.warnings).toEqual([expect.stringMatching(/^Kept 2 paragraphs after "Rise \(Costs 2 Actions\)" as the description/)]);
    expect(row.creature.statBlock.description).toBe('Thrumwing drakes nest in the hollow tops of old towers and hum when they sleep.\n\nTheir eggs are warm to the touch for a century.');
  });

  it('keeps numbered options with the action that lists them, and a paragraph between them', () => {
    const row = creature(LANTERN);
    const [beams] = row.creature.statBlock.actions ?? [];
    expect(beams.name).toBe('Lantern Beams');
    expect(beams.description.split('\n')).toEqual([
      expect.stringMatching(/^The lantern shines two/),
      expect.stringMatching(/^1\. Glare Beam/),
      expect.stringMatching(/^2\. Chill Beam/),
      'If the target is an object, it is coated in frost instead.',
      expect.stringMatching(/^3\. Pull Beam/),
    ]);
    expect(row.warnings).toEqual([expect.stringMatching(/^Kept 1 paragraph after "Lantern Beams"/)]);
  });

  it('reads a ";" before the alignment, a singular damage field, spell lists and actions grouped by form', () => {
    const { creature: c } = creature(ADEPT);
    expect(c.creatureType).toBe('Medium monstrosity (shapechanger, coilborn)');
    expect(c.alignment).toBe('neutral evil');
    expect(c.statBlock.armorDescription).toBe('15 with mage armor');
    expect(c.statBlock.damageResistances).toBe('damage from spells');
    const [spellcasting, formShift] = c.statBlock.traits ?? [];
    expect(spellcasting.description.split('\n')).toEqual([
      expect.stringMatching(/^The adept is a 9th-level spellcaster/),
      'Cantrips (at will): fire bolt, light, mage hand',
      '1st level (4 slots): mage armor,* magic missile, shield',
      '2nd level (3 slots): misty step',
      '*The adept casts mage armor on itself before combat.',
    ]);
    expect(formShift.description).toContain('Form 2: Coils for arms');
    expect(c.statBlock.actions?.map((a) => a.name)).toEqual(['Form 1: Constrict', 'Form 2: Lash']);
    expect(c.statBlock.bonusActions?.map((a) => a.name)).toEqual(['Slither']);
  });

  it.each([['—'], ['--'], ['-'], ['']])('reads Languages "%s" as none', (written) => {
    const { creature: c } = creature(GOBLIN.replace('**Languages** Common, Goblin', `**Languages** ${written}`));
    expect(c.statBlock.languages).toBe('—');
  });

  it('reads a list of colon labels, LaTeX dice, emphasis and a #### section, and stops at a rule', () => {
    const { rows } = readStatBlockMarkdown(HOUND);
    const [row] = only(rows, 'creature');
    expect(row.warnings).toEqual([]);
    expect(row.creature.statBlock).toMatchObject({
      ac: 12,
      hpMax: 19,
      hitDice: '3d8 + 6',
      speed: '40 ft.',
      skills: { perception: 3 },
      languages: '—',
      challengeRating: '1/2',
      traits: [{ name: 'Stubborn', description: expect.stringContaining('with a DC of 5 + the damage taken.') }],
      actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.' }],
    });
    expect(only(rows, 'skipped')).toEqual([expect.objectContaining({ name: 'Pebble Hound Pack', reason: SKIPPED_NO_ARMOR_CLASS })]);
  });

  it('leaves out other comments, joining the sentence one broke, and puts back a word a line wrap split', () => {
    const markdown = GOBLIN
      .replace('as a bonus action on each', 'as a bonus ac-\ntion on each')
      .replace('reach 5 ft., one target.', 'reach 5 ft., one\n\n<!-- Book p. 3 -->\n\ntarget.')
      .replace('**Actions**', '<!-- Book p. 4 -->\n\n**Actions**')
      + '\n<!-- p. 5 -->\n\n**Pack Tactics.** Not read: the page marker ends the block.\n';
    const { creature: c, warnings } = creature(markdown);
    expect(warnings).toEqual(['Stopped reading at line 38: the text after it is left out']);
    expect(c.statBlock.traits).toEqual([{ name: 'Nimble Escape', description: 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.' }]);
    expect(c.statBlock.actions?.[0]).toEqual({ name: 'Scimitar', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.' });
    expect(c.statBlock.actions?.map((a) => a.name)).toEqual(['Scimitar', 'Shortbow']);
  });

  it('skips and lists a heading without Armor Class, an older one-line block and an Armor Class outside a heading', () => {
    const markdown = `${OLD}\n### Spectral Template\n\nA creature with this template gains the following traits.\n\n${GOBLIN}\n<!-- p. 3 -->\n\n**Armor Class** 11\n`;
    const { rows } = readStatBlockMarkdown(markdown);
    expect(rows.map((r) => [r.name, r.status === 'skipped' ? r.reason : r.status])).toEqual([
      ['MARSH LURKER', SKIPPED_ONE_LINE_FORMAT],
      ['Spectral Template', SKIPPED_NO_ARMOR_CLASS],
      ['Goblin', 'creature'],
      [expect.stringMatching(/^\(line \d+\)$/), SKIPPED_OUTSIDE_BLOCK],
    ]);
    accountsForEveryArmorClass(markdown);
  });

  it('refuses a block it cannot read whole, with each reason', () => {
    const broken = GOBLIN.replace(/\| 8 \(-1\) \| 14.*\n/, '').replace('**Speed** 30 ft.\n', '');
    const [row] = only(readStatBlockMarkdown(broken).rows, 'error');
    expect(row.errors).toEqual(expect.arrayContaining([expect.stringMatching(/ability scores/), 'The Speed is missing']));
  });

  it('reads a dash as no challenge rating, the same as no Challenge line', () => {
    for (const md of [GOBLIN.replace('**Challenge** 1/4 (50 XP)', '**Challenge** —'), GOBLIN.replace('**Challenge** 1/4 (50 XP)\n', '')]) {
      const [row] = only(readStatBlockMarkdown(md).rows, 'creature');
      expect(row.creature.challengeRating).toBeNull();
    }
  });

  it('refuses a block the Creature Library would refuse, saying which field', () => {
    const long = GOBLIN.replace('**Nimble Escape.** The goblin', `**Nimble Escape.** ${'x'.repeat(5001)}`);
    const [row] = only(readStatBlockMarkdown(long).rows, 'error');
    expect(row.errors).toEqual([expect.stringMatching(/^statBlock\.traits\.0\.description: /)]);
  });

  it('reads only the blocks under a heading when asked', () => {
    const markdown = `# Book\n\n## Chapter\n\n${GOBLIN}\n## Checked Blocks\n\n${DRAKE}\n${LANTERN}\n## Index\n\n${ADEPT}`;
    const { rows } = readStatBlockMarkdown(markdown, { onlyUnderHeading: '## Checked Blocks' });
    expect(rows.map((r) => r.name)).toEqual(['Thrumwing Drake', 'Ninefold Lantern']);
    expect(readStatBlockMarkdown(markdown, { onlyUnderHeading: 'checked blocks' }).rows).toHaveLength(2);
    expect(() => readStatBlockMarkdown(markdown, { onlyUnderHeading: 'Missing' })).toThrow(HeadingNotFoundError);
    accountsForEveryArmorClass(markdown);
    accountsForEveryArmorClass(markdown, { onlyUnderHeading: 'Checked Blocks' });
  });

  it('keeps a paragraph of rules after the last action, takes the description before a lair section, and keeps the lair apart from it', () => {
    const markdown = GOBLIN.trimEnd()
      + '\n\nA prone target hit by the shortbow takes 2 (1d4) extra damage.'
      + '\n\nGoblins keep caves.\n\n**Lair Actions**\n\nOn initiative count 20 the lair shakes.\n';
    const row = creature(markdown);
    expect(row.creature.statBlock.actions?.at(-1)?.description).toMatch(/piercing damage\.\nA prone target hit by the shortbow takes 2 \(1d4\) extra damage\.$/);
    expect(row.warnings).toEqual([expect.stringMatching(/^Kept 1 paragraph after "Shortbow" as the description, not stat block, from "Goblins keep caves\."/)]);
    expect(row.creature.statBlock.description).toBe('Goblins keep caves.');
    expect(row.creature.statBlock.lairActions).toEqual([{ name: 'Lair Actions', description: 'On initiative count 20 the lair shakes.' }]);
  });
});

describe('readStatBlockMarkdown, sections', () => {
  it('keeps the lair: its actions, their items and its regional effects, each section to its own list, as bold lines or #### headings', () => {
    const markdown = DRAKE.replace(/\nThrumwing drakes nest[\s\S]*$/, '')
      + '\n**Lair Actions**\n\nOn initiative count 20 (losing initiative ties), the drake takes a lair action to cause one of the following effects:\n\n'
      + '- Embers fall from the ceiling. Each creature in the lair must succeed on a DC 15 Dexterity saving throw or take 3 (1d6) fire damage.\n\n'
      + '- Smoke fills a 20-foot-radius sphere until initiative count 20 on the next round.\n\n'
      + '#### Regional Effects\n\nThe air within 1 mile of the lair smells of smoke.\n\nIf the drake dies, these effects fade over 1d10 days.\n';
    const row = creature(markdown);
    const { statBlock } = row.creature;
    expect(statBlock.legendaryActions?.map((a) => a.name)).toEqual(['Legendary Actions', 'Tail Sweep', 'Rise (Costs 2 Actions)']);
    expect(statBlock.lairActions).toEqual([{ name: 'Lair Actions', description: expect.stringMatching(/^On initiative count 20 \(losing initiative ties\)[\s\S]*\n- Embers fall[\s\S]*\n- Smoke fills a 20-foot-radius sphere until initiative count 20 on the next round\.$/) }]);
    expect(statBlock.regionalEffects).toEqual([{ name: 'Regional Effects', description: 'The air within 1 mile of the lair smells of smoke.\nIf the drake dies, these effects fade over 1d10 days.' }]);
    expect(row.warnings).toEqual([]);
  });

  it('cuts a lair too long for an entry, and still reads the creature', () => {
    const long = 'The lair hums. '.repeat(400);
    const row = creature(GOBLIN.trimEnd() + `\n\n**Lair Actions**\n\n${long}\n`);
    expect(row.creature.statBlock.lairActions?.[0].description).toHaveLength(5000);
    expect(row.warnings).toEqual(['"Lair Actions": cut to 5000 characters']);
  });

  it('takes another "… Actions" section as legendary-style actions, with its own words first', () => {
    const markdown = GOBLIN.trimEnd() + '\n\n**Rally Actions**\n\nWhile its banner stands, the goblin can use the options below as legendary actions.\n\n**Regroup.** The goblin moves up to its speed.\n';
    const { creature: c } = creature(markdown);
    expect(c.statBlock.legendaryActions?.map((a) => a.name)).toEqual(['Rally Actions', 'Regroup']);
  });

  it('judges what follows the last action as trailing when a section after it stays empty', () => {
    const markdown = ADEPT.trimEnd() + '\n\nAt will: stray words left by a scan\n\n#### Actions for Form 2\n\n<!-- p. 9 -->\n';
    const row = creature(markdown);
    expect(row.creature.statBlock.bonusActions?.at(-1)?.description).toBe('The adept moves up to half its speed.');
    expect(row.warnings).toEqual([expect.stringMatching(/^Kept 1 paragraph after "Slither"/)]);
  });
});

describe('readStatBlockMarkdown, damaged conversions', () => {
  const ACTIONS = '\n\n';

  it('goes on with a trait through a spell list set as bold bullets', () => {
    const traits = "***Innate Spellcasting.*** The goblin's innate spellcasting ability is Charisma. It can cast these spells:\n\n- **3/day each:** fog cloud, jump\n\n- **1/day each:** misty step\n\n***Sly.*** The goblin is sly.\n\n";
    const markdown = GOBLIN.replace(/(#{2,4} Actions|\*\*Actions\*\*)/, `${traits}$1`);
    const { statBlock } = creature(markdown).creature;
    expect(statBlock.traits?.map((t) => t.name)).toEqual(['Nimble Escape', 'Innate Spellcasting', 'Sly']);
    expect(statBlock.traits?.[1].description).toBe("The goblin's innate spellcasting ability is Charisma. It can cast these spells:\n3/day each: fog cloud, jump\n1/day each: misty step");
  });

  it('keeps an attack\'s "Hit:" paragraph with the attack', () => {
    const markdown = GOBLIN.trimEnd() + `${ACTIONS}***Bite.*** *Melee Weapon Attack:* +4 to hit, reach 5 ft., one target.\n\n**Hit:** 5 (1d6 + 2) piercing damage.\n`;
    expect(creature(markdown).creature.statBlock.actions?.slice(2)).toEqual([
      { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.' },
    ]);
  });

  it('reads an entry whose name lost its bold, once, and leaves a copy of it as text', () => {
    const markdown = GOBLIN.trimEnd() + `${ACTIONS}Spit Fire (Recharges after a Short or Long Rest). The goblin spits a flame.\n\n***Slash.*** The goblin slashes.\n\n**Reactions**\n\nDodge Away (Hybrid Form Only; Recharges after a Short or Long Rest). The goblin steps aside.\n`;
    const { statBlock } = creature(markdown).creature;
    expect(statBlock.actions?.slice(2).map((a) => a.name)).toEqual(['Spit Fire (Recharges after a Short or Long Rest)', 'Slash']);
    expect(statBlock.reactions?.map((a) => a.name)).toEqual(['Dodge Away (Hybrid Form Only; Recharges after a Short or Long Rest)']);
    const again = GOBLIN.trimEnd() + `${ACTIONS}***Puff (Recharge 5-6).*** The goblin puffs.\n\nPuff (Recharge 5-6). The goblin puffs.\n`;
    expect(creature(again).creature.statBlock.actions?.slice(2).map((a) => a.name)).toEqual(['Puff (Recharge 5-6)']);
  });

  it('reads a "Languages" line with no value as none', () => {
    const markdown = GOBLIN.replace('**Languages** Common, Goblin', 'Languages');
    expect(creature(markdown).creature.statBlock.languages).toBe('—');
  });
});

describe('normaliseCreatureName', () => {
  it('ignores case, accents, spaces and punctuation', () => {
    expect(normaliseCreatureName('Pebble-Hound')).toBe(normaliseCreatureName(' pebble hound '));
    expect(normaliseCreatureName('Élan Wisp')).toBe('elanwisp');
  });
});

// Added for Mistwarden on 2026-12-18.
describe('readStatBlockMarkdown, what the dry run says', () => {
  const challenge = '**Challenge** 1/4 (50 XP)';

  it('reads a Challenge line left unbolded or labelled Challenge Rating or CR', () => {
    for (const line of ['Challenge 1/2 (100 XP)', '**Challenge Rating** 1/2 (100 XP)', '**CR:** 1/2 (100 XP)']) {
      const row = creature(GOBLIN.replace(challenge, line));
      expect([row.creature.challengeRating, row.creature.statBlock.xp, row.warnings]).toEqual(['1/2', 100, []]);
    }
  });

  it('says a block with no Challenge line, and not one whose rating is a dash', () => {
    expect(creature(GOBLIN.replace(challenge, '')).warnings).toEqual(['No Challenge line: stored without a rating']);
    expect(creature(GOBLIN.replace(challenge, '**Challenge** —')).warnings).toEqual([]);
  });

  it('says an entry that stops mid-sentence and stray characters, by the entry\'s name, changing neither', () => {
    const markdown = GOBLIN.replace('slashing damage.', 'slashing damage, and the').replace('Hide action', 'Hide ~ action');
    const row = creature(markdown);
    expect(row.creature.statBlock.actions?.[0].description).toBe('Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage, and the');
    expect(row.warnings).toEqual([
      '"Nimble Escape": Stray characters, not changed: "~"',
      '"Scimitar": Text ends mid-sentence ("…it: 5 (1d6 + 2) slashing damage, and the"): check the book, nothing was added',
    ]);
  });

  it('drops a paragraph of an entry printed twice, and says so', () => {
    const twice = 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.';
    const row = creature(GOBLIN.replace(twice, `${twice}\n\n${twice}`));
    expect(row.creature.statBlock.traits?.[0].description).toBe(twice);
    expect(row.warnings).toEqual([expect.stringMatching(/^"Nimble Escape": Dropped a paragraph printed twice/)]);
  });
});

describe('readStatBlockMarkdown, descriptions', () => {
  /** An invented block of the drake family. */
  const member = (name: string) => GOBLIN.replace('### Goblin', `### ${name}`);
  const family = (...names: string[]) => `## Mire Drake\n\nMire drakes sleep under the reeds.\n\n<!-- p. 3 -->\n\nThey hoard bells.\n\n${names.map(member).join('\n')}`;
  const creatures = (markdown: string, options = {}) => only(readStatBlockMarkdown(markdown, options).rows, 'creature');
  const INTRO = 'Mire drakes sleep under the reeds.\n\nThey hoard bells.';

  it('has none where the file says nothing about the creature', () => {
    expect(creature(GOBLIN).creature.statBlock).not.toHaveProperty('description');
  });

  it('gives a family\'s introduction to each block that carries the family\'s name, its own words after it', () => {
    const rows = creatures(`${family('Young Mire Drake', 'Mire Drake Elder').trimEnd()}\n\nThe eldest wear moss.\n`);
    expect(rows.map((r) => r.creature.statBlock.description)).toEqual([INTRO, `${INTRO}\n\nThe eldest wear moss.`]);
    expect(rows[0].warnings).toEqual([]);
  });

  it('reads the introduction above a section named for the import', () => {
    const [row] = creatures(family('Young Mire Drake'), { onlyUnderHeading: 'Mire Drake' });
    expect(row.creature.statBlock.description).toBe(INTRO);
  });

  it('gives it also to a block under the heading that does not carry the name', () => {
    const rows = creatures(family('Young Mire Drake', 'Reed Stalker'));
    expect(rows.map((r) => r.creature.statBlock.description)).toEqual([INTRO, INTRO]);
    expect(rows.map((r) => r.warnings)).toEqual([[], []]);
  });

  it('cuts a description too long, and says so', () => {
    const row = creature(`${GOBLIN}\n${'The cave hums. '.repeat(800)}\n`);
    expect(row.creature.statBlock.description).toHaveLength(10000);
    expect(row.warnings).toContain('Description: cut to 10000 characters');
  });
});

describe('readStatBlockMarkdown, what a description may not take or lose', () => {
  const member = (name: string) => GOBLIN.replace('### Goblin', `### ${name}`);

  it('cuts a description and a lair entry before a character that takes two units, not through it', () => {
    const row = creature(`${GOBLIN}\n${'a'.repeat(9999)}\u{1F40D}\n`);
    expect(row.creature.statBlock.description).toBe('a'.repeat(9999));
    const lair = creature(`${GOBLIN}\n**Lair Actions**\n\n${'b'.repeat(4999)}\u{1F40D}\n`);
    expect(lair.creature.statBlock.lairActions?.[0].description).toBe('b'.repeat(4999));
  });

  it.each(['#### Lair Actions', '**Lair Actions**'])('ends a family\'s introduction at "%s", and says what it left out', (lair) => {
    const rows = only(readStatBlockMarkdown(`## Mire Drake\n\nMire drakes sleep.\n\n${lair}\n\nThe lair floods.\n\n${member('Young Mire Drake')}\n${member('Mire Drake Elder')}`).rows, 'creature');
    expect(rows.map((r) => r.creature.statBlock.description)).toEqual(['Mire drakes sleep.', 'Mire drakes sleep.']);
    expect(rows.map((r) => r.warnings)).toEqual([['Left out the lair or other sections of the introduction under "Mire Drake"'], []]);
  });

  it.each(['<!-- p. 4 -->', '---', '#### Their Habits'])('says that text after "%s" is left out', (end) => {
    const row = creature(`${GOBLIN}\n${end}\n\nGoblins keep caves.\n`);
    expect(row.creature.statBlock).not.toHaveProperty('description');
    expect(row.warnings).toEqual([expect.stringMatching(/^Stopped reading at line \d+: the text after it is left out$/)]);
  });

  it('says nothing about a page marker or a rule with no text before the next heading', () => {
    const rows = only(readStatBlockMarkdown(`${GOBLIN}\n<!-- p. 4 -->\n\n---\n\n${member('Cave Goblin')}`).rows, 'creature');
    expect(rows.map((r) => r.warnings)).toEqual([[], []]);
  });

  it('never takes a bold run-in paragraph for description, a feature without a rules word would be lost', () => {
    const row = creature(`${GOBLIN}\n**Vanish.** Becomes invisible until dawn.\n\n**Breath.** Choose one:\n\n1. Fog.\n\n2. Song.\n\n**Old Songs.** Their songs are long.\n`);
    expect(row.creature.statBlock.actions?.map((a) => a.name)).toEqual(['Scimitar', 'Shortbow', 'Vanish', 'Breath', 'Old Songs']);
    expect(row.creature.statBlock.actions?.[3].description).toMatch(/Song\.$/);
    expect(row.creature.statBlock).not.toHaveProperty('description');
  });

  it.each([
    'The goblin hums.',
    'Goblins make a Wisdom check.',
    'Goblins step 10 feet.',
  ])('leaves a last action that may be rules: %s', (text) => {
    const row = creature(`${GOBLIN}\n**Hum.** ${text}\n`);
    expect(row.creature.statBlock.actions?.map((a) => a.name)).toEqual(['Scimitar', 'Shortbow', 'Hum']);
    expect(row.creature.statBlock).not.toHaveProperty('description');
  });
});

describe('a section with a condition in its heading', () => {
  it.each(['###', '####'])('is read as actions under "%s", the condition before each name', (level) => {
    const row = creature(`${GOBLIN}\n${level} Actions (While the Test Lantern Burns)\n\n**Test Shot.** It shoots.\n`);
    expect(row.creature.statBlock.actions?.map((a) => a.name)).toContain('While the Test Lantern Burns: Test Shot');
  });
});

describe('hit points given as a formula', () => {
  it('keeps the words as a trait, warns, and takes no maximum from them', () => {
    const row = creature(GOBLIN.replace('**Hit Points** 7 (2d6)', '**Hit Points** 5 + five times your level'));
    expect(row.creature.statBlock.hpMax).toBeUndefined();
    expect(row.creature.statBlock.traits).toContainEqual({ name: 'Hit Points', description: '5 + five times your level' });
    expect(row.warnings).toContain('Hit Points: a formula, kept as a trait without a maximum: "5 + five times your level"');
  });

  it('reads a number with its hit dice in brackets as before', () => {
    const row = creature(GOBLIN.replace('**Hit Points** 7 (2d6)', '**Hit Points** 45 (the creature has 6 Hit Dice)'));
    expect(row.creature.statBlock).toMatchObject({ hpMax: 45, hitDice: 'the creature has 6 Hit Dice' });
  });
});

describe('a group\'s words on one of its members', () => {
  it('reach that member alone from a #### heading', () => {
    const file = ['## Gloomwings', 'They flock.', '#### Ashen Gloomwing', 'Ashen ones are grey.', GOBLIN.replace('### Goblin', '### Ashen Gloomwing'), GOBLIN.replace('### Goblin', '### Gilded Gloomwing')].join('\n\n');
    const rows = readStatBlockMarkdown(file).rows.flatMap((r) => (r.status === 'creature' ? [r] : []));
    const words = Object.fromEntries(rows.map((r) => [r.name, r.creature.statBlock.description ?? '']));
    expect(words['Ashen Gloomwing']).toContain('Ashen ones are grey.');
    expect(words['Gilded Gloomwing']).not.toContain('Ashen ones are grey.');
  });
});

// Added for Mistwarden on 2026-12-25.
describe('a companion whose numbers grow with its owner', () => {
  const moth = (trait: string) => creature(DRAKE.replace('### Thrumwing Drake', '### Lamp Moth').replace('**Actions**', `***Grows with Its Owner.*** ${trait}\n\n**Actions**`));

  it('is read from its trait, which stays in the stat block', () => {
    const block = moth('Armor Class 11 + PB; hit points 5 + five times your ranger level.').creature.statBlock;
    expect((block as { growth?: unknown }).growth).toEqual({ ac: { sum: [11, { proficiency: true }] }, hpMax: { sum: [5, { class: 'ranger', times: 5 }] } });
    expect(block.traits).toContainEqual({ name: 'Grows with Its Owner', description: 'Armor Class 11 + PB; hit points 5 + five times your ranger level.' });
  });

  it('stays a trait and nothing more where it does not read', () => {
    const read = moth('It learns as you do.');
    expect(read.creature.statBlock).not.toHaveProperty('growth');
    expect(read.warnings).toContain('"Grows with Its Owner": "It learns as you do" is no number that grows: kept as text');
  });
});

// Shapes of text a trial over many files showed: right, but refused or misread. Every name here is invented.
describe('readStatBlockMarkdown, shapes that were refused or misread', () => {
  const HP = '**Hit Points** 7 (2d6)';
  const CR = '**Challenge** 1/4 (50 XP)';
  const TYPE = '*Small humanoid (goblinoid), neutral evil*';
  const names = (list: Array<{ name: string }> | undefined) => list?.map((e) => e.name);
  /** The Goblin with more text after its last action. */
  const after = (...parts: string[]) => creature(`${GOBLIN.trimEnd()}\n\n${parts.join('\n\n')}\n`);

  describe('a number written as a sentence', () => {
    it.each([
      ['Hit Points', HP, "equal to the pebble's vigor + twice your rank", 'hpMax'],
      ['Armor Class', '**Armor Class** 15 (leather armor, shield)', "equal to the pebble's shell", 'ac'],
      ['Challenge', CR, 'as its keeper', 'challengeRating'],
    ])('keeps the creature, the sentence as a trait and the number empty: %s', (label, line, sentence, field) => {
      const row = creature(GOBLIN.replace(line, `**${label}** ${sentence}`));
      expect(row.creature.statBlock).not.toHaveProperty(field);
      expect(row.creature.statBlock.traits).toContainEqual({ name: label, description: sentence });
      expect(row.warnings.filter((w) => w.startsWith(`${label}: no number`))).toEqual([expect.stringContaining(sentence)]);
    });

    it('takes the experience points of a challenge that is a dash, and no rating', () => {
      for (const line of ['**Challenge** — (0 XP)', 'Challenge — (0 XP)']) {
        const row = creature(GOBLIN.replace(CR, line));
        expect(row.creature.challengeRating).toBeNull();
        expect(row.creature.statBlock.xp).toBe(0);
        expect(row.creature.statBlock.traits).toContainEqual({ name: 'Challenge', description: '— (0 XP)' });
        expect(row.warnings).toEqual(['Challenge: no number in "— (0 XP)", kept as a trait']);
      }
    });

    it('takes a leading number, and keeps the whole sentence', () => {
      const hp = creature(GOBLIN.replace(HP, '**Hit Points** 40 (9d8), and 5 more for each lit lamp'));
      expect(hp.creature.statBlock).toMatchObject({ hpMax: 40, hitDice: '9d8' });
      expect(hp.creature.statBlock.traits).toContainEqual({ name: 'Hit Points', description: '40 (9d8), and 5 more for each lit lamp' });
      expect(hp.warnings).toEqual([expect.stringMatching(/^Hit Points: read as 40, the whole line kept as a trait/)]);
      const cr = creature(GOBLIN.replace(CR, '**Challenge** 2 (450 XP) while its lamp burns'));
      expect(cr.creature.statBlock).toMatchObject({ challengeRating: '2', xp: 450 });
      expect(cr.creature.statBlock.traits).toContainEqual({ name: 'Challenge', description: '2 (450 XP) while its lamp burns' });
      expect(cr.warnings).toEqual([expect.stringMatching(/^Challenge: read as 2, the whole line kept as a trait/)]);
    });

    it('takes the number an Armor Class formula starts with, keeps the rest beside it, and says so', () => {
      const row = creature(GOBLIN.replace('**Armor Class** 15 (leather armor, shield)', '**Armor Class** 11 + the level of its lamp'));
      expect(row.creature.statBlock).toMatchObject({ ac: 11, armorDescription: '+ the level of its lamp' });
      expect(row.warnings).toEqual(['Armor Class: a formula, read as 11, the rest kept beside it: "11 + the level of its lamp"']);
    });

    it('stores no 0 as hit points, and does not refuse hit dice too long for their field', () => {
      expect(creature(GOBLIN.replace(HP, '**Hit Points** 0')).creature.statBlock.hpMax).toBeUndefined();
      const dice = `7 (${'a number of d6s that grows '.repeat(3).trim()})`;
      const row = creature(GOBLIN.replace(HP, `**Hit Points** ${dice}`));
      expect(row.creature.statBlock).toMatchObject({ hpMax: 7 });
      expect(row.creature.statBlock.traits).toContainEqual({ name: 'Hit Points', description: dice });
    });

    it('keeps what it cannot read of other fields as text, and names it', () => {
      const row = creature(GOBLIN.replace('**Skills** Stealth +6', '**Skills** Stealth +6, any two others\n\n**Rank** second lamp').replace('**Speed** 30 ft.', `**Speed** 30 ft. ${'or as far as its lamp shines '.repeat(9).trim()}`));
      expect(row.creature.statBlock.skills).toEqual({ stealth: 6 });
      expect(names(row.creature.statBlock.traits)).toEqual(['Speed', 'Skills', 'Rank', 'Nimble Escape']);
      expect(row.warnings).toEqual([expect.stringMatching(/^Speed: longer than/), expect.stringContaining('"any two others"'), 'Rank: no field of a stat block, kept as a trait']);
    });
  });

  it.each([
    ['***Lost, Friend?*** The guide points the way.', 'Lost, Friend?'],
    ['***Mind the Step!*** The guide points the way.', 'Mind the Step!'],
    ['***Come, Sit*** The guide points the way.', 'Come, Sit'],
    ['***Lost, Friend?***\n\nThe guide points the way.', 'Lost, Friend?'],
    ['**Lost, Friend.** The guide points the way.', 'Lost, Friend'],
  ])('reads an entry whose name ends in "?" or "!" or holds a comma: %s', (text, name) => {
    const row = after(text);
    expect(row.creature.statBlock.actions?.slice(2)).toEqual([{ name, description: 'The guide points the way.' }]);
    expect(row.warnings).toEqual([]);
  });

  it('keeps the bold rows of a roll with its entry, and an entry whose name has no full stop', () => {
    const row = after('**Tumble.** Roll a d20 when it falls:', '**1-10:** Nothing else happens.', '**11-20:** One lamp breaks.', '**Dim** The lamp dims.');
    expect(row.creature.statBlock.actions?.slice(2)).toEqual([
      { name: 'Tumble', description: 'Roll a d20 when it falls:\n1-10: Nothing else happens.\n11-20: One lamp breaks.' }, { name: 'Dim', description: 'The lamp dims.' },
    ]);
    expect(row.warnings).toEqual(['"Dim": a name without a full stop, read as an entry']);
  });

  describe('sections', () => {
    it.each(['**Juggler Actions**', '#### Juggler Actions', '**Juggler Actions (2/Turn)**'])('reads the group line %s as ordinary actions', (group) => {
      const row = after(group, '**Toss.** The juggler tosses a ball.');
      expect(names(row.creature.statBlock.actions)).toEqual(['Scimitar', 'Shortbow', 'Juggler: Toss']);
      expect(row.creature.statBlock).not.toHaveProperty('legendaryActions');
    });

    it.each([
      ['Legendary Action', 'legendaryActions'], ['Mythic Actions', 'legendaryActions'], ['Legendary Actions (3/Turn)', 'legendaryActions'],
      ['Bonus Action', 'bonusActions'], ['Reaction', 'reactions'], ['Reactions:', 'reactions'], ['Lair Action', 'lairActions'],
    ] as const)('reads "%s" as %s', (label, list) => {
      const row = after(`**${label}**`, '**Turn.** The lamp turns.');
      expect(row.creature.statBlock[list]?.length).toBeGreaterThan(0);
      expect(names(row.creature.statBlock.actions)).toEqual(['Scimitar', 'Shortbow']);
      expect(after(`#### ${label}`, '**Turn.** The lamp turns.').creature.statBlock[list]?.length).toBeGreaterThan(0);
    });

    it('keeps two options of one bonus action in it', () => {
      const row = after('**Bonus Actions**', '***Shift.*** The fox does one of the following:', '***Leap.*** It jumps over the lamp.', '***Fade.***', 'It is gone until dawn.', '**Reactions**', '***Duck.*** It ducks.');
      expect(row.creature.statBlock.bonusActions).toEqual([{ name: 'Shift', description: 'The fox does one of the following:\nLeap. It jumps over the lamp.\nFade. It is gone until dawn.' }]);
      expect(names(row.creature.statBlock.reactions)).toEqual(['Duck']);
      expect(row.creature.statBlock).not.toHaveProperty('description');
      expect(row.warnings).toEqual(['"Shift": read with the 2 entries under it as its options: "Leap", "Fade"']);
    });

    it('keeps as many options as the bonus action counts, and separate bonus actions apart', () => {
      expect(names(after('**Bonus Actions**', '***Shift.*** The fox picks one of two options.', '***Leap.*** It jumps.', '***Fade.*** It fades.', '***Nap.*** It sleeps.').creature.statBlock.bonusActions)).toEqual(['Shift', 'Nap']);
      expect(names(after('**Bonus Actions**', '***Leap.*** It jumps.', '***Fade.*** It fades.').creature.statBlock.bonusActions)).toEqual(['Leap', 'Fade']);
    });
  });

  it.each([
    ['**Challenge** 5 (1,800 XP) **Proficiency Bonus** +4'], ['**Challenge** 5 (1,800 XP) Proficiency Bonus +4'],
    ['Challenge 5 (1,800 XP) Proficiency Bonus +4'], ['**Proficiency Bonus** +4 **Challenge** 5 (1,800 XP)'], ['**Challenge:** 5 (1,800 XP); **Proficiency Bonus:** +4'],
  ])('reads the challenge and the proficiency bonus on one line: %s', (line) => {
    const row = creature(GOBLIN.replace(CR, line));
    expect(row.creature.statBlock).toMatchObject({ challengeRating: '5', xp: 1800, proficiencies: { bonusOverride: 4 } });
    expect(names(row.creature.statBlock.traits)).toEqual(['Nimble Escape']);
    expect(row.warnings).toEqual([]);
  });

  it('gives a paragraph of lore above the size line to the description', () => {
    const row = creature(GOBLIN.replace(TYPE, `Goblins mend lamps,\nand hum.\n\n*"Mind the oil."*\n\n${TYPE}`));
    expect(row.creature.creatureType).toBe('Small humanoid (goblinoid)');
    expect(row.creature.statBlock.description).toBe('Goblins mend lamps,\nand hum.\n\n"Mind the oil."');
    expect(names(row.creature.statBlock.traits)).toEqual(['Nimble Escape']);
    expect(row.warnings).toEqual([]);
  });

  describe('an object', () => {
    const RAM = '### Lamp Ram\n\n*Large object*\n\nArmor Class: 12 Hit Points: 40 Damage Threshold: 5 Damage Resistances: fire Damage Immunities: poison, psychic\n\nIt takes one action to swing.\n\n**Swing.** Melee Weapon Attack: +6 to hit, reach 5 ft., one object. Hit: 16 (3d10) bludgeoning damage.\n\nBolt. Ranged Weapon Attack: +5 to hit, range 60 ft., one target. Hit: 5 (1d10) piercing damage.\n';

    it.each(['##', '###', '####'])('is read from one line without bold marks, with its attacks, under %s', (level) => {
      const { rows, armorClassLines } = readStatBlockMarkdown(`${GOBLIN}\n${RAM.replace('###', level)}`);
      expect(rows.map((r) => [r.name, r.status])).toEqual([['Goblin', 'creature'], ['Lamp Ram', 'creature']]);
      expect(armorClassLines).toBe(2);
      const [goblin, ram] = only(rows, 'creature');
      expect(goblin.warnings).toEqual([]);
      expect(ram.creature).toMatchObject({ creatureType: 'Large object', size: { width: 2, height: 2 } });
      expect(ram.creature.statBlock).toMatchObject({ ac: 12, hpMax: 40, damageResistances: 'fire', damageImmunities: 'poison, psychic', speed: '0 ft.' });
      expect(ram.creature.statBlock.traits).toContainEqual({ name: 'Damage Threshold', description: '5' });
      expect(names(ram.creature.statBlock.actions)).toEqual(['Swing', 'Bolt']);
      expect(JSON.stringify(ram.creature.statBlock)).toContain('It takes one action to swing.');
      expect(ram.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/no ability scores/), expect.stringMatching(/^Damage Threshold: /)]));
    });

    it('says which words after it are left out, also where a creature stands before', () => {
      const [goblin, ram] = only(readStatBlockMarkdown(`${GOBLIN}\n${RAM.replace('###', '####')}\n#### Their Habits\n\nRams are old.\n`).rows, 'creature');
      expect(goblin.warnings).toEqual([]);
      expect(ram.warnings).toContainEqual(expect.stringMatching(/^Stopped reading at line \d+: the text after it is left out$/));
    });

    it('leaves an older one-line creature skipped', () => {
      expect(readStatBlockMarkdown(OLD.replace('##', '###')).rows).toEqual([expect.objectContaining({ status: 'skipped', reason: SKIPPED_ONE_LINE_FORMAT })]);
    });
  });

  it('warns of a creature without actions or without a hit points line, and keeps it', () => {
    expect(creature(GOBLIN.slice(0, GOBLIN.indexOf('**Actions**'))).warnings).toEqual(['No actions: check the book']);
    const row = creature(GOBLIN.replace(HP, ''));
    expect(row.creature.statBlock.hpMax).toBeUndefined();
    expect(row.warnings).toEqual(['No Hit Points line: stored without a number']);
  });

  it.each([
    ['#### Lair Actions (On Initiative Count 20)', 'lairActions'], ['**Lair Actions (On Initiative Count 20)**', 'lairActions'], ['#### Lair Actions of the Lamp', 'lairActions'],
    ['#### Regional Effects (Within 1 Mile)', 'regionalEffects'], ["#### The Beast's Legendary Actions", 'legendaryActions'], ["**The Beast's Legendary Actions**", 'legendaryActions'],
  ] as const)('never reads "%s" as ordinary actions', (heading, list) => {
    const { statBlock } = after(heading, '**Tremor.** The ground shakes.').creature;
    expect(names(statBlock.actions)).toEqual(['Scimitar', 'Shortbow']);
    expect(JSON.stringify(statBlock[list])).toContain('The ground shakes.');
  });

  it.each([
    'The fox ends these two effects.', 'The fox ends one of these effects on itself.', 'The fox glows until one of these two effects ends.', 'The fox hums the following two ways.',
  ])('keeps the bonus actions after one that offers no choice: %s', (text) => {
    const row = after('**Bonus Actions**', `**Shake.** ${text}`, '**Leap.** It jumps.', '**Fade.** It fades.');
    expect(names(row.creature.statBlock.bonusActions)).toEqual(['Shake', 'Leap', 'Fade']);
  });

  describe('a creature with its scores on one line', () => {
    const SCORES = 'Str 14 (+2) Dex 12 (+1) Con 13 (+1) Int 2 (-4) Wis 10 (+0) Cha 5 (-3)';

    it('is no object, with or without them, and gets no scores nobody wrote', () => {
      for (const line of [SCORES, 'Str 14 Dex 12 Con 13 Int 2 Wis 10 Cha 5', '']) {
        const { rows } = readStatBlockMarkdown(`### Lamp Newt\n\n*Small beast, unaligned*\n\nArmor Class: 12 Hit Points: 9 (2d8) Speed: 30 ft.\n\n${line}\n`);
        expect(rows).toEqual([expect.objectContaining({ status: 'skipped', reason: SKIPPED_ONE_LINE_FORMAT })]);
      }
    });

    it('has them read where its fields are bold', () => {
      const row = creature(GOBLIN.replace(/\| STR[\s\S]*?\n\n/, `${SCORES}\n\n`));
      expect(row.creature.statBlock.abilities).toEqual({ str: 14, dex: 12, con: 13, int: 2, wis: 10, cha: 5 });
      expect(row.warnings).toEqual([]);
    });
  });

  // A generous limit: it took over 20 seconds.
  it('stays fast over thousands of objects', () => {
    const started = Date.now();
    readStatBlockMarkdown(Array.from({ length: 8_000 }, (_, i) => `#### Lamp ${i}\nArmor Class: 12 Hit Points: 40\nIt burns.\n`).join(''));
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 60_000);
});
