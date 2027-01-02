// Added for Mistwarden on 2026-12-23.
/**
 * One attack of the sheet tab (sketch bogen-final `.attack`): the row (ring, name, reach and properties; opened, the
 * facts, the sums and the notes), under it to hit and damage as die buttons with their dice, then what can be switched on.
 */

import { BlockHeader } from '@/components/ui/Block';
import { createElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useHoldToOpen } from '@/components/sheet/target/useHoldToOpen';
import { useTargets } from '@/stores/targetStore';
import type { Aim, AimedRow } from '../../target/useWeaponAim';
import { ChevronDown } from 'lucide-react';
import { Row } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { DieButton, DieIcon } from '@/components/ui/DieButton';
import DiceTerm, { type DiceGroup } from '@/components/ui/DiceTerm';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import StateIcon from '@/components/ui/StateIcon';
import AutomationHint from '@/components/ui/AutomationHint';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { Parts, addableRiders, castableExtras, damageTerms, dieTips, optionTerm, riderDiceOf, toHitTerms, typedWeaponAttack } from '@/components/character-sheets/fifth-edition/components/attackParts';
import SlotAdd from '@/components/character-sheets/fifth-edition/components/SlotAdd';
import CastPopover from '@/components/character-sheets/fifth-edition/components/CastPopover';
import Button from '@/components/ui/Button';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { creatureTypeWord, type RiderNeed } from '@/utils/rules/fifthEdition';
import { holdEarlyPress, justShown } from '@/components/character-sheets/fifth-edition/components/justShown';
import { MENU_ROLL, notARoll, rollTarget, sheetRoll } from '@/components/character-sheets/useSheetRolls';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { CastRow, type RiderPicks, type RowCasting } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { dieForExpression } from '@/utils/rollFormula';
import {
  attackNotes, attackOptions, critDiceOf, critExpression, longerReach, optionRider, readDamageType,
  type AttackOptionOffer, type AttackRider, type DerivedAttack, type SourcedModifier,
} from '@/utils/rules/effects';
import { alwaysPicks } from '@/utils/featureBlocks';
import { attackDamageRoll, attackRollDice, attackRowDice, sheetSpellSymbol } from '@/utils/sheetAttacks';
import { type AttackTarget, type HitItem } from '@/utils/rules/effects/attacks';
import { ammoWeapon, spendAmmunition } from '@/utils/rules/itemUse';
import { levelName, riderUsed, ownTurnRider, spendsOnCast, spendsPact } from '@/utils/sheetMechanics';
import { classPicture, itemDisplayName, smiteIcon, spellSymbol } from '@/utils/libraryRowContent';
import { choiceSymbol } from '@/utils/optionIcons';
import { featureSourceOf } from '@/utils/termElement';
import { effectState } from '@/utils/tokenStates';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { randomId } from '@/utils/uuid';
import { spellKey } from '@/utils/spellKinds';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { usePending } from '@/hooks/usePending';
import { cn } from '@/utils/cn';
import { tourAnchor } from '@/components/campaign/tour/tourSteps';
import SheetRow, { SheetRowButton, type SheetDetails } from '../../SheetRow';
import type { OpenRow } from '../../types';
import {
  PLUS, attackLine, bonusOf, damageLines, firstRollable, lacksMark, optionParts, riderAdds, riderSameAsBelow, riderFact, riderSpends, riderState, twoHanded,
  HELD, type DamageLine, weaponInput, weaponRoll, type ShownAttack,
} from './model';

export type Pick_ = RiderPicks[0][string][number];

/** A table of what a running spell's rider needs from the sheet around it. */
export interface RiderContext {
  viewOf: (effectId: string) => EffectView | undefined;
  nameOf: (tokenId: string) => string | undefined;
  mark?: { name: string; busy: boolean; refused: string | null; put: (effectId: string) => void };
}

export interface AttackBlockProps {
  /** Real dice (useSheetView). */
  realDice?: boolean | undefined;
  attack: ShownAttack;
  derived?: DerivedAttack;
  /** A second row of the same attack with another cost (Flurry of Blows): its own name and fact, the request still the attack's. */
  variant?: { title: string; fact: string; bonus: 'flurry'; refuse?: string; accepted?: (ki?: boolean) => unknown };
  glyph: string;
  openRow: OpenRow;
  rowKey: string;
  crit: boolean;
  kill: boolean;
  hit: { then: 'roll' | 'offer'; at: number } | null;
  riders: readonly AttackRider[];
  heldRiders: readonly AttackRider[];
  riderContext: RiderContext;
  mods: readonly SourcedModifier[];
  /** The table's effects on the character, for a rider that is on while a state is (Rage). */
  applied?: readonly EffectView[];
  reckless?: { on: boolean; held: boolean; refused: string | null; set: (on: boolean) => void };
  sheet?: FifthEditionCharacterData;
  hints?: string[];
  live?: Pick<SheetLive, 'recordRiders' | 'resetRider' | 'takeBackRider' | 'slotsOnCast' | 'ammoCharges'>;
  turnKey: string | null;
  othersTurn: boolean;
  targetType?: string;
  /** The token selected on the map: what an effect gives against a named creature counts where it is that one. */
  target?: AttackTarget;
  added: Pick_[];
  setAdded: (next: Pick_[] | ((now: Pick_[]) => Pick_[])) => void;
  /** Casting the spells that add dice to a weapon hit, from the attack itself. */
  casting?: RowCasting;
  onRollAttack?: (expression: string, purpose: string) => unknown;
  onRollDamage?: (expression: string, purpose: string, damageParts?: ReturnType<typeof attackDamageRoll>['damageParts'], twoHanded?: true) => void | Promise<boolean>;
  /** A form or a down character: dimmed (symbol, name, die, words), still pressable unless `locked`. */
  dim: boolean;
  locked: boolean;
  /** View only: what a switch says is read, nothing is pressed. */
  quiet: boolean;
  /** "First the attack, then the target": the name and the first die start it. Null where the row rolls at once. */
  aim?: Aim | null;
  /** What the target is, and the running spells' riders against it, for the target pressed rather than the one selected. */
  against?: (targetId: string | null) => { targetType?: string; riders: readonly AttackRider[]; /** What a rider needs of the hit (riderNeedHolds). */ holds?: (need: RiderNeed, mark?: string) => boolean | null };
  /** The library's row of the weapon (material, magic). */
  item?: Partial<HitItem>;
}

