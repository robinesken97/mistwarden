// Added for Mistwarden on 2026-12-25.
// The creature block's "Block" tab: what a turn needs, in groups of the sheet's own rows. A row opens to the entry's text.

import { useState, type ReactNode } from 'react';
import { ArrowRightFromLine, Ban, Eye, Ruler, ScrollText, ShieldCheck, Skull, Undo2, Waves, Wind } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import { cn } from '@/utils/cn';
import { actionRolls } from '@/utils/npcRolls';
import type { RollOption } from '@/utils/characterRolls';
import { formatModifier, skillLabel } from '@/utils/rules/fifthEdition';
import { abilityCode } from '@/utils/libraryRowMeta';
import { RowGroup } from '@/components/ui/Row';
import { DieButton } from '@/components/ui/DieButton';
import DiceTerm from '@/components/ui/DiceTerm';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_14, ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import ElementIcon from '@/components/ui/ElementIcon';
import ProficiencyPip from '@/components/ui/ProficiencyPip';
import { Select } from '@/components/ui/Select';
import Markdown from '@/components/common/Markdown';
import SheetRow, { type SheetRowProps } from '@/components/sheet/SheetRow';
import { useHoldToOpen } from '@/components/sheet/target/useHoldToOpen';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { attackGlyph } from '@/components/sheet/tab-sheet/fight/model';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { DamageWords, parseSenses } from '@/components/character-sheets/fifth-edition/components/FactList';
import { workingsAttribute } from '@/components/character-sheets/RollWorkings';
import { proficiencyWorkings, rolledRows } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import type { RollButton } from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';
import type { CreatureParts, EntryList } from '../creatureParts';
import { ABILITY_OF, damageGroups, damageRolls, reachParts, said, saveOf } from './model';
import type { CreatureAim } from './useCreatureAim';

interface Entry { name: string; description: string }

interface Props {
  statBlock: NpcStatBlock;
  creature?: CreatureParts;
  /** Left out, the block only reads (the library): no dice, each attack's figures stand in its second line. */
  onRoll?: (expression: string, purpose: string) => void;
  /** Dash, Disengage, Dodge and the rest, under the entries of "Actions". */
  standard?: ReactNode;
  /** "First the attack, then the target" (useCreatureAim); null where every entry rolls as before. */
  aim?: CreatureAim | null;
}

/** The attack rows' die buttons (sheet/tab-sheet/fight/AttackBlock). */
const DIE = 'size-10! rounded-lg! bg-fill! text-ink! ring-0! hover:bg-hover! [&_svg]:size-[1.125rem]!';
const TEXT = 'min-w-0 text-base font-bold [text-box:trim-both_cap_alphabetic]';
const BUTTON = 'relative z-10 inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-[.42]';
const HAIR = 'relative before:absolute before:inset-y-0 before:-left-[0.5625rem] before:w-px before:bg-hairline';

const capital = (text: string) => text.replace(/^[a-z]/, (letter) => letter.toUpperCase());
/** The sketch's 18 px symbols within a line of parts: inline, so the part keeps its cap trim and stands 12 px under the name. */
const INLINE = cn('mr-1 inline-block size-4.5 text-ink-secondary', ICON_ON_CAPS_18);
/** The sketch's arrow is narrower than the icon's box: it starts on the text line and its word follows closer. */
const REACH = cn(INLINE, '-ml-[0.09375rem] mr-[0.21875rem]');
/** An undo's name begins with its visible word: "Undo: Acid Breath". */
const undoName = (name?: string) => name?.replace(/^[^:]*:/, 'Undo:');

/** A creature's entries have no symbols of their own; an attack shows its weapon's. */
function entrySymbol(name: string, attack: boolean): ReactNode {
  if (attack || /^multiattack\b/i.test(name)) return <SymbolGlyph src={attackGlyph(name, undefined, [], [], [])} />;
  const Icon = /breath/i.test(name) ? Wind : /presence/i.test(name) ? Skull : /resistance/i.test(name) ? ShieldCheck : /amphibious/i.test(name) ? Waves : /^detect/i.test(name) ? Eye : ScrollText;
  return <Icon aria-hidden="true" />;
}

