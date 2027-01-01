// Added for Mistwarden on 2027-01-01.
// ============================================
// The encounter cards (EncounterCards.tsx) at the table, from the server's events (types/encounters.ts). Mounted once a page.
// - the DM: `encounter.spotted` as the strip over the map, Look opens the card. After the press the order itself says who has
//   rolled, so a reload or a second DM page shows the same; only what did not work is kept here.
// - a player: `initiative.ask` names their own creatures that still have to roll; what they rolled stays until the fight starts.
// ============================================

import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard, SpottedStrip, type InitiativeWaitCardProps } from '@/components/campaign/combat/EncounterCards';
import { useAsk } from '@/components/campaign/combat/TableCards';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { sheetQuery } from '@/hooks/useSheetOf';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import type { Campaign, CombatantEntry } from '@/types';
import type { EncounterClosedEvent, EncounterSpottedEvent, EncounterStartEvent, InitiativeAskEvent, InitiativeMissingEvent } from '@/types/encounters';
import { initiativeBonus, someoneSneaks } from '@/utils/encounterCard';
import { resolveCharacterInitiative } from '@/utils/rules/initiative';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

type TableCampaign = Pick<Campaign, 'gameSystem' | 'rules' | 'automation' | 'trackEncumbrance' | 'characters' | 'memberships'>;

export default function TableEncounters({ isGm, campaign }: { isGm: boolean; campaign: TableCampaign | null | undefined }) {
  return isGm ? <DmEncounters campaign={campaign} /> : <PlayerInitiative campaign={campaign} />;
}

/** The order before a fight: its combatants, and whether one is being made ready. */
function useOrder() {
  const combatants = useGameStore((s) => s.combat.combatants);
  const active = useGameStore((s) => s.combat.active);
  return { combatants, active, ready: !active && combatants.length > 0 };
}

function DmEncounters({ campaign }: { campaign: TableCampaign | null | undefined }) {
  const { socket } = useWebSocket();
  const { showToast } = useToast();
  const { busy, ask } = useAsk();
  const { combatants, active, ready } = useOrder();
  // Looking as a player: what only the DM is told steps aside.
  const preview = useTableChrome((s) => s.playerPreview);
  const [spotted, setSpotted] = useState<EncounterSpottedEvent | null>(null);
  const [sneaks, setSneaks] = useState<boolean>();
  /** The encounter whose card is open instead of its strip. */
  const [looked, setLooked] = useState<string | null>(null);
  const [missing, setMissing] = useState<InitiativeMissingEvent['tokens']>([]);
  /** The start as it was pressed: what did not work of it, and the names of those who never came into the order. */
  const [started, setStarted] = useState<{ sent: EncounterStartEvent; names: Record<string, string>; failed: InitiativeWaitCardProps['failed'] } | null>(null);

  useEffect(() => {
    const onSpotted = (event: EncounterSpottedEvent) => {
      setSpotted(event);
      void socket.compareStealth().then((answer) => setSneaks(answer.ok ? someoneSneaks(event, answer.hidden) : undefined));
    };
    const onClosed = ({ encounterId }: EncounterClosedEvent) => setSpotted((was) => (was?.encounterId === encounterId ? null : was));
    const onMissing = ({ tokens }: InitiativeMissingEvent) => {
      setMissing(tokens);
      // Someone was asked: the card stands on every DM page, this one's press or not.
      if (tokens.length > 0) setStarted((was) => was ?? { sent: { mapId: tokens[0].mapId, tokenIds: [] }, names: {}, failed: [] });
    };
    socket.onEncounterSpotted(onSpotted);
    socket.onEncounterClosed(onClosed);
    socket.onInitiativeMissing(onMissing);
    return () => {
      socket.off('encounter.spotted', onSpotted);
      socket.off('encounter.closed', onClosed);
      socket.off('initiative.missing', onMissing);
    };
  }, [socket]);

  // The fight runs, or its order was emptied: nothing waits any more.
  useEffect(() => { if (!ready) { setStarted(null); setMissing([]); } }, [ready]);

  if (preview || active) return null;

  const start = async (sent: EncounterStartEvent) => {
    const names = Object.fromEntries((spotted?.pairs ?? []).flatMap(({ creature, character }) => [[creature.tokenId, creature.name], [character.tokenId, character.name]]));
    const answer = await ask(socket.startEncounter(sent));
    if (!answer) return;
    // Nobody came into the order: the encounter stays open, and there is nothing to wait for.
    if (useGameStore.getState().combat.combatants.length === 0) return showToast(answer.failed[0]?.error ?? 'Nobody came into the initiative order.', 'error');
    setStarted({ sent, names, failed: answer.failed });
  };
  const dismiss = async () => {
    if (!spotted || !await ask(socket.dismissEncounter({ encounterId: spotted.encounterId }))) return;
    setSpotted(null);
    showToast('Dismissed until they meet again or somebody new comes into sight.', 'info', 8000, { label: 'Bring it back', onClick: () => void ask(socket.resetEncounters()) });
  };

  if (ready && started) {
    const byId = new Map(combatants.map((c) => [c.tokenId, c]));
    const ownerOf = (c: CombatantEntry) => campaign?.characters?.find((ch) => ch.id === c.characterId)?.userId;
    const withValue = combatants.flatMap((c) => (c.initiative === null ? [] : [{ c, value: c.initiative }]));
    const isParty = (c: CombatantEntry) => c.type === 'player' || campaign?.memberships?.some((m) => m.userId === ownerOf(c) && m.role === 'PLAYER');
    const again = async (id: string) => {
      const only = (ids?: string[]) => ids?.filter((one) => one === id);
      const answer = await ask(socket.startEncounter({ mapId: started.sent.mapId, tokenIds: [id], show: only(started.sent.show), surprised: only(started.sent.surprised) }));
      if (answer) setStarted((was) => was && { ...was, failed: [...was.failed.map((f) => ({ ...f, tokenIds: f.tokenIds.filter((one) => one !== id) })).filter((f) => f.tokenIds.length > 0), ...answer.failed] });
    };
    return (
      <TableNotice>
        <InitiativeWaitCard
          missing={missing.filter((m) => byId.get(m.tokenId)?.initiative === null)}
          rolled={withValue.filter(({ c }) => isParty(c)).map(({ c, value }) => ({ tokenId: c.tokenId, name: tokenDisplayName(c), userIds: [ownerOf(c)].filter((id) => id !== undefined), value }))}
          creatures={withValue.filter(({ c }) => !isParty(c)).map(({ c, value }) => ({ tokenId: c.tokenId, name: tokenDisplayName(c), value }))}
          surprised={combatants.filter((c) => c.surprised).map((c) => c.tokenId)}
          failed={started.failed}
          nameOf={(id) => { const c = byId.get(id); return c ? tokenDisplayName(c) : started.names[id] ?? 'A creature'; }}
          playerOf={(id) => campaign?.memberships?.find((m) => m.userId === id)?.user?.displayName ?? 'a player'}
          busy={busy}
          onRoll={(tokenId) => socket.emitInitiativeRoll({ tokenId, mapId: byId.get(tokenId)!.mapId })}
          onRetry={(_step, id) => void again(id)}
          onCallOff={() => socket.emitInitiativeEnd()}
          onStart={() => socket.emitInitiativeStart()}
        />
      </TableNotice>
    );
  }
  if (!spotted) return null;
  // Under the 2024 rule nobody is marked, so the marks say nothing of who noticed whom.
  const why = sneaks && campaign?.rules?.surprise === '2024-disadvantage-initiative' ? undefined : sneaks;
  const card = { event: spotted, sneaks: why, busy, onStart: (sent: EncounterStartEvent) => void start(sent), onDismiss: () => void dismiss() };
  return looked === spotted.encounterId
    ? <TableNotice><SpottedCard key={spotted.encounterId} {...card} /></TableNotice>
    : <SpottedStrip {...card} onLook={() => setLooked(spotted.encounterId)} />;
}

