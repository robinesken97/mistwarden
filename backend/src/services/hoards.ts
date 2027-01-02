// Added for Mistwarden on 2027-01-02.
/**
 * A hoard rolled by challenge rating, on tables of our own: coins, gems and art objects with a value, and magic items by rarity,
 * each picked from the items this campaign's DM has in the library. The roll is only answered to the DM. What they keep of it
 * goes to the characters as any loot does (services/loot.ts giveLoot takes these items as they are).
 *
 * Left out of the pick: a family of items ("+1, +2, or +3 Shield"), which needs a choice, and a cursed item, which the DM gives
 * by itself (loot.ts refuses it).
 */

import { rollDice } from '../utils/dice-parser';
import type { Coin } from '../validators/randomTables';
import { campaignItems, listedItems } from './itemLinks';
import { srdCurse } from './srdCurses';

type Rarity = 'common' | 'uncommon' | 'rare' | 'very rare' | 'legendary';

interface Band {
  /** The highest challenge rating it is for. */
  upTo: number;
  coins: ReadonlyArray<{ coin: Coin; dice: string; times: number }>;
  /** How many valuables, and what one is worth, each worth as likely as the other. */
  valuables: { count: string; worth: readonly number[] };
  /** How many magic items, and how many chances in a hundred each rarity has. */
  magic: { count: string; of: ReadonlyArray<readonly [Rarity, number]> };
}

export const BANDS: readonly Band[] = [
  { upTo: 3, coins: [{ coin: 'cp', dice: '5d6', times: 40 }, { coin: 'sp', dice: '4d6', times: 20 }, { coin: 'gp', dice: '3d6', times: 5 }], valuables: { count: '1d6', worth: [10, 25] }, magic: { count: '1d2', of: [['common', 55], ['uncommon', 45]] } },
  { upTo: 8, coins: [{ coin: 'sp', dice: '4d6', times: 100 }, { coin: 'gp', dice: '4d6', times: 50 }, { coin: 'pp', dice: '1d6', times: 10 }], valuables: { count: '2d4', worth: [25, 50, 100] }, magic: { count: '1d3', of: [['common', 15], ['uncommon', 60], ['rare', 25]] } },
  { upTo: 13, coins: [{ coin: 'gp', dice: '5d6', times: 150 }, { coin: 'pp', dice: '2d6', times: 40 }], valuables: { count: '2d6', worth: [100, 250, 500] }, magic: { count: '1d4', of: [['uncommon', 45], ['rare', 42], ['very rare', 13]] } },
  { upTo: 19, coins: [{ coin: 'gp', dice: '8d6', times: 300 }, { coin: 'pp', dice: '4d6', times: 100 }], valuables: { count: '2d6', worth: [250, 500, 1000] }, magic: { count: '1d4+1', of: [['uncommon', 15], ['rare', 45], ['very rare', 30], ['legendary', 10]] } },
  { upTo: 30, coins: [{ coin: 'gp', dice: '10d6', times: 500 }, { coin: 'pp', dice: '6d6', times: 250 }], valuables: { count: '3d6', worth: [500, 1000, 2500] }, magic: { count: '1d6+1', of: [['rare', 30], ['very rare', 45], ['legendary', 25]] } },
];

/** Gems and art objects by what one is worth in gold pieces. */
export const VALUABLES: Readonly<Record<number, { gem: readonly string[]; art: readonly string[] }>> = {
  10: { gem: ['Banded agate', 'Milky quartz', 'River-worn jasper', 'Blue glass bead from a lost city'], art: ['Carved bone comb', 'Pewter drinking cup', 'Painted wooden mask'] },
  25: { gem: ['Polished carnelian', 'Rose quartz', 'Moss agate', 'Hematite seal stone'], art: ['Small silver bell', 'Embroidered altar cloth', 'Copper brooch shaped like a beetle'] },
  50: { gem: ['Smoky citrine', 'Moonstone', 'Onyx cabochon', 'Green chrysoprase'], art: ['Silver hand mirror', 'Set of ivory game pieces', 'Book of hours with painted margins'] },
  100: { gem: ['Amber with a trapped wasp', 'Red garnet', 'Pale amethyst', 'String of river pearls'], art: ['Silver ewer with a heron for a handle', 'Woven wall hanging of a hunt', 'Gold ring set with jet'] },
  250: { gem: ['Deep red spinel', 'Sea-green tourmaline', 'Golden topaz', 'Large white pearl'], art: ['Gilded music box', 'Ceremonial dagger with a pearl grip', 'Bronze crown of a forgotten king'] },
  500: { gem: ['Peacock opal', 'Violet sapphire', 'Star garnet', 'Clear aquamarine'], art: ['Gold chalice with a ring of rubies', 'Jade statuette of a seated lion', 'Portrait in a gem-set frame'] },
  1000: { gem: ['Cornflower-blue sapphire', 'Green emerald', 'Fire opal', 'Black pearl'], art: ['Gold circlet with four opals', 'Silver-strung harp inlaid with ebony', 'Jeweled reliquary'] },
  2500: { gem: ['Flawless ruby', 'Blue-white diamond', 'Rose diamond', 'Twin-star sapphire'], art: ['Golden funeral mask', 'Crown of woven platinum', 'Clockwork songbird of gold'] },
};

export interface HoardItem {
  kind: 'gem' | 'art' | 'magic';
  name: string;
  quantity: number;
  /** In gold pieces, of a gem or an art object. */
  value?: number;
  /** Of a magic item: the library's. */
  itemId?: string;
  rarity?: string;
}
export interface Hoard {
  challengeRating: number;
  coins: Partial<Record<Coin, number>>;
  items: HoardItem[];
  /** Magic items that came up and the library has none of, by rarity. */
  missing: Array<{ rarity: string; count: number }>;
}

/** Roll one. `random`: from 0 to below 1, for the picks; the dice are the app's own. */
export async function rollHoard(campaignId: string, userId: string, challengeRating: number, random: () => number = Math.random): Promise<Hoard> {
  const band = BANDS.find((b) => challengeRating <= b.upTo) ?? BANDS[BANDS.length - 1];
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const coins = Object.fromEntries(band.coins.map(({ coin, dice, times }) => [coin, rollDice(dice).total * times]));
  const items = new Map<string, HoardItem>();
  const add = (item: Omit<HoardItem, 'quantity'>): void => {
    const key = item.itemId ?? item.name;
    items.set(key, { ...item, quantity: (items.get(key)?.quantity ?? 0) + 1 });
  };
  for (let i = rollDice(band.valuables.count).total; i > 0; i--) {
    const value = pick(band.valuables.worth);
    const kind = pick(['gem', 'art'] as const);
    add({ kind, name: pick(VALUABLES[value][kind]), value });
  }
  const library = listedItems(await campaignItems(campaignId, { userId, isGm: true }, true)).filter((i) => !srdCurse(i.name));
  const missing = new Map<string, number>();
  for (let i = rollDice(band.magic.count).total; i > 0; i--) {
    let chance = Math.floor(random() * 100);
    const rarity = (band.magic.of.find(([, share]) => (chance -= share) < 0) ?? band.magic.of[0])[0];
    const fits = library.filter((item) => item.rarity?.trim().toLowerCase() === rarity);
    if (fits.length === 0) missing.set(rarity, (missing.get(rarity) ?? 0) + 1);
    else {
      const { id, name } = pick(fits);
      add({ kind: 'magic', name, itemId: id, rarity });
    }
  }
  return { challengeRating, coins, items: [...items.values()], missing: [...missing].map(([rarity, count]) => ({ rarity, count })) };
}
