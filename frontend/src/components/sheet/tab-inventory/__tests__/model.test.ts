// Added for Mistwarden on 2026-12-23.
import { describe, expect, it } from 'vitest';
import type { FifthEditionInventoryItem as Item } from '@/types/game-systems';
import { footKinds, groupRows, quantityInRow, rowParts, spotsOf } from '../model';

const inventory: Item[] = [
  { name: 'Longsword', weight: 3, equippable: true, equipped: true },
  { name: 'Shield', weight: 6, equippable: true, equipped: true },
  { name: 'Ring of Jumping', requiresAttunement: true, attuned: true },
  { name: 'Javelin', quantity: 5, weight: 2 },
];
const linked = [null, null, null, null];
const texts = (parts: ReturnType<typeof rowParts>) => parts.map((part) => part.text);

describe('inventory model', () => {
  it('puts hands first, attuned in its own group and the rest under Carried', () => {
    expect(groupRows(inventory)).toEqual({ held: [0, 1], attuned: [2], carried: [3] });
  });

  it('names a row\'s hand, and its weight only where weight matters', () => {
    expect(texts(rowParts('held', inventory, 1, null, { showWeight: true, open: false }))).toEqual(['Off hand', '+2 AC', '6 lb']);
    expect(texts(rowParts('held', inventory, 0, null, { showWeight: false, open: false }))).toEqual(['Main hand']);
    expect(texts(rowParts('carried', inventory, 3, null, { showWeight: true, open: false }))).toContain('10 lb');
  });

  it('says a weapon held once in each hand is in both', () => {
    const daggers: Item[] = [{ name: 'Dagger', quantity: 2, equipped: true, hand: 'each' }];
    expect(texts(rowParts('held', daggers, 0, null, { showWeight: false, open: false }))).toContain('Each hand');
  });

  it('keeps a charged item\'s weight on its line when opened, since its facts are its charges', () => {
    const wand: Item[] = [{ name: 'Wand', weight: 1, charges: { max: 7, used: 0, recharge: 'dawn' } }];
    expect(texts(rowParts('carried', wand, 0, null, { showWeight: true, open: true }))).toEqual(['1 lb']);
    expect(texts(rowParts('carried', inventory, 3, null, { showWeight: true, open: true }))).not.toContain('10 lb');
  });

  it('gives the row a quantity where there is more than one', () => {
    expect(quantityInRow(inventory[3], null, [])).toBe(true);
    expect(quantityInRow(inventory[2], null, [])).toBe(false);
  });

  it('offers the places a row can go to, the current one chosen', () => {
    const { spots, current } = spotsOf(inventory, 1, linked, []);
    expect(current).toBe('off');
    expect(spots.map((spot) => spot.label)).toContain('Not held');
    expect(footKinds(spots, inventory).length).toBeGreaterThan(0);
  });
});
