/**
 * A character sheet's roll popup: one d20 test (a check, a save, a skill, an
 * attack) as Normal, Advantage or Disadvantage, as the sheet's system names
 * them (Fortune and Misfortune in Fantasy d20). Every sheet that rolls
 * with advantage opens this one, over the stat.
 *
 * Mistwarden, 2026-12-14 (approved mock ctx): the die at the head rolls, in
 * the mode the segments below it select; the app selects the mode the rules
 * give (Automation, Conditions on rolls: Auto), only marks it (Suggest) or
 * only says why (By hand), and a tap on a segment overrules it. An attack
 * names its Target from the tokens on the map; the app reads the target's
 * disposition, distance and conditions, and the class features it triggers
 * (rules/targetContext.ts). Situation is what the app cannot see, told with
 * a switch.
 *
 * - It opens at the pointer or the finger, on the other side of it where it
 *   would run off the screen, and always inside the screen (taller than
 *   the screen, it scrolls).
 * - It closes on a press anywhere else. That is a pointerdown, which a
 *   finger, a pen and a mouse all send as they land; a mousedown alone is
 *   what iOS sends as the finger of a long-press lifts, and must not close
 *   the menu that long-press opened.
 * - Escape closes it, and the sheet under it stays open: it is a dialog of
 *   its own to the focus trap, which gives a key to the top one only.
 * - It is drawn on the body (components/ui/FloatingLayer.tsx), as the map's,
 *   the roster's and the tracker's menus are, so no ancestor's transform can
 *   hold it and no panel divider can take a press on it.
 */

import { useEffect, useId, useLayoutEffect, useState, type ReactElement } from 'react';
import { Dices, Star, X, Zap } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import FloatingLayer from '@/components/ui/FloatingLayer';
import IconButton from '@/components/ui/IconButton';
import { DIALOG_HEAD_LINE, DialogHeading } from '@/components/ui/Modal';
import { nameSymbol } from '@/components/ui/nameSymbol';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SAVE_ICON } from './fifth-edition/components/skillIcons';
import { attackSymbol } from './fifth-edition/components/AttacksList';
import { dieRollKind } from '@/utils/featureBlocks';
import { applyRollMode, getModeLabels, systemSupportsAdvantage, type RolledInMode, type RollMode } from '@/utils/rollModes';
import { DieIcon } from '@/components/ui/DieButton';
import { Row } from '@/components/ui/Row';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { KIND_RING } from '@/utils/spellKinds';
import RolledDie from '@/components/ui/RolledDie';
import RollEntry from '@/components/ui/RollEntry';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import AutomationHint from '@/components/ui/AutomationHint';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import { dieForExpression, formatFormula } from '@/utils/rollFormula';
import type { RollModeReason, RollSituation } from '@/utils/rules/fifthEdition';
import { appliesOnTarget, attackSituation, coverOnAttack, effectsOn, targetContext, type AttackSurroundings, type AttackTarget } from '@/utils/rules/targetContext';
import { attackerWeapon } from '@/utils/rules/attackAutomation';
import { tableRulesOf } from '@/utils/rules/tableRules';
import { attackPurpose } from '@/utils/rollPurposes';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { useGameStore } from '@/stores/gameStore';
import { CampaignRole } from '@/types';
import { OPTIONAL_RULE_DEFAULTS, type CoverLevel } from '@/utils/rules/optionalRules';
import type { AttackReach } from '@/utils/rules/effects/attacks';
import { withTold, type SituationOffer } from '@/utils/rules/effects/evaluate';
import RollSituationRows, { SituationRow } from './RollSituationRows';
import { RollAppliesBlock, RollTargetBlock, targetOptions, useHeldTarget, useRollTable, type RollTable } from './RollTarget';
import { RollWorkingsView, type RollWorkings } from './RollWorkings';

export interface RollPoint { clientX: number; clientY: number }

/**
 * What the rules know of the roll (5E, where the campaign counts conditions on rolls): an attack's or a check's
 * kind, the campaign's Conditions on rolls, and the roll as the rules make it with what the table told.
 */
