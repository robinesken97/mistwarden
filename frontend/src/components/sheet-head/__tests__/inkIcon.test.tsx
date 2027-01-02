// Added for Mistwarden on 2027-01-02.
/** A symbol's ink is read once: the browser lays out the page for it, and a list shows the same symbol many times. */

import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InkIcon from '../InkIcon';

const svgs = SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect };
afterEach(() => { delete svgs.getBBox; });

const Symbol = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" strokeWidth="2"><path d={d} /></svg>;
const shape = (svg: Element | null) => [svg?.getAttribute('viewBox'), (svg as SVGElement).style.width, (svg as SVGElement).style.height];

describe('InkIcon', () => {
  it('reads a drawing once, and cuts every copy alike at any size', () => {
    const read = vi.fn(() => ({ x: 4, y: 2, width: 16, height: 20 }) as DOMRect);
    svgs.getBBox = read;
    const row = <><InkIcon size={12} cut="all"><Symbol d="M1 1" /></InkIcon><InkIcon size={12} cut="all"><Symbol d="M1 1" /></InkIcon></>;
    const { container, rerender } = render(row);
    const [one, two] = container.querySelectorAll('svg');
    expect(read).toHaveBeenCalledTimes(1);
    expect(shape(one!)).toEqual(shape(two!));
    expect(one!.getAttribute('viewBox')).not.toBe('0 0 24 24');
    rerender(row);
    expect(read).toHaveBeenCalledTimes(1);
    expect(shape(render(<InkIcon size={24} cut="all"><Symbol d="M1 1" /></InkIcon>).container.querySelector('svg'))[2]).toBe(`${parseFloat(shape(one!)[2]!) * 2}rem`);
    render(<InkIcon size={12} cut="all"><Symbol d="M2 2" /></InkIcon>);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads again one that had no box yet', () => {
    let width = 0;
    svgs.getBBox = () => ({ x: 4, y: 2, width, height: 20 }) as DOMRect;
    const icon = <InkIcon size={12}><Symbol d="M9 9" /></InkIcon>;
    render(icon);
    width = 16;
    expect(shape(render(icon).container.querySelector('svg'))[0]).not.toBe('0 0 24 24');
  });
});
