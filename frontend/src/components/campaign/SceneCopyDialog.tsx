// ============================================
// SceneCopyDialog: Duplicate scene, Duplicate template and Save as template
//
// A dialog 400 px wide, a sheet of the same rows on a phone (with a grip; a
// drag down past 30 percent of it closes it, as a BottomSheet's): the copy's
// Name, then what comes along as three two-segment choices, Tokens (Leave
// out | Copy), Fog (Reset | Copy) and Drawings (Leave out | Copy), all Copy
// to start with, and a line on what always comes along. It always sends all
// three choices, never leaving one to the server's default.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import { Copy, X } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { Input } from '@/components/ui/Input';
import { CLOSE_BUTTON, DIALOG_ACTIONS, DIALOG_CARD, DIALOG_HEAD_LINE } from '@/components/ui/Modal';
import TitleTile from '@/components/ui/TitleTile';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useTableLayout } from '@/contexts/LayoutContext';
import { MAP_LIMITS } from '@/constants/mapLimits';
import type { DuplicateMapRequest } from '@/types';
import { cn } from '@/utils/cn';
import { CLOSE_DRAG_SHARE } from '@/components/campaign/compact/BottomSheet';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

export type SceneCopyKind = 'duplicate' | 'duplicateTemplate' | 'saveAsTemplate';

interface SceneCopyDialogProps {
  kind: SceneCopyKind;
  /** The name of the scene or template copied. */
  sourceName: string;
  /** The scene the table is on, which the help line names. */
  tableName?: string | null;
  /** Makes the copy; resolves once it is made and handled, with null, or with a message to show. */
  onSubmit: (request: Required<Pick<DuplicateMapRequest, 'tokens' | 'fog' | 'drawings'>> & { name: string }) => Promise<string | null>;
  onClose: () => void;
}

const TEXT: Record<SceneCopyKind, { title: string; submit: string }> = {
  duplicate: { title: 'Duplicate scene', submit: 'Duplicate and open to prepare' },
  duplicateTemplate: { title: 'Duplicate template', submit: 'Duplicate' },
  saveAsTemplate: { title: 'Save as template', submit: 'Save as template' },
};

/** The secondary and primary buttons' look: 40 px with a mouse, 44 on a touch screen. */
export const SCENE_BUTTON =
  'inline-flex min-w-0 items-center justify-center gap-2 min-h-10 pointer-coarse:min-h-11 px-4 rounded-xl text-sm whitespace-nowrap transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60';
export const SCENE_BUTTON_SECONDARY = `${SCENE_BUTTON} border border-brand font-medium text-brand-ink hover:bg-brand/10`;
export const SCENE_BUTTON_PRIMARY = `${SCENE_BUTTON} bg-brand font-semibold text-brand-text hover:brightness-110`;

type Part = 'leave' | 'copy';

