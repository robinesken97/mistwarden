// Added for Mistwarden on 2026-12-25: Readability by theme and layout, and one level of group heads.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ThemePicker, { DEFAULT_CUSTOM_COLORS, type ThemePickerColors } from '../ThemePicker';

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

describe('custom colours', () => {
  const custom = (colors: ThemePickerColors, onChange = vi.fn()) => {
    render(<ThemePicker themeId="custom" fontId="mistwarden" customColors={colors} onChange={onChange} />);
    return onChange;
  };

  it('works from the primary colour alone, light or dark as chosen', async () => {
    const onChange = custom(DEFAULT_CUSTOM_COLORS);
    expect(screen.getAllByText('Automatic')).toHaveLength(3);
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onChange.mock.calls[0]![0].customColors).toEqual({ ...DEFAULT_CUSTOM_COLORS, scheme: 'dark' });
  });

  it('takes a picked colour back to automatic, and asks for no light or dark while a background decides it', async () => {
    const onChange = custom({ primary: '#1F8A86', background: '#808080' });
    expect(screen.queryByRole('radio', { name: 'Dark' })).not.toBeInTheDocument();
    expect(screen.getByText('Adjusted to stay readable: Background.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Automatic background color' }));
    expect(onChange.mock.calls[0]![0].customColors).toEqual({ primary: '#1F8A86' });
  });
});
