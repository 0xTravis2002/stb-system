import React, { useState, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt, usePublicClient, useBalance } from 'wagmi';
import { useCollaterals } from '@/hooks/useCollaterals';
import { useTxErrorToast } from '@/hooks/useTxErrorToast';
import { useDropdownClose } from '@/hooks/useDropdownClose';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import LiquidityPoolManager from '@/components/LiquidityPoolManager';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import WalletConnectButton from '@/components/WalletConnectButton';
import TokenIcon from '@/components/TokenIcon';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getContracts, PROTOCOL_ENGINE_ABI, COLLATERAL_VAULT_ABI, ERC20_ABI, PRICE_ORACLE_ABI, PROTOCOL_TREASURY_ABI, GOV_STAKING_ABI, GOV_REWARD_DISTRIBUTOR_ABI, DID_REGISTRY_ABI } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { formatEther, formatUnits, parseEther, parseUnits, encodeFunctionData, isAddress } from 'viem';
import { toast } from 'sonner';
import { Link, useLocation } from 'wouter';
import {
  Shield,
  Wallet,
  Coins,
  DollarSign,
  Percent,
  Package,
  TrendingUp,
  TrendingDown,
  Minus,
  Plus,
  FileText,
  ThumbsUp,
  ThumbsDown,
  Settings,
  Banknote,
  Gift,
  RefreshCw,
  CheckCircle,
  Award,
  ArrowUpDown,
  Zap,
} from 'lucide-react';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;

// Progress bar with marker
function ProgressWithMarker({
  value,
  target,
  color,
}: {
  value: number;
  target: number;
  color: string;
}) {
  const maxScale = 200;

  const displayValue = Math.min(Math.max(value, 0), maxScale);
  const formattedValue = displayValue.toFixed(1);

  // Position of current ratio and target marker on the 0-200% scale bar
  const valuePosition = (displayValue / maxScale) * 100;
  const targetPosition = Math.min((target / maxScale) * 100, 100);

  // Adjust label position to stay visible near edges
  let labelPosition = valuePosition;
  if (valuePosition < 12) {
    labelPosition = Math.min(valuePosition + 12, 88);
  } else if (valuePosition > 88) {
    labelPosition = Math.max(valuePosition - 12, 12);
  }

  return (
    <div className="relative mt-3 mb-1">
      {/* Target indicator line + label above the bar */}
      <div
        className="absolute top-0 h-5 w-0.5 bg-gray-500 -translate-y-1 rounded"
        style={{ left: `${targetPosition}%` }}
      />
      <div
        className="absolute -top-4 text-[10px] text-gray-500 -translate-x-1/2 whitespace-nowrap"
        style={{ left: `${targetPosition}%` }}
      >
        Target {target}%
      </div>
      {/* Progress bar */}
      <div className="h-3 bg-gray-200 rounded-full overflow-hidden">
        <div
          className={`h-full ${color} rounded-full transition-all`}
          style={{ width: `${valuePosition}%` }}
        />
      </div>
      {/* Current ratio label inside bar */}
      <span
        className="absolute top-0.5 text-xs text-white font-semibold bg-black/60 px-1.5 py-px rounded whitespace-nowrap"
        style={{ left: `${labelPosition}%`, transform: 'translateX(-50%)' }}
      >
        CR {formattedValue}%
      </span>
    </div>
  );
}

import { formatTokenAmount, formatBalance } from '@/lib/format';

