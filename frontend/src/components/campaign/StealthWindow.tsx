// Added for Mistwarden on 2026-12-26.
/**
 * The DM's Compare Stealth window (`stealth.compare`): one group per creature that has rolled Stealth on the map shown, with its
 * total, and a row for each opponent: who notices it and what its passive Perception counts. "Clear" forgets a total. It only shows: nothing here hides
 * or reveals a token, and nobody else is sent any of it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, X } from 'lucide-react';
import FramedPicture from '@/components/assets/FramedPicture';
import { ListScroll, Value } from '@/components/common/ChangeList';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { BlockHeader, Hint } from '@/components/ui/Block';
import Modal, { ModalLead, OVER_FOOTER } from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { CAP } from '@/components/ui/SettingsBlocks';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { usePending } from '@/hooks/usePending';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { HiddenCreature, StealthCompareAck, StealthOpponent } from '@/types/initiativeTools';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';
import { TokenSymbolAvatar } from './TokenSymbol';

/** What one opponent makes of the hidden creature: the outcome word with its colour, the passive value and what counts. */
export function outcomeOf({ passive, mode, unaware, byHearingOnly, reasons, inView, hiddenBy, notices }: StealthOpponent) {
  const [word, ink] = unaware || notices === false ? ['Unaware', 'text-ink-muted'] : notices ? ['Noticed', 'text-success-ink'] : ['Unclear', 'text-warning-ink'];
  // Nothing is counted for one that notices nothing.
  const facts = unaware ? ['Unconscious or petrified']
    : [notices === null && 'Perception unknown', mode === 'advantage' && 'Advantage', mode === 'disadvantage' && 'Disadvantage', ...(reasons ?? []), byHearingOnly && 'By hearing only', inView && 'Sees it clearly', hiddenBy]
      .filter((fact): fact is string => !!fact);
  return { word, ink, value: unaware ? null : passive, facts };
}

/** The hidden creature's picture before its name in the group head, at the head's symbol size. */
function HeadPicture({ token }: { token: Token }) {
  return token.imageUrl
    ? <FramedPicture src={token.imageUrl} alt="" className="size-4.5 rounded-full object-cover" />
    : <TokenSymbolAvatar token={token} name={tokenDisplayName(token)} type={token.type ?? 'npc'} disposition={token.disposition ?? null} characterId={token.characterId ?? null} className="size-4.5" />;
}

/** One hidden creature as a group, one row per opponent. */
function HiddenGroup({ hidden, busy, onClear }: { hidden: HiddenCreature; busy: boolean; onClear: () => void }) {
  const tokens = useGameStore((s) => s.tokens);
  const token = tokens[hidden.tokenId];
  return (
    // flow-root: without it the head's top margin collapses into the lead's and the group stands 24, not 28, under it.
    <RowGroup aria-label={hidden.name} className="flow-root">
      <BlockHeader
        tone="sub"
        icon={token && <HeadPicture token={token} />}
        count={`Stealth ${hidden.total}`}
        end={<IconButton ghost size="hit" icon={X} label={`Clear ${hidden.name}`} className="-mx-3 -my-2.5" disabled={busy} onClick={onClear} />}
      >
        {hidden.name}
      </BlockHeader>
      {hidden.opponents.length === 0 ? <p className="group-note text-sm text-ink-muted">No opponent on this scene.</p> : (
        <ul aria-label={`Who notices ${hidden.name}`}>
          {hidden.opponents.map((o) => {
            const seer = tokens[o.tokenId];
            const { word, ink, value, facts } = outcomeOf(o);
            return (
              <li key={o.tokenId} data-row-item="">
                <Row
                  lead={seer ? <CombatantPicture entry={tokenPictureEntry(seer)} token={seer} down={false} slot decorative /> : <span aria-hidden="true" />}
                  title={o.name}
                  line={facts.length > 0 ? <span className="library-row-parts">{facts.map((fact) => <span key={fact}>{fact}</span>)}</span> : undefined}
                  trailing={<><Value>{value}</Value><span className={cn('min-w-18 text-center text-sm font-bold', CAP, ink)}>{word}</span></>}
                />
              </li>
            );
          })}
        </ul>
      )}
    </RowGroup>
  );
}

export default function StealthWindow({ onClose }: { onClose: () => void }) {
  const { socket } = useWebSocket();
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
        <ModalLead>Each Stealth total against the passive Perception of its opponents on the table’s map. A tie is not noticed. Nobody can hide from a creature that sees it clearly, unless a feature allows it. Only you see this.</ModalLead>
        {!answer && <Hint role="status" className="mt-4">Comparing.</Hint>}
        {answer?.ok && hidden.length === 0 && <Hint className="mt-4">No creature on this scene has a Stealth total.</Hint>}
        {hidden.map((h) => <HiddenGroup key={h.tokenId} hidden={h} busy={clearing.pending()} onClear={() => clear(h.tokenId)} />)}
        {answer?.ok && answer.hints?.map((hint) => <Hint key={hint} className="mt-4 mb-2">{hint.replace(/\.?$/, '.')}</Hint>)}
      </ListScroll>
      {refused && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{refused}</p>}
    </Modal>
  );
}
