// Added for Mistwarden on 2026-12-25.
// The log lines whose creatures this tab has placed (utils/summoning.ts SummonCast.logKey): their Place creatures goes, also after a reload.
import { create } from 'zustand';
import { optionalSessionStorage } from '@/utils/optionalStorage';

const KEY = 'mistwarden.summons.placed';
const stored = (): string[] => {
  try {
    const list: unknown = JSON.parse(optionalSessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
};

export const usePlacedSummons = create<{ placed: readonly string[] }>(() => ({ placed: stored() }));

export function markSummonPlaced(logKey: string): void {
  const placed = [...usePlacedSummons.getState().placed, logKey].slice(-50);
  usePlacedSummons.setState({ placed });
  optionalSessionStorage.setItem(KEY, JSON.stringify(placed));
}
