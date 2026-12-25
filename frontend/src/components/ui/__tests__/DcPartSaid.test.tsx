/** A line that already says "save" keeps the DC's shield from a screen reader, which else says the word twice. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import DcPart from '../DcPart';

describe('DcPart', () => {
  it('names its shield "Save", and not where the line has said it', () => {
    const { unmount } = render(<DcPart save dc={15} />);
    expect(screen.getByLabelText('Save')).toBeInTheDocument();
    unmount();
    const { container } = render(<p>WIS save <DcPart save said dc={15} /></p>);
    expect(screen.queryByLabelText('Save')).toBeNull();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
