// Added for Mistwarden on 2027-01-01.
/**
 * The DM's Tour: a list of chapters, two in any campaign and two more in the
 * practice campaign, where each step finds the table ready for it.
 *
 * - A step says how the practice fight has to stand (tourSteps.ts `moment`),
 *   and the server puts it there unless it stands so already. A view through
 *   a player and a scene being prepared are left where a step is not about
 *   them (`keeps`). So every step can be played, whatever was skipped.
 * - The fight's way to play (Digital, Hybrid, At the table: the automation's presets)
 *   is switched on the fight's own card. A switch saves the preset in this
 *   practice campaign, sets "Roll real dice" on the Scout's sheet to match on
 *   this device, and has the server put the fight back to its start. What the
 *   DM had set before comes back when the chapter ends.
 * - The last card takes the way to a campaign the person runs: choose it, see
 *   each setting that changes, apply. That is the campaign's own save
 *   (PUT /api/campaigns/:id), which only its DM may do.
 */

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { BrickWall, Check, Crown, Dices, Map as MapIcon, PenLine, Signpost, Swords, UserRound, WandSparkles, type LucideIcon } from 'lucide-react';
import { Change, ListBody, ListScroll, RingSymbol } from '@/components/common/ChangeList';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import { facts } from '@/components/common/rowParts';
import GameSystemBadge from '@/components/common/GameSystemBadge';
import { readSheetView, useSheetView } from '@/components/sheet/useSheetView';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Modal from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { SEG } from '@/components/ui/SettingsBlocks';
import { AUTOMATION_ALWAYS, AUTOMATION_GROUPS, AUTOMATION_PRESETS, deriveAutomationPreset, withAutomationDefaults, type AutomationKey, type AutomationPreset, type AutomationValues } from '@/constants/automation';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import { closeEverywhere } from '@/hooks/useSharedClose';
import campaignService from '@/services/campaign.service';
import { useGameStore } from '@/stores/gameStore';
import { openSheet } from '@/stores/openSheetStore';
import { cancelTargets } from '@/stores/targetStore';
import { CampaignRole, CampaignStatus, type Campaign } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { optionalStorage } from '@/utils/optionalStorage';
import { AUTOMATION_MODES, DICE_OPTIONS } from './AutomationTiles';
import TableTour, { useTourOffer } from './TableTour';
import { useCampaignSave } from './useCampaignSave';
import {
  clearTour, CON_SAVE, FIGHT_TOUR, findShown, loadDone, loadTour, pageDom, PANEL_SHEET, saveDone, saveTour, TOUR_NAMES, TOUR_OWN_VIEW_EVENT, TOUR_START_EVENT, TOURS, type PlayWay, type TourKind,
} from './tour/tourSteps';

type Chapter = Exclude<TourKind, 'player'>;

const CHAPTERS: ReadonlyArray<{ kind: Chapter; icon: LucideIcon; title: string; says: string }> = [
  { kind: 'map', icon: MapIcon, title: TOUR_NAMES.map, says: 'Move, measure, dice' },
  { kind: 'build', icon: BrickWall, title: TOUR_NAMES.build, says: 'Fog, walls, light' },
  { kind: 'fight', icon: Swords, title: TOUR_NAMES.fight, says: 'Digital, Hybrid, At the table' },
  { kind: 'side', icon: UserRound, title: TOUR_NAMES.side, says: 'What your players see' },
];

const WAYS: ReadonlyArray<{ key: PlayWay; name: string; icon: LucideIcon; note: string }> = [
  { key: 'digital', name: 'Digital', icon: WandSparkles, note: 'The app rolls the dice and applies every rule.' },
  { key: 'hybrid', name: 'Hybrid', icon: Dices, note: 'Players roll real dice. The app rolls for your creatures and keeps track of slots, uses, durations and saves.' },
  { key: 'table', name: 'At the table', icon: PenLine, note: 'The app keeps the sheet and the map and reminds you of saves.' },
];
const WAY_OPTIONS = WAYS.map((w) => [w.key, w.name] as const);

/** The practice campaign's character in the fight (backend services/practiceCampaign.ts). */
const SCOUT = 'Practice Scout';

