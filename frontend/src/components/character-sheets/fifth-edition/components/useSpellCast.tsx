/**
 * The cast flow of one spell, shared by the Spells tab's rows and the Cast
 * rows of a weapon's "Can be added" block (AttacksList): the Cast button and,
 * apart from it, what it opens below: the armor question, the Cast at block
 * (CastPicker: slot or ritual, casting options, the dice) and the questions the
 * rules ask after it. Moved out of SpellcastingBlock.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Users, WandSparkles } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import api from '@/services/api';
import ElementIcon from '@/components/ui/ElementIcon';
import TogglePill from '@/components/ui/TogglePill';
import { AutomationHint, Block, BlockHeader, BlockStack, Button, DamageTypeIcon, Hint, OnOff, RollEntry, StatusPill, damageTypeName, type StatusPillTone } from '@/components/ui';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { usePending } from '@/hooks/usePending';
import { levelName, castLevels, type SlotAutomation, concentrationOnCast, spendsOnCast, unproficientArmor } from '@/utils/sheetMechanics';
import { spellcastingAbilityKey, spellcastingAbilityModifier } from '@/utils/rules/fifthEdition';
import { higherLevelsText, readTargetBase, readTargetScaling, withoutHigherLevels } from '@/utils/spells';
import { damagePurpose, healPurpose } from '@/utils/rollPurposes';
import { NO_DAMAGE_ON_CAST, readHigherLevel, spellDamage, spellHealing, type DamagePart } from '@/utils/spellDice';
import { spellHeal, type SpellHeal } from '@/utils/spellHeal';
import {
  extendedDuration, knownMetamagic, metamagicProblem, metamagicTotal, namedCostAfter, overchannelProblem, overchannelSelfDamage, readDamageType, ritualCastable,
  spellTermText, withSpellDamageMods, OVERCHANNEL, SORCERY_POINTS, type CastFacts, type DamageRollPart, type InnateSpell, type Metamagic, type SourcedModifier,
} from '@/utils/rules/effects';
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


type CastStep = { kind: 'level' } | { kind: 'slot'; level: number } | { kind: 'use' } | { kind: 'concentration'; level: number | null; spend: boolean };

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

/** The casting options picked in the Cast at block (castingOptions.ts). */
interface CastOptions { metamagic: Metamagic[]; overchannel: boolean }

