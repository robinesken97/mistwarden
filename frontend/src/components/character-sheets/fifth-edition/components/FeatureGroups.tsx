// Added for Mistwarden on 2026-12-12.
/**
 * Features & Traits, grouped by origin (utils/featureGroups.ts), as the
 * approved mock draws it (features-section, round 7b): the section's card
 * title in the heading face with the pen at its right; one header per origin
 * (16 px semibold, a hairline under it) with a ghost button naming the kind
 * that opens the origin's description, or a plain note where there is no
 * library entry; then one library row per feature: a 40 px grey ring
 * with its symbol, the name over the level it was gained
 * at, and two fixed slots, the uses pill (a button: a tap spends one, a long
 * press gives one back) and the chevron. A row without uses lets its text
 * run on into the empty uses slot, so the chevrons stay in one column. The
 * whole row opens to the feature's text in the text column and one line of
 * chips (when the uses come back), and its foretold d20s; a feature with
 * nothing to open (a name typed by hand) has no chevron.
 */

import { useOriginWords } from '@/hooks/useOriginWords';
import { useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Award, ChevronDown, ChevronRight, Feather } from 'lucide-react';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Block, BlockHeader, BlockStack } from '@/components/ui/Block';
import Tooltip from '@/components/ui/Tooltip';
import OptionIcon, { choiceDisc, optionIcon, OriginGlyph, SymbolGlyph } from '@/components/campaign/OptionIcon';
import { useOriginSymbol } from '@/hooks/useOriginSymbol';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { CHOICE_RING } from '@/utils/optionIcons';
import { StaticLibraryRow, type RowSlot } from '@/components/campaign/LibraryRow';
import Button from '@/components/ui/Button';
import type { SheetChoices } from '@/hooks/useCharacterChoices';
import { mappingName, type ChoiceLearnView, type ChoiceView } from '@/utils/rules/effects';
import { cn } from '@/utils/cn';
import { usesNotBegun, type FeatureEntry, type FeatureUses } from '@/utils/featureEntries';
import { kindWord } from '@/utils/featureGroups';
import type { FeatureGroup, OriginKind } from '@/utils/featureGroups';
import { CREATED_SLOT_COST, type GrantOption, type PoolView } from '@/utils/featureBlocks';
import { remainingSlots, type SlotPool } from '@/utils/sheetMechanics';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { Select } from '@/components/ui/Select';
import RuleText from '@/components/ui/RuleText';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { baseFeatureName } from '@/utils/rules/effects/srdFeatures';
import { SORCERY_POINTS } from '@/utils/rules/effects';
import type { FeaturePoolActions } from '@/components/character/useFeaturePools';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import { optionSymbol, type DiscSymbol } from '@/utils/optionIcons';
import { parseFeaturePointer } from '@/utils/levelUp';
import { CAP, SHEET_FIELD, SHEET_ROWS } from '../sheetStyle';
import { wholeNumber } from './LivePanels';
import GiveDie from './GiveDie';
import { FormPicker } from './FormPicker';
import { SheetHead } from './SheetHead';
import HeadButton from './HeadButton';
import { RechargeTag } from './FeatureUses';
import { ForetoldRolls, type SheetForetold } from './ForetoldRolls';
import { GROUP_NOTE, OriginLink, PointerText } from './FeaturePointer';
import { ChoicePicker, LearnPicker } from './ChoicePicker';
import { useLibraryReadable } from './LibraryLink';

/** The kind whose symbol a group's head shows before its name; a feature typed by hand has no group to picture. */
const HEAD_SYMBOL = { Class: 'class', Subclass: 'class', Species: 'species', Background: 'background', Feat: 'feat' } as const;
/** The two trailing slots in px: the uses pill (as wide as "99/99"), the chevron (its touch area is the whole row). */
const USES_SLOT = 56;
const CHEVRON_SLOT = 32;
/** The one slot of Choose, Give and Slots: "Choose" at 16 px semibold is 58 px with 8 px of air at each side; wider, "Inspiration" beside it and the pool breaks inside the word at 360 px. */
const CHOOSE_SLOT = 76;
/** How long a press on the uses pill gives a use back instead of spending one. */
const LONG_PRESS_MS = 500;
/** The opened row's body (a BlockStack: its parts 24 px apart, the three-tier rhythm; was 16 in the mock's open panel): in the text column (40 px ring + 12 px gap), 10 px above the next row, as a row's own padding; 14/20 ink (a note's Markdown is brand-coloured elsewhere). */
/** Library and Markdown text (.prose-notes, brand-coloured 1.55 elsewhere) as 14/20 ink. */
const PROSE_INK = '[&_.prose-notes]:text-ink! [&_.prose-notes]:leading-5!';
const BODY = `mb-2.5 ml-13 text-sm leading-5 text-ink ${PROSE_INK}`;

