// Modified for Mistwarden on 2026-11-24: Mistwarden name; issues go to the Mistwarden repository.
// ============================================
// ErrorBoundary — App-level React error boundary
// Catches unhandled render errors and shows a friendly recovery UI instead of a blank screen.
// ============================================

import React, { Component, ReactNode } from 'react';
import { AlertTriangle, RefreshCcw, ExternalLink } from 'lucide-react';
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
      <div className="min-h-page flex items-center justify-center bg-canvas p-4">
        <div className="glass-panel max-w-lg w-full p-8 text-center space-y-6">
          {/* Icon */}
          <div className="flex justify-center">
            <div className="p-4 rounded-full bg-danger/10">
              <AlertTriangle className="w-10 h-10 text-danger-ink" aria-hidden="true" />
            </div>
          </div>

          {/* Heading */}
          <div>
            <h1 className="text-2xl font-bold text-brand-ink font-heading mb-2">
              Something went wrong
            </h1>
            <p className="text-sm text-warm-gray">
              {isStaleChunkError(this.state.error)
                ? browserOnline()
                  ? 'Mistwarden was updated while this page was open. Reload the page to get the new version.'
                  : 'Mistwarden was updated while this page was open, and you are offline. Reload the page once you are connected again.'
                : 'Mistwarden encountered an unexpected error. Your data is safe — this is a display problem only.'}
            </p>
          </div>

          {/* Error details (collapsible) */}
          {this.state.error && (
            <details className="text-left bg-danger/10 border border-danger/30 rounded-lg p-4">
              <summary className="text-sm font-medium text-danger-ink cursor-pointer select-none">
                Error details
              </summary>
              <pre className="mt-2 text-xs text-danger-ink overflow-x-auto whitespace-pre-wrap wrap-break-word">
                {this.state.error.message}
                {this.state.errorInfo?.componentStack
                  ? '\n\nComponent stack:' + this.state.errorInfo.componentStack
                  : ''}
              </pre>
            </details>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button
              onClick={this.handleReset}
              variant="secondary" className="flex items-center justify-center gap-2"
            >
              <RefreshCcw className="w-4 h-4" aria-hidden="true" />
              Try Again
            </Button>

            <Button
              onClick={this.handleReload}
              className="flex items-center justify-center gap-2"
            >
              <RefreshCcw className="w-4 h-4" aria-hidden="true" />
              Reload Page
            </Button>

            <a
              href="https://github.com/robinesken97/mistwarden/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary flex items-center justify-center gap-2"
              aria-label="Report this issue on GitHub (opens in new tab)"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              Report Issue
            </a>
          </div>
        </div>
      </div>
    );
  }
}
