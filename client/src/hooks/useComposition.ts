import { useRef, useCallback } from 'react';

interface CompositionHandlers<T extends HTMLElement = HTMLElement> {
  onKeyDown?: (e: React.KeyboardEvent<T>) => void;
  onCompositionStart?: (e: React.CompositionEvent<T>) => void;
  onCompositionEnd?: (e: React.CompositionEvent<T>) => void;
}

export function useComposition<T extends HTMLElement = HTMLElement>(handlers: CompositionHandlers<T>) {
  const composingRef = useRef(false);

  const handleCompositionStart = useCallback(
    (e: React.CompositionEvent<T>) => {
      composingRef.current = true;
      handlers.onCompositionStart?.(e);
    },
    [handlers],
  );

  const handleCompositionEnd = useCallback(
    (e: React.CompositionEvent<T>) => {
      composingRef.current = false;
      handlers.onCompositionEnd?.(e);
    },
    [handlers],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<T>) => {
      handlers.onKeyDown?.(e);
    },
    [handlers],
  );

  return {
    onCompositionStart: handleCompositionStart,
    onCompositionEnd: handleCompositionEnd,
    onKeyDown: handleKeyDown,
  };
}
