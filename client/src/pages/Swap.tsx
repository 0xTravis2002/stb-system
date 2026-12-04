import { useState, useCallback, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useBalance, useWaitForTransactionReceipt } from 'wagmi';
import { parseEther, parseUnits, formatEther, formatUnits } from 'viem';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import WalletConnectButton from '@/components/WalletConnectButton';
import PageGuide from '@/components/PageGuide';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { getContracts, SWAP_ROUTER_ABI, ERC20_ABI, UNISWAP_V3_FACTORY_ABI, UNISWAP_V3_FACTORY } from '@/lib/contracts';
import { useCollaterals } from '@/hooks/useCollaterals';
import { ArrowDownUp, AlertCircle, Loader2, CheckCircle2, ArrowRight, ArrowLeft, Droplet } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'wouter';

interface TokenInfo {
  symbol: string;
  address: `0x${string}`;
  decimals: number;
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as `0x${string}`;

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function Swap() {
  const { address, isConnected } = useAccount();
  const chainContracts = getContracts();

  // Token selection
  const [tokenIn, setTokenIn] = useState<string>('ETH');
  const [tokenOut, setTokenOut] = useState<string>('STB');
  const [amountIn, setAmountIn] = useState<string>('');
  const [slippage, setSlippage] = useState<string>('0.5');

  // Token definitions — dynamic from collaterals + STB + GOV + ETH
  const { collateralInfo } = useCollaterals();
  const tokens: Record<string, TokenInfo> = {
    ETH: { symbol: 'ETH', address: ZERO_ADDRESS, decimals: 18 },
  };
  // Add all collaterals
  for (const [addr, info] of Object.entries(collateralInfo)) {
    tokens[info.symbol] = { symbol: info.symbol, address: addr as `0x${string}`, decimals: info.decimals };
  }
  // Add STB and GOV
  const stbContract = (chainContracts.STB || ZERO_ADDRESS) as `0x${string}`;
  const govContract = ((chainContracts as any).GOV || ZERO_ADDRESS) as `0x${string}`;
  if (stbContract && stbContract !== ZERO_ADDRESS) tokens['STB'] = { symbol: 'STB', address: stbContract, decimals: 18 };
  if (govContract && govContract !== ZERO_ADDRESS) tokens['GOV'] = { symbol: 'GOV', address: govContract, decimals: 18 };

  const tokenInInfo = tokens[tokenIn];
  const tokenOutInfo = tokens[tokenOut];
  const swapRouterAddress = (chainContracts.SwapRouter || ZERO_ADDRESS) as `0x${string}`;

  // Pool selection — fee tier for Uniswap V3
  const [poolFee, setPoolFee] = useState(3000); // 0.3% default
  const feeTiers = [500, 3000, 10000];

  // Derive token0/token1 by address ordering for selected pair
  const tokenInAddr = tokenInInfo?.address || ZERO_ADDRESS;
  const tokenOutAddr = tokenOutInfo?.address || ZERO_ADDRESS;
  const uToken0 = tokenInAddr.toLowerCase() < tokenOutAddr.toLowerCase() ? tokenInAddr : tokenOutAddr;
  const uToken1 = tokenInAddr.toLowerCase() < tokenOutAddr.toLowerCase() ? tokenOutAddr : tokenInAddr;

  // Read actual Uniswap V3 pool address from Factory
  const { data: uniswapPoolAddr } = useReadContract({
    address: UNISWAP_V3_FACTORY as `0x${string}`,
    abi: UNISWAP_V3_FACTORY_ABI,
    functionName: 'getPool',
    args: [uToken0, uToken1, poolFee],
    query: { enabled: tokenIn !== tokenOut && uToken0 !== ZERO_ADDRESS && uToken1 !== ZERO_ADDRESS },
  });

  // Use factory-derived pool address
  const resolvedPoolAddress = (
    (uniswapPoolAddr && uniswapPoolAddr !== '0x0000000000000000000000000000000000000000')
      ? uniswapPoolAddr
      : ZERO_ADDRESS
  ) as `0x${string}`;

  const poolExists = !!(uniswapPoolAddr && uniswapPoolAddr !== '0x0000000000000000000000000000000000000000');

  // Wallet balance for selected input token
  const { data: walletBalance } = useBalance({
    address,
    token: tokenInInfo?.address !== ZERO_ADDRESS ? tokenInInfo?.address : undefined,
  });

  const getWalletBalance = (): string => {
    if (!walletBalance) return '0';
    return tokenInInfo?.decimals === 18
      ? formatEther(walletBalance.value)
      : formatUnits(walletBalance.value, tokenInInfo?.decimals || 18);
  };

  // Pool balance for "You Receive" — how much the pool can pay out
  const { data: poolTokenBalance } = useReadContract({
    address: tokenOutInfo.address as `0x${string}`,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [resolvedPoolAddress],
    query: { enabled: !!resolvedPoolAddress && resolvedPoolAddress !== ZERO_ADDRESS && !!tokenOutInfo.address && tokenOutInfo.address !== ZERO_ADDRESS },
  });

  const getPoolBalance = (): string => {
    if (tokenOutInfo.address === ZERO_ADDRESS) return '--';
    if (!poolTokenBalance) return '...';
    return tokenOutInfo.decimals === 18
      ? formatEther(poolTokenBalance)
      : formatUnits(poolTokenBalance, tokenOutInfo.decimals);
  };

  // Parse input amount
  const parsedAmountIn = (() => {
    if (!amountIn || isNaN(Number(amountIn)) || Number(amountIn) <= 0) return BigInt(0);
    try {
      return tokenInInfo.decimals === 18
        ? parseEther(amountIn)
        : parseUnits(amountIn, tokenInInfo.decimals);
    } catch {
      return BigInt(0);
    }
  })();

  // Real-time quote (debounced)
  const debouncedAmount = useDebounce(parsedAmountIn.toString(), 500);

  const debouncedAmountBigInt = BigInt(debouncedAmount || '0');

  // Read pool input balance for constant-product pricing
  const { data: poolInputBal } = useReadContract({
    address: tokenInInfo.address as `0x${string}`,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [resolvedPoolAddress],
    query: { enabled: !!resolvedPoolAddress && resolvedPoolAddress !== ZERO_ADDRESS && !!tokenInInfo.address && tokenInInfo.address !== ZERO_ADDRESS && tokenIn !== 'ETH' },
  });

  // Accurate quote: constant-product math (Uniswap V3 full-range ≈ V2 math)
  // amountOut = amountIn * (1 - fee) * reserveOut / (reserveIn + amountIn)
  const cpQuote = (() => {
    if (debouncedAmountBigInt === 0n) return BigInt(0);
    if (!poolInputBal || !poolTokenBalance) return BigInt(0);
    const FEE = BigInt(poolFee);
    const FEE_DENOM = 1000000n;
    const amtWithFee = debouncedAmountBigInt * (FEE_DENOM - FEE) / FEE_DENOM;
    return (amtWithFee * poolTokenBalance) / (poolInputBal + debouncedAmountBigInt);
  })();

  // Router getQuote as fallback (for ETH pairs or when pool data unavailable)
  const { data: quoteData, isLoading: quoteLoading } = useReadContract({
    address: swapRouterAddress as `0x${string}`,
    abi: SWAP_ROUTER_ABI,
    functionName: 'getQuote',
    args: [tokenInInfo.address, tokenOutInfo.address, debouncedAmountBigInt],
    query: {
      enabled:
        !!swapRouterAddress &&
        debouncedAmountBigInt > 0n &&
        tokenIn !== tokenOut &&
        cpQuote === 0n,
    },
  });

  // Prefer accurate constant-product quote; fall back to router getQuote
  const quoteAmountOut = cpQuote > 0n ? cpQuote : ((quoteData as [bigint, bigint] | undefined)?.[0] ?? BigInt(0));

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);

