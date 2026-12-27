/** Folded, two columns become one: the cells that stay stand by their row, with or without the animation. */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Ruler } from 'lucide-react';
import { MapRail, RailCell } from '../map/MapRail';

const cell = (label: string) => <RailCell key={label} label={label} icon={Ruler} pressed onClick={() => {}} />;

describe('MapRail folded from two columns', () => {
  it('gives each cell its row, before anything has moved', () => {
    render(<MapRail folded twoColumns onFold={() => {}} tools={[cell('A'), cell('B')]} gm={[cell('C')]} view={[cell('D')]} />);
    const row = (name: string) => screen.getByRole('button', { name }).closest<HTMLElement>('[data-rail-item="cell"]')!.style.getPropertyValue('--fold-order');
    expect(['A', 'B', 'C', 'D'].map(row)).toEqual(['0', '1', '0', '1']);
  });
});
