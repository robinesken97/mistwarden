/**
 * Rolling from a character sheet, as the 5E and Fantasy d20 sheets do.
 *
 * - A click or a tap on a d20 test (an ability check, a save, a skill, an
 *   attack) rolls it in the sheet's Roll mode; one on a damage roll or a hit
 *   die rolls it as written, since advantage is a rule for tests only.
 * - A right-click on a test, or a finger held on it for half a second, opens
 *   the roll menu (SheetRollPopup) there, whose choice is the roll's mode
 *   whatever Roll mode is set to.
 *
 * The press is told apart at the sheet's root, for every row that carries
 * `rollTarget`'s attributes, so a row in a list needs no handler of its own
 * for it. It is the panels' long-press (hooks/useLongPress.ts), so its
 * numbers, Android's own long-press and the click iOS sends as the finger
 * lifts are handled as they are on the map. Elsewhere on the sheet the
 * browser keeps its own long-press and right-click. The sheet holds no roll
 * state of its own; this holds the open menu.
 */

import { useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useLongPress } from '@/hooks/useLongPress';
import { applyRollMode, getModeLabels, type RollConditions, type RollMode } from '@/utils/rollModes';
import { rollKindLabel } from '@/utils/rollKinds';
import { conditionsOnRollsMode, type RollSituation } from '@/utils/rules/fifthEdition';
import { FORETOLD_D20 } from '@/utils/foretold';
import { type DieRow, type DieUse } from '@/utils/featureBlocks';
import { SheetRollPopup, type RollPoint } from './SheetRollPopup';

/** Roll at the table; resolves whether the roll was made, when the host can tell. */
export type SheetRollHandler = (expression: string, purpose: string) => void | Promise<boolean>;

/** What marks an element as a d20 test the roll menu offers. */
const ROLL_TARGET = '[data-roll]';

/**
 * The attributes of a row that rolls a d20 test: its roll as a Normal one,
 * which the menu reads, and the title that says how to reach the menu. The
 * row adds `select-none [-webkit-touch-callout:none]` to its classes, so a
 * held finger selects no text and iOS shows no callout.
 */
export function rollTarget(expression: string, purpose: string, gameSystem: string | null, breakdown?: string) {
  const labels = getModeLabels(gameSystem);
  const hint = `Click: roll  |  Right-click or press and hold: ${labels.advantage} / ${labels.disadvantage}`;
  return {
    'data-roll': expression,
    'data-roll-purpose': purpose,
    // How the bonus is made up, for the menu a press opens (no hover on touch).
    ...(breakdown ? { 'data-roll-breakdown': breakdown } : {}),
    title: breakdown ? `${breakdown}\n${hint}` : hint,
  };
}

/**
 * The mark of an element that rolls when pressed and is no d20 test (a
 * damage roll, a hit die, a Horror d100 skill), so the roll's feedback
 * pulses it as it does a test (hooks/useRollFeedback.ts).
 */
export const sheetRoll = { 'data-sheet-roll': '' } as const;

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
export type RollTest = Pick<RollConditions, 'kind' | 'ability' | 'skill'>;

/** The character's side of a roll's conditions: its conditions and exhaustion, and the campaign's automation and rules. */
export type SheetRollConditions = Omit<RollConditions, 'kind' | 'ability' | 'skill'>;

interface OpenMenu { at: RollPoint; expression: string; purpose: string; breakdown?: string }

/** For the sheet's root element. */
export interface SheetRollRootProps {
  onPointerDown?: (event: PointerEvent<Element>) => void;
  onPointerMove?: (event: PointerEvent<Element>) => void;
  onPointerUp?: (event: PointerEvent<Element>) => void;
  onPointerCancel?: (event: PointerEvent<Element>) => void;
  onContextMenu?: (event: MouseEvent<Element>) => void;
}

