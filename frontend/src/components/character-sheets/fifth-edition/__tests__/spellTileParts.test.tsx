// The Spell save DC and Spell attack tiles say what the figure is made of as parts with symbols (Robin, 20.12.), the base without a plus.
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { SpellcastingBlock } from '../components/SpellcastingBlock';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

type Block = Parameters<typeof SpellcastingBlock>[0]['spellcasting'];

describe('the spell tiles', () => {
  it('draw the save DC as Base, Proficiency and the ability with their symbols, and the attack without the base', () => {
    const character = fifthEditionCharacter({ level: 5, proficiencyBonus: 3, spellcasting: { ability: 'Intelligence', slots: {}, spells: [] } });
    const data = character.data as unknown as { spellcasting: Block };
    const { container } = render(<SpellcastingBlock spellcasting={data.spellcasting} character={data as never} />);
    const amounts = (tile: string) => [...container.querySelectorAll(`[data-spell-tile="${tile}"] [data-term-amount]`)].map((el) => el.textContent);
    expect(amounts('dc')).toEqual(['8', '+3', '+0']);
    expect(amounts('attack')).toEqual(['+3', '+0']);
    expect(container.querySelector('[data-spell-tile="dc"] [data-term="proficiency"] svg')).not.toBeNull();
    expect(container.querySelector('[data-spell-tile="dc"] [data-term="ability"] svg')).not.toBeNull();
    // The old line of figures is gone.
    expect(container.querySelector('[data-spell-tile="dc"]')).not.toHaveTextContent('prof 3');
  });
});
