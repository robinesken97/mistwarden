// Added for Mistwarden on 2026-12-22.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import DiceTerm from '../DiceTerm';
import RolledDie from '../RolledDie';
import { metaNodes } from '@/components/campaign/LibraryRow';

describe('DiceTerm', () => {
  it('writes the count and the modifier bold, the die quieter, the damage symbol behind its dice', () => {
    const { container } = render(<DiceTerm groups={[{ expression: '1d8+3', type: 'slashing' }]} />);
    const parts = [...container.querySelectorAll('[data-dice-term] > span > span')];
    expect(parts.slice(0, 3).map((part) => [part.textContent, part.className.includes('text-ink-secondary')])).toEqual([['1', false], ['d8', true], [' + 3', false]]);
    // The symbol comes after the dice, named.
    expect(parts[3]).toContainElement(screen.getByRole('img', { name: 'Slashing' }));
    expect(container).toHaveTextContent(/^1d8 \+ 3$/);
  });

  it('keeps the font\'s own space before the modifier when asked', () => {
    const { container } = render(<DiceTerm groups={[{ expression: '2d6+3' }]} fontSpace />);
    expect(container.querySelector('.ml-1')).toBeNull();
    expect(container).toHaveTextContent(/^2d6 \+ 3$/);
  });

  it('wraps a long formula between its terms where asked, never inside one', () => {
    const { container } = render(<DiceTerm groups={[{ expression: '4d8+2d4+4' }]} wrap />);
    const terms = [...container.querySelectorAll('[data-term]')];
    expect(terms.map((t) => t.textContent)).toEqual(['4d8', ' + 2d4', ' + 4']);
    terms.forEach((t) => expect(t).toHaveClass('whitespace-nowrap'));
    expect(container.querySelectorAll('wbr')).toHaveLength(2);
    expect(container).toHaveTextContent(/^4d8 \+ 2d4 \+ 4$/);
  });

  it('marks the plus of a line, which a sheet row draws its own way', () => {
    const { container } = render(<DiceTerm groups={[{ expression: '2d8', type: 'bludgeoning' }, { expression: '4d6', type: 'cold' }]} />);
    expect(container.querySelector('[data-plus-in]')!.textContent).toBe('+ ');
    expect(container.querySelector('[data-plus-gap]')).not.toBeNull();
  });

  it('joins several groups with a plus, each with its source', () => {
    const groups = [{ expression: '1d8+3', type: 'slashing', source: 'Longsword' }, { expression: '3d8', type: 'radiant', source: 'Divine Smite, undead' }];
    const { container } = render(<DiceTerm groups={groups} />);
    expect(container).toHaveTextContent('1d8 + 3Longsword+3d8Divine Smite, undead');
    expect(screen.getAllByRole('img')).toHaveLength(2);
  });

  it('takes the plus along with the group that wraps', () => {
    // jsdom has no layout: the second group reports a line of its own.
    const top = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return this.previousElementSibling ? 40 : 0; });
    const { container } = render(<DiceTerm groups={[{ expression: '1d8', source: 'Longsword' }, { expression: '3d8', source: 'Divine Smite' }]} />);
    expect([...container.querySelector('[data-dice-term]')!.children].map((item) => item.hasAttribute('data-wrapped'))).toEqual([false, true]);
    top.mockRestore();
  });

  it('writes a fixed damage as its figure, and a type it does not know as the word', () => {
    const { container } = render(<><DiceTerm groups={[{ expression: '5', type: 'bludgeoning' }]} /><DiceTerm groups={[{ expression: '1d6', type: 'sonic' }]} /></>);
    expect(screen.getByRole('img', { name: 'Bludgeoning' })).toBeInTheDocument();
    expect(container).toHaveTextContent('51d6 sonic');
  });

  it('takes no focus inside a control', () => {
    const { container } = render(<DiceTerm groups={[{ expression: '1d6', type: 'fire' }]} tap={false} />);
    expect(container.querySelector('[tabindex]')).toBeNull();
  });
});

describe('a row line of facts', () => {
  it('writes dice as a term, with a damage type or without, and leaves words alone', () => {
    const { container } = render(<>{metaNodes([{ text: '2d4+2' }, { text: '1d8', damageType: 'slashing' }, { text: 'AC 16' }]).map((node, i) => <p key={i}>{node}</p>)}</>);
    expect([...container.querySelectorAll('p')].map((p) => [p.textContent, !!p.querySelector('[data-dice-term]')])).toEqual([['2d4 + 2', true], ['1d8', true], ['AC 16', false]]);
    expect(screen.getByRole('img', { name: 'Slashing' })).toBeInTheDocument();
  });
});

describe('RolledDie', () => {
  const drawn = (name: string) => [...screen.getByRole('img', { name }).querySelectorAll('[data-die-drawing]')].map((d) => /d\d+-\d+/.exec(d.getAttribute('data-die-drawing')!)?.[0]);

  it('shows a d100 as two d10, the tens and the ones', () => {
    render(<><RolledDie faces={100} value={57} /><RolledDie faces={100} value={100} /><RolledDie faces={100} value={7} /><RolledDie faces={10} value={10} /></>);
    expect(drawn('d100, rolled 57')).toEqual(['d10-5', 'd10-7']);
    expect(drawn('d100, rolled 100')).toEqual(['d10-0', 'd10-0']);
    expect(drawn('d100, rolled 7')).toEqual(['d10-0', 'd10-7']);
    // A plain d10 that rolls ten shows ten.
    expect(drawn('d10, rolled 10')).toEqual(['d10-10']);
  });

  it('falls back to a box of the same size under 24 px and for a die without a drawing', () => {
    render(<><RolledDie faces={8} value={5} size={16} /><RolledDie faces={3} value={2} size={48} /><RolledDie faces={7} value={7} /></>);
    for (const [name, value, size] of [['d8, rolled 5', '5', '1rem'], ['d3, rolled 2', '2', '3rem'], ['d7, rolled 7', '7', '2rem']] as const) {
      const die = screen.getByRole('img', { name });
      expect(die).toHaveTextContent(value);
      expect(die.querySelector('[data-die-drawing]')).toBeNull();
      expect((die.firstElementChild as HTMLElement).style).toMatchObject({ height: size, minWidth: size });
    }
  });

  it('colours a natural 20 and 1 of a d20 only, and dims a die that does not count', () => {
    render(<><RolledDie faces={20} value={20} state="critical" /><RolledDie faces={20} value={1} state="fumble" /><RolledDie faces={6} value={1} state="fumble" /><RolledDie faces={20} value={4} state="dropped" /></>);
    expect(screen.getByRole('img', { name: 'd20, rolled 20' })).toHaveClass('text-warning-ink');
    expect(screen.getByRole('img', { name: 'd20, rolled 1' })).toHaveClass('text-danger-ink');
    expect(screen.getByRole('img', { name: 'd6, rolled 1' })).toHaveClass('text-die');
    expect(screen.getByRole('img', { name: 'd20, rolled 4, dropped' })).toHaveClass('opacity-45');
  });

  it('writes a subtraction with the minus sign, as the sketches do', () => {
    const { container } = render(<DiceTerm groups={[{ expression: '1d6-1' }]} />);
    expect(container.textContent).toBe('1d6 − 1');
  });
});
