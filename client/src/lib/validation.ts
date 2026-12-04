import { isAddress } from 'viem';

export function validateAddress(value: string): string | null {
  if (!value || !value.trim()) return null;
  if (!value.startsWith('0x')) return 'Address must start with 0x';
  if (!isAddress(value)) return 'Invalid Ethereum address';
  return null;
}

export function validateAmount(
  value: string,
  maxDecimals: number = 18,
  maxValue?: bigint,
  label: string = 'Amount'
): string | null {
  if (!value || !value.trim()) return null;

  const num = parseFloat(value);
  if (isNaN(num)) return `${label} must be a valid number`;
  if (num <= 0) return `${label} must be greater than 0`;

  const parts = value.split('.');
  if (parts.length === 2 && parts[1].length > maxDecimals) {
    return `Maximum ${maxDecimals} decimal places`;
  }

  return null;
}

export function validateRequired(value: string, label: string = 'Field'): string | null {
  if (!value || !value.trim()) return `${label} is required`;
  return null;
}
