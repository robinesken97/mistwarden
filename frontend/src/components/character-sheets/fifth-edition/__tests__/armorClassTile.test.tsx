// Added for Mistwarden on 2026-12-12.
/**
 * Armor Class and Speed where the head and its menu are not already proven: parts, the typed and missing marks in
 * sheet/__tests__/headParts.test, "Use computed" in sheet/__tests__/SheetMenu.test.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

const dex2 = { dexterity: { score: 14, modifier: 2 } };
const withDex = (over: Record<string, unknown>) => {
  const c = fifthEditionCharacter(over);
  const data = c.data as Record<string, unknown>;
  data.stats = { ...(data.stats as object), ...dex2 };
  return c;
};
const live = (): SheetLive => ({ followSheet: vi.fn(), typeStat: vi.fn() } as unknown as SheetLive);
const fact = (word: string) => document.querySelector(`[data-head-facts] [aria-label^="${word} "]`)!;

describe('armor in use without armor data', () => {
  it('keeps a typed number, offers no Use computed, and says why', () => {
    const chain = [{ name: 'Mithral Armor', equipped: true, notes: 'AC 16, Heavy Armor' }];
    render(<WideSheet character={withDex({ inventory: chain, armorClass: 16 })} live={live()} />);
    expect(fact('AC').getAttribute('aria-label')).toMatch(/^AC 16/);
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Armor Class/ }));
    expect(document.body.textContent).toContain('Armor data is missing, so it cannot be worked out.');
    expect(screen.queryByRole('button', { name: /Use computed/ })).toBeNull();
  });
});

describe('speed in the head', () => {
  it('stays as typed without a base speed, with no mark', () => {
    render(<WideSheet character={fifthEditionCharacter()} />);
    expect(fact('Speed').getAttribute('aria-label')).toBe('Speed 30');
    expect(fact('Speed').querySelector('[data-fact-mark]')).toBeNull();
  });

  it('works out the speed from the base speed and armor', () => {
    const plate = [{ name: 'Plate', equipped: true, armor: { kind: 'heavy', base: 18, strengthReq: 15 } }];
    render(<WideSheet character={fifthEditionCharacter({ inventory: plate, baseSpeed: 30, speedMode: 'computed', speed: 20 })} />);
    expect(fact('Speed').getAttribute('aria-label')).toBe('Speed 20');
  });
});
