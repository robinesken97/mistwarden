// Added for Mistwarden on 2027-01-01.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import FitText from '../FitText';

/** jsdom lays nothing out: the field holds 20 letters a line. */
const layOut = () => vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
  return Array.from({ length: Math.ceil((this.textContent ?? '').length / 20) }) as unknown as DOMRectList;
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('FitText', () => {
  it('says the full text where it fits on one line, else the short one', () => {
    layOut();
    const { container, rerender } = render(<button><FitText full="Elf (Quill Almanac)" short="Elf (QA)" /></button>);
    expect(container).toHaveTextContent('Elf (Quill Almanac)');
    rerender(<button><FitText full="Elf (The Long Quill Almanac)" short="Elf (TLQA)" /></button>);
    expect(container).toHaveTextContent('Elf (TLQA)');
  });

  it('measures again when its field changes its width, and no more once it is gone', () => {
    let resized = () => {};
    const watched = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class { constructor(fit: () => void) { resized = fit; } observe = watched; disconnect = disconnect; });
    const lines = layOut();
    const { container, unmount } = render(<button><FitText full="Elf (Quill Almanac)" short="Elf (QA)" /></button>);
    expect(watched).toHaveBeenCalledWith(container.querySelector('button'));
    // Narrower: two lines for every text, then wide again.
    lines.mockReturnValue([{}, {}] as unknown as DOMRectList);
    act(resized);
    expect(container.textContent).toBe('Elf (QA)');
    lines.mockReturnValue([{}] as unknown as DOMRectList);
    act(resized);
    expect(container.textContent).toBe('Elf (Quill Almanac)');
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
