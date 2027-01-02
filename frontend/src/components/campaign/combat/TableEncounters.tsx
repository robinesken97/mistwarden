// Added for Mistwarden on 2027-01-01.
// ============================================
// The encounter cards (EncounterCards.tsx) at the table, from the server's events (types/encounters.ts). Mounted once a page.
// - the DM: `encounter.spotted` as the strip over the map, Look opens the card; while a fight runs its press adds the creatures to it. After
//   the press the order itself says who has rolled, so a reload or a second DM page shows the same; only what did not work is kept here.
//   One strip at a time: after an encounter an attack before the fight, creatures near, and a night that was broken (BeforeFightStrips).
// - a player: `initiative.ask` names their own creatures that still have to roll; what they rolled stays until the fight starts.
// ============================================

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { AttackStrip, NearStrip, NightCard, NightStrip } from '@/components/campaign/combat/BeforeFightStrips';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard, SpottedStrip, type InitiativeWaitCardProps } from '@/components/campaign/combat/EncounterCards';
import { useAsk, useGoOnResting } from '@/components/campaign/combat/TableCards';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import type { Campaign, CombatantEntry } from '@/types';
import type { HiddenCreature } from '@/types/initiativeTools';
import type { EncounterAttackEvent, EncounterClosedEvent, EncounterNearEvent, EncounterSpottedEvent, EncounterStartEvent, InitiativeAskEvent, InitiativeMissingEvent } from '@/types/encounters';
import { brokenWords, nearWords, tooFast } from '@/utils/beforeFight';
import { areSurprised, besidesFighters, initiativeAdds, failedWords, LOOK_AGAIN, meetWords, metCharacters, metCreatures, nobodySurprised, NO_CHANGES, type EncounterChanges } from '@/utils/encounterCard';
import { apiErrorMessage } from '@/utils/errors';
import { focusTheMap } from '@/utils/focusTheMap';
import { listed } from '@/utils/listed';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { isTravelMap } from '@/utils/travelRoute';

type TableCampaign = Pick<Campaign, 'id' | 'maps' | 'rules' | 'automation' | 'characters' | 'memberships'>;

export default function TableEncounters({ isGm, campaign }: { isGm: boolean; campaign: TableCampaign | null | undefined }) {
  const { socket, joinedEpoch } = useWebSocket();
  const joined = useRef(joinedEpoch);
  // This mounts once the map is read, often after the page asked for what is open (useInitiativeSync): asked again now that somebody listens, as the cards' own effects run first.
  useEffect(() => { if (joined.current) socket.emitInitiativeRequestState(); }, [socket, isGm]);
  return isGm ? <DmEncounters campaign={campaign} /> : <PlayerInitiative />;
}

/** What stands over the map, and its first line read out: the place for it is there before the words come. */
const Told = ({ said = '', children }: { said?: string; children?: ReactNode }) => <><p role="status" className="sr-only">{said}</p>{children}</>;

/** The order before a fight: its combatants, and whether one is being made ready. */
function useOrder() {
  const combatants = useGameStore((s) => s.combat.combatants);
  const active = useGameStore((s) => s.combat.active);
  return { combatants, active, ready: !active && combatants.length > 0 };
}

