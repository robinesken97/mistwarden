// Added for Mistwarden on 2027-01-02.
// The roll whose dice have not turned to the viewer yet: the log holds its figures back until they do (logBlocks.ts `late`).
// Only the dice layer sets it, and only for a roll it really throws.
import { create } from 'zustand';

export const useRollingDice = create<{ /** As utils/diceLog.ts rollKey. */ key: string | null }>(() => ({ key: null }));
