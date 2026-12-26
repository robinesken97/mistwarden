import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { facts, since } from '../rowParts';
import { classFacts } from '@/components/character/characterFacts';

const NOW = new Date('2026-06-30T12:00:00Z').getTime();
const before = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

describe('since', () => {
  it.each([
    [0, 'Updated today'], [1, 'Updated yesterday'], [3, 'Updated 3 days ago'], [7, 'Updated 1 week ago'],
    [20, 'Updated 2 weeks ago'], [62, 'Updated 2 months ago'], [740, 'Updated 2 years ago'],
  ])('%i days ago reads "%s"', (days, words) => {
    expect(since('Updated', before(days), NOW)).toBe(words);
  });
});

describe('a character row line', () => {
  it('names each class with its level, and leaves no gap where the sheet names none', () => {
    const { container } = render(facts(...classFacts([{ name: 'Fighter', level: 3 }, { name: 'Rogue', level: 2 }]), 'x'));
    expect(container.textContent).toContain('Fighter\u00a03');
    expect(container.textContent).toContain('Rogue\u00a02');
    expect(container.firstChild!.childNodes).toHaveLength(3);
    expect(classFacts(undefined)).toEqual([]);
    expect(render(facts(false, undefined, 'x')).container.firstChild!.childNodes).toHaveLength(1);
  });
});
