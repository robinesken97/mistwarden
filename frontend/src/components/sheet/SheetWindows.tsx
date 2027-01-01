// Added for Mistwarden on 2026-12-23.
/**
 * The sheet's windows: a number typed by hand (Armor Class, Speed, Hit point maximum), opened where it stands in the head, and behind the
 * menu XP, the roll mode, and the biography with the portrait. All write through the live actions the old sheet uses.
 */

import { useState, type ComponentProps, type ReactNode } from 'react';
import { Dices, Footprints, Heart, Image, NotebookPen, UserRound, Trophy } from 'lucide-react';
import { RollModeControl } from '@/components/character-sheets/RollModeControl';
import { Button, Input, Modal } from '@/components/ui';
import BackTo from '@/components/ui/BackTo';
import { defaultHitPointMaximum } from '@/utils/sheetDefaults';
import { hpMaxBonus } from '@/utils/rules/effects';
import { elementSymbol } from '@/components/ui/nameSymbol';
import ItemKindIcon from '@/components/ui/ItemKindIcon';
import { RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import { nextLevelXp, xpText } from '@/utils/sheetMechanics';
import { exhaustionSpeed, fifthEditionArmorClass, fifthEditionSpeed, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import type { HeadModel } from './model/head';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';
import FeatureSyncWindow from './FeatureSyncWindow';

export type SheetWindow = 'armorClass' | 'speed' | 'maximum' | 'xp' | 'notes' | 'rollMode' | 'features';

interface Props {
  window: SheetWindow | null;
  props: SheetProps;
  core: SheetCore;
  head: HeadModel;
  onClose: () => void;
}

const TRIM = '[text-box:trim-both_cap_alphabetic]';
const HINT = cn(TRIM, 'text-sm leading-5 text-ink-muted');
/** A whole number typed, or null. */
const whole = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : null);
/** "Chain mail 16, Shield +2": the first number stands as it is, the ones added to it with their sign. */
const said = (terms: BreakdownTerm[]) => terms.map((t, i) => `${t.label} ${i === 0 || t.base ? t.amount : t.amount < 0 ? t.amount : `+${t.amount}`}`).join(', ');

export default function SheetWindows({ window, ...rest }: Props) {
  if (window === 'armorClass' || window === 'speed') return <ValueWindow stat={window} {...rest} />;
  if (window === 'maximum') return <MaximumWindow {...rest} />;
  if (window === 'xp') return <XpWindow {...rest} />;
  if (window === 'rollMode') return <RollModeWindow {...rest} />;
  if (window === 'notes') return <NotesWindow {...rest} />;
  if (window === 'features' && rest.props.onChoicesChanged) return <FeatureSyncWindow characterId={rest.props.character.id} onChanged={rest.props.onChoicesChanged} onClose={rest.onClose} />;
  return null;
}

type WindowProps = Omit<Props, 'window'>;

/** The d20 rolls' mode until it is changed; the head shows it while it is not Normal. */
function RollModeWindow({ props, onClose }: WindowProps) {
  const { character, rollMode = 'normal', onRollModeChange } = props;
  return (
    <Modal open onClose={onClose} title="Roll mode" icon={Dices} size="sm" phoneSheet footer={<Button variant="soft-accent" onClick={onClose}>Done</Button>}>
      <div className="flex flex-col gap-3">
        <RollModeControl mode={rollMode} onChange={(mode) => onRollModeChange?.(mode)} gameSystem={character.gameSystem} sheet />
        <p className={HINT}>Every d20 rolled from this sheet, until you change it.</p>
        <p className={HINT}>For one roll only, press and hold its number on the sheet and choose there.</p>
      </div>
    </Modal>
  );
}

/** One field over its hint, with Cancel and the button that takes what is typed. */
function FieldWindow({ title, icon, label, done = 'Done', ready, start, placeholder, hint, extra, onDone, onClose }: {
  title: string; icon: ComponentProps<typeof Modal>['icon']; label: string; done?: string; start: string; placeholder?: string; hint?: ReactNode; extra?: ReactNode;
  /** The closing button is off until the text passes (the picker's off look); left out, it is always on. */
  ready?: (text: string) => boolean;
  /** What is wrong with it, or nothing once it is taken. */
  onDone: (text: string) => string | undefined;
  onClose: () => void;
}) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const off = !!ready && !ready(text);
  const submit = () => {
    const wrong = onDone(text);
    if (wrong) setProblem(wrong);
    else onClose();
  };
  return (
    <Modal mid open onClose={onClose} title={title} icon={icon} size="sm" phoneSheet
      footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button variant={off ? 'soft' : 'soft-accent'} disabled={off} className={off ? 'disabled:opacity-100 disabled:bg-fill/50 disabled:text-ink-muted' : undefined} onClick={submit}>{done}</Button></>}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {/* The sketch's box: 88 by 44 on the darker well, the figure in the middle. */}
        <Input aria-label={label} inputMode="numeric" autoComplete="off" data-autofocus="" value={text} placeholder={placeholder}
          onChange={(e) => { setText(e.target.value); setProblem(null); }} className="h-11 w-22! self-center rounded-[0.625rem]! border-ink/20! bg-surface-dark! text-center text-base font-bold placeholder:font-normal" />
        {problem && <p role="alert" className="text-center text-sm text-danger-ink">{problem}</p>}
        {hint && <p className={cn(HINT, 'text-center')}>{hint}</p>}
        {extra}
      </form>
    </Modal>
  );
}

