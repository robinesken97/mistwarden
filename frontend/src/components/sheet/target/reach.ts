// Added for Mistwarden on 2026-12-25.
/**
 * What the map says of a target an action could be used on: whether it is in reach, the mode its attack is rolled in, its
 * cover. Pure.
 *
 * `table.map.tokens` are the creatures drawn for this viewer (MapCanvas drawnTokens), never the game store's: that holds
 * tokens under fog, and for the DM in Player Preview all of them, and a hostile nobody sees would show in the mode. No
 * distance is given back: for a masked creature the viewer reads "Out of reach" and nothing more.
 */

import type { RollTable } from '@/components/character-sheets/RollTarget';
import type { AttackSituation } from '@/utils/combatRequests';
import type { SpellArea } from '@/types/spells';
import { targetModeFor, type RollMode } from '@/utils/rollModes';
import { AREA_ELEMENTS } from '@/constants/areaLimits';
import { rangeInFeet, spellRangeKind, type SpellAoE } from '@/utils/spells';
import { attackReach, type AttackReach, type SourcedModifier } from '@/utils/rules/effects';
import { distantRange } from '@/utils/rules/effects/castingOptions';
import { sheetRollReasons } from '@/utils/rules/effects/evaluate';
import { againstFoe } from '@/utils/rules/effects/states';
import { conditionsOnRollsMode, exhaustionRuleOf, rollModeFor, type RollModeReason } from '@/utils/rules/fifthEdition';
import { OPTIONAL_RULE_DEFAULTS } from '@/utils/rules/optionalRules';
import { ABOUT_TARGET, areaFrameOf, attackSituation, autoCritReason, coverOnAttack, isHurt, targetContext, targetReasons, tokenDistanceFt, withSituation, type AttackSurroundings, type ContextToken } from '@/utils/rules/targetContext';
import type { WallSegment } from '@/types/walls';
import { blocksSight } from '@/utils/raycasting';
import { TABLE_RULE_DEFAULTS, type TableRules } from '@/utils/rules/tableRules';
import { areaHitFor, areaPath, areasAtTokens, goesRoundCorners, pointInArea, tokensInArea, type AreaFrame, type AreaSpec } from '@/utils/areaGeometry';
import { cellAt, tokenCentre } from '@/utils/tokenCentre';

/** `far`: as far as it goes at all, with disadvantage past `near`. */
export interface ReachFt { near: number; far?: number }

/** The feet a reach counts as in reach, for TargetChoice.reachFt; a melee weapon that can be thrown as far as its throw. Null: not known. */
export function reachFtOf(reach: AttackReach | null): ReachFt | null {
  if (!reach) return null;
  const { range } = reach;
  if (!range) return reach.reach === undefined ? null : { near: reach.reach };
  const near = Math.max(reach.reach ?? 0, range.normal);
  return { near, ...(range.long > near && { far: range.long }) };
}

/** A spell's reach from its library range: Touch is 5 feet, feet and miles are a range without a long one; `self` for Self, null for one not known ("Sight"). `distant`: with Distant Spell. */
export function spellReach(range: string | null | undefined, distant = false): AttackReach | 'self' | null {
  const text = (distant && distantRange(range)) || range;
  const kind = spellRangeKind(text);
  if (kind === 'self') return 'self';
  if (kind === 'touch') return { reach: 5 };
  const feet = rangeInFeet(text);
  return feet === undefined ? null : { range: { normal: feet, long: feet } };
}

/** The reach a creature's action names in its text ("reach 10 ft.", "range 80/320 ft.", both for a thrown weapon); null where it names none. */
export function actionReach(description: string): AttackReach | null {
  const reach = /\breach\s+(\d+)\s*(?:ft|feet)/i.exec(description);
  const range = /\brange\s+(\d+)(?:\s*\/\s*(\d+))?\s*(?:ft|feet)/i.exec(description);
  if (!reach && !range) return null;
  return { ...(reach && { reach: Number(reach[1]) }), ...(range && { range: { normal: Number(range[1]), long: Number(range[2] ?? range[1]) } }) };
}

