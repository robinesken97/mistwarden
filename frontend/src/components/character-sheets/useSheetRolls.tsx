/**
 * Rolling from a character sheet, as the 5E and Fantasy d20 sheets do.
 *
 * - A click or a tap on a d20 test (an ability check, a save, a skill, an
 *   attack) rolls it in the sheet's Roll mode; one on a damage roll or a hit
 *   die rolls it as written, since advantage is a rule for tests only.
 * - A right-click on a test, or a finger held on it for half a second, opens
 *   the roll menu (SheetRollPopup) there, whose die rolls in the mode chosen
 *   there whatever Roll mode is set to.
 *
 * The press is told apart at the sheet's root, for every row that carries
 * `rollTarget`'s attributes, so a row in a list needs no handler of its own
 * for it. It is the panels' long-press (hooks/useLongPress.ts), so its
 * numbers, Android's own long-press and the click iOS sends as the finger
 * lifts are handled as they are on the map. Elsewhere on the sheet the
 * browser keeps its own long-press and right-click. The sheet holds no roll
 * state of its own; this holds the open menu.
 */

import { useState, type FocusEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useLongPress } from '@/hooks/useLongPress';
import { applyRollMode, getModeLabels, selectorOf, type RollConditions, type RollMode } from '@/utils/rollModes';
import { situationOffers, waitsOnContext } from '@/utils/rules/effects/evaluate';
import { rollKindLabel } from '@/utils/rollKinds';
import { conditionsOnRollsMode } from '@/utils/rules/fifthEdition';
import { FORETOLD_D20 } from '@/utils/foretold';
import { INITIATIVE_ROLL } from '@/utils/rules/initiative';
import type { DieRow, DieUse, HeldDie } from '@/utils/featureBlocks';
import type { AttackReach } from '@/utils/rules/effects/attacks';
import type { DamageRollPart } from '@/utils/rules/effects/damageParts';
import { SheetRollPopup, type RollPoint, type RollRules } from './SheetRollPopup';
import { cardTitle, readWorkings, workingsAttribute, type RollWorkings } from './RollWorkings';
import { RollPartsTip } from './RollPartsTip';
import { useRollPartsTip } from './useRollPartsTip';

/** Roll at the table, a damage roll with its typed parts, `weapon` where Great Weapon Fighting may reroll it; resolves whether the roll was made, when the host can tell. */
export type SheetRollHandler = (expression: string, purpose: string, damageParts?: DamageRollPart[], weapon?: boolean) => void | Promise<boolean>;

/** What marks an element as a d20 test the roll menu offers. */
const ROLL_TARGET = '[data-roll]';

/**
 * The attributes of a row that rolls a d20 test: its roll as a Normal one,
 * which the menu reads, and the title that says how to reach the menu. The
 * row adds `select-none [-webkit-touch-callout:none]` to its classes, so a
 * held finger selects no text and iOS shows no callout.
 */
export function rollTarget(expression: string, purpose: string, gameSystem: string | null, breakdown?: string, attack?: AttackReach, workings?: RollWorkings, mode?: RollMode) {
  const labels = getModeLabels(gameSystem);
  const hint = `Click: roll  |  Right-click or press and hold: ${labels.advantage} / ${labels.disadvantage}`;
  return {
    'data-roll': expression,
    'data-roll-purpose': purpose,
    // The mode a click rolls in before the conditions (Initiative's advantage): the menu starts from it.
    ...(mode && mode !== 'normal' ? { 'data-roll-mode': mode } : {}),
    // A weapon attack's reach and range, for the menu's range, cover and flanking (rules/targetContext.ts attackSituation).
    ...(attack ? { 'data-roll-attack': JSON.stringify(attack) } : {}),
    // How the bonus is made up, for the menu a press opens (no hover on touch).
    ...(breakdown ? { 'data-roll-breakdown': breakdown } : {}),
    // The same numbers as parts with their symbols, which the menu draws in place of the sentence.
    // The card's head: the roll's name and its flat modifier, the dice left out.
    ...(workings ? { 'data-roll-parts': workingsAttribute({ title: cardTitle(purpose), total: expression.replace(/[+-]?\d*d\d+(k[hl]\d+)?/gi, '') || '+0', ...workings }) } : {}),
    // Where the parts are given, a styled tooltip draws them on hover (useSheetRolls); no plain title beside it.
    title: workings ? undefined : breakdown ? `${breakdown}\n${hint}` : hint,
  };
}

/**
 * The mark of an element that rolls when pressed and is no d20 test (a
 * damage roll, a hit die, a Horror d100 skill), so the roll's feedback
 * pulses it as it does a test (hooks/useRollFeedback.ts).
 */
export const sheetRoll = { 'data-sheet-roll': '' } as const;

/** Fired on the value a roll's menu was opened on, before the menu rolls: a row whose press does more than roll listens, and may cancel it. */
export const MENU_ROLL = 'sheetmenuroll';

/** What `rollTarget` gives a row. */
export type RollTargetProps = ReturnType<typeof rollTarget>;

