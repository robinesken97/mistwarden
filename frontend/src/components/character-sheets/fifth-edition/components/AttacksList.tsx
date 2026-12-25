/**
 * AttacksList Component
 *
 * The sheet's Actions and Reactions. An attack is read by a screen reader as a stat block writes it
 * ("Longsword. Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 1d8+3 slashing damage."); on screen, as the approved
 * ride mock draws it (2026-12-14), its roll lines: the die that rolls the
 * attack beside its bonus, the die that rolls the damage beside the formula
 * with the riders that are on and the damage types under it. Then the running
 * spells' riders on the attack (Hunter's Mark, Divine Favor), each with a
 * switch. Then the actions every creature has (in a fight the turn card,
 * StandardActions), and Opportunity Attack with
 * the melee attacks the character has to hand.
 *
 * Worked-out attacks (utils/rules/effects/attacks.ts: an equipped weapon, a
 * feature's attack) are drawn in the same layout after the stored ones.
 *
 * Calculation look B (Robin 20.12.): an attack is a name with its facts as parts under it and one ruled row per roll (to hit, each
 * damage line), a stored one and a form's too. A worked-out one has an arrow at its name that opens what the numbers are made of, as
 * parts on one line in each row (attackParts.tsx); the arrow's state is kept by the sheet. "Own values" (it was Make manual) is in
 * the editor. After a natural 20 on an attack, its damage rolls the critical hit (every die twice, the riders' too), named "Critical" in the log.
 */

