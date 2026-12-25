import { beforeEach, describe, expect, it } from 'vitest';
import { fitCards, openCard, useStatBlockCards, type StatCard } from '../statCardSlots';

const ids = (cards: StatCard[]) => cards.map((c) => `${c.tokenId}${c.pinned ? '*' : ''}`);
const pin = (cards: StatCard[], id: string) => cards.map((c) => (c.tokenId === id ? { ...c, pinned: true } : c));

describe('openCard', () => {
  it('fills free slots left to right, and opens a block that is open already no second time', () => {
    let cards = openCard([], 'wolf', 2);
    cards = openCard(cards, 'skeleton', 2);
    expect(ids(cards)).toEqual(['wolf', 'skeleton']);
    expect(openCard(cards, 'wolf', 2)).toBe(cards);
  });

  it('replaces the unpinned card in its place', () => {
    const cards = pin(openCard(openCard([], 'wolf', 2), 'skeleton', 2), 'wolf');
    expect(ids(openCard(cards, 'scout', 2))).toEqual(['wolf*', 'scout']);
    const other = pin(openCard(openCard([], 'wolf', 2), 'skeleton', 2), 'skeleton');
    expect(ids(openCard(other, 'scout', 2))).toEqual(['scout', 'skeleton*']);
  });

  it('replaces the older card when both are pinned', () => {
    const cards = pin(pin(openCard(openCard([], 'wolf', 2), 'skeleton', 2), 'wolf'), 'skeleton');
    expect(ids(openCard(cards, 'scout', 2))).toEqual(['scout', 'skeleton*']);
  });

  it('with one slot, replaces the card, pinned or not', () => {
    expect(ids(openCard(pin(openCard([], 'wolf', 1), 'wolf'), 'scout', 1))).toEqual(['scout']);
  });
});

describe('fitCards', () => {
  it('closes the unpinned card first, else the older', () => {
    const cards = pin(openCard(openCard([], 'wolf', 2), 'skeleton', 2), 'wolf');
    expect(ids(fitCards(cards, 1))).toEqual(['wolf*']);
    const both = pin(cards, 'skeleton');
    expect(ids(fitCards(both, 1))).toEqual(['skeleton*']);
    expect(fitCards(both, 2)).toBe(both);
  });
});

describe('useStatBlockCards', () => {
  beforeEach(() => useStatBlockCards.setState({ cards: [], slots: 1 }));

  it('opens into the slots it has, and fits the cards as they shrink', () => {
    const s = useStatBlockCards.getState();
    s.setSlots(2);
    s.open('wolf');
    s.open('skeleton');
    s.togglePin('skeleton');
    expect(ids(useStatBlockCards.getState().cards)).toEqual(['wolf', 'skeleton*']);
    s.setSlots(1);
    expect(ids(useStatBlockCards.getState().cards)).toEqual(['skeleton*']);
    s.close('skeleton');
    expect(useStatBlockCards.getState().cards).toEqual([]);
  });
});

describe('the head of the token pressed on a phone', () => {
  beforeEach(() => useStatBlockCards.setState({ cards: [], slots: 1, head: null }));

  it('takes the place of the last one and of an open block, and gives way to a block', () => {
    const { open, showHead } = useStatBlockCards.getState();
    open('wolf');
    showHead('scout');
    expect(useStatBlockCards.getState()).toMatchObject({ head: 'scout', cards: [] });
    showHead('skeleton');
    expect(useStatBlockCards.getState().head).toBe('skeleton');
    open('skeleton');
    expect(useStatBlockCards.getState().head).toBeNull();
    expect(ids(useStatBlockCards.getState().cards)).toEqual(['skeleton']);
  });

  it('goes without one, and leaves an open block', () => {
    useStatBlockCards.getState().open('wolf');
    useStatBlockCards.getState().showHead(null);
    expect(ids(useStatBlockCards.getState().cards)).toEqual(['wolf']);
  });
});
