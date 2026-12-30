import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErpButton, ErpIcon, StatusBadge } from './ErpControls';

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Prevents any unexpected React runtime exception from turning into a silent blank screen.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; onReset?: () => void }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Jasvi-Admin v2 ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="erp-card p-6 max-w-xl w-full space-y-4">
          <div className="flex items-center gap-2">
            <ErpIcon name="warning" size={22} tone="danger" />
            <h1 className="text-lg font-bold m-0">Screen Render Error</h1>
            <StatusBadge status="CAUGHT" tone="danger" />
          </div>
          <p className="text-sm erp-fg-danger m-0 erp-mono">{this.state.error.message || 'Unexpected UI error'}</p>
          <div className="flex gap-2">
            <ErpButton
              roleVariant="primary"
              icon="refresh"
              onClick={() => {
                this.setState({ error: null });
                this.props.onReset?.();
              }}
            >
              Reset View
            </ErpButton>
            <ErpButton
              roleVariant="secondary"
              onClick={() => {
                try {
                  window.sessionStorage.clear();
                } catch {
                  // ignore
                }
                window.location.href = '/';
              }}
            >
              Sign In Again
            </ErpButton>
          </div>
        </div>
      </div>
    );
  }
}