  // Slippage calculation
  const slippageBps = Math.floor(Number(slippage) * 100);
  const amountOutMin = quoteAmountOut
    ? (quoteAmountOut * BigInt(10000 - slippageBps)) / BigInt(10000)
    : BigInt(0);

  // ---- Approve (for ERC20 input) ----
  const { writeContract: approveToken, data: approveHash, isPending: approvePending, error: approveError } = useWriteContract();
  const { isLoading: approveConfirming, isSuccess: approveSuccess, error: approveReceiptError } = useWaitForTransactionReceipt({
    hash: approveHash,
  });

  const needsApproval = tokenInInfo.address !== ZERO_ADDRESS && parsedAmountIn > 0n;

  const handleApprove = useCallback(() => {
    if (!needsApproval || !swapRouterAddress) return;
    approveToken({
      address: tokenInInfo.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [swapRouterAddress, parsedAmountIn],
    });
  }, [needsApproval, swapRouterAddress, tokenInInfo.address, parsedAmountIn, approveToken]);

  // ---- Swap ----
  const { writeContract: executeSwap, data: swapHash, isPending: swapPending, error: swapError } = useWriteContract();
  const { isLoading: swapConfirming, isSuccess: swapSuccess, error: swapReceiptError } = useWaitForTransactionReceipt({
    hash: swapHash,
  });

