// Added for Mistwarden on 2026-12-23.
/** One spell of the Spells tab: its SheetRow, with Cast or End, and in prepare mode a ring that chooses. */

import { cloneElement, memo, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightFromLine, Clock, Hand, Heart, Hourglass, Lock, Ruler, ShieldCheck } from 'lucide-react';
import { useSpellAoE } from '@/components/character-sheets/fifth-edition/components/PlaceSpellArea';
import { UsePips } from '@/components/character-sheets/fifth-edition/components/FeatureUses';
import { LibraryChangedNotice } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import {
  DamageTypeName, castingTimeOf, rollHeadline, spellCost, typedPart, useSpellCast, type CastBlock,
} from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import { damageAddsUp } from '@/utils/spellDice';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { sheetRoll, type SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import Markdown from '@/components/common/Markdown';
import SheetRow, { SheetRowButton, type SheetFact } from '@/components/sheet/SheetRow';
import { RollEntry } from '@/components/ui';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import { ChoiceRing } from '@/components/ui/ChoiceRing';
import { PlaceAreaButton } from '@/components/sheet/AreaRow';
import type { SpellAim } from '@/components/sheet/target/useSpellAim';
import { useTargets } from '@/stores/targetStore';
import { RING_TONE } from '@/utils/spellKinds';
import StateIcon from '@/components/ui/StateIcon';
import RuleText from '@/components/ui/RuleText';
import type { RuleFigures } from '@/utils/ruleTerms';
import { spellFigures } from '@/utils/spellFigures';
import { useAskTwice } from '@/hooks/useAskTwice';
import { spellTextQuery } from '@/utils/spellTextQuery';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { cn } from '@/utils/cn';
import { tourAnchor } from '@/components/campaign/tour/tourSteps';
import { rangeInBrief, spellSource, spellSymbol } from '@/utils/libraryRowContent';
import { libraryChanged } from '@/utils/libraryRows';
import { formatFormula } from '@/utils/rollFormula';
import { attackPurpose } from '@/utils/rollPurposes';
import { readDamageType, spellRangeOf, spellTermText, type SourcedModifier } from '@/utils/rules/effects';
import { abilityCode } from '@/utils/libraryRowMeta';
import { levelName } from '@/utils/sheetMechanics';
import { removeSpell } from '@/utils/sheetSpells';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { castAttack, castSaveDC } from '@/utils/castNumbers';
import { spellKind } from '@/utils/spellKinds';
import { durationInBrief, higherLevelLine, higherLevelsText, withoutHigherLevels } from '@/utils/spells';
import { ClassMark } from './ClassHead';
import { concentratesOnRow, markOf, type SpellsRow } from './model';
import AbilityWord, { ICON_ON_CAPS_14, ICON_ON_CAPS_18, VALUE_WORD } from '@/components/ui/AbilityWord';
import { BARS } from '@/components/sheet-head/HeadAbilities';
import Tooltip from '@/components/ui/Tooltip';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, spellcastingAbilityKey, type AbilityKey } from '@/utils/rules/fifthEdition';
import type { Ability } from '@/utils/levelUp';
import '@/styles/note-markdown.css';

export const PART = cn('mr-1.5 inline size-4.5', ICON_ON_CAPS_18);
/** The opened spell's two dice as the sheet's attacks draw theirs (tab-sheet/fight): 40 px, soft fill, ink, a step lighter than the opened surface. */
const ROLL = 'grid-cols-[2.5rem_minmax(0,1fr)] [&>button]:size-10! [&>button]:rounded-lg! [&>button]:bg-fill! [&>button]:hover:bg-hover! [&>button]:text-ink! [&>button]:ring-0! [&>button_svg]:size-6!';
const TRIM = '[text-box:trim-both_cap_alphabetic]';
const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** A spell without an effect has the row's own quiet ring. */
export function ringOf(spell: Parameters<typeof spellKind>[0]) {
  const kind = spellKind(spell);
  return kind === 'plain' ? undefined : kind;
}

/** "Fire damage"; null for a type the app does not know. */
function kindWord(type: string) {
  const known = readDamageType(type);
  if (!known) return null;
  return `${damageTypeName(known)} damage`;
}

export function SpellSymbol({ row }: { row: SpellsRow }) {
  const { icon: Icon, src, damage } = spellSymbol({ ...row.spell, ...row.linked, school: row.linked?.school ?? row.spell.school });
  if (Icon) return <Icon aria-hidden="true" />;
  if (damage) return <DamageTypeIcon type={damage} size={20} />;
  return src ? <span aria-hidden="true" className="size-5 bg-current" style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain' }} /> : null;
}

