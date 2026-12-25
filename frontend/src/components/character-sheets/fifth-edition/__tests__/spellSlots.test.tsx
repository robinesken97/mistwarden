/**
 * The 5E Spells tab draws any sheet the server holds, and the editor
 * keeps spell slots to what the server stores.
 *
 * A spellcasting block with an ability but no spells or slots threw on the
 * Spells tab. A slot total of millions drew one mark per slot and froze the
 * browser, and more slots used than the total showed a negative number left.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SpellcastingBlock, columnPlaces } from '../components/SpellcastingBlock';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

type Block = Parameters<typeof SpellcastingBlock>[0]['spellcasting'];
const block = (value: Record<string, unknown>) => value as unknown as Block;

function slots(level1: { total: number; expended: number }) {
  const all = Object.fromEntries(
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((level) => [level, { total: 0, expended: 0 }])
  );
  return { ...all, '1': level1 };
}

describe('the Spells tab', () => {
  it('draws a spellcasting block with an ability and nothing else', () => {
    const { container } = render(<SpellcastingBlock spellcasting={block({ ability: 'Wisdom', cantrips: [] })} />);
    expect(container.querySelector('[data-spell-tile="ability"]')).toHaveTextContent('SpellcastingWIS');
    expect(container.querySelector('[data-spell-tile="prepared"]')).toHaveTextContent('Prepared0');
    expect(screen.getByText('No spells recorded')).toBeInTheDocument();
  });

  it('writes a slot total too large to draw as a count', () => {
    const { container } = render(
      <SpellcastingBlock spellcasting={block({ ability: 'Wisdom', slots: slots({ total: 1000, expended: 1 }), spells: [] })} />
    );
    expect(screen.getByText('999 of 1000', { exact: false })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-slot]').length).toBe(0);
  });

  it('draws one mark per slot for a real total', () => {
    const { container } = render(
      <SpellcastingBlock spellcasting={block({ ability: 'Wisdom', slots: slots({ total: 4, expended: 1 }), spells: [] })} />
    );
    expect(screen.getByText('3 of 4', { exact: false })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-slot]').length).toBe(4);
  });

  it('keeps a level without a spell in reach: its head with the slots, then a sentence', () => {
    const { container } = render(
      <SpellcastingBlock spellcasting={block({ ability: 'Wisdom', slots: slots({ total: 2, expended: 0 }), spells: [] })} />
    );
    expect(screen.getByRole('heading', { name: '1st level' })).toBeInTheDocument();
    expect(container.querySelector('[data-spell-level="1"]')).toHaveTextContent('1st level2 of 2No spell prepared.');
  });

  it('never shows fewer than none left', () => {
    render(<SpellcastingBlock spellcasting={block({ ability: 'Wisdom', slots: slots({ total: 2, expended: 3 }), spells: [] })} />);
    expect(screen.getByText('0 of 2', { exact: false })).toBeInTheDocument();
  });
});

describe('spell slots in the editor', () => {
  function openSpells(spellcasting: Record<string, unknown>) {
    render(
      <FifthEditionCharacterEditor
        character={fifthEditionCharacter({ spellcasting })}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onCancel={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('radio', { name: /Spells/ }));
  }

  it(`stops each total at ${SPELL_SLOTS_MAX} and each used box at its total`, () => {
    openSpells({ ability: 'Wisdom', slots: slots({ total: 3, expended: 1 }), spells: [] });
    const totals = screen.getAllByLabelText(/^Level \d slots total$/);
    const used = screen.getAllByLabelText(/^Level \d slots used$/);
    expect(totals).toHaveLength(9);
    expect(totals[0]).toHaveAttribute('max', String(SPELL_SLOTS_MAX));
    expect(used[0]).toHaveAttribute('max', '3');
  });

  it('brings a stored total over the limit, and more used than the total, within it', () => {
    openSpells({ ability: 'Wisdom', slots: slots({ total: 5_000_000, expended: 6_000_000 }), spells: [] });
    expect(screen.getAllByLabelText(/^Level \d slots total$/)[0]).toHaveValue(SPELL_SLOTS_MAX);
    expect(screen.getAllByLabelText(/^Level \d slots used$/)[0]).toHaveValue(SPELL_SLOTS_MAX);
  });

  it('saves no more slots used than the total', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <FifthEditionCharacterEditor
        character={fifthEditionCharacter({ spellcasting: { ability: 'Wisdom', slots: slots({ total: 4, expended: 3 }), spells: [] } })}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('radio', { name: /Spells/ }));
    const total = screen.getAllByLabelText(/^Level \d slots total$/)[0];
    fireEvent.change(total, { target: { value: '2' } });
    fireEvent.blur(total);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0] as { spellcasting: { slots: Record<string, unknown> } };
    expect(saved.spellcasting.slots['1']).toEqual({ total: 2, expended: 2 });
  });

  it('lowers the used count when the total drops below it', () => {
    openSpells({ ability: 'Wisdom', slots: slots({ total: 4, expended: 3 }), spells: [] });
    const total = screen.getAllByLabelText(/^Level \d slots total$/)[0];
    fireEvent.change(total, { target: { value: '2' } });
    fireEvent.blur(total);
    expect(screen.getAllByLabelText(/^Level \d slots used$/)[0]).toHaveValue(2);
  });
});

describe('the order of a level in two columns', () => {
  it('runs down the left column first, which takes the odd one', () => {
    expect(columnPlaces(5)).toEqual([{ col: 1, row: 1 }, { col: 1, row: 3 }, { col: 1, row: 5 }, { col: 2, row: 1 }, { col: 2, row: 3 }]);
    expect(columnPlaces(1)).toEqual([{ col: 1, row: 1 }]);
    expect(columnPlaces(0)).toEqual([]);
  });
});
