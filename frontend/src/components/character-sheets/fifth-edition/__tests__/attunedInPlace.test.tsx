/**
 * Dev picture A1 (/dev/vergleich?q=A1): with `attunedInPlace` there is no Attuned group, an attuned item carries the badge where it stands,
 * the count stands beside the Equipment title and the open inventory row has the Attuned switch. Without the flag nothing changes.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { EquipmentPlaces } from '../components/EquipmentPlaces';
import { InventoryList } from '../components/InventoryList';
import type { SheetLive } from '../sheetLive';

vi.mock('@/services/api', () => ({ api: {}, default: {} }));

const ROWS: FifthEditionInventoryItem[] = [
  { name: 'Ring of Protection', kind: 'ring', quantity: 1, requiresAttunement: true, attuned: true, equipped: true },
  { name: 'Cloak of Protection', kind: 'wondrous', quantity: 1, requiresAttunement: true },
];
const groups = () => [...document.querySelectorAll('[data-equipment-places] h4')].map((h) => h.textContent);

describe('attunedInPlace', () => {
  it('off: the Attuned group, no badge', () => {
    render(<EquipmentPlaces inventory={ROWS} />);
    expect(groups().some((g) => g?.startsWith('Attuned'))).toBe(true);
    expect(document.querySelector('[data-attune-badge]')).toBeNull();
  });

  it('on: no Attuned group, the ring is under Also worn with the badge, the count beside the title', () => {
    render(<EquipmentPlaces inventory={ROWS} attunedInPlace />);
    expect(groups()).toEqual(['Also worn']);
    expect(document.querySelectorAll('[data-attune-badge]')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: /Equipment/ })).toHaveTextContent('1 of 3 attuned');
  });

  it('on: the open row of an item that needs it has the switch, which attunes through the attuned place', () => {
    const pickEquipment = vi.fn();
    render(<InventoryList inventory={ROWS} attunedInPlace attunementMax={3} live={{ pickEquipment } as unknown as SheetLive} />);
    fireEvent.click(screen.getByRole('button', { name: /^Details of Cloak of Protection/ }));
    const toggle = screen.getByRole('switch', { name: /Cloak of Protection/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Takes one of 3 places, 2 free')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(pickEquipment).toHaveBeenCalledWith('attuned', null, { index: 1, name: 'Cloak of Protection' });
  });

  it('on: at the limit the switch stays a switch, off and disabled, the reason on its second line; an attuned one stays switchable', () => {
    const full: FifthEditionInventoryItem[] = [
      { name: 'Ring of Protection', kind: 'ring', quantity: 1, requiresAttunement: true, attuned: true },
      { name: 'Cloak of Protection', kind: 'wondrous', quantity: 1, requiresAttunement: true },
    ];
    render(<InventoryList inventory={full} attunedInPlace attunementMax={1} live={{ pickEquipment: vi.fn() } as unknown as SheetLive} />);
    fireEvent.click(screen.getByRole('button', { name: /^Details of Cloak of Protection/ }));
    expect(screen.getByRole('switch', { name: /Cloak of Protection/ })).toBeDisabled();
    expect(screen.getByText('Limit reached, 1 of 1 attuned')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Details of Ring of Protection/ }));
    expect(screen.getByRole('switch', { name: /Ring of Protection/ })).toBeEnabled();
  });

  it('off: no switch, the old hint', () => {
    render(<InventoryList inventory={ROWS} live={{ pickEquipment: vi.fn() } as unknown as SheetLive} />);
    fireEvent.click(screen.getByRole('button', { name: /^Details of Cloak of Protection/ }));
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText('Requires attunement')).toBeInTheDocument();
  });
});
