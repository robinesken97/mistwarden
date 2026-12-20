// Added for Mistwarden on 2026-12-20.
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConditionParts, DamageWords, ExhaustionValue, Fact, FactList, SenseParts, exhaustionIcon, parseSenses } from '../components/FactList';

describe('parseSenses', () => {
  it('splits a creature\'s printed senses into distances and passive scores', () => {
    expect(parseSenses('blindsight 10 ft., passive Perception 12')).toEqual([
      { label: 'Blindsight', value: '10 ft.', distance: true },
      { label: 'Passive Perception', value: '12', skill: 'perception' },
    ]);
  });
  it('keys a two-word skill for its symbol and keeps a sense it does not know as words', () => {
    expect(parseSenses('passive Sleight of Hand 9, tremorsense')).toEqual([
      { label: 'Passive Sleight of Hand', value: '9', skill: 'sleightOfHand' },
      { label: 'Tremorsense', value: '' },
    ]);
  });
});

describe('the fact list', () => {
  it('draws a symbol before each passive score and the ruler before a distance', () => {
    const { container } = render(<FactList><Fact label="Senses" parts><SenseParts senses={parseSenses('darkvision 60 ft., passive Perception 13')} /></Fact></FactList>);
    expect(container.querySelectorAll('.library-row-parts > span > svg')).toHaveLength(2);
    expect(screen.getByText('Senses').parentElement!.textContent).toBe('SensesDarkvision 60 ft.Passive Perception 13');
  });
  it('says None, muted, for no conditions, and the exhaustion level is a fact of its own, 0 muted', () => {
    const { rerender } = render(<ConditionParts conditions={[]} />);
    expect(screen.getByText('None')).toHaveClass('text-ink-muted');
    rerender(<ConditionParts conditions={['Charmed']} />);
    expect(screen.getByText('Charmed')).toBeTruthy();
    rerender(<FactList><Fact label="Exhaustion" icon={exhaustionIcon()}><ExhaustionValue level={0} /></Fact></FactList>);
    expect(screen.getByText('0').parentElement).toHaveClass('text-ink-muted');
    rerender(<FactList><Fact label="Exhaustion" icon={exhaustionIcon()}><ExhaustionValue level={2} /></Fact></FactList>);
    expect(screen.getByText('2')).toHaveClass('font-semibold');
  });
  it('puts a symbol before each damage type of a printed resistance and keeps the other words', () => {
    const { container } = render(<DamageWords text="bludgeoning, piercing, and slashing from nonmagical attacks" />);
    expect(container.querySelectorAll('svg, img, span[role=img]').length).toBeGreaterThanOrEqual(3);
    expect(container.textContent).toBe('bludgeoning, piercing, and slashing from nonmagical attacks');
  });
});
