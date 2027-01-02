// Added for Mistwarden on 2027-01-02.
/**
 * The one Undo of the table: what this person did here, newest last. Whatever can be taken back registers with `did`; the key, the arrow
 * in the top bar and its list all step through it (hooks/useTableUndo.ts says what came of it).
 *
 * Most steps come from the server (`undo.step`): it keeps what a token, a sheet, an effect or the order was, and says whether it may
 * still be taken back. A step holds its words, never a picture of the table, so nothing here can overwrite what somebody changed since.
 */

import { create } from 'zustand';

/** What came of a step; empty words: the step has told it itself. `gone`: it cannot be taken back any more, and leaves the list. */
export type Taken = { ok: true; said: string } | { ok: false; error: string; gone?: true };
type Take = () => Promise<Taken>;

/** What a step was, for the symbol before its words (StepSymbol): the server's own kinds, and those of a step this page makes. `name`: of its condition, effect, spell or weapon. */
export interface StepSign {
  kind: 'move' | 'condition' | 'effect' | 'hp' | 'xp' | 'added' | 'deleted' | 'hidden' | 'shown' | 'initiative' | 'turn' | 'other' | 'spell' | 'weapon' | 'attack' | 'save' | 'heal' | 'class' | 'species' | 'background';
  name?: string;
}
export interface UndoStep { label: string; sign?: StepSign; undo: Take; /** Do it again after an undo; none where that is not possible. */ redo?: Take; /** Its name for `forget`. */ key?: string }
interface Kept extends UndoStep { id: number }

/** The history of a map tool that is up (walls, fog, paint): its steps come first. `what` stands after "Undo". */
export interface ToolHistory { what: string; undo?: () => void; redo?: () => void; /** A held key goes on through it. */ held?: boolean }

export const STEPS_MAX = 30;

interface UndoState {
  steps: Kept[];
  undone: Kept[];
  tool: ToolHistory | null;
  /** Attacks and casts this page asked for or applied, by event id, until they are applied and a step (useCombatUndo). */
  events: readonly string[];
  didEvent: (id: string) => void;
  /** The event is a step now, or never will be. */
  eventStood: (id: string) => void;
  /** Register what was done. */
  did: (step: UndoStep) => void;
  /** The steps of these keys were taken back elsewhere (a message's own Undo). */
  forget: (keys: readonly string[]) => void;
  /** Take back a step, the newest by default, or do the last one again; null where there is none. */
  take: (how?: { id?: number; again?: true }) => Promise<(Taken & { again: boolean; redoable: boolean }) | null>;
  clear: () => void;
}

let lastId = 0;
/** One after the other: a second press takes the step before, never the same one twice. */
let line: Promise<unknown> = Promise.resolve();

export const useUndo = create<UndoState>()((set, get) => ({
  steps: [],
  undone: [],
  tool: null,
  events: [],
  didEvent: (id) => set((s) => (s.events.includes(id) ? s : { events: [...s.events, id].slice(-STEPS_MAX) })),
  eventStood: (id) => set((s) => ({ events: s.events.filter((kept) => kept !== id) })),
  did: (step) => set((s) => ({ steps: [...s.steps, { ...step, id: ++lastId }].slice(-STEPS_MAX), undone: [] })),
  forget: (keys) => set((s) => ({ steps: s.steps.filter((step) => !step.key || !keys.includes(step.key)) })),
  take: ({ id, again } = {}) => {
    const run = async () => {
      const [from, to] = again ? (['undone', 'steps'] as const) : (['steps', 'undone'] as const);
      const list = get()[from];
      const step = id === undefined ? list[list.length - 1] : list.find((s) => s.id === id);
      if (!step) return null;
      const taken = await (again ? step.redo! : step.undo)().catch((): Taken => ({ ok: false, error: 'That could not be taken back. Try again.' }));
      // Cleared meanwhile: another campaign's list is not added to.
      if ((taken.ok || taken.gone) && get()[from].includes(step)) {
        set((s) => ({ [from]: s[from].filter((kept) => kept !== step), ...(taken.ok && step.redo && { [to]: [...s[to], step].slice(-STEPS_MAX) }) }));
      }
      // A refusal names the step first: by keyboard nobody has just read which one it was.
      return { ...(taken.ok || !taken.error ? taken : { ...taken, error: `${step.label}. ${taken.error}` }), again: !!again, redoable: !!step.redo };
    };
    const mine = line.then(run);
    line = mine;
    return mine;
  },
  clear: () => set({ steps: [], undone: [], events: [] }),
}));
