import { describe, it, expect } from 'vitest';
import { sourceAbbreviation } from '../sourceAbbreviation';
import { creatureSource, itemSource, itemSourceTitle, shortSourceFilter, spellSource } from '../libraryRowContent';
import { tagLabel } from '@/components/admin/adminLibrary';

describe('a book key as an abbreviation', () => {
  it('maps known keys to their mixed-case abbreviation, whatever case is stored', () => {
    expect(['xgte', 'TCOE', 'mtof', 'vgtm', 'scag', 'erlw', 'ggr', 'eepc', 'phb', 'dmg', 'mm', 'vrgtr'].map(sourceAbbreviation))
      .toEqual(['XGtE', 'TCoE', 'MToF', 'VGtM', 'SCAG', 'ERLW', 'GGR', 'EEPC', 'PHB', 'DMG', 'MM', 'VRGtR']);
  });

  it('keeps an unknown key as stored, with no forced capitals', () => {
    expect(sourceAbbreviation('tome')).toBe('tome');
    expect(sourceAbbreviation('MyBook-2')).toBe('MyBook-2');
  });

  it('is what the source pills, filters and admin tags show', () => {
    expect(itemSource({ source: 'custom:xgte', campaignId: null, baseItemId: null }).label).toBe('XGtE');
    expect(creatureSource({ source: 'custom:tcoe', campaignId: null }).label).toBe('TCoE');
    expect(spellSource({ source: 'custom:phb', campaignId: null }).label).toBe('PHB');
    expect(spellSource({ source: 'custom:tome', campaignId: null }).label).toBe('tome');
    expect(shortSourceFilter('custom:mtof', {})).toBe('MToF');
    expect(itemSourceTitle({ source: 'custom:ggr', campaignId: null, baseItemId: null }, new Map())).toBe('GGR');
    expect(tagLabel('custom:vgtm')).toBe('VGtM');
    expect(tagLabel('custom:abc')).toBe('abc');
  });
});
