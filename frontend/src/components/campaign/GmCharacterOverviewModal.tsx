// Added for Mistwarden on 2026-12-06. Restyled on 2026-12-12 to docs/mockups/gm-overview.html.
/**
 * GM Character Overview Modal
 *
 * Side-by-side overview of all characters in the campaign for the GM:
 * name, class + level, HP (+ temp), AC, passive Perception, hit dice,
 * conditions and exhaustion, spell slots (the sheet's slot strip, read-only),
 * inspiration (a pill, or − count + with Campaign.inspirationAsPoints; saved via
 * the existing character update path), and
 * per-character level-up approval when Campaign.requireLevelUpApproval is on.
 *
 * Every card has the same five rows, so cards side by side are equally tall and
 * their rows line up: the name as the app's row (ui/Row, portrait or initial,
 * class symbol before the class), four figures over their words with the hit
 * point bar, then the groups Conditions, Spell slots and DM controls
 * (sketch nacht/skizzen/tisch-panels/3-party-uebersicht.png).
 *
 * Stays in sync via the same WebSocket events as the character sheet and
 * roster (`character.updated`, `character.hp.updated`, `roster.updated`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Dices, Heart, Shield, Users } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { Row, RowGroup, RowText } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StateIcon from '@/components/ui/StateIcon';
import { DieIcon } from '@/components/ui/DieButton';
import FramedPicture from '@/components/assets/FramedPicture';
import TokenSymbol from '@/components/campaign/TokenSymbol';
import { classFacts } from '@/components/character/characterFacts';
import { HpBar } from '@/components/ui/HpField';
import { headBarFill } from '@/components/sheet-head/bar';
import { SpellSlotStrip } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { HitPointsLine } from '@/components/character-sheets/fifth-edition/components/HitPointsLine';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { CAP, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { useCharacterHp } from '@/stores/gameStore';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import {
  exhaustionLevel,
  fifthEditionPassiveBreakdown,
  fifthEditionArmorClass,
  slotChips,
} from '@/utils/rules/fifthEdition';
import { hpInPlay } from '@/utils/characterHp';
import { hitDiceMaximum, hitDieExpression } from '@/utils/hitDice';
import { dieForExpression, type DieFace } from '@/utils/rollFormula';
import { conditionState, type StateKind } from '@/utils/tokenStates';
import { adjustInspiration, inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { GAME_SYSTEM_SHORT_LABELS, isGameSystem } from '@/constants/game-systems';
import { TokenType, type Character, type GmOverviewCharacter } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { sheetClassLevels } from '@/utils/rules/fifthEdition';

export interface GmCharacterOverviewModalProps {
  open: boolean;
  campaignId: string;
  requireLevelUpApproval?: boolean;
  /** Inspiration is a count the GM gives one at a time; off, a yes/no pill. */
  inspirationAsPoints?: boolean;
  /** Campaign.automation and Campaign.rules: whether conditions change passive Perception. */
  automation?: unknown;
  rules?: unknown;
  onClose: () => void;
  /** Optional click handler to inspect a character's full sheet. */
  onOpenCharacter?: (characterId: string) => void;
}

/** Text trimmed to its cap height, so it centres on what is drawn. */
const PerceptionIcon = SKILL_ICONS.perception;
const TRIM = '[text-box:trim-both_cap_alphabetic]';
const PANEL = 'rounded-xl bg-fill';
/** − and + beside the count: bare glyphs in a round 36 px target with a mouse and 44 px on a touch screen. */
const STEP =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:text-ink pointer-coarse:size-11 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

/**
 * The − and + glyphs, drawn from y 4 to y 20 of their 24-unit box. A minus has
 * no height of its own: an unstroked guide over the same span gives it the plus's box.
 */
const GLYPHS = {
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
} as const;

function Glyph({ name, filled = false }: { name: keyof typeof GLYPHS; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4.5 shrink-0" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={GLYPHS[name]} />
      {name === 'minus' && <path d="M12 4v16" stroke="none" />}
    </svg>
  );
}

