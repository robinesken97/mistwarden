// Added for Mistwarden on 2026-12-26.
/**
 * Samples of the buttons for rules the server already has, for /dev/sheet: ?only=rules-monk,rules-thief,rules-items.
 * The thief's inventory: &tab=inventory&open=... or &press=More for Basic Poison (vial). The items: &press=More for Longsword.
 */

import { queryClient } from '@/lib/queryClient';
import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { originNames } from '@/utils/featureGroups';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { atTable } from './inventory';
import type { DevCase, DevPart } from './part';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
function sheet(name: string, cls: string, level: number, scores: number[], proficient: number[], more: object): Character {
  const keys = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
  const prof = 2 + Math.floor((level - 1) / 4);
  const data = {
    characterName: name, class: cls, level, race: 'Human', classes: [{ name: cls, level }], proficiencyBonus: prof,
    stats: Object.fromEntries(keys.map((k, i) => [k, stat(scores[i]!)])),
    savingThrows: Object.fromEntries(keys.map((k, i) => [k, { proficient: proficient.includes(i), bonus: stat(scores[i]!).modifier + (proficient.includes(i) ? prof : 0) }])),
    skills: {}, speed: 30, inventory: [], attacks: [], conditions: [], ...more,
  } as unknown as FifthEditionCharacterData;
  queryClient.setQueryData(['feature-origins', 'camp', originNames(data)], {});
  queryClient.setQueryData(['character-choices', name, ''], []);
  return { id: name, name, gameSystem: 'FIFTH_EDITION', campaignId: 'camp', data } as unknown as Character;
}

const monk: DevCase = {
  id: 'rules-monk', title: 'A monk with ki', fight: true,
  character: sheet('Kai', 'Monk', 5, [12, 18, 14, 10, 16, 10], [0, 1], {
    hp: { current: 33, maximum: 33, temporary: 0 }, armorClass: 17,
    featuresAndTraits: [{ name: 'Flurry of Blows', description: '' }, { name: 'Ki', description: '', pool: { max: 5, used: 1, recharge: 'short' } }],
  }),
};

const thief: DevCase = {
  id: 'rules-thief', title: 'A thief with Fast Hands', fight: true, content: { inventory: atTable('PLAYER') },
  character: sheet('Nim', 'Rogue', 3, [10, 16, 12, 13, 11, 14], [1, 3], {
    hp: { current: 24, maximum: 24, temporary: 0 }, armorClass: 14,
    featuresAndTraits: [{ name: 'Fast Hands', description: '', origin: { kind: 'subclass', owner: 'Thief', level: 3 }, ...srdFeatureBlocks('Fast Hands') }],
    inventory: [{ name: 'Dagger', equipped: true }, { name: 'Basic Poison (vial)', quantity: 1 }, { name: 'Acid (vial)', quantity: 2 }, { name: 'Thieves\' Tools', quantity: 1 }],
  }),
};
// atTable's campaign.
thief.character = { ...thief.character, campaignId: 'dev-table' };

const items: DevCase = {
  id: 'rules-items', title: 'Options for an item', props: { onChoicesChanged: () => {} },
  character: sheet('Ilse', 'Wizard', 5, [10, 14, 12, 17, 12, 10], [3, 4], {
    hp: { current: 27, maximum: 27, temporary: 0 }, armorClass: 12,
    inventory: [
      { name: 'Longsword', kind: 'weapon', weight: 3, equipped: true, imbued: { feature: 'class:wizard:wards', option: 'keen edge', name: 'Keen Edge', bonus: 1 } },
      { name: 'Quarterstaff', kind: 'weapon', weight: 4 }, { name: 'Leather Armor', kind: 'armor', weight: 10 },
    ],
  }),
};
// Laid over the empty list sheet() put there.
queryClient.setQueryData(['character-choices', 'Ilse', ''], [{
  feature: 'class:wizard:wards', name: 'Wards', className: 'wizard', classLevel: 5, count: 2, open: 0, options: [],
  picked: [{ option: 'keen edge', name: 'Keen Edge' }, { option: 'warded', name: 'Warded' }], imbue: { active: 2, items: [] },
}]);

// Seven days and ten rounds, as the tabs' time left says them.
const lasting = (on: string, name: string, rounds: number): EffectView => ({
  id: `${on}:${name}`, targetCharacterId: on, pending: false, hidden: false, canEnd: true, canAccept: false, remainingRounds: rounds,
  effect: { name, source: { kind: 'feature', name }, modifiers: [], duration: { rounds } },
} as unknown as EffectView);
const days: DevCase = {
  id: 'rules-days', title: 'An effect that lasts days',
  character: sheet('Sera', 'Cleric', 10, [12, 10, 14, 10, 18, 13], [4, 5], { hp: { current: 63, maximum: 63, temporary: 0 }, armorClass: 18 }),
};
const part: DevPart = {
  effects: [lasting('Sera', 'Divine Intervention: used', 100_800), lasting('Sera', 'Mage Armor', 4800)],
  cases: [monk, thief, items, days],
};
export default part;
