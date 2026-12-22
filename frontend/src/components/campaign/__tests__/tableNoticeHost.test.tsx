/**
 * The stack of the table's prompts (DeathSaveTurnNotice.tsx): it scrolls at any height once it does not fit, anchored at
 * the newest. jsdom lays nothing out, so this holds the structure the browser does that with.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TableNotice, TableNoticeHost } from '../DeathSaveTurnNotice';

describe('the table notice stack', () => {
  it('scrolls between the header and the foot of the screen, held at the newest', () => {
    render(<><TableNoticeHost /><TableNotice data-a><p>first</p></TableNotice><TableNotice data-b><p>second</p></TableNotice></>);
    const scroller = screen.getByText('first').closest('.overflow-y-auto');
    // column-reverse: the browser starts the scroll at the foot and keeps it there as notices arrive.
    expect(scroller).toHaveClass('flex-col-reverse');
    expect(scroller?.firstElementChild?.lastElementChild).toHaveTextContent('second');
    expect(scroller?.closest('.fixed')).toHaveClass('top-[calc(3.5rem+env(safe-area-inset-top))]', 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))]');
  });
});
