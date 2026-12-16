import { describe, expect, it } from 'vitest';
import { lineText, logParts, rollText } from '../logLine';
import { castText } from '../sheetMechanics';

describe('log line text', () => {
  it('writes the roll with its total, or without one', () => {
    expect(rollText('9d6', 31)).toBe('9d6 = 31');
    expect(rollText('9d6', null)).toBe('9d6');
  });
  it('writes a cast with its slot level and roll', () => {
    expect(castText('Fireball', { level: 4 }, rollText('9d6', 31))).toBe('casts Fireball (4th level) · 9d6 = 31');
    expect(castText('Light', null)).toBe('casts Light');
  });
  it('writes an item line', () => {
    expect(lineText('uses', 'Wand of Magic Missiles', '5 of 7 charges left', '1d4+1 = 3')).toBe('uses Wand of Magic Missiles (5 of 7 charges left) · 1d4+1 = 3');
    expect(lineText('ends concentration on', 'Fly')).toBe('ends concentration on Fly');
  });
});

describe('logParts', () => {
  const who = 'Mira Vell';
  it('sets who apart, then the filler, the spell, the slot and the roll', () => {
    expect(logParts(`${who} casts Fireball (4th level) · 9d6 = 31`, who)).toEqual([
      { kind: 'who', text: who },
      { kind: 'filler', text: ' casts ' },
      { kind: 'what', text: 'Fireball' },
      { kind: 'filler', text: ' (4th level)' },
      { kind: 'filler', text: ' · ' },
      { kind: 'what', text: '9d6 = 31' },
    ]);
  });
  it('reads a cast without a slot or roll', () => {
    expect(logParts(`${who} casts Light`, who)?.map((p) => p.kind)).toEqual(['who', 'filler', 'what']);
  });
  it('reads items and concentration', () => {
    expect(logParts(`${who} drinks Potion of Healing · 2d4+2 = 8`, who)?.map((p) => p.text)).toEqual([who, ' drinks ', 'Potion of Healing', ' · ', '2d4+2 = 8']);
    expect(logParts(`${who} ends concentration on Fly`, who)?.[2]).toEqual({ kind: 'what', text: 'Fly' });
    expect(logParts(`${who} uses Wand (6 of 7 charges left)`, who)?.[3]).toEqual({ kind: 'filler', text: ' (6 of 7 charges left)' });
  });
  it('never sets the same part in two kinds: only who is the accent, only the spell and roll are bold', () => {
    const parts = logParts(`${who} casts Fireball (4th level) · 9d6 = 31`, who)!;
    expect(parts.filter((p) => p.kind === 'who')).toHaveLength(1);
    expect(parts.filter((p) => p.kind === 'what').map((p) => p.text)).toEqual(['Fireball', '9d6 = 31']);
  });
  it('keeps a name that holds a middle dot whole, and splits at the one that starts a roll', () => {
    const parts = logParts(`${who} uses Orb · Lesser (3 of 5 charges left) · 1d4 = 2`, who)!;
    expect(parts.map((p) => p.text)).toEqual([who, ' uses ', 'Orb · Lesser', ' (3 of 5 charges left)', ' · ', '1d4 = 2']);
    expect(logParts(`${who} casts Orb · Lesser · heals 3d8+12 = 25`, who)?.[2]).toEqual({ kind: 'what', text: 'Orb · Lesser' });
  });
  it('leaves a dot that starts no roll as the old rule reads it', () => {
    expect(logParts(`${who} rolls Table · hint`, who)?.map((p) => p.text)).toEqual([who, ' rolls ', 'Table', ' · ', 'hint']);
    expect(logParts(`${who} casts Fireball (4th level) · 9d6 = 31`, who)?.[2]).toEqual({ kind: 'what', text: 'Fireball' });
    expect(logParts(`${who} drinks Potion · Greater · 2d4+2 = 8`, who)?.[2]).toEqual({ kind: 'what', text: 'Potion · Greater' });
  });
  it('gives null for text it does not know, or another name', () => {
    expect(logParts(`${who} waves`, who)).toBeNull();
    expect(logParts(`Other casts Light`, who)).toBeNull();
    expect(logParts('casts Light')).toBeNull();
  });
});
