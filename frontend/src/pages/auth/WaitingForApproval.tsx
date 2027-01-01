// Added for Mistwarden on 2027-01-01.
/** After creating an account by an invitation link where accounts are approved first: what happens next, and the way to sign in. */

import { Link } from 'react-router';
import { Hourglass } from 'lucide-react';
import AuthPage, { AUTH_BODY, AUTH_LINK_BUTTON, AuthLead } from '@/components/common/AuthCard';

export default function WaitingForApproval({ campaignName }: { campaignName: string }) {
  return (
    <AuthPage icon={Hourglass} title="Almost there">
      <div className={AUTH_BODY}>
        <AuthLead tone="ink">Tell your DM that you are waiting: an administrator has to approve your account. Then sign in here.</AuthLead>
        <AuthLead>Your place in <strong>{campaignName}</strong> is kept: the invitation is on your dashboard when you sign in.</AuthLead>
        <Link to="/auth/login" className={AUTH_LINK_BUTTON}>Back to sign in</Link>
      </div>
    </AuthPage>
  );
}