/** The sketch's 40 px die: the soft fill, a 24 px drawing in ink. */
const DIE = 'touch-hit size-10! rounded-lg! bg-fill! text-ink! ring-0! hover:bg-hover! [&_svg]:size-6!';
/** The same square where the player rolls at the table: nothing to press. */
const STILL = 'grid size-10 shrink-0 place-items-center rounded-lg bg-fill text-ink [&_svg]:size-6!';
const CRIT_WORD = 'Critical';
const DIM = 'opacity-[.42]';
const formatBonus = (bonus: number): string => (bonus >= 0 ? `+${bonus}` : `${bonus}`);

/** One die and its dice, in a line of two or three. Without a handler (view only) the die is a muted drawing, no button. */
function RollBlock({ expression, groups, caption, onRoll, attrs, label, symbol, dim, disabled, first, still }: {
  expression: string; groups: DiceGroup[]; /** A named line's name, a critical hit's word. */ caption?: string; onRoll?: () => void; attrs?: object; label: string; symbol?: ReactNode; dim: boolean; disabled: boolean; first?: boolean; still?: boolean | undefined;
}) {
  const face = dieForExpression(expression);
  // View only, the line is as high as its drawing: a tile's height would add air no viewer sees a reason for.
  return (
    // 12 after the die as the sketch has it, 8 only for a roll beside the one to hit: stacked, all words start on the title's line.
    <div data-roll-line="" className={cn('flex min-w-0 items-center', (onRoll || disabled || still) && 'min-h-10', first ? 'gap-3' : 'gap-2 [[data-stacked]_&]:gap-3')}>
      {onRoll || disabled ? (
        <DieButton expression={expression} symbol={symbol} aria-label={`Roll ${label}`} {...attrs} disabled={disabled} onClick={onRoll} className={cn(DIE, dim && DIM)} />
      ) : still ? (
        <span role="img" aria-label={label} className={cn(STILL, dim && DIM)}>
          {face === null ? symbol : <DieIcon face={face} size={28} className="text-ink!" />}
        </span>
      ) : (
        <span className={cn('grid h-6 w-10 shrink-0 place-items-center text-ink-muted', dim && DIM)}>
          {face === null ? symbol : <DieIcon face={face} size={24} className="text-ink-muted!" />}
        </span>
      )}
      {/* The caption stands under the line, not as a group's source: the line stays one run of dice. */}
      <span className="flex min-w-0 flex-col gap-3">
        <DiceTerm groups={groups} size={16} tap={false} className={cn('min-w-0 text-base [text-box:trim-both_cap_alphabetic]', PLUS, dim && '[&_*]:text-ink-muted!')} />
        {caption && <span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{caption}</span>}
      </span>
    </div>
  );
}

/** Marks the rolls `data-stacked` while the damage column stands under the die to hit: only the layout says where it broke. */
function useStacked() {
  const rolls = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = rolls.current;
    if (!el) return;
    // Measured at the gap the rolls have beside each other, so the answer does not depend on the one before.
    const place = () => {
      delete el.dataset.stacked;
      const [hit, column] = el.children as unknown as HTMLElement[];
      if (column && column.offsetTop > hit.offsetTop) el.dataset.stacked = '';
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  });
  return rolls;
}

