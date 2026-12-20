import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HitPointsLine } from '../components/HitPointsLine';

describe('HitPointsLine', () => {
  it('reads current, temporary, then the maximum, on one line', () => {
    const { container } = render(<HitPointsLine current={38} max={44} temporary={5} />);
    expect(container).toHaveTextContent('38 +5 / 44');
    expect(container.querySelector('.text-info-ink\\!')).toHaveTextContent('+5');
  });
  it('has no temporary part without temporary points', () => {
    const { container } = render(<HitPointsLine current={38} max={44} temporary={0} />);
    expect(container).toHaveTextContent('38 / 44');
    expect(container.querySelector('.text-info-ink\\!')).toBeNull();
  });
  it('takes the smaller rest in the party overview, and a smaller still for three-digit temporary points', () => {
    const { container, rerender } = render(<HitPointsLine current={38} max={44} temporary={5} />);
    expect(container.innerHTML).toContain('text-2xl');
    rerender(<HitPointsLine compact current={38} max={44} temporary={5} />);
    expect(container.innerHTML).toContain('text-xl');
    expect(container.innerHTML).not.toContain('text-sm');
    rerender(<HitPointsLine compact current={280} max={300} temporary={120} />);
    expect(container.innerHTML).toContain('text-sm');
  });
});
