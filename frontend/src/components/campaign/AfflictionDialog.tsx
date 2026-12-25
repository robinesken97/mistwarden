// Added for Mistwarden on 2026-12-25.
// ============================================
// Affliction: the DM puts one of the SRD's diseases, poisons or madness
// tables on creatures (`affliction.apply`). Opened from the token menu with
// the creature, or the selected ones, as the targets. Built like Apply effect
// (ApplyEffectDialog.tsx): the affliction, the targets, whether the players
// see it. The server knows what each does and who is immune, so its answer
// stands in the window afterwards, a row for each creature: some of it
// (damage, exhaustion) is the DM's to do by hand.
//
// A refusal is said in the window, which stays open. DM only.
// ============================================

import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useId, useState, type ReactNode } from 'react';
import { ShieldCheck, Skull } from 'lucide-react';
import type { Token } from '@/types';
import type { AfflictedTarget } from '@/types/creatureActions';
import { AFFLICTION_LIST, type AfflictionEntry, type AfflictionKind } from '@/constants/afflictions';
import { asSentence } from '@/utils/format';
import { spellSymbol } from '@/utils/libraryRowContent';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import socket from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Block, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { Row } from '@/components/ui/Row';
import StateIcon from '@/components/ui/StateIcon';
import { CAP, FieldLabel, OnOff } from '@/components/ui/SettingsBlocks';
import EffectTargets, { TARGETS_MAX, targetRefs } from './EffectTargets';
import { SymbolDisc, TokenSymbolAvatar } from './TokenSymbol';
import { elementSymbol, nameSymbol } from '@/components/ui/nameSymbol';

/** A kind's word behind its symbol; madness has none. */
function KindWord({ symbol, children }: { symbol: ReactNode; children: string }) {
  return <span className="flex items-center justify-center gap-1">{symbol}<span className={CAP}>{children}</span></span>;
}
const KINDS = [['disease', <KindWord symbol={elementSymbol('disease')}>Disease</KindWord>], ['poison', <KindWord symbol={nameSymbol('Poisoned')}>Poison</KindWord>], ['madness', 'Madness']] as const;
const ofKind = (kind: AfflictionKind) => AFFLICTION_LIST.filter((a) => a.kind === kind);

export interface AfflictionDialogProps {
  /** The creatures it was opened on. */
  initialTargetIds: string[];
  onClose: () => void;
  /** Filled in at the start (the dev page): the affliction, and the server's answer to it. */
  initialAffliction?: string;
  initialDone?: AfflictedTarget[];
}