import React from 'react';
import { ChevronDown, Play, Sword } from 'lucide-react';
import { DiceFigure, FactsLine, Parts, addableRiders, castableExtras, type CastableExtra, damageTerms, dieTips, optionTerm, riderDiceOf, toHitTerms, typedWeaponAttack } from './attackParts';
import { PartsLine, WeaponFact } from '@/components/ui/TermParts';
import type { FifthEditionAttack, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { formulaInWords } from '@/utils/rollFormula';
import {
  attackIgnores, attackNotes, attackOptions, attackReach, critDiceOf, sneakWeaponOf, critExpression, OFF_HAND, optionRider, readDamageType, RECKLESS, recklessEffect,
  RIDER_OFF_NO_TARGET, UNARMED_STRIKE, type AttackOptionOffer, type AttackRider, type AttackTarget, type DamageType, type DerivedAttack, type SourcedModifier,
} from '@/utils/rules/effects';
import { TWO_HANDED_LINE, twoHandedMelee } from '@/utils/combatRequests';
import { spellKey } from '@/utils/rules/effects/srdSpells';
import { castTurnKey } from '@/utils/spellTurn';
import { attackDamageRoll, attackFacts, attackRollDice, sheetAttackModifiers, sheetDerivedAttacks, sheetRiders } from '@/utils/sheetAttacks';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { SpellSymbols, useLibraryReadable, useLinkedItems, useLinkedSpells } from './LibraryLink';
import { ArmorNoCasting, DamageTypeName, castBlockOf, useSpellCast, type CastBlock } from './useSpellCast';
import type { SheetLive } from '../sheetLive';
import type { SpellSummary } from '@/types/spells';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { effectLeft } from '@/utils/effectView';
import { effectState, knownStateIcon } from '@/utils/tokenStates';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import { usePending } from '@/hooks/usePending';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import StateIcon from '@/components/ui/StateIcon';
import { carriedSymbol, classPicture, itemSymbol, smiteIcon, spellSymbol, type SpellSymbolSpec } from '@/utils/libraryRowContent';
import type { ItemSummary } from '@/types/items';
import { featureSourceOf } from '@/utils/termElement';
import { alwaysPicks, type RiderOption } from '@/utils/featureBlocks';
import { castSlots, riderTurn, riderUsed, ownTurnRider, spendsOnCast, type SlotPool } from '@/utils/sheetMechanics';
import { creatureTypeWord, riderDamage } from '@/utils/rules/fifthEdition';
import { randomId } from '@/utils/uuid';
import { KIND_RING } from '@/utils/spellKinds';
import SlotAdd from './SlotAdd';
import { holdEarlyPress, justShown } from './justShown';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import RollEntry from '@/components/ui/RollEntry';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { itemDisplayName } from '@/utils/libraryRowContent';
import { RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { notARoll, rollTarget, sheetRoll, type SheetRollHandler } from '../../useSheetRolls';
import { SHEET_LINE, CAP, OUT_OF_USE } from '../sheetStyle';
import { SheetHead } from './SheetHead';
import ElementIcon from '@/components/ui/ElementIcon';
import StandardActions, { StandardActionParts, TurnSlotWords } from './StandardActions';

type Attack = FifthEditionAttack;

/** What the Cast rows need beside the sheet, as the Spells tab is given it: the taps, the campaign (its library and edition) and a form's word on casting. */
export interface SheetCasting { live: SheetLive; campaignId: string | null; edition?: string; outOfUse?: { note: React.ReactNode; off: boolean } }
/** The same as one list hands it to its rows: the rule on the buttons, the dice's roll, and the one row whose window is open. */
export type RowCasting = SheetCasting & { block: CastBlock | null; onRollDamage?: AttacksListProps['onRollDamage']; owner: string | null; claim: (row: string) => void };

interface AttacksListProps {
  attacks: Attack[];
  /** For Opportunity Attack: a melee attack named as an item counts while that item is equipped. */
  inventory?: FifthEditionInventoryItem[];
  /** The library items the inventory rows link to, in their order: a linked weapon's symbol before its attack. */
  linkedItems?: readonly (ItemSummary | null)[];
  /**
   * Rolls the attack, a d20 test the sheet's Roll mode applies to. Omit
   * outside campaign context; the dice then only show.
   */
  onRollAttack?: (expression: string, purpose: string) => void;
  /** Rolls a damage line as written. */
  onRollDamage?: SheetRollHandler;
  /** The attacks worked out from the sheet, shown live after the stored ones. */
  derived?: DerivedAttack[];
  /** Which worked-out attacks are opened to their parts (by key) and the arrow's switch; absent, the list keeps its own (lost when it unmounts). */
  opened?: { keys: ReadonlySet<string>; toggle: (key: string) => void };
  /** Absent, the list keeps its own (lost when it unmounts). */
  picks?: RiderPicks;
  /** The attack whose last roll was a natural 20, by name: its damage rolls the critical hit. */
  critFor?: string | null;
  /** The attack whose damage last brought a creature to 0 hit points, by name: its `after: 'critOrKill'` notes are said now. */
  killFor?: string | null;
  /**
   * The attack whose last roll the campaign's Attack and damage rule follows (FifthEditionCharacterView, utils/rules/attackAutomation.ts):
   * `roll` rolls its first damage line once with the riders that are on (auto, a hit), `offer` says to roll it (suggest, or a hit the
   * sheet cannot tell). `at` tells one roll from the next.
   */
  hitFor?: { name: string; then: 'roll' | 'offer'; at: number } | null;
  /** The table's effects on the character: the time a rider's spell has left, and its symbol. */
  applied?: readonly EffectView[];
  /** Effects on the character that only the GM sees, left out of `applied` as the rolls are open: their spells run (no Cast row), their riders are listed and count for nothing. */
  heldBack?: readonly EffectView[];
  /** What an attack's roll menu says beside its numbers: a hidden effect left out of an open roll. */
  hints?: string[];
  /** The riders on every weapon attack (sheetRiders); the worked-out rows' where left out. */
  riders?: AttackRider[];
  /** A spell's school by name, for its ring (the sheet's spell list). */
  symbolOf?: (spell: string) => SpellSymbolSpec | undefined;
  /** The sheet in a fight: the turn card (StandardActions) takes the standard actions' line. */
  turn?: { data: FifthEditionCharacterData; characterId?: string | null; target?: { tokenId?: string; characterId?: string | null; creatureType?: string; name: string; masked?: boolean } };
  /** Where a damage roll saves what it uses of the sheet's feature riders (once per turn, a smite's slot); without it Add only adds. */
  live?: RiderLive;
  /** The sheet's modifiers with the table's effects (sheetAttackModifiers): the options offered on each attack and the lines said with it. */
  mods?: readonly SourcedModifier[];
  /** Casting from a weapon's block, in place; absent (read only, not a caster), a spell that is not running has no Cast row. */
  casting?: SheetCasting;
  /** The character, to put Reckless on it; without one (or a table) Reckless Attack is not offered. */
  characterId?: string | null;
  /** The attacks of a form's stat block: the creature's actions and reactions that are no attack, written out, stand first in each section. The standard actions are then a section of their own (StandardActionsSection). */
  form?: { actions: React.ReactNode; reactions: React.ReactNode };
  /** The character is in a form: said once under the title; `off` turns the attacks' dice off. None of these attacks is one for an Opportunity Attack then. */
  outOfUse?: { note: React.ReactNode; off: boolean };
}

/** A name in a prose entry: bold, upright (no italics in UI text). */
const NAME = 'font-bold text-ink';
/** A symbol inline in 13/18 text, on its cap band (as the dice log's type header). */
const INLINE_SYMBOL = 'mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]';

const formatBonus = (bonus: number): string => (bonus >= 0 ? `+${bonus}` : `${bonus}`);

/** Up to 10 ft (a reach weapon) or no range given: melee. */
const isMelee = (attack: Attack) => attack.range == null || attack.range <= 10;

function attackKind(attack: Attack): string {
  if (attack.range == null) return 'Weapon Attack:';
  return isMelee(attack) ? 'Melee Weapon Attack:' : 'Ranged Weapon Attack:';
}

/** A damage type with its symbol, one whole part ("Piercing"). */
const TypeName: React.FC<{ type: DamageType }> = ({ type }) => (
  <span className="whitespace-nowrap"><DamageTypeIcon type={type} size={14} className={INLINE_SYMBOL} />{damageTypeName(type)}</span>
);

/** Rounds left as a rider row says them: "8 rounds", past a minute in minutes ("58 min"); a clockless effect as the sheet says it. */
function riderTime(view: EffectView | undefined): string | undefined {
  if (!view) return undefined;
  const r = view.remainingRounds;
  if (r === null) return effectLeft(view);
  return r > 10 ? `${Math.ceil(r / 10)} min` : `${r} ${r === 1 ? 'round' : 'rounds'}`;
}

/** What a rider row needs of the table: its effect row (time, symbol) and the name of the creature a mark is on. */
interface RiderContext {
  viewOf: (effectId: string) => EffectView | undefined;
  nameOf: (creatureId: string) => string | undefined;
  symbolOf?: (spell: string) => SpellSymbolSpec | undefined;
  /** Puts an effect's mark on the creature selected on the map: its name, and the press. Undefined with none selected, or no table. */
  mark?: { name: string; busy: boolean; refused: string | null; put: (effectId: string) => void };
}

/** The dice with their damage symbol behind them (a type without dice: symbol and word), then one key fact: the second line of every row of the "Can be added" block. */
const extraParts = (type: DamageType | null | undefined, dice: string | null, fact: React.ReactNode, /** A higher slot or the target adds to these dice. */ more = false): React.ReactNode[] => [
  type && !dice ? <TypeName key="type" type={type} /> : null,
  dice ? <span key="dice" className="whitespace-nowrap"><DiceFigure dice={dice} type={type} size={18} />{more && <span className="font-medium text-ink-muted">+</span>}</span> : null,
  fact,
].filter(Boolean);

/** Both kinds of row stand in the same two trailing columns' width: the switch or the button, right-aligned. */
const EXTRA_SLOT = 72;

/** A rider that holds against one marked creature, with no mark set: off until there is one or the player switches it on. */
const lacksMark = (rider: AttackRider, view: EffectView | undefined) => !!rider.reasonOff && !rider.markTargetId && !view?.marked;

/** A spell's disc in this block, ringed in what it does (grey where nothing says): a smite its winged sword, else the effect's symbol. */
const ExtraDisc: React.FC<{ name: string; spell?: SpellSymbolSpec; icon: React.ComponentProps<typeof StateIcon>['name'] }> = ({ name, spell, icon }) => {
  // A spell's disc is the Spells tab's, symbol and ring; anything else on the block has its own glyph in the grey ring.
  if (spell) return <SymbolDisc {...spell} className="size-10" />;
  const smite = smiteIcon(name);
  return <SymbolDisc icon={smite} ring={spellSymbol(null).ring} className="size-10">{smite ? undefined : <StateIcon name={icon} size={20} />}</SymbolDisc>;
};

/** Why the switch of a GM-only effect is off in a roll the players read. */
const HELD = 'Hidden, not counted in open rolls.';

/**
 * A running spell's rider on this attack (ride mock legend 3): the effect's symbol, the spell's name, under it the damage type, the rider's
 * dice and one key fact (the marked creature, or the time left), or in yellow why it is off; a switch at the right. On by default where the
 * target fits (AttackRider.on); the switch is the player's either way. A mark that is on no creature yet (cast with none selected on the map)
 * has Mark in the switch's place once one is selected; until then the switch adds the die by hand (a table without tokens) and sets no mark. A mark on a creature the player is not sent
 * says only that it is set (EffectView.marked), and has no Mark: that would move it (Move does, in the active effects). One `held` back from open rolls (a GM-only effect) has its switch off and disabled.
 */
const RiderRow: React.FC<{ rider: AttackRider; on: boolean; held: boolean; attackName: string; context: RiderContext; onChange: (on: boolean) => void }> = ({ rider, on, held, attackName, context, onChange }) => {
  const view = rider.effectId ? context.viewOf(rider.effectId) : undefined;
  const dice = 'expression' in rider.damage ? rider.damage.expression.replace(/^\+/, '') : null;
  const icon = view ? effectState(view).icon : 'boon';
  const source = view?.effect.source;
  const spell = source?.kind === 'spell' ? context.symbolOf?.(source.name) : undefined;
  const unmarked = lacksMark(rider, view);
  const mark = unmarked && view?.canEnd && !held ? context.mark : undefined;
  const off = held ? HELD : mark?.refused
    ?? (unmarked && rider.reasonOff !== RIDER_OFF_NO_TARGET ? (on ? 'On, no mark yet' : 'No mark yet') : !on && !view?.marked ? rider.reasonOff : undefined);
  const fact = off ? <span key="off" className="text-warning-ink">{off}</span> : view?.marked ? 'Marked.'
    : (rider.markTargetId ? context.nameOf(rider.markTargetId) : undefined) ?? riderTime(view);
  return (
    <StaticLibraryRow
      data-attack-rider={rider.name}
      // The spell's symbol in a ring of its school's colour, grey where the sheet does not name the school (ride mock `.ring.r-div`).
      symbol={<ExtraDisc name={rider.name} spell={spell} icon={icon} />}
      name={<span className={CAP}>{rider.name}</span>}
      parts={extraParts(rider.type, dice, fact)}
      slots={[{ width: EXTRA_SLOT, center: true, node: mark
        ? <Button variant="soft" className="w-18" disabled={mark.busy} aria-label={`Mark ${mark.name} with ${rider.name}`} onClick={() => mark.put(rider.effectId!)}>Mark</Button>
        : <OnOff label={`${rider.name} on ${attackName}`} checked={on} disabled={held} onChange={onChange} /> }]}
    />
  );
};

/** The note of a rider that spends a slot ("1st-level slot"), out of its label ("Divine Smite (1st-level slot)"). */
const slotNote = (damage: RiderOption['damage']) => ('label' in damage ? /\(([^)]*slot)\b/.exec(damage.label)?.[1] : undefined);

/** A rider Add put on the next roll: `id` names the use, so that a save tried again spends nothing twice; `level` and `spend` the slot a smite takes. */
interface RiderPick { name: string; id: string; level?: number; spend?: boolean; /** Which kind of slot, where the sheet has both. */ pool?: SlotPool; /** The smite's switch, set by hand (rider.versus). */ versus?: boolean; /** The switch was shown with the kind unknown: the roll does not ask again. */ versusShown?: boolean; /** Taken back with Undo; kept for its id (the slot may be spent already). */ undone?: boolean; /** Real dice on the new sheet: the turn its switch spent it in. */ turn?: string | null }
/** The picks of each attack's next damage roll, as useState holds them: the sheet keeps it across a tab or a form page. */
export type RiderPicks = [Record<string, RiderPick[]>, React.Dispatch<React.SetStateAction<Record<string, RiderPick[]>>>];
/** Where a damage roll's uses are saved. */
type RiderLive = Pick<SheetLive, 'recordRiders' | 'resetRider' | 'slotsOnCast'>;

/** What the rider adds to this roll: a smite's dice by its slot's level and the target's type. */
const riderAdds = (option: RiderOption, sheet: FifthEditionCharacterData | undefined, level: number | undefined, targetType: string | undefined, versus?: boolean) =>
  riderDamage(option.name, option.rider, sheet, { slotLevel: level ?? option.slotLevel ?? option.rider.slot?.fromLevel, targetType, versus });

/**
 * A class feature that can come on top of this weapon's damage (Sneak Attack, Divine Smite): its class's symbol, its name, under it the dice and
 * one key fact (once per turn, the slot), and a button: Add puts its dice on this weapon's next damage roll, Undo takes them off until the roll.
 * The roll spends what it uses: a taken once-per-turn use reads so and has Reset, a smite without a slot left is off. Before Add a smite
 * names no slot: its least dice and the slots it can take. A creature type the app does not know is switched by hand in the window.
 */
const AddRow: React.FC<{
  option: RiderOption; pick?: RiderPick; /** Taken back, its slot already spent (its roll or the save's answer got lost): Add is that pick again. */ spentPick?: RiderPick; onRestore: () => void; attackName: string; sheet?: FifthEditionCharacterData; live?: RiderLive; targetType?: string;
  /** Once a turn and taken: what the row says, with Reset. */
  used: string | null; onReset: () => void;
  onAdd: (slot?: Pick<RiderPick, 'level' | 'spend' | 'pool' | 'versus'>) => void; onUndo: () => void;
}> = ({ option, pick, spentPick, attackName, sheet, live, targetType, used, onReset, onAdd, onUndo, onRestore }) => {
  const { slot } = option.rider;
  const mode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  // Where the roll spends, the levels with a slot left; by hand every level the sheet has.
  const levels = slot && sheet && live?.recordRiders ? castSlots(sheet, slot.fromLevel, mode === 'leave') : null;
  const noSlot = !!slot && !spentPick && (levels ? levels.length === 0 : option.slotLevel === undefined);
  const shown = riderAdds(option, sheet, (pick ?? spentPick)?.level ?? levels?.[0]?.level, targetType, (pick ?? spentPick)?.versus);
  // Its slot is saved already: the roll was refused, or its answer got lost.
  const spent = !!(pick ?? spentPick)?.spend && !!sheet?.riderUses?.some((u) => u.id === (pick ?? spentPick)!.id);
  const damage = 'expression' in shown ? shown : null;
  const [asking, setAsking] = React.useState(false);
  const [byHand, setByHand] = React.useState<boolean>();
  const { versus } = option.rider;
  const type = creatureTypeWord(targetType);
  const unsure = !!versus && type === null;
  const before = !pick && !spentPick && !used && levels?.length ? levels : null;
  const more = !!before && !!damage && (unsure || before.some(({ level }) => { const at = riderAdds(option, sheet, level, targetType); return 'expression' in at && at.expression !== damage.expression; }));
  const slotsLeft = before?.reduce((sum, l) => sum + l.left, 0);
  const slotsFact = slotsLeft === undefined ? (damage ? slotNote(damage)?.replace('-level slot', ' level') : undefined) : `${slotsLeft} slot${slotsLeft === 1 ? '' : 's'} left`;
  const anchor = React.useRef<HTMLButtonElement>(null);
  const owner = featureSourceOf(option.name)?.replace(/^class:/, '');
  // A smite keeps its winged sword (spellSymbol), not its class's picture.
  const picture = !smiteIcon(option.name) && owner && classPicture({ name: owner });
  const warning = used ?? (noSlot && !pick ? 'No slot left' : null);
  const fact = warning ? <span key="warning" className="text-warning-ink">{warning}</span> : spent ? 'Slot already spent' : option.rider.oncePer === 'turn' ? 'Once per turn' : slot ? slotsFact : undefined;
  const verb = used ? 'Reset' : pick ? 'Undo' : 'Add';
  const press = () => {
    // The button's word changes under the finger: a double tap's second tap is no second press.
    justShown();
    if (used) return onReset();
    if (pick) return onUndo();
    if (spentPick) return onRestore();
    if (!slot) return onAdd();
    // An empty kind of slot is a row of the menu, but no choice.
    const open = levels?.filter((l) => mode === 'leave' || l.left > 0);
    if (open && (open.length > 1 || mode === 'ask' || unsure)) { setByHand(undefined); return setAsking(true); }
    onAdd({ level: open?.[0]?.level ?? option.slotLevel, spend: !!levels && mode === 'spend', ...(open?.[0]?.pool !== undefined && { pool: open[0].pool }) });
  };
  const symbolAt = (type: string | undefined) => { const known = readDamageType(type); return known && <DamageTypeIcon type={known} size={20} named />; };
  return (
    <StaticLibraryRow
      data-attack-addable={option.name}
      // The block's one grey ring and size, whatever the symbol's source.
      symbol={picture ? <SymbolDisc src={picture} ring={GREY_RING} className="size-10" /> : <SymbolDisc {...spellSymbol({ name: option.name })} ring={GREY_RING} className="size-10" />}
      name={<span className={CAP}>{option.name}</span>}
      parts={[...extraParts(damage?.type, damage ? damage.expression.replace(/^\+/, '') : null, fact, more), ...(pick && !used ? [<span key="added" className="text-success-ink">Added to the next roll</span>] : [])]}
      slots={[{ width: EXTRA_SLOT, center: true, node: (
        <Button ref={anchor} variant="soft" className="w-18" disabled={noSlot && !pick && !used} aria-label={`${verb} ${option.name} ${verb === 'Add' ? 'to' : 'on'} ${attackName}`}
          // What the window at the button leaves behind takes no second tap (justShown.ts).
          onClickCapture={holdEarlyPress} onClick={press}>{verb}</Button>
      ) }]}
    >
      {asking && levels && sheet && (
        <SlotAdd anchor={anchor} name={option.name} sheet={sheet} mode={mode} levels={levels} onClose={() => setAsking(false)}
          adds={(level) => {
            const at = riderAdds(option, sheet, level, targetType, byHand);
            return 'expression' in at ? <><DiceFigure dice={at.expression.replace(/^\+/, '')} />{at.type && <> <DamageTypeName type={at.type} /></>}</> : null;
          }}
          what={(level) => {
            const at = riderAdds(option, sheet, level, targetType, byHand);
            if (!('expression' in at)) return null;
            const below = level > slot!.fromLevel ? riderAdds(option, sheet, level - 1, targetType, byHand) : null;
            return below && 'expression' in below && below.expression === at.expression ? { text: <span className="text-ink-muted">same effect</span> }
              : { after: symbolAt(at.type), text: <DiceFigure dice={at.expression.replace(/^\+/, '')} /> };
          }}
          versus={versus && { types: versus.types, dice: `${versus.dice}d${option.rider.dice?.sides}`, on: byHand ?? (!!type && versus.types.includes(type)), onChange: setByHand }}
          onAdd={(picked) => { setAsking(false); onAdd({ ...picked, ...(byHand !== undefined && { versus: byHand }) }); }} />
      )}
    </StaticLibraryRow>
  );
};

/**
 * A spell that adds dice to this weapon's damage while it runs, not running yet: its symbol, name, damage type, dice, and the Spells tab's own
 * Cast button, which opens its cast flow under this row (useSpellCast). Once the spell runs the row is a switch (RiderRow).
 */
interface CastRowProps { extra: CastableExtra; context?: Pick<RiderContext, 'symbolOf'>; sheet: FifthEditionCharacterData; casting: RowCasting; mods: readonly SourcedModifier[]; /** Drawn by the caller (the sheet's attack block) around the same button and window. */ draw?: (button: React.ReactNode, panel: React.ReactNode) => React.ReactNode }
const CastRowBody: React.FC<CastRowProps & { linked: SpellSummary | null }> = ({ extra, context, sheet, casting, mods, linked, draw }) => {
  const id = React.useId();
  const { button, panel, focusHeld } = useSpellCast({
    spell: extra.spell, linked, spellcasting: sheet.spellcasting ?? {}, sheet, live: casting.live, held: sheet.concentration ?? null, mods,
    castBlock: casting.block, characterLevel: sheet.level ?? 1, campaignId: casting.campaignId, onRollDamage: casting.onRollDamage,
    single: { mine: casting.owner === id, claim: () => casting.claim(id) },
  });
  // The cast puts the spell in force and this row becomes its switch: the keyboard goes there instead of nowhere.
  React.useLayoutEffect(() => () => {
    const list = focusHeld()?.closest('ul, [data-attack-entry]');
    if (!list) return;
    queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      Array.from(list.querySelectorAll('[data-attack-rider], [data-attack-switch]')).find((row) => (row.getAttribute('data-attack-rider') ?? row.getAttribute('data-attack-switch')) === extra.name)?.querySelector('button')?.focus({ preventScroll: true });
    });
  }, [focusHeld, extra.name]);
  if (draw) return draw(button, panel);
  return (
    <StaticLibraryRow
      data-attack-castable={extra.name}
      symbol={<ExtraDisc name={extra.name} spell={context?.symbolOf?.(extra.name)} icon={knownStateIcon(extra.name) ?? 'boon'} />}
      name={<span className={CAP}>{extra.name}</span>}
      parts={extraParts(extra.type, extra.dice, 'Not running')}
      slots={[{ width: EXTRA_SLOT, center: true, node: button }]}
    >
      {panel}
    </StaticLibraryRow>
  );
};
/** The library spell is read only for a linked row, as the Spells tab does, so a sheet without a campaign never asks the server. */
const LinkedCastRow: React.FC<CastRowProps> = (props) => {
  const { linked } = useLinkedSpells(props.casting.campaignId, [props.extra.spell]);
  return <CastRowBody {...props} linked={linked[0]} />;
};
export const CastRow: React.FC<CastRowProps> = (props) =>
  useLibraryReadable(props.casting.campaignId) && props.extra.spell.librarySpellId ? <LinkedCastRow {...props} /> : <CastRowBody {...props} linked={null} />;

