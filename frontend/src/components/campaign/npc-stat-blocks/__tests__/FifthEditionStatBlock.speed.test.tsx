import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import FifthEditionStatBlock from '../FifthEditionStatBlock';
import type { NpcStatBlock } from '@/types';

const show = (speed: string) => render(<FifthEditionStatBlock statBlock={{ speed, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } } as NpcStatBlock} tokenName="Skarn" />);
const text = (speed: string) => show(speed).container.querySelector('[data-fact="Speed"] dd')!.textContent;

describe('a printed speed in the stat block', () => {
  it.each([
    '30 ft. (40 ft. in wolf form)',
    '30 ft. (40 ft., climb 30 ft. in bear or hybrid form)',
    '40 ft. in tiger form, swim 30 ft.',
  ])('keeps all of "%s"', (speed) => expect(text(speed)).toBe(speed));

  it('keeps 0 ft. and hover among the parts', () => {
    const value = text('0 ft., fly 50 ft. (hover)');
    expect(value).toContain('0 ft.');
    expect(value).toContain('Fly 50 ft. (hover)');
  });
});
