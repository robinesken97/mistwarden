// Added for Mistwarden on 2026-12-25.
/**
 * Features the server works out at the table, for /dev/sheet:
 * ?only=use-heal,use-turn,use-monk,use-surge,use-hide,use-rage,use-state,use-sync,use-synced. With `&press=` (./menu.ts):
 * - use-heal `Use Lay on Hands` (target and points), use-turn `Use Channel Divinity: Preserve Life` (points for several);
 * - use-monk `Use Stillness of Mind` (the question asked back), `Use Dodge` (two ways, 1 ki);
 * - use-state: a rage that can be taken back (Undo), Sacred Weapon on in Channel Divinity's opened row (`&open=Channel Divinity`), Holy Nimbus with a round gone (End);
 * - use-forms: a feature with three forms, one on (Change), a heal for a spell slot that waits for another shape; use-balm: in that shape; use-maw: weapons that go with a rage; use-mix: one block beside one state, and beside three; use-blocks: points, an order, used up, dice rolled ahead (`&press=Heal Mending Light`); use-ward: a ward with points left (`&tab=effects`);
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
    featuresAndTraits: features.map((f) => ({ description: '', origin: { kind: 'class', owner: className, level: 3 }, ...f })), ...more,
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

/** A form of an invented feature: one of the group is on at a time. */
const form = (name: string, key: string, modifiers: object[]) => ({ name: `Season Form (${name})`, source: { kind: 'feature', name: 'Season Form' }, modifiers,
  state: { key, duration: { rounds: 100 }, action: 'bonus', group: 'form', change: { action: 'bonus', level: 10, class: 'druid' }, light: 10 } });
const FORMS = [
  form('Spring', 'spring', [{ kind: 'attack', attack: { name: 'Blossom Dart', abilities: ['wis'], die: { count: 1, sides: 8 }, damageType: 'radiant', range: 60 }, when: ['state:spring'] }]),
  form('Summer', 'summer', [{ kind: 'bonus', target: 'save.wis', amount: 1, when: ['state:summer'] }]),
  form('Winter', 'winter', [{ kind: 'bonus', target: 'save.con', amount: 1, when: ['state:winter'] }]),
];
const maw = (name: string, key: string, sides: number, damageType: string) => ({ name: `Wild Weapons (${name})`, source: { kind: 'feature', name: 'Wild Weapons' },
  state: { key, duration: { rounds: 10 }, group: 'maw', with: 'rage' }, modifiers: [{ kind: 'attack', attack: { name, abilities: ['str'], die: { count: 1, sides }, damageType }, when: [`state:${key}`] }] });
const BALM = { name: 'Moonlit Balm', effects: [{ name: 'Moonlit Balm', source: { kind: 'feature', name: 'Moonlit Balm' }, duration: { until: 'removed' }, modifiers: [{ kind: 'chosenCost', slot: true, inForm: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 }, action: 'bonus' }] }] };
const SLOTS = { ability: 'wisdom', slots: { '1': { total: 4, expended: 1 }, '2': { total: 3, expended: 0 } }, spells: [{ name: 'Moonbeam', level: 2, prepared: true }] };
const block = (name: string, modifier: object, entry: object = {}) => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [modifier] }], ...entry });
const BLOCKS = [
  { name: 'Inner Well', pool: { max: 5, used: 2, recharge: 'long' } },
  block('Mending Light', { kind: 'chosenCost', from: 'Inner Well', most: 3, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 }, to: 'one', feet: 30, action: 'bonus' }),
  block('Battle Call', { kind: 'allyActs', does: ['attack', 'move'], half: true, feet: 60, action: 'bonus' }, uses(3, 1, 'long')),
  block('Keen Study', { kind: 'showsDefenses', feet: 30 }, uses(2, 2)),
  block('Glimpse Ahead', { kind: 'rollAhead', count: 2, sides: 6, does: 'add', on: ['check'] }, uses(2, 1, 'long')),
];
/** A feature with one block beside its states: one stands at the row's end, three in the opened row. */
const OMENS = [{ kind: 'bonus', target: 'save.con', amount: 1 }, { kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }, { kind: 'sense', sense: 'darkvision', feet: 60 }];
const omen = (names: string[]) => names.map((name, i) => ({ name: name ? `Night Omen (${name})` : 'Star Cloak', source: { kind: 'feature', name: name ? 'Night Omen' : 'Star Cloak' }, modifiers: [{ ...OMENS[i], when: [`state:omen-${name || 'cloak'}`] }], state: { key: `omen-${name || 'cloak'}`, duration: { rounds: 100 }, action: 'bonus', ...(name && { group: 'omen' }) } }));
const mix = (name: string, states: object[]) => { const one = block(name, { kind: 'rollAhead', count: 1, sides: 6, does: 'add', on: ['check'] }, uses(3, 1, 'long')); return { ...one, effects: [...one.effects, ...states] }; };
const WARD = [{ kind: 'absorb', points: 14, stays: true }];

