// Added for Mistwarden on 2026-12-25: Readability by theme and layout, and one level of group heads.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ThemePicker, { DEFAULT_CUSTOM_COLORS } from '../ThemePicker';

const picker = (themeId: string, actions?: React.ReactNode) => (
  <ThemePicker themeId={themeId} fontId="mistwarden" customColors={DEFAULT_CUSTOM_COLORS} onChange={() => {}} actions={actions} />
);
const heads = () => screen.getAllByRole('heading').map((h) => h.textContent);

describe('ThemePicker', () => {
  it('shows Readability for a preset only beside the page\'s buttons', () => {
    const { rerender } = render(picker('mistwarden'));
    expect(heads()).toEqual(['Color theme', 'Font']);
    rerender(picker('custom'));
    expect(heads()).toEqual(['Color theme', 'Custom colors', 'Readability', 'Font']);
    rerender(picker('mistwarden', <button type="button">Save</button>));
    expect(heads()).toEqual(['Color theme', 'Font', 'Readability']);
    expect(screen.getAllByRole('img', { name: 'Readable' })).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });
});
