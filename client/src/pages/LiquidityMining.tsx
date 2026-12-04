import { useState, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt, usePublicClient } from 'wagmi';
import { formatEther } from 'viem';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import WalletConnectButton from '@/components/WalletConnectButton';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import { getContracts, LIQUIDITY_MINING_ABI, DID_REGISTRY_ABI, UNISWAP_V3_POSITION_MANAGER_ABI } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { useTxErrorToast } from '@/hooks/useTxErrorToast';
import {
  Sprout, Wallet, TrendingUp, RefreshCw, ArrowDownCircle,
  ArrowUpCircle, Gift, Activity, Droplet, CheckCircle2
} from 'lucide-react';
import { toast } from 'sonner';

// V3 Position data returned from PositionManager
interface V3Position {
  tokenId: bigint;
  token0: string;
  token1: string;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  tokensOwed0: bigint;
  tokensOwed1: bigint;
}

export default function LiquidityMining() {
  const { address, isConnected } = useAccount();
  const contracts = getContracts();
  const publicClient = usePublicClient();

  // Tab
  const [tab, setTab] = useState('stake');

  // V3 positions owned by user (fetched from PositionManager)
  const [userPositions, setUserPositions] = useState<V3Position[]>([]);
  const [isScanning, setIsScanning] = useState(false);

  // Selected position to stake
  const [selectedTokenId, setSelectedTokenId] = useState<string>('');

  // Gas: setApprovalForAll
  const { writeContract: setApprovalForAll, data: approvalHash, error: approvalWriteError } = useWriteContract();
  const { isLoading: isApproving, isSuccess: isApprovalSuccess, error: approvalReceiptError } = useWaitForTransactionReceipt({ hash: approvalHash });

  // Stake
  const { writeContract: stakeNFT, data: stakeHash, error: stakeWriteError } = useWriteContract();
  const { isLoading: isStakingTx, isSuccess: isStakeSuccess, error: stakeReceiptError } = useWaitForTransactionReceipt({ hash: stakeHash });

  // Withdraw
  const { writeContract: withdrawNFT, data: withdrawHash, error: withdrawWriteError } = useWriteContract();
  const { isLoading: isWithdrawingTx, isSuccess: isWithdrawSuccess, error: withdrawReceiptError } = useWaitForTransactionReceipt({ hash: withdrawHash });

  // Claim
  const { writeContract: claimReward, data: claimHash, error: claimWriteError } = useWriteContract();
  const { isLoading: isClaimingTx, isSuccess: isClaimSuccess, error: claimReceiptError } = useWaitForTransactionReceipt({ hash: claimHash });

  useTxErrorToast(approvalWriteError, approvalReceiptError, 'Set Approval');
  useTxErrorToast(stakeWriteError, stakeReceiptError, 'Stake');
  useTxErrorToast(withdrawWriteError, withdrawReceiptError, 'Withdraw');
  useTxErrorToast(claimWriteError, claimReceiptError, 'Claim Rewards');

  // ───── Read mining contract ─────

  const { data: poolInfo, refetch: refetchPoolInfo } = useReadContract({
    address: contracts.LiquidityMining,
    abi: LIQUIDITY_MINING_ABI,
    functionName: 'getPoolInfo',
    query: { enabled: true },
  });

  const { data: pendingReward, refetch: refetchPendingReward } = useReadContract({
    address: contracts.LiquidityMining,
    abi: LIQUIDITY_MINING_ABI,
    functionName: 'pendingReward',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { data: stakedTokenIds, refetch: refetchStakedTokenIds } = useReadContract({
    address: contracts.LiquidityMining,
    abi: LIQUIDITY_MINING_ABI,
    functionName: 'getUserTokenIds',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { data: userTotalLiquidity, refetch: refetchUserTotalLiquidity } = useReadContract({
    address: contracts.LiquidityMining,
    abi: LIQUIDITY_MINING_ABI,
    functionName: 'userTotalLiquidity',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { data: didLevel } = useReadContract({
    address: contracts.DIDRegistry as `0x${string}`,
    abi: DID_REGISTRY_ABI,
    functionName: 'getDIDLevel',
    args: address ? [address] : undefined,
  });

  const { data: didRewardMultiplier } = useReadContract({
    address: contracts.LiquidityMining,
    abi: LIQUIDITY_MINING_ABI,
    functionName: 'getUserRewardMultiplier',
    args: address ? [address] : undefined,
  });

  // Auto-refetch after tx
  useEffect(() => { if (isStakeSuccess) { toast.success('Staked!'); refetchAll(); } }, [isStakeSuccess]);
  useEffect(() => { if (isWithdrawSuccess) { toast.success('Withdrawn!'); refetchAll(); } }, [isWithdrawSuccess]);
  useEffect(() => { if (isClaimSuccess) { toast.success('Rewards claimed!'); refetchAll(); } }, [isClaimSuccess]);
  useEffect(() => { if (isApprovalSuccess) { toast.success('Approval set!'); } }, [isApprovalSuccess]);

  const refetchAll = () => {
    refetchPoolInfo();
    refetchPendingReward();
    refetchStakedTokenIds();
    refetchUserTotalLiquidity();
  };

  // ───── Scan user V3 positions ─────

  const scanPositions = async () => {
    if (!address || !publicClient) return;
    setIsScanning(true);
    try {
      // Read pool filter from mining contract
      const poolToken0 = poolInfo && (poolInfo as any)[4];
      const poolToken1 = poolInfo && (poolInfo as any)[5];
      const poolFee = poolInfo && (poolInfo as any)[6];

      if (!poolToken0) { toast.error('Pool not configured on mining contract'); setIsScanning(false); return; }

      // Scan token IDs from startId upwards (up to 200)
      const posMgr = contracts.UniswapPositionManager as `0x${string}`;
      const positions: V3Position[] = [];

      for (let tokenId = 1; tokenId <= 200; tokenId++) {
        try {
          const owner = await publicClient.readContract({
            address: posMgr, abi: UNISWAP_V3_POSITION_MANAGER_ABI,
            functionName: 'ownerOf', args: [BigInt(tokenId)],
          });
          if ((owner as string).toLowerCase() !== address.toLowerCase()) continue;

          // Check if it matches the target pool
          const pos = await publicClient.readContract({
            address: posMgr, abi: UNISWAP_V3_POSITION_MANAGER_ABI,
            functionName: 'positions', args: [BigInt(tokenId)],
          }) as any;

          const t0 = (pos[2] as string).toLowerCase();
          const t1 = (pos[3] as string).toLowerCase();
          const fee = Number(pos[4]);

          if (t0 === (poolToken0 as string).toLowerCase() && t1 === (poolToken1 as string).toLowerCase() && fee === Number(poolFee)) {
            // Also check not already staked
            positions.push({
              tokenId: BigInt(tokenId),
              token0: pos[2] as string,
              token1: pos[3] as string,
              fee,
              tickLower: Number(pos[5]),
              tickUpper: Number(pos[6]),
              liquidity: pos[7] as bigint,
              tokensOwed0: pos[10] as bigint,
              tokensOwed1: pos[11] as bigint,
            });
          }
        } catch {
          // Position doesn't exist — skip
        }
      }
      setUserPositions(positions);
      if (positions.length === 0) toast.info('No matching V3 positions found in this wallet');
    } catch (e: any) {
      toast.error('Failed to scan positions');
    } finally {
      setIsScanning(false);
    }
  };

  // ───── Actions ─────

  const handleApprove = async () => {
    if (!address) return;
    try {
      setApprovalForAll({
        address: contracts.UniswapPositionManager as `0x${string}`,
        abi: UNISWAP_V3_POSITION_MANAGER_ABI,
        functionName: 'setApprovalForAll',
        args: [contracts.LiquidityMining as `0x${string}`, true],
      });
    } catch { toast.error('Approve failed'); }
  };

  const handleStake = async () => {
    if (!selectedTokenId) { toast.error('Select a position first'); return; }
    try {
      stakeNFT({
        address: contracts.LiquidityMining,
        abi: LIQUIDITY_MINING_ABI,
        functionName: 'stake',
        args: [BigInt(selectedTokenId)],
      });
    } catch { toast.error('Stake failed'); }
  };

  const handleWithdraw = async (tokenId: bigint) => {
    try {
      withdrawNFT({
        address: contracts.LiquidityMining,
        abi: LIQUIDITY_MINING_ABI,
        functionName: 'withdraw',
        args: [tokenId],
      });
    } catch { toast.error('Withdraw failed'); }
  };

  const handleClaim = async () => {
    try {
      claimReward({
        address: contracts.LiquidityMining,
        abi: LIQUIDITY_MINING_ABI,
        functionName: 'claimReward',
      });
    } catch { toast.error('Claim failed'); }
  };

  // ───── Computed ─────

  const totalLiqStaked = poolInfo ? (poolInfo as any)[0] : BigInt(0);
  const rewardPerBlock = poolInfo ? (poolInfo as any)[1] : BigInt(0);
  const poolToken0Addr = poolInfo ? (poolInfo as any)[4] : '';
  const poolToken1Addr = poolInfo ? (poolInfo as any)[5] : '';
  const poolFeeNum = poolInfo ? Number((poolInfo as any)[6]) : 0;

  const stakedIds = (stakedTokenIds as bigint[]) || [];
  const multiplier = didRewardMultiplier ? Number(didRewardMultiplier) : 100;

  const pendingAmount = pendingReward ? Number(formatEther(pendingReward as bigint)) : 0;

  if (!isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Card className="w-full max-w-md text-center shadow-lg">
          <CardHeader><CardTitle>Connect Wallet</CardTitle></CardHeader>
          <CardContent><WalletConnectButton /></CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageGuide
        title="Liquidity Mining"
        description="Stake Uniswap V3 liquidity position NFTs to earn GOV rewards."
        features={[
          "Provide Uniswap V3 liquidity to get an NFT position",
          "Stake the position NFT in the mining pool",
          "Claim GOV rewards",
          "View staking and reward statistics",
        ]}
        notes={[
          "You need a Uniswap V3 position NFT first",
          "Claim rewards before redeeming your position",
        ]}
      />
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-6xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-green-600 rounded-lg flex items-center justify-center">
              <Sprout className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="text-2xl font-bold text-gray-900">STB</span>
              <p className="text-xs text-gray-500">Liquidity Mining</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <ScrollableNav items={getNavItems('/liquidity-mining')} />
            <div className="flex items-center gap-2 px-4 py-2 bg-amber-100 border border-amber-200 rounded-full">
              <div className="w-6 h-6 rounded-full bg-amber-100 flex items-center justify-center">
                <div className="w-3 h-3 rounded-full border-2 border-amber-600" />
              </div>
              <p className="text-sm font-medium text-gray-700">{address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Not Connected'}</p>
            </div>
            <WalletConnectButton />
          </div>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Liquidity Mining</h1>
            <p className="text-sm text-gray-500 mt-1">
              Stake Uniswap V3 {poolToken0Addr?.slice(0,6)}/{poolToken1Addr?.slice(0,6)} ({poolFeeNum / 10000}%) positions to earn GOV
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => { refetchAll(); scanPositions(); }}>
            <RefreshCw className="w-4 h-4 mr-1" /> Refresh
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card><CardContent className="p-4 text-center overflow-hidden">
            <p className="text-xs text-gray-500">Total Liquidity Staked</p>
            <p className="text-lg font-bold break-all">{Number(totalLiqStaked).toLocaleString()}</p>
          </CardContent></Card>
          <Card><CardContent className="p-4 text-center">
            <p className="text-xs text-gray-500">Reward / Block</p>
            <p className="text-lg font-bold">{Number(formatEther(rewardPerBlock as bigint)).toFixed(2)} GOV</p>
          </CardContent></Card>
          <Card><CardContent className="p-4 text-center">
            <p className="text-xs text-gray-500">Your Staked Positions</p>
            <p className="text-lg font-bold">{stakedIds.length}</p>
          </CardContent></Card>
          <Card><CardContent className="p-4 text-center">
            <p className="text-xs text-gray-500">DID Reward Boost</p>
            <p className="text-lg font-bold text-purple-600">{(multiplier / 100).toFixed(1)}x</p>
          </CardContent></Card>
        </div>

        {/* Pending rewards */}
        {pendingAmount > 0 && (
          <div className="bg-amber-100 border border-amber-200 rounded-lg p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gift className="w-5 h-5 text-amber-600" />
              <span className="font-medium text-amber-800">Pending Rewards: {pendingAmount.toFixed(4)} GOV</span>
            </div>
            <Button onClick={handleClaim} disabled={isClaimingTx} size="sm" className="bg-amber-600 hover:bg-amber-600">
              {isClaimingTx ? 'Claiming...' : 'Claim'}
            </Button>
          </div>
        )}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid grid-cols-3">
            <TabsTrigger value="stake">Stake</TabsTrigger>
            <TabsTrigger value="unstake">Unstake</TabsTrigger>
            <TabsTrigger value="rewards">Reward Info</TabsTrigger>
          </TabsList>

          {/* ──── Stake Tab ──── */}
          <TabsContent value="stake" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Stake V3 Position</CardTitle>
                <CardDescription>Select a Uniswap V3 position to stake for GOV rewards</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Scan button */}
                <Button onClick={scanPositions} disabled={isScanning} variant="outline" className="w-full">
                  <Droplet className="w-4 h-4 mr-2" />
                  {isScanning ? 'Scanning...' : 'Scan My V3 Positions'}
                </Button>

                {/* Position list */}
                {userPositions.length > 0 ? (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {userPositions.map(p => {
                      const staked = stakedIds.some((id: bigint) => id === p.tokenId);
                      return (
                        <div key={p.tokenId.toString()} className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                          selectedTokenId === p.tokenId.toString() ? 'border-purple-400 bg-purple-100' :
                          staked ? 'border-gray-200 bg-gray-50 opacity-50' : 'border-gray-200 hover:border-purple-200'
                        }`} onClick={() => !staked && setSelectedTokenId(p.tokenId.toString())}>
                          <div className="flex justify-between items-center">
                            <div>
                              <p className="font-medium text-sm">Token #{p.tokenId.toString()}</p>
                              <p className="text-xs text-gray-500">
                                Liquidity: {p.liquidity.toString()} | Fee: {p.fee / 10000}%
                              </p>
                            </div>
                            {staked ? (
                              <Badge className="bg-green-100 text-green-700">Already Staked</Badge>
                            ) : (
                              selectedTokenId === p.tokenId.toString() && <CheckCircle2 className="w-5 h-5 text-purple-600" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400 text-center py-4">
                    Click "Scan My V3 Positions" to find eligible positions
                  </p>
                )}

                {/* Approve + Stake */}
                {userPositions.length > 0 && (
                  <>
                    <Button onClick={handleApprove} disabled={isApproving} variant="outline" className="w-full">
                      {isApproving ? 'Approving...' : '1. Approve NFT Transfer'}
                    </Button>
                    <Button
                      onClick={handleStake} disabled={isStakingTx || !selectedTokenId}
                      className="w-full bg-purple-600 hover:bg-purple-700"
                    >
                      {isStakingTx ? 'Staking...' : selectedTokenId ? `2. Stake Token #${selectedTokenId}` : '2. Select a position above'}
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ──── Unstake Tab ──── */}
          <TabsContent value="unstake" className="space-y-4">
            {stakedIds.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-gray-500">No staked positions</CardContent></Card>
            ) : (
              <div className="space-y-3">
                {stakedIds.map((id: bigint) => (
                  <Card key={id.toString()}>
                    <CardContent className="p-4 flex items-center justify-between">
                      <div>
                        <p className="font-medium">Token #{id.toString()}</p>
                        <p className="text-xs text-gray-500">Staked & earning GOV rewards</p>
                      </div>
                      <Button
                        variant="outline" size="sm"
                        onClick={() => handleWithdraw(id)}
                        disabled={isWithdrawingTx}
                        className="border-red-300 text-red-600 hover:bg-red-100"
                      >
                        <ArrowUpCircle className="w-4 h-4 mr-1" />
                        {isWithdrawingTx ? 'Withdrawing...' : 'Unstake'}
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          {/* ──── Reward Info Tab ──── */}
          <TabsContent value="rewards" className="space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-lg">Reward Parameters</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between gap-3"><span className="text-gray-500 shrink-0">Your Staked Liquidity</span><span className="font-medium break-all text-right">{userTotalLiquidity ? Number(userTotalLiquidity).toLocaleString() : '0'}</span></div>
                <div className="flex justify-between gap-3"><span className="text-gray-500 shrink-0">Total Staked Liquidity</span><span className="font-medium break-all text-right">{Number(totalLiqStaked).toLocaleString()}</span></div>
                <div className="flex justify-between"><span className="text-gray-500">Reward per Block</span><span className="font-medium">{Number(formatEther(rewardPerBlock as bigint)).toFixed(2)} GOV</span></div>
                <div className="flex justify-between"><span className="text-gray-500">Your Share</span><span className="font-medium">
                  {totalLiqStaked && userTotalLiquidity ? ((Number(userTotalLiquidity) / Number(totalLiqStaked)) * 100).toFixed(4) : '0'}%
                </span></div>
                <div className="flex justify-between"><span className="text-gray-500">DID Level</span><span className="font-medium">{didLevel ? Number(didLevel).toString() : 'N/A'}</span></div>
                <div className="flex justify-between"><span className="text-gray-500">DID Reward Boost</span><span className="font-medium text-purple-600">{(multiplier / 100).toFixed(1)}x</span></div>
                <div className="flex justify-between"><span className="text-gray-500">Total Rewards Paid</span><span className="font-medium">{pendingAmount.toFixed(4)} GOV (pending)</span></div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
