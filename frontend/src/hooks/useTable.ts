// Added for Mistwarden on 2027-01-01.
import { useLocation, useNavigate, type NavigateFunction } from 'react-router';

/** What a link to a character page carries in the route's state. */
export interface CharacterRoute {
  /** The campaign whose table the visitor came from: the page's way back leads there. */
  table?: string;
  /** Opens the sheet's "Edit character" window at once. */
  edit?: boolean;
  /** Opens the "New character" window at once. */
  create?: boolean;
  /** The guided builder is open, for this campaign (null: the instance library): a reload opens it again. */
  build?: { campaignId: string | null; join: boolean };
}

/** Where someone who has just joined a campaign goes: to its table, or to a new character for it. */
export function enterCampaign(navigate: NavigateFunction, campaignId: string, create: boolean) {
  if (create) navigate('/characters', { state: { create: true, table: campaignId } satisfies CharacterRoute });
  else navigate(`/campaigns/${campaignId}`);
}

/** The way back to the table one came from, as PageFrame's `back`; undefined where one came from elsewhere. */
export function useTable() {
  const navigate = useNavigate();
  const route = (useLocation().state ?? {}) as CharacterRoute;
  const { table } = route;
  return { route, back: table ? { label: 'the table', onClick: () => navigate(`/campaigns/${table}`) } : undefined };
}
