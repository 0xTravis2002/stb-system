import { useEffect } from 'react';
import { toast } from 'sonner';

/**
 * Shorthand to toast when a wagmi write or receipt returns an error.
 * Usage: useTxErrorToast(writeError, receiptError, 'Mint STB');
 */
export function useTxErrorToast(
  writeError: Error | null | undefined,
  receiptError: Error | null | undefined,
  label: string,
) {
  useEffect(() => {
    if (writeError) {
      toast.error(`${label}: ${(writeError as any)?.shortMessage || writeError.message || 'Transaction failed'}`);
    }
  }, [writeError, label]);

  useEffect(() => {
    if (receiptError) {
      toast.error(`${label}: ${(receiptError as any)?.shortMessage || receiptError.message || 'Transaction reverted'}`);
    }
  }, [receiptError, label]);
}
