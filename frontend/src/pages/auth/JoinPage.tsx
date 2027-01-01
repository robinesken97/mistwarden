// Added for Mistwarden on 2027-01-01.
// ============================================
// Join Page
// What a campaign's invitation link opens (/join#<token>): the campaign and
// its DM, and one press to join. Without a sign-in, the way to sign in or to
// create an account, on this page, which then ends in the campaign too.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, type NavigateFunction } from 'react-router';
import { Link2Off, Loader2, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { enterCampaign } from '@/hooks/useTable';
import { api } from '@/services/api';
import { queryClient } from '@/lib/queryClient';
import { queryKeys } from '@/hooks/queries';
import { CampaignRole, type OpenedInviteLink } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { forgetInvite, forgetWaiting, heldInvite, holdInvite, inviteTokenIn, JOIN_PATH, waitingFor } from '@/utils/inviteLink';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AUTH_LINK_BUTTON, AuthLead, AuthLinks } from '@/components/common/AuthCard';
import ServerUnreachablePanel from '@/components/ServerUnreachablePanel';
import LoginPage from './LoginPage';
import RegisterPage from './RegisterPage';
import WaitingForApproval from './WaitingForApproval';

const BAD_LINK = 'This invitation link does not work. Ask your DM for a new one.';

type Step = 'sign-in' | 'create';

