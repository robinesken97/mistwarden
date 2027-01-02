// Added for Mistwarden on 2026-12-25.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FeatureSymbol } from '../print/PrintFeatures';
import { paperModifier, Parts, PrintPicture } from '../print/PrintSymbol';
import { classPicture } from '@/utils/libraryRowContent';

describe('the printed sheet’s symbols', () => {
  it('writes a modifier with a real minus sign', () => {
    expect([-1, 0, 2].map(paperModifier)).toEqual(['\u22121', '+0', '+2']);
  });

  it('draws a library picture inline in the ink, without text, and nothing for a picture it does not have', () => {
    const { container } = render(<PrintPicture src={classPicture({ name: 'Wizard' })} />);
    const path = container.querySelector('.pp-ico svg path')!;
    expect(path.getAttribute('fill')).toBe('currentColor');
    expect(container.textContent).toBe('');
    expect(render(<PrintPicture src="/nowhere.svg" />).container.firstChild).toBeNull();
    expect(render(<PrintPicture src={undefined} />).container.firstChild).toBeNull();
  });

  // The sword is a span: the sheet's rule for a symbol's svg does not size it.
  it('gives a smite’s sword the symbol’s own size', () => {
    const { container } = render(<FeatureSymbol name="Divine Smite" group={undefined} />);
    expect(container.querySelector('[data-smite]')!.className).toContain('size-full');
  });

  it('sets parts apart and leaves the empty ones out', () => {
    const { container } = render(<Parts parts={['a', false, '', undefined, 'b']} />);
    expect([...container.querySelectorAll('.pp-parts > span')].map((s) => s.textContent)).toEqual(['a', 'b']);
  });
});
