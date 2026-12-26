/**
 * Error boundary for character sheet components
 */

import React, { Component, ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
import { DialogHeading } from '@/components/ui/Modal';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  /**
   * While the error is showing, a new value tries the sheet again, such as a
   * new version of the character. A sheet that is drawn is left alone, so it
   * keeps its open tab.
   */
  resetKey?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class CharacterSheetErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Logged whole: a render error carries no request, and its stack says where.
    console.error('Character sheet error:', error, errorInfo);
  }

  override componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  override render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="mx-auto w-full max-w-104 p-4">
          <DialogHeading icon={TriangleAlert} title="Error loading character sheet" />
          <p className="hint mt-4 text-sm break-words text-ink-muted">
            {this.state.error?.message || 'An unexpected error occurred while loading the character sheet. Your data is safe. Try again.'}
          </p>
          <Button variant="soft-accent" className="mt-4 w-full" onClick={() => this.setState({ hasError: false, error: null })}>
            Try again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
