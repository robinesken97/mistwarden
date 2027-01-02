// Added for Mistwarden on 2027-01-02.
/** The book's own text stands behind what a choice gives, and a long one is closed until it is asked for. */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FromTheBook, isLongText } from '../lists';

const LONG = Array.from({ length: 11 }, (_, i) => `Line ${i} of the tale.`).join('\n');

describe('FromTheBook', () => {
  it('counts the lines a text takes, a long paragraph as several', () => {
    expect(isLongText('A short word on the harbour.')).toBe(false);
    expect(isLongText(LONG)).toBe(true);
    expect(isLongText('word '.repeat(150))).toBe(true);
  });

  it('shows a short text at once and opens a long one on a press', () => {
    const { rerender } = render(<FromTheBook text="A short word on the harbour." />);
    expect(screen.getByText('A short word on the harbour.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();

    rerender(<FromTheBook text={LONG} />);
    const head = screen.getByRole('button', { name: 'From the book' });
    expect(head).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Line 10 of the tale/)).toBeInTheDocument();
  });

  it('has no head without a text', () => {
    const { container } = render(<FromTheBook text={'  '} />);
    expect(container).toBeEmptyDOMElement();
  });
});
