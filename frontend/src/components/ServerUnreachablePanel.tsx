// Modified for Mistwarden on 2026-11-24: Mistwarden name.
/**
 * The page shown while the sign-in check gets no answer: a restart or an
 * upgrade under way. The sign-in may well be fine, so it waits for the server
 * and offers to try now, instead of sending the user to sign in again.
 */
import { Server } from 'lucide-react';
import Button from '@/components/ui/Button';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AuthLead } from '@/components/common/AuthCard';

export default function ServerUnreachablePanel({ onRetry }: { onRetry: () => void }) {
  return (
    // The whole page is the alert, so that its name is read out with what it says.
    <div role="alert">
      <AuthPage icon={Server} title="Can't reach the server">
        <div className={AUTH_BODY}>
          <AuthLead>
            Mistwarden is not answering at the moment, perhaps because it is restarting. This page tries again by
            itself, or you can try now.
          </AuthLead>
          <Button variant="soft-accent" onClick={onRetry} className={AUTH_BUTTON}>
            Try again
          </Button>
        </div>
      </AuthPage>
    </div>
  );
}
