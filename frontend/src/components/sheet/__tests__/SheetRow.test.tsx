import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SheetRow, { SheetRowButton } from '../SheetRow';

const fireball = { school: '3rd-level evocation', text: 'A bright streak flashes.', source: 'SRD 5.1' };

function Two({ onUse }: { onUse: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const row = (name: string) => (
    <SheetRow symbol="*" title={name} details={fireball} open={key === name} onToggle={() => setKey((k) => (k === name ? null : name))}
      trailing={<SheetRowButton onClick={onUse}>Cast</SheetRowButton>} />
  );
  return <>{row('Fireball')}{row('Ice Storm')}</>;
}

describe('SheetRow', () => {
  it('opens one row at a time and keeps the control outside the title button', () => {
    const onUse = vi.fn();
    render(<Two onUse={onUse} />);
    const first = screen.getByRole('button', { name: 'Fireball' });
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Source:')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ice Storm' }));
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByText('Source:')).toHaveLength(1);

    const cast = screen.getAllByRole('button', { name: 'Cast' })[0]!;
    fireEvent.click(cast);
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(cast.parentElement?.closest('button')).toBeNull();
    expect(first).toHaveAttribute('aria-expanded', 'false');
  });

  // jsdom has no text-box: the class is what keeps a name over two lines from growing up into the row above.
  it('trims the title button itself, as a block', () => {
    render(<Two onUse={() => {}} />);
    expect(screen.getByRole('button', { name: 'Fireball' })).toHaveClass('block', 'min-h-0!', '[text-box:trim-both_cap_alphabetic]');
  });

  it('has no title button without details, and marks only a bonus action, a reaction or a longer cast', () => {
    const { rerender } = render(<SheetRow symbol="*" title="Extra Attack" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    rerender(<SheetRow symbol="*" title="Shield" mark="reaction" />);
    expect(screen.getByRole('img', { name: 'Reaction' })).toBeInTheDocument();
  });

  it('draws the glyph in a green or red ring in ink, whatever colour it brings', () => {
    render(<><SheetRow symbol={<i>helps</i>} tone="helps" title="Aid" /><SheetRow symbol={<i>harms</i>} tone="harms" title="Bane" /></>);
    for (const glyph of ['helps', 'harms']) expect(screen.getByText(glyph).parentElement!.className).toContain('[&>*]:text-ink!');
  });

  it('leaves a plain or concentration ring its glyph\'s own colour', () => {
    render(<><SheetRow symbol={<i>plain</i>} title="Mage Armor" /><SheetRow symbol={<i>holds</i>} tone="concentration" title="Bless" /></>);
    for (const glyph of ['plain', 'holds']) expect(screen.getByText(glyph).parentElement!.className).not.toContain('text-ink!');
  });

  it('dims the circle of a row out of use, never what holds its badge or mark', () => {
    render(<><SheetRow symbol={<i>armor</i>} title="Leather armor" warnings={['Not proficient.']} dim /><SheetRow symbol="*" title="Shield" mark="reaction" dim /></>);
    expect(screen.getByText('armor').parentElement!.className).toContain('opacity-[.42]');
    for (const name of ['Warning: Not proficient.', 'Reaction']) expect(screen.getByRole('img', { name }).closest('[class~="opacity-[.42]"]')).toBeNull();
  });

  it('puts its actions in the opened panel above the source, and one warning badge on the ring', () => {
    render(<SheetRow symbol={<svg />} title="Leather armor" mark="bonus" warnings={['Two suits of armor.', 'Not proficient.']} open onToggle={() => {}}
      details={{ text: 'Light armor.', actions: <button type="button">Take off</button>, source: 'SRD 5.1' }} />);
    const action = screen.getByRole('button', { name: 'Take off' });
    expect(action.compareDocumentPosition(screen.getByText('Source:')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const badge = screen.getByRole('img', { name: 'Warning: Two suits of armor. Not proficient.' });
    // The badge takes the mark's place.
    expect(screen.queryByRole('img', { name: 'Bonus action' })).toBeNull();
    fireEvent.click(badge);
    expect(screen.getByRole('tooltip').textContent).toBe('Two suits of armor.\nNot proficient.');
  });

  // jsdom lays nothing out: the classes are what hold the distances and the fills.
  it('keeps 16 px from a group head, 28 to the next one, and lifts its buttons off the opened surface', () => {
    const { container } = render(<SheetRow symbol="*" title="Potion" details={fireball} open onToggle={() => {}} trailing={<SheetRowButton>Use</SheetRowButton>} />);
    const surface = container.querySelector('[data-row-item]')!;
    expect(surface).toHaveClass('[.group-head+&]:mt-4', '[.group-head+[data-attack-entry]>&:first-child]:mt-3', '[.row-group>&:last-child]:mb-7');
    expect(surface.className).toContain('color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))');
    expect(surface.className).toContain('color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))');
    // Every button in it, the die and damage buttons too, not only the ones that carry `bg-fill`.
    expect(surface.className).toContain('[&_button]:[--color-fill:');
  });

  it('draws what is pressed first, before the facts, and ends the panel on the ink of its last line', () => {
    render(<SheetRow symbol="*" title="Potion" open onToggle={() => {}} details={{ first: <button type="button">Drink</button>, facts: [{ label: 'Weight', value: '1 lb' }], source: 'SRD 5.1' }} />);
    const drink = screen.getByRole('button', { name: 'Drink' });
    expect(drink.compareDocumentPosition(screen.getByText('Weight')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Weight').closest('[class*="trim-end"]')).toBeTruthy();
    // A panel of empty wrappers (a viewer's spell with no text) takes no room.
    expect(screen.getByText('Weight').closest('[class*="trim-end"]')!.className).toContain('[&:not(:has(:not(div)))]:hidden');
  });

  it('keeps what belongs to the row between it and its details, closed or opened', () => {
    const draw = (open: boolean) => <SheetRow symbol="*" title="Longsword" details={fireball} open={open} onToggle={() => {}}><button type="button">Roll</button></SheetRow>;
    const { container, rerender } = render(draw(false));
    expect(container.querySelector('[data-row-item]')).toContainElement(screen.getByRole('button', { name: 'Roll' }));
    rerender(draw(true));
    const roll = screen.getByRole('button', { name: 'Roll' });
    expect(container.querySelector('[data-open]')).toContainElement(roll);
    expect(roll.compareDocumentPosition(screen.getByText('Source:')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // jsdom lays nothing out: the heights the observer reads are given.
  it('marks a second line whose text block is taller than the ring, so its symbols keep 12 px of ink', () => {
    const seen: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { seen.push(cb); } observe() {} disconnect() {} });
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) { return this.classList.contains('row-ring') ? 40 : this.textContent?.includes('Fireball') ? 56 : 33; });
    render(<><SheetRow symbol="*" title="Fireball" parts={['150 ft']} /><SheetRow symbol="*" title="Light" parts={['1 hour']} /></>);
    seen.forEach((cb) => cb());
    expect(screen.getByText('150 ft').parentElement).toHaveAttribute('data-tall');
    expect(screen.getByText('1 hour').parentElement).not.toHaveAttribute('data-tall');
    height.mockRestore();
    vi.unstubAllGlobals();
  });
});
