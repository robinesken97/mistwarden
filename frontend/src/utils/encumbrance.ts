// Added for Mistwarden on 2026-12-14.
/**
 * Whether a campaign's sheets and item lists show what items weigh: its
 * Track encumbrance setting (Campaign.trackEncumbrance). A new campaign has
 * it off since 2026-12-14; one created before, or read from an older
 * archive, keeps it on. A campaign that does not say (a row read without
 * the field) and no campaign at all show weight, as before.
 */
export function showsItemWeight(campaign: { trackEncumbrance?: boolean | null } | null | undefined): boolean {
  return campaign?.trackEncumbrance !== false;
}
