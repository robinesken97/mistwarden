/**
 * FifthEditionCharacterView Component
 *
 * A 5E character as it is read at the table: a header with the name, the
 * sheet's buttons and the Roll mode; the vital numbers as tiles; the six
 * abilities, each with its save under it; then two tabs. Overview holds the
 * skills, inventory, actions, features, proficiencies and death saves (two
 * columns where the sheet is wide); Spells the spellcasting. The biography
 * opens behind Notes. Every number that rolls rolls on a click or Enter, and
 * opens the roll menu on a right-click or a press and hold.
 */

import React, { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import socketService from '@/services/socket';
import type { ReducedToZeroEvent } from '@/types/effects';
import { AlertTriangle, Box, Check, Eye, Minus, NotebookPen, PawPrint, Pencil, Plus, Target, X } from 'lucide-react';
import { hitDieExpression, hitDiceMaximum, spendRoll, canSpendHitDie, type HitDieRoll } from '@/utils/hitDice';
import { Character, type InspirationEffect } from '../../../types';
import type { FifthEditionCharacterData } from '../../../types/game-systems';
import { SkillsList, SKILL_NAMES } from './components/SkillsList';
import { SheetAttacksList, StandardActionsSection, type RiderPicks } from './components/AttacksList';
import { formStatBlock, heldForm, withForm, type SheetForm } from './sheetForm';
import FifthEditionStatBlock from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { attackRollDice } from '@/utils/sheetAttacks';
import { SpellSymbols } from './components/LibraryLink';
import { critRangeOf, deriveAttacks, isCriticalHit } from '@/utils/rules/effects';
import { attackPurpose } from '@/utils/rollPurposes';
import { keptD20 } from '@/utils/rollKinds';
import type { DiceRolledEvent } from '@/types';
import { EquipmentPlaces } from './components/EquipmentPlaces';
import { InventoryList } from './components/InventoryList';
import { ActiveEffects } from './components/ActiveEffects';
import DeathButtons from './components/DeathButtons';
import { isDead, isDying } from '@/components/character/useDeathActions';
import { HitPointPanel, ConditionsEditor, XpAward, ConcentrationHint, DeathSaveHint, HealHint, StatPanel } from './components/LivePanels';
import type { SheetLive } from './sheetLive';
import { ConcentrationTile, SpellcastingBlock, SpellSlotStrip, innateEntries, spellCounts } from './components/SpellcastingBlock';
import { IdentityLine } from './components/IdentityLine';
import { FeaturesSection } from './components/FeatureGroups';
import { pickerSubtitle } from './components/LibraryPicker';
import HeadButton from './components/HeadButton';
import { SheetHead } from './components/SheetHead';
import { Fact, FactList, FACT_ICON, NoFact, SenseParts, ConditionParts, ExhaustionValue, exhaustionIcon, type Sense } from './components/FactList';
import ElementIcon from '@/components/ui/ElementIcon';
import ItemKindIcon from '@/components/ui/ItemKindIcon';
import { HitPointsLine } from './components/HitPointsLine';
import { VITAL_SYMBOLS, VitalLabel } from './components/VitalLabel';
import { groupFeatures, originNames } from '@/utils/featureGroups';
import { useFeatureOriginsQuery } from '@/hooks/useFeatureMappings';
import { useCharacterChoices } from '@/hooks/useCharacterChoices';
import { type SheetForetold } from './components/ForetoldRolls';
import { foretoldRolls } from '@/utils/foretold';
import type { RestKind } from '@/utils/featureUses';
import {
  fifthEditionPassiveBreakdown,
  fifthEditionOtherSpeeds,
  fifthEditionAttunementMax,
  otherSpeedsText,
  hasSpellcasting,
  exhaustionLevel,
  exhaustionEffects,
  readCustomSkills,
  fifthEditionCustomSkillBonus,
  fifthEditionSaveBreakdown,
  fifthEditionSkillBreakdown,
  formatModifier,
  fifthEditionArmorClass,
  fifthEditionSpeed,
  loadedSpeed,
  sheetSpeedLoad,
  sheetAbilityModifier,
  sheetAbilityScore,
  exhaustionHitPointMaximum,
  exhaustionRuleOf,
  conditionsOnRollsMode,
  equipSlotsMode,
  ABILITY_KEYS,
  FIFTH_EDITION_ABILITY_NAMES,
  FIFTH_EDITION_SKILLS,
  breakdown,
  fifthEditionPreparedMax,
  type EffectiveStat,
  type Breakdown,
  type BreakdownTerm,
} from '../../../utils/rules/fifthEdition';
import { fifthEditionInitiativeAdvantage, fifthEditionInitiativeBreakdown, INITIATIVE_ROLL } from '../../../utils/rules/initiative';
import { breakdownText } from '@/utils/breakdownText';
import type { RollWorkings } from '../RollWorkings';
import { heavyLoad, tableRulesOf } from '@/utils/rules/tableRules';
import { rollDiceExpression, rollDiceTerms, statTerms } from '@/utils/rules/effects/evaluate';
import type { StatTarget } from '@/utils/rules/effects/model';
import { collectSheetFeatures } from '../../../utils/featureEntries';
import { dieHints, dieRollKind, dieRows, grantOptions, sheetPools, type DieUse, type HeldDie } from '@/utils/featureBlocks';
import { readProficiencyGroups } from '../../../utils/proficiencies';
import { nextLevelXp, weaponMarksOf, xpText } from '@/utils/sheetMechanics';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { afterAttack, attackDamageMode, attackOutcome, tableAutoCrit } from '@/utils/rules/attackAutomation';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { checkTerms, collectModifiers, hpMaxBonus, rollNotes, rollNoteParts, type RollSelector } from '@/utils/rules/effects';
import { diedOfExhaustion, effectiveMaxHitPoints } from '@/utils/rules/hitPoints';
import type { Advancement } from '@/types/librarySources';
import { SheetTabs, sheetTabPanel, type SheetTab } from '../SheetTabs';
import { rollTarget, sheetRoll, useSheetRolls, type RollTest, type SheetRollHandler } from '../useSheetRolls';
import { RollModeControl } from '../RollModeControl';
import { applyRollMode, type RollMode } from '@/utils/rollModes';
import { inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { cn } from '@/utils/cn';
import { classPicture } from '@/utils/libraryRowContent';
import { BlockHeader, Hint } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import AbilityIcon from '@/components/ui/AbilityIcon';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import type { Ability } from '@/utils/levelUp';
import { DieIcon } from '@/components/ui/DieButton';
import Tooltip from '@/components/ui/Tooltip';
import { dieForExpression } from '@/utils/rollFormula';
import { usePending } from '@/hooks/usePending';
import {
  ENTRY_NAME,
  LINE_LABEL,
  PIP,
  SHEET_COLUMN,
  SHEET_CHIP,
  SHEET_PILL,
  SHEET_PILL_OFF,
  SHEET_PILL_ON,
  CAP,
  EX_LIFTED,
  OUT_OF_USE,
  SHEET_LINE,
  TILE_LABEL,
  VITAL_HP_BAR,
  VITAL_HP_FILL,
  VITAL_LINE,
  VITAL_NOTE,
  VITAL_TILE,
  VITAL_VALUE,
  VITAL_VALUE_ROW,
  sheetAccentVariables,
} from './sheetStyle';

/** A short hairline between two parts of a prose line ("Armor none | Weapons simple"), instead of a middle dot. */
const PROSE_HAIRLINE = 'mx-2 inline-block h-3.5 w-px bg-hairline align-middle';

/**
 * The six vital tiles (Armor Class, Hit Points, Speed, Initiative, Proficiency, Hit Dice): a label on its capitals, 12 px of ink under it the value,
 * nothing else in the normal case, 16 px of padding all round. Content is pinned to the top, so a tile is as high as its content (about 76 px); the Hit
 * Points tile also has its bar (12 px under the figures); from 45 rem the bar, its 4 px and 8 px to the edge are the 24 px of air under the figures, so the row is no higher than without it.
 * A tile that opens or rolls is a button with a styled tooltip (never a native title), so a flag on it is a plain symbol: its words are in that tooltip.
 */
/** The form's hit points beside its facts: the large figures of the wide sheet (40 px), its content centred beside the taller facts. */
const FORM_HP = '[--vline:2.125rem]! justify-center';
/** The dev variant ?stack=1 (set only by the harness): a label with its symbol over the word (sheet width in rem: 45 up to where seven or six tiles are 128 px wide, 8 px of air to the longest word), with no letter-spacing left. Written out so Tailwind finds the classes. */
const STACK_7 = '@min-[45rem]/sheet:@max-[61rem]/sheet:h-auto! @min-[45rem]/sheet:@max-[61rem]/sheet:flex-col @min-[45rem]/sheet:@max-[61rem]/sheet:[&>svg]:my-0! @min-[45rem]/sheet:@max-[61rem]/sheet:tracking-[0em]!';
const STACK_6 = '@min-[45rem]/sheet:@max-[50.5rem]/sheet:h-auto! @min-[45rem]/sheet:@max-[50.5rem]/sheet:flex-col @min-[45rem]/sheet:@max-[50.5rem]/sheet:[&>svg]:my-0! @min-[45rem]/sheet:@max-[50.5rem]/sheet:tracking-[0em]!';

/** From 45 rem (look B): 24 px of ink under the figures in a plain tile; the Hit Points tile keeps its bar there (12 under the figures, 4 high, 8 to the edge = 24, so the row is no higher than without a bar). A tile with a fact line keeps 16. */
const vitalAir = (t: { hp?: boolean; note?: string }) => (t.note ? '' : t.hp ? '@min-[45rem]:pb-2' : '@min-[45rem]:pb-6');

/** A flag on a tile (typed by hand, armor data missing): a 16 px box in the bottom corner, 4 px from both edges, so a three-figure value in a 107 px tile keeps 8 px from its symbol. Its words are in the tile's tooltip and accessible name. */
function VitalFlag({ kind }: { kind: 'manual' | 'warning' }) {
  const Icon = kind === 'manual' ? Pencil : AlertTriangle;
  return (
    <span data-tile-flag={kind} aria-hidden="true" className={cn('absolute right-1 bottom-1 grid size-4 place-items-center', kind === 'warning' ? 'text-warning-ink' : 'text-ink-secondary')}>
      <Icon className="size-3.5" strokeWidth={2.25} />
    </span>
  );
}

interface FifthEditionCharacterViewProps {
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
  onEdit?: () => void;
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
  /**
   * Called when a hit die is spent, with the position of the pool. Omit and
   * the dice still roll but nothing is decremented.
   */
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
  /** Gives up a granted die whose time is over; without it the menu only rolls them. */
  onDropDie?: (die: HeldDie) => void;
  /** The campaign counts inspiration in points; off (or no campaign), it is shown as Yes/No. */
  /** The campaign tracks what a character carries; off, the Inventory hides the carried weight and capacity. Default on, as for a sheet without a campaign. */
  trackEncumbrance?: boolean;
  inspirationAsPoints?: boolean;
  /** What spending inspiration does; with advantage, the roll menu offers "Advantage (use Inspiration)" to whoever may Use it. */
  inspirationEffect?: InspirationEffect;
  /** Spends one inspiration: for the owner (Mistwarden, 2026-12-07). */
  onUseInspiration?: () => void;
  /** Gives (+1) or takes (-1) one inspiration: for the GM. */
  onAdjustInspiration?: (delta: number) => void;
  /** Hit points, death saves, slots, casting, items, coins, conditions and XP by tap: for the owner and the GM (slice 2a). */
  live?: SheetLive;
  /** How the campaign levels. Milestone hides the XP line; XP shows it, with the GM's award; absent (no campaign) shows it as before. */
  advancement?: Advancement;
  /** The campaign's automation and rule parameters: conditions and exhaustion on rolls, exhaustion on speed. Absent, the defaults (auto, 2014). */
  /** Dev variant (set only by the harness, ?stack=1): in a sheet of 45 to 61 rem the symbol stands over the word, no tile abbreviates. */
  stackLabels?: boolean;
  rollRules?: { automation?: unknown; rules?: unknown; tokenConditions?: string[]; /** Its rolls are secret: the GM-only effects the GM holds count in them. */ secret?: boolean; /** The campaign's edition, "2014" or "2024": the 2024 rules have no prepared-spell table here, so the maximum is the typed one. */ edition?: string };
}

/** What each kind of test is, for the conditions that change it (rules/fifthEdition.ts rollModeFor). */
const ATTACK: RollTest = { kind: 'attack' };
const CHECK: RollTest = { kind: 'check' };

type TabId = 'overview' | 'spells';

const ABILITIES: Array<[string, string, keyof FifthEditionCharacterData['stats']]> = [
  ['STR', 'Strength', 'strength'],
  ['DEX', 'Dexterity', 'dexterity'],
  ['CON', 'Constitution', 'constitution'],
  ['INT', 'Intelligence', 'intelligence'],
  ['WIS', 'Wisdom', 'wisdom'],
  ['CHA', 'Charisma', 'charisma'],
];

/** "STR, DEX and CON" as inline ability words (symbol and short name), for the lines under the abilities. */
const abilityWords = (keys: readonly Ability[]) => keys.map((key, i) => (
  <Fragment key={key}>{i > 0 && (i === keys.length - 1 ? ' and ' : ', ')}<AbilityWord ability={key} /></Fragment>
));
/** A vital stat named in a sentence: the tile's own symbol (rules §5), then its name, like an ability word beside it. */
function StatWord({ stat, children }: { stat: 'ac' | 'speed' | 'init'; children: string }) {
  const Icon = VITAL_SYMBOLS[stat].icon;
  return (
    <span className="whitespace-nowrap text-ink-secondary">
      <Icon aria-hidden="true" strokeWidth={2} className={cn('mr-1 inline-block size-3.5', ICON_ON_CAPS_14)} />
      <span className="font-bold">{children}</span>
    </span>
  );
}
/** The form's name as one word for a line: no break inside it ("Black Bear's" never splits across two lines). */
const glued = (name: string) => name.replace(/ /g, '\u00a0');
const BODY_SCORES: readonly Ability[] = ['strength', 'dexterity', 'constitution'];
const MIND_SCORES: readonly Ability[] = ['intelligence', 'wisdom', 'charisma'];
const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;

const ROLLABLE = 'cursor-pointer select-none [-webkit-touch-callout:none] hover:bg-(--sheet-accent-bg) focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';
/** The portrait's place: 72 by 90 px on a phone, 96 by 120 from 40 rem. */
const PORTRAIT = 'h-22.5 w-18 shrink-0 rounded-xl border border-(--sheet-accent)/50 @min-[40rem]:h-30 @min-[40rem]:w-24';
const SMALL_BUTTON = 'inline-flex min-h-7 min-w-7 items-center justify-center rounded-lg border border-ink/20 px-2.5 text-[13px] font-medium text-ink hover:bg-(--sheet-accent-bg) disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:min-h-11 pointer-coarse:min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';

/** The class of the most levels (the first of equals); the class line's own text, without levels, on a sheet with no class split. */
function highestClass(data: FifthEditionCharacterData): string {
  const classes = (data.classes ?? []).filter((c) => c?.name);
  if (classes.length === 0) return (data.class ?? '').replace(/\d+/g, '').split('/')[0].trim();
  return classes.reduce((top, c) => (c.level > top.level ? c : top)).name;
}

/**
 * A row of tiles where the screen is narrow: three to a line in a grid of
 * six (each two wide), the last line's tiles sharing its width.
 */
function phoneSpan(index: number, count: number): string {
  const lastRow = count - (count % 3 || 3);
  if (index < lastRow) return 'col-span-2';
  return ({ 1: 'col-span-6', 2: 'col-span-3', 3: 'col-span-2' } as Record<number, string>)[count - lastRow];
}

/**
 * FifthEditionCharacterView - Read-only 5E character sheet
 */
export const FifthEditionCharacterView: React.FC<FifthEditionCharacterViewProps> = ({ character, form: formView, onRevertForm, castInForm = false, onEdit, onRoll, onRollForResult, rollMode = 'normal', onRollModeChange, onSpendHitDie, printable = false, onLevelUp, levelUpDisabled = false, levelUpHint, onUndoLevelUp, onSetFeatureUses, onChoicesChanged, onRest, foretold, rollWithDie, onDropDie, inspirationAsPoints = false, trackEncumbrance = true, inspirationEffect = 'reroll', onUseInspiration, onAdjustInspiration, live, advancement, rollRules, stackLabels = false }) => {
  const [hpOpen, setHpOpen] = useState(false);
  const [statOpen, setStatOpen] = useState<'ac' | 'speed' | null>(null);
  // The worked-out attacks opened to their parts: kept here, so a tab or the form page does not close them again.
  const [openAttacks, setOpenAttacks] = useState<ReadonlySet<string>>(() => new Set());
  const toggleAttack = (key: string) => setOpenAttacks((keys) => { const next = new Set(keys); if (!next.delete(key)) next.add(key); return next; });
  // What Add put on each attack's next damage roll, kept the same way: a tab must not drop a pick whose slot is spent.
  const riderPicks = useState<RiderPicks[0]>({});
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const [xpOpen, setXpOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [notesOpen, setNotesOpen] = useState(false);
  const [poolsOpen, setPoolsOpen] = useState(false);
  const sheetTabsId = useId();
  const notesId = useId();
  const stored = character.data as FifthEditionCharacterData;
  // The form the sheet holds, and the page shown: the form's stat block or the character's own sheet. A new form opens on its stat block.
  // Without the form's page (no table joined) the own sheet still counts as a form's: it says so and locks alike.
  const held = heldForm(character) ?? null;
  const revert = formView ? formView.onRevert : onRevertForm;
  const heldKey = held ? held.effectId ?? held.creatureId : null;
  const [ownShownIn, setOwnShownIn] = useState<string | null>(null);
  const form = held && formView && ownShownIn !== heldKey ? held : null;
  const onOwnPage = !!held && !form;
  // What the form puts out of use on the own page (weapons, Unarmed Strike, casting) follows the Equipment slots rule, as armor without
  // proficiency does for casting: Auto turns its buttons off, Suggest and By hand only say it.
  const locked = onOwnPage && equipSlotsMode(rollRules?.automation) === 'auto';
  /** The one sentence of a block that is out of use: with the rule that turned it off, where one did. */
  const outOfUse = (words: string) => (locked ? <AutomationHint ruleKey="equipSlots">{words}</AutomationHint> : <Hint>{words}</Hint>);
  /** What an ability of the form's does to the own page's rows on it: they rest in the muted ink, and roll nothing where the Equipment slots rule is Auto. */
  const restsOwn = (ability: string | undefined) => onOwnPage && (held?.mind === 'form' || ['str', 'dex', 'con'].includes(ability ?? ''));
  const restOf = (ability: string | undefined): 'dim' | 'off' | undefined => (restsOwn(ability) ? (locked ? 'off' : 'dim') : undefined);
  // On the form's page every check, save, skill and attack is the form's.
  const fighting = useGameStore((s) => s.combat.active && s.combat.combatants.some((c) => c.characterId === character.id));
  const data = useMemo(() => (form && formView ? withForm(stored, formView) : stored), [stored, form, formView]);
  // SRD 5.1, Druid: Beast Spells. The one feature that casts in a form the mind is kept in.
  const beastSpells = held?.mind === 'own' && collectSheetFeatures(data).some((f) => /^beast spells$/i.test(f.name));
  // Casting has its own lock, not the Equipment slots rule's: a form refuses a new cast (SRD 5.1) unless the campaign's rule or Beast Spells lets it through.
  const castRefused = onOwnPage && !castInForm && !beastSpells;
  // What a form says of casting on the own page, for the Spells tab and a weapon's Cast rows alike.
  const castOutOfUse = onOwnPage && !castInForm ? { note: <Hint>{castRefused ? `You cannot cast spells as ${held.name}. Concentration on a spell goes on.` : `As ${held.name} you can cast druid spells that need no material component.`}</Hint>, off: castRefused } : undefined;
  // The library rows the sheet's names point at, for the feature groups; the groups fall back to the SRD table while it loads or if it fails.
  const origins = originNames(data);
  const originLibrary = useFeatureOriginsQuery(origins, character.campaignId ?? null, origins.classes.length > 0 || !!origins.race || !!origins.background).data;
  const sheetChoices = useCharacterChoices(character.id, character.updatedAt, onChoicesChanged);
  const spendForAdvantage = inspirationEffect !== 'reroll' && inspirationCount(data.inspiration) > 0 ? onUseInspiration : undefined;
  const exhaustionRule = exhaustionRuleOf(rollRules?.rules);
  // The campaign's encumbrance variant (rules/tableRules.ts): the load takes feet off the speed, and a heavy one gives disadvantage on Strength, Dexterity and Constitution tests.
  const tableRules = tableRulesOf(rollRules?.rules);
  const strengthScore = typeof data.stats?.strength?.score === 'number' ? sheetAbilityScore(data, 'strength', data.stats.strength.score) : 0;
  // In a form (Wild Shape, Polymorph) the gear merges or falls: no load, on the speed (the server reads none either) or on rolls.
  const heavy = !held && heavyLoad(tableRules, trackEncumbrance, data.inventory, strengthScore, data.currency);
  // The table's effects on this character (put on it by someone else, counted in rounds). Those in force count in the Armor Class and the speed; a
  // proposal waiting for the GM is only listed. Saves, skills and rolls follow the sheet's own numbers until the roll steps read them too.
  const tableEffects = useEffectsOfCharacter(character.id);
  const modsWith = useCallback(
    // Both in one call, so a spell on the sheet by hand and on the table counts once.
    (effects: typeof tableEffects) => collectModifiers({ sheet: data, applied: effects.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect), mind: form?.mind }),
    [data, form],
  );
  const tableMods = useMemo(() => modsWith(tableEffects), [modsWith, tableEffects]);
  const load = sheetSpeedLoad(data, tableRules, trackEncumbrance && !held, strengthScore, tableMods);
  // A roll the players read leaves GM-only effects out whole (dice, bonus, advantage), as the server's rolls do (services/effectClock.ts effectsOn).
  const rolledEffects = useMemo(() => (rollRules?.secret ? tableEffects : tableEffects.filter((e) => !e.hidden)), [tableEffects, rollRules?.secret]);
  const heldBack = useMemo(() => tableEffects.filter((e) => !rolledEffects.includes(e)), [tableEffects, rolledEffects]);
  const rolledMods = useMemo(() => modsWith(rolledEffects), [modsWith, rolledEffects]);
  /** What the GM reads with a test such an effect would have changed. */
  const leftOut = (on: RollSelector): string[] => (heldBack.length > 0 && collectModifiers({ applied: heldBack.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect) })
    .some(({ modifier: m }) => ('target' in m ? [`${on.kind}.all`, `${on.kind}.${on.ability}`, `skill.${on.skill}`, `${on.skill}`].includes(m.target) : m.kind === 'roll' && m.on.kind === on.kind && (!m.on.ability || m.on.ability === on.ability)))
    ? ['A hidden effect is not counted, the roll is public.'] : []);
  /** The dice effects add to a save or a check (Bless, Bane), as they follow its d20: "+1d4". */
  const bonusDice = (...targets: StatTarget[]) => rollDiceExpression(rollDiceTerms(targets, rolledMods, data));
  // The sheet's conditions and its tokens' (rollModeFor counts each name once).
  const rollConditions = [...(data.conditions ?? []), ...(rollRules?.tokenConditions ?? [])];
  // The attack whose last roll was a critical hit: its damage chips roll the critical hit until one of them is rolled.
  // Its name is one stored, an equipped item's (a weapon worked out from the sheet), or a feature's attack.
  const [critFor, setCritFor] = useState<string | null>(null);
  // With the effects on the character: the attack a spell gives (Spiritual Weapon) is one of them.
  const derivedRows = deriveAttacks(data, rolledMods);
  const attackNames = [
    ...(data.attacks ?? []).map((a) => a.name),
    ...(data.inventory ?? []).filter((row) => row.equipped).map((row) => row.name),
    ...derivedRows.map((a) => a.name),
  ];
  const sameAttack = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  // A hit on a paralyzed or unconscious creature from within 5 ft is a critical hit (utils/rules/attackAutomation.ts tableAutoCrit), read from the
  // selected token at the moment of the roll: no subscription, so the sheet does not draw again on every token move.
  const viewedMap = useOptionalCampaign()?.viewedMap ?? null;
  const autoCrit = () => {
    const s = useGameStore.getState();
    return tableAutoCrit({ tokens: Object.values(s.tokens), selectedTokenId: s.selectedTokenId, effects: s.effects, map: viewedMap }, character.id);
  };
  // The attack whose damage brought a creature to 0 hit points (the server's `creature.reducedToZero` for this character): its
  // `after: 'critOrKill'` notes are said as after a critical hit, until the next attack roll. The kill is the last attack rolled's.
  const [killFor, setKillFor] = useState<string | null>(null);
  const lastAttack = useRef<string | null>(null);
  useEffect(() => {
    const onKill = (e: ReducedToZeroEvent) => { if (e.attackerCharacterId === character.id && lastAttack.current) setKillFor(lastAttack.current); };
    socketService.onCreatureReducedToZero(onKill);
    return () => socketService.off('creature.reducedToZero', onKill);
  }, [character.id]);
  // The campaign's Attack and damage rule after a weapon attack's roll (utils/rules/attackAutomation.ts): the attack whose damage is rolled at
  // once (`roll`, auto on a hit) or offered (`offer`), and the roll it follows (`at`), so each attack roll rolls its damage once.
  const damageRule = attackDamageMode(rollRules?.automation);
  const [hitFor, setHitFor] = useState<{ name: string; then: 'roll' | 'offer'; at: number } | null>(null);
  // The Armor Class of the creature selected on the map, where this client holds its stat block (the GM's); null otherwise.
  const targetAc = useGameStore((s) => {
    const token = s.selectedTokenId ? s.tokens[s.selectedTokenId] : undefined;
    const ac = token && token.characterId !== character.id ? token.statBlock?.ac : undefined;
    return typeof ac === 'number' ? ac : null;
  });
  const watchedRoll: SheetRollHandler | undefined = onRoll && ((expression, purpose, ...damageParts) => {
    const name = attackNames.find((n) => purpose === attackPurpose(n) || purpose.startsWith(`${attackPurpose(n)} (`));
    // Its damage rolled: the offer is taken.
    if (hitFor !== null && purpose.startsWith(`${hitFor.name} Damage`)) setHitFor(null);
    if (!name) {
      const answer = onRoll(expression, purpose, ...damageParts);
      // The critical hit is used up by a roll that is made: a refused one is rolled as critical again.
      if (critFor !== null && /\bcritical\)$/i.test(purpose) && purpose.startsWith(`${critFor} Damage (`)) {
        const used = () => setCritFor((now) => (now === critFor ? null : now));
        if (answer instanceof Promise) void answer.then((ok) => { if (ok) used(); });
        else used();
      }
      return answer;
    }
    setCritFor(null);
    setKillFor(null);
    setHitFor(null);
    lastAttack.current = name;
    if (!onRollForResult) return onRoll(expression, purpose);
    return onRollForResult(expression, purpose).then(({ made, result }) => {
      const d20 = result ? keptD20(result.breakdown) : null;
      // A natural 20, or lower where a feature says so (Improved Critical, weapon attacks only): a hit and a critical one, as the server reads it.
      const critical = d20 !== null && isCriticalHit(d20, spellAttackTest(purpose) ? undefined : critRangeOf(rolledMods));
      const face = critical ? 20 : d20 === 1 ? 1 : null;
      const outcome = result ? attackOutcome(result.result, face, targetAc) : 'unknown';
      // Else a hit (or a roll not known to miss) on a creature that turns any hit within 5 ft into a critical one.
      if (critical || (face !== 1 && outcome !== 'miss' && autoCrit())) setCritFor(name);
      const then = result ? afterAttack(damageRule, outcome) : 'none';
      if (then !== 'none') setHitFor({ name, then, at: Date.now() });
      return made;
    });
  });
  // A skill's check names its skill and ability, for what features give it (Reliable Talent, Supreme Sneak); a custom skill (a tool) its name;
  // an ability's check its ability. The roll menu reads the same, so its die rolls what a click rolls.
  // A spell attack uses the casting ability: a heavy load (encumbrance variant) does not hinder it.
  const spellAttackTest = (purpose: string): RollTest | undefined => ([...(data.spellcasting?.spells ?? []), ...derivedRows.filter((row) => row.spellAttack)].some((sp) => purpose === attackPurpose(sp.name) || purpose.startsWith(`${attackPurpose(sp.name)} (`)) ? { kind: 'attack', spellAttack: true } : undefined);
  const checkTest = (purpose: string): RollTest | undefined => {
    const skill = FIFTH_EDITION_SKILLS.find((s) => `${s.label} Check` === purpose);
    if (skill) return { kind: 'check', ability: FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(skill.ability)], skill: skill.key };
    const custom = readCustomSkills(data).find((c) => `${c.name} Check` === purpose);
    if (custom) return { kind: 'check', ability: custom.ability, skill: custom.name };
    const ability = FIFTH_EDITION_ABILITY_NAMES.find((name) => `${name} check` === purpose.toLowerCase());
    return ability ? { kind: 'check', ability } : undefined;
  };
  const { roll: handleRoll, rollTest, rootProps: rollRoot, menu: rollMenu } = useSheetRolls(watchedRoll, character.gameSystem, rollMode, spendForAdvantage, {
    conditions: rollConditions, exhaustion: data.exhaustionLevel, automation: rollRules?.automation, rules: rollRules?.rules, sheet: data, effects: rolledMods, characterId: character.id, testOf: (purpose) => spellAttackTest(purpose) ?? checkTest(purpose), heavyLoad: heavy,
  }, foretold?.use ? { values: foretoldRolls(data), use: foretold.use } : undefined,
  // Unless the campaign keeps conditions on rolls by hand the menu lists what a feature can add; by hand the roll's note says so (withNotes),
  // and the menu lists only the held dice, to give one up (a Bardic Inspiration die would otherwise block the next one for good).
  conditionsOnRollsMode(rollRules?.automation) !== 'manual'
    ? rollWithDie && { rows: (purpose, expression) => dieRows(data, dieRollKind(purpose), expression), use: rollWithDie, drop: onDropDie }
    : onDropDie && { rows: (purpose, expression) => dieRows(data, dieRollKind(purpose), expression).filter((r) => r.use.type === 'granted'), drop: onDropDie });
  const rollAttack = (expression: string, purpose: string) => rollTest(expression, purpose, spellAttackTest(purpose) ?? ATTACK);
  // A spell's attack and an item's Attack button send the d20 and the bonus: the dice effects add (Bless, Bane) go behind the d20 here.
  const rollAttackWith = (dice: string, expression: string, purpose: string) => rollAttack(expression.replace('1d20', `1d20${dice}`), purpose);
  const rollSpellAttack = (expression: string, purpose: string) => rollAttackWith(bonusDice('attack.spell', 'attack.all'), expression, purpose);
  const rollItemAttack = (expression: string, purpose: string) => rollAttackWith(attackRollDice((data.attacks ?? []).find((a) => attackPurpose(a.name) === purpose) ?? {}, rolledMods, data), expression, purpose);
  const rollCheck = (expression: string, purpose: string) => rollTest(expression, purpose, checkTest(purpose) ?? CHECK);
  /** A roll's breakdown with what its features say that the dice do not take: a floor, a reason that waits on a context (rollNotes). */
  // Not where the campaign keeps conditions on rolls by hand: a Table campaign counts and says nothing of features.
  const withNotes = (text: string, on: RollSelector) => [
    text,
    ...(conditionsOnRollsMode(rollRules?.automation) === 'manual' ? [] : rollNotes(data, on, rolledMods)),
    // By hand, what a feature, a granted die or an extra d20 can add is a note, spent and written down at the table.
    ...(conditionsOnRollsMode(rollRules?.automation) !== 'manual' || (on.kind !== 'attack' && on.kind !== 'check' && on.kind !== 'save') ? [] : dieHints(data, on.kind)),
    ...leftOut(on),
  ].filter(Boolean).join('\n');
  /** The same as parts for the menu: the terms with their symbols, the notes as a feature and what it says (rollNoteParts), the table's own dice by hand as sentences. */
  const workingsOf = (worked: Breakdown, on: RollSelector, lead?: BreakdownTerm): RollWorkings => {
    const byHand = conditionsOnRollsMode(rollRules?.automation) === 'manual';
    return {
      ...(lead && { lead }),
      terms: worked.terms,
      notes: byHand ? [] : rollNoteParts(data, on, rolledMods),
      hints: byHand && (on.kind === 'attack' || on.kind === 'check' || on.kind === 'save') ? [...dieHints(data, on.kind), ...leftOut(on)] : leftOut(on),
    };
  };

  // The spend makes the roll (at the table the server rolls it and heals), so the die is rolled once.
  // One spend at a time: the button waits for the server's answer (or the page's own roll and save), so a double click spends once.
  const spending = usePending();
  const spendHitDie = (expression: string, purpose: string, index: number) => {
    void spending.run('hd', () => onSpendHitDie?.(index, { expression, purpose }));
  };

  // ── Header ──
  const renderHeader = () => {
    const portrait = form ? formView?.picture : data.portraitUrl || character.tokenImageUrl;
    const classSymbol = portrait ? undefined : classPicture({ name: highestClass(data) });
    // Milestone leveling has no XP line; XP leveling always has one; a sheet without a campaign shows the XP it holds.
    const showXp = advancement === 'xp' || (advancement === undefined && data.experiencePoints !== undefined);
    const xp = data.experiencePoints ?? 0;
    const next = showXp ? nextLevelXp(data.level) : null;
    const meta = [
      data.background,
      data.playerName ? `Player: ${data.playerName}` : null,
      showXp ? `XP ${xpText(xp)}${next !== null ? ` / ${xpText(next)}` : ''}` : null,
    ].filter(Boolean);
    // Shown as Yes while points are off, even if a count is kept from when they were on.
    const inspiration = inspirationAsPoints ? inspirationCount(data.inspiration) : Math.min(1, inspirationCount(data.inspiration));
    const undoable = !!onUndoLevelUp && (data.levelUps?.length ?? 0) > 0;
    const notes = <button key="notes" type="button" onClick={() => setNotesOpen(!notesOpen)} aria-expanded={notesOpen} aria-controls={notesId} className={cn(SHEET_CHIP, notesOpen && 'border-(--sheet-accent) bg-(--sheet-accent-bg)')}><span className={CAP}>Notes</span></button>;
    const buttons = (form ? [
      notes,
    ] : [
      onLevelUp && (
        <button key="level" type="button" onClick={onLevelUp} disabled={levelUpDisabled}
          aria-describedby={levelUpDisabled && levelUpHint ? 'level-up-approval-hint' : undefined} className={SHEET_CHIP}><span className={CAP}>Level up</span></button>
      ),
      onRest && <button key="short" type="button" onClick={() => onRest('short')} className={SHEET_CHIP}><span className={CAP}>Short rest</span></button>,
      onRest && <button key="long" type="button" onClick={() => onRest('long')} className={SHEET_CHIP}><span className={CAP}>Long rest</span></button>,
      // A new tab, so a player at the table stays in the campaign.
      printable && (
        <a key="print" href={`/characters/${character.id}/print`} target="_blank" rel="noopener" className={SHEET_CHIP}
          aria-label="Print / PDF" title="Print the sheet or the spellbook, or save them as a PDF"><span className={CAP}>Print</span></a>
      ),
      onEdit && <button key="edit" type="button" onClick={onEdit} className={SHEET_CHIP} title="Edit character"><span className={CAP}>Edit</span></button>,
      notes,
    ]).filter((button): button is React.ReactElement<{ className?: string }> => !!button);
    // One or two buttons with nothing under them stand at the sheet's right edge, as wide as their words; else the group is a block whose last row fills it.
    const few = buttons.length < 3 && !onRollModeChange && (!!form || !undoable) && !levelUpHint;

    return (
      <section data-sheet-header className="@container">
        <div className="flex flex-col gap-4 @min-[40rem]:flex-row @min-[40rem]:items-center @min-[40rem]:gap-5">
          <div className="flex min-w-0 flex-1 items-center gap-4 @min-[40rem]:gap-5">
            {/* The picture's place is kept without one: the symbol of the highest class, else the initials on a plain tile. */}
            {portrait ? (
              <img src={portrait} alt={form?.name || data.characterName || 'Character'}
                className={cn(PORTRAIT, 'object-cover')} />
            ) : (
              <div aria-hidden="true" data-portrait-placeholder className={cn(PORTRAIT, 'grid place-items-center bg-ink/8 font-heading text-2xl text-ink-secondary')}>
                {form ? <PawPrint className="size-10" /> : classSymbol ? <img src={classSymbol} alt="" data-class-symbol className="size-14 object-contain" />
                  : (data.characterName ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => [...word][0].toUpperCase()).join('')}
              </div>
            )}
            <div className="min-w-0 flex-1">
              {/* In a form, on both pages alike: what it comes from under the name, and what ends it beside the two (the small button of End concentration). A long word ("Constrictor") is set smaller on a phone, so it never breaks. */}
              <div className={cn(held && 'flex items-center gap-3')}>
                <div className="min-w-0 flex-1">
                  <h2 className={cn('font-heading text-[34px] leading-tight font-semibold wrap-break-word text-ink', held && CAP, held && /\S{10}/.test(form?.name ?? '') && 'max-sm:text-2xl')}>
                    {form?.name || data.characterName || 'Unnamed Character'}
                  </h2>
                  {held && <p data-form-state className={cn('mt-3 text-[1rem] leading-6 text-ink-secondary', CAP)}>
                    {[held.source?.name ?? 'Wild Shape', formView?.timeLeft ?? (held.permanent && 'Permanent')].filter(Boolean).map((part, i) => (
                      <React.Fragment key={i}>{i > 0 && <span aria-hidden="true" className={PROSE_HAIRLINE} />}<span className="whitespace-nowrap">{part}</span></React.Fragment>
                    ))}
                  </p>}
                </div>
                {held && revert && <button type="button" onClick={revert} aria-label={`Revert from ${held.name}`} className={cn(SHEET_CHIP, 'min-h-11 shrink-0')}><span className={CAP}>Revert</span></button>}
              </div>
              {!form && <>
              <IdentityLine data={data} campaignId={character.campaignId ?? null} />
              {meta.length > 0 && (
                <p className="mt-1.5 text-[13px] text-ink-secondary">
                  {meta.map((part, i) => <React.Fragment key={i}>{i > 0 && ' · '}<span>{part}</span></React.Fragment>)}
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.875rem] text-ink">
                {!inspirationAsPoints && onAdjustInspiration ? (
                  // Off: a pill, given and taken with one tap (as in the GM overview).
                  <button type="button" aria-pressed={inspiration > 0} aria-label={inspiration > 0 ? 'Take the inspiration' : 'Give inspiration'}
                    onClick={() => onAdjustInspiration(inspiration > 0 ? -1 : 1)} className={cn(SHEET_PILL, inspiration > 0 ? SHEET_PILL_ON : SHEET_PILL_OFF)}>
                    <span className={CAP}>{inspiration > 0 ? 'Inspired' : 'Inspiration'}</span>
                  </button>
                ) : (
                  <span><span className={LINE_LABEL}>Inspiration</span> {inspirationAsPoints ? inspiration : inspiration > 0 ? 'Yes' : 'No'}</span>
                )}
                {inspirationAsPoints && onAdjustInspiration ? (
                  <>
                    <button type="button" className={SMALL_BUTTON} disabled={inspiration === 0} onClick={() => onAdjustInspiration(-1)} aria-label="Take one inspiration">
                      <Minus className="size-3.5" aria-hidden="true" />
                    </button>
                    <button type="button" className={SMALL_BUTTON} disabled={inspiration >= INSPIRATION_MAX} onClick={() => onAdjustInspiration(1)} aria-label="Give one inspiration">
                      <Plus className="size-3.5" aria-hidden="true" />
                    </button>
                  </>
                ) : !onAdjustInspiration && onUseInspiration && inspiration > 0 && (
                  <button type="button" className={SMALL_BUTTON} onClick={onUseInspiration}><span className={CAP}>Use</span></button>
                )}
                {live?.awardXp && advancement === 'xp' && (xpOpen
                  ? <XpAward live={live} onClose={() => setXpOpen(false)} />
                  : <button type="button" className={SMALL_BUTTON} onClick={() => setXpOpen(true)} aria-label="Award XP"><span className={CAP}>+ XP</span></button>)}
              </div>
              </>}
            </div>
          </div>
          {(buttons.length > 0 || undoable || onRollModeChange) && (
            <div className={cn('shrink-0 gap-2', few ? 'flex *:flex-1 @min-[40rem]:*:min-w-24' : 'grid grid-cols-6 @min-[40rem]:w-[22rem]')}>
              {few ? buttons : buttons.map((button, i) => React.cloneElement(button, { className: cn(button.props.className, phoneSpan(i, buttons.length)) }))}
              {/* Rare, so one chip across the grid under the others, the same at every width. */}
              {undoable && !form && (
                <button type="button" onClick={onUndoLevelUp} className={cn(SHEET_CHIP, 'col-span-6')}><span className={CAP}>Undo last level-up</span></button>
              )}
              {onRollModeChange && (
                <RollModeControl mode={rollMode} onChange={onRollModeChange} gameSystem={character.gameSystem} sheet className="col-span-6" />
              )}
              {levelUpDisabled && levelUpHint && !form && (
                <p id="level-up-approval-hint" className="col-span-6 text-center text-xs text-ink-secondary">{levelUpHint}</p>
              )}
            </div>
          )}
        </div>
      </section>
    );
  };

  // ── The vital numbers ──
  const renderTiles = () => {
    const formFacts = !!form;
    const con = sheetAbilityModifier(data, 'constitution');
    const pools = (data.hitDice ?? []).map((hd, index) => {
      const die = hitDieExpression(hd, con);
      return { hd, index, die, max: hitDiceMaximum(hd), spendable: !!onRoll && canSpendHitDie(hd, con), expr: die === null ? '' : spendRoll(die, con), purpose: `Spend a Hit Die${hd.class ? ` (${hd.class})` : ''}` };
    });
    // `note` is a fact worth a line (another speed, advantage); `flag` a mark on the tile (typed by hand, armor data missing) whose words are `flagText`.
    // `said` is the tile's words for a screen reader (label and value), `foot` what hangs under the value (the Hit Points bar).
    // `name` is the full word of a tile whose label is the standard abbreviation (AC, HP): it stands in the tile's styled tooltip (rules §5).
    const tiles: Array<{ key: string; node: (stacked: string) => React.ReactNode; hp?: boolean; note?: string; foot?: React.ReactNode; said: string; flagText?: string; name?: string }> = [];
    const tile = (key: keyof typeof VITAL_SYMBOLS, label: string, value: string | number, extra: { note?: string; short?: string; flag?: { node: React.ReactNode; text: string } } = {}) => ({
      key,
      name: extra.short ? label : undefined,
      note: extra.note,
      said: [`${label} ${value}`, extra.note].filter(Boolean).join(', '),
      flagText: extra.flag?.text,
      node: (stacked: string) => (
        <>
          <VitalLabel {...VITAL_SYMBOLS[key]} label={extra.short ?? label} className={stacked} fullWords={stackLabels} />
          <div className={cn(VITAL_VALUE_ROW, VITAL_LINE)}><div data-tile-value className={cn(VITAL_VALUE, CAP)}>{value}</div></div>
          {extra.flag?.node}
        </>
      ),
    });

    // Armor Class and speed as the sheet shows them: worked out, or the number typed (Mistwarden, 2026-12-12).
    const printed = (value: number | null | undefined): EffectiveStat => ({ value: value ?? undefined, mode: 'manual', computed: null, incomplete: false });
    const ac = form ? printed(formView?.ac) : fifthEditionArmorClass(data, tableMods);
    const worked = fifthEditionSpeed(data, exhaustionRule, tableMods, load);
    // A typed speed is the character's own number, the load comes off it here as the server takes it off.
    const speed = form ? printed(formView?.speeds.walk) : worked.mode === 'manual' && worked.value !== undefined ? { ...worked, value: loadedSpeed(worked.value, load) } : worked;
    // Worked out and complete is the normal case and says nothing; a typed number or missing armor data gets a flag.
    const statFlag = (stat: EffectiveStat) => {
      if (!stat.computed || (stat.mode === 'computed' && !stat.incomplete)) return undefined;
      if (stat.incomplete) return { node: <VitalFlag kind="warning" />, text: stat.mode === 'computed' ? 'Armor data is missing, so the typed number stands.' : 'Typed by hand. Armor data is missing, so it cannot be worked out.' };
      return { node: <VitalFlag kind="manual" />, text: stat.computed.total === stat.value ? 'Typed by hand.' : `Typed by hand. Worked out: ${stat.computed.total}.` };
    };
    if ((form || data.armorClass !== undefined || data.acMode === 'computed') && ac.value !== undefined) tiles.push(tile('ac', 'Armor Class', ac.value, { short: 'AC', flag: statFlag(ac), note: form ? formView?.printed.armorDescription : undefined }));
    if (data.hp) {
      // The maximum as the effects in force read it (Aid: +5); the stored one stays as typed.
      const max = effectiveMaxHitPoints(data.hp.maximum, hpMaxBonus(data, tableMods, exhaustionRule));
      const share = max > 0 ? Math.min(100, Math.max(0, (data.hp.current / max) * 100)) : 0;
      // Exhaustion 4 halves the maximum (2014): said, never written, so ending it needs no undo.
      const halved = exhaustionHitPointMaximum(data.hp.maximum, data.exhaustionLevel, exhaustionRule) < data.hp.maximum;
      const note = diedOfExhaustion(data.exhaustionLevel) ? 'dead: exhaustion 6' : halved ? `max ${max} while exhausted` : undefined;
      const shown = form ? { current: form.current, max: form.maximum, share: form.maximum > 0 ? Math.min(100, Math.max(0, (form.current / form.maximum) * 100)) : 0 } : { current: data.hp.current, max, share };
      const own = `${data.characterName} ${data.hp.current} / ${max}`;
      tiles.push({
        key: 'hp',
        hp: true,
        name: 'Hit Points',
        note,
        said: [`${form ? `${form.name} ` : ''}Hit Points ${shown.current} of ${shown.max}`, form && own, data.hp.temporary > 0 && `${data.hp.temporary} temporary`, note].filter(Boolean).join(', '),
        node: (stacked: string) => (
          <>
            <VitalLabel {...VITAL_SYMBOLS.hp} label="HP" className={stacked} fullWords={stackLabels} />
            <div className={cn(VITAL_VALUE_ROW, VITAL_LINE)}>
              <div data-tile-value className={cn(VITAL_VALUE, 'flex justify-center', formFacts && 'text-[3rem]!')} data-hit-points>
                <HitPointsLine current={shown.current} max={shown.max} temporary={data.hp!.temporary} restClassName={formFacts ? 'text-[2rem]' : undefined} />
              </div>
            </div>
          </>
        ),
        foot: (
          <>
            <div className={cn(VITAL_HP_BAR, formFacts && 'mt-6 h-2 w-[calc(100%-2rem)] @min-[45rem]:h-2')} role="presentation">
              <div className={cn(VITAL_HP_FILL, formFacts && 'h-2 @min-[45rem]:h-2')} style={{ width: `${shown.share}%` }} />
            </div>
            {/* The character's own hit points wait under the form's. */}
            {form && <p data-own-hit-points className={cn('mt-6 text-base text-ink-secondary tabular-nums', CAP)}>{own}</p>}
          </>
        ),
      });
    }
    // Fly, swim, climb and burrow speeds the features give, on the tile's line under the walking speed.
    const otherSpeeds = otherSpeedsText(form
      ? (['fly', 'swim', 'climb', 'burrow'] as const).flatMap((kind) => (formView?.speeds[kind] ? [{ kind, feet: formView.speeds[kind]! }] : []))
      : fifthEditionOtherSpeeds(data, exhaustionRule, tableMods, load));
    if ((form || data.speed !== undefined || data.speedMode === 'computed') && speed.value !== undefined) tiles.push(tile('speed', 'Speed', speed.value, { flag: statFlag(speed), note: otherSpeeds || undefined }));
    if (data.stats?.dexterity !== undefined) {
      // Derived from Dexterity and the sheet's other-bonus field rather than
      // read from the stored total, so this matches the editor and what is
      // rolled; the advantage note follows the rule the roll uses, so a level
      // of exhaustion or the poisoned condition that cancels it shows.
      const advantage = fifthEditionInitiativeAdvantage(data);
      const initiative = fifthEditionInitiativeBreakdown(data, rolledMods);
      const note = advantage === 'advantage' ? 'With advantage' : advantage === 'cancelled' ? 'Advantage cancelled' : undefined;
      tiles.push(tile('init', 'Initiative', formatModifier(initiative.total), { note }));
    }
    tiles.push(tile('prof', 'Proficiency', formatModifier(data.proficiencyBonus)));
    if (pools.length > 0) {
      const remaining = pools.reduce((sum, p) => sum + p.hd.remaining, 0);
      const max = pools.every((p) => p.max !== null) ? pools.reduce((sum, p) => sum + (p.max ?? 0), 0) : null;
      // The dice of the pools, each once, as their symbols right of the count; spoken as words for the accessible name.
      const faces = [...new Set(pools.map((p) => (p.die ? dieForExpression(p.die) : null)).filter((f): f is NonNullable<typeof f> => f !== null))];
      const dice = [...new Set(pools.map((p) => p.die).filter(Boolean))].join(' and ');
      const isButton = pools.length > 1 || pools[0].spendable;
      // Where the symbols go [C]: right of the count on its line for one kind of die or two, under it for three kinds, and for two kinds with a count of
      // two figures ("10 / 10") only where the tile is too narrow for both (under 6.6 rem of value row: the 7-column row, where every tile shares the height).
      // The count reads as the hit points do, "4 / 5" at their sizes. The value row is a container (@container/tile): narrower than 7.2 rem the symbols are 20 px
      // (two kinds: and the " / 5" 16); a two-figure count takes 14 px under 7.5 rem, 12 under 5.45 rem, with narrower spaces (measured at 360 to 1920, dev states hd-*).
      const kinds = faces.length;
      const long = `${remaining}/${max ?? ''}`.length >= 5;
      const stack = kinds > 2 ? ['flex-col [&>span:first-child]:h-(--vline)', 'mt-3 gap-0.5']
        : kinds > 1 && long ? [`${VITAL_LINE} @max-[6.6rem]/tile:h-auto! @max-[6.6rem]/tile:flex-col @max-[6.6rem]/tile:[&>span:first-child]:h-(--vline)`, '-my-1 -space-x-1 @max-[6.6rem]/tile:my-0 @max-[6.6rem]/tile:mt-3']
        : [VITAL_LINE, cn('-my-1', kinds > 1 && '-space-x-1')];
      const dieSize = kinds > 2 ? 20 : kinds > 1 ? 24 : 28;
      const rest = !long ? (kinds > 1 ? '@max-[7.2rem]/tile:text-base @max-[5.7rem]/tile:[word-spacing:-2px]' : '@max-[5rem]/tile:text-base')
        : cn('@max-[7.5rem]/tile:text-sm @max-[5.45rem]/tile:text-xs @max-[8.5rem]/tile:[word-spacing:-2px] @max-[5.45rem]/tile:[word-spacing:-3px] @min-[7.5rem]/tile:@max-[8.5rem]/tile:text-base',
          kinds === 2 && '@min-[8.5rem]/tile:@max-[9.5rem]/tile:text-base @min-[8.5rem]/tile:@max-[9.5rem]/tile:[word-spacing:-2px]');
      tiles.push({
        key: 'hd',
        said: `Hit Dice ${remaining}${max === null ? '' : ` of ${max}`}${dice ? `, ${dice}` : ''}`,
        node: (stacked: string) => (
          <>
            <VitalLabel {...VITAL_SYMBOLS.hd} label="Hit Dice" className={stacked} fullWords={stackLabels} />
            <div className={cn('@container/tile', VITAL_VALUE_ROW)}>
              <div data-tile-value className={cn(VITAL_VALUE, kinds > 1 && long && '@min-[7.2rem]/tile:@max-[8.5rem]/tile:text-[2rem]!', 'flex items-center justify-center gap-x-1.5 @max-[7.2rem]/tile:gap-x-1', long || kinds > 1 ? '@max-[5.7rem]/tile:gap-x-0.5' : '@max-[5.2rem]/tile:gap-x-0.5', stack[0])}>
                <HitPointsLine current={remaining} max={max ?? undefined} restClassName={rest} />
                {faces.length > 0 && (
                  // Beside the count the symbols hang out of the line (-my-1: a 28 px box in a 22 px line), so they never make the tile taller than the figures.
                  <span data-hit-die className={cn('flex items-center @max-[7.2rem]/tile:[&_svg]:size-5!', stack[1])}>
                    {faces.map((face) => <DieIcon key={face} face={face} size={dieSize} className="text-ink-secondary" label={isButton ? undefined : `d${face}`} />)}
                  </span>
                )}
              </div>
            </div>
            {isButton && dice && <span className="sr-only">{dice}</span>}
          </>
        ),
      });
    }
    // Darkvision is with the senses; a tile only for what most characters have.

    // The form's stat block says its other numbers itself (renderFormPage).
    if (form) tiles.splice(0, tiles.length, ...tiles.filter((t) => t.hp));
    const others = tiles.filter((t) => !t.hp);
    const spanOf = (t: (typeof tiles)[number]) => (t.hp ? 'order-first col-span-6 @min-[45rem]:order-none @min-[45rem]:col-span-2' : `${phoneSpan(others.indexOf(t), others.length)} @min-[45rem]:col-span-1`);
    const formDamage = `Damage past 0 goes to ${data.characterName || 'you'}, and the form ends.`;
    const columns = tiles.length + (tiles.some((t) => t.hp) ? 1 : 0);
    // Where the 7 (or 6) tiles of one row are too narrow for the longest word (Proficiency) beside its symbol, every label of the row stacks the symbol over the word, so the values keep one line.
    const stacked = !stackLabels ? '' : columns >= 7 ? STACK_7 : columns === 6 ? STACK_6 : '';
    const singlePool = pools.length === 1 ? pools[0] : null;
    /** A tile's classes: the form's hit points keep 16 px under the own ones; the own numbers the form replaces are out of use. */
    const airOf = (t: (typeof tiles)[number]) => (t.hp && form ? '' : cn(vitalAir(t), onOwnPage && ['ac', 'speed', 'init'].includes(t.key) && OUT_OF_USE));
    const body = (t: (typeof tiles)[number]) => (
      <>
        {t.node(stacked)}
        {t.foot}
        {t.note && <div data-tile-note className={VITAL_NOTE}>{t.note}</div>}
      </>
    );
    // A tile that opens or rolls: the button fills its place in the grid, its words are the styled tooltip (hover and focus) and its accessible name.
    // `tip` null: the tile's hover shows what the roll is made of (RollPartsTip, from the button's parts), not a sentence.
    const press = (t: (typeof tiles)[number], tip: string | null, action: string, button: (props: { className: string; 'aria-label': string }) => React.ReactNode) => {
      const node = button({ className: cn(VITAL_TILE, airOf(t), 'h-full w-full', ROLLABLE), 'aria-label': [`${t.said}. ${action}.`, t.flagText].filter(Boolean).join(' ') });
      return tip === null
        ? <div key={t.key} className={cn('flex min-w-0', spanOf(t))}>{node}</div>
        : <Tooltip key={t.key} side="top" content={[t.name, tip, t.flagText].filter(Boolean).join('\n')} className={cn('min-w-0', spanOf(t))}>{node}</Tooltip>;
    };

    return (
      <div className={cn('@container @container/sheet', formFacts && 'h-full')}>
        <div className={cn('grid grid-cols-6 gap-2', formFacts && 'h-full', ['', '@min-[45rem]:grid-cols-1', '@min-[45rem]:grid-cols-2', '@min-[45rem]:grid-cols-3', '@min-[45rem]:grid-cols-4', '@min-[45rem]:grid-cols-5', '@min-[45rem]:grid-cols-6', '@min-[45rem]:grid-cols-7'][columns])}>
          {tiles.map((t) => {
            const cls = cn(VITAL_TILE, airOf(t), spanOf(t));
            // While a form is on, damage and healing go to it: they are changed on its page, and the tooltip says where the rest goes.
            if (t.key === 'hp' && held && !(form && live)) {
              return <Tooltip key={t.key} side="top" tap content={onOwnPage ? `Damage goes to ${held.name} first. Change hit points ${formView ? 'there' : 'at the table'}.` : formDamage} className={cn('min-w-0', spanOf(t))}><span className={cn(VITAL_TILE, airOf(t), 'h-full w-full', formFacts && FORM_HP)}>{body(t)}</span></Tooltip>;
            }
            if (t.key === 'init' && onRoll && !locked) {
              const advantage = fifthEditionInitiativeAdvantage(data);
              const bonus = fifthEditionInitiativeBreakdown(data, rolledMods);
              const expr = `1d20${formatModifier(bonus.total)}`;
              // Advantage on initiative is the character's own; it and a Disadvantage mode cancel.
              // With conditions counted (auto), the box is plain advantage and the conditions cancel it in the rules (rollModeFor).
              const counted = conditionsOnRollsMode(rollRules?.automation) === 'auto';
              const own = counted ? advantage !== 'none' : advantage === 'advantage';
              const mode: RollMode = own ? (rollMode === 'disadvantage' ? 'normal' : 'advantage') : rollMode;
              const test = { kind: 'check' as const, ability: 'dexterity' as const, skill: INITIATIVE_ROLL.skill, sheet: data, effects: rolledMods, conditions: rollConditions, exhaustion: data.exhaustionLevel, automation: rollRules?.automation, rules: rollRules?.rules, heavyLoad: heavy };
              // The hover shows the parts (RollPartsTip); the tile's own flag (advantage cancelled and the like) is said in them.
              const worked = workingsOf(bonus, INITIATIVE_ROLL);
              const target = rollTarget(expr, 'Initiative', character.gameSystem, withNotes(breakdownText(bonus), INITIATIVE_ROLL), undefined, t.flagText ? { ...worked, hints: [...worked.hints, t.flagText] } : worked, mode);
              return press(t, null, 'Roll initiative', (props) => (
                <button type="button" {...props} {...target} title={undefined}
                  onClick={() => { const inMode = applyRollMode(expr, 'Initiative', mode, character.gameSystem, test); void handleRoll(inMode.expression, inMode.purpose); }}>
                  {body(t)}
                </button>
              ));
            }
            if ((t.key === 'ac' || t.key === 'speed') && (t.key === 'ac' ? ac : speed).computed) {
              return press(t, 'Show how it is worked out.', 'Show how it is worked out', (props) => (
                <button type="button" {...props} aria-expanded={statOpen === t.key} onClick={() => setStatOpen(statOpen === t.key ? null : t.key as 'ac' | 'speed')}>
                  {body(t)}
                </button>
              ));
            }
            if (t.key === 'hp' && live) {
              return press(t, form ? `Change hit points. ${formDamage}` : 'Change hit points.', 'Change hit points', (props) => (
                <button type="button" {...props} className={cn(props.className, formFacts && FORM_HP)} aria-expanded={hpOpen} onClick={() => setHpOpen(!hpOpen)}>
                  {body(t)}
                </button>
              ));
            }
            if (t.key === 'hd' && singlePool?.spendable) {
              return press(t, `Spend one hit die: roll ${singlePool.expr}.`, `Spend one hit die: roll ${singlePool.expr}`, (props) => (
                <button type="button" {...props} disabled={spending.pending('hd')}
                  onClick={() => spendHitDie(singlePool.expr, singlePool.purpose, singlePool.index)} {...sheetRoll}>
                  {body(t)}
                </button>
              ));
            }
            if (t.key === 'hd' && pools.length > 1) {
              const pick = `Choose a Hit Die pool to spend: ${[...new Set(pools.map((p) => p.die).filter(Boolean))].join(' and ')}`;
              return (
                <div key={t.key} className={cn('relative', spanOf(t))}>
                  <Tooltip side="top" content={`${pick}.`} className="h-full w-full">
                    <button type="button" className={cn(VITAL_TILE, airOf(t), 'h-full w-full', ROLLABLE)} aria-label={`${t.said}. ${pick}.`} aria-expanded={poolsOpen} onClick={() => setPoolsOpen(!poolsOpen)}>
                      {body(t)}
                    </button>
                  </Tooltip>
                  {poolsOpen && (
                    <ul className="absolute top-full right-0 z-10 mt-1 w-60 max-w-[calc(100vw-2rem)] rounded-[10px] border border-(--sheet-accent)/60 bg-surface-light p-1.5 shadow-lg"
                      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setPoolsOpen(false); } }}>
                      {pools.map((p) => (
                        <li key={p.index} className="flex min-h-11 items-center justify-between gap-2 px-2 text-sm text-ink">
                          <span className="min-w-0 wrap-break-word"><span className="capitalize">{p.hd.class || 'Hit dice'}</span> {p.die} <span className="text-ink-secondary tabular-nums">{p.hd.remaining}{p.max === null ? '' : `/${p.max}`}</span></span>
                          {p.spendable && (
                            <button type="button" className={SHEET_CHIP} title={`Spend one hit die: roll ${p.expr}`} disabled={spending.pending('hd')} onClick={() => spendHitDie(p.expr, p.purpose, p.index)} {...sheetRoll}><span className={CAP}>Spend</span></button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            }
            // A tile without a press still shows the full name of its abbreviation (a tap on a touch screen).
            if (t.name) return <Tooltip key={t.key} side="top" tap content={t.name} className={cn('min-w-0', spanOf(t))}><div className={cn(VITAL_TILE, airOf(t), 'h-full w-full')}>{body(t)}</div></Tooltip>;
            return <div key={t.key} className={cls}>{body(t)}</div>;
          })}
          {/* Under the HP tile on a phone, under the whole row from 45 rem: pushes the sheet down, covers nothing. */}
          {statOpen && (
            <div className="order-last col-span-full">
              <StatPanel label={statOpen === 'ac' ? 'Armor Class' : 'Speed'} stat={statOpen === 'ac' ? ac : speed} live={live} statKey={statOpen === 'ac' ? 'armorClass' : 'speed'} onClose={() => setStatOpen(null)} />
            </div>
          )}
          {hpOpen && live && !onOwnPage && (
            <div className="order-first col-span-6 @min-[45rem]:order-last @min-[45rem]:col-span-full">
              <HitPointPanel max={form ? undefined : data.hp?.maximum ?? 1} current={form?.current ?? data.hp?.current ?? data.hp?.maximum ?? 1} live={live} onClose={() => setHpOpen(false)} />
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── Abilities, each with its save under it ──
  // ── Death saves: a row of their own under the abilities, on both tabs (pips are buttons where `live`) ──
  const renderDeathSaves = () => (data.deathSaves || (live?.death && (isDying(data) || isDead(data)))) && (
    <div className="@container">
      {/* The mockup's ribbon: 44 px high with a mouse and on a tablet, pips 6 px apart. A phone puts the label on a line of its own and the two counts side by side under it, 60 px high as in the phone mockup. */}
      {data.deathSaves && (
      <section className="grid min-h-11 grid-cols-2 items-center justify-items-center gap-x-6 gap-y-4 rounded-xl bg-ink/5 px-3 py-3 @min-[34rem]:flex @min-[34rem]:justify-center @min-[34rem]:py-0">
        <h3 className={cn(TILE_LABEL, CAP, 'col-span-2 font-body font-normal')}>Death Saves</h3>
        {([['Successes', data.deathSaves.successes, 'border-success bg-success'], ['Failures', data.deathSaves.failures, 'border-danger bg-danger']] as const).map(([label, count, on]) => (
          <span key={label} className="flex items-center gap-1.5 text-[0.875rem]">
            <span className={cn(LINE_LABEL, EX_LIFTED, 'mr-1')}>{label}</span>
            {live ? (
              // The pips stay 12 px, 6 px apart. On a touch screen each gets a 44 px tall pseudo-element hit area (18 px wide, so
              // neighbours never overlap) that does not grow the ribbon.
              <span role="group" aria-label={label} className="flex items-center gap-1.5">
                {[1, 2, 3].map((i) => (
                  <button key={i} type="button" aria-pressed={i <= count} aria-label={`${label}: ${i} of 3`} onClick={() => live.toggleDeathSave(label === 'Successes' ? 'successes' : 'failures', i - 1)}
                    className="relative grid place-items-center rounded-full pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[3px] pointer-coarse:after:-inset-y-4 pointer-coarse:after:content-[''] hover:ring-2 hover:ring-(--sheet-accent)/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)">
                    <span data-death-save={i <= count ? 'marked' : 'empty'} className={cn(PIP, i <= count && on)} />
                  </button>
                ))}
              </span>
            ) : (
              <span role="img" aria-label={`${count} of 3`} className="flex items-center gap-1.5">
                {[1, 2, 3].map((i) => <span key={i} data-death-save={i <= count ? 'marked' : 'empty'} className={cn(PIP, i <= count && on)} />)}
              </span>
            )}
          </span>
        ))}
      </section>
      )}
      {live?.death && <DeathButtons sheet={data} actions={live.death} />}
    </div>
  );

  const renderAbilities = () => data.stats && (
    <div>
      <div className="@container rounded-xl border border-(--sheet-accent)/25 bg-(--sheet-accent-bg) p-3">
        {/* Six columns from where pip and words fit a save button; under 20rem the columns reach 4 px into the card's padding. */}
        <div className={'grid grid-cols-3 gap-x-2 gap-y-6 @max-[20rem]:-mx-1 @max-[20rem]:gap-x-1 @min-[42rem]:grid-cols-6'}>
          {ABILITIES.map(([label, fullName, key]) => {
            const stat = data.stats[key];
            if (!stat) return null;
            const score = sheetAbilityScore(data, key, stat.score);
            const modifier = sheetAbilityModifier(data, key);
            // The modifier, with what items in use make of the score, plus what features add to a check of this ability (a half proficiency, a bonus to all checks).
            const abilityKey = ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(key)];
            const checkWorked = breakdown([{ label: fullName, amount: modifier }, ...checkTerms(data, abilityKey, rolledMods)]);
            const check = `1d20${bonusDice(`check.${abilityKey}`, 'check.all')}${formatModifier(checkWorked.total)}`;
            const save = data.savingThrows?.[key];
            // A form's own proficiency has no proficiency term of the character's in its total, yet it is one.
            // A form replaces the body's scores, and the mind's too where the spell says so.
            const replaced = restsOwn(abilityKey);
            const rolls = !!onRoll && !(replaced && locked);
            const proficient = form ? formView!.saves[abilityKey].proficient : save?.proficient;
            // Worked out from the scores plus the other bonus, as the dice roll
            // it, so a stored total gone stale is not shown.
            const worked = save ? fifthEditionSaveBreakdown(data, key, rolledMods) : null;
            const saveExpr = worked ? `1d20${bonusDice(`save.${abilityKey}`, 'save.all')}${formatModifier(worked.total)}` : '';
            // The pill shows "Save +3" under its ability; a screen reader hears the whole of it.
            const saveName = worked ? `${fullName} Save ${formatModifier(worked.total)}${proficient ? ' (proficient)' : ''}` : '';
            // On the form's page the scores the form gives (all six in a Polymorph, STR, DEX and CON in a Wild Shape) are marked in the palette's teal (`check`):
            // only the symbol, the short name and the score.
            const taken = !!form && (form.mind === 'form' || (BODY_SCORES as readonly string[]).includes(key));
            const ability = (
              <>
                {/* The symbol, 14 px, then the short name on its capitals; the line keeps its 1.2 em. */}
                <b className={cn('flex h-[1.2em] items-center gap-1 text-[13px] font-semibold tracking-[.08em]', taken ? 'text-check-ink' : 'text-(--sheet-accent)')} title={fullName}>
                  <AbilityIcon ability={key} size={14} className="shrink-0" /><span className={CAP}>{label}</span>
                </b>
                <span className={cn('text-lg leading-[1.2] lining-nums tabular-nums', taken ? 'text-check-ink' : 'text-ink')}>{score} <span className={taken ? undefined : 'text-ink-secondary'}>({formatModifier(modifier)})</span></span>
              </>
            );
            const pill = cn('flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[10px] border px-1 text-sm @max-[6.5rem]/save:gap-1 whitespace-nowrap tabular-nums pointer-coarse:min-h-11 pointer-coarse:text-base',
              proficient ? 'border-(--sheet-accent) font-semibold text-ink' : 'border-ink/15 text-ink');
            const saveContent = worked && (
              <>
                <span aria-hidden="true" className={cn(PIP, proficient && 'bg-(--sheet-accent)')} />
                {/* A cube, not the dice mark: its ink is centred on the glyph box, so it sits on the pip's and the words' line. It shows only where the column (the button's width) holds it with 8 px at each side. No saving throw symbol here: the pip and the word say it. */}
                {rolls && <Box aria-hidden="true" className="hidden size-[13px] shrink-0 opacity-55 @min-[7.8rem]/save:block" />}
                <span className={CAP}>Save {formatModifier(worked.total)}</span>
              </>
            );
            return (
              <div key={key} data-taken={form ? (taken ? 'form' : 'own') : undefined} className={cn('@container/save flex min-w-0 flex-col gap-2.5', replaced && OUT_OF_USE,)}>
                {rolls ? (
                  <button type="button" className={cn('flex flex-col items-center gap-0.5 rounded-lg py-1.5', ROLLABLE)}
                    onClick={() => rollTest(check, `${fullName} Check`, { kind: 'check', ability: key })} {...rollTarget(check, `${fullName} Check`, character.gameSystem, withNotes(checkWorked.terms.length > 1 ? breakdownText(checkWorked) : '', { kind: 'check', ability: abilityKey }) || undefined, undefined, workingsOf(checkWorked, { kind: 'check', ability: abilityKey }))}>
                    {ability}
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-0.5 py-1.5">{ability}</div>
                )}
                {worked && (rolls ? (
                  // A button where it rolls, so Enter and Space roll it too.
                  <button type="button" aria-label={saveName} className={cn(pill, ROLLABLE)} onClick={() => rollTest(saveExpr, `${fullName} Save`, { kind: 'save', ability: key })}
                    {...rollTarget(saveExpr, `${fullName} Save`, character.gameSystem, withNotes(breakdownText(worked), { kind: 'save', ability: abilityKey }), undefined, workingsOf(worked, { kind: 'save', ability: abilityKey }, { label: 'Saving throw', amount: 0, kind: 'save' }))}>
                    {saveContent}
                  </button>
                ) : <div role="group" aria-label={saveName} className={pill}>{saveContent}</div>)}
              </div>
            );
          })}
        </div>
      </div>
      {onOwnPage && (
        <Hint className="mt-3 text-center">While you are {withArticle(glued(held.name))}, its <StatWord stat="ac">AC</StatWord>, <StatWord stat="speed">Speed</StatWord>, <StatWord stat="init">Initiative</StatWord>{held.mind === 'form' ? ' and all six abilities' : <>, {abilityWords(BODY_SCORES)}</>} count.{!formView && ' Its page and hit points are at the table.'}</Hint>
      )}
      {/* The beast's page says the reverse: which scores are the form's (marked) and which the character's own (Wild Shape; Polymorph leaves none). */}
      {form && (
        <Hint className="mt-3 text-center">
          {form.mind === 'own'
            ? <>{abilityWords(BODY_SCORES)} (marked) are the {glued(form.name)}&apos;s, {abilityWords(MIND_SCORES)} are {data.characterName || 'the character'}&apos;s own.</>
            : <>All six abilities (marked) are the {glued(form.name)}&apos;s, none are {data.characterName || 'the character'}&apos;s own.</>}
        </Hint>
      )}
    </div>
  );

  /** The skills with their totals worked out as the dice roll them, and the breakdown of each. */
  const skillRows = () => (data.skills
    ? Object.fromEntries(Object.entries(data.skills).map(([key, skill]) => {
      // Each total worked out as the dice roll it: from the scores, plus the skill's other bonus.
      const worked = fifthEditionSkillBreakdown(data, key, rolledMods);
      const ability = FIFTH_EDITION_SKILLS.find((s) => s.key === key)?.ability;
      return [key, { ...skill, bonus: worked.total, dice: bonusDice(`skill.${key}`, ...(ability ? [`check.${ability}` as const] : []), 'check.all'), breakdown: withNotes(breakdownText(worked), { kind: 'check', ability, skill: key }), workings: workingsOf(worked, { kind: 'check', ability, skill: key }, { label: SKILL_NAMES[key] ?? key, amount: 0, kind: 'skill', key }), rest: restOf(ability) }];
    }))
    : null);

  /** The player's own skills. Derived too: the bonus follows the character's ability scores and level rather than being stored and going stale. */
  const ownSkillRows = () => readCustomSkills(data).map((custom) => ({
    name: custom.name,
    proficient: custom.proficient === true,
    expertise: custom.expertise === true,
    bonus: fifthEditionCustomSkillBonus(data, custom, rolledMods),
    dice: bonusDice(`check.${ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(custom.ability)]}`, 'check.all'),
    rest: restOf(ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(custom.ability)]),
  }));

  /** The conditions as parts with their state symbols, and the editor (the pencil in the head opens it: the conditions and the exhaustion level): the value of the Conditions fact. */
  const conditionLines = () => (
    <>
      <ConditionParts conditions={data.conditions ?? []} />
      {live && conditionsOpen && <div className="mt-3"><ConditionsEditor conditions={data.conditions ?? []} exhaustion={exhaustionLevel(data.exhaustionLevel)} live={live} /></div>}
    </>
  );
  /** The exhaustion level with its symbol: "0" muted; from 1 the level, with the six cumulative levels in force under it (SRD 5.1, "Exhaustion": every level up to this one applies). */
  const exhaustionFact = () => {
    const level = exhaustionLevel(data.exhaustionLevel);
    return (
      <Fact label="Exhaustion" icon={exhaustionIcon()}>
        <ExhaustionValue level={level} />
        {level > 0 && (
          <ol className="mt-3 list-decimal space-y-0.5 pl-6 text-sm text-danger-ink marker:text-ink-secondary">
            {exhaustionEffects(data.exhaustionLevel).map((effect) => <li key={effect}>{effect}</li>)}
          </ol>
        )}
      </Fact>
    );
  };
  /** The section's one action, at the right of its header. */
  const conditionsEdit = live && <HeadButton icon={conditionsOpen ? Check : Pencil} label={conditionsOpen ? 'Done' : 'Edit'} aria-expanded={conditionsOpen} onClick={() => setConditionsOpen(!conditionsOpen)} />;
  const activeEffects = () => (
    <SpellSymbols campaignId={character.campaignId ?? null} data={data}>
      {(symbolOf) => <ActiveEffects effects={data.activeEffects ?? []} live={live} applied={tableEffects} characterId={character.id} spellcasting={data.spellcasting} prepares={fifthEditionPreparedMax(data, rollRules?.edition).prepares} symbolOf={symbolOf} />}
    </SpellSymbols>
  );

  // ── Overview ──
  const renderOverviewTab = () => {
    const proficiencies = readProficiencyGroups(data);
    const features = collectSheetFeatures(data);
    // A feature's bonus to the passive score alone (`passive.<skill>`) is a term of its own.
    const passive = (skill: string, bonus = 0) => fifthEditionPassiveBreakdown(data, skill, bonus, tableMods, rollRules);
    const perception = passive('perception', data.passivePerceptionBonus ?? 0);
    const darkvision = data.darkvisionFeet ?? 0;
    const skills = skillRows();
    const customSkills = ownSkillRows();
    const proficientSkills = [
      ...Object.keys(SKILL_NAMES).filter((key) => skills?.[key]?.proficient || skills?.[key]?.expertise).map((key) => `${SKILL_NAMES[key]} ${formatModifier(skills![key].bonus)}`),
      ...customSkills.filter((c) => c.proficient || c.expertise).map((c) => `${c.name} ${formatModifier(c.bonus)}`),
    ];
    const senses: Sense[] = [
      ...(darkvision > 0 ? [{ label: 'Darkvision', value: `${darkvision} ft.`, distance: true }] : []),
      { label: 'Passive Perception', value: `${perception.total}`, skill: 'perception', title: breakdownText(perception, 'score') },
      ...(skills?.insight ? [{ label: 'Passive Insight', value: `${passive('insight').total}`, skill: 'insight' }] : []),
      ...(skills?.investigation ? [{ label: 'Passive Investigation', value: `${passive('investigation').total}`, skill: 'investigation' }] : []),
    ];

    return (
      <div className="grid gap-x-7 gap-y-(--sheet-gap) @min-[56rem]:grid-cols-2 @min-[56rem]:items-start">
        <div className={SHEET_COLUMN}>
          {skills && (
            <section className="sheet-ends-in-skills">
              <SheetHead icon={Target}>All skills</SheetHead>
              <SkillsList skills={skills} customSkills={customSkills} onRoll={onRoll ? rollCheck : undefined} />
            </section>
          )}
          <EquipmentPlaces note={onOwnPage ? `Worn and held items are out of use until you revert from ${held.name}.` : undefined} inventory={data.inventory} campaignId={character.campaignId ?? null} attacks={data.attacks} proficiencies={proficiencies} attunementMax={fifthEditionAttunementMax(data, tableMods)} live={live} />
          <InventoryList inventory={data.inventory} currency={data.currency} strengthScore={data.stats?.strength?.score === undefined ? undefined : strengthScore} showWeight={trackEncumbrance} coinWeight={tableRules.coinWeight}
            carrySizesLarger={statTerms(['carry'], tableMods, data).reduce((n, t) => n + Math.max(0, t.amount), 0)} attunementMax={fifthEditionAttunementMax(data, tableMods)} campaignId={character.campaignId ?? null}
            characterId={character.id} attacks={data.attacks} proficiencies={proficiencies} onRollAttack={onRoll && !locked ? rollItemAttack : undefined} live={live} weaponMarks={weaponMarksOf(data)} restsWhileWorn={onOwnPage} />
        </div>

        <div className={SHEET_COLUMN}>
          <SheetAttacksList data={data} campaignId={character.campaignId ?? null} attacks={data.attacks ?? []} inventory={data.inventory} onRollAttack={onRoll ? rollAttack : undefined} onRollDamage={onRoll ? handleRoll : undefined}
            opened={{ keys: openAttacks, toggle: toggleAttack }} picks={riderPicks} critFor={critFor} killFor={killFor} hitFor={hitFor} applied={rolledEffects} heldBack={heldBack} hints={leftOut({ kind: 'attack' })} characterId={character.id}
            casting={live && hasSpellcasting(data) ? { live, campaignId: character.campaignId ?? null, edition: rollRules?.edition, outOfUse: castOutOfUse } : undefined}
            live={live}
            outOfUse={onOwnPage ? { note: outOfUse(`Your own attacks are out of use until you revert from ${held.name}.`), off: locked } : undefined} />
          <FeaturesSection subtitle={pickerSubtitle(data.characterName ?? '', data)} groups={groupFeatures(data, features, originLibrary)} campaignId={character.campaignId ?? null} foretoldValues={foretoldRolls(data)} foretold={foretold} onSetUses={onSetFeatureUses} pools={sheetPools(data)} gifts={grantOptions(data)} poolActions={live?.featurePools} spellcasting={data.spellcasting} choices={sheetChoices} onEdit={onEdit} />
          <section>
            {/* The section's one action sits in its header, at the right. */}
            <SheetHead icon={Eye} end={conditionsEdit}>Proficiencies &amp; senses</SheetHead>
            <FactList>
              {/* All skills stands on this page and says the same. */}
              {!skills && proficientSkills.length > 0 && <Fact label="Skills" icon={<Target aria-hidden="true" className={FACT_ICON} />}>{proficientSkills.join(', ')}</Fact>}
              <Fact label="Senses" icon={<Eye aria-hidden="true" className={FACT_ICON} />} parts>
                <SenseParts senses={senses} />
              </Fact>
              {proficiencies.languages.trim() && <Fact label="Languages" icon={<ElementIcon name="languages" size={14} className={FACT_ICON} />}>{proficiencies.languages}</Fact>}
              {(proficiencies.armor.trim() || proficiencies.weapons.trim()) && (
                <>
                  <Fact label="Armor" icon={<ItemKindIcon kind="armor" className={FACT_ICON} />}>{proficiencies.armor.trim() || <NoFact />}</Fact>
                  <Fact label="Weapons" icon={<ItemKindIcon kind="weapon" className={FACT_ICON} />}>{proficiencies.weapons.trim() || <NoFact />}</Fact>
                </>
              )}
              {proficiencies.tools.trim() && <Fact label="Tools" icon={<ItemKindIcon kind="tool" className={FACT_ICON} />}>{proficiencies.tools}</Fact>}
              <Fact label="Conditions" icon={<ItemKindIcon kind="condition" className={FACT_ICON} />} parts>{conditionLines()}</Fact>
              {exhaustionFact()}
            </FactList>
          </section>
          {activeEffects()}
        </div>
      </div>
    );
  };

  // ── Spells ──
  // A character who casts, or whose features give a spell without a slot (a Tiefling fighter's Infernal Legacy).
  const innateCount = innateEntries(data).length;
  const showsSpells = hasSpellcasting(data) || innateCount > 0;
  const renderSpellsTab = () => (
    // `data.spellcasting` is an object on every sheet, including a barbarian's;
    // what decides is whether the character actually casts: an ability named,
    // or any cantrip, slot or spell recorded.
    showsSpells ? (
      <SpellcastingBlock mods={rolledMods} outOfUse={castOutOfUse} spellcasting={data.spellcasting ?? {}} character={data} campaignId={character.campaignId ?? null} live={live} edition={rollRules?.edition} onRollAttack={onRoll ? rollSpellAttack : undefined} onRollDamage={onRoll ? handleRoll : undefined} />
    ) : (
      <p className="py-8 text-center text-ink-muted">This character is not a spellcaster.</p>
    )
  );

  // ── The form's page: its stat block, with the sheet's own hit points, abilities, skills and attacks in it ──
  const renderFormPage = (held: NonNullable<typeof form>, view: SheetForm) => {
    // The view's Armor Class already counts the effects that stay on a form (services/transform.ts formViewOf): nothing is added here.
    const block = formStatBlock(view);
    const isAttack = (name: string) => view.attacks.some((a) => sameAttack(a.name, name));
    // All eighteen, as on the own sheet. A proficiency of the creature's own has no term of the character's in its total, yet it is one.
    const skills = Object.fromEntries(Object.entries(skillRows() ?? {}).map(([key, skill]) => [key, { ...skill, proficient: view.skills[key]?.proficient ?? skill.proficient }]));
    return (
      <FifthEditionStatBlock tokenName={held.name} statBlock={{ ...block, actions: block.actions?.filter((a) => !isAttack(a.name)) }} sheet={{
        hitPoints: renderTiles(),
        abilities: renderAbilities(),
        skills: <SkillsList skills={skills} customSkills={ownSkillRows()} onRoll={onRoll ? rollCheck : undefined} />,
        initiative: formatModifier(fifthEditionInitiativeBreakdown(data, rolledMods).total),
        concentration: data.concentration && <ConcentrationTile held={data.concentration} live={live} />,
        actions: (actions, reactions) => (
          <SheetAttacksList form={{ actions, reactions }} opened={{ keys: openAttacks, toggle: toggleAttack }} picks={riderPicks} data={{ ...data, inventory: [] }} campaignId={character.campaignId ?? null} attacks={view.attacks} onRollAttack={onRoll ? rollAttack : undefined} onRollDamage={onRoll ? handleRoll : undefined}
            critFor={critFor} killFor={killFor} hitFor={hitFor} applied={rolledEffects} heldBack={heldBack} hints={leftOut({ kind: 'attack' })} characterId={character.id} />
        ),
        standard: <StandardActionsSection characterId={character.id} />,
        // They stay on the character in a form: the Overview's own blocks, in its order (Conditions, then Active Effects).
        state: (
          <>
            <section>
              <SheetHead icon={<ItemKindIcon kind="condition" size={20} />} end={conditionsEdit}>Conditions</SheetHead>
              <FactList>
                {/* Under the head of the same name: no label or symbol of its own. */}
                <Fact label="Conditions" bare parts>{conditionLines()}</Fact>
                {exhaustionFact()}
              </FactList>
            </section>
            {activeEffects()}
          </>
        ),
        onTurnList: fighting,
      }} />
    );
  };

  // ── Notes: the biography and further features, behind the header's Notes ──
  const renderNotes = () => {
    const appearance = data.appearance ?? {};
    const looks = (['age', 'height', 'weight', 'eyes', 'skin', 'hair'] as const).filter((key) => appearance[key] != null && `${appearance[key]}`.trim());
    const personality = (['traits', 'ideals', 'bonds', 'flaws'] as const).filter((key) => data.personality?.[key]?.trim());
    const allies = data.alliesAndOrganizations;
    const parts: Array<[string, React.ReactNode]> = [];
    if (looks.length) parts.push(['Appearance', <p className={SHEET_LINE}>{looks.map((key) => `${key[0].toUpperCase()}${key.slice(1)} ${appearance[key]}`).join(' · ')}</p>]);
    if (personality.length) parts.push(['Personality', personality.map((key) => <p key={key} className={SHEET_LINE}><span className={LINE_LABEL}>{key[0].toUpperCase() + key.slice(1)}</span> {data.personality![key]}</p>)]);
    if (data.backstory?.trim()) parts.push(['Backstory', <p className={cn(SHEET_LINE, 'whitespace-pre-wrap')}>{data.backstory}</p>]);
    if (allies?.name?.trim() || allies?.description?.trim()) parts.push(['Allies & organizations', <p className={cn(SHEET_LINE, 'whitespace-pre-wrap')}>{allies.name && <span className={ENTRY_NAME}>{allies.name}. </span>}{allies.description}</p>]);
    if (data.treasure?.trim()) parts.push(['Treasure', <p className={cn(SHEET_LINE, 'whitespace-pre-wrap')}>{data.treasure}</p>]);
    if (data.additionalFeaturesAndTraits?.trim()) parts.push(['Additional features & traits', <p className={cn(SHEET_LINE, 'whitespace-pre-wrap')}>{data.additionalFeaturesAndTraits}</p>]);
    return (
      <section id={notesId} aria-label="Notes" className="rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) p-4">
        <SheetHead icon={NotebookPen} end={<HeadButton icon={X} label="Close" onClick={() => setNotesOpen(false)} />}>Notes</SheetHead>
        {parts.length === 0 ? (
          <p className="text-ink-muted">No biography yet{onEdit ? '. Use Edit to write one.' : ''}</p>
        ) : (
          <div className="grid gap-4 @min-[40rem]:grid-cols-2">
            {parts.map(([title, body]) => (
              <div key={title}>
                <BlockHeader as="h4" tone="sub">{title}</BlockHeader>
                {body}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  const counts = spellCounts(data.spellcasting);
  const tabs: SheetTab<TabId>[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'spells', label: 'Spells', badge: showsSpells ? String(counts.spells + innateCount) : undefined },
  ];
  // Only these two; anything else held (an older sheet's tab) shows the Overview.
  const shownTab: TabId = tabs.some((tab) => tab.id === activeTab) ? activeTab : 'overview';

  return (
    <div data-sheet-root className="grid gap-4 lining-nums" style={sheetAccentVariables(data.themeColor)} {...rollRoot}>
      {held && formView && (
        /* Over the head, so it stands still as the page changes; equal halves, a long name in two lines on a phone. */
        <ChoiceSegments wraps hideLabel label="Sheet shown" value={form ? 'form' : 'own'} options={[['form', held.name], ['own', data.characterName || character.name]]}
          onChange={(page) => { setOwnShownIn(page === 'own' ? heldKey : null); setHpOpen(false); }} />
      )}
      {renderHeader()}
      {notesOpen && <div className="@container">{renderNotes()}</div>}
      {form && formView ? renderFormPage(form, formView) : <>
      {renderTiles()}
      {renderAbilities()}
      {renderDeathSaves()}
      {/* The tabs, and under them on a row of its own the slots strip: chips, the same structure at every width. The Spells tab shows and spends the slots at its level heads instead. */}
      {/* 24 px of ink from the tab row to what is under it: the strip's own top air, or (no strip) the grid's 16 and 12 more: the first head's 20 px symbol rises 4 px over its box. */}
      <div className={cn('@container', !(shownTab !== 'spells' && hasSpellcasting(data) && data.spellcasting) && 'mb-3')}>
        <SheetTabs id={sheetTabsId} tabs={tabs} active={shownTab} onSelect={setActiveTab} variant="sheet" />
        {shownTab !== 'spells' && hasSpellcasting(data) && data.spellcasting && <SpellSlotStrip spellcasting={data.spellcasting} live={live} />}
      </div>
      {/* The container the open tab lays out against (`@min-[…]:`). Not the
          root's: a container holds position: fixed descendants, and the roll
          menu is one. */}
      <div data-sheet-body className="@container" {...sheetTabPanel(sheetTabsId, shownTab)}>
        {shownTab === 'spells' ? renderSpellsTab() : renderOverviewTab()}
      </div>
      </>}

      {/* What the last tap asks next (Heal n, the CON save): at the bottom of the screen wherever the sheet is scrolled to, not at the top out of sight. */}
      {(live?.pendingHeal || live?.concentrationCheck || live?.deathSave?.due || live?.deathSave?.pending) && (
        <div data-sheet-notices className="@container sticky bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 grid gap-2">
          {live.deathSave && (live.deathSave.due || live.deathSave.pending) && <DeathSaveHint name={character.name} deathSave={live.deathSave} />}
          {live.pendingHeal && <HealHint heal={live.pendingHeal} live={live} />}
          {live.concentrationCheck && <ConcentrationHint check={live.concentrationCheck} live={live} holding={!!data.concentration} />}
        </div>
      )}

      {/* Advantage / Disadvantage, on a right-click or a press and hold of any d20 test */}
      {rollMenu}
    </div>
  );
};
