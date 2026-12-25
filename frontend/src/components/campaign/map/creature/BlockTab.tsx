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
import ElementIcon from '@/components/ui/ElementIcon';
import ProficiencyPip from '@/components/ui/ProficiencyPip';
import Markdown from '@/components/common/Markdown';
import SheetRow from '@/components/sheet/SheetRow';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { attackGlyph } from '@/components/sheet/tab-sheet/fight/model';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { DamageWords, SenseParts, parseSenses } from '@/components/character-sheets/fifth-edition/components/FactList';
import { workingsAttribute } from '@/components/character-sheets/RollWorkings';
import { proficiencyWorkings, readSkillRows } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import type { RollButton } from '@/components/campaign/npc-stat-blocks/FifthEditionStatBlock';
import type { CreatureParts, EntryList } from '../creatureParts';
import { ABILITY_OF, damageGroups, damageRolls, reachParts, said, saveOf } from './model';

interface Entry { name: string; description: string }

interface Props {
  statBlock: NpcStatBlock;
  creature?: CreatureParts;
  onRoll: (expression: string, purpose: string) => void;
  /** Dash, Disengage, Dodge and the rest, under the entries of "Actions". */
  standard?: ReactNode;
}

/** The attack rows' die buttons (sheet/tab-sheet/fight/AttackBlock). */
const DIE = 'size-10! rounded-lg! bg-fill! text-ink! ring-0! hover:bg-hover! [&_svg]:size-[1.125rem]!';
const TEXT = 'min-w-0 text-base font-bold [text-box:trim-both_cap_alphabetic]';
const BUTTON = 'relative z-10 inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-[.42]';
const HAIR = 'relative before:absolute before:inset-y-0 before:-left-[0.5625rem] before:w-px before:bg-hairline';

const title = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');

/** A creature's entries have no symbols of their own; an attack shows its weapon's. */
function entrySymbol(name: string, attack: boolean): ReactNode {
  if (attack || /^multiattack\b/i.test(name)) return <SymbolGlyph src={attackGlyph(name, undefined, [], [], [])} />;
  const Icon = /breath/i.test(name) ? Wind : /presence/i.test(name) ? Skull : /resistance/i.test(name) ? ShieldCheck : /amphibious/i.test(name) ? Waves : /^detect/i.test(name) ? Eye : ScrollText;
  return <Icon aria-hidden="true" />;
}

function Pips({ left, max, word }: { left: number; max: number; word?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {Array.from({ length: Math.min(max, 8) }, (_, i) => <span key={i} aria-hidden="true" className={cn('size-2 rounded-full', i < left ? 'bg-brand-ink' : 'border border-ink-muted')} />)}
      <span className="ml-0.5">{`${left} of ${max}${word ? ` ${word}` : ''}`}</span>
    </span>
  );
}