export default function AttackBlock(p: AttackBlockProps) {
  const { attack, derived, mods, sheet, reckless, riders, heldRiders, riderContext, setAdded, live, turnKey, othersTurn, targetType, crit, kill, hit, dim, locked, quiet } = p;
  // Locked, nothing rolls, a hit that settles afterwards included.
  const [onRollAttack, onRollDamage] = locked ? [] : [p.onRollAttack, p.onRollDamage];
  const rolls = useStacked();
  // The player's option switches on this attack, by option name: all off until switched on. Reckless is the table's effect, not kept here.
  const [optionOn, setOptionOn] = useState<Record<string, boolean>>({});
  const { asOption, attrs: reachAndRange } = weaponRoll(attack, derived, mods, !othersTurn);
  const longer = longerReach(mods, !othersTurn);
  // A variant row costs a bonus action: an attack that takes the whole action is not offered there.
  const offers = derived?.spellAttack ? [] : attackOptions(asOption, mods).filter((o) => (!o.reckless || reckless) && !(p.variant && (o.sweep || o.forgo)));
  const isOptionOn = (o: AttackOptionOffer) => (o.reckless ? reckless!.on : !!optionOn[o.name]);
  const onOffers = offers.filter(isOptionOn);
  const { prose: notes, afterCrit: critNotes } = attackNotes(asOption, mods, crit || kill, !!p.realDice);
  const critDice = critDiceOf(asOption, mods, sheet).count;
  const toHit = attack.attackBonus + onOffers.reduce((sum, o) => sum + o.toHit, 0);
  const optionRiders = onOffers.filter((o) => o.damage > 0).map(optionRider);
  // A rider switch by hand holds until the target or the mark says otherwise.
  const [switched, setSwitched] = useState<Record<string, { on: boolean; against: string }>>({});
  const against = (r: AttackRider) => (lacksMark(r, riderContext.viewOf(r.effectId!)) ? 'no mark' : String(r.on));
  const isOn = (r: AttackRider) => (switched[r.effectId!]?.against === against(r) ? switched[r.effectId!].on : r.on);
  const socket = useOptionalWebSocket()?.socket;
  // With a target still to be pressed the server adds what counts against that one alone: the selected token may be another.
  const rollDice = attackRollDice(asOption, mods, sheet, p.aim ? undefined : p.target);
  const expression = `1d20${rollDice}${formatBonus(toHit)}`;
  const purpose = attackPurpose(attack.name);
  const shown = riders.filter((r) => r.effectId);
  const held = derived?.spellAttack ? [] : heldRiders;
  const weapon = derived ?? typedWeaponAttack(attack.name);
  const menu = weapon && !derived?.spellAttack ? addableRiders(weapon, sheet, p.applied) : [];
  // Real dice: no damage roll spends a pick, so its switch does, and the pick holds for the turn it was made in, whichever way the
  // switch stands by then. One switched on with app dice has cost nothing and goes off with real dice.
  const byHand = !!p.realDice && !!live?.recordRiders;
  const saved = (a: Pick_) => !!sheet?.riderUses?.some((u) => u.id === a.id);
  const added = alwaysPicks(p.added.filter((a) => (a.turn === undefined ? !byHand || saved(a) : a.turn === turnKey)), menu); // Improved Divine Smite is on without a press
  const pickOf = (name: string) => added.find((a) => a.name === name && !a.undone);
  /** A slot is gone for this pick already: it goes with the attack as it is, and the hit asks for no other. */
  const settled = (name: string) => { const pick = pickOf(name); return !!pick?.spend && saved(pick); };
  const spentPickOf = (name: string) => added.find((a) => a.name === name && a.undone && sheet?.riderUses?.some((u) => u.id === a.id));
  const usedUp = (name: string, oncePer?: string) => oncePer === 'turn' && !!live?.recordRiders && !!sheet && riderUsed(sheet, name, turnKey)
    && !sheet.riderUses?.some((u) => u.id === pickOf(name)?.id);
  // A rider for the own turns, in another's: not offered until Reset, which holds for that turn.
  const [allowed, setAllowed] = useState<Record<string, string | null>>({});
  const notNow = (name: string) => othersTurn && ownTurnRider(name) && allowed[name] !== turnKey;
  /** One whose needs all hold on the target comes by itself, unless its switch was touched. With real dice the switch spends its use, so it stays a press. */
  const byItself = ({ name, rider, mark }: (typeof menu)[number], holds?: (need: RiderNeed, mark?: string) => boolean | null): Pick_ | undefined =>
    (!byHand && holds && rider.needs?.every((n) => holds(n, mark)) && !added.some((a) => a.name === name) ? { name, id: randomId() } : undefined);
  const addedFor = (type: string | undefined, kind?: boolean, holds?: (need: RiderNeed, mark?: string) => boolean | null) => menu.flatMap((option) => {
    const pick = pickOf(option.name) ?? byItself(option, holds);
    if (!pick || usedUp(option.name, option.rider.oncePer) || notNow(option.name)) return [];
    const damage = riderAdds(option, sheet, pick.level, type, pick.versus ?? kind);
    return 'expression' in damage ? [{ name: option.name, damage, option, pick }] : [];
  });
  const addedDamage = addedFor(targetType);

  // Real dice: the use the switch saved for this pick, since no damage roll will save it.
  const spentBySwitch = (name: string) => (byHand && sheet?.riderUses?.some((u) => u.id === pickOf(name)?.id) ? pickOf(name) : undefined);
  const spentSaid = (name: string) => {
    const spent = spentBySwitch(name);
    return spent && (spent.spend && spent.level !== undefined ? `${spent.pool === 'pact' ? 'Pact' : levelName(spent.level).replace(' ', '-')} slot spent` : turnKey === null ? 'Used' : 'Used this turn');
  };
  // Picks whose save failed, by id, each with the one it replaced: what comes back is the last one that was saved.
  const unsaved = useRef(new Map<string, Pick_ | undefined>());
  /** A feature's switch going on. With real dice it spends here, and only here. */
  const addPick = (option: (typeof menu)[number], slot?: Pick<Pick_, 'level' | 'spend' | 'pool' | 'versus' | 'versusShown'>) => {
    // Real dice: which kind of slot is settled now, so that the same one can be given back.
    const pool = byHand && slot?.spend && slot.level !== undefined && sheet ? (spendsPact(sheet, { level: slot.level, pool: slot.pool }) ? 'pact' as const : slot.level) : slot?.pool;
    const pick: Pick_ = { name: option.name, id: randomId(), ...slot, ...(pool !== undefined && { pool }), ...(byHand && { turn: turnKey }) };
    const before = pickOf(option.name); // a second smite: stays where its own slot is not saved
    setAdded([...added.filter((a) => a.name !== option.name), pick]);
    const uses = byHand ? riderSpends([{ option, pick }], turnKey) : [];
    if (uses.length) void live!.recordRiders!(uses).then((ok) => {
      if (ok) return;
      unsaved.current.set(pick.id, before);
      setAdded((now) => {
        if (!now.some((a) => a.id === pick.id)) return now; // replaced since: the later one's answer looks after it
        let back = before;
        while (back && unsaved.current.has(back.id)) back = unsaved.current.get(back.id);
        return [...now.filter((a) => a.id !== pick.id), ...(back ? [back] : [])];
      });
    });
  };
  /** Off again. With app dice the pick is kept for its id, with real dice what it spent comes back within its turn. */
  const undoPick = (name: string) => {
    if (!byHand) return setAdded(added.map((a) => (a.name === name ? { ...a, undone: true } : a)));
    const spent = spentBySwitch(name);
    setAdded(added.filter((a) => a.name !== name));
    // Out of a fight there is no turn, so the switch only goes off.
    if (spent && turnKey !== null) live?.takeBackRider?.(spent.id, spent.spend ? spent.pool : undefined);
  };
  /** Real dice: the kind answered under the switch. It changes the dice, never the slot. */
  const answerKind = (name: string, kind: boolean) => setAdded(added.map((a) => (a.name === name && !a.undone ? { ...a, versus: kind } : a)));

  /** A damage line's roll with the riders that are on, after a natural 20 every die twice. */
  const rolledLine = ({ roll, label, type }: DamageLine, adds = addedDamage) => {
    const forRoll = { name: attack.name, damageRoll: roll, damageType: type || readDamageType(label) || attack.damageType || '', riders: [...shown, ...optionRiders], damageParts: attack.damageParts };
    const on = Object.fromEntries(shown.map((r) => [r.name, isOn(r)]));
    return attackDamageRoll(forRoll, { on, critical: crit, critDice, label, added: adds.map((a) => ({ label: a.name, expression: a.damage.expression.slice(1), type: a.damage.type ?? null })) });
  };
  // A roll that uses something waits for the save and the roll: a second press meanwhile does nothing.
  const saving = useRef(false);
  // A smite's extra die (Undead or Fiend) nobody has answered for, at a target of unknown kind: asked before the roll.
  const [kindAsk, setKindAsk] = useState<{ line: DamageLine; option: (typeof menu)[number]; level?: number } | null>(null);
  const unanswered = (a: (typeof addedDamage)[number]) => !!a.option.rider.versus && a.pick.versus === undefined && !a.pick.versusShown;
  const damageColumn = useRef<HTMLDivElement>(null);
  const rollDamage = async (line: DamageLine, kind?: boolean) => {
    const adds = kind === undefined ? addedDamage : addedFor(targetType, kind);
    const open = kind === undefined && !creatureTypeWord(targetType) && adds.find(unanswered);
    if (open) return void setKindAsk({ line, option: open.option, level: open.pick.level });
    const rolled = rolledLine(line, adds);
    const uses = riderSpends(adds, turnKey);
    if (!uses.length || !live?.recordRiders) return void sendDamage(rolled, line.label);
    if (saving.current) return;
    saving.current = true;
    // A slot is saved before the roll (the same id costs nothing on a second try); a use that spends nothing counts once the roll is made.
    const spends = uses.filter((u) => u.spend !== undefined);
    const once = uses.filter((u) => u.spend === undefined);
    if (!spends.length || await live.recordRiders(spends)) {
      const sent = sendDamage(rolled, line.label);
      if ((sent instanceof Promise ? await sent : true) && once.length) void live.recordRiders(once);
    }
    saving.current = false;
  };
  /** Rolls, and once the roll is made takes its picks off and ends what it used up; a refused roll keeps both. */
  const sendDamage = (rolled: ReturnType<typeof attackDamageRoll>, label: string | undefined) => {
    const inRoll = new Set(added.filter((a) => !a.undone).map((a) => a.id));
    const made = () => {
      setAdded((now) => now.filter((a) => !inRoll.has(a.id)));
      for (const r of rolled.spent) if (r.effectId) socket?.emitEffectEnd(r.effectId);
    };
    const answer = onRollDamage!(rolled.expression, rolled.purpose, rolled.damageParts, ...(twoHanded(attack, derived, label) ? [true as const] : []));
    if (!(answer instanceof Promise)) return void made();
    return answer.then((ok) => { if (ok) made(); return ok; });
  };

  const open = p.openRow.key === p.rowKey;
  const lines = damageLines(attack);
  const firstLine = firstRollable(lines);
  // What a slot adds at the hit (Divine Smite) is asked there.
  const atHit = menu.find((o) => o.rider.slot && o.slotLevels.length > 0 && !settled(o.name) && !o.usedThisTurn && !usedUp(o.name, o.rider.oncePer) && !notNow(o.name));
  // A smite that is on with no slot to take (taken off by hand, or spent already): the hit asks its kind alone, the answer for that hit only.
  const noSlot = atHit ? undefined : addedDamage.find((a) => a.option.rider.slot && (settled(a.name) || (!a.option.slotLevels.length && !a.pick.spend)) && unanswered(a))?.option;
  const asked = atHit ?? noSlot;
  const askedPick = asked && pickOf(asked.name);
  const bonus = p.variant?.bonus ?? bonusOf(derived);
  const title = p.variant?.title ?? itemDisplayName(attack.name);
  const named = p.variant?.title ?? attack.name;
  /** The row as it goes to a target, read when the request is sent. */
  const aimed = (targetId: string | null): AimedRow => {
    const there: ReturnType<NonNullable<typeof p.against>> = targetId === null || !p.against ? { targetType, riders } : p.against(targetId);
    const effective = there.riders.filter((r) => r.effectId);
    // What takes a slot is asked at the hit, picked in the row or not: a miss costs none.
    const asksKind = targetId !== null && !creatureTypeWord(there.targetType) ? noSlot : undefined;
    const extra = addedFor(there.targetType, undefined, there.holds).filter((a) => a.name !== atHit?.name && a.name !== asksKind?.name && (!a.pick.spend || settled(a.name)));
    return {
      attack: weaponInput(attack, derived, effective),
      options: {
        item: p.item, options: onOffers, on: Object.fromEntries(effective.map((r) => [r.name, isOn(r)])),
        added: extra.map((a) => ({ label: a.name, expression: a.damage.expression.slice(1), type: a.damage.type ?? null })),
        stopAfterHit: !!atHit || !!asksKind,
        ...(derived?.spellAttack && { spell: derived.derivedFrom.feature }),
      },
      // A lasting spell is gone on with: an action, which the server makes the bonus action where the spell says so (runningSpells.ts).
      ...(derived?.spellAttack ? { turn: { goesOn: { slot: 'action' as const } } } : bonus && { turn: { bonus } }),
      ...(p.variant && { refuse: p.variant.refuse, accepted: p.variant.accepted }),
      // Read here, with the rest: a smite may have been switched on while the target was chosen.
      ...(asked && { ask: { option: asked, answered: () => setAdded((now) => now.filter((a) => a.name !== asked.name)), ...(askedPick && { picked: { id: askedPick.id, level: askedPick.level ?? asked.slotLevel!, spend: askedPick.spend } }) } }),
      once: riderSpends(extra, turnKey),
      hit: (built) => {
        const used = new Set(extra.map((a) => a.pick.id));
        setAdded((now) => now.filter((a) => !used.has(a.id)));
        for (const r of built.spent ?? []) if (r.effectId) socket?.emitEffectEnd(r.effectId);
      },
    };
  };
  const rowNow = useRef(aimed);
  rowNow.current = aimed;
  // Real dice: the press chooses the target too, and the bar asks what the d20 shows.
  const aim = locked || (!onRollAttack && !p.realDice) ? null : p.aim;
  const startAim = (today: (() => void) | null) => aim!(
    {
      key: p.rowKey, name: title, symbol: <SymbolGlyph src={p.glyph} />,
    },
    reachAndRange, (targetId) => rowNow.current(targetId), today,
  );
  // Real dice, damage by hand: nothing goes to the server, so this press is the strike. False where it is refused.
  // Until its saves are through a second tap is dropped: it would count as the second strike.
  const striking = usePending();
  const strike = p.variant?.accepted && !locked ? () => {
    const { refuse, accepted } = p.variant!;
    if (striking.pending()) return false;
    if (refuse) useTargets.setState({ refusal: { text: refuse, anyway: false } });
    else void striking.run('', () => accepted!());
    return !refuse;
  } : undefined;
  const strikeHere = p.aim ? undefined : strike;
  const rollToHit = () => { if (strikeHere?.() !== false) void onRollAttack?.(expression, purpose); };
  // Without a target real dice are thrown and told at the table: there is only the strike to mark.
  const untargeted = !p.realDice ? rollToHit : strike ? () => void strike() : null;
  // The to-hit die's menu rolls past `rollToHit`: the row hears it, and refuses it the same way.
  const entry = useRef<HTMLDivElement>(null);
  const fromMenu = useRef<(e: Event) => void>(() => {});
  // A target picked in the menu makes it the strike too: nothing of that roll is sent, so it is marked here.
  fromMenu.current = (e) => { if ((e.target as HTMLElement).dataset.rollPurpose === purpose && (strikeHere ?? ((e as CustomEvent<{ targeted: boolean }>).detail.targeted ? strike : undefined))?.() === false) e.preventDefault(); };
  useEffect(() => {
    const el = entry.current!;
    const heard = (e: Event) => fromMenu.current(e);
    el.addEventListener(MENU_ROLL, heard);
    return () => el.removeEventListener(MENU_ROLL, heard);
  }, []);
  // The row whose attack is under way is marked; the rest is as before.
  const aiming = useTargets((t) => t.choice?.source.key === p.rowKey);
  // With a target to choose, the name starts the attack; holding it or a right click opens the row instead.
  const toggle = () => p.openRow.toggle(p.rowKey);
  const hold = useHoldToOpen(toggle, !!aim);
  // Auto, a hit: the damage is rolled once for each attack roll, with the riders that are on.
  const rolledAt = useRef<number | null>(null);
  useEffect(() => {
    if (hit?.then !== 'roll' || rolledAt.current === hit.at || !onRollDamage || !firstLine) return;
    rolledAt.current = hit.at;
    void rollDamage(firstLine);
  });

  const toHitDice = attackRowDice(asOption, mods, sheet, p.target);
  const toHitGroups: DiceGroup[] = [
    // With real dice the line says the whole roll, its d20 too.
    { expression: `${p.realDice ? '1d20' : ''}${formatBonus(toHit)}${toHitDice.filter((d) => d.dice.startsWith('-')).map((d) => d.dice).join('')}` },
    ...toHitDice.filter((d) => !d.dice.startsWith('-')).map((d) => ({ expression: d.dice, symbol: <span className="text-brand-ink"><SpellMark name={d.label} sheet={sheet} /></span> })),
  ];
  const toHitBlock = (
    <RollBlock key="hit" first still={p.realDice && !aim} expression={expression} groups={toHitGroups} label={`${named}: to hit ${formatBonus(toHit)}`} dim={dim} disabled={locked}
      onRoll={aim ? () => startAim(untargeted) : onRollAttack ? rollToHit : undefined}
      // The press-and-hold roll menu reads the roll's attributes; no callout or text selection under the finger.
      attrs={onRollAttack ? { ...rollTarget(expression, purpose, 'FIFTH_EDITION', undefined, reachAndRange, p.hints?.length ? { terms: [], notes: [], hints: p.hints } : undefined) } : undefined} />
  );
  const damageBlock = (line: DamageLine, key: number) => {
    const problem = diceExpressionProblem(line.roll);
    if (problem !== null) {
      // Damage the dice cannot read is shown and said why; the table says it too when pressed.
      return (
        <div key={key} className="flex min-h-10 flex-col justify-center pl-12 text-base text-ink [[data-stacked]_&]:pl-13">
          <span className="cursor-default [overflow-wrap:anywhere]" onClick={onRollDamage ? () => void onRollDamage(line.roll, damagePurpose(attack.name, line.label)) : undefined} {...notARoll(problem)}>{line.roll}</span>
          <span className="text-sm text-ink-muted">{line.label}</span>
        </div>
      );
    }
    const rolled = rolledLine(line);
    // A fixed figure's damage symbol is the square's: not said twice (sketch: the fist's "5").
    const fixed = dieForExpression(rolled.expression) === null;
    const groups = fixed ? rolled.damageParts.map((g) => ({ ...g, type: undefined })) : rolled.damageParts;
    const caption = [line.label, crit ? CRIT_WORD : undefined].filter(Boolean).join(', ') || undefined;
    const word = `${crit ? `${CRIT_WORD} ` : ''}${line.label ?? 'damage'} ${rolled.expression}`;
    const type = readDamageType(rolled.damageParts[0]?.type ?? undefined);
    return (
      <RollBlock key={key} still={p.realDice} expression={rolled.expression} groups={groups} caption={caption} label={`${named}: ${word}`} dim={dim} disabled={locked}
        symbol={type && <DamageTypeIcon type={type} size={18} />}
        onRoll={onRollDamage ? () => void rollDamage(line) : undefined}
        attrs={{ title: `Click to roll ${line.label ?? 'damage'}: ${rolled.expression}`, ...sheetRoll }} />
    );
  };
  const first = lines[0];

  // Open, the facts below say the reach or the range: the line drops what repeats it.
  const parts: ReactNode[] = [
    ...attackLine(attack, longer).filter((part) => !open || (part !== `Melee ${(attack.range ?? 5) + longer} ft` && part !== `Ranged ${attack.range} ft`)),
    ...(p.variant ? [p.variant.fact] : []),
  ];
  // Said before the roll, as other missing things are; the attack is rolled all the same (SRD 5.1, Ammunition).
  const ammo = live && live.ammoCharges !== 'manual' && sheet ? ammoWeapon(sheet, attack.name, attack.properties) : null;
  const shot = ammo && spendAmmunition(sheet?.inventory ?? [], ammo);
  if (shot?.ok && shot.index === null) parts.push(<span key="ammo" className="text-warning-ink">{shot.warning}</span>);
  const prose = [attack.notes, ...notes.map((line) => `${line}.`)].filter(Boolean).join(' ');
  const active = [...shown.filter(isOn), ...optionRiders];
  const details: SheetDetails = {
    facts: [
      ...(derived?.attacksPerAction ? [{ label: 'Attacks per action', value: `${derived.attacksPerAction.count}, ${derived.attacksPerAction.from}` }] : []),
      ...(attack.range != null ? [{ label: attack.range <= 10 ? 'Reach' : 'Range', value: `${attack.range <= 10 ? attack.range + longer : attack.range} ft` }] : []),
    ],
    text: prose || undefined,
    // Parts is its own paragraph, so it cannot stand in `text`'s.
    actions: derived && first && diceExpressionProblem(first.roll) === null ? (
          <div className="flex flex-col gap-3">
            <Parts group={{ terms: toHitTerms(derived, onOffers.filter((o) => o.toHit !== 0).map((o) => optionTerm(o.name, o.toHit))), dice: derived.toHitDice.map((d) => ({ label: d.label, dice: d.dice.startsWith('-') ? d.dice : `+${d.dice}` })) }} lead="To hit" />
            <Parts group={{ terms: damageTerms(crit ? critExpression(first.roll, critDice) : first.roll, derived.damage.terms, onOffers.filter((o) => o.damage !== 0).map((o) => optionTerm(o.name, o.damage)), 'weapon', readDamageType(first.type) ?? undefined), dice: [...riderDiceOf(active.filter((r) => r.effectId), crit), ...riderDiceOf(addedDamage, crit)], tips: dieTips(derived, first.roll) }} lead="Damage" />
          </div>
    ) : undefined,
  };

  const castable = p.casting && !quiet && !derived?.spellAttack ? castableExtras(sheet, [...shown, ...held].map((r) => r.name), p.casting.edition) : [];
  // The running and the castable spells in the sheet's spell order, so a row stays where it is when its spell starts or ends; a spell the sheet does not list comes last.
  const spellOrder = (sheet?.spellcasting?.spells ?? []).map((spell) => spellKey(spell.name ?? ''));
  const placeOf = ({ name }: { name: string }) => { const at = spellOrder.indexOf(spellKey(name)); return at < 0 ? spellOrder.length : at; };
  const spellRows = [...[...shown, ...held].map((rider) => ({ name: rider.name, rider, extra: undefined })), ...castable.map((extra) => ({ name: extra.name, rider: undefined, extra }))]
    .sort((a, b) => placeOf(a) - placeOf(b));
  const switches = offers.length + (quiet ? 0 : menu.length) + spellRows.length > 0;
  return (
    // Opened, the whole attack stands on the lighter surface: it brings its own space, and no hairline runs beside it.
    <div ref={entry} data-tour={tourAnchor('attack', attack.name)} data-attack-entry={named} data-attack-open={open || undefined} data-attack-aiming={aiming || undefined}
      {...hold}
      className={cn('border-hairline pb-3 [[data-attack-entry]+&]:border-t', open && 'flow-root border-t-0! pb-0! last:pb-1! [&+[data-attack-entry]]:border-t-transparent',
        aiming && '-mx-2 mt-2 mb-1 rounded-xl border-t-transparent! bg-fill p-2! [&+[data-attack-entry]]:border-t-transparent')}>
      <SheetRow symbol={<SymbolGlyph src={p.glyph} />} title={title} parts={parts} dim={dim} mark={attack.properties?.includes('bonus action') ? 'bonus' : undefined}
        openHint={aim ? `Shift+Enter or a right click ${open ? 'closes' : 'opens'} the details.` : undefined}
        details={details} open={open} onToggle={aim && !open ? () => startAim(untargeted) : toggle}
        trailing={strikeHere && !onRollAttack ? <SheetRowButton aria-label={`Use ${title}`} onClick={() => void strikeHere()}>Use</SheetRowButton> : undefined}>
      {/* To hit, then every damage line in one column beside it (versatile under the main one); under 375 px the two stack. */}
      {/* The hairline sits in the 17 px before the damage column: where the column wraps, it falls outside the clip and no line starts a row. */}
      <div ref={rolls} data-rolls="" className="flex flex-wrap items-start gap-x-[1.0625rem] gap-y-2 [clip-path:inset(-0.25rem)]">
        {toHitBlock}
        {lines.length > 0 && (
          <div ref={damageColumn} className="relative flex min-w-0 flex-[1_1_auto] flex-col gap-2 before:absolute before:inset-y-0 before:-left-[0.5625rem] before:w-px before:bg-hairline">{lines.map((line, i) => damageBlock(line, i))}</div>
        )}
      </div>
      {kindAsk && (
        <KindAsk anchor={damageColumn} option={kindAsk.option} onClose={() => setKindAsk(null)}
          extra={`+${kindAsk.option.rider.versus!.dice}d${kindAsk.option.rider.dice?.sides}`}
          onAnswer={(kind) => { setKindAsk(null); void rollDamage(kindAsk.line, kind); }} />
      )}
      {critNotes.map((line) => <p key={line} className="mt-2 text-sm text-ink-muted">{line}</p>)}
      {hit && firstLine && onRollDamage && (
        <div className="mt-2" {...(hit.then === 'offer' ? { 'data-attack-offer': '' } : { 'data-attack-rolled': '' })}>
          <AutomationHint ruleKey="attackDamage">{hit.then === 'offer' ? 'Roll the damage if it hits.' : 'A hit: the app rolled the damage.'}</AutomationHint>
        </div>
      )}
      {switches && (
      <div className="@container mt-2 not-has-[.sheet-cast]:-mb-2 flex flex-col [&>[data-attack-switch]+[data-attack-switch]]:mt-2.5 [&>[data-attack-switch]+[data-attack-switch]]:pt-2.5!">
      {offers.map((o) => (
        <Switch key={o.name} name={o.name} quiet={quiet} dim={dim} symbol={<StateIcon name={o.reckless ? 'raging' : 'target'} size={20} />}
          line={[...optionParts(o), ...(o.reckless && (reckless!.held ? HELD : reckless!.refused) ? [<span key="off" className="text-warning-ink">{reckless!.held ? HELD : reckless!.refused}</span>] : [])]}>
          <OnOff label={`${o.name} on ${named}`} checked={isOptionOn(o)} disabled={(o.reckless && reckless!.held) || locked}
            onChange={(next) => (o.reckless ? reckless!.set(next) : setOptionOn({ ...optionOn, [o.name]: next }))} />
        </Switch>
      ))}
      {/* Who only looks sees no row for what could be added (a smite). */}
      {!quiet && menu.map((o) => (
        <Addable key={o.name} quiet={quiet} dim={dim} option={o} sheet={sheet} live={live} targetType={targetType} attackName={named} locked={locked}
          atOnce={byHand} said={spentSaid(o.name)} onVersus={(kind) => answerKind(o.name, kind)}
          aimed={!!aim} pick={pickOf(o.name)} spentPick={pickOf(o.name) ? undefined : spentPickOf(o.name)}
          used={usedUp(o.name, o.rider.oncePer) ? (turnKey === null ? 'Used' : 'Used this turn') : notNow(o.name) ? 'Not your turn' : null}
          onReset={() => { setAdded(added.filter((a) => a.name !== o.name)); if (usedUp(o.name, o.rider.oncePer)) live?.resetRider?.(o.name, turnKey); else setAllowed({ ...allowed, [o.name]: turnKey }); }}
          onAdd={(slot) => addPick(o, slot)}
          onUndo={() => undoPick(o.name)}
          onRestore={() => setAdded(added.map((a) => (a.name === o.name ? { ...a, undone: false } : a)))} />
      ))}
      {spellRows.map(({ rider, extra }) => {
        // Not running yet: Cast, and the row is the spell's switch.
        if (extra) return (
          <CastRow key={extra.name} extra={extra} sheet={sheet!} casting={p.casting!} mods={mods} draw={(button, panel) => (
            <>
              <Switch name={extra.name} quiet={quiet} dim={dim} symbol={<SpellMark name={extra.name} sheet={sheet} size="block size-5" />}
                line={[<DiceTerm key="dice" groups={[{ expression: extra.dice, type: extra.type }]} size={18} tap={false} />, 'Not running']}>
                <span className="sheet-cast contents [&>button]:touch-hit [&>button]:h-9! [&>button]:text-sm!">{button}</span>
              </Switch>
              {panel}
            </>
          )} />
        );
        const view = riderContext.viewOf(rider.effectId!);
        const isHeld = held.includes(rider);
        const on = !isHeld && isOn(rider);
        const mark = lacksMark(rider, view) && view?.canEnd && !isHeld ? riderContext.mark : undefined;
        const { text, warning } = riderFact(rider, view, { on, held: isHeld, refused: mark?.refused, markName: rider.markTargetId ? riderContext.nameOf(rider.markTargetId) : undefined });
        const dice = 'expression' in rider.damage ? rider.damage.expression.replace(/^\+/, '') : null;
        return (
          <Switch key={rider.name} name={rider.name} quiet={quiet} dim={dim}
            symbol={view?.effect.source?.kind === 'spell' ? <SpellMark name={view.effect.source.name} sheet={sheet} size="size-5" /> : smiteIcon(rider.name) ? <Glyph name={rider.name} /> : <StateIcon name={view ? effectState(view).icon : 'boon'} size={20} />}
            line={[...(dice ? [<DiceTerm key="dice" groups={[{ expression: dice, type: rider.type }]} size={18} tap={false} />] : []), ...(text ? [warning ? <span key="off" className="text-warning-ink">{text}</span> : text] : [])]}>
            {mark
              ? <SheetRowButton disabled={mark.busy || locked} aria-label={`Mark ${mark.name} with ${rider.name}`} onClick={() => mark.put(rider.effectId!)}>Mark</SheetRowButton>
              : <OnOff label={`${rider.name} on ${named}`} checked={on} disabled={isHeld || locked} onChange={(next) => setSwitched({ ...switched, [rider.effectId!]: { on: next, against: against(rider) } })} />}
          </Switch>
        );
      })}
      </div>
      )}
      </SheetRow>
    </div>
  );
}