function ValueWindow({ stat, props, core, onClose }: WindowProps & { stat: 'armorClass' | 'speed' }) {
  const { data, mods, exhaustionRule, load } = core;
  const { live } = props;
  if (!live) return null;
  const { mode, computed, incomplete } = stat === 'armorClass'
    ? fifthEditionArmorClass(data, mods.table)
    : fifthEditionSpeed(data, exhaustionRule, mods.table, load);
  const typed = mode === 'manual';
  const stored = data[stat];
  const slowed = exhaustionSpeed(30, data.exhaustionLevel, exhaustionRule) < 30;
  const worked = computed && !incomplete ? Math.max(stat === 'speed' ? 0 : 1, computed.total) : undefined;
  return (
    <FieldWindow title={stat === 'armorClass' ? 'Armor Class' : 'Speed'} icon={stat === 'armorClass' ? <ItemKindIcon kind="shield" size={22} /> : Footprints} label={stat === 'armorClass' ? 'Armor Class' : 'Speed'}
      start={typed && stored !== undefined ? String(stored) : ''} placeholder={worked === undefined ? undefined : String(worked)} onClose={onClose}
      hint={[
        incomplete ? 'Armor data is missing, so it cannot be worked out.'
          : worked === undefined ? undefined
            : typed ? `Typed by hand. The sheet works out ${worked}.` : `${said(computed!.terms)}. Leave empty to use this.`,
        // The head takes the load off a typed speed again (sheet/model/head.ts).
        stat === 'speed' && load.feet > 0 ? `The load takes ${load.feet} ft off a typed speed.` : undefined,
        stat === 'speed' && slowed ? `Exhaustion ${data.exhaustionLevel} counts on a typed speed.` : undefined,
      ].filter(Boolean).join(' ') || undefined}
      extra={typed && worked !== undefined && (
        // Not a submit button, or Enter in the field would press it before the typed value is taken.
        <BackTo to={worked} className="self-center" onClick={() => { live.followSheet(stat); onClose(); }} />
      )}
      onDone={(text) => {
        // Left empty, the sheet's own number counts again.
        if (!text.trim()) {
          if (typed && worked !== undefined) live.followSheet(stat);
          return undefined;
        }
        const value = whole(text);
        const min = stat === 'speed' ? 0 : 1;
        if (value === null || value < min) return `Enter a whole number, ${min} or more.`;
        if (!(typed && value === stored)) live.typeStat?.(stat, value);
        return undefined;
      }} />
  );
}

function MaximumWindow({ props, core, head, onClose }: WindowProps) {
  const { live } = props;
  const stored = core.data.hp?.maximum;
  if (!live || stored === undefined) return null;
  // What effects add to the stored maximum (Aid: +5): the head shows the sum, so what is typed is that sum.
  // Exhaustion's half is left out: a maximum typed meanwhile is the one that comes back when it is over.
  const bonus = hpMaxBonus({ ...core.data, exhaustionLevel: 0 }, core.mods.table);
  const given = defaultHitPointMaximum(core.data);
  return (
    <FieldWindow title="Hit point maximum" icon={Heart} label="Hit point maximum" start={String(stored + bonus)} onClose={onClose}
      hint={[
        bonus ? `Type the total: ${bonus > 0 ? '+' : ''}${bonus} from effects is in it.` : undefined,
        head.hp && head.hp.max !== stored + bonus ? `The sheet shows ${head.hp.max} while exhausted.` : undefined,
        given !== undefined && given !== stored ? `Your classes give ${given + bonus}.` : undefined,
      ].filter(Boolean).join(' ') || undefined}
      extra={given !== undefined && given !== stored && <BackTo to={given + bonus} className="self-center" onClick={() => { live.setMaxHitPoints(given); onClose(); }} />}
      onDone={(text) => {
        const value = whole(text);
        if (value === null || value < 1) return 'Enter a whole number, 1 or more.';
        if (value - bonus < 1) return `The maximum is more than the +${bonus} from effects.`;
        if (value !== stored + bonus) live.setMaxHitPoints(value - bonus);
        return undefined;
      }} />
  );
}

function XpWindow({ props, core, head, onClose }: WindowProps) {
  const { live } = props;
  if (!live?.awardXp) return null;
  const xp = core.data.experiencePoints ?? 0;
  const next = nextLevelXp(core.data.level);
  return (
    <FieldWindow title="Add XP" icon={Trophy} label="XP to award" done="Award" ready={(text) => (whole(text) ?? 0) >= 1} start="" onClose={onClose}
      hint={`${head.name} has ${xpText(xp)}${next === null ? '' : ` of ${xpText(next)}`} XP.`}
      onDone={(text) => {
        const value = whole(text);
        if (value === null || value < 1) return 'Enter a whole number, 1 or more.';
        live.awardXp?.(value);
        return undefined;
      }} />
  );
}

