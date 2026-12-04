import { useState, useCallback, useEffect, useMemo } from 'react';
import { useAccount, useReadContract, useReadContracts, useWriteContract, useWaitForTransactionReceipt, useChainId } from 'wagmi';
import { parseUnits, formatUnits } from 'viem';
import { sepolia } from 'wagmi/chains';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import WalletConnectButton from '@/components/WalletConnectButton';
import PageGuide from '@/components/PageGuide';
import { getContracts, ERC20_ABI, UNISWAP_V3_POOL_ABI, UNISWAP_V3_POSITION_MANAGER_ABI, UNISWAP_V3_FACTORY_ABI, UNISWAP_V3_FACTORY } from '@/lib/contracts';
import { useCollaterals } from '@/hooks/useCollaterals';
import { AlertCircle, Loader2, CheckCircle2, Droplet, ArrowDown, TrendingUp, Coins, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'wouter';

// fee → tickSpacing mapping for Uniswap V3
const TICK_SPACING_BY_FEE: Record<number, number> = { 500: 10, 3000: 60, 10000: 200 };
const MIN_TICK = -887272;
const MAX_TICK = 887272;

// Use trunc (like Solidity int division) — Math.floor goes wrong for negatives
function tickToAligned(tick: number, spacing: number): number {
  return Math.trunc(tick / spacing) * spacing;
}

function formatShort(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toFixed(2);
}

export default function PoolManager() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const CONTRACTS = getContracts();
  const isSepolia = chainId === sepolia.id;
  const { collateralInfo } = useCollaterals();

  // Build combined token list: collaterals + STB
  const tokenList = useMemo(() => {
    const map: Record<string, { symbol: string; decimals: number; address: `0x${string}` }> = {};
    for (const [addr, info] of Object.entries(collateralInfo)) {
      map[addr.toLowerCase()] = { symbol: info.symbol, decimals: info.decimals, address: addr as `0x${string}` };
    }
    const stb = CONTRACTS.STB as string;
    if (stb) map[stb.toLowerCase()] = { symbol: 'STB', decimals: 18, address: stb as `0x${string}` };
    const gov = (CONTRACTS as any).GOV as string;
    if (gov) map[gov.toLowerCase()] = { symbol: 'GOV', decimals: 18, address: gov as `0x${string}` };
    return map;
  }, [collateralInfo, CONTRACTS.STB, CONTRACTS]);

  const tokenOptions = useMemo(() => Object.values(tokenList), [tokenList]);

  // Token selection state
  const [tokenAAddr, setTokenAAddr] = useState<string>('');
  const [tokenBAddr, setTokenBAddr] = useState<string>('');

  // Default to USDC/STB on first load
  useEffect(() => {
    if (!tokenAAddr && !tokenBAddr && tokenOptions.length >= 2) {
      const usdc = (CONTRACTS.MockUSDC || '') as string;
      const stb = (CONTRACTS.STB || '') as string;
      const usdcAddr = tokenOptions.find((t) => t.address.toLowerCase() === usdc.toLowerCase());
      const stbAddr = tokenOptions.find((t) => t.address.toLowerCase() === stb.toLowerCase());
      if (usdcAddr && stbAddr) { setTokenAAddr(usdcAddr.address); setTokenBAddr(stbAddr.address); }
    }
  }, [tokenAAddr, tokenBAddr, tokenOptions, CONTRACTS.MockUSDC, CONTRACTS.STB]);

  const tokenA = tokenList[tokenAAddr.toLowerCase()];
  const tokenB = tokenList[tokenBAddr.toLowerCase()];

  const positionManager = (CONTRACTS.UniswapPositionManager || '0x0000000000000000000000000000000000000000') as `0x${string}`;

  // Uniswap V3: token0 < token1 by address
  const resolvedToken0 = (tokenA && tokenB
    ? (tokenA.address.toLowerCase() < tokenB.address.toLowerCase() ? tokenA.address : tokenB.address)
    : '0x0000000000000000000000000000000000000000') as `0x${string}`;
  const resolvedToken1 = (tokenA && tokenB
    ? (tokenA.address.toLowerCase() < tokenB.address.toLowerCase() ? tokenB.address : tokenA.address)
    : '0x0000000000000000000000000000000000000000') as `0x${string}`;
  const token0Info = tokenA && tokenB
    ? (tokenA.address.toLowerCase() < tokenB.address.toLowerCase() ? tokenA : tokenB)
    : null;
  const token1Info = tokenA && tokenB
    ? (tokenA.address.toLowerCase() < tokenB.address.toLowerCase() ? tokenB : tokenA)
    : null;
  const hasPair = !!(tokenA && tokenB);

  // Fee tier selection
  const [selectedFee, setSelectedFee] = useState(500); // 0.05% default (stablecoin pair)
  const tickSpacing = TICK_SPACING_BY_FEE[selectedFee] || 60;

  // Compute pool address via Uniswap V3 Factory (dynamic per fee tier)
  const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
  const { data: computedPoolAddr } = useReadContract({
    address: UNISWAP_V3_FACTORY as `0x${string}`,
    abi: UNISWAP_V3_FACTORY_ABI,
    functionName: 'getPool',
    args: [resolvedToken0, resolvedToken1, selectedFee],
  });
  const poolAddress = (computedPoolAddr && computedPoolAddr !== ZERO_ADDR
    ? computedPoolAddr
    : CONTRACTS.STBUSDC_LP || ZERO_ADDR) as `0x${string}`;

  // sqrtPriceX96 for 1 STB = 1 USDC (token0=USDC 6d, token1=STB 18d → price=1e12 → sqrt=1e6 * 2^96)
  const SQRT_PRICE_X96_1_TO_1 = 1_000_000n * (1n << 96n);

  // ----- Create Pool -----
  const { writeContractAsync: createPool, data: createPoolHash, isPending: createPoolPending, error: createPoolError } = useWriteContract();
  const { isLoading: createPoolConfirming, isSuccess: createPoolSuccess } = useWaitForTransactionReceipt({ hash: createPoolHash });

  const poolExists = (!!computedPoolAddr && computedPoolAddr !== ZERO_ADDR) || createPoolSuccess;

  useEffect(() => { if (createPoolError) toast.error(createPoolError.message); }, [createPoolError]);
  useEffect(() => { if (createPoolSuccess) toast.success('Pool created! You can now add liquidity.'); }, [createPoolSuccess]);

  const handleCreatePool = useCallback(async () => {
    try {
      await createPool({
        address: positionManager,
        abi: UNISWAP_V3_POSITION_MANAGER_ABI,
        functionName: 'createAndInitializePoolIfNecessary',
        args: [resolvedToken0, resolvedToken1, selectedFee, SQRT_PRICE_X96_1_TO_1],
      });
    } catch (e: any) {
      console.error('createPool error:', e);
      toast.error(e?.shortMessage || e?.message || 'Failed to create pool');
    }
  }, [positionManager, resolvedToken0, resolvedToken1, selectedFee, SQRT_PRICE_X96_1_TO_1, createPool]);

  const { data: poolLiquidity } = useReadContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: 'liquidity', query: { enabled: poolExists } });
  const { data: slot0Data } = useReadContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: 'slot0', query: { enabled: poolExists } });
  const { data: poolToken0Balance } = useReadContract({ address: resolvedToken0, abi: ERC20_ABI, functionName: 'balanceOf', args: [poolAddress], query: { enabled: hasPair && resolvedToken0 !== '0x0000000000000000000000000000000000000000' } });
  const { data: poolToken1Balance } = useReadContract({ address: resolvedToken1, abi: ERC20_ABI, functionName: 'balanceOf', args: [poolAddress], query: { enabled: hasPair && resolvedToken1 !== '0x0000000000000000000000000000000000000000' } });

  const sqrtPriceX96 = slot0Data ? (slot0Data as [bigint, number, number, number, number, number, boolean])[0] : 0n;
  const currentTick = slot0Data ? (slot0Data as [bigint, number, number, number, number, number, boolean])[1] : 0;

  const currentPrice = (() => {
    if (!sqrtPriceX96 || !poolExists || !token0Info || !token1Info) return '--';
    const numerator = sqrtPriceX96 * sqrtPriceX96;
    const denominator = 2n ** 192n;
    const rawPrice = Number(numerator * 10n ** 12n / denominator) / 1e12;
    const decDiff = token0Info.decimals - token1Info.decimals;
    const correction = Math.pow(10, decDiff);
    return (rawPrice * correction).toFixed(6);
  })();

  // ----- Add Liquidity State -----
  const [amountUSDC, setAmountUSDC] = useState('');
  const [amountSTB, setAmountSTB] = useState('');
  const [rangePreset, setRangePreset] = useState('full');
  const [customTickLower, setCustomTickLower] = useState('');
  const [customTickUpper, setCustomTickUpper] = useState('');

  const tickLower = rangePreset === 'full'
    ? tickToAligned(MIN_TICK, tickSpacing)
    : rangePreset === 'narrow'
      ? tickToAligned(currentTick - tickSpacing * 10, tickSpacing)
      : rangePreset === 'wide'
        ? tickToAligned(currentTick - tickSpacing * 100, tickSpacing)
        : parseInt(customTickLower || '0');
  const tickUpper = rangePreset === 'full'
    ? tickToAligned(MAX_TICK, tickSpacing)
    : rangePreset === 'narrow'
      ? tickToAligned(currentTick + tickSpacing * 10, tickSpacing)
      : rangePreset === 'wide'
        ? tickToAligned(currentTick + tickSpacing * 100, tickSpacing)
        : parseInt(customTickUpper || '0');

  const parsedTokenA = (() => {
    if (!amountUSDC || isNaN(Number(amountUSDC)) || Number(amountUSDC) <= 0) return 0n;
    try { return parseUnits(amountUSDC, tokenA?.decimals || 18); } catch { return 0n; }
  })();
  const parsedTokenB = (() => {
    if (!amountSTB || isNaN(Number(amountSTB)) || Number(amountSTB) <= 0) return 0n;
    try { return parseUnits(amountSTB, tokenB?.decimals || 18); } catch { return 0n; }
  })();

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);

  // ----- Approve -----
  const { writeContract: approveUSDC, data: approveUSDCHash, isPending: approveUSDCPending } = useWriteContract();
  const { writeContract: approveSTB, data: approveSTBHash, isPending: approveSTBPending } = useWriteContract();
  const { isLoading: approveUSDCConfirming, isSuccess: approveUSDCSuccess } = useWaitForTransactionReceipt({ hash: approveUSDCHash });
  const { isLoading: approveSTBConfirming, isSuccess: approveSTBSuccess } = useWaitForTransactionReceipt({ hash: approveSTBHash });

  // ----- Add Liquidity -----
  const { writeContractAsync: addLiquidity, data: addLiqHash, isPending: addLiqPending, error: addLiqError } = useWriteContract();
  const { data: addLiqReceipt, isLoading: addLiqConfirming, isSuccess: addLiqSuccess } = useWaitForTransactionReceipt({ hash: addLiqHash });

  useEffect(() => { if (addLiqError) toast.error(addLiqError.message); }, [addLiqError]);

  // Parse minted tokenId from receipt Transfer event
  const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const ZERO_TOPIC = '0x0000000000000000000000000000000000000000000000000000000000000000';

  useEffect(() => {
    if (!addLiqReceipt || !addLiqSuccess) return;
    for (const log of addLiqReceipt.logs) {
      if (log.address.toLowerCase() === positionManager.toLowerCase() &&
          log.topics[0] === TRANSFER_TOPIC &&
          log.topics[1] === ZERO_TOPIC) {
        const tokenId = BigInt(log.topics[3]!);
        setSelectedTokenId(tokenId);
        toast.success(`Position NFT #${tokenId} minted!`);
        break;
      }
    }
  }, [addLiqReceipt, addLiqSuccess, positionManager]);

  // User's position count
  const { data: userPositionCount, refetch: refetchPositionCount } = useReadContract({
    address: positionManager, abi: UNISWAP_V3_POSITION_MANAGER_ABI, functionName: 'balanceOf',
    args: [address!], query: { enabled: !!address && isSepolia },
  });

  // ----- Remove Liquidity -----
  const { writeContract: decreaseLiq, data: decreaseLiqHash, isPending: decreaseLiqPending } = useWriteContract();
  const { isLoading: decreaseLiqConfirming, isSuccess: decreaseLiqSuccess } = useWaitForTransactionReceipt({ hash: decreaseLiqHash });
  const { writeContract: collectFees, data: collectHash, isPending: collectPending } = useWriteContract();
  const { isLoading: collectConfirming, isSuccess: collectSuccess } = useWaitForTransactionReceipt({ hash: collectHash });

  useEffect(() => { if (addLiqSuccess) { toast.success('Liquidity added!'); refetchPositionCount(); } }, [addLiqSuccess, refetchPositionCount]);
  useEffect(() => { if (decreaseLiqSuccess) toast.success('Liquidity removed!'); }, [decreaseLiqSuccess]);
  useEffect(() => { if (collectSuccess) toast.success('Fees collected!'); }, [collectSuccess]);

  const handleApproveUSDC = useCallback(() => {
    if (!tokenA) return;
    approveUSDC({ address: tokenA.address, abi: ERC20_ABI, functionName: 'approve', args: [positionManager, parsedTokenA] });
  }, [tokenA, positionManager, parsedTokenA, approveUSDC]);

  const handleApproveSTB = useCallback(() => {
    if (!tokenB) return;
    approveSTB({ address: tokenB.address, abi: ERC20_ABI, functionName: 'approve', args: [positionManager, parsedTokenB] });
  }, [tokenB, positionManager, parsedTokenB, approveSTB]);

  const handleAddLiquidity = useCallback(async () => {
    if (!token0Info || !token1Info || !tokenA || !tokenB) return;
    try {
      await addLiquidity({
        address: positionManager,
        abi: UNISWAP_V3_POSITION_MANAGER_ABI,
        functionName: 'mint',
        args: [{
          token0: resolvedToken0, token1: resolvedToken1, fee: selectedFee,
          tickLower, tickUpper,
          amount0Desired: token0Info.address === tokenA.address ? parsedTokenA : parsedTokenB,
          amount1Desired: token0Info.address === tokenA.address ? parsedTokenB : parsedTokenA,
          amount0Min: 0n, amount1Min: 0n,
          recipient: address!, deadline,
        }],
        gas: 2000000n,
      });
    } catch (e: any) {
      console.error('addLiquidity error:', e);
      toast.error(e?.shortMessage || e?.message || 'Failed to add liquidity');
    }
  }, [positionManager, resolvedToken0, resolvedToken1, selectedFee, tickLower, tickUpper, parsedTokenA, parsedTokenB, tokenA, tokenB, token0Info, token1Info, address, deadline, addLiquidity]);

  // ----- Position Lookup -----
  const [selectedTokenId, setSelectedTokenId] = useState<bigint>(0n);

  const maxToFetch = userPositionCount ? Math.min(Number(userPositionCount), 20) : 0;

  // Batch-read tokenOfOwnerByIndex for all indices
  const tokenIdQueries = useMemo(() => {
    if (maxToFetch === 0 || !address) return [];
    return Array.from({ length: maxToFetch }, (_, i) => ({
      address: positionManager as `0x${string}`,
      abi: UNISWAP_V3_POSITION_MANAGER_ABI,
      functionName: 'tokenOfOwnerByIndex' as const,
      args: [address, BigInt(i)],
    }));
  }, [maxToFetch, address, positionManager]);

  const { data: tokenIdsRaw } = useReadContracts({
    contracts: tokenIdQueries.length > 0 ? tokenIdQueries : undefined,
  });

  const allTokenIds = useMemo(
    () => (tokenIdsRaw?.map((r) => r.result as bigint | undefined).filter((id): id is bigint => !!id && id > 0n) ?? []),
    [tokenIdsRaw],
  );

  // Batch-read positions for each tokenId
  const positionQueries = useMemo(() => {
    return allTokenIds.map((id) => ({
      address: positionManager as `0x${string}`,
      abi: UNISWAP_V3_POSITION_MANAGER_ABI,
      functionName: 'positions' as const,
      args: [id],
    }));
  }, [allTokenIds, positionManager]);

  const { data: positionsRaw } = useReadContracts({
    contracts: positionQueries.length > 0 ? positionQueries : undefined,
  });

  type PositionInfo = [bigint, string, string, string, number, number, number, bigint, bigint, bigint, bigint, bigint];

  // Filter to STB/USDC positions only
  const stbUsdcPositions = useMemo(() => {
    return allTokenIds
      .map((tokenId, i) => {
        const pos = positionsRaw?.[i]?.result as PositionInfo | undefined;
        if (!pos) return null;
        const posToken0 = (pos[2] as string).toLowerCase();
        const posToken1 = (pos[3] as string).toLowerCase();
        const isPair =
          (posToken0 === resolvedToken0.toLowerCase() && posToken1 === resolvedToken1.toLowerCase());
        if (!isPair) return null;
        return { tokenId, position: pos, fee: pos[4] as number };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [allTokenIds, positionsRaw, resolvedToken0, resolvedToken1]);

  // Active positions: liquidity > 0 or has unclaimed tokens (needs collect)
  const activePositions = useMemo(
    () => stbUsdcPositions.filter((p) => p.position[7] > 0n || p.position[10] > 0n || p.position[11] > 0n),
    [stbUsdcPositions],
  );

  // Closed positions: fully removed and collected (liquidity = 0 AND tokensOwed = 0)
  const closedPositions = useMemo(
    () => stbUsdcPositions.filter((p) => p.position[7] === 0n && p.position[10] === 0n && p.position[11] === 0n),
    [stbUsdcPositions],
  );

  // Pagination for active positions
  const [activeIndex, setActiveIndex] = useState(0);
  const activePosition = activePositions.length > 0 ? activePositions[activeIndex] : null;

  // Clamp activeIndex when active list shrinks (e.g. position fully closed)
  useEffect(() => {
    if (activeIndex >= activePositions.length && activePositions.length > 0) {
      setActiveIndex(activePositions.length - 1);
    }
  }, [activePositions.length, activeIndex]);

  const parsedPositionId = selectedTokenId > 0n ? selectedTokenId : 0n;

  // Read selected position (or auto-select first STB/USDC position)
  const { data: positionData } = useReadContract({
    address: positionManager, abi: UNISWAP_V3_POSITION_MANAGER_ABI, functionName: 'positions',
    args: [parsedPositionId], query: { enabled: parsedPositionId > 0n },
  });

  // Auto-select first active position when positions load
  useEffect(() => {
    if (activePosition && selectedTokenId === 0n) {
      setSelectedTokenId(activePosition.tokenId);
    }
  }, [activePosition, selectedTokenId]);

  // Sync activeIndex to selectedTokenId when user clicks a badge
  useEffect(() => {
    if (selectedTokenId > 0n && activePositions.length > 0) {
      const idx = activePositions.findIndex((p) => p.tokenId === selectedTokenId);
      if (idx >= 0 && idx !== activeIndex) setActiveIndex(idx);
    }
  }, [selectedTokenId, activePositions, activeIndex]);

  const handleDecreaseLiquidity = useCallback(() => {
    if (!positionData || parsedPositionId === 0n) return;
    const posLiquidity = (positionData as PositionInfo)[7];
    decreaseLiq({
      address: positionManager, abi: UNISWAP_V3_POSITION_MANAGER_ABI, functionName: 'decreaseLiquidity',
      args: [{ tokenId: parsedPositionId, liquidity: posLiquidity, amount0Min: 0n, amount1Min: 0n, deadline }],
    });
  }, [positionData, parsedPositionId, positionManager, deadline, decreaseLiq]);

  const handleCollectFees = useCallback(() => {
    if (!positionData || parsedPositionId === 0n) return;
    const pos = positionData as PositionInfo;
    collectFees({
      address: positionManager, abi: UNISWAP_V3_POSITION_MANAGER_ABI, functionName: 'collect',
      args: [{ tokenId: parsedPositionId, recipient: address!, amount0Max: pos[10], amount1Max: pos[11] }],
    });
  }, [positionData, parsedPositionId, positionManager, address, collectFees]);

  const addLiqTxPending = approveUSDCPending || approveUSDCConfirming || approveSTBPending || approveSTBConfirming || addLiqPending || addLiqConfirming;
  const needsTokenAApproval = parsedTokenA > 0n && !approveUSDCSuccess;
  const needsTokenBApproval = parsedTokenB > 0n && !approveSTBSuccess;
  const approvalsReady = (!needsTokenAApproval || approveUSDCSuccess) && (!needsTokenBApproval || approveSTBSuccess);

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between max-w-7xl mx-auto">
            <Link href="/issuer" className="flex items-center gap-2 text-gray-600 hover:text-gray-900">
              <ArrowLeft className="w-5 h-5" />
              <span className="text-sm">Back to Issuer</span>
            </Link>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-600 rounded-lg flex items-center justify-center">
                <Droplet className="w-6 h-6 text-white" />
              </div>
              <div>
                <span className="text-2xl font-bold text-gray-900">STB</span>
                <span className="text-lg text-gray-600 ml-2">Pool Manager</span>
              </div>
            </div>
            <WalletConnectButton />
          </div>
        </header>
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-6">
          <h1 className="text-3xl font-bold tracking-tight">Pool Manager</h1>
          <p className="text-muted-foreground">Connect your wallet to manage Uniswap V3 liquidity</p>
          <WalletConnectButton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageGuide
        title="Pool Manager"
        description="Manage Uniswap V3 liquidity pools and positions."
        features={[
          "Add / remove liquidity",
          "View pool price and fees",
          "Manage liquidity position NFTs",
        ]}
        notes={[
          "Providing liquidity carries impermanent loss risk",
          "Redeem staked positions before removing liquidity",
        ]}
      />
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <Link href="/issuer" className="flex items-center gap-2 text-gray-600 hover:text-gray-900">
            <ArrowLeft className="w-5 h-5" />
            <span className="text-sm">Back to Issuer</span>
          </Link>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-lg flex items-center justify-center">
              <Droplet className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="text-2xl font-bold text-gray-900">STB</span>
              <span className="text-lg text-gray-600 ml-2">Pool Manager</span>
            </div>
          </div>
          <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 border border-gray-200 rounded-full">
            <div className="w-6 h-6 rounded-full bg-gradient-to-br from-orange-400 via-pink-600 to-purple-600" />
            <span className="text-sm font-medium text-gray-700">
              {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Not Connected'}
            </span>
          </div>
          <WalletConnectButton />
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-8">

      {/* Network Warning */}
      {!isSepolia && (
        <Card className="mb-6 border-amber-200 bg-amber-100">
          <CardContent className="flex items-start gap-3 pt-4">
            <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            <div className="text-sm text-amber-800">
              <strong>Pool management requires Sepolia testnet.</strong> Uniswap V3 contracts are only deployed on Sepolia.
              Please switch your wallet to Sepolia network in MetaMask.
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pool Stats */}
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-blue-600" />
            <CardTitle className="text-lg font-semibold">Pool Statistics</CardTitle>
          </div>
          <CardDescription>
            <div className="flex items-center gap-2 flex-wrap mt-2">
              <span>Pair:</span>
              <select
                value={tokenAAddr}
                onChange={(e) => setTokenAAddr(e.target.value)}
                className="rounded border border-gray-300 px-2 py-1 text-xs bg-white"
              >
                <option value="">Select...</option>
                {tokenOptions.map((t) => (
                  <option key={t.address} value={t.address}>{t.symbol}</option>
                ))}
              </select>
              <span>/</span>
              <select
                value={tokenBAddr}
                onChange={(e) => setTokenBAddr(e.target.value)}
                className="rounded border border-gray-300 px-2 py-1 text-xs bg-white"
              >
                <option value="">Select...</option>
                {tokenOptions.map((t) => (
                  <option key={t.address} value={t.address}>{t.symbol}</option>
                ))}
              </select>
              <span className="ml-2">({selectedFee / 10000}% fee)</span>
              {!poolExists && hasPair && <span className="text-amber-600">— Not created yet</span>}
              {poolExists && <span className="text-green-600">— Active</span>}
              {!hasPair && <span className="text-muted-foreground">— Select both tokens</span>}
            </div>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!poolExists ? (
            <div className="text-sm py-4 text-center border rounded bg-gray-50 space-y-3">
              <div className="text-muted-foreground">
                <AlertCircle className="w-4 h-4 inline mr-1" />
                Pool does not exist yet. Create it first, then add liquidity.
              </div>
              <Button
                size="sm"
                onClick={handleCreatePool}
                disabled={!isSepolia || createPoolPending || createPoolConfirming}
              >
                {createPoolPending || createPoolConfirming ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Creating Pool...</>
                ) : (
                  `Create ${token0Info?.symbol || '?'}/${token1Info?.symbol || '?'} Pool`
                )}
              </Button>
            </div>
          ) : (
          <>
            <p className="text-xs text-muted-foreground pb-2 border-b mb-2">
              Uniswap V3 allows only one pool per token pair + fee tier. To create a new pool, select a different fee tier above.
            </p>
          <div className="grid grid-cols-3 md:grid-cols-6 gap-3 text-sm">
            <div>
              <span className="text-muted-foreground text-xs">Fee Tier</span>
              <p className="font-mono font-semibold text-xs">{selectedFee / 10000}%</p>
            </div>
            <div>
              <span className="text-muted-foreground text-xs">Liquidity</span>
              <p className="font-mono font-semibold text-xs">{poolLiquidity ? formatShort(Number(poolLiquidity)) : '--'}</p>
            </div>
            <div>
              <span className="text-muted-foreground text-xs">{token0Info?.symbol || 'Token0'} in Pool</span>
              <p className="font-mono font-semibold text-xs">{poolToken0Balance !== undefined && token0Info ? formatShort(Number(formatUnits(poolToken0Balance as bigint, token0Info.decimals))) : '--'}</p>
            </div>
            <div>
              <span className="text-muted-foreground text-xs">{token1Info?.symbol || 'Token1'} in Pool</span>
              <p className="font-mono font-semibold text-xs">{poolToken1Balance !== undefined && token1Info ? formatShort(Number(formatUnits(poolToken1Balance as bigint, token1Info.decimals))) : '--'}</p>
            </div>
            <div>
              <span className="text-muted-foreground text-xs">Current Tick</span>
              <p className="font-mono font-semibold text-xs">{slot0Data ? currentTick : '--'}</p>
            </div>
            <div>
              <span className="text-muted-foreground text-xs">{token1Info?.symbol || '?'}/{token0Info?.symbol || '?'} Price</span>
              <p className="font-mono font-semibold text-xs">{currentPrice}</p>
            </div>
          </div>
          </>
          )}
          <div className="mt-3 text-xs text-muted-foreground font-mono break-all">
            Pool: {poolAddress}
          </div>
        </CardContent>
      </Card>

      {/* Add / Remove Liquidity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Add Liquidity */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Coins className="w-5 h-5 text-green-600" />
              <CardTitle className="text-lg font-semibold">Add Liquidity</CardTitle>
            </div>
            <CardDescription>
              Provide concentrated liquidity to the {token0Info?.symbol}/{token1Info?.symbol} pool
              {poolExists && <span className="ml-2 font-mono font-medium">· Price: {currentPrice}</span>}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{tokenA?.symbol || 'Token A'} Amount</label>
              <Input type="number" placeholder="0.0" value={amountUSDC} onChange={(e) => setAmountUSDC(e.target.value)} min="0" step="any" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{tokenB?.symbol || 'Token B'} Amount</label>
              <Input type="number" placeholder="0.0" value={amountSTB} onChange={(e) => setAmountSTB(e.target.value)} min="0" step="any" />
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Fee Tier</label>
              <div className="flex gap-2 flex-wrap">
                {[
                  { fee: 500, label: '0.05%' },
                  { fee: 3000, label: '0.3%' },
                  { fee: 10000, label: '1%' },
                ].map((opt) => (
                  <Badge key={opt.fee} variant={selectedFee === opt.fee ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setSelectedFee(opt.fee)}>
                    {opt.label}
                  </Badge>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Price Range</label>
              <div className="flex gap-2 flex-wrap">
                {[
                  { key: 'full', label: 'Full Range' },
                  { key: 'narrow', label: `Narrow (±${tickSpacing * 10})` },
                  { key: 'wide', label: `Wide (±${tickSpacing * 100})` },
                  { key: 'custom', label: 'Custom' },
                ].map((opt) => (
                  <Badge key={opt.key} variant={rangePreset === opt.key ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setRangePreset(opt.key)}>
                    {opt.label}
                  </Badge>
                ))}
              </div>
            </div>

            {rangePreset === 'custom' && (
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-xs text-muted-foreground mb-1 block">Tick Lower</label>
                  <Input type="number" value={customTickLower} onChange={(e) => setCustomTickLower(e.target.value)} />
                </div>
                <div className="flex-1">
                  <label className="text-xs text-muted-foreground mb-1 block">Tick Upper</label>
                  <Input type="number" value={customTickUpper} onChange={(e) => setCustomTickUpper(e.target.value)} />
                </div>
              </div>
            )}

            <div className="text-xs text-muted-foreground font-mono">
              Tick: [{tickLower}, {tickUpper}]
              {poolExists && (
                <span className="ml-2">
                  Price: [{tickLower <= MIN_TICK + tickSpacing ? '0' : (Math.pow(1.0001, tickLower) / 1e12).toFixed(6)}, {tickUpper >= MAX_TICK - tickSpacing ? '∞' : (Math.pow(1.0001, tickUpper) / 1e12).toFixed(6)}]
                </span>
              )}
            </div>

            {(needsTokenAApproval || needsTokenBApproval) && (
              <div className="flex gap-2">
                {needsTokenAApproval && (
                  <Button size="sm" onClick={handleApproveUSDC} disabled={approveUSDCPending || approveUSDCConfirming}>
                    {approveUSDCPending || approveUSDCConfirming ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Approving...</> : `Approve ${tokenA?.symbol || ''}`}
                  </Button>
                )}
                {needsTokenBApproval && (
                  <Button size="sm" onClick={handleApproveSTB} disabled={approveSTBPending || approveSTBConfirming}>
                    {approveSTBPending || approveSTBConfirming ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Approving...</> : `Approve ${tokenB?.symbol || ''}`}
                  </Button>
                )}
              </div>
            )}

            <Button
              className="w-full" size="sm"
              onClick={handleAddLiquidity}
              disabled={!isSepolia || !poolExists || (parsedTokenA === 0n && parsedTokenB === 0n) || addLiqTxPending || !approvalsReady}
            >
              {addLiqPending || addLiqConfirming ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Adding...</> : 'Add Liquidity'}
            </Button>

            {/* Contextual hint */}
            {!isSepolia && (
              <p className="text-xs text-amber-600 text-center">Switch to Sepolia network to add liquidity</p>
            )}
            {isSepolia && !poolExists && (
              <p className="text-xs text-amber-600 text-center">Create the pool first using the button above</p>
            )}
            {isSepolia && poolExists && parsedTokenA === 0n && parsedTokenB === 0n && (
              <p className="text-xs text-muted-foreground text-center">Enter {tokenA?.symbol} and/or {tokenB?.symbol} amounts above</p>
            )}
            {isSepolia && poolExists && !(parsedTokenA === 0n && parsedTokenB === 0n) && !approvalsReady && !addLiqTxPending && (
              <p className="text-xs text-amber-600 text-center">Approve token spending above first</p>
            )}

            {addLiqSuccess && (
              <div className="flex items-center gap-2 text-sm text-green-600">
                <CheckCircle2 className="w-4 h-4" /> Liquidity added!
              </div>
            )}
          </CardContent>
        </Card>

        {/* Remove Liquidity */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ArrowDown className="w-5 h-5 text-red-600" />
              <CardTitle className="text-lg font-semibold">Remove Liquidity</CardTitle>
            </div>
            <CardDescription>
              Remove liquidity and collect fees from your position
              {activePositions.length > 0 && (
                <span className="ml-2 text-green-700 font-medium">
                  ({activePositions.length} active position{activePositions.length > 1 ? 's' : ''})
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {activePositions.length > 0 && activePosition ? (
              <>
                {/* Pagination controls */}
                <div className="flex items-center justify-between">
                  <button
                    className="px-2 py-1 text-xs rounded border hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed"
                    onClick={() => { const next = Math.max(0, activeIndex - 1); setActiveIndex(next); setSelectedTokenId(activePositions[next].tokenId); }}
                    disabled={activeIndex === 0}
                  >
                    ◀ Prev
                  </button>
                  <Badge variant="default" className="text-xs">
                    #{activePosition.tokenId.toString()} ({activePosition.fee / 10000}%)
                  </Badge>
                  <button
                    className="px-2 py-1 text-xs rounded border hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed"
                    onClick={() => { const next = Math.min(activePositions.length - 1, activeIndex + 1); setActiveIndex(next); setSelectedTokenId(activePositions[next].tokenId); }}
                    disabled={activeIndex >= activePositions.length - 1}
                  >
                    Next ▶
                  </button>
                </div>
                <div className="text-center text-xs text-muted-foreground">
                  {activeIndex + 1} / {activePositions.length}
                </div>

                {/* Position details */}
                {(() => {
                  const pos = activePosition.position;
                  const posLiquidity = pos[7];
                  const posTickLower = pos[5];
                  const posTickUpper = pos[6];
                  const tokensOwed0 = pos[10];
                  const tokensOwed1 = pos[11];
                  return (
                    <div className="rounded border p-3 space-y-2 text-sm">
                      <div className="flex items-center justify-between border-b pb-2 mb-1">
                        <span className="text-muted-foreground text-xs">Current {token1Info?.symbol}/{token0Info?.symbol} Price</span>
                        <span className="font-mono font-semibold text-sm">{currentPrice}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div><span className="text-muted-foreground">Liquidity:</span> {posLiquidity?.toLocaleString() || '0'}</div>
                        <div><span className="text-muted-foreground">Tick Range:</span> [{posTickLower}, {posTickUpper}]</div>
                        <div><span className="text-muted-foreground">Price Range:</span>
                          {posTickLower <= MIN_TICK + tickSpacing ? '0' : (Math.pow(1.0001, posTickLower) / 1e12).toFixed(6)}
                          {' - '}
                          {posTickUpper >= MAX_TICK - tickSpacing ? '∞' : (Math.pow(1.0001, posTickUpper) / 1e12).toFixed(6)}
                        </div>
                        <div />
                        <div><span className="text-muted-foreground">Unclaimed {token0Info?.symbol}:</span> {formatUnits(tokensOwed0 || 0n, token0Info?.decimals || 18)}</div>
                        <div><span className="text-muted-foreground">Unclaimed {token1Info?.symbol}:</span> {formatUnits(tokensOwed1 || 0n, token1Info?.decimals || 18)}</div>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={handleDecreaseLiquidity} disabled={posLiquidity === 0n || decreaseLiqPending || decreaseLiqConfirming}>
                          {decreaseLiqPending || decreaseLiqConfirming ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Removing...</> : 'Remove Liquidity'}
                        </Button>
                        <Button size="sm" variant="outline" onClick={handleCollectFees} disabled={(tokensOwed0 === 0n && tokensOwed1 === 0n) || collectPending || collectConfirming}>
                          {collectPending || collectConfirming ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Collecting...</> : 'Collect Fees'}
                        </Button>
                      </div>
                      {posLiquidity === 0n && (tokensOwed0 > 0n || tokensOwed1 > 0n) && (
                        <p className="text-xs text-amber-600">Liquidity already removed — click Collect Fees to claim tokens</p>
                      )}
                    </div>
                  );
                })()}
              </>
            ) : (
              <div className="text-center text-sm text-muted-foreground py-6">
                {stbUsdcPositions.length > 0
                  ? 'All positions for this pair have been fully withdrawn.'
                  : 'No positions for this pair yet.'}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* History — closed positions */}
      {closedPositions.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-gray-400" />
              <CardTitle className="text-lg font-semibold">Position History</CardTitle>
            </div>
            <CardDescription>
              {closedPositions.length} fully withdrawn position{closedPositions.length > 1 ? 's' : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {closedPositions.map(({ tokenId, position: pos, fee }) => {
                const posTickLower = pos[5];
                const posTickUpper = pos[6];
                return (
                  <div key={tokenId.toString()} className="rounded border p-3 text-sm flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <Badge variant="secondary" className="font-mono text-xs">#{tokenId.toString()}</Badge>
                      <span className="text-muted-foreground text-xs">Fee: {fee / 10000}%</span>
                      <span className="text-muted-foreground text-xs">
                        Tick: [{posTickLower}, {posTickUpper}]
                      </span>
                    </div>
                    <Badge variant="outline" className="text-xs text-green-600 border-green-300">
                      <CheckCircle2 className="w-3 h-3 mr-1" /> Closed
                    </Badge>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
    </div>
  );
}
