import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import Sheet from '../Sheet';
import { aldric, bear, character, inForm } from './fixtures';

// The first tab is not this test's subject (its attacks ask the server).
const NONE = { sheet: () => null };

afterEach(cleanup);

const lives = (over: object = {}) => ({ typeStat: vi.fn(), followSheet: vi.fn(), setMaxHitPoints: vi.fn(), ...over } as unknown as SheetLive);
const menu = () => fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
const entries = () => within(screen.getByRole('menu', { name: 'Sheet menu' })).getAllByRole('menuitem').map((item) => item.textContent);
const press = (name: RegExp) => fireEvent.click(screen.getByRole('menuitem', { name }));

describe('the sheet menu', () => {
  it('shows a player what the old head offered them, Level up off with its reason', () => {
    const level = vi.fn();
    const edit = vi.fn();
    render(<Sheet content={NONE} character={character(aldric, { campaignId: 'k1' })} live={lives()} onLevelUp={level} levelUpDisabled levelUpHint="Waiting for your DM"
      onEdit={edit} printable onOpenLarge={() => {}} />);
    menu();
    expect(entries()).toEqual(['Biography', 'Level upWaiting for your DM.', 'Edit', 'Change class, race or background', 'Print', 'Open large']);
    press(/Level up/);
    expect(level).not.toHaveBeenCalled();
    press(/Change class, race or background/);
    expect(edit).toHaveBeenCalledWith('class');
  });

  it('gives the GM undo, XP and Inspiration', () => {
    const inspire = vi.fn();
    render(<Sheet content={NONE} character={character({ ...aldric, inspiration: false, experiencePoints: 6500, levelUps: [{}] })} live={lives({ awardXp: vi.fn() })}
      advancement="xp" onUndoLevelUp={() => {}} onAdjustInspiration={inspire} />);
    menu();
    expect(entries().slice(0, 4)).toEqual(['Biography', 'Undo level-up', 'Add XP6500', 'Give Inspiration']);
    press(/Give Inspiration/);
    expect(inspire).toHaveBeenCalledWith(1);
  });

  it.each([[false, /^Allow level 6/, true], [true, /^Take back level 6/, false]])('lets the DM allow the next level where the campaign asks (allowed: %s)', (levelUpAllowed, name, asks) => {
    const allow = vi.fn();
    render(<Sheet content={NONE} character={character({ ...aldric, level: 5 })} live={lives()} onAllowLevelUp={allow} levelUpAllowed={levelUpAllowed} />);
    menu(); press(name);
    expect(allow).toHaveBeenCalledWith(asks);
  });

  it('gives a reader Print and the notes, and nothing to change', () => {
    render(<Sheet content={NONE} character={character()} printable />);
    menu();
    expect(entries()).toEqual(['Biography', 'Print']);
  });

  it('switches between a player\'s characters', () => {
    const run = vi.fn();
    render(<Sheet content={NONE} character={character()} live={lives()} switchTo={[{ name: 'Maren', run }]} />);
    menu();
    press(/Switch to Maren/);
    expect(run).toHaveBeenCalledOnce();
  });

  it('sets the roll mode, and the head says it and ends it on a press', () => {
    const change = vi.fn();
    const at = (rollMode: 'normal' | 'advantage') => <Sheet content={NONE} character={character()} live={lives()} onRoll={() => {}} rollMode={rollMode} onRollModeChange={change} />;
    const { rerender } = render(at('normal'));
    expect(screen.queryByRole('button', { name: /back to Normal/ })).toBeNull();
    menu(); press(/Roll mode/);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Roll mode' })).getByRole('button', { name: 'Advantage' }));
    expect(change).toHaveBeenCalledWith('advantage');
    rerender(at('advantage'));
    fireEvent.click(screen.getByRole('button', { name: 'Roll mode Advantage, back to Normal' }));
    expect(change).toHaveBeenLastCalledWith('normal');
  });

  it('keeps in a form only what is not the own sheet\'s', () => {
    render(<Sheet content={NONE} character={inForm()} form={bear} live={lives({ awardXp: vi.fn() })} advancement="xp" onLevelUp={() => {}} onAdjustInspiration={() => {}} onEdit={() => {}} />);
    menu();
    expect(entries()).toEqual(['Biography', 'Edit']);
  });

  it('types a number by hand and drops it again for the sheet\'s own', () => {
    const live = lives();
    const { rerender } = render(<Sheet content={NONE} character={character({ ...aldric, armorClass: 18, acMode: 'computed' })} live={live} />);
    fireEvent.click(screen.getByRole('button', { name: /^AC / }));
    const field = screen.getByRole('textbox', { name: 'Armor Class' });
    fireEvent.change(field, { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number, 1 or more.');
    fireEvent.change(field, { target: { value: '19' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(live.typeStat).toHaveBeenCalledWith('armorClass', 19);
    rerender(<Sheet content={NONE} character={character({ ...aldric, armorClass: 19, acMode: 'manual' })} live={live} />);
    fireEvent.click(screen.getByRole('button', { name: /^AC / }));
    fireEvent.click(screen.getByRole('button', { name: /^Back to \d+$/ }));
    expect(live.followSheet).toHaveBeenCalledWith('armorClass');
  });

  it('takes what is typed on Enter, not the computed value beside it', async () => {
    const live = lives();
    render(<Sheet content={NONE} character={character({ ...aldric, armorClass: 19, acMode: 'manual' })} live={live} />);
    fireEvent.click(screen.getByRole('button', { name: /^AC / }));
    const field = screen.getByRole('textbox', { name: 'Armor Class' });
    await userEvent.clear(field);
    await userEvent.type(field, '21{Enter}');
    expect(live.typeStat).toHaveBeenCalledWith('armorClass', 21);
    expect(live.followSheet).not.toHaveBeenCalled();
  });

  it('keeps Award off until a number stands in the field', () => {
    const award = vi.fn();
    render(<Sheet content={NONE} character={character({ ...aldric, experiencePoints: 14000, level: 6 })} live={lives({ awardXp: award })} advancement="xp" />);
    menu();
    expect(entries()).toContain('Add XP14.000');
    press(/Add XP/);
    const button = screen.getByRole('button', { name: 'Award' });
    const field = screen.getByRole('textbox', { name: 'XP to award' });
    expect(button).toBeDisabled();
    for (const no of ['x', '0']) {
      fireEvent.change(field, { target: { value: no } });
      expect(button).toBeDisabled();
    }
    fireEvent.change(field, { target: { value: '500' } });
    fireEvent.click(button);
    expect(award).toHaveBeenCalledWith(500);
  });

  it('says in the Speed window that the load is taken off a typed speed', () => {
    render(<Sheet content={NONE} character={character({ ...aldric, inventory: [{ name: 'Anvil', quantity: 1, weight: 500 }] })} live={lives()}
      rollRules={{ rules: { encumbrance: 'variant' } } as never} />);
    fireEvent.click(screen.getByRole('button', { name: /^(Speed|Walk) / }));
    expect(screen.getByRole('dialog').textContent).toContain('The load takes 20 ft off a typed speed.');
  });

  it('opens by a right click on the head, but not on a value that rolls', () => {
    const view = render(<Sheet content={NONE} character={character()} onRoll={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole('button', { name: /Charisma saving throw/ }));
    expect(screen.queryByRole('menu', { name: 'Sheet menu' })).toBeNull();
    fireEvent.contextMenu(view.container.querySelector('[data-sheet-head]')!);
    expect(screen.getByRole('menu', { name: 'Sheet menu' })).toBeTruthy();
  });

  it('shows the notes the old sheet kept, the portrait large on a press', () => {
    render(<Sheet content={NONE} character={character({ ...aldric, portraitUrl: '/p.png', appearance: { age: '34' }, playerName: 'Ann', backstory: 'Sworn to the order.' })} onRoll={vi.fn()} />);
    menu(); press(/Biography/);
    const dialog = screen.getByRole('dialog', { name: 'Biography' });
    expect(dialog).toHaveTextContent('Age34');
    expect(dialog).toHaveTextContent('PlayerAnn');
    expect(dialog).toHaveTextContent('Sworn to the order.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Portrait of Aldric' }));
    expect(screen.getByRole('img', { name: 'Portrait of Aldric' })).toBeTruthy();
  });

  it('has both rests, and the numbers of the head in no entry', () => {
    const rest = vi.fn();
    render(<Sheet content={NONE} character={character()} live={lives()} onRest={rest} />);
    menu();
    expect(entries()).toEqual(['Biography', 'Short rest', 'Long rest']);
    press(/Short rest/);
    menu(); press(/Long rest/);
    expect(rest.mock.calls).toEqual([['short'], ['long']]);
  });

  it('leaves Armor Class and Speed to read where nothing can be changed, and in a form', () => {
    const view = render(<Sheet content={NONE} character={character()} />);
    expect(screen.queryByRole('button', { name: /^(AC|Speed) / })).toBeNull();
    expect(screen.getByRole('group', { name: /^AC 18/ })).toBeTruthy();
    view.unmount();
    render(<Sheet content={NONE} character={inForm()} form={bear} live={lives()} />);
    expect(screen.queryByRole('button', { name: /^(AC|Walk|Speed) / })).toBeNull();
  });

  it('says in the Roll mode window how one roll alone gets advantage', () => {
    render(<Sheet content={NONE} character={character()} live={lives()} onRoll={() => {}} onRollModeChange={vi.fn()} />);
    menu(); press(/Roll mode/);
    expect(screen.getByText('For one roll only, press and hold its number on the sheet and choose there.')).toBeTruthy();
  });

  it('calls Inspiration by its SRD name', () => {
    render(<Sheet content={NONE} character={character()} />);
    expect(screen.getByRole('button', { name: 'Inspiration' })).toBeTruthy();
  });
});