/** The one area a creature's action names ("a 60-foot cone", "a 100-foot line that is 5 feet wide", "a 20-foot-radius sphere", "a 20-foot-radius, 40-foot-high cylinder"); null for none, or several. */
export function actionArea(description: string): SpellArea | null {
  const found = [...description.matchAll(/\b(\d+)-foot(?:-radius)?[\s,-]+(?:\d+-foot-(?:high|tall)[\s,-]+)?(cone|line|cube|sphere|cylinder)\b/gi)];
  if (found.length !== 1) return null;
  const shape = found[0][2].toLowerCase() as SpellArea['shape'];
  const width = shape === 'line' ? /\b(\d+)\s+(?:feet|foot|ft\.?)\s+wide\b/i.exec(description) : null;
  return { shape, sizeFt: Number(found[0][1]), ...(shape === 'line' && { widthFt: Number(width?.[1] ?? 5) }) };
}

/** What a creature action's Place area opens: the area its text names, as a template with no dice of its own. */
export function actionAoE(name: string, description: string): SpellAoE | null {
  const area = actionArea(description);
  if (!area) return null;
  const type = /\b(\w+) damage\b/i.exec(description)?.[1]?.toLowerCase();
  return {
    config: area, element: AREA_ELEMENTS.find((e) => e === type) ?? 'none', label: name, spellId: null, difficult: false,
    zone: { rounds: null, damage: null, damageType: null, saveAbility: null },
  };
}

/** A weapon row's reach, as its roll menu reads it. */
export { attackReach };

/** What the attacker's sheet gives its attack rolls beside what its token shows, for `judgeTarget`. */
export interface OwnRoll {
  sheet: unknown;
  mods: readonly SourcedModifier[];
  conditions?: readonly string[];
  exhaustion?: unknown;
  /** Campaign.rules. */
  rules?: unknown;
  heavyLoad?: boolean;
  /** A heavy load does not hinder one. */
  spellAttack?: boolean;
}

export interface JudgeInput {
  /** The attack's reach; null for one not known: reach is not judged then. */
  reach: AttackReach | null;
  /** Campaign.automation. */
  automation?: unknown;
  /** The mode picked by hand: it stands. */
  picked?: RollMode;
  own?: OwnRoll;
  /** Water and sight (useRollSurroundings), its `effects` and `attackerConditions` as the roll menu gives them. */
  around?: AttackSurroundings;
  /** An opportunity attack on a mover that has left the reach: it is made right before that (SRD 5.1), so neither cover nor what hides it where it stands now counts. */
  passed?: boolean;
}

export interface Judged {
  /** Null: not judged. */
  reach: 'in' | 'long' | 'out' | null;
  /** The mode it is rolled in, and under "suggest" the one the rules give where it differs. */
  mode: RollMode;
  highlight: RollMode | null;
  reasons: RollModeReason[];
  /** Total cover: it cannot be targeted. */
  blocked: boolean;
  /** Why it misses by itself (under water), counted where the campaign does. */
  fails: string | null;
  /** For the builders. */
  situation: AttackSituation;
}

const unique = (reasons: readonly RollModeReason[]) => reasons.filter((r, i) => reasons.findIndex((o) => o.label === r.label && o.effect === r.effect) === i);

/** Whether a target `distanceFt` away is in reach. */
export function inReach(distanceFt: number, reach: AttackReach | null): Judged['reach'] {
  const feet = reachFtOf(reach);
  if (!feet) return null;
  return distanceFt <= feet.near ? 'in' : distanceFt <= (feet.far ?? feet.near) ? 'long' : 'out';
}

/** Where every creature drawn stands, for the map's rings: its reach by token id, the actor and objects left out. */
export function reachOfAll(table: Pick<RollTable, 'attacker' | 'map'>, reach: AttackReach | null): Map<string, Judged['reach']> {
  return new Map(table.map.tokens.filter((t) => t.id !== table.attacker.id && t.type !== 'object')
    .map((t) => [t.id, inReach(tokenDistanceFt(table.attacker, t, table.map), reach)]));
}