export default function AfflictionDialog({ initialTargetIds, onClose, initialAffliction, initialDone }: AfflictionDialogProps) {
  const tokens = useGameStore((s) => s.tokens);
  const [entry, setEntry] = useState<AfflictionEntry>(() => AFFLICTION_LIST.find((a) => a.id === initialAffliction) ?? AFFLICTION_LIST[0]);
  const [targetIds, setTargetIds] = useState(initialTargetIds);
  const [hidden, setHidden] = useState(entry.hidden === true);
  const [incubating, setIncubating] = useState(false);
  const [failedByFive, setFailedByFive] = useState(false);
  const [done, setDone] = useState<AfflictedTarget[] | null>(initialDone ?? null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), note: useId() };

  const targets = targetIds.map((id) => tokens[id]).filter((t): t is Token => !!t);
  // Every creature selected, sent in as many requests as it takes.
  const refs = targetRefs(targets, Infinity);

  const pick = (next: AfflictionEntry | undefined) => {
    if (!next) return;
    setEntry(next);
    setHidden(next.hidden === true);
    setIncubating(false);
    setFailedByFive(false);
  };

  const apply = async () => {
    setBusy(true);
    setError('');
    const told: AfflictedTarget[] = [];
    for (let at = 0; at < refs.length; at += TARGETS_MAX) {
      const answer = await socket.applyAffliction({
        affliction: entry.id, targets: refs.slice(at, at + TARGETS_MAX), hidden,
        ...(incubating && { incubating }), ...(failedByFive && { failedByFive }),
      });
      if (answer.ok) { told.push(...answer.targets); continue; }
      // A later part refused: the earlier ones have it, so the rest are said in their rows and nothing is sent twice.
      if (at > 0) told.push(...refs.slice(at).map((target) => ({ target, text: [answer.error] })));
      else setError(asSentence(answer.error));
      break;
    }
    setBusy(false);
    if (told.length > 0) setDone(told);
  };

  if (done) {
    return (
      <Modal open icon={Skull} onClose={onClose} title={entry.name} footer={<Button type="button" variant="soft-accent" onClick={onClose}>Done</Button>}>
        <BlockRows>
          {done.map(({ target, text }) => {
            const token = 'tokenId' in target ? tokens[target.tokenId] : Object.values(tokens).find((t) => t.characterId === target.characterId);
            return (
              <Row
                key={'tokenId' in target ? target.tokenId : target.characterId}
                lead={<TokenSymbolAvatar token={token} type={token?.type} disposition={token?.disposition} className="size-10" />}
                title={token ? tokenDisplayName(token) : 'A creature no longer on the map'}
                line={text.map(asSentence).join(' ')}
              />
            );
          })}
        </BlockRows>
      </Modal>
    );
  }

  const ring = spellSymbol(null).ring;
  return (
    <Modal mid
      open
      icon={Skull}
      onClose={onClose}
      title="Affliction"
      closeDisabled={busy}
      footer={<>
        <Button type="button" variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="button" variant="soft-accent" onClick={apply} loading={busy} disabled={refs.length === 0}
          aria-label={`Apply ${entry.name} to ${refs.length} ${refs.length === 1 ? 'creature' : 'creatures'}`}>
          {`Apply to ${refs.length}`}
        </Button>
      </>}
    >
      <BlockStack>
        <ChoiceSegments label="Kind" value={entry.kind} options={KINDS} onChange={(kind) => pick(ofKind(kind)[0])} />
        <Block>
          <FieldLabel htmlFor={ids.name}>Affliction</FieldLabel>
          <Select id={ids.name} aria-label="Affliction" aria-describedby={ids.note} value={entry.id} onChange={(e) => pick(AFFLICTION_LIST.find((a) => a.id === e.target.value))} className={SELECT_BOX}
            // A poison and a disease have no drawing of their own: the Poisoned state's and the disease's; madness has none.
            optionIcon={entry.kind === 'poison' ? (_, closed) => <StateIcon name="poisoned" size={closed ? 14 : 16} />
              : entry.kind === 'disease' ? (_, closed) => elementSymbol('disease', closed ? 14 : 16) : undefined}>
            {ofKind(entry.kind).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Hint id={ids.note}>
            {entry.dc !== undefined
              ? <>For a creature that failed the <ShieldCheck size={16} className={`mr-[0.1875rem] inline-block ${ICON_ON_CAPS_16}`} aria-hidden="true" />{`DC ${entry.dc} CON save.`}</>
              : 'The server rolls on the table for each creature.'}
          </Hint>
        </Block>

        <EffectTargets targetIds={targetIds} onChange={setTargetIds} />

        <BlockRows>
          <Row
            lead={<SymbolDisc ring={ring} className="size-10"><StateIcon name="eyeoff" size={20} /></SymbolDisc>}
            title="Hidden" line="Players do not see the effect."
            trailing={<OnOff label="Hidden" checked={hidden} onChange={setHidden} />}
          />
          {entry.kind === 'disease' && (
            <Row
              lead={<SymbolDisc ring={ring} className="size-10"><StateIcon name="slowed" size={20} /></SymbolDisc>}
              title="Incubating" line="The symptoms do not show yet."
              trailing={<OnOff label="Incubating" checked={incubating} onChange={setIncubating} />}
            />
          )}
          {entry.failedByFive && (
            <Row
              lead={<SymbolDisc ring={ring} className="size-10"><StateIcon name="drop" size={20} /></SymbolDisc>}
              title="Failed by 5 or more" line="The creature is also unconscious."
              trailing={<OnOff label="Failed by 5 or more" checked={failedByFive} onChange={setFailedByFive} />}
            />
          )}
        </BlockRows>

        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      </BlockStack>
    </Modal>
  );
}