  // Error handling via wagmi hook state
  useEffect(() => {
    if (approveError) {
      toast.error((approveError as any)?.shortMessage || (approveError as any)?.message || 'Approve transaction failed');
    }
  }, [approveError]);

  useEffect(() => {
    if (approveReceiptError) {
      toast.error((approveReceiptError as any)?.shortMessage || (approveReceiptError as any)?.message || 'Approve transaction reverted');
    }
  }, [approveReceiptError]);

  useEffect(() => {
    if (swapError) {
      toast.error((swapError as any)?.shortMessage || (swapError as any)?.message || 'Swap transaction failed');
    }
  }, [swapError]);

  useEffect(() => {
    if (swapReceiptError) {
      toast.error((swapReceiptError as any)?.shortMessage || (swapReceiptError as any)?.message || 'Swap transaction reverted');
    }
  }, [swapReceiptError]);

  // ----- Verify Pool on SwapRouter -----
  const { writeContractAsync: verifyPool, data: verifyHash, isPending: verifyPending, error: verifyError } = useWriteContract();
  const { isLoading: verifyConfirming, isSuccess: verifySuccess } = useWaitForTransactionReceipt({ hash: verifyHash });

  useEffect(() => { if (verifyError) toast.error((verifyError as any)?.shortMessage || (verifyError as any)?.message); }, [verifyError]);
  useEffect(() => { if (verifySuccess) toast.success('Pool verified on SwapRouter!'); }, [verifySuccess]);

  const handleVerifyPool = useCallback(async () => {
    try {
      await verifyPool({
        address: swapRouterAddress,
        abi: SWAP_ROUTER_ABI,
        functionName: 'verifyPool',
        args: [uToken0, uToken1, poolFee],
      });
    } catch (e: any) {
      toast.error(e?.shortMessage || e?.message || 'Failed to verify pool');
    }
  }, [swapRouterAddress, uToken0, uToken1, poolFee, verifyPool]);

  const handleSwap = useCallback(() => {
    if (!swapRouterAddress || parsedAmountIn === 0n) return;
    const isEthIn = tokenInInfo.address === ZERO_ADDRESS;
    executeSwap({
      address: swapRouterAddress as `0x${string}`,
      abi: SWAP_ROUTER_ABI,
      functionName: 'swapExactTokensForTokens',
      args: [tokenInInfo.address, tokenOutInfo.address, parsedAmountIn, amountOutMin, deadline],
      value: isEthIn ? parsedAmountIn : BigInt(0),
    });
  }, [swapRouterAddress, tokenInInfo, tokenOutInfo, parsedAmountIn, amountOutMin, deadline, executeSwap]);

  const isTxPending = approvePending || approveConfirming || swapPending || swapConfirming;
  const txComplete = swapSuccess;

  // Swap direction
  const switchTokens = () => {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setAmountIn('');
  };

  // Format quote output
  const formattedQuote = quoteAmountOut > 0n
    ? (tokenOutInfo.decimals === 18
        ? formatEther(quoteAmountOut)
        : formatUnits(quoteAmountOut, tokenOutInfo.decimals))
    : '--';