/**
 * The attributes of a value in a rolling row that does not roll, such as
 * damage the dice cannot read: a title of its own giving the dice parser's
 * reason, in place of the row's, and the mark the row's hover classes look
 * for (`hover:not-has-[[data-not-a-roll]:hover]:…`, and its dice icon's
 * `group-hover:not-group-has-[[data-not-a-roll]:hover]:…`), so the row does
 * not light up while the pointer is on the value. The value adds
 * `cursor-default` to its classes.
 */
export function notARoll(problem: string) {
  return { 'data-not-a-roll': '', title: problem };
}

/** What a d20 test is, for the conditions that change it. */
export type RollTest = Pick<RollConditions, 'kind' | 'ability' | 'skill' | 'spellAttack'>;

/**
 * The character's side of a roll's conditions: its conditions and exhaustion, and the campaign's automation and rules;
 * its id, for its token on the map, where an attack's target is picked.
 */
export type SheetRollConditions = Omit<RollConditions, 'kind' | 'ability' | 'skill' | 'spellAttack'> & {
  characterId?: string;
  /** The test a roll is, by its purpose (a skill's check names its skill and ability), so the menu's die rolls what a click rolls. */
  testOf?: (purpose: string) => RollTest | undefined;
};

interface OpenMenu { at: RollPoint; from: HTMLElement; expression: string; purpose: string; breakdown?: string; workings?: RollWorkings; attack?: AttackReach; mode?: RollMode }

/** Initiative is a Dexterity check, though its purpose names no kind. */
const INITIATIVE: RollTest = { kind: 'check', ability: 'dexterity', skill: INITIATIVE_ROLL.skill };

/** The reach and range `rollTarget` wrote on a row; undefined where it wrote none or it does not read. */
function readAttack(json: string | undefined): AttackReach | undefined {
  if (!json) return undefined;
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as AttackReach) : undefined;
  } catch {
    return undefined;
  }
}

/** For the sheet's root element. */
export interface SheetRollRootProps {
  onPointerDown?: (event: PointerEvent<Element>) => void;
  onPointerMove?: (event: PointerEvent<Element>) => void;
  onPointerUp?: (event: PointerEvent<Element>) => void;
  onPointerCancel?: (event: PointerEvent<Element>) => void;
  onContextMenu?: (event: MouseEvent<Element>) => void;
  onPointerOver?: (event: PointerEvent<Element>) => void;
  onPointerOut?: (event: PointerEvent<Element>) => void;
  onFocus?: (event: FocusEvent<Element>) => void;
  onBlur?: (event: FocusEvent<Element>) => void;
}

export interface SheetRolls {
  /** Rolls as written: a damage roll, a hit die. Closes the menu. */
  roll: SheetRollHandler;
  /**
   * Rolls a d20 test, given as a Normal roll, in the sheet's Roll mode, with
   * the character's conditions and exhaustion counted where `test` says what
   * the roll is (rollModes.ts). Closes the menu.
   */
  rollTest: (expression: string, purpose: string, test?: RollTest) => void | Promise<boolean>;
  /** Spread on the sheet's root: the right-click and the press and hold, for every test in it. None where the sheet cannot roll. */
  rootProps: SheetRollRootProps;
  /** The open menu, for the sheet to render; null while none is. */
  menu: ReactNode;
}

