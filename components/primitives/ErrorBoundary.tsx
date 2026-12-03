'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

type Props = {
  moduleName: string;
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
  errorMessage: string;
};

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected rendering error',
    };
  }

  override componentDidCatch(error: Error) {
    // Kept deterministic and silent outside React error UI
    void error;
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded border border-[var(--red-risk)]/60 bg-[var(--bg-panel)] p-4 text-[var(--text-primary)]"
        >
          <div className="flex items-center gap-2 text-[var(--red-risk)] font-semibold text-xs uppercase tracking-wider">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>Module Boundary Fault: {this.props.moduleName}</span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--text-muted)] font-mono-num">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="mt-3 inline-flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs hover:border-[var(--cyan-hyperiv)]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry Module</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
