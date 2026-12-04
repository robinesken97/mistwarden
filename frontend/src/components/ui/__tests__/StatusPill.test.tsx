// Added for Mistwarden on 2026-12-04.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Eye } from 'lucide-react';
import StatusPill from '../StatusPill';

it('says its state in words with a decorative icon before them', () => {
  render(<StatusPill tone="accent" icon={Eye}>Shown to everyone</StatusPill>);
  const pill = screen.getByText('Shown to everyone');
  expect(pill.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  expect(pill.firstElementChild?.tagName.toLowerCase()).toBe('svg');
});

it('is 12-px text in each tone, never the 10-px badge size', () => {
  for (const [tone, ink] of [['muted', 'text-ink-secondary'], ['accent', 'text-accent-ink'], ['danger', 'text-danger-ink']] as const) {
    const { unmount } = render(<StatusPill tone={tone}>{tone}</StatusPill>);
    const classes = screen.getByText(tone).className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['text-xs', 'rounded-full', ink]));
    expect(classes).not.toContain('text-[10px]');
    unmount();
  }
});