/** The mock's grey ring (RollSituationRows `.r-gry`). */
const GREY_RING = KIND_RING.plain;
/** A signed number with a true minus sign, for UI text ("−5 to hit"). */
const signed = (n: number) => (n < 0 ? `\u2212${-n}` : `+${n}`);

/**
 * An option on this attack (attacks.ts attackOptions): a feature's or feat's switch, off by default, drawn as a rider row.
 * Its meta line says what it does while on, or in yellow why the table refused to switch it on.
 */
const OptionRow: React.FC<{ offer: AttackOptionOffer; on: boolean; attackName: string; held?: boolean; refused?: string | null; onChange: (on: boolean) => void }> = ({ offer, on, attackName, held = false, refused, onChange }) => {
  const off = held ? HELD : refused;
  // The reason it is off comes after what it does, which stays said.
  const parts = [
    ...(offer.toHit ? [`${signed(offer.toHit)} to hit`] : []),
    ...(offer.damage ? [`${signed(offer.damage)} damage`] : []),
    // Each part fits one line at 360 px.
    ...(offer.reckless ? ['Advantage', 'Attacks on you too', 'Until your next turn'] : []),
    ...(off ? [<span key="off" className="text-warning-ink">{off}</span>] : []),
  ];
  return (
    <StaticLibraryRow
      data-attack-option={offer.name}
      symbol={<SymbolDisc ring={GREY_RING} className="size-10"><StateIcon name={offer.reckless ? 'raging' : 'target'} size={20} /></SymbolDisc>}
      name={<span className={CAP}>{offer.name}</span>}
      parts={parts}
      slots={[{ width: 44, node: <OnOff label={`${offer.name} on ${attackName}`} checked={on} disabled={held} onChange={onChange} /> }]}
    />
  );
};

