// Added for Mistwarden on 2026-12-23.
/**
 * The window before a short or long rest (sketch bogen-offen/6-rast): what comes back and what ends, each with what it was
 * and what it becomes (utils/restRows.ts). What is no number stays a sentence under them. Both sheets ask with it (useSheetActions).
 */
import { Feather, Flame, FlameKindling, Heart, HeartPlus, Moon, PawPrint, Sparkles } from 'lucide-react';
import { slotPart } from '@/components/ui/nameSymbol';
import type { ReactNode } from 'react';
import { Button, Modal } from '@/components/ui';
import { Change, ListBody, ListGroup, type ListRow } from '@/components/common/ChangeList';
import StateIcon from '@/components/ui/StateIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { DiscContent, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { RestKind } from '@/utils/featureUses';
import { carriedSymbol, classSymbol, spellSymbol } from '@/utils/libraryRowContent';
import type { RestRow } from '@/utils/restRows';
import { levelName } from '@/utils/sheetMechanics';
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
  /** Spent slots a feature gives back with this rest (Arcane Recovery), for the player to choose; absent where none does. */
  recovery?: RestRecovery;
  /** The Hit Dice, each spent at once as its button is pressed (a short rest). */
  hitDice?: ReactNode;
  /** The choices this rest lets the character make again (Fiendish Resilience), each with the sheet's own picker. */
  choices?: ReactNode;
}

export interface RestRecovery {
  name: string;
  /** Slot levels in all. */
  budget: number;
  spent: Array<{ level: number; expended: number }>;
  /** One entry for each slot chosen, by its level. */
  chosen: number[];
  onChange: (chosen: number[]) => void;
}

function Recovery({ name, budget, spent, chosen, onChange }: RestRecovery) {
  const picked = chosen.reduce((sum, level) => sum + level, 0);
  return (
    <div role="group" aria-label={name} className="mt-4 flex flex-col gap-2">
      <p className="text-sm text-ink-secondary">{name}: {slotPart(`${picked} of ${budget} slot levels chosen`)}</p>
      <div className="flex flex-wrap gap-2">
        {spent.map(({ level, expended }) => {
          const count = chosen.filter((c) => c === level).length;
          return (
            <Button key={level} type="button" variant="soft" disabled={count >= expended || picked + level > budget} onClick={() => onChange([...chosen, level])}
              aria-label={`Recover a level ${level} slot, ${count} of ${expended} spent chosen`}>
              {levelName(level)} {count}/{expended}
            </Button>
          );
        })}
        <Button type="button" variant="soft" disabled={!chosen.length} onClick={() => onChange([])}>Clear</Button>
      </div>
    </div>
  );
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

export default function RestWindow({ kind, lead, rows, notes, sheet, problem, busy, onCancel, onConfirm, recovery, hitDice, choices }: RestWindowProps) {
  const title = kind === 'short' ? 'Short rest' : 'Long rest';
  const listed = (list: RestRow[]): ListRow[] => list.map((row) => ({
    id: row.id, symbol: symbolOf(row, sheet), tone: row.tone === 'plain' ? undefined : row.tone, title: row.title, parts: row.sub ? [row.sub] : undefined,
    trailing: row.from !== undefined && row.to !== undefined ? <Change from={row.from} to={row.to} /> : undefined,
  }));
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
      <ListBody lead={lead} problem={problem}>
        <ListGroup name="Comes back" rows={listed(rows.back)} />
        <ListGroup name="Ends" rows={listed(rows.ends)} />
        {hitDice}
        {recovery && <Recovery {...recovery} />}
        {choices}
        {!!notes.length && (
          <ul className="mt-4 space-y-2 text-sm text-ink-secondary">
            {notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        )}
      </ListBody>
    </Modal>
  );
}
