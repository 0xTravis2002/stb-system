import { useAccount, useReadContract, useWriteContract, useWalletClient, useWaitForTransactionReceipt, usePublicClient, useDisconnect } from 'wagmi';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import WalletConnectButton from '@/components/WalletConnectButton';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import TokenIcon from '@/components/TokenIcon';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getContracts, PROTOCOL_ENGINE_ABI, ERC20_ABI, COLLATERAL_VAULT_ABI, PRICE_ORACLE_ABI, IDENTITY_ATTRIBUTE_ABI, SWAP_ROUTER_ABI, MOCK_AGGREGATOR_ABI, MOCK_AGGREGATOR_BYTECODE } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { useCollaterals } from '@/hooks/useCollaterals';
import { useTxErrorToast } from '@/hooks/useTxErrorToast';
import { useLocation } from 'wouter';
import { formatEther, formatUnits, parseEther, parseUnits, isAddress } from 'viem';
import { toast } from 'sonner';
import {
  Shield,
  Clock,
  Coins,
  Users,
  CirclePause,
  Play,
  AlertTriangle,
  Plus,
  Info,
  ChevronDown,
  Image,
  Wallet,
} from 'lucide-react';
import { useState, useEffect, useRef } from 'react';


export default function Admin() {
  const { address, isConnected } = useAccount();
  const { disconnect } = useDisconnect();
  const contracts = getContracts();
  const publicClient = usePublicClient();
  const [newCollateral, setNewCollateral] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const pendingAddCollateral = useRef<string>('');
  const [protocolActive, setProtocolActive] = useState(true);
  const [activeUsers, setActiveUsers] = useState(0);
  const [transactions, setTransactions] = useState(0);
  const [freezeAddress, setFreezeAddress] = useState('');
  const [newTreasury, setNewTreasury] = useState('');
  const [isFrozen, setIsFrozen] = useState(false);
  const { supportedCollaterals, collateralInfo, isLoading: isLoadingCollateral } = useCollaterals();
  const [, setLocation] = useLocation();
  const [collateralBalances, setCollateralBalances] = useState<Record<`0x${string}`, bigint | null>>({});
  const [nftContractAddress, setNftContractAddress] = useState('');
  const [swapPathTokenA, setSwapPathTokenA] = useState('');
  const [swapPathTokenB, setSwapPathTokenB] = useState('');
  const [swapPathFee, setSwapPathFee] = useState(3000);
  const [lastUpdateText, setLastUpdateText] = useState('just now');
  const lastMetricsUpdateRef = useState(Date.now())[0];

  useEffect(() => {
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - lastMetricsUpdateRef) / 1000);
      if (seconds < 5) setLastUpdateText('just now');
      else if (seconds < 60) setLastUpdateText(`${seconds} seconds ago`);
      else if (seconds < 3600) setLastUpdateText(`${Math.floor(seconds / 60)} minutes ago`);
      else setLastUpdateText(`${Math.floor(seconds / 3600)} hours ago`);
    }, 10000);
    return () => clearInterval(timer);
  }, [lastMetricsUpdateRef]);

  // Fetch balances for each supported collateral
  useEffect(() => {
    const fetchBalances = async () => {
      if (!publicClient || supportedCollaterals.length === 0) return;

      const balances: Record<`0x${string}`, bigint | null> = {};

      for (const collateral of supportedCollaterals) {
        try {
          const info = collateralInfo[collateral];
          if (!info) continue;
          if (info.isNative) {
            balances[collateral] = await publicClient.getBalance({
              address: contracts.CollateralVault,
            });
          } else {
            balances[collateral] = await publicClient.readContract({
              address: contracts.CollateralVault,
              abi: COLLATERAL_VAULT_ABI,
              functionName: 'getTotalCollateralBalance',
              args: [collateral],
            }) as bigint;
          }
        } catch (error) {
          console.error('Error fetching balance:', error);
        }
      }

      setCollateralBalances(balances);
    };

    fetchBalances();
  }, [publicClient, supportedCollaterals, collateralInfo]);

  const { data: paused, refetch: refetchPaused } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'paused',
  });

  const { data: protocolOwner } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'owner',
  });

  const { data: collateralRatio } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'collateralRatio',
  });

  const { data: mintingFee } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'mintingFee',
  });

  const { data: redemptionFee } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'redemptionFee',
  });

  const { data: treasury, refetch: refetchTreasury } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'treasury',
  });

  // Check if entered address is frozen
  const { data: frozenStatus, refetch: refetchFrozenStatus } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'frozenAccounts',
    args: freezeAddress ? [freezeAddress as `0x${string}`] : undefined,
    query: {
      enabled: !!freezeAddress && freezeAddress.length === 42,
    },
  });

  // Update isFrozen state when frozenStatus changes
  useEffect(() => {
    if (frozenStatus !== undefined) {
      setIsFrozen(frozenStatus);
    }
  }, [frozenStatus]);

  // Check if user is protocol owner
  const isProtocolOwner = address && protocolOwner 
    ? address.toLowerCase() === protocolOwner.toLowerCase() 
    : false;

  // Update local state from contract data
  useEffect(() => {
    if (paused !== undefined) {
      setProtocolActive(!paused);
    }
  }, [paused]);

  // Fetch real metrics from blockchain
  const fetchRealMetrics = async () => {
    if (!publicClient) return;

    try {
      const currentBlock = await publicClient.getBlockNumber();
      const fromBlock = currentBlock - BigInt(1_000);
      const [mintLogs, redeemLogs] = await Promise.all([
        publicClient.getLogs({
          address: contracts.ProtocolEngine as `0x${string}`,
          event: {
            type: 'event',
            name: 'STBMinted',
            inputs: [
              { type: 'address', name: 'user', indexed: true },
              { type: 'uint256', name: 'stbAmount', indexed: false },
              { type: 'uint256', name: 'collateralAmount', indexed: false },
              { type: 'uint256', name: 'govAmount', indexed: false },
              { type: 'address', name: 'collateralToken', indexed: false },
            ],
          },
          fromBlock,
          toBlock: 'latest',
        }),
        publicClient.getLogs({
          address: contracts.ProtocolEngine as `0x${string}`,
          event: {
            type: 'event',
            name: 'STBRedeemed',
            inputs: [
              { type: 'address', name: 'user', indexed: true },
              { type: 'uint256', name: 'stbAmount', indexed: false },
              { type: 'uint256', name: 'collateralAmount', indexed: false },
              { type: 'uint256', name: 'govAmount', indexed: false },
              { type: 'address', name: 'collateralToken', indexed: false },
            ],
          },
          fromBlock,
          toBlock: 'latest',
        }),
      ]);

      const totalTxCount = mintLogs.length + redeemLogs.length;
      setTransactions(totalTxCount);

      const oneDayAgo = await publicClient.getBlock();
      const oneDayBlocks = oneDayAgo.number - BigInt(7200);

      const recentMintLogs = mintLogs.filter(log => log.blockNumber >= oneDayBlocks);
      const recentRedeemLogs = redeemLogs.filter(log => log.blockNumber >= oneDayBlocks);

      const recentAddresses = new Set<string>();
      recentMintLogs.forEach(log => {
        if (log.args.user) recentAddresses.add(log.args.user.toLowerCase());
      });
      recentRedeemLogs.forEach(log => {
        if (log.args.user) recentAddresses.add(log.args.user.toLowerCase());
      });

      setActiveUsers(recentAddresses.size);

    } catch {
      // Expected on free RPC tiers
    }
  };

  useEffect(() => {
    if (isConnected && publicClient) {
      fetchRealMetrics();
    }
  }, [isConnected, publicClient]);

  // Write contract hooks
  const { data: walletClient } = useWalletClient();
  const [deployHash, setDeployHash] = useState<`0x${string}` | undefined>(undefined);
  const { writeContract: addPriceFeed, data: addFeedHash, error: addFeedError } = useWriteContract();
  const { writeContract: addCollateral, data: addHash, error: addCollateralError } = useWriteContract();
  const { writeContract: removeCollateral, data: removeHash, error: removeCollateralError } = useWriteContract();
  const { writeContract: setPaused, data: pauseHash, error: pauseWriteError } = useWriteContract();
  const { writeContract: setAccountFrozen, data: freezeHash, error: freezeWriteError } = useWriteContract();
  const { writeContract: setTreasury, data: treasuryHash, error: treasuryWriteError } = useWriteContract();
  const { writeContract: allowNFT, data: allowNFTHash, error: allowNFTWriteError } = useWriteContract();
  const { writeContract: setOptimalPath, data: setPathHash, error: setPathWriteError } = useWriteContract();
  const { writeContract: setVaultCollateral, data: vaultCollateralHash } = useWriteContract();

  const { isLoading: isDeploying, data: deployReceipt } = useWaitForTransactionReceipt({ hash: deployHash });
  const { isLoading: isAddingFeed, data: addFeedReceipt } = useWaitForTransactionReceipt({ hash: addFeedHash });
  const { isLoading: isAdding, data: addReceipt } = useWaitForTransactionReceipt({ hash: addHash });
  const { isLoading: isRemoving, data: removeReceipt } = useWaitForTransactionReceipt({ hash: removeHash });
  const { isLoading: isPausing, isSuccess: isPauseSuccess, error: pauseReceiptError } = useWaitForTransactionReceipt({ hash: pauseHash });
  const { isLoading: isFreezing, isSuccess: isFreezeSuccess, error: freezeReceiptError } = useWaitForTransactionReceipt({ hash: freezeHash });
  const { isLoading: isSettingTreasury, isSuccess: isTreasurySuccess, error: treasuryReceiptError } = useWaitForTransactionReceipt({ hash: treasuryHash });
  const { isLoading: isAllowingNFT, error: allowNFTReceiptError } = useWaitForTransactionReceipt({ hash: allowNFTHash });
  const { isLoading: isSettingPath, isSuccess: isSetPathSuccess } = useWaitForTransactionReceipt({ hash: setPathHash });
  const { isLoading: isSettingVaultCollateral } = useWaitForTransactionReceipt({ hash: vaultCollateralHash });

  useTxErrorToast(pauseWriteError, pauseReceiptError, 'Toggle Pause');
  useTxErrorToast(freezeWriteError, freezeReceiptError, 'Freeze Account');
  useTxErrorToast(treasuryWriteError, treasuryReceiptError, 'Set Treasury');
  useTxErrorToast(allowNFTWriteError, allowNFTReceiptError, 'Allow NFT');
  useTxErrorToast(addCollateralError, null, 'Add Collateral');
  useTxErrorToast(removeCollateralError, null, 'Remove Collateral');
  useTxErrorToast(addFeedError, null, 'Add Price Feed');
  useTxErrorToast(setPathWriteError, null, 'Set Swap Path');

  // Refetch frozen status after successful freeze/unfreeze
  useEffect(() => {
    if (isFreezeSuccess) {
      toast.success('Account freeze status updated');
      refetchFrozenStatus();
    }
  }, [isFreezeSuccess]);

  // Revert optimistic UI update on freeze error
  useEffect(() => {
    if (freezeWriteError || freezeReceiptError) {
      refetchFrozenStatus();
    }
  }, [freezeWriteError, freezeReceiptError]);

  // Refetch paused status after toggle
  useEffect(() => {
    if (isPauseSuccess) {
      toast.success('Protocol pause status updated');
      refetchPaused();
      fetchRealMetrics();
    }
  }, [isPauseSuccess]);

  // Refetch treasury after update
  useEffect(() => {
    if (isTreasurySuccess) {
      toast.success('Treasury updated');
      refetchTreasury();
    }
  }, [isTreasurySuccess]);

  // Step 2 of add: when the mock price feed is deployed, register it on the oracle
  useEffect(() => {
    if (deployReceipt?.contractAddress && pendingAddCollateral.current) {
      const token = pendingAddCollateral.current as `0x${string}`;
      const feed = deployReceipt.contractAddress;
      toast.success('Price feed deployed, registering on oracle...');
      addPriceFeed({
        address: contracts.ChainlinkPriceOracle as `0x${string}`,
        abi: PRICE_ORACLE_ABI,
        functionName: 'addPriceFeed',
        args: [token, feed],
      });
    }
  }, [deployReceipt]);

  // Step 3 of add: when the feed is registered, call addCollateral
  useEffect(() => {
    if (addFeedReceipt && pendingAddCollateral.current) {
      const token = pendingAddCollateral.current as `0x${string}`;
      toast.success('Price feed registered, adding collateral...');
      addCollateral({
        address: contracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        functionName: 'addCollateral',
        args: [token],
      });
    }
  }, [addFeedReceipt]);

  // Add collateral success → also enable in vault
  useEffect(() => {
    if (addReceipt && pendingAddCollateral.current) {
      const token = pendingAddCollateral.current as `0x${string}`;
      pendingAddCollateral.current = '';
      toast.success('Collateral added, enabling in vault...');
      setNewCollateral('');
      setNewPrice('');
      setVaultCollateral({
        address: contracts.CollateralVault,
        abi: COLLATERAL_VAULT_ABI,
        functionName: 'setSupportedCollateral',
        args: [token, true],
      });
    }
  }, [addReceipt]);

  // Remove collateral success
  useEffect(() => {
    if (removeReceipt) {
      toast.success('Collateral removed successfully');
    }
  }, [removeReceipt]);

  // Set optimal path success
  useEffect(() => {
    if (isSetPathSuccess) {
      toast.success('Swap path registered');
      setSwapPathTokenA('');
      setSwapPathTokenB('');
    }
  }, [isSetPathSuccess]);

  const handleSetSwapPath = async () => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can set swap paths');
      return;
    }
    if (!swapPathTokenA || !isAddress(swapPathTokenA)) {
      toast.error('Invalid token A address');
      return;
    }
    if (!swapPathTokenB || !isAddress(swapPathTokenB)) {
      toast.error('Invalid token B address');
      return;
    }
    setOptimalPath({
      address: contracts.SwapRouter as `0x${string}`,
      abi: SWAP_ROUTER_ABI,
      functionName: 'setOptimalPath',
      args: [
        swapPathTokenA as `0x${string}`,
        swapPathTokenB as `0x${string}`,
        [swapPathTokenA as `0x${string}`, swapPathTokenB as `0x${string}`],
        swapPathFee,
      ],
    });
    toast.success('Registering swap path...');
  };

  const handleAddToWallet = async (tokenAddress: `0x${string}`, symbol: string, decimals: number) => {
    const ethereum = (window as any).ethereum;
    if (!ethereum) {
      toast.error('No wallet detected');
      return;
    }
    try {
      await ethereum.request({
        method: 'wallet_watchAsset',
        params: {
          type: 'ERC20',
          options: {
            address: tokenAddress,
            symbol: symbol,
            decimals: decimals,
          },
        },
      });
      toast.success(`${symbol} added to wallet`);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to add token to wallet');
    }
  };

  const handleAddCollateral = async () => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can add collateral');
      return;
    }
    if (!newCollateral || !isAddress(newCollateral)) {
      toast.error('Please enter a valid collateral address');
      return;
    }
    const priceValue = Number(newPrice);
    if (!newPrice || isNaN(priceValue) || priceValue <= 0) {
      toast.error('Please enter a valid initial price');
      return;
    }
    pendingAddCollateral.current = newCollateral;
    const priceWithDecimals = parseUnits(newPrice, 8);
    if (!walletClient) {
      pendingAddCollateral.current = '';
      toast.error('Wallet not ready');
      return;
    }
    try {
      const hash = await walletClient.deployContract({
        abi: MOCK_AGGREGATOR_ABI,
        bytecode: MOCK_AGGREGATOR_BYTECODE,
        args: [8, priceWithDecimals],
      });
      setDeployHash(hash);
      toast.success('Deploying price feed...');
    } catch (e: any) {
      pendingAddCollateral.current = '';
      toast.error(e?.message || 'Failed to deploy price feed');
    }
  };

  const handleRemoveCollateral = async (collateralAddress: string) => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can remove collateral');
      return;
    }
    removeCollateral({
      address: contracts.ProtocolEngine,
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'removeCollateral',
      args: [collateralAddress as `0x${string}`],
    });
    toast.success('Removing collateral...');
  };

  const handleTogglePause = async () => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can pause/resume protocol');
      return;
    }
    setPaused({
      address: contracts.ProtocolEngine,
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'setPaused',
      args: [!(paused ?? false)],
    });
    toast.success(paused ? 'Resuming protocol...' : 'Pausing protocol...');
  };

  const handleFreezeAccount = async () => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can freeze/unfreeze accounts');
      return;
    }
    if (!freezeAddress) {
      toast.error('Please enter an address');
      return;
    }

    const shouldFreeze = !isFrozen;
    setAccountFrozen({
      address: contracts.ProtocolEngine,
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'setAccountFrozen',
      args: [freezeAddress as `0x${string}`, shouldFreeze],
    });
    toast.success(shouldFreeze ? 'Freezing account...' : 'Unfreezing account...');
  };

  const handleUnfreezeAccount = async (accountAddress: string) => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can unfreeze accounts');
      return;
    }
    setAccountFrozen({
      address: contracts.ProtocolEngine,
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'setAccountFrozen',
      args: [accountAddress as `0x${string}`, false],
    });
    toast.success('Unfreezing account...');
  };

  const handleSetTreasury = async () => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can set treasury');
      return;
    }
    if (!newTreasury) {
      toast.error('Please enter a treasury address');
      return;
    }

    setTreasury({
      address: contracts.ProtocolEngine,
      abi: PROTOCOL_ENGINE_ABI,
      functionName: 'setTreasury',
      args: [newTreasury as `0x${string}`],
    });
    toast.success('Setting treasury address...');
    setNewTreasury('');
  };

  const handleAllowNFTContract = async () => {
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can allow NFT contracts');
      return;
    }
    if (!nftContractAddress) {
      toast.error('Please enter an NFT contract address');
      return;
    }

    allowNFT({
      address: contracts.IdentityAttribute,
      abi: IDENTITY_ATTRIBUTE_ABI,
      functionName: 'allowNFTContract',
      args: [nftContractAddress as `0x${string}`],
    });
    toast.success('Allowing NFT contract...');
    setNftContractAddress('');
  };

  // Build collateral assets dynamically
  const collateralAssets = supportedCollaterals
    .map((collateral) => {
      const info = collateralInfo[collateral];
      if (!info) return null;
      const balance = collateralBalances[collateral];

      const balanceStr = balance
        ? `${Number(formatUnits(balance, info.decimals)).toLocaleString()} ${info.symbol}`
        : `0 ${info.symbol}`;

      return {
        asset: info.symbol,
        icon: <TokenIcon symbol={info.symbol} size="sm" />,
        status: "Active",
        balance: balanceStr,
        address: collateral,
        decimals: info.decimals,
        isNative: info.isNative,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (!isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Connect Wallet</CardTitle>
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
          title="System Admin Console"
          description="Configure protocol parameters and manage governance."
          features={[
            "View and adjust collateral ratio, fees and other parameters",
            "Submit proposals via Governor + Timelock",
            "Execute approved governance changes",
            "View system monitoring metrics",
          ]}
          notes={[
            "Parameter changes go through governance proposals with a Timelock delay",
            "Only admin / governors can operate",
          ]}
        />
        {/* Header */}
        <header className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between max-w-7xl mx-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-amber-600 rounded-lg flex items-center justify-center">
                <Shield className="w-6 h-6 text-white" />
              </div>
              <span className="text-xl font-semibold text-gray-900">
                <span className="font-bold">STB</span> Stablecoin System
              </span>
            </div>
            <div className="flex items-center gap-4">
              <ScrollableNav items={getNavItems('/admin')} />
              <div className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-full">
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-orange-400 via-pink-600 to-purple-600" />
                <span className="text-sm font-medium text-gray-700">
                  {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Not Connected'}
                </span>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="rounded-full px-4 gap-2">
                    <span className="w-2 h-2 bg-green-600 rounded-full" />
                    <span className="text-sm font-medium">Connected</span>
                    <ChevronDown className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => setLocation('/did')}>View Details</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => disconnect()}>Disconnect</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
          {/* Protocol Status Section */}
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {/* Protocol Status Card */}
            <Card className="lg:col-span-1">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-gray-900">
                  Protocol Status
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-4 mb-4">
                  <Switch
                    checked={protocolActive}
                    onCheckedChange={handleTogglePause}
                    disabled={!isProtocolOwner || isPausing}
                    className="data-[state=checked]:bg-green-600 scale-150"
                  />
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 bg-green-600 rounded-full flex items-center justify-center">
                      <svg className="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>
                    <span className="text-2xl font-semibold text-green-600">
                      {protocolActive ? 'Active' : 'Paused'}
                    </span>
                  </div>
                </div>
                <p className="text-sm text-gray-500">
                  System is {protocolActive ? 'fully operational' : 'paused'}.
                </p>
              </CardContent>
            </Card>

            {/* Stats Cards */}
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 mb-2">
                  <Clock className="w-5 h-5 text-blue-600" />
                  <span className="text-sm text-gray-600">Last Updated</span>
                </div>
                <p className="text-2xl font-bold text-gray-900">{lastUpdateText}</p>
                <p className="text-sm text-gray-500 mt-1">Metrics refresh</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 mb-2">
                  <Coins className="w-5 h-5 text-orange-600" />
                  <span className="text-sm text-gray-600">Total Transactions</span>
                </div>
                <p className="text-4xl font-bold text-gray-900">{transactions.toLocaleString()}</p>
                <p className="text-sm text-gray-500 mt-1">Current period</p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 mb-2">
                  <Users className="w-5 h-5 text-blue-600" />
                  <span className="text-sm text-gray-600">Active Users</span>
                </div>
                <p className="text-4xl font-bold text-gray-900">{activeUsers.toLocaleString()}</p>
                <p className="text-sm text-gray-500 mt-1">Currently online</p>
              </CardContent>
            </Card>
          </div>

          {/* Emergency Controls and Collateral Management */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Emergency Controls */}
            <Card className="border-2 border-red-200 bg-red-100/30">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Emergency Controls
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {paused === false ? (
                  <Button
                    onClick={handleTogglePause}
                    disabled={isPausing || !isProtocolOwner}
                    className="w-full bg-red-600 hover:bg-red-600 text-white py-6 text-base font-medium"
                  >
                    <CirclePause className="w-5 h-5 mr-2" />
                    PAUSE PROTOCOL
                  </Button>
                ) : (
                  <Button
                    onClick={handleTogglePause}
                    disabled={isPausing || !isProtocolOwner}
                    className="w-full bg-green-600 hover:bg-green-600 text-white py-6 text-base font-medium"
                  >
                    <Play className="w-5 h-5 mr-2" />
                    RESUME PROTOCOL
                  </Button>
                )}
                <div className="flex gap-3 p-4 bg-red-100 rounded-lg">
                  <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-gray-700">
                    <span className="font-semibold text-red-600">WARNING:</span> Pausing the protocol will halt all minting, redeeming, and transfer operations immediately. Resume only after resolving critical issues. Action logs will be generated.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Collateral Management */}
            <Card className="border-2 border-blue-200">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Collateral Management
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="p-4 bg-blue-100 border border-blue-200 rounded-lg mb-4">
                  <p className="text-sm text-gray-700">
                    <strong>Note:</strong> The protocol owner can directly add or remove collaterals. Adding requires an initial USD price for the new token (8 decimal precision, e.g., 1.00 for stablecoins, 2000 for ETH).
                  </p>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-gray-600">Asset</TableHead>
                      <TableHead className="text-gray-600">Status</TableHead>
                      <TableHead className="text-gray-600">Balance</TableHead>
                      <TableHead className="text-gray-600">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoadingCollateral ? (
                      <>
                        {[1, 2, 3].map((i) => (
                          <TableRow key={i}>
                            <TableCell><div className="flex items-center gap-2"><Skeleton className="w-7 h-7 rounded-full" /><Skeleton className="h-4 w-16" /></div></TableCell>
                            <TableCell><Skeleton className="h-5 w-14 rounded-full" /></TableCell>
                            <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                            <TableCell><Skeleton className="h-8 w-20" /></TableCell>
                          </TableRow>
                        ))}
                      </>
                    ) : (
                      collateralAssets.map((asset) => (
                      <TableRow key={asset.address}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {asset.icon}
                            <span className="font-medium">{asset.asset}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge className="bg-green-100 text-green-700 hover:bg-green-100">
                            {asset.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium">{asset.balance}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {!asset.isNative && (
                              <Button
                                onClick={() => handleAddToWallet(asset.address, asset.asset, asset.decimals)}
                                variant="outline"
                                size="sm"
                                className="text-blue-600 border-blue-200 hover:bg-blue-100 hover:text-blue-600"
                                title="Add to wallet"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            <Button
                              onClick={() => handleRemoveCollateral(asset.address)}
                              disabled={!isProtocolOwner}
                              variant="outline"
                              size="sm"
                              className="text-red-600 border-red-200 hover:bg-red-100 hover:text-red-600"
                            >
                              Remove
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                    )}
                  </TableBody>
                </Table>
                <div className="flex gap-4 mt-6">
                  <div className="flex flex-col gap-3 flex-1">
                    <div className="flex gap-2">
                      <Input
                        placeholder="Token address (0x...)"
                        value={newCollateral}
                        onChange={(e) => setNewCollateral(e.target.value)}
                        disabled={!isProtocolOwner}
                        className={newCollateral.trim() && !isAddress(newCollateral) ? 'border-red-600' : ''}
                      />
                      <Button
                        onClick={handleAddCollateral}
                        disabled={!newCollateral || !isAddress(newCollateral) || !newPrice || isNaN(Number(newPrice)) || Number(newPrice) <= 0 || !isProtocolOwner || isDeploying || isAddingFeed || isAdding || isSettingVaultCollateral}
                        className="bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        {(isDeploying || isAddingFeed || isAdding || isSettingVaultCollateral) ? (
                          <span className="flex items-center gap-1">
                            <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            {isDeploying ? 'Step 1/3' : isAddingFeed ? 'Step 2/3' : isAdding ? 'Step 3/3' : 'Finalizing'}
                          </span>
                        ) : (
                          <>
                            <Plus className="w-4 h-4 mr-2" />
                            Add
                          </>
                        )}
                      </Button>
                    </div>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        placeholder="Initial USD price (e.g., 1.00 for stablecoin)"
                        value={newPrice}
                        onChange={(e) => setNewPrice(e.target.value)}
                        disabled={!isProtocolOwner}
                        min="0"
                        step="any"
                      />
                    </div>
                    {newCollateral.trim() && !isAddress(newCollateral) && (
                      <p className="text-red-600 text-xs">Invalid token address</p>
                    )}
                    {newPrice && (isNaN(Number(newPrice)) || Number(newPrice) <= 0) && (
                      <p className="text-red-600 text-xs">Price must be a positive number</p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Account Management and Treasury */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Account Management */}
            <Card className="border-2 border-purple-200">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Account Management
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-purple-100 border border-purple-200 rounded-lg">
                  <p className="text-sm text-gray-700">
                    <strong>Note:</strong> Freezing an account will prevent it from minting, redeeming, or transferring STB tokens. Use this feature only for security reasons.
                  </p>
                </div>
                <div className="flex gap-2 flex-col">
                  <div className="flex gap-2">
                  <Input
                    placeholder="Enter address to freeze/unfreeze..."
                    value={freezeAddress}
                    onChange={(e) => setFreezeAddress(e.target.value)}
                    className={`flex-1 ${freezeAddress.trim() && !isAddress(freezeAddress) ? 'border-red-600' : ''}`}
                    disabled={!isProtocolOwner}
                  />
                  <Button
                    onClick={handleFreezeAccount}
                    disabled={!freezeAddress || !isAddress(freezeAddress) || !isProtocolOwner}
                    className={isFrozen ? "bg-green-600 hover:bg-green-600 text-white" : "bg-red-600 hover:bg-red-600 text-white"}
                  >
                    {isFrozen ? 'Unfreeze' : 'Freeze'}
                  </Button>
                  </div>
                  {freezeAddress.trim() && !isAddress(freezeAddress) && (
                    <p className="text-red-600 text-xs">Invalid Ethereum address</p>
                  )}
                </div>
                {freezeAddress && (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-gray-600">Status:</span>
                    <Badge className={isFrozen ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}>
                      {isFrozen ? 'Frozen' : 'Active'}
                    </Badge>
                  </div>
                )}
                <div className="text-sm text-gray-600">
                  <strong>Current Treasury:</strong>{' '}
                  <span className="font-mono">
                    {treasury ? `${treasury.slice(0, 6)}...${treasury.slice(-4)}` : 'Loading...'}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Treasury (Fee Collector) Management */}
            <Card className="border-2 border-amber-200">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Treasury (Fee Collector) Management
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-amber-100 border border-amber-200 rounded-lg">
                  <p className="text-sm text-gray-700">
                    <strong>Note:</strong> The treasury receives 80% of minting/redemption fees (staker share). The remaining 20% goes to the protocol owner. Only change if necessary.
                  </p>
                </div>
                <div className="flex gap-2 flex-col">
                  <div className="flex gap-2">
                  <Input
                    placeholder="Enter new treasury address..."
                    value={newTreasury}
                    onChange={(e) => setNewTreasury(e.target.value)}
                    className={`flex-1 ${newTreasury.trim() && !isAddress(newTreasury) ? 'border-red-600' : ''}`}
                    disabled={!isProtocolOwner}
                  />
                  <Button
                    onClick={handleSetTreasury}
                    disabled={!newTreasury || !isAddress(newTreasury) || !isProtocolOwner}
                    className="bg-amber-600 hover:bg-amber-600 text-white"
                  >
                    Update
                  </Button>
                  </div>
                  {newTreasury.trim() && !isAddress(newTreasury) && (
                    <p className="text-red-600 text-xs">Invalid Ethereum address</p>
                  )}
                </div>
                <div className="text-sm text-gray-600">
                  <strong>Current Treasury:</strong>{' '}
                  <span className="font-mono">
                    {treasury ? `${treasury.slice(0, 6)}...${treasury.slice(-4)}` : 'Loading...'}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* NFT Avatar Whitelist */}
            <Card className="border-purple-200">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Image className="w-5 h-5 text-purple-600" />
                  NFT Avatar Whitelist
                </CardTitle>
                <Badge variant="outline" className="text-xs">DID Feature</Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-purple-100 border border-purple-200 rounded-lg">
                  <p className="text-sm text-gray-700">
                    <strong>Note:</strong> Only whitelisted NFT contracts can be used as profile pictures. Add ERC721 or ERC1155 contract addresses here.
                  </p>
                </div>
                <div className="flex gap-2 flex-col">
                  <div className="flex gap-2">
                  <Input
                    placeholder="Enter NFT contract address (0x...)"
                    value={nftContractAddress}
                    onChange={(e) => setNftContractAddress(e.target.value)}
                    className={`flex-1 ${nftContractAddress.trim() && !isAddress(nftContractAddress) ? 'border-red-600' : ''}`}
                    disabled={!isProtocolOwner}
                  />
                  <Button
                    onClick={handleAllowNFTContract}
                    disabled={!nftContractAddress || !isAddress(nftContractAddress) || !isProtocolOwner}
                    className="bg-purple-600 hover:bg-purple-600 text-white"
                  >
                    Allow
                  </Button>
                  </div>
                  {nftContractAddress.trim() && !isAddress(nftContractAddress) && (
                    <p className="text-red-600 text-xs">Invalid Ethereum address</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Swap Router Path Configuration */}
            <Card className="border-2 border-emerald-200">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Swap Router Paths
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-emerald-100 border border-emerald-200 rounded-lg">
                  <p className="text-sm text-gray-700">
                    <strong>Note:</strong> New collateral tokens need swap paths registered before they can be traded. This registers a direct swap route on the SwapRouter contract.
                  </p>
                </div>
                <div className="flex flex-col gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Token A (From)</label>
                    <select
                      value={swapPathTokenA}
                      onChange={(e) => setSwapPathTokenA(e.target.value)}
                      disabled={!isProtocolOwner}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white disabled:bg-gray-100 disabled:cursor-not-allowed"
                    >
                      <option value="">Select token...</option>
                      {supportedCollaterals.map((addr) => {
                        const info = collateralInfo[addr];
                        return (
                          <option key={addr} value={addr}>
                            {info?.symbol || `${addr.slice(0, 8)}...`}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Token B (To)</label>
                    <select
                      value={swapPathTokenB}
                      onChange={(e) => setSwapPathTokenB(e.target.value)}
                      disabled={!isProtocolOwner}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white disabled:bg-gray-100 disabled:cursor-not-allowed"
                    >
                      <option value="">Select token...</option>
                      {supportedCollaterals.map((addr) => {
                        const info = collateralInfo[addr];
                        return (
                          <option key={addr} value={addr}>
                            {info?.symbol || `${addr.slice(0, 8)}...`}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Fee Tier</label>
                    <div className="flex gap-2">
                      {[500, 3000, 10000].map((fee) => (
                        <Badge
                          key={fee}
                          variant={swapPathFee === fee ? 'default' : 'outline'}
                          className="cursor-pointer"
                          onClick={() => setSwapPathFee(fee)}
                        >
                          {fee / 10000}%
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <Button
                    onClick={handleSetSwapPath}
                    disabled={!swapPathTokenA || !swapPathTokenB || !isProtocolOwner || isSettingPath}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {isSettingPath ? (
                      <span className="flex items-center gap-1">
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Registering...
                      </span>
                    ) : (
                      'Register Path'
                    )}
                  </Button>
                  {swapPathTokenA && swapPathTokenB && swapPathTokenA === swapPathTokenB && (
                    <p className="text-red-600 text-xs">Token A and B must be different</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </main>

        {/* Footer */}
        <footer className="border-t border-gray-200 bg-white mt-8">
          <div className="max-w-7xl mx-auto px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-sm text-gray-500">
              Copyright © 2026 Stablecoin System
            </p>
            <div className="flex items-center gap-4">
              <span className="text-sm text-gray-500">
                Documentation
              </span>
              <span className="text-gray-300">·</span>
              <span className="text-sm text-gray-500">
                Support
              </span>
              <span className="text-gray-300">·</span>
              <span className="text-sm text-gray-500">
                System Logs
              </span>
            </div>
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}