/** What a cast at one level rolls, for the Cast at block to show before the cast: the heal and the damage. */
interface CastPreview {
  heal: (SpellHeal & { purpose: string; /** The expression without the dice at their highest, for the headline and the die. */ plain: string; chips: Array<{ text: string; tone: StatusPillTone }>; notes: string[] }) | null;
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

/** "1st", or the bare number where nine levels must share the row with no room for the suffix. */
const levelWord = (level: number, many: boolean) => (many ? String(level) : levelName(level).replace(' level', ''));

/**
 * "Cast at" (approved heal-chip mock, round 7): the slot as a one-of-N toggle over the width (a level with none left
 * greyed, Ritual where the spell has it), what is left and what a higher slot adds; the heal the cast rolls as a die
 * and its formula, its terms as chips with what they come from, and the Automation tile that decides it. It ends with a
 * footer like a dialog's (owner 21.12.): Cancel and Cast (at the chosen level). Then the questions the rules ask, as before,
 * their buttons in the same footer:
 * spend the slot (suggest mode) and end the concentration held (suggest mode, for a concentration spell). A cantrip
 * comes here only for the second question. A spell a feature gives without a slot (`innate`) asks to spend its own
 * use instead of a slot (suggest mode, where it has a count) and then the second question.
 */
function CastPicker({ spell, linked, spellcasting, sheet, live, held, build, preview, cantrip, innate, healsOther, onHealsOther, onRollDamage, onClose, upcast, targets }: {
  /** What a higher slot adds (upcastWords), null where nothing is known. */ upcast: string | null;
  /** The targets a cast at the spell's level has and how many more per slot level, read from its text (Hold Person 1 + 1); null where not known. */ targets: { base: number; per: number; kind: string } | null;
  spell: Spell; linked: SpellSummary | null; spellcasting: Spellcasting; sheet?: FifthEditionCharacterData; live: SheetLive; held: FifthEditionConcentration | null;
  build: (slotLevel: number | null, spend: boolean, keepConcentration: boolean, options?: CastOptions) => CastRequest; preview: (slotLevel: number | null) => CastPreview;
  cantrip: boolean; innate?: { asksUse: boolean }; healsOther: boolean; onHealsOther: (on: boolean) => void; onRollDamage?: SheetRollHandler; onClose: () => void;
}) {
  const noteId = useId();
  const mode = spendsOnCast(live.slotsOnCast);
  const auto = live.slotsOnCast === 'auto';
  const asksToEnd = !!spell.concentration && concentrationOnCast(live.concentrationMode, held, spell.name) === 'ask';
  const asksOnly = cantrip || (!!innate && !innate.asksUse);
  // An innate spell asked only about concentration spends its use as the slot rule says (auto spends, manual leaves it).
  const [asked, setStep] = useState<CastStep>(innate?.asksUse ? { kind: 'use' } : asksOnly ? { kind: 'concentration', level: null, spend: !!innate && mode === 'spend' } : { kind: 'level' });
  const levels = castLevels({ spellcasting }, spell.level);
  const blocked = (left: number) => mode !== 'leave' && left === 0;
  // A ritual only where the sheet's class casts it as one (castingOptions.ts ritualCastable); kept by hand (manual) or without the sheet, as the spell says.
  const ritual = sheet && mode !== 'leave' ? ritualCastable(sheet, spell) : spell.ritual;
  const free = levels.find(({ left }) => !blocked(left));
  const fallback = free ? String(free.level) : ritual ? 'ritual' : '';
  const offered = (value: string) => (value === 'ritual' ? ritual : levels.some(({ level: l, left }) => String(l) === value && !blocked(left)));
  const [kept, setChosen] = useState(fallback);
  // A level spent elsewhere meanwhile does not stay chosen.
  const chosen = offered(kept) ? kept : fallback;
  const gone = (asked.kind === 'slot' || (asked.kind === 'concentration' && asked.spend)) && asked.level !== null && !offered(String(asked.level));
  const step: CastStep = gone ? { kind: 'level' } : asked;
  const [metamagic, setMetamagic] = useState<Metamagic[]>([]);
  const [overchannel, setOverchannel] = useState(false);
  // Only what is still offered at the level chosen goes with the cast (a pill hidden by a later choice is not sent).
  const send = (slotLevel: number | null, spend: boolean, keep = false) => { live.cast(build(slotLevel, spend, keep, { metamagic: picked, overchannel: overchanneled })); onClose(); };
  const afterSlot = (level: number | null, spend: boolean) => (asksToEnd ? setStep({ kind: 'concentration', level, spend }) : send(level, spend));
  const choose = (level: number) => (mode === 'ask' ? setStep({ kind: 'slot', level }) : afterSlot(level, mode === 'spend'));
  const commit = () => (chosen === 'ritual' ? afterSlot(null, false) : choose(Number(chosen)));
  // Focus goes into the window when it opens, and again when a question replaces what was focused.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), [step.kind]);
  const level = chosen && chosen !== 'ritual' ? Number(chosen) : null;
  const shown = preview(level);
  const heal = shown.heal;
  const many = levels.length + (ritual ? 1 : 0) > 6;
  const options = [...levels.map(({ level: l }) => [String(l), levelWord(l, many)] as const), ...(ritual ? [['ritual', 'Ritual'] as const] : [])];
  // The slots left stand in the level heads above and on the segments (Robin 18.12.: no doubled facts); what a higher slot adds is the Upcast line.
  const note = chosen ? '' : 'No spell slot is left.';
  const count = targets && level !== null ? targets.base + targets.per * Math.max(0, level - spell.level) : null;
  // Casting options (castingOptions.ts): the sheet's Metamagic that fits the spell, and Overchannel; only fitting ones are offered.
  const castLevel = level ?? spell.level;
  const facts: CastFacts = {
    level: castLevel, range: linked?.range ?? spell.range, duration: linked?.duration ?? spell.duration, castingTime: castingTimeOf({ spell, linked }),
    save: !!linked?.saveAbility, damage: !!linked?.damage, area: !!linked?.area,
  };
  const fitting = sheet ? knownMetamagic(sheet).filter((o) => !metamagicProblem(o, facts)) : [];
  const overchannels = !!sheet && !overchannelProblem(sheet, { level: castLevel, damage: !!linked?.damage, classes: linked?.classes });
  const picked = metamagic.filter((o) => fitting.includes(o));
  const cost = metamagicTotal(picked, castLevel);
  const spent = sheet && cost > 0 ? namedCostAfter(collectSheetFeatures(sheet), SORCERY_POINTS, cost, sheet) : null;
  // One option per cast; Empowered Spell may join another.
  const toggle = (o: Metamagic) => setMetamagic((on) => (on.includes(o) ? on.filter((x) => x !== o) : o === 'Empowered Spell' ? [...on, o] : [...on.filter((x) => x === 'Empowered Spell'), o]));
  // Overchannel as it goes with the cast: picked and still offered at the level chosen.
  const overchanneled = overchannel && overchannels;
  const selfDice = overchanneled ? overchannelSelfDamage(castLevel, sheet?.overchannelUsed ?? 0) : null;
  const self = heal?.selfTerms.reduce((sum, term) => sum + term.amount, 0) ?? 0;
  const automation = (
    <AutomationHint ruleKey="slotsOnCast">
      {auto ? (heal ? 'Slot and roll are set by the app.' : 'The slot is set by the app.') : mode === 'ask' ? 'The app asks before it spends the slot.' : 'Slots and rolls are kept by hand.'}
    </AutomationHint>
  );
  // With nothing else in the window the note belongs to the slot's block, 12 px under it; after rolls and options it stands apart.
  const alone = count === null && !fitting.length && !overchannels && !heal && !shown.damage.length;
  return (
    <div data-cast-picker ref={box} role="group" aria-label={`Cast ${spell.name}`} tabIndex={-1} className="@container mt-4 pb-3 ml-[var(--row-text,3.25rem)] text-sm text-ink outline-none"
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose(); } }}>
      {step.kind === 'level' && (<>
        <BlockStack>
          <Block>
            <BlockHeader as="div" icon={WandSparkles}>Cast at</BlockHeader>
            <ChoiceSegments label={`Spell slot for ${spell.name}`} hideLabel value={chosen} options={options} onChange={setChosen} describedBy={note ? noteId : undefined}
              disabledValues={levels.filter(({ left: n }) => blocked(n)).map(({ level: l }) => String(l))} />
            {note && <Hint id={noteId}>{note}</Hint>}
            {upcast && !cantrip && <UpcastLine words={upcast} trim />}
            {alone && automation}
          </Block>
          {count !== null && targets && (
            <RollEntry expression="" headline={`${count} ${count === 1 ? 'target' : 'targets'}`} at={level !== null ? `at ${levelName(level)}` : undefined}
              label={`${count} targets`} symbol={<Users className="size-6" strokeWidth={1.6} />}>
              {targets.kind === 'target' || targets.kind === 'creature' ? 'Creatures' : `${targets.kind.charAt(0).toUpperCase()}${targets.kind.slice(1)}s`}
            </RollEntry>
          )}
          {(fitting.length > 0 || overchannels) && (
            <Block>
              <BlockHeader as="div" icon={WandSparkles}>Casting options</BlockHeader>
              <div className="flex flex-wrap gap-1.5">
                {fitting.map((o) => <TogglePill key={o} on={picked.includes(o)} onToggle={() => toggle(o)} data-cast-option={o}>{o}</TogglePill>)}
                {overchannels && <TogglePill on={overchannel} onToggle={() => setOverchannel((on) => !on)} data-cast-option={OVERCHANNEL}>{OVERCHANNEL}</TogglePill>}
              </div>
              <Hint>{[
                fitting.length > 0 && 'One Metamagic option per spell, Empowered Spell may join it.',
                cost > 0 && (spent && 'problem' in spent ? `${spent.problem}.` : `Costs ${cost} sorcery point${cost === 1 ? '' : 's'}.`),
                overchanneled && (selfDice ? `Most damage. You take ${selfDice} necrotic damage.` : 'Most damage. The first use after a long rest does not hurt you.'),
              ].filter(Boolean).join(' ')}</Hint>
            </Block>
          )}
          {heal && (
            <RollEntry expression={heal.plain} headline={rollHeadline(heal.plain)} at={level !== null ? `at ${levelName(level)}` : undefined}
              label={`Roll healing ${heal.expression} for ${spell.name}`} onRoll={onRollDamage && (() => void onRollDamage(heal.expression, heal.purpose))} dieAttrs={sheetRoll}>
              {dieForExpression(heal.plain) === null ? (auto ? 'Healing. It is added with the cast.' : 'Healing') : auto ? 'Healing. Tap the die to roll it, it also rolls with the cast.' : 'Healing. Tap the die to roll it.'}
            </RollEntry>
          )}
          {heal && (heal.chips.length > 0 || heal.notes.length > 0) && (
            <Block>
              {heal.chips.length > 0 && <div className="flex flex-wrap gap-1.5">{heal.chips.map((chip) => <StatusPill key={chip.text} size="md" tone={chip.tone}>{chip.text}</StatusPill>)}</div>}
              {heal.notes.length > 0 && <Hint>{heal.notes.join(' ')}</Hint>}
            </Block>
          )}
          {heal && self > 0 && (
            auto ? (
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-base leading-5 font-medium text-ink">Heals another creature</div>
                  <p id={`${noteId}-self`} className="mt-1.5 text-[13px] leading-[18px] text-ink-muted">{heal.selfTerms.map((t) => t.label).join(', ')}: you regain {self} HP as well.</p>
                </div>
                <OnOff label="Heals another creature" checked={healsOther} onChange={onHealsOther} describedBy={`${noteId}-self`} />
              </div>
            ) : <Hint>{heal.selfTerms.map((t) => t.label).join(', ')}: you regain {self} HP as well when this heals another creature.</Hint>
          )}
          {shown.damage.map((part) => (
            <RollEntry key={part.expression + part.type} expression={part.expression} headline={rollHeadline(part.expression)} damageType={readDamageType(part.type)} at={level !== null ? `at ${levelName(level)}` : undefined}
              label={`Roll damage ${part.expression}${part.type ? ` ${part.type}` : ''} for ${spell.name}`} onRoll={onRollDamage && (() => void onRollDamage(part.expression, part.purpose, typedPart(part)))} dieAttrs={sheetRoll}>
              <DamageTypeName type={part.type} />
            </RollEntry>
          ))}
          {!alone && automation}
        </BlockStack>
        <div className={WINDOW_ACTIONS}>
          <Button variant="soft" onClick={onClose}>Cancel</Button>
          <Button variant="soft-accent" disabled={!chosen} onClick={commit}>Cast</Button>
        </div>
      </>)}
      {step.kind === 'use' && (<>
        <BlockHeader as="div" icon={WandSparkles}>Spend a use of {spell.name}?</BlockHeader>
        <div className={WINDOW_ACTIONS}>
          <Button variant="soft" onClick={onClose}>Cancel</Button>
          <Button variant="soft" onClick={() => afterSlot(null, false)}>Just log it</Button>
          <Button variant="soft-accent" onClick={() => afterSlot(null, true)}>Spend use</Button>
        </div>
      </>)}
      {step.kind === 'slot' && (<>
        <BlockHeader as="div" icon={WandSparkles}>Spend a {levelName(step.level).replace(' level', '-level')} slot?</BlockHeader>
        <div className={WINDOW_ACTIONS}>
          <Button variant="soft" onClick={() => setStep({ kind: 'level' })}>Back</Button>
          <Button variant="soft" onClick={() => afterSlot(step.level, false)}>Just log it</Button>
          <Button variant="soft-accent" onClick={() => afterSlot(step.level, true)}>Spend slot</Button>
        </div>
      </>)}
      {step.kind === 'concentration' && (<>
        <BlockHeader as="div" icon={WandSparkles}>End concentration on {held?.spell}?</BlockHeader>
        <div className={WINDOW_ACTIONS}>
          <Button variant="soft" onClick={() => (asksOnly ? onClose() : innate ? setStep({ kind: 'use' }) : setStep({ kind: 'level' }))}>{asksOnly ? 'Cancel' : 'Back'}</Button>
          <Button variant="soft" onClick={() => send(step.level, step.spend, true)}>Keep it</Button>
          <Button variant="soft-accent" onClick={() => send(step.level, step.spend, false)}>End it</Button>
        </div>
      </>)}
    </div>
  );
}

