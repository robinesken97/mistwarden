/**
 * The 5E sheet's body on a phone.
 *
 * On a phone about 300 px is left for a tab's content, and the body was laid
 * out for a desk: two columns of saving throws, three of spell slots and
 * conditions, five coins in a row, a hit dice row of about 280 px of fixed
 * columns, rows of boxes that never wrapped, and text boxes that kept their
 * full width in a row. Below `sm` each now has a layout of its own; from `sm`
 * up the classes that drew the old one are all still there, behind `sm:` where
 * they changed, and a row that wraps on a phone keeps to one line from `sm` up
 * (`sm:flex-nowrap`). A delete button on a row, and the chip that removes a
 * weapon property, are 44 px on a touch screen, as the rest of the app's are. jsdom evaluates no media query, so the classes are
 * asserted; the screenshots show the layout.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const noop = () => Promise.resolve();
const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);

/** The nearest element above `from` whose classes include all of `want`. */
function above(from: Element, want: string[]): Element {
  let at = from.parentElement;
  while (at && !want.every((c) => classes(at).includes(c))) at = at.parentElement;
  if (!at) throw new Error(`nothing above with ${want.join(' ')}`);
  return at;
}

const SPELLCASTING = {
  class: 'Wizard',
  ability: 'Intelligence',
  cantrips: ['Light'],
  slots: { 1: { total: 2, expended: 0 } },
  spells: [{ level: 1, name: 'Shield', prepared: true, ritual: false, concentration: false }],
};

const sheet = () =>
  fifthEditionCharacter({
    attacks: [
      {
        name: 'Spear',
        attackBonus: 4,
        damageRoll: '1d6+2',
        damageType: 'piercing',
        range: 20,
        properties: ['Homebrew'],
        notes: '',
        additionalDamage: [{ label: 'Two-handed', damageRoll: '1d8+2', damageType: 'piercing' }],
      },
    ],
    spellcasting: SPELLCASTING,
    featuresAndTraits: [{ name: 'Second Wind', description: '' }],
    customSkills: [{ name: "Thieves' Tools", ability: 'dexterity', proficient: true, expertise: false }],
  });

async function editorOn(tab?: string) {
  const view = render(<FifthEditionCharacterEditor character={sheet()} onSave={noop} onCancel={vi.fn()} />);
  if (tab) await userEvent.click(screen.getByRole('tab', { name: tab }));
  return view;
}

async function viewOn(tab?: string) {
  const view = render(<FifthEditionCharacterView character={sheet()} />);
  if (tab) await userEvent.click(screen.getByRole('tab', { name: new RegExp(`^${tab}`) }));
  return view;
}

/**
 * `element` changes at `variant` (`@min-[…]:…`), a container query, so the
 * element above it marked `@container` must exist: without one the variant
 * matches nothing and the narrow layout stays at every width.
 */
const followsItsContainer = (element: Element, variant: string) => {
  expect(classes(element)).toContain(variant);
  expect(element.parentElement?.closest('.\\@container')).not.toBeNull();
};

/** A grid that has `phone` columns below sm and `desk` from sm up. */
const columns = (grid: Element, phone: string, desk: string) => {
  expect(classes(grid)).toEqual(expect.arrayContaining(['grid', phone, desk]));
  expect(classes(grid)).not.toContain(desk.replace(/^sm:/, ''));
};

