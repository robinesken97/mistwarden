// Added for Mistwarden on 2026-12-18.
/** Review r12: the concentration hint's "DC 15" and its ability are two words to a reader. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConcentrationHint } from '../components/LivePanels';

describe('the concentration hint before the roll', () => {
  it('reads "DC 15 CON save." with a real space between the DC and the ability', () => {
    const live = { concentrationMode: 'manual', rollConSave: vi.fn(), endConcentration: vi.fn(), dismissConcentrationCheck: vi.fn() } as never;
    render(<ConcentrationHint check={{ dc: 15, damage: 30, spell: 'Bless' }} live={live} holding />);
    const line = screen.getByText(/^DC 15/).parentElement!;
    expect(line.querySelector('svg[aria-label="Save"]')).not.toBeNull();
    expect(line.textContent).toBe('DC 15 CON save.');
  });
});