export default function BlockTab({ statBlock, creature, onRoll, standard }: Props) {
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
    const roll = (option: RollOption) => { onRoll(option.expression, option.purpose); if (list !== 'lairActions' && list !== 'regionalEffects') creature?.rolled(list, item); };
    const buttons = counted?.buttons ?? [];
    const steps = buttons.filter((b) => b.roll);
    const recharge = buttons.find((b) => b.die);
    const rest = buttons.filter((b) => !b.roll && !b.die);
    const undo = (b: RollButton) => /^(Give back|Ready)\b/.test(b.name ?? '');
    const undoable = rest.some(undo);
    const parts = [
      cost !== undefined && `Costs ${cost}`,
      counted?.spent && <span className="text-warning-ink">Spent</span>,
      reach.reach && <span className="inline-flex items-center gap-1.5"><ArrowRightFromLine aria-hidden="true" className="-my-1 size-4.5" />{reach.reach}</span>,
      reach.range && <span className="inline-flex items-center gap-1.5"><Ruler aria-hidden="true" className="-my-1 size-4.5" />{reach.range}</span>,
      counted?.count && <Pips {...counted.count} word="today" />,
      counted?.note,
    ].filter(Boolean) as ReactNode[];
    const dice = (rolls.attack || groups.length > 0 || save) && (
      <div className="flex flex-wrap items-center gap-x-[1.0625rem] gap-y-2 [clip-path:inset(-0.25rem)]">
        {rolls.attack && (
          <div className="flex min-h-10 items-center gap-3">
            <DieButton expression={rolls.attack.expression} symbol aria-label={`To hit ${rolls.attack.expression.slice(4)}`} onClick={() => roll(rolls.attack!)} className={DIE} />
            <span className={TEXT}>{rolls.attack.expression.slice(4)}</span>
          </div>
        )}
        {groups.length > 0 && (
          <div className={cn('flex min-h-10 min-w-0 flex-wrap items-center gap-2', rolls.attack && HAIR)}>
            {damageRolls(item.description, rolls.damage).map((option, i) => <DieButton key={i} expression={option.expression} symbol aria-label={`Damage ${option.expression}`} onClick={() => roll(option)} className={DIE} />)}
            <DiceTerm groups={groups} size={16} tap={false} className="min-w-0 text-base [text-box:trim-both_cap_alphabetic]" />
          </div>
        )}
        {save && (
          <span className={cn('inline-flex min-h-10 items-center gap-1.5', TEXT, (rolls.attack || groups.length > 0) && HAIR)}>
            <ShieldCheck aria-hidden="true" className="size-4 text-ink-secondary" />DC {save.dc}
            <AbilityIcon ability={ABILITY_OF[save.ability]} size={14} />{abilityCode(ABILITY_OF[save.ability])}
          </span>
        )}
      </div>
    );
    const extra = (steps.length > 0 || recharge) && (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {steps.map((b, i) => (
          <button key={i} type="button" onClick={() => { onRoll(b.roll!.expression, b.roll!.purpose); b.onClick?.(); }} className={cn(BUTTON, 'bg-fill text-ink hover:bg-hover')}>{b.label}</button>
        ))}
        {recharge && (
          <div className="flex items-center gap-3">
            <DieButton expression={recharge.die!} symbol aria-label={recharge.name} disabled={recharge.disabled} onClick={recharge.onClick} className={DIE} />
            <span className={TEXT}>{recharge.label}</span>
          </div>
        )}
      </div>
    );
    return (
      <SheetRow
        key={key}
        symbol={entrySymbol(item.name, !!rolls.attack)}
        tone={/^legendary resistance/i.test(item.name) ? 'helps' : save && !rolls.attack ? 'harms' : undefined}
        title={title(item.name)}
        parts={parts.length ? parts : undefined}
        dim={counted?.spent}
        trailing={rest.length > 0 ? (
          <span className="flex items-center gap-2">
            {rest.map((b, i) => (b.disabled && undoable && !undo(b) ? null : undo(b) ? (
              <button key={i} type="button" aria-label={b.name} title={b.name?.split(':')[0]} onClick={b.onClick} className={cn(BUTTON, 'text-brand-ink hover:bg-ink/5')}>
                <Undo2 aria-hidden="true" className="size-4" />Undo
              </button>
            ) : (
              <button key={i} type="button" aria-label={b.name} disabled={b.disabled} onClick={b.onClick} className={cn(BUTTON, 'w-18 bg-fill text-ink hover:bg-hover')}>Use</button>
            )))}
          </span>
        ) : undefined}
        details={{ text: <div className="break-words"><Markdown>{item.description}</Markdown></div> }}
        open={open === key}
        onToggle={toggle(key)}
      >
        {dice || extra ? <div className="pb-3">{dice}{extra}</div> : null}
      </SheetRow>
    );
  };

  const actions = statBlock.actions ?? [];
  const isAttack = (item: Entry) => /^multiattack\b/i.test(item.name) || !!actionRolls(item).attack;
  const attacks = actions.filter(isAttack);
  const others = actions.filter((item) => !isAttack(item));
  const skills = readSkillRows(statBlock).filter((row) => row.level !== 'none');
  const legendary = creature?.legendary;
  const group = (name: string, list: EntryList | 'lairActions' | 'regionalEffects', items: Entry[] | undefined, kind?: string, from = 0, extra?: { count?: ReactNode; note?: ReactNode }) =>
    !!items?.length && <RowGroup title={name} count={extra?.count} note={extra?.note}>{items.map((item, i) => entry(list, item, from + i, kind))}</RowGroup>;

  const immune = [said(statBlock.damageImmunities), said(statBlock.conditionImmunities)].filter(Boolean) as string[];
  const defences: Array<{ name: string; symbol: ReactNode; parts: ReactNode[] }> = [
    { name: 'Vulnerable', symbol: <ElementIcon name="vulnerable" size={20} />, parts: said(statBlock.damageVulnerabilities) ? [<DamageWords key="v" text={statBlock.damageVulnerabilities!} />] : [] },
    { name: 'Resistant', symbol: <ElementIcon name="resisted" size={20} />, parts: said(statBlock.damageResistances) ? [<DamageWords key="r" text={statBlock.damageResistances!} />] : [] },
    { name: 'Immune', symbol: <Ban aria-hidden="true" />, parts: immune.map((text) => <DamageWords key={text} text={text} />) },
    { name: 'Senses', symbol: <Eye aria-hidden="true" />, parts: said(statBlock.senses) ? [<SenseParts key="s" senses={parseSenses(statBlock.senses!)} />] : [] },
  ].filter((row) => row.parts.length > 0);

  return (
    <>
      {group('Attacks', 'actions', attacks)}
      {(others.length > 0 || standard) && (
        <RowGroup title="Actions">
          {others.map((item, i) => entry('actions', item, attacks.length + i, 'Action'))}
          {standard}
        </RowGroup>
      )}
      {group('Bonus actions', 'bonusActions', statBlock.bonusActions, 'Bonus Action')}
      {group('Reactions', 'reactions', statBlock.reactions, 'Reaction')}
      {!!statBlock.legendaryActions?.length && (
        <RowGroup
          title="Legendary actions"
          count={legendary ? <Pips left={legendary.left} max={legendary.max} /> : undefined}
          note={legendary ? undefined : statBlock.legendaryDescription}
        >
          {creature?.legendaryButtons.map((b) => (
            <button key={b.name} type="button" aria-label={b.name} onClick={b.onClick} className={cn(BUTTON, 'ml-auto flex text-brand-ink hover:bg-ink/5')}><Undo2 aria-hidden="true" className="size-4" />Undo</button>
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
            return (
              <button
                key={row.key} type="button" aria-label={`${name} ${formatModifier(row.bonus)}`}
                data-roll-parts={workingsAttribute(proficiencyWorkings(statBlock, 'skills', row))}
                onClick={() => onRoll(`1d20${formatModifier(row.bonus)}`, `${name} Check`)}
                className="flex min-h-11 w-full select-none items-center gap-3 border-t border-hairline text-left first-of-type:border-t-0 [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-brand"
              >
                <ProficiencyPip level={row.level === 'custom' ? 'proficient' : row.level} />
                {Icon && <Icon aria-hidden="true" className="size-4.5 shrink-0 text-ink-secondary" />}
                <span className="min-w-0 flex-1 text-base leading-5 break-words [text-box:trim-both_cap_alphabetic]">{name}</span>
                {row.ability && <span className="w-8 shrink-0 text-xs font-bold tracking-[0.05em] text-ink-muted uppercase [text-box:trim-both_cap_alphabetic]">{row.ability}</span>}
                <span className="w-7 shrink-0 text-center font-bold text-brand-ink [text-box:trim-both_cap_alphabetic]">{formatModifier(row.bonus)}</span>
              </button>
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