function PlayerInitiative({ campaign }: { campaign: TableCampaign | null | undefined }) {
  const { socket } = useWebSocket();
  const { combatants, ready } = useOrder();
  const tokens = useGameStore((s) => s.tokens);
  /** Everyone this player was asked for, and of them those who still have to roll. */
  const [asked, setAsked] = useState<{ all: string[]; open: string[] }>({ all: [], open: [] });

  useEffect(() => {
    const onAsk = (event: InitiativeAskEvent) => setAsked((was) => {
      const open = event.tokens.map((t) => t.tokenId);
      return { all: [...new Set([...was.all, ...open])], open };
    });
    socket.onInitiativeAsk(onAsk);
    return () => socket.off('initiative.ask', onAsk);
  }, [socket]);
  useEffect(() => { if (!ready) setAsked({ all: [], open: [] }); }, [ready]);

  // Gone from the order, or no longer asked and without a value: not this player's to roll any more.
  const mine = ready ? asked.all.flatMap((id) => combatants.filter((c) => c.tokenId === id && (c.initiative !== null || asked.open.includes(id)))) : [];
  const sheets = useQueries({ queries: mine.map((c) => sheetQuery(c.characterId)) });
  if (mine.length === 0) return null;

  const bonusOf = (c: CombatantEntry, sheet: unknown) => initiativeBonus(resolveCharacterInitiative(campaign?.gameSystem, sheet,
    campaign ? { automation: campaign.automation, rules: campaign.rules, tokenConditions: tokens[c.tokenId]?.conditions, trackEncumbrance: campaign.trackEncumbrance } : undefined));
  return (
    <TableNotice>
      <InitiativePromptCard
        tokens={mine.map((c, i) => ({ tokenId: c.tokenId, name: tokenDisplayName(c), bonus: bonusOf(c, sheets[i]?.data), value: c.initiative ?? undefined }))}
        onRoll={(answers) => answers.forEach(({ tokenId, typed }) => socket.emitInitiativeRoll({ tokenId, mapId: mine.find((c) => c.tokenId === tokenId)!.mapId, ...(typed && { typed }) }))}
        onClose={() => setAsked({ all: [], open: [] })}
      />
    </TableNotice>
  );
}
