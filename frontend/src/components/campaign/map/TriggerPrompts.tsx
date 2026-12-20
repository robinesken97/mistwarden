// Added for Mistwarden on 2026-12-14 (p10 trig-item).
// ============================================
// The DM's trigger cards (mock trig-item 10 to 14): a creature stepped on a
// trigger (`trigger.fired`, backend services/areaTriggers.ts), so the DM is
// asked, in the table notices' place (TableNotice), as a reaction is:
// - the card: who in the accent, the trigger in bold, the spell it holds as a
//   library row (its dice with the type's symbol, the save) with a Hidden
//   pill while the players were not sent it, Resolve and Skip, and the
//   Attack and damage tile that decides what Resolve does;
// - after Resolve, its outcome (`area.damage`, `when: 'trigger'`) as a feed
//   line: taken (auto), to apply (suggest: Apply deals it with its type) or
//   the dice and DC to roll by hand (manual); a once-only trigger says it is
//   gone. Then Done.
// The server sends the open cards again with the map's `areas:request`, so
// they are kept by id; a card the server no longer holds goes when answered.
// ============================================

import { useEffect, useState } from 'react';
import { useOptionalWebSocket, useWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import type { AreaDamageEvent, TriggerFiredEvent } from '@/types/areas';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { Bomb } from 'lucide-react';
import PromptCard from '@/components/ui/PromptCard';
import { Who, What } from '@/components/ui/FeedLine';
import { Hint } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import DcPart from '@/components/ui/DcPart';
import { DieIcon } from '@/components/ui/DieButton';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';
import StatusPill from '@/components/ui/StatusPill';
import { spellSymbol } from '@/utils/libraryRowContent';
import { triggerParts } from './areaWords';

/** The Hidden pill's slot, the same in every card. */
const PILL_SLOT = 72;

export interface TriggerCardState {
  fired: TriggerFiredEvent;
  /** Resolved here or on another DM page: the outcome is on its way. */
  resolved: boolean;
  outcome: AreaDamageEvent | null;
}

/**
 * The save as a line of parts, as the cast's second line in the log (Robin 18.12., trap card: "format it properly"): "[target] DC 14 [DEX]"
 * (or the ability alone), "[d20] 9", the outcome word in its colour (rules 6: no pill). The rows' line of parts (index.css .library-row-parts):
 * a short hairline between two, whole parts wrap.
 */
function SaveParts({ save }: { save: NonNullable<AreaDamageEvent['save']> }) {
  const ability = FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(save.ability)];
  const rolled = save.total !== undefined && save.total !== null;
  const parts = [
    save.dc !== null ? <DcPart dc={save.dc} ability={ability} /> : <AbilityWord ability={ability} />,
    rolled && <span className="whitespace-nowrap"><DieIcon face={20} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{save.total}</span>,
    rolled && <span className={cn('font-bold', save.passed ? 'text-success-ink' : 'text-danger-ink')}>{save.passed ? 'Success' : 'Fail'}</span>,
  ].filter(Boolean);
  return <span className="library-row-parts" data-save-parts="">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
}

/** The outcome's lead line (mock 14): who in the accent, the trigger and the damage in bold with its type's symbol, the rest muted. The save is its own line under it (SaveParts). */
function OutcomeLine({ fired, outcome }: { fired: TriggerFiredEvent; outcome: AreaDamageEvent }) {
  const verb = fired.crossingTurn !== undefined ? 'crossed' : 'set off';
  const icon = outcome.damageType && <DamageTypeIcon type={outcome.damageType} size={14} named className="mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]" />;
  if (outcome.mode === 'manual' || outcome.amount === undefined) {
    return <><Who>{fired.tokenName}</Who> {verb} <What>{fired.name}</What>. Roll {icon}<What>{outcome.dice}</What>.</>;
  }
  return (
    <>
      <Who>{fired.tokenName}</Who> {verb} <What>{fired.name}</What> and {outcome.applied ? 'takes' : 'would take'} {icon}<What>{outcome.amount}</What>.
    </>
  );
}

