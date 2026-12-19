// Added for Mistwarden on 2026-12-19.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SpellAndLevel from '../SpellAndLevel';

// Brief 13b: the level never stands alone on a line, it is glued to the spell name's last word; the symbol is glued to the first (r2, 360 px).
describe('SpellAndLevel', () => {
  it('glues the symbol to the first word and the level to the last, in one box', () => {
    const { container } = render(<SpellAndLevel name="Meteor Swarm" level="9th level" />);
    const glued = [...container.querySelectorAll('.whitespace-nowrap')].map((e) => e.textContent);
    expect(glued).toEqual(['Meteor', 'Swarm 9th level']);
    expect(container.querySelector('.whitespace-nowrap svg')).not.toBeNull();
    expect(container.textContent).toBe('casts Meteor Swarm 9th level');
    expect(container.querySelector('.inline-block.max-w-full')?.textContent).toBe('Meteor Swarm 9th level');
  });

  it('glues a one-word name, its symbol and its level whole', () => {
    const { container } = render(<SpellAndLevel name="Fireball" level="3rd level" />);
    expect(container.querySelectorAll('.whitespace-nowrap')).toHaveLength(1);
    expect(container.querySelector('.whitespace-nowrap')?.textContent).toBe('Fireball 3rd level');
    expect(container.querySelector('.whitespace-nowrap svg')).not.toBeNull();
  });

  it('keeps the words between the first and the last breakable', () => {
    const { container } = render(<SpellAndLevel name="Mordenkainen's Magnificent Mansion" level="7th level" />);
    expect(container.textContent).toBe("casts Mordenkainen's Magnificent Mansion 7th level");
    expect(container.querySelectorAll('.whitespace-nowrap')).toHaveLength(2);
  });
});
