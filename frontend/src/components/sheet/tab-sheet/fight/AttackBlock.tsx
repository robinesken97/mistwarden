// Added for Mistwarden on 2026-12-23.
/**
 * One attack of the sheet tab (sketch bogen-final `.attack`): the row (ring, name, reach and properties; opened, the
 * facts, the sums and the notes), under it to hit and damage as die buttons with their dice, then what can be switched on.
 * The behaviour is AttacksList's AttackEntry; the roll menu, the hit offer and the slot window are the old ones.
 */

import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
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
import { holdEarlyPress, justShown } from '@/components/character-sheets/fifth-edition/components/justShown';
import { notARoll, rollTarget, sheetRoll } from '@/components/character-sheets/useSheetRolls';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { CastRow, type RiderPicks, type RowCasting } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { dieForExpression } from '@/utils/rollFormula';
import {
  attackNotes, attackOptions, critDiceOf, critExpression, optionRider, readDamageType,
  type AttackOptionOffer, type AttackRider, type DerivedAttack, type SourcedModifier,
} from '@/utils/rules/effects';
import { alwaysPicks } from '@/utils/featureBlocks';
import { attackDamageRoll, attackRollDice, sheetSpellSymbol } from '@/utils/sheetAttacks';
import { rollDiceTerms } from '@/utils/rules/effects/evaluate';
import { attackFits, type HitItem } from '@/utils/rules/effects/attacks';
import { levelName, riderUsed, ownTurnRider, spendsOnCast, spendsPact } from '@/utils/sheetMechanics';
import { classPicture, itemDisplayName, smiteIcon, spellSymbol } from '@/utils/libraryRowContent';
import { featureSourceOf } from '@/utils/termElement';
import { effectState } from '@/utils/tokenStates';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { randomId } from '@/utils/uuid';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { cn } from '@/utils/cn';
import SheetRow, { SheetRowButton, type SheetDetails } from '../../SheetRow';
import type { OpenRow } from '../../types';
import {
  PLUS, attackLine, bonusOf, damageLines, firstRollable, lacksMark, optionParts, riderAdds, riderFact, riderSpends, riderState, twoHanded,
  HELD, type DamageLine, weaponRoll,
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
  attack: Omit<FifthEditionAttack, 'mode'>;
  derived?: DerivedAttack;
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
  reckless?: { on: boolean; held: boolean; refused: string | null; set: (on: boolean) => void };
  sheet?: FifthEditionCharacterData;
  hints?: string[];
  live?: Pick<SheetLive, 'recordRiders' | 'resetRider' | 'takeBackRider' | 'slotsOnCast'>;
  turnKey: string | null;
  othersTurn: boolean;
  targetType?: string;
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
  against?: (targetId: string | null) => { targetType?: string; riders: readonly AttackRider[] };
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
function RollBlock({ expression, groups, caption, onRoll, attrs, label, symbol, dim, disabled, first, lit, still }: {
  expression: string; groups: DiceGroup[]; /** A named line's name, a critical hit's word. */ caption?: string; onRoll?: () => void; attrs?: object; label: string; symbol?: ReactNode; dim: boolean; disabled: boolean; first?: boolean; /** On the opened attack's lighter surface. */ lit: boolean; still?: boolean | undefined;
}) {
  const face = dieForExpression(expression);
  // View only, the line is as high as its drawing: a tile's height would add air no viewer sees a reason for.
  return (
    <div className={cn('flex min-w-0 items-center', (onRoll || disabled || still) && 'min-h-10', first ? 'gap-3' : 'gap-2')}>
      {onRoll || disabled ? (
        <DieButton expression={expression} symbol={symbol} aria-label={`Roll ${label}`} {...attrs} disabled={disabled} onClick={onRoll} className={cn(DIE, lit && 'bg-hover!', dim && DIM)} />
      ) : still ? (
        <span role="img" aria-label={label} className={cn(STILL, lit && 'bg-hover', dim && DIM)}>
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

export default function AttackBlock(p: AttackBlockProps) {
  const { attack, derived, mods, sheet, reckless, riders, heldRiders, riderContext, setAdded, live, turnKey, othersTurn, targetType, crit, kill, hit, dim, locked, quiet } = p;
  // Locked, nothing rolls, a hit that settles afterwards included.
  const [onRollAttack, onRollDamage] = locked ? [] : [p.onRollAttack, p.onRollDamage];
  // The player's option switches on this attack, by option name: all off until switched on. Reckless is the table's effect, not kept here.
  const [optionOn, setOptionOn] = useState<Record<string, boolean>>({});
  const { asOption, attrs: reachAndRange } = weaponRoll(attack, derived, mods);
  const offers = attackOptions(asOption, mods).filter((o) => !o.reckless || reckless);
  const isOptionOn = (o: AttackOptionOffer) => (o.reckless ? reckless!.on : !!optionOn[o.name]);
  const onOffers = offers.filter(isOptionOn);
  const { prose: notes, afterCrit: critNotes } = attackNotes(asOption, mods, crit || kill);
  const critDice = critDiceOf(asOption, mods, sheet).count;
  const toHit = attack.attackBonus + onOffers.reduce((sum, o) => sum + o.toHit, 0);
  const optionRiders = onOffers.filter((o) => o.damage > 0).map(optionRider);
  // A rider switch by hand holds until the target or the mark says otherwise.
  const [switched, setSwitched] = useState<Record<string, { on: boolean; against: string }>>({});
  const against = (r: AttackRider) => (lacksMark(r, riderContext.viewOf(r.effectId!)) ? 'no mark' : String(r.on));
  const isOn = (r: AttackRider) => (switched[r.effectId!]?.against === against(r) ? switched[r.effectId!].on : r.on);
  const socket = useOptionalWebSocket()?.socket;
  const rollDice = attackRollDice(asOption, mods, sheet);
  const expression = `1d20${rollDice}${formatBonus(toHit)}`;
  const purpose = attackPurpose(attack.name);
  const shown = riders.filter((r) => r.effectId);
  const held = derived?.spellAttack ? [] : heldRiders;
  const weapon = derived ?? typedWeaponAttack(attack.name);
  const menu = weapon && !derived?.spellAttack ? addableRiders(weapon, sheet) : [];
  // Real dice: no damage roll spends a pick, so its switch does, and the pick holds for the turn it was made in.
  const byHand = !!p.realDice && !!live?.recordRiders;
  const added = alwaysPicks(byHand ? p.added.filter((a) => a.turn === undefined || a.turn === turnKey) : p.added, menu); // Improved Divine Smite is on without a press
  const pickOf = (name: string) => added.find((a) => a.name === name && !a.undone);
  const spentPickOf = (name: string) => added.find((a) => a.name === name && a.undone && sheet?.riderUses?.some((u) => u.id === a.id));
  const usedUp = (name: string, oncePer?: string) => oncePer === 'turn' && !!live?.recordRiders && !!sheet && riderUsed(sheet, name, turnKey)
    && !sheet.riderUses?.some((u) => u.id === pickOf(name)?.id);
  // A rider for the own turns, in another's: not offered until Reset, which holds for that turn.
  const [allowed, setAllowed] = useState<Record<string, string | null>>({});
  const notNow = (name: string) => othersTurn && ownTurnRider(name) && allowed[name] !== turnKey;
  const addedFor = (type: string | undefined) => menu.flatMap((option) => {
    const pick = pickOf(option.name);
    if (!pick || usedUp(option.name, option.rider.oncePer) || notNow(option.name)) return [];
    const damage = riderAdds(option, sheet, pick.level, type, pick.versus);
    return 'expression' in damage ? [{ name: option.name, damage, option, pick }] : [];
  });
  const addedDamage = addedFor(targetType);

  /** A damage line's roll with the riders that are on, after a natural 20 every die twice. */
  const rolledLine = ({ roll, label, type }: DamageLine) => {
    const forRoll = { name: attack.name, damageRoll: roll, damageType: type || readDamageType(label) || attack.damageType || '', riders: [...shown, ...optionRiders] };
    const on = Object.fromEntries(shown.map((r) => [r.name, isOn(r)]));
    return attackDamageRoll(forRoll, { on, critical: crit, critDice, label, added: addedDamage.map((a) => ({ label: a.name, expression: a.damage.expression.slice(1), type: a.damage.type ?? null })) });
  };
  // A roll that uses something waits for the save and the roll: a second press meanwhile does nothing.
  const saving = useRef(false);
  const rollDamage = async (rolled: ReturnType<typeof attackDamageRoll>, label: string | undefined) => {
    const uses = riderSpends(addedDamage, turnKey);
    if (!uses.length || !live?.recordRiders) return void sendDamage(rolled, label);
    if (saving.current) return;
    saving.current = true;
    // A slot is saved before the roll (the same id costs nothing on a second try); a use that spends nothing counts once the roll is made.
    const spends = uses.filter((u) => u.spend !== undefined);
    const once = uses.filter((u) => u.spend === undefined);
    if (!spends.length || await live.recordRiders(spends)) {
      const sent = sendDamage(rolled, label);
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
  const atHit = menu.find((o) => o.rider.slot && o.slotLevels.length > 0 && !o.usedThisTurn && !usedUp(o.name, o.rider.oncePer) && !notNow(o.name));
  const atHitPick = atHit && pickOf(atHit.name);
  const bonus = bonusOf(derived);
  /** The row as it goes to a target, read when the request is sent. */
  const aimed = (targetId: string | null): AimedRow => {
    const there = targetId === null || !p.against ? { targetType, riders } : p.against(targetId);
    const effective = there.riders.filter((r) => r.effectId);
    // What takes a slot is asked at the hit, picked in the row or not: a miss costs none.
    const extra = addedFor(there.targetType).filter((a) => a.name !== atHit?.name && !a.pick.spend);
    const line = firstLine;
    return {
      attack: {
        name: attack.name, attackBonus: attack.attackBonus, range: attack.range ?? undefined, riders: effective,
        ...(line && { damageRoll: line.roll, damageType: line.type || readDamageType(line.label) || attack.damageType || undefined, hands: twoHanded(attack, derived, line.label) ? 2 as const : 1 as const }),
        properties: derived?.properties ?? weapon?.properties, ability: derived?.ability,
        additionalDamage: attack.additionalDamage, oneHandedDamageRoll: derived?.oneHandedDamageRoll,
      },
      options: {
        item: p.item, options: onOffers, on: Object.fromEntries(effective.map((r) => [r.name, isOn(r)])),
        added: extra.map((a) => ({ label: a.name, expression: a.damage.expression.slice(1), type: a.damage.type ?? null })),
        stopAfterHit: !!atHit,
      },
      ...(bonus && { turn: { bonus } }),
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
  const aim = locked || !onRollAttack ? null : p.aim;
  const startAim = (today: () => void) => aim!(
    {
      key: p.rowKey, name: itemDisplayName(attack.name), symbol: <SymbolGlyph src={p.glyph} />,
      ...(atHit && { ask: { option: atHit, answered: () => setAdded((now) => now.filter((a) => a.name !== atHit.name)), ...(atHitPick && { picked: { id: atHitPick.id, level: atHitPick.level ?? atHit.slotLevel!, spend: atHitPick.spend } }) } }),
    },
    reachAndRange, (targetId) => rowNow.current(targetId), today,
  );
  const rollToHit = () => void onRollAttack?.(expression, purpose);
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
    void rollDamage(rolledLine(firstLine), firstLine.label);
  });

  const toHitDice = rollDiceTerms([`attack.${attackFits(asOption, 'ranged') ? 'ranged' : 'melee'}`, 'attack.all'], mods, sheet);
  const toHitGroups: DiceGroup[] = [
    // With real dice the line says the whole roll, its d20 too.
    { expression: `${p.realDice ? '1d20' : ''}${formatBonus(toHit)}${toHitDice.filter((d) => d.dice.startsWith('-')).map((d) => d.dice).join('')}` },
    ...toHitDice.filter((d) => !d.dice.startsWith('-')).map((d) => ({ expression: d.dice, symbol: <span className="text-brand-ink"><SpellMark name={d.label} sheet={sheet} /></span> })),
  ];
  const toHitBlock = (
    <RollBlock key="hit" first still={p.realDice} lit={open || aiming} expression={expression} groups={toHitGroups} label={`${attack.name}: to hit ${formatBonus(toHit)}`} dim={dim} disabled={locked}
      onRoll={onRollAttack ? () => (aim ? startAim(rollToHit) : rollToHit()) : undefined}
      // The press-and-hold roll menu reads the roll's attributes; no callout or text selection under the finger.
      attrs={onRollAttack ? { className: 'select-none [-webkit-touch-callout:none]', ...rollTarget(expression, purpose, 'FIFTH_EDITION', undefined, reachAndRange, p.hints?.length ? { terms: [], notes: [], hints: p.hints } : undefined) } : undefined} />
  );
  const damageBlock = (line: DamageLine, key: number) => {
    const problem = diceExpressionProblem(line.roll);
    if (problem !== null) {
      // Damage the dice cannot read is shown and said why; the table says it too when pressed.
      return (
        <div key={key} className="flex min-h-10 flex-col justify-center pl-13 text-base text-ink">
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
      <RollBlock key={key} still={p.realDice} lit={open} expression={rolled.expression} groups={groups} caption={caption} label={`${attack.name}: ${word}`} dim={dim} disabled={locked}
        symbol={type && <DamageTypeIcon type={type} size={18} />}
        onRoll={onRollDamage ? () => void rollDamage(rolled, line.label) : undefined}
        attrs={{ title: `Click to roll ${line.label ?? 'damage'}: ${rolled.expression}`, ...sheetRoll }} />
    );
  };
  const first = lines[0];

  // Open, the facts below say the reach or the range: the line drops what repeats it.
  const parts: ReactNode[] = attackLine(attack).filter((part) => !open || (part !== `Melee ${attack.range} ft` && part !== `Ranged ${attack.range} ft`));
  const prose = [attack.notes, ...notes.map((line) => `${line}.`)].filter(Boolean).join(' ');
  const active = [...shown.filter(isOn), ...optionRiders];
  const details: SheetDetails = {
    facts: [
      ...(derived?.attacksPerAction ? [{ label: 'Attacks per action', value: `${derived.attacksPerAction.count}, ${derived.attacksPerAction.from}` }] : []),
      ...(attack.range != null ? [{ label: attack.range <= 10 ? 'Reach' : 'Range', value: `${attack.range} ft` }] : []),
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
  const switches = offers.length + (quiet ? 0 : menu.length) + shown.length + held.length + castable.length > 0;
  return (
    // Opened, the whole attack stands on the lighter surface: it brings its own space, and no hairline runs beside it.
    <div data-attack-entry={attack.name} data-attack-open={open || undefined} data-attack-aiming={aiming || undefined}
      {...hold}
      className={cn('border-hairline pb-3 [[data-attack-entry]+&]:border-t', open && 'flow-root border-t-0! pb-0! last:pb-1! [&+[data-attack-entry]]:border-t-transparent',
        aiming && '-mx-2 mt-2 mb-1 rounded-xl border-t-transparent! bg-fill p-2! [&+[data-attack-entry]]:border-t-transparent')}>
      <SheetRow symbol={<SymbolGlyph src={p.glyph} />} title={itemDisplayName(attack.name)} parts={parts} dim={dim} mark={attack.properties?.includes('bonus action') ? 'bonus' : undefined}
        openHint={aim ? `Shift+Enter or a right click ${open ? 'closes' : 'opens'} the details.` : undefined}
        details={details} open={open} onToggle={aim && !open ? () => startAim(rollToHit) : toggle}>
      {/* To hit, then every damage line in one column beside it (versatile under the main one); under 375 px the two stack. */}
      {/* The hairline sits in the 17 px before the damage column: where the column wraps, it falls outside the clip and no line starts a row. */}
      <div className="flex flex-wrap items-start gap-x-[1.0625rem] gap-y-2 [clip-path:inset(-0.25rem)]">
        {toHitBlock}
        {lines.length > 0 && (
          <div className="relative flex min-w-0 flex-[1_1_auto] flex-col gap-2 before:absolute before:inset-y-0 before:-left-[0.5625rem] before:w-px before:bg-hairline">{lines.map((line, i) => damageBlock(line, i))}</div>
        )}
      </div>
      {critNotes.map((line) => <p key={line} className="mt-2 text-sm text-ink-muted">{line}</p>)}
      {hit && firstLine && onRollDamage && (
        <div className="mt-2" {...(hit.then === 'offer' ? { 'data-attack-offer': '' } : { 'data-attack-rolled': '' })}>
          <AutomationHint ruleKey="attackDamage">{hit.then === 'offer' ? 'Roll the damage if it hits.' : 'A hit: the app rolled the damage.'}</AutomationHint>
        </div>
      )}
      {switches && (
      <div className="mt-2 not-has-[.sheet-cast]:-mb-2 flex flex-col [&>[data-attack-switch]+[data-attack-switch]]:mt-2.5 [&>[data-attack-switch]+[data-attack-switch]]:pt-2.5!">
      {offers.map((o) => (
        <Switch key={o.name} name={o.name} quiet={quiet} dim={dim} symbol={<StateIcon name={o.reckless ? 'raging' : 'target'} size={20} />}
          line={[...optionParts(o), ...(o.reckless && (reckless!.held ? HELD : reckless!.refused) ? [<span key="off" className="text-warning-ink">{reckless!.held ? HELD : reckless!.refused}</span>] : [])]}>
          <OnOff label={`${o.name} on ${attack.name}`} checked={isOptionOn(o)} disabled={(o.reckless && reckless!.held) || locked}
            onChange={(next) => (o.reckless ? reckless!.set(next) : setOptionOn({ ...optionOn, [o.name]: next }))} />
        </Switch>
      ))}
      {/* Who only looks sees no row for what could be added (a smite). */}
      {!quiet && menu.map((o) => {
        // Real dice: the use the switch saved for this pick, as the row says it.
        const spentAt = byHand && sheet?.riderUses?.some((u) => u.id === pickOf(o.name)?.id) ? pickOf(o.name) : undefined;
        return (
        <Addable key={o.name} quiet={quiet} dim={dim} option={o} sheet={sheet} live={live} targetType={targetType} attackName={attack.name} locked={locked} atOnce={byHand}
          pick={pickOf(o.name)} spentPick={pickOf(o.name) ? undefined : spentPickOf(o.name)}
          used={usedUp(o.name, o.rider.oncePer) ? (turnKey === null ? 'Used' : 'Used this turn') : notNow(o.name) ? 'Not your turn' : null}
          onReset={() => { setAdded(added.filter((a) => a.name !== o.name)); if (usedUp(o.name, o.rider.oncePer)) live?.resetRider?.(o.name, turnKey); else setAllowed({ ...allowed, [o.name]: turnKey }); }}
          said={spentAt && (spentAt.spend && spentAt.level !== undefined ? `${spentAt.pool === 'pact' ? 'Pact' : levelName(spentAt.level).replace(' ', '-')} slot spent` : turnKey === null ? 'Used' : 'Used this turn')}
          onAdd={(slot) => {
            // Real dice: which kind of slot is settled now, so that the same one can be given back.
            const pool = byHand && slot?.spend && slot.level !== undefined && sheet ? (spendsPact(sheet, { level: slot.level, pool: slot.pool }) ? 'pact' as const : slot.level) : slot?.pool;
            const pick: Pick_ = { name: o.name, id: randomId(), ...slot, ...(pool !== undefined && { pool }), ...(byHand && { turn: turnKey }) };
            setAdded([...added.filter((a) => a.name !== o.name), pick]);
            const uses = byHand ? riderSpends([{ option: o, pick }], turnKey) : [];
            if (uses.length) void live!.recordRiders!(uses).then((saved) => { if (!saved) setAdded((now) => now.filter((a) => a.id !== pick.id)); });
          }}
          onUndo={() => {
            if (!byHand) return setAdded(added.map((a) => (a.name === o.name ? { ...a, undone: true } : a)));
            setAdded(added.filter((a) => a.name !== o.name));
            // Given back within its turn; out of a fight there is no turn, so the switch only goes off.
            if (spentAt && turnKey !== null) live?.takeBackRider?.(spentAt.id, spentAt.spend ? spentAt.pool : undefined);
          }}
          onRestore={() => setAdded(added.map((a) => (a.name === o.name ? { ...a, undone: false } : a)))} />
        );
      })}
      {[...shown, ...held].map((rider) => {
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
              : <OnOff label={`${rider.name} on ${attack.name}`} checked={on} disabled={isHeld || locked} onChange={(next) => setSwitched({ ...switched, [rider.effectId!]: { on: next, against: against(rider) } })} />}
          </Switch>
        );
      })}
      {/* Not running yet: Cast, and the row is the spell's switch. */}
      {castable.map((extra) => (
        <CastRow key={extra.name} extra={extra} sheet={sheet!} casting={p.casting!} mods={mods} draw={(button, panel) => (
          <>
            <Switch name={extra.name} quiet={quiet} dim={dim} symbol={<SpellMark name={extra.name} sheet={sheet} size="block size-5" />}
              line={[<DiceTerm key="dice" groups={[{ expression: extra.dice, type: extra.type }]} size={18} tap={false} />, 'Not running']}>
              <span className="sheet-cast contents [&>button]:touch-hit [&>button]:h-9! [&>button]:text-sm!">{button}</span>
            </Switch>
            {panel}
          </>
        )} />
      ))}
      </div>
      )}
      </SheetRow>
    </div>
  );
}

/** A class feature's glyph as the old add rows had it: a smite its winged sword, else its class's picture, else its own symbol. */
function Glyph({ name }: { name: string }) {
  const Smite = smiteIcon(name);
  if (Smite) return createElement(Smite, { className: 'size-5' });
  const owner = featureSourceOf(name)?.replace(/^class:/, '');
  const picture = owner && classPicture({ name: owner });
  return picture ? <img src={picture} alt="" className="size-full! max-h-none! max-w-none! rounded-full" /> : <SymbolGlyph src={spellSymbol({ name }).src!} />;
}

/** A spell's or effect's own symbol by name, as the Spells tab draws it. */
function SpellMark({ name, sheet, size = 'inline-block size-4' }: { name: string; sheet?: FifthEditionCharacterData; size?: string }) {
  const src = (sheet && sheetSpellSymbol(sheet, name)?.src) ?? spellSymbol({ name }).src;
  return src ? <span className="inline-block" title={name}><SymbolGlyph src={src} className={size} /></span> : null;
}

/** One switch under an attack (sketch `.opt`): ring, name, its facts, the control at the end. */
function Switch({ name, symbol, line, quiet, dim, children }: { name: string; symbol: ReactNode; line?: ReactNode[]; quiet: boolean; dim: boolean; children: ReactNode }) {
  return (
    // Dimmed with its attack (a form, a down character), as SheetRow dims its own parts.
    <Row data-attack-switch={name} title={name} className={cn('min-h-11! py-0! [&_.row-title]:text-sm! [&_.row-title]:font-semibold!', dim && '[&>.row-trail]:opacity-[.42] [&_.row-title]:text-ink-muted')}
      lead={<span className={cn('grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary [&>*]:max-size-5', dim && 'opacity-[.42]')}>{symbol}</span>}
      line={line?.length ? <span className="library-row-parts">{line.map((part, i) => <span key={i}>{part}</span>)}</span> : undefined}
      trailing={quiet ? undefined : children} />
  );
}

/** A class feature that can come on top of the damage (Sneak Attack, Divine Smite): a switch, for a smite with its slot level. */
function Addable({ quiet, dim, option, sheet, live, targetType, attackName, locked, pick, spentPick, used, said, atOnce, onReset, onAdd, onUndo, onRestore }: {
  quiet: boolean; dim: boolean; option: ReturnType<typeof addableRiders>[number]; sheet?: FifthEditionCharacterData; live?: AttackBlockProps['live']; targetType?: string; attackName: string; locked: boolean;
  pick?: Pick_; spentPick?: Pick_; used: string | null; /** What switching it on spent (real dice). */ said?: string; atOnce?: boolean; onReset: () => void; onAdd: (slot?: Pick<Pick_, 'level' | 'spend' | 'pool'>) => void; onUndo: () => void; onRestore: () => void;
}) {
  const { slot } = option.rider;
  const mode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  const state = riderState(option, { sheet, live, targetType, pick, spentPick, used });
  const [asking, setAsking] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const { levels } = state;
  const toggle = (on: boolean) => {
    // What the window at the button leaves behind takes no second tap (justShown.ts).
    justShown();
    if (!on) return onUndo();
    if (spentPick) return onRestore();
    if (!slot) return onAdd();
    // An empty kind of slot is a row of the menu, but no choice.
    const open = levels?.filter((l) => mode === 'leave' || l.left > 0);
    if (open && (open.length > 1 || mode === 'ask')) return setAsking(true);
    onAdd({ level: state.level, spend: !!levels && mode === 'spend', ...(open?.[0]?.pool !== undefined && { pool: open[0].pool }) });
  };
  const warning = state.warning;
  return (
    <>
      <Switch name={option.name} quiet={quiet} dim={dim} symbol={<Glyph name={option.name} />}
        line={[
          ...(state.dice && !slot ? [<DiceTerm key="dice" groups={[{ expression: state.dice, type: state.type }]} size={18} tap={false} />] : []),
          ...(warning ? [<span key="warning" className="text-warning-ink">{warning}</span>] : said ? [said] : !slot && state.fact ? [state.fact] : []),
        ]}>
        <span className="flex items-center gap-2" onClickCapture={holdEarlyPress}>
          {slot && state.level !== undefined && !used && (
            <button ref={anchor} type="button" disabled={!levels || state.noSlot || state.spent || locked} title={state.fact}
              aria-label={`Slot level for ${option.name}`} onClick={() => setAsking(true)}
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
      {asking && levels && sheet && (
        <SlotAdd anchor={anchor} name={option.name} sheet={sheet} mode={mode} levels={levels} atOnce={atOnce} onClose={() => setAsking(false)}
          adds={(level) => { const at = riderAdds(option, sheet, level, targetType); return 'expression' in at ? <DiceTerm groups={[{ expression: at.expression.replace(/^\+/, ''), type: at.type }]} /> : null; }}
          what={(level) => { const at = riderAdds(option, sheet, level, targetType); return 'expression' in at ? { text: <DiceTerm groups={[{ expression: at.expression.replace(/^\+/, ''), type: at.type }]} tap={false} /> } : null; }}
          onAdd={(picked) => { setAsking(false); onAdd(picked); }} />
      )}
    </>
  );
}
