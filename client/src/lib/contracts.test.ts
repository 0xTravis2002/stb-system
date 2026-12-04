import { describe, it, expect } from 'vitest';
import {
  getContracts,
  CONTRACTS,
  ERC20_ABI,
  UNISWAP_V3_POOL_ABI,
  UNISWAP_V3_POSITION_MANAGER_ABI,
} from '@/lib/contracts';

describe('getContracts', () => {
  it('returns Sepolia contracts regardless of chainId', () => {
    const contracts = getContracts(31337);
    expect(contracts.STB).toBe('0x89895f19E49B1dc381f2f6e1dE944fb1A577d387');
    expect(contracts.MockUSDC).toBe('0x1c7d4b196cb0c7b01d743fbc6116a902379c7238');
    expect(contracts.UniswapPositionManager).toBe('0x1238536071E1c677A632429e3655c799b22cDA52');
  });
});

describe('CONTRACTS (default export)', () => {
  it('has expected contract keys', () => {
    expect(CONTRACTS).toHaveProperty('STB');
    expect(CONTRACTS).toHaveProperty('MockUSDC');
    expect(CONTRACTS).toHaveProperty('MockWETH');
    expect(CONTRACTS).toHaveProperty('ProtocolEngine');
    expect(CONTRACTS).toHaveProperty('CollateralVault');
    expect(CONTRACTS).toHaveProperty('Governor');
    expect(CONTRACTS).toHaveProperty('GOVStaking');
  });

  it('is the Sepolia contracts', () => {
    expect(CONTRACTS).toEqual(getContracts());
  });
});

describe('ABI exports', () => {
  it('ERC20_ABI has transfer and balanceOf', () => {
    const names = ERC20_ABI.map((e: any) => e.name);
    expect(names).toContain('transfer');
    expect(names).toContain('balanceOf');
    expect(names).toContain('approve');
  });

  it('UNISWAP_V3_POOL_ABI has slot0 and liquidity', () => {
    const names = UNISWAP_V3_POOL_ABI.map((e: any) => e.name);
    expect(names).toContain('slot0');
    expect(names).toContain('liquidity');
    expect(names).toContain('token0');
    expect(names).toContain('token1');
    expect(names).toContain('fee');
  });

  it('UNISWAP_V3_POSITION_MANAGER_ABI has mint and positions', () => {
    const names = UNISWAP_V3_POSITION_MANAGER_ABI.map((e: any) => e.name);
    expect(names).toContain('mint');
    expect(names).toContain('positions');
    expect(names).toContain('decreaseLiquidity');
    expect(names).toContain('collect');
  });
});
