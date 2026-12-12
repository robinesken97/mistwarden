// Added for Mistwarden on 2026-12-06.
/**
 * GM Character Overview Modal
 *
 * Side-by-side overview of all characters in the campaign for the GM:
 * name, class + level, HP (+ temp), AC, passive Perception, hit dice,
 * conditions and exhaustion, spell slots (only levels that exist),
 * inspiration (a toggle, or Give/− with Campaign.inspirationAsPoints; saved via
 * the existing character update path), and
 * per-character level-up approval when Campaign.requireLevelUpApproval is on.
 *
 * Stays in sync via the same WebSocket events as the character sheet and
 * roster (`character.updated`, `character.hp.updated`, `roster.updated`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronsUp,
  Dices,
  Eye,
  Heart,
  Loader2,
  Minus,
  Shield,
  Sparkles,
  Star,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import FramedPicture from '@/components/assets/FramedPicture';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useToast } from '@/contexts/ToastContext';
import { useCharacterHp } from '@/stores/gameStore';
import { api } from '@/services/api';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import {
  exhaustionLevel,
  fifthEditionSkillBonus,
  passiveScore,
  fifthEditionArmorClass,
} from '@/utils/rules/fifthEdition';
import { hitDiceMaximum } from '@/utils/hitDice';
import { adjustInspiration, inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { GAME_SYSTEM_SHORT_LABELS, isGameSystem } from '@/constants/game-systems';
import type { Character, GmOverviewCharacter } from '@/types';
import type {
  FifthEditionCharacterData,
  FifthEditionSpellSlots,
} from '@/types/game-systems/fifthEdition';

export interface GmCharacterOverviewModalProps {
  open: boolean;
  campaignId: string;
  requireLevelUpApproval?: boolean;
  /** Inspiration is a count the GM gives one at a time; off, a yes/no toggle. */
  inspirationAsPoints?: boolean;
  onClose: () => void;
  /** Optional click handler to inspect a character's full sheet. */
  onOpenCharacter?: (characterId: string) => void;
}

// Styles aligned with LevelUpWizard.tsx (CARD, CAP, LABEL_ICON, PILL).
const CAP = 'text-xs leading-4 font-bold tracking-[0.04em] uppercase text-brand-ink';
const LABEL_ICON = 'size-3.5 shrink-0 text-ink-muted';
const CARD = 'rounded-[0.875rem] border border-ink/12 bg-canvas';
const PANEL = 'rounded-[0.875rem] border border-ink/12 bg-surface';
const PILL =
  'inline-flex h-[1.625rem] shrink-0 items-center whitespace-nowrap rounded-full border px-[0.6875rem] text-[0.8125rem]';
const ACTION_BUTTON =
  'inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.625rem] border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

// ACTION_BUTTON at a fixed 44 px square: cn does not merge, so flex-1 and px-3 are left out rather than overridden.
const TAKE_BUTTON =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] border transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

const SPELL_SLOT_LEVELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

interface SpellSlotSummary {
  level: string;
  remaining: number;
  total: number;
}

function readSpellSlots(data: FifthEditionCharacterData): SpellSlotSummary[] {
  const slots: Partial<FifthEditionSpellSlots> | undefined = data.spellcasting?.slots;
  if (!slots) return [];
  const list: SpellSlotSummary[] = [];
  for (const level of SPELL_SLOT_LEVELS) {
    const slot = slots[level];
    if (!slot || typeof slot.total !== 'number' || slot.total <= 0) continue;
    const expended = typeof slot.expended === 'number' ? slot.expended : 0;
    list.push({
      level,
      remaining: Math.max(0, slot.total - expended),
      total: slot.total,
    });
  }
  return list;
}

function readHitDiceSummary(data: FifthEditionCharacterData): {
  value: string;
  note: string;
} {
  const pools = Array.isArray(data.hitDice) ? data.hitDice : [];
  if (pools.length === 0) return { value: '—', note: 'None' };

  let remaining = 0;
  let maximum = 0;
  const diceTypes: string[] = [];

  for (const pool of pools) {
    const poolMax = hitDiceMaximum(pool) ?? 0;
    const poolRem = typeof pool.remaining === 'number' && Number.isFinite(pool.remaining)
      ? Math.max(0, pool.remaining)
      : 0;
    remaining += poolRem;
    maximum += poolMax;
    const dieLabel = pool.die?.trim() || pool.total?.replace(/^\d+/, '').trim();
    if (dieLabel && !diceTypes.includes(dieLabel)) {
      diceTypes.push(dieLabel);
    }
  }

  return {
    value: `${remaining} / ${maximum}`,
    note: diceTypes.length > 0 ? diceTypes.join(', ') : 'Hit dice',
  };
}