/** The spell a glyph holds, as the card says it: "Hold Person (level 3)". */
function spellWords(spell: NonNullable<TriggerFiredEvent['storedSpell']>): string {
  return spell.level ? `${spell.name} (level ${spell.level})` : spell.name;
}

/** What happened, as the open card's lead says it: walked in, caught in the burst, opened its door, or set off by the DM. */
function FiredLine({ fired }: { fired: TriggerFiredEvent }) {
  if (fired.crossingTurn !== undefined) return <><Who>{fired.tokenName}</Who> passed through it. Resolve if its way led through.</>;
  if (fired.tokenId === null) return <>The <What>{fired.name}</What> went off with nobody there to catch.</>;
  if (fired.burstFt) return <><Who>{fired.tokenName}</Who> is caught in the <What>{fired.name}</What> burst ({fired.burstFt} ft).</>;
  if (fired.triggerOn === 'door') return <><Who>{fired.tokenName}</Who> opens the door the <What>{fired.name}</What> wards.</>;
  if (fired.triggerOn === 'manual') return <><Who>{fired.tokenName}</Who> sets off the <What>{fired.name}</What>.</>;
  return <><Who>{fired.tokenName}</Who> enters the <What>{fired.name}</What> square.</>;
}

export function TriggerCard({ card, onClose }: { card: TriggerCardState; onClose: () => void }) {
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const campaignId = useOptionalCampaign()?.campaign?.id ?? null;
  const { fired, outcome } = card;
  const spells = useCampaignSpellsQuery(campaignId, !!campaignId && !!fired.spellId);
  const spell = fired.spellId ? spells.data?.find((s) => s.id === fired.spellId) : undefined;
  const [busy, setBusy] = useState(false);
  const crossing = fired.crossingTurn !== undefined;
  const title = crossing ? `Crossed ${fired.name}` : 'Trigger';
  const gone = fired.onceOnly ? <><What>{fired.name}</What> is gone, it was once only.</> : undefined;

  const answer = async (choice: 'resolve' | 'skip') => {
    if (!socket) return;
    setBusy(true);
    const done = await socket.resolveTrigger({ id: fired.id, choice });
    setBusy(false);
    // Answered elsewhere, or dropped by a restart: the server holds it no more.
    if (!done.ok) { showToast(done.error, 'error'); onClose(); }
  };

  if (card.resolved) {
    // Suggest: the damage waits for the DM, dealt with its type as any typed hit is (the target's defenses act on it).
    const toApply = outcome && outcome.mode === 'suggest' && !outcome.applied && (outcome.amount ?? 0) > 0 ? outcome.amount! : null;
    const apply = () => {
      if (toApply === null || !outcome || !socket) return;
      const type = outcome.damageType ?? undefined;
      if (outcome.characterId) socket.emitCharacterHpUpdate({ characterId: outcome.characterId, delta: -toApply, ...(type && { damageType: type }), magical: true });
      else void socket.emitTokenDamage({ mapId: outcome.mapId, tokenId: outcome.tokenId, parts: [{ amount: toApply, ...(type && { type }) }], magical: true }).then((hit) => { if (!hit.ok) showToast(hit.error, 'error'); });
      onClose();
    };
    return (
      <PromptCard
        title={title}
      icon={Bomb}
        aria-label={`${crossing ? title : `Trigger ${fired.name}`}, resolved`}
        lead={outcome ? <OutcomeLine fired={fired} outcome={outcome} /> : <><Who>{fired.tokenName}</Who> {crossing ? 'crossed' : 'set off'} <What>{fired.name}</What>.</>}
        // The save's line first, then the once-only sentence 12 px of ink under it (the line's own spacing).
        note={outcome?.save ? <><SaveParts save={outcome.save} />{gone && <span className="mt-(--row-l2) block [text-box:trim-both_cap_alphabetic]">{gone}</span>}</> : gone}
        primary={toApply !== null ? { label: 'Apply', onClick: apply } : { label: 'Done', onClick: onClose }}
        secondary={toApply !== null ? { label: 'Skip', onClick: onClose } : undefined}
      >
        {toApply !== null && <Hint>{`Apply deals ${toApply} to ${fired.tokenName}, its resistances count.`}</Hint>}
      </PromptCard>
    );
  }

  const tile = fired.mode === 'auto'
    ? `Resolve rolls the damage and ${fired.tokenName}'s save, and applies them.`
    : fired.mode === 'suggest'
      ? `Resolve rolls the damage and ${fired.tokenName}'s save, you apply them.`
      : 'Resolve tells you the dice and the DC to roll.';
  const symbol = spellSymbol(spell?.school);
  return (
    <PromptCard
      title={title}
      icon={Bomb}
      aria-label={crossing ? title : `Trigger ${fired.name}`}
      lead={<FiredLine fired={fired} />}
      row={(
        <StaticLibraryRow
          symbol={<SymbolDisc ring={symbol.ring} className="size-10"><img src={symbol.src} alt="" className="size-2/3" draggable={false} /></SymbolDisc>}
          name={spell?.name ?? fired.name}
          parts={triggerParts(fired.dice, fired.damageType, fired.save ? { ability: fired.save.ability, dc: fired.save.dc } : null)}
          slots={[{ width: PILL_SLOT, node: fired.hidden && <StatusPill size="md" tone="warn" className="w-full justify-center">Hidden</StatusPill> }]}
        />
      )}
      primary={{ label: 'Resolve', onClick: () => void answer('resolve'), disabled: busy }}
      secondary={{ label: 'Skip', onClick: () => void answer('skip'), disabled: busy }}
    >
      {fired.tokenId === null
        ? <Hint>Nobody to deal it to. Resolve and Skip only close it.</Hint>
        : fired.storedSpell
        ? <Hint>{`It holds ${spellWords(fired.storedSpell)}: cast it at ${fired.tokenName}, or centred on them, from the spell list. Resolve and Skip only close the card.`}</Hint>
        : fired.dice ? <AutomationHint ruleKey={crossing ? 'effects' : 'attackDamage'}>{tile}</AutomationHint> : <Hint>The trigger has no dice. Resolve and Skip only close it.</Hint>}
      <Hint>Skip lets it pass. You can also roll by hand from the dice tray.</Hint>
    </PromptCard>
  );
}