describe('the 5E editor on a phone', () => {
  describe('Stats & Skills', () => {
    it('lists the saving throws in one column, and two from sm up', async () => {
      const { container } = await editorOn();
      columns(above(container.querySelector('#save-strength')!, ['grid']), 'grid-cols-1', 'sm:grid-cols-2');
    });

    it('lets a skill\'s ability go under its name where the row is narrow', async () => {
      const { container } = await editorOn();
      const label = container.querySelector('#skill-prof-intimidation')!.closest('label')!;
      const abbreviation = label.querySelectorAll('span')[2]; // after the chip's dot and the box that centres its words
      expect(abbreviation.previousSibling?.nodeName).toBe('WBR');
    });

    it('wraps Your Own Skills\' Add button under the heading where they do not fit', async () => {
      await editorOn();
      expect(classes(screen.getByRole('heading', { name: 'Your Own Skills' }).parentElement)).toEqual(
        expect.arrayContaining(['flex', 'flex-wrap', 'gap-2', 'sm:flex-nowrap'])
      );
    });
  });

  describe('Combat', () => {
    it('gives the initiative bonus the whole width, and a third of it from sm up', async () => {
      const { container } = await editorOn('Combat');
      columns(above(container.querySelector('#initiative-other-bonus')!, ['grid']), 'grid-cols-1', 'sm:grid-cols-3');
    });

    it('puts a hit dice row\'s class on a line of its own, and keeps the one-line row from sm up', async () => {
      await editorOn('Combat');
      const name = screen.getByLabelText('Class of hit dice 1');
      const row = name.parentElement!;
      const desk = 'sm:grid-cols-[minmax(0,1fr)_5.5rem_3.5rem_0.75rem_3.5rem_1.75rem]';
      expect(classes(row)).toContain(desk);
      expect(classes(row)).not.toContain(desk.replace(/^sm:/, ''));
      expect(classes(name)).toEqual(expect.arrayContaining(['col-span-5', 'sm:col-span-1']));
      // The labels above the rows line up with them at every width.
      const header = screen.getByText('Max', { selector: 'span' }).parentElement!;
      const tracks = (element: Element) => classes(element).filter((c) => c.includes('grid-cols-'));
      expect(tracks(header)).toEqual(tracks(row));
      expect(tracks(row)).toHaveLength(3);
      expect(classes(screen.getByText('Class', { selector: 'span' }))).toEqual(expect.arrayContaining(['col-span-5', 'sm:col-span-1']));
    });

    it('lists the conditions in two columns, and three from sm up', async () => {
      await editorOn('Combat');
      columns(above(screen.getByLabelText('Blinded'), ['grid']), 'grid-cols-2', 'sm:grid-cols-3');
    });

    it('wraps Hit Dice\'s and Attacks & Spellcasting\'s Add buttons under their headings', async () => {
      await editorOn('Combat');
      for (const name of ['Hit Dice', 'Attacks & Spellcasting']) {
        expect(classes(screen.getByRole('heading', { name }).parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-2', 'sm:flex-nowrap']));
      }
      expect(classes(screen.getByText('Other Damage Rolls').parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-2', 'sm:flex-nowrap']));
    });

    it('sizes the chip that removes a weapon property of your own for a finger', async () => {
      await editorOn('Combat');
      expect(classes(screen.getByTitle('Remove "Homebrew"'))).toEqual(
        expect.arrayContaining(['touch-target', 'inline-flex', 'items-center', 'justify-center'])
      );
    });

    it('lets an attack\'s name box shrink beside its delete button', async () => {
      await editorOn('Combat');
      expect(classes(screen.getByLabelText('Name of attack 1'))).toContain('min-w-0');
      expect(classes(screen.getByLabelText('Add a custom weapon property'))).toContain('min-w-0');
    });

    it('puts an extra damage roll\'s "when" on a line of its own, and the row on one line from sm up', async () => {
      await editorOn('Combat');
      const when = screen.getByLabelText('When damage roll 1 applies');
      expect(classes(when.parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'sm:flex-nowrap']));
      expect(classes(when)).toEqual(expect.arrayContaining(['min-w-0', 'basis-full', 'sm:basis-0', 'flex-1']));
      for (const box of [screen.getByLabelText('Damage roll 1'), screen.getByLabelText('Damage type of roll 1')]) {
        expect(classes(box)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'sm:flex-initial', 'w-28']));
      }
    });
  });

  describe('Spells', () => {
    it('stacks the spellcasting class and ability, side by side from sm up', async () => {
      await editorOn('Spells');
      columns(above(screen.getByLabelText('Spellcasting Class'), ['grid']), 'grid-cols-1', 'sm:grid-cols-2');
    });

    it('lists the spell slots in two columns, and three from sm up', async () => {
      const { container } = await editorOn('Spells');
      const card = above(container.querySelector('#spell-slots-1-total')!, ['bg-paper']);
      columns(card.parentElement!, 'grid-cols-2', 'sm:grid-cols-3');
    });

    it('puts a spell\'s level and name on the first line and its boxes under them', async () => {
      await editorOn('Spells');
      const name = screen.getByLabelText('Name of spell 1');
      expect(classes(name)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'basis-[calc(100%-4.25rem)]', 'sm:basis-0']));
      expect(classes(name.parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-3', 'sm:flex-nowrap']));
      expect(classes(name.parentElement)).not.toContain('space-x-3');
    });

    it('wraps the spell list\'s Add button under its heading', async () => {
      await editorOn('Spells');
      expect(classes(screen.getByRole('heading', { name: 'Spells' }).parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-2', 'sm:flex-nowrap']));
    });
  });

  describe('Inventory', () => {
    it('lists the coins three to a row, and five from sm up', async () => {
      const { container } = await editorOn('Inventory');
      columns(above(container.querySelector('#currency-cp')!, ['grid']), 'grid-cols-3', 'sm:grid-cols-5');
    });

    it('lets an item\'s name box shrink, and wraps its tick boxes', async () => {
      await editorOn('Inventory');
      expect(classes(screen.getByLabelText('Name of item 1'))).toContain('min-w-0');
      const ticks = screen.getByText('Requires Attunement').closest('label')!.parentElement;
      expect(classes(ticks)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-x-4', 'sm:flex-nowrap']));
      expect(classes(ticks)).not.toContain('space-x-4');
      expect(classes(screen.getByRole('heading', { name: 'Inventory' }).parentElement)).toEqual(expect.arrayContaining(['flex-wrap', 'gap-2', 'sm:flex-nowrap']));
    });
  });

  describe('Features', () => {
    it('lets a feature\'s name box shrink, and wraps the Add button under the heading', async () => {
      await editorOn('Features');
      expect(classes(screen.getByLabelText('Feature 1 name'))).toContain('min-w-0');
      expect(classes(screen.getByRole('heading', { name: 'Features & Traits' }).parentElement)).toEqual(expect.arrayContaining(['flex-wrap', 'gap-2', 'sm:flex-nowrap']));
    });
  });

  it.each(['Stats & Skills', 'Combat', 'Spells', 'Inventory', 'Features'])('sizes the delete buttons for a finger on %s', async (tab) => {
    await editorOn(tab === 'Stats & Skills' ? undefined : tab);
    const deletes = screen.getAllByRole('button').filter((button) => button.textContent?.trim() === '×');
    expect(deletes.length).toBeGreaterThan(0);
    for (const button of deletes) expect(classes(button)).toEqual(expect.arrayContaining(['touch-target', 'inline-flex', 'items-center', 'justify-center']));
  });
});

describe('the 5E sheet on a phone', () => {
  // The sheet sits in a dialog or page narrower than the screen, so these
  // follow the width of the sheet or their box, not the screen's.
  it('puts the overview in one column, two once the sheet is 56 rem wide', async () => {
    await viewOn();
    const grid = above(screen.getByRole('heading', { name: 'All skills' }), ['grid']);
    followsItsContainer(grid, '@min-[56rem]:grid-cols-2');
    expect(classes(grid)).not.toContain('grid-cols-2');
  });

  it('puts each save under its ability, three abilities to a row and six once their box has room', async () => {
    await viewOn();
    const column = screen.getByText('STR').closest('.flex-col.gap-2\\.5')!;
    const save = screen.getByRole('group', { name: /^Strength Save/ });
    expect(column).toContainElement(save);
    expect(classes(column.parentElement)).toEqual(expect.arrayContaining(['grid', 'grid-cols-3']));
    followsItsContainer(column.parentElement!, '@min-[42rem]:grid-cols-6');
    expect(classes(save)).toContain('pointer-coarse:min-h-11');
  });

  it('writes the attacks as prose, which wraps, its rolls as 44 px dice beside a formula that wraps', async () => {
    render(<FifthEditionCharacterView character={sheet()} onRoll={vi.fn()} />);
    const die = screen.getByRole('button', { name: 'To hit +4' });
    expect(classes(die.parentElement)).toEqual(expect.arrayContaining(['grid', 'grid-cols-[2.75rem_minmax(0,1fr)]']));
    expect(classes(die)).toContain('size-11');
  });

  it('puts Hit Points on a row of its own, the other tiles three and two to a row, all in one once the sheet has room', async () => {
    await viewOn();
    // A tile whose label is an abbreviation stands in a Tooltip wrapper (the full name), which is the grid item.
    const hp = screen.getByText('HP', { selector: '[data-tile-label] span' }).closest('[data-tile-label]')!.parentElement!.parentElement!;
    const tiles = hp.parentElement!;
    expect(classes(tiles)).toContain('grid-cols-6');
    followsItsContainer(tiles, '@min-[45rem]:grid-cols-7');
    expect(classes(hp)).toEqual(expect.arrayContaining(['order-first', 'col-span-6', '@min-[45rem]:col-span-2']));
    const spans = ['AC', 'Speed', 'Initiative', 'Proficiency', 'Hit Dice'].map((label) => classes(screen.getByText(label).closest('[class*="col-span-"]')).find((c) => /^col-span-\d$/.test(c)));
    expect(spans).toEqual(['col-span-2', 'col-span-2', 'col-span-2', 'col-span-3', 'col-span-3']);
  });

  it('puts the death saves label on a line of its own on a phone, the two counts side by side under it, one centred row once there is room', async () => {
    await viewOn();
    const label = screen.getByRole('heading', { name: 'Death Saves' });
    const row = label.parentElement!;
    expect(classes(row)).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', 'min-h-11', 'justify-items-center']));
    expect(classes(label)).toContain('col-span-2');
    followsItsContainer(row, '@min-[34rem]:flex');
  });

  it('keeps every container query off the root, which holds the fixed roll menu', async () => {
    const { container } = await viewOn();
    expect(classes(container.querySelector('[data-sheet-root]'))).not.toContain('@container');
  });

  it('lists the skills in one column, two once their box has room, a row 44 px on a touch screen', async () => {
    await viewOn();
    const row = screen.getByText('Acrobatics').closest('[data-skill-row]')!;
    expect(classes(row)).toContain('pointer-coarse:min-h-11');
    followsItsContainer(row.parentElement!, '@min-[28rem]:columns-2');
    expect(classes(row.parentElement)).toContain('columns-1');
  });

  it('puts the spell save DC and attack side by side, and a spell row\'s tags in its opened part on a phone', async () => {
    await viewOn('Spells');
    const tiles = above(screen.getByText('Spell Save DC'), ['grid']);
    expect(classes(tiles)).toContain('grid-cols-2');
    // Two tiles fill the row at every width: no four-column grid that would leave half of it empty.
    expect(classes(tiles).some((c) => c.includes('grid-cols-4'))).toBe(false);
    expect(tiles.children).toHaveLength(2);
    const row = screen.getByText('Shield').closest('li')!.firstElementChild!;
    expect(classes(row)).toContain('grid-cols-[2.5rem_minmax(0,1fr)_var(--chev)]');
    expect(classes(row).some((c) => c.startsWith('@min-[40rem]:grid-cols-['))).toBe(true);
  });

  it("wraps a level's slot marks", async () => {
    const { container } = await viewOn('Spells');
    const marks = container.querySelector('[data-slot]')!.parentElement;
    expect(classes(marks)).toEqual(expect.arrayContaining(['flex-wrap']));
  });

  it('lists the coins five to a row, and an item row with its count in a column of its own at every width', async () => {
    await viewOn();
    expect(classes(above(screen.getByText('PP'), ['grid', 'gap-2']))).toContain('grid-cols-5');
    const count = document.querySelector('[data-item-qty]')!;
    // The same slots on a phone as on a desktop (StaticLibraryRow slots: the quantity alone, 40 px under 100), no width-dependent track list.
    const row = count.closest('.library-row-slots') as HTMLElement;
    expect(row.style.getPropertyValue('--slots')).toBe('2.5rem');
    expect(classes(row).some((c) => c.startsWith('@min-['))).toBe(false);
  });
});
