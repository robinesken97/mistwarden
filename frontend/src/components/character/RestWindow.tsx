// Added for Mistwarden on 2026-12-23.
/**
 * The window before a short or long rest (sketch bogen-offen/6-rast): what comes back and what ends, each with what it was
 * and what it becomes (utils/restRows.ts). What is no number stays a sentence under them. Both sheets ask with it (useSheetActions).
 */
import { ArrowRight, Feather, Flame, FlameKindling, Heart, HeartPlus, Moon, PawPrint, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Modal } from '@/components/ui';
import { SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { RowGroup } from '@/components/ui/Row';
import StateIcon from '@/components/ui/StateIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { DiscContent, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import SheetRow from '@/components/sheet/SheetRow';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { RestKind } from '@/utils/featureUses';
import { carriedSymbol, classSymbol, spellSymbol } from '@/utils/libraryRowContent';
import type { RestRow } from '@/utils/restRows';
import type { DieFace } from '@/utils/rollFormula';

interface RestWindowProps {
  kind: RestKind;
  /** "It takes 8 hours." and what a short rest says of hit points. */
  lead: string;
  rows: { back: RestRow[]; ends: RestRow[] };
  /** takeRest's lines no row says. */
  notes: string[];
  /** The sheet the rest is taken on: an item's symbol is read from it. */
  sheet: FifthEditionCharacterData;
  problem: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function symbolOf(row: RestRow, sheet: FifthEditionCharacterData): ReactNode {
  switch (row.kind) {
    case 'hp': return <Heart aria-hidden="true" />;
    case 'form': return <PawPrint aria-hidden="true" />;
    case 'slots':
    case 'pactSlots': return <Sparkles aria-hidden="true" />;
    case 'hitDice': {
      const face = Number(/d(\d+)/.exec(String(row.symbol))?.[1] ?? 8) as DieFace;
      return <DieIcon face={face} className="text-inherit!" />;
    }
    case 'feature': return row.symbol ? <SymbolGlyph src={classSymbol({ name: String(row.symbol) }).src} /> : <Feather aria-hidden="true" />;
    case 'item': {
      const item = sheet.inventory?.[Number(row.symbol)];
      return item ? <SymbolGlyph src={carriedSymbol(item).src} /> : null;
    }
    case 'overchannel': return <Flame aria-hidden="true" />;
    case 'temporary': return <HeartPlus aria-hidden="true" />;
    case 'die': return <DieIcon face={Number(row.symbol) as DieFace} className="text-ink!" />;
    case 'exhaustion': return <StateIcon name="exhausted" />;
    default: return <DiscContent {...spellSymbol({ name: String(row.symbol) })} />;
  }
}

function Change({ from, to }: { from: number; to: number }) {
  return (
    <span className="grid grid-cols-[minmax(1.75rem,auto)_1rem_minmax(1.75rem,auto)] items-center justify-items-center gap-1.5 text-base leading-5 font-bold whitespace-nowrap text-ink tabular-nums lining-nums">
      <span className="font-normal text-ink-muted [text-box:trim-both_cap_alphabetic]">{from}</span>
      <ArrowRight aria-hidden="true" className="size-4 text-ink-muted" />
      <span className="sr-only"> to </span>
      <span className="[text-box:trim-both_cap_alphabetic]">{to}</span>
    </span>
  );
}

export default function RestWindow({ kind, lead, rows, notes, sheet, problem, busy, onCancel, onConfirm }: RestWindowProps) {
  const title = kind === 'short' ? 'Short rest' : 'Long rest';
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  const group = (name: string, list: RestRow[]) => !!list.length && (
    <RowGroup title={name}>
      <ul>
        {list.map((row) => (
          // The item draws the hairline over the row (index.css ROWS, data-row-item).
          <li key={row.id} data-row-item="">
            <SheetRow
              symbol={symbolOf(row, sheet)} tone={row.tone === 'plain' ? undefined : row.tone} title={row.title} parts={row.sub ? [row.sub] : undefined}
              trailing={row.from !== undefined && row.to !== undefined ? <Change from={row.from} to={row.to} /> : undefined}
            />
          </li>
        ))}
      </ul>
    </RowGroup>
  );
  return (
    <Modal
      open
      onClose={busy ? () => {} : onCancel}
      title={title}
      icon={kind === 'short' ? FlameKindling : Moon}
      size="sm"
      phoneSheet
      // A long rest lists more than a low window holds: the list scrolls, the two buttons stay.
      fitContent
      layer="overlay"
      closeDisabled={busy}
      footer={
        <>
          <Button type="button" variant="soft" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={onConfirm} loading={busy}>{title}</Button>
        </>
      }
    >
      {/* 4 px that move nothing: a trimmed first line reaches past its box, and the scroll area would cut it. */}
      <div ref={bodyRef} className={cn('-mt-1 min-h-0 overflow-y-auto pt-1', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
        {/* Trimmed to its capitals, so the 16 px under the head's line and the 28 over the first group are ink to ink (Safari 17 has no text-box: the 5 px of leading come off by margin). */}
        <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]">{lead}</p>
        {group('Comes back', rows.back)}
        {group('Ends', rows.ends)}
        {!!notes.length && (
          <ul className="mt-4 space-y-2 text-sm text-ink-secondary">
            {notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        )}
        {problem && <p role="alert" className="mt-4 text-sm text-danger-ink">{problem}</p>}
      </div>
    </Modal>
  );
}