export default function JoinPage() {
  const { user, authenticated, logout, loading, serverUnreachable, retryAuthCheck, mfaPending, mustChangePassword } = useAuth();
  const navigate = useNavigate();
  const { hash, state } = useLocation();

  // The token leaves the address bar as soon as it is read.
  const inAddress = inviteTokenIn(hash);
  const [token, setToken] = useState(() => inAddress ?? heldInvite()?.token ?? null);
  useEffect(() => {
    if (!inAddress) return;
    forgetWaiting();
    holdInvite({ token: inAddress, joining: false });
    setToken(inAddress);
    navigate(JOIN_PATH, { replace: true });
  }, [inAddress, navigate]);

  const [opened, setOpened] = useState<OpenedInviteLink | null>(null);
  const [refusal, setRefusal] = useState<{ message: string; final: boolean } | null>(null);
  // Signing in and creating an account are steps of the browser's history, so Back returns to the first page.
  const view = (state as { step?: Step } | null)?.step ?? 'welcome';
  /** What was typed in them, kept over Back. Never a password. */
  const [draft] = useState({ email: '', displayName: '' });
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const refuse = useCallback((error: unknown, otherwise: string) => {
    // 404 is the server's one answer for a link that does not work; anything else may pass.
    const final = apiErrorStatus(error) === 404;
    if (final) forgetInvite();
    setRefusal({ message: apiErrorMessage(error) || otherwise, final });
  }, []);

  /** Into the campaign. `newcomer`: joined just now, so a character comes next: one of theirs to choose at the table, or a new one. */
  const arrive = useCallback(async (campaignId: string, newcomer: boolean) => {
    forgetInvite();
    void queryClient.invalidateQueries({ queryKey: queryKeys.campaigns });
    void queryClient.invalidateQueries({ queryKey: queryKeys.pendingInvitations });
    // In place of this page: the link is used, and Back must not lead to it.
    const replacing = ((to: string, options?: object) => navigate(to, { ...options, replace: true })) as NavigateFunction;
    // Without an answer the table opens, and a character can be made from there.
    const own = newcomer ? await api.listCharacters().then((r) => r.characters, () => null) : null;
    if (own?.some((c) => !c.campaignId)) replacing(`/campaigns/${campaignId}`, { state: { chooseCharacter: true } });
    else enterCampaign(replacing, campaignId, own !== null);
  }, [navigate]);

  const join = useCallback(async (registered: boolean) => {
    if (!token) return;
    setJoining(true);
    setRefusal(null);
    try {
      const { campaignId, joined } = await api.joinByInviteLink(token);
      await arrive(campaignId, joined || registered);
    } catch (error) {
      holdInvite({ token, joining: false });
      refuse(error, 'Could not join the campaign. Please try again.');
      setJoining(false);
    }
  }, [token, arrive, refuse]);

  // What the link opens, asked again once somebody signs in: a member is taken to their campaign.
  const userId = user?.id ?? null;
  const ready = !loading && !mfaPending && !(authenticated && mustChangePassword);
  const open = useCallback(async () => {
    if (!token) return;
    setRefusal(null);
    try {
      setOpened(await api.openInviteLink(token));
    } catch (error) {
      refuse(error, 'Could not open the invitation. Please try again.');
    }
  }, [token, refuse]);

  // A link that no longer works, for somebody whose invitation waits elsewhere: their own list says so.
  const [invited, setInvited] = useState(false);
  const refusedFinally = refusal?.final === true;
  useEffect(() => {
    if (!refusedFinally || !userId) return;
    let current = true;
    api.getPendingInvitations().then((list) => { if (current) setInvited(list.length > 0); }, () => undefined);
    return () => { current = false; };
  }, [refusedFinally, userId]);

  // Whoever signs in has no account waiting here any more.
  useEffect(() => {
    if (userId) forgetWaiting();
  }, [userId]);

  const joinedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !token || inAddress) return;
    // Signed in or registered from this page: that press was the yes.
    if (userId && heldInvite()?.joining) {
      if (joinedFor.current === userId) return;
      joinedFor.current = userId;
      // An account made here is a member already, without a character.
      void join(view === 'create');
      return;
    }
    void open();
  }, [ready, token, inAddress, userId, view, join, open]);

  if (loading && serverUnreachable) return <ServerUnreachablePanel onRetry={retryAuthCheck} />;
  if (mfaPending) return <Navigate to={`/auth/mfa-verify?next=${encodeURIComponent(JOIN_PATH)}`} replace />;
  if (authenticated && mustChangePassword) {
    if (token) holdInvite({ token, joining: heldInvite()?.joining ?? false });
    return <Navigate to="/auth/change-password" replace />;
  }

  // The link was used in this tab and Back led here: nothing is wrong with it.
  if (!token && authenticated) return <Navigate to="/dashboard" replace />;

  const waiting = waitingFor();
  if (!token && waiting !== null) return <WaitingForApproval campaignName={waiting} />;

  if (!token || refusal?.final) {
    return (
      <AuthPage icon={Link2Off} title="Invitation">
        <div className={AUTH_BODY}>
          <AuthLead tone="ink" role="alert">{refusal?.message ?? BAD_LINK}</AuthLead>
          {invited && <AuthLead>An invitation is waiting for you on your dashboard.</AuthLead>}
          {!authenticated && <AuthLead>If you already made an account with it, sign in.</AuthLead>}
          <Link to={authenticated ? '/dashboard' : '/auth/login'} className={AUTH_LINK_BUTTON}>{authenticated ? 'Go to dashboard' : 'Sign in'}</Link>
        </div>
      </AuthPage>
    );
  }

  if (!opened) {
    return (
      <AuthPage icon={Users} title="Invitation">
        <div className={AUTH_BODY}>
          {refusal ? (
            <>
              <AuthLead tone="bad" role="alert">{refusal.message}</AuthLead>
              <Button variant="soft-accent" className={AUTH_BUTTON} loading={joining} onClick={() => void open()}>Try again</Button>
            </>
          ) : (
            <p role="status" className="flex justify-center py-4">
              <Loader2 className="size-8 animate-spin text-brand-ink" aria-hidden="true" />
              <span className="sr-only">Opening the invitation</span>
            </p>
          )}
        </div>
      </AuthPage>
    );
  }

  const { campaignName, gmName, memberOf, canCreateAccount, needsApproval } = opened;
  const show = (step: Step) => {
    holdInvite({ token, joining: true });
    // From one to the other takes its place, so Back still leads to the first page.
    navigate(JOIN_PATH, { state: { step }, replace: view !== 'welcome' });
  };
  const switchAccount = async () => {
    setLeaving(true);
    // Held again: the link stays this tab's, for whoever signs in next.
    await logout();
    holdInvite({ token, joining: false });
    joinedFor.current = null;
    setLeaving(false);
  };
  if (!authenticated && view === 'sign-in') return <LoginPage invite={{ campaignName, draft, onOther: canCreateAccount ? () => show('create') : undefined }} />;
  if (!authenticated && view === 'create') return <RegisterPage invite={{ campaignName, draft, token, onOther: () => show('sign-in') }} />;

  return (
    <AuthPage icon={Users} title="You are invited" subtitle={gmName ? `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: ${gmName}` : undefined}>
      <div className={AUTH_BODY}>
        <h2 className="pt-3 font-body text-xl font-bold text-ink [overflow-wrap:anywhere] [text-box:trim-both_cap_alphabetic]">{campaignName}</h2>
        {refusal && <AuthLead tone="bad" role="alert">{refusal.message}</AuthLead>}
        {authenticated ? (
          <>
            <AuthLead>{memberOf ? 'You are already in this campaign.' : <>You join as <strong>{user?.displayName}</strong>.</>}</AuthLead>
            <Button variant="soft-accent" className={AUTH_BUTTON} loading={joining} onClick={() => void (memberOf ? arrive(memberOf, false) : join(false))}>
              {memberOf ? 'Open campaign' : joining ? 'Joining' : 'Join campaign'}
            </Button>
            <AuthLinks>
              <button type="button" className={cn(AUTH_LINK, 'font-normal')} disabled={joining || leaving} onClick={() => void switchAccount()}>
                Not you?{' '}<span className="ml-1 font-semibold">Use another account</span>
              </button>
            </AuthLinks>
          </>
        ) : (
          <>
            <AuthLead>
              {canCreateAccount
                ? `The game is played here in your browser, with nothing to install. Create an account, or sign in if you have one.${needsApproval ? ' New accounts have to be approved first.' : ''}`
                : 'Sign in to join. If you have no account, ask your DM: only the administrator of this server can create one.'}
            </AuthLead>
            {canCreateAccount && <Button variant="soft-accent" className={AUTH_BUTTON} onClick={() => show('create')}>Create account</Button>}
            <Button variant={canCreateAccount ? 'soft' : 'soft-accent'} className={canCreateAccount ? 'mt-2 w-full' : AUTH_BUTTON} onClick={() => show('sign-in')}>Sign in</Button>
          </>
        )}
      </div>
    </AuthPage>
  );
}