/** The symbol before an attack: its item's, as the Inventory draws it; without an item of a known kind the fist for an Unarmed Strike, the weapon's for any other (a creature's, a typed one). */
export function attackSymbol(name: string, index: number | undefined, inventory: readonly FifthEditionInventoryItem[], linked: AttacksListProps['linkedItems'], properties?: readonly string[]) {
  const named = (item: FifthEditionInventoryItem) => item.name.trim().toLowerCase() === name.trim().toLowerCase();
  const found = index ?? inventory.findIndex((item) => named(item) && item.equipped);
  const at = found >= 0 ? found : inventory.findIndex(named);
  // A row that says no kind (typed, unlinked) would show the Inventory's bag: before an attack it is a weapon.
  if (linked?.[at]?.kind ?? inventory[at]?.kind) return carriedSymbol(inventory[at], linked?.[at]);
  const weapon = itemSymbol('weapon', { name, properties });
  return name.trim().toLowerCase() === UNARMED_STRIKE.toLowerCase() ? { ...weapon, src: classPicture({ name: 'monk' })! } : weapon;
}

const AttackEntry: React.FC<{
  symbol: { src: string; ring: string };
  attack: Omit<Attack, 'mode'>; derived?: DerivedAttack; crit?: boolean; kill?: boolean; hit?: { then: 'roll' | 'offer'; at: number } | null; riders: AttackRider[]; heldRiders: AttackRider[]; riderContext: RiderContext;
  onRollAttack?: AttacksListProps['onRollAttack']; onRollDamage?: AttacksListProps['onRollDamage']; casting?: RowCasting;
  mods: readonly SourcedModifier[]; reckless?: { on: boolean; held: boolean; refused: string | null; set: (on: boolean) => void };
  /** The sheet, for what a feature's count reads (Brutal Critical by barbarian level) and for the dice a feature can add. */
  sheet?: unknown;
  /** A worked-out attack: its parts open on the arrow at its name. */
  open?: boolean; onToggle?: () => void;
  hints?: string[];
  /** Saving what a damage roll uses, the turn it counts in (riderTurn) and the target's creature type. */
  riderLive?: RiderLive; turnKey: string | null; /** A fight this character is in, and another creature's turn. */ othersTurn: boolean; targetType?: string;
  /** What Add put on this attack's next damage roll. */
  added: RiderPick[]; setAdded: React.Dispatch<React.SetStateAction<RiderPick[]>>;
}> = ({ symbol, attack, derived, crit = false, kill = false, hit = null, riders, heldRiders, riderContext, onRollAttack, onRollDamage, casting, mods, reckless, sheet, open = false, onToggle, hints, riderLive, turnKey, othersTurn, targetType, added: picked, setAdded }) => {
  // The player's option switches on this attack, by option name: all off until switched on. Reckless is the table's effect, not kept here.
  const [optionOn, setOptionOn] = React.useState<Record<string, boolean>>({});
  const asOption = { range: attack.range, properties: attack.properties, ability: derived?.ability, proficient: derived?.proficient, damageType: attack.damageType };
  // Reckless is offered only where it can be put on the character.
  const offers = attackOptions(asOption, mods).filter((o) => !o.reckless || reckless);
  const isOptionOn = (o: AttackOptionOffer) => (o.reckless ? reckless!.on : !!optionOn[o.name]);
  const onOffers = offers.filter(isOptionOn);
  const { prose: notes, afterCrit: critNotes } = attackNotes(asOption, mods, crit || kill);
  // Brutal Critical, Savage Attacks: more of the weapon's dice on a critical hit.
  const critDice = critDiceOf(asOption, mods, sheet).count;
  // Its reach and range and what its features set aside, for the roll menu's range, cover and flanking.
  const ignores = attackIgnores(asOption, mods).map((i) => i.ignore);
  const reachAndRange = { ...attackReach(asOption), sneakWeapon: sneakWeaponOf(asOption, !!derived), ...(ignores.length && { ignore: ignores }) };
  const toHit = attack.attackBonus + onOffers.reduce((sum, o) => sum + o.toHit, 0);
  // An option's flat damage rides on every damage line of the attack while it is on.
  const optionRiders = onOffers.filter((o) => o.damage > 0).map(optionRider);
  // The player's rider switches on this attack, by the rider's effect (the next cast starts at its default), each kept only while the rider's
  // default is the one it was set against (a new target that fits again turns a rider back to its default).
  const [switched, setSwitched] = React.useState<Record<string, { on: boolean; against: string }>>({});
  const socket = useOptionalWebSocket()?.socket;
  const expression = `1d20${attackRollDice(asOption, mods, sheet)}${formatBonus(toHit)}`;
  const purpose = attackPurpose(attack.name);
  const extras = (attack.additionalDamage ?? []).filter((entry) => entry.damageRoll?.trim());
  // Only a running spell's riders are switched here (they carry their effect row); a feature's (Divine Smite, Sneak Attack) is added from the roll menu, which spends its slot or use.
  const shown = riders.filter((r) => r.effectId);
  const held = derived?.spellAttack ? [] : heldRiders;
  // A choice by hand holds until the target or the mark says otherwise; one made without a mark ends with the first mark.
  const against = (r: AttackRider) => (lacksMark(r, riderContext.viewOf(r.effectId!)) ? 'no mark' : String(r.on));
  const isOn = (r: AttackRider) => (switched[r.effectId!]?.against === against(r) ? switched[r.effectId!].on : r.on);
  // The class features the roll menu adds that this weapon allows, with the ones the player pressed Add on: their dice go on the next damage roll of this weapon (any line), then the buttons read Add again.
  const riderSheet = sheet as FifthEditionCharacterData | undefined;
  const weapon = derived ?? typedWeaponAttack(attack.name);
  const menu = weapon && !derived?.spellAttack ? addableRiders(weapon, riderSheet) : [];
  // Improved Divine Smite is on without a press (alwaysPicks); taken off, it stays off until it is added again.
  const added = alwaysPicks(picked, menu);
  const pickOf = (o: RiderOption) => added.find((a) => a.name === o.name && !a.undone);
  const spentPickOf = (o: RiderOption) => added.find((a) => a.name === o.name && a.undone && riderSheet?.riderUses?.some((u) => u.id === a.id));
  // Once a turn and already saved for this one, by another roll than the pick's own (its save may be on a second try).
  const usedUp = (o: RiderOption) => o.rider.oncePer === 'turn' && !!riderLive?.recordRiders && !!riderSheet && riderUsed(riderSheet, o.name, turnKey)
    && !riderSheet.riderUses?.some((u) => u.id === pickOf(o)?.id);
  // A spell with a rider that is not running: cast it here (the Spells tab's flow), then it is a switch above.
  const castable = casting && !derived?.spellAttack ? castableExtras(sheet as FifthEditionCharacterData | undefined, [...shown, ...held].map((r) => r.name), casting.edition) : [];
  // The running and the castable spells in the sheet's spell order, so a row stays where it is when its spell starts or ends; a spell the sheet does not list comes last.
  const spellOrder = ((sheet as FifthEditionCharacterData | undefined)?.spellcasting?.spells ?? []).map((spell) => spellKey(spell.name ?? ''));
  const placeOf = (row: { name: string }) => { const at = spellOrder.indexOf(spellKey(row.name)); return at < 0 ? spellOrder.length : at; };
  const spellRows = [...[...shown, ...held].map((rider) => ({ name: rider.name, rider })), ...castable.map((extra) => ({ name: extra.name, extra }))].sort((a, b) => placeOf(a) - placeOf(b));
  // A rider for the own turns, in another's: not offered until Reset, which holds for that turn.
  const [allowed, setAllowed] = React.useState<Record<string, string | null>>({});
  const notNow = (o: RiderOption) => othersTurn && ownTurnRider(o.name) && allowed[o.name] !== turnKey;
  const addedDamage = menu.flatMap((option) => {
    const pick = pickOf(option);
    if (!pick || usedUp(option) || notNow(option)) return [];
    const damage = riderAdds(option, riderSheet, pick.level, targetType, pick.versus);
    return 'expression' in damage ? [{ name: option.name, damage, option, pick }] : [];
  });

  /** A damage line's roll (its type: its own, the one its label names, else the attack's) with the riders that are on (the player's switches), after a natural 20 every die twice. */
  const rolledLine = (roll: string, label: string | undefined, type: string | undefined) => {
    const forRoll = { name: attack.name, damageRoll: roll, damageType: type || readDamageType(label) || attack.damageType || '', riders: [...shown, ...optionRiders] };
    const on = Object.fromEntries(shown.map((r) => [r.name, isOn(r)]));
    // The slot a rider spends is the later round's: its dice only, and its name without the slot, so the log's bracket stays one.
    return attackDamageRoll(forRoll, { on, critical: crit, critDice, label, added: addedDamage.map((a) => ({ label: a.name, expression: a.damage.expression.slice(1), type: a.damage.type ?? null })) });
  };
  // A roll that uses something waits for the save and the roll: a second press meanwhile does nothing.
  const saving = React.useRef(false);
  const rollDamage = async (rolled: ReturnType<typeof attackDamageRoll>, label: string | undefined) => {
    const uses = addedDamage.flatMap(({ name, option, pick }) => {
      const spend = pick.spend ? pick.level : undefined;
      const once = option.rider.oncePer === 'turn';
      return once || spend !== undefined ? [{ id: pick.id, name, ...(once && turnKey !== null && { turn: turnKey }), ...(spend !== undefined && { spend, ...(pick.pool !== undefined && { pool: pick.pool }) }) }] : [];
    });
    if (!uses.length || !riderLive?.recordRiders) return void sendDamage(rolled, label);
    if (saving.current) return;
    saving.current = true;
    // A slot is saved before the roll (the same id costs nothing on a second try); a use that spends nothing counts once the roll is made.
    const spends = uses.filter((u) => u.spend !== undefined);
    const once = uses.filter((u) => u.spend === undefined);
    if (!spends.length || await riderLive.recordRiders(spends)) {
      const sent = sendDamage(rolled, label);
      // A host that answers nothing has rolled.
      if ((sent instanceof Promise ? await sent : true) && once.length) void riderLive.recordRiders(once);
    }
    saving.current = false;
  };
  /** Rolls, and once the roll is made takes its picks off and ends what it used up; a refused roll keeps both. */
  const sendDamage = (rolled: ReturnType<typeof attackDamageRoll>, label: string | undefined) => {
    // Great Weapon Fighting: a two-handed weapon, a versatile one's Two-handed line, or its main line where it is held in both hands.
    const inBoth = (attack.properties ?? []).some((p) => /^two-handed/i.test(p)) || (label ? TWO_HANDED_LINE.test(label) : derived?.oneHandedDamageRoll !== undefined);
    const inRoll = new Set(added.filter((a) => !a.undone).map((a) => a.id));
    const made = () => {
      setAdded((now) => now.filter((a) => !inRoll.has(a.id)));
      // A one-hit rider (Branding Smite) is spent on the hit this damage is for: its effect ends.
      for (const r of rolled.spent) if (r.effectId) socket?.emitEffectEnd(r.effectId);
    };
    const answer = onRollDamage!(rolled.expression, rolled.purpose, rolled.damageParts, ...(twoHandedMelee({ range: attack.range, properties: attack.properties, hands: inBoth ? 2 : 1 }, {}) ? [true] : []));
    if (!(answer instanceof Promise)) return void made();
    return answer.then((ok) => { if (ok) made(); return ok; });
  };
  // The first damage line: the one the Attack and damage rule rolls after a hit.
  const firstLine = attack.damageRoll && diceExpressionProblem(attack.damageRoll) === null
    ? { roll: attack.damageRoll, label: undefined, type: attack.damageType }
    : extras.map((e) => ({ roll: e.damageRoll!.trim(), label: e.label?.trim() || 'Alternate', type: e.damageType })).find((e) => diceExpressionProblem(e.roll) === null);
  // Auto, a hit: the damage is rolled once for each attack roll, with the riders that are on.
  const rolledAt = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (hit?.then !== 'roll' || rolledAt.current === hit.at || !onRollDamage || !firstLine) return;
    rolledAt.current = hit.at;
    void rollDamage(rolledLine(firstLine.roll, firstLine.label, firstLine.type), firstLine.label);
  });

  /** A damage line: the weapon's dice with the riders that are on, each with its type's symbol; after a natural 20 every die twice. */
  const damageLine = (roll: string, label: string | undefined, type: string | undefined, key?: number) => {
    const typed = readDamageType(type) ?? readDamageType(label) ?? readDamageType(attack.damageType);
    const problem = diceExpressionProblem(roll);
        if (problem !== null) {
      // Damage the dice cannot roll ("1d8 slashing") is shown and not offered as a roll: its title gives the parser's reason. The click is handed to the
      // table, which says why it cannot roll it and sends nothing (useTableRoll).
      return (
        // In the roll entries' text column (44 px die + 12 px gap), with no die: it is no roll.
        <div key={key} className="min-w-0 pl-14">
          <div className="text-xl leading-6 font-bold text-ink [overflow-wrap:anywhere]">
            <span className="cursor-default" onClick={onRollDamage ? () => onRollDamage(roll, damagePurpose(attack.name, label)) : undefined} {...notARoll(problem)}>{roll}</span>
          </div>
          <div className="text-sm leading-5 text-ink-secondary">{label ?? (typed ? <TypeName type={typed} /> : null)}</div>
        </div>
      );
    }
    const rolled = rolledLine(roll, label, type);
    // Two groups or more say under each where its dice come from, the first the weapon's own. On a copy: the sent parts stay bare.
    const dice = rolled.damageParts.length > 1 ? rolled.damageParts.map((p, i) => ({ ...p, source: i ? rolled.sources[i] : itemDisplayName(attack.name) })) : rolled.damageParts;
    const active = [...shown.filter(isOn), ...optionRiders];
    const headParts = rolled.damageParts.map((p) => p.expression);
    const types = [...new Set([typed, ...active.map((r) => r.type ?? typed), ...addedDamage.map((a) => a.damage.type ?? typed)].filter((t): t is DamageType => !!t))];
    const rollIt = () => void rollDamage(rolled, label);
    // A type that stands behind its dice in the headline (a fixed damage's: in its square) is not named again under it.
    const unwritten = types.filter((t) => !rolled.damageParts.some((p) => p.type === t));
    const words = [...(label ? [<WeaponFact key="label" word={label} />] : []), ...unwritten.map((t) => <TypeName key={t} type={t} />)];
    // Two words or more stand apart by the hairline of all facts (parts-ink trims them to their capitals, as the roll entry does one word).
    const typesLine = words.length > 1 ? <PartsLine spoken className="parts-ink [&>.library-row-parts]:text-ink-secondary!" parts={words} /> : words[0];
    // Opened, the row's second line is its parts: the number is the die, the fixed terms and what the options that are on add; the riders' dice stand apart.
    const shownRoll = crit ? critExpression(roll, critDice) : roll;
    return (
      <RollEntry
        key={key}
        expression={rolled.expression}
        headline={headParts.map(formulaInWords).join(' + ')}
        dice={dice}
        at={crit ? 'critical' : undefined}
        damageType={typed}
        label={`${crit ? `Crit ${label ?? 'damage'}` : label ?? 'Damage'} ${rolled.expression}`}
        onRoll={onRollDamage ? rollIt : undefined}
        dieAttrs={{ title: `Click to roll ${label ?? 'damage'}: ${rolled.expression}`, ...sheetRoll }}
      >
        {derived && open
          ? <Parts group={{ terms: damageTerms(shownRoll, derived.damage.terms, onOffers.filter((o) => o.damage !== 0).map((o) => optionTerm(o.name, o.damage)), symbol.src === itemSymbol('bow').src ? 'bow' : 'weapon'), dice: [...riderDiceOf(shown.filter(isOn), crit), ...riderDiceOf(addedDamage, crit)], tips: dieTips(derived, shownRoll) }} lead={words} />
          : typesLine}
      </RollEntry>
    );
  };
  const { label: far, distance, properties } = attackFacts(attack.range, attack.properties);
  // The stat block's sentence stays for a screen reader (the name, kind, reach, damage and notes); on screen its figures stand in the rolls.
  const sentence = (
    <>
      <span className={NAME}>{itemDisplayName(attack.name)}.</span>{' '}
      {attackKind(attack)} {formatBonus(attack.attackBonus)} to hit{distance && `, ${far.toLowerCase()} ${distance}.`}
      {attack.damageRoll && <> Hit: {formulaInWords(attack.damageRoll)}{attack.damageType ? ` ${attack.damageType}` : ''} damage.</>}
      {properties.length > 0 && <> {capital(properties.join(', '))}.</>}
      {attack.notes && <> {attack.notes}</>}
      {notes.map((line) => <React.Fragment key={line}> {line}.</React.Fragment>)}
    </>
  );
  const toHitGroup = derived && open ? {
    terms: toHitTerms(derived, onOffers.filter((o) => o.toHit !== 0).map((o) => optionTerm(o.name, o.toHit))),
    dice: derived.toHitDice.map((d) => ({ label: d.label, dice: d.dice.startsWith('-') ? d.dice : `+${d.dice}` })),
  } : null;
  const toHitEntry = (
    <RollEntry
      key="hit"
      expression={expression}
      headline={formatBonus(toHit)}
      label={`To hit ${formatBonus(toHit)}`}
      onRoll={onRollAttack ? () => onRollAttack(expression, purpose) : undefined}
      // The press-and-hold roll menu reads the roll's attributes; no callout or text selection under the finger.
      dieAttrs={{ className: 'select-none [-webkit-touch-callout:none] disabled:cursor-default', ...(onRollAttack ? rollTarget(expression, purpose, 'FIFTH_EDITION', undefined, reachAndRange, hints?.length ? { terms: [], notes: [], hints } : undefined) : {}) }}
    >
      {toHitGroup ? <Parts group={toHitGroup} lead="To hit" /> : 'To hit'}
    </RollEntry>
  );
  const damageEntries = [
    ...(attack.damageRoll ? [damageLine(attack.damageRoll, undefined, attack.damageType, -1)] : []),
    ...extras.map((entry, index) => damageLine(entry.damageRoll!.trim(), entry.label?.trim() || 'Alternate', entry.damageType, index)),
  ];
  // The rows are ruled by a hairline with 12 px of ink on both sides (rules §2).
  const RULED = 'flex flex-col [&>*+*]:border-t [&>*+*]:border-hairline [&>*+*]:pt-3 [&>*:not(:last-child)]:pb-3';
  const after = [
    // In the roll entries' text column: a 44 px die slot, then the 12 px gap.
    ...critNotes.map((line) => <div key={line} className="grid grid-cols-[2.75rem_1fr] gap-x-3"><Hint className="col-start-2">{line}</Hint></div>),
    ...(hit?.then === 'offer' && firstLine && onRollDamage ? [
      <div key="offer" data-attack-offer className="grid grid-cols-[2.75rem_1fr] gap-x-3"><div className="col-start-2"><AutomationHint ruleKey="attackDamage">Roll the damage if it hits.</AutomationHint></div></div>,
    ] : []),
    ...(hit?.then === 'roll' && firstLine && onRollDamage ? [
      <div key="rolled" data-attack-rolled className="grid grid-cols-[2.75rem_1fr] gap-x-3"><div className="col-start-2"><AutomationHint ruleKey="attackDamage">A hit: the app rolled the damage.</AutomationHint></div></div>,
    ] : []),
  ];
  return (
    <div data-attack-entry className="not-first:mt-3 not-first:border-t not-first:border-hairline not-first:pt-3">
      {/* The ring in the roll tiles' 44 px column, the text in theirs; the text block and the chevron centre on the ring (rules §2). */}
      <div className="relative flex items-center gap-3">
        <span className="grid w-11 shrink-0 place-items-center"><SymbolDisc {...symbol} className="size-10" /></span>
        <div className="min-w-0 flex-1">
          <p className="sr-only">{sentence}</p>
          {/* The name as a row's title (16/20 semibold), under it what the attack is as parts: kind, reach or range, properties. The figures are in the rolls. */}
          <p aria-hidden="true" className="text-base leading-5 font-semibold text-ink [text-box:trim-both_cap_alphabetic]">{itemDisplayName(attack.name)}</p>
          <FactsLine className="mt-3" parts={[
            <WeaponFact key="kind" word={attackKind(attack).replace(/( Attack)?:$/, '')} />,
            ...(distance ? [<WeaponFact key="range" word={`${far} ${distance}`} />] : []),
            ...properties.map((property) => <WeaponFact key={property} word={capital(property)} />),
          ]} />
          {(attack.notes || notes.length > 0) && <Hint className="mt-3">{[attack.notes, ...notes.map((line) => `${line}.`)].filter(Boolean).join(' ')}</Hint>}
        </div>
        {derived && (
          // The tap area is 44 px and invisible. Hover and focus change the arrow's colour only: a fill would be ink above the title's capitals, and the row's air to its hairline is measured to ink.
          <button type="button" aria-expanded={open} aria-label={`How ${itemDisplayName(attack.name)} is worked out`} onClick={onToggle} data-attack-auto
            className="-my-0.5 -mr-3 grid size-11 shrink-0 place-items-center text-ink-muted hover:text-ink focus-visible:text-brand-ink focus-visible:outline-none">
            <ChevronDown aria-hidden="true" className={cn('size-5 transition-transform', open && 'rotate-180')} />
          </button>
        )}
      </div>
      <div className={cn('mt-4', RULED)}>
        {toHitEntry}
        {damageEntries}
      </div>
      {after.length > 0 && <div className="mt-3 flex flex-col gap-4">{after}</div>}
      {offers.length > 0 && (
        // Last, its rows give their air back, so the next block or separator measures from the ring.
        <RowGroup as="div" headAs="h4" title="Options" className={cn(shown.length === 0 && '-mb-(--row-air)')}>
          <ul aria-label={`Options on ${attack.name}`}>
            {offers.map((o) => (
              <OptionRow key={o.name} offer={o} on={isOptionOn(o)} attackName={attack.name} held={o.reckless && reckless!.held} refused={o.reckless ? reckless!.refused : null}
                onChange={(next) => (o.reckless ? reckless!.set(next) : setOptionOn({ ...optionOn, [o.name]: next }))} />
            ))}
          </ul>
        </RowGroup>
      )}
      {(spellRows.length > 0 || menu.length > 0) && (
        // One block for everything that can come on top of this weapon's damage, closed or opened: a feature's Add, a running spell's switch. Last, so its rows give their air back.
        <RowGroup as="div" headAs="h4" title="Can be added" className="-mb-(--row-air)"
          note="Dice that can come on top of this weapon's damage. Spells count while they run, features with Add on the next roll.">
          <ul aria-label={`Can be added on ${attack.name}`}>
            {menu.map((o) => (
              <AddRow key={o.name} option={o} pick={pickOf(o)} attackName={attack.name} sheet={riderSheet} live={riderLive} targetType={targetType}
                used={usedUp(o) ? (turnKey === null ? 'Used' : 'Used this turn') : notNow(o) ? 'Not your turn' : null}
                onReset={() => { setAdded(added.filter((a) => a.name !== o.name)); if (usedUp(o)) riderLive?.resetRider?.(o.name, turnKey); else setAllowed({ ...allowed, [o.name]: turnKey }); }}
                onAdd={(slot) => setAdded([...added.filter((a) => a.name !== o.name), { name: o.name, id: randomId(), ...slot }])}
                onUndo={() => setAdded(added.map((a) => (a.name === o.name ? { ...a, undone: true } : a)))}
                spentPick={pickOf(o) ? undefined : spentPickOf(o)} onRestore={() => setAdded(added.map((a) => (a.name === o.name ? { ...a, undone: false } : a)))} />
            ))}
            {spellRows.map((row) => ('extra' in row
              ? <CastRow key={row.name} extra={row.extra} context={riderContext} sheet={sheet as FifthEditionCharacterData} casting={casting!} mods={mods} />
              : <RiderRow key={row.name} rider={row.rider} held={held.includes(row.rider)} on={!held.includes(row.rider) && isOn(row.rider)} attackName={attack.name} context={riderContext} onChange={(next) => setSwitched({ ...switched, [row.rider.effectId!]: { on: next, against: against(row.rider) } })} />
            ))}
          </ul>
        </RowGroup>
      )}
    </div>
  );
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);


