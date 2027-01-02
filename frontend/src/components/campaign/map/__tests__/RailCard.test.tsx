import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RailCard } from '../cardParts';

afterEach(() => vi.restoreAllMocks());

/** The body's class with this much of it below the fold, as jsdom lays nothing out. */
function bodyWith(hidden: number) {
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300 + hidden);
  const { container } = render(<RailCard title="Card" onClose={() => {}} foot={<button type="button">Done</button>}>Tools</RailCard>);
  return container.querySelector('[data-card-body]')!.className;
}

describe("RailCard's fade", () => {
  it('does not fade the last control where only the air under a row is hidden', () => {
    expect(bodyWith(8)).not.toContain('mask-image');
  });

  it('keeps half that room as its own padding over a foot, so what scrolls ends 8 px over the buttons', () => {
    expect(bodyWith(0).split(' ')).toEqual(expect.arrayContaining(['pb-u8', '-mb-u8']));
  });

  it('fades where content is below', () => {
    expect(bodyWith(12)).toContain('mask-image');
  });
});
