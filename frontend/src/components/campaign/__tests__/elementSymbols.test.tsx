import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { creatureTypeSymbol, identityParts } from '@/components/campaign/identityParts';
import { nameSymbol, withSymbol, type NameKind } from '@/components/ui/nameSymbol';

describe('the symbol of an element known by its name', () => {
  it.each<[string, NameKind | undefined]>([
    ['Sleight of Hand', undefined], ['sleightOfHand', undefined], ['Stealth', 'expertise'], ['STR', undefined], ['Wisdom', 'save'],
    ['Poisoned', undefined], ['fire', undefined], ["Thieves' tools", undefined], ['Light armor', undefined], ['Shields', 'armor'],
    ['Longswords', undefined], ['Elvish', undefined],
  ])('%s draws one', (name, what) => {
    const { container } = render(<>{nameSymbol(name, { what, size: 18 })}</>);
    expect(container.firstElementChild).not.toBeNull();
  });

  it('draws none for a word that is no element', () => {
    expect(nameSymbol('Lawful Good')).toBeNull();
  });

  it('puts the symbol before a segment\'s words, and leaves the words of a non-element alone', () => {
    expect(render(<>{withSymbol('athletics', 'Athletics +5', 'skill')}</>).container.querySelector('svg')).not.toBeNull();
    expect(withSymbol('Enlarge', 'Enlarge')).toBe('Enlarge');
  });
});

describe('the head line', () => {
  const classes = (n: number) => Array.from({ length: n }, (_, i) => ({ name: ['Paladin', 'Rogue', 'Wizard', 'Cleric'][i]!, level: i + 1 }));
  const drawn = (n: number) => render(<>{identityParts({ species: 'Human', classes: classes(n) }).map((p, i) => <span key={i}>{p}</span>)}</>).container;

  it('names each class up to three, then only symbol and level, highest first', () => {
    expect(drawn(3).textContent).toContain('Wizard\u00a03');
    const many = drawn(4);
    expect(many.querySelector('.sr-only')?.textContent).toBe('Cleric 4, Wizard 3, Rogue 2, Paladin 1');
  });

  it('shows the rest where the classes did not come', () => {
    const parts = identityParts({ species: 'Human', alignment: 'Neutral' } as Parameters<typeof identityParts>[0]);
    expect(render(<>{parts.map((p, i) => <span key={i}>{p}</span>)}</>).container.textContent).toBe('HumanNeutral');
  });

  it('draws every symbol of the line at one size', () => {
    const sizes = new Set([...drawn(3).querySelectorAll('[data-symbol], svg')].map((el) => (el.getAttribute('class') ?? '').match(/size-\S+/)?.[0]));
    expect(sizes.size).toBe(1);
  });

  it('takes a creature type from the size and type, not from a name', () => {
    expect(creatureTypeSymbol('Huge dragon')).toBeTruthy();
    expect(creatureTypeSymbol('Medium humanoid')).toBeTruthy();
    expect(creatureTypeSymbol('Giant Ape')).toBeUndefined();
  });
});
