/**
 * The builder's lists (sketch nacht/skizzen/bauen): ruled rows to choose from on the shared Row, the row that adds
 * one of the player's own, and the head of what is chosen.
 */
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import Unfold from '@/components/ui/Unfold';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Languages, Plus, type LucideIcon } from 'lucide-react';
import { PROFICIENCY_ICON, SAVE_ICON, SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import Button from '@/components/ui/Button';
import { dieOption } from '@/components/ui/DieButton';
import ItemKindIcon, { type ItemKindSymbol } from '@/components/ui/ItemKindIcon';
import { BlockRows } from '@/components/ui/Block';
import { Input, Select } from '@/components/ui/Input';
import { moveFocus } from '@/components/ui/menu';
import { Row, RowGroup } from '@/components/ui/Row';
import { FIELD_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import type { GrantWhat } from '@/utils/rules/effects';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';

const CAP = '[text-box:trim-both_cap_alphabetic]';

/** A running line of a step: 14/20 in the second ink, 16 px of ink under what stands above it; about 80 characters at most. */
export const PROSE = 'max-w-[36rem] text-sm leading-5 text-ink-secondary [text-box:trim-both_cap_alphabetic]';

/** No hairline on an opened row, nor under it; nor round one whose details stand beside the list. `!`: index.css draws the line outside the layers; see-through, so no row changes its height. */
export const AROUND_OPEN = '[&>[data-open]>:first-child]:border-t-transparent! [&>[data-open]+*>:first-child]:border-t-transparent! [&>[data-lit]>:first-child]:border-t-transparent! [&>[data-lit]+*>:first-child]:border-t-transparent!';

/** The opened row and what stands under it: the lighter surface with the lilac edge, past the text line. */
// A list takes its rows' outer air back; a surface at an end needs it again (16 under a head, 28 over the next).
export const OPENED = '-mx-2 first:mt-3 last:mb-3 rounded-xl bg-fill-on px-2 pb-3 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_45%,transparent)]';

/** A row that is pressed. Spread, as Row's props name no `type`. */
export const BUTTON_ROW = { as: 'button', type: 'button' } as const;

/** Ruled rows of choices: the arrow keys, Home and End move between them. */
export function ChoiceList({ children }: { children: ReactNode }) {
  return <div onKeyDown={moveFocus}><BlockRows className={AROUND_OPEN}>{children}</BlockRows></div>;
}

/** Stacked, the first half's last row may be the opened one: no hairline under it either. Named to the row it is: a rule on just
    anything behind a :has() restyles the whole page at every change (styles/__tests__/hasUniversal.test.ts). */
const UNDER_OPEN_HALF = '[&>.row-list:has(>[data-open]:last-child)+.row-list>:first-child>.row]:border-t-transparent!';

/** A list in two columns from 1024 px (the first one longer by the odd row), one below that. */
export function TwoUp<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const half = Math.ceil(items.length / 2);
  return (
    <div onKeyDown={moveFocus} className={cn('lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6 @max-[30rem]:block!', UNDER_OPEN_HALF)}>
      {/* Stacked (a small screen, or a narrow @container), the two read as one list: neither gives its outer row air back where they meet. */}
      <BlockRows className={cn(AROUND_OPEN, items.length > half && 'max-lg:mb-0! @max-[30rem]:mb-0!')}>{items.slice(0, half).map(render)}</BlockRows>
      {items.length > half && <BlockRows className={cn(AROUND_OPEN, 'max-lg:mt-0! max-lg:[&>:first-child>:first-child]:border-t max-lg:[&>:first-child>:first-child]:border-hairline @max-[30rem]:mt-0! @max-[30rem]:[&>:first-child>:first-child]:border-t @max-[30rem]:[&>:first-child>:first-child]:border-hairline')}>{items.slice(half).map(render)}</BlockRows>}
    </div>
  );
}

/** One choice. `open`: what stands under the chosen row on a phone, on the lighter surface with the lilac edge. */
/** A row of the skill list: the bare 20 px symbol, a 44 px row (12 px round a name over two lines), its name in normal weight. Skills, tools, weapons, armor and languages offered look like this; spells, features and feats keep a ring. */
export const BARE_ROW = '[--row-ring:1.25rem]! min-h-11! py-2! [&>.row-text]:min-h-0! [&>.row-text]:py-1 [&_.row-title]:font-normal!';
export const bareSymbol = (Icon: LucideIcon) => <Icon className="size-5 text-ink-secondary" aria-hidden="true" />;

export function ChoiceRow({ lead, bare, title, line, selected, onClick, onDoubleClick, open, lit, radio, opens, disabled }: {
  lead?: ReactNode; /** A bare symbol instead of a lead. */ bare?: LucideIcon; title: string; line?: ReactNode; selected: boolean; onClick: () => void; onDoubleClick?: () => void; open?: ReactNode; /** What it opens stands beside the list: the row alone takes the selected fill. */ lit?: boolean; /** One of a group that holds exactly one. */ radio?: boolean; /** The row only opens, nothing is chosen with it: a chevron, no check. */ opens?: boolean; /** Cannot be chosen: muted, the reason in `line`. */ disabled?: boolean;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div data-row-item data-open={open ? '' : undefined} data-lit={lit && !open ? '' : undefined}
      className={open ? OPENED : undefined}>
      <Row {...BUTTON_ROW} {...(radio ? { role: 'radio', 'aria-checked': selected } : opens ? { 'aria-expanded': selected } : { 'aria-pressed': selected })} disabled={disabled} off={disabled} onClick={onClick} onDoubleClick={onDoubleClick} lead={bare ? bareSymbol(bare) : lead} title={title} line={line} fill={lit && !open ? 'before:bg-fill-on' : undefined}
        className={cn('w-full text-left focus-visible:rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand', bare && BARE_ROW)}
        trailing={!disabled && <span className={cn('grid w-5 place-items-center', opens && !selected ? 'text-ink-secondary' : 'text-brand-ink')}>{opens ? <Chevron className="size-5" aria-hidden="true" /> : selected && <Check className="size-5" aria-hidden="true" />}</span>} />
      <Unfold open={!!open}><div className="ml-13 flex flex-col gap-4">{open}</div></Unfold>
    </div>
  );
}

/** The symbol of one thing a grant offers: a skill its own, the others their kind's. An item kind's picture takes its size as `size` (20 by default), not from a class. */
export function grantIcon(what: GrantWhat, name: string): LucideIcon {
  if (what === 'skill') return SKILL_ICONS[FIFTH_EDITION_SKILLS.find((d) => d.label === name)?.key ?? ''] ?? PROFICIENCY_ICON;
  if (what === 'language') return Languages;
  if (what === 'save') return SAVE_ICON;
  const kind: ItemKindSymbol = what === 'weapon' ? (/bow/i.test(name) ? 'bow' : 'weapon') : what === 'armor' ? (/shield/i.test(name) ? 'shield' : 'armor') : 'tool';
  // An item kind is a shipped picture, drawn where a line icon goes.
  const KindIcon = ({ className, size = 20 }: { className?: string; size?: number }) => <ItemKindIcon kind={kind} size={size} className={className} />;
  return KindIcon as unknown as LucideIcon;
}

/** A dashed ring with a plus, and what it adds. */
export function AddRow({ label, onClick, expanded }: { label: string; onClick: () => void; expanded?: boolean }) {
  return (
    // Directly under a group head its 12 px of row air are not added to the head's 16.
    <button type="button" onClick={onClick} aria-expanded={expanded}
      className="flex min-h-16 w-full items-center gap-3 text-left text-sm font-semibold text-ink-secondary hover:text-ink focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-brand [.group-head+&]:-mt-3 [.group-head+*>&:first-child]:-mt-3">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-ink/22"><Plus className="size-5" /></span>
      <span className={CAP}>{label}</span>
    </button>
  );
}

/** A row of a list that is not a `Row` (an add row, an open field), so that the list's hairline runs over it. */
export const Ruled = ({ children }: { children: ReactNode }) => <div data-row-item=""><div>{children}</div></div>;

/**
 * One of the player's own: the add row, which opens a name field (a hit die for a class, further fields as
 * `children`). `keepOpen`: several in a row, the field stays. `onOwn` returning false keeps what was typed.
 */
export function OwnEntry({ label, field = label, placeholder = field, submit = 'Use', keepOpen, hitDie: asksDie, onOwn, children }: {
  label: string; field?: string; placeholder?: string; submit?: string; keepOpen?: boolean; hitDie?: boolean;
  onOwn: (name: string, hitDie: number) => boolean | void; children?: ReactNode;
}) {
  const [name, setName] = useState<string | null>(null);
  const [hitDie, setHitDie] = useState(8);
  const button = <Button type="submit" variant="soft" disabled={!name?.trim()} className={cn(children ? 'w-full justify-center' : 'shrink-0')}>{submit}</Button>;
  return (
    <div>
      <AddRow label={label} expanded={name !== null} onClick={() => setName(name === null ? '' : null)} />
      {name !== null && (
        <form className="flex flex-col gap-2 pt-2 [[data-row-item]_&]:pb-3" onSubmit={(e) => { e.preventDefault(); if (name.trim() && onOwn(name.trim(), hitDie) !== false) setName(keepOpen ? '' : null); }}>
          <div className="flex items-center gap-2">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} aria-label={field}
              placeholder={placeholder} className={cn(FIELD_BOX, 'flex-1')} />
            {asksDie && (
              <Select aria-label="Hit die" value={`d${hitDie}`} optionIcon={dieOption} onChange={(e) => setHitDie(Number(e.target.value.slice(1)))} className={cn(SELECT_BOX, 'w-24! shrink-0')}>
                {[6, 8, 10, 12].map((d) => <option key={d} value={`d${d}`}>d{d}</option>)}
              </Select>
            )}
            {!children && button}
          </div>
          {children}
          {children && button}
        </form>
      )}
    </div>
  );
}