/** The melee attacks to hand: an attack named as an inventory item counts while it is equipped; one named as none (a fist, a bite) always. */
export function opportunityAttacks(attacks: readonly Attack[], inventory: readonly FifthEditionInventoryItem[] = []): string[] {
  const named = (attack: Attack) => inventory.filter((item) => item.name.trim().toLowerCase() === attack.name.trim().toLowerCase());
  return attacks.filter((attack) => isMelee(attack) && (named(attack).length === 0 || named(attack).some((item) => item.equipped))).map((attack) => attack.name);
}

/** "A", "A or B", "A, B or C". */
export const orList = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);

export const AttacksList: React.FC<AttacksListProps> = ({ attacks, inventory, linkedItems, onRollAttack: rollsAttack, onRollDamage: rollsDamage, derived: workedOut = [], opened, picks: keptPicks, critFor = null, killFor = null, hitFor = null, applied = [], heldBack = [], riders: given, symbolOf, turn, mods = [], characterId, form, outOfUse, casting, hints, live }) => {
  const list = attacks ?? [];
  // Which worked-out attacks are opened to their parts. The sheet keeps it across a tab or a form page; a list on its own keeps it while it is mounted.
  const [ownKeys, setOwnKeys] = React.useState<ReadonlySet<string>>(() => new Set());
  const ownPicks = React.useState<RiderPicks[0]>({});
  const [picks, setPicks] = keptPicks ?? ownPicks;
  const picksOf = (attackKey: string) => {
    const key = `${characterId}:${attackKey}`;
    return {
      added: picks[key] ?? [],
      setAdded: (next: React.SetStateAction<RiderPick[]>) => setPicks((all) => ({ ...all, [key]: typeof next === 'function' ? next(all[key] ?? []) : next })),
    };
  };
  const openKeys = opened?.keys ?? ownKeys;
  const toggleKey = opened?.toggle ?? ((key: string) => setOwnKeys((keys) => { const next = new Set(keys); if (!next.delete(key)) next.add(key); return next; }));
  const [onRollAttack, onRollDamage] = outOfUse?.off ? [] : [rollsAttack, rollsDamage];
  // A form's stat block lists the creature's attacks; what the character's own gear and features work out is on its own sheet.
  const derived = form ? [] : workedOut;
  const tokens = useGameStore((s) => s.tokens);
  const combat = useGameStore((s) => s.combat);
  const turnKey = riderTurn(combat, characterId);
  const othersTurn = turnKey !== null && castTurnKey(combat, characterId!) === null;
  const socket = useOptionalWebSocket()?.socket;
  // Why the last switch-on was refused (a full effect list), said on the row until the next try.
  const [recklessRefused, setRecklessRefused] = React.useState<string | null>(null);
  const marking = usePending();
  const [markRefused, setMarkRefused] = React.useState<string | null>(null);
  // Reckless Attack: on while the Reckless effect is on the character (until its next turn starts, on its own clock); switched on, it is put
  // there as the character's own (the server applies it at once), switched off, ended. One switch for every attack it is offered on.
  const recklessView = applied.find((v) => v.effect.name === RECKLESS && !v.pending);
  const reckless = socket && characterId ? {
    on: !!recklessView,
    // A GM-only Reckless is held back from open rolls: switching it on would add a second one beside it.
    held: !recklessView && heldBack.some((v) => v.effect.name === RECKLESS && !v.pending),
    refused: recklessRefused,
    set: (on: boolean) => {
      setRecklessRefused(null);
      if (!on) { if (recklessView?.canEnd) socket.emitEffectEnd(recklessView.id); return; }
      const from = mods.find(({ modifier: m }) => m.kind === 'attackOption' && m.reckless)?.source.name ?? 'Reckless Attack';
      void socket.emitEffectApply({ targets: [{ characterId }], effect: recklessEffect(from), sourceCharacterId: characterId })
        .then((answer) => { if (!answer.ok) setRecklessRefused(answer.error); });
    },
  } : undefined;
  // The off-hand attack takes a bonus action, so it is no Opportunity Attack.
  const reactions = outOfUse ? [] : [...opportunityAttacks(list, inventory), ...derived.filter((d) => d.range <= 10 && d.derivedFrom.feature !== OFF_HAND).map((d) => d.name)];
  const crit = (name: string) => critFor !== null && critFor.trim().toLowerCase() === name.trim().toLowerCase();
  const kill = (name: string) => killFor !== null && killFor.trim().toLowerCase() === name.trim().toLowerCase();
  const hitOn = (name: string) => (hitFor !== null && hitFor.name.trim().toLowerCase() === name.trim().toLowerCase() ? hitFor : null);
  // Every weapon attack carries the same riders (they ride on the character): a stored row takes the sheet's.
  const riders = given ?? derived[0]?.riders ?? [];
  const target = turn?.target;
  // A creature the player may not name keeps its type to itself.
  const riderProps = { riderLive: live, turnKey, othersTurn, targetType: target?.masked ? undefined : target?.creatureType };
  const heldRiders = turn && heldBack.length ? sheetRiders(turn.data, { applied: heldBack, target }).filter((r) => r.effectId && !riders.some((own) => own.effectId && own.name === r.name)) : [];
  const riderContext: RiderContext = {
    mark: socket && target?.tokenId && !target.masked ? {
      name: target.name, busy: marking.pending('mark'), refused: markRefused,
      put: (id) => void marking.run('mark', async () => {
        const answer = await socket.emitEffectMark(id, target.characterId ? { characterId: target.characterId } : { tokenId: target.tokenId! });
        setMarkRefused(answer.ok ? null : answer.error);
      }),
    } : undefined,
    symbolOf,
    viewOf: (id) => applied.find((v) => v.id === id) ?? heldBack.find((v) => v.id === id),
    nameOf: (id) => {
      const token = tokens[id] ?? Object.values(tokens).find((t) => t.characterId === id);
      return token ? tokenDisplayName(token) : undefined;
    },
  };
  // One Cast window at a time: the same spell stands under every weapon.
  const [castOwner, setCastOwner] = React.useState<string | null>(null);
  const castBlockId = React.useId();
  const castNoteId = React.useId();
  const castBlock = casting ? castBlockOf(turn?.data, casting.live, castBlockId, casting.outOfUse?.off ? { id: castNoteId } : undefined) : null;
  const rowCasting: RowCasting | undefined = casting && { ...casting, block: castBlock, onRollDamage: rollsDamage, owner: castOwner, claim: setCastOwner };
  // What a form or armor says of casting stands once under the title, where there is a Cast row at all.
  const offersCast = !!casting && castableExtras(turn?.data, [...riders, ...heldRiders].flatMap((r) => (r.effectId ? [r.name] : [])), casting.edition).length > 0;
  // Out of a fight (and on a sheet without a campaign) the standard actions are this one line; in a fight the turn card takes its place.
  const standardLine = <StandardActionParts />;
  return (
    <>
      <section>
        <SheetHead icon={Sword}>Actions</SheetHead>
        {/* 12 px of ink under the title's hairline, as above it (index.css .sheet-title + *). */}
        {outOfUse && <div className="mb-6">{outOfUse.note}</div>}
        {offersCast && casting!.outOfUse && <div id={castNoteId} className="mb-6">{casting!.outOfUse.note}</div>}
        {offersCast && castBlock && castBlock.id !== castNoteId && <ArmorNoCasting block={castBlock} />}
        <div className={cn(outOfUse && OUT_OF_USE, outOfUse?.off && '[&_button:disabled]:cursor-not-allowed! [&_button:disabled]:opacity-50')}>
          {form?.actions}
          {list.length === 0 && derived.length === 0 && !form?.actions && <p className="mb-2.5 text-ink-muted">No attacks recorded</p>}
          {list.map((attack, index) => (
            <AttackEntry key={index} attack={attack} symbol={attackSymbol(attack.name, undefined, inventory ?? [], linkedItems, attack.properties)} crit={crit(attack.name)} kill={kill(attack.name)} hit={hitOn(attack.name)} riders={riders} heldRiders={heldRiders} riderContext={riderContext} mods={mods} reckless={reckless} sheet={turn?.data} hints={hints} {...riderProps} {...picksOf(`own-${index}-${attack.name}`)}
              onRollAttack={onRollAttack} onRollDamage={onRollDamage} casting={rowCasting} />
          ))}
          {derived.map((attack) => {
            const key = `auto-${attack.derivedFrom.inventoryIndex ?? attack.derivedFrom.feature}-${attack.name}`;
            return (
              <AttackEntry key={key} attack={attack} derived={attack} symbol={attackSymbol(attack.name, attack.derivedFrom.inventoryIndex, inventory ?? [], linkedItems, attack.properties)} crit={crit(attack.name)} kill={kill(attack.name)} hit={hitOn(attack.name)}
                riders={attack.riders} heldRiders={heldRiders} riderContext={riderContext} mods={mods} reckless={reckless} sheet={turn?.data} hints={hints} {...riderProps} {...picksOf(key)}
                open={openKeys.has(key)} onToggle={() => toggleKey(key)} onRollAttack={onRollAttack} onRollDamage={onRollDamage} casting={rowCasting} />
            );
          })}
        </div>
      </section>
      {!form && (
        <section>
          <SheetHead icon={Play}>Standard actions</SheetHead>
          {turn ? <StandardActions characterId={turn.characterId} target={turn.target} fallback={standardLine} /> : standardLine}
        </section>
      )}
      {(reactions.length > 0 || form?.reactions) && (
        <section>
          <SheetHead icon={<ElementIcon name="reaction" size={20} />}>Reactions</SheetHead>
          {form?.reactions}
          {reactions.length > 0 && (
            <p className={cn(SHEET_LINE, !!form?.reactions && 'mt-3')}>
              <span className={NAME}>Opportunity Attack.</span> Use {orList(reactions)} when a creature you can see leaves your reach.
            </p>
          )}
          {!form && <p className={cn(SHEET_LINE, 'mt-1.5 text-ink-secondary')}>Spells with their cost (<TurnSlotWords />) are on the Spells tab.</p>}
        </section>
      )}
    </>
  );
};

