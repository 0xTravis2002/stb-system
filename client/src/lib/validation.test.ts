import { describe, it, expect } from 'vitest';
import { validateAddress, validateAmount, validateRequired } from '@/lib/validation';

describe('validateAddress', () => {
  it('returns null for empty input', () => {
    expect(validateAddress('')).toBeNull();
    expect(validateAddress('  ')).toBeNull();
  });

  it('returns error for missing 0x prefix', () => {
    expect(validateAddress('1234567890123456789012345678901234567890')).toBe('Address must start with 0x');
  });

  it('returns error for invalid address', () => {
    expect(validateAddress('0xnotanaddress')).toBe('Invalid Ethereum address');
  });

  it('returns null for valid checksummed address', () => {
    // Uniswap V3 Position Manager on Sepolia
    expect(validateAddress('0x1238536071E1c677A632429e3655c799b22cDA52')).toBeNull();
  });

  it('handles short hex strings', () => {
    expect(validateAddress('0xdead')).toBe('Invalid Ethereum address');
  });
});

describe('validateAmount', () => {
  it('returns null for empty input', () => {
    expect(validateAmount('')).toBeNull();
  });

  it('returns error for non-numeric input', () => {
    expect(validateAmount('abc')).toBe('Amount must be a valid number');
  });

  it('returns error for zero', () => {
    expect(validateAmount('0')).toBe('Amount must be greater than 0');
    expect(validateAmount('-1')).toBe('Amount must be greater than 0');
  });

  it('returns error for too many decimals', () => {
    expect(validateAmount('1.1234567', 6)).toBe('Maximum 6 decimal places');
  });

  it('returns null for valid amount within decimal limit', () => {
    expect(validateAmount('1.123456', 6)).toBeNull();
    expect(validateAmount('100')).toBeNull();
  });
});

describe('validateRequired', () => {
  it('returns error for empty input', () => {
    expect(validateRequired('', 'Name')).toBe('Name is required');
  });

  it('returns null for non-empty input', () => {
    expect(validateRequired('hello')).toBeNull();
  });
});