/** The armor question before a cast in suggest mode, its buttons in the cast window's footer. */
function ArmorAsk({ name, reason, onCast, onClose }: { name: string; reason: string; onCast: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  return (
    <div ref={box} role="group" aria-label={`Cast ${name}`} tabIndex={-1} data-cast-confirm className="@container mt-3 pb-3 pl-[var(--row-text,3.25rem)] outline-none"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <Hint className="text-ink">{reason}. Cast anyway?</Hint>
      <div className={WINDOW_ACTIONS}>
        <Button variant="soft" onClick={onClose}>Cancel</Button>
        <Button variant="soft-accent" onClick={onCast}>Cast</Button>
      </div>
    </div>
  );
}

/** A spell's damage roll as the typed part it carries: each damage entry is a roll of its own. */
export const typedPart = (part: Pick<DamagePart, 'expression' | 'type'>): DamageRollPart[] => [{ expression: part.expression, type: readDamageType(part.type) }];

/** A spell's damage with the sheet's spell modifiers in it (Empowered Evocation, Elemental Affinity); each part names what it was given. */
export function modifiedDamage(parts: DamagePart[], spell: Spell, linked: SpellSummary | null, level: number, sheet: FifthEditionCharacterData | undefined, mods: readonly SourcedModifier[]) {
  return withSpellDamageMods(parts, sheet, mods, { level, school: linked?.school ?? spell.school, classes: linked?.classes, name: spell.name });
}

/**
 * What a higher slot adds, as the Upcast line words it (Robin 18.12., 01/01b): from the parsed scaling (dice per level, darts or rays per
 * level, targets per level read from the higher-level text), else that text whole, else "no extra effect". Null where the text is not
 * known (still loading, or withheld from this viewer) or for a cantrip, whose growth is its own line.
 */
export function upcastWords(level: number, linked: Pick<SpellSummary, 'higherLevel' | 'projectilesPerSlot' | 'damage' | 'healing'> | null, higherText: string | null | undefined): string | null {
  if (level < 1 || !linked) return null;
  const above = `above ${levelName(level).replace(' level', '')}`;
  const step = readHigherLevel(linked.higherLevel);
  if (step?.kind === 'slot') {
    const what = linked.healing ? ' healing' : (/^\s*\d*d\d+(?:[+-]\d+)?\s+([a-z]+)/i.exec(linked.damage ?? '')?.[1] ?? '').replace(/^(.)/, ' $1').toLowerCase();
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
          ? <>{m[1]} <span className="inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]"><DamageTypeIcon type={m[2] as DamageType} size={14} named /></span> {m[3]}</>
          : words}
      </span>
    </p>
  );
}

