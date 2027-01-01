// Added for Mistwarden on 2027-01-01.
/** A long editor's sections: segments, or with `compact` one select from six on. */
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import EditorSections from '../EditorSections';

const noop = () => {};
const show = (count: number, compact: boolean) => {
  const sections = Array.from({ length: count }, (_, i) => [`s${i}`, `Section ${i}`] as const);
  render(<EditorSections label="Section" value="s0" sections={sections} onChange={noop} compact={compact}><div /></EditorSections>);
};

it.each([[8, true, 0], [6, true, 0], [5, true, 5], [8, false, 8]])('%i sections, compact %s: %i segments, else a select', (count, compact, radios) => {
  show(count, compact);
  expect(screen.queryAllByRole('radio')).toHaveLength(radios);
  expect(screen.queryAllByRole('combobox', { name: 'Section' })).toHaveLength(radios ? 0 : 1);
});