export interface RollRules {
  kind: 'attack' | 'check';
  automation: 'auto' | 'suggest' | 'manual';
  /** The roller is frightened: "Fear source in sight" is offered. */
  frightened: boolean;
  /** The roller's features wait on direct sunlight (Sunlight Sensitivity-style): "In direct sunlight" is offered. */
  sunlight?: boolean;
  /** What the roller's features do in a situation the app cannot know: a switch each (rules/effects/evaluate.ts situationOffers). */
  offers?: readonly SituationOffer[];
  /** The roll in `mode` with the table's situation and the map's target counted (rollModes.ts applyRollMode). */
  roll: (mode: RollMode, situation: RollSituation, target?: AttackTarget) => RolledInMode;
  /** The roller's sheet and character, for the target and the class features it triggers. */
  sheet?: unknown;
  characterId?: string;
  /** A weapon attack's reach and range and what its features set aside, for range, cover and flanking (rules/targetContext.ts attackSituation). */
  attack?: AttackReach;
}

/** The cover choice's segments (mock: the roll's Cover row), as the SRD names the degrees. */
const COVER_OPTIONS: ReadonlyArray<readonly [CoverLevel, string]> = [['none', 'None'], ['half', 'Half'], ['threeQuarters', 'Three-quarters'], ['total', 'Total']];

export interface SheetRollPopupProps {
  /** Where it opens: the pointer of a right-click, the finger of a long-press. */
  at: RollPoint;
  /** The test as a Normal roll, `1d20+5`. */
  expression: string;
  purpose: string;
  /** How the bonus is made up, shown under the formula. */
  breakdown?: string;
  /** The same numbers as parts with their symbols (RollWorkings): drawn in place of the sentence, which stays the accessible text. */
  workings?: RollWorkings;
  /** The mode a click rolls in before the conditions, where it is not Normal (Initiative's advantage). */
  mode?: RollMode;
  gameSystem: string | null;
  onRoll: (expression: string, purpose: string) => void;
  /** The rules on the roll (Mistwarden, 2026-12-14): the mode the app sets, Situation, an attack's Target. Absent: the modes only. */
  rules?: RollRules;
  /** The character's unused foretold d20s, for a plain d20 test: each one is a pill that uses it as the d20, as Normal (advantage does not apply). */
  foretold?: readonly number[];
  onForetold?: (value: number) => void;
  /**
   * What a feature, a granted die or an extra d20 can add to this roll (Mistwarden, 2026-12-13): one row each, each
   * rolling it at once. Absent or empty: no rows.
   */
  dice?: ReadonlyArray<{ key: string; label: string; rolled?: { sides: number; value: number; group: string }; drop?: string }>;
  onDie?: (key: string) => void;
  /** Told whether a target is picked here: the row the roll came from spends what an attack at one spends. */
  onTargeted?: (targeted: boolean) => void;
  /** Gives up a granted die (a row with `drop`) whose time is over, without a roll. */
  onDropDie?: (key: string) => void;
  /** Offers Inspiration: rolls with advantage, given the roll to make (Mistwarden, 2026-12-07). */
  onInspiredAdvantage?: (expression: string, purpose: string) => void;
  onClose: () => void;
}

/** How far inside the screen's edge it always stays. */
const EDGE_PX = 8;

interface Size { width: number; height: number }

/**
 * Where its top-left corner goes: at the point, or the other side of it
 * where it would run off the screen, and never nearer an edge than EDGE_PX.
 */
export function placeRollPopup(at: RollPoint, size: Size, screen: Size): { left: number; top: number } {
  const along = (point: number, length: number, room: number) => {
    const start = point + length > room - EDGE_PX ? point - length : point;
    return Math.max(EDGE_PX, Math.min(start, room - length - EDGE_PX));
  };
  return { left: along(at.clientX, size.width, screen.width), top: along(at.clientY, size.height, screen.height) };
}

