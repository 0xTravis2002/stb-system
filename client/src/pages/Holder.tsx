import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt, usePublicClient } from 'wagmi';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import WalletConnectButton from '@/components/WalletConnectButton';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Shield, HelpCircle, ArrowRight, Clock, RefreshCw, Droplet, Plus, Gift, CheckCircle, ArrowDownUp, Coins, ShieldAlert } from 'lucide-react';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'wouter';
import { getContracts, ERC20_ABI, PROTOCOL_ENGINE_ABI, PRICE_ORACLE_ABI, COLLATERAL_VAULT_ABI, GOV_AIRDROP_ABI, DID_REGISTRY_ABI } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { formatEther, formatUnits, parseEther, parseUnits, isAddress } from 'viem';
import { toast } from 'sonner';
import { useCollaterals } from '@/hooks/useCollaterals';
import { useTxErrorToast } from '@/hooks/useTxErrorToast';
import { useDropdownClose } from '@/hooks/useDropdownClose';

import TokenIcon from '@/components/TokenIcon';
import { ZERO_ADDRESS, ETH_PLACEHOLDER_ADDRESS } from '@/lib/constants';
import { formatTokenAmount, formatBalance } from '@/lib/format';

// Mini sparkline chart component
function SparklineChart({ color, trend, data }: { color: string; trend?: 'up' | 'down' | 'stable'; data?: number[] }) {
  // Default paths for backward compatibility
  const defaultPaths = {
    up: 'M0,20 L5,18 L10,15 L15,16 L20,12 L25,14 L30,10 L35,8 L40,5',
    down: 'M0,5 L5,8 L10,10 L15,12 L20,15 L25,14 L30,18 L35,16 L40,20',
    stable: 'M0,12 L5,14 L10,10 L15,13 L20,11 L25,15 L30,12 L35,14 L40,11',
  };
  
  // If data is provided, generate path from data points
  let pathD = defaultPaths.up;
  if (data && data.length > 1) {
    // Normalize data to fit within 5-20 range (SVG Y coordinates, inverted)
    const max = Math.max(...data);
    const min = Math.min(...data);
    const range = max - min || 1; // avoid division by zero
    const points = data.map((value, index) => {
      const x = (index / (data.length - 1)) * 40; // X from 0 to 40
      const normalized = (value - min) / range;
      // Invert Y so higher values appear higher (SVG Y=0 at top)
      const y = 20 - (normalized * 15); // Scale to 5-20 range
      return `${x},${y}`;
    });
    pathD = `M${points.join(' L')}`;
  } else if (trend) {
    // Use default trend-based paths
    pathD = defaultPaths[trend];
  }
  
  return (
    <svg width="60" height="25" viewBox="0 0 40 25" className="ml-auto">
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatPrice(value: unknown): string {
  if (value == null) return '—';
  const price = Number(formatUnits(value as bigint, 8));
  if (price === 0) return '0.00';
  if (price >= 1) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return price.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

export default function Holder() {
  const { address, isConnected } = useAccount();
  const chainContracts = getContracts();
  const publicClient = usePublicClient();
  const [mintAmount, setMintAmount] = useState('');
  const [redeemAmount, setRedeemAmount] = useState('');
  const [mintCollateral, setMintCollateral] = useState<`0x${string}` | ''>('');
  const [redeemAsset, setRedeemAsset] = useState<`0x${string}` | ''>('');
  const [viewingToken, setViewingToken] = useState<string | null>(null);
  const [transferAmount, setTransferAmount] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [govDistributeAddress, setGovDistributeAddress] = useState('');
  const [govDistributeAmount, setGovDistributeAmount] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isMintingProcess, setIsMintingProcess] = useState(false);
  const [isRedeemingProcess, setIsRedeemingProcess] = useState(false);
  const [showImportDropdown, setShowImportDropdown] = useState(false);
  const importDropdownRef = useDropdownClose(() => setShowImportDropdown(false));
  const [stbChartData, setStbChartData] = useState<number[]>([]);
  const [govChartData, setGovChartData] = useState<number[]>([]);
  const [usdcChartData, setUsdcChartData] = useState<number[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [selectedTokenFilter, setSelectedTokenFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const [collateralPage, setCollateralPage] = useState(0);
  const collateralsPerPage = 3;
  const [airdropInfo, setAirdropInfo] = useState<{ amount: bigint; claimed: boolean; eligible: boolean } | null>(null);
  const [isClaimingAirdrop, setIsClaimingAirdrop] = useState(false);
  const { supportedCollaterals, collateralInfo, isLoading: isLoadingCollateral } = useCollaterals();
  const [collateralBalances, setCollateralBalances] = useState<Record<`0x${string}`, bigint | null>>({});
  const [collateralPrices, setCollateralPrices] = useState<Record<`0x${string}`, bigint | null>>({});
  const [stalePrices, setStalePrices] = useState<Record<`0x${string}`, boolean>>({});

  // Initialize chart data with simulated values
  useEffect(() => {
    // Generate initial data points
    const generateData = (base: number, volatility: number, count: number) => {
      const data: number[] = [];
      for (let i = 0; i < count; i++) {
        const random = base + (Math.random() - 0.5) * volatility;
        data.push(random);
      }
      return data;
    };

    setStbChartData(generateData(1.0, 0.05, 10));
    setGovChartData(generateData(0.01, 0.002, 10));
    setUsdcChartData(generateData(1.0, 0.01, 10));

    // Update data periodically
    const interval = setInterval(() => {
      setStbChartData(prev => {
        const newValue = 1.0 + (Math.random() - 0.5) * 0.05;
        return [...prev.slice(1), newValue];
      });
      setGovChartData(prev => {
        const newValue = 0.01 + (Math.random() - 0.5) * 0.002;
        return [...prev.slice(1), newValue];
      });
      setUsdcChartData(prev => {
        const newValue = 1.0 + (Math.random() - 0.5) * 0.01;
        return [...prev.slice(1), newValue];
      });
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  // Initialize default selections when supportedCollaterals change
  useEffect(() => {
    if (supportedCollaterals.length > 0) {
      setMintCollateral(supportedCollaterals[0]);
      setRedeemAsset(supportedCollaterals[0]);
    }
  }, [supportedCollaterals]);

  // Fetch balances and prices for each supported collateral
  useEffect(() => {
    const fetchData = async () => {
      if (!publicClient || supportedCollaterals.length === 0 || !address) return;

      const balances: Record<`0x${string}`, bigint | null> = {};
      const prices: Record<`0x${string}`, bigint | null> = {};
      const staleFlags: Record<`0x${string}`, boolean> = {};

      for (const collateral of supportedCollaterals) {
        const info = collateralInfo[collateral];
        if (!info) continue;

        try {
          // Get user balance
          if (info.isNative) {
            balances[collateral] = await publicClient.getBalance({
              address: address as `0x${string}`,
            });
          } else {
            balances[collateral] = await publicClient.readContract({
              address: collateral,
              abi: ERC20_ABI,
              functionName: 'balanceOf',
              args: [address],
            }) as bigint;
          }

          // Get price
          try {
            prices[collateral] = await publicClient.readContract({
              address: chainContracts.ChainlinkPriceOracle,
              abi: PRICE_ORACLE_ABI,
              functionName: 'getPrice',
              args: [collateral],
            }) as bigint;
            staleFlags[collateral] = false;
          } catch (error) {
            console.error('Error fetching price:', error);
            const msg = error instanceof Error ? error.message : String(error);
            if (msg.toLowerCase().includes('stale')) {
              staleFlags[collateral] = true;
            }
          }
        } catch (error) {
          console.error('Error fetching data:', error);
        }
      }

      setCollateralBalances(balances);
      setCollateralPrices(prices);
      setStalePrices(staleFlags);
    };

    fetchData();
  }, [publicClient, supportedCollaterals, collateralInfo, address]);

  // Query transaction history
  const fetchTransactionHistory = async () => {
    if (!address || !publicClient) return;

    setIsLoadingHistory(true);
    try {
      const currentBlock = await publicClient.getBlockNumber();
      const allTransactions: any[] = [];
      // Build token contracts dynamically: STB, GOV, and all supported collaterals
      const tokenContracts = [
        { name: 'STB', address: chainContracts.STB, decimals: 18 },
        { name: 'GOV', address: chainContracts.GOV, decimals: 18 },
        ...supportedCollaterals.map(c => ({
          name: collateralInfo[c]?.symbol || c.slice(0, 6),
          address: c,
          decimals: collateralInfo[c]?.decimals || 18,
        })),
      ];

      for (const token of tokenContracts) {
        try {
          const logs = await publicClient.getLogs({
            address: token.address as `0x${string}`,
            event: {
              type: 'event',
              name: 'Transfer',
              inputs: [
                { type: 'address', name: 'from', indexed: true },
                { type: 'address', name: 'to', indexed: true },
                { type: 'uint256', name: 'value', indexed: false },
              ],
            },
            args: {
              from: address as `0x${string}`,
            },
            fromBlock: currentBlock - BigInt(1_000),
            toBlock: 'latest',
          });

          for (const log of logs) {
            allTransactions.push({
              type: 'Send',
              token: token.name,
              to: log.args.to,
              amount: formatUnits(log.args.value || BigInt(0), token.decimals),
              txHash: log.transactionHash,
              blockNumber: log.blockNumber,
              timestamp: log.blockNumber,
            });
          }

          const incomingLogs = await publicClient.getLogs({
            address: token.address as `0x${string}`,
            event: {
              type: 'event',
              name: 'Transfer',
              inputs: [
                { type: 'address', name: 'from', indexed: true },
                { type: 'address', name: 'to', indexed: true },
                { type: 'uint256', name: 'value', indexed: false },
              ],
            },
            args: {
              to: address as `0x${string}`,
            },
            fromBlock: currentBlock - BigInt(1_000),
            toBlock: 'latest',
          });

          for (const log of incomingLogs) {
            allTransactions.push({
              type: 'Receive',
              token: token.name,
              from: log.args.from,
              amount: formatUnits(log.args.value || BigInt(0), token.decimals),
              txHash: log.transactionHash,
              blockNumber: log.blockNumber,
              timestamp: log.blockNumber,
            });
          }
        } catch {
          // RPC rate limits or archive restrictions — expected on free tiers, skip silently
        }
      }

      allTransactions.sort((a, b) => Number(b.blockNumber) - Number(a.blockNumber));
      setTransactions(allTransactions.slice(0, 50));
    } catch {
      // Expected on free RPC tiers — no archive data, rate limits
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (isConnected && address) {
      fetchTransactionHistory();
    }
  }, [isConnected, address]);

  // Read STB balance
  const { data: stbBalance, refetch: refetchSTBBalance } = useReadContract({
    address: chainContracts.STB,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  // Read STB debt (max redeemable)
  const { data: stbDebtAmount } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'userDebt',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  // Read GOV balance
  const { data: govBalance, refetch: refetchGOVBalance } = useReadContract({
    address: chainContracts.GOV,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  // Read collateral ratio
  const { data: collateralRatio } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'collateralRatio',
  });

  // Read GOV portion
  const { data: govPortion } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'govPortion',
  });

  // Write contract hooks
  const { data: claimAirdropTxHash, writeContract: writeClaimAirdrop, error: claimAirdropError } = useWriteContract();
  const { isSuccess: isAirdropClaimed, error: claimAirdropReceiptError } = useWaitForTransactionReceipt({
    hash: claimAirdropTxHash,
  });

  // Fetch airdrop info
  useEffect(() => {
    const fetchAirdropInfo = async () => {
      if (!address || !publicClient || String(chainContracts.GOVAirdrop).startsWith('0x0000')) return;

      try {
        const info = await publicClient.readContract({
          address: chainContracts.GOVAirdrop,
          abi: GOV_AIRDROP_ABI,
          functionName: 'getAirdropInfo',
          args: [address],
        }) as [bigint, boolean, boolean];

        setAirdropInfo({
          amount: info[0],
          claimed: info[1],
          eligible: info[2],
        });
      } catch (error) {
        console.error('Error fetching airdrop info:', error);
        setAirdropInfo(null);
      }
    };

    fetchAirdropInfo();
  }, [address, publicClient, isAirdropClaimed]);

  // Show success toast and refresh balance when airdrop is claimed
  useEffect(() => {
    if (isAirdropClaimed) {
      toast.success('Airdrop claimed successfully!');
      refetchGOVBalance();
    }
  }, [isAirdropClaimed]);

  // Read quota ratio
  const { data: quotaRatio } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'quotaRatio',
  });

  // Read minting fee
  const { data: mintingFee } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'mintingFee',
  });

  // Read redemption fee
  const { data: redemptionFee } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'redemptionFee',
  });

  // Read user's DID level
  const { data: didLevel } = useReadContract({
    address: chainContracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'getDIDLevel',
    args: address ? [address] : undefined,
  });

  // Read if user has registered DID
  const { data: isDIDRegistered } = useReadContract({
    address: chainContracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'isDIDRegistered',
    args: address ? [address] : undefined,
  });

  // Read effective collateral ratio based on DID level
  const { data: effectiveCollateralRatio } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'getEffectiveCollateralRatio',
    args: address ? [address] : undefined,
  });

  // Read DID quota multiplier
  const { data: didQuotaMultiplier } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'getDIDQuotaMultiplier',
    args: address ? [address] : undefined,
  });

  // Safe parse that returns undefined on invalid input (no throw)
  const mintStbAmountWei = (() => {
    if (!mintAmount || !mintCollateral || !address) return undefined;
    try { return parseEther(mintAmount); } catch { return undefined; }
  })();

  // Calculate amounts for minting (with user DID adjustment)
  const { data: mintAmounts, isLoading: mintCalcLoading, isError: mintCalcError } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'calculateMintAmountsForUser',
    args: mintStbAmountWei !== undefined ? [address as `0x${string}`, mintCollateral as `0x${string}`, mintStbAmountWei] : undefined,
    query: { enabled: mintStbAmountWei !== undefined, retry: 1, staleTime: 0 },
  });

  // ETH price from oracle (for reference)
  const { data: ethPrice } = useReadContract({
    address: chainContracts.ChainlinkPriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: 'getPrice',
    args: [ZERO_ADDRESS], // Use zero address for ETH in PriceOracle
  });

  // STB and GOV prices from oracle (for the token price panel)
  const { data: stbPriceData, error: stbPriceError } = useReadContract({
    address: chainContracts.ChainlinkPriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: 'getPrice',
    args: [chainContracts.STB],
  });

  const { data: govPriceData, error: govPriceError } = useReadContract({
    address: chainContracts.ChainlinkPriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: 'getPrice',
    args: [chainContracts.GOV],
  });

  // Calculate amounts for redeeming (with user DID adjustment)
  const redeemStbAmountWei = (() => {
    if (!redeemAmount || !redeemAsset || !address) return undefined;
    try { return parseEther(redeemAmount); } catch { return undefined; }
  })();

  const { data: redeemAmounts } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'calculateRedeemAmountsForUser',
    args: redeemStbAmountWei !== undefined ? [address as `0x${string}`, redeemAsset as `0x${string}`, redeemStbAmountWei] : undefined,
    query: { enabled: redeemStbAmountWei !== undefined, retry: 1, staleTime: 0 },
  });

  // Get user's collateral balance for the selected asset
  const { data: userCollateralBalance } = useReadContract({
    address: chainContracts.CollateralVault,
    abi: COLLATERAL_VAULT_ABI,
    functionName: 'getUserCollateralBalance',
    args: address && redeemAsset ? [
      address,
      redeemAsset
    ] : undefined,
    query: { enabled: !!address && !!redeemAsset },
  });

  // Write contract hooks
  const { writeContract: mintSTB, data: mintHash, error: mintError } = useWriteContract();
  const { writeContract: redeemSTB, data: redeemHash, error: redeemError } = useWriteContract();
  const { writeContract: approveUSDC, error: approveUSDCError } = useWriteContract();
  const { writeContract: approveGOV, error: approveGOVError } = useWriteContract();
  const { writeContract: approveSTB, error: approveSTBError } = useWriteContract();
  const { writeContract: transferSTB, data: transferHash, error: transferError } = useWriteContract();
  const { writeContract: approveToken, error: approveTokenError } = useWriteContract();
  const { writeContract: transferToken, error: transferTokenError } = useWriteContract();
  const { writeContract: transferGOV, data: transferGovHash } = useWriteContract();

  // Wait for transaction receipts
  const { isLoading: isMinting, isSuccess: isMintSuccess, error: mintReceiptError } = useWaitForTransactionReceipt({ hash: mintHash });
  const { isLoading: isRedeeming, isSuccess: isRedeemSuccess, error: redeemReceiptError } = useWaitForTransactionReceipt({ hash: redeemHash });
  const { isLoading: isTransferring, isSuccess: isTransferSuccess, error: transferReceiptError } = useWaitForTransactionReceipt({ hash: transferHash });
  const { isLoading: isTransferringGov } = useWaitForTransactionReceipt({ hash: transferGovHash });

  useTxErrorToast(mintError, mintReceiptError, 'Mint STB');
  useTxErrorToast(redeemError, redeemReceiptError, 'Redeem STB');
  useTxErrorToast(transferError, transferReceiptError, 'Transfer STB');
  useTxErrorToast(approveUSDCError, null, 'Approve USDC');
  useTxErrorToast(approveGOVError, null, 'Approve GOV');
  useTxErrorToast(approveSTBError, null, 'Approve STB');
  useTxErrorToast(approveTokenError, null, 'Approve Token');
  useTxErrorToast(transferTokenError, null, 'Transfer Token');
  useTxErrorToast(claimAirdropError, claimAirdropReceiptError, 'Claim Airdrop');

  // Refresh balances after mint/redeem/transfer success
  useEffect(() => {
    if (isMintSuccess) {
      refetchSTBBalance();
      refetchGOVBalance();
      fetchTransactionHistory();
    }
  }, [isMintSuccess]);

  useEffect(() => {
    if (isRedeemSuccess) {
      refetchSTBBalance();
      refetchGOVBalance();
      fetchTransactionHistory();
    }
  }, [isRedeemSuccess]);

  useEffect(() => {
    if (isTransferSuccess) {
      refetchSTBBalance();
      fetchTransactionHistory();
    }
  }, [isTransferSuccess]);

  const handleMint = async () => {
    if (!mintAmount || !address || isMintingProcess || !mintCollateral) return;
    if (isNaN(Number(mintAmount)) || Number(mintAmount) <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    if (mintAmount.includes('.') && mintAmount.split('.')[1].length > 18) {
      toast.error('Maximum 18 decimal places');
      return;
    }

    setIsMintingProcess(true);
    try {
      const stbAmount = parseEther(mintAmount);
      const info = collateralInfo[mintCollateral!];
      const isNative = info?.isNative ?? false;
      const symbol = info?.symbol ?? 'token';
      const decimals = info?.decimals ?? 18;

      // Always query contract directly for accurate amounts — never use fallback
      let requiredCollateral: bigint;
      let requiredGov: bigint;

      if (mintAmounts) {
        requiredCollateral = (mintAmounts as [bigint, bigint])[0];
        requiredGov = (mintAmounts as [bigint, bigint])[1];
      } else {
        // Hook result not yet available — call contract directly
        const [c, g] = await publicClient!.readContract({
          address: chainContracts.ProtocolEngine,
          abi: PROTOCOL_ENGINE_ABI,
          functionName: 'calculateMintAmountsForUser',
          args: [address, isNative ? ZERO_ADDRESS : mintCollateral, stbAmount],
        }) as [bigint, bigint];
        requiredCollateral = c;
        requiredGov = g;
      }

      // First approve tokens if needed (for ERC20 tokens only)
      if (!isNative) {
        // Check allowance first
        const allowance = await publicClient!.readContract({
          address: mintCollateral,
          abi: ERC20_ABI,
          functionName: 'allowance',
          args: [address, chainContracts.ProtocolEngine],
        });

        // Use max uint256 for approval to avoid repeated approvals
        const maxUint256 = BigInt('0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');

        if (allowance < requiredCollateral) {
          toast.info(`Approving ${symbol}...`);
          await approveUSDC({
            address: mintCollateral,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [chainContracts.ProtocolEngine, maxUint256],
          });
          // Poll until allowance is confirmed on-chain (up to 90s)
          let usdcApproved = false;
          for (let i = 0; i < 45; i++) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            const updated = await publicClient!.readContract({
              address: mintCollateral,
              abi: ERC20_ABI,
              functionName: 'allowance',
              args: [address, chainContracts.ProtocolEngine],
            });
            if (updated >= requiredCollateral) { usdcApproved = true; break; }
          }
          if (!usdcApproved) throw new Error('Approval not confirmed on-chain');
          toast.success(`${symbol} approved`);
        }
      }

      // Approve GOV tokens if needed
      if (requiredGov > 0) {
        // Use max uint256 for approval to avoid repeated approvals
        const maxUint256 = BigInt('0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
        
        const govAllowance = await publicClient!.readContract({
          address: chainContracts.GOV,
          abi: ERC20_ABI,
          functionName: 'allowance',
          args: [address, chainContracts.ProtocolEngine],
        });
        
        if (govAllowance < requiredGov) {
          toast.info('Approving GOV...');
          await approveGOV({
            address: chainContracts.GOV,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [chainContracts.ProtocolEngine, maxUint256],
          });
          // Poll until allowance is confirmed on-chain (up to 90s)
          let govApproved = false;
          for (let i = 0; i < 45; i++) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            const updated = await publicClient!.readContract({
              address: chainContracts.GOV,
              abi: ERC20_ABI,
              functionName: 'allowance',
              args: [address, chainContracts.ProtocolEngine],
            });
            if (updated >= requiredGov) { govApproved = true; break; }
          }
          if (!govApproved) throw new Error('Approval not confirmed on-chain');
          toast.success('GOV approved');
        }
      }

      toast.info('Minting STB...');
      mintSTB({
        address: chainContracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        functionName: 'mintSTB',
        args: [isNative ? ZERO_ADDRESS : mintCollateral, requiredCollateral, stbAmount],
        value: isNative ? requiredCollateral : undefined,
      });
    } catch (error) {
      console.error('Mint error:', error);
      toast.error('Failed to mint STB');
    } finally {
      setIsMintingProcess(false);
    }
  };

  const handleRedeem = async () => {
    if (!redeemAmount || !address || isRedeemingProcess || !redeemAsset) return;
    if (isNaN(Number(redeemAmount)) || Number(redeemAmount) <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    if (redeemAmount.includes('.') && redeemAmount.split('.')[1].length > 18) {
      toast.error('Maximum 18 decimal places');
      return;
    }

    setIsRedeemingProcess(true);
    try {
      const stbAmount = parseEther(redeemAmount);
      const info = collateralInfo[redeemAsset!];
      const isNative = info?.isNative ?? false;
      const symbol = info?.symbol ?? 'token';
      const decimals = info?.decimals ?? 18;

      // Always query contract directly — never use fallback
      let collateralToReturn: bigint;
      let govToReturn: bigint;

      if (redeemAmounts) {
        const [cc, cg] = redeemAmounts as [bigint, bigint];
        collateralToReturn = cc;
        govToReturn = cg;
      } else {
        const [c, g] = await publicClient!.readContract({
          address: chainContracts.ProtocolEngine,
          abi: PROTOCOL_ENGINE_ABI,
          functionName: 'calculateRedeemAmountsForUser',
          args: [address, isNative ? ZERO_ADDRESS : redeemAsset, stbAmount],
        }) as [bigint, bigint];
        collateralToReturn = c;
        govToReturn = g;
      }

      // First approve STB tokens if needed
      const stbAllowance = await publicClient!.readContract({
        address: chainContracts.STB,
        abi: ERC20_ABI,
        functionName: 'allowance',
        args: [address, chainContracts.ProtocolEngine],
      });
      
      // Use max uint256 for STB approval to avoid repeated approvals
      const maxUint256 = BigInt('0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
      
      if (stbAllowance < stbAmount) {
        // Need to approve STB spending
        toast.info('Approving STB...');
        await approveSTB({
          address: chainContracts.STB,
          abi: ERC20_ABI,
          functionName: 'approve',
          args: [chainContracts.ProtocolEngine, maxUint256],
        });
        // Poll until allowance is confirmed on-chain (up to 90s)
        let stbApproved = false;
        for (let i = 0; i < 45; i++) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          const updated = await publicClient!.readContract({
            address: chainContracts.STB,
            abi: ERC20_ABI,
            functionName: 'allowance',
            args: [address, chainContracts.ProtocolEngine],
          });
          if (updated >= stbAmount) { stbApproved = true; break; }
        }
        if (!stbApproved) throw new Error('Approval not confirmed on-chain');
        toast.success('STB approved');
      }

      toast.info('Redeeming STB...');
      redeemSTB({
        address: chainContracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        functionName: 'redeemSTB',
        args: [isNative ? ZERO_ADDRESS : redeemAsset, stbAmount],
        gas: BigInt(500000),
      });
    } catch (error) {
      console.error('Redeem error:', error);
      toast.error('Failed to redeem STB');
    } finally {
      setIsRedeemingProcess(false);
    }
  };


  const handleTransfer = async () => {
    if (!transferAmount || !transferTo || !address) {
      toast.error('Please fill in all fields');
      return;
    }
    if (!isAddress(transferTo)) {
      toast.error('Invalid recipient address');
      return;
    }
    if (isNaN(Number(transferAmount)) || Number(transferAmount) <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    if (transferAmount.includes('.') && transferAmount.split('.')[1].length > 18) {
      toast.error('Maximum 18 decimal places');
      return;
    }

    try {
      // Transfer STB card always uses STB contract
      const tokenContract = chainContracts.STB;
      const amount = parseEther(transferAmount);

      // Direct transfer - no approval needed for ERC20 transfer
      transferSTB({
        address: tokenContract,
        abi: ERC20_ABI,
        functionName: 'transfer',
        args: [transferTo as `0x${string}`, amount],
      });

      toast.success('Transferring STB...');
      setTransferAmount('');
      setTransferTo('');
    } catch (error) {
      console.error('Transfer error:', error);
      toast.error('Failed to transfer STB');
    }
  };

  const handleDistributeGOV = async () => {
    if (!address) {
      toast.error('Please connect your wallet');
      return;
    }
    if (!govDistributeAddress || !govDistributeAmount) {
      toast.error('Please fill in all fields');
      return;
    }

    try {
      const govAmount = parseEther(govDistributeAmount);

      transferGOV({
        address: chainContracts.GOV,
        abi: ERC20_ABI,
        functionName: 'transfer',
        args: [govDistributeAddress as `0x${string}`, govAmount],
      });

      setGovDistributeAddress('');
      setGovDistributeAmount('');
    } catch (error) {
      console.error('GOV distribution error:', error);
      toast.error('Failed to distribute GOV tokens');
    }
  };

  const handleImportToken = async (tokenAddress: string, tokenSymbol: string, tokenDecimals: number) => {
    if (!address) {
      toast.error('Please connect your wallet');
      return;
    }

    setIsImporting(true);
    setShowImportDropdown(false);
    try {
      const provider = (window as any).ethereum;
      if (!provider) {
        toast.error('No wallet provider found');
        setIsImporting(false);
        return;
      }

      const tokenConfig = {
        address: tokenAddress,
        symbol: tokenSymbol,
        decimals: tokenDecimals,
        image: `https://via.placeholder.com/128/3b82f6/ffffff?text=${tokenSymbol}`,
      };

      try {
        await provider.request({
          method: 'wallet_watchAsset',
          params: {
            type: 'ERC20',
            options: tokenConfig,
          },
        });
        toast.success(`${tokenSymbol} token imported successfully`);
      } catch (error) {
        console.error('Import error:', error);
        toast.error(`Failed to import ${tokenSymbol} token`);
      }
    } catch (error) {
      console.error('Import error:', error);
      toast.error('Failed to import token');
    } finally {
      setIsImporting(false);
    }
  };

  const handleRefreshBalances = async () => {
    if (!address) return;

    try {
      await Promise.all([
        refetchSTBBalance(),
        refetchGOVBalance(),
      ]);
      toast.success('Balances refreshed');
    } catch (error) {
      console.error('Refresh error:', error);
      toast.error('Failed to refresh balances');
    }
  };

  const handleClaimAirdrop = async () => {
    if (!address || isClaimingAirdrop) return;

    setIsClaimingAirdrop(true);
    try {
      writeClaimAirdrop({
        address: chainContracts.GOVAirdrop,
        abi: GOV_AIRDROP_ABI,
        functionName: 'claimAirdrop',
      });
      toast.success('Claiming airdrop...');
    } catch (error) {
      console.error('Claim airdrop error:', error);
      toast.error('Failed to claim airdrop');
    } finally {
      setIsClaimingAirdrop(false);
    }
  };

  const stbPriceStale = stbPriceError != null && stbPriceError.message.toLowerCase().includes('stale');
  const govPriceStale = govPriceError != null && govPriceError.message.toLowerCase().includes('stale');

  const fixedBalances = [
    {
      name: 'STB Balance',
      amount: stbBalance ? Number(formatEther(stbBalance as bigint)).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '0.00',
      symbol: 'STB',
      price: formatPrice(stbPriceData),
      isPriceStale: stbPriceStale,
      icon: <TokenIcon symbol="STB" size="lg" />,
      chartColor: '#22c55e',
      trend: 'up' as const,
      borderColor: 'border-emerald-200',
    },
    {
      name: 'GOV Balance',
      amount: govBalance ? Number(formatEther(govBalance as bigint)).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '0.00',
      symbol: 'GOV',
      price: formatPrice(govPriceData),
      isPriceStale: govPriceStale,
      icon: <TokenIcon symbol="GOV" size="lg" />,
      chartColor: '#f97316',
      trend: 'up' as const,
      borderColor: 'border-orange-200',
    },
  ];

  const collateralCards = supportedCollaterals.map((collateral) => {
    const data = collateralInfo[collateral];
    if (!data) return null;
    return {
      name: `${data.symbol} Balance`,
      amount: collateralBalances[collateral] ? formatBalance(collateralBalances[collateral]!, 2, data.decimals) : '0.00',
      symbol: data.symbol,
      price: formatPrice(collateralPrices[collateral]),
      isPriceStale: stalePrices[collateral] === true,
      icon: <TokenIcon symbol={data.symbol} size="lg" />,
      chartColor: data.isNative ? '#2563eb' : '#3b82f6',
      trend: 'stable' as const,
      borderColor: data.isNative ? 'border-blue-300' : 'border-blue-200',
    };
  }).filter((item): item is NonNullable<typeof item> => item !== null);

  const isBelowTargetCR =
    effectiveCollateralRatio !== undefined &&
    collateralRatio !== undefined &&
    Number(effectiveCollateralRatio) < Number(collateralRatio);

  const hasMinted = stbDebtAmount !== undefined && (stbDebtAmount as bigint) > 0n;

  const collateralTotalPages = Math.max(1, Math.ceil(collateralCards.length / collateralsPerPage));
  const paginatedCollaterals = collateralCards.slice(
    collateralPage * collateralsPerPage,
    (collateralPage + 1) * collateralsPerPage
  );

  if (!isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Connect Wallet</CardTitle>
            <CardDescription>
              Please connect your wallet to access the holder dashboard
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WalletConnectButton />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-gray-50">
        <PageGuide
          title="Holder Console"
          description="Your personal dashboard for the STB stablecoin. Track your STB balance, view your collateral, and claim rewards in one place."
          features={[
            "View your STB balance and wallet assets overview",
            "Deposit / withdraw USDC, ETH and other collateral",
            "Claim GOV airdrop and staking rewards",
            "Track earnings and history",
          ]}
          notes={[
            "Deposit enough collateral before minting STB",
            "Claiming rewards costs gas",
            "Low collateral ratio may trigger liquidation — keep sufficient collateral",
          ]}
        />
        {/* Header */}
        <header className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between max-w-6xl mx-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-600 rounded-lg flex items-center justify-center">
                <Shield className="w-6 h-6 text-white" />
              </div>
              <div>
                <span className="text-2xl font-bold text-gray-900">STB</span>
                <p className="text-xs text-gray-500">Stablecoin System</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <ScrollableNav items={getNavItems('/holder')} />
              <div className="flex items-center gap-2 px-4 py-2 bg-amber-100 border border-amber-200 rounded-full">
                <div className="w-6 h-6 rounded-full bg-amber-100 flex items-center justify-center">
                  <div className="w-3 h-3 rounded-full border-2 border-amber-600" />
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-gray-700">{address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Not Connected'}</p>
                  <p className="text-xs text-emerald-600 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 bg-emerald-600 rounded-full" />
                    Connected
                  </p>
                </div>
              </div>
              {address && (
                <>
                  <div className="relative" ref={importDropdownRef}>
                    <Button
                      onClick={() => setShowImportDropdown(!showImportDropdown)}
                      disabled={isImporting}
                      variant="outline"
                      size="sm"
                      className="gap-2 h-8"
                      aria-expanded={showImportDropdown}
                      aria-haspopup="menu"
                    >
                      <Plus className="w-3 h-3" />
                      {isImporting ? 'Importing...' : 'Add Token'}
                    </Button>
                    {showImportDropdown && (
                      <div className="absolute right-0 mt-2 w-48 bg-white border border-gray-200 rounded-lg shadow-lg z-50" role="menu">
                        <div className="py-1">
                          <button
                            onClick={() => handleImportToken(chainContracts.STB, 'STB', 18)}
                            className="w-full px-4 py-2 text-left hover:bg-gray-100 flex items-center gap-2"
                            role="menuitem"
                          >
                            <TokenIcon symbol="STB" size="sm" />
                            <span className="text-sm">Add STB</span>
                          </button>
                          <button
                            onClick={() => handleImportToken(chainContracts.GOV, 'GOV', 18)}
                            className="w-full px-4 py-2 text-left hover:bg-gray-100 flex items-center gap-2"
                          >
                            <TokenIcon symbol="GOV" size="sm" />
                            <span className="text-sm">Add GOV</span>
                          </button>
                          <button
                            onClick={() => handleImportToken(chainContracts.MockUSDC, 'USDC', 6)}
                            className="w-full px-4 py-2 text-left hover:bg-gray-100 flex items-center gap-2"
                          >
                            <TokenIcon symbol="USDC" size="sm" />
                            <span className="text-sm">Add USDC</span>
                          </button>
                          {supportedCollaterals.map((collateral) => {
                            const data = collateralInfo[collateral];
                            if (!data || data.isNative || data.symbol === 'USDC') return null; // Skip ETH and USDC (hardcoded above)
                            return (
                              <button
                                key={collateral}
                                onClick={() => handleImportToken(collateral, data.symbol, data.decimals)}
                                className="w-full px-4 py-2 text-left hover:bg-gray-100 flex items-center gap-2"
                              >
                                <TokenIcon symbol={data.symbol} size="sm" />
                                <span className="text-sm">Add {data.symbol}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-6 py-8 space-y-6">
          {/* Top row: STB + GOV balances (fixed) + system safety panel */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {fixedBalances.map((balance) => (
              <Card key={balance.name} className={`border-2 ${balance.borderColor}`}>
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      {balance.icon}
                      <span className="text-sm font-medium text-gray-600">{balance.name}</span>
                    </div>
                  </div>
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-3xl font-bold text-gray-900 truncate">
                        {balance.amount}{' '}
                        <span className="text-lg font-normal text-gray-500">{balance.symbol}</span>
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        {balance.price !== '—' ? `1 ${balance.symbol} ≈ $${balance.price}` : balance.isPriceStale ? 'Price Stale' : 'Price unavailable'}
                      </p>
                      <button
                        className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 mt-2"
                        onClick={() => setViewingToken(balance.name)}
                      >
                        View Details <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                    <SparklineChart
                      color={balance.chartColor}
                      data={
                        balance.name === 'STB Balance' ? stbChartData : govChartData
                      }
                    />
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* System safety panel */}
            <Card className="border-2 border-red-200">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-red-600" />
                    System Safety
                  </CardTitle>
                  {collateralRatio !== undefined && effectiveCollateralRatio !== undefined && (
                    !hasMinted ? (
                      <Badge className="bg-gray-100 text-gray-600">Not Minted</Badge>
                    ) : isBelowTargetCR ? (
                      <Badge className="bg-amber-100 text-amber-700">Below Target</Badge>
                    ) : (
                      <Badge className="bg-green-100 text-green-700">Healthy</Badge>
                    )
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-1">
                <div className="flex items-center justify-between py-1.5 border-b border-gray-100">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-gray-600">Collateral Ratio</span>
                    <Tooltip>
                      <TooltipTrigger>
                        <HelpCircle className="w-3.5 h-3.5 text-gray-400" />
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Current system collateral ratio</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <span className="text-sm font-semibold text-gray-900">
                    {collateralRatio !== undefined ? `${(Number(collateralRatio) / 100).toFixed(2)}%` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-gray-100">
                  <span className="text-sm text-gray-600">Effective CR (DID)</span>
                  <span className="text-sm font-semibold text-gray-900">
                    {effectiveCollateralRatio !== undefined ? `${(Number(effectiveCollateralRatio) / 100).toFixed(2)}%` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-gray-100">
                  <span className="text-sm text-gray-600">GOV Portion (Algo)</span>
                  <span className="text-sm font-semibold text-gray-900">
                    {govPortion !== undefined ? `${(Number(govPortion) / 100).toFixed(2)}%` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-gray-100">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-gray-600">Minting Fee</span>
                    <Tooltip>
                      <TooltipTrigger>
                        <HelpCircle className="w-3.5 h-3.5 text-gray-400" />
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Fee for minting STB</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <span className="text-sm font-semibold text-gray-900">
                    {mintingFee !== undefined ? `${(Number(mintingFee) / 100).toFixed(2)}%` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-gray-600">Redemption Fee</span>
                    <Tooltip>
                      <TooltipTrigger>
                        <HelpCircle className="w-3.5 h-3.5 text-gray-400" />
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Fee for redeeming STB</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <span className="text-sm font-semibold text-gray-900">
                    {redemptionFee !== undefined ? `${(Number(redemptionFee) / 100).toFixed(2)}%` : '—'}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Collateral balances (paginated, inside a larger frame) */}
          <Card className="border-2 border-gray-300 bg-white overflow-hidden">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
                  <Droplet className="w-4 h-4 text-blue-600" />
                  Collateral Balances
                </CardTitle>
                {collateralTotalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCollateralPage((p) => Math.max(0, p - 1))}
                      disabled={collateralPage === 0}
                    >
                      Previous
                    </Button>
                    <span className="text-sm text-gray-500">
                      {collateralPage + 1} / {collateralTotalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCollateralPage((p) => Math.min(collateralTotalPages - 1, p + 1))}
                      disabled={collateralPage >= collateralTotalPages - 1}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-2">
              {isLoadingCollateral ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[1, 2, 3].map((i) => (
                    <Card key={i} className="border-2 border-gray-200">
                      <CardContent className="pt-6">
                        <div className="flex items-start justify-between mb-4">
                          <div className="flex items-center gap-3">
                            <Skeleton className="w-10 h-10 rounded-full" />
                            <Skeleton className="h-4 w-24" />
                          </div>
                        </div>
                        <div className="flex items-end justify-between">
                          <div>
                            <Skeleton className="h-9 w-32 mb-2" />
                            <Skeleton className="h-4 w-20" />
                          </div>
                          <Skeleton className="h-6 w-16" />
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : collateralCards.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">No collateral assets yet</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {paginatedCollaterals.map((balance) => (
                    <Card key={balance.name} className={`border-2 ${balance.borderColor}`}>
                      <CardContent className="pt-6">
                        <div className="flex items-start justify-between mb-4">
                          <div className="flex items-center gap-3">
                            {balance.icon}
                            <span className="text-sm font-medium text-gray-600">{balance.name}</span>
                          </div>
                        </div>
                        <div className="flex items-end justify-between">
                          <div>
                            <p className="text-3xl font-bold text-gray-900 truncate">
                              {balance.amount}{' '}
                              <span className="text-lg font-normal text-gray-500">{balance.symbol}</span>
                            </p>
                            <p className="text-xs text-gray-500 mt-1">
                              {balance.price !== '—' ? `1 ${balance.symbol} ≈ $${balance.price}` : balance.isPriceStale ? 'Price Stale' : 'Price unavailable'}
                            </p>
                            <button
                              className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 mt-2"
                              onClick={() => setViewingToken(balance.name)}
                            >
                              View Details <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                          <SparklineChart color={balance.chartColor} data={usdcChartData} />
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Airdrop Card - Available */}
          {airdropInfo && airdropInfo.eligible && !airdropInfo.claimed && (
            <Card className="border-2 border-purple-200 bg-gradient-to-r from-purple-100 to-pink-100">
              <CardContent className="pt-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-purple-600 flex items-center justify-center">
                      <Gift className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900">GOV Airdrop Available</h3>
                      <p className="text-sm text-gray-600">
                        You have {formatEther(airdropInfo.amount)} GOV waiting to be claimed!
                      </p>
                    </div>
                  </div>
                  <Button
                    onClick={handleClaimAirdrop}
                    disabled={isClaimingAirdrop}
                    className="bg-purple-600 hover:bg-purple-700"
                  >
                    {isClaimingAirdrop ? (
                      <>
                        <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                        Claiming...
                      </>
                    ) : (
                      <>
                        <Gift className="w-4 h-4 mr-2" />
                        Claim Airdrop
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Airdrop Card - Claimed */}
          {airdropInfo && airdropInfo.claimed && (
            <Card className="border-2 border-green-200 bg-gradient-to-r from-green-100 to-emerald-100">
              <CardContent className="pt-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-green-600 flex items-center justify-center">
                      <CheckCircle className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900">Airdrop Claimed</h3>
                      <p className="text-sm text-gray-600">
                        You have successfully claimed {formatEther(airdropInfo.amount)} GOV!
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-green-100 text-green-800">
                    <CheckCircle className="w-3 h-3 mr-1" />
                    Claimed
                  </Badge>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Token Swap Card */}
          <Link href="/swap">
            <Card className="border-2 border-purple-200 bg-gradient-to-r from-purple-100 to-indigo-100 hover:shadow-md transition-shadow cursor-pointer mb-6">
              <CardContent className="pt-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-purple-600 flex items-center justify-center">
                      <ArrowDownUp className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900">Token Swap</h3>
                      <p className="text-sm text-gray-600">
                        Swap between ETH, USDC, and STB tokens
                      </p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="border-purple-300 text-purple-600 hover:bg-purple-100">
                    Go to Swap <ArrowDownUp className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </Link>

          {/* Mint and Redeem Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Mint STB Card */}
            <Card id="mint-section" className="overflow-hidden">
              <CardHeader className="bg-emerald-600 text-white py-4">
                <CardTitle className="text-lg font-semibold">Mint STB</CardTitle>
              </CardHeader>
              <CardContent className="pt-6 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-gray-700">Amount to Mint (STB)</label>
                    <button
                      type="button"
                      onClick={() => {
                        if (govBalance === undefined || quotaRatio === undefined) return;
                        const multiplier = didQuotaMultiplier ?? 1n;
                        const govCapWei = (govBalance as bigint) * (quotaRatio as bigint) * multiplier;
                        let maxMintWei = govCapWei;
                        if (mintCollateral && collateralBalances[mintCollateral] && collateralPrices[mintCollateral] && effectiveCollateralRatio) {
                          const balanceWei = collateralBalances[mintCollateral]!;
                          const priceWei = collateralPrices[mintCollateral]!;
                          const decimals = BigInt(collateralInfo[mintCollateral]?.decimals || 18);
                          const cr = effectiveCollateralRatio as bigint;
                          // 抵押品可铸上限（wei）：balance * price * 10000 * 1e18 / (10^decimals * cr * stbPrice(1e8))
                          const perCollateralCapWei = (balanceWei * priceWei * 10000n * 10n ** 18n) / (10n ** decimals * cr * 10n ** 8n);
                          if (perCollateralCapWei < maxMintWei) maxMintWei = perCollateralCapWei;
                        }
                        setMintAmount(maxMintWei > 0n ? formatEther(maxMintWei) : '0');
                      }}
                      className="text-xs font-medium text-emerald-600 hover:text-emerald-700 underline"
                    >
                      Max: {(() => {
                        if (govBalance === undefined || quotaRatio === undefined) return '...';
                        const multiplier = didQuotaMultiplier ?? 1n;
                        const govCapWei = (govBalance as bigint) * (quotaRatio as bigint) * multiplier;
                        let maxMintWei = govCapWei;
                        if (mintCollateral && collateralBalances[mintCollateral] && collateralPrices[mintCollateral] && effectiveCollateralRatio) {
                          const balanceWei = collateralBalances[mintCollateral]!;
                          const priceWei = collateralPrices[mintCollateral]!;
                          const decimals = BigInt(collateralInfo[mintCollateral]?.decimals || 18);
                          const cr = effectiveCollateralRatio as bigint;
                          const perCollateralCapWei = (balanceWei * priceWei * 10000n * 10n ** 18n) / (10n ** decimals * cr * 10n ** 8n);
                          if (perCollateralCapWei < maxMintWei) maxMintWei = perCollateralCapWei;
                        }
                        return `${formatEther(maxMintWei)} STB`;
                      })()}
                    </button>
                  </div>
                  <Input
                    placeholder="Amount to Mint (STB)"
                    value={mintAmount}
                    onChange={(e) => setMintAmount(e.target.value)}
                    className="h-12"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700">Collateral Type</label>
                  <Select value={mintCollateral} onValueChange={(value) => setMintCollateral(value as `0x${string}`)}>
                    <SelectTrigger className="h-12">
                      <SelectValue>
                        {mintCollateral && collateralInfo[mintCollateral] ? (
                          <div className="flex items-center gap-2">
                            <TokenIcon symbol={collateralInfo[mintCollateral].symbol} size="sm" />
                            {collateralInfo[mintCollateral].symbol}
                          </div>
                        ) : (
                          <span>Select collateral</span>
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {supportedCollaterals.map((collateral) => {
                        const data = collateralInfo[collateral];
                        if (!data) return null;
                        return (
                          <SelectItem key={collateral} value={collateral}>
                            <div className="flex items-center gap-2">
                              <TokenIcon symbol={data.symbol} size="sm" />
                              {data.symbol}
                            </div>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 pt-2">
                  {/* DID Level Badge */}
                  {isDIDRegistered && didLevel !== undefined && (
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">DID Level:</span>
                      <Badge className={`text-xs ${
                        Number(didLevel) >= 4 ? 'bg-purple-600' :
                        Number(didLevel) >= 3 ? 'bg-blue-600' :
                        Number(didLevel) >= 2 ? 'bg-emerald-600' :
                        Number(didLevel) >= 1 ? 'bg-green-600' :
                        'bg-gray-400'
                      } text-white`}>
                        Level {Number(didLevel)}
                      </Badge>
                    </div>
                  )}
                  {!isDIDRegistered && (
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">DID Status:</span>
                      <Badge variant="outline" className="text-xs text-gray-500">
                        Not Registered
                      </Badge>
                    </div>
                  )}
                  {/* DID Quota Multiplier */}
                  {didQuotaMultiplier !== undefined && Number(didQuotaMultiplier) > 1 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">DID Boost:</span>
                      <span className="font-medium text-emerald-600">
                        {Number(didQuotaMultiplier)}x Multiplier
                      </span>
                    </div>
                  )}
                  {/* Effective Collateral Ratio */}
                  {effectiveCollateralRatio !== undefined && collateralRatio !== undefined && Number(effectiveCollateralRatio) < Number(collateralRatio) && (
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">Your Collateral Ratio:</span>
                      <span className="font-medium text-emerald-600">
                        {(Number(effectiveCollateralRatio) / 100).toFixed(2)}%
                        <span className="text-gray-400 text-xs ml-1">({(Number(collateralRatio) / 100).toFixed(2)}% base)</span>
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">GOV Quota:</span>
                    <span className="font-medium text-gray-900">
                      {(() => {
                        if (!govBalance) return `No GOV balance`;
                        if (!quotaRatio) return `No quota ratio`;
                        const govAmount = Number(formatEther(govBalance as bigint));
                        const multiplier = didQuotaMultiplier ? Number(didQuotaMultiplier) : 1;
                        const maxMint = govAmount * Number(quotaRatio) * multiplier;
                        return `${maxMint.toFixed(2)} STB`;
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">Collateral Required:</span>
                    <span className="font-medium text-gray-900">
                      {(() => {
                        if (!mintAmount || parseFloat(mintAmount) <= 0) {
                          return '0.00';
                        }
                        if (mintCalcError) {
                          return <span className="text-red-600 text-xs">RPC error — retrying...</span>;
                        }
                        if (mintAmounts && mintCollateral) {
                          const [requiredCollateral] = mintAmounts as [bigint, bigint];
                          const data = collateralInfo[mintCollateral];
                          return `${formatBalance(requiredCollateral, 2, data?.decimals || 18)} ${data?.symbol || 'Token'}`;
                        }
                        return mintCalcLoading ? <RefreshCw className="w-3 h-3 inline animate-spin" /> : 'Calculating...';
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">GOV Required:</span>
                    <span className="font-medium text-gray-900">
                      {(() => {
                        if (!mintAmount || parseFloat(mintAmount) <= 0) {
                          return '0.00';
                        }
                        if (mintCalcError) {
                          return <span className="text-red-600 text-xs">RPC error — retrying...</span>;
                        }
                        if (mintAmounts) {
                          const [, requiredGov] = mintAmounts as [bigint, bigint];
                          return `${formatEther(requiredGov)} GOV`;
                        }
                        return mintCalcLoading ? <RefreshCw className="w-3 h-3 inline animate-spin" /> : 'Calculating...';
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500 flex items-center gap-1">
                      Fee
                      <Tooltip>
                        <TooltipTrigger>
                          <HelpCircle className="w-3 h-3" />
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>Minting fee charged by the protocol</p>
                        </TooltipContent>
                      </Tooltip>
                    </span>
                    <span className="font-medium text-gray-900">{mintingFee !== undefined ? `${Number(mintingFee) / 100}%` : 'N/A'}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500 flex items-center gap-1">
                      You'll Receive
                      <Tooltip>
                        <TooltipTrigger>
                          <HelpCircle className="w-3 h-3" />
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>STB received after deducting the minting fee</p>
                        </TooltipContent>
                      </Tooltip>
                    </span>
                    <span className="font-medium text-emerald-600">
                      {(() => {
                        if (!mintAmount || mintingFee === undefined) return '—';
                        try {
                          const mintAmountWei = parseEther(mintAmount);
                          if (mintAmountWei <= 0n) return '—';
                          const feeWei = (mintAmountWei * (mintingFee as bigint)) / 10000n;
                          const receivedWei = mintAmountWei - feeWei;
                          return `${formatEther(receivedWei)} STB`;
                        } catch {
                          return '—';
                        }
                      })()}
                    </span>
                  </div>
                </div>
                <Button 
                  onClick={handleMint}
                  disabled={!mintAmount || isMinting || isMintingProcess}
                  className="w-full bg-emerald-600 hover:bg-emerald-600 text-white h-12 text-base font-medium"
                >
                  {isMinting || isMintingProcess ? 'Minting...' : 'Mint STB'}
                </Button>
              </CardContent>
            </Card>

            {/* Redeem STB Card */}
            <Card id="redeem-section" className="overflow-hidden">
              <CardHeader className="bg-orange-400 text-white py-4">
                <CardTitle className="text-lg font-semibold">Redeem STB</CardTitle>
              </CardHeader>
              <CardContent className="pt-6 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-gray-700">Amount to Redeem (STB)</label>
                    <button
                      type="button"
                      onClick={() => {
                        if (stbBalance === undefined || stbDebtAmount === undefined) return;
                        // 由于铸币费从用户余额中扣除，实际可赎回额 = min(余额, 债务)
                        const maxRedeem = (stbBalance as bigint) < (stbDebtAmount as bigint)
                          ? (stbBalance as bigint)
                          : (stbDebtAmount as bigint);
                        setRedeemAmount(formatEther(maxRedeem));
                      }}
                      className="text-xs font-medium text-orange-600 hover:text-orange-700 underline"
                    >
                      Max: {stbBalance !== undefined && stbDebtAmount !== undefined
                        ? `${formatEther((stbBalance as bigint) < (stbDebtAmount as bigint) ? (stbBalance as bigint) : (stbDebtAmount as bigint))} STB`
                        : '...'}
                    </button>
                  </div>
                  <Input
                    placeholder="Amount to Redeem (STB)"
                    value={redeemAmount}
                    onChange={(e) => setRedeemAmount(e.target.value)}
                    className="h-12"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700">Redeem Asset</label>
                  <Select value={redeemAsset} onValueChange={(value) => setRedeemAsset(value as `0x${string}`)}>
                    <SelectTrigger className="h-12">
                      <SelectValue>
                        {redeemAsset && collateralInfo[redeemAsset] ? (
                          <div className="flex items-center gap-2">
                            <TokenIcon symbol={collateralInfo[redeemAsset].symbol} size="sm" />
                            {collateralInfo[redeemAsset].symbol}
                          </div>
                        ) : (
                          <span>Select asset</span>
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {supportedCollaterals.map((collateral) => {
                        const data = collateralInfo[collateral];
                        if (!data) return null;
                        return (
                          <SelectItem key={collateral} value={collateral}>
                            <div className="flex items-center gap-2">
                              <TokenIcon symbol={data.symbol} size="sm" />
                              {data.symbol}
                            </div>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {userCollateralBalance && redeemAsset && collateralInfo[redeemAsset] && (
                    <div className="text-xs text-gray-500 mt-1">
                      Max redeemable: {formatBalance(userCollateralBalance as bigint, 2, collateralInfo[redeemAsset].decimals)} {collateralInfo[redeemAsset].symbol}
                    </div>
                  )}
                </div>
                <div className="space-y-2 pt-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">Asset to be Received:</span>
                    <span className="font-medium text-gray-900">
                      {(() => {
                        if (!redeemAmount || parseFloat(redeemAmount) <= 0) {
                          return '0.00';
                        }
                        
                        if (redeemAmounts && redeemAsset) {
                          const [collateralToReturn] = redeemAmounts as [bigint, bigint];
                          const data = collateralInfo[redeemAsset];
                          return `${formatBalance(collateralToReturn, 2, data?.decimals || 18)} ${data?.symbol || 'Token'}`;
                        }
                        return 'Calculating...';
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500 flex items-center gap-1">
                      Fee
                      <Tooltip>
                        <TooltipTrigger>
                          <HelpCircle className="w-3 h-3" />
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>Redemption fee charged by the protocol</p>
                        </TooltipContent>
                      </Tooltip>
                    </span>
                    <span className="font-medium text-gray-900">{redemptionFee !== undefined ? `${Number(redemptionFee) / 100}%` : 'N/A'}</span>
                  </div>
                </div>
                <Button 
                  onClick={handleRedeem}
                  disabled={!redeemAmount || isRedeeming || isRedeemingProcess}
                  className="w-full bg-orange-400 hover:bg-orange-600 text-white h-12 text-base font-medium"
                >
                  {isRedeeming || isRedeemingProcess ? 'Redeeming...' : 'Redeem STB'}
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Transfer & GOV Distribution — side by side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Transfer STB Card */}
            <Card className="overflow-hidden">
              <CardHeader className="bg-purple-600 text-white py-4">
                <CardTitle className="text-lg font-semibold">Transfer STB</CardTitle>
              </CardHeader>
              <CardContent className="pt-6 space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700">Amount to Transfer (STB)</label>
                  <Input
                    placeholder="Amount to Transfer (STB)"
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    className="h-12"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700">Recipient Address</label>
                  <Input
                    placeholder="0x..."
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value)}
                    className={`h-12 font-mono ${transferTo.trim() && !isAddress(transferTo) ? 'border-red-600' : ''}`}
                  />
                  {transferTo.trim() && !isAddress(transferTo) && (
                    <p className="text-red-600 text-xs">Invalid Ethereum address</p>
                  )}
                </div>
                <div className="space-y-2 pt-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">Your STB Balance:</span>
                    <span className="font-medium text-gray-900">
                      {stbBalance ? Number(formatEther(stbBalance as bigint)).toFixed(4) : '0.00'} STB
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">Transfer Fee:</span>
                    <span className="font-medium text-gray-900">0% (Standard ERC-20)</span>
                  </div>
                </div>
                <Button
                  onClick={handleTransfer}
                  disabled={!transferAmount || !transferTo || isTransferring}
                  className="w-full bg-purple-600 hover:bg-purple-600 text-white h-12 text-base font-medium"
                >
                  {isTransferring ? 'Transferring...' : 'Transfer STB'}
                </Button>
              </CardContent>
            </Card>

            {/* GOV Token Distribution */}
            <Card className="border-2 border-orange-200">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Coins className="w-5 h-5 text-orange-600" />
                  <CardTitle className="text-lg font-semibold text-gray-900">
                    GOV Token Distribution
                  </CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-gray-600">
                  Distribute GOV tokens to users. Only the current wallet holder can transfer GOV tokens.
                </p>
                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium text-gray-700">Recipient Address</label>
                    <Input
                      placeholder="0x..."
                      value={govDistributeAddress}
                      onChange={(e) => setGovDistributeAddress(e.target.value)}
                      className={`mt-1 ${govDistributeAddress.trim() && !isAddress(govDistributeAddress) ? 'border-red-600' : ''}`}
                    />
                    {govDistributeAddress.trim() && !isAddress(govDistributeAddress) && (
                      <p className="text-red-600 text-xs">Invalid Ethereum address</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">Amount (GOV)</label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Amount to transfer"
                      value={govDistributeAmount}
                      onChange={(e) => setGovDistributeAmount(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <Button
                    onClick={handleDistributeGOV}
                    disabled={isTransferringGov || !govDistributeAddress || !isAddress(govDistributeAddress) || !govDistributeAmount}
                    className="w-full bg-orange-600 hover:bg-orange-700"
                  >
                    {isTransferringGov ? 'Transferring...' : 'Distribute GOV'}
                  </Button>
                </div>
                <div className="flex justify-between text-sm pt-2 border-t">
                  <span className="text-gray-500">Your GOV Balance:</span>
                  <span className="font-medium text-gray-900">
                    {govBalance ? Number(formatEther(govBalance as bigint)).toFixed(4) : '0.00'} GOV
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Transaction History */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-blue-600" />
                  <CardTitle className="text-lg font-semibold text-gray-900">
                    Transaction History
                  </CardTitle>
                </div>
                <div className="flex items-center gap-2">
                  <Select value={selectedTokenFilter} onValueChange={(value: any) => setSelectedTokenFilter(value)}>
                    <SelectTrigger className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Tokens</SelectItem>
                      <SelectItem value="STB">STB</SelectItem>
                      <SelectItem value="GOV">GOV</SelectItem>
                      <SelectItem value="USDC">USDC</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={fetchTransactionHistory}
                    disabled={isLoadingHistory}
                    variant="outline"
                    size="icon"
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {transactions.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  No transaction history found
                </div>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-gray-600">Type</TableHead>
                        <TableHead className="text-gray-600">Token</TableHead>
                        <TableHead className="text-gray-600">Address</TableHead>
                        <TableHead className="text-gray-600">Amount</TableHead>
                        <TableHead className="text-gray-600">Tx Hash</TableHead>
                        <TableHead className="text-gray-600">Block</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {transactions
                        .filter(tx => selectedTokenFilter === 'all' || tx.token === selectedTokenFilter)
                        .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                        .map((tx, index) => (
                          <TableRow key={index}>
                            <TableCell>
                              <Badge className={tx.type === 'Send' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}>
                                {tx.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-medium">{tx.token}</TableCell>
                            <TableCell className="font-mono text-xs">
                              {tx.type === 'Send' ? (tx.to ? `${tx.to.slice(0, 6)}...${tx.to.slice(-4)}` : 'N/A') : (tx.from ? `${tx.from.slice(0, 6)}...${tx.from.slice(-4)}` : 'N/A')}
                            </TableCell>
                            <TableCell className="font-medium">{tx.amount}</TableCell>
                            <TableCell className="font-mono text-xs">
                              {tx.txHash ? `${tx.txHash.slice(0, 10)}...${tx.txHash.slice(-8)}` : 'N/A'}
                            </TableCell>
                            <TableCell className="text-sm text-gray-500">{tx.blockNumber ? tx.blockNumber.toString() : 'N/A'}</TableCell>
                          </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                  {/* Pagination Controls */}
                  <div className="flex items-center justify-between mt-4">
                    <div className="text-sm text-gray-500">
                      Showing {((currentPage - 1) * itemsPerPage) + 1} to {Math.min(currentPage * itemsPerPage, transactions.filter(tx => selectedTokenFilter === 'all' || tx.token === selectedTokenFilter).length)} of {transactions.filter(tx => selectedTokenFilter === 'all' || tx.token === selectedTokenFilter).length} transactions
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                        disabled={currentPage === 1}
                        variant="outline"
                        size="sm"
                      >
                        Previous
                      </Button>
                      <span className="text-sm text-gray-600">
                        Page {currentPage} of {Math.ceil(transactions.filter(tx => selectedTokenFilter === 'all' || tx.token === selectedTokenFilter).length / itemsPerPage) || 1}
                      </span>
                      <Button
                        onClick={() => setCurrentPage(prev => Math.min(Math.ceil(transactions.filter(tx => selectedTokenFilter === 'all' || tx.token === selectedTokenFilter).length / itemsPerPage) || 1, prev + 1))}
                        disabled={currentPage >= Math.ceil(transactions.filter(tx => selectedTokenFilter === 'all' || tx.token === selectedTokenFilter).length / itemsPerPage)}
                        variant="outline"
                        size="sm"
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

        {/* Token Details Modal */}
        {viewingToken && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md">
              <CardHeader>
                <CardTitle>{viewingToken} Details</CardTitle>
                <CardDescription>
                  Detailed information about this token
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <h4 className="font-medium">Token Information</h4>
                  <div className="text-sm space-y-1">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Contract Address:</span>
                      <span className="font-mono text-xs">
                        {(() => {
                          if (viewingToken === 'STB Balance') return chainContracts.STB;
                          if (viewingToken === 'GOV Balance') return chainContracts.GOV;
                          // Handle dynamic collaterals
                          const collateral = supportedCollaterals.find(c => collateralInfo[c]?.symbol === viewingToken?.replace(' Balance', ''));
                          if (collateral) return collateral;
                          return 'Unknown';
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Your Balance:</span>
                      <span className="font-medium">
                        {(() => {
                          if (viewingToken === 'STB Balance') return stbBalance ? formatEther(stbBalance as bigint) : '0.00';
                          if (viewingToken === 'GOV Balance') return govBalance ? formatEther(govBalance as bigint) : '0.00';
                          // Handle dynamic collaterals
                          const collateral = supportedCollaterals.find(c => collateralInfo[c]?.symbol === viewingToken?.replace(' Balance', ''));
                          if (collateral && collateralInfo[collateral]) {
                            const data = collateralInfo[collateral];
                            return collateralBalances[collateral] ? formatBalance(collateralBalances[collateral]!, 2, data.decimals) : '0.00';
                          }
                          return '0.00';
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Current Price:</span>
                      <span className="font-medium">
                        {(() => {
                          if (viewingToken === 'STB Balance') return '$1.00';
                          if (viewingToken === 'GOV Balance') return 'none';
                          // Handle dynamic collaterals
                          const collateral = supportedCollaterals.find(c => collateralInfo[c]?.symbol === viewingToken?.replace(' Balance', ''));
                          if (collateral && collateralPrices[collateral]) {
                            const price = Number(formatUnits(collateralPrices[collateral]!, 8));
                            return `$${price.toFixed(4)}`;
                          }
                          return 'N/A';
                        })()}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="pt-4">
                  <Button 
                    onClick={() => setViewingToken(null)}
                    className="w-full"
                  >
                    Close
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
        </main>
      </div>
    </TooltipProvider>
  );
}
