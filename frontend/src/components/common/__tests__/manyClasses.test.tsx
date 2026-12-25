import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { classFacts } from '@/components/character/characterFacts';
import { CheckRow } from '@/components/character/RadioRow';
import { facts } from '../rowParts';

const many = classFacts([{ name: 'Fighter', level: 3 }, { name: 'Rogue', level: 2 }, { name: 'Wizard', level: 1 }]);

describe('the short class line in a row', () => {
  it('lies above the row\'s covering control, 44 px on touch, and a press on it says the names without choosing the row', () => {
    const change = vi.fn();
    render(<CheckRow checked={false} onChange={change} title="Aldo" line={facts(...many)} />);
    const names = screen.getByText('Fighter 3, Rogue 2, Wizard 1');
    const lifted = names.parentElement!;
    expect(lifted.className).toContain('z-10');
    expect(lifted.className).toContain('pointer-coarse:before:-inset-y-[1.0625rem]');
    fireEvent.click(names);
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByRole('tooltip').textContent).toContain('Wizard 1');
  });
});
