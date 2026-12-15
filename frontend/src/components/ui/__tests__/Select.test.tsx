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
    // Every row has the same slots (words, tag, check), so the columns line up.
    expect(rows.every((r) => r.children.length === 3)).toBe(true);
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
});