  const formattedMinOut = amountOutMin > 0n
    ? (tokenOutInfo.decimals === 18
        ? formatEther(amountOutMin)
        : formatUnits(amountOutMin, tokenOutInfo.decimals))
    : '--';

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between max-w-7xl mx-auto">
            <Link href="/holder" className="flex items-center gap-2 text-gray-600 hover:text-gray-900">
              <ArrowLeft className="w-5 h-5" />
              <span className="text-sm">Back to Holder</span>
            </Link>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-cyan-600 rounded-lg flex items-center justify-center">
                <ArrowDownUp className="w-6 h-6 text-white" />
              </div>
              <div>
                <span className="text-2xl font-bold text-gray-900">STB</span>
                <span className="text-lg text-gray-600 ml-2">Swap</span>
              </div>
            </div>
            <WalletConnectButton />
          </div>
        </header>
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-6">
          <h1 className="text-3xl font-bold tracking-tight">Swap</h1>
          <p className="text-muted-foreground">Connect your wallet to exchange tokens</p>
          <WalletConnectButton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageGuide
        title="Swap"
        description="Exchange ETH, USDC, and STB through Uniswap V3."
        features={[
          "Choose a token pair and enter an amount",
          "Review the quote, path and fee",
          "Execute the swap",
        ]}
        notes={[
          "Swaps have slippage — mind the price impact on large trades",
          "Approve the token before trading",
        ]}
      />
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <Link href="/holder" className="flex items-center gap-2 text-gray-600 hover:text-gray-900">
            <ArrowLeft className="w-5 h-5" />
            <span className="text-sm">Back to Holder</span>
          </Link>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-cyan-600 rounded-lg flex items-center justify-center">
              <ArrowDownUp className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="text-2xl font-bold text-gray-900">STB</span>
              <span className="text-lg text-gray-600 ml-2">Swap</span>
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

      {!swapRouterAddress && (
        <Card className="mb-6 border-amber-200 bg-amber-100">
          <CardContent className="flex items-start gap-3 pt-4">
            <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            <div className="text-sm text-amber-800">
              SwapRouter contract not deployed on this network. Run the Sepolia deployment first.
            </div>
          </CardContent>
        </Card>
      )}

