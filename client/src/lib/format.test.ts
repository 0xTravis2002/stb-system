import { describe, it, expect } from 'vitest';
import { formatTokenAmount, formatBalance } from '@/lib/format';

describe('formatTokenAmount', () => {
  it('returns 0.00 for undefined or null', () => {
    expect(formatTokenAmount(undefined)).toBe('0.00');
    expect(formatTokenAmount(null as any)).toBe('0.00');
  });

  it('formats numbers with default decimals', () => {
    expect(formatTokenAmount(1000)).toBe('1,000.00');
  });

  it('formats bigint values', () => {
    expect(formatTokenAmount(1000000000000000000n, 2)).toBe('1,000,000,000,000,000,000.00');
  });

  it('formats string values', () => {
    expect(formatTokenAmount('1234.5678', 2)).toBe('1,234.57');
  });
});

describe('formatBalance', () => {
  it('returns 0.00 for undefined', () => {
    expect(formatBalance(undefined)).toBe('0.00');
  });

  it('formats wei amounts to human readable', () => {
    // 1 ETH = 10^18 wei
    const oneEth = BigInt('1000000000000000000');
    expect(formatBalance(oneEth, 4, 18)).toBe('1.0000');
  });

  it('shows <0.0001 for very small amounts', () => {
    const tiny = BigInt('1'); // 10^-18 ETH
    expect(formatBalance(tiny, 4, 18)).toBe('<0.0001');
  });
});