function StatTile({
  label,
  icon: Icon,
  value,
  note,
}: {
  label: string;
  icon: LucideIcon;
  value: React.ReactNode;
  note?: React.ReactNode;
}) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const compact = text.length > 7;
  return (
    <div
      className={cn(
        CARD,
        'flex h-[5.75rem] min-w-0 flex-col items-center justify-between px-u8 py-2.5 text-center',
      )}
    >
      <div className={cn(CAP, 'flex min-w-0 max-w-full items-center justify-center gap-1')}>
        <Icon className={LABEL_ICON} aria-hidden="true" />
        <span className="truncate">{label}</span>
      </div>
      <div
        className={cn(
          'whitespace-nowrap font-heading font-bold leading-none text-ink',
          compact ? 'text-xl' : 'text-[1.625rem]',
        )}
      >
        {value}
      </div>
      <div className="h-4 max-w-full truncate text-xs leading-4 text-ink-muted">
        {note ?? '\u00A0'}
      </div>
    </div>
  );
}

export default function GmCharacterOverviewModal({
  open,
  campaignId,
  requireLevelUpApproval = false,
  inspirationAsPoints = false,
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
      showToast(apiErrorMessage(error) || 'Could not load the party overview', 'error');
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
        showToast('Character changed on another screen — refreshed', 'info');
      } else {
        showToast(apiErrorMessage(error) || 'Could not update inspiration', 'error');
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
      showToast(apiErrorMessage(error) || 'Could not update level-up approval', 'error');
    } finally {
      setBusyApproval((prev) => ({ ...prev, [character.id]: false }));
    }
  };

  const countLabel = `${characters.length} ${characters.length === 1 ? 'PC' : 'PCs'}`;
  const titleAside = (
    <>
      <span className={cn(PILL, 'border-ink/15 bg-surface text-ink-muted')}>
        {countLabel}
      </span>
      {requireLevelUpApproval && (
        <span className={cn(PILL, 'max-sm:hidden border-brand/40 bg-brand/12 text-brand-ink')}>
          Approval on
        </span>
      )}
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Party overview"
      titleAside={titleAside}
      phoneSheet
      // Opened from the Party sheet on a phone, whose handle stays the only one.
      phoneSheetHandle={false}
      fitContent
      panelClassName="max-w-6xl p-u16 sm:p-u24 border-brand/20 bg-surface-light/95 backdrop-blur-panel"
    >
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
        {loading && characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u8 py-12 text-ink-muted">
            <Loader2 className="size-6 animate-spin text-brand-ink" aria-hidden="true" />
            <p className="text-sm">Loading party overview…</p>
          </div>
        ) : loadFailed && characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u12 py-12 text-center">
            <p className="text-sm text-ink-muted">Could not load the party overview.</p>
            <Button variant="secondary" onClick={() => void fetchOverview(true)}>
              Try again
            </Button>
          </div>
        ) : characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u8 py-12 text-center text-ink-muted">
            <Users className="size-8 opacity-60" aria-hidden="true" />
            <p className="text-sm">No characters are assigned to this campaign yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-u16 md:grid-cols-2 xl:grid-cols-3">
            {characters.map((character) => {
              const is5e = character.gameSystem === 'FIFTH_EDITION';
              const sheet = is5e ? (character.data as FifthEditionCharacterData) : null;
              const displayName = (sheet?.characterName?.trim() || character.name).trim();
              const classLine = sheet
                ? `Level ${sheet.level ?? 1} ${sheet.class || 'Adventurer'}`
                : isGameSystem(character.gameSystem)
                  ? GAME_SYSTEM_SHORT_LABELS[character.gameSystem]
                  : 'Character';

              // Live HP: prefer WebSocket HP cache if present, fall back to sheet HP.
              const cachedHp = characterHpCache[character.id];
              const hpCurrent = cachedHp?.current ?? sheet?.hp?.current;
              const hpMax = cachedHp?.max ?? sheet?.hp?.maximum;
              const hpTemp = cachedHp?.temp ?? sheet?.hp?.temporary ?? 0;
              const hpValue =
                typeof hpCurrent === 'number' && typeof hpMax === 'number'
                  ? `${hpCurrent} / ${hpMax}`
                  : '—';
              const hpNote = hpTemp > 0 ? `+${hpTemp} temp` : 'Hit points';

              const acValue =
                sheet && typeof sheet.armorClass === 'number' ? (fifthEditionArmorClass(sheet).value ?? sheet.armorClass) : '—';

              const passiveValue = sheet
                ? passiveScore(
                    fifthEditionSkillBonus(sheet, 'perception') +
                      (sheet.passivePerceptionBonus ?? 0),
                  )
                : '—';

              const hitDice = sheet ? readHitDiceSummary(sheet) : { value: '—', note: '—' };

              const conditions =
                sheet && Array.isArray(sheet.conditions)
                  ? sheet.conditions.filter((c) => typeof c === 'string' && c.trim().length > 0)
                  : [];
              const exhaustion = sheet ? exhaustionLevel(sheet.exhaustionLevel) : 0;

              const spellSlots = sheet ? readSpellSlots(sheet) : [];
              const inspiration = inspirationCount(sheet?.inspiration);
              const inspired = inspiration > 0;
              const approved = Boolean(character.levelUpApproved);
              const savingInspiration = Boolean(busyInspiration[character.id]);
              const savingApproval = Boolean(busyApproval[character.id]);

              return (
                <article
                  key={character.id}
                  data-testid={`overview-card-${character.id}`}
                  className={cn(
                    PANEL,
                    'grid row-span-5 grid-rows-subgrid gap-y-u12 p-u16',
                  )}
                >
                  {/* Row 1: Identity & inspiration status */}
                  <div className="flex items-center gap-u12 min-w-0">
                    {character.tokenImageUrl ? (
                      <FramedPicture
                        src={character.tokenImageUrl}
                        alt={displayName}
                        className="size-11 shrink-0 rounded-full border border-ink/15 object-cover"
                      />
                    ) : (
                      <div
                        className="grid size-11 shrink-0 place-items-center rounded-full border border-brand/25 bg-brand/10 font-heading text-base font-bold text-brand-ink"
                        aria-hidden="true"
                      >
                        {displayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      {onOpenCharacter ? (
                        <button
                          type="button"
                          onClick={() => onOpenCharacter(character.id)}
                          className="block max-w-full truncate text-left font-heading text-base font-bold leading-5 text-ink hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand"
                        >
                          {displayName}
                        </button>
                      ) : (
                        <h3 className="truncate font-heading text-base font-bold leading-5 text-ink">
                          {displayName}
                        </h3>
                      )}
                      <p className="mt-0.5 truncate text-xs leading-4 text-ink-muted">
                        {classLine}
                        {character.owner ? ` · ${character.owner.displayName}` : ''}
                      </p>
                    </div>
                    <span
                      data-testid="inspiration-pill"
                      className={cn(
                        PILL,
                        'text-xs gap-1',
                        inspired
                          ? 'border-brand/50 bg-brand/15 font-semibold text-brand-ink'
                          : 'border-ink/12 bg-canvas text-ink-muted',
                      )}
                    >
                      <Star
                        className={cn('size-3 shrink-0', inspired && 'fill-current')}
                        aria-hidden="true"
                      />
                      <span className="sr-only">Inspiration: </span>
                      <span>{inspirationAsPoints ? inspiration : inspired ? 'Yes' : 'No'}</span>
                    </span>
                  </div>

                  {/* Row 2: 2x2 Stat tiles (HP, AC, Passive Perception, Hit Dice) */}
                  <div className="grid grid-cols-2 gap-u8">
                    <StatTile label="HP" icon={Heart} value={hpValue} note={hpNote} />
                    <StatTile label="AC" icon={Shield} value={acValue} note="Armor class" />
                    <StatTile
                      label="Passive Perc."
                      icon={Eye}
                      value={passiveValue}
                      note="Perception"
                    />
                    <StatTile
                      label="Hit dice"
                      icon={Dices}
                      value={hitDice.value}
                      note={hitDice.note}
                    />
                  </div>

                  {/* Row 3: Conditions & Exhaustion */}
                  <div className="border-t border-ink/10 pt-u8 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-ink-muted">
                      <Activity className={LABEL_ICON} aria-hidden="true" />
                      <span className="truncate">Conditions &amp; Exhaustion</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 min-h-6">
                      {exhaustion > 0 && (
                        <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full border border-danger-ink/40 bg-danger-ink/12 px-2 text-xs font-semibold text-danger-ink">
                          Exhaustion {exhaustion}
                        </span>
                      )}
                      {conditions.map((condition) => (
                        <span
                          key={condition}
                          className="inline-flex h-6 items-center whitespace-nowrap rounded-full border border-ink/15 bg-canvas px-2 text-xs font-medium text-ink"
                        >
                          {condition}
                        </span>
                      ))}
                      {exhaustion === 0 && conditions.length === 0 && (
                        <span className="text-xs text-ink-muted">None</span>
                      )}
                    </div>
                  </div>

                  {/* Row 4: Spell slots (only levels that exist) */}
                  <div className="border-t border-ink/10 pt-u8 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-ink-muted">
                      <Sparkles className={LABEL_ICON} aria-hidden="true" />
                      <span className="truncate">Spell slots</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 min-h-6">
                      {spellSlots.length > 0 ? (
                        spellSlots.map((slot) => (
                          <span
                            key={slot.level}
                            className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md border border-ink/12 bg-canvas px-2 text-xs tabular-nums text-ink"
                          >
                            <span className="font-semibold text-ink-muted">L{slot.level}</span>
                            <span className="font-bold">
                              {slot.remaining}/{slot.total}
                            </span>
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-ink-muted">No spell slots</span>
                      )}
                    </div>
                  </div>

                  {/* Row 5: GM actions (Inspiration + optional Level-up approval) */}
                  <div className="flex items-center gap-u8 border-t border-ink/10 pt-u12">
                    {inspirationAsPoints ? (
                      // Give and − share the toggle's slot, so Approve level keeps its width.
                      <div className="flex min-w-0 flex-1 gap-u8">
                        <button
                          type="button"
                          disabled={!is5e || savingInspiration || inspiration >= INSPIRATION_MAX}
                          aria-label={`Give inspiration to ${displayName}`}
                          onClick={() => void handleAdjustInspiration(character, 1)}
                          className={cn(ACTION_BUTTON, 'border-ink/15 bg-canvas text-ink hover:bg-ink/5')}
                        >
                          {savingInspiration ? (
                            <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
                          ) : (
                            <Star className="size-4 shrink-0" aria-hidden="true" />
                          )}
                          {/* Beside Approve level the slot is about 100 px: the short label. */}
                          <span>{requireLevelUpApproval ? 'Give' : 'Give inspiration'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!is5e || savingInspiration || inspiration === 0}
                          aria-label={`Take one inspiration from ${displayName}`}
                          onClick={() => void handleAdjustInspiration(character, -1)}
                          className={cn(TAKE_BUTTON, 'border-ink/15 bg-canvas text-ink hover:bg-ink/5')}
                        >
                          <Minus className="size-4 shrink-0" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!is5e || savingInspiration}
                        aria-pressed={inspired}
                        aria-label={
                          inspired
                            ? `Remove inspiration from ${displayName}`
                            : `Give inspiration to ${displayName}`
                        }
                        onClick={() => void handleAdjustInspiration(character, inspired ? -1 : 1)}
                        className={cn(
                          ACTION_BUTTON,
                          inspired
                            ? 'border-brand bg-brand/15 text-brand-ink hover:bg-brand/20'
                            : 'border-ink/15 bg-canvas text-ink hover:bg-ink/5',
                        )}
                      >
                        {savingInspiration ? (
                          <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
                        ) : (
                          <Star
                            className={cn('size-4 shrink-0', inspired && 'fill-current')}
                            aria-hidden="true"
                          />
                        )}
                        <span>{inspired ? 'Inspired' : 'Inspiration'}</span>
                      </button>
                    )}

                    {requireLevelUpApproval && (
                      <button
                        type="button"
                        disabled={!is5e || savingApproval}
                        aria-pressed={approved}
                        aria-label={
                          approved
                            ? `Revoke level-up approval for ${displayName}`
                            : `Approve level-up for ${displayName}`
                        }
                        onClick={() => void handleToggleLevelUpApproval(character)}
                        className={cn(
                          ACTION_BUTTON,
                          approved
                            ? 'border-success bg-success/15 text-success-ink hover:bg-success/20'
                            : 'border-ink/15 bg-canvas text-ink hover:bg-ink/5',
                        )}
                      >
                        {savingApproval ? (
                          <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
                        ) : approved ? (
                          <Check className="size-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronsUp className="size-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{approved ? 'Level approved' : 'Approve level'}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