/**
 * The creature an attack from this character is made against: the token selected on the map, where it is not one of
 * the character's own. A marked rider (Hunter's Mark) is on against it and off against another; Move puts the mark on it.
 * `masked`: an obscured token the player may not name, which can take no mark.
 */
export function useAttackTarget(characterId: string | null | undefined): (AttackTarget & { name: string; masked?: boolean }) | undefined {
  const token = useGameStore((s) => (s.selectedTokenId ? s.tokens[s.selectedTokenId] : undefined));
  return React.useMemo(() => attackTargetOf(token, characterId), [token, characterId]);
}

/** `token` as what `characterId` attacks; undefined for none and for one of its own. */
export function attackTargetOf(token: Token | null | undefined, characterId: string | null | undefined): (AttackTarget & { name: string; masked?: boolean }) | undefined {
  if (!token || (characterId && token.characterId === characterId)) return undefined;
  const creatureType = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  return {
    tokenId: token.id,
    characterId: token.characterId ?? null,
    ...(typeof creatureType === 'string' && creatureType ? { creatureType } : {}),
    name: tokenDisplayName(token),
    ...(token.obscured && !token.name && { masked: true }),
  };
}

/** The standard actions as a section of their own, beside a form's stat block. */
export const StandardActionsSection: React.FC<{ characterId: string }> = ({ characterId }) => {
  const target = useAttackTarget(characterId);
  return (
    <section>
      <SheetHead icon={Play}>Standard actions</SheetHead>
      <StandardActions characterId={characterId} target={target} fallback={<StandardActionParts />} />
    </section>
  );
};

