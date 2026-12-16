import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import NoticeText from '../NoticeText';

describe('NoticeText', () => {
  // An address may break after a slash, never inside a word: each slash ends a piece, with a break opportunity after it.
  it('makes an address a link whose text is unchanged, with a break opportunity after each slash and none inside a word', () => {
    const { container } = render(<NoticeText text="Available at https://dnd.wizards.com/resources/systems-reference-document." />);
    const link = screen.getByRole('link', { name: 'https://dnd.wizards.com/resources/systems-reference-document' });
    expect(link.getAttribute('href')).toBe('https://dnd.wizards.com/resources/systems-reference-document');
    expect([...link.childNodes].map((n) => (n as Element).tagName === 'SPAN' ? n.textContent : (n as Element).tagName)).toEqual(['https://', 'WBR', 'dnd.wizards.com/', 'WBR', 'resources/', 'WBR', 'systems-reference-document']);
    expect(container.textContent).toBe('Available at https://dnd.wizards.com/resources/systems-reference-document.');
  });
});
