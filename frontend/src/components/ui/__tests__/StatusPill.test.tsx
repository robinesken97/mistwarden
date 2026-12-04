// Added for Mistwarden on 2026-12-04.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CircleCheck } from 'lucide-react';
import StatusPill from '../StatusPill';

it('says its state in words with a decorative icon before them', () => {
  render(<StatusPill tone="accent" icon={CircleCheck}>Active</StatusPill>);
  const pill = screen.getByText('Active');
  expect(pill.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  expect(pill.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

it('is the scene card’s 20-px pill with 12-px text in every tone', () => {
  const tones = { accent: 'bg-brand', info: 'ring-info-ink', brand: 'ring-brand-ink', muted: 'ring-ink-muted', danger: 'ring-danger-ink' } as const;
  for (const [tone, mark] of Object.entries(tones) as Array<[keyof typeof tones, string]>) {
    const { unmount } = render(<StatusPill tone={tone}>{tone}</StatusPill>);
    const classes = screen.getByText(tone).className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['h-5', 'text-xs', 'rounded-full', mark]));
    unmount();
  }
});
