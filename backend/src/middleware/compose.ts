import { RequestHandler } from 'express';
import { prisma } from '../config/database';
import { mayCreateCampaigns } from '../services/campaignCreators';
import { requireAuth, requireAdmin } from './auth';
import { loadCampaignMembership, requireGM, requireCampaignMember } from './rbac';

/**
 * Middleware Composition Helpers
 * Combines common middleware chains for cleaner route definitions
 */

/**
 * A guard whose route parameters are plain strings, as AuthenticatedRequest
 * types them, so a guard chain fits a route whose handler takes one.
 */
type RouteGuard = RequestHandler<Record<string, string>>;

/**
 * Standard authenticated route
 * Requires user to be logged in
 */
export const authenticated: RouteGuard[] = [requireAuth];

/**
 * Admin-only route
 * Requires user to be logged in AND be an admin
 */
export const adminOnly: RouteGuard[] = [requireAuth, requireAdmin];

/** What who may not create a campaign is told. */
export const CREATE_CAMPAIGN_REFUSAL = 'Only an administrator can create campaigns on this server. Ask your DM for an invitation.';

/** Refuses an account that may not create a campaign (the server's setting `usersCreateCampaigns`). */
const requireCampaignCreator: RouteGuard = async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.session.userId }, select: { platformRole: true } });
    if (user && (await mayCreateCampaigns(user))) return next();
    res.status(403).json({ error: 'Forbidden', message: CREATE_CAMPAIGN_REFUSAL });
  } catch (error) {
    next(error);
  }
};

/**
 * A route that makes a campaign: POST /api/campaigns and the two of an import.
 * Requires user to be logged in and allowed to create one. The practice campaign stays open to all.
 */
export const campaignCreator: RouteGuard[] = [requireAuth, requireCampaignCreator];

/**
 * Campaign member route
 * Requires user to be logged in AND be a member of the campaign
 * Loads campaign membership into request
 */
export const campaignMember: RouteGuard[] = [requireAuth, loadCampaignMembership, requireCampaignMember];

/**
 * Campaign GM route
 * Requires user to be logged in AND be the GM of the campaign
 */
export const campaignGM: RouteGuard[] = [requireAuth, loadCampaignMembership, requireGM];

/**
 * Helper to compose multiple middleware arrays
 */
export function compose(...middlewares: RouteGuard[][]): RouteGuard[] {
  return middlewares.flat();
}