const kindsOf = (types: readonly string[]) => types.join(' or ').replace(/^./, (c) => c.toUpperCase());

/** At the damage roll where no target was chosen: is it one of the kinds the smite's extra die is for. Closed, nothing is rolled. */
function KindAsk({ anchor, option, extra, onAnswer, onClose }: { anchor: RefObject<HTMLElement | null>; option: ReturnType<typeof addableRiders>[number]; extra: string; onAnswer: (kind: boolean) => void; onClose: () => void }) {
  const kinds = kindsOf(option.rider.versus!.types);
  return (
    <CastPopover anchor={anchor} title={option.name} symbol={spellSymbol({ name: option.name })} menu={false} shows="kind" onClose={onClose}>
      <div data-autofocus role="group" aria-label={`${kinds}?`} tabIndex={-1} className="text-sm text-ink outline-none">
        <BlockHeader tone="sub" size={16}>{kinds}?</BlockHeader>
        <div className={`mt-u16 ${WINDOW_ACTIONS}`}>
          <Button variant="soft" onClick={() => onAnswer(false)}>No</Button>
          <Button variant="soft" onClick={() => onAnswer(true)}>Yes, {extra}</Button>
        </div>
      </div>
    </CastPopover>
  );
}

/** A class feature's glyph as the old add rows had it: a smite its winged sword, else its class's picture, else its own symbol. */
function Glyph({ name }: { name: string }) {
  const Smite = smiteIcon(name);
  // 18: the sword fills its box, the other ring symbols keep air in theirs (ink 17.6 beside a weapon's 17).
  if (Smite) return createElement(Smite, { className: 'size-4.5' });
  const owner = featureSourceOf(name)?.replace(/^class:/, '');
  const picture = owner && classPicture({ name: owner });
  return picture ? <img src={picture} alt="" className="size-full! max-h-none! max-w-none! rounded-full" /> : <SpellMark name={name} size="block size-5" />;
}

