import { AlertTriangle } from "lucide-react";
import { Component, ReactNode } from "react";
import { Link } from "wouter";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class RouteErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center py-32 px-8">
          <div className="flex flex-col items-center text-center max-w-sm">
            <AlertTriangle size={36} className="text-destructive mb-4" />
            <h3 className="text-lg font-semibold mb-2">Page Error</h3>
            <p className="text-sm text-muted-foreground mb-6">
              This page encountered an error. Other pages are still available.
            </p>
            <div className="flex gap-3">
              <Link
                href="/"
                className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:opacity-90"
              >
                Go Home
              </Link>
              <button
                onClick={() => this.setState({ hasError: false })}
                className="px-4 py-2 text-sm rounded-lg border border-input bg-background hover:bg-accent"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
