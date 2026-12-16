// Added for Mistwarden on 2026-12-16.
// One icon per library thing wherever it is a tab or a tile (LibraryTabs, DesktopTable): Package keeps Items, CircleUserRound keeps Tokens.
import { CircleUserRound, Package, type LucideIcon } from 'lucide-react';

export const LIBRARY_ICONS: { tokens: LucideIcon; items: LucideIcon } = { tokens: CircleUserRound, items: Package };