/** What the practice campaign and the Scout's sheet had before a chapter set a way of its own. */
interface OwnChoice {
  rules: Partial<AutomationValues>;
  realDice: boolean;
  /** The way the tour set since. Another one in its place is the DM's own doing, and stays. */
  set: AutomationPreset;
}
const RULES = Object.keys(AUTOMATION_PRESETS.digital) as Array<keyof (typeof AUTOMATION_PRESETS)['digital']>;
const rulesOf = (values: AutomationValues): Partial<AutomationValues> => Object.fromEntries(RULES.map((key) => [key, values[key]]));
const ownKey = (campaignId: string) => `mistwarden.tour-own:${campaignId}`;
/** Kept over a reload, which comes back to the chapter it was in. */
function loadOwnChoice(campaignId: string): OwnChoice | null {
  try {
    const saved = JSON.parse(optionalStorage.getItem(ownKey(campaignId)) ?? 'null') as OwnChoice | null;
    return saved?.rules ? saved : null;
  } catch {
    return null;
  }
}

const wordOf = (values: AutomationValues, key: AutomationKey): string =>
  key === 'dice' ? DICE_OPTIONS.find(([v]) => v === values.dice)![1] : AUTOMATION_MODES.find(([v]) => v === values[key])![1];

/** Every setting a way changes in a campaign's automation, in the groups of its Rules tab. One that is always on changes nothing at the table. */
export function wayChanges(stored: Campaign['automation'], way: PlayWay): Array<{ title: string; rows: Array<{ key: AutomationKey; label: string; from: string; to: string }> }> {
  const now = withAutomationDefaults(stored);
  const then = { ...now, ...AUTOMATION_PRESETS[way] };
  return AUTOMATION_GROUPS.map(({ title, rules }) => ({
    title,
    rows: rules.filter(({ key }) => !AUTOMATION_ALWAYS.has(key) && now[key] !== then[key]).map(({ key, label }) => ({ key, label, from: wordOf(now, key), to: wordOf(then, key) })),
  })).filter(({ rows }) => rows.length > 0);
}

