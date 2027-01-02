// Added for Mistwarden on 2027-01-01.
/**
 * Whether something kept in the page can be seen now, for what only acts on it (who shows the death saves, which page rolls
 * an owed save by itself). Asked and heard of here, not handed down as a value: the whole character sheet would render
 * again each time its tab comes or goes.
 */
export interface Shown {
  now: () => boolean;
  /** Calls `changed` whenever `now` may say something else; what it returns ends that. */
  on: (changed: () => void) => () => void;
}

export const ALWAYS_SHOWN: Shown = { now: () => true, on: () => () => undefined };
