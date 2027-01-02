// Added for Mistwarden on 2026-12-25.
// Placing summoned creatures, at the map's foot (drawing /dev/flows?f=summon): what is placed, how many of them stand, Undo last and Done.
import { X } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Row } from '@/components/ui/Row';
import { cardMotion } from '@/components/ui/slideAway';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import type { CreatureTemplate } from '@/types';
import { cn } from '@/utils/cn';

export interface SummonBarProps {
  creature: Pick<CreatureTemplate, 'name' | 'statBlock'>;
  disposition?: string | null;
  placed: number;
  count: number;
  busy?: boolean;
  onUndo: () => void;
  onDone: () => void;
  onCancel: () => void;
  className?: string;
}

export default function SummonBar({ creature, disposition = 'friendly', placed, count, busy = false, onUndo, onDone, onCancel, className }: SummonBarProps) {
  const all = placed >= count;
  return (
    <section ref={cardMotion.below} aria-label={`Place ${creature.name}`} className={cn('pointer-events-auto flex flex-col gap-3 bg-paper-white p-4', className)} onPointerDown={(e) => e.stopPropagation()}>
      <Row
        lead={<TokenSymbolAvatar token={{ name: creature.name, statBlock: creature.statBlock, characterId: null }} type="npc" disposition={disposition} className="size-10" />}
        title={creature.name}
        line={<span role="status">{all ? `${placed} of ${count} placed.` : `${placed} of ${count} placed. Tap a square.`}</span>}
        trailing={<IconButton ghost size="box" icon={X} label="Place none" onClick={onCancel} disabled={busy} />}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="soft" disabled={placed === 0 || busy} onClick={onUndo}>Undo last</Button>
        <Button type="button" variant={all ? 'soft-accent' : 'soft'} disabled={placed === 0} loading={busy} onClick={onDone}>Done</Button>
      </div>
    </section>
  );
}