/**
 * The Cast button: style B's soft button (Button variant soft: 44 px, radius 10, the fill, 16 px semibold) as wide as its slot. While its
 * window is open it is invisible and keeps the slot: the window's footer finishes the cast (owner 21.12.).
 */
const CAST_BUTTON = 'inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-[10px] bg-fill px-1 text-base font-semibold text-ink whitespace-nowrap enabled:hover:bg-fill-on transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';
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
 * One spell's cast: `button` is the row's Cast button (null without `live`), `panel` what it opens, to stand under the row's text;
 * `upcast` what a higher slot adds. `single`, where several rows share one window (a weapon's Cast rows): this row's is open only
 * while it is `mine`, and opening it takes it with `claim`. `open`: the row's details show too, which read the Upcast line.
 */
export function useSpellCast({ spell, linked, innate, spellcasting, sheet, live, held, mods, castBlock, characterLevel, campaignId, open = false, onRollDamage, single }: {
  spell: Spell; linked: SpellSummary | null; innate?: InnateSpell; spellcasting: Spellcasting; sheet?: FifthEditionCharacterData; live?: SheetLive; held: FifthEditionConcentration | null;
  mods: readonly SourcedModifier[]; castBlock: CastBlock | null; characterLevel: number; campaignId?: string | null; open?: boolean; onRollDamage?: SheetRollHandler;
  single?: { mine: boolean; claim: () => void };
}) {
  // The armor question or the Cast at block.
  const [stage, setStage] = useState<'ask' | 'pick' | null>(null);
  const mine = single?.mine ?? true;
  const picking = mine && stage === 'pick';
  const askingCast = mine && stage === 'ask';
  const show = (next: 'ask' | 'pick') => { single?.claim(); setStage(next); };
  // A cantrip casts straight from the row: one cast at a time, so a double click logs and rolls it once.
  const casting = usePending();
  // Closing the window hands the focus back to the row's button, once that is visible again and, after a cast at once, enabled again.
  const trigger = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const close = () => { refocus.current = true; setStage(null); };
  useLayoutEffect(() => {
    if (!refocus.current || picking || askingCast || casting.pending('cast')) return;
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
  const reads = !!linked && !innate && spell.level > 0 && !parsedUpcast && (open || picking);
  const higherText = parsedUpcast ? null : readDescription === undefined ? undefined : higherLevelsText(readDescription);
  const upcast = innate ? null : upcastWords(spell.level, linked, higherText);
  const scaling = upcast ? readTargetScaling(higherText) : null;
  const base = scaling && readDescription ? readTargetBase(withoutHigherLevels(readDescription), scaling.kind) : null;
  const targets = scaling && base !== null ? { ...scaling, base } : null;

  // The heal a cast at `slotLevel` rolls (utils/spellHeal.ts): the spell's dice at the slot, the ability modifier and the sheet's healing
  // modifiers, with its purpose for the log (the level, the ability's term, the features' terms) and what the Cast at block shows of it.
  const abilityKey = spellcastingAbilityKey(sheet?.spellcasting?.ability);
  const ability = abilityKey ? abilityKey.slice(0, 3).toUpperCase() : 'Ability';
  const healAt = (slotLevel: number | null): CastPreview['heal'] => {
    if (!linked?.healing) return null;
    const input = { healing: linked.healing, higherLevel: linked.higherLevel, spellLevel: spell.level, slotLevel };
    const healed = spellHeal({ ...input, abilityMod: sheet ? spellcastingAbilityModifier(sheet) : 0, mods, school: linked.school ?? spell.school, classes: linked.classes });
    if (!healed) return null;
    const abilityTerm = healed.abilityMod ? `${ability} ${signed(healed.abilityMod)}` : null;
    const level = slotLevel ?? spell.level;
    // What each feature's term is made of, from its rule (Disciple of Life: 2 plus the slot level), and what makes the dice count at their highest.
    const notes = mods.flatMap(({ source, modifier }) => (modifier.kind === 'spellMod' && modifier.mod.do === 'heal' && modifier.mod.to === 'target' && healed.terms.some((t) => t.label === source.name)
      ? [`${source.name} adds ${modifier.mod.flat}${modifier.mod.plusSpellLevel ? ' plus the slot level' : ''} to each healing spell${modifier.mod.plusSpellLevel ? `, here ${modifier.mod.flat}\u00a0+\u00a0${level}` : ''}.`] : []));
    return {
      ...healed,
      purpose: healPurpose(spell.name, [...(slotLevel !== null ? [levelName(slotLevel)] : []), ...(abilityTerm ? [abilityTerm] : []), ...healed.terms.map(spellTermText), ...(healed.maximizedBy ? [`${healed.maximizedBy}: highest`] : [])].join(', ') || undefined),
      plain: [spellHealing(input)!.expression, ...(healed.abilityMod ? [signed(healed.abilityMod)] : []), ...healed.terms.map((t) => signed(t.amount))].join(''),
      chips: [
        ...(abilityTerm ? [{ text: abilityTerm, tone: 'muted' as const }] : []),
        ...healed.terms.map((t) => ({ text: spellTermText(t), tone: 'brand' as const })),
        ...(healed.maximizedBy ? [{ text: `${healed.maximizedBy}, maximised`, tone: 'ok' as const }] : []),
      ],
      notes: [...notes, ...(healed.maximizedBy ? [`${healed.maximizedBy} counts every die at its highest.`] : [])],
    };
  };
  // What the Cast at block shows for a level: the heal, and the damage the spell does at it with the sheet's spell modifiers.
  const preview = (slotLevel: number | null): CastPreview => ({
    heal: healAt(slotLevel),
    damage: linked?.damage ? modifiedDamage(spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, spellLevel: spell.level, slotLevel, characterLevel }), spell, linked, slotLevel ?? spell.level, sheet, mods)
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
    const raised = at !== null && (at > spell.level || overchannel) && linked?.damage && !NO_DAMAGE_ON_CAST.has(linked.name)
      ? spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, spellLevel: spell.level, slotLevel: at, characterLevel })[0] : undefined;
    const grown = raised && modifiedDamage([raised], spell, linked, at!, sheet, mods)[0];
    // Healing rolls with the cast where Spell slots on cast is auto (heal-chip Q3 a); otherwise the player taps its die in the Cast at block.
    const healed = live?.slotsOnCast === 'auto' ? healAt(at) : null;
    return {
      name: spell.name, spellLevel: spell.level, slotLevel: innate ? null : slotLevel,
      // Quickened Spell makes it a bonus action; a ritual takes 10 minutes more, no action of the turn.
      ...(metamagic.includes('Quickened Spell') ? { cost: 'bonus' as const } : !innate && slotLevel === null && spell.level > 0 ? {} : spellCost(castingTime)?.cost ? { cost: spellCost(castingTime)!.cost } : {}),
      ...(metamagic.length ? { metamagic } : {}), ...(overchannel ? { overchannel: true } : {}),
      ...(healed ? { heal: {
        expression: healed.expression, terms: healed.terms, selfTerms: healed.selfTerms, ...(healed.maximizedBy ? { maximizedBy: healed.maximizedBy } : {}),
        purpose: healed.purpose, ...(healsOther && healed.selfTerms.length ? { healsOther: true } : {}),
      } } : {}), ritual: !innate && slotLevel === null && spell.level > 0, spend: innate ? spend && !!innate.uses : spend,
      ...(innate ? { innate: { key: innate.key, source: innate.source, level: innate.level } } : {}),
      ...(grown ? { damage: { expression: grown.expression, purpose: damagePurpose(spell.name, [levelName(at!), ...grown.terms.map(spellTermText)].join(', ')), damageParts: typedPart(grown) } } : {}),
      ...(spell.concentration ? { concentration: { spell: spell.name, ...(spell.librarySpellId ? { librarySpellId: spell.librarySpellId } : {}), ...(lasts ? { duration: lasts } : {}) }, keepConcentration } : {}),
    };
  };
  // A cantrip and an innate spell cast at once, unless the rules ask something first: to end the concentration held, or (innate, with a count) whether to spend its use.
  const spendMode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  const innateAsks = !!innate?.uses && spendMode === 'ask';
  const cantripAsks = !!live && (spell.level === 0 || !!innate) && !!spell.concentration && concentrationOnCast(live.concentrationMode, held, spell.name) === 'ask';
  const castsAtOnce = (spell.level === 0 || !!innate) && !cantripAsks && !innateAsks;
  const noUseLeft = !!innate?.uses && innateLeft === 0 && spendMode === 'spend';
  const castNow = () => (castsAtOnce ? void casting.run('cast', () => live?.cast(build(null, !!innate && spendMode === 'spend', false))) : show('pick'));
  const pressCast = () => (castBlock?.mode === 'suggest' ? show('ask') : castNow());

  const button = live ? (
    <button ref={trigger} type="button" aria-expanded={!castsAtOnce ? picking : undefined} aria-label={`Cast ${spell.name}`} className={cn(CAST_BUTTON, (picking || askingCast) && 'invisible -my-0.5')}
      disabled={castBlock?.mode === 'auto' || casting.pending('cast') || noUseLeft} title={noUseLeft ? 'No use left' : undefined} aria-describedby={castBlock?.id}
      onClick={pressCast}>
      <span className={CAP}>Cast</span>
    </button>
  ) : null;
  const panel = (
    <>
      {reads && linked && <HigherTextRead campaignId={campaignId ?? null} spellId={linked.id} onRead={setReadDescription} />}
      {live && askingCast && castBlock && (
        <ArmorAsk name={spell.name} reason={castBlock.reason} onCast={() => { close(); castNow(); }} onClose={close} />
      )}
      {live && picking && <CastPicker upcast={upcast} targets={targets} spell={spell} linked={linked} spellcasting={spellcasting} sheet={sheet} live={live} held={held} build={build} preview={preview} cantrip={spell.level === 0} innate={innate ? { asksUse: innateAsks } : undefined}
        healsOther={healsOther} onHealsOther={setHealsOther} onRollDamage={onRollDamage} onClose={close} />}
    </>
  );
  return { button, panel, upcast, preview, /** Whether the panel draws anything (the armor question or the Cast at block). */ panelOpen: !!live && (askingCast || picking) };
}