/** `head`: the sketch's 10 px dots of a group head; a row's are 8. */
function Pips({ left, max, word, head }: { left: number; max: number; word?: string; head?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', head && '-ml-0.5')}>
      {Array.from({ length: Math.min(max, 8) }, (_, i) => <span key={i} aria-hidden="true" className={cn('rounded-full', head ? 'size-2.5' : 'size-2', i < left ? 'bg-brand-ink' : 'border border-ink-muted')} />)}
      <span className={head ? '-ml-px' : undefined}>{`${left} of ${max}${word ? ` ${word}` : ''}`}</span>
    </span>
  );
}

/** A row whose name starts its action: holding it, a right click or Shift+Enter opens it; marked while its targets are chosen. */
function AimedRow({ start, aiming, ...row }: SheetRowProps & { start: () => void; aiming: boolean }) {
  const toggle = row.onToggle!;
  const hold = useHoldToOpen(toggle, true);
  return (
    <SheetRow
      {...row}
      openHint={`Shift+Enter or a right click ${row.open ? 'closes' : 'opens'} the details.`}
      onToggle={row.open ? toggle : start}
      rowProps={{ ...hold, className: aiming && !row.open ? '-mx-2 mt-2 mb-1 rounded-xl bg-fill px-2 [&_button]:[--color-fill:var(--color-fill-on)] [&>:first-child]:border-t-0! [&+[data-row-item]>:first-child]:border-t-0!' : undefined }}
    />
  );
}

