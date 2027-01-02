// Added for Mistwarden on 2026-12-04, rewritten 2026-12-13 for the app's own menu.
/**
 * The shared Select is our own menu (Select.tsx): a combobox button over a
 * hidden native select that holds the value. These check the WAI-ARIA
 * select-only combobox (keys, type-ahead, a press outside), that a choice
 * reaches `onChange` as a native select's change did, and that it works in a
 * Modal (Escape closes only the menu).
 */
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Select } from '../Input';
import Modal from '../Modal';
import { chooseOption, nativeSelect } from '@/test/select';

const CREATURES = ['Bat', 'Bear', 'Boar', 'Cat', 'Wolf'];

function Controlled({ onPick = () => {} }: { onPick?: (v: string) => void }) {
  const [value, setValue] = useState('Bear');
  return (
    <Select aria-label="Creature" name="creature" value={value} onChange={(e) => { setValue(e.target.value); onPick(e.target.value); }}>
      {CREATURES.map((c) => <option key={c} value={c}>{c}</option>)}
    </Select>
  );
}

describe('Select', () => {
  it('is a ghost combobox naming the chosen option, over a hidden native select holding the value', () => {
    render(<Controlled />);
    const box = screen.getByRole('combobox', { name: 'Creature' });
    expect(box).toHaveAttribute('aria-haspopup', 'listbox');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(box).toHaveTextContent('Bear');
    expect(box).toHaveValue('Bear');
    expect(box.className).not.toContain('input-field');
    const native = nativeSelect(box);
    expect(native).toHaveAttribute('name', 'creature');
    expect(native.value).toBe('Bear');
    expect(native).not.toBeVisible();
  });

  it('opens on Enter at the chosen row, moves with the arrows, Home and End, and chooses on Enter', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Controlled onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Creature' });
    box.focus();
    await user.keyboard('{Enter}');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    const list = screen.getByRole('listbox');
    const active = () => document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;
    expect(active()).toBe('Bear');
    expect(within(list).getByRole('option', { name: 'Bear' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(active()).toBe('Cat');
    await user.keyboard('{End}');
    expect(active()).toBe('Wolf');
    await user.keyboard('{Home}');
    expect(active()).toBe('Bat');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenCalledWith('Boar');
    expect(box).toHaveTextContent('Boar');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(box).toHaveFocus();
  });

  it('opens on Space and Alt+Down, and Escape closes it without choosing', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Controlled onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Creature' });
    box.focus();
    await user.keyboard(' ');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}{Escape}');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(box).toHaveFocus();
    expect(onPick).not.toHaveBeenCalled();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Tab}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('jumps by type-ahead: a word typed fast, and one letter again steps through its rows', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Controlled onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: 'Creature' });
    box.focus();
    await user.keyboard('{Enter}');
    const active = () => document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;
    await user.keyboard('wo');
    expect(active()).toBe('Wolf');
    await new Promise((r) => setTimeout(r, 600));
    await user.keyboard('b');
    expect(active()).toBe('Bat');
    await user.keyboard('b');
    expect(active()).toBe('Bear');
    await user.keyboard('b');
    expect(active()).toBe('Boar');
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenLastCalledWith('Boar');
  });

  it('chooses with a click on a row, and a press outside closes it without choosing', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<><Controlled onPick={onPick} /><p>Outside</p></>);
    const box = screen.getByRole('combobox', { name: 'Creature' });
    await user.click(box);
    await user.click(screen.getByRole('option', { name: 'Cat' }));
    expect(onPick).toHaveBeenCalledWith('Cat');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.click(box);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.click(screen.getByText('Outside'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('keeps a native select\'s change for an uncontrolled select with defaultValue, and shows optgroups as labels', () => {
    const onChange = vi.fn((e: React.ChangeEvent<HTMLSelectElement>) => e.target.value);
    render(
      <Select aria-label="Mode" defaultValue="b" onChange={onChange}>
        <optgroup label="Plain"><option value="a">Alpha</option></optgroup>
        <optgroup label="Fancy"><option value="b">Beta</option><option value="c" disabled>Gamma</option></optgroup>
      </Select>
    );
    const box = screen.getByRole('combobox', { name: 'Mode' });
    expect(box).toHaveTextContent('Beta');
    fireEvent.click(box);
    const list = screen.getByRole('listbox', { name: 'Mode' });
    expect(within(list).getByText('Fancy')).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: 'Gamma' })).toHaveAttribute('aria-disabled', 'true');
    chooseOption(box, 'a');
    expect(onChange).toHaveReturnedWith('a');
    expect(box).toHaveTextContent('Alpha');
    expect(nativeSelect(box).value).toBe('a');
  });

  it('shows `display` in place of the option words, and names the button from a <label htmlFor>', () => {
    render(<><label htmlFor="cr">Challenge rating</label><Select id="cr" display="CR" value="" onChange={() => {}}><option value="">Any</option></Select></>);
    const box = screen.getByRole('combobox', { name: 'Challenge rating' });
    expect(box).toHaveTextContent(/^CR$/);
    expect(box).toHaveValue('');
  });

  it('inside a Modal: Escape closes only the menu, a choice leaves the dialog open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} title="Pick"><Controlled /></Modal>);
    // The dialog puts the focus on its first control a frame after it opens.
    await new Promise((r) => requestAnimationFrame(r));
    const box = screen.getByRole('combobox', { name: 'Creature' });
    box.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(box);
    await user.click(screen.getByRole('option', { name: 'Wolf' }));
    expect(box).toHaveTextContent('Wolf');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('lists grouped rows under their group name, each with its tag in the same slot, out of the option name', () => {
    render(
      <Select aria-label="Source" defaultValue="custom:quill">
        <option value="">All sources</option>
        <option value="imported">All imported</option>
        <optgroup label="Books">
          <option value="custom:ash" data-hint="ASH">Ashen Ledger of the Northern Vale</option>
          <option value="custom:quill" data-hint="QUILL">The Long Quill Almanac</option>
        </optgroup>
      </Select>
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
    const menu = screen.getByRole('listbox');
    expect(menu).toHaveTextContent('Books');
    const rows = within(menu).getAllByRole('option');
    expect(rows.map((r) => r.textContent)).toEqual(['All sources', 'All imported', 'Ashen Ledger of the Northern ValeASH', 'The Long Quill AlmanacQUILL']);
    expect(within(menu).getByRole('option', { name: 'The Long Quill Almanac' })).toHaveAttribute('aria-selected', 'true');
    // Every row fills the same three columns (words, tag, check), so the checks line up: words without a tag take two.
    const columns = (r: HTMLElement) => [...r.children].reduce((n, c) => n + (c.classList.contains('col-span-2') ? 2 : 1), 0);
    expect(rows.map(columns)).toEqual([3, 3, 3, 3]);
  });

  it("shows an option's short form when closed and its full words in the menu, never cut off", () => {
    render(
      <Select aria-label="Source" defaultValue="custom:quill">
        <option value="">All sources</option>
        <option value="custom:quill" data-short="QUILL">The Long Quill Almanac of Made-up Things</option>
      </Select>
    );
    const box = screen.getByRole('combobox', { name: 'Source' });
    expect(box).toHaveTextContent(/^QUILL$/);
    expect(box).toHaveValue('custom:quill');
    expect(box.innerHTML).not.toMatch(/truncate|text-ellipsis/);
    fireEvent.click(box);
    const row = within(screen.getByRole('listbox')).getByRole('option', { selected: true });
    expect(row).toHaveTextContent('The Long Quill Almanac of Made-up Things');
    chooseOption(box, '');
    expect(box).toHaveTextContent(/^All sources$/);
  });

  it('takes the focus when a click opens it, as Safari gives a button none', () => {
    render(<Controlled />);
    const box = screen.getByRole('combobox', { name: 'Creature' });
    fireEvent.click(box);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(box).toHaveFocus();
  });

  describe('multiple', () => {
    function Many({ onPick = () => {} }: { onPick?: (v: string[]) => void }) {
      const [value, setValue] = useState<string[]>(['Bear']);
      return (
        <Select aria-label="Creatures" multiple value={value} display={`${value.length} chosen`} menuLook={{ search: { label: 'Search creatures', air: 12 } }}
          onChange={(e) => { const next = Array.from(e.target.selectedOptions, (o) => o.value); setValue(next); onPick(next); }}>
          {[...CREATURES, 'Elk', 'Hawk', 'Owl'].map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
      );
    }

    it('is a multiselectable listbox; a click toggles a row and the menu stays open', () => {
      const onPick = vi.fn();
      render(<Many onPick={onPick} />);
      const box = screen.getByRole('combobox', { name: 'Creatures' });
      fireEvent.click(box);
      const list = screen.getByRole('listbox');
      expect(list).toHaveAttribute('aria-multiselectable', 'true');
      fireEvent.click(within(list).getByRole('option', { name: 'Wolf' }));
      expect(onPick).toHaveBeenLastCalledWith(['Bear', 'Wolf']);
      expect(box).toHaveAttribute('aria-expanded', 'true');
      expect(within(screen.getByRole('listbox')).getAllByRole('option', { selected: true }).map((o) => o.textContent)).toEqual(['Bear', 'Wolf']);
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Bear' }));
      expect(onPick).toHaveBeenLastCalledWith(['Wolf']);
      expect(box).toHaveTextContent('1 chosen');
    });

    it('toggles the row the keys are on with Space and with Enter, and closes on Escape', async () => {
      const user = userEvent.setup();
      const onPick = vi.fn();
      render(<Many onPick={onPick} />);
      const box = screen.getByRole('combobox', { name: 'Creatures' });
      box.focus();
      await user.keyboard('{Enter}');
      // Opens with no row active; the first arrow key activates the first chosen row (Bear), the next one Boar.
      await user.keyboard('{ArrowDown}{ArrowDown}');
      await user.keyboard(' ');
      expect(onPick).toHaveBeenLastCalledWith(['Bear', 'Boar']);
      await user.keyboard('{ArrowDown}{Enter}');
      expect(onPick).toHaveBeenLastCalledWith(['Bear', 'Boar', 'Cat']);
      expect(box).toHaveAttribute('aria-expanded', 'true');
      await user.keyboard('{Escape}');
      expect(box).toHaveAttribute('aria-expanded', 'false');
      expect(box).toHaveFocus();
    });

    it('opens with no row active (nothing filled); the first arrow key, down or up, activates the first chosen row; Enter before it toggles nothing', async () => {
      const user = userEvent.setup();
      const onPick = vi.fn();
      render(<Many onPick={onPick} />);
      const box = screen.getByRole('combobox', { name: 'Creatures' });
      const active = () => document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;
      box.focus();
      await user.keyboard('{Enter}');
      expect(box).toHaveAttribute('aria-expanded', 'true');
      expect(box).not.toHaveAttribute('aria-activedescendant');
      await user.keyboard('{Enter}');
      expect(onPick).not.toHaveBeenCalled();
      await user.keyboard('{ArrowUp}');
      expect(active()).toBe('Bear');
      await user.keyboard('{ArrowUp}');
      expect(active()).toBe('Bat');
    });

    it('a touch on a row toggles it but never makes it the active (filled) row; a mouse over it does', () => {
      render(<Many />);
      const box = screen.getByRole('combobox', { name: 'Creatures' });
      fireEvent.click(box);
      const wolf = within(screen.getByRole('listbox')).getByRole('option', { name: 'Wolf' });
      fireEvent.pointerMove(wolf, { pointerType: 'touch' });
      expect(box).not.toHaveAttribute('aria-activedescendant');
      fireEvent.pointerMove(wolf, { pointerType: 'mouse' });
      expect(box).toHaveAttribute('aria-activedescendant', wolf.id);
    });

    it('keeps a space typed in its search field, and Escape there closes the menu', async () => {
      const user = userEvent.setup();
      const onPick = vi.fn();
      render(<Many onPick={onPick} />);
      const box = screen.getByRole('combobox', { name: 'Creatures' });
      fireEvent.click(box);
      const field = screen.getByRole('searchbox', { name: 'Search creatures' });
      await user.click(field);
      await user.keyboard('b a');
      expect(field).toHaveValue('b a');
      expect(onPick).not.toHaveBeenCalled();
      expect(box).toHaveAttribute('aria-expanded', 'true');
      await user.keyboard('{Escape}');
      expect(box).toHaveAttribute('aria-expanded', 'false');
      expect(box).toHaveFocus();
    });

    it('takes the keys into its search field: Tab goes there, the arrows move over the rows it leaves, Enter toggles, Tab closes and gives the focus back', async () => {
      const user = userEvent.setup();
      const onPick = vi.fn();
      render(<Many onPick={onPick} />);
      const box = screen.getByRole('combobox', { name: 'Creatures' });
      box.focus();
      await user.keyboard('{Enter}');
      await user.tab();
      const field = screen.getByRole('searchbox', { name: 'Search creatures' });
      expect(field).toHaveFocus();
      // "w": Wolf, Hawk and Owl, in the list's order; Enter before an arrow toggles nothing.
      await user.keyboard('w{Enter}');
      expect(onPick).not.toHaveBeenCalled();
      const left = screen.getAllByRole('option').map((o) => o.textContent);
      await user.keyboard('{ArrowDown}{ArrowDown}');
      expect(document.getElementById(field.getAttribute('aria-activedescendant') ?? '')?.textContent).toBe(left[1]);
      await user.keyboard('{Enter}');
      expect(onPick).toHaveBeenLastCalledWith(expect.arrayContaining(['Bear', left[1]]));
      expect(box).toHaveAttribute('aria-expanded', 'true');
      await user.tab({ shift: true });
      expect(box).toHaveAttribute('aria-expanded', 'false');
      expect(box).toHaveFocus();
    });

    it("finds a row by its option's data-short too (a book's tag), which the row does not show", async () => {
      const user = userEvent.setup();
      render(
        <Select aria-label="Source" multiple value={[]} onChange={() => {}} menuLook={{ search: { label: 'Search sources', air: 12 } }}>
          {['Codex', 'Almanac', 'Bestiary', 'Gazetteer', 'Field Guide', 'Primer', 'Atlas'].map((b) => <option key={b} value={b}>{b}</option>)}
          <option value="custom:tol" data-short="TOL">Tome of Lanterns</option>
        </Select>
      );
      fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
      await user.type(screen.getByRole('searchbox', { name: 'Search sources' }), 'tol');
      expect(within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Tome of Lanterns']);
    });
  });

  it('lets Tab walk the controls of a footer, past a disabled field, and closes after the last', async () => {
    const user = userEvent.setup();
    render(
      <Select aria-label="Property" multiple menuColumns={2} value={[]} onChange={() => {}}
        menuFooter={<div><input aria-label="Dead" disabled /><input aria-label="Own" /><button type="button">Add</button></div>}>
        <option value="light">Light</option>
      </Select>
    );
    const box = screen.getByRole('combobox', { name: 'Property' });
    box.focus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(screen.getByLabelText('Own')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByLabelText('Own')).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes when the focus leaves for anything outside its menu, but stays open while it moves into the menu (a search field)', () => {
    const books = ['Codex', 'Almanac', 'Bestiary', 'Gazetteer', 'Field Guide', 'Primer', 'Tome', 'Atlas'];
    render(
      <>
        <Select aria-label="Source" defaultValue="Codex" menuLook={{ search: { label: 'Search books', air: 12 } }}>
          {books.map((b) => <option key={b} value={b}>{b}</option>)}
        </Select>
        <button type="button">Elsewhere</button>
      </>
    );
    const box = screen.getByRole('combobox', { name: 'Source' });
    fireEvent.click(box);
    const search = screen.getByRole('searchbox', { name: 'Search books' });
    // Into the menu: still open.
    fireEvent.blur(box, { relatedTarget: search });
    expect(box).toHaveAttribute('aria-expanded', 'true');
    // Anywhere else (the default path): closed, as before.
    fireEvent.blur(box, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(box).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(box);
    fireEvent.blur(box, { relatedTarget: null });
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });

  it('does not open while disabled', () => {
    render(<Select aria-label="Off" disabled><option>One</option></Select>);
    const box = screen.getByRole('combobox', { name: 'Off' });
    expect(box).toBeDisabled();
    fireEvent.click(box);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('draws an option with data-head as its group\'s head, a row the keys and a click reach', () => {
    render(
      <Select aria-label="Source" multiple value={['a']} onChange={() => undefined}>
        <option value="group" data-head="">Books</option>
        <option value="a">Almanac</option>
      </Select>,
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
    const head = screen.getByRole('option', { name: 'Books' });
    expect(head).toHaveClass('text-ink-secondary');
    expect(head).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('option', { name: 'Almanac' })).not.toHaveClass('text-ink-secondary');
  });

  it('keeps a head while the search leaves a row of its group, and drops a group without one', () => {
    render(
      <Select aria-label="Source" multiple value={[]} onChange={() => undefined} menuLook={{ search: { label: 'Search sources', air: 12 } }}>
        <option value="g1" data-head="">Old books</option>
        {['Almanac', 'Bestiary', 'Codex'].map((n) => <option key={n} value={n}>{n}</option>)}
        <option value="g2" data-head="">New books</option>
        {['Dossier', 'Epic', 'Fable'].map((n) => <option key={n} value={n}>{n}</option>)}
      </Select>,
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search sources' }), { target: { value: 'codex' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Old books', 'Codex']);
  });
});