function DmEncounters({ campaign }: { campaign: TableCampaign | null | undefined }) {
  const { socket, joinedEpoch } = useWebSocket();
  const { showToast } = useToast();
  const { busy, ask } = useAsk();
  /** What broke the night is being put on the map. */
  const [placing, setPlacing] = useState(false);
  const { resting, resume } = useGoOnResting(socket);
  const { combatants, active, ready } = useOrder();
  /** The party's tokens on the map. */
  const party = useGameStore(useShallow((s) => Object.values(s.tokens).filter((t) => t.type === 'player').map((t) => t.id)));
  // Looking as a player: what only the DM is told steps aside.
  const preview = useTableChrome((s) => s.playerPreview);
  const [told, setSpotted] = useState<EncounterSpottedEvent | null>(null);
  const fighting = new Set(active ? combatants.map((c) => c.tokenId) : []);
  /** As it still concerns the fight that runs: somebody of it may have been added by hand since. */
  const spotted = told && besidesFighters(told, fighting);
  const [near, setNear] = useState<EncounterNearEvent | null>(null);
  const [attack, setAttack] = useState<EncounterAttackEvent | null>(null);
  const { night, pace } = useBeforeFight();
  /** The broken night whose strip was put away, or whose card is open, by how long was rested. */
  const [nightAt, setNightAt] = useState<{ rested: number; as: 'away' | 'card' } | null>(null);
  /** The Stealth totals, read where the event says no reasons (an older server). */
  const [hidden, setHidden] = useState<HiddenCreature[]>();
  /** The encounter whose card is open instead of its strip. */
  const [looked, setLooked] = useState<string | null>(null);
  /** What was changed on that card. */
  const [changed, setChanged] = useState<EncounterChanges & { of: string | null }>({ of: null, ...NO_CHANGES });
  /** A press here opened the card that comes next, so the keyboard goes on in it. */
  const [pressed, setPressed] = useState(false);
  const [missing, setMissing] = useState<InitiativeMissingEvent['tokens']>([]);
  /** The start as it was pressed: what did not work of it, and the names of those who never came into the order. */
  const [started, setStarted] = useState<{ sent: EncounterStartEvent; names: Record<string, string>; /** Whom the server held surprised. */ judged?: string[]; failed: InitiativeWaitCardProps['failed'] } | null>(null);

  useEffect(() => {
    const onSpotted = (event: EncounterSpottedEvent) => {
      setSpotted(event);
      if (!event.surpriseWhy?.length) void socket.compareStealth().then((answer) => setHidden(answer.ok ? answer.hidden : undefined));
    };
    const onClosed = ({ encounterId }: EncounterClosedEvent) => {
      setSpotted((was) => (was?.encounterId === encounterId ? null : was));
      setNear((was) => (was?.encounterId === encounterId ? null : was));
    };
    const onMissing = ({ tokens }: InitiativeMissingEvent) => {
      setMissing(tokens);
      // Someone was asked: the card stands on every DM page, this one's press or not.
      if (tokens.length > 0) setStarted((was) => was ?? { sent: { mapId: tokens[0].mapId, tokenIds: [] }, names: {}, failed: [] });
    };
    socket.onEncounterSpotted(onSpotted);
    socket.onEncounterClosed(onClosed);
    socket.onEncounterNear(setNear);
    socket.onEncounterAttack(setAttack);
    socket.onInitiativeMissing(onMissing);
    return () => {
      socket.off('encounter.spotted', onSpotted);
      socket.off('encounter.closed', onClosed);
      socket.off('encounter.near', setNear);
      socket.off('encounter.attack', setAttack);
      socket.off('initiative.missing', onMissing);
    };
  }, [socket]);

  // The fight runs, or its order was emptied: nothing waits any more.
  useEffect(() => { if (!ready) { setStarted(null); setMissing([]); setPressed(false); } }, [ready]);
  // Closed while this page was away, or by the fight: nobody tells. What is still open comes again with the join (useInitiativeSync asks after this).
  useEffect(() => { setSpotted(null); setNear(null); setAttack(null); setPressed(false); }, [joinedEpoch]);
  // What was told of before the fight; those who meet the party in it are told anew (`duringFight`).
  useEffect(() => { if (active) { setSpotted((was) => (was?.duringFight ? was : null)); setNear(null); setAttack(null); } }, [active]);
  useEffect(() => { if (ready) setAttack(null); }, [ready]);
  // The DM goes to another map, or one of the two is taken off it: nobody is left to start with. One told of a map not on this screen waits.
  const mapId = useGameStore((s) => s.tokensMapId);
  useEffect(() => { if (mapId) setAttack((was) => (was && was.mapId !== mapId ? null : was)); }, [mapId]);
  const gone = useGameStore((s) => !!attack && s.tokensMapId === attack.mapId && [attack.attacker, attack.target].some((c) => !s.tokens[c.tokenId]));
  useEffect(() => { if (gone) setAttack(null); }, [gone]);

  if (preview || (active && !spotted?.duringFight)) return <Told />;

  const start = async (sent: EncounterStartEvent, met: ReadonlyArray<{ tokenId: string; name: string }>, judged: string[]) => {
    const names = Object.fromEntries(met.map((c) => [c.tokenId, c.name]));
    setPressed(true);
    const answer = await ask(socket.startEncounter(sent));
    if (!answer) return;
    // Nobody came into the order: the encounter stays open, and there is nothing to wait for.
    if (useGameStore.getState().combat.combatants.length === 0) return showToast(answer.failed[0]?.error ?? 'Nobody came into the initiative order.', 'error');
    setStarted({ sent, names, judged, failed: answer.failed });
  };
  /** Into the fight that runs: no card waits, the order has them. Who is surprised and what did not work is said. */
  const join = async (sent: EncounterStartEvent, met: ReadonlyArray<{ tokenId: string; name: string }>) => {
    const answer = await ask(socket.joinEncounter(sent));
    if (!answer) return;
    const nameOf = (id: string) => met.find((c) => c.tokenId === id)?.name ?? 'A creature';
    const joined = answer.added.map(nameOf);
    if (joined.length > 0) showToast(`${listed(joined)} ${joined.length === 1 ? 'joins' : 'join'} combat. ${areSurprised([], answer.surprised.map(nameOf))}`.trim(), 'success', 8000);
    for (const { tokenIds, step, error } of answer.failed) showToast(`${listed(tokenIds.map(nameOf))}: ${failedWords({ step, error }).parts.join(' ')}`, 'error');
    focusTheMap();
  };
  const dismiss = async (encounterId: string, until: string) => {
    if (!await ask(socket.dismissEncounter({ encounterId }))) return;
    setSpotted((was) => (was?.encounterId === encounterId ? null : was));
    setNear((was) => (was?.encounterId === encounterId ? null : was));
    focusTheMap();
    showToast(`Dismissed until ${until}. ${LOOK_AGAIN} in the Initiative tab brings it back too.`, 'info', 8000, { label: 'Bring it back', onClick: () => void ask(socket.resetEncounters()) });
  };
  const y2024 = campaign?.rules?.surprise === '2024-disadvantage-initiative';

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
    const waiting = missing.filter((m) => byId.get(m.tokenId)?.initiative === null);
    return (
      <Told said={`Initiative: ${waiting.length > 0 ? `not rolled yet by ${listed(waiting.map((m) => m.name))}` : 'everyone has rolled'}.`}><TableNotice>
        <InitiativeWaitCard
          missing={waiting}
          rolled={withValue.filter(({ c }) => isParty(c)).map(({ c, value }) => ({ tokenId: c.tokenId, name: tokenDisplayName(c), userIds: [ownerOf(c)].filter((id) => id !== undefined), value }))}
          creatures={withValue.filter(({ c }) => !isParty(c)).map(({ c, value }) => ({ tokenId: c.tokenId, name: tokenDisplayName(c), value }))}
          surprised={combatants.filter((c) => c.surprised).map((c) => c.tokenId)}
          judged={started.judged}
          failed={started.failed}
          nameOf={(id) => { const c = byId.get(id); return c ? tokenDisplayName(c) : started.names[id] ?? 'A creature'; }}
          playerOf={(id) => campaign?.memberships?.find((m) => m.userId === id)?.user?.displayName ?? 'a player'}
          busy={busy}
          takesFocus={pressed}
          // Rolled meanwhile by its player or another DM: that total stays.
          onRoll={(tokenId) => void ask(socket.rollInitiativeGroup({ mapId: byId.get(tokenId)!.mapId, tokenIds: [tokenId], unsetOnly: true }))}
          onRetry={(_step, id) => void again(id)}
          onCallOff={() => void ask(socket.callOffInitiative())}
          onStart={() => void ask(socket.startPreparedCombat())}
        />
      </TableNotice></Told>
    );
  }
  if (spotted) {
    const met = spotted.pairs.flatMap((p) => [p.creature, p.character]);
    const inSight = new Set(met.map((c) => c.tokenId));
    const card = {
      event: spotted, fighting, busy, onDismiss: () => void dismiss(spotted.encounterId, 'they meet again or somebody new comes into sight'),
      onStart: (sent: EncounterStartEvent) => void (active ? join(sent, met) : start(sent, met, spotted.surprise.surprised)),
      nobody: nobodySurprised(spotted, hidden, y2024),
    };
    return (
      <Told said={`Encounter: ${meetWords(metCreatures(spotted.pairs), metCharacters(spotted.pairs)).join(' ')}.`}>
        {looked === spotted.encounterId
          ? <TableNotice><SpottedCard key={spotted.encounterId} {...card} takesFocus={pressed} changes={changed.of === spotted.encounterId ? changed : NO_CHANGES} onChange={(changes) => setChanged({ of: spotted.encounterId, ...changes })} /></TableNotice>
          : <SpottedStrip {...card} wholeParty={party.every((id) => inSight.has(id))} onLook={() => { setLooked(spotted.encounterId); setPressed(true); }} />}
      </Told>
    );
  }
  // An order is being made ready: nothing of what comes before it is asked any more.
  if (ready) return <Told />;
  if (attack) {
    return (
      <Told said={`${attack.attacker.name} attacks ${attack.target.name} before combat.`}>
        <AttackStrip event={attack} busy={busy} nobody={nobodySurprised({ pairs: [], surpriseWhy: attack.surpriseWhy }, [], y2024)}
          onDismiss={() => { setAttack(null); focusTheMap(); }} onStart={(sent) => void start(sent, [attack.attacker, attack.target], attack.surprise.surprised)} />
      </Told>
    );
  }
  if (near) {
    const { who, rest } = nearWords(near);
    return (
      <Told said={`${who} ${rest}`}>
        <NearStrip event={near} busy={busy} tooFast={campaign?.automation?.standardActions === 'manual' ? undefined : tooFast(pace)} onDismiss={() => void dismiss(near.encounterId, 'others come near')}
          // The card of the asked check goes on from here. The hint closes with the first total (`encounter.closed`).
          onAsk={() => void ask(socket.askPartyStealth()).then((answer) => answer && setNear(null))} />
      </Told>
    );
  }
  if (night && !(nightAt?.as === 'away' && nightAt.rested === night.restedMinutes)) {
    const as = (next: 'away' | 'card' | null) => setNightAt(next && { rested: night.restedMinutes, as: next });
    const map = campaign?.maps?.find((m) => m.id === mapId);
    const fight = async () => {
      setPlacing(true);
      try {
        const { start: sent, met } = await api.fightOfTheNight(campaign!.id, map!.id);
        await start(sent, met, sent.surprised ?? []);
      } catch (error) { showToast(apiErrorMessage(error) ?? 'No answer from the server. Try again.', 'error'); }
      setPlacing(false);
    };
    const props = { night, busy: busy || resting || placing, onResume: resume, ...(night.by?.creatures?.length && !night.fought && map && !isTravelMap(map) && { onFight: () => void fight() }) };
    return (
      <Told said={brokenWords(night)}>
        {nightAt?.as === 'card'
          ? <TableNotice><NightCard {...props} takesFocus onClose={() => as(null)} onWake={(characterId) => void ask(socket.wake({ characterId }))} onEnd={() => void ask(socket.wake({ end: true })).then((answer) => answer && showToast('The night is over, without a long rest.', 'info'))} /></TableNotice>
          : <NightStrip {...props} onDismiss={() => { as('away'); focusTheMap(); showToast('The long rest waits in Pass time.', 'info'); }} onLook={() => as('card')} />}
      </Told>
    );
  }
  return <Told />;
}

