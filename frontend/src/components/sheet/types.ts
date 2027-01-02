// Added for Mistwarden on 2026-12-23.
/** What the sheet takes and what its tabs get. */

import type { HitDieRoll } from '@/utils/hitDice';
import type { Character, DiceRolledEvent, InspirationEffect } from '@/types';
import type { SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import type { SheetForetold } from '@/components/character-sheets/fifth-edition/components/ForetoldRolls';
import type { RestKind } from '@/utils/featureUses';
import type { DieUse, HeldDie } from '@/utils/featureBlocks';
import type { Advancement } from '@/types/librarySources';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import type { RollMode } from '@/utils/rollModes';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { Modifiers, SheetCore } from './model/core';
import type { SheetRoll } from './useSheetRoll';
import type { RollTermsOf } from './useSheetRollTerms';

export interface SheetProps {
  /** "One column" (useSheetView) where this browser chose neither way. */
  oneColumnByDefault?: boolean;
  /** Set by the Sheet for its tabs: everything in one column, and nothing rolls (real dice). */
  column?: boolean;
  /** Set by the Sheet for its tabs: the sheet's own page on a wide screen, the groups side by side. */
  wide?: boolean;
  /** The player rolls real dice (the sheet's switch): what a roll came to may be typed. */
  realDice?: boolean;
  character: Character;
  /**
   * The form's values while the sheet holds one (`hp.form`): the sheet opens on the form's stat block, the character's own sheet one tap
   * beside it (sheetForm.ts). Without it the sheet is the character's own.
   */
  form?: SheetForm;
  /** Ends the form the sheet holds, where its values are not here (`form` absent). */
  onRevertForm?: () => void;
  /**
   * The campaign's rule `castInForm` (Rules tab, later from the server; like `playersPushFreely` a boolean): a new cast in a form goes through. Off, the default,
   * a form refuses it (SRD 5.1, Wild Shape and Polymorph), whatever the Equipment slots rule says; Beast Spells casts anyway (druid 18).
   */
  castInForm?: boolean;
  /** Opens the editor, on this step where one is named (EditHost.step). */
  onEdit?: (step?: string) => void;
  /** Called when the user clicks a rollable stat. Omit outside campaign context. */
  onRoll?: SheetRollHandler;
  /**
   * Rolls at the table and gives back whether the roll was made and its
   * result: an attack is rolled through it, so a natural 20 turns its damage
   * chips into the critical hit's. Without it attacks roll through `onRoll`.
   */
  onRollForResult?: (expression: string, purpose: string) => Promise<{ made: boolean; result: DiceRolledEvent | null }>;
  /** The sheet's Roll mode, for every d20 test a click rolls. Normal without one. */
  rollMode?: RollMode;
  /** Changes the Roll mode; given, the header offers Normal, Advantage and Disadvantage. */
  onRollModeChange?: (mode: RollMode) => void;
  /** Spends a hit die and rolls it, once: at the table the server rolls and heals (character.hitdice.spend), off it the page rolls `roll` itself. */
  onSpendHitDie?: (index: number, roll: HitDieRoll) => void | Promise<unknown>;
  /** Offers Print (the print view in a new tab): for a stored character, not a template. */
  printable?: boolean;
  /** Opens the level-up assistant: for the owner and the GM (Mistwarden, 2026-12-06). */
  onLevelUp?: () => void;
  /** Disables the Level up button when the campaign requires GM approval and this character is not yet approved. */
  levelUpDisabled?: boolean;
  /** Short hint shown beside the disabled Level up button (e.g. "Waiting for your GM"). */
  levelUpHint?: string;
  /** Takes back the last level-up; offered while the sheet keeps one. */
  onUndoLevelUp?: () => void;
  /** The DM's yes to the next level, where the campaign asks for it (Campaign.requireLevelUpApproval), and whether it is given. */
  onAllowLevelUp?: (allow: boolean) => void;
  levelUpAllowed?: boolean;
  /**
   * Ticks a feature's uses: its position as collectSheetFeatures lists them,
   * its name, and how many are now spent. For the owner and the GM; without
   * it the uses are shown and not changed (Mistwarden, 2026-12-06).
   */
  onSetFeatureUses?: (index: number, name: string, used: number) => void;
  /** Given, a feature that offers a choice (Fighting Style, Invocations, Metamagic ...) has its Choose button; it takes in the character a pick saved. For the owner and the GM. */
  onChoicesChanged?: (character: Character) => void;
  /** Offers Short rest and Long rest, each confirmed before it changes anything. */
  onRest?: (kind: RestKind) => void;
  /** What the owner and the GM do with the d20s a foretelling feature rolled; without it they are shown to nobody who may not read them. */
  foretold?: SheetForetold;
  /** Rolls a row of the roll menu that spends a feature (a die added to the roll, a granted die, an extra d20); without it the menu lists none. */
  rollWithDie?: (use: DieUse, expression: string, purpose: string) => void;
  /** No campaign's table is open: what only the server can roll is not offered. */
  offTable?: boolean;
  /** Gives up a granted die whose time is over; without it the menu only rolls them. */
  onDropDie?: (die: HeldDie) => void;
  /** The campaign tracks what a character carries; off, the Inventory hides the carried weight and capacity. Default on, as for a sheet without a campaign. */
  trackEncumbrance?: boolean;
  /** The campaign counts inspiration in points; off (or no campaign), it is shown as Yes/No. */
  inspirationAsPoints?: boolean;
  /** What spending inspiration does; with advantage, the roll menu offers "Advantage (use Inspiration)" to whoever may Use it. */
  inspirationEffect?: InspirationEffect;
  /** Spends one inspiration: for the owner (Mistwarden, 2026-12-07). */
  onUseInspiration?: () => void;
  /** Gives (+1) or takes (-1) one inspiration: for the GM. */
  onAdjustInspiration?: (delta: number) => void;
  /** The other player characters a held Inspiration can go to, and the press that hands it over. */
  inspirationAllies?: ReadonlyArray<{ id: string; name: string }>;
  onGiveInspiration?: (to: string) => void;
  /** Hit points, death saves, slots, casting, items, coins, conditions and XP by tap: for the owner and the GM (slice 2a). */
  live?: SheetLive;
  /** How the campaign levels. Milestone hides the XP line; XP shows it, with the GM's award; absent (no campaign) shows it as before. */
  advancement?: Advancement;
  /** The campaign's automation and rule parameters: conditions and exhaustion on rolls, exhaustion on speed. Absent, the defaults (auto, 2014). */
  rollRules?: { automation?: unknown; rules?: unknown; tokenConditions?: string[]; /** Its rolls are secret: the GM-only effects the GM holds count in them. */ secret?: boolean; /** The campaign's edition, "2014" or "2024": the 2024 rules have no prepared-spell table here, so the maximum is the typed one. */ edition?: string };
  /** What a roll of it is made of, for the log; its host's (useSheetRollTerms.ts). */
  rollTerms?: RollTermsOf;
  /** Who plays it while its owner is away, as the head says it (utils/standIns.ts standInNote). */
  standInNote?: string;
  /** The table's: the token the sheet was opened from, and whom it is shown to. */
  tokenId?: string;
  viewerId?: string;
}

export type SheetTabId = 'sheet' | 'inventory' | 'spells' | 'effects';

/** One row of a tab is open at a time; the key is the row's own, held per tab by the sheet. */
export interface OpenRow {
  key: string | null;
  toggle: (key: string) => void;
}

export interface TabProps {
  data: FifthEditionCharacterData;
  mods: Modifiers;
  roll: SheetRoll;
  live?: SheetLive;
  /** The sheet's derivations: roll notes, locks, the form, load and the exhaustion rule. */
  core: SheetCore;
  openRow: OpenRow;
  props: SheetProps;
}
