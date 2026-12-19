// Added for Mistwarden on 2026-12-18.
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { UpcastLine } from '../components/SpellcastingBlock';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';

describe('UpcastLine (Robin 18.12.: the damage type is its symbol, not its word)', () => {
  it.each(DAMAGE_TYPES)('draws %s as its symbol with the name as a label, the word is gone', (type) => {
    const { container } = render(<UpcastLine words={`+1d6 ${type} per level above 3rd`} />);
    expect(screen.getByRole('img', { name: new RegExp(`^${type}$`, 'i') })).toBeTruthy();
    expect(container.textContent).toBe('Upcast: +1d6  per level above 3rd');
  });
  it('keeps healing and other text as words', () => {
    expect(render(<UpcastLine words="+1d8 healing per level above 1st" />).container.textContent).toBe('Upcast: +1d8 healing per level above 1st');
    expect(render(<UpcastLine words="no extra effect" />).container.textContent).toBe('Upcast: no extra effect');
  });
});