/**
 * Where a lasting spell's own thing is on the map (Spiritual Weapon's): the creatures and areas drawn for this viewer that are
 * named for it. Empty where the map has none.
 * shortcut: an area counts as the square its anchor lies in, and two casters' weapons are not told apart (any one in reach
 * counts); tie a marker to its caster once the cast places one.
 */
export function spellStandsAt({ map }: Pick<RollTable, 'map'>, areas: NonNullable<JudgeInput['around']>['areas'], spell: string): ContextToken[] {
  const named = (text?: string | null) => !!text?.toLowerCase().includes(spell.toLowerCase());
  const frame = areaFrameOf(map, TABLE_RULE_DEFAULTS);
  return [
    ...map.tokens.filter((t) => named(t.name)),
    ...(frame ? areas.filter((a) => named(a.label)) : [])
      .map((a, i) => ({ id: `area-${i}`, position: cellAt({ x: a.anchorX, y: a.anchorY }, frame!), size: { width: 1, height: 1 }, conditions: [] })),
  ];
}

/**
 * The creatures an area of `spell` catches, of those drawn for this viewer, nearest to its caster first, the caster left out (Sculpt Spells).
 * shortcut: the cone is the SRD's and a wall a spell raised is not counted; the server says in the end who is in the area.
 */
export function caughtIn({ attacker, map }: Pick<RollTable, 'attacker' | 'map'>, area: AreaSpec, spell: string, rules: Pick<TableRules, 'areaHit' | 'lineHit'> & Partial<Pick<TableRules, 'wallsStopAreas'>> = TABLE_RULE_DEFAULTS): string[] {
  const plain = areaFrameOf(map, rules);
  if (!plain) return [];
  const walls = (rules.wallsStopAreas ?? TABLE_RULE_DEFAULTS.wallsStopAreas) && !goesRoundCorners(spell) ? (map.wallSegments ?? []).filter((w) => blocksSight(w as Pick<WallSegment, 'type'>)) : [];
  const frame: AreaFrame = walls.length > 0 ? { ...plain, cover: { walls, round: () => false } } : plain;
  const { outline } = areaPath({ ...area, from: tokenCentre(attacker, frame) }, frame);
  return tokensInArea(map.tokens.filter((t) => t.id !== attacker.id && t.type !== 'object' && (t.layer ?? 'token') === 'token'), outline, frame, areaHitFor(area, frame))
    .map((t) => ({ id: t.id, feet: tokenDistanceFt(attacker, t, map) })).sort((a, b) => a.feet - b.feet).map((t) => t.id);
}

/** For a mover past the reach (`passed`): of the darkness and fog only what lies on the attacker is left, which still hides it. */
function hidingAttacker({ areas, rules = TABLE_RULE_DEFAULTS }: NonNullable<JudgeInput['around']>, attacker: RollTable['attacker'], map: RollTable['map']) {
  const frame = areaFrameOf(map, rules);
  return areas.filter((a) => (a.effect !== 'heavilyObscured' && a.effect !== 'magicalDarkness')
    || (!!frame && pointInArea(areaPath(areasAtTokens([a], map.tokens, frame)[0], frame).outline, tokenCentre(attacker, frame))));
}

/**
 * An attack by `table.attacker` on a drawn creature; null for one that is not drawn.
 *
 * What the server adds by itself is not counted (AttackSituation `settled`): a stat block's traits (Pack Tactics), a
 * frightened attacker's disadvantage, a heavy weapon's for a Small creature. The conditions of the two, which it does not
 * add, are. Where an advantage and a disadvantage cancelled here the d20 is `settled`, or the server would count its own on top.
 */