export default function PracticeTour({ campaign, userId }: { campaign: Campaign; userId?: string }) {
  const { id, isPractice } = campaign;
  const { showToast } = useToast();
  const table = useOptionalCampaign();
  const chapters = CHAPTERS.filter(({ kind }) => isPractice || kind === 'map' || kind === 'build');
  const { shown, save } = useCampaignSave();
  const [listed, setListed] = useState(false);
  // The tour a reload was in the middle of.
  const [chapter, setChapter] = useState<Chapter | null>(() => chapters.find(({ kind }) => loadTour(id, kind) !== null)?.kind ?? null);
  // Counts the starts: each is a new card.
  const [start, setStart] = useState(0);
  // The step on screen, held here as well: a browser may refuse to store it. Unset after a reload, which reads the stored one.
  const [at, setAt] = useState<number>();
  const scout = campaign.characters?.find((c) => c.name === SCOUT)?.id;
  const { set: setScoutView } = useSheetView(scout ?? '');
  const values = withAutomationDefaults({ ...campaign.automation, ...shown.automation });
  const preset = deriveAutomationPreset(values);
  // The way just pressed, until the fight stands again in it. Presses run one after the other, and the last one wins.
  const [picked, setPicked] = useState<PlayWay | null>(null);
  const presses = useRef(0);
  const running = useRef(Promise.resolve());
  const now = useRef(values);
  useEffect(() => { now.current = values; });
  const before = useRef(loadOwnChoice(id));
  const keepOwn = (choice: OwnChoice | null) => {
    before.current = choice;
    if (choice) optionalStorage.setItem(ownKey(id), JSON.stringify(choice));
    else optionalStorage.removeItem(ownKey(id));
  };
  const way: PlayWay = picked ?? (preset === 'custom' ? 'digital' : preset);

  useTourOffer(listed || chapter !== null);

  // The campaigns this person runs besides this one; null until they are read.
  const [own, setOwn] = useState<Campaign[] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState<Campaign | null>(null);
  const [applying, setApplying] = useState(false);
  const [problem, setProblem] = useState('');
  const readOwn = useCallback(() => campaignService.getCampaigns().then(
    (all) => setOwn(all.filter((c) => !c.isPractice && c.userRole === CampaignRole.GM)),
    (err) => showToast(apiErrorMessage(err) ?? 'Failed to read your campaigns.', 'error'),
  ), [showToast]);
  useEffect(() => { if (chapter === 'fight') void readOwn(); }, [chapter, readOwn]);

  useEffect(() => {
    const open = () => {
      clearTour();
      setChapter(null);
      setListed(true);
    };
    window.addEventListener(TOUR_START_EVENT, open);
    return () => window.removeEventListener(TOUR_START_EVENT, open);
  }, []);

  // No chapter runs and none is being chosen: what the DM had before comes back, unless they set something else meanwhile.
  const giveBack = useEffectEvent(() => {
    running.current = running.current.then(async () => {
      const had = before.current;
      if (!had) return;
      if (deriveAutomationPreset(now.current) === had.set) {
        const same = RULES.every((key) => now.current[key] === had.rules[key]);
        if (!same && !(await save({ automation: { ...now.current, ...had.rules } }, 'Failed to put your way to play back.'))) return;
        if (scout) setScoutView({ realDice: had.realDice });
      }
      keepOwn(null);
    });
  });
  const over = chapter === null && !listed;
  useEffect(() => { if (over) giveBack(); }, [over]);

  const begin = (kind: Chapter) => {
    saveTour(id, kind, 0);
    setAt(0);
    setListed(false);
    setChapter(kind);
    setStart((n) => n + 1);
  };

  // The step on screen finds the table ready: the DM's own view of the table's scene, the Scout's sheet in the Sheet panel, and the fight where it has to stand.
  const asked = useRef(0);
  const ready = (index: number) => {
    setAt(index);
    const step = chapter && TOURS[chapter][index];
    if (!isPractice || !step) return;
    if (step.keeps !== 'view') window.dispatchEvent(new Event(TOUR_OWN_VIEW_EVENT));
    if (step.keeps !== 'scene' && table?.isPreparing) void table.backToTable();
    if (scout && (step.ways?.[way].targets ?? step.targets).includes(PANEL_SHEET.targets[0])) {
      const { tokens, tokensMapId } = useGameStore.getState();
      const token = Object.values(tokens).find((t) => t.characterId === scout);
      openSheet({ characterId: scout, tokenId: token?.id, mapId: token && (tokensMapId ?? undefined), quiet: true });
    }
    const ask = ++asked.current;
    const { moment } = step;
    if (!moment) return;
    // A target still to be chosen is the step before's: its bar lay over this one.
    cancelTargets();
    // So is the save's result: its note squeezed Initiative to its head on a phone. The hit's own save is the next step's.
    if (scout && moment !== 'damage' && moment !== 'save') closeEverywhere(`concentration:${scout}`);
    running.current = running.current.then(async () => {
      // A save already asked for, by the hit of the step before, is the one to play.
      const waits = () => findShown([CON_SAVE], pageDom) !== null;
      if (moment === 'save') await pageDom.wait(waits);
      if (ask !== asked.current || (moment === 'save' && waits())) return;
      try {
        await api.restartPracticeFight(id, moment);
      } catch (err) {
        showToast(apiErrorMessage(err) ?? 'Failed to set up this step.', 'error');
      }
    });
  };

  const playAs = (next: PlayWay, fight: boolean) => {
    const press = ++presses.current;
    setPicked(next);
    running.current = running.current.then(async () => {
      if (press !== presses.current) return;
      try {
        const had = before.current;
        keepOwn({ ...(had ?? { rules: rulesOf(now.current), realDice: !!scout && readSheetView(scout).realDice === true }), set: next });
        if (!(await save({ automation: { ...now.current, ...AUTOMATION_PRESETS[next] } }, 'Failed to switch the way to play.'))) { keepOwn(had); return; }
        if (scout) setScoutView({ realDice: next !== 'digital' });
        if (fight) await api.restartPracticeFight(id);
      } catch (err) {
        showToast(apiErrorMessage(err) ?? 'Failed to put the fight back.', 'error');
      } finally {
        if (press === presses.current) setPicked(null);
      }
    });
  };

  const choose = (kind: Chapter) => {
    begin(kind);
    if (!isPractice) return;
    if (kind === 'fight') playAs(way, false);
    // The others press the Wolf's Bite and the Shortbow on the map: a way with real dice, left on by the fight, asks for no target there.
    else if (preset === 'hybrid' || preset === 'table') playAs('digital', false);
    // Its switch on the sheet is this device's own: it stays on here when the way was switched back on another.
    else if (scout && readSheetView(scout).realDice) {
      if (!before.current) keepOwn({ rules: rulesOf(values), realDice: true, set: preset });
      setScoutView({ realDice: false });
    }
  };

  const switchTo = (next: PlayWay) => {
    // The fight is back at its start, and so is the tour, whose first step asks for that itself; the first and last steps hold for any way.
    const middle = !!at && at < FIGHT_TOUR.length - 1;
    if (middle) begin('fight');
    playAs(next, !middle);
  };

  const { name: wayName, note: wayNote, icon: WayIcon } = WAYS.find((w) => w.key === way)!;
  const closeOwn = () => { setChoosing(false); setTarget(null); setProblem(''); };
  const apply = async () => {
    if (!target) return;
    setApplying(true);
    setProblem('');
    try {
      await campaignService.updateCampaign(target.id, { automation: { ...withAutomationDefaults(target.automation), ...AUTOMATION_PRESETS[way] } });
      showToast(`${target.name} now plays ${wayName}.`, 'success');
      closeOwn();
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? 'Failed to save the settings.');
    } finally {
      setApplying(false);
    }
  };
  const changes = target ? wayChanges(target.automation, way) : [];

  const fightControls = (last: boolean) => (
    <div className="mt-u24 first:mt-0">
      <ChoiceSegments label="Way to play" hideLabel fit value={way} onChange={switchTo} options={WAY_OPTIONS} className={SEG} />
      {last && <>
        <p className="mt-u12 text-ink-secondary [text-box:trim-both_cap_alphabetic]">{wayNote}</p>
        <Button variant="soft" className="mt-u16 w-full" disabled={!own?.length} onClick={() => { setChoosing(true); void readOwn(); }}>Use this way in my own campaign</Button>
        <p className="mt-u12 text-ink-secondary [text-box:trim-both_cap_alphabetic]">
          {own?.length === 0 ? 'You run no other campaign yet. Create one on the dashboard, then come back here.' : 'Next you choose the campaign. This practice campaign is not changed.'}
        </p>
      </>}
    </div>
  );

  return (
    <>
      {/* Away while a window of its own is open: it stands over them and takes Escape first. It comes back to its step. */}
      {chapter && !choosing && !target && (
        <TableTour
          key={`${chapter}:${start}`} campaignId={id} kind={chapter} practice={isPractice === true} live={campaign.status === CampaignStatus.ACTIVE} userId={userId} role="GM"
          name={CHAPTERS.find(({ kind }) => kind === chapter)!.title}
          way={chapter === 'fight' ? way : undefined}
          extra={chapter === 'fight' ? fightControls : undefined}
          start={at} onStep={ready}
          onFinish={() => saveDone(id, chapter)} onEnd={() => setChapter(null)}
        />
      )}

      {listed && (
        <Modal icon={Signpost} open onClose={() => setListed(false)} title="Tour" size="sm" fitContent footer={<Button variant="soft" onClick={() => setListed(false)}>Cancel</Button>}>
          <ListScroll>
            <RowGroup title="Chapters">
              <ul aria-label="Chapters">
                {chapters.map(({ kind, icon: Icon, title, says }) => (
                  <li key={kind} data-row-item="">
                    <OpenRow
                      lead={<RingSymbol><Icon /></RingSymbol>} title={title} line={facts(`${TOURS[kind].length} steps`, says)} label={title} onOpen={() => choose(kind)}
                      trailing={<>{loadDone(id).includes(kind) && <><Check className="size-5 text-brand-ink" aria-hidden="true" /><span className="sr-only">Done</span></>}{ROW_CHEVRON}</>}
                    />
                  </li>
                ))}
              </ul>
            </RowGroup>
          </ListScroll>
        </Modal>
      )}

      {choosing && !target && (
        <Modal icon={WayIcon} open onClose={closeOwn} title={`Use ${wayName}`} size="sm" fitContent footer={<Button variant="soft" onClick={closeOwn}>Cancel</Button>}>
          <ListScroll>
            <RowGroup title="Your campaigns">
              <ul aria-label="Your campaigns">
                {(own ?? []).map((c) => (
                  <li key={c.id} data-row-item="">
                    <OpenRow
                      lead={<RingSymbol grey><Crown /></RingSymbol>} title={c.name} label={c.name} onOpen={() => setTarget(c)} trailing={ROW_CHEVRON}
                      line={facts(<GameSystemBadge gameSystem={c.gameSystem} />, `${c.memberships?.length ?? 1} ${c.memberships?.length === 1 ? 'member' : 'members'}`)}
                    />
                  </li>
                ))}
              </ul>
            </RowGroup>
          </ListScroll>
        </Modal>
      )}

      {target && (
        <Modal
          icon={WayIcon} open onClose={closeOwn} closeDisabled={applying} title={`Use ${wayName}`} subtitle={target.name} size="sm" fitContent
          footer={<>
            <Button variant="soft" onClick={() => { setTarget(null); setProblem(''); }} disabled={applying}>Back</Button>
            <Button variant="soft-accent" onClick={() => void apply()} loading={applying} disabled={changes.length === 0}>Apply</Button>
          </>}
        >
          <ListBody
            problem={problem}
            lead={changes.length === 0 ? 'This campaign plays this way already.' : 'These settings change. You find them again under Rules in the campaign’s settings.'}
          >
            {changes.map(({ title, rows }) => (
              <RowGroup key={title} title={title}>
                <ul aria-label={title}>
                  {rows.map(({ key, label, from, to }) => <li key={key} data-row-item=""><Row title={label} trailing={<Change words from={from} to={to} />} /></li>)}
                </ul>
              </RowGroup>
            ))}
          </ListBody>
        </Modal>
      )}
    </>
  );
}
