import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DieButton } from '../DieButton';

describe('DieButton', () => {
  it('is a button named after the roll, and rolls when pressed', () => {
    const onClick = vi.fn();
    render(<DieButton expression="1d20+7" onClick={onClick} />);

    fireEvent.click(screen.getByRole('button', { name: 'Roll 1d20 + 7' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is 44 px square and passes on what a roll control carries', () => {
    render(<DieButton expression="2d6+3" data-roll="2d6+3" role="menuitem" />);

    const button = screen.getByRole('menuitem', { name: 'Roll 2d6 + 3' });
    expect(button.className.split(/\s+/)).toContain('size-11');
    expect(button).toHaveAttribute('data-roll', '2d6+3');
    expect(button).toHaveAttribute('type', 'button');
  });

  it('draws nothing for a formula without dice', () => {
    const { container } = render(<DieButton expression="+3" />);

    expect(container).toBeEmptyDOMElement();
  });
});
