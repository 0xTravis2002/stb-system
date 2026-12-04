import { useAccount, useReadContract, usePublicClient } from 'wagmi';
import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
import { getContracts, PROTOCOL_ENGINE_ABI, ERC20_ABI, PRICE_ORACLE_ABI, COLLATERAL_VAULT_ABI } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { useCollaterals } from '@/hooks/useCollaterals';
import { formatEther, formatUnits } from 'viem';
import { toast } from 'sonner';

import {
  Shield,
  TrendingUp,
  TrendingDown,
  Activity,
  Filter,
  ChevronDown,
  AlertTriangle,
  Gauge,
  Zap,
  Info,
  ArrowRight,
  Loader2,
} from 'lucide-react';

// Mini line chart component
function MiniLineChart({ color, data }: { color: string; data: number[] }) {
  if (!data || data.length < 2) {
    return (
      <svg width="100%" height="35" viewBox="0 0 100 35" preserveAspectRatio="none" className="mt-2">
        <polyline points="" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;

  const points = data
    .map((value, index) => {
      const x = (index / (data.length - 1)) * 100;
      const y = 30 - ((value - min) / range) * 25;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg width="100%" height="35" viewBox="0 0 100 35" preserveAspectRatio="none" className="mt-2">
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Gauge chart component
function GaugeChart({ value, label, target }: { value: number; label: string; target?: number }) {
  const angle = (value / 100) * 180 - 90;
  const targetValue = target ?? 150; // Default to 150% if not provided

  return (
    <div className="relative w-80 h-44 mx-auto">
      <svg viewBox="0 0 200 110" className="w-full h-full">
        {/* Background arc segments */}
        <defs>
          <linearGradient id="gaugeGradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#22c55e" />
            <stop offset="30%" stopColor="#84cc16" />
            <stop offset="50%" stopColor="#eab308" />
            <stop offset="70%" stopColor="#f97316" />
            <stop offset="100%" stopColor="#ef4444" />
          </linearGradient>
        </defs>

        {/* Gauge background */}
        <path
          d="M 20 100 A 80 80 0 0 1 180 100"
          fill="none"
          stroke="url(#gaugeGradient)"
          strokeWidth="12"
          strokeLinecap="round"
        />

        {/* Needle */}
        <g transform={`rotate(${angle}, 100, 100)`}>
          <line
            x1="100"
            y1="100"
            x2="100"
            y2="35"
            stroke="#374151"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="100" cy="100" r="6" fill="#374151" />
        </g>

        {/* Center display */}
        <text x="100" y="70" textAnchor="middle" className="text-xs fill-amber-600 font-medium">
          {label}
        </text>
        <text x="100" y="95" textAnchor="middle" className="text-3xl font-bold fill-amber-600">
          {value.toFixed(1)}%
        </text>
      </svg>

      {/* Target indicator */}
      <div className="absolute right-4 top-1/2 flex items-center gap-1 text-sm text-gray-500">
        <TrendingDown className="w-4 h-4 text-red-600" />
        Target: {targetValue}%
      </div>
    </div>
  );
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;

export default function RiskManager() {
  const { address, isConnected } = useAccount();
  const contracts = getContracts();
  const publicClient = usePublicClient();
  const [viewingMetric, setViewingMetric] = useState<string | null>(null);
  const [liquidationData, setLiquidationData] = useState<number[]>([]);
  const [volatilityData, setVolatilityData] = useState<number[]>([]);
  const [systemStressData, setSystemStressData] = useState<number[]>([]);
  const [runningTest, setRunningTest] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, any>>({});
  const [alertHistory, setAlertHistory] = useState<any[]>([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [alertFilter, setAlertFilter] = useState<string>('All');
  const { supportedCollaterals, collateralInfo, isLoading: isLoadingCollateral } = useCollaterals();
  const [collateralBalances, setCollateralBalances] = useState<Record<`0x${string}`, bigint | null>>({});
  const [collateralPrices, setCollateralPrices] = useState<Record<`0x${string}`, bigint | null>>({});

  // Read protocol data
  const { data: collateralRatio } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'collateralRatio',
  });

  const { data: liquidationThreshold } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'liquidationThreshold',
  });

  const { data: swapRouterAddr } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'swapRouter',
  });

  const isAutoLiquidationReady = swapRouterAddr && swapRouterAddr !== '0x0000000000000000000000000000000000000000';

  const { data: protocolOwner } = useReadContract({
    address: contracts.ProtocolEngine,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'owner',
  });

  const { data: stbTotalSupply, isLoading: stbSupplyLoading } = useReadContract({
    address: contracts.STB,
    abi: ERC20_ABI,
    functionName: 'totalSupply',
  });
  // Fetch balances and prices for each supported collateral
  useEffect(() => {
    const fetchData = async () => {
      if (!publicClient || supportedCollaterals.length === 0) return;

      const balances: Record<`0x${string}`, bigint | null> = {};
      const prices: Record<`0x${string}`, bigint | null> = {};

      for (const collateral of supportedCollaterals) {
        const info = collateralInfo[collateral];
        if (!info) continue;

        try {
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

          try {
            prices[collateral] = await publicClient.readContract({
              address: contracts.ChainlinkPriceOracle,
              abi: PRICE_ORACLE_ABI,
              functionName: 'getPrice',
              args: [collateral],
            }) as bigint;
          } catch (error) {
            console.error('Error fetching price:', error);
          }
        } catch (error) {
          console.error('Error fetching data:', error);
        }
      }

      setCollateralBalances(balances);
      setCollateralPrices(prices);
    };

    fetchData();
  }, [publicClient, supportedCollaterals, collateralInfo]);

  const { data: stbPrice, isLoading: stbPriceLoading } = useReadContract({
    address: contracts.ChainlinkPriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: 'getPrice',
    args: [contracts.STB],
  });

  // Check if user is protocol owner (for stress test permission)
  const isProtocolOwner = address && protocolOwner 
    ? address.toLowerCase() === protocolOwner.toLowerCase() 
    : false;

  // Calculate metrics
  const totalStbValue = stbTotalSupply && stbPrice
    ? Number(formatEther(stbTotalSupply as bigint)) * Number(formatUnits(stbPrice, 8))
    : 0;

  // Calculate total collateral value from all supported collaterals
  const totalCollateralValue = supportedCollaterals.reduce((sum, addr) => {
    const info = collateralInfo[addr];
    const balance = collateralBalances[addr];
    const price = collateralPrices[addr];
    if (!info || !balance || !price) return sum;
    return sum + Number(formatUnits(balance, info.decimals)) * Number(formatUnits(price, 8));
  }, 0);

  const hasStbCirculation = totalStbValue > 0;

  const actualCollateralRatio = hasStbCirculation
    ? (totalCollateralValue / totalStbValue) * 100
    : Infinity;

  const targetRatio = collateralRatio ? Number(collateralRatio) / 100 : 150;

  // Update lastUpdated when real data changes
  useEffect(() => {
    if (collateralRatio || stbTotalSupply || stbPrice) {
      setLastUpdated(new Date());
    }
  }, [collateralRatio, stbTotalSupply, stbPrice]);

  const riskLevel = !hasStbCirculation ? 'No Debt' :
    actualCollateralRatio < targetRatio * 0.9 ? 'High' :
    actualCollateralRatio < targetRatio ? 'Medium' : 'Low';

  // Dynamic status for volatility and stress based on latest data
  const lastVolatility = volatilityData.length > 0 ? volatilityData[volatilityData.length - 1] : 0;
  const lastStress = systemStressData.length > 0 ? systemStressData[systemStressData.length - 1] : 0;
  const volatilityStatus = lastVolatility < 1 ? 'Low' : lastVolatility < 5 ? 'Medium' : 'High';
  const stressStatus = lastStress < 50 ? 'Low' : lastStress < 80 ? 'Medium' : 'High';

  // Update dynamic data periodically based on real contract data
  useEffect(() => {
    const interval = setInterval(() => {
      // Calculate liquidation risk based on actual collateral ratio
      if (actualCollateralRatio > 0) {
        setLiquidationData(prev => {
          const newValue = Math.max(0, 100 - actualCollateralRatio);
          const newData = [...prev, newValue];
          return newData.length > 20 ? newData.slice(-20) : newData;
        });
      }
      
      // Market volatility: STB price deviation from $1 peg
      setVolatilityData(prev => {
        const stbPriceUsd = stbPrice ? Number(formatUnits(stbPrice, 8)) : 1;
        const deviationPercent = Math.abs(stbPriceUsd - 1) * 100; // % deviation from peg
        const newData = [...prev, deviationPercent];
        return newData.length > 20 ? newData.slice(-20) : newData;
      });

      // System stress: ratio of STB supply value to total collateral value (capped at 100)
      setSystemStressData(prev => {
        const stressValue = totalCollateralValue > 0
          ? Math.min(100, (totalStbValue / totalCollateralValue) * 100)
          : 0;
        const newData = [...prev, stressValue];
        return newData.length > 20 ? newData.slice(-20) : newData;
      });
    }, 3000);

    return () => clearInterval(interval);
  }, [actualCollateralRatio, stbPrice, totalStbValue, totalCollateralValue]);

  // Run stress test based on real contract data
  const runStressTest = async (scenarioId: string, scenarioType: 'price_drop' | 'demand_increase' | 'mass_redemption') => {
    if (!publicClient) return;

    // Check if user is protocol owner
    if (!isProtocolOwner) {
      toast.error('Only protocol owner can run stress tests');
      return;
    }

    setRunningTest(scenarioId);
    try {
      // Use system-wide dollar values (avoids per-collateral unit mismatch)
      const currentCR = totalStbValue > 0 ? (totalCollateralValue / totalStbValue) * 100 : 0;
      const liqThresholdPct = liquidationThreshold ? Number(liquidationThreshold) / 100 : 110;

      let simulatedRatio = currentCR;
      let liquidationRisk = 'Low';
      let impact = '';

      switch (scenarioType) {
        case 'price_drop':
          // All collateral prices drop 50% → total collateral value halves
          const newCollateralValue = totalCollateralValue * 0.5;
          simulatedRatio = totalStbValue > 0 ? (newCollateralValue / totalStbValue) * 100 : 0;
          impact = `Collateral value drops from $${totalCollateralValue.toFixed(2)} to $${newCollateralValue.toFixed(2)}`;
          break;

        case 'demand_increase':
          // STB supply value +30% without new collateral
          const newStbValue = totalStbValue * 1.3;
          simulatedRatio = newStbValue > 0 ? (totalCollateralValue / newStbValue) * 100 : 0;
          impact = `STB market cap grows from $${totalStbValue.toFixed(2)} to $${newStbValue.toFixed(2)}`;
          break;

        case 'mass_redemption':
          // 50% of STB redeemed → each $1 STB withdrawn removes $1 of collateral
          const redeemedValue = totalStbValue * 0.5;
          const remainingCollateralValue = totalCollateralValue - redeemedValue;
          const remainingStbValue = totalStbValue * 0.5;
          simulatedRatio = remainingStbValue > 0
            ? (remainingCollateralValue / remainingStbValue) * 100
            : 0;
          impact = `$${redeemedValue.toFixed(2)} STB redeemed, $${redeemedValue.toFixed(2)} collateral withdrawn`;
          break;
      }

      // Use actual liquidation threshold (110%) not target ratio (150%)
      if (simulatedRatio < liqThresholdPct) {
        liquidationRisk = 'High';
      } else if (simulatedRatio < liqThresholdPct * 1.15) {
        liquidationRisk = 'Medium';
      } else {
        liquidationRisk = 'Low';
      }

      setTestResults(prev => ({
        ...prev,
        [scenarioId]: {
          simulatedRatio: simulatedRatio.toFixed(2),
          liquidationRisk,
          impact,
          timestamp: new Date().toLocaleTimeString(),
        }
      }));

      toast.success(`Stress test completed successfully`);
    } catch (error) {
      console.error('Stress test error:', error);
      toast.error('Failed to run stress test');
    } finally {
      setRunningTest(null);
    }
  };

  const riskMetrics = [
    {
      title: 'Liquidation Risk:',
      status: riskLevel,
      statusColor: riskLevel === 'High' ? 'text-red-600' : riskLevel === 'Medium' ? 'text-amber-600' : 'text-emerald-600',
      description: !hasStbCirculation
        ? 'No STB in circulation'
        : `${((targetRatio - actualCollateralRatio) / targetRatio * 100).toFixed(1)}% Liquidation Probability`,
      icon: <Shield className="w-6 h-6" style={{ color: riskLevel === 'High' ? '#ef4444' : riskLevel === 'Medium' ? '#f97316' : riskLevel === 'No Debt' ? '#22c55e' : '#22c55e' }} />,
      bgColor: riskLevel === 'High' ? 'bg-red-100' : riskLevel === 'Medium' ? 'bg-amber-100' : 'bg-emerald-100',
      borderColor: riskLevel === 'High' ? 'border-red-200' : riskLevel === 'Medium' ? 'border-amber-200' : 'border-emerald-200',
      chartColor: riskLevel === 'High' ? '#ef4444' : riskLevel === 'Medium' ? '#f97316' : '#22c55e',
      data: liquidationData,
      key: 'liquidation-risk',
    },
    {
      title: 'Market Volatility:',
      status: volatilityStatus,
      statusColor: volatilityStatus === 'High' ? 'text-red-600' : volatilityStatus === 'Medium' ? 'text-amber-600' : 'text-emerald-600',
      description: volatilityData.length > 0 ? `${lastVolatility.toFixed(1)}% STB Peg Deviation` : '0% Peg Deviation',
      icon: <Activity className={`w-6 h-6 ${volatilityStatus === 'High' ? 'text-red-600' : volatilityStatus === 'Medium' ? 'text-amber-600' : 'text-emerald-600'}`} />,
      bgColor: volatilityStatus === 'High' ? 'bg-red-100' : volatilityStatus === 'Medium' ? 'bg-amber-100' : 'bg-emerald-100',
      borderColor: volatilityStatus === 'High' ? 'border-red-200' : volatilityStatus === 'Medium' ? 'border-amber-200' : 'border-emerald-200',
      chartColor: volatilityStatus === 'High' ? '#ef4444' : volatilityStatus === 'Medium' ? '#eab308' : '#22c55e',
      data: volatilityData,
      key: 'market-volatility',
    },
    {
      title: 'System Stress:',
      status: stressStatus,
      statusColor: stressStatus === 'High' ? 'text-red-600' : stressStatus === 'Medium' ? 'text-amber-600' : 'text-emerald-600',
      description: systemStressData.length > 0 ? `${lastStress.toFixed(1)}% Collateral Utilization` : '0% Utilization',
      icon: <Gauge className={`w-6 h-6 ${stressStatus === 'High' ? 'text-red-600' : stressStatus === 'Medium' ? 'text-amber-600' : 'text-emerald-600'}`} />,
      bgColor: stressStatus === 'High' ? 'bg-red-100' : stressStatus === 'Medium' ? 'bg-amber-100' : 'bg-emerald-100',
      borderColor: stressStatus === 'High' ? 'border-red-200' : stressStatus === 'Medium' ? 'border-amber-200' : 'border-emerald-200',
      chartColor: stressStatus === 'High' ? '#ef4444' : stressStatus === 'Medium' ? '#eab308' : '#22c55e',
      data: systemStressData,
      key: 'system-stress',
    },
  ];

  const stressScenarios = [
    {
      title: 'Scenario 1: Collateral Price -50%',
      description: 'Simulate severe market crash',
      icon: <TrendingDown className="w-5 h-5 text-gray-400" />,
    },
    {
      title: 'Scenario 2: STB Demand +30%',
      description: 'Simulate sudden surge in usage',
      icon: <TrendingUp className="w-5 h-5 text-gray-400" />,
    },
    {
      title: 'Scenario 3: Mass Redemption 50%',
      description: 'Simulate large-scale exits',
      icon: <Zap className="w-5 h-5 text-gray-400" />,
    },
  ];

  if (!isConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Connect Wallet</CardTitle>
            <CardDescription>
              Please connect your wallet to access the risk manager dashboard
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WalletConnectButton />
          </CardContent>
        </Card>
      </div>
    );
  }

  const filteredAlerts = alertHistory.filter((alert) => {
    if (alertFilter === 'All') return true;
    if (alertFilter === 'High Severity') return alert.severity === 'High';
    if (alertFilter === 'Open Only') return alert.status === 'Open';
    return true;
  });

  return (
    <div className="min-h-screen bg-gray-50">
      <PageGuide
        title="Risk Manager Console"
        description="Monitor the system's collateral ratio and stability in real time with risk metrics, stress tests and alerts."
        features={[
          "View the global collateral ratio and system statistics",
          "Monitor liquidation risk, market volatility and system stress",
          "Run stress-test scenarios to assess collateralization",
          "Track alerts and system events",
        ]}
        notes={[
          "This dashboard is read-only — it monitors risk but does not liquidate positions",
          "Auto-liquidation status reflects whether the SwapRouter is configured",
        ]}
      />
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-orange-600 rounded-lg flex items-center justify-center">
              <Shield className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="text-2xl font-bold text-gray-900">STB</span>
              <span className="text-lg text-gray-600 ml-2">Stablecoin System</span>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <ScrollableNav items={getNavItems('/risk-manager')} />
            <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 border border-gray-200 rounded-full">
              <div className="w-6 h-6 rounded-full bg-gradient-to-br from-orange-400 via-pink-600 to-purple-600" />
              <span className="text-sm font-medium text-gray-700">
                {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Not Connected'}
              </span>
            </div>
            <WalletConnectButton />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* Gauge and Risk Metrics */}
        <Card>
          <CardContent className="pt-6">
            {/* Gauge */}
            <div className="mb-6">
              {stbSupplyLoading || stbPriceLoading || isLoadingCollateral ? (
                <div className="flex flex-col items-center gap-4">
                  <Skeleton className="w-80 h-44 rounded-full" />
                  <Skeleton className="h-4 w-40" />
                </div>
              ) : (
                <>
                  <GaugeChart
                    value={hasStbCirculation ? actualCollateralRatio : 300}
                    label={hasStbCirculation ? riskLevel.toUpperCase() + ' RISK' : 'NO DEBT'}
                    target={targetRatio}
                  />
                  <p className="text-center text-sm text-gray-500 mt-2">
                    {hasStbCirculation ? 'Current Collateral Ratio' : 'No STB in circulation'}
                  </p>
                </>
              )}
            </div>

            {/* Auto-Liquidation Status */}
            <div className={`mb-6 p-4 border rounded-lg ${isAutoLiquidationReady ? 'bg-green-100 border-green-200' : 'bg-amber-100 border-amber-200'}`}>
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${isAutoLiquidationReady ? 'bg-green-600' : 'bg-amber-600'}`}>
                  <Zap className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className={`font-medium ${isAutoLiquidationReady ? 'text-green-700' : 'text-amber-700'}`}>
                    {isAutoLiquidationReady ? 'Auto-Liquidation Ready' : 'Auto-Liquidation Unavailable'}
                  </p>
                  <p className={`text-sm ${isAutoLiquidationReady ? 'text-green-600' : 'text-amber-600'}`}>
                    {isAutoLiquidationReady
                      ? 'SwapRouter configured — protocol can self-liquidate undercollateralized positions'
                      : 'SwapRouter not set — Owner must configure it to enable auto-liquidation'}
                  </p>
                </div>
              </div>
            </div>

            {/* Risk Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {riskMetrics.map((metric) => (
                <Card key={metric.title} className={`border ${metric.borderColor} ${metric.bgColor}`}>
                  <CardContent className="pt-4 pb-2">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-sm">
                          {metric.icon}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-gray-700">
                            {metric.title} <span className={metric.statusColor}>{metric.status}</span>
                          </p>
                          <p className="text-xs text-gray-500">{metric.description}</p>
                        </div>
                      </div>
                      <TrendingUp className="w-4 h-4 text-gray-400" />
                    </div>
                    <MiniLineChart color={metric.chartColor} data={metric.data} />
                    <button 
                      onClick={() => setViewingMetric(metric.key)}
                      className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 mt-2 ml-auto"
                    >
                      <Info className="w-3 h-3" />
                      View Details
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Stress Testing Scenarios */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-semibold text-gray-900">
              Stress Testing Scenarios
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {stressScenarios.map((scenario, index) => {
                const scenarioId = `scenario-${index}`;
                const result = testResults[scenarioId];
                return (
                  <div
                    key={scenario.title}
                    className="flex flex-col p-4 bg-gray-50 rounded-lg border border-gray-200"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-gray-200 flex items-center justify-center">
                          {scenario.icon}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-gray-900">{scenario.title}</p>
                          <p className="text-xs text-gray-500">{scenario.description}</p>
                        </div>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      className="bg-amber-600 hover:bg-amber-600 text-white"
                      onClick={() => {
                        const type = index === 0 ? 'price_drop' : index === 1 ? 'demand_increase' : 'mass_redemption';
                        runStressTest(scenarioId, type);
                      }}
                      disabled={runningTest === scenarioId || !isProtocolOwner}
                    >
                      {runningTest === scenarioId ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Running...
                        </>
                      ) : (
                        'Run Test'
                      )}
                    </Button>
                    {result && (
                      <div className="mt-3 p-2 bg-white rounded border text-xs">
                        <div className="flex justify-between mb-1">
                          <span className="text-gray-500">Simulated CR:</span>
                          <span className="font-medium">{result.simulatedRatio}%</span>
                        </div>
                        <div className="flex justify-between mb-1">
                          <span className="text-gray-500">Risk Level:</span>
                          <Badge className={`text-xs ${
                            result.liquidationRisk === 'High' ? 'bg-red-100 text-red-700' :
                            result.liquidationRisk === 'Medium' ? 'bg-amber-100 text-amber-700' :
                            'bg-emerald-100 text-emerald-700'
                          }`}>
                            {result.liquidationRisk}
                          </Badge>
                        </div>
                        <p className="text-gray-500 mt-1">{result.impact}</p>
                        <p className="text-gray-400 mt-1">{result.timestamp}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Recent Alert History */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-lg font-semibold text-gray-900">
              Recent Alert History
            </CardTitle>
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2">
                    <Filter className="w-4 h-4" />
                    Filter
                    <ChevronDown className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => setAlertFilter('All')}>All</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAlertFilter('High Severity')}>High Severity</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAlertFilter('Open Only')}>Open Only</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="link" className="text-blue-600" onClick={() => setAlertFilter('All')}>
                View All
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-gray-600">Time</TableHead>
                  <TableHead className="text-gray-600">Alert Type</TableHead>
                  <TableHead className="text-gray-600">Severity</TableHead>
                  <TableHead className="text-gray-600">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAlerts.map((alert, index) => (
                  <TableRow key={index}>
                    <TableCell className="text-gray-600">{alert.time}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {alert.typeIcon}
                        <span className="text-gray-900">{alert.type}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={`${alert.severityColor} text-white hover:${alert.severityColor}`}>
                        {alert.severity}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={`${alert.statusColor} text-white hover:${alert.statusColor}`}>
                        {alert.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        
        {/* Risk Metric Details Modal */}
        {viewingMetric && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md">
              <CardHeader>
                <CardTitle>
                  {viewingMetric === 'liquidation-risk' ? 'Liquidation Risk Details' :
                   viewingMetric === 'market-volatility' ? 'Market Volatility Details' :
                   'System Stress Details'}
                </CardTitle>
                <CardDescription>
                  Detailed risk metrics and historical data
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <h4 className="font-medium">Metric Information</h4>
                  <div className="text-sm space-y-1">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Current Value:</span>
                      <span className="font-medium">
                        {(() => {
                          const data = viewingMetric === 'liquidation-risk' ? liquidationData :
                                      viewingMetric === 'market-volatility' ? volatilityData :
                                      systemStressData;
                          return data.length > 0 ? `${data[data.length - 1]?.toFixed(2)}%` : '0.00%';
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">24h Average:</span>
                      <span className="font-medium">
                        {(() => {
                          const data = viewingMetric === 'liquidation-risk' ? liquidationData :
                                      viewingMetric === 'market-volatility' ? volatilityData :
                                      systemStressData;
                          return data.length > 0 ? `${(data.reduce((a, b) => a + b, 0) / data.length).toFixed(2)}%` : '0.00%';
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Risk Level:</span>
                      <span className="font-medium">
                        {(() => {
                          const data = viewingMetric === 'liquidation-risk' ? liquidationData :
                                      viewingMetric === 'market-volatility' ? volatilityData :
                                      systemStressData;
                          if (data.length === 0) return 'Low';
                          const value = data[data.length - 1];
                          return value > 15 ? 'High' : value > 8 ? 'Medium' : 'Low';
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Last Updated:</span>
                      <span className="font-medium">{lastUpdated ? lastUpdated.toLocaleTimeString() : 'Never'}</span>
                    </div>
                  </div>
                </div>
                <div className="pt-4">
                  <h4 className="font-medium mb-2">Recommendations</h4>
                  <ul className="text-sm text-gray-600 space-y-1">
                    {(() => {
                      const items: string[] = [];
                      if (hasStbCirculation && actualCollateralRatio < targetRatio) {
                        items.push(`• CR below target (${targetRatio}%) — consider increasing collateral or reducing supply`);
                      }
                      if (hasStbCirculation && actualCollateralRatio < (liquidationThreshold ? Number(liquidationThreshold) / 100 : 110) * 1.1) {
                        items.push(`• CR approaching liquidation threshold — urgent action recommended`);
                      }
                      if (volatilityData.length > 0 && volatilityData[volatilityData.length - 1] > 2) {
                        items.push('• STB peg deviation elevated — monitor oracle and liquidity');
                      }
                      if (systemStressData.length > 0 && systemStressData[systemStressData.length - 1] > 70) {
                        items.push('• System stress high — review collateralization across all vaults');
                      }
                      if (!isAutoLiquidationReady) {
                        items.push('• Configure SwapRouter to enable auto-liquidation fallback');
                      }
                      if (items.length === 0) {
                        items.push('• System stable — no immediate actions required');
                      }
                      return items.map((item, i) => <li key={i}>{item}</li>);
                    })()}
                  </ul>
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
      </main>
    </div>
  );
}
