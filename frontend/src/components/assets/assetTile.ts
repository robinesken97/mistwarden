import { Globe, User, Users, type LucideIcon } from 'lucide-react';
import { AssetScope } from '@/types';

/** The symbol of each scope, in the tile's badge, the list row, the panel's header and its Move choice. */
export const SCOPE_SYMBOL: Record<AssetScope, LucideIcon> = { [AssetScope.GLOBAL]: Globe, [AssetScope.USER]: User, [AssetScope.CAMPAIGN]: Users };

/** A tile of an asset grid, its picked state the same for every tile (a leading item such as None uses it too). */
export const assetTileClass = (selected: boolean): string =>
  `relative rounded-ui overflow-hidden border-2 transition-all aspect-square ${
    selected ? 'border-moss-green ring-2 ring-moss-green/30' : 'border-transparent hover:border-moss-green/40'
  }`;

/** The tint over a picked tile, and its tick in the top-right corner, clear of the picture's middle. */
export const ASSET_TILE_PICKED = 'absolute inset-0 bg-moss-green/20';
export const ASSET_TILE_CHECK = 'absolute top-1 right-1 rounded-full bg-surface/90 p-0.5 text-brand-ink';