/** A spell's or effect's own symbol by name, as the Spells tab draws it. */
function SpellMark({ name, sheet, size = 'inline-block size-4' }: { name: string; sheet?: FifthEditionCharacterData; size?: string }) {
  // A smite's sword, a mark and a damage type come as `icon`, in place of the school's glyph.
  const { icon: Icon, src } = (sheet && sheetSpellSymbol(sheet, name)) || spellSymbol({ name });
  return Icon || src ? <span className="inline-block" title={name}>{Icon ? <Icon className={size} strokeWidth={1.8} /> : <SymbolGlyph src={src!} className={size} />}</span> : null;
}

/** One switch under an attack (sketch `.opt`): ring, name, its facts, the control at the end. */
function Switch({ name, symbol, line, quiet, dim, children }: { name: string; symbol: ReactNode; line?: ReactNode[]; quiet: boolean; dim: boolean; children: ReactNode }) {
  return (
    // Dimmed with its attack (a form, a down character), as SheetRow dims its own parts. Three parts wrap in a narrow sheet: 12 px to the line then.
    <Row data-attack-switch={name} title={name} className={cn('min-h-11! py-0! [&_.row-title]:text-sm! [&_.row-title]:font-semibold!', line && line.length > 2 && '@max-[29rem]:[&>.row-text]:pt-1 @max-[29rem]:[&>.row-text]:pb-0.5 @max-[29rem]:last:[&>.row-text]:pb-2',
      dim && '[&>.row-trail]:opacity-[.42] [&_.row-title]:text-ink-muted')}
      lead={<span className={cn('grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary [&>*]:max-size-5', dim && 'opacity-[.42]')}>{symbol}</span>}
      line={line?.length ? <span className="library-row-parts">{line.map((part, i) => <span key={i}>{part}</span>)}</span> : undefined}
      trailing={quiet ? undefined : children} />
  );
}

