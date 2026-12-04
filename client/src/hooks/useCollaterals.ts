import { useReadContract, useReadContracts } from 'wagmi';
import { useMemo } from 'react';
import { getContracts, PROTOCOL_ENGINE_ABI, ERC20_ABI } from '@/lib/contracts';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;

export interface CollateralInfo {
  symbol: string;
  decimals: number;
  isNative: boolean;
}

export function useCollaterals() {
  const CONTRACTS = getContracts();

  const { data: count } = useReadContract({
    address: CONTRACTS.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'getSupportedCollateralsCount',
  });

  // Batch all supportedCollaterals(i) calls into one multicall
  const collateralIndices = useMemo(() => {
    if (count === undefined) return [];
    return Array.from({ length: Number(count) }, (_, i) => i);
  }, [count]);

  const { data: collateralAddresses, isLoading: isLoadingAddresses } = useReadContracts({
    contracts: collateralIndices.map((i) => ({
      address: CONTRACTS.ProtocolEngine,
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'supportedCollaterals',
      args: [BigInt(i)],
    })) as any,
    query: { enabled: collateralIndices.length > 0 },
  });

  const supportedCollaterals = useMemo<`0x${string}`[]>(() => {
    if (!collateralAddresses) return [];
    return collateralAddresses
      .map((r: any) => r.result as `0x${string}` | undefined)
      .filter((a): a is `0x${string}` => !!a);
  }, [collateralAddresses]);

  // Batch all symbol+decimals calls for each collateral
  const metadataContracts = useMemo(() => {
    const contracts: {
      address: `0x${string}`;
      abi: typeof ERC20_ABI;
      functionName: string;
      args?: readonly unknown[];
    }[] = [];
    for (const addr of supportedCollaterals) {
      if (addr === ZERO_ADDRESS) continue;
      contracts.push(
        { address: addr, abi: ERC20_ABI, functionName: 'symbol' },
        { address: addr, abi: ERC20_ABI, functionName: 'decimals' },
      );
    }
    return contracts;
  }, [supportedCollaterals]);

  const { data: metadataResults, isLoading: isLoadingMetadata } = useReadContracts({
    contracts: metadataContracts as any,
    query: { enabled: metadataContracts.length > 0 },
  });

  const collateralInfo = useMemo<Record<`0x${string}`, CollateralInfo>>(() => {
    const info: Record<`0x${string}`, CollateralInfo> = {};

    for (const addr of supportedCollaterals) {
      if (addr === ZERO_ADDRESS) {
        info[addr] = { symbol: 'ETH', decimals: 18, isNative: true };
      }
    }

    if (!metadataResults) return info;

    let idx = 0;
    for (const addr of supportedCollaterals) {
      if (addr === ZERO_ADDRESS) continue;
      const symbolResult = metadataResults[idx];
      const decimalsResult = metadataResults[idx + 1];
      info[addr] = {
        symbol: (symbolResult?.result as string) || addr.slice(0, 8),
        decimals: decimalsResult?.result !== undefined ? Number(decimalsResult.result) : 18,
        isNative: false,
      };
      idx += 2;
    }

    return info;
  }, [supportedCollaterals, metadataResults]);

  const isLoading = isLoadingAddresses || isLoadingMetadata;

  return { supportedCollaterals, collateralInfo, isLoading };
}
