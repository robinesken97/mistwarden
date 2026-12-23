import { describe, it, expect } from 'vitest';
import facts from './fixtures/srdSpellFacts.json';
import { SRD_SPELL_NAMES } from '@/utils/rules/effects/srdSpellNames';
import { SRD_SPELL_EFFECT_NAMES, spellEffectFor } from '@/utils/rules/effects/srdSpells';
import { effectKind } from '@/utils/tokenStates';
import { SRD_SPELL_KINDS, spellKey, spellKind, effectRingKind, stateRingKind, type SpellKind } from '@/utils/spellKinds';

const names = facts.rows.map((r) => String(r[0]));

describe('spellKind', () => {
  it('has every SRD spell in the table, and nothing else', () => {
    expect(names.map(spellKey).filter((n) => !SRD_SPELL_KINDS.has(n))).toEqual([]);
    expect([...SRD_SPELL_KINDS.keys()].filter((n) => !SRD_SPELL_NAMES.has(n))).toEqual([]);
    expect(SRD_SPELL_KINDS.size).toBe(SRD_SPELL_NAMES.size);
  });

  it('sorts the named examples', () => {
    const of = (kind: SpellKind, list: string[]) => list.forEach((name) => expect([name, spellKind({ name })]).toEqual([name, kind]));
    of('helps', ['Bless', 'Aid', 'Haste', 'Shield', 'Mage Armor', 'Lesser Restoration', 'Cure Wounds']);
    of('harms', ['Bane', 'Hold Person', 'Slow', 'Entangle', 'Web', 'Charm Person', 'Fireball']);
    of('plain', ['Misty Step', 'Detect Magic', 'Light', 'Teleport', 'Darkness', 'Enlarge/Reduce']);
    // Moving, seeing or evading better is help, on whoever it is cast.
    of('helps', ['Expeditious Retreat', 'Longstrider', 'Darkvision', 'See Invisibility', 'True Seeing', 'Gaseous Form', 'Wind Walk', 'Mislead', 'Blink']);
  });

  it('reads the name however it is typed, ahead of the rules', () => {
    expect(spellKind({ name: ' Heroes\u2019  Feast ' })).toBe('helps');
    expect(spellKind({ name: 'Teleport', damage: '3d10 force' })).toBe('plain');
    expect(spellKind({ name: 'Fire Shield', damage: '2d8 fire' })).toBe('helps');
  });

  it("decides a campaign's own spell by what it carries", () => {
    expect(spellKind({ name: 'Own', healing: '1d8', damage: '1d8 necrotic' })).toBe('helps');
    expect(spellKind({ name: 'Own', damage: '1d8 fire' })).toBe('harms');
    expect(spellKind({ name: 'Own', attackType: 'ranged' })).toBe('harms');
    expect(spellKind({ name: 'Own', saveAbility: 'wisdom' })).toBe('harms');
    expect(spellKind({ name: 'Own' })).toBe('plain');
    expect(spellKind({})).toBe('plain');
  });

  // The effects the app applies say their own tone: the two tables must not contradict.
  it('agrees with the effect each SRD spell leaves', () => {
    const against = SRD_SPELL_EFFECT_NAMES.filter((name) => {
      const effect = spellEffectFor(name, [])!;
      const kind = spellKind({ name: effect.source.name });
      return (effect.tone === 'harmful' && kind === 'helps') || (effect.tone === 'beneficial' && kind === 'harms');
    });
    expect(against).toEqual([]);
  });
});

describe('stateRingKind', () => {
  it('maps a state to its ring, being invisible to neither', () => {
    expect(stateRingKind({ name: 'Prone', kind: 'harmful' })).toBe('harms');
    expect(stateRingKind({ name: 'Blessed', kind: 'beneficial' })).toBe('helps');
    expect(stateRingKind({ name: 'Marked', kind: 'neutral' })).toBe('plain');
    expect(stateRingKind({ name: 'Invisible', kind: 'beneficial' })).toBe('plain');
    expect(effectKind({ name: 'Invisible', source: { kind: 'condition', name: 'invisible' }, modifiers: [] })).toBe('beneficial');
  });
});

describe('effectRingKind', () => {
  it('takes an SRD spell’s kind, else what the effect does', () => {
    const helpful = { name: 'Bless', kind: 'beneficial' as const };
    // Bane stays red even where the effect's own tone would read neutral.
    expect(effectRingKind({ kind: 'spell', name: 'Bane' }, { name: 'Bane', kind: 'neutral' })).toBe('harms');
    expect(effectRingKind({ kind: 'spell', name: 'Own Song' }, helpful)).toBe('helps');
    expect(effectRingKind({ kind: 'feature', name: 'Bane' }, helpful)).toBe('helps');
  });

  it('never rings a harmful effect of a helping spell green', () => {
    expect(effectRingKind({ kind: 'spell', name: 'Haste' }, { name: 'Haste (lethargy)', kind: 'harmful' })).toBe('harms');
    expect(effectRingKind({ kind: 'spell', name: 'Haste' }, { name: 'Haste', kind: 'beneficial' })).toBe('helps');
  });
});