/** A class feature that can come on top of the damage (Sneak Attack, Divine Smite): a switch, for a smite with its slot level. */
function Addable({ quiet, dim, option, sheet, live, targetType, attackName, locked, aimed, pick, spentPick, used, onReset, onAdd, onUndo, onRestore,
  said, atOnce, onVersus }: {
  quiet: boolean; dim: boolean; option: ReturnType<typeof addableRiders>[number]; sheet?: FifthEditionCharacterData; live?: AttackBlockProps['live']; targetType?: string; attackName: string; locked: boolean;
  /** A target can still be chosen: what depends on its kind is asked at the hit, not here. */
  aimed: boolean;
  /** Real dice: what switching it on spent, and the kind asked under the switch. */
  said?: string; atOnce?: boolean; onVersus: (kind: boolean) => void;
  pick?: Pick_; spentPick?: Pick_; used: string | null; onReset: () => void; onAdd: (slot?: Pick<Pick_, 'level' | 'spend' | 'pool' | 'versus' | 'versusShown'>) => void; onUndo: () => void; onRestore: () => void;
}) {
  const { slot } = option.rider;
  const mode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  const state = riderState(option, { sheet, live, targetType, pick, spentPick, used });
  const [asking, setAsking] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null); // the row's end: the level button is not drawn beside Again
  const { levels } = state;
  // A smite's extra die (Undead or Fiend) where no target will come: a kind the app does not know is asked, also with one level to take.
  const [byHand, setByHand] = useState<boolean>();
  const versus = aimed ? undefined : option.rider.versus;
  const type = creatureTypeWord(targetType);
  const kinds = versus && kindsOf(versus.types);
  const toggle = (on: boolean) => {
    // What the window at the button leaves behind takes no second tap (justShown.ts).
    justShown();
    if (!on) return onUndo();
    if (spentPick) return onRestore();
    if (!slot) return onAdd();
    // An empty kind of slot is a row of the menu, but no choice.
    const open = levels?.filter((l) => mode === 'leave' || l.left > 0);
    if (open && (open.length > 1 || mode === 'ask' || (!atOnce && versus && type === null))) { setByHand(undefined); return setAsking(true); }
    onAdd({ level: state.level, spend: !!levels && mode === 'spend', ...(open?.[0]?.pool !== undefined && { pool: open[0].pool }) });
  };
  const warning = state.warning;
  // Real dice, the slot gone with the switch: a second smite (Extra Attack) spends one more of the same level.
  const again = atOnce && slot && state.on && state.spent && !used;
  const left = (l: { left: number; pool?: number | 'pact' }) => l.left > 0 && (l.pool === undefined || l.pool === pick?.pool);
  const smiteAgain = () => {
    justShown();
    if (levels?.some((l) => l.level === pick!.level && left(l))) onAdd({ level: pick!.level, spend: true, pool: pick!.pool });
    else { setByHand(pick?.versus); setAsking(true); } // none left of that level: the level is chosen anew
  };
  return (
    <>
      <Switch name={option.name} quiet={quiet} dim={dim} symbol={<Glyph name={option.name} />}
        line={[
          ...(state.dice && !slot ? [<DiceTerm key="dice" groups={[{ expression: state.dice, type: state.type }]} size={18} tap={false} />] : []),
          ...(warning ? [<span key="warning" className="text-warning-ink">{warning}</span>] : said ? [said] : state.fact ? [state.fact] : []),
        ]}>
        <span ref={anchor} className="flex items-center gap-2" onClickCapture={holdEarlyPress}>
          {again && <SheetRowButton aria-label={`${option.name} again on ${attackName}`} onClick={smiteAgain} disabled={locked || !levels?.some((l) => l.left > 0)}>Again</SheetRowButton>}
          {slot && state.level !== undefined && !used && !again && (
            <button type="button" disabled={!levels || state.noSlot || state.spent || locked} title={state.fact}
              aria-label={`Slot level for ${option.name}`} onClick={() => { setByHand(pick?.versus); setAsking(true); }}
              className="touch-target -mr-1 flex h-9 items-center gap-1 rounded-lg pr-1 pl-2 text-sm text-ink-secondary hover:bg-hover disabled:hover:bg-transparent">
              <span className="[text-box:trim-both_cap_alphabetic]">{`${state.level}${state.level === 1 ? 'st' : state.level === 2 ? 'nd' : state.level === 3 ? 'rd' : 'th'} level`}</span>
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          )}
          {used
            ? <SheetRowButton aria-label={`Reset ${option.name} on ${attackName}`} onClick={onReset} disabled={locked}>Reset</SheetRowButton>
            : <OnOff label={`${option.name} on ${attackName}`} checked={state.on} disabled={(state.noSlot && !pick) || locked} onChange={toggle} />}
        </span>
      </Switch>
      {/* Real dice: the slot went with the switch, so the kind is asked under it (where the slot window came up, it was asked there). */}
      {atOnce && state.on && versus && type === null && !pick?.versusShown && (
        <Switch name={kinds!} quiet={quiet} dim={dim} symbol={<SymbolGlyph src={choiceSymbol(undefined, 'class:ranger:favored enemy', versus.types[0]).src} />}
          line={[<DiceTerm key="dice" groups={[{ expression: `${versus.dice}d${option.rider.dice?.sides}`, type: state.type }]} size={18} tap={false} />]}>
          <OnOff label={kinds!} checked={!!pick?.versus} disabled={locked} onChange={onVersus} />
        </Switch>
      )}
      {asking && levels && sheet && (
        <SlotAdd anchor={anchor} name={option.name} sheet={sheet} mode={mode} levels={levels} atOnce={atOnce} onClose={() => setAsking(false)}
          versus={versus && { types: versus.types, dice: `${versus.dice}d${option.rider.dice?.sides}`, on: byHand ?? (!!type && versus.types.includes(type)), onChange: setByHand }}
          adds={(level) => { const at = riderAdds(option, sheet, level, targetType, byHand); return 'expression' in at ? <DiceTerm groups={[{ expression: at.expression.replace(/^\+/, ''), type: at.type }]} /> : null; }}
          what={(level) => {
            if (riderSameAsBelow(option, sheet, level, targetType, byHand)) return { text: <span className="text-ink-muted">same effect</span> };
            const at = riderAdds(option, sheet, level, targetType, byHand);
            return 'expression' in at ? { text: <DiceTerm groups={[{ expression: at.expression.replace(/^\+/, ''), type: at.type }]} tap={false} /> } : null;
          }}
          onAdd={(picked) => { setAsking(false); onAdd({ ...picked, ...(versus && byHand !== undefined && { versus: byHand }), ...(versus && type === null && { versusShown: true }) }); }} />
      )}
    </>
  );
}
