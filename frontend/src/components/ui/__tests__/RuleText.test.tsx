// Added for Mistwarden on 2026-12-25.

import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import * as cutter from '@/utils/ruleTerms';
import RuleText from '../RuleText';

const draw = (text: string) => render(<p><RuleText text={text} /></p>).container;

describe('RuleText', () => {
  it('keeps the words and hides every symbol from a screen reader', () => {
    const text = 'As a bonus action or an action, you make a Wisdom saving throw or a saving throw within 5 feet, regain 5 hit points, AC 15, a spell slot, concentration, a short rest, a long rest, the Dodge action, a reaction, be prone, 3 cold damage.';
    const container = draw(text);
    expect(container.textContent).toBe(text);
    const terms = container.querySelectorAll('[data-rule-term]');
    expect(terms).toHaveLength(15);
    terms.forEach((term) => {
      expect(term.querySelectorAll('svg')).toHaveLength(1);
      expect(term.querySelector('svg')!.closest('[aria-hidden="true"]')).not.toBeNull();
    });
  });

  it('holds a symbol and the first word of its term on one line, the rest may wrap', () => {
    const term = draw('a Dexterity saving throw').querySelector('[data-rule-term]')!;
    expect(term).toHaveClass('whitespace-nowrap');
    expect(term.textContent).toBe('Dexterity');
  });

  it('colours a damage type and hit points someone regains, nothing else', () => {
    const coloured = (text: string) => draw(text).querySelector('[data-rule-term] svg')!.getAttribute('class')!;
    expect(coloured('fire damage')).toContain('text-dt-fire');
    expect(coloured('You regain hit points.')).toContain('text-success-ink');
    expect(coloured('It has 5 hit points.')).not.toMatch(/\btext-/);
    expect(coloured('within 5 feet')).not.toMatch(/\btext-/);
  });

  it('writes dice as dice terms, their damage symbol only with the damage phrase', () => {
    const container = draw('2d8 fire damage, and an extra 1d6 damage');
    expect(container.querySelectorAll('[data-dice-term]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-dice-term] svg')).toHaveLength(0);
    expect(container.querySelectorAll('[data-rule-term="damage"]')).toHaveLength(1);
  });

  it('draws the die before its dice and before a die alone, never on another line', () => {
    const container = draw('Roll 2d8 + 3 or a d100.');
    expect([...container.querySelectorAll('[data-rule-term="dice"]')].map((t) => [t.textContent, t.querySelector('svg')?.getAttribute('data-die'), t.className])).toEqual([['2d8 + 3', '8', 'whitespace-nowrap'], ['d100', '10', 'whitespace-nowrap']]);
    expect(container.textContent).toBe('Roll 2d8 + 3 or a d100.');
    // The die reads alike with its count and alone.
    const looks = [...container.querySelectorAll('[data-rule-term="dice"] span')].filter((s) => /^d\d+$/.test(s.textContent ?? '')).map((s) => s.className);
    expect(looks).toEqual(['font-medium text-ink-secondary', 'font-medium text-ink-secondary']);
  });

  it('keeps a sign before dice ahead of their symbol, on one line', () => {
    const container = draw('+1d4 to attacks');
    const term = container.querySelector('[data-rule-term="dice"]')!;
    expect(term.textContent).toBe('+1d4');
    expect(term.firstChild!.textContent).toBe('+');
    expect(term.querySelector('svg')).toHaveAttribute('data-die', '4');
    expect(container.textContent).toBe('+1d4 to attacks');
  });

  it('cuts a text once while it stands open', () => {
    const cut = vi.spyOn(cutter, 'cutRuleTerms');
    const { rerender } = render(<RuleText text="5 feet" />);
    rerender(<RuleText text="5 feet" />);
    expect(cut).toHaveBeenCalledTimes(1);
    cut.mockRestore();
  });
});