/** A library row's description, its Markdown shown as the library shows it, tables included. */
export function LibraryText({ text, className }: { text: string; className?: string }) {
  return <div className={cn('prose-notes -my-1 min-w-0 overflow-x-auto py-1 text-sm leading-5', CAP, className)} style={{ color: 'inherit' }}><Markdown terms>{text}</Markdown></div>;
}

/** About ten lines in the details beside a list: longer, and a text there starts closed. */
export const isLongText = (text: string) => text.split('\n').reduce((lines, line) => lines + Math.ceil(line.trim().length / 60), 0) > 10;

/** A book's own text, under what the choice gives: a long one is closed until it is asked for. */
export function FromTheBook({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text?.trim()) return null;
  const body = <LibraryText text={text} className="text-ink-secondary" />;
  return isLongText(text)
    ? <div className={cn('row-group', className)}><FoldHead key={text} title="From the book" value="">{body}</FoldHead></div>
    : <RowGroup title="From the book" as="div" className={className}>{body}</RowGroup>;
}

/** The head of what is chosen: its ring beside its name; a line on it and what there is to choose stand under both, as wide as the column. */
export function DetailHead({ ring, title, intro, children }: { ring: ReactNode; title: string; intro?: string | null; children?: ReactNode }) {
  return (
    // On a phone it follows its list in one column: space parts the two.
    <div className="flex flex-col gap-4 max-sm:mt-5">
      <div className="flex items-center gap-3">
        {ring}
        <h3 className={cn(CAP, 'min-w-0 flex-1 font-body text-xl leading-5 font-bold text-ink break-words')}>{title}</h3>
      </div>
      {intro && <p className="text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">{intro}</p>}
      {children}
    </div>
  );
}

/** Parts of one line set apart by short hairlines, 14 px. */
export function Marks({ children, className }: { children: ReactNode[]; className?: string }) {
  return (
    <div className={cn('parts-line text-sm', className)}>
      <span className="library-row-parts">{children.filter(Boolean).map((c, i) => <span key={i}>{c}</span>)}</span>
    </div>
  );
}
