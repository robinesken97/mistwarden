// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * The turn economy, standard actions, Grapple and Shove contests and reaction
 * cards, as the server sends and takes them (backend services/turnEconomy.ts,
 * services/reactions.ts, validators/economy.ts).
 */

/**
 * What a combatant has spent since its turn began: `initiative.state`
 * combatants[].economy. `action`, `bonus` and `reaction` are true once spent;
 * `movementFt` is the feet moved this turn (the budget is the speed, doubled
 * while `dashed`). All are cleared at the combatant's own turn start.
 */
export interface TurnEconomy {
  action: boolean;
  bonus: boolean;
  reaction: boolean;
  movementFt: number;
  /** Dash taken: the movement budget is doubled for the rest of the turn. */
  dashed?: boolean;
  /** Disengage taken: leaving a foe's reach asks for no opportunity attack this turn. */
  disengaged?: boolean;
  /** Ready taken: the trigger the reaction waits for, until the DM fires it or the next turn starts. */
  readied?: { trigger: string };
  /** Climbing or swimming: without that speed each foot costs 1 extra (utils/movementCost.ts). Walking where absent. */
  moving?: 'climb' | 'swim';
}

/** The standard actions `economy.use` takes. Grapple and Shove are contests (`contest.start`). */
export type StandardAction = 'dash' | 'disengage' | 'dodge' | 'help' | 'hide' | 'ready' | 'search' | 'useObject';

/**
 * `economy.use`. `slot: 'bonus'` spends the bonus action (Cunning Action).
 * In `standardActions: 'suggest'` the card asks first and sends `spend: false`
 * when the player keeps the slot; `auto` always spends, `manual` never does.
 * Ready needs `trigger`.
 */
export interface EconomyUseRequest {
  tokenId: string;
  /** `standUp`: no action; half the speed from the movement, and prone comes off (backend services/turnEconomy.ts). */
  action: StandardAction | 'standUp';
  slot?: 'action' | 'bonus';
  spend?: boolean;
  trigger?: string;
}

/** `economy.set`: the economy by hand; `readied: null` drops a readied action. */
export interface EconomySetRequest {
  tokenId: string;
  patch: Partial<Pick<TurnEconomy, 'action' | 'bonus' | 'reaction' | 'movementFt' | 'dashed' | 'disengaged'>> & {
    readied?: null;
    /** null: walking again. */
    moving?: 'climb' | 'swim' | null;
    /** DM only: the combatant is surprised (no move, action or reaction on its first turn). */
    surprised?: boolean;
  };
}

export type EconomyAck = { ok: true; economy: TurnEconomy } | { ok: false; error: string };

export type ContestSkill = 'athletics' | 'acrobatics';
export interface ContestSide { tokenId: string; name: string; skill: ContestSkill | null; total: number | null }

/** A Grapple or Shove contest, as `contest.state` sends it to the DM and the players of both tokens. */
export interface Contest {
  id: string;
  kind: 'grapple' | 'shove';
  /** A shove's choice: knock prone, or push 5 feet. */
  shove: 'prone' | 'push' | null;
  mapId: string;
  attacker: ContestSide;
  target: ContestSide;
  /** Set once both have rolled; the contest is then over. */
  result: null | {
    winner: 'attacker' | 'target';
    /** The Grappled or Prone effect: in force, held for the DM, or to be set by hand (also a push). */
    effect: 'applied' | 'pending' | 'byHand' | null;
    text: string;
  };
}

/** `contest.start`. `shove` defaults to prone. */
export interface ContestStartRequest {
  tokenId: string;
  targetTokenId: string;
  mapId: string;
  kind: 'grapple' | 'shove';
  shove?: 'prone' | 'push';
  spend?: boolean;
}

/** `contest.roll`: the attacker rolls Athletics, the target Athletics or Acrobatics; `expression` as for dice.roll ("1d20+5"). */
export interface ContestRollRequest {
  contestId: string;
  side: 'attacker' | 'target';
  skill: ContestSkill;
  expression: string;
}

export type ContestAck = { ok: true; contest: Contest } | { ok: false; error: string };

/** A reaction card, `reaction.offer`: to the DM and the player of the reacting token. */
export interface ReactionOffer {
  id: string;
  kind: 'opportunityAttack' | 'ready';
  reactorTokenId: string;
  mapId: string;
  reactorName: string;
  /** The creature leaving reach; null for a readied action. */
  triggerTokenId: string | null;
  triggerName: string | null;
  /** One line for the card. */
  text: string;
  /** The automation mode it was offered in: `auto` opens the card at once, `suggest` waits to be tapped. */
  mode: 'auto' | 'suggest' | 'manual';
  /** When it counts as Skip (ms since the epoch), or null for no limit. */
  expiresAt: number | null;
}

/** `reaction.resolved`: the card closed. */
export interface ReactionResolved { id: string; choice: 'use' | 'skip'; by: 'player' | 'dm' | 'timeout' }

export type ReadyFireAck = { ok: true; offer: ReactionOffer } | { ok: false; error: string };