      {txComplete && (
        <Card className="mb-6 border-green-200 bg-green-100">
          <CardContent className="flex items-start gap-3 pt-4">
            <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
            <div className="text-sm text-green-800">
              <strong>Swap successful!</strong>{' '}
              {swapHash && (
                <a
                  href={`https://sepolia.etherscan.io/tx/${swapHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  View on Etherscan
                </a>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="mb-8">
        <CardContent className="pt-6 space-y-4">
          {/* ---- Pool Selection ---- */}
          {tokenIn !== tokenOut && tokenInInfo && tokenOutInfo && (
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <Droplet className="w-4 h-4 text-blue-600" />
                  <span className="text-sm font-medium">Pool</span>
                </div>
                <div className="flex items-center gap-2">
                  {feeTiers.map((fee) => (
                    <Badge
                      key={fee}
                      variant={poolFee === fee ? 'default' : 'outline'}
                      className="cursor-pointer text-xs"
                      onClick={() => setPoolFee(fee)}
                    >
                      {fee / 10000}%
                    </Badge>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className={poolExists ? 'text-green-600' : 'text-amber-600'}>
                    {poolExists ? 'Pool exists' : 'No pool yet'}
                  </span>
                  {swapRouterAddress && poolExists && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-6 px-2"
                      onClick={handleVerifyPool}
                      disabled={verifyPending || verifyConfirming}
                    >
                      {verifyPending || verifyConfirming ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : verifySuccess ? (
                        <CheckCircle2 className="w-3 h-3 text-green-600" />
                      ) : (
                        'Verify'
                      )}
                    </Button>
                  )}
                </div>
              </div>
              {!poolExists && (
                <p className="text-xs text-amber-600 mt-2">
                  No {tokenIn}/{tokenOut} pool at {poolFee / 10000}% fee.{' '}
                  <Link href="/pool-manager" className="underline">Create in Pool Manager</Link>
                </p>
              )}
            </div>
          )}

          {/* ---- You Pay ---- */}
          <div className="rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">You Pay</span>
              <span className="text-xs text-muted-foreground">
                Wallet: {Number(getWalletBalance()).toFixed(4)} {tokenIn}
              </span>
            </div>
            <div className="flex gap-3">
              <Select value={tokenIn} onValueChange={setTokenIn}>
                <SelectTrigger className="w-28 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.keys(tokens).map((t) => (
                    <SelectItem key={t} value={t} disabled={t === tokenOut}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="number"
                placeholder="0.0"
                value={amountIn}
                onChange={(e) => setAmountIn(e.target.value)}
                className="text-lg font-mono"
                min="0"
                step="any"
              />
            </div>
          </div>

          {/* ---- Switch Direction ---- */}
          <div className="flex justify-center">
            <Button
              variant="ghost"
              size="icon"
              onClick={switchTokens}
              className="rounded-full h-10 w-10"
            >
              <ArrowDownUp className="w-5 h-5" />
            </Button>
          </div>

          {/* ---- You Receive ---- */}
          <div className="rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">You Receive</span>
              <span className="text-xs text-muted-foreground">
                Pool: {getPoolBalance()} {tokenOut}
              </span>
            </div>
            <div className="flex gap-3">
              <Select value={tokenOut} onValueChange={setTokenOut}>
                <SelectTrigger className="w-28 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.keys(tokens).map((t) => (
                    <SelectItem key={t} value={t} disabled={t === tokenIn}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex-1 flex items-center text-lg font-mono">
                {quoteLoading && parsedAmountIn > 0n ? (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" /> Fetching quote...
                  </span>
                ) : (
                  <span>{formattedQuote}</span>
                )}
              </div>
            </div>
          </div>

          {/* ---- Slippage Setting ---- */}
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Slippage Tolerance</span>
            <div className="flex items-center gap-2">
              {['0.1', '0.5', '1.0'].map((s) => (
                <Badge
                  key={s}
                  variant={slippage === s ? 'default' : 'outline'}
                  className="cursor-pointer"
                  onClick={() => setSlippage(s)}
                >
                  {s}%
                </Badge>
              ))}
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  value={slippage}
                  onChange={(e) => setSlippage(e.target.value)}
                  className="w-16 h-7 text-xs text-center"
                  min="0.1"
                  max="50"
                  step="0.1"
                />
                <span className="text-muted-foreground">%</span>
              </div>
            </div>
          </div>

          {/* ---- Swap Details ---- */}
          {parsedAmountIn > 0n && (
            <div className="rounded-lg border p-3 space-y-1 text-xs text-muted-foreground">
              <div className="flex justify-between">
                <span>Expected Output</span>
                <span>{formattedQuote} {tokenOut}</span>
              </div>
              <div className="flex justify-between">
                <span>Minimum Received</span>
                <span>{formattedMinOut} {tokenOut}</span>
              </div>
              <div className="flex justify-between">
                <span>Pool Fee</span>
                <span>{poolFee / 10000}% (Uniswap V3)</span>
              </div>
            </div>
          )}

          {/* ---- Action Button ---- */}
          {needsApproval && !approveSuccess ? (
            <Button
              className="w-full"
              size="lg"
              onClick={handleApprove}
              disabled={!swapRouterAddress || parsedAmountIn === 0n || isTxPending}
            >
              {approvePending || approveConfirming ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Approving {tokenIn}...
                </span>
              ) : (
                <span>Approve {tokenIn}</span>
              )}
            </Button>
          ) : (
            <Button
              className="w-full"
              size="lg"
              onClick={handleSwap}
              disabled={
                !swapRouterAddress ||
                parsedAmountIn === 0n ||
                isTxPending ||
                tokenIn === tokenOut
              }
            >
              {swapPending || swapConfirming ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Swapping...
                </span>
              ) : tokenIn === tokenOut ? (
                <span>Select different tokens</span>
              ) : parsedAmountIn === 0n ? (
                <span>Enter an amount</span>
              ) : Number(amountIn) > Number(getWalletBalance()) ? (
                <span>Insufficient {tokenIn} balance</span>
              ) : (
                <span className="flex items-center gap-2">
                  Swap <ArrowRight className="w-4 h-4" />
                </span>
              )}
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
    </div>
  );
}
