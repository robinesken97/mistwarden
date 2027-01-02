// Added for Mistwarden on 2027-01-02.
import { contestWinner, controlDc, shownMind, withStoredLore, type ItemMind } from '../itemLore';

const MIND: ItemMind = { scores: { int: 12, wis: 8, cha: 17 }, voice: 'telepathy', purpose: 'Guard the ford' };

it('shows the fields named and no other', () => {
  expect(shownMind(MIND, ['voice', 'nature'])).toEqual({ voice: 'telepathy' });
  expect(shownMind(MIND, [])).toBeUndefined();
  expect(shownMind(undefined, ['purpose'])).toBeUndefined();
});

it('has a control DC of 12 and its Charisma modifier, 12 where no score is known', () => {
  expect([controlDc(MIND), controlDc({}), controlDc({ scores: { int: 1, wis: 1, cha: 7 } })]).toEqual([15, 12, 10]);
});

it('leaves things as they are on a tie', () => {
  expect([contestWinner(12, 11), contestWinner(11, 12), contestWinner(9, 9)]).toEqual(['item', 'owner', 'tie']);
});

describe('a player\'s save', () => {
  const sword = (more = {}) => ({ name: 'Old sword', libraryItemId: 'a', ...more });

  it('keeps what the row shows, whatever it says of it', () => {
    const before = [{ name: 'Rope' }, sword({ mind: MIND })];
    const kept = [sword({ equipped: true, mind: MIND }), { name: 'Rope' }];
    expect(withStoredLore(before, [sword({ equipped: true }), { name: 'Rope', mind: MIND }])).toEqual(kept);
    expect(withStoredLore(before, [sword({ equipped: true, mind: { voice: 'speech' } }), { name: 'Rope' }])).toEqual(kept);
  });

  it('gives it to the row that had it, of two of one item, and to none of another name', () => {
    const before = [sword(), sword({ mind: MIND })];
    expect(withStoredLore(before, [sword({ mind: MIND }), sword()])).toEqual([sword({ mind: MIND }), sword()]);
    expect(withStoredLore([sword({ mind: MIND })], [{ name: 'New sword', mind: MIND }])).toEqual([{ name: 'New sword' }]);
  });
});
