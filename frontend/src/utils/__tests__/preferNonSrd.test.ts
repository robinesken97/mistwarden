// Added for Mistwarden on 2026-12-11.
import { describe, it, expect } from 'vitest';
import { preferNonSrd } from '../preferNonSrd';

const rows = [
  { id: 1, name: 'Alpha', source: 'srd' },
  { id: 2, name: 'alpha', source: 'custom:abc' },
  { id: 3, name: 'Beta', source: 'srd' },
  { id: 4, name: 'Gamma', source: 'custom' },
];

describe('preferNonSrd', () => {
  it('hides the SRD row of a name a non-SRD row also has, with no source chosen', () => {
    expect(preferNonSrd(rows, '').map((r) => r.id)).toEqual([2, 3, 4]);
  });
  it('leaves the list alone once a source is chosen, so SRD shows the SRD row', () => {
    expect(preferNonSrd(rows, 'srd')).toEqual(rows);
  });
  it('keeps two non-SRD rows of one name', () => {
    const two = [{ name: 'X', source: 'custom:a' }, { name: 'X', source: 'custom:b' }];
    expect(preferNonSrd(two, '')).toEqual(two);
  });
  it('shows the SRD row instead of a non-SRD row this reader may not read', () => {
    const locked = [
      { id: 1, name: 'Alpha', source: 'srd' },
      { id: 2, name: 'Alpha', source: 'custom:abc', unreadable: true },
      { id: 3, name: 'Delta', source: 'custom:abc', unreadable: true },
    ];
    expect(preferNonSrd(locked, '').map((r) => r.id)).toEqual([1, 3]);
    expect(preferNonSrd(locked, 'custom:abc')).toEqual(locked);
  });
  it('keeps the readable non-SRD row when an unreadable one of the name sits beside it', () => {
    const mixed = [
      { id: 1, name: 'Alpha', source: 'srd' },
      { id: 2, name: 'Alpha', source: 'custom:a', unreadable: true },
      { id: 3, name: 'Alpha', source: 'custom' },
    ];
    expect(preferNonSrd(mixed, '').map((r) => r.id)).toEqual([3]);
  });
});
