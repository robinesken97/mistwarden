// Added for Mistwarden on 2026-12-25.
/** Where page one's proficiencies stand: under the attacks unless that takes more of the page than a row of their own. */
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useBeside } from '../print/PrintFeatures';

function Page() {
  const { probe, beside } = useBeside({ skills: 's', combat: 'c', extra: 'e' });
  return <>{probe}<p>{beside ? 'beside' : 'under'}</p></>;
}

afterEach(() => vi.restoreAllMocks());

it.each([
  ['a little taller than the skills', { skills: 300, combat: 250, extra: 70, wide: 60 }, 'beside'],
  ['many attacks, the text as short either way', { skills: 300, combat: 400, extra: 60, wide: 60 }, 'beside'],
  ['many attacks, the text wraps in the column', { skills: 300, combat: 400, extra: 120, wide: 60 }, 'under'],
])('%s', (_name, heights: Record<string, number>, where) => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return heights[this.dataset.probe ?? ''] ?? 0; });
  render(<Page />);
  expect(screen.getByText(where)).toBeInTheDocument();
});