export default function BlockTab({ statBlock, creature, onRoll, standard, aim }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (key: string) => () => setOpen((now) => (now === key ? null : key));

  const entry = (list: EntryList | 'lairActions' | 'regionalEffects', item: Entry, index: number, kind = 'Action') => {
    const key = `${list}:${index}`;
    const counted = list === 'lairActions' || list === 'regionalEffects' ? undefined : creature?.entry(list, item);
    const rolls = list === 'lairActions' || list === 'regionalEffects' ? { attack: null, damage: [] as RollOption[] } : actionRolls(item, kind);
    const groups = rolls.damage.length ? damageGroups(item.description) : [];
    const reach = reachParts(item.description);
    const save = saveOf(item.description);
    const cost = list === 'legendaryActions' ? Number(/\(Costs (\d+)/i.exec(item.name)?.[1] ?? 1) : undefined;
    const used = () => { if (list !== 'lairActions' && list !== 'regionalEffects') creature?.rolled(list, item); };
    const roll = (option: RollOption) => { onRoll?.(option.expression, option.purpose); used(); };
    // The attack first, the target on the map: the name and the die start it. A second die stays damage only.
    const target = onRoll && aim && list !== 'regionalEffects'
      ? aim({ key: `${list}:${item.name}`, name: item.name, description: item.description, symbol: entrySymbol(item.name, !!rolls.attack), sent: used })
      : null;
    // Without a target it is today's press: the attack's die, or the damage of a save.
    const start = target && (() => target.start(rolls.attack ? () => roll(rolls.attack!) : rolls.damage.length ? () => damageRolls(item.description, rolls.damage).forEach(roll) : null));
    const buttons = counted?.buttons ?? [];
    const recharge = buttons.find((b) => b.die);
    const rest = buttons.filter((b) => !b.die);
    const undo = (b: RollButton) => /^(Give back|Ready)\b/.test(b.name ?? '');
    const undoable = rest.some(undo);
    // With no die to roll, the save is one more fact of the second line.
    const saveMark = save && (
      <><ShieldCheck aria-hidden="true" className={cn(INLINE, '-ml-0.5 mr-[0.125rem]')} />DC {save.dc}
        <AbilityIcon ability={ABILITY_OF[save.ability]} size={15} className={cn('mr-1.5 ml-1.5 inline-block text-ink-secondary', ICON_ON_CAPS_14)} />{abilityCode(ABILITY_OF[save.ability])}</>
    );
    const quiet = !onRoll || (!rolls.attack && groups.length === 0);
    const recharges = /\(Recharge ([^)]*)\)/i.exec(item.name)?.[1];
    // A bracket leaves the name only for the fact the row shows instead; "(Bat or Vampire Form Only)" stays.
    const shown = [
      recharges && (!counted?.spent || recharge) && /\s*\(Recharge [^)]*\)/i,
      cost !== undefined && /\s*\(Costs \d+[^)]*\)/i,
      counted?.count && /\s*\(\d+\/Day\)/i,
    ];
    const title = shown.reduce((name: string, fact) => (fact ? name.replace(fact, '') : name), item.name);
    const parts = [
      ...(counted?.steps ?? []),
      cost !== undefined && `Costs ${cost}`,
      !counted?.spent && recharges && `Recharge ${recharges.replace('-', '\u2013')}`,
      counted?.otherForm && <span className="text-warning-ink">Not in this form</span>,
      counted?.spent && <span className="text-warning-ink">Spent</span>,
      reach.reach && <span><ArrowRightFromLine aria-hidden="true" className={REACH} />{reach.reach}</span>,
      reach.range && <span><Ruler aria-hidden="true" className={INLINE} />{reach.range}</span>,
      !onRoll && rolls.attack && <span>{rolls.attack.expression.slice(4)} to hit</span>,
      !onRoll && groups.length > 0 && <DiceTerm groups={groups} size={14} tap={false} />,
      counted?.count && <Pips {...counted.count} word="today" />,
      quiet && saveMark && <span>{saveMark}</span>,
      counted?.note,
    ].filter(Boolean) as ReactNode[];
    const dice = !quiet && (
      <div className="flex flex-wrap items-center gap-x-[1.0625rem] gap-y-2 [clip-path:inset(-0.25rem)]">
        {rolls.attack && (
          <div className="flex min-h-10 items-center gap-3">
            <DieButton expression={rolls.attack.expression} symbol aria-label={`To hit ${rolls.attack.expression.slice(4)}`} onClick={start ?? (() => roll(rolls.attack!))} className={DIE} />
            <span className={TEXT}>{rolls.attack.expression.slice(4)}</span>
          </div>
        )}
        {groups.length > 0 && (
          <div className={cn('flex min-h-10 min-w-0 flex-wrap items-center', rolls.attack ? 'gap-2' : 'gap-3', rolls.attack && HAIR)}>
            {damageRolls(item.description, rolls.damage).map((option, i) => <DieButton key={i} expression={option.expression} symbol aria-label={`Damage ${option.expression}`} onClick={start && !rolls.attack ? start : () => roll(option)} className={DIE} />)}
            <DiceTerm groups={groups} size={16} tap={false} className="min-w-0 text-base [text-box:trim-both_cap_alphabetic]" />
          </div>
        )}
        {save && <span className={cn('flex min-h-10 items-center', HAIR)}><span className={TEXT}>{saveMark}</span></span>}
      </div>
    );
    const extra = recharge && (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {recharge && (
          <div className="flex items-center gap-3">
            <DieButton expression={recharge.die!} symbol aria-label={recharge.name} disabled={recharge.disabled} onClick={recharge.onClick} className={DIE} />
            <span className={TEXT}>{recharge.label}</span>
          </div>
        )}
      </div>
    );
    const row: SheetRowProps = {
      symbol: entrySymbol(item.name, !!rolls.attack),
      tone: /^legendary resistance/i.test(item.name) ? 'helps' : save && !rolls.attack ? 'harms' : undefined,
      title,
      parts: parts.length ? parts : undefined,
      dim: counted?.spent || counted?.otherForm,
      trailing: rest.length > 0 ? (
        <span className="flex items-center gap-2">
          {rest.map((b, i) => (b.disabled && undoable && !undo(b) ? null : undo(b) ? (
            <button key={i} type="button" aria-label={undoName(b.name)} title={b.name?.split(':')[0]} onClick={b.onClick} className={cn(BUTTON, 'text-brand-ink hover:bg-ink/5')}>
              <Undo2 aria-hidden="true" className="size-4" />Undo
            </button>
          ) : (
            <button key={i} type="button" aria-label={b.name} disabled={b.disabled} onClick={b.onClick} className={cn(BUTTON, 'w-18 bg-fill text-ink hover:bg-hover')}>Use</button>
          )))}
        </span>
      ) : undefined,
      details: { text: <div className="break-words"><Markdown>{item.description}</Markdown></div> },
      open: open === key,
      onToggle: toggle(key),
      children: dice || extra ? <div className="pb-3">{dice}{extra}</div> : null,
    };
    return target && start ? <AimedRow key={key} {...row} start={start} aiming={target.aiming} /> : <SheetRow key={key} {...row} />;
  };

  const actions = statBlock.actions ?? [];
  const isAttack = (item: Entry) => /^multiattack\b/i.test(item.name) || !!actionRolls(item).attack;
  const attacks = actions.filter(isAttack);
  const others = actions.filter((item) => !isAttack(item));
  const skills = rolledRows(statBlock, 'skills').filter((row) => row.level !== 'none' || statBlock.skills?.[row.key] !== undefined);
  const legendary = creature?.legendary;
  const group = (name: string, list: EntryList | 'lairActions' | 'regionalEffects', items: Entry[] | undefined, kind?: string, from = 0, extra?: { count?: ReactNode; note?: ReactNode }) =>
    !!items?.length && <RowGroup title={name} count={extra?.count} note={extra?.note}>{items.map((item, i) => entry(list, item, from + i, kind))}</RowGroup>;

  const immune = [said(statBlock.damageImmunities), said(statBlock.conditionImmunities)].filter(Boolean) as string[];
  const defences: Array<{ name: string; symbol: ReactNode; parts: ReactNode[] }> = [
    { name: 'Vulnerable', symbol: <ElementIcon name="vulnerable" size={20} />, parts: said(statBlock.damageVulnerabilities) ? [<DamageWords key="v" text={statBlock.damageVulnerabilities!} big />] : [] },
    { name: 'Resistant', symbol: <ElementIcon name="resisted" size={20} />, parts: said(statBlock.damageResistances) ? [<DamageWords key="r" text={statBlock.damageResistances!} big />] : [] },
    { name: 'Immune', symbol: <Ban aria-hidden="true" />, parts: immune.map((text) => <DamageWords key={text} text={capital(text)} big />) },
    { name: 'Senses', symbol: <Eye aria-hidden="true" />, parts: (said(statBlock.senses) ? parseSenses(statBlock.senses!) : []).map((sense) => (sense.distance
      ? <span key={sense.label} title={sense.title}>{sense.label} <Ruler aria-hidden="true" className={cn(INLINE, 'ml-0.5')} />{sense.value?.replace(/\.$/, '')}</span>
      : <span key={sense.label} title={sense.title}>{capital(sense.label)} {sense.value}</span>)) },
  ].filter((row) => row.parts.length > 0);

  const forms = creature?.forms;
  return (
    <>
      {forms && (
        <div className="flex min-h-11 items-center gap-3 pt-2">
          <span className="text-base font-bold">Form</span>
          <Select aria-label="Form" value={forms.current ?? ''} onChange={(e) => forms.change(e.target.value || null)} className="ml-auto w-auto text-base">
            <option value="">True form</option>
            {forms.options.map(({ name, size }) => <option key={name} value={name} data-hint={size ?? undefined}>{capital(name)}</option>)}
            {/* The stat block was changed since: the form it is in still has a name, and a way back. */}
            {forms.current && !forms.options.some((o) => o.name === forms.current) && <option value={forms.current}>{capital(forms.current)}</option>}
          </Select>
        </div>
      )}
      {group('Attacks', 'actions', attacks)}
      {(others.length > 0 || standard) && (
        <RowGroup title="Actions">
          {others.map((item, i) => entry('actions', item, attacks.length + i, 'Action'))}
          {/* Ruled off from the last entry as the rows are from each other. */}
          {standard && <div className={cn(others.length > 0 && 'border-t border-hairline pt-3')}>{standard}</div>}
        </RowGroup>
      )}
      {group('Bonus actions', 'bonusActions', statBlock.bonusActions, 'Bonus Action')}
      {group('Reactions', 'reactions', statBlock.reactions, 'Reaction')}
      {!!statBlock.legendaryActions?.length && (
        <RowGroup
          title="Legendary actions"
          count={legendary ? <Pips head left={legendary.left} max={legendary.max} /> : undefined}
          note={legendary ? undefined : statBlock.legendaryDescription}
        >
          {creature?.legendaryButtons.map((b) => (
            <button key={b.name} type="button" aria-label={undoName(b.name)} onClick={b.onClick} className={cn(BUTTON, 'ml-auto flex text-brand-ink hover:bg-ink/5')}><Undo2 aria-hidden="true" className="size-4" />Undo</button>
          ))}
          {statBlock.legendaryActions.map((item, i) => entry('legendaryActions', item, i, 'Legendary Action'))}
        </RowGroup>
      )}
      {group('Lair actions', 'lairActions', statBlock.lairActions)}
      {group('Regional effects', 'regionalEffects', statBlock.regionalEffects)}
      {group('Traits', 'traits', statBlock.traits, 'Trait')}
      {skills.length > 0 && (
        <RowGroup title="Skills">
          {/* The rows' own air above the first word and under the last is no gap to the group heads (sketch: 16 to the words). */}
          <div className="my-[calc((1cap-2.75rem)/2)] text-base">
          {skills.map((row) => {
            const name = row.isCustomSkill ? skillLabel(row.key) : row.label;
            const Icon = SKILL_ICONS[row.key as keyof typeof SKILL_ICONS];
            const SkillRow = onRoll ? 'button' : 'div';
            return (
              <SkillRow
                key={row.key}
                {...(onRoll && { type: 'button' as const, 'aria-label': `${name} ${formatModifier(row.bonus)}`, onClick: () => onRoll(`1d20${formatModifier(row.bonus)}`, `${name} Check`) })}
                data-roll-parts={workingsAttribute(proficiencyWorkings(statBlock, 'skills', row))}
                className="flex min-h-11 w-full select-none items-center gap-3 border-t border-hairline text-left first-of-type:border-t-0 [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-brand"
              >
                <ProficiencyPip level={row.level === 'custom' ? 'proficient' : row.level} />
                {Icon && <Icon aria-hidden="true" className="size-4.5 shrink-0 text-ink-secondary" />}
                <span className="min-w-0 flex-1 text-base leading-5 break-words [text-box:trim-both_cap_alphabetic]">{name}</span>
                {row.ability && <span className="w-8 shrink-0 text-xs font-bold tracking-[0.05em] text-ink-muted uppercase [text-box:trim-both_cap_alphabetic]">{row.ability}</span>}
                <span className="w-7 shrink-0 text-center font-bold text-brand-ink [text-box:trim-both_cap_alphabetic]">{formatModifier(row.bonus)}</span>
              </SkillRow>
            );
          })}
          </div>
        </RowGroup>
      )}
      {defences.length > 0 && (
        <RowGroup title="Senses and defences">
          {defences.map((row) => <SheetRow key={row.name} symbol={row.symbol} title={row.name} parts={row.parts} />)}
        </RowGroup>
      )}
    </>
  );
}
