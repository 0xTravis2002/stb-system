import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDropdownClose } from '@/hooks/useDropdownClose';

describe('useDropdownClose', () => {
  it('returns a ref object', () => {
    const onClose = vi.fn();
    const { result } = renderHook(() => useDropdownClose(onClose));
    expect(result.current).toBeDefined();
    expect(result.current.current).toBeNull();
  });

  it('calls onClose when Escape key is pressed', () => {
    const onClose = vi.fn();
    renderHook(() => useDropdownClose(onClose));

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    document.dispatchEvent(event);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when clicking outside the ref element', () => {
    const onClose = vi.fn();
    const { result } = renderHook(() => useDropdownClose(onClose));

    // Create a div and attach to ref
    const div = document.createElement('div');
    Object.defineProperty(result.current, 'current', { value: div, writable: true });

    // Click outside
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(onClose).toHaveBeenCalledTimes(1);

    document.body.removeChild(outside);
  });

  it('does not call onClose when clicking inside the ref element', () => {
    const onClose = vi.fn();
    const { result } = renderHook(() => useDropdownClose(onClose));

    const div = document.createElement('div');
    const child = document.createElement('span');
    div.appendChild(child);

    Object.defineProperty(result.current, 'current', { value: div, writable: true });

    child.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not call onClose for non-Escape keys', () => {
    const onClose = vi.fn();
    renderHook(() => useDropdownClose(onClose));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('removes event listeners on unmount', () => {
    const onClose = vi.fn();
    const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');
    const addEventListenerSpy = vi.spyOn(document, 'addEventListener');

    const { unmount } = renderHook(() => useDropdownClose(onClose));

    expect(addEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(addEventListenerSpy).toHaveBeenCalledWith('mousedown', expect.any(Function));

    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(removeEventListenerSpy).toHaveBeenCalledWith('mousedown', expect.any(Function));

    removeEventListenerSpy.mockRestore();
    addEventListenerSpy.mockRestore();
  });
});
