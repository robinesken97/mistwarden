// Added for Mistwarden on 2027-01-01.
/** A long editor's sections: segments, or with `compact` one select where they do not fit a phone or a finger. */
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import EditorSections from '../EditorSections';

const noop = () => {};
const show = (count: number, touch: boolean, compact: boolean) => {
  vi.stubGlobal('matchMedia', () => ({ matches: touch, addEventListener: noop, removeEventListener: noop }));
  const sections = Array.from({ length: count }, (_, i) => [`s${i}`, `Section ${i}`] as const);
  render(<EditorSections label="Section" value="s0" sections={sections} onChange={noop} compact={compact}><div /></EditorSections>);
};
afterEach(() => vi.unstubAllGlobals());

it.each([[8, true, true, 0], [8, false, true, 8], [4, true, true, 4], [8, true, false, 8]])('%i sections, touch %s, compact %s: %i segments, else a select', (count, touch, compact, radios) => {
  show(count, touch, compact);
  expect(screen.queryAllByRole('radio')).toHaveLength(radios);
  expect(screen.queryAllByRole('combobox', { name: 'Section' })).toHaveLength(radios ? 0 : 1);
});