// Mini sparkline chart component
function MiniSparkline({ data, color }: { data: number[]; color: string }) {
  if (!data || data.length < 2) {
    return (
      <svg width="80" height="25" viewBox="0 0 40 25" className="ml-2">
        <text x="20" y="15" textAnchor="middle" className="text-xs fill-gray-400">
          No data
        </text>
      </svg>
    );
  }

  // Normalize data to fit within 5-20 range (SVG Y coordinates, inverted)
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  
  const points = data.map((value, index) => {
    const x = (index / (data.length - 1)) * 40;
    const normalized = (value - min) / range;
    const y = 20 - (normalized * 15);
    return `${x},${y}`;
  });
  
  const pathD = `M${points.join(' L')}`;
  
  return (
    <svg width="80" height="25" viewBox="0 0 40 25" className="ml-2">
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

export default function Issuer() {
  const { address, isConnected } = useAccount();
  const chainContracts = getContracts();
  const publicClient = usePublicClient();
  const [, setLocation] = useLocation();
  const [collateralRatio, setCollateralRatio] = useState(150.0);
  const [vaultPage, setVaultPage] = useState(0);
  const VAULTS_PER_PAGE = 1;
  const [isImporting, setIsImporting] = useState(false);
  const [showImportDropdown, setShowImportDropdown] = useState(false);
  const importDropdownRef = useDropdownClose(() => setShowImportDropdown(false));
  const [mintingFeeValue, setMintingFeeValue] = useState('');
  const [rewardInfo, setRewardInfo] = useState<{ pending: bigint; totalMinted: bigint; receivedFirstReward: boolean } | null>(null);
  const [isClaimingReward, setIsClaimingReward] = useState(false);
  const [redemptionFeeValue, setRedemptionFeeValue] = useState('');
  const [isDistributingGov, setIsDistributingGov] = useState(false);
  const [usdcVaultHistory, setUsdcVaultHistory] = useState<number[]>([]);
  const [ethVaultHistory, setEthVaultHistory] = useState<number[]>([]);
  const { supportedCollaterals, collateralInfo, isLoading: isLoadingCollateral } = useCollaterals();
  // Per-collateral UI state (balances, prices, history, deposit/withdraw)
  const [collateralUIState, setCollateralUIState] = useState<Record<`0x${string}`, {
    balance: bigint | null;
    price: bigint | null;
    stbDebt: bigint | null;
    history: (number | null)[];
    depositAmount: string;
    withdrawAmount: string;
    isDepositing: boolean;
    isWithdrawing: boolean;
  }>>({});

  // Previous values for change tracking
  const [prevStbSupply, setPrevStbSupply] = useState<bigint | null>(null);
  const [prevCollateral, setPrevCollateral] = useState<bigint | null>(null);
  const [prevCR, setPrevCR] = useState<number | null>(null);
  const [prevTVL, setPrevTVL] = useState<bigint | null>(null);

  // Change percentages
  const [stbSupplyChange, setStbSupplyChange] = useState<{ value: string; type: 'up' | 'down' } | null>(null);
  const [collateralChange, setCollateralChange] = useState<{ value: string; type: 'up' | 'down' } | null>(null);
  const [crChange, setCrChange] = useState<{ value: string; type: 'up' | 'down' } | null>(null);
  const [tvlChange, setTvlChange] = useState<{ value: string; type: 'up' | 'down' } | null>(null);

  // Listen for protocol events for real-time updates
  useEffect(() => {
    if (!publicClient) return;

    const setupEventListeners = () => {
      const unwatchMint = publicClient.watchContractEvent({
        address: chainContracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        eventName: 'STBMinted',
        onLogs: () => {
          toast.success('STB minted successfully');
        },
      });

      const unwatchRedeem = publicClient.watchContractEvent({
        address: chainContracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        eventName: 'STBRedeemed',
        onLogs: () => {
          toast.success('STB redeemed successfully');
        },
      });

      return () => {
        if (unwatchMint) unwatchMint();
        if (unwatchRedeem) unwatchRedeem();
      };
    };

    const cleanup = setupEventListeners();

    return () => {
      if (cleanup) cleanup();
    };
  }, [publicClient]);

  // Read protocol data
  const { data: contractCollateralRatio } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'collateralRatio',
  });

  const { data: mintingFee } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'mintingFee',
  });

  const { data: protocolOwner } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'owner',
  });

  const { data: redemptionFee } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'redemptionFee',
  });

  const { data: stbTotalSupply, isLoading: stbSupplyLoading } = useReadContract({
    address: chainContracts.STB,
    abi: ERC20_ABI,
    functionName: 'totalSupply',
  });

  const { data: govTotalSupply } = useReadContract({
    address: chainContracts.GOV,
    abi: ERC20_ABI,
    functionName: 'totalSupply',
  });

  // Protocol Treasury & Staking reads
  const { data: treasurySTBBalance } = useReadContract({
    address: chainContracts.STB,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [chainContracts.ProtocolTreasury],
  });

  // Owner revenue from 20% fee share (tracked on-chain via totalOwnerFees)
  const { data: ownerSTBRevenue } = useReadContract({
    address: chainContracts.ProtocolEngine as `0x${string}`,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'totalOwnerFees',
    query: { enabled: !!chainContracts.ProtocolEngine },
  });

  const { data: stakingRewardBalance } = useReadContract({
    address: chainContracts.GOVStaking,
    abi: GOV_STAKING_ABI,
    functionName: 'rewardBalance',
  });

  const { data: stakingRewardRate } = useReadContract({
    address: chainContracts.GOVStaking,
    abi: GOV_STAKING_ABI,
    functionName: 'rewardRate',
  });

  const { data: stakingTotalStaked } = useReadContract({
    address: chainContracts.GOVStaking,
    abi: GOV_STAKING_ABI,
    functionName: 'totalStaked',
  });

  // Fetch balances and prices for each supported collateral
  useEffect(() => {
    const fetchData = async () => {
      if (!publicClient || supportedCollaterals.length === 0) return;

      const newState: Record<`0x${string}`, typeof collateralUIState[`0x${string}`]> = {};

      for (const collateral of supportedCollaterals) {
        const info = collateralInfo[collateral];
        if (!info) continue;

        try {
          // Get balance
          let balance: bigint | null = null;
          if (info.isNative) {
            balance = await publicClient.getBalance({
              address: chainContracts.CollateralVault,
            });
          } else {
            balance = await publicClient.readContract({
              address: chainContracts.CollateralVault,
              abi: COLLATERAL_VAULT_ABI,
              functionName: 'getTotalCollateralBalance',
              args: [collateral],
            }) as bigint;
          }

          // Get price
          let price: bigint | null = null;
          try {
            price = await publicClient.readContract({
              address: chainContracts.ChainlinkPriceOracle,
              abi: PRICE_ORACLE_ABI,
              functionName: 'getPrice',
              args: [collateral],
            }) as bigint;
          } catch (error) {
            console.error('Error fetching price:', error);
          }

          // Get STB debt for this collateral type
          let stbDebt: bigint | null = null;
          try {
            stbDebt = await publicClient.readContract({
              address: chainContracts.ProtocolEngine,
              abi: PROTOCOL_ENGINE_ABI,
              functionName: 'totalStbDebtByCollateral',
              args: [info.isNative ? ZERO_ADDRESS : collateral],
            }) as bigint;
          } catch (error) {
            console.error('Error fetching stbDebt:', error);
          }

          newState[collateral] = {
            balance,
            price,
            stbDebt,
            history: collateralUIState[collateral]?.history || [],
            depositAmount: collateralUIState[collateral]?.depositAmount || '',
            withdrawAmount: collateralUIState[collateral]?.withdrawAmount || '',
            isDepositing: collateralUIState[collateral]?.isDepositing || false,
            isWithdrawing: collateralUIState[collateral]?.isWithdrawing || false,
          };
        } catch (error) {
          console.error('Error fetching data:', error);
        }
      }

      setCollateralUIState(prev => ({ ...prev, ...newState }));
    };

    fetchData();
  }, [publicClient, supportedCollaterals, collateralInfo]);


  const { data: vaultUsdcBalance } = useReadContract({
    address: chainContracts.CollateralVault,
    abi: COLLATERAL_VAULT_ABI,
    functionName: 'getTotalCollateralBalance',
    args: [chainContracts.MockUSDC],
  });

  // Track value changes and calculate percentages
  useEffect(() => {
    // STB Supply change
    if (stbTotalSupply && prevStbSupply !== null) {
      const cur = Number(formatUnits(stbTotalSupply, 18));
      const prev = Number(formatUnits(prevStbSupply, 18));
      const change = prev > 0 ? ((cur - prev) / prev) * 100 : 0;
      const changeStr = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      setStbSupplyChange({ value: changeStr, type: change >= 0 ? 'up' : 'down' });
    }
    setPrevStbSupply(stbTotalSupply || null);

    // Collateral change
    if (vaultUsdcBalance && prevCollateral !== null) {
      const cur = Number(formatUnits(vaultUsdcBalance, 6));
      const prev = Number(formatUnits(prevCollateral, 6));
      const change = prev > 0 ? ((cur - prev) / prev) * 100 : 0;
      const changeStr = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      setCollateralChange({ value: changeStr, type: change >= 0 ? 'up' : 'down' });
    }
    setPrevCollateral(vaultUsdcBalance || null);

    // CR change
    if (contractCollateralRatio && prevCR !== null) {
      const currentCR = Number(contractCollateralRatio) / 100;
      const change = ((currentCR - prevCR) / prevCR) * 100;
      const changeStr = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      setCrChange({ value: changeStr, type: change >= 0 ? 'up' : 'down' });
    }
    setPrevCR(contractCollateralRatio ? Number(contractCollateralRatio) / 100 : null);

    // TVL change (same as collateral for now)
    if (vaultUsdcBalance && prevTVL !== null) {
      const change = ((Number(vaultUsdcBalance) - Number(prevTVL)) / Number(prevTVL)) * 100;
      const changeStr = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      setTvlChange({ value: changeStr, type: change >= 0 ? 'up' : 'down' });
    }
    setPrevTVL(vaultUsdcBalance || null);
  }, [stbTotalSupply, vaultUsdcBalance, contractCollateralRatio]);

  // Price oracle data
  const { data: usdcPrice } = useReadContract({
    address: chainContracts.ChainlinkPriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: 'getPrice',
    args: [chainContracts.MockUSDC],
  });

  // ETH balance of the collateral vault (native ETH)
  const { data: vaultEthBalance } = useBalance({
    address: chainContracts.CollateralVault,
  });

  // ETH price (try to read from oracle, use default if not supported)
  const { data: ethPrice } = useReadContract({
    address: chainContracts.ChainlinkPriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: 'getPrice',
    args: [ZERO_ADDRESS], // Use zero address for ETH in PriceOracle
  });

  // Per-collateral STB debt (how much STB was minted with each collateral type)
  const { data: stbDebtByUSDC } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'totalStbDebtByCollateral',
    args: [chainContracts.MockUSDC as `0x${string}`],
    query: { enabled: !!chainContracts.MockUSDC },
  });
  const { data: stbDebtByETH } = useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'totalStbDebtByCollateral',
    args: [ZERO_ADDRESS],
  });

  // Write contract hooks
  const { writeContract } = useWriteContract();
  const { writeContract: writeClaimReward, data: claimRewardHash } = useWriteContract();
  const { isSuccess: isRewardClaimed } = useWaitForTransactionReceipt({
    hash: claimRewardHash,
  });
  const { writeContract: distributeRewards, data: distributeRewardsHash } = useWriteContract();
  const { isLoading: isDistributing, isSuccess: isDistributeSuccess } = useWaitForTransactionReceipt({
    hash: distributeRewardsHash,
  });

  // Read DID data
  const { data: didLevel } = useReadContract({
    address: chainContracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'getDIDLevel',
    args: address ? [address] : undefined,
  });

  const { data: isDIDRegistered } = useReadContract({
    address: chainContracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'isDIDRegistered',
    args: address ? [address] : undefined,
  });

  // Fetch reward info
  useEffect(() => {
    const fetchRewardInfo = async () => {
      if (!address || !publicClient || String(chainContracts.GOVRewardDistributor).startsWith('0x0000')) return;

      try {
        const info = await publicClient.readContract({
          address: chainContracts.GOVRewardDistributor,
          abi: GOV_REWARD_DISTRIBUTOR_ABI,
          functionName: 'getUserRewardInfo',
          args: [address],
        }) as [bigint, bigint, boolean];

        setRewardInfo({
          pending: info[0],
          totalMinted: info[1],
          receivedFirstReward: info[2],
        });
      } catch (error) {
        console.error('Error fetching reward info:', error);
        setRewardInfo(null);
      }
    };

    fetchRewardInfo();
  }, [address, publicClient, isRewardClaimed]);

  // Show success toast and refresh data when reward is claimed
  useEffect(() => {
    if (isRewardClaimed) {
      toast.success('Minting reward claimed successfully!');
      setIsClaimingReward(false);
    }
  }, [isRewardClaimed]);


  // Refetch collateral ratio after transaction completes
  useReadContract({
    address: chainContracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'collateralRatio',
    query: {
      enabled: true,
      refetchInterval: false,
    },
  });

  const handleDecrease = async () => {
    toast.info('Collateral ratio adjustment requires governance. You can create a proposal if you hold 1% of GOV supply.');
    setLocation('/governance');
  };

  const handleIncrease = async () => {
    toast.info('Collateral ratio adjustment requires governance. You can create a proposal if you hold 1% of GOV supply.');
    setLocation('/governance');
  };

  const handleSetMintingFee = async () => {
    if (!mintingFeeValue || parseFloat(mintingFeeValue) < 0 || parseFloat(mintingFeeValue) > 5) {
      toast.error('Please enter a valid fee between 0% and 5%');
      return;
    }

    const newFeeBasisPoints = Math.round(parseFloat(mintingFeeValue) * 100); // Convert % to basis points
    const currentRedemptionFeeBasisPoints = redemptionFee ? Number(redemptionFee) : 40; // Default 0.4%

    // Encode the setFees function call
    const calldata = encodeFunctionData({
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'setFees',
      args: [BigInt(newFeeBasisPoints), BigInt(currentRedemptionFeeBasisPoints)],
    });

    // Navigate to governance with pre-filled proposal data
    const params = new URLSearchParams({
      type: 'parameter',
      target: chainContracts.ProtocolEngine,
      calldata,
      description: `Update minting fee to ${mintingFeeValue}%`,
    });
    setLocation(`/governance?${params.toString()}`);
  };

  const handleSetRedemptionFee = async () => {
    if (!redemptionFeeValue || parseFloat(redemptionFeeValue) < 0 || parseFloat(redemptionFeeValue) > 5) {
      toast.error('Please enter a valid fee between 0% and 5%');
      return;
    }

    const newFeeBasisPoints = Math.round(parseFloat(redemptionFeeValue) * 100); // Convert % to basis points
    const currentMintingFeeBasisPoints = mintingFee ? Number(mintingFee) : 30; // Default 0.3%

    // Encode the setFees function call
    const calldata = encodeFunctionData({
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'setFees',
      args: [BigInt(currentMintingFeeBasisPoints), BigInt(newFeeBasisPoints)],
    });

    // Navigate to governance with pre-filled proposal data
    const params = new URLSearchParams({
      type: 'parameter',
      target: chainContracts.ProtocolEngine,
      calldata,
      description: `Update redemption fee to ${redemptionFeeValue}%`,
    });
    setLocation(`/governance?${params.toString()}`);
  };

  // Generic handler for collateral deposit
  const handleCollateralDeposit = async (collateral: `0x${string}`, data: typeof collateralUIState[`0x${string}`]) => {
    if (!requireProtocolOwner('deposit to vault')) {
      return;
    }
    if (!address) {
      toast.error('Please connect your wallet');
      return;
    }
    if (!data.depositAmount || parseFloat(data.depositAmount) <= 0) {
      toast.error('Please enter a valid deposit amount');
      return;
    }

    const info = collateralInfo[collateral];
    const depositDecimals = info?.decimals ?? 18;
    if (data.depositAmount.includes('.') && data.depositAmount.split('.')[1].length > depositDecimals) {
      toast.error(`Maximum ${depositDecimals} decimal places for ${info?.symbol ?? 'token'}`);
      return;
    }

    setCollateralUIState(prev => ({
      ...prev,
      [collateral]: { ...prev[collateral], isDepositing: true }
    }));

    try {
      if (info?.isNative) {
        // ETH deposit
        await writeContract({
          address: chainContracts.CollateralVault,
          abi: COLLATERAL_VAULT_ABI,
          functionName: 'ownerDepositETH',
          value: parseEther(data.depositAmount),
        });
      } else {
        // ERC20 deposit - approve first if needed
        const amount = parseUnits(data.depositAmount, info?.decimals ?? 18);
        const allowance = await publicClient!.readContract({
          address: collateral,
          abi: ERC20_ABI,
          functionName: 'allowance',
          args: [address, chainContracts.CollateralVault],
        });

        if ((allowance as bigint) < amount) {
          await writeContract({
            address: collateral,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [chainContracts.CollateralVault, amount],
          });
          // Poll until allowance is confirmed on-chain (up to 90s)
          let approved = false;
          for (let i = 0; i < 45; i++) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            const updated = await publicClient!.readContract({
              address: collateral,
              abi: ERC20_ABI,
              functionName: 'allowance',
              args: [address, chainContracts.CollateralVault],
            });
            if ((updated as bigint) >= amount) { approved = true; break; }
          }
          if (!approved) throw new Error('Approval not confirmed on-chain');
        }

        await writeContract({
          address: chainContracts.CollateralVault,
          abi: COLLATERAL_VAULT_ABI,
          functionName: 'ownerDepositCollateral',
          args: [collateral, amount],
        });
      }

      setCollateralUIState(prev => ({
        ...prev,
        [collateral]: { ...prev[collateral], depositAmount: '', isDepositing: false }
      }));
    } catch (error) {
      console.error('Deposit error:', error);
      toast.error(`Failed to deposit ${info?.symbol ?? 'token'} to vault`);
      setCollateralUIState(prev => ({
        ...prev,
        [collateral]: { ...prev[collateral], isDepositing: false }
      }));
    }
  };

  // Generic handler for collateral withdrawal
  const handleCollateralWithdraw = async (collateral: `0x${string}`, data: typeof collateralUIState[`0x${string}`]) => {
    if (!requireProtocolOwner('withdraw from vault')) {
      return;
    }
    if (!address) {
      toast.error('Please connect your wallet');
      return;
    }
    if (!data.withdrawAmount || parseFloat(data.withdrawAmount) <= 0) {
      toast.error('Please enter a valid withdrawal amount');
      return;
    }

    const info = collateralInfo[collateral];
    const withdrawDecimals = info?.decimals ?? 18;
    if (data.withdrawAmount.includes('.') && data.withdrawAmount.split('.')[1].length > withdrawDecimals) {
      toast.error(`Maximum ${withdrawDecimals} decimal places for ${info?.symbol ?? 'token'}`);
      return;
    }

    setCollateralUIState(prev => ({
      ...prev,
      [collateral]: { ...prev[collateral], isWithdrawing: true }
    }));

    try {
      if (info?.isNative) {
        // ETH withdrawal
        await writeContract({
          address: chainContracts.CollateralVault,
          abi: COLLATERAL_VAULT_ABI,
          functionName: 'ownerWithdrawETH',
          args: [parseEther(data.withdrawAmount)],
        });
      } else {
        // ERC20 withdrawal
        const amount = parseUnits(data.withdrawAmount, info?.decimals ?? 18);
        await writeContract({
          address: chainContracts.CollateralVault,
          abi: COLLATERAL_VAULT_ABI,
          functionName: 'ownerWithdrawCollateral',
          args: [collateral, amount],
        });
      }

      setCollateralUIState(prev => ({
        ...prev,
        [collateral]: { ...prev[collateral], withdrawAmount: '', isWithdrawing: false }
      }));
    } catch (error) {
      console.error('Withdraw error:', error);
      toast.error(`Failed to withdraw ${info?.symbol ?? 'token'} from vault`);
      setCollateralUIState(prev => ({
        ...prev,
        [collateral]: { ...prev[collateral], isWithdrawing: false }
      }));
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

  const handleClaimReward = async () => {
    if (!address || isClaimingReward) return;
    setIsClaimingReward(true);
    try {
      writeClaimReward({
        address: chainContracts.GOVRewardDistributor,
        abi: GOV_REWARD_DISTRIBUTOR_ABI,
        functionName: 'claimReward',
      });
    } catch (error) {
      toast.error('Failed to claim reward');
      setIsClaimingReward(false);
    }
  };

  const actualRatio = contractCollateralRatio ? Number(contractCollateralRatio) / 100 : 150;
  const isProtocolOwner =
    !!address &&
    typeof protocolOwner === 'string' &&
    address.toLowerCase() === protocolOwner.toLowerCase();

  const requireProtocolOwner = (actionLabel: string) => {
    if (isProtocolOwner) return true;

    const ownerLabel =
      typeof protocolOwner === 'string'
        ? `${protocolOwner.slice(0, 6)}...${protocolOwner.slice(-4)}`
        : 'protocol owner';

    toast.error(`Only ${ownerLabel} can ${actionLabel}`);
    return false;
  };

  // Calculate dynamic progress bar values for vaults
  // Generic function to calculate progress for any collateral
  const calculateVaultProgress = React.useCallback((
    balance: bigint | null,
    price: bigint | null,
    decimals: number,
    stbDebt: bigint | null | undefined,
  ) => {
    if (balance === null || balance === undefined || price === null || price === undefined || stbDebt === null || stbDebt === undefined) {
      return null;
    }

    try {
      // Use formatUnits to safely convert bigint to number (avoids Number(bigint) overflow)
      const vaultBalanceNum = Number(formatUnits(balance, decimals));
      const stbValue = Number(formatUnits(stbDebt as bigint, 18));
      const priceValue = Number(formatUnits(price, 8)); // Chainlink price = 8 decimals

      // Per-collateral CR = (Collateral value in USD / STB minted with this collateral) * 100
      const collateralValue = vaultBalanceNum * priceValue;
      const currentRatio = stbValue > 0 ? (collateralValue / stbValue) * 100 : 0;

      // Return actual collateral ratio, clamped between 0 and 200
      return Math.min(Math.max(currentRatio, 0), 200);
    } catch (error) {
      console.error('Error calculating vault progress:', error);
      return null;
    }
  }, []);

  // USDC Vault: calculate collateralization ratio based on vault balance and USDC-specific STB debt
  const usdcVaultProgress = React.useMemo(() => {
    return calculateVaultProgress(vaultUsdcBalance ?? null, usdcPrice ?? null, 6, stbDebtByUSDC);
  }, [vaultUsdcBalance, usdcPrice, stbDebtByUSDC, calculateVaultProgress]);

  // ETH Vault: calculate progress based on ETH balance and ETH-specific STB debt
  const ethVaultProgress = React.useMemo(() => {
    return calculateVaultProgress(vaultEthBalance?.value ?? null, ethPrice ?? null, 18, stbDebtByETH);
  }, [vaultEthBalance, ethPrice, stbDebtByETH, calculateVaultProgress]);

  // Update vault history for MiniSparkline when progress values change
  useEffect(() => {
    if (usdcVaultProgress !== null) {
      setUsdcVaultHistory(prev => {
        const newHistory = [...prev, usdcVaultProgress];
        return newHistory.length > 20 ? newHistory.slice(-20) : newHistory;
      });
    }
  }, [usdcVaultProgress]);

  useEffect(() => {
    if (ethVaultProgress !== null) {
      setEthVaultHistory(prev => {
        const newHistory = [...prev, ethVaultProgress];
        return newHistory.length > 20 ? newHistory.slice(-20) : newHistory;
      });
    }
  }, [ethVaultProgress]);

  // Update history for dynamic collaterals when balance or price changes
  useEffect(() => {
    if (Object.keys(collateralUIState).length === 0) return;

    const newCollateralUIState = { ...collateralUIState };

    for (const collateral of supportedCollaterals) {
      const data = collateralUIState[collateral];
      const info = collateralInfo[collateral];
      if (!data || !info) continue;

      const progress = calculateVaultProgress(data.balance, data.price, info.decimals, data.stbDebt as bigint | null | undefined);
      if (progress !== null && (data.history.length === 0 || data.history[data.history.length - 1] !== progress)) {
        newCollateralUIState[collateral] = {
          ...data,
          history: [...data.history, progress].slice(-20)
        };
      }
    }

    // Only update if something changed
    const hasChanges = Object.keys(newCollateralUIState).some((key) => {
      const typedKey = key as `0x${string}`;
      return newCollateralUIState[typedKey].history.length !== collateralUIState[typedKey].history.length;
    });

    if (hasChanges) {
      setCollateralUIState(newCollateralUIState);
    }
  }, [supportedCollaterals, collateralUIState, collateralInfo, calculateVaultProgress]);

  const statCards = [
    {
      title: 'Total STB Supply',
      value: stbTotalSupply ? formatEther(stbTotalSupply as bigint) : '0.00',
      change: stbSupplyChange?.value,
      changeType: stbSupplyChange?.type,
      icon: <Coins className="w-5 h-5 text-blue-600" />,
      decorIcon: (
        <div className="text-blue-100">
          <Coins className="w-12 h-12" />
        </div>
      ),
      borderColor: 'border-blue-200',
    },
    {
      title: 'Total Collateral',
      value: vaultUsdcBalance ? formatBalance(vaultUsdcBalance as bigint, 2, 6) : '0.00',
      change: collateralChange?.value,
      changeType: collateralChange?.type,
      icon: <DollarSign className="w-5 h-5 text-emerald-600" />,
      decorIcon: (
        <div className="text-emerald-100">
          <DollarSign className="w-12 h-12" />
        </div>
      ),
      borderColor: 'border-emerald-200',
    },
    {
      title: 'Current CR',
      value: `${actualRatio.toFixed(2)}%`,
      change: crChange?.value,
      changeType: crChange?.type,
      icon: <Percent className="w-5 h-5 text-purple-600" />,
      decorIcon: (
        <div className="text-purple-100">
          <Percent className="w-12 h-12" />
        </div>
      ),
      borderColor: 'border-purple-200',
    },
    {
      title: 'Protocol TVL',
      value: vaultUsdcBalance ? formatBalance(vaultUsdcBalance as bigint, 2, 6) : '0.00',
      change: tvlChange?.value,
      changeType: tvlChange?.type,
      icon: <Package className="w-5 h-5 text-blue-600" />,
      decorIcon: (
        <div className="text-blue-100">
          <Package className="w-12 h-12" />
        </div>
      ),
      borderColor: 'border-blue-200',
    },
  ];

  if (!isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Connect Wallet</CardTitle>
            <CardDescription>
              Please connect your wallet to access the issuer dashboard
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
    <div className="min-h-screen bg-gray-50">
      <PageGuide
        title="Issuer Console"
        description="The core of the system. Deposit USDC or ETH as collateral to mint STB, or burn STB to redeem your collateral back."
        features={[
          "Deposit USDC or ETH as collateral",
          "Mint STB at the current collateral ratio",
          "Burn STB to redeem collateral",
          "View collateral ratio and prices in real time",
        ]}
        notes={[
          "Approve the collateral token before minting",
          "Collateral ratio must stay above the minimum",
          "On Sepolia, get USDC/ETH from a faucet first",
        ]}
      />
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-6xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center">
              <Shield className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="text-2xl font-bold text-gray-900">STB</span>
              <p className="text-xs text-gray-500">Stablecoin System</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <ScrollableNav items={getNavItems('/issuer')} />
            {/* DID Badge */}
            {isDIDRegistered && (
              <div className="flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-purple-600 to-pink-600 rounded-full">
                <Award className="w-4 h-4 text-white" />
                <span className="text-sm font-medium text-white">
                  DID Level {didLevel?.toString() || '1'}
                </span>
              </div>
            )}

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
                          role="menuitem"
                        >
                          <TokenIcon symbol="GOV" size="sm" />
                          <span className="text-sm">Add GOV</span>
                        </button>
                        <button
                          onClick={() => handleImportToken(chainContracts.MockUSDC, 'USDC', 6)}
                          className="w-full px-4 py-2 text-left hover:bg-gray-100 flex items-center gap-2"
                          role="menuitem"
                        >
                          <TokenIcon symbol="USDC" size="sm" />
                          <span className="text-sm">Add USDC</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* Stat Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {stbSupplyLoading || isLoadingCollateral ? (
            <>
              {[1, 2, 3, 4].map((i) => (
                <Card key={i} className="border-2 border-blue-100">
                  <CardContent className="pt-6">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <Skeleton className="w-5 h-5 rounded" />
                          <Skeleton className="h-4 w-24" />
                        </div>
                        <Skeleton className="h-8 w-28 mb-1" />
                        <Skeleton className="h-4 w-16" />
                      </div>
                      <Skeleton className="w-12 h-12 rounded" />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </>
          ) : (
            statCards.map((card) => (
            <Card key={card.title} className="border-2 border-blue-100">
              <CardContent className="pt-6">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      {card.icon}
                      <span className="text-sm text-gray-600">{card.title}</span>
                    </div>
                    <p className="text-2xl font-bold text-gray-900">{card.value}</p>
                    <p
                      className={`text-sm flex items-center gap-1 mt-1 ${
                        card.changeType === 'up' ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {card.changeType === 'up' ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {card.change}
                    </p>
                  </div>
                  {card.decorIcon}
                </div>
              </CardContent>
            </Card>
          ))
          )}
        </div>

        {/* Liquidity Pool Manager */}
        <LiquidityPoolManager />

        {/* Reward Card - Pending */}
        {rewardInfo && rewardInfo.pending > BigInt(0) && (
          <Card className="border-2 border-orange-200 bg-gradient-to-r from-orange-100 to-amber-100">
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-orange-600 flex items-center justify-center">
                    <Gift className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900">GOV Minting Reward</h3>
                    <p className="text-sm text-gray-600">
                      You have {formatEther(rewardInfo.pending)} GOV pending from minting rewards!
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      Total minted: {formatEther(rewardInfo.totalMinted)} STB
                    </p>
                  </div>
                </div>
                <Button
                  onClick={handleClaimReward}
                  disabled={isClaimingReward}
                  className="bg-orange-600 hover:bg-orange-700"
                >
                  {isClaimingReward ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Claiming...
                    </>
                  ) : (
                    <>
                      <Gift className="w-4 h-4 mr-2" />
                      Claim Reward
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Reward Card - Claimed */}
        {rewardInfo && rewardInfo.receivedFirstReward && rewardInfo.pending === BigInt(0) && (
          <Card className="border-2 border-green-200 bg-gradient-to-r from-green-100 to-emerald-100">
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-green-600 flex items-center justify-center">
                    <CheckCircle className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900">First Minting Reward Claimed</h3>
                    <p className="text-sm text-gray-600">
                      You have successfully claimed your first minting reward!
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      Total minted: {formatEther(rewardInfo.totalMinted)} STB
                    </p>
                  </div>
                </div>
                <Badge className="bg-green-100 text-green-800">
                  <CheckCircle className="w-3 h-3 mr-1" />
                  Rewarded
                </Badge>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Adjust CR and Treasury Management */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Adjust Collateral Ratio */}
          <Card className="border-2 border-blue-200">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-blue-600" />
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Adjust Collateral Ratio
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <p className="text-center text-gray-600">
                Current Ratio: {actualRatio.toFixed(2)}%
              </p>
              <p className="text-center text-sm text-gray-500">
                Protocol Owner: {typeof protocolOwner === 'string' ? `${protocolOwner.slice(0, 6)}...${protocolOwner.slice(-4)}` : 'Loading...'}
              </p>
              <div className="flex items-center justify-center gap-8">
                <div className="text-center">
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-16 h-16 rounded-xl bg-blue-600 hover:bg-blue-600 text-white border-0"
                    onClick={handleDecrease}
                    disabled={!isProtocolOwner}
                  >
                    <Minus className="w-8 h-8" />
                  </Button>
                  <p className="text-xs text-gray-500 mt-2">Adjust by 0.25%</p>
                </div>
                <span className="text-5xl font-bold text-gray-900">{actualRatio.toFixed(2)}%</span>
                <div className="text-center">
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-16 h-16 rounded-xl bg-blue-600 hover:bg-blue-600 text-white border-0"
                    onClick={handleIncrease}
                    disabled={!isProtocolOwner}
                  >
                    <Plus className="w-8 h-8" />
                  </Button>
                  <p className="text-xs text-gray-500 mt-2">Adjust by 0.25%</p>
                </div>
              </div>
              <Link href="/governance" className="w-full">
                <Button className="w-full bg-blue-600 hover:bg-blue-700 text-white py-6 gap-2">
                  <FileText className="w-4 h-4" />
                  Submit Proposal via Governance
                </Button>
              </Link>
            </CardContent>
          </Card>

          {/* Collateral Vaults */}
          <Card className="border-2 border-emerald-200">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Banknote className="w-5 h-5 text-emerald-600" />
                  <CardTitle className="text-lg font-semibold text-gray-900">
                    Collateral Vaults
                  </CardTitle>
                </div>
                <span className="text-sm text-gray-400 bg-gray-100 px-2.5 py-0.5 rounded-full">
                  {supportedCollaterals.length} asset{supportedCollaterals.length !== 1 ? 's' : ''}
                </span>
              </div>
            </CardHeader>
            <CardContent className="space-y-8">
              {/* Dynamic Collateral Vaults */}
              {supportedCollaterals.length === 0 ? (
                <p className="text-center text-gray-500 py-8">No supported collaterals found</p>
              ) : (() => {
                const totalPages = Math.ceil(supportedCollaterals.length / VAULTS_PER_PAGE);
                const pageCollaterals = supportedCollaterals.slice(
                  vaultPage * VAULTS_PER_PAGE,
                  (vaultPage + 1) * VAULTS_PER_PAGE
                );
                return (
                  <>
                    {pageCollaterals.map((collateral, i) => {
                      const index = vaultPage * VAULTS_PER_PAGE + i;
                      const data = collateralUIState[collateral];
                      const info = collateralInfo[collateral];
                      if (!data || !info) return null;

                      const stbDebtThisCollateral = data.stbDebt ?? null;
                      const progress = calculateVaultProgress(data.balance, data.price, info.decimals, stbDebtThisCollateral as bigint | null | undefined);
                      const color = index % 2 === 0 ? 'bg-emerald-600' : 'bg-purple-600';
                      const sparklineColor = index % 2 === 0 ? '#10b981' : '#8b5cf6';

                      return (
                        <div key={collateral} className={i > 0 ? 'mt-8' : ''}>
                          <div className="flex justify-between items-start mb-1">
                            <div>
                              <p className="font-semibold text-gray-900">{info.symbol} Vault</p>
                              <p className="text-sm text-gray-500">
                                Balance: {formatBalance(data.balance ?? undefined, 2, info.decimals)} {info.symbol}
                                {data.price ? ` (~$${formatTokenAmount(Number(formatUnits((data.balance ?? 0n) as bigint, info.decimals)) * Number(formatUnits(data.price as bigint, 8)), 2)})` : ''}
                              </p>
                            </div>
                            {data.history.filter((v): v is number => v !== null).length >= 2 ? (
                              <div className="flex items-center">
                                <MiniSparkline data={data.history.filter((v): v is number => v !== null)} color={sparklineColor} />
                              </div>
                            ) : progress !== null ? (
                              <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-1 rounded">
                                {((progress / actualRatio) * 100).toFixed(0)}% of target
                              </span>
                            ) : null}
                          </div>
                          <ProgressWithMarker value={progress ?? 0} target={actualRatio} color={color} />

                          {/* Deposit/Withdraw Form */}
                          <div className="mt-4 space-y-2">
                            <div className="flex gap-2">
                              <input
                                type="number"
                                step={info.isNative ? '0.0001' : '0.01'}
                                min="0"
                                placeholder={`Amount to deposit (${info.symbol})`}
                                className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm"
                                value={data.depositAmount}
                                onChange={(e) => setCollateralUIState(prev => ({
                                  ...prev,
                                  [collateral]: { ...prev[collateral], depositAmount: e.target.value }
                                    }))}
                              />
                              <Button
                                onClick={() => handleCollateralDeposit(collateral, data)}
                                disabled={data.isDepositing}
                                className={index % 2 === 0 ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-purple-600 hover:bg-purple-700'}
                              >
                                {data.isDepositing ? 'Depositing...' : 'Deposit'}
                              </Button>
                            </div>

                            <div className="flex gap-2">
                              <input
                                type="number"
                                step={info.isNative ? '0.0001' : '0.01'}
                                min="0"
                                placeholder={`Amount to withdraw (${info.symbol})`}
                                className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm"
                                value={data.withdrawAmount}
                                onChange={(e) => setCollateralUIState(prev => ({
                                  ...prev,
                                  [collateral]: { ...prev[collateral], withdrawAmount: e.target.value }
                                    }))}
                              />
                              <Button
                                onClick={() => handleCollateralWithdraw(collateral, data)}
                                disabled={data.isWithdrawing}
                                variant="outline"
                                className={index % 2 === 0 ? 'border-emerald-600 text-emerald-600 hover:bg-emerald-100' : 'border-purple-600 text-purple-600 hover:bg-purple-100'}
                              >
                                {data.isWithdrawing ? 'Withdrawing...' : 'Withdraw'}
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-center gap-3 pt-4 border-t border-gray-100">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setVaultPage(p => Math.max(0, p - 1))}
                          disabled={vaultPage === 0}
                        >
                          Prev
                        </Button>
                        <span className="text-sm text-gray-500">
                          {vaultPage + 1} / {totalPages}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setVaultPage(p => Math.min(totalPages - 1, p + 1))}
                          disabled={vaultPage >= totalPages - 1}
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </>
                );
              })()}
            </CardContent>
          </Card>
        </div>

        {/* Revenue & Treasury — side by side */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Protocol Owner Revenue (20% fee share) */}
          {isProtocolOwner && (
            <Card className="border-2 border-emerald-200">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-emerald-600" />
                  <CardTitle className="text-lg font-semibold text-gray-900">
                    Protocol Owner Revenue
                  </CardTitle>
                </div>
                <CardDescription>20% share of mint & redeem fees (auto-sent to owner)</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="bg-emerald-100 rounded-lg p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-emerald-700 font-medium">Accumulated Owner Fees</p>
                      <p className="text-xs text-emerald-600 mt-0.5">Cumulative 20% owner fees (on-chain tracked)</p>
                    </div>
                    <p className="text-2xl font-bold text-emerald-700">
                      {ownerSTBRevenue !== undefined
                        ? `${Number(formatEther(ownerSTBRevenue as bigint)).toFixed(4)}`
                        : '...'} <span className="text-sm font-normal">STB</span>
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Protocol Fee Treasury */}
          <Card className="border-2 border-violet-200">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Gift className="w-5 h-5 text-violet-600" />
              <CardTitle className="text-lg font-semibold text-gray-900">
                Protocol Fee Treasury
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Fee Treasury STB Balance */}
            <div className="bg-violet-100 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-violet-700 font-medium">Accumulated Fees</p>
                  <p className="text-xs text-violet-600 mt-0.5">From mint (0.3%) & redeem (0.45%) fees</p>
                </div>
                <p className="text-2xl font-bold text-violet-700">
                  {treasurySTBBalance !== undefined
                    ? `${Number(formatEther(treasurySTBBalance as bigint)).toFixed(4)}`
                    : '...'} <span className="text-sm font-normal">STB</span>
                </p>
              </div>
            </div>

            {/* Staking Reward Pool */}
            <div className="bg-amber-100 rounded-lg p-4">
              <p className="text-sm text-amber-700 font-medium mb-2">Staking Reward Pool</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-amber-600">Reward Balance</p>
                  <p className="text-lg font-bold text-amber-700">
                    {stakingRewardBalance !== undefined
                      ? `${Number(formatEther(stakingRewardBalance as bigint)).toFixed(4)}`
                      : '...'} <span className="text-xs font-normal">STB</span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-amber-600">Reward Rate</p>
                  <p className="text-lg font-bold text-amber-700">
                    {stakingRewardRate !== undefined
                      ? `${Number(formatEther(stakingRewardRate as bigint)).toFixed(6)}`
                      : '...'} <span className="text-xs font-normal">STB/s</span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-amber-600">Total Staked</p>
                  <p className="text-lg font-bold text-amber-700">
                    {stakingTotalStaked !== undefined
                      ? `${Number(formatEther(stakingTotalStaked as bigint)).toFixed(4)}`
                      : '...'} <span className="text-xs font-normal">GOV</span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-amber-600">Stream Duration</p>
                  <p className="text-lg font-bold text-amber-700">7 days</p>
                </div>
              </div>
            </div>

            {/* Distribute Button (owner only) */}
            {isProtocolOwner && (
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="STB amount to distribute"
                  className="flex-1 px-3 py-2 border border-violet-300 rounded-md text-sm"
                  id="distribute-amount"
                />
                <Button
                  onClick={async () => {
                    const input = (document.getElementById('distribute-amount') as HTMLInputElement);
                    const amount = input?.value;
                    if (!amount || parseFloat(amount) <= 0) {
                      toast.error('Enter a valid amount');
                      return;
                    }
                    const stbAmount = parseEther(amount);
                    try {
                      const stbAllowance = await publicClient!.readContract({
                        address: chainContracts.STB,
                        abi: ERC20_ABI,
                        functionName: 'allowance',
                        args: [address, chainContracts.ProtocolTreasury],
                      });
                      if ((stbAllowance as bigint) < stbAmount) {
                        const maxUint256 = BigInt('0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
                        writeContract({
                          address: chainContracts.STB,
                          abi: ERC20_ABI,
                          functionName: 'approve',
                          args: [chainContracts.ProtocolTreasury, maxUint256],
                        });
                        // Poll until allowance confirmed (up to 90s)
                        let approved = false;
                        for (let i = 0; i < 45; i++) {
                          await new Promise(resolve => setTimeout(resolve, 2000));
                          const updated = await publicClient!.readContract({
                            address: chainContracts.STB,
                            abi: ERC20_ABI,
                            functionName: 'allowance',
                            args: [address, chainContracts.ProtocolTreasury],
                          });
                          if ((updated as bigint) >= stbAmount) { approved = true; break; }
                        }
                        if (!approved) throw new Error('STB approval not confirmed on-chain');
                      }
                      distributeRewards({
                        address: chainContracts.ProtocolTreasury,
                        abi: PROTOCOL_TREASURY_ABI,
                        functionName: 'distributeRewards',
                        args: [stbAmount],
                      });
                    } catch (error) {
                      console.error('Distribute rewards error:', error);
                      toast.error('Failed to distribute rewards');
                    }
                  }}
                  disabled={isDistributing}
                  className="bg-violet-600 hover:bg-violet-700"
                >
                  {isDistributing ? 'Distributing...' : 'Distribute Rewards'}
                </Button>
              </div>
            )}

            <p className="text-xs text-gray-400 text-center">
              Owner transfers STB to Treasury, then distributes to GOV stakers
            </p>
          </CardContent>
        </Card>
        </div>

        {/* Fee Information */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-semibold text-gray-900">Fee Configuration</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 border rounded-lg">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center">
                    <span className="text-emerald-600 text-sm">M</span>
                  </div>
                  <span className="text-sm font-medium text-gray-700">Minting Fee</span>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {mintingFee !== undefined ? `${Number(mintingFee) / 100}%` : 'N/A'}
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="10"
                    placeholder="New fee %"
                    className="flex-1 px-3 py-1.5 border border-gray-300 rounded-md text-sm"
                    value={mintingFeeValue}
                    onChange={(e) => setMintingFeeValue(e.target.value)}
                  />
                  <Button
                    onClick={handleSetMintingFee}
                    size="sm"
                    disabled={!isProtocolOwner}
                    className="bg-emerald-600 hover:bg-emerald-700"
                  >
                    Set
                  </Button>
                </div>
              </div>
              <div className="p-4 border rounded-lg">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-full bg-orange-100 flex items-center justify-center">
                    <span className="text-orange-600 text-sm">R</span>
                  </div>
                  <span className="text-sm font-medium text-gray-700">Redemption Fee</span>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {redemptionFee !== undefined ? `${Number(redemptionFee) / 100}%` : 'N/A'}
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="10"
                    placeholder="New fee %"
                    className="flex-1 px-3 py-1.5 border border-gray-300 rounded-md text-sm"
                    value={redemptionFeeValue}
                    onChange={(e) => setRedemptionFeeValue(e.target.value)}
                  />
                  <Button
                    onClick={handleSetRedemptionFee}
                    size="sm"
                    disabled={!isProtocolOwner}
                    className="bg-orange-600 hover:bg-orange-700"
                  >
                    Set
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
