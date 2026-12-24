import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Unhandled UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[240px] flex items-center justify-center p-6">
          <div className="bg-slate-900 border border-rose-800/70 rounded-xl max-w-md w-full p-6 text-center space-y-4 shadow-xl">
            <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">Something went wrong</h2>
              <p className="text-xs text-slate-400">
                An unexpected display error occurred. Reload the page to continue.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
