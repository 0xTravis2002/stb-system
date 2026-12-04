import { useAccount, useReadContract, usePublicClient, useDisconnect } from 'wagmi';
import { useLocation } from 'wouter';
import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import WalletConnectButton from '@/components/WalletConnectButton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getContracts, PROTOCOL_ENGINE_ABI, ERC20_ABI } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { useCollaterals } from '@/hooks/useCollaterals';
import { formatEther, formatUnits } from 'viem';
import { toast } from 'sonner';
import {
  Shield,
  Users,
  Lock,
  AlertTriangle,
  CheckCircle,
  Calendar,
  FileText,
  Copy,
  ChevronDown,
  RefreshCw,
  Info,
  Download,
} from 'lucide-react';


export default function Regulator() {
  const { address, isConnected } = useAccount();
  const contracts = getContracts();
  const publicClient = usePublicClient();
  const { disconnect } = useDisconnect();
  const [, setLocation] = useLocation();
  const [regulatoryEvents, setRegulatoryEvents] = useState<any[]>([]);
  const [reportType, setReportType] = useState('monthly');
  const [isReportTypeOpen, setIsReportTypeOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [viewingMetric, setViewingMetric] = useState<string | null>(null);
  const [totalUsers, setTotalUsers] = useState(0);
  const [frozenAccounts, setFrozenAccounts] = useState(0);
  const [flaggedTransactions, setFlaggedTransactions] = useState(0);
  const [transactionPage, setTransactionPage] = useState(0);
  const TXS_PER_PAGE = 10;
  const [realTransactions, setRealTransactions] = useState<any[]>([]);

  const [totalTransactionCount, setTotalTransactionCount] = useState(0);
  const [isLoadingTransactions, setIsLoadingTransactions] = useState(false);
  const [complianceScore, setComplianceScore] = useState(0);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(true);
  const { supportedCollaterals, collateralInfo, isLoading: isLoadingCollateral } = useCollaterals();

  // Convert date string to approximate block number (~12s block time)
  const getBlockFromDate = useCallback((dateStr: string, currentBlock: bigint, defaultBlocks = 1000): bigint => {
    if (!dateStr) return currentBlock - BigInt(defaultBlocks);
    const targetDate = new Date(dateStr);
    const diffSeconds = Math.max(0, (Date.now() - targetDate.getTime()) / 1000);
    const blocksAgo = BigInt(Math.floor(diffSeconds / 12));
    if (blocksAgo <= 0n) return currentBlock - BigInt(defaultBlocks);
    return currentBlock - blocksAgo;
  }, []);

  // Export transactions to CSV
  const exportToCSV = () => {
    if (realTransactions.length === 0) {
      toast.error('No transactions to export');
      return;
    }

    const headers = ['TxHash', 'From', 'To', 'Amount', 'Status', 'Block Number'];
    const csvContent = [
      headers.join(','),
      ...realTransactions.map(tx => [
        tx.txHash || 'N/A',
        tx.from || 'N/A',
        tx.to || 'N/A',
        tx.amount,
        tx.status,
        tx.blockNumber?.toString() || 'N/A'
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `transaction_report_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success('Report exported successfully');
  };

  // Generate compliance report
  const generateComplianceReport = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      reportType: reportType,
      period: startDate && endDate ? `${startDate} to ${endDate}` : (startDate ? `Since ${startDate}` : 'Last 1,000 blocks'),
      stbTotalSupply: stbTotalSupply ? formatEther(stbTotalSupply as bigint) : '0',
      protocolStatus: paused ? 'Paused' : 'Active',
      totalUsers: totalUsers,
      frozenAccountsCount: frozenAccounts,
      complianceScore: complianceScore,
      complianceScoreNote: '(UI estimate — not stored on-chain)',
      totalTransactions: realTransactions.length,
      flaggedTransactions: realTransactions.filter(tx => tx.status === 'Large').length,
    };

    const reportContent = Object.entries(report)
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n');

    const blob = new Blob([reportContent], { type: 'text/plain;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `compliance_report_${new Date().toISOString().split('T')[0]}.txt`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success('Compliance report generated successfully');
  };

  // Fetch real metrics from blockchain
  const fetchRealMetrics = useCallback(async () => {
    if (!publicClient) return;

    try {
      const currentBlock = await publicClient.getBlockNumber();
      const fromBlock = getBlockFromDate(startDate, currentBlock, 1_000);
      // Fetch STB Transfer events to count unique holders
      const stbTransferLogs = await publicClient.getLogs({
        address: contracts.STB as `0x${string}`,
        event: {
          type: 'event',
          name: 'Transfer',
          inputs: [
            { type: 'address', name: 'from', indexed: true },
            { type: 'address', name: 'to', indexed: true },
            { type: 'uint256', name: 'value', indexed: false },
          ],
        },
        fromBlock,
        toBlock: 'latest',
      });

      // Count unique addresses that have held STB
      const uniqueAddresses = new Set<string>();
      stbTransferLogs.forEach(log => {
        if (log.args.from && log.args.from !== '0x0000000000000000000000000000000000000000') {
          uniqueAddresses.add(log.args.from.toLowerCase());
        }
        if (log.args.to && log.args.to !== '0x0000000000000000000000000000000000000000') {
          uniqueAddresses.add(log.args.to.toLowerCase());
        }
      });
      setTotalUsers(uniqueAddresses.size);

      // Fetch AccountFrozen events to count currently frozen accounts
      const frozenLogs = await publicClient.getLogs({
        address: contracts.ProtocolEngine as `0x${string}`,
        event: {
          type: 'event',
          name: 'AccountFrozen',
          inputs: [
            { type: 'address', name: 'account', indexed: true },
            { type: 'bool', name: 'frozen', indexed: false },
          ],
        },
        fromBlock,
        toBlock: 'latest',
      });

      // Count currently frozen accounts (frozen = true)
      const frozenAccountsSet = new Set<string>();
      frozenLogs.forEach(log => {
        if (log.args.frozen && log.args.account) {
          frozenAccountsSet.add(log.args.account.toLowerCase());
        } else if (!log.args.frozen && log.args.account) {
          // Remove from set if unfrozen
          frozenAccountsSet.delete(log.args.account.toLowerCase());
        }
      });
      setFrozenAccounts(frozenAccountsSet.size);
      setIsLoadingMetrics(false);
    } catch {
      // Expected on free RPC tiers
      setIsLoadingMetrics(false);
    }
  }, [publicClient]);

  // System address -> readable label
  const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
  const getSystemLabel = (addr: string): string | null => {
    const a = addr.toLowerCase();
    const map: Record<string, string> = {
      [contracts.ProtocolEngine.toLowerCase()]: 'Engine',
      [contracts.CollateralVault.toLowerCase()]: 'Vault',
      [contracts.STB.toLowerCase()]: 'STB',
      [contracts.GOV.toLowerCase()]: 'GOV',
      [contracts.GOVStaking.toLowerCase()]: 'Staking',
      [contracts.SwapRouter.toLowerCase()]: 'Swap',
      [contracts.LiquidityMining.toLowerCase()]: 'LP Mining',
      [contracts.GOVRewardDistributor.toLowerCase()]: 'Rewards',
      [contracts.ProtocolTreasury.toLowerCase()]: 'Treasury',
      [contracts.Governor.toLowerCase()]: 'Governor',
      [contracts.Timelock.toLowerCase()]: 'Timelock',
    };
    return map[a] || null;
  };

  const classifyTransfer = (from: string, to: string) => {
    if (from === ZERO_ADDR) return { type: 'Mint', color: 'bg-blue-100 text-blue-700' };
    if (to === ZERO_ADDR) return { type: 'Burn', color: 'bg-red-100 text-red-700' };
    const fl = getSystemLabel(from);
    const tl = getSystemLabel(to);
    if (fl || tl) return { type: 'Protocol', color: 'bg-purple-100 text-purple-700' };
    return { type: 'Transfer', color: 'bg-green-100 text-green-700' };
  };

  // Query real transactions from blockchain
  const fetchRealTransactions = useCallback(async () => {
    if (!publicClient) return;

    setIsLoadingTransactions(true);
    try {
      const currentBlock = await publicClient.getBlockNumber();
      const fromBlock = getBlockFromDate(startDate, currentBlock, 1_000);
      const allTransactions: any[] = [];
      // Build token contracts dynamically: STB, GOV, and all supported collaterals
      const tokenContracts = [
        { name: 'STB', address: contracts.STB, decimals: 18 },
        { name: 'GOV', address: contracts.GOV, decimals: 18 },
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
            fromBlock,
            toBlock: 'latest',
          });

          for (const log of logs) {
            const fromAddr = (log.args.from as string) || ZERO_ADDR;
            const toAddr = (log.args.to as string) || ZERO_ADDR;
            const raw = Number(formatUnits(log.args.value || BigInt(0), token.decimals));
            const isLarge = raw > 10000;
            const cls = classifyTransfer(fromAddr, toAddr);
            const fl = getSystemLabel(fromAddr);
            const tl = getSystemLabel(toAddr);

            allTransactions.push({
              txHash: log.transactionHash,
              from: fromAddr,
              to: toAddr,
              fromLabel: fl,
              toLabel: tl,
              amount: `${raw.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${token.name}`,
              type: cls.type,
              typeColor: cls.color,
              status: isLarge ? 'Large' : 'Normal',
              statusColor: isLarge ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700',
              blockNumber: log.blockNumber,
            });
          }
        } catch {
          // Expected on free RPC tiers
        }
      }

      allTransactions.sort((a, b) => Number(b.blockNumber) - Number(a.blockNumber));
      setTotalTransactionCount(allTransactions.length);
      setRealTransactions(allTransactions.slice(0, 50));
      setTransactionPage(0);

      const largeCount = allTransactions.filter(tx => tx.status === 'Large').length;
      setFlaggedTransactions(largeCount);
    } catch {
      // Expected on free RPC tiers — no archive data, rate limits
      toast.error('Failed to load transaction data (RPC limited)');
    } finally {
      setIsLoadingTransactions(false);
    }
  }, [publicClient, startDate, contracts, supportedCollaterals, collateralInfo, getBlockFromDate]);

  // Fetch transactions when connected
  useEffect(() => {
    if (isConnected && publicClient) {
      fetchRealTransactions();
      fetchRealMetrics();
    }
  }, [isConnected, publicClient, fetchRealTransactions, fetchRealMetrics]);

  // Listen for protocol events for real-time updates
  useEffect(() => {
    if (!publicClient) return;

    const setupEventListeners = () => {
      const unwatchFrozen = publicClient.watchContractEvent({
        address: contracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        eventName: 'AccountFrozen',
        onLogs: () => {
          toast.success('Account status updated');
          fetchRealTransactions();
          fetchRealMetrics();
        },
      });

      const unwatchPaused = publicClient.watchContractEvent({
        address: contracts.ProtocolEngine,
        abi: PROTOCOL_ENGINE_ABI,
        eventName: 'Paused',
        onLogs: () => {
          toast.warning('Protocol paused');
        },
      });

      return () => {
        if (unwatchFrozen) unwatchFrozen();
        if (unwatchPaused) unwatchPaused();
      };
    };

    const cleanup = setupEventListeners();

    return () => {
      if (cleanup) cleanup();
    };
  }, [publicClient]);

  // Read protocol data
  const { data: stbTotalSupply } = useReadContract({
    address: contracts.STB,
    abi: ERC20_ABI,
    functionName: 'totalSupply',
  });

  const { data: paused } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'paused',
  });

  const { data: protocolOwner } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'owner',
  });

  // Check if user is protocol owner
  const isProtocolOwner = address && protocolOwner 
    ? address.toLowerCase() === protocolOwner.toLowerCase() 
    : false;

  // Calculate compliance score based on real metrics
  useEffect(() => {
    if (totalUsers > 0) {
      // Calculate compliance score based on:
      // - Frozen accounts ratio (lower is better)
      // - Flagged transactions ratio (lower is better)
      // - Protocol status (active is better)
      
      const frozenRatio = frozenAccounts / totalUsers;
      const flaggedRatio = flaggedTransactions / Math.max(totalTransactionCount, 1);
      const protocolStatusBonus = paused ? 0 : 10;
      
      // Base score of 100, subtract penalties
      let score = 100;
      score -= frozenRatio * 30; // Up to 30% penalty for frozen accounts
      score -= flaggedRatio * 20; // Up to 20% penalty for flagged transactions
      score += protocolStatusBonus; // Bonus for active protocol
      
      // Ensure score is between 0 and 100
      score = Math.max(0, Math.min(100, score));
      
      setComplianceScore(Math.round(score));
    }
  }, [totalUsers, frozenAccounts, flaggedTransactions, totalTransactionCount, paused]);

  // Fetch regulatory events from blockchain
  const fetchRegulatoryEvents = useCallback(async () => {
    if (!publicClient) return;

    try {
      const currentBlock = await publicClient.getBlockNumber();
      const fromBlock = getBlockFromDate(startDate, currentBlock, 1_000);
      const events: any[] = [];

      // Fetch AccountFrozen events
      const frozenLogs = await publicClient.getLogs({
        address: contracts.ProtocolEngine as `0x${string}`,
        event: {
          type: 'event',
          name: 'AccountFrozen',
          inputs: [
            { type: 'address', name: 'account', indexed: true },
            { type: 'bool', name: 'frozen', indexed: false },
          ],
        },
        fromBlock,
        toBlock: 'latest',
      });

      frozenLogs.forEach(log => {
        events.push({
          type: log.args.frozen ? 'Account Frozen' : 'Account Unfrozen',
          address: log.args.account,
          frozen: log.args.frozen,
          blockNumber: log.blockNumber,
          timestamp: new Date().toISOString(),
        });
      });

      // Sort by block number descending
      events.sort((a, b) => Number(b.blockNumber) - Number(a.blockNumber));
      setRegulatoryEvents(events.slice(0, 20));
    } catch {
      // Expected on free RPC tiers
    }
  }, [publicClient]);

  // Fetch events when connected
  useEffect(() => {
    if (isConnected && publicClient) {
      fetchRegulatoryEvents();
    }
  }, [isConnected, publicClient, fetchRegulatoryEvents]);

  const statCards = [
    {
      title: 'Total Users',
      value: totalUsers.toLocaleString(),
      subtitle: 'Unique protocol users',
      subtitleColor: 'text-emerald-600',
      icon: <Users className="w-5 h-5 text-blue-600" />,
      borderColor: 'border-t-4 border-t-blue-600',
      key: 'total-users',
      description: 'Total number of unique users interacting with the protocol.',
      details: {
        'Current Users': totalUsers.toLocaleString(),
      },
    },
    {
      title: 'Frozen Accounts',
      value: frozenAccounts.toString(),
      subtitle: frozenAccounts > 0 ? `${frozenAccounts} account(s) under freeze` : 'All accounts compliant',
      subtitleColor: 'text-amber-600',
      icon: <Lock className="w-5 h-5 text-amber-600" />,
      borderColor: 'border-t-4 border-t-amber-600',
      key: 'frozen-accounts',
      description: 'Accounts currently frozen due to suspicious activity or compliance issues.',
      details: {
        'Frozen Count': frozenAccounts.toString(),
      },
    },
    {
      title: 'Flagged Transactions',
      value: flaggedTransactions.toString(),
      subtitle: flaggedTransactions > 0 ? `${flaggedTransactions} transaction(s) require review` : 'All transactions clear',
      subtitleColor: 'text-red-600',
      icon: <AlertTriangle className="w-5 h-5 text-red-600" />,
      borderColor: 'border-t-4 border-t-red-600',
      key: 'flagged-transactions',
      description: 'Transactions flagged for suspicious activity or compliance violations.',
      details: {
        'Flagged Count': flaggedTransactions.toString(),
      },
    },
    {
      title: 'Compliance Score',
      value: `${complianceScore}%`,
      subtitle: 'Estimate based on on-chain data',
      subtitleColor: 'text-gray-500',
      icon: <CheckCircle className="w-5 h-5 text-emerald-600" />,
      borderColor: 'border-t-4 border-t-emerald-600',
      key: 'compliance-score',
      description: 'Overall compliance score based on on-chain regulatory adherence.',
      details: {
        'Current Score': `${complianceScore}%`,
      },
    },
  ];

  if (!isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Connect Wallet</CardTitle>
            <CardDescription>
              Please connect your wallet to access the regulator dashboard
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
    <div className="min-h-screen bg-gray-100">
      <PageGuide
        title="Regulator Console"
        description="A read-only compliance view of the protocol. Monitor pause/freeze status, review on-chain transactions and export audit reports."
        features={[
          "View compliance score and system metrics",
          "Monitor protocol pause / freeze status",
          "Track and review on-chain transactions",
          "Export transaction CSV and generate compliance reports",
        ]}
        notes={[
          "Compliance reports are generated locally and downloaded as files",
          "Freeze / pause affects user minting and redeeming",
        ]}
      />
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-red-600 rounded-lg flex items-center justify-center">
              <Shield className="w-6 h-6 text-white" />
            </div>
            <span className="text-xl font-semibold text-gray-900">
              <span className="font-bold">STB</span>{' '}
              <span className="text-gray-400">Stablecoin System</span>
            </span>
          </div>
          <div className="flex items-center gap-4">
            <ScrollableNav items={getNavItems('/regulator')} />
            <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 border border-gray-200 rounded-full">
              <div className="w-6 h-6 rounded-full bg-gradient-to-br from-orange-400 via-pink-600 to-purple-600" />
              <span className="text-sm font-medium text-gray-700">
                {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Not Connected'}
              </span>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="bg-white gap-2">
                  <span className="w-2 h-2 bg-green-600 rounded-full" />
                  <span className="text-sm font-medium">Connected</span>
                  <ChevronDown className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={() => setLocation('/did')}>View Profile</DropdownMenuItem>
                <DropdownMenuItem onClick={() => disconnect()}>Disconnect</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* Stat Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {isLoadingMetrics ? (
            <>
              {[1, 2, 3, 4].map((i) => (
                <Card key={i} className="border-t-4 border-t-gray-300">
                  <CardContent className="pt-6 px-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <Skeleton className="w-5 h-5 rounded" />
                        <Skeleton className="h-4 w-24" />
                      </div>
                      <Skeleton className="h-4 w-20" />
                    </div>
                    <Skeleton className="h-10 w-20 mb-1" />
                    <Skeleton className="h-4 w-32" />
                  </CardContent>
                </Card>
              ))}
            </>
          ) : (
            statCards.map((card) => (
            <Card key={card.key} className={card.borderColor}>
              <CardContent className="pt-6 px-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    {card.icon}
                    <span className="text-sm text-gray-600">{card.title}</span>
                  </div>
                  <button
                    onClick={() => setViewingMetric(card.key)}
                    className="text-xs text-gray-500 hover:text-gray-700 flex items-center gap-1"
                  >
                    <Info className="w-3 h-3" />
                    View Details
                  </button>
                </div>
                <p className="text-3xl lg:text-4xl font-bold text-gray-900 truncate">{card.value}</p>
                <p className={`text-sm ${card.subtitleColor} mt-1`}>{card.subtitle}</p>
              </CardContent>
            </Card>
          ))
          )}
        </div>

        {/* Regulatory Event Log and Transaction Monitoring */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Regulatory Event Log */}
          <Card className="border-t-4 border-t-purple-600">
            <CardHeader>
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-purple-600" />
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Regulatory Event Log
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-gray-600">Event Type</TableHead>
                    <TableHead className="text-gray-600">Address</TableHead>
                    <TableHead className="text-gray-600">Block</TableHead>
                    <TableHead className="text-gray-600">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {regulatoryEvents.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-8 text-gray-500">
                        No regulatory events found
                      </TableCell>
                    </TableRow>
                  ) : (
                    regulatoryEvents.map((event, index) => (
                      <TableRow key={index}>
                        <TableCell className="font-medium">{event.type}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {event.address ? `${event.address.slice(0, 6)}...${event.address.slice(-4)}` : 'N/A'}
                        </TableCell>
                        <TableCell className="text-xs">#{event.blockNumber?.toString()}</TableCell>
                        <TableCell>
                          <Badge className={event.frozen ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}>
                            {event.frozen ? 'Frozen' : 'Active'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Transaction Monitoring */}
          <Card className="border-t-4 border-t-blue-600">
            <CardHeader className="flex flex-row items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-5 h-5 text-blue-600" />
                <CardTitle className="text-lg font-semibold text-gray-900">
                  Transaction Monitoring
                </CardTitle>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={exportToCSV}
                  disabled={realTransactions.length === 0}
                  variant="outline"
                  size="sm"
                  className="gap-2"
                >
                  <Download className="w-4 h-4" />
                  Export CSV
                </Button>
                <Button
                  onClick={fetchRealTransactions}
                  disabled={isLoadingTransactions}
                  variant="outline"
                  size="sm"
                  className="gap-2"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingTransactions ? 'animate-spin' : ''}`} />
                  Refresh
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm font-medium text-gray-700 mb-4">Recent Transactions</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-gray-600">Type</TableHead>
                    <TableHead className="text-gray-600">TxHash</TableHead>
                    <TableHead className="text-gray-600">From</TableHead>
                    <TableHead className="text-gray-600">To</TableHead>
                    <TableHead className="text-gray-600">Amount</TableHead>
                    <TableHead className="text-gray-600">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingTransactions ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8">
                        <div className="flex items-center justify-center gap-2">
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          Loading transactions...
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : realTransactions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-gray-500">
                        No transactions found
                      </TableCell>
                    </TableRow>
                  ) : (
                    (() => {
                      const totalPages = Math.max(1, Math.ceil(realTransactions.length / TXS_PER_PAGE));
                      const safePage = Math.min(transactionPage, totalPages - 1);
                      const start = safePage * TXS_PER_PAGE;
                      const pageTxs = realTransactions.slice(start, start + TXS_PER_PAGE);

                      return (
                        <>
                          {pageTxs.map((tx, i) => (
                            <TableRow key={`${tx.txHash}-${start + i}`}>
                              <TableCell>
                                <Badge className={tx.typeColor + ' text-xs'}>{tx.type}</Badge>
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-1">
                                  <span className="font-medium font-mono text-xs">
                                    {tx.txHash ? `${tx.txHash.slice(0, 8)}...${tx.txHash.slice(-6)}` : 'N/A'}
                                  </span>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    onClick={() => navigator.clipboard.writeText(tx.txHash || '')}
                                  >
                                    <Copy className="w-3 h-3 text-gray-400" />
                                  </Button>
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {tx.fromLabel ? (
                                  <span>
                                    <span className="text-purple-600 font-medium">{tx.fromLabel}</span>
                                    <span className="text-gray-400"> ({tx.from.slice(0, 6)}...{tx.from.slice(-4)})</span>
                                  </span>
                                ) : (
                                  tx.from === ZERO_ADDR ? <span className="text-gray-400">Zero Address</span> :
                                  `${tx.from.slice(0, 6)}...${tx.from.slice(-4)}`
                                )}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {tx.toLabel ? (
                                  <span>
                                    <span className="text-purple-600 font-medium">{tx.toLabel}</span>
                                    <span className="text-gray-400"> ({tx.to.slice(0, 6)}...{tx.to.slice(-4)})</span>
                                  </span>
                                ) : (
                                  tx.to === ZERO_ADDR ? <span className="text-gray-400">Zero Address</span> :
                                  `${tx.to.slice(0, 6)}...${tx.to.slice(-4)}`
                                )}
                              </TableCell>
                              <TableCell className="font-medium text-sm">{tx.amount}</TableCell>
                              <TableCell>
                                <Badge className={tx.statusColor + ' text-xs'}>{tx.status}</Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                          {totalPages > 1 && (
                            <TableRow>
                              <TableCell colSpan={6} className="text-center py-3">
                                <div className="flex items-center justify-center gap-3">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setTransactionPage(p => Math.max(0, p - 1))}
                                    disabled={transactionPage === 0}
                                  >
                                    Prev
                                  </Button>
                                  <span className="text-sm text-gray-500">
                                    {safePage + 1} / {totalPages} (total {realTransactions.length})
                                  </span>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setTransactionPage(p => Math.min(totalPages - 1, p + 1))}
                                    disabled={safePage >= totalPages - 1}
                                  >
                                    Next
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      );
                    })()
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        {/* Generate Reports */}
        <Card className="border-t-4 border-t-amber-600">
          <CardHeader>
            <CardTitle className="text-lg font-semibold text-gray-900">Generate Reports</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div className="space-y-2">
                <label className="text-sm text-gray-700">Start Date</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="pl-10 bg-white"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm text-gray-700">End Date</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="pl-10 bg-white"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm text-gray-700">Report Type</label>
                <Select 
                  value={reportType} 
                  onValueChange={setReportType}
                  open={isReportTypeOpen}
                  onOpenChange={setIsReportTypeOpen}
                >
                  <SelectTrigger className="bg-white">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Daily</SelectItem>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button 
                onClick={generateComplianceReport}
                className="bg-amber-600 hover:bg-amber-600 text-white gap-2"
              >
                <FileText className="w-4 h-4" />
                Generate Report
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>

      {/* Regulatory Metric Details Modal */}
      {viewingMetric && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle>
                {(() => {
                  const metric = statCards.find(m => m.key === viewingMetric);
                  return metric ? metric.title : 'Regulatory Metric Details';
                })()}
              </CardTitle>
              <CardDescription>
                {(() => {
                  const metric = statCards.find(m => m.key === viewingMetric);
                  return metric ? metric.description : 'Detailed regulatory metric information';
                })()}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <h4 className="font-medium">Metric Information</h4>
                <div className="text-sm space-y-1">
                  {(() => {
                    const metric = statCards.find(m => m.key === viewingMetric);
                    return metric ? Object.entries(metric.details).map(([key, value]) => (
                      <div key={key} className="flex justify-between">
                        <span className="text-gray-500">{key}:</span>
                        <span className="font-medium">{value}</span>
                      </div>
                    )) : null;
                  })()}
                </div>
              </div>
              <div className="pt-4">
                <Button 
                  onClick={() => setViewingMetric(null)}
                  className="w-full"
                >
                  Close
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