const part: DevPart = {
  effects: [on('spring', 'Season Form (Spring)', 87, { targetCharacterId: 'use-forms' }), on('rage', 'Rage', 9, { id: 'maw-rage', targetCharacterId: 'use-maw' }), on('fangs', 'Wild Weapons (Fangs)', 9, { targetCharacterId: 'use-maw' }),
    { ...on('ward', 'Guardian Light', 10, { targetCharacterId: 'use-ward', remainingRounds: null }), effect: { name: 'Guardian Light', source: { kind: 'feature', name: 'Guardian Light' }, modifiers: WARD, duration: { until: 'long' }, absorbed: 5, tone: 'beneficial' } } as unknown as EffectView,
    on('rage', 'Rage', 10, { canUndo: true }), on('sacred-weapon', 'Sacred Weapon', 10, { canUndo: true }), on('holy-nimbus', 'Holy Nimbus', 7)],
  cases: [
    own('use-state', 'States that are on: Undo, then End', 'Korga', 'Barbarian', 20, [
      { name: 'Rage', ...uses(3, 1, 'long'), rider: { bonus: 2, when: ['noHeavyArmor'] } }, { name: 'Channel Divinity', ...uses(1, 1) }, { name: 'Holy Nimbus', ...uses(1, 1, 'long') }, { name: 'Countercharm' },
    ], { classes: [{ name: 'Barbarian', level: 5 }, { name: 'Paladin', level: 20, subclass: 'Oath of Devotion' }, { name: 'Bard', level: 6 }], inventory: [{ name: 'Greataxe', quantity: 1, equipped: true }] }),
    own('use-forms', 'One feature, several forms, one of them on', 'Linnea', 'Druid', 10, [
      { name: 'Wild Shape', ...uses(2, 1) }, { name: 'Season Form', effects: FORMS },
      BALM,
    ], { spellcasting: SLOTS }),
    own('use-balm', 'A healing for a spell slot in another shape', 'Linnea', 'Druid', 10, [{ name: 'Wild Shape', ...uses(2, 1) }, BALM],
      { spellcasting: SLOTS, hp: { current: 38, maximum: 44, temporary: 0, form: { creatureId: 'bear', name: 'Brown Bear', current: 20, maximum: 34, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own' } } }),
    own('use-blocks', 'Buttons of features: points, an order, used up, dice rolled ahead', 'Linnea', 'Druid', 10, BLOCKS, { aheadDice: [{ id: 'a', sides: 6, value: 4, feature: 'Glimpse Ahead' }, { id: 'b', sides: 6, value: 2, feature: 'Glimpse Ahead' }] }),
    own('use-mix', 'A button of a feature beside one state, and beside three', 'Linnea', 'Druid', 10, [mix('Star Cloak', omen([''])), mix('Night Omen', omen(['Cup', 'Bow', 'Star']))]),
    own('use-maw', 'Weapons that go with a rage', 'Korga', 'Barbarian', 5, [{ name: 'Rage', ...uses(3, 1, 'long') }, { name: 'Wild Weapons', effects: [maw('Fangs', 'fangs', 8, 'piercing'), maw('Claws', 'claws', 6, 'slashing'), maw('Tail', 'tail', 8, 'piercing')] }]),
    own('use-ward', 'A ward with points of its own', 'Ottilie', 'Wizard', 6, [{ name: 'Guardian Light' }]),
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
