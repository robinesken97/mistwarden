// "Manage rolls" (sketch leiste-neu, board 4d): the saved rolls as rows, and the form that adds one or changes one.
import { useEffect, useState, type KeyboardEvent } from 'react';
import { Ellipsis, List, Loader2, Pencil, Trash2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Row } from '@/components/ui/Row';
import { BlockHeader } from '@/components/ui/Block';
import { PartsLine } from '@/components/ui/TermParts';
import DiceTerm from '@/components/ui/DiceTerm';
import { RollSymbol } from '../parts';
import { savedRollSymbol } from '../rollEntry';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { useDiceMacros } from '@/hooks/useDiceMacros';
import { MAX_MACRO_CHARACTER_NAME_LENGTH, MAX_MACRO_PURPOSE_LENGTH } from '@/constants/diceLimits';
import type { DiceMacro } from '@/types';
import { useUnsaved } from '@/components/common/useUnsaved';

const EMPTY = { name: '', expression: '', characterName: '', purpose: '' };
const FIELDS = [
  { key: 'name', label: 'Name', placeholder: 'e.g. Random weather', max: undefined, optional: false },
  { key: 'expression', label: 'Formula', placeholder: 'e.g. 4d6kh3', max: undefined, optional: false },
  { key: 'characterName', label: 'Character', placeholder: undefined, max: MAX_MACRO_CHARACTER_NAME_LENGTH, optional: true },
  { key: 'purpose', label: 'Purpose', placeholder: undefined, max: MAX_MACRO_PURPOSE_LENGTH, optional: true },
] as const;

interface Props {
  open: boolean;
  onClose: () => void;
  saved: ReturnType<typeof useDiceMacros>;
  /** What stands in the dice field, so "Manage rolls" saves it without typing it again. */
  initialExpression: string;
}

export default function SavedRollsWindow({ open, onClose, saved, initialExpression }: Props) {
  const { macros, loading, error, saving, add, update, remove, setError } = saved;
  const [fields, setFields] = useState(EMPTY);
  const [editing, setEditing] = useState<DiceMacro | null>(null);
  const [doomed, setDoomed] = useState<DiceMacro | null>(null);

  const { ref: scrollRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

  useEffect(() => {
    if (open) setFields({ ...EMPTY, expression: initialExpression.trim() });
  }, [open, initialExpression]);

  const reset = () => { setEditing(null); setFields(EMPTY); setError(null); };
  const close = () => { reset(); onClose(); };
  // The dice field's own text stands here on opening, so that alone is nothing typed.
  const before = editing
    ? { name: editing.name, expression: editing.expression, characterName: editing.characterName ?? '', purpose: editing.purpose ?? '' }
    : { ...EMPTY, expression: fields.expression && initialExpression.trim() };
  const unsaved = useUnsaved(open && FIELDS.some((f) => fields[f.key] !== before[f.key]), close, { busy: saving });
  const ready = !!fields.name.trim() && !!fields.expression.trim() && !saving;

  const save = async () => {
    if (!ready) return;
    if (await (editing ? update(editing.id, fields) : add(fields))) reset();
  };
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void save();
  };
  const edit = (macro: DiceMacro) => {
    setError(null);
    setEditing(macro);
    setFields({ name: macro.name, expression: macro.expression, characterName: macro.characterName ?? '', purpose: macro.purpose ?? '' });
  };

  return (
    <>
      <Modal mid open={open} onClose={unsaved.close} title="Saved rolls" icon={List} panelClassName="w-full max-w-sm p-u16 border-float-edge bg-surface"
        fitContent
        footer={(
          <Button type="button" variant="soft-accent" className="w-full" onClick={unsaved.close}>Done</Button>
        )}>
        {unsaved.dialog}
        {/* -mt-u16: the head's own gap, so a group head brings its 28 px inside the scroll area. */}
        <div ref={scrollRef} className={cn('-mx-u16 -mt-u16 flex min-h-0 flex-col overflow-y-auto px-u16', scrollFade(more, { axis: 'y' }))}>
          {error && <p className="pt-u16 text-sm leading-5 text-danger-ink" role="alert">{error}</p>}
          {loading && macros.length === 0 && (
            <p className="flex items-center gap-u8 pt-u16 text-sm leading-5 text-ink-muted" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading your rolls.
            </p>
          )}
          {macros.length > 0 && (
            <div className="row-group">
              <BlockHeader as="div" tone="sub" count={macros.length}>Your rolls</BlockHeader>
              <ul className="row-list -mt-[15px]!">
                {macros.map((macro) => (
                  <Row
                    key={macro.id}
                    as="li"
                    lead={<span aria-hidden="true" className="grid size-10 place-items-center *:size-5!"><RollSymbol symbol={savedRollSymbol(macro)} /></span>}
                    title={<span className="font-semibold">{macro.name}</span>}
                    line={<PartsLine spoken parts={[<DiceTerm key="dice" groups={[{ expression: macro.expression }]} tap={false} />, ...[macro.characterName, macro.purpose].filter((p): p is string => !!p)]} />}
                    trailing={(
                      <ScenesMenu
                        label={`More for ${macro.name}`}
                        title="More."
                        sheetTitle={macro.name}
                        items={[
                          { kind: 'command', id: 'edit', label: 'Edit', icon: Pencil, run: () => edit(macro) },
                          { kind: 'command', id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger', run: () => setDoomed(macro) },
                        ]}
                        buttonClassName="-my-0.5 -mr-3 inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-secondary hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
                      >
                        <Ellipsis className="size-5" aria-hidden="true" />
                      </ScenesMenu>
                    )}
                  />
                ))}
              </ul>
            </div>
          )}
          <div className="row-group">
            <BlockHeader as="div" tone="sub">{editing ? 'Edit roll' : 'Add a roll'}</BlockHeader>
            <div className="flex flex-col gap-6">
              {FIELDS.map((f) => (
                <label key={f.key} className="flex flex-col gap-3">
                  <span className="text-center text-sm font-semibold text-ink [text-box:trim-both_cap_alphabetic]">
                    {f.label}{f.optional && <span className="font-normal text-ink-muted"> (optional)</span>}
                  </span>
                  <Input
                    value={fields[f.key]}
                    onChange={(e) => setFields((cur) => ({ ...cur, [f.key]: e.target.value }))}
                    onKeyDown={onEnter}
                    placeholder={f.placeholder}
                    maxLength={f.max}
                    className="h-11 rounded-[10px]! border-ink/20! bg-surface-dark! px-3! py-0! text-base"
                  />
                </label>
              ))}
              {/* The form's own button stands with its fields, not beside Done, which closes the window. */}
              <div className="flex gap-u8">
                {editing && <Button type="button" variant="soft" className="flex-1" onClick={reset}>Cancel</Button>}
                <Button type="button" variant="soft" className="flex-1 disabled:bg-fill-on disabled:text-ink-muted disabled:opacity-100!" disabled={!ready} loading={saving} onClick={() => void save()}>
                  {editing ? 'Save' : 'Add'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        isOpen={!!doomed}
        title="Delete saved roll"
        icon={Trash2}
        message={`Delete "${doomed?.name ?? 'this roll'}"? It leaves the Saved menu. Nothing you have already rolled is affected.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          const macro = doomed;
          setDoomed(null);
          if (!macro) return;
          if (editing?.id === macro.id) reset();
          void remove(macro);
        }}
        onCancel={() => setDoomed(null)}
      />
    </>
  );
}
