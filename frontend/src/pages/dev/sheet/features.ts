// Added for Mistwarden on 2026-12-25.
/**
 * Features the server works out at the table, for /dev/sheet:
 * ?only=use-heal,use-turn,use-monk,use-surge,use-hide,use-rage,use-state,use-sync,use-synced. With `&press=` (./menu.ts):
 * - use-heal `Use Lay on Hands` (target and points), use-turn `Use Channel Divinity: Preserve Life` (points for several);
 * - use-monk `Use Stillness of Mind` (the question asked back), `Use Dodge` (two ways, 1 ki);
 * - use-state: a rage that can be taken back (Undo), Sacred Weapon on in Channel Divinity's opened row (`&open=Channel Divinity`), Holy Nimbus with a round gone (End);
 * - use-hide `More,Use Hide` (then Stop hiding); use-sync and use-synced `Sheet menu,Update features` (rows, nothing to do).
 */

import { queryClient } from '@/lib/queryClient';
import { api, type FeatureSync } from '@/services/api';
import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { originNames } from '@/utils/featureGroups';
import type { DevCase, DevPart } from './part';

const CAMPAIGN = 'camp';
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const uses = (max: number, used = 0, recharge = 'short') => ({ uses: { max, used, recharge } });
const PROPS = { onSetFeatureUses: () => {}, onChoicesChanged: () => {} };

function own(id: string, title: string, name: string, className: string, level: number, features: object[], more: object = {}, props: DevCase['props'] = {}): DevCase {
  const data = {
    characterName: name, class: className, level, race: 'Human', classes: [{ name: className, level }], proficiencyBonus: 3, speed: 30, armorClass: 16,
    stats: { strength: stat(14), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(16), charisma: stat(14) },
    savingThrows: {}, skills: {}, inventory: [], attacks: [], conditions: [], hp: { current: 38, maximum: 44, temporary: 0 },
    featuresAndTraits: features.map((f) => ({ description: '', origin: { kind: 'class', owner: className, level: 1 }, ...f })), ...more,
  } as unknown as FifthEditionCharacterData;
  queryClient.setQueryData(['feature-origins', CAMPAIGN, originNames(data)], {});
  queryClient.setQueryData(['character-choices', id, ''], []);
  return { id, title, fight: true, props: { ...PROPS, ...props }, character: { id, name, gameSystem: 'FIFTH_EDITION', campaignId: CAMPAIGN, data } as unknown as Character };
}

const member = (id: string, name: string) => ({ role: 'PLAYER', characters: [{ id, name, gameSystem: 'FIFTH_EDITION', tokenImageUrl: null }] });
queryClient.setQueryData(['campaign-roster', CAMPAIGN], { roster: [member('maren', 'Maren'), member('tobin', 'Tobin')] });
queryClient.setQueryDefaults(['campaign-roster', CAMPAIGN], { staleTime: Infinity });

const SYNC: FeatureSync = {
  dryRun: true,
  changes: [
    { index: 0, feature: 'Action Surge', key: 'uses', before: { max: 1 }, after: { max: 2 } },
    { index: 1, feature: 'Second Wind', key: 'effects', before: undefined, after: [] },
    { index: 1, feature: 'Second Wind', key: 'origin', before: undefined, after: {} },
  ],
  unmapped: [{ index: 2, feature: 'A lucky coin', reason: 'none', candidates: [] }],
  otherConflicts: [{ kind: 'save', key: 'wisdom', other: 2, effects: ['Ring of Protection'] }],
};
api.syncFeatures = async (id, dryRun) => (id === 'use-sync' ? { ...SYNC, dryRun } : { dryRun, changes: [], unmapped: [], otherConflicts: [] });

const SURGE = [{ name: 'Action Surge', ...uses(1) }, { name: 'Second Wind', ...uses(1) }];
const life = { classes: [{ name: 'Cleric', level: 6, subclass: 'Life Domain' }] };

/** A state on by the table's effect, as the server sends it. */
const on = (key: string, name: string, remainingRounds = 10, more: object = {}) => ({
  id: `on-${key}`, targetCharacterId: 'use-state', pending: false, concentration: false, canEnd: true, canAccept: false, remainingRounds,
  effect: { name, source: { kind: 'feature', name }, modifiers: [], duration: { rounds: 10 }, inState: { key }, tone: 'beneficial' }, ...more,
}) as unknown as EffectView;

const part: DevPart = {
  effects: [on('rage', 'Rage', 10, { canUndo: true }), on('sacred-weapon', 'Sacred Weapon', 10, { canUndo: true }), on('holy-nimbus', 'Holy Nimbus', 7)],
  cases: [
    own('use-state', 'States that are on: Undo, then End', 'Korga', 'Barbarian', 20, [
      { name: 'Rage', ...uses(3, 1, 'long'), rider: { bonus: 2, when: ['noHeavyArmor'] } }, { name: 'Channel Divinity', ...uses(1, 1) }, { name: 'Holy Nimbus', ...uses(1, 1, 'long') }, { name: 'Countercharm' },
    ], { classes: [{ name: 'Barbarian', level: 5 }, { name: 'Paladin', level: 20, subclass: 'Oath of Devotion' }, { name: 'Bard', level: 6 }], inventory: [{ name: 'Greataxe', quantity: 1, equipped: true }] }),
    own('use-heal', 'Lay on Hands at a table', 'Aldric', 'Paladin', 5, [{ name: 'Lay on Hands', pool: { max: 25, used: 5, recharge: 'long' } }]),
    own('use-turn', 'Channel Divinity: Turn Undead and Preserve Life', 'Ilse', 'Cleric', 6, [
      { name: 'Channel Divinity', ...uses(2, 1) }, { name: 'Channel Divinity: Turn Undead' }, { name: 'Channel Divinity: Preserve Life' },
    ], life),
    own('use-monk', 'A monk: notes, Stillness of Mind, Patient Defense', 'Brann', 'Monk', 7, [
      { name: 'Ki', pool: { max: 7, used: 2, recharge: 'short' } }, { name: 'Slow Fall' }, { name: 'Stillness of Mind' },
    ]),
    own('use-surge', 'Action Surge in a fight', 'Maren', 'Fighter', 5, SURGE),
    own('use-hide', 'Hide, and Fast Hands', 'Vex', 'Rogue', 14, [{ name: 'Cunning Action' }, { name: 'Fast Hands' }, { name: 'Blindsense' }]),
    own('use-rage', 'Raging, the Spells tab (&tab=spells)', 'Korga', 'Barbarian', 5, [{ name: 'Rage', ...uses(3, 1, 'long') }], {
      activeEffects: [{ id: 'r', name: 'Rage', until: 'long' }], spellcasting: { ability: 'charisma', slots: { '1': { total: 2, expended: 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] },
    }),
    own('use-sync', 'Update features: what would change', 'Maren', 'Fighter', 17, [...SURGE, { name: 'A lucky coin', origin: undefined }]),
    own('use-synced', 'Update features: nothing to do', 'Maren', 'Fighter', 5, SURGE),
  ],
};

export default part;
