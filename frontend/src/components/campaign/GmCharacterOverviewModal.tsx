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
 * their rows line up. Text in a row is trimmed to its cap height, so it sits in
 * the middle of its pill. Safari 17 has no text-box: there the line box is
 * centred instead, a pixel lower at most.
 *
 * Stays in sync via the same WebSocket events as the character sheet and
 * roster (`character.updated`, `character.hp.updated`, `roster.updated`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { togglePillClass } from '@/components/ui/TogglePill';
import { RowGroup } from '@/components/ui/Row';
import FramedPicture from '@/components/assets/FramedPicture';
import { SpellSlotStrip } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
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
  slotChips,
} from '@/utils/rules/fifthEdition';
import { hitDiceMaximum } from '@/utils/hitDice';
import { adjustInspiration, inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { GAME_SYSTEM_SHORT_LABELS, isGameSystem } from '@/constants/game-systems';
import type { Character, GmOverviewCharacter } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export interface GmCharacterOverviewModalProps {
  open: boolean;
  campaignId: string;
  requireLevelUpApproval?: boolean;
  /** Inspiration is a count the GM gives one at a time; off, a yes/no pill. */
  inspirationAsPoints?: boolean;
  onClose: () => void;
  /** Optional click handler to inspect a character's full sheet. */
  onOpenCharacter?: (characterId: string) => void;
}

/** Text trimmed to its cap height, so it centres on what is drawn. */
const TRIM = '[text-box:trim-both_cap_alphabetic]';
/** A label on the top line: small capitals. */
const LABEL = 'text-xs leading-3 font-bold tracking-[0.04em] uppercase whitespace-nowrap';
const PANEL = 'rounded-[0.875rem] border border-ink/12 bg-surface';
/** A status on the line under the title, or a condition: shown, not pressed. */
const TAG = 'inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-sm';
/** − and + beside the count: round, the pill's border, 36 px with a mouse and 44 px on a touch screen. */
const STEP =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-ink/20 text-ink-muted transition-colors hover:text-ink pointer-coarse:size-11 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

/**
 * The pills' icons. Every glyph is drawn from y 4 to y 20 of its 24-unit box,
 * so the icons of neighbouring pills share top and bottom and centre on the
 * label's cap height. A minus has no height of its own: an unstroked guide over
 * the same span gives it the plus's box.
 */
const GLYPHS = {
  star: 'M12 4 L14.61 9.31 L20.42 10.15 L16.21 14.27 L17.22 20 L12 17.31 L6.78 20 L7.79 14.27 L3.58 10.15 L9.39 9.31Z',
  levelUp: 'M18.67 10.67 12 4 5.33 10.67M18.67 20 12 13.33 5.33 20',
  check: 'M3 12.5 9 20 21 4',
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

/** A number pair, "36/44": one size, the slash muted. */
function Pair({ left, right }: { left: number; right: number }) {
  return (
    <>
      {left}
      <span className="mx-0.5 text-ink-muted">/</span>
      {right}
    </>
  );
}

function readHitDice(data: FifthEditionCharacterData): { remaining: number; maximum: number; dice: string } | null {
  const pools = Array.isArray(data.hitDice) ? data.hitDice : [];
  if (pools.length === 0) return null;

  let remaining = 0;
  let maximum = 0;
  const diceTypes: string[] = [];

  for (const pool of pools) {
    maximum += hitDiceMaximum(pool) ?? 0;
    remaining += typeof pool.remaining === 'number' && Number.isFinite(pool.remaining)
      ? Math.max(0, pool.remaining)
      : 0;
    const dieLabel = pool.die?.trim() || pool.total?.replace(/^\d+/, '').trim();
    if (dieLabel && !diceTypes.includes(dieLabel)) diceTypes.push(dieLabel);
  }

  return { remaining, maximum, dice: diceTypes.length > 0 ? diceTypes.join(', ') : 'Hit dice' };
}

/** A number on a tile: the label on the top line, the value in one size on the middle line, a note under it. */
function StatTile({ label, value, note }: { label: string; value: React.ReactNode; note: string }) {
  return (
    <div className="grid h-[5.75rem] min-w-0 grid-rows-[0.75rem_1fr_1rem] justify-items-center rounded-[0.875rem] border border-ink/12 bg-canvas px-u8 pt-3 pb-2.5 text-center">
      <span className={cn(LABEL, 'text-brand-ink')}>{label}</span>
      <span className="self-center whitespace-nowrap font-heading text-[1.625rem] leading-none font-bold text-ink lining-nums tabular-nums">
        {value}
      </span>
      <span className="max-w-full truncate text-[0.8125rem] leading-4 text-ink-muted">{note}</span>
    </div>
  );
}

/** A section: a sub-header over its content, a hairline over it (16 px of ink either side) as every group of rows. */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return <RowGroup as="div" title={label} className="row-group-ruled min-w-0">{children}</RowGroup>;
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
  // On a line of their own under the title, at every width.
  const titleBelow = (
    <>
      <span className={cn(TAG, 'border-ink/20 text-ink-muted lining-nums tabular-nums')}>
        <span className={TRIM}>{countLabel}</span>
      </span>
      {requireLevelUpApproval && (
        <span className={cn(TAG, 'border-brand/40 bg-brand/12 text-brand-ink')}>
          <span className={TRIM}>Approval on</span>
        </span>
      )}
    </>
  );

  return (
    <Modal
      icon={Users}
      open={open}
      onClose={onClose}
      title="Party overview"
      titleBelow={titleBelow}
      phoneSheet
      // Opened from the Party sheet on a phone, whose handle stays the only one.
      phoneSheetHandle={false}
      fitContent
      // The card surface (ui-design-rules §1), so its title tile reads as on every other dialog (was surface-light at 95 %).
      panelClassName="max-w-6xl p-u16 sm:p-u24 border-brand/20 bg-surface"
    >
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
        {loading && characters.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-u8 py-12 text-ink-muted">
            <Loader2 className="size-6 animate-spin text-brand-ink" aria-hidden="true" />
            <p className="text-sm">Loading party overview</p>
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
              const subLine = `${classLine}${character.owner ? ` · ${character.owner.displayName}` : ''}`;

              // Live HP: prefer WebSocket HP cache if present, fall back to sheet HP.
              const cachedHp = characterHpCache[character.id];
              const hpCurrent = cachedHp?.current ?? sheet?.hp?.current;
              const hpMax = cachedHp?.max ?? sheet?.hp?.maximum;
              const hpTemp = cachedHp?.temp ?? sheet?.hp?.temporary ?? 0;
              const hpValue =
                typeof hpCurrent === 'number' && typeof hpMax === 'number'
                  ? <Pair left={hpCurrent} right={hpMax} />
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

              const hitDice = sheet ? readHitDice(sheet) : null;

              const conditions =
                sheet && Array.isArray(sheet.conditions)
                  ? sheet.conditions.filter((c) => typeof c === 'string' && c.trim().length > 0)
                  : [];
              const exhaustion = sheet ? exhaustionLevel(sheet.exhaustionLevel) : 0;

              const hasSlots = sheet?.spellcasting ? slotChips(sheet).length > 0 : false;
              const inspiration = inspirationCount(sheet?.inspiration);
              const inspired = inspiration > 0;
              const approved = Boolean(character.levelUpApproved);
              const savingInspiration = Boolean(busyInspiration[character.id]);
              const savingApproval = Boolean(busyApproval[character.id]);

              const identity = (
                <>
                  {character.tokenImageUrl ? (
                    <FramedPicture
                      src={character.tokenImageUrl}
                      alt=""
                      className="size-11 shrink-0 rounded-full border border-ink/15 object-cover"
                    />
                  ) : (
                    <span
                      className="grid size-11 shrink-0 place-items-center rounded-full border border-brand/25 bg-brand/10 font-heading text-base font-bold text-brand-ink"
                      aria-hidden="true"
                    >
                      <span className={TRIM}>{displayName.charAt(0).toUpperCase()}</span>
                    </span>
                  )}
                  {/* Both lines trimmed to their cap height, so the pair centres on the avatar when it is short (7 px above and below). Avatar and text start at the row's top, so a wrapped line in one card does not move the others'. A long name or class line wraps, never clips. */}
                  <span className="mt-2 flex min-w-0 flex-1 flex-col gap-2 pb-2 text-left">
                    <span className={cn(TRIM, 'break-words font-heading text-[1.0625rem] leading-tight font-bold text-ink')}>
                      {displayName}
                    </span>
                    <span className={cn(TRIM, 'break-words text-sm text-ink-muted')}>{subLine}</span>
                  </span>
                </>
              );

              return (
                <article
                  key={character.id}
                  data-testid={`overview-card-${character.id}`}
                  className={cn(PANEL, 'grid row-span-5 grid-rows-subgrid gap-y-0 p-u16')}
                >
                  {/* Row 1: who. The whole row opens the sheet, one 44 px target. */}
                  {onOpenCharacter ? (
                    <button
                      type="button"
                      onClick={() => onOpenCharacter(character.id)}
                      aria-label={`Open the sheet of ${displayName}`}
                      className="flex min-h-11 min-w-0 items-start gap-u12 self-start rounded-[0.625rem] text-ink hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand"
                    >
                      {identity}
                    </button>
                  ) : (
                    <div className="flex min-h-11 min-w-0 items-start gap-u12 self-start">{identity}</div>
                  )}

                  {/* Row 2: HP, AC, passive Perception and hit dice */}
                  <div className="mt-u12 grid grid-cols-2 gap-u8">
                    <StatTile label="HP" value={hpValue} note={hpNote} />
                    <StatTile label="AC" value={acValue} note="Armor class" />
                    <StatTile label="Perception" value={passiveValue} note="Passive" />
                    <StatTile
                      label="Hit dice"
                      value={hitDice ? <Pair left={hitDice.remaining} right={hitDice.maximum} /> : '—'}
                      note={hitDice?.dice ?? 'None'}
                    />
                  </div>

                  {/* Row 3: conditions and exhaustion */}
                  <Section label="Conditions">
                    {exhaustion > 0 || conditions.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {exhaustion > 0 && (
                          <span className={cn(TAG, 'border-danger-ink/40 bg-danger-ink/12 font-semibold text-danger-ink')}>
                            <span className={TRIM}>Exhaustion {exhaustion}</span>
                          </span>
                        )}
                        {conditions.map((condition) => (
                          <span key={condition} className={cn(TAG, 'border-ink/20 bg-canvas text-ink')}>
                            <span className={TRIM}>{condition}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className={cn(TRIM, 'text-sm text-ink-muted')}>None</p>
                    )}
                  </Section>

                  {/* Row 4: spell slots, the sheet's strip read-only in the character's colour */}
                  <Section label="Spell slots">
                    {hasSlots && sheet?.spellcasting ? (
                      // The strip brings 12 px of its own over its chips, for the sheet; the group's 16 are enough here.
                      <div className="-mt-u12" style={sheetAccentVariables(sheet.themeColor)}>
                        <SpellSlotStrip spellcasting={sheet.spellcasting} />
                      </div>
                    ) : (
                      <p className={cn(TRIM, 'text-sm text-ink-muted')}>No spell slots</p>
                    )}
                  </Section>

                  {/* Row 5: the GM's actions */}
                  <RowGroup as="div" className="row-group-ruled flex min-w-0 items-center gap-u8">
                    {inspirationAsPoints ? (
                      <div className="flex shrink-0 items-center gap-u8" role="group" aria-label={`Inspiration of ${displayName}`}>
                        <button
                          type="button"
                          disabled={!is5e || savingInspiration || inspiration === 0}
                          aria-label={`Take one inspiration from ${displayName}`}
                          onClick={() => void handleAdjustInspiration(character, -1)}
                          className={STEP}
                        >
                          <Glyph name="minus" />
                        </button>
                        <span data-testid="inspiration-count" aria-live="polite" className="min-w-8 text-center text-base font-bold text-ink lining-nums tabular-nums">
                          <span className="sr-only">Inspiration: </span>
                          <span className={TRIM}>{inspiration}</span>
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
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!is5e || savingInspiration}
                        aria-pressed={inspired}
                        aria-label={inspired ? `Remove inspiration from ${displayName}` : `Give inspiration to ${displayName}`}
                        onClick={() => void handleAdjustInspiration(character, inspired ? -1 : 1)}
                        className={cn(togglePillClass(inspired), 'min-w-0 flex-1 gap-2 disabled:opacity-50')}
                      >
                        {savingInspiration ? <Loader2 className="size-4.5 shrink-0 animate-spin" aria-hidden="true" /> : <Glyph name="star" filled={inspired} />}
                        <span className={TRIM}>{inspired ? 'Inspired' : 'Inspiration'}</span>
                      </button>
                    )}

                    {requireLevelUpApproval && (
                      <button
                        type="button"
                        disabled={!is5e || savingApproval}
                        aria-pressed={approved}
                        aria-label={approved ? `Revoke level-up approval for ${displayName}` : `Approve level-up for ${displayName}`}
                        onClick={() => void handleToggleLevelUpApproval(character)}
                        className={cn(togglePillClass(approved), 'min-w-0 flex-1 gap-2 disabled:opacity-50')}
                      >
                        {savingApproval ? <Loader2 className="size-4.5 shrink-0 animate-spin" aria-hidden="true" /> : <Glyph name={approved ? 'check' : 'levelUp'} />}
                        <span className={TRIM}>{approved ? 'Approved' : 'Approve level'}</span>
                      </button>
                    )}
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
