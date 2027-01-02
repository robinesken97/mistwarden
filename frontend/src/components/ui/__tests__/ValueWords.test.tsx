// Added for Mistwarden on 2027-01-01.
/** A value beside its symbol has one look (Robin 1.1.2027): the die, the caster kind and the ability code. */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { CASTER_WORDS } from '@/utils/libraryRowMeta';
import type { CasterKind } from '@/utils/levelUp';
import AbilityWord, { VALUE_WORD } from '../AbilityWord';
import CasterWord from '../CasterWord';
import { DieWord } from '../DieButton';
import { EMPTY_SLOTS } from '../inkGap';

const look = (node: Element | null) => VALUE_WORD.split(' ').every((c) => node?.classList.contains(c));

describe('values beside their symbol', () => {
  it('draws the hit die before its word, in an ability code\'s look', () => {
    const { container } = render(<DieWord die={8} />);
    expect(container.textContent).toBe('d8');
    expect(container.querySelector('svg')?.getAttribute('data-die')).toBe('8');
    expect(look(container.querySelector('[data-die-word]'))).toBe(true);
    expect(look(render(<AbilityWord ability="intelligence" />).container.querySelector('[data-ability-text]'))).toBe(true);
  });

  it('draws another die anew, so its gap to the word is fitted again', () => {
    const { container, rerender } = render(<DieWord die={6} />);
    const first = container.querySelector('svg');
    rerender(<DieWord die={8} />);
    expect(container.querySelector('svg')).not.toBe(first);
  });

  it('writes a die without a drawing of its own as words alone', () => {
    const { container } = render(<DieWord die={7} />);
    expect(container.textContent).toBe('d7');
    expect(container.querySelector('svg')).toBeNull();
  });

  it.each(Object.keys(CASTER_WORDS) as CasterKind[])('gives %s its words, and a gem only to a caster', (kind) => {
    const { container } = render(<CasterWord kind={kind} />);
    expect(container.textContent).toBe(CASTER_WORDS[kind]);
    expect(!!container.querySelector('svg')).toBe(kind !== 'none');
    // Saying there is none, it leaves no empty slot for a symbol either.
    expect(container.querySelector('[data-caster]')!.hasAttribute('data-none')).toBe(kind === 'none');
  });

  it('keeps the slot of a symbol free before a value without one, not before one that says there is none', () => {
    document.body.innerHTML = '<dl><dd><svg data-leads></svg>d8</dd><dd>Strength</dd><dd><span data-none>None</span></dd></dl>';
    const indented = EMPTY_SLOTS.slice(1, EMPTY_SLOTS.lastIndexOf(']:pl-')).replace('&', 'dl').replace(/_/g, ' ');
    expect([...document.querySelectorAll(indented)].map((dd) => dd.textContent)).toEqual(['Strength']);
  });
});
