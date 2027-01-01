// Added for Mistwarden on 2026-12-11.
/**
 * The taps a 5E sheet offers its owner and the GM (slice 2a): hit points,
 * death saves, slots, casting, items, coins, conditions and XP. Each is one
 * move saved through useSheetActions' saveSheet. Without `live` the sheet is
 * read-only, as for a player reading another's sheet.
 */
import type { HeldSpell } from '@/types/economy';
import type { FifthEditionCharacterData, FifthEditionConcentration, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { equipConflicts, handConflict, type EquipConflict, type EquipPlaces, type HandEffectUntil, type HandPick, type ItemRef, type RiderSpend, type RowSeen, type SlotAutomation, type SlotPool } from '@/utils/sheetMechanics';
import type { ReactElement } from 'react';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';
import type { EquipChange } from '@/utils/rules/equipCosts';
import type { MaterialRow, MaterialSpell } from '@/utils/rules/effects/castMaterials';
import type { ComponentMode } from '@/utils/rules/spellComponents';
import type { ItemActions } from '@/components/character/useItemActions';
import type { DamageRollPart, DamageType, HitTraits, Metamagic } from '@/utils/rules/effects';
import type { WeaponMark } from '@/utils/rules/effects/model';

export interface CastRequest {
  name: string;
  /** The library's row it is linked to: the sheet may name it otherwise. */
  id?: string;
  /** The spell's own level; 0 for a cantrip. */
  spellLevel: number;
  /** The slot level it is cast at; null for a cantrip or a ritual cast as one. */
  slotLevel: number | null;
  /** Which kind of slot of that level the player chose, where the sheet has pact slots beside ordinary ones; else a pact slot goes first. */
  slotPool?: SlotPool;
  ritual: boolean;
  /** Whether the slot is spent: auto always, suggest when the player said yes, manual never. */
  spend: boolean;
  /** The player goes on without a material that is missing, or with a save still owed. */
  agreed?: boolean;
  /** Damage rolled with the cast (a higher slot's dice), as a roll of the table's; its total goes into the log line. */
  damage?: { expression: string; purpose: string; damageParts?: DamageRollPart[] };
  /**
   * Healing rolled with the cast (utils/spellHeal.ts): the spell's dice plus the ability modifier plus Disciple of Life, dice at their highest
   * with Supreme Healing (`maximizedBy`). `selfTerms` is what Blessed Healer heals the caster when the target is another creature; the sheet
   * has no target, so the player says it in the Cast at block (`healsOther`); then the sheet heals the caster by them and says so in a line of its own.
   * Sent only where the campaign's Spell slots on cast rule is auto; otherwise the player rolls the heal with its die.
   */
  heal?: { expression: string; purpose: string; terms: BreakdownTerm[]; maximizedBy?: string; selfTerms?: BreakdownTerm[]; healsOther?: boolean; /** Rolled by the server with the request (utils/combatCast.ts): the sheet neither rolls nor logs it. */ onServer?: boolean };
  /** A spell a feature gives without a slot (utils/innateSpells.ts): `spend` then spends the feature's use, not a slot. */
  innate?: { key: string; source: string; /** The level the feature gives it at; absent where nothing knows the spell. */ level?: number };
  /** The spell needs concentration: the sheet concentrates on it, as the campaign's concentration rule allows. */
  concentration?: FifthEditionConcentration;
  /** The player chose to keep the spell already held: the sheet's concentration is left as it is. */
  keepConcentration?: boolean;
  /** The player said no to the effect the cast would put on the caster (effectAsks). */
  noEffect?: boolean;
  /** The server's event of this cast, where it was sent at targets: the caster's effect waits on it (a counter). */
  castEventId?: string;
  /** Its casting time, for the turn's spell rules (utils/spellTurn.ts): action, bonus or reaction; null unknown. */
  cost?: 'action' | 'bonus' | 'reaction' | null;
  /** Metamagic added to the cast (rules/effects/castingOptions.ts): its sorcery points are spent with the slot, and the log line names it. */
  metamagic?: Metamagic[];
  /** Overchannel: the damage rolled with the cast at its most; from the second use after a long rest the caster takes necrotic damage. */
  overchannel?: boolean;
  /** The spell and its library row, for the material components the campaign asks for (rules/effects/castMaterials.ts): a consumed one is taken with the cast. */
  material?: { spell: MaterialSpell; row?: MaterialRow | null };
  /** Called where the sheet takes the cast only after `cast` has answered ("Cast anyway" after a refusal). */
  takenLater?: () => void;
}

/** The result of a healing item, before it is added to the hit points. */
export interface PendingHeal {
  item: string;
  amount: number;
}

/** After damage while concentrating: the save that keeps it, and how it went once rolled. A hidden save's numbers are the GM's. */
export interface ConcentrationCheck {
  dc?: number;
  damage?: number;
  spell: string;
  /** `total` null: decided without a roll. */
  result?: { total: number | null; passed: boolean };
  /** A failed save stored on the sheet or token: an offer in every automation mode, the spell still runs. */
  offer?: boolean;
}

/** Death saves at the table (useDeathSaves): the turn's prompt, and the last outcome said back. */
export interface DeathSaveLive {
  /** This character's turn at 0 hit points, for its owner: Roll death save, or a d20 rolled by hand. */
  due: boolean;
  /** The viewer is the character's owner, not the DM looking on. */
  own?: boolean;
  roll?: () => void;
  rollByHand?: (d20: number) => void;
  /** A proposal to accept (suggest), what to mark (manual) or what was applied (auto). */
  /** `title` and `line`: a rolled d20's proposal in two lines. */
  pending: { text: string; title?: string; line?: string; accept?: () => void } | null;
  dismiss: () => void;
}

export interface SheetLive {
  /** Spends and gives back a feature's pool points (components/character/useFeaturePools.ts). */
  featurePools?: import('@/components/character/useFeaturePools').FeaturePoolActions;
  /** Stabilize and Revive under the Death Saves block. */
  death?: import('@/components/character/useDeathActions').DeathActions;
  /** `critical`: damage from a critical hit, two death save failures at 0 hit points. */
  /** `against`: what the hit is of (its type), so the character's resistances act on it; without it the damage is as typed. */
  hitPoints: (kind: 'damage' | 'heal' | 'temp', amount: number, critical?: boolean, against?: { type: DamageType } & HitTraits) => void;
  setMaxHitPoints: (maximum: number) => void;
  toggleDeathSave: (kind: 'successes' | 'failures', index: number) => void;
  /** Both counts back to none, for marks left over above 0 hit points. */
  clearDeathSaves?: () => void;
  markSlot: (pool: SlotPool, use: boolean) => void;
  /** Resolves with false where the sheet did not take it (no slot left, not saved): nothing is spent then. */
  cast: (request: CastRequest) => void | Promise<unknown>;
  /** A spell let go by its reaction (Ready): its next cast takes no slot, no material and nothing of the turn. */
  letGo?: HeldSpell;
  /** In a fight that counts them: begins a casting time of a minute or more; false where the server refused. Absent: such a spell is cast at once. */
  castLong?: (spell: { id?: string; name: string; slotLevel: number | null; ritual: boolean }) => Promise<boolean>;
  /** Such a spell may be cast at once all the same (Standard actions on Suggest, and the DM). `ownTurn`: a casting can begin now. */
  castAnyway?: { ownTurn: boolean };
  /** The long casting that has had all its turns: that spell is cast like any other now. */
  castingDone?: HeldSpell & { dm?: true };
  /** A spell added or removed (utils/sheetSpells): saved on the sheet as stored now. */
  changeSpells?: (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData) => void;
  /** An innate spell's uses set by hand to `used` spent (a mistaken cast undone). */
  setInnateUsed?: (key: string, used: number) => void;
  slotsOnCast: SlotAutomation;
  /** The creature selected on the map is one this viewer is shown as down (0 hit points): a feature may count healing dice at their highest on it. */
  targetDown?: boolean;
  /** What a missing material component does to a cast: the campaign's `materialComponents` and its Effects rule. Absent: nothing is asked. */
  materials?: { asked: ComponentMode; rule: SlotAutomation; dm: boolean };
  /** What a damage roll uses of feature riders (Sneak Attack's turn, Divine Smite's slot), saved before a roll that spends; false where refused. */
  recordRiders?: (uses: readonly RiderSpend[]) => Promise<boolean>;
  /** A rider used this turn (null: outside a fight) is free again. */
  resetRider?: (name: string, turn: string | null) => void | Promise<boolean>;
  /** Takes one use back and gives its slot back (real dice: switched off again in the same turn). */
  takeBackRider?: (id: string, pool?: SlotPool) => void;
  /** Real dice only: a feature that heals its user with dice (Second Wind). Asks the total, then spends the use and heals. */
  healByHand?: (index: number, icon: ReactElement) => void;
  /** The campaign's concentration rule: auto, suggest (the default) or manual. */
  concentrationMode: SlotAutomation;
  /** Whether the player is asked if this cast's effect on the caster starts (the Effects rule on suggest). */
  effectAsks?: (request: CastRequest) => boolean;
  /** Concentrates on a spell without casting it, by hand (any rule mode). */
  concentrate: (spell: FifthEditionConcentration) => void;
  /** A potion not marked as healing was drunk and rolled: the hit points it might give, waiting for Heal or Dismiss. */
  pendingHeal: PendingHeal | null;
  applyHeal: () => void;
  dismissHeal: () => void;
  /** Ends the concentration held. */
  endConcentration: () => void;
  /** Damage came in while concentrating: the save to make. Null when there is none to show. */
  concentrationCheck: ConcentrationCheck | null;
  /** Rolls the Constitution save of the check; absent where the sheet cannot roll. */
  rollConSave?: () => void;
  dismissConcentrationCheck: () => void;
  /** An item's charges set by hand to `used` spent, no roll and no line: a mistaken Use undone, or one counted that was not tapped. */
  setCharges: (index: number, name: string, used: number) => void;
  /**
   * Spends `charges` of an item's charges (default one) and rolls its `useRoll`, with `useRollPerCharge` for each past
   * the first (utils/sheetMechanics.ts chargedUseRoll). `spend` false rolls without taking them off: by `ammoCharges`,
   * auto always spends, suggest when the player said yes, manual never.
   */
  useItem: (index: number, name: string, charges?: number, spend?: boolean, seen?: RowSeen) => void;
  /** The campaign's ammunition and charges rule (sheetMechanics ammoChargesMode); always set on a live sheet. */
  ammoCharges?: SlotAutomation;
  /** Effects by hand: added with a name and what ends it, ended by id. */
  addEffect: (name: string, until: HandEffectUntil) => void;
  endEffect: (id: string) => void;
  /** Arcane Recovery: one slot back for each level listed, once until the long rest. */
  recoverSlots: (pools: SlotPool[]) => void;
  /**
   * Puts an item in an equipment place, or empties it (`pick` null). `from` is what the player saw there, given on every
   * pick. `makeRoom`: what no longer fits comes off too (Suggest's yes); Auto does so by itself, by hand nothing comes off.
   */
  pickEquipment: (place: keyof EquipPlaces, from: ItemRef | null, pick: HandPick | null, makeRoom?: boolean) => void;
  /** The campaign's Equipment slots rule (sheetMechanics equipSlotsMode). */
  equipSlots?: SlotAutomation;
  /** What the Auto rule last took off ("Shield taken off: Greatsword needs both hands"), until the next pick. */
  equipNote?: string | null;
  /**
   * The foot of an equipment menu in a fight: what a change of each of these kinds costs on this turn, one line for each cost.
   * Absent out of a fight, with no campaign or no socket; undefined where nothing is charged (utils/equipChange.ts equipFootOf).
   */
  equipFoot?: (changes: readonly EquipChange[]) => string | undefined;
  /** Armor Class or speed follows the sheet again: the typed number is dropped for the one worked out (Mistwarden, 2026-12-12). */
  followSheet: (stat: 'armorClass' | 'speed') => void;
  /** Armor Class or speed typed by hand (Mistwarden, 2026-12-23). */
  typeStat?: (stat: 'armorClass' | 'speed', value: number) => void;
  /** A spell prepared or not, by its place in the list and its name (a save applied again after a conflict sets the same state). */
  setPrepared: (index: number, name: string, on: boolean) => void;
  /** A row as the sheet shows it now. What asks first (a menu, a select, a window, a question) keeps it from its opening and gives it back as `seen`; without it a change means the row as it stands at the press. */
  rowSeen?: (index: number) => RowSeen | undefined;
  drinkItem: (index: number, name: string) => void;
  /** Uses one of an item up that is not drunk (a scroll): as drinkItem, said as "uses". Absent, drinkItem does it. */
  useUpItem?: (index: number, name: string) => void;
  /** An item's own actions: scroll, spells from items, ammunition (components/character/useItemActions.tsx). */
  items?: ItemActions;
  /** An item's quantity set from its row (Mistwarden, p12); absent, the row shows the number only. */
  setItemQuantity?: (index: number, name: string, quantity: number, seen?: RowSeen) => void;
  /** The weapon a feature names marked, or its mark taken off (utils/sheetMechanics.ts markWeapon). */
  markWeapon?: (index: number, name: string, mark: WeaponMark, on: boolean) => void;
  /** Rows of the inventory added, changed or removed (Mistwarden, 5d S6); absent, the sheet offers none of it. False when refused. */
  addItems?: (add: (inventory: FifthEditionInventoryItem[]) => FifthEditionInventoryItem[]) => Promise<boolean>;
  /** `was`: the row as it was opened; only what `edited` changes of it is written. */
  changeItem?: (index: number, was: FifthEditionInventoryItem, edited: FifthEditionInventoryItem, seen?: RowSeen) => Promise<boolean>;
  removeItem?: (index: number, name: string, seen?: RowSeen) => Promise<boolean>;
  changeCoins: (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', delta: number) => void;
  /** `amount` coins of `from` changed into `to` at the SRD's rates. */
  /** Fortune dice (utils/fortuneDice.ts): one spent, the DM's count set, a failed death save turned. */
  spendFortuneDie?: () => void;
  setFortuneDice?: (left: number) => void;
  turnDeathSave?: () => void;
  exchangeCoins?: (from: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', to: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', amount: number) => void;
  toggleCondition: (condition: string) => void;
  /** The campaign's movement rule counts feet: standing up from Prone costs them (utils/movementCost.ts movementRule). */
  movementCounted?: boolean;
  changeExhaustion: (delta: number) => void;
  /** The GM awards XP. */
  awardXp?: (amount: number) => void;
  /** Death saves at the table; absent where the sheet is read outside one. */
  deathSave?: DeathSaveLive;
}

/** What a pick in a place leaves too many of, past the item it replaces: what Auto takes off and Suggest asks about. Null where it fits. */
export function pickConflict(inventory: readonly FifthEditionInventoryItem[], place: keyof EquipPlaces, from: ItemRef | null, pick: HandPick | null): EquipConflict | null {
  if (place === 'main' || place === 'off') return handConflict(inventory, place, pick);
  if (place !== 'armor' || !pick) return null;
  const conflict = equipConflicts(inventory, pick.index);
  const takeOff = conflict?.takeOff.filter((armor) => armor.index !== from?.index) ?? [];
  return conflict && takeOff.length ? { ...conflict, takeOff } : null;
}
