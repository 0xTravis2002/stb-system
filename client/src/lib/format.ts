import { formatUnits } from 'viem';

export function formatTokenAmount(amount: string | number | bigint | undefined, decimals: number = 2): string {
  if (amount === undefined || amount === null) return '0.00';

  try {
    let num: number;
    if (typeof amount === 'bigint') {
      num = Number(amount);
    } else if (typeof amount === 'string') {
      num = parseFloat(amount);
    } else {
      num = amount;
    }

    return num.toLocaleString('en-US', {
      minimumFractionDigits: Math.min(decimals, 6),
      maximumFractionDigits: Math.min(decimals, 6),
    });
  } catch {
    return '0.00';
  }
}

export function formatBalance(weiAmount: bigint | undefined, displayDecimals: number = 4, tokenDecimals: number = 18): string {
  if (!weiAmount) return '0.00';
  try {
    const formatted = formatUnits(weiAmount, tokenDecimals);
    const num = Number(formatted);
    if (num === 0) return '0.00';
    if (num < 0.0001) return '<0.0001';
    return num.toLocaleString('en-US', {
      minimumFractionDigits: displayDecimals,
      maximumFractionDigits: displayDecimals,
    });
  } catch {
    return '0.00';
  }
}
