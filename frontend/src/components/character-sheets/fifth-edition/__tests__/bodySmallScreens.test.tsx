/**
 * The 5E sheet's body on a phone.
 *
 * On a phone about 300 px is left for a tab's content. Below `sm` each part has
 * a layout of its own; from `sm` up the classes that drew the desk one are still
 * there, behind `sm:` where they changed. jsdom evaluates no media query, so the
 * classes are asserted; the screenshots show the layout. The editor's equal
 * columns are listed in character-sheets/__tests__/smallScreenClasses.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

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

  it('lays the spell tiles two to a row on a phone, and a spell row is the shared row with its tags beside the name', async () => {
    await viewOn('Spells');
    const tiles = document.querySelector('[data-spell-tiles]')!;
    expect(classes(tiles)).toContain(tiles.children.length === 3 ? 'grid-cols-3' : 'grid-cols-2');
    // Four in one row only from a sheet wide enough for them.
    expect(classes(tiles).some((c) => c === 'grid-cols-4')).toBe(false);
    const row = screen.getByText('Shield').closest('li')!;
    expect(classes(row)).toEqual(expect.arrayContaining(['row', 'row-lead']));
  });

  it("wraps a level's slot marks", async () => {
    const { container } = await viewOn('Spells');
    const marks = container.querySelector('[data-slot]')!.closest('[role=group], [role=img]');
    expect(classes(marks)).toContain('flex-wrap');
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