export interface SpellLineProps {
  row: SpellsRow;
  /** The row's key in the tab, and the way to targets on the map; null where a cast has none. */
  rowKey: string;
  aim: SpellAim | null;
  sheet: FifthEditionCharacterData;
  live?: SheetLive;
  mods: readonly SourcedModifier[];
  castBlock: CastBlock | null;
  campaignId: string | null;
  unprepared: boolean;
  /** With two or more casting classes, the row's class; its ability where the head does not show it. */
  castWith?: { cls?: string; ability?: AbilityKey };
  open: boolean;
  onToggle: () => void;
  /** Opens the window of a feature's pick, to put another spell in its place. */
  onRepick: (key: string) => void;
  onRollAttack?: SheetRollHandler;
  onRollDamage?: SheetRollHandler;
  /** Prepare mode: the ring in place of Cast; `locked` is a spell always prepared. `source`: whose list it is on, or what gives it. */
  prepare?: { on: boolean; locked: boolean; source?: string; set: (on: boolean) => void };
}

/** Preparing, a press on one ring must not draw the class's whole list again: a row stays while its own choice, its opening and the sheet do. */
const unchanged = (a: SpellLineProps, b: SpellLineProps) => !!a.prepare && !!b.prepare
  && a.prepare.on === b.prepare.on && a.prepare.locked === b.prepare.locked && a.prepare.source === b.prepare.source
  && a.rowKey === b.rowKey && a.open === b.open && a.sheet === b.sheet && a.live === b.live && a.mods === b.mods && a.row.linked === b.row.linked;

export default memo(SpellLine, unchanged);