type SheetAttacksProps = Omit<AttacksListProps, 'derived'> & { data: FifthEditionCharacterData; campaignId: string | null; characterId?: string | null };

const LinkedAttacks: React.FC<SheetAttacksProps> = ({ data, campaignId, characterId, ...props }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  const target = useAttackTarget(characterId);
  return <AttacksList {...props} linkedItems={linked} derived={sheetDerivedAttacks(data, linked, { applied: props.applied, target })}
    riders={sheetRiders(data, { applied: props.applied, target })} turn={{ data, characterId, target }}
    mods={sheetAttackModifiers(data, props.applied)} characterId={characterId} />;
};

/** Draws nothing: reads the library items of a sheet's linked weapons and reports its worked-out attacks (for the roll picker, which holds no list of its own). */
export const LinkedDerivedAttacks: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; applied?: readonly EffectView[]; target?: AttackTarget; onChange: (attacks: DerivedAttack[]) => void }> = ({ data, campaignId, applied, target, onChange }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  const key = JSON.stringify(sheetDerivedAttacks(data, linked, { applied, target }));
  React.useEffect(() => onChange(JSON.parse(key) as DerivedAttack[]), [key, onChange]);
  return null;
};

/**
 * The sheet's worked-out attacks for whoever draws them (the editor's Own values): with the library links read where the sheet has some, as the
 * list below does, so a sheet without a campaign never asks the server.
 */
