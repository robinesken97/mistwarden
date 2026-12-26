// Added for Mistwarden on 2026-12-20.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import TermParts, { TermName } from '../TermParts';
import { fifthEditionSkillBreakdown, fifthEditionArmorClassBreakdown, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { breakdownText } from '@/utils/breakdownText';

const sheet = {
  level: 5, proficiencyBonus: 3,
  stats: { dexterity: { score: 14, modifier: 2 }, wisdom: { score: 12, modifier: 1 } },
  skills: { stealth: { proficient: true, expertise: true } },
};

describe('TermParts', () => {
  it('draws a skill breakdown as symbol parts and keeps today\'s sentence as its name', () => {
    const b = fifthEditionSkillBreakdown(sheet, 'stealth');
    const { container } = render(<TermParts terms={b.terms} />);
    // The sentence of today, minus the total, is the text a screen reader gets; the parts are hidden from it.
    expect(container.querySelector('.sr-only')).toHaveTextContent(breakdownText(b).replace(/ = .*/, ''));
    const parts = container.querySelector('.library-row-parts')!;
    expect(parts).toHaveAttribute('aria-hidden', 'true');
    expect(parts.children).toHaveLength(2);
    expect(parts.querySelector('[data-ability-word="dexterity"]')).toHaveTextContent('DEX');
    expect(parts.querySelector('[data-term="expertise"] svg')).not.toBeNull();
    expect([...parts.querySelectorAll('[data-term-amount]')].map((n) => n.textContent)).toEqual(['+2', '+6']);
  });

  it('keeps what follows an ability name ("Dexterity (max 2)")', () => {
    render(<TermName term={{ label: 'Dexterity (max 2)', amount: 2, kind: 'ability', key: 'dexterity' }} />);
    expect(screen.getByText('DEX').closest('[data-term="ability"]')).toHaveTextContent('DEX (max 2)');
  });

  it('shows a term without a kind, and a spell without a symbol of its own, by its name alone', () => {
    const terms: BreakdownTerm[] = [{ label: 'Base', amount: 10 }, { label: 'Moonbeam Charm', amount: 1, kind: 'spell' }, { label: 'Poisoned', amount: -2, kind: 'condition' }];
    const { container } = render(<TermParts terms={terms} />);
    const [base, spell, poisoned] = [...container.querySelectorAll('.library-row-parts > span')];
    expect(base).toHaveTextContent('Base 10');
    expect(base.querySelector('svg')).toBeNull();
    expect(spell.querySelector('svg')).toBeNull();
    expect(poisoned.querySelector('svg')).not.toBeNull();
    expect(container.querySelector('.sr-only')).toHaveTextContent('10 + Moonbeam Charm +1 + Poisoned -2');
  });

  it('writes a die as dice, without a symbol or a sign, and a damage type with its symbol', () => {
    const terms: BreakdownTerm[] = [{ label: '1d6', amount: 0, kind: 'die', key: '6' }, { label: 'Fire', amount: 0, kind: 'damage', key: 'fire' }];
    const { container } = render(<TermParts terms={terms} />);
    const [die, fire] = [...container.querySelectorAll('.library-row-parts > span')];
    expect(die).toHaveTextContent(/^1d6$/);
    expect(die.querySelector('[data-dice-term]')).not.toBeNull();
    expect(die.querySelector('svg')).toBeNull();
    expect(fire.querySelector('svg')).not.toBeNull();
  });

  it('puts the caller\'s parts before and after the terms', () => {
    const { container } = render(<TermParts terms={[{ label: 'Proficiency', amount: 3, kind: 'proficiency' }]} before="To hit" after={['Bless +1d4']} />);
    expect([...container.querySelectorAll('.library-row-parts > span')].map((n) => n.textContent)).toEqual(['To hit', 'Proficiency +3', 'Bless +1d4']);
  });

  it('puts the symbols of AC, HP, speed and distance before their names', () => {
    const terms: BreakdownTerm[] = ['ac', 'hp', 'speed', 'distance'].map((kind) => ({ label: kind, amount: 1, kind: kind as BreakdownTerm['kind'] }));
    const { container } = render(<TermParts terms={terms} />);
    container.querySelectorAll('.library-row-parts > span').forEach((part) => expect(part.querySelector('svg')).not.toBeNull());
  });

  it('draws armor class terms: the armor as an item, Dexterity as an ability', () => {
    const data = { class: 'Fighter', level: 1, stats: { dexterity: { score: 16, modifier: 3 } }, inventory: [{ name: 'Scale mail', equipped: true, armor: { kind: 'medium', base: 14 } }] };
    const { terms } = fifthEditionArmorClassBreakdown(data);
    expect(terms).toEqual([{ label: 'Scale mail', amount: 14, kind: 'item', key: 'armor', base: true }, { label: 'Dexterity (max 2)', amount: 2, kind: 'ability', key: 'dexterity' }]);
  });

  it('centred, marks the part that opens a line (no hairline starts a line)', () => {
    const terms: BreakdownTerm[] = [{ label: 'Base', amount: 8 }, { label: 'Proficiency', amount: 3, kind: 'proficiency' }];
    const { container } = render(<TermParts terms={terms} center />);
    expect(container.querySelector('p')).toHaveClass('parts-center');
    // jsdom has no layout: every part is at offsetTop 0, so only the first one opens a line.
    const parts = [...container.querySelectorAll('.library-row-parts > span')];
    expect(parts[0]).toHaveAttribute('data-line-start');
    expect(parts[1]).not.toHaveAttribute('data-line-start');
  });

  it('draws a term with a key that is none by its name, as an old roll may carry it', () => {
    const odd = ['constructor', '__proto__', 'toString', 'zzz', '(', ''];
    const kinds = ['ability', 'proficiency', 'expertise', 'skill', 'save', 'die', 'damage', 'ac', 'hp', 'speed', 'distance', 'spell', 'item', 'feature', 'effect', 'condition'] as const;
    for (const kind of kinds) for (const word of odd) {
      for (const key of [word, `class:${word}`]) {
        const { container, unmount } = render(<TermParts terms={[{ label: word || 'Ring', amount: 1, kind, key }]} />);
        expect(container.querySelector('.library-row-parts')).toHaveTextContent(word || 'Ring');
        unmount();
      }
    }
  });

  it('draws Proficiency with circle-check-big and Expertise with check-check', () => {
    const { container } = render(<TermParts terms={[{ label: 'Proficiency', amount: 3, kind: 'proficiency' }, { label: 'Expertise', amount: 6, kind: 'expertise' }]} />);
    const [proficiency, expertise] = [...container.querySelectorAll('.library-row-parts svg')];
    expect(proficiency).toHaveClass('lucide-circle-check-big');
    expect(expertise).toHaveClass('lucide-check-check');
  });
});
