// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { coinExchange, exchangeCoins } from './sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems';

describe('changing coins', () => {
  it('goes by the SRD rates and pays only for whole coins', () => {
    expect(coinExchange('gp', 'sp', 3)).toEqual({ given: 3, got: 30 });
    expect(coinExchange('sp', 'gp', 25)).toEqual({ given: 20, got: 2 });
    expect(coinExchange('ep', 'gp', 3)).toEqual({ given: 2, got: 1 });
    expect(coinExchange('pp', 'ep', 1)).toEqual({ given: 1, got: 20 });
    expect(coinExchange('cp', 'pp', 999)).toEqual({ given: 0, got: 0 });
  });

  it('moves the coins, and refuses what is not held or buys nothing', () => {
    const sheet = { currency: { cp: 0, sp: 25, ep: 0, gp: 1, pp: 0 } } as unknown as FifthEditionCharacterData;
    expect(exchangeCoins(sheet, 'sp', 'gp', 25).currency).toEqual({ cp: 0, sp: 5, ep: 0, gp: 3, pp: 0 });
    expect(() => exchangeCoins(sheet, 'gp', 'sp', 2)).toThrow('Not enough coins.');
    expect(() => exchangeCoins(sheet, 'sp', 'gp', 9)).toThrow('no whole coin');
  });
});
