// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { coinsInWords, coinsOf, costFromCoins, priceForRow, priceInBrief } from '../itemCost';

describe("an item's cost in gold, silver and copper", () => {
  it('reads copper as the coins it makes', () => {
    expect(coinsInWords(520)).toBe('5 gp 2 sp');
    expect(coinsInWords(20)).toBe('2 sp');
    expect(coinsInWords(7)).toBe('7 cp');
    expect(coinsInWords(0)).toBe('0 gp');
    expect(coinsInWords(3_000_000)).toBe('30.000 gp');
  });

  it("gives a Library row the price in its largest whole coin, with a thousands comma", () => {
    expect(priceInBrief(150_000)).toBe('1500 gp');
    expect(priceInBrief(5000)).toBe('50 gp');
    expect(priceInBrief(150)).toBe('15 sp');
    expect(priceInBrief(1)).toBe('1 cp');
    expect(priceInBrief(1005)).toBe('1005 cp');
    expect(priceInBrief(0)).toBe('0 gp');
    expect(priceInBrief(null)).toBe('');
  });

  it('says an amount below 0 with one minus sign before the first coin', () => {
    expect(coinsInWords(-520)).toBe('\u22125 gp 2 sp');
    expect(coinsInWords(-7)).toBe('\u22127 cp');
    expect(priceInBrief(-150)).toBe('\u221215 sp');
    expect(priceInBrief(-3_000_000)).toBe('\u221230.000 gp');
    expect(priceForRow(-5000)).toBe('\u221250 gp');
    expect(priceForRow(-1_250_000)).toBe('\u221212.5k gp');
    expect(priceForRow(-0)).toBe('0 gp');
  });

  it('fills the boxes and reads them back to the same copper, no cost staying none and free staying 0', () => {
    for (const cost of [null, 0, 1, 20, 500, 5050, 123_456]) expect(costFromCoins(coinsOf(cost))).toBe(cost);
    expect(coinsOf(520)).toEqual({ gp: '5', sp: '2', cp: '' });
  });

  it('takes empty boxes as none of that coin and refuses anything but whole pieces', () => {
    expect(costFromCoins({ gp: '', sp: '15', cp: '' })).toBe(150);
    expect(costFromCoins({ gp: ' ', sp: '', cp: '' })).toBeNull();
    for (const bad of ['1.5', '-1', 'x', '1e3']) expect(costFromCoins({ gp: bad, sp: '', cp: '' })).toBe('invalid');
  });
});

describe("a Library row's price slot", () => {
  it('is full below 1000 gp, thousands with k from there (two decimals below 10k, one above), millions with M from 1,000,000 gp', () => {
    expect(priceForRow(400_000)).toBe('4k gp');
    expect(priceForRow(99_900)).toBe('999 gp');
    expect(priceForRow(99_950)).toBe('9995 sp');
    expect(priceForRow(100_000)).toBe('1k gp');
    expect(priceForRow(125_000)).toBe('1.25k gp');
    expect(priceForRow(150_000)).toBe('1.5k gp');
    expect(priceForRow(999_900)).toBe('10k gp');
    expect(priceForRow(1_000_000)).toBe('10k gp');
    expect(priceForRow(1_250_000)).toBe('12.5k gp');
    expect(priceForRow(16_000_000)).toBe('160k gp');
    expect(priceForRow(99_996_000)).toBe('1M gp');
    expect(priceForRow(100_000_000)).toBe('1M gp');
    expect(priceForRow(150_000_000)).toBe('1.5M gp');
  });

  it('keeps the small coins as the data gives them, and leaves no cost empty', () => {
    expect(priceForRow(150)).toBe('15 sp');
    expect(priceForRow(5)).toBe('5 cp');
    expect(priceForRow(0)).toBe('0 gp');
    expect(priceForRow(null)).toBe('');
  });
});