/** The ring of a group's rows: a smite's sword, else a class's own symbol (a subclass shows its class's), else the origin's line icon. */
function FeatureSymbol({ group, name, campaignId }: { group: FeatureGroup; name: string; campaignId: string | null }) {
  const origin = useOriginSymbol(campaignId);
  const ring = CHOICE_RING;
  const smite = smiteIcon(name);
  if (smite) return <SymbolDisc icon={smite} ring={ring} className="size-10" />;
  if (group.kind === 'Class' || group.kind === 'Subclass') {
    const picture = classPicture({ name: group.kind === 'Class' ? group.name : group.ofClass ?? '' });
    return picture ? <SymbolDisc src={picture} ring={ring} className="size-10" /> : <OptionIcon kind="class" name={group.name} ring={ring} />;
  }
  if (group.kind === 'Species') return <OptionIcon kind="species" name={group.name} ring={ring} picture={origin('species', group.name).src} />;
  if (group.kind === 'Background') return <OptionIcon kind="background" name={group.name} ring={ring} />;
  if (group.kind === 'Feat') return <OptionIcon kind="feat" name={name} ring={ring} picture={origin('feat', name).src} />;
  return <OptionIcon kind="feat" name={group.name} ring={ring} icon={Feather} />;
}

/** The same symbol for a dialog's title tile. */
function titleSymbol({ kind, name, ofClass }: FeatureGroup): ReactElement {
  const picture = kind === 'Class' || kind === 'Subclass' ? classPicture({ name: kind === 'Class' ? name : ofClass ?? '' }) : undefined;
  if (picture) return <SymbolGlyph src={picture} />;
  const Icon = kind === 'Other' ? Feather : optionIcon(HEAD_SYMBOL[kind], name);
  return <Icon className="size-5" strokeWidth={1.8} />;
}

/** 13 px, 16 px on a touch screen (control text); "99/99" still fits the 56 px slot. */
const PILL = 'relative inline-grid h-7 w-14 place-items-center rounded-full border text-[13px] pointer-coarse:text-base font-semibold lining-nums tabular-nums';
const PILL_LEFT = 'border-transparent bg-fill text-ink';
const PILL_SPENT = 'border-ink/12 text-ink-muted';

/**
 * The uses left of the most, "1/1", in the row's uses slot. For whoever may change them it is the button: a tap spends one,
 * a long press (or Backspace) gives one back; at "0/1" a tap does nothing, a long press still works. Its touch area is 44 px high.
 */
function UsesPill({ name, uses, onSet, unit = 'use' }: { name: string; uses: FeatureUses; onSet?: (used: number) => void; unit?: 'use' | 'point' }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const left = uses.max - uses.used;
  const text = `${left}/${uses.max}`;
  const look = cn(PILL, left === 0 ? PILL_SPENT : PILL_LEFT);
  if (!onSet) return <span className={look} role="img" aria-label={`${name}: ${left} of ${uses.max} ${unit}s left`}><span className={CAP}>{text}</span></span>;
  const giveBack = () => { if (uses.used > 0) onSet(uses.used - 1); };
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  return (
    <Tooltip content={`Press to spend a ${unit}.\nHold to get one back.`}>
      <button type="button" aria-disabled={left === 0 || undefined} aria-label={`Spend a ${unit} of ${name}, ${left} of ${uses.max} left`} aria-keyshortcuts="Backspace"
        className={cn(look, 'z-10 cursor-pointer touch-manipulation select-none [-webkit-touch-callout:none] after:absolute after:inset-x-0 after:-inset-y-2 after:content-[\'\'] hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)')}
        onPointerDown={() => { held.current = false; stop(); timer.current = setTimeout(() => { held.current = true; giveBack(); }, LONG_PRESS_MS); }}
        onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); giveBack(); } }}
        onClick={() => {
          // The click that ends a long press has given one back already.
          if (held.current) { held.current = false; return; }
          if (left > 0) onSet(uses.used + 1);
        }}>
        <span className={CAP}>{text}</span>
      </button>
    </Tooltip>
  );
}

