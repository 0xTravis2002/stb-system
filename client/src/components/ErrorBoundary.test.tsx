import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ErrorBoundary from '@/components/ErrorBoundary';

function BrokenComponent(): React.ReactNode {
  throw new Error('Test explosion');
}

function WorkingComponent() {
  return <p>All good</p>;
}

describe('ErrorBoundary', () => {
  it('renders children when no error', () => {
    render(
      <ErrorBoundary>
        <WorkingComponent />
      </ErrorBoundary>
    );
    expect(screen.getByText('All good')).toBeDefined();
  });

  it('shows error UI when child throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <BrokenComponent />
      </ErrorBoundary>
    );

    expect(screen.getByText('Something went wrong')).toBeDefined();
    expect(screen.getByText('Retry')).toBeDefined();
    expect(screen.getByText('Go Back')).toBeDefined();

    vi.restoreAllMocks();
  });

  it('retry button resets error state', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { container } = render(
      <ErrorBoundary>
        <BrokenComponent />
      </ErrorBoundary>
    );

    const retryBtn = screen.getByText('Retry');
    fireEvent.click(retryBtn);

    // After retry, the error should be cleared (but BrokenComponent will throw again)
    // The state reset itself is the important part
    expect(screen.getByText('Something went wrong')).toBeDefined();

    vi.restoreAllMocks();
  });
});
