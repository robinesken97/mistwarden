// Added for Mistwarden on 2026-12-26.
// ============================================
// CampaignTile: the campaign last played, as a wide tile on the dashboard. Its current
// scene's picture lies dimmed behind it for the DM alone (a player must not see a map without its
// fog); without one, the night scene stands there.
// ============================================

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { Avatar } from '@/components/common/Avatar';
import { NightSceneBox } from '@/components/common/MistwardenArt';
import api from '@/services/api';
import { CampaignRole, type Campaign } from '@/types';
import { cn } from '@/utils/cn';

const SHOWN = 6;

interface CampaignTileProps {
  campaign: Campaign;
  role: CampaignRole;
  /** The viewer's seat, as a ring with its tooltip. */
  seat: ReactNode;
  seatTitle: string;
  line: ReactNode;
  more: ReactNode;
  onOpen: () => void;
}

export default function CampaignTile({ campaign, role, seat, seatTitle, line, more, onOpen }: CampaignTileProps) {
  const maps = useQuery({
    queryKey: ['dashboardScene', campaign.id],
    queryFn: () => api.listMaps(campaign.id),
    enabled: role === CampaignRole.GM && !!campaign.currentMapId,
  });
  const picture = maps.data?.maps.find((m) => m.id === campaign.currentMapId)?.imageUrl;
  const members = campaign.memberships ?? [];
  return (
    <div className="relative isolate flex min-h-64 flex-col md:min-h-[clamp(12.5rem,calc(100dvh-37.5rem),16rem)] justify-end overflow-hidden rounded-xl bg-fill p-4">
      {!picture && <NightSceneBox className="absolute inset-0 -z-20" />}
      {picture && (
        <>
          <img src={picture} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
          <span aria-hidden="true" className="absolute inset-0 -z-20 bg-canvas/50" />
        </>
      )}
      {/* The calm surface under the words. */}
      <span aria-hidden="true" className={cn('absolute inset-0 -z-10 bg-linear-to-t from-canvas/90 via-canvas/60 via-35% to-transparent to-70%',
        // A bright picture under the phone's taller stack of words.
        picture && 'max-md:via-canvas/80 max-md:via-55% max-md:to-85%')} />
      {/* One row: ring and words at the left, members, Open and "..." at the right; a phone stacks ring, words over the full width, buttons. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-4 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
        <span className="col-start-1 row-start-1" title={seatTitle}>{seat}<span className="sr-only">{seatTitle}</span></span>
        <div className="col-span-3 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1">
          <h3 className={cn(CARD_TITLE_CLASS, 'break-words [text-box:trim-both_cap_alphabetic]')}>{campaign.name}</h3>
          <p className="row-line mt-3! text-sm text-ink-secondary">{line}</p>
        </div>
        <div className="col-span-3 row-start-3 flex flex-wrap items-center justify-between gap-4 md:col-span-1 md:col-start-3 md:row-start-1">
          <ul aria-label="Members" className="flex gap-1">
            {members.slice(0, SHOWN).map((m) => (
              <li key={m.userId} title={m.user?.displayName} className="size-8 rounded-full border-[1.5px] border-ink-muted text-sm">
                {m.user?.avatarUrl
                  ? <img src={m.user.avatarUrl} alt="" className="size-full rounded-full object-cover" />
                  : <Avatar name={m.user?.displayName || '?'} />}
                <span className="sr-only">{m.user?.displayName}</span>
              </li>
            ))}
            {members.length > SHOWN && <li className="grid h-8 place-items-center pl-1 text-sm text-ink-muted">+{members.length - SHOWN}</li>}
          </ul>
          <Button variant="soft-accent" className="ml-auto min-w-28" aria-label={`Open ${campaign.name}`} onClick={onOpen}>Open</Button>
        </div>
        {/* In the column of the rows' "..." under the tile. */}
        <span className="col-start-3 row-start-1 flex justify-end md:col-start-4">{more}</span>
      </div>
    </div>
  );
}