export function judgeTarget(table: RollTable, targetId: string, { reach, automation, picked, own, around, passed }: JudgeInput): Judged | null {
  const target = table.map.tokens.find((t) => t.id === targetId);
  if (!target) return null;
  const { map, effects } = table;
  const attacker = { ...table.attacker, statBlock: undefined, formStatBlock: undefined };
  const ctx = targetContext(attacker, target, map, effects, reach);
  const placed = attackSituation(attacker, target, map, reach ?? undefined, table.optionalRules ?? OPTIONAL_RULE_DEFAULTS,
    passed && around ? { ...around, areas: hidingAttacker(around, attacker, map) } : around);
  const cover = passed ? null : placed.cover;
  // Whom an effect names or the attacker grapples is known here, so another target gets no "if against the creature you named".
  const told = { vsMarked: false, withMarked: false, vsGrappled: false, vsNotActed: false, aloneWithTarget: false, vsSurprised: false, vsAlone: false, vsSmallerThanMount: false, ...(isHurt(target) !== undefined && { vsHurt: false }), notVsMarker: false, ...((reach?.reach !== undefined || reach?.range) && { byMelee: false }), ...Object.fromEntries(ctx.tags.map((tag) => [tag, true])) };
  const sheet = own && rollModeFor({
    kind: 'attack', conditions: own.conditions, exhaustion: own.exhaustion, exhaustionRule: exhaustionRuleOf(own.rules), heavyLoad: own.heavyLoad && !own.spellAttack,
    extra: sheetRollReasons(own.sheet, { kind: 'attack' }, againstFoe(own.mods, [target.id, target.characterId]), told),
  });
  const reasons = unique(withSituation([...ctx.reasons, ...(sheet?.reasons ?? [])], placed.reasons));
  const ruled = targetModeFor({ reasons }, automation);
  const auto = conditionsOnRollsMode(automation) === 'auto';
  const mode = picked ?? ruled.mode;
  const counted = (effect: RollModeReason['effect']) => ruled.reasons.some((r) => !r.conditional && r.effect === effect);
  const settled = picked !== undefined || (auto && mode === 'normal' && counted('adv') && counted('dis'));
  // The attacker's own part of a mode the rules gave: its conditions, its sheet's features, water. The rest is this target's.
  const aboutTarget = targetReasons({ conditions: ctx.conditions, distanceFt: ctx.distanceFt, against: ctx.against });
  const sheetOwn = own && rollModeFor({
    kind: 'attack', conditions: own.conditions, exhaustion: own.exhaustion, exhaustionRule: exhaustionRuleOf(own.rules), heavyLoad: own.heavyLoad && !own.spellAttack,
    extra: sheetRollReasons(own.sheet, { kind: 'attack' }, own.mods),
  });
  const itsOwn = [...ctx.reasons.filter((r) => !aboutTarget.some((t) => t.label === r.label && t.effect === r.effect)), ...(sheetOwn?.reasons ?? []), ...placed.reasons.filter((r) => !ABOUT_TARGET.has(r.label))];
  const has = (effect: RollModeReason['effect']) => itsOwn.some((r) => !r.conditional && r.effect === effect);
  const sendsOwn = auto && picked === undefined && (mode !== 'normal' || settled);
  const ignoresCover = reach?.ignore?.includes('cover') === true;
  const fails = auto ? reasons.filter((r) => r.effect === 'fail' && !r.conditional).map((r) => r.label) : [];
  return {
    reach: inReach(ctx.distanceFt, reach),
    mode, highlight: picked ? null : ruled.highlight, reasons: ruled.reasons,
    blocked: !!cover && coverOnAttack(cover, ignoresCover).blocks,
    fails: fails.length > 0 ? fails.join(', ') : null,
    situation: {
      mode,
      ...(settled && { settled }),
      ...(sendsOwn && { own: { ...(has('adv') && { adv: true as const }), ...(has('dis') && { dis: true as const }) } }),
      ...(auto && sheet?.modifier && { modifier: sheet.modifier }),
      ...(cover && { cover, ignoresCover }),
      ...(autoCritReason(ctx) && { autoCrit: true }),
      ...(placed.ranged && reach?.reach !== undefined && reach.range && { thrownRange: reach.range.normal }),
    },
  };
}
