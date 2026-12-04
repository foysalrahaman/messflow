import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { logger } from '@/lib/logger';
import { Button, Card } from '@/components/ui/Primitives';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logger.error('ErrorBoundary', error.message, {
      componentStack: info.componentStack,
    });
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md p-6">
          <div className="flex items-center gap-2.5 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-semibold text-slate-900">Something went wrong</h1>
          </div>
          <p className="mt-2 text-xs text-slate-600">{this.state.message}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => this.setState({ hasError: false, message: '' })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try Again
            </Button>
          </div>
        </Card>
      </div>
    );
  }
}
