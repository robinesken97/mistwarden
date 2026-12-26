// Added for Mistwarden on 2026-12-23.
/** Samples of the Sheet tab's Skills, Features, Rest and Senses (5d S2): the sketch's paladin, and the edge cases. */

import { queryClient } from '@/lib/queryClient';
import { originNames } from '@/utils/featureGroups';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { Character } from '@/types';
import type { DevCase, DevPart } from './part';

const SCORES = { strength: 18, dexterity: 10, constitution: 14, intelligence: 9, wisdom: 12, charisma: 16 };
const PROFICIENT = ['athletics', 'insight', 'persuasion', 'religion'];
const skills = (expert: string[] = []) => Object.fromEntries(FIFTH_EDITION_SKILLS.map((s) => {
  const proficient = PROFICIENT.includes(s.key) || expert.includes(s.key);
  const score = Object.entries(SCORES).find(([name]) => name.startsWith(s.ability))![1];
  return [s.key, { proficient, expertise: expert.includes(s.key), bonus: Math.floor((score - 10) / 2) + (proficient ? 3 : 0) + (expert.includes(s.key) ? 3 : 0) }];
}));
const of = (owner: string, level: number, kind = 'class') => ({ origin: { kind, owner, level } });

const FEATURES = [
  { name: 'Lay on Hands', description: 'As an action, you touch a creature and restore hit points from your pool.', pool: { max: 25, used: 0, recharge: 'long' }, ...of('Paladin', 1) },
  { name: 'Channel Divinity', description: 'You channel divine energy to fuel a magical effect.', uses: { max: 1, used: 0, recharge: 'short' }, ...of('Paladin', 3) },
  { name: 'Divine Sense', description: 'As an action, you open your awareness to celestials, fiends and undead within 60 feet.', uses: { max: 4, used: 0, recharge: 'long' }, ...of('Paladin', 1) },
  { name: 'Divine Health', description: 'You are immune to disease.', ...of('Paladin', 3) },
  { name: 'Extra Attack', description: 'You can attack twice, instead of once, whenever you take the Attack action on your turn.', ...of('Paladin', 5) },
];

const BASE = {
  characterName: 'Aldric', class: 'Paladin', level: 5, race: 'Human', classes: [{ name: 'Paladin', level: 5 }], proficiencyBonus: 3,
  stats: Object.fromEntries(Object.entries(SCORES).map(([k, score]) => [k, { score, modifier: Math.floor((score - 10) / 2) }])),
  savingThrows: {}, speed: 30, inventory: [], attacks: [], conditions: [], armorClass: 18, hp: { current: 38, maximum: 44, temporary: 0 },
  skills: skills(), featuresAndTraits: FEATURES, hitDice: [{ class: 'Paladin', die: 'd10', remaining: 4, maximum: 5 }],
  proficiencies: { languages: 'Common, Dwarvish, Celestial, Elvish', armor: 'All armor, Shields', weapons: 'Simple, Martial', tools: '' },
};

const PROPS = { onRest: () => {}, onSpendHitDie: () => {}, onSetFeatureUses: () => {}, onChoicesChanged: () => {} };

/** A sheet of this slice's own, its origin and choice lists answered without a server. */
function own(id: string, title: string, more: object, choices: object[] = [], props: DevCase['props'] = PROPS): DevCase {
  const data = { ...BASE, ...more } as unknown as FifthEditionCharacterData;
  queryClient.setQueryData(['feature-origins', null, originNames(data)], {});
  queryClient.setQueryData(['character-choices', id, ''], choices);
  return { id, title, props, character: { id, name: data.characterName, gameSystem: 'FIFTH_EDITION', campaignId: null, data } as unknown as Character };
}

const MANY = Array.from({ length: 14 }, (_, i) => ({
  name: `${['Improved Divine Smite of the Northern Watch', 'Aura of Protection', 'Aura of Courage', 'Cleansing Touch'][i % 4]} ${i + 1}`,
  description: 'A long description that runs over several lines so that the opened row lies whole on the lighter surface. '.repeat(2),
  ...(i % 3 === 0 && { uses: { max: 3, used: 1, recharge: 'long' } }),
  ...of('Paladin', i + 6),
}));

const part: DevPart = {
  cases: [
    own('skills', 'Sheet tab, as the sketch draws it', {}),
    own('skills-edge', 'Own skills, pools, choices, darkvision', {
      skills: skills(['stealth']), customSkills: [{ name: 'Brewing', ability: 'wisdom', proficient: true, expertise: false }], darkvisionFeet: 60, foretoldRolls: [7, 17],
      proficiencies: { languages: 'Common, Infernal', armor: 'Light armor', weapons: 'Daggers, Darts, Slings, Quarterstaffs, Light crossbows', tools: "Thieves' tools, Lute" },
      classes: [{ name: 'Sorcerer', level: 3 }, { name: 'Bard', level: 5 }, { name: 'Wizard', level: 2 }], class: 'Sorcerer', level: 10,
      hitDice: [{ class: 'Sorcerer', die: 'd6', remaining: 0, maximum: 3 }, { class: 'Bard', die: 'd8', remaining: 5, maximum: 5 }],
      featuresAndTraits: [
        { name: 'Font of Magic', pool: { max: 3, used: 1, recharge: 'long' }, ...of('Sorcerer', 2) },
        { name: 'Bardic Inspiration', uses: { max: 3, used: 1, recharge: 'long' }, grant: { die: 8 }, ...of('Bard', 1) },
        { name: 'Portent', description: 'Roll two d20s and record the numbers.', foretold: { count: 2 }, uses: { max: 2, used: 0, recharge: 'long' }, ...of('Wizard', 2) },
        // A text the sheet holds back: the opened row ends with its source.
        { name: 'Draconic Resilience', description: 'See Sorcerer in the class library.', ...of('Sorcerer', 1) },
        { name: 'Stone Cunning', description: 'You know stone.', ...of('Dwarf', 1, 'species') },
        { name: 'A lucky coin', description: 'Typed by the player.', uses: { max: 1, used: 1, recharge: 'none' } },
      ],
    }, [{ feature: 'sorcerer-metamagic', name: 'Metamagic', className: 'sorcerer', classLevel: 3, count: 2, picked: [], open: 2, over: 0, options: [] }]),
    own('skills-view', 'As another player sees it', {}, [], { onRoll: undefined, live: undefined }),
    own('skills-long', 'A long sheet of a level 20 paladin', { level: 20, classes: [{ name: 'Paladin', level: 20 }], characterName: 'Seraphina Quillon Vanderbergen', featuresAndTraits: [...FEATURES, ...MANY] }),
  ],
};

export default part;
