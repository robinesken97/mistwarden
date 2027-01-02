// Added for Mistwarden on 2027-01-01.
import { getSystemSettings } from './systemSettings';

/** Whether this account may make a campaign of its own, and so be its DM. The practice campaign is everybody's. */
export async function mayCreateCampaigns(user: { platformRole: string }): Promise<boolean> {
  return user.platformRole === 'ADMIN' || (await getSystemSettings()).usersCreateCampaigns;
}
