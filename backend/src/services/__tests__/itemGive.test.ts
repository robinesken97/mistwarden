/** Giving more of an item that a row holds already. */
import { addPlanned } from '../itemGive';

const planned = { row: { name: 'Spell Scroll', quantity: 1 }, root: 'scroll', bonus: 0, baseRoot: null } as unknown as Parameters<typeof addPlanned>[1];
const held = { name: 'Spell Scroll', quantity: 1, libraryItemId: 'scroll' };

describe('addPlanned', () => {
  it('adds to the row that holds it, but not to a scroll with a spell picked', () => {
    const plain = [{ ...held }];
    addPlanned(plain, planned, 1);
    expect(plain).toEqual([{ ...held, quantity: 2 }]);

    const filled = [{ ...held, scroll: { spell: 'Fireball' } }];
    addPlanned(filled, planned, 1);
    expect(filled).toEqual([{ ...held, scroll: { spell: 'Fireball' } }, planned.row]);
  });
});
