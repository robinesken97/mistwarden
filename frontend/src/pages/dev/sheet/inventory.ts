// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S3 for /dev/sheet (./part.ts): the inventory sketch's Aldric. */

import type { FifthEditionInventoryItem } from '@/types/game-systems';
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
  { name: 'Potion of Healing', kind: 'potion', quantity: 2, weight: 0.5, useRoll: '2d4+2', consumable: true },
  {
    name: 'Wand of Magic Missiles', kind: 'wand', weight: 1, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force',
    charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' }, notes: 'A charge casts Magic Missile, three charges cast it at 3rd level.',
  },
  { name: 'Greatsword', kind: 'weapon', weight: 6, equippable: true },
  { name: 'Explorer’s pack', kind: 'gear', weight: 59, quantity: 1 },
];

const attacks = [{ name: 'Longsword', damageRoll: '1d8+4', attackBonus: 7, damageType: 'slashing', range: 5 }];

const part: DevPart = { data: { inventory, attacks, currency: { pp: 0, gp: 15, ep: 0, sp: 8, cp: 4 } } };

export default part;
