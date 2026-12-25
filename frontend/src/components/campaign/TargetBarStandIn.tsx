// Added for Mistwarden on 2026-12-25.
// Stands in for the bar of a choice of targets (components/sheet/target/TargetBar.tsx) until that is built: it replaces
// this file at its one place, TargetFoot.tsx. What it says comes from the action pressed, never from who is on the map.

import { X } from 'lucide-react';
import { Button } from '@/components/ui';
import { cancelTargets, clearTargetResult, rollWithoutTarget, useTargets, type TargetNeed } from '@/stores/targetStore';

const ASK: Record<TargetNeed['kind'], string> = {
  one: 'Choose a target.',
  several: 'Choose the targets.',
  rays: 'Choose a target for each ray.',
  area: 'Place the area on the map.',
};
const CAP = '[text-box:trim-both_cap_alphabetic]';

export default function TargetBarStandIn() {
  const choice = useTargets((s) => s.choice);
  const result = useTargets((s) => s.result);
  const refusal = useTargets((s) => s.refusal);
  const line = refusal?.text ?? (choice ? ASK[choice.need.kind] : 'Sent.');
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className={`text-base font-bold text-ink ${CAP}`}>{(choice ?? result)?.source.name ?? 'Target'}</p>
          <p className={`text-sm text-ink-muted ${CAP}`}>{line}</p>
        </div>
        <button
          type="button"
          aria-label={choice ? 'Cancel the choice' : 'Close'}
          onClick={() => { if (choice) cancelTargets(); clearTargetResult(); }}
          className="hit-44 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {choice?.without && <Button variant="soft" className="w-full" onClick={rollWithoutTarget}>Without target</Button>}
    </div>
  );
}
