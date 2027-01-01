// Added for Mistwarden on 2027-01-01.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import EditorSections from '../EditorSections';

const noop = () => {};
const show = (count: number, touch: boolean) => {
  vi.stubGlobal('matchMedia', () => ({ matches: touch, addEventListener: noop, removeEventListener: noop }));
  const sections = Array.from({ length: count }, (_, i) => [`s${i}`, `Section ${i}`] as [string, string]);
  render(<EditorSections label="Section" value="s0" sections={sections} onChange={noop}><div /></EditorSections>);
};

describe('EditorSections', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([[8, true, 0], [8, false, 8], [4, true, 4]])('%i sections, touch %s: %i segments, else a select', (count, touch, radios) => {
    show(count, touch);
    expect(screen.queryAllByRole('radio')).toHaveLength(radios);
    expect(screen.queryAllByRole('combobox', { name: 'Section' })).toHaveLength(radios ? 0 : 1);
  });
});