export function useSheetRolls(
  onRoll: SheetRollHandler | undefined,
  gameSystem: string | null,
  rollMode: RollMode = 'normal',
  /** Spends one inspiration; given, the menu offers an Inspiration switch (advantage), whose roll is made first and spends only if it was. */
  spendInspiration?: () => void,
  /**
   * The character's conditions and exhaustion with the campaign's rules: a
   * test rolled by click or tap counts them. The roll menu selects the mode
   * they give for an attack or a check (Auto), and a tap there overrules it.
   */
  conditions?: SheetRollConditions,
  /** The character's unused foretold d20s: the menu of a plain d20 test offers each as the d20, in place of rolling (utils/foretold.ts). */
  foretold?: { values: number[]; use: (value: number, expression: string, purpose: string) => void },
  /**
   * What the sheet's features, granted dice and extra d20s can add to a roll (Mistwarden, 2026-12-13): `rows` are the menu's rows for a roll of
   * a kind (featureBlocks.ts dieRows), `use` rolls one of them for the Normal roll the menu was opened on,
   * `drop` gives up a granted die unrolled; without `use` that is all the rows do. Absent: no rows.
   */
  dice?: { rows: (purpose: string, expression: string) => DieRow[]; use?: (use: DieUse, expression: string, purpose: string) => void; drop?: (die: HeldDie) => void }
): SheetRolls {
  const [open, setOpen] = useState<OpenMenu | null>(null);
  // Whether the menu that is up has a target picked (RollPanel's `onTargeted`).
  const [targeted, setTargeted] = useState(false);
  // The parts of a roll under a resting mouse or a keyboard focus (RollPartsTip).
  const { tip, hideTip, tipProps } = useRollPartsTip();

  const roll = (...given: Parameters<SheetRollHandler>) => {
    setOpen(null);
    return onRoll?.(...given);
  };

  const rollTest = (expression: string, purpose: string, test?: RollTest) => {
    const inMode = applyRollMode(expression, purpose, rollMode, gameSystem, test && conditions ? { ...conditions, ...test } : undefined);
    return roll(inMode.expression, inMode.purpose);
  };

  const openFor = (target: Element, at: RollPoint) => {
    if (!(target instanceof HTMLElement)) return;
    hideTip();
    const { roll: expression, rollPurpose: purpose, rollBreakdown: breakdown, rollAttack, rollParts, rollMode: mode } = target.dataset;
    if (expression === undefined || purpose === undefined) return;
    const attack = readAttack(rollAttack);
    const workings = readWorkings(rollParts);
    setOpen({ at, from: target, expression, purpose, breakdown, ...(workings && { workings }), ...(attack && { attack }), ...(mode && { mode: mode as RollMode }) });
  };

  const press = useLongPress((at, on) => openFor(on, at), { within: ROLL_TARGET });

  const rootProps: SheetRollRootProps = onRoll ? {
    onPointerDown: (event) => { hideTip(); press.onPointerDown(event); },
    ...tipProps,
    onPointerMove: press.onPointerMove,
    onPointerUp: press.onPointerUp,
    onPointerCancel: press.onPointerCancel,
    onContextMenu: (event) => {
      const target = event.target instanceof Element ? event.target.closest(ROLL_TARGET) : null;
      if (!target) return;
      // Android's own long-press of a finger the press is timing: it opens
      // the menu once, whichever of the two comes first.
      if (press.takeContextMenu(event)) return;
      event.preventDefault();
      openFor(target, { clientX: event.clientX, clientY: event.clientY });
    },
  } : {};

  // The rules on the menu's roll (5E, an attack or a check, as the purpose names it): the mode the app sets and why, what the table tells.
  const rules: RollRules | undefined = (() => {
    if (!open || !conditions || gameSystem !== 'FIFTH_EDITION') return undefined;
    const initiative = open.purpose === 'Initiative';
    const { kind } = initiative ? INITIATIVE : rollKindLabel({ purpose: open.purpose });
    if (kind !== 'attack' && kind !== 'check') return undefined;
    const { characterId, testOf, ...counted } = conditions;
    const test = initiative ? INITIATIVE : testOf?.(open.purpose);
    return {
      kind,
      automation: conditionsOnRollsMode(conditions.automation),
      frightened: (conditions.conditions ?? []).some((c) => typeof c === 'string' && c.toLowerCase() === 'frightened'),
      sunlight: waitsOnContext(conditions.effects ?? [], 'inSunlight'),
      offers: test?.kind === 'check' ? situationOffers(conditions.sheet, selectorOf(test), conditions.effects ?? []) : [],
      roll: (mode, situation, target) => applyRollMode(open.expression, open.purpose, mode, gameSystem, { ...counted, kind, ...(test?.kind === kind && test), situation, target }),
      sheet: conditions.sheet,
      characterId,
      ...(kind === 'attack' && open.attack && { attack: open.attack }),
    };
  })();

  const dieRows = open && dice ? dice.rows(open.purpose, open.expression) : [];
  const mayRoll = () => open!.from.dispatchEvent(new CustomEvent(MENU_ROLL, { bubbles: true, cancelable: true, detail: { targeted } }));
  const menu = open && onRoll ? (
    <SheetRollPopup
      at={open.at}
      expression={open.expression}
      purpose={open.purpose}
      breakdown={open.breakdown}
      workings={open.workings}
      mode={open.mode}
      gameSystem={gameSystem}
      onRoll={(expression, purpose) => { if (mayRoll()) void roll(expression, purpose); }}
      rules={rules}
      dice={dieRows}
      onTargeted={setTargeted}
      onDie={dice?.use && ((key) => { const row = dieRows.find((r) => r.key === key); if (row && mayRoll()) { setOpen(null); dice.use!(row.use, open.expression, open.purpose); } })}
      onDropDie={dice?.drop && ((key) => { const row = dieRows.find((r) => r.key === key); if (row?.use.type === 'granted') dice.drop!(row.use.die); })}
      foretold={foretold && foretold.values.length > 0 && FORETOLD_D20.test(open.expression.trim()) ? foretold.values : undefined}
      onForetold={(value) => { setOpen(null); if (mayRoll()) foretold?.use(value, open.expression, open.purpose); }}
      onInspiredAdvantage={spendInspiration ? (expression, purpose) => {
        if (mayRoll()) void Promise.resolve(roll(expression, purpose)).then((made) => { if (made !== false) spendInspiration(); });
      } : undefined}
      onClose={() => setOpen(null)}
    />
  ) : null;

  const withTip = (
    <>
      {menu}
      {tip && !open && <RollPartsTip anchor={tip.el} workings={tip.workings} />}
    </>
  );
  return { roll, rollTest, rootProps, menu: withTip };
}