/** Every open trigger card, each a table notice. Mounted once on the table page, for the DM. */
export function TableTriggerPrompts() {
  const { socket } = useWebSocket();
  const [cards, setCards] = useState<TriggerCardState[]>([]);
  useEffect(() => {
    const fired = (event: TriggerFiredEvent) => setCards((list) => (list.some((c) => c.fired.id === event.id) ? list : [...list, { fired: event, resolved: false, outcome: null }]));
    const resolved = ({ id, choice }: { id: string; choice: 'resolve' | 'skip' }) => setCards((list) => list.flatMap((c) => {
      if (c.fired.id !== id) return [c];
      // Skipped, or nothing to roll: the card closes; resolved with dice, it waits for the outcome.
      return choice === 'skip' || !c.fired.dice ? [] : [{ ...c, resolved: true }];
    }));
    const dealt = (event: AreaDamageEvent) => {
      if (event.when !== 'trigger') return;
      setCards((list) => list.map((c) => (c.resolved && !c.outcome && c.fired.areaId === event.areaId && c.fired.tokenId === event.tokenId ? { ...c, outcome: event } : c)));
    };
    socket.onTriggerFired(fired);
    socket.onTriggerResolved(resolved);
    socket.onAreaDamage(dealt);
    return () => {
      socket.off('trigger.fired', fired);
      socket.off('trigger.resolved', resolved);
      socket.off('area.damage', dealt);
    };
  }, [socket]);
  return (
    <>
      {cards.map((card) => (
        <TableNotice key={card.fired.id} data-trigger-card>
          <TriggerCard card={card} onClose={() => setCards((list) => list.filter((c) => c.fired.id !== card.fired.id))} />
        </TableNotice>
      ))}
    </>
  );
}
