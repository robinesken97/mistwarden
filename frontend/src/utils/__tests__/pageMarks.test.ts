// Added for Mistwarden on 2027-01-02.
import { describe, expect, it } from 'vitest';
import { atTable } from '../pageMarks';

describe('the marks on the page', () => {
  it('stay until the last element that says it is gone', () => {
    const first = atTable(document.createElement('div'));
    const second = atTable(document.createElement('div'));
    first?.();
    expect(document.body.hasAttribute('data-at-table')).toBe(true);
    second?.();
    expect(document.body.hasAttribute('data-at-table')).toBe(false);
  });
});
