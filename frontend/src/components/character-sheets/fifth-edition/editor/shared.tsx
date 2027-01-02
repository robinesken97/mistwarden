// Added for Mistwarden on 2026-12-25.
// What the sheet editor's sections share: the form they write to, and the rows of a list.

import type { ReactNode } from 'react';
import { Trash2, type LucideIcon } from 'lucide-react';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import SheetRow from '@/components/sheet/SheetRow';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import Button from '@/components/ui/Button';
import BackTo from '@/components/ui/BackTo';
import { BlockStack, Hint } from '@/components/ui/Block';
import { EditorField } from '@/components/campaign/EditorWindow';
import NumberField from '@/components/ui/NumberField';

type NumberFieldProps = React.ComponentProps<typeof NumberField>;
import { AREA_BOX, NUMBER_BOX, FIELD_BOX } from '@/components/campaign/npcEditor/shared';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { classSymbol } from '@/utils/libraryRowContent';
import type { SheetLibrary } from '@/utils/sheetDefaults';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';

export interface EditorForm {
  data: FifthEditionCharacterData;
  errors: Record<string, string>;
  update: (path: string, value: unknown) => void;
  /** What Save said about a box, under it. */
  fieldError: (key: string) => ReactNode;
  newRow: <T extends object>(row: T) => T;
  campaignId: string | null;
  /** The sheet as the editor opened on it: where nothing works a value out, this is what it goes back to. */
  opened: FifthEditionCharacterData;
  /** A row taken out of a list goes from `opened` too, so that the rows after it keep their own. */
  forgetRow: (list: 'inventory' | 'featuresAndTraits' | 'spells', index: number) => void;
  library: SheetLibrary;
}

/** A class's symbol before a label; "Fighter 3 / Wizard 2" typed by hand takes the first one's. */
export const classIcon = (name: string | undefined) => (
  <SymbolGlyph src={classSymbol({ name: (name ?? '').split('/')[0]!.replace(/\d+/g, '') }).src} className="block size-3.5" />
);

/** A label over a number box. */
export function NumberEntry({ label, id, hint, hintId, icon, className, children, ...props }: NumberFieldProps & {
  label: ReactNode; id: string; hint?: ReactNode; hintId?: string; icon?: ReactNode; children?: ReactNode;
}) {
  return (
    <EditorField label={label} htmlFor={id} icon={icon} hint={hint} hintId={hintId}>
      <NumberField id={id} {...props} className={cn(NUMBER_BOX, 'w-full', className)} />
      {children}
    </EditorField>
  );
}

/** A label over a text box. */
export function TextEntry({ label, id, value, onChange, hint, error, icon, ...input }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'id'> & {
  label: string; id: string; value: string; onChange: (value: string) => void; hint?: ReactNode; error?: string; icon?: ReactNode;
}) {
  return (
    <EditorField label={label} htmlFor={id} hint={hint} icon={icon}>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...input}
        className={cn(FIELD_BOX, 'w-full', error && 'border-danger-ink!', input.className)}
      />
      {error && <p id={`${id}-error`} className="text-sm leading-5 text-danger-ink">{error}</p>}
    </EditorField>
  );
}

/** A label over several lines of text, which stay left. */
export function AreaEntry({ label, id, value, onChange, hint, rows = 3, ...rest }: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value' | 'id'> & {
  label: string; id: string; value: string; onChange: (value: string) => void; hint?: ReactNode;
}) {
  return (
    <EditorField label={label} htmlFor={id} hint={hint}>
      <textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} {...rest} className={AREA_BOX} />
    </EditorField>
  );
}

/** A worked-out number standing where a box would: muted, not to be typed in. */
export function Worked({ label, id, value, title, icon }: { label: string; id: string; value: ReactNode; title?: string; icon?: ReactNode }) {
  return (
    <EditorField label={label} icon={icon}>
      <output aria-label={label} id={id} title={title} className={cn(NUMBER_BOX, 'flex w-full items-center justify-center text-ink-muted')}>{value}</output>
    </EditorField>
  );
}

/** A row of a list: closed, a press opens its fields in place, Remove stands under them. */
export function ListRow({ tone, symbol, title, parts, warnings, open, onToggle, onRemove, removeLabel, children }: {
  /** What goes past the rules, as the sheet's own row says it. */ warnings?: string[]; tone?: React.ComponentProps<typeof SheetRow>['tone']; symbol: ReactNode; title: string; parts?: ReactNode[]; open: boolean; onToggle: () => void; onRemove: () => void; removeLabel: string; children: ReactNode;
}) {
  return (
    <SheetRow
      symbol={symbol}
      tone={tone}
      title={title}
      parts={parts}
      warnings={warnings}
      chevron
      open={open}
      onToggle={onToggle}
      details={{
        body: (
          <BlockStack>
            {children}
            <Button type="button" variant="soft" className="w-full text-danger-ink!" aria-label={removeLabel} onClick={onRemove}>
              <Trash2 aria-hidden="true" className="size-4" /> <span className="[text-box:trim-both_cap_alphabetic]">Remove</span>
            </Button>
          </BlockStack>
        ),
      }}
    />
  );
}

/** The row that adds the next, at the end of a list. */
export function AddRow({ icon, children, onClick, disabled }: { icon?: LucideIcon; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <div data-row-item="">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
      >
        <AddLine icon={icon}>{children}</AddLine>
      </button>
    </div>
  );
}

/** A list that has nothing yet says so above its add row, 24 px of ink over the ring as the attacks' own. */
export function NoRows({ children }: { children: ReactNode }) {
  return <Hint className="mb-3">{children}</Hint>;
}

/** A bonus as it is read, with the minus sign. */
export const signed = (n: number) => formatModifier(n).replace('-', '\u2212');

/** The way back in a row of numbers: one slot of one width, empty while nothing in the row was changed. One press takes back all that was. */
export function RowBack({ label, back }: { label: string; back: { to: string; run: () => void }[] }) {
  return (
    <span className="flex size-8 shrink-0">
      {back.length > 0 && <BackTo bare to={back.map((b) => b.to).join(' and ')} label={label} onClick={() => back.forEach((b) => b.run())} />}
    </span>
  );
}

type Level = 'none' | 'proficient' | 'expertise';
interface Adds { level: Level; other: number }

/**
 * What a skill's or a save's arrow takes back: what was changed since the window opened, and only that, so an other bonus nobody touched stays.
 * With nothing changed it goes to what the book gives: `given` by class or origin, and no other bonus. None where the row says that already.
 */
export function addsBack(now: Adds, opened: Adds, given: boolean, set: { level: (level: Level) => void; other: (bonus: number) => void }) {
  const to = (target: Adds) => [
    ...(now.level !== target.level ? [{ to: target.level === 'none' ? 'not proficient' : target.level, run: () => set.level(target.level) }] : []),
    ...(now.other !== target.other ? [{ to: target.other ? `other bonus ${signed(target.other)}` : 'no other bonus', run: () => set.other(target.other) }] : []),
  ];
  // What the class let the player choose is known only as it was on opening.
  const book = to({ level: opened.level === 'none' && given ? 'proficient' : opened.level, other: 0 });
  const changed = to(opened);
  return book.length && changed.length ? changed : book;
}
