// Added for Mistwarden on 2026-12-04.
/**
 * The shared Select is a plain <select> in the input style; its height and
 * its chevron come from the app's one select rule in index.css (40 px with a
 * mouse, 44 on a touch screen, the icon 12 px in from the right edge), which
 * jsdom does not apply, so this reads the rule.
 */
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import indexCss from '../../../index.css?raw';
import { Select } from '../Input';

const css = indexCss.replace(/\/\*[\s\S]*?\*\//g, '');

it('is a single-choice select in the input style', () => {
  render(<Select aria-label="Texture"><option>Stone</option></Select>);
  const select = screen.getByRole('combobox', { name: 'Texture' });
  expect(select).not.toHaveAttribute('multiple');
  expect(select.className).toContain('input-field');
});

it('takes the global select style: 40 px, 44 on a touch screen, the chevron inset and the text clear of it', () => {
  const rule = css.match(/\nselect:not\(\[multiple\], \[size\]\) \{([^}]*)\}/)?.[1] ?? '';
  expect(rule).toMatch(/height:\s*2\.5rem/);
  expect(rule).toMatch(/background-position:\s*right 0\.75rem center/);
  expect(rule).toMatch(/padding-right:\s*2\.25rem/);
  expect(css).toMatch(/@media \(pointer: coarse\) \{\s*select:not\(\[multiple\], \[size\]\) \{\s*height:\s*2\.75rem/);
});
