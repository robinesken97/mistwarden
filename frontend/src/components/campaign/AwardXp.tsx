// Added for Mistwarden on 2026-12-26.
/**
 * The DM's Award XP window: the creatures and what each is worth, the sum, who shares it and each one's part, all as the
 * server works them out (`POST .../xp/preview`), and "Award" (`.../xp/award`). Only where the campaign levels by XP.
 *
 * Once: the server answers a `requestId` it has had within the hour with its first answer and adds nothing. The id here is
 * made of the creatures, so a second press, a second page or the offer after a fight cannot award the same creatures again;
 * with other characters or points it is refused.
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { ListScroll, PictureGroup, Value } from '@/components/common/ChangeList';
import { Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import Modal, { ModalLead, OVER_FOOTER } from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { elementSymbol } from '@/components/ui/nameSymbol';
import { useToast } from '@/contexts/ToastContext';
import { usePending } from '@/hooks/usePending';
import api from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { CampaignRole } from '@/types';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';
import { formatCount } from '@/utils/format';

/** The most tokens one request takes (backend validators/xp.ts). */
const TOKENS_MAX = 200;

/** A creature the window lists, and whether it is switched on as it opens. */
export interface XpCreature { tokenId: string; on: boolean }

/** One id for the same set of creatures, whatever their order: a 53-bit hash, as crypto.subtle is missing on a plain http address. */
export function awardId(tokenIds: readonly string[]): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const ch of [...tokenIds].sort().join('|')) {
    const code = ch.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `creatures-${tokenIds.length}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Read when it is opened, never from an earlier look: sheets and stat blocks change. */
const FRESH = { staleTime: 0, gcTime: 0, retry: false } as const;
const points = (n: number) => `${formatCount(n)} XP`;
const withTrophy = (text: string) => <span className="flex items-center gap-1.5">{elementSymbol('xp')}<span className="[text-box:trim-both_cap_alphabetic]">{text}</span></span>;
const toggled = (set: ReadonlySet<string>, id: string, on: boolean) => { const next = new Set(set); if (on) next.add(id); else next.delete(id); return next; };

export default function AwardXp({ campaignId, creatures: offered, onClose }: { campaignId: string; creatures: readonly XpCreature[]; onClose: () => void }) {
  const { showToast } = useToast();
  const tokens = useGameStore((s) => s.tokens);
  const listed = offered.slice(0, TOKENS_MAX);
  const [counting, setCounting] = useState<ReadonlySet<string>>(() => new Set(listed.filter((c) => c.on).map((c) => c.tokenId)));
  // The characters switched off: everyone who can take XP shares until then.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const awarding = usePending();
  const busy = awarding.pending();

  const allIds = listed.map((c) => c.tokenId);
  // Everything that can be chosen: what each creature is worth, and which of the players' characters take XP.
  const all = useQuery({
    queryKey: ['award-xp', campaignId, allIds],
    queryFn: async () => {
      const { roster } = await api.getCampaignCharacters(campaignId);
      const characters = roster.filter((m) => m.role === CampaignRole.PLAYER).flatMap((m) => m.characters.map((c) => ({ id: c.id, name: c.name, imageUrl: c.tokenImageUrl })));
      return { characters, ...(await api.previewXp(campaignId, allIds, characters.map((c) => c.id))) };
    },
    enabled: allIds.length > 0,
    ...FRESH,
  });
  const why = new Map(all.data?.skipped.map((s) => [s.characterId, s.reason]));
  const here = new Set(all.data?.creatures.flatMap((c) => (c.awarded ? [] : [c.tokenId])));
  const tokenIds = allIds.filter((id) => counting.has(id) && here.has(id));
  const characterIds = (all.data?.characters ?? []).flatMap((c) => (why.has(c.id) || left.has(c.id) ? [] : [c.id]));
  const now = useQuery({
    queryKey: ['award-xp-share', campaignId, tokenIds, characterIds],
    queryFn: () => api.previewXp(campaignId, tokenIds, characterIds),
    enabled: tokenIds.length > 0 && characterIds.length > 0,
    ...FRESH,
  });
  const share = now.data?.share;
  const sharing = new Set(share?.characterIds);

  const award = () => void awarding.run('', async () => {
    if (!share) return;
    setError(null);
    try {
      const done = await api.awardXp(campaignId, {
        requestId: awardId(tokenIds),
        characterIds: share.characterIds,
        pointsEach: share.each,
        // Only what is worth something is marked as awarded: one with unknown XP can still be awarded once it has a value.
        tokenIds: tokenIds.filter((id) => all.data?.creatures.some((c) => c.tokenId === id && c.points !== null)),
      });
      if (done.repeated) {
        showToast('Already awarded within the last hour. Nothing was added.', 'info');
        onClose();
        return;
      }
      const rising = done.awarded.filter((c) => c.reachesLevel !== null).map((c) => `${c.name} has enough for level ${c.reachesLevel}.`);
      showToast([`Awarded ${points(done.each)} each.`, ...rising].join(' '), 'success');
      onClose();
    } catch (err) {
      const already = (err as { response?: { status?: number } }).response?.status === 409;
      // Read again, so the window shows whose XP was awarded.
      if (already) void all.refetch();
      setError(already ? 'XP for these creatures has been awarded already.' : apiErrorMessage(err) ?? 'The XP could not be awarded.');
    }
  });

  const failed = all.error ?? now.error;
  const problem = error ?? (failed && (apiErrorMessage(failed) ?? 'The XP could not be worked out.'));
  return (
    <Modal
      icon={Trophy}
      open
      onClose={onClose}
      title="Award XP"
      size="lg"
      closeDisabled={busy}
      phoneSheet
      fitContent
      footer={(
        <>
          <Button variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="soft-accent" onClick={award} loading={busy} disabled={busy || !share || share.each < 1}>Award</Button>
        </>
      )}
    >
      <ListScroll>
        <ModalLead>The XP of the creatures is shared equally. Nobody gains a level by it alone.</ModalLead>
        {allIds.length === 0 && <Hint className="mt-4">There is no creature to award XP for.</Hint>}
        {all.isLoading && <Hint role="status" className="mt-4">Working out the XP.</Hint>}
        {all.data && (
          <>
            <PictureGroup
              name="Creatures"
              count={all.data.creatures.length}
              rows={all.data.creatures.map((c) => {
                const token = tokens[c.tokenId];
                return {
                  id: c.tokenId,
                  lead: token ? <CombatantPicture entry={tokenPictureEntry(token)} token={token} down={false} slot decorative /> : undefined,
                  title: c.name,
                  line: c.points === null ? 'XP unknown, counted as none.' : withTrophy(c.awarded ? `${points(c.points)}, awarded already.` : points(c.points)),
                  off: c.awarded,
                  trailing: <OnOff label={`${c.name} counts`} checked={!c.awarded && counting.has(c.tokenId)} disabled={busy || c.awarded} onChange={(on) => { setError(null); setCounting((set) => toggled(set, c.tokenId, on)); }} hit44 />,
                };
              })}
            />
            <PictureGroup
              name="Shared by"
              count={sharing.size || undefined}
              rows={all.data.characters.map((c) => ({
                id: c.id,
                lead: <CombatantPicture entry={{ name: c.name, imageUrl: c.imageUrl ?? '', type: 'player', disposition: null, characterId: c.id }} down={false} slot decorative />,
                title: c.name,
                line: why.has(c.id) ? `${why.get(c.id)}.` : left.has(c.id) ? 'Takes no part.' : share && sharing.has(c.id) ? withTrophy(`Gets ${points(share.each)}`) : undefined,
                off: why.has(c.id),
                trailing: <OnOff label={`${c.name} shares`} checked={!why.has(c.id) && !left.has(c.id)} disabled={busy || why.has(c.id)} onChange={(on) => { setError(null); setLeft((set) => toggled(set, c.id, !on)); }} hit44 />,
              }))}
            />
            {now.data && (
              <RowGroup title="Total">
                <div role="status">
                  <Row title="Sum" line={share && share.rest > 0 ? `${points(share.rest)} left over after rounding down.` : undefined} trailing={<Value>{withTrophy(points(now.data.sum))}</Value>} />
                </div>
              </RowGroup>
            )}
          </>
        )}
      </ListScroll>
      {problem && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{problem}</p>}
    </Modal>
  );
}