export default function SceneCopyDialog({ kind, sourceName, tableName, onSubmit, onClose }: SceneCopyDialogProps) {
  const phone = useTableLayout() === 'phone';
  const titleId = useId();
  const nameId = useId();
  const helpId = useId();
  const [name, setName] = useState(kind === 'saveAsTemplate' ? sourceName : `${sourceName} (copy)`.slice(0, MAP_LIMITS.maxNameLength));
  const [tokens, setTokens] = useState<Part>('copy');
  const [fog, setFog] = useState<Part>('copy');
  const [drawings, setDrawings] = useState<Part>('copy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trapRef = useFocusTrap(true, () => { if (!busy) onClose(); });
  const dragFrom = useRef<number | null>(null);

  useEffect(() => {
    document.getElementById(nameId)?.focus();
  }, [nameId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    const refused = await onSubmit({ name: name.trim(), tokens: tokens === 'copy', fog: fog === 'copy', drawings: drawings === 'copy' });
    if (refused) {
      setError(refused);
      setBusy(false);
    }
  };

  const help = kind === 'saveAsTemplate'
    ? 'The picture, grid, walls and lights are always copied. A template is never active and never reaches players.'
    : kind === 'duplicate'
      ? `The picture, grid, walls and lights are always copied.${tableName ? ` The table stays on ${tableName}.` : ''}`
      : 'The picture, grid, walls and lights are always copied. The copy is a template too.';

  return (
    <FloatingLayer>
      <div aria-hidden="true" className="fixed inset-0 z-50 bg-black/50" />
      <div className={cn('fixed inset-0 z-50 flex justify-center', phone ? 'items-end' : 'items-center p-4')}>
        <div
          ref={trapRef}
          role="dialog"
          aria-modal="true"
          // A narrow dialog: its buttons share the row at every screen size (DIALOG_ACTIONS reads this, as Modal's sm and md panels set it).
          data-narrow=""
          aria-labelledby={titleId}
          className={cn(
            'flex w-full flex-col gap-2 overflow-y-auto border-float-edge bg-surface p-4',
            DIALOG_CARD,
            phone ? 'max-h-[calc(100dvh-1rem)] rounded-b-none pb-[calc(1rem+env(safe-area-inset-bottom))]' : 'max-h-[90dvh] max-w-[25rem]',
          )}
        >
          {phone && (
            <div
              aria-hidden="true"
              data-sheet-handle=""
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dragFrom.current = e.clientY; }}
              onPointerUp={(e) => {
                const from = dragFrom.current;
                dragFrom.current = null;
                const sheetPx = trapRef.current?.getBoundingClientRect().height ?? 0;
                if (from !== null && !busy && e.clientY - from > sheetPx * CLOSE_DRAG_SHARE) onClose();
              }}
              onPointerCancel={() => { dragFrom.current = null; }}
              className="-mt-4 flex h-11 shrink-0 touch-none items-start justify-center pt-[15px]"
            >
              <span className="block h-1.5 w-10 rounded-full bg-ink-muted/40" />
            </div>
          )}
          <form onSubmit={(e) => { void submit(e); }} className="contents">
            {/* 16 px of ink from the head's line to the first label: the dialog's 8 px gap and 8 more. */}
            <div data-modal-head-box="" className={cn('flex min-h-10 items-center gap-u12', DIALOG_HEAD_LINE, 'mb-u8')}>
              <TitleTile icon={Copy} />
              <h2 id={titleId} className={cn('min-w-0 flex-1 leading-6', CARD_TITLE_CLASS)}>{TEXT[kind].title}</h2>
              <button type="button" onClick={onClose} disabled={busy} aria-label="Close" title="Close" className={cn(CLOSE_BUTTON, '-my-0.5')}>
                <X className="size-[1.125rem]" aria-hidden="true" />
              </button>
            </div>
            <BlockStack>
              <Block>
                <FieldLabel htmlFor={nameId}>Name</FieldLabel>
                <Input
                  id={nameId}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={MAP_LIMITS.maxNameLength}
                  required
                />
              </Block>
              <ChoiceSegments label="Tokens" value={tokens} onChange={setTokens} options={[['leave', 'Leave out'], ['copy', 'Copy']]} disabled={busy} />
              <ChoiceSegments label="Fog" value={fog} onChange={setFog} options={[['leave', 'Reset'], ['copy', 'Copy']]} disabled={busy} />
              <ChoiceSegments label="Drawings" value={drawings} onChange={setDrawings} options={[['leave', 'Leave out'], ['copy', 'Copy']]} disabled={busy} />
            </BlockStack>
            {/* The labels' line boxes bring most of the 12 px; the note adds 4 px of its own, so its ink is 12 px under the segments. */}
            <Hint id={helpId} className="mt-1">{help}</Hint>
            {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
            <div className={DIALOG_ACTIONS}>
              <button type="button" onClick={onClose} disabled={busy} className={SCENE_BUTTON_SECONDARY}>Cancel</button>
              <button type="submit" disabled={busy || !name.trim()} aria-describedby={helpId} className={SCENE_BUTTON_PRIMARY}>
                {TEXT[kind].submit}
              </button>
            </div>
          </form>
        </div>
      </div>
    </FloatingLayer>
  );
}
