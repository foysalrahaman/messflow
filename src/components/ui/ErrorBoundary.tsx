import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { logger } from '@/lib/logger';
import { Button, Card } from '@/components/ui/Primitives';

interface State {
  hasError: boolean;
  message: string;
}

const CHUNK_RELOAD_KEY = 'messflow_chunk_reloaded_v1';

function isChunkLoadError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('loading chunk') ||
    lower.includes('dynamically imported module')
  );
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
    if (isChunkLoadError(error.message || '')) {
      try {
        const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
        if (!Number.isFinite(last) || Date.now() - last > 10_000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const chunkError = isChunkLoadError(this.state.message);

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md p-6">
          <div className="flex items-center gap-2.5 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-semibold text-slate-900">
              {chunkError ? 'New version available' : 'Something went wrong'}
            </h1>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {chunkError
              ? 'A newer version of MessFlow was just deployed. Reload the page to load the latest update.'
              : this.state.message}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                if (chunkError) {
                  window.location.reload();
                } else {
                  this.setState({ hasError: false, message: '' });
                }
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {chunkError ? 'Reload App' : 'Try Again'}
            </Button>
          </div>
        </Card>
      </div>
    );
  }
}