/** The hit dice left and at full, and each kind of die once (the class's: d6 for a wizard), as the sheet's Hit Dice tile reads them. */
function readHitDice(data: FifthEditionCharacterData): { remaining: number; maximum: number; faces: DieFace[]; pools: string[] } | null {
  const pools = Array.isArray(data.hitDice) ? data.hitDice : [];
  if (pools.length === 0) return null;

  let remaining = 0;
  let maximum = 0;
  const faces: DieFace[] = [];

  for (const pool of pools) {
    maximum += hitDiceMaximum(pool) ?? 0;
    remaining += typeof pool.remaining === 'number' && Number.isFinite(pool.remaining)
      ? Math.max(0, pool.remaining)
      : 0;
    const die = hitDieExpression(pool, 0);
    const face = die ? dieForExpression(die) : null;
    if (face && !faces.includes(face)) faces.push(face);
  }

  // Read out a pool each, as two classes' dice are not one another's.
  const each = pools.map((pool) => [`${pool.remaining ?? 0} of ${hitDiceMaximum(pool) ?? 0}`, hitDieExpression(pool, 0)?.replace(/^1(?=d\d+$)/i, ''), pool.class].filter(Boolean).join(' '));
  return { remaining, maximum, faces, pools: each };
}

/** One figure with its symbol and word under it; `name` and `nameNote` are its tooltip, `said` what a screen reader hears. */
function Stat({ icon, label, said, name, nameNote, children }: { icon: React.ReactNode; label: string; said: string; name?: string; nameNote?: string; children: React.ReactNode }) {
  const stat = (
    <div className="flex min-w-0 flex-col items-center gap-2.5" role="group" aria-label={said}>
      <div data-tile-value className="flex h-4 items-center gap-1 text-xl font-bold text-ink lining-nums tabular-nums" aria-hidden="true">{children}</div>
      <div className="flex items-center gap-1 text-sm whitespace-nowrap text-ink-muted [&>svg]:size-3.5" aria-hidden="true">
        {icon}
        <span className={TRIM}>{label}</span>
      </div>
    </div>
  );
  return name ? <Tooltip side="top" tap content={[name, nameNote].filter(Boolean).join('\n')} className="min-w-0">{stat}</Tooltip> : stat;
}

/** A state's symbol in its kind's colour, as the map's badges (tokenCard/stateTone): harmful red, beneficial green, neutral blue. */
const KIND_INK: Readonly<Record<StateKind, string>> = { harmful: 'text-danger-ink', beneficial: 'text-success-ink', neutral: 'text-info-ink' };

/** An 18 px state symbol before its word in a line of parts, centred on the word's capitals. */
const STATE_SYMBOL = 'mr-1.5 inline-block [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-9px)]';

/** A section: a group head over its content. */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return <RowGroup as="div" title={label} className="min-w-0 text-center">{children}</RowGroup>;
}