const NOT_ASKED = { all: new Map<string, number | undefined>(), open: [] };

function PlayerInitiative() {
  const { socket, joinedEpoch } = useWebSocket();
  const { combatants, ready } = useOrder();
  /** Everyone this player was asked for with what is added to the d20, and of them those who still have to roll. */
  const [asked, setAsked] = useState<{ all: ReadonlyMap<string, number | undefined>; open: string[] }>(NOT_ASKED);
  /** Sent and not answered yet: the order brings the total, or the server refuses. */
  const [sent, setSent] = useState<string[]>([]);

  useEffect(() => {
    const onAsk = ({ tokens }: InitiativeAskEvent) => setAsked((was) => ({ all: new Map([...was.all, ...tokens.map((t) => [t.tokenId, t.bonus] as const)]), open: tokens.map((t) => t.tokenId) }));
    socket.onInitiativeAsk(onAsk);
    return () => socket.off('initiative.ask', onAsk);
  }, [socket]);
  useEffect(() => { if (!ready) setAsked(NOT_ASKED); }, [ready]);
  useEffect(() => setSent((was) => was.filter((id) => combatants.some((c) => c.tokenId === id && c.initiative === null))), [combatants]);
  useEffect(() => {
    const free = () => setSent([]);
    free();
    socket.onServerRefusal(free);
    return () => socket.off('error', free);
  }, [socket, joinedEpoch]);

  // Gone from the order, or no longer asked and without a value: not this player's to roll any more.
  const mine = ready ? [...asked.all.keys()].flatMap((id) => combatants.filter((c) => c.tokenId === id && (c.initiative !== null || asked.open.includes(id)))) : [];
  if (mine.length === 0) return <Told />;

  const left = mine.filter((c) => c.initiative === null);
  return (
    <Told said={left.length > 0 ? `Roll initiative for ${listed(left.map(tokenDisplayName))}.` : 'Initiative: you have rolled.'}><TableNotice>
      <InitiativePromptCard
        tokens={mine.map((c) => ({ tokenId: c.tokenId, name: tokenDisplayName(c), adds: initiativeAdds(asked.all.get(c.tokenId)), value: c.initiative ?? undefined }))}
        busy={left.some((c) => sent.includes(c.tokenId))}
        onRoll={(answers) => {
          setSent(answers.map((a) => a.tokenId));
          answers.forEach(({ tokenId, typed }) => socket.emitInitiativeRoll({ tokenId, mapId: mine.find((c) => c.tokenId === tokenId)!.mapId, ...(typed && { typed }) }));
        }}
        onClose={() => setAsked(NOT_ASKED)}
      />
    </TableNotice></Told>
  );
}
