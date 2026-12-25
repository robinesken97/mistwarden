// Added for Mistwarden on 2026-12-25.
import { MapPin } from 'lucide-react';
import api from '@/services/api';
import type { CampaignMap } from '@/types';
import { assetAddressVersion, extractAssetId } from '@/utils/assetUrl';
import { cn } from '@/utils/cn';

/** A scene's picture, or a map pin where it has none. */
export default function SceneThumb({ map, className }: { map: CampaignMap; className: string }) {
  const thumbnailId = extractAssetId(map.imageUrl);
  return (
    <div className={cn('shrink-0 overflow-hidden bg-canvas', className)}>
      {thumbnailId ? (
        <img
          src={api.getAssetThumbnailUrl(thumbnailId, 'maps') + assetAddressVersion(map.imageUrl)}
          alt=""
          className="h-full w-full object-cover"
          onError={(e) => {
            const t = e.target as HTMLImageElement;
            t.onerror = null;
            t.style.display = 'none';
          }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <MapPin className="w-6 h-6 text-ink-muted/40" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