export default function GmCharacterOverviewModal({
  open,
  campaignId,
  requireLevelUpApproval = false,
  inspirationAsPoints = false,
  automation,
  rules,
  onClose,
  onOpenCharacter,
}: GmCharacterOverviewModalProps) {
  const { socket } = useWebSocket();
  const { showToast } = useToast();
  const characterHpCache = useCharacterHp();

  const [characters, setCharacters] = useState<GmOverviewCharacter[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyInspiration, setBusyInspiration] = useState<Record<string, boolean>>({});
  const [busyApproval, setBusyApproval] = useState<Record<string, boolean>>({});

  const fetchSeq = useRef(0);

  const fetchOverview = useCallback(async (showSpinner = false) => {
    if (!campaignId) return;
    const seq = ++fetchSeq.current;
    if (showSpinner) setLoading(true);
    try {
      const { characters: next } = await api.getCampaignCharacterOverview(campaignId);
      if (seq !== fetchSeq.current) return;
      setCharacters(next);
      setLoadFailed(false);
    } catch (error) {
      if (seq !== fetchSeq.current) return;
      setLoadFailed(true);
      showToast(apiErrorMessage(error) || 'Could not load the party overview.', 'error');
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, [campaignId, showToast]);

  useEffect(() => {
    if (!open) return;
    void fetchOverview(true);
  }, [open, fetchOverview]);

  // Live updates: reuse the existing character & roster WebSocket events.
  useEffect(() => {
    if (!open || !socket || !campaignId) return;

    const handleCharacterUpdated = (payload: { characterId?: string; character?: Character }) => {
      if (!payload?.characterId) return;
      if (payload.character) {
        const updated = payload.character;
        setCharacters((prev) => {
          const exists = prev.some((c) => c.id === updated.id);
          if (!exists) return prev;
          return prev.map((c) => (c.id === updated.id ? { ...updated, owner: c.owner } : c));
        });
      } else {
        void fetchOverview(false);
      }
    };

    const handleHpUpdated = (payload: { characterId?: string }) => {
      if (!payload?.characterId) return;
      void fetchOverview(false);
    };

    const handleRosterUpdated = () => {
      void fetchOverview(false);
    };

    socket.on('character.updated', handleCharacterUpdated);
    socket.on('character.hp.updated', handleHpUpdated);
    socket.on('roster.updated', handleRosterUpdated);

    return () => {
      socket.off('character.updated', handleCharacterUpdated);
      socket.off('character.hp.updated', handleHpUpdated);
      socket.off('roster.updated', handleRosterUpdated);
    };
  }, [open, socket, campaignId, fetchOverview]);

  /** Gives (+1) or takes (-1) one inspiration. */
  const handleAdjustInspiration = async (character: GmOverviewCharacter, delta: number) => {
    if (character.gameSystem !== 'FIFTH_EDITION') return;
    const sheet = character.data as FifthEditionCharacterData;
    const next = adjustInspiration(sheet.inspiration, delta, inspirationAsPoints);

    setBusyInspiration((prev) => ({ ...prev, [character.id]: true }));
    try {
      const { character: saved } = await api.updateCharacter(character.id, {
        data: { ...sheet, inspiration: next },
        updatedAt: character.updatedAt,
      });
      setCharacters((prev) =>
        prev.map((c) => (c.id === character.id ? { ...saved, owner: c.owner } : c)),
      );
    } catch (error) {
      if (apiErrorStatus(error) === 409) {
        void fetchOverview(false);
        showToast('Character changed on another screen — refreshed.', 'info');
      } else {
        showToast(apiErrorMessage(error) || 'Could not update inspiration.', 'error');
      }
    } finally {
      setBusyInspiration((prev) => ({ ...prev, [character.id]: false }));
    }
  };

  const handleToggleLevelUpApproval = async (character: GmOverviewCharacter) => {
    const nextApproved = !character.levelUpApproved;
    setBusyApproval((prev) => ({ ...prev, [character.id]: true }));
    try {
      const { character: saved } = await api.setCharacterLevelUpApproval(
        campaignId,
        character.id,
        nextApproved,
      );
      setCharacters((prev) =>
        prev.map((c) => (c.id === character.id ? { ...saved, owner: c.owner } : c)),
      );
      showToast(
        nextApproved
          ? `Level-up approved for ${character.name}`
          : `Level-up approval revoked for ${character.name}`,
        'success',
      );
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Could not update level-up approval.', 'error');
    } finally {
      setBusyApproval((prev) => ({ ...prev, [character.id]: false }));
    }
  };

  const subtitle = [`${characters.length} ${characters.length === 1 ? 'PC' : 'PCs'}`, ...(requireLevelUpApproval ? ['Approval on'] : [])];

  return (
    <Modal
      icon={Users}
      open={open}
      onClose={onClose}
      title="Party overview"
      subtitle={characters.length > 0 ? subtitle : undefined}
      phoneSheet
      // Opened from the Party sheet on a phone, whose handle stays the only one.
      phoneSheetHandle={false}
      fitContent
      // The card surface (ui-design-rules §1), so its title tile reads as on every other dialog (was surface-light at 95 %).
      panelClassName={cn('p-u16 border-float-edge bg-surface', characters.length > 4 ? 'max-w-6xl' : 'max-w-[55rem]')}
    >
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
        {loading && characters.length === 0 ? (
          <p className="pt-u4 text-sm text-ink-muted" role="status">Loading party overview.</p>
        ) : loadFailed && characters.length === 0 ? (
          <div className="flex flex-col gap-u16 pt-u4">
            <p className="text-sm text-ink-muted">Could not load the party overview.</p>
            <Button variant="secondary" className="w-full" onClick={() => void fetchOverview(true)}>
              Try again
            </Button>
          </div>
        ) : characters.length === 0 ? (
          <p className="pt-u4 text-sm text-ink-muted">No characters are assigned to this campaign yet.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-u8">
            {characters.map((character) => {
              const is5e = character.gameSystem === 'FIFTH_EDITION';
              const sheet = is5e ? (character.data as FifthEditionCharacterData) : null;
              const displayName = (sheet?.characterName?.trim() || character.name).trim();
              const classes = sheet ? classFacts(sheetClassLevels(sheet)) : [];
              const classLine = sheet
                ? `Level ${sheet.level ?? 1} ${sheet.class || 'Adventurer'}`
                : isGameSystem(character.gameSystem)
                  ? GAME_SYSTEM_SHORT_LABELS[character.gameSystem]
                  : 'Character';
              const owner = character.owner?.displayName;
              // Class and player as parts of the row's second line (the rows' parts: a short hairline between them, never a middle dot, whole parts wrap).
              const subLine = (
                <span className="library-row-parts">
                  {classes.length ? classes.map((part, i) => <span key={i}>{part}</span>) : <span>{classLine}</span>}
                  {owner && <span>{owner}</span>}
                </span>
              );

              // Live HP: prefer WebSocket HP cache if present, fall back to sheet HP.
              // In a form (Wild Shape, Polymorph) the form's hit points are the ones in play: those are shown.
              const cachedHp = characterHpCache[character.id];
              const liveHp = cachedHp && hpInPlay(cachedHp);
              const sheetHp = sheet?.hp?.form ?? sheet?.hp;
              const hpCurrent = liveHp?.current ?? sheetHp?.current;
              const hpMax = liveHp?.max ?? sheetHp?.maximum;
              const hpTemp = liveHp?.temp ?? sheet?.hp?.temporary ?? 0;
              const hpKnown = typeof hpCurrent === 'number' && typeof hpMax === 'number';

              const acValue =
                sheet && typeof sheet.armorClass === 'number' ? (fifthEditionArmorClass(sheet).value ?? sheet.armorClass) : null;

              const passiveValue = sheet
                ? fifthEditionPassiveBreakdown(sheet, 'perception', sheet.passivePerceptionBonus ?? 0, undefined, { automation, rules }).total
                : null;

              const hitDice = sheet ? readHitDice(sheet) : null;

              const conditions =
                sheet && Array.isArray(sheet.conditions)
                  ? sheet.conditions.filter((c) => typeof c === 'string' && c.trim().length > 0)
                  : [];
              const exhaustion = sheet ? exhaustionLevel(sheet.exhaustionLevel) : 0;
              // Each state as its symbol and its word (§5), exhaustion first: no pill, a short hairline between two (§2).
              const states = [
                ...(exhaustion > 0 ? [{ key: 'exhaustion', name: `Exhaustion ${exhaustion}`, icon: 'exhausted' as const, kind: 'harmful' as const }] : []),
                // The index keeps two copies of one condition apart (a sheet's list is free text).
                ...conditions.map((condition, index) => ({ key: `condition-${index}:${condition}`, ...conditionState(condition), name: condition })),
              ];

              const hasSlots = sheet?.spellcasting ? slotChips(sheet).length > 0 : false;
              const inspiration = inspirationCount(sheet?.inspiration);
              const inspired = inspiration > 0;
              const approved = Boolean(character.levelUpApproved);
              const savingInspiration = Boolean(busyInspiration[character.id]);
              const savingApproval = Boolean(busyApproval[character.id]);

              // The app's row (ui/Row): the picture, or a player token's ring (class symbol or initial), 40 px, the name over the second line.
              const identity = (
                <>
                  <span className="row-ring">
                    {character.tokenImageUrl ? (
                      <FramedPicture src={character.tokenImageUrl} alt="" className="size-10 rounded-full object-cover" />
                    ) : (
                      <TokenSymbol icon={null} name={displayName} type={TokenType.PLAYER} disposition={null} className="size-10" />
                    )}
                  </span>
                  <RowText
                    title={hpKnown && hpCurrent <= 0 ? <>{displayName} <span className="ml-1 text-sm text-danger-ink">Down</span></> : displayName}
                    line={subLine}
                  />
                </>
              );

              return (
                <article
                  key={character.id}
                  data-testid={`overview-card-${character.id}`}
                  className={cn(PANEL, 'grid grid-rows-subgrid row-span-5 gap-y-0 p-u16')}
                >
                  {/* Row 1: who. The whole row opens the sheet; at least 44 px to press (hit-44 over the 40 px row, which keeps its height). */}
                  {onOpenCharacter ? (
                    <button
                      type="button"
                      onClick={() => onOpenCharacter(character.id)}
                      aria-label={`Open the sheet of ${displayName}`}
                      className="row row-lead row-flush hit-44 self-start rounded-[0.625rem] text-left text-ink hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand"
                    >
                      {identity}
                    </button>
                  ) : (
                    <div className="row row-lead row-flush self-start">{identity}</div>
                  )}

                  {/* One item of the card's subgrid, so the figures and what follows line up across siblings. */}
                  <div className="mt-u16 min-w-0 self-start">
                    <div className="flex items-start justify-between gap-u4 px-u4">
                      <Stat
                        icon={<Heart />}
                        label="Hit points"
                        name="Hit Points"
                        nameNote={hpTemp > 0 ? `Plus ${hpTemp} temporary hit points.` : undefined}
                        said={hpKnown ? `Hit points ${hpCurrent} of ${hpMax}${hpTemp > 0 ? `, ${hpTemp} temporary` : ''}` : 'Hit points unknown'}
                      >
                        {hpKnown ? <HitPointsLine compact current={hpCurrent} max={hpMax} temporary={hpTemp} restClassName="text-sm!" /> : <span className={CAP}>—</span>}
                      </Stat>
                      <Stat icon={<Shield />} label="AC" name="Armor Class" said={acValue === null ? 'Armor class unknown' : `Armor class ${acValue}`}>
                        <span className={CAP}>{acValue ?? '—'}</span>
                      </Stat>
                      <Stat icon={<PerceptionIcon />} label="Passive" name="Passive Perception" said={passiveValue === null ? 'Passive Perception unknown' : `Passive Perception ${passiveValue}`}>
                        <span className={CAP}>{passiveValue ?? '—'}</span>
                      </Stat>
                      <Stat
                        icon={hitDice?.faces.length
                          ? <span data-hit-die className="flex items-center -space-x-1">{hitDice.faces.map((face) => <DieIcon key={face} face={face} size={16} className="text-ink-muted" />)}</span>
                          : <Dices />}
                        label={hitDice?.faces.length ? `${hitDice.faces.map((f) => `d${f}`).join('/')} dice` : 'Hit dice'}
                        said={hitDice && hitDice.pools.length > 1 ? `Hit dice ${hitDice.pools.join(' and ')}` : hitDice ? `Hit dice ${hitDice.remaining} of ${hitDice.maximum}${hitDice.faces.length ? `, ${hitDice.faces.map((f) => `d${f}`).join(' and ')}` : ''}` : 'No hit dice'}
                      >
                        {hitDice ? <HitPointsLine compact current={hitDice.remaining} max={hitDice.maximum} restClassName="text-sm!" /> : <span className={CAP}>—</span>}
                      </Stat>
                    </div>
                    {hpKnown && <HpBar hp={{ current: hpCurrent, max: hpMax, temp: hpTemp }} fill={headBarFill(hpCurrent, hpMax)} className="mt-u12 h-1.5" />}
                  </div>

                  <Section label="Conditions">
                    {states.length > 0 ? (
                      <p className="flex flex-wrap justify-center gap-x-4 gap-y-3 text-sm text-ink capitalize">
                        {states.map((state) => (
                          <span key={state.key} className="whitespace-nowrap">
                            <StateIcon name={state.icon} size={18} className={cn(STATE_SYMBOL, KIND_INK[state.kind])} />
                            {state.name}
                          </span>
                        ))}
                      </p>
                    ) : (
                      <p className={cn(TRIM, 'text-sm text-ink-muted')}>None</p>
                    )}
                  </Section>

                  {/* Row 5: spell slots, the sheet's strip read-only in the character's colour */}
                  <Section label="Spell slots">
                    {hasSlots && sheet?.spellcasting ? (
                      // The strip brings 24 px over and under its chips, for the sheet; here the head already gives the air above, and 12 stay over the line under it.
                      <div style={sheetAccentVariables(sheet.themeColor)}>
                        <SpellSlotStrip plain spellcasting={sheet.spellcasting} />
                      </div>
                    ) : (
                      <p className={cn(TRIM, 'text-sm text-ink-muted')}>No spell slots</p>
                    )}
                  </Section>

                  {/* Row 6: the GM's actions, as rows: on/off is a switch (§4); inspiration as points keeps its − count + in the same slot */}
                  <RowGroup as="div" title="DM controls" className="min-w-0 [&_.row]:text-left">
                    <div className="row-list">
                      <Row
                        title="Inspiration"
                        line="Advantage once"
                        trailing={inspirationAsPoints ? (
                          <span className="flex shrink-0 items-center gap-u8" role="group" aria-label={`Inspiration of ${displayName}`}>
                            <button
                              type="button"
                              disabled={!is5e || savingInspiration || inspiration === 0}
                              aria-label={`Take one inspiration from ${displayName}`}
                              onClick={() => void handleAdjustInspiration(character, -1)}
                              className={STEP}
                            >
                              <Glyph name="minus" />
                            </button>
                            {/* Trimmed as a block (a flex item), so its line is the figure's capitals and centres on the − and + by their ink in every font. */}
                            <span data-testid="inspiration-count" aria-live="polite" className={cn(TRIM, 'min-w-8 text-center text-base font-bold text-ink lining-nums tabular-nums')}>
                              <span className="sr-only">Inspiration: </span>
                              {inspiration}
                            </span>
                            <button
                              type="button"
                              disabled={!is5e || savingInspiration || inspiration >= INSPIRATION_MAX}
                              aria-label={`Give inspiration to ${displayName}`}
                              onClick={() => void handleAdjustInspiration(character, 1)}
                              className={STEP}
                            >
                              <Glyph name="plus" />
                            </button>
                          </span>
                        ) : (
                          <OnOff
                            label={`Inspiration for ${displayName}`}
                            checked={inspired}
                            disabled={!is5e || savingInspiration}
                            onChange={(next) => void handleAdjustInspiration(character, next ? 1 : -1)}
                          />
                        )}
                      />
                      {requireLevelUpApproval && (
                        <Row
                          title="Level up"
                          line={(sheet?.level ?? 1) >= 20 ? 'Level 20 is the highest' : `Allow level ${(sheet?.level ?? 1) + 1}`}
                          trailing={(
                            <OnOff
                              label={`Level-up approval for ${displayName}`}
                              checked={approved}
                              disabled={!is5e || savingApproval}
                              onChange={() => void handleToggleLevelUpApproval(character)}
                            />
                          )}
                        />
                      )}
                    </div>
                  </RowGroup>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
