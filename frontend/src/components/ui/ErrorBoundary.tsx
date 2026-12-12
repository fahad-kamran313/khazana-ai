import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button';

interface ErrorBoundaryProps {
  panelName: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Unexpected rendering error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[${this.props.panelName}]`, error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div role="alert" className="panel flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-semibold text-ink-900">{this.props.panelName} failed to render</p>
          <p className="max-w-xs text-xs text-ink-500">{this.state.errorMessage}</p>
          <Button onClick={this.handleReset}>Reload panel</Button>
        </div>
      );
    }
    return this.props.children;
  }
}
