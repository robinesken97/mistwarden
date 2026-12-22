// Added for Mistwarden on 2026-12-19.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SpellAndLevel from '../SpellAndLevel';

// Brief 13b: the level never stands alone on a line; it is glued to the spell name's last word.
describe('SpellAndLevel', () => {
  it('keeps the last word of the name and the level in one unbreakable piece', () => {
    const { container } = render(<SpellAndLevel name="Meteor Swarm" level="9th level" />);
    const glued = container.querySelector('.whitespace-nowrap');
    expect(glued?.textContent).toBe('Swarm 9th level');
    expect(container.textContent).toBe('casts Meteor Swarm 9th level');
  });

  it('glues a one-word name whole', () => {
    const { container } = render(<SpellAndLevel name="Fireball" level="3rd level" />);
    expect(container.querySelector('.whitespace-nowrap')?.textContent).toBe('Fireball 3rd level');
  });

  it('with glueVerb "casts" goes with the symbol and the first word, the level with the last', () => {
    const { container } = render(<SpellAndLevel name="Meteor Swarm" level="9th level" glueVerb />);
    expect([...container.querySelectorAll('.whitespace-nowrap')].map((e) => e.textContent)).toEqual(['casts Meteor', 'Swarm 9th level']);
    expect(container.textContent).toBe('casts Meteor Swarm 9th level');
  });

  it('with glueVerb a one-word name may leave "casts" behind, where the line has no room for all of it', () => {
    const { container } = render(<SpellAndLevel name="Fireball" level="3rd level" glueVerb />);
    expect([...container.querySelectorAll('.whitespace-nowrap')].map((e) => e.textContent)).toEqual(['Fireball 3rd level']);
    expect(container.textContent).toBe('casts Fireball 3rd level');
  });
});
