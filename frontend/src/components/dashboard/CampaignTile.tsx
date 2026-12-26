// Added for Mistwarden on 2026-12-26.
// ============================================
// CampaignTile: a campaign as a wide tile on the dashboard (draft, dev switch ?fit=b|c). Its current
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
  /** Takes the height left over; without it the tile is as tall as its content. */
  tall?: boolean;
}

export default function CampaignTile({ campaign, role, seat, seatTitle, line, more, onOpen, tall }: CampaignTileProps) {
  const maps = useQuery({
    queryKey: ['dashboardScene', campaign.id],
    queryFn: () => api.listMaps(campaign.id),
    enabled: role === CampaignRole.GM && !!campaign.currentMapId,
  });
  const picture = maps.data?.maps.find((m) => m.id === campaign.currentMapId)?.imageUrl;
  const members = campaign.memberships ?? [];
  return (
    <div className={cn('relative isolate flex flex-col gap-4 overflow-hidden rounded-xl bg-fill p-4', tall && 'min-h-44 flex-1', !picture && 'max-md:min-h-64')}>
      {!picture && <NightSceneBox className="absolute inset-0 -z-10" />}
      {picture && (
        <>
          <img src={picture} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
          <span aria-hidden="true" className="absolute inset-0 -z-10 bg-canvas/80" />
        </>
      )}
      <div className="flex items-start justify-between">
        <span title={seatTitle}>{seat}<span className="sr-only">{seatTitle}</span></span>
        <span className="-mt-1 flex">{more}</span>
      </div>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-4">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className={cn(CARD_TITLE_CLASS, 'break-words')}>{campaign.name}</h3>
          <p className="row-line mt-2 text-sm text-ink-secondary">{line}</p>
        </div>
        <div className="flex flex-1 flex-wrap items-center justify-between gap-4 sm:flex-none">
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
          <Button variant="primary" className="ml-auto min-w-28" aria-label={`Open ${campaign.name}`} onClick={onOpen}>Open</Button>
        </div>
      </div>
    </div>
  );
}
