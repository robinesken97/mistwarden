// Added for Mistwarden on 2027-01-01.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import FitText from '../FitText';

/** jsdom lays nothing out: the field holds 20 letters a line. */
const layOut = () => vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
  return Array.from({ length: Math.ceil((this.textContent ?? '').length / 20) }) as unknown as DOMRectList;
});
afterEach(() => vi.restoreAllMocks());

describe('FitText', () => {
  it('says the full text where it fits on one line, else the short one', () => {
    layOut();
    const { container, rerender } = render(<button><FitText full="Elf (Quill Almanac)" short="Elf (QA)" /></button>);
    expect(container).toHaveTextContent('Elf (Quill Almanac)');
    rerender(<button><FitText full="Elf (The Long Quill Almanac)" short="Elf (TLQA)" /></button>);
    expect(container).toHaveTextContent('Elf (TLQA)');
  });
});
