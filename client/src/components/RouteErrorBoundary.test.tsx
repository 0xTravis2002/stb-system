import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary';

function BrokenComponent(): React.ReactNode {
  throw new Error('Route failure');
}

describe('RouteErrorBoundary', () => {
  it('renders children when no error', () => {
    render(
      <RouteErrorBoundary>
        <p>Page content</p>
      </RouteErrorBoundary>
    );
    expect(screen.getByText('Page content')).toBeDefined();
  });

  it('shows inline error with navigation options', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <RouteErrorBoundary>
        <BrokenComponent />
      </RouteErrorBoundary>
    );

    expect(screen.getByText('Page Error')).toBeDefined();
    expect(screen.getByText('Go Home')).toBeDefined();
    expect(screen.getByText('Retry')).toBeDefined();

    vi.restoreAllMocks();
  });
});
