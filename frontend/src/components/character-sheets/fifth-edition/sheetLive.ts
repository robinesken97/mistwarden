// Added for Mistwarden on 2026-12-11.
/**
 * The taps a 5E sheet offers its owner and the GM (slice 2a): hit points,
 * death saves, slots, casting, items, coins, conditions and XP. Each is one
 * move saved through useSheetActions' saveSheet. Without `live` the sheet is
 * read-only, as for a player reading another's sheet.
 */
import type { SlotAutomation } from '@/utils/sheetMechanics';

export interface CastRequest {
  name: string;
  /** The spell's own level; 0 for a cantrip. */
  spellLevel: number;
  /** The slot level it is cast at; null for a cantrip or a ritual cast as one. */
  slotLevel: number | null;
  ritual: boolean;
  /** Whether the slot is spent: auto always, suggest when the player said yes, manual never. */
  spend: boolean;
}

export interface SheetLive {
  hitPoints: (kind: 'damage' | 'heal' | 'temp', amount: number) => void;
  setMaxHitPoints: (maximum: number) => void;
  toggleDeathSave: (kind: 'successes' | 'failures', index: number) => void;
  markSlot: (level: number, use: boolean) => void;
  cast: (request: CastRequest) => void;
  slotsOnCast: SlotAutomation;
  /** Equip or attune, each on its own: one tap never changes the other. */
  toggleItemStatus: (index: number, name: string, kind: 'equip' | 'attune') => void;
  drinkItem: (index: number, name: string) => void;
  changeCoins: (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', delta: number) => void;
  toggleCondition: (condition: string) => void;
  changeExhaustion: (delta: number) => void;
  /** The GM awards XP. */
  awardXp?: (amount: number) => void;
}