const LOOKS = ['age', 'height', 'weight', 'eyes', 'skin', 'hair'] as const;
const cap = (word: string) => word[0].toUpperCase() + word.slice(1);

function NotesWindow({ props, core, onClose }: WindowProps) {
  const { onEdit } = props;
  return (
    <Modal open onClose={onClose} title="Biography" icon={NotebookPen} size="sm" phoneSheet
      footer={onEdit && <Button variant="soft" onClick={() => { onClose(); onEdit(); }}>Edit</Button>}>
      <NotesContent props={props} core={core} />
    </Modal>
  );
}

/**
 * Everything about the character that no tab holds, the old sheet's Notes and its head line. In the Biography window, and as the
 * Sheet tab's last group (`title`) for a viewer, whose sheet has no menu. It reads named fields of what the server sent, never `notes`.
 */
export function NotesContent({ props, core, title }: { props: SheetProps; core: SheetCore; title?: string }) {
  const [large, setLarge] = useState(false);
  const { character, advancement, onEdit } = props;
  const data = core.stored;
  const name = data.characterName || character.name;
  const portrait = data.portraitUrl || character.tokenImageUrl || undefined;
  const xp = data.experiencePoints ?? 0;
  const next = nextLevelXp(data.level);
  const showXp = advancement === 'xp' || (advancement === undefined && data.experiencePoints !== undefined);
  const facts: Array<[string, string]> = [
    ...LOOKS.map((key): [string, string] => [cap(key), `${data.appearance?.[key] ?? ''}`.trim()]),
    ['Alignment', data.alignment ?? ''],
    ['Background', data.background ?? ''],
    ['Player', data.playerName ?? ''],
    ['XP', showXp ? `${xpText(xp)}${next === null ? '' : ` / ${xpText(next)}`}` : ''],
  ].filter(([, value]) => !!value) as Array<[string, string]>;
  const personality = (['traits', 'ideals', 'bonds', 'flaws'] as const).flatMap((key) => {
    const text = data.personality?.[key]?.trim();
    return text ? [{ label: key === 'traits' ? undefined : cap(key), text }] : [];
  });
  const allies = [data.alliesAndOrganizations?.name?.trim(), data.alliesAndOrganizations?.description?.trim()].filter(Boolean).join('. ');
  const parts = ([
    ['Personality', personality],
    ['Backstory', [{ text: data.backstory?.trim() }]],
    ['Allies and organizations', [{ text: allies }]],
    ['Treasure', [{ text: data.treasure?.trim() }]],
    ['Additional features and traits', [{ text: data.additionalFeaturesAndTraits?.trim() }]],
  ] as Array<[string, Array<{ label?: string; text?: string }>]>).filter(([, lines]) => lines.some((l) => l.text));
  const about = (
    <div className="flex gap-4">
      {portrait ? (
        <button type="button" aria-label={`Portrait of ${name}`} title="Show the portrait large." onClick={() => setLarge(true)}
          className="h-30 w-24 shrink-0 cursor-pointer overflow-hidden rounded-xl bg-fill">
          <img src={portrait} alt="" className="size-full object-cover" />
        </button>
      ) : (
        <div className="grid h-30 w-24 shrink-0 place-items-center rounded-xl bg-fill text-ink-muted"><UserRound className="size-10" strokeWidth={0.96} aria-hidden="true" /></div>
      )}
      <dl className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-1 text-sm leading-5 [&>:first-child>*]:[text-box:trim-start_cap_alphabetic] [&>:last-child>*]:[text-box:trim-end_cap_alphabetic] [&>:only-child>*]:[text-box:trim-both_cap_alphabetic]">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="flex items-center gap-1.5 text-ink-muted">{label === 'XP' && elementSymbol('xp')}{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  return (
    <>
      {title ? <RowGroup as="div" title={title}>{about}</RowGroup> : about}
      {parts.map(([head, lines]) => (
        <RowGroup key={head} title={head}>
          {lines.filter((l) => l.text).map((l) => (
            <p key={l.label ?? head} className={cn(TRIM, 'whitespace-pre-wrap break-words text-sm leading-5 text-ink-secondary [&+p]:mt-4')}>
              {l.label && <span className="font-semibold text-ink">{l.label}: </span>}{l.text}
            </p>
          ))}
        </RowGroup>
      ))}
      {parts.length === 0 && <p className={cn(HINT, 'mt-6')}>No biography yet.{onEdit ? ' Use Edit to write one.' : ''}</p>}
      {large && portrait && (
        <Modal open onClose={() => setLarge(false)} title={name} icon={Image} size="sm" phoneSheet>
          <img src={portrait} alt={`Portrait of ${name}`} className="max-h-[27.5rem] w-full rounded-xl object-contain" />
        </Modal>
      )}
    </>
  );
}
