// Modified for Mistwarden on 2026-11-24: Mistwarden name; issues go to the Mistwarden repository.
// ============================================
// ErrorBoundary — App-level React error boundary
// Catches unhandled render errors and shows a friendly recovery UI instead of a blank screen.
// ============================================

import React, { Component, ReactNode } from 'react';
import { ChevronRight, TriangleAlert } from 'lucide-react';
import AuthPage, { AUTH_BODY, AUTH_LINK, AuthLead, AuthLinks } from '@/components/common/AuthCard';
import Button from '@/components/ui/Button';
import { browserOnline, isStaleChunkError, reloadForStaleChunk } from '@/services/staleChunkReload';

interface Props {
  children: ReactNode;
  /** Optional custom fallback UI (overrides default) */
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.setState({ errorInfo });
    // Logged whole for developers: a render error is thrown by the page's own
    // code and carries no request, and its stack says where.
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
    // A page's chunk gone after a deploy: reload once, guarded against a loop (services/staleChunkReload.ts).
    if (isStaleChunkError(error)) reloadForStaleChunk();
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  override render() {
    if (!this.state.hasError) return this.props.children;

    if (this.props.fallback) return this.props.fallback;

    return (
      <AuthPage icon={TriangleAlert} title="Something went wrong">
        <div className={AUTH_BODY}>
          <AuthLead>
            {isStaleChunkError(this.state.error)
              ? browserOnline()
                ? 'Mistwarden was updated while this page was open. Reload the page to get the new version.'
                : 'Mistwarden was updated while this page was open, and you are offline. Reload the page once you are connected again.'
              : 'Mistwarden encountered an unexpected error. Your data is safe. This is a display problem only. Reload the page.'}
          </AuthLead>

          {this.state.error && (
            <details className="group mt-2">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-ui text-sm font-semibold text-ink-secondary select-none focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
                Error details
              </summary>
              <pre className="max-h-64 overflow-auto rounded-lg bg-canvas p-3 font-mono text-[13px] leading-5 whitespace-pre-wrap wrap-break-word text-ink-muted">
                {this.state.error.message}
                {this.state.errorInfo?.componentStack
                  ? '\n\nComponent stack:' + this.state.errorInfo.componentStack
                  : ''}
              </pre>
            </details>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="soft" onClick={this.handleReset}>Try again</Button>
            <Button variant="soft-accent" onClick={this.handleReload}>Reload page</Button>
          </div>

          <AuthLinks>
            <a
              href="https://github.com/robinesken97/mistwarden/issues"
              target="_blank"
              rel="noopener noreferrer"
              className={AUTH_LINK}
              aria-label="Report this issue on GitHub (opens in new tab)"
            >
              Report issue
            </a>
          </AuthLinks>
        </div>
      </AuthPage>
    );
  }
}
