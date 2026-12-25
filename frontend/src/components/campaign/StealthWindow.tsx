// Added for Mistwarden on 2026-12-26.
/**
 * The DM's Compare Stealth window (`stealth.compare`): one row per creature that has rolled Stealth on the map shown, with its
 * total, who notices it and what each passive Perception counts. "Clear" forgets a total. It only shows: nothing here hides
 * or reveals a token, and nobody else is sent any of it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff } from 'lucide-react';
import { ListScroll, PictureGroup, Value } from '@/components/common/ChangeList';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import Modal, { ModalLead, OVER_FOOTER } from '@/components/ui/Modal';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { usePending } from '@/hooks/usePending';
import { useGameStore } from '@/stores/gameStore';
import type { HiddenCreature, StealthCompareAck, StealthOpponent } from '@/types/initiativeTools';
import { cn } from '@/utils/cn';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';

/** "A", "A and B", "A, B and C". */
const listed = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Who notices it, as one or two sentences. */
export function noticedBy({ opponents }: HiddenCreature): string {
  if (opponents.length === 0) return 'No opponent on this map.';
  const noticing = opponents.filter((o) => o.notices).map((o) => o.name);
  const unknown = opponents.filter((o) => o.notices === null).map((o) => o.name);
  return [
    noticing.length ? `Noticed by ${listed(noticing)}.` : unknown.length < opponents.length && 'Noticed by nobody.',
    unknown.length > 0 && `Not known for ${listed(unknown)}.`,
  ].filter(Boolean).join(' ');
}

/** What one opponent's passive Perception is and counts; nothing where it is unknown, which noticedBy says. */
export function perceptionOf({ name, passive, mode, unaware, byHearingOnly, reasons }: StealthOpponent): string {
  if (unaware) return `${name} is unaware.`;
  if (passive === null) return '';
  const counted = [mode !== 'normal' && mode, ...(reasons ?? []), byHearingOnly && 'by hearing only'].filter(Boolean);
  return `${name} ${passive}${counted.length ? ` (${counted.join(', ')})` : ''}.`;
}

export default function StealthWindow({ onClose }: { onClose: () => void }) {
  const { socket } = useWebSocket();
  const tokens = useGameStore((s) => s.tokens);
  const [answer, setAnswer] = useState<StealthCompareAck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const clearing = usePending();
  // Only the newest answer is shown.
  const asked = useRef(0);

  const compare = useCallback(async () => {
    const mine = ++asked.current;
    const next = await socket.compareStealth();
    if (mine === asked.current) setAnswer(next);
  }, [socket]);
  useEffect(() => {
    void compare();
    return () => { asked.current += 1; };
  }, [compare]);

  const clear = (tokenId?: string) => void clearing.run('', async () => {
    setProblem(null);
    const done = await socket.clearStealth(tokenId);
    if (!done.ok) setProblem('error' in done && typeof done.error === 'string' ? done.error : 'That did not work.');
    await compare();
  });

  const hidden = answer?.ok ? answer.hidden : [];
  const refused = answer && !answer.ok ? answer.error : problem;
  return (
    <Modal
      icon={EyeOff}
      open
      onClose={onClose}
      title="Compare Stealth"
      size="lg"
      phoneSheet
      fitContent
      footer={(
        <>
          {hidden.length > 0 && <Button variant="soft" onClick={() => clear()} disabled={clearing.pending()}>Clear all</Button>}
          <Button variant="soft" onClick={onClose}>Done</Button>
        </>
      )}
    >
      <ListScroll>
        <ModalLead>Each Stealth total against the passive Perception of its opponents on the table’s map. A tie is not noticed. Only you see this.</ModalLead>
        {!answer && <Hint role="status" className="mt-4">Comparing.</Hint>}
        {answer?.ok && hidden.length === 0 && <Hint className="mt-4">No creature on this map has a Stealth total.</Hint>}
        <PictureGroup
          name="Hiding"
          count={hidden.length}
          rows={hidden.map((h) => {
            const token = tokens[h.tokenId];
            return {
              id: h.tokenId,
              lead: token ? <CombatantPicture entry={tokenPictureEntry(token)} token={token} down={false} slot decorative /> : undefined,
              title: h.name,
              line: <>{noticedBy(h)} {h.opponents.map(perceptionOf).filter(Boolean).join(' ')}</>,
              trailing: (
                <>
                  <Value>{h.total}</Value>
                  <Button variant="soft" className="h-11" aria-label={`Clear ${h.name}`} disabled={clearing.pending()} onClick={() => clear(h.tokenId)}>Clear</Button>
                </>
              ),
            };
          })}
        />
        {answer?.ok && answer.hints?.map((hint) => <Hint key={hint} className="mt-4 mb-2">{hint.replace(/\.?$/, '.')}</Hint>)}
      </ListScroll>
      {refused && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{refused}</p>}
    </Modal>
  );
}