const LinkedWorkedOut: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; children: (derived: DerivedAttack[]) => React.ReactNode }> = ({ data, campaignId, children }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  return <>{children(sheetDerivedAttacks(data, linked))}</>;
};
export const WorkedOutAttacks: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; children: (derived: DerivedAttack[]) => React.ReactNode }> = ({ data, campaignId, children }) => {
  const rows = data.inventory ?? [];
  return useLibraryReadable(campaignId) && rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <LinkedWorkedOut data={data} campaignId={campaignId} children={children} />
    : <>{children(sheetDerivedAttacks(data, rows.map(() => null)))}</>;
};

/** The list with the sheet's worked-out attacks, the table's riders on them against the map's target. Reads the library links only where there are some, as the Inventory does, so a sheet without a campaign never asks the server. */
export const SheetAttacksList: React.FC<SheetAttacksProps> = (props) => {
  const { data, campaignId, characterId, ...list } = props;
  const rows = data.inventory ?? [];
  const target = useAttackTarget(characterId);
  const itemsLinked = useLibraryReadable(campaignId) && rows.some((row) => row.libraryItemId || row.libraryAppliedId);
  return (
    <SpellSymbols campaignId={campaignId} data={data}>
      {(symbolOf) => (itemsLinked
        ? <LinkedAttacks {...props} symbolOf={symbolOf} />
        : <AttacksList {...list} derived={sheetDerivedAttacks(data, rows.map(() => null), { applied: list.applied, target })}
          riders={sheetRiders(data, { applied: list.applied, target })} symbolOf={symbolOf} turn={{ data, characterId, target }}
          mods={sheetAttackModifiers(data, list.applied)} characterId={characterId} />)}
    </SpellSymbols>
  );
};