export function SheetRollPopup({ at, onClose, ...panel }: SheetRollPopupProps) {
  const ref = useFocusTrap(true, onClose);
  const breakdownId = useId();
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  // Measured before it is painted, so it never shows where it would not fit; measured again when it grows (a target's chips, Applies).
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const measure = () => {
      const { width, height } = menu.getBoundingClientRect();
      setPlace(placeRollPopup(at, { width, height }, { width: window.innerWidth, height: window.innerHeight }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(menu);
    return () => watch.disconnect();
  }, [ref, at]);

  // In the capture phase, so a control that stops its own pointerdown still
  // closes it. A press in an open menu of its own (the Target select's, drawn
  // on the body) is a press inside it.
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest('[data-select-menu]')) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [ref, onClose]);

  return (
    <FloatingLayer>
      <div
        ref={ref}
        role="dialog"
        aria-label={panel.purpose}
        aria-describedby={panel.breakdown ? breakdownId : undefined}
        className="fields-mid fixed z-60 w-[min(25rem,calc(100vw-1rem))] max-h-[calc(100dvh-1rem)] bg-paper border border-float-edge rounded-lg shadow-xl overflow-y-auto overscroll-contain"
        style={{ left: place?.left ?? at.clientX, top: place?.top ?? at.clientY, visibility: place ? 'visible' : 'hidden' }}
      >
        <SheetRollTable {...panel} breakdownId={breakdownId} onDone={onClose} />
      </div>
    </FloatingLayer>
  );
}

/** What the table holds around an attacker's token: the areas on the map, the campaign's table rules, how it moves this turn. */
type RollSurroundings = Pick<AttackSurroundings, 'areas' | 'rules' | 'moving'>;

export function useRollSurroundings(tokenId: string | undefined): RollSurroundings {
  const campaign = useOptionalCampaign()?.campaign;
  const areas = useAreasOnScreen((s) => s.areas);
  const moving = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.moving : undefined));
  // An area of water is the DM's mark for being under water: one a player drew is none.
  const players = new Set((campaign?.memberships ?? []).filter((m) => m.role === CampaignRole.PLAYER).map((m) => m.userId));
  return { areas: areas.map((a) => (a.element === 'water' && a.authorId && players.has(a.authorId) ? { ...a, element: 'none' } : a)), rules: tableRulesOf(campaign?.rules), moving };
}

/** The panel with the table read from the campaign and the game store: mounted only while the popup is open. */
function SheetRollTable(props: Omit<RollPanelProps, 'table' | 'surroundings'>) {
  const table = useRollTable(props.rules?.kind === 'attack' ? props.rules.characterId : undefined);
  const surroundings = useRollSurroundings(table?.attacker.id);
  return <RollPanel {...props} table={table} surroundings={surroundings} />;
}

export interface RollPanelProps extends Omit<SheetRollPopupProps, 'at' | 'onClose'> {
  /** The roller's token, its map and the table's effects; null or absent: no Target. */
  table?: RollTable | null;
  /** For water and magical darkness; absent: neither counts. */
  surroundings?: RollSurroundings;
  /** After a roll: the popup closes. */
  onDone: () => void;
  /** The breakdown's id, for the popup that is described by it. */
  breakdownId?: string;
}

/** No line and no top padding: a group head brings its own 28 px; a section without one adds them. */
const SECTION = 'px-4 last:pb-4';

/** The attack's name in its purpose (utils/rollPurposes.ts attackPurpose). */
const ATTACK_SUFFIX = attackPurpose('');
const attackNameOf = (purpose: string) => (purpose.endsWith(ATTACK_SUFFIX) ? purpose.slice(0, -ATTACK_SUFFIX.length) : purpose);

/** The head's symbol, the thing's own: the save's shield, the skill's or ability's drawing, the weapon's, initiative's bolt. */
function headIcon(purpose: string, sheet: unknown) {
  if (purpose.endsWith(' Save')) return SAVE_ICON;
  if (purpose === 'Initiative') return Zap;
  if (purpose.endsWith(ATTACK_SUFFIX)) {
    const inventory = (sheet as { inventory?: Parameters<typeof attackSymbol>[2] } | null | undefined)?.inventory ?? [];
    return <SymbolGlyph src={attackSymbol(attackNameOf(purpose), undefined, inventory, undefined).src} />;
  }
  return (nameSymbol(purpose.replace(/ Check$/, ''), { size: 22 }) as ReactElement | null) ?? Dices;
}

/** The reasons that set the mode, as the line under the segments says them: "Target prone, Poisoned". */
const named = (reasons: readonly RollModeReason[], effects: ReadonlyArray<RollModeReason['effect']>) =>
  reasons.filter((r) => !r.conditional && r.label !== 'Chosen' && effects.includes(r.effect)).map((r) => r.label);