function SpellLine({ row, rowKey, aim, sheet, live, mods, castBlock, campaignId, unprepared, castWith, open, onToggle, onRepick, onRollAttack, onRollDamage, prepare }: SpellLineProps) {
  const { spell, linked, innate } = row;
  const held = sheet.concentration ?? null;
  // A long casting that is done is cast by its button, not ended.
  const running = concentratesOnRow(held, row) && !(held?.holding && live?.castingDone);
  const spellcasting = sheet.spellcasting ?? {};
  const tone = ringOf({ ...linked, name: spell.name });
  const aiming = useTargets((t) => t.choice?.source.key === rowKey);
  const area = useSpellAoE(spell.name, spell.librarySpellId, linked);
  const duration = linked?.duration ?? spell.duration;
  const { button, panel, preview, offReason, castSheet = sheet } = useSpellCast({
    spell, linked, innate, spellcasting, sheet, live, held, mods, castBlock, characterLevel: sheet.level ?? 1, campaignId, open, onRollDamage, unprepared,
    aim: aim && {
      source: { key: rowKey, name: spell.name, symbol: <SpellSymbol row={row} />, ...(tone && { ring: RING_TONE[tone] }) }, to: aim,
      area: durationInBrief(duration) === 'Instant' ? null : area,
    },
  });
  // Asked twice: it is saved at once. A running concentration stays, under its own head (utils/sheetSpells).
  const remove = useAskTwice(() => live?.changeSpells?.((stored) => removeSpell(stored, row.index, spell.name, spell.librarySpellId)));
  const client = useQueryClient();
  const full = useQuery({ ...spellTextQuery(campaignId, linked?.id ?? ''), enabled: open && !!linked });

  const time = castingTimeOf(row);
  const range = spellRangeOf({ name: spell.name, range: linked?.range ?? spell.range, attackType: linked?.attackType }, mods);
  const cast = preview(innate?.level ?? null);
  const fixed = /^(\d+) ([a-z]+)$/i.exec(linked?.damage ?? '');
  const dice = cast.heal ? [{ expression: rollHeadline(cast.heal.expression) }]
    : cast.damage.length ? cast.damage.map(({ expression, type }) => ({ expression, type }))
      : fixed ? [{ expression: fixed[1]!, type: fixed[2]! }] : null;
  const dc = castSaveDC(castSheet);
  const save = linked?.saveAbility;
  const reach = range ? rangeInBrief(range) : null;

  const parts: React.ReactNode[] = [];
  if (innate || row.slotsBy) parts.push(innate?.source ?? row.slotsBy!);
  // The lock and one word: with "Always prepared" spelled out, the line wraps beside Concentration.
  else if (!prepare && spell.alwaysPrepared && spell.level > 0) parts.push(<><Lock className={PART} aria-hidden="true" />Always</>);
  // Opened, the facts below say casting time, range and duration.
  const length = spellCost(time);
  if (length && !length.cost && !open) parts.push(`${length.label} to cast`);
  // Only what the effect's own data says in a flat number. It is the key fact, so the distance stays in the opened row.
  const before = parts.length;
  for (const mod of srdSpellEffect(spell.name)?.modifiers ?? []) {
    if (mod.kind !== 'bonus' || typeof mod.amount !== 'number') continue;
    if (mod.target === 'ac') parts.push(`${mod.amount < 0 ? '−' : '+'}${Math.abs(mod.amount)} AC`);
    if (mod.target === 'hpMax') parts.push(`+${mod.amount} hit points`);
  }
  const numbered = parts.length > before;
  if (dice) {
    // Darts and rays are each their own dice.
    const each = !cast.heal && (linked?.projectiles ?? 1) > 1 ? `${linked!.projectiles} \u00d7 ` : '';
    // Alternatives (Spirit Guardians' radiant or necrotic) stand apart: a plus only where they add up.
    const apart = !cast.heal && dice.length > 1 && !damageAddsUp(spell.name, linked?.damageAddsUp);
    if (cast.heal) parts.push(<><DiceTerm groups={dice} size={18} tap={false} /><Heart role="img" aria-label="Healing" className={cn('ml-1 inline size-4.5 text-success-ink', ICON_ON_CAPS_18)} /></>);
    else for (const groups of apart ? dice.map((one) => [one]) : [dice]) parts.push(<>{each}<DiceTerm groups={groups} size={18} tap={false} /></>);
  }
  if (save) parts.push(<><ShieldCheck className={PART} aria-hidden="true" />DC {dc}<AbilityIcon ability={save} size={18} className={cn(PART, 'ml-1.5')} />{abilityCode(save)}</>);
  if (spell.concentration) parts.push(<><StateIcon name="concentrating" size={18} className={cn(PART, 'text-spirit-ink')} />Concentration</>);
  if (running && !prepare) parts.push('Running');
  const touch = reach === 'Touch' || reach === 'Self';
  const Reach = touch ? ArrowRightFromLine : Ruler;
  const lasts = !dice && !save && !spell.concentration && duration && !/instant/i.test(duration) ? duration : null;
  // Key facts only (the sketch): beside where it is from stands one fact more, and a running spell says no more than that.
  const sourced = !!innate || (!!spell.alwaysPrepared && spell.level > 0);
  const more = () => !open && !running && !(sourced && parts.length > 1);
  // The sketch: how long stands before Touch and Self, after a distance.
  if (lasts && touch && more()) parts.push(lasts);
  if (reach && !numbered && !(reach === 'Self' && parts.length) && more()) parts.push(<><Reach className={PART} aria-hidden="true" />{reach}</>);
  if (lasts && !touch && more()) parts.push(lasts);
  if (innate) parts.push(innate.cost ? `${innate.cost.amount} ${innate.cost.names[0]} (${innate.cost.left} left)` : innate.uses ? `${innate.uses.max - innate.uses.used} of ${innate.uses.max} left` : innate.ritualOnly ? 'Ritual' : 'At will');
  // Preparing, the ring says it.
  if (unprepared && !prepare) parts.push('Not prepared');
  // Added last: they change nothing about which of the facts above find room.
  if (prepare?.source) parts.push(prepare.source);
  const own = castWith?.ability && (FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(castWith.ability)] as Ability);
  if (own) parts.splice(innate || (!prepare && spell.alwaysPrepared && spell.level > 0) ? 1 : 0, 0, <span title={cap(own)}><AbilityIcon ability={own} size={18} className={PART} />{abilityCode(own)}</span>);
  const cls = castWith?.cls;
  // The tooltip's wrapper is a flex box, where the mark's vertical-align does nothing: the wrapper is what stands on the capitals.
  if (cls) parts.unshift(<Tooltip content={cls} tap={false} className={cn('size-4.5', ICON_ON_CAPS_18)}><ClassMark name={cls} className="size-4.5" /><span className="sr-only">{cls}</span></Tooltip>);

  const school = linked?.school ?? spell.school;
  const level = linked?.level ?? spell.level;
  const known = level === 0 ? `${cap(school ?? '')} cantrip` : level > 0 ? `${levelName(level).replace(' ', '-')} ${school?.toLowerCase()}` : cap(school ?? '');
  const kind = school ? `${known}${spell.ritual ? ' (ritual)' : ''}` : spell.ritual ? 'Ritual' : undefined;
  const facts: SheetFact[] = ([
    ['Casting Time', Clock, time], ['Range', Ruler, range], ['Components', Hand, linked?.components], ['Duration', Hourglass, duration],
  ] as const).flatMap(([label, Icon, value]) => (value ? [{ icon: <Icon aria-hidden="true" />, label, value }] : []));
  if (castWith) {
    const by = spellcastingAbilityKey(castSheet.spellcasting?.ability) as Ability | null | undefined;
    const hit = castAttack(castSheet).total;
    facts.push({
      icon: cls ? <ClassMark name={cls} className="size-3.5" />
        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={BARS} /></svg>,
      label: 'Cast with',
      value: (
        <span data-cast-with="" className="parts-line block">
          <span className="library-row-parts">
            {by && <span><AbilityWord ability={by} /></span>}
            <span><ShieldCheck className={cn('mr-1.5 inline size-3.5', ICON_ON_CAPS_14)} aria-hidden="true" />DC {dc}</span>
            <span className={VALUE_WORD}>{hit >= 0 ? `+${hit}` : hit}</span>
          </span>
        </span>
      ),
    });
  }

  const description = linked ? full.data?.description : spell.description;
  const paragraph = description ? higherLevelsText(description) : null;
  // The spell's own paragraph, else the library's words, else what its dice say ("+1d6 per slot level above 3rd").
  const higher = paragraph ?? (/\s[a-z]/i.test(linked?.higherLevel ?? '') ? linked!.higherLevel
    : higherLevelLine({ level }, linked?.higherLevel)?.replace(/^At higher levels: /, ''));
  const text = description && paragraph ? withoutHigherLevels(description) : description;
  const bonus = castAttack(castSheet).total;
  const d20 = `1d20${bonus >= 0 ? '+' : ''}${bonus}`;
  // The description says "your spellcasting ability modifier": the sheet's own numbers stand behind such words (Robin 25.12.).
  const figuresKey = JSON.stringify(spellFigures(castSheet, linked, cast.heal?.terms ?? [], cast.damage));
  const figures = useMemo(() => JSON.parse(figuresKey) as RuleFigures, [figuresKey]);
  const prose = 'prose-notes text-sm leading-5 text-ink-secondary! [&_p]:my-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0';
  // While it runs, the same button ends it (so the focus stays on it), and casting again stands in the opened row.
  const end = running && live && button ? cloneElement(button, {
    'aria-label': `End concentration on ${spell.name}`, 'aria-haspopup': undefined, 'aria-expanded': undefined, 'aria-describedby': undefined,
    'aria-disabled': undefined, disabled: false, title: undefined, onClick: live.endConcentration, onKeyDown: undefined, children: <span className={TRIM}>End</span>,
  }) : null;

  // In the opened row, with what else is pressed there: beside Cast it squeezes the second line.
  const placed = !prepare && area ? <PlaceAreaButton area={area} /> : null;
  /** A row of the class's whole list that the sheet does not have. */
  const listOnly = !!row.list && row.index < 0;
  // On the class's list the ring takes a spell back; Remove would save at once beside an unsaved choice.
  const removable = !!live?.changeSpells && !innate && !row.slotsBy && !(prepare && row.list);
  const repick = live?.changeSpells && innate?.pick ? () => onRepick(innate.key) : undefined;

  const concentrate = live && !prepare && spell.concentration && !running ? () => live.concentrate({ spell: spell.name, librarySpellId: spell.librarySpellId, duration: duration ?? undefined }) : undefined;

  // All of it in the actions slot: SheetRow's text slot is a paragraph, which Markdown's own cannot stand in.
  const body = (
    <div className="flex flex-col gap-3">
      {offReason && <p data-cast-off="" className="text-ink-muted">{offReason}</p>}
      {linked && full.isLoading && <p className="text-ink-muted">Loading description.</p>}
      {text && <div className={prose}><Markdown terms figures={figures}>{text}</Markdown></div>}
      {linked && spell.description && <p className="whitespace-pre-wrap"><RuleText text={spell.description} /></p>}
      {linked && full.data?.description === null && <p className="text-ink-muted">{campaignId ? 'Description available to the DM.' : 'Description available to an administrator.'}</p>}
      {higher && <div><h4 className="mb-1 font-body font-bold text-ink">At Higher Levels</h4><div className={prose}><Markdown terms>{higher}</Markdown></div></div>}
      {linked?.attackType && (
        <RollEntry expression={d20} headline={formatFormula(d20)} label={`Roll spell attack for ${spell.name}, ${d20.slice(4)}`}
          onRoll={onRollAttack && (() => void onRollAttack(d20, attackPurpose(spell.name)))} dieAttrs={sheetRoll} className={ROLL}>Spell attack</RollEntry>
      )}
      {cast.heal && (
        <RollEntry expression={cast.heal.plain} headline={rollHeadline(cast.heal.plain)} label={`Roll healing ${cast.heal.expression} for ${spell.name}`}
          at={<Heart aria-hidden="true" className="size-5 text-success-ink" />}
          onRoll={onRollDamage && (() => void onRollDamage(cast.heal!.expression, cast.heal!.purpose))} dieAttrs={sheetRoll} className={ROLL}>
          Healing
        </RollEntry>
      )}
      {cast.damage.map((part) => (
        <RollEntry key={part.expression + part.type} expression={part.expression} headline={rollHeadline(part.expression)} damageType={readDamageType(part.type)}
          label={`Roll Damage ${part.expression}${part.type ? ` ${part.type}` : ''} for ${spell.name}`}
          onRoll={onRollDamage && (() => void onRollDamage(part.expression, part.purpose, typedPart(part)))} dieAttrs={sheetRoll} className={ROLL}>
          {/* Its purpose under it, as the attack's button has one. A known type's symbol already stands behind the dice. */}
          {kindWord(part.type) ?? <DamageTypeName type={part.type} />}
          {/* What a feature adds is in the figure above: named here (Agonizing Blast). */}
          {part.terms.map((term) => <span key={term.label} className="block text-ink-muted">{spellTermText(term)}</span>)}
        </RollEntry>
      ))}
      {innate?.uses && !innate.cost && <UsePips name={spell.name} uses={innate.uses} onSet={live?.setInnateUsed ? (used) => live.setInnateUsed!(innate.key, used) : undefined} />}
      {linked && !innate && !listOnly && libraryChanged(spell, linked) && <LibraryChangedNotice name={spell.name} />}
      {/* One row, filling the width. */}
      {((end && !prepare) || concentrate || removable || repick || placed) && (
        <div className="mt-1 flex items-center gap-2">
          {end && !prepare && cloneElement(button!, { ref: null, 'aria-label': `Cast ${spell.name} again`, className: cn(button!.props.className, 'min-w-0 flex-1 px-2 text-sm'), children: <span className={TRIM}>Cast again</span> })}
          {concentrate && <SheetRowButton className="min-w-0 flex-1 px-2!" onClick={concentrate}>Concentrate</SheetRowButton>}
          {repick && <SheetRowButton className="min-w-0 flex-1 px-2!" aria-label={`Change ${spell.name}`} onClick={repick}>Change</SheetRowButton>}
          {removable && (
            <SheetRowButton className="min-w-0 flex-1 px-2! text-danger-ink!" onBlur={remove.reset}
              onClick={remove.press} aria-label={remove.asking ? `Confirm removing ${spell.name}` : `Remove ${spell.name}`}>
              {remove.asking ? 'Confirm?' : 'Remove'}
            </SheetRowButton>
          )}
          {placed}
        </div>
      )}
    </div>
  );

  const trailing = prepare ? (
    <span className="-mr-2.5 flex">
      {prepare.locked ? (
        <Tooltip content={`${prepare.source ? `${prepare.source} gives you ${spell.name}.` : 'Always prepared.'} It does not count.`}>
          <span role="img" aria-label="Always prepared" className="-my-0.5 grid size-11 place-items-center text-brand-ink"><Lock className="size-4.5" aria-hidden="true" /></span>
        </Tooltip>
      ) : <ChoiceRing label={`Prepare ${spell.name}`} on={prepare.on} onChange={() => prepare.set(!prepare.on)} />}
    </span>
  ) : button ? <span className="contents [&>button]:w-18! pointer-coarse:[&>button]:min-w-19.5 [&>button]:px-0! [&>button]:text-sm!">{end ?? button}</span> : undefined;

  return (
    <>
      <SheetRow symbol={<SpellSymbol row={row} />} tone={tone} aiming={aiming} mark={markOf(time)} title={spell.name}
        parts={parts} trailing={trailing} dim={!prepare && !running && !!offReason} open={open} onToggle={onToggle}
        rowProps={{ ...{ 'data-tour': tourAnchor('spell', spell.name) }, ...(linked && { onPointerDown: () => void client.prefetchQuery(spellTextQuery(campaignId, linked.id)) }) }}
        details={{ school: kind, facts, actions: body, source: linked ? (spellSource(linked).label === 'SRD' ? 'SRD 5.1' : spellSource(linked).label) : undefined }} />
      {panel}
    </>
  );
}