export interface SheetRolls {
  /** Rolls as written: a damage roll, a hit die. Closes the menu. */
  roll: (expression: string, purpose: string) => void | Promise<boolean>;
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
  /** Spends one inspiration; given, the menu offers "Advantage (use Inspiration)", which rolls first and spends only if the roll was made. */
  spendInspiration?: () => void,
  /**
   * The character's conditions and exhaustion with the campaign's rules: a
   * test rolled by click or tap counts them. The roll menu rolls as the
   * player chooses there, whatever they say.
   */
  conditions?: SheetRollConditions,
  /** The character's unused foretold d20s: the menu of a plain d20 test offers each as the d20, in place of rolling (utils/foretold.ts). */
  foretold?: { values: number[]; use: (value: number, expression: string, purpose: string) => void },
  /**
   * What the sheet's features, granted dice and extra d20s can add to a roll (Mistwarden, 2026-12-13): `rows` are the menu's rows for a roll of
   * a kind (featureBlocks.ts dieRows), `use` rolls one of them for the Normal roll the menu was opened on. Absent: no rows.
   */
  dice?: { rows: (purpose: string, expression: string) => DieRow[]; use: (use: DieUse, expression: string, purpose: string) => void }
): SheetRolls {
  const [open, setOpen] = useState<OpenMenu | null>(null);

  const roll = (expression: string, purpose: string) => {
    setOpen(null);
    return onRoll?.(expression, purpose);
  };

  const rollTest = (expression: string, purpose: string, test?: RollTest) => {
    const inMode = applyRollMode(expression, purpose, rollMode, gameSystem, test && conditions ? { ...conditions, ...test } : undefined);
    return roll(inMode.expression, inMode.purpose);
  };

  const openFor = (target: Element, at: RollPoint) => {
    if (!(target instanceof HTMLElement)) return;
    const { roll: expression, rollPurpose: purpose, rollBreakdown: breakdown } = target.dataset;
    if (expression === undefined || purpose === undefined) return;
    setOpen({ at, expression, purpose, breakdown });
  };

  const press = useLongPress((at, on) => openFor(on, at), { within: ROLL_TARGET });

  const rootProps: SheetRollRootProps = onRoll ? {
    onPointerDown: press.onPointerDown,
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

  // The one-taps of the roll menu where the rules count (not manual): the fear source in sight for a frightened
  // character's attack or check, a prone target's distance for an attack. Each rolls as the rules make it.
  const situations = (() => {
    if (!open || !conditions || gameSystem !== 'FIFTH_EDITION' || conditionsOnRollsMode(conditions.automation) === 'manual') return [];
    const { kind } = rollKindLabel({ purpose: open.purpose });
    if (kind !== 'attack' && kind !== 'check') return [];
    const frightened = (conditions.conditions ?? []).some((c) => typeof c === 'string' && c.toLowerCase() === 'frightened');
    const told: Array<[string, RollSituation]> = [
      ...(frightened ? [['Fear source in sight', { fearSourceInSight: true }] as [string, RollSituation]] : []),
      ...(kind === 'attack' ? [['Prone target within 5 ft', { targetProne: 'within5ft' }], ['Prone target farther', { targetProne: 'farther' }]] as Array<[string, RollSituation]> : []),
    ];
    return told.map(([label, situation]) => ({ label, ...applyRollMode(open.expression, open.purpose, 'normal', gameSystem, { ...conditions, kind, situation }) }));
  })();

  const dieRows = open && dice ? dice.rows(open.purpose, open.expression) : [];
  const menu = open && onRoll ? (
    <SheetRollPopup
      at={open.at}
      expression={open.expression}
      purpose={open.purpose}
      breakdown={open.breakdown}
      gameSystem={gameSystem}
      onRoll={(expression, purpose) => { void roll(expression, purpose); }}
      situations={situations}
      dice={dieRows}
      onDie={(key) => { const row = dieRows.find((r) => r.key === key); if (row) { setOpen(null); dice?.use(row.use, open.expression, open.purpose); } }}
      foretold={foretold && foretold.values.length > 0 && FORETOLD_D20.test(open.expression.trim()) ? foretold.values : undefined}
      onForetold={(value) => { setOpen(null); foretold?.use(value, open.expression, open.purpose); }}
      onInspiredAdvantage={spendInspiration ? (expression, purpose) => {
        void Promise.resolve(roll(expression, purpose)).then((made) => { if (made !== false) spendInspiration(); });
      } : undefined}
      onClose={() => setOpen(null)}
    />
  ) : null;

  return { roll, rollTest, rootProps, menu };
}
