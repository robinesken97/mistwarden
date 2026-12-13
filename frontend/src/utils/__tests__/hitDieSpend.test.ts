import { describe, expect, it } from 'vitest';
import { hitDieSpendAtTable } from '../hitDice';

describe('hitDieSpendAtTable', () => {
  it('asks the server to roll and heal, filed as the table roll would be', () => {
    expect(hitDieSpendAtTable('c1', 2, { characterName: 'Someone hooded', tokenId: 't1', mapId: 'm1', secret: true }))
      .toEqual({ characterId: 'c1', index: 2, heal: true, roll: { characterName: 'Someone hooded', tokenId: 't1', mapId: 'm1', secret: true } });
  });

  it('leaves out what is not given', () => {
    expect(hitDieSpendAtTable('c1', 0)).toEqual({ characterId: 'c1', index: 0, heal: true });
    expect(hitDieSpendAtTable('c1', 0, { characterName: undefined })).toEqual({ characterId: 'c1', index: 0, heal: true });
  });
});
