/**
 * The cast flow of one spell, shared by the Spells tab's rows and the Cast
 * rows of a weapon's "Can be added" block (AttacksList): the Cast button and
 * the small window at it (CastPopover): first the menu of slot levels where
 * there is a choice (castMenu), then what still needs an answer (CastQuestions).
 */

import { spellSymbol } from '@/utils/libraryRowContent';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CircleStar, Heart } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import api from '@/services/api';
import ElementIcon from '@/components/ui/ElementIcon';
import TogglePill from '@/components/ui/TogglePill';
import { AutomationHint, Block, BlockStack, Button, DamageTypeIcon, Hint, OnOff, RollEntry, damageTypeName } from '@/components/ui';
import DiceTerm from '@/components/ui/DiceTerm';
import TermParts, { PartsLine } from '@/components/ui/TermParts';
import CastPopover from './CastPopover';
import CastMenu, { slotRow, type CastRow } from './castMenu';
import { holdEarlyPress, justShown } from './justShown';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { usePending } from '@/hooks/usePending';
import { levelName, castSlots, castSlotName, spendsPact, type CastSlot, type SlotAutomation, concentrationOnCast, spendsOnCast, unproficientArmor, remainingSlots } from '@/utils/sheetMechanics';
import { spellcastingAbilityKey, spellcastingAbilityModifier, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { spellClass, withSpellAbility } from '@/utils/rules/spellAbility';
import { higherLevelsText, readTargetBase, readTargetScaling, withoutHigherLevels } from '@/utils/spells';
import { damagePurpose, healPurpose } from '@/utils/rollPurposes';
import { noDamageOnCast, damageAddsUp, damageParts, readHigherLevel, spellDamage, spellHealing, type DamagePart } from '@/utils/spellDice';
import { spellHeal, type SpellHeal } from '@/utils/spellHeal';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import {
  METAMAGIC, namedLeft, metamagicCost, extendedDuration, knownMetamagic, metamagicProblem, metamagicTotal, namedCostAfter, overchannelProblem, overchannelSelfDamage, readDamageType, ritualCastable,
  formulaValue, spellTermText, withSpellDamageMods, OVERCHANNEL, SORCERY_POINTS, type CastFacts, type DamageRollPart, type InnateSpell, type Metamagic, type SourcedModifier,
} from '@/utils/rules/effects';
import { castMaterials } from '@/utils/rules/effects/castMaterials';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { dieForExpression, formatFormula } from '@/utils/rollFormula';
import { cn } from '@/utils/cn';
import { CAP } from '../sheetStyle';
import { sheetRoll, type SheetRollHandler } from '../../useSheetRolls';
import type { CastRequest, SheetLive } from '../sheetLive';
import type {
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionSpellcasting as Spellcasting,
  FifthEditionSpell as Spell,
} from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

export type Cost = 'action' | 'bonus' | 'reaction';
const COST_LABEL: Record<Cost, string> = { action: 'Action', bonus: 'Bonus', reaction: 'Reaction' };

/** "1 bonus action" → bonus; a longer casting time ("1 minute") has no cost of the three, and keeps its words. */
export function spellCost(castingTime: string | null | undefined): { cost: Cost | null; label: string } | null {
  const text = (castingTime ?? '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (/^1 bonus action/.test(lower)) return { cost: 'bonus', label: COST_LABEL.bonus };
  if (/^1 reaction/.test(lower)) return { cost: 'reaction', label: COST_LABEL.reaction };
  if (/^1 action/.test(lower)) return { cost: 'action', label: COST_LABEL.action };
  return { cost: null, label: text.split(',')[0] };
}

/** The casting time: the library's, else the one typed on the row. */
export const castingTimeOf = (row: { spell: Spell; linked: SpellSummary | null }) => row.linked?.castingTime ?? row.spell.castingTime;


/** A slot level, a pact slot, the ritual, or nothing to choose (a cantrip, an innate spell). */
type Choice = CastRow['choice'] | null;
/** What a cast may still ask after its level, in the order it asks. */
const STEPS = ['armor', 'material', 'options', 'use', 'slot', 'concentration', 'effect'] as const;
type Step = (typeof STEPS)[number];
/** Where the open window stands; `spend` once a question has answered it (else the automation rule decides). */
interface Flow { choice: Choice; step: Step | 'menu'; spend?: boolean }
/** A description this short stands in the menu's row. */
const SHORT_TEXT = 90;
/** Not offered: their effect exists only in `combat.request`, which the sheet does not send, so the points would buy nothing. Back with target picking. */
const NEEDS_TARGETS: ReadonlySet<Metamagic> = new Set<Metamagic>(['Careful Spell', 'Empowered Spell', 'Heightened Spell', 'Twinned Spell']);
/** What an option does, for the line under the cast menu; only the ones offered (NEEDS_TARGETS). */
const METAMAGIC_DOES: Partial<Record<Metamagic, string>> = {
  'Distant Spell': 'twice the range, touch becomes 30 feet',
  'Extended Spell': 'lasts twice as long',
  'Quickened Spell': 'cast as a bonus action',
  'Subtle Spell': 'no words or gestures',
};

const signed = (n: number) => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;

/** "2d8+3+4" as "2d8 +7", the roll entry's headline: the dice as they are, the numbers added up. */
export function rollHeadline(expression: string): string {
  const dice: string[] = [];
  let flat = 0;
  for (const [, sign, term] of expression.replace(/\s+/g, '').matchAll(/([+-]?)(\d*d\d+|\d+)/gi)) {
    if (/d/i.test(term)) dice.push(`${sign === '-' ? '-' : dice.length ? '+' : ''}${term}`);
    else flat += (sign === '-' ? -1 : 1) * Number(term);
  }
  return formatFormula(`${dice.join('')}${flat || !dice.length ? `${dice.length || flat < 0 ? signed(flat) : flat}` : ''}`);
}

/** The casting options picked in the cast window (castingOptions.ts). */
interface CastOptions { metamagic: Metamagic[]; overchannel: boolean }

/** What a cast at one level rolls, for the menu and the window to show before the cast: the heal and the damage. */
interface CastPreview {
  heal: (SpellHeal & { purpose: string; /** The expression without the dice at their highest, for the headline and the die. */ plain: string; /** The parts of the flat number, where a feature adds to it. */ breakdown: BreakdownTerm[]; notes: string[] }) | null;
  damage: Array<{ expression: string; type: string; purpose: string }>;
}

/** A damage type with its symbol on the cap band of the words (DiceResult's header does the same). */
export function DamageTypeName({ type }: { type: string }) {
  const known = (DAMAGE_TYPES as readonly string[]).includes(type.toLowerCase()) ? type.toLowerCase() as DamageType : null;
  if (!known) return <span>{type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Damage'}</span>;
  return (
    <span className="whitespace-nowrap">
      <DamageTypeIcon type={known} size={14} className="mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]" />
      {damageTypeName(known)}
    </span>
  );
}

/**
 * What a cast still asks after its level, in the same small window: the armor, the casting options and the heal to roll by hand, the innate
 * use, the slot (suggest) and the concentration held. Its buttons stand in a dialog's footer.
 */
function CastQuestions({ step, choice, level, spell, held, mode, auto, pact, left, armor, material, heal, options, healsOther, onHealsOther, onRollDamage, back, onAnswer }: {
  step: Step; choice: Choice; /** The slot's level; null where none is spent. */ level: number | null; spell: Spell; held: FifthEditionConcentration | null; mode: ReturnType<typeof spendsOnCast>; auto: boolean; armor: string;
  /** The material component that is missing, and whether the cast may go on without it. */
  material: { missing: string; refused: boolean } | null;
  /** The slot that would be spent is a pact slot; `left` how many of its kind are free at this level. */
  pact: boolean; left: number;
  heal: CastPreview['heal'];
  /** The casting options that fit, with the pills' state and the line under them; null where none fits. */
  options: { fitting: Metamagic[]; picked: Metamagic[]; onToggle: (o: Metamagic) => void; overchannels: boolean; overchannel: boolean; onOverchannel: () => void; hint: string } | null;
  healsOther: boolean; onHealsOther: (on: boolean) => void; onRollDamage?: SheetRollHandler;
  back: { label: 'Back' | 'Cancel'; go: () => void };
  /** `spend` where the question decides it; `keep` the concentration held. */
  onAnswer: (answer?: { spend?: boolean; keep?: boolean; effect?: boolean }) => void;
}) {
  const id = useId();
  // Focus goes to the window when it opens, and again when a question replaces what was focused.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), [step]);
  const self = heal?.selfTerms.reduce((sum, term) => sum + term.amount, 0) ?? 0;
  const slotName = `${level === null ? '' : levelName(level).replace(' level', '-level')}${pact ? ' pact' : ''} slot`;
  // Which slot goes, of how many, before the rule that says who spends it.
  const automation = (
    <AutomationHint ruleKey="slotsOnCast" stop>
      {mode === 'leave' ? 'Slots and rolls are kept by hand.'
        : level === null ? (choice === 'ritual' ? 'A ritual: no slot is spent.' : 'No slot is spent.')
        : <><span className="whitespace-nowrap">Spends one {slotName} of {left}.</span>{mode === 'ask' && ' The app asks first.'}</>}
    </AutomationHint>
  );
  // The window's head names the spell and the level; a question of its own stands under it.
  const question = step === 'armor' ? `${armor}. Cast anyway?`
    : step === 'material' ? `${material?.missing ?? ''}.${material?.refused ? '' : ' Cast anyway?'}`
    : step === 'use' ? `Spend a use of ${spell.name}?`
    : step === 'slot' ? `Spend a ${slotName}?`
    : step === 'concentration' ? `End concentration on ${held?.spell}?`
    : step === 'effect' ? `Start the effect of ${spell.name}?`
    : null;
  return (
    <div data-cast-picker data-cast-confirm={step === 'armor' || undefined} data-autofocus ref={box} role="group" aria-label={`Cast ${spell.name}`} tabIndex={-1} className="@container text-sm text-ink outline-none">
      <BlockStack>
        {/* The armor's and the material's reasons are sentences, the other questions are sub-headers. */}
        {step === 'armor' || step === 'material' ? <Hint className="text-ink">{question}</Hint>
          : question && <p className="text-base/5 font-semibold text-accent-ink [text-box:trim-both_cap_alphabetic]">{question}</p>}
        {step === 'slot' && automation}
        {step === 'options' && (<>
          {options && (
            <Block>
              <div className="flex flex-wrap gap-1.5">
                {options.fitting.map((o) => <TogglePill key={o} on={options.picked.includes(o)} onToggle={() => options.onToggle(o)} data-cast-option={o}>{o}</TogglePill>)}
                {options.overchannels && <TogglePill on={options.overchannel} onToggle={options.onOverchannel} data-cast-option={OVERCHANNEL}>{OVERCHANNEL}</TogglePill>}
              </div>
              <Hint>{options.hint}</Hint>
            </Block>
          )}
          {heal && (
            // The die's 44 px column is the head's 40 px tile: die and tile on one middle, the words under the title's x.
            <RollEntry className="grid-cols-[2.5rem_minmax(0,1fr)] [&>:first-child]:-mx-0.5" expression={heal.plain} headline={rollHeadline(heal.plain)}
              label={`Roll healing ${heal.expression} for ${spell.name}`} onRoll={onRollDamage && (() => void onRollDamage(heal.expression, heal.purpose))} dieAttrs={sheetRoll}>
              {dieForExpression(heal.plain) === null ? (auto ? 'Healing. It is added with the cast.' : 'Healing') : auto ? 'Healing. Tap the die to roll it, it also rolls with the cast.' : 'Healing. Tap the die to roll it.'}
            </RollEntry>
          )}
          {heal && (heal.breakdown.length > 0 || heal.notes.length > 0) && (
            <Block>
              {heal.breakdown.length > 0 && <TermParts terms={heal.breakdown} />}
              {heal.notes.length > 0 && <Hint>{heal.notes.join(' ')}</Hint>}
            </Block>
          )}
          {heal && self > 0 && (
            auto ? (
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-base leading-5 font-medium text-ink">Heals another creature</div>
                  <p id={`${id}-self`} className="mt-1.5 text-[13px] leading-[18px] text-ink-muted">{heal.selfTerms.map((t) => t.label).join(', ')}: you regain {self} HP as well.</p>
                </div>
                <OnOff label="Heals another creature" checked={healsOther} onChange={onHealsOther} describedBy={`${id}-self`} />
              </div>
            ) : <Hint>{heal.selfTerms.map((t) => t.label).join(', ')}: you regain {self} HP as well when this heals another creature.</Hint>
          )}
          {automation}
        </>)}
      </BlockStack>
      {/* 4 px on top of the row window's 12: as much air above the buttons as below them, the card's 16. */}
      <div className={`mt-1 ${WINDOW_ACTIONS}`}>
        <Button variant="soft" onClick={back.go}>{back.label}</Button>
        {step === 'use' || step === 'slot' ? (<>
          <Button variant="soft" onClick={() => onAnswer({ spend: false })}>Just log it</Button>
          <Button variant="soft-accent" onClick={() => onAnswer({ spend: true })}>{step === 'use' ? 'Spend use' : 'Spend slot'}</Button>
        </>) : step === 'concentration' ? (<>
          <Button variant="soft" onClick={() => onAnswer({ keep: true })}>Keep it</Button>
          <Button variant="soft-accent" onClick={() => onAnswer({ keep: false })}>End it</Button>
        </>) : step === 'effect' ? (<>
          <Button variant="soft" onClick={() => onAnswer({ effect: false })}>No effect</Button>
          <Button variant="soft-accent" onClick={() => onAnswer({ effect: true })}>Start it</Button>
        </>) : step === 'material' && material?.refused ? null : <Button variant="soft-accent" onClick={() => onAnswer()}>Cast</Button>}
      </div>
    </div>
  );
}

/** A damage entry as the typed part its roll carries. */
export const typedPart = (part: Pick<DamagePart, 'expression' | 'type'>): DamageRollPart[] => [{ expression: part.expression, type: readDamageType(part.type) }];

/** A spell's damage with the sheet's spell modifiers in it (Empowered Evocation, Elemental Affinity); each part names what it was given. */
export function modifiedDamage(parts: DamagePart[], spell: Spell, linked: SpellSummary | null, level: number, sheet: FifthEditionCharacterData | undefined, mods: readonly SourcedModifier[]) {
  return withSpellDamageMods(parts, sheet, mods, { level, school: linked?.school ?? spell.school, classes: linked?.classes, class: spellClass(sheet, spell, linked?.classes), name: spell.name });
}

/**
 * What a higher slot adds, as the Upcast line words it (Robin 18.12., 01/01b): from the parsed scaling (dice per level, darts or rays per
 * level, targets per level read from the higher-level text), else that text whole, else "no extra effect". Null where the text is not
 * known (still loading, or withheld from this viewer) or for a cantrip, whose growth is its own line.
 */
export function upcastWords(level: number, linked: Pick<SpellSummary, 'higherLevel' | 'projectilesPerSlot' | 'damage' | 'healing' | 'scaledDamage'> | null, higherText: string | null | undefined): string | null {
  if (level < 1 || !linked) return null;
  const above = `above ${levelName(level).replace(' level', '')}`;
  const step = readHigherLevel(linked.higherLevel);
  if (step?.kind === 'slot') {
    // The type of the entry that grows; none where all of several types do.
    const parts = damageParts(linked.damage);
    const types = new Set((linked.scaledDamage === 'all' ? parts : parts.filter((p) => linked.scaledDamage?.split(', ').includes(p.type)).slice(0, 1)).map((p) => p.type));
    const type = types.size > 1 ? '' : [...types][0] ?? parts[0]?.type ?? '';
    const what = linked.healing ? ' healing' : type.replace(/^(.)/, ' $1').toLowerCase();
    return `+${step.dice}${what} per ${step.every === 2 ? 'two levels' : 'level'} ${above}`;
  }
  if (linked.projectilesPerSlot) return `+${linked.projectilesPerSlot} ${linked.projectilesPerSlot === 1 ? 'projectile' : 'projectiles'} per level ${above}`;
  const targets = readTargetScaling(higherText);
  if (targets) return `+${targets.per} ${targets.per === 1 ? 'target' : 'targets'} per level ${above}`;
  if (higherText) return higherText;
  if (higherText === undefined) return null;
  return linked.higherLevel?.trim() || 'no extra effect';
}

/** Reads a library spell's description (the Upcast line, where the parser found no scaling); undefined while not read or withheld. Draws nothing. */
function HigherTextRead({ campaignId, spellId, onRead }: { campaignId: string | null; spellId: string; onRead: (description: string | undefined) => void }) {
  const full = useQuery({ queryKey: ['campaign-spell', campaignId, spellId], queryFn: () => api.getCampaignSpell(campaignId, spellId) });
  const text = full.data?.description ?? undefined;
  useEffect(() => onRead(text), [text, onRead]);
  return null;
}

/** A higher slot: the picked diamond with a plus (Robin 19.12.), in the sheet's accent, 14 px on the capitals of its line. */
function UpcastGem() {
  return <ElementIcon name="upcast" size={14} className="inline-block text-(--sheet-accent) [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />;
}

/** The damage word of "+1d6 fire per level above 3rd" (upcastWords' own shape), to be drawn as its coloured symbol. */
const UPCAST_DAMAGE = new RegExp(`^(\\+\\S+) (${DAMAGE_TYPES.join('|')}) (per .*)$`);

/**
 * "[gem+] Upcast: +1d6 [fire symbol] per level above 3rd": one line, a long text wraps under itself (never cut); the symbol on the first
 * line's capitals. The damage type is its symbol, not its word (Robin 18.12.), the name in its tooltip; healing keeps its word (the app has
 * no heal symbol). `trim`: the line takes only its capitals' height, so what stands above and below is spaced from the ink (the cast window).
 */
export function UpcastLine({ words, trim }: { words: string; trim?: boolean }) {
  const m = UPCAST_DAMAGE.exec(words);
  return (
    <p data-upcast="" className="m-0 grid grid-cols-[0.875rem_minmax(0,1fr)] gap-x-2 text-sm leading-5 text-ink-secondary">
      <span aria-hidden="true" className={trim ? 'flex h-[1cap] items-center' : undefined}><UpcastGem /></span>
      <span className={trim ? 'hint' : undefined}>
        <span className="font-semibold text-ink">Upcast:</span>{' '}
        {m
          ? <><DiceTerm groups={[{ expression: m[1], type: m[2] }]} /> {m[3]}</>
          : words}
      </span>
    </p>
  );
}

/**
 * The Cast button: style B's soft button (Button variant soft: 44 px, radius 10, the fill, 16 px semibold) as wide as its slot. With no
 * slot or use left it is off but keeps the focus (aria-disabled), so casting the last one does not drop the keyboard to the page.
 */
const CAST_BUTTON = 'inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-[10px] bg-fill px-1 text-base font-semibold text-ink whitespace-nowrap not-aria-disabled:enabled:hover:bg-fill-on transition-colors disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';
/**
 * Worn armor the character is not proficient with (SRD 5.1, "Armor": no spellcasting; rules/fifthEdition.ts unproficientArmor),
 * as the Equipment slots rule takes it: Auto turns the Cast buttons off, Suggest asks before a cast, Manual only says it.
 */
export interface CastBlock { reason: string; mode: SlotAutomation; id: string }

/** The Cast button's rule as the sheet has it: a form that refuses a cast (`refused`, said by its note), else armor the character is not proficient with. */
export function castBlockOf(sheet: FifthEditionCharacterData | undefined, live: SheetLive | undefined, id: string, refused?: { id: string }): CastBlock | null {
  if (refused) return { reason: '', mode: 'auto', id: refused.id };
  const noCasting = sheet ? unproficientArmor(sheet) : [];
  return noCasting.length ? { reason: `Not proficient with ${noCasting.join(' and ')}, so no spellcasting`, mode: live?.equipSlots ?? 'suggest', id } : null;
}

/** Said once above the Cast buttons the armor turns off or asks about; they point to it (`block.id`). */
export function ArmorNoCasting({ block }: { block: CastBlock }) {
  return (
    <div id={block.id} data-armor-no-casting role="status" className="mb-2">
      {block.mode === 'auto'
        ? <AutomationHint ruleKey="equipSlots">{block.reason}. Cast is off while it is worn.</AutomationHint>
        : <p className="text-[13px] text-warning-ink">{block.reason}. Fine if your DM allows it.</p>}
    </div>
  );
}

/** Whether the library's own fields say what a higher slot adds, so the description need not be read for it. */
export const upcastParsed = (linked: SpellSummary | null) => readHigherLevel(linked?.higherLevel)?.kind === 'slot' || !!linked?.projectilesPerSlot;

/**
 * One spell's cast: `button` is the row's Cast button (null without `live`), `panel` the window it opens (drawn on <body>);
 * `upcast` what a higher slot adds, `offReason` why Cast is off for want of a slot. `single`, where several rows share one window (a weapon's Cast rows): this row's is open only
 * while it is `mine`, and opening it takes it with `claim`. `open`: the row's details show too, which read the Upcast line.
 */
export function useSpellCast({ spell, linked, innate, spellcasting, sheet: stored, live, held, mods, castBlock, characterLevel, campaignId, open = false, onRollDamage, single, unprepared = false }: {
  spell: Spell; linked: SpellSummary | null; innate?: InnateSpell; spellcasting: Spellcasting; sheet?: FifthEditionCharacterData; live?: SheetLive; held: FifthEditionConcentration | null;
  mods: readonly SourcedModifier[]; castBlock: CastBlock | null; characterLevel: number; campaignId?: string | null; open?: boolean; onRollDamage?: SheetRollHandler;
  single?: { mine: boolean; claim: () => void };
  /** A spell the character has not prepared: never cast on the first press, the menu says so. */
  unprepared?: boolean;
}) {
  // The sheet as it casts this spell: with the ability of the spell's own class.
  const sheet = stored && withSpellAbility(stored, spell, linked?.classes);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [metamagic, setMetamagic] = useState<Metamagic[]>([]);
  const [overchannel, setOverchannel] = useState(false);
  const mine = single?.mine ?? true;
  // One cast at a time, so a double click spends, logs and rolls once.
  const casting = usePending();
  // Closing the window or casting hands the focus back to the row's button, once that is enabled again.
  const trigger = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const close = () => { refocus.current = true; setFlow(null); };
  /** The button while it holds the keyboard or is due it, for a caller whose row is about to leave the page. */
  const focusHeld = useCallback(() => (refocus.current || document.activeElement === trigger.current ? trigger.current : null), []);
  useLayoutEffect(() => {
    if (!refocus.current || (flow && mine) || casting.pending('cast')) return;
    refocus.current = false;
    trigger.current?.focus({ preventScroll: true });
  });
  // Blessed Healer: the player says the spell heals another creature (the sheet knows no target).
  const [healsOther, setHealsOther] = useState(false);
  const castingTime = castingTimeOf({ spell, linked });
  const duration = linked?.duration ?? spell.duration;
  const innateLeft = innate?.uses ? innate.uses.max - innate.uses.used : null;
  const parsedUpcast = upcastParsed(linked);
  // The higher-level paragraph, read from the description where the parser found no scaling; undefined while not known (or withheld),
  // so the line waits instead of saying "no extra effect".
  const [readDescription, setReadDescription] = useState<string | undefined>(undefined);
  const reads = !!linked && !innate && spell.level > 0 && !parsedUpcast && (open || (!!flow && mine));
  const higherText = parsedUpcast ? null : readDescription === undefined ? undefined : higherLevelsText(readDescription);
  const upcast = innate ? null : upcastWords(spell.level, linked, higherText);
  const scaling = upcast ? readTargetScaling(higherText) : null;
  const base = scaling && readDescription ? readTargetBase(withoutHigherLevels(readDescription), scaling.kind) : null;
  const targets = scaling && base !== null ? { ...scaling, base } : null;

  // The heal a cast at `slotLevel` rolls (utils/spellHeal.ts): the spell's dice at the slot, the ability modifier and the sheet's healing
  // modifiers, with its purpose for the log (the level, the ability's term, the features' terms) and what the cast window shows of it.
  const abilityKey = spellcastingAbilityKey(sheet?.spellcasting?.ability);
  const ability = abilityKey ? abilityKey.slice(0, 3).toUpperCase() : 'Ability';
  const healAt = (slotLevel: number | null): CastPreview['heal'] => {
    if (!linked?.healing) return null;
    const input = { healing: linked.healing, higherLevel: linked.higherLevel, spellLevel: spell.level, slotLevel };
    const healed = spellHeal({ ...input, abilityMod: sheet ? spellcastingAbilityModifier(sheet) : 0, mods, school: linked.school ?? spell.school, classes: linked.classes, data: sheet, targetDown: live?.targetDown });
    if (!healed) return null;
    const abilityTerm = healed.abilityMod ? `${ability} ${signed(healed.abilityMod)}` : null;
    const level = slotLevel ?? spell.level;
    // What each feature's term is made of, from its rule (Disciple of Life: 2 plus the slot level), and what makes the dice count at their highest.
    const notes = mods.flatMap(({ source, modifier }) => {
      if (modifier.kind !== 'spellMod' || modifier.mod.do !== 'heal' || modifier.mod.to !== 'target' || !healed.terms.some((t) => t.label === source.name)) return [];
      const { flat, amount, plusSpellLevel } = modifier.mod;
      const fixed = flat + (amount === undefined ? 0 : formulaValue(amount, sheet));
      return [`${source.name} adds ${fixed}${plusSpellLevel ? ' plus the slot level' : ''} to each healing spell${plusSpellLevel ? `, here ${fixed}\u00a0+\u00a0${level}` : ''}.`];
    });
    return {
      ...healed,
      purpose: healPurpose(spell.name, [...(slotLevel !== null ? [levelName(slotLevel)] : []), ...(abilityTerm ? [abilityTerm] : []), ...healed.terms.map(spellTermText), ...(healed.maximizedBy ? [`${healed.maximizedBy}: highest`] : [])].join(', ') || undefined),
      plain: [spellHealing(input)!.expression, ...(healed.abilityMod ? [signed(healed.abilityMod)] : []), ...healed.terms.map((t) => signed(t.amount))].join(''),
      // The ability's modifier alone is read off the formula; with a feature's term beside it, both are named.
      breakdown: healed.terms.length ? [
        ...(abilityKey && healed.abilityMod ? [{ label: abilityKey[0].toUpperCase() + abilityKey.slice(1), amount: healed.abilityMod, kind: 'ability' as const, key: abilityKey }] : []),
        ...healed.terms,
      ] : [],
      notes: [...notes, ...(healed.maximizedBy ? [`${healed.maximizedBy} counts every die at its highest.`] : [])],
    };
  };
  // What the menu and the window show for a level: the heal, and the damage the spell does at it with the sheet's spell modifiers.
  const preview = (slotLevel: number | null): CastPreview => ({
    heal: healAt(slotLevel),
    damage: linked?.damage ? modifiedDamage(spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, scaledDamage: linked.scaledDamage, spellLevel: spell.level, slotLevel, characterLevel }), spell, linked, slotLevel ?? spell.level, sheet, mods)
      .map((part) => ({ expression: part.expression, type: part.type, purpose: damagePurpose(spell.name, [...(slotLevel !== null ? [levelName(slotLevel)] : []), ...part.terms.map(spellTermText)].join(', ') || undefined) })) : [],
  });
  // The cast as the sheet is asked for it: a higher slot rolls the damage it grows to; a concentration spell carries what to concentrate on.
  const build = (slotLevel: number | null, spend: boolean, keepConcentration: boolean, options?: CastOptions): CastRequest => {
    // The level it goes at: the slot's, or for an innate spell the level its feature gives (Hellish Rebuke as a 2nd-level spell).
    const at = innate ? innate.level : slotLevel;
    const metamagic = options?.metamagic ?? [];
    const overchannel = options?.overchannel === true;
    // Extended Spell: the concentration held lasts twice as long (castingOptions.ts extendedDuration).
    const lasts = metamagic.includes('Extended Spell') ? extendedDuration(duration) ?? duration : duration;
    // Overchannel rolls the damage with the cast (at its most), at the spell's own level too.
    const entries = at !== null && (at > spell.level || overchannel) && linked?.damage && !noDamageOnCast(linked.name, linked.noCastDamage)
      ? spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, scaledDamage: linked.scaledDamage, spellLevel: spell.level, slotLevel: at, characterLevel }) : [];
    // Entries that add up are one roll, a typed part each (as combatRequests sends them); else they are alternatives and the first rolls.
    const raised = damageAddsUp(spell.name, linked?.damageAddsUp) ? entries : entries.slice(0, 1);
    const grown = raised.length ? modifiedDamage(raised, spell, linked, at!, sheet, mods) : null;
    // Healing rolls with the cast where Spell slots on cast is auto (heal-chip Q3 a); otherwise the player taps its die in the cast window.
    const healed = live?.slotsOnCast === 'auto' && !(linked && noDamageOnCast(linked.name, linked.noCastDamage)) ? healAt(at) : null;
    return {
      name: spell.name, ...(live?.materials ? { material: { spell, row: linked } } : {}), spellLevel: spell.level, slotLevel: innate ? null : slotLevel,
      // Quickened Spell makes it a bonus action; a ritual takes 10 minutes more, no action of the turn.
      ...(metamagic.includes('Quickened Spell') ? { cost: 'bonus' as const } : !innate && slotLevel === null && spell.level > 0 ? {} : spellCost(castingTime)?.cost ? { cost: spellCost(castingTime)!.cost } : {}),
      ...(metamagic.length ? { metamagic } : {}), ...(overchannel ? { overchannel: true } : {}),
      ...(healed ? { heal: {
        expression: healed.expression, terms: healed.terms, selfTerms: healed.selfTerms, ...(healed.maximizedBy ? { maximizedBy: healed.maximizedBy } : {}),
        purpose: healed.purpose, ...(healsOther && healed.selfTerms.length ? { healsOther: true } : {}),
      } } : {}), ritual: !innate && slotLevel === null && spell.level > 0, spend: innate ? spend && !!innate.uses : spend,
      ...(innate ? { innate: { key: innate.key, source: innate.source, level: innate.level } } : {}),
      ...(grown ? { damage: { expression: grown.map((p) => p.expression).join('+'), purpose: damagePurpose(spell.name, [levelName(at!), ...grown.flatMap((p) => p.terms).map(spellTermText)].join(', ')), damageParts: grown.flatMap(typedPart) } } : {}),
      ...(spell.concentration ? { concentration: { spell: spell.name, ...(spell.librarySpellId ? { librarySpellId: spell.librarySpellId } : {}), ...(lasts ? { duration: lasts } : {}) }, keepConcentration } : {}),
    };
  };
  const mode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  const auto = live?.slotsOnCast === 'auto';
  // A cantrip and a spell a feature gives without a slot have no level to choose.
  const slotless = spell.level === 0 || !!innate;
  const free = slotless ? [] : castSlots({ spellcasting }, spell.level, mode === 'leave');
  // A pact slot is chosen as one only where the sheet has ordinary slots too (castSlots); its level is the pact slots'.
  const slotLevelOf = (choice: Choice) => (choice === 'pact' ? spellcasting.pactSlots?.level ?? null : typeof choice === 'number' ? choice : null);
  const choiceOf = (slot: CastSlot): Choice => (slot.pool === 'pact' ? 'pact' : slot.level);
  const slotAt = (choice: Choice) => free.find((slot) => choiceOf(slot) === choice);
  /** The rows a press can take: of a level with both kinds of slot the empty one stands in the menu, off. */
  const usable = free.filter(({ left }) => mode === 'leave' || left > 0);
  // A ritual only where the sheet's class casts it as one (castingOptions.ts ritualCastable); kept by hand (manual) or without the sheet, as the spell says.
  const ritual = !slotless && !!(sheet && mode !== 'leave' ? ritualCastable(sheet, spell) : spell.ritual);
  const noSlot = !slotless && !free.length && !ritual;
  const noUseLeft = !!innate?.uses && innateLeft === 0 && mode === 'spend';
  const innateAsks = !!innate?.uses && mode === 'ask';
  const asksToEnd = !!live && !!spell.concentration && concentrationOnCast(live.concentrationMode, held, spell.name) === 'ask';

  // Casting options (castingOptions.ts): the sheet's Metamagic that fits the spell at this level, and Overchannel; only fitting ones are offered.
  // A ritual takes 10 minutes more, so it is no casting time of 1 action (nothing for Quickened Spell).
  const factsAt = (choice: Choice): CastFacts => ({ level: slotLevelOf(choice) ?? spell.level, range: linked?.range ?? spell.range, duration, castingTime: choice === 'ritual' ? null : castingTime, save: !!linked?.saveAbility, damage: !!linked?.damage, area: !!linked?.area });
  /** Why the sorcery points do not pay for these options; null where they do. */
  const pointsShort = (options: readonly Metamagic[], level: number) => {
    const cost = metamagicTotal(options, level);
    const spent = sheet && cost > 0 ? namedCostAfter(collectSheetFeatures(sheet), SORCERY_POINTS, cost, sheet) : null;
    return spent && 'problem' in spent ? `${spent.problem}.` : null;
  };
  const castingOptions = (choice: Choice) => {
    const level = slotLevelOf(choice) ?? spell.level;
    const facts = factsAt(choice);
    const fitting = !slotless && sheet ? knownMetamagic(sheet).filter((o) => !NEEDS_TARGETS.has(o) && !metamagicProblem(o, facts)) : [];
    const overchannels = !slotless && !!sheet && !overchannelProblem(sheet, { name: spell.name, level, damage: !!linked?.damage, classes: linked?.classes });
    return { level, fitting, overchannels, picked: metamagic.filter((o) => fitting.includes(o)), overchanneled: overchannel && overchannels };
  };
  // The menu wherever there is a choice (a level, a Metamagic option), and where one press must not cast: only a higher slot is free, or the
  // spell is not prepared.
  const hasMenu = ritual || usable.length > 1 || (usable.length === 1 && (unprepared || usable[0].level !== spell.level || castingOptions(choiceOf(usable[0])).fitting.length > 0));
  // The material component the campaign asks for and the caster lacks (rules/effects/castMaterials.ts): refused in auto but to the DM,
  // asked about in suggest, said with the cast by hand.
  const missing = live?.materials && sheet ? castMaterials(sheet, spell, linked, live.materials.asked).missing : null;
  const lacks = missing && live?.materials && live.materials.rule !== 'manual' ? { missing, refused: live.materials.rule === 'auto' && !live.materials.dm } : null;
  const asks = (step: Step, choice: Choice, keep = false) => {
    if (step === 'armor') return castBlock?.mode === 'suggest';
    if (step === 'material') return !!lacks;
    if (step === 'use') return innateAsks;
    if (step === 'slot') return mode === 'ask' && slotLevelOf(choice) !== null;
    if (step === 'concentration') return asksToEnd;
    // A concentration kept starts nothing (castEffect.ts), so it is not asked about.
    if (step === 'effect') return !!live?.effectAsks?.(build(slotLevelOf(choice), false, keep));
    if (slotless) return false;
    const { fitting, overchannels } = castingOptions(choice);
    const heal = healAt(slotLevelOf(choice));
    // Healing that does not roll with the cast is rolled here; the one that does asks only about healing oneself too.
    // With a menu, Metamagic is picked over its rows and not asked again.
    return (!hasMenu && fitting.length > 0) || overchannels || (!!heal && (!auto || heal.selfTerms.length > 0));
  };
  const finish = (choice: Choice, spend: boolean | undefined, keep: boolean, effect = true) => {
    // Only what is still offered at the level chosen goes with the cast (a pill hidden by a later choice is not sent).
    const { picked, overchanneled } = castingOptions(choice);
    refocus.current = true;
    setFlow(null);
    // Also where no window opened: the second tap of a double tap casts nothing more.
    justShown();
    // A ritual spends no slot, but the sorcery points and Overchannel use picked for it are spent (by hand: by the player).
    const byDefault = choice === 'ritual' ? mode !== 'leave' && (picked.length > 0 || overchanneled) : (slotLevelOf(choice) !== null || !!innate) && mode === 'spend';
    const pool = slotAt(choice)?.pool;
    void casting.run('cast', () => live?.cast({ ...build(slotLevelOf(choice), spend ?? byDefault, keep, { metamagic: picked, overchannel: overchanneled }), ...(pool !== undefined && { slotPool: pool }), ...(!effect && { noEffect: true }) }));
  };
  /** On to the next question after `after`, or the cast. */
  const advance = (choice: Choice, after: Step | null, spend?: boolean, keep = false) => {
    const next = STEPS.slice(after ? STEPS.indexOf(after) + 1 : 0).find((step) => asks(step, choice, keep));
    if (!next) return finish(choice, spend, keep);
    single?.claim();
    setFlow({ choice, step: next, spend });
  };
  const toMenu = () => setFlow({ choice: null, step: 'menu' });
  const pressCast = () => {
    setMetamagic([]);
    setOverchannel(false);
    if (!hasMenu) return advance(slotless ? null : usable.length ? choiceOf(usable[0]) : spell.level, null);
    single?.claim();
    toMenu();
  };

  // A level spent elsewhere while its question stood open goes back to the menu; with nothing left to choose the window closes.
  let at = mine ? flow : null;
  if (at && at.step !== 'menu' && slotLevelOf(at.choice) !== null && at.spend !== false && !usable.some((slot) => choiceOf(slot) === flow!.choice)) at = { choice: null, step: 'menu' };
  if (at?.step === 'menu' && !free.length && !ritual) at = null;
  // Settled in the state too, or the window would open by itself once a rest brings the slot back.
  useLayoutEffect(() => {
    if (!mine || !flow || at === flow) return;
    if (!at) refocus.current = true;
    setFlow(at);
  }, [mine, flow, at]);

  const dice = (expression: string) => <DiceTerm groups={[{ expression: rollHeadline(expression) }]} />;
  /** What the spell does with a slot of this level: its dice with their symbol, its targets, or what the higher slot adds, in short. */
  const whatAt = (level: number): CastRow['what'] => {
    const rises = level > spell.level;
    if (rises && upcast === 'no extra effect') return { text: <span className="text-ink-muted">same effect</span> };
    const shown = preview(level);
    // Damage that is no part of casting it (Dimension Door's mishap) is not what a slot does.
    const damage = linked && noDamageOnCast(linked.name, linked.noCastDamage) ? [] : shown.damage;
    const symbol = (type: string) => { const known = readDamageType(type); return known && <DamageTypeIcon type={known} size={14} named />; };
    if (linked?.projectiles) {
      const count = linked.projectiles + (linked.projectilesPerSlot ?? 0) * (level - spell.level);
      const part = damage[0];
      return part ? { after: symbol(part.type), text: <>{count} × {dice(part.expression)}</> } : { text: `${count} projectiles` };
    }
    // A higher-level paragraph the app cannot reduce to dice or targets says it itself.
    if (rises && upcast && !upcast.startsWith('+') && readHigherLevel(linked?.higherLevel)?.kind !== 'steps') return { text: upcast.length <= SHORT_TEXT ? upcast : 'more in its details' };
    if (shown.heal) return { after: <Heart role="img" aria-label="Healing" className="size-3.5 text-success-ink" strokeWidth={1.8} />, text: dice(shown.heal.plain) };
    if (damage.length === 1) return { after: symbol(damage[0].type), text: dice(damage[0].expression) };
    // Several damages: each with its symbol behind its own dice.
    if (damage.length) {
      const groups = damage.map((part) => ({ expression: rollHeadline(part.expression), type: part.type }));
      const term = (of: typeof groups) => <DiceTerm groups={of} size={14} tap={false} />;
      return { text: damageAddsUp(spell.name, linked?.damageAddsUp) ? term(groups) : <PartsLine spoken className="text-sm" parts={groups.map((group) => term([group]))} /> };
    }
    if (targets) {
      const count = targets.base + targets.per * (level - spell.level);
      return { text: `${count} ${targets.kind}${count === 1 ? '' : 's'}` };
    }
    return rises && upcast ? { text: upcast } : null;
  };
  /** The slot goes from the pact slots, and how many of its kind are left. Where the sheet has only pact slots at the level, they are the ones. */
  const slotSpent = (choice: Choice) => {
    const slot = slotAt(choice);
    if (!slot) return { pact: false, left: 0 };
    const pact = spendsPact({ spellcasting }, slot);
    return { pact, left: pact ? remainingSlots({ spellcasting }, 'pact') : slot.left };
  };
  const rows = (): CastRow[] => {
    const all: CastRow[] = [
      ...free.map((slot) => slotRow(slot, whatAt(slot.level), mode !== 'leave')),
      ...(ritual ? [{ choice: 'ritual' as const, label: 'Ritual', what: { symbol: <CircleStar aria-hidden="true" className="size-4.5" strokeWidth={1.8} />, text: '10 minutes longer' }, left: 'no slot' }] : []),
    ];
    // Where another row says what it does, the spell's own level without dice does not stay empty.
    const says = all.some((row) => row.what?.text);
    return all.map((row) => (says && !row.what?.text && slotLevelOf(row.choice) === spell.level ? { ...row, what: { ...row.what, text: <span className="text-ink-muted">base effect</span> } } : row));
  };

  const questions = (step: Step, choice: Choice) => {
    const { level, fitting, overchannels, picked, overchanneled } = castingOptions(choice);
    const asked = hasMenu ? [] : fitting;
    const cost = hasMenu ? 0 : metamagicTotal(picked, level);
    const selfDice = overchanneled ? overchannelSelfDamage(level, sheet?.overchannelUsed ?? 0) : null;
    const before = STEPS.slice(0, STEPS.indexOf(step)).reverse().find((s) => asks(s, choice));
    return (
      <CastQuestions step={step} choice={choice} level={slotLevelOf(choice)} spell={spell} held={held} mode={mode} auto={auto} {...slotSpent(choice)} armor={castBlock?.reason ?? ''} material={lacks}
        heal={step === 'options' ? healAt(slotLevelOf(choice)) : null}
        options={step === 'options' && (asked.length > 0 || overchannels) ? {
          fitting: asked, picked, overchannels, overchannel,
          // One option per cast (Empowered Spell, the one that may join another, is not offered here).
          onToggle: (o) => setMetamagic((on) => (on.includes(o) ? [] : [o])),
          onOverchannel: () => setOverchannel((on) => !on),
          hint: [
            asked.length > 0 && 'One Metamagic option per spell.',
            cost > 0 && (pointsShort(picked, level) ?? `Costs ${cost} sorcery point${cost === 1 ? '' : 's'}.`),
            overchanneled && (selfDice ? `Most damage. You take ${selfDice} necrotic damage.` : 'Most damage. The first use after a long rest does not hurt you.'),
          ].filter(Boolean).join(' '),
        } : null}
        healsOther={healsOther} onHealsOther={setHealsOther} onRollDamage={onRollDamage}
        back={before ? { label: 'Back', go: () => setFlow({ choice, step: before }) } : hasMenu ? { label: 'Back', go: toMenu } : { label: 'Cancel', go: close }}
        onAnswer={(answer) => (answer?.effect === false ? finish(choice, flow?.spend, false, false) : advance(choice, step, answer?.spend ?? flow?.spend, answer?.keep))} />
    );
  };

  // The menu of levels, Metamagic over it (Robin 22.12.): every option that fits some row, and a row the pick does not fit is off.
  const menu = () => {
    const list = rows();
    const offered = METAMAGIC.filter((o) => list.some((row) => castingOptions(row.choice).fitting.includes(o)));
    const pick = offered.find((o) => metamagic.includes(o));
    const short = pick ? pointsShort([pick], spell.level) : null;
    const left = sheet && offered.length ? namedLeft(collectSheetFeatures(sheet), SORCERY_POINTS, sheet) : undefined;
    const offAt = (choice: CastRow['choice']) => {
      if (!pick) return undefined;
      const problem = metamagicProblem(pick, factsAt(choice));
      if (problem) return `${problem}.`;
      // Too few points refuse the cast where it would spend them; a slot asked about or kept by hand may still be logged.
      return short && (mode === 'spend' || (choice === 'ritual' && mode === 'ask')) ? short : undefined;
    };
    return (
      <CastMenu name={spell.name} note={unprepared ? 'Not prepared.' : undefined} rows={list.map((row) => ({ ...row, off: row.off ?? offAt(row.choice) }))} onChoose={(choice) => advance(choice, null)}
        head={offered.length > 0 && (
          <ChoiceSegments<Metamagic | 'none'> label="Metamagic" hideLabel fit value={pick ?? 'none'} onChange={(o) => setMetamagic(o === 'none' ? [] : [o])}
            chosenClass={Object.fromEntries(['none', ...offered].map((o) => [o, 'bg-brand-ink/22 font-semibold text-ink']))}
            // 288 px of menu at the button (sketch bogen-offen 4-zauber A), the track 44 high; the segments of 40 are pressed on all of it.
            className="mb-1 sm:min-w-[17.375rem] [&_[role=radio]]:relative [&_[role=radio]]:after:absolute [&_[role=radio]]:after:inset-x-0 [&_[role=radio]]:after:-inset-y-0.5 [&_[role=radio]]:h-10! [&_[role=radio]]:px-2! [&_[role=radio]]:font-semibold"
            options={[['none', 'None'], ...offered.map((o) => [o, <>{o.replace(' Spell', '')} <span className="text-ink-muted">{metamagicCost(o, spell.level)}</span></>] as const)]} />
        )}
        foot={offered.length > 0 && (
          // No width of its own: the sentence wraps in the menu's width and never widens it.
          <p role="status" className={cn('col-span-full w-0 min-w-full px-3 pt-2 pb-2.5 text-sm leading-5 text-ink-muted', CAP)}>
            {pick
              ? `${pick.replace(' Spell', '')}: ${METAMAGIC_DOES[pick]}. ${short ?? `Costs ${metamagicCost(pick, spell.level)}${left === undefined ? '' : ` of ${left}`} sorcery point${(left ?? metamagicCost(pick, spell.level)) === 1 ? '' : 's'}.`}`
              : `One Metamagic option per spell.${left === undefined ? '' : ` ${left} sorcery point${left === 1 ? '' : 's'} left.`}`}
          </p>
        )} />
    );
  };

  const off = noSlot || noUseLeft;
  const button = live ? (
    <button ref={trigger} type="button" aria-haspopup={hasMenu ? 'dialog' : undefined} aria-expanded={hasMenu ? !!at : undefined} aria-label={`Cast ${spell.name}`} className={CAST_BUTTON}
      disabled={castBlock?.mode === 'auto' || casting.pending('cast')} aria-disabled={off || undefined} title={noUseLeft ? 'No use left' : noSlot ? 'No spell slot left.' : undefined} aria-describedby={castBlock?.id}
      // A double tap casts once (justShown.ts), and a held Enter nothing more.
      onClickCapture={holdEarlyPress} onClick={() => { if (!off) pressCast(); }} onKeyDown={(e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); }}>
      <span className={CAP}>Cast</span>
    </button>
  ) : null;
  const panel = (
    <>
      {reads && linked && <HigherTextRead campaignId={campaignId ?? null} spellId={linked.id} onRead={setReadDescription} />}
      {live && at && (
        <CastPopover anchor={trigger} title={`Cast ${spell.name}`} symbol={spellSymbol({ ...spell, ...linked, school: linked?.school ?? spell.school })} menu={at.step === 'menu'} shows={at.step} onClose={close}
          subtitle={at.step === 'menu' ? undefined : at.choice === 'ritual' ? 'Ritual' : spell.level === 0 ? 'Cantrip' : at.choice === 'pact' ? castSlotName({ level: slotLevelOf(at.choice)!, pool: 'pact' }) : levelName(slotLevelOf(at.choice) ?? innate?.level ?? spell.level)}>
          {at.step === 'menu' ? menu() : questions(at.step, at.choice)}
        </CastPopover>
      )}
    </>
  );
  return { button, panel, focusHeld, upcast, preview, /** The sheet with the spell's own casting ability: its save DC and attack are read from it. */ castSheet: sheet, /** Why Cast is off for want of a slot, to say in the row's opened part. */ offReason: live && noSlot ? 'No spell slot left.' : null };
}