/** A pool spent in any amount (Lay on Hands, Preserve Life: five per level); the others (ki, sorcery points) go one at a time. */
export const spentByAmount = ({ name, pool }: FeatureEntry) => baseFeatureName(name) === 'lay on hands'
  || (typeof pool?.max === 'object' && 'times' in pool.max && (pool.max.times ?? 1) > 1);

const SORCERY = SORCERY_POINTS.map(baseFeatureName);
export const isSorcery = (name: string) => SORCERY.includes(baseFeatureName(name));

/** The amount field of a pool spent in any amount, in the opened row: the hit point editor's field and buttons. */
export function PoolAmount({ view, actions }: { view: PoolView; actions: FeaturePoolActions }) {
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const go = async (sign: 1 | -1) => {
    if (saving) return;
    const n = wholeNumber(amount);
    if (n === null || n < 1) { setProblem('Enter a whole number, 1 or more.'); return; }
    if (sign < 0 && n > view.remaining) { setProblem(`Only ${view.remaining} left.`); return; }
    setProblem(null);
    setSaving(true);
    // A number that was not taken stays, for the next try.
    if (await actions.shift(view.index, view.name, sign * n, true).finally(() => setSaving(false))) setAmount('');
  };
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Points of ${view.name}`}>
      <input aria-label={`Points to spend or give back, ${view.name}`} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="Points"
        onKeyDown={(e) => { if (e.key === 'Enter') void go(-1); }} className={cn(SHEET_FIELD, 'h-11')} />
      <Button type="button" variant="soft" disabled={saving || view.remaining === 0} onClick={() => void go(-1)}>Spend</Button>
      <Button type="button" variant="soft" disabled={saving || view.remaining >= view.max} onClick={() => void go(1)}>Give back</Button>
      {problem && <span role="alert" className="text-sm text-danger-ink">{problem}</span>}
    </div>
  );
}

type Slots = FifthEditionCharacterData['spellcasting'];

/** Font of Magic at the row of the sorcery points: what they buy, and what a slot gives back. A menu of things to do. */
export function SlotMenu({ view, spellcasting, actions }: { view: PoolView; spellcasting: Slots; actions: FeaturePoolActions }) {
  const sheet = { spellcasting };
  const spent = view.max - view.remaining;
  const points = (n: number) => (n === 1 ? '1 point' : `${n} points`);
  const held = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((l) => (spellcasting?.slots?.[String(l) as '1']?.total ?? 0) > 0);
  // Only the levels this caster has slots of; a sheet with none entered cannot say, and shows them all.
  const levels = CREATED_SLOT_COST.map((_, i) => i + 1).filter((l) => held.length === 0 || held.includes(l));
  const pact = spellcasting?.pactSlots?.total ? spellcasting.pactSlots : undefined;
  /** What a row costs or gives, for the menu's value column. */
  const worth = (value: string) => {
    const [what, slot] = value.split(':');
    return what === 'create' ? points(CREATED_SLOT_COST[Number(slot) - 1]) : `+${points(slot === 'pact' ? pact!.level : Number(slot))}`;
  };
  const turn = (slot: SlotPool, word: string) => (
    <option key={slot} value={`turn:${slot}`} disabled={spent === 0 || remainingSlots(sheet, slot) === 0}>{word}</option>
  );
  return (
    <Select aria-label="Sorcery points and spell slots" display="Slots" className="-my-2 w-full gap-1! pl-1.5! pr-0.5! text-center!" value="" menuLook={{ compact: true, subGap: 16 }}
      optionValue={(value) => <span className={CAP}>{worth(value)}</span>}
      onChange={() => undefined}
      onPick={(value) => {
        const [what, slot] = value.split(':') as ['create' | 'turn', string];
        actions.convert(view.index, view.name, what, slot === 'pact' ? 'pact' : Number(slot));
      }}>
      <optgroup label="Create a slot">
        {levels.map((l) => (
          <option key={l} value={`create:${l}`}
            disabled={view.remaining < CREATED_SLOT_COST[l - 1] || (spellcasting?.slots?.[String(l) as '1']?.total ?? 0) >= SPELL_SLOTS_MAX}>Level {l} slot</option>
        ))}
      </optgroup>
      {(held.length > 0 || pact) && (
        <optgroup label="Turn a slot into points">
          {held.map((l) => turn(l, `Level ${l} slot`))}
          {pact && turn('pact', 'Pact slot')}
        </optgroup>
      )}
    </Select>
  );
}

interface RowProps {
  subtitle?: string | readonly string[];
  feature: FeatureEntry;
  index: number;
  group: FeatureGroup;
  campaignId: string | null;
  foretoldValues: number[];
  foretold?: SheetForetold;
  onSetUses?: (index: number, name: string, used: number) => void;
  /** This feature's pool, shown in place of its uses: one counter (ki). */
  pool?: PoolView;
  /** What this feature gives, with "Give" (its die now). */
  gift?: GrantOption;
  poolActions?: FeaturePoolActions;
  /** A second row of the common sorcery points: the first one counts them. */
  pooledAbove?: boolean;
  /** The sheet's spell slots, for the sorcery points' slot menu. */
  spellcasting?: Slots;
  /** The choice this feature offers (a Fighting Style, the Invocations), with its Choose button. */
  choice?: ChoiceView;
  /** The spells this feature, a picked option, lets the character pick (Pact of the Tome's cantrips), with its Choose button. */
  learning?: FeatureLearning;
  /** The row is a picked option with a symbol of its own (an invocation, a fighting style): the ring shows it in place of the class's. */
  symbol?: DiscSymbol;
  onChoose?: (feature: string, option?: string) => void;
}

/** A picked option whose mapping lets the character pick spells: the choice it is a pick of, its id, and the server's count of them. */
export interface FeatureLearning { choice: ChoiceView; option: string; name: string; learn: ChoiceLearnView }

/** "1 of 2 chosen": the line 2 part of a feature that offers a choice, or of the spells a picked option lets the character pick. */
const chosenPart = (c: ChoiceView) => `${c.picked.length} of ${c.count} chosen`;
const learnedPart = (l: ChoiceLearnView) => `${l.spells.length} of ${l.count} chosen`;

/** The Choose button of a choice that has picks to make; Change where all are made (a pick can be taken back). The soft button of the sheet's other row slots (Active Effects' End and Dispel): the row grows around its 44 px frame (rules §2). */
function ChooseButton({ name, open, onClick }: { name: string; open: boolean; onClick: () => void }) {
  const word = open ? 'Choose' : 'Change';
  return <Button type="button" variant="soft" className="w-full px-0!" aria-label={`${word} ${name}`} onClick={onClick}>{word}</Button>;
}
const choiceButton = (c: ChoiceView, onChoose: (feature: string) => void) => <ChooseButton name={c.name} open={c.open > 0} onClick={() => onChoose(c.feature)} />;

function FeatureRow({ feature, index, group, campaignId, foretoldValues, foretold, onSetUses, pool, gift, poolActions, pooledAbove, spellcasting, choice, learning, symbol, onChoose, subtitle }: RowProps) {
  const [open, setOpen] = useState(false);
  const [giving, setGiving] = useState(false);
  const [shaping, setShaping] = useState(false);
  const panelId = useId();
  const pointer = parseFeaturePointer(feature.description);
  // A pool of 0 (ki at 1st level) is not there yet.
  const points = pool && pool.max > 0 ? pool : undefined;
  const amount = !!points && spentByAmount(feature);
  const recharge = points?.recharge ?? feature.uses?.recharge;
  const recharges = !!recharge && recharge !== 'none';
  // Only what the body would show: a feature with uses that never come back and no text has nothing to open.
  const expandable = !!(feature.description || recharges || feature.foretold || (amount && poolActions));
  const held = Math.min(foretoldValues.length, feature.foretold?.count ?? 0);
  // "100/100" needs the wider pill.
  const wide = !!points && points.max >= 100;
  const count = points && cn(PILL, wide && 'w-16', points.remaining === 0 ? PILL_SPENT : PILL_LEFT);
  const counted = points && `${points.remaining}/${points.max}`;
  const pill: ReactNode = pooledAbove ? null : points
    ? !amount
      ? <UsesPill name={feature.name} unit="point" uses={{ max: points.max, used: points.max - points.remaining, recharge: points.recharge }}
        onSet={poolActions && ((used) => void poolActions.shift(index, feature.name, points.max - points.remaining - used))} />
      : poolActions
        ? <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={`${feature.name}: ${points.remaining} of ${points.max} points left, spend or give back`} onClick={() => setOpen(!open)}
          className={cn(count, 'z-10 cursor-pointer after:absolute after:inset-x-0 after:-inset-y-2 after:content-[\'\'] hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)')}><span className={CAP}>{counted}</span></button>
        : <span className={count} role="img" aria-label={`${feature.name}: ${points.remaining} of ${points.max} points left`}><span className={CAP}>{counted}</span></span>
    : feature.uses
    ? <UsesPill name={feature.name} uses={feature.uses} onSet={onSetUses ? (used) => onSetUses(index, feature.name, used) : undefined} />
    : feature.foretold
      ? <span className={cn(PILL, held === 0 ? PILL_SPENT : PILL_LEFT)} role="img" aria-label={`${feature.name}: ${held} of ${feature.foretold.count} foretold d20s held`}><span className={CAP}>{held}/{feature.foretold.count}</span></span>
      : null;
  const chevron = expandable ? (
    // The chevron is the row's button; its touch area is the whole row, not the opened body (the uses pill sits above it). A ghost
    // control: its 44 px box gives 8 px back above and below (as a ghost select's), so it never sets the row's height (rules §2).
    <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={feature.name} onClick={() => setOpen(!open)}
      className={cn('-my-2 grid h-11 w-8 place-items-center rounded-[10px] after:absolute after:inset-0 after:content-[\'\'] focus-visible:outline-2 focus-visible:outline-(--sheet-accent)', open ? 'text-ink' : 'text-ink-muted')}>
      {open ? <ChevronDown className="size-5" aria-hidden="true" /> : <ChevronRight className="size-5" aria-hidden="true" />}
    </button>
  ) : <span aria-hidden="true" className="-my-2 h-11 w-8" />;
  // A row without a pill gives its slot to the text; the chevron slot stays, empty (but as tall, so every row is) for a row with nothing to open.
  // Given from the chooser's slot; no uses left stops it.
  const give = feature.grant && !usesNotBegun(feature) ? poolActions?.give : undefined;
  const spent = !!give && !!feature.uses && feature.uses.used >= feature.uses.max;
  // Wild Shape takes a form from the same slot: off without a use, in a form, or while one starts.
  const shape = mappingName(feature.name) === 'wild shape' ? poolActions?.shape : undefined;
  const noShape = shape?.held ? 'In a form' : shape && !shape.unlimited && feature.uses && feature.uses.used >= feature.uses.max ? 'No uses left' : undefined;
  const giver = give
    ? { node: <Button type="button" variant="soft" className="-my-2 w-full px-0!" disabled={spent} aria-label={`Give ${feature.name}`} onClick={() => setGiving(true)}>Give</Button>, part: spent ? 'No uses left' : undefined }
    : shape && { node: <Button type="button" variant="soft" className="-my-2 w-full px-0!" disabled={!!noShape || shape.busy} aria-label={`Use ${feature.name}`} onClick={() => setShaping(true)}>Use</Button>, part: noShape };
  // Font of Magic sits where the sorcery points are counted.
  const slotMenu = points && poolActions && !pooledAbove && isSorcery(feature.name)
    ? { node: <SlotMenu view={points} spellcasting={spellcasting} actions={poolActions} />, part: undefined } : undefined;
  const chooser = slotMenu ?? (!onChoose ? giver
    : choice ? { node: choiceButton(choice, onChoose), part: chosenPart(choice) }
      : learning ? { node: <ChooseButton name={learning.name} open={learning.learn.open > 0} onClick={() => onChoose(learning.choice.feature, learning.option)} />, part: learnedPart(learning.learn) } : giver);
  const slots: RowSlot[] = [
    // Above the chevron, whose touch area is the whole row.
    ...(chooser ? [{ width: CHOOSE_SLOT, node: <span className="relative z-10 block w-full">{chooser.node}</span> }] : []),
    ...(pill ? [{ width: wide ? USES_SLOT + 8 : USES_SLOT, node: pill }] : []),
    { width: CHEVRON_SLOT, node: chevron },
  ];
  // Under the amount's field and over the recharge pill the gaps count from the words' ink.
  const descriptionTrim = cn(amount && poolActions && recharges ? '[text-box:trim-both_cap_alphabetic]' : recharges && '[text-box:trim-end_cap_alphabetic]');
  const level = feature.origin?.level;
  const parts = [...(level ? [`Level ${level}`] : []), ...(chooser?.part ? [chooser.part] : []), ...(points?.remaining === 0 && !pooledAbove ? ['No points left'] : [])];
  return (
    <StaticLibraryRow symbol={symbol ? <SymbolDisc {...symbol} className="size-10" /> : <FeatureSymbol group={group} name={feature.name} campaignId={campaignId} />} name={feature.name} parts={parts} slots={slots}
      data-open={open || undefined} className={cn('[&>.library-row-static]:relative', expandable && '[&>.library-row-static]:hover:bg-ink/[.03]', '[[data-open]+&]:border-t-0')}>
      {giving && give && <GiveDie campaignId={give.campaignId} selfId={give.selfId} name={feature.name} die={gift?.die} uses={feature.uses} icon={titleSymbol(group)} onGive={(to) => give.send(index, feature.name, to)} onClose={() => setGiving(false)} />}
      {shaping && shape && <FormPicker title={feature.name} subtitle={subtitle} icon={titleSymbol(group)} shape={shape} onClose={() => setShaping(false)} />}
      {open && (
        <BlockStack id={panelId} className={BODY}>
          {amount && poolActions && <PoolAmount view={points!} actions={poolActions} />}
          {(feature.description || recharges) && <Block>
          {feature.description && <div className={descriptionTrim}>{pointer
            ? <PointerText campaignId={campaignId} library={pointer.library} owner={pointer.owner} feature={feature.name} sentence={feature.description} />
            : feature.uses || feature.foretold ? <div className="prose-notes"><Markdown terms>{feature.description}</Markdown></div> : <p className="whitespace-pre-wrap"><RuleText text={feature.description} /></p>}</div>}
          {recharges && <div className="flex flex-wrap items-center gap-2"><RechargeTag recharge={recharge!} /></div>}
          </Block>}
          {feature.foretold && (
            <div><ForetoldRolls name={feature.name} values={foretoldValues} actions={foretold} /></div>
          )}
        </BlockStack>
      )}
    </StaticLibraryRow>
  );
}

/** What a group's header says at its right where it has no library chip. */
const NOTE: Partial<Record<OriginKind, string>> = { Feat: 'Feat', Other: 'Typed by hand' };

/**
 * An origin's group head: its symbol, its name and a class's level (the muted count), then the ghost button that opens
 * the origin's description, or a plain note.
 */
function GroupHeader({ group, campaignId }: { group: FeatureGroup; campaignId: string | null }) {
  const words = useOriginWords();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const readable = useLibraryReadable(campaignId);
  const origin = useOriginSymbol(campaignId);
  const symbol = group.kind === 'Other' ? undefined : HEAD_SYMBOL[group.kind];
  // The chip only where there is a library entry this sheet can read; else the kind in plain words.
  const chip = !!group.library && group.kind !== 'Feat' && readable;
  return (
    <>
      <BlockHeader tone="sub" as="h4" className="[--sub-has:var(--row-air)] [overflow-wrap:anywhere]" count={group.level || undefined}
        end={chip
          ? <OriginLink campaignId={campaignId} library={group.library!} owner={group.name} kind={kindWord(group.kind, words)} open={open} onToggle={() => setOpen(!open)} panelId={panelId} />
          : <span className={GROUP_NOTE}>{NOTE[group.kind] ?? kindWord(group.kind, words)}</span>}>
        {symbol ? <OriginGlyph kind={symbol} name={group.kind === 'Subclass' ? group.ofClass ?? '' : group.name} symbol={symbol === 'species' ? origin('species', group.name) : undefined}>{group.name}</OriginGlyph> : group.name}
      </BlockHeader>
      {open && chip && <div id={panelId} className={cn('mt-3 mb-2.5 text-sm leading-5 text-ink', PROSE_INK)}><PointerText campaignId={campaignId} library={group.library!} owner={group.name} sentence={`See ${group.name} in the ${group.library}.`} /></div>}
    </>
  );
}

interface GroupsProps {
  groups: FeatureGroup[];
  campaignId: string | null;
  foretoldValues: number[];
  foretold?: SheetForetold;
  onSetUses?: (index: number, name: string, used: number) => void;
  /** The sheet's pools (utils/featureBlocks sheetPools) and, for the owner and the GM, what changes them. */
  pools?: PoolView[];
  /** The sheet's features that give a die (featureBlocks grantOptions). */
  gifts?: GrantOption[];
  poolActions?: FeaturePoolActions;
  spellcasting?: Slots;
  /** The sheet's choices (hooks/useCharacterChoices), for the owner and the GM: a feature that offers one gets its Choose button. */
  choices?: SheetChoices;
  onChoose?: (feature: string, option?: string) => void;
  /** Under a picker's title: the character's name and classes (LibraryPicker pickerSubtitle). */
  subtitle?: string | readonly string[];
}

/**
 * The choice a feature row offers: the one named as the feature is (its parenthesis and "Fighting Style: " aside), of the class the
 * row's origin names where several share a name (a second class's Fighting Style). A choice with nothing open and nothing picked is no row's.
 */
export function choiceOfFeature(list: readonly ChoiceView[], feature: FeatureEntry): ChoiceView | undefined {
  const same = list.filter((c) => mappingName(c.name) === mappingName(feature.name) && (c.open > 0 || c.picked.length > 0));
  const owner = feature.origin?.owner?.toLowerCase();
  return same.find((c) => c.className === owner) ?? same[0];
}

/**
 * The spells a feature row lets the character pick: the row is a picked option (its base name the option's: "Pact of the Tome")
 * whose mapping has a `learn` the server counts.
 */
export function learningOfFeature(list: readonly ChoiceView[], feature: FeatureEntry): FeatureLearning | undefined {
  const base = mappingName(feature.name);
  for (const choice of list) {
    const pick = choice.picked.find((p) => p.learn && mappingName(p.name) === base);
    if (pick?.learn) return { choice, option: pick.option, name: pick.name, learn: pick.learn };
  }
  return undefined;
}

/**
 * The own symbol of the option a feature row is: the row's base name is a pick's ("Fighting Style: Archery", "Agonizing Blast") of a choice
 * the row is not itself; or the row is the choice of one with its one pick in its name ("Draconic Ancestry (Red)"). Needs the sheet's
 * choices, so a reader without them sees the class's symbol.
 */
export function optionSymbolOfFeature(list: readonly ChoiceView[], feature: FeatureEntry): DiscSymbol | undefined {
  const base = mappingName(feature.name);
  for (const choice of list) {
    if (mappingName(choice.name) === base) continue;
    const pick = choice.picked.find((p) => mappingName(p.name) === base);
    if (pick) return optionSymbol(choice.feature, pick.option);
  }
  const named = /\(([^)]*)\)\s*$/.exec(feature.name)?.[1].trim().toLowerCase();
  const own = named ? choiceOfFeature(list, feature) : undefined;
  return own && own.count === 1 && own.picked.length === 1 && own.picked[0].name.toLowerCase() === named ? optionSymbol(own.feature, own.picked[0].option) : undefined;
}

export function FeatureGroups({ groups, campaignId, foretoldValues, foretold, onSetUses, pools = [], gifts, poolActions, spellcasting, choices, onChoose, subtitle }: GroupsProps) {
  const words = useOriginWords();
  // Font of Magic and Sorcery Points are one pool: the first of them on the sheet counts and pays (rules/effects/dice.ts).
  const [, ...pooledAbove] = pools.filter((p) => isSorcery(p.name)).map((p) => p.index);
  return (
    <div>
      {groups.map((group, i) => (
        <div key={group.key} role="group" aria-label={group.kind === 'Other' ? 'Other features' : group.kind === 'Feat' ? 'Feats' : `${kindWord(group.kind, words)}: ${group.name}`}>
          <GroupHeader group={group} campaignId={campaignId} />
          {/* The last group's list ends the section (SHEET_ROWS gives its last row's air back); the others end at the next group's header. */}
          <ul className={i === groups.length - 1 ? SHEET_ROWS : undefined}>
            {group.items.map(({ feature, index }) => (
              <FeatureRow key={index} feature={feature} index={index} group={group} campaignId={campaignId} foretoldValues={foretoldValues} foretold={foretold} onSetUses={onSetUses}
                pool={pools.find((p) => p.index === index && p.name === feature.name)} gift={gifts?.find((g) => g.index === index)} poolActions={poolActions} pooledAbove={pooledAbove.includes(index)} spellcasting={spellcasting}
                choice={choices && onChoose ? choiceOfFeature(choices.list, feature) : undefined}
                learning={choices && onChoose ? learningOfFeature(choices.list, feature) : undefined}
                symbol={choices ? optionSymbolOfFeature(choices.list, feature) : undefined} onChoose={onChoose} subtitle={subtitle} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * The sheet's Features & Traits section: its card title in the heading face (as "Spells" and "Actions" in the mock), the
 * ghost pen (HeadButton) at the right for whoever may edit, a hairline under it, then the groups.
 */
export function FeaturesSection({ groups, onEdit, choices, subtitle, ...props }: Omit<GroupsProps, 'onChoose'> & { onEdit?: () => void }) {
  // The choice being picked from; with `option`, the spells that picked option lets the character pick.
  const [picking, setPicking] = useState<{ feature: string; option?: string } | null>(null);
  const picked = choices?.list.find((c) => c.feature === picking?.feature);
  const choose = (feature: string, option?: string) => setPicking({ feature, ...(option && { option }) });
  // A choice, with picks to make or made, that no feature row of the sheet carries (the class feature was never listed): its own row under the section's line, so it stays reachable.
  const orphans = useMemo(() => (choices?.list ?? []).filter((c) => (c.open > 0 || c.picked.length > 0) && !groups.some((g) => g.items.some(({ feature }) => choiceOfFeature(choices!.list, feature) === c))), [choices, groups]);
  return (
    <section>
      <SheetHead icon={Award} end={onEdit && <HeadButton label="Edit features and traits" tip="Edit" onClick={onEdit} />}>Features &amp; traits</SheetHead>
      {orphans.length > 0 && (
        <div role="group" aria-label="Choices">
          <BlockHeader tone="sub" as="h4" className="[--sub-has:var(--row-air)]">Choices</BlockHeader>
          <ul>
            {orphans.map((c) => (
              <StaticLibraryRow key={c.feature} symbol={<SymbolDisc {...choiceDisc(c.className, c.feature)} className="size-10" />} name={c.name} parts={[chosenPart(c)]}
                slots={[{ width: CHOOSE_SLOT, node: choiceButton(c, choose) }, { width: CHEVRON_SLOT, node: <span aria-hidden="true" className="-my-2 h-11 w-8" /> }]} />
            ))}
          </ul>
        </div>
      )}
      {groups.length > 0
        ? <FeatureGroups groups={groups} choices={choices} onChoose={choices ? choose : undefined} subtitle={subtitle} {...props} />
        : orphans.length === 0 && <p className="text-ink-muted">None recorded</p>}
      {picked && choices && (picking?.option
        ? <LearnPicker subtitle={subtitle} choice={picked} option={picking.option} campaignId={props.campaignId} change={choices.change} onClose={() => setPicking(null)} />
        : <ChoicePicker subtitle={subtitle} choice={picked} change={choices.change} campaignId={props.campaignId} onClose={() => setPicking(null)} />)}
    </section>
  );
}