/**
 * The popup's content: the roll at its head (the die, the formula, the mode), the attack's Target and what it
 * triggers, Situation, the dice a feature adds and the foretold d20s. Drawn by the popup and by the dev page.
 */
export function RollPanel({ expression, purpose, breakdown, workings, mode: base = 'normal', gameSystem, onRoll, rules, table, surroundings, foretold, onForetold, dice, onDie, onDropDie, onInspiredAdvantage, onTargeted, onDone, breakdownId: givenId }: RollPanelProps) {
  const ownId = useId();
  const breakdownId = givenId ?? ownId;
  const reasonId = useId();
  const labels = getModeLabels(gameSystem);
  const modes = systemSupportsAdvantage(gameSystem);
  const attack = rules?.kind === 'attack';
  const counting = !!rules && rules.automation !== 'manual';

  // null: the mode is the app's (Normal where the app sets none). A tap on a segment overrules it.
  const [picked, setPicked] = useState<RollMode | null>(null);
  const [inspired, setInspired] = useState(false);
  // What the table told; a prone target's row only once it was touched (the app sets it from the target otherwise).
  const [told, setTold] = useState<RollSituation>({});
  const [proneTouched, setProneTouched] = useState(false);
  const [targetId, setTargetId] = useHeldTarget(attack ? table ?? null : null);

  const options = attack && table ? targetOptions(table) : [];
  const target = options.find((o) => o.token.id === targetId)?.token;
  const targeted = !!target;
  useEffect(() => { onTargeted?.(targeted); }, [targeted, onTargeted]);
  const ctx = table && target ? targetContext(table.attacker, target, table.map, table.effects, rules?.attack) : null;
  const auto = rules?.automation === 'auto';
  // Range, cover and flanking (Mistwarden, 2026-12-14): what the map gives this attack under the campaign's optional rules.
  // shortcut: only the roll menu has a target, so a plain click on To hit counts none of them; and a spell attack names no range, so it gets cover alone.
  const optional = table?.optionalRules ?? OPTIONAL_RULE_DEFAULTS;
  // The table's effects on the attacker: one may give a swimming speed.
  const applied = table && surroundings ? effectsOn(table.attacker, table.effects) : [];
  const around: AttackSurroundings | undefined = table && surroundings && target && attack ? {
    ...surroundings,
    effects: table.effects,
    weapon: rules?.attack ? attackerWeapon(rules.sheet, attackNameOf(purpose), applied) : null,
    attackerSheet: rules?.sheet,
    attackerConditions: (rules?.sheet as { conditions?: string[] } | null | undefined)?.conditions,
  } : undefined;
  const placed = ctx && table && target && attack ? attackSituation(table.attacker, target, table.map, rules?.attack, optional, around) : null;
  // The cover the app read, until a tap on a segment overrules it; the pick holds for this target only.
  const [coverPick, setCoverPick] = useState<{ targetId: string; level: CoverLevel } | null>(null);
  const pickedCover = coverPick && target && coverPick.targetId === target.id ? coverPick.level : null;
  const coverLevel: CoverLevel | null = !optional.cover || !placed ? null : pickedCover ?? placed.cover ?? 'none';
  const ignoresCover = !!rules?.attack?.ignore?.includes('cover');
  const cover = coverLevel ? coverOnAttack(coverLevel, ignoresCover) : null;
  // Out of range or behind total cover, the attack cannot be made: Auto rolls nothing, Suggest and By hand say why.
  const impossible = placed?.outOfRange ?? (cover?.blocks ? 'Total cover: it cannot be targeted' : null);
  const targetProne = !!ctx?.conditions.includes('prone');
  // Auto: the app switches the prone row on from the target, and the row (not the target) carries it, so it is counted once.
  const appProne = auto && targetProne && !proneTouched ? (ctx!.distanceFt <= 5 ? 'within5ft' : 'farther') : undefined;
  const situation: RollSituation = {
    ...told,
    ...(appProne && { targetProne: appProne }),
    // What the map tells (within 5 ft, an ally beside the target) counts for features in Auto; in Suggest a told tag is a tap.
    // A tag the table told with a switch (in direct sunlight) counts with them.
    ...((told.context?.length || (auto && ctx?.tags.length)) ? { context: [...new Set([...(told.context ?? []), ...(auto && ctx ? ctx.tags : [])])] } : {}),
  };
  const attackTarget: AttackTarget | undefined = ctx
    ? {
      ids: [target?.id, target?.characterId],
      conditions: targetProne && (auto || proneTouched) ? ctx.conditions.filter((c) => c !== 'prone') : ctx.conditions, distanceFt: ctx.distanceFt, against: ctx.against,
      ...(placed?.reasons.length && { situation: placed.reasons }),
    }
    : undefined;
  // The roll with what the switches of its features add (rules/effects/evaluate.ts withTold), whatever mode it is made in.
  const on = counting ? (rules.offers ?? []).filter((o) => told.told?.includes(o.key)) : [];
  const own = withTold(expression, purpose, on);
  const ruled = rules ? rules.roll(base, situation, attackTarget) : null;
  const appMode: RollMode = (counting && ruled?.mode) || base;
  // A tap on any segment overrules a miss by itself (under water), Normal too.
  const missOverruled = attack && !!ruled?.autoFail && picked !== null;
  const mode: RollMode = inspired ? 'advantage' : picked ?? appMode;
  const suggested = rules?.automation === 'suggest' && ruled?.ruledMode && ruled.ruledMode !== mode ? ruled.ruledMode : null;
  const features = ctx && rules ? appliesOnTarget(rules.sheet, ctx, mode, rules.attack?.sneakWeapon) : [];

  // The log names the cover after the attack's name: "Longbow Attack (Half cover +2 AC) (Disadvantage: Long range)".
  const withCover = (said: string) => (cover?.label && said.startsWith(purpose) ? `${purpose} (${cover.label})${said.slice(purpose.length)}` : said);
  const roll = () => {
    if (inspired && onInspiredAdvantage) {
      const inMode = applyRollMode(own.expression, own.purpose, 'advantage', gameSystem);
      onInspiredAdvantage(inMode.expression, withCover(inMode.purpose));
    } else if (ruled && (picked === null || (picked === ruled.mode && !missOverruled))) {
      // The app's mode: rolled as the rules make it, so the log names why.
      onRoll(ruled.expression, withCover(ruled.purpose));
    } else {
      const inMode = applyRollMode(own.expression, own.purpose, mode, gameSystem);
      onRoll(inMode.expression, withCover(inMode.purpose));
    }
    onDone();
  };
  // In Auto an attack the map rules out is not rolled; Suggest and By hand leave it to the player.
  const blocked = !!impossible && auto;

  const two = modes && mode !== 'normal' && /^\s*1d20(?!\d)/i.test(expression);
  const formula = two ? formatFormula(own.expression).replace(/^1d20/i, '2d20') : formatFormula(own.expression);

  // The line under the segments: why the app set a mode, marked one, or would.
  const why = ruled?.reasons ?? [];
  const fails = named(why, ['fail']);
  const moded = named(why, ['adv', 'dis']);
  const ruledWord = (m: RollMode | undefined) => (m && m !== 'normal' ? `${labels[m]}: ${moded.join(', ')}` : `${labels.normal}: ${moded.join(', ')} cancel`);
  const sayMode = (): RollMode => {
    const adv = why.some((r) => !r.conditional && r.effect === 'adv');
    const dis = why.some((r) => !r.conditional && r.effect === 'dis');
    return adv === dis ? 'normal' : adv ? 'advantage' : 'disadvantage';
  };
  const reason = !rules ? null
    : impossible ? (auto ? `${impossible}.` : `The rules say: ${impossible}.`)
    // Of an attack only the map fails one (a miss under water): in Suggest and By hand it is said, and the roll stays the player's.
    : attack && fails.length > 0 ? (auto && !missOverruled ? `Automatic miss: ${fails.join(', ')}.` : `The rules say automatic miss: ${fails.join(', ')}.${auto ? ' Your choice counts.' : ''}`)
    : auto && ruled?.autoFail ? `Automatic failure: ${fails.join(', ')}.`
    : moded.length === 0 ? null
    : auto ? (picked !== null && picked !== ruled?.mode ? `The rules say ${ruledWord(ruled?.mode)}. Your choice counts.` : `${ruledWord(ruled?.mode)}.`)
    : rules.automation === 'suggest' ? (suggested ? `The rules suggest ${ruledWord(suggested)}.` : `${ruledWord(ruled?.ruledMode)}.`)
    : `The rules say ${ruledWord(sayMode())}.`;

  const frightened = counting && rules.frightened;
  const sunlight = counting && rules.sunlight === true;
  const situationRows = counting && (frightened || attack || sunlight || !!rules.offers?.length);
  // Without `onDie` nothing is rolled for the table (conditions on rolls by hand): the rows only give a held die up.
  const dieRows = dice && dice.length > 0 && (onDie || onDropDie) ? dice : [];
  const dieHead = (row: (typeof dieRows)[number]) => row.rolled?.group ?? 'Feature dice';
  const dieGroups = [...new Set(dieRows.map(dieHead))].map((head) => [head, dieRows.filter((row) => dieHead(row) === head)] as const);
  const pressSays = `Press a die to roll this ${dieRollKind(purpose) ?? 'roll'} with it.`;

  return (
    <>
      <div className="px-4 pt-4">
        <div data-modal-head-box="" className={DIALOG_HEAD_LINE}><DialogHeading icon={headIcon(purpose, rules?.sheet)} title={purpose} /></div>
      </div>
      {/* The roll (mock ctx 2 and 8): the die that rolls it in the selected mode, left of the formula; the modes under it. */}
      <Block className="px-4 pt-4 last:pb-4">
        <RollEntry
          expression={own.expression}
          headline={formula}
          at={two ? (mode === 'advantage' ? 'higher counts' : 'lower counts') : undefined}
          mode={two ? (mode === 'advantage' ? 'adv' : 'dis') : undefined}
          label={`Roll ${formatFormula(own.expression)}${two ? ` with ${mode}` : ''}`}
          onRoll={blocked ? undefined : roll}
        >
          {workings ? (
            <>
              {breakdown && <span id={breakdownId} className="sr-only">{breakdown}</span>}
              {/* A note that has its own switch under Situation is said there. */}
              <RollWorkingsView workings={counting && rules.offers?.length ? { ...workings, notes: workings.notes.filter((note) => !rules.offers?.some((o) => o.name === note.term.label)) } : workings} />
            </>
          ) : breakdown && <span id={breakdownId} className="block whitespace-pre-line lining-nums tabular-nums">{breakdown}</span>}
        </RollEntry>
        {modes && (
          <ChoiceSegments<RollMode>
            label="Roll mode"
            hideLabel
            fit
            value={mode}
            options={[['disadvantage', labels.disadvantage], ['normal', labels.normal], ['advantage', labels.advantage]]}
            onChange={(m) => { setPicked(m); setInspired(false); }}
            suggested={suggested}
            describedBy={reasonId}
          />
        )}
        {reason ? (
          <div id={reasonId}><AutomationHint ruleKey="conditionsOnRolls">{reason}</AutomationHint></div>
        ) : modes && <Hint id={reasonId}>The die rolls with the selected mode.</Hint>}
      </Block>
      {attack && table && (
        <div className={`${SECTION} pt-7`}>
          <RollTargetBlock
            options={options}
            targetId={target ? target.id : null}
            onTarget={(id) => { setTargetId(id); setProneTouched(false); setTold(({ targetProne: _, ...rest }) => rest); }}
            read={ctx}
            notes={[
              ...(placed?.reasons ?? []).map((r) => (r.label === 'Flanking' ? 'Flanking: advantage' : r.label)),
              ...(cover?.label ? [cover.label] : []),
              ...(placed?.ignored ?? []),
              ...(cover?.ignored ? ['Cover ignored'] : []),
            ]}
          />
        </div>
      )}
      {attack && ctx && coverLevel && (
        <Block className={`${SECTION} pt-7`}>
          <FieldLabel as="div">Cover</FieldLabel>
          <ChoiceSegments<CoverLevel>
            label="Cover"
            hideLabel
            fit
            value={coverLevel}
            options={COVER_OPTIONS}
            onChange={(level) => { if (target) setCoverPick({ targetId: target.id, level }); }}
          />
          <Hint>{pickedCover && pickedCover !== placed?.cover ? 'Set by hand' : placed?.cover ? 'Read from the walls and creatures between' : 'Not read on this map: set it by hand'}</Hint>
        </Block>
      )}
      {features.some((f) => f.applies) && <div className={SECTION}><RollAppliesBlock features={features} /></div>}
      {(situationRows || onInspiredAdvantage) && (
        // The rows keep 10 px under their last ring: they count to the 28 px over the next head; at the end 6 more make the card's 16.
        <Block className="px-4 not-last:-mb-2.5 last:pb-1.5">
          <BlockHeader tone="sub" as="div">Situation</BlockHeader>
          <RollSituationRows
            value={situation}
            onChange={(next) => {
              const prone = next.targetProne !== situation.targetProne;
              if (prone) setProneTouched(true);
              const sunlit = next.context?.includes('inSunlight');
              setTold({ fearSourceInSight: next.fearSourceInSight, ...((prone || proneTouched) && { targetProne: next.targetProne }), ...(sunlit && { context: ['inSunlight'] }), ...(next.told?.length && { told: next.told }) });
            }}
            frightened={frightened}
            sunlight={sunlight}
            offers={counting ? rules.offers : undefined}
            attack={!!situationRows && attack}
            setByApp={appProne}
          >
            {onInspiredAdvantage && modes && (
              <SituationRow icon={<Star aria-hidden="true" className="size-5" />} name="Inspiration" meta={[labels.advantage, 'Uses it']} on={inspired} onChange={setInspired} />
            )}
          </RollSituationRows>
        </Block>
      )}
      {dieGroups.map(([head, rows]) => (
        // A row's own 12 px count to the 28 px over the next head; at the end 4 more make the card's 16.
        <Block key={head} data-roll-dice className="px-4 not-last:-mb-3 last:pb-1">
          <BlockHeader tone="sub" as="div">{head}</BlockHeader>
          <Hint>{!onDie ? 'Roll it at the table. The X removes it.' : onDropDie && rows.some((r) => r.drop) ? `${pressSays} The X removes a die whose time is over.` : pressSays}</Hint>
          <div>
            {rows.map((row) => (
              <Row
                key={row.key}
                // A rolled die counts with its own height in the ring's 40 px.
                className={cn('relative', row.rolled && '[&>.row-ring]:h-auto! [&>.row-text]:min-h-0!', row.rolled && onDie && 'min-h-11')}
                fill={onDie && 'hover:before:bg-fill'}
                lead={row.rolled ? <span aria-hidden="true" className="grid w-10 place-items-center"><RolledDie faces={row.rolled.sides} value={row.rolled.value} trim="y" /></span>
                  : <SymbolDisc ring={KIND_RING.plain} className="size-10"><DieIcon face={dieForExpression(row.label) ?? 20} className="text-inherit" /></SymbolDisc>}
                // The press reaches over the whole row, under the X.
                title={onDie ? <button type="button" onClick={() => { onDie(row.key); onDone(); }} className="text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-brand">{row.label}</button> : row.label}
                trailing={row.drop && onDropDie && <IconButton icon={X} ghost size="hit" label={row.drop} className="z-[1]" onClick={(e) => { if (e.detail < 2) onDropDie(row.key); }} />}
              />
            ))}
          </div>
        </Block>
      ))}
      {foretold && foretold.length > 0 && onForetold && (
        <Block data-roll-foretold className={SECTION}>
          <BlockHeader tone="sub" as="div">Foretold</BlockHeader>
          <div className="flex flex-wrap justify-center gap-2">
            {foretold.map((value, i) => (
              <button key={`${i}-${value}`} type="button" aria-label={`Use foretold ${value} as the d20`} title={`Use ${value} as the d20`}
                onClick={() => { onForetold(value); onDone(); }}
                className="inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full border border-brand bg-brand/15 px-2 text-sm font-semibold text-brand-ink lining-nums tabular-nums transition-colors hover:bg-brand/25 pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand">
                <span className="[text-box:trim-both_cap_alphabetic]">{value}</span>
              </button>
            ))}
          </div>
        </Block>
      )}
    </>
  );
}
