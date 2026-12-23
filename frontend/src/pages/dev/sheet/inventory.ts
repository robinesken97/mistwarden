// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S3 for /dev/sheet (./part.ts): the inventory sketch's Aldric. */

import type { Character } from '@/types';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { equipFootOf } from '@/utils/equipChange';
import { EQUIP_RULE_DEFAULTS, type EquipChange } from '@/utils/rules/equipCosts';
import { DEV_LIVE } from './live';
import type { DevPart } from './part';

// `kind` is what a linked library item would say: it picks the row's symbol.
const inventory: Array<FifthEditionInventoryItem & { kind: string }> = [
  { name: 'Longsword', kind: 'weapon', weight: 3, equippable: true, equipped: true },
  { name: 'Shield', kind: 'shield', weight: 6, equippable: true, equipped: true },
  { name: 'Chain mail', kind: 'armor', weight: 55, equippable: true, equipped: true },
  { name: 'Leather armor', kind: 'armor', weight: 10, equippable: true, equipped: true },
  { name: 'Holy symbol', kind: 'wondrous', weight: 1, equippable: true, equipped: true },
  { name: 'Ring of Jumping', kind: 'ring', requiresAttunement: true, attuned: true, equipped: true, rarity: 'uncommon', notes: 'While wearing this ring, you can cast the jump spell from it as a bonus action at will, but can target only yourself when you do so.' },
  { name: 'Javelin', kind: 'weapon', quantity: 5, weight: 2 },
  { name: 'Potion of Healing', kind: 'potion', quantity: 2, weight: 0.5, useRoll: '2d4+2', consumable: true, heals: true },
  {
    name: 'Wand of Magic Missiles', kind: 'wand', weight: 1, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force',
    charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' }, notes: 'A charge casts Magic Missile, three charges cast it at 3rd level.',
  },
  { name: 'Greatsword', kind: 'weapon', weight: 6, equippable: true, properties: ['two-handed'] },
  { name: 'Explorer’s pack', kind: 'gear', weight: 59, quantity: 1 },
];

const attacks = [{ name: 'Longsword', damageRoll: '1d8+4', attackBonus: 7, damageType: 'slashing', range: 5 }];

const currency = { pp: 0, gp: 15, ep: 0, sp: 8, cp: 4 };
// A full pack with long names (?only=pack).
const pack = Array.from({ length: 24 }, (_, i) => ({ ...inventory[i % inventory.length], equipped: false, attuned: false }));
pack.unshift({ name: 'Adamantine Chain Mail of the Unyielding Northern Watch', kind: 'armor', weight: 55, quantity: 12, value: 120000 } as (typeof pack)[number]);

const part: DevPart = {
  data: { inventory, attacks, currency },
  cases: [{
    // The sketch's third frame: in a fight, Suggest asks before the Shield comes off (?only=conflict).
    id: 'conflict',
    title: 'An equip conflict in a fight',
    character: { id: 'c-conflict', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { characterName: 'Aldric', inventory, currency } } as unknown as Character,
    props: {
      live: {
        ...DEV_LIVE,
        equipSlots: 'suggest',
        equipFoot: (changes: readonly EquipChange[]) => equipFootOf(EQUIP_RULE_DEFAULTS, changes, 0),
        pickEquipment: () => {},
      },
    },
  }, {
    id: 'pack',
    title: 'A full pack',
    character: { id: 'c-pack', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data: { characterName: 'Aldric', inventory: pack, currency: { ...currency, gp: 98765, ep: 12 } } } as unknown as Character,
  }],
};

export default part;
