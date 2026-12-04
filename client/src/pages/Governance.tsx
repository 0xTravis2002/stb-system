import { useState, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt, usePublicClient, useDisconnect } from 'wagmi';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import { getNavItems } from '@/lib/navigation';
import WalletConnectButton from '@/components/WalletConnectButton';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getContracts, GOVERNOR_ABI, ERC20_ABI, PROTOCOL_ENGINE_ABI, DID_REGISTRY_ABI, TIMELOCK_ABI } from '../lib/contracts';
import { useTxErrorToast } from '@/hooks/useTxErrorToast';
import { formatUnits, isAddress, encodeFunctionData, encodeAbiParameters, keccak256, zeroHash } from 'viem';
import { toast } from 'sonner';
import { useLocation } from 'wouter';
import {
  Vote,
  Gavel,
  Clock,
  Users,
  TrendingUp,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ChevronDown,
  Plus,
  Info,
  Shield,
  Scale,
  FileText,
} from 'lucide-react';

export default function Governance() {
  const { address, isConnected } = useAccount();
  const { disconnect } = useDisconnect();
  const contracts = getContracts();
  const publicClient = usePublicClient();
  const { writeContract, data: txHash, error: writeError } = useWriteContract();
  const { isSuccess: txSuccess, error: receiptError } = useWaitForTransactionReceipt({ hash: txHash });
  useTxErrorToast(writeError, receiptError, 'Governance');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (txSuccess) setRefreshKey((k) => k + 1);
  }, [txSuccess]);

  const governorAddress = contracts.Governor as `0x${string}`;
  const timelockAddress = contracts.Timelock as `0x${string}`;

  const getExecuteCalldata = (proposalId: number): `0x${string}` =>
    encodeFunctionData({ abi: GOVERNOR_ABI, functionName: 'execute', args: [BigInt(proposalId)] });

  const getOperationId = (proposalId: number): `0x${string}` =>
    keccak256(
      encodeAbiParameters(
        [
          { type: 'address' },
          { type: 'uint256' },
          { type: 'bytes' },
          { type: 'bytes32' },
          { type: 'bytes32' },
        ],
        [governorAddress, 0n, getExecuteCalldata(proposalId), zeroHash, zeroHash],
      ),
    );

  const [selectedProposal, setSelectedProposal] = useState<number | null>(null);
  const [showCreateProposal, setShowCreateProposal] = useState(false);
  const [proposalType, setProposalType] = useState<'major' | 'parameter'>('parameter');
  const [proposalDescription, setProposalDescription] = useState('');
  const [proposalTarget, setProposalTarget] = useState('');
  const [proposalValue, setProposalValue] = useState('0');
  const [proposalCalldata, setProposalCalldata] = useState('');
  const [stakeAmount, setStakeAmount] = useState('');
  const [customVotingDelay, setCustomVotingDelay] = useState('');
  const [customVotingDelayUnit, setCustomVotingDelayUnit] = useState<'seconds' | 'minutes' | 'hours'>('minutes');
  const [customVotingPeriod, setCustomVotingPeriod] = useState('');
  const [customVotingPeriodUnit, setCustomVotingPeriodUnit] = useState<'seconds' | 'minutes' | 'hours' | 'days'>('days');
  const [, setLocation] = useLocation();

  // Check for URL parameters from Admin page
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const type = urlParams.get('type');
    const target = urlParams.get('target');
    const calldata = urlParams.get('calldata');
    const description = urlParams.get('description');

    if (type && target && calldata && description) {
      setProposalType(type as 'major' | 'parameter');
      setProposalTarget(target);
      setProposalCalldata(calldata);
      setProposalDescription(description);
      setShowCreateProposal(true);
      
      // Clear URL parameters
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Read DID data
  const { data: didLevel } = useReadContract({
    address: contracts.DIDRegistry as `0x${string}`,
    abi: DID_REGISTRY_ABI,
    functionName: 'getDIDLevel',
    args: address ? [address] : undefined,
  });

  const { data: isDIDRegistered } = useReadContract({
    address: contracts.DIDRegistry as `0x${string}`,
    abi: DID_REGISTRY_ABI,
    functionName: 'isDIDRegistered',
    args: address ? [address] : undefined,
  });

  // Read governance parameters
  const { data: govToken } = useReadContract({
    address: contracts.Governor as `0x${string}`,
    abi: GOVERNOR_ABI,
    functionName: 'govToken',
  });

  const { data: votingDelay } = useReadContract({
    address: contracts.Governor as `0x${string}`,
    abi: GOVERNOR_ABI,
    functionName: 'votingDelay',
  });

  const { data: votingPeriod } = useReadContract({
    address: contracts.Governor as `0x${string}`,
    abi: GOVERNOR_ABI,
    functionName: 'votingPeriod',
  });

  const { data: quorumVotes } = useReadContract({
    address: contracts.Governor as `0x${string}`,
    abi: GOVERNOR_ABI,
    functionName: 'quorumVotes',
  });

  const { data: proposalCount } = useReadContract({
    address: contracts.Governor as `0x${string}`,
    abi: GOVERNOR_ABI,
    functionName: 'proposalCount',
  });

  const { data: protocolOwner } = useReadContract({
    address: contracts.ProtocolEngine as `0x${string}`,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'owner',
  });

  // Read user's GOV balance
  const { data: govBalance } = useReadContract({
    address: contracts.GOV as `0x${string}`,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
  });

  // Read total GOV supply
  const { data: govTotalSupply } = useReadContract({
    address: contracts.GOV as `0x${string}`,
    abi: ERC20_ABI,
    functionName: 'totalSupply',
  });

  // Calculate voting power with DID boost
  const { data: votingPower } = useReadContract({
    address: contracts.Governor as `0x${string}`,
    abi: GOVERNOR_ABI,
    functionName: 'getVotingPower',
    args: address && govBalance ? [address, govBalance] : undefined,
  });

  // Read current collateral ratio
  const { data: collateralRatio } = useReadContract({
    address: contracts.ProtocolEngine as `0x${string}`,
    abi: PROTOCOL_ENGINE_ABI,
    functionName: 'collateralRatio',
  });

  // Read timelock minimum delay
  const { data: timelockMinDelay } = useReadContract({
    address: timelockAddress,
    abi: TIMELOCK_ABI,
    functionName: 'getMinDelay',
  });

  // Check if user is protocol owner
  const isProtocolOwner = address && protocolOwner
    ? address.toLowerCase() === protocolOwner.toLowerCase()
    : false;

  // Proposal threshold: 1% of total supply for parameter proposals
  const proposalThreshold = govTotalSupply
    ? (govTotalSupply * BigInt(1)) / BigInt(100)
    : BigInt(0);

  // Read proposals using useEffect to avoid hooks in loops
  const [proposals, setProposals] = useState<any[]>([]);

  useEffect(() => {
    const fetchProposals = async () => {
      if (!publicClient || !proposalCount) return;

      const fetchedProposals: any[] = [];
      
      for (let i = 0; i < Number(proposalCount); i++) {
        try {
          const proposal = await publicClient.readContract({
            address: contracts.Governor as `0x${string}`,
            abi: GOVERNOR_ABI,
            functionName: 'getProposal',
            args: [BigInt(i)],
          });

          const proposalState = await publicClient.readContract({
            address: contracts.Governor as `0x${string}`,
            abi: GOVERNOR_ABI,
            functionName: 'state',
            args: [BigInt(i)],
          });

          const hasVoted = await publicClient.readContract({
            address: contracts.Governor as `0x${string}`,
            abi: GOVERNOR_ABI,
            functionName: 'hasVoted',
            args: [BigInt(i), address as `0x${string}`],
          });

          let opState = 0;
          if (proposalState === 5) {
            try {
              opState = Number(await publicClient.readContract({
                address: timelockAddress,
                abi: TIMELOCK_ABI,
                functionName: 'getOperationState',
                args: [getOperationId(i)],
              }));
            } catch (error) {
              console.error(`Error fetching timelock state for proposal ${i}:`, error);
            }
          }

          if (proposal) {
            const p = proposal as any;
            fetchedProposals.push({
              id: i,
              proposer: p[0],
              targets: p[1],
              values: p[2],
              calldatas: p[3],
              startTimestamp: p[4],
              endTimestamp: p[5],
              forVotes: p[6],
              againstVotes: p[7],
              executed: p[8],
              canceled: p[9],
              queuedAt: p[10],
              description: p[11],
              state: proposalState,
              hasVoted: hasVoted,
              opState: opState,
            });
          }
        } catch (error) {
          console.error(`Error fetching proposal ${i}:`, error);
        }
      }
      setProposals(fetchedProposals);
    };

    fetchProposals();
  }, [publicClient, proposalCount, address, refreshKey]);

  const proposalStateNames = ['Pending', 'Active', 'Canceled', 'Defeated', 'Succeeded', 'Queued', 'Expired', 'Executed'];
  
  // Helper function to format Unix timestamp to human-readable time
  const formatTime = (timestamp: bigint | undefined) => {
    if (!timestamp) return 'N/A';
    const date = new Date(Number(timestamp) * 1000);
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatDuration = (seconds: bigint | undefined) => {
    if (!seconds) return 'N/A';
    const s = Number(seconds);
    if (s >= 86400) return `${Math.floor(s / 86400)} days`;
    if (s >= 3600) return `${Math.floor(s / 3600)} hours`;
    if (s >= 60) return `${Math.floor(s / 60)} minutes`;
    return `${s} seconds`;
  };

  const handleCreateProposal = async () => {
    if (!isConnected) {
      toast.error('Please connect your wallet');
      return;
    }

    // Check permissions based on proposal type
    if (proposalType === 'major' && !isProtocolOwner) {
      toast.error('Only protocol owner can create major decision proposals');
      return;
    }

    if (proposalType === 'parameter') {
      // Check if user has enough GOV to meet threshold
      if (!govBalance || govBalance < proposalThreshold) {
        toast.error(`You need at least ${formatUnits(proposalThreshold, 18)} GOV to create a parameter proposal. Your balance: ${govBalance ? formatUnits(govBalance, 18) : '0'}`);
        return;
      }
    }

    // Validate required fields
    if (!proposalDescription.trim()) {
      toast.error('Please enter a proposal description');
      return;
    }
    if (!proposalTarget.trim()) {
      toast.error('Please enter a target contract address');
      return;
    }
    if (!isAddress(proposalTarget)) {
      toast.error('Invalid target contract address');
      return;
    }
    if (!proposalCalldata.trim()) {
      toast.error('Please enter calldata');
      return;
    }

    try {
      const targets = [proposalTarget as `0x${string}`];
      const values = [BigInt(0)];
      const calldatas = [proposalCalldata as `0x${string}`];
      
      // Convert custom voting parameters to seconds
      let delay = BigInt(0);
      let period = BigInt(0);
      
      if (customVotingDelay) {
        const delayValue = parseFloat(customVotingDelay);
        switch (customVotingDelayUnit) {
          case 'seconds':
            delay = BigInt(Math.floor(delayValue));
            break;
          case 'minutes':
            delay = BigInt(Math.floor(delayValue * 60));
            break;
          case 'hours':
            delay = BigInt(Math.floor(delayValue * 3600));
            break;
        }
      }
      
      if (customVotingPeriod) {
        const periodValue = parseFloat(customVotingPeriod);
        switch (customVotingPeriodUnit) {
          case 'seconds':
            period = BigInt(Math.floor(periodValue));
            break;
          case 'minutes':
            period = BigInt(Math.floor(periodValue * 60));
            break;
          case 'hours':
            period = BigInt(Math.floor(periodValue * 3600));
            break;
          case 'days':
            period = BigInt(Math.floor(periodValue * 86400));
            break;
        }
      }

      await writeContract({
        address: contracts.Governor as `0x${string}`,
        abi: GOVERNOR_ABI,
        functionName: 'propose',
        args: [targets, values, calldatas, proposalDescription, delay, period],
      });

      toast.success('Proposal created successfully');
      setShowCreateProposal(false);
      setProposalDescription('');
      setProposalTarget('');
      setProposalCalldata('');
      setStakeAmount('');
      setCustomVotingDelay('');
      setCustomVotingPeriod('');
    } catch (error) {
      console.error('Error creating proposal:', error);
      toast.error('Failed to create proposal');
    }
  };

  const handleVote = async (proposalId: number, support: boolean) => {
    if (!isConnected) {
      toast.error('Please connect your wallet');
      return;
    }

    try {
      await writeContract({
        address: contracts.Governor as `0x${string}`,
        abi: GOVERNOR_ABI,
        functionName: 'castVote',
        args: [BigInt(proposalId), support],
      });

      toast.success('Vote cast successfully');
    } catch (error) {
      console.error('Error voting:', error);
      toast.error('Failed to cast vote');
    }
  };

  const handleQueue = async (proposalId: number) => {
    if (!isConnected) {
      toast.error('Please connect your wallet');
      return;
    }

    try {
      await writeContract({
        address: governorAddress,
        abi: GOVERNOR_ABI,
        functionName: 'queue',
        args: [BigInt(proposalId)],
      });

      toast.success('Proposal queued for execution');
    } catch (error) {
      console.error('Error queuing proposal:', error);
      toast.error('Failed to queue proposal');
    }
  };

  const handleSchedule = async (proposalId: number) => {
    if (!isConnected) {
      toast.error('Please connect your wallet');
      return;
    }

    try {
      const data = getExecuteCalldata(proposalId);
      const delay = timelockMinDelay ?? BigInt(3600);
      await writeContract({
        address: timelockAddress,
        abi: TIMELOCK_ABI,
        functionName: 'schedule',
        args: [governorAddress, BigInt(0), data, zeroHash, zeroHash, delay],
      });

      toast.success('Execution scheduled — wait for the timelock delay');
    } catch (error) {
      console.error('Error scheduling execution:', error);
      toast.error('Failed to schedule execution');
    }
  };

  const handleExecute = async (proposalId: number) => {
    if (!isConnected) {
      toast.error('Please connect your wallet');
      return;
    }

    try {
      const data = getExecuteCalldata(proposalId);
      await writeContract({
        address: timelockAddress,
        abi: TIMELOCK_ABI,
        functionName: 'execute',
        args: [governorAddress, BigInt(0), data, zeroHash, zeroHash],
      });

      toast.success('Proposal executed successfully');
    } catch (error) {
      console.error('Error executing proposal:', error);
      toast.error('Failed to execute proposal');
    }
  };

  const handleCancel = async (proposalId: number) => {
    if (!isConnected) {
      toast.error('Please connect your wallet');
      return;
    }

    try {
      await writeContract({
        address: contracts.Governor as `0x${string}`,
        abi: GOVERNOR_ABI,
        functionName: 'cancel',
        args: [BigInt(proposalId)],
      });

      toast.success('Proposal canceled successfully');
    } catch (error) {
      console.error('Error canceling proposal:', error);
      toast.error('Failed to cancel proposal');
    }
  };

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-gray-50">
        <PageGuide
          title="Governance"
          description="GOV holders propose and vote on protocol governance."
          features={[
            "Create governance proposals",
            "Vote on proposals",
            "View proposal status and results",
            "Execute approved proposals",
          ]}
          notes={[
            "Voting requires holding GOV tokens",
            "Proposal execution has a Timelock delay",
          ]}
        />
        {/* Header */}
        <header className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between max-w-7xl mx-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-600 rounded-lg flex items-center justify-center">
                <Gavel className="w-6 h-6 text-white" />
              </div>
              <span className="text-xl font-semibold text-gray-900">
                <span className="font-bold">STB</span> Governance
              </span>
            </div>
            <div className="flex items-center gap-4">
              <ScrollableNav items={getNavItems('/governance')} />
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

        {!isConnected ? (
          <div className="flex items-center justify-center py-20">
            <Card className="w-full max-w-md">
              <CardHeader>
                <CardTitle>Connect Wallet</CardTitle>
              </CardHeader>
              <CardContent>
                <WalletConnectButton />
              </CardContent>
            </Card>
          </div>
        ) : (
          <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
            {/* Governance Stats */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 mb-2">
                    <Vote className="w-5 h-5 text-purple-600" />
                    <span className="text-sm text-gray-600">Your Voting Power</span>
                    {isDIDRegistered && (
                      <Badge variant="secondary" className="ml-2">
                        Level {didLevel?.toString() || '1'}
                      </Badge>
                    )}
                  </div>
                  <p className="text-4xl font-bold text-gray-900">
                    {votingPower ? formatUnits(votingPower, 18) : (govBalance ? formatUnits(govBalance, 18) : '0')}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">
                    {votingPower ? 'DID-boosted votes' : 'GOV tokens'}
                  </p>
                  {isDIDRegistered && didLevel && Number(didLevel) > 0 && (
                    <div className="mt-3 p-3 bg-purple-100 border border-purple-200 rounded-lg">
                      <p className="text-sm text-purple-700">
                        <strong>DID Voting Boost Active</strong><br />
                        Level {didLevel} DID — boosted voting power
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 mb-2">
                    <Users className="w-5 h-5 text-blue-600" />
                    <span className="text-sm text-gray-600">Total Supply</span>
                  </div>
                  <p className="text-4xl font-bold text-gray-900">
                    {govTotalSupply ? formatUnits(govTotalSupply, 18) : '0'}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">GOV tokens</p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 mb-2">
                    <Scale className="w-5 h-5 text-orange-600" />
                    <span className="text-sm text-gray-600">Proposal Threshold</span>
                  </div>
                  <p className="text-4xl font-bold text-gray-900">
                    {formatUnits(proposalThreshold, 18)}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">1% of supply</p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 mb-2">
                    <FileText className="w-5 h-5 text-green-600" />
                    <span className="text-sm text-gray-600">Total Proposals</span>
                  </div>
                  <p className="text-4xl font-bold text-gray-900">
                    {proposalCount?.toString() || '0'}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">Created proposals</p>
                </CardContent>
              </Card>
            </div>

            {/* Current Parameters */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-gray-900">Current Protocol Parameters</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <TrendingUp className="w-4 h-4 text-blue-600" />
                      <span className="text-sm font-medium text-gray-600">Collateral Ratio</span>
                    </div>
                    <p className="text-2xl font-bold text-gray-900">
                      {collateralRatio ? `${Number(collateralRatio) / 100}%` : 'N/A'}
                    </p>
                  </div>
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-purple-600" />
                      <span className="text-sm font-medium text-gray-600">Voting Period</span>
                    </div>
                    <p className="text-2xl font-bold text-gray-900">
                      {formatDuration(votingPeriod)}
                    </p>
                  </div>
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center gap-2 mb-2">
                      <Users className="w-4 h-4 text-green-600" />
                      <span className="text-sm font-medium text-gray-600">Quorum</span>
                    </div>
                    <p className="text-2xl font-bold text-gray-900">
                      {quorumVotes ? `${Number(quorumVotes) / 100}%` : 'N/A'}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Proposals Section */}
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-bold text-gray-900">Proposals</h2>
              <Button
                onClick={() => setShowCreateProposal(true)}
                className="bg-purple-600 hover:bg-purple-700 text-white gap-2"
              >
                <Plus className="w-4 h-4" />
                Create Proposal
              </Button>
            </div>

            {proposals.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center">
                  <FileText className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                  <p className="text-gray-500">No proposals yet</p>
                  <p className="text-sm text-gray-400 mt-1">Create a proposal to start governance</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {proposals.map((proposal) => (
                  <Card key={proposal.id} className="hover:shadow-lg transition-shadow">
                    <CardHeader className="pb-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <CardTitle className="text-lg">Proposal #{proposal.id}</CardTitle>
                          <p className="text-sm text-gray-500 mt-1">
                            {proposal.description}
                          </p>
                        </div>
                        <Badge
                          className={
                            proposal.state === 4
                              ? 'bg-green-100 text-green-700'
                              : proposal.state === 3
                              ? 'bg-red-100 text-red-700'
                              : proposal.state === 1
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-gray-100 text-gray-700'
                          }
                        >
                          {proposalStateNames[proposal.state || 0]}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {/* Voting Time */}
                      <div className="text-sm text-gray-600 space-y-1">
                        <div className="flex justify-between">
                          <span>Start Time:</span>
                          <span className="font-medium">{formatTime(proposal.startTimestamp)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>End Time:</span>
                          <span className="font-medium">{formatTime(proposal.endTimestamp)}</span>
                        </div>
                      </div>

                      {/* Voting Progress */}
                      <div>
                        <div className="flex justify-between text-sm mb-2">
                          <span className="text-gray-600">For: {formatUnits(proposal.forVotes, 18)} GOV</span>
                          <span className="text-gray-600">Against: {formatUnits(proposal.againstVotes, 18)} GOV</span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div
                            className="bg-green-600 h-2 rounded-full"
                            style={{
                              width: `${Number(proposal.forVotes) / (Number(proposal.forVotes) + Number(proposal.againstVotes) || 1) * 100}%`,
                            }}
                          />
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex gap-2">
                        {proposal.state === 1 && !proposal.hasVoted && (
                          <>
                            <Button
                              onClick={() => handleVote(proposal.id, true)}
                              className="flex-1 bg-green-600 hover:bg-green-600 text-white gap-2"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              Vote For
                            </Button>
                            <Button
                              onClick={() => handleVote(proposal.id, false)}
                              className="flex-1 bg-red-600 hover:bg-red-600 text-white gap-2"
                            >
                              <XCircle className="w-4 h-4" />
                              Vote Against
                            </Button>
                          </>
                        )}
                        {proposal.state === 1 && proposal.hasVoted && (
                          <Badge className="bg-blue-100 text-blue-700">You have voted</Badge>
                        )}
                        {proposal.state === 4 && !proposal.executed && (
                          <Button
                            onClick={() => handleQueue(proposal.id)}
                            className="flex-1 bg-purple-600 hover:bg-purple-600 text-white gap-2"
                          >
                            <Clock className="w-4 h-4" />
                            Queue
                          </Button>
                        )}
                        {proposal.state === 5 && !proposal.executed && proposal.opState === 0 && (
                          <Button
                            onClick={() => handleSchedule(proposal.id)}
                            className="flex-1 bg-blue-600 hover:bg-blue-600 text-white gap-2"
                          >
                            <Clock className="w-4 h-4" />
                            Schedule
                          </Button>
                        )}
                        {proposal.state === 5 && !proposal.executed && proposal.opState === 1 && (
                          <Badge className="bg-amber-100 text-amber-700 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Waiting for timelock delay
                          </Badge>
                        )}
                        {proposal.state === 5 && !proposal.executed && proposal.opState === 2 && (
                          <Button
                            onClick={() => handleExecute(proposal.id)}
                            className="flex-1 bg-purple-600 hover:bg-purple-600 text-white gap-2"
                          >
                            <Gavel className="w-4 h-4" />
                            Execute
                          </Button>
                        )}
                        {(proposal.state === 0 || proposal.state === 1) && proposal.proposer === address && (
                          <Button
                            onClick={() => handleCancel(proposal.id)}
                            variant="outline"
                            className="flex-1 gap-2"
                          >
                            <XCircle className="w-4 h-4" />
                            Cancel
                          </Button>
                        )}
                      </div>

                      {/* Proposer Info */}
                      <div className="pt-3 border-t border-gray-200">
                        <p className="text-xs text-gray-500">
                          Proposer: {proposal.proposer ? `${proposal.proposer.slice(0, 6)}...${proposal.proposer.slice(-4)}` : 'Unknown'}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </main>
        )}

        {/* Create Proposal Modal */}
        {showCreateProposal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
            <Card className="w-full max-w-2xl">
              <CardHeader>
                <CardTitle className="text-2xl">Create Proposal</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Proposal Type Selection */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Proposal Type
                  </label>
                  <div className="grid grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => setProposalType('parameter')}
                      className={`p-4 border rounded-lg text-left ${
                        proposalType === 'parameter'
                          ? 'border-purple-600 bg-purple-100'
                          : 'border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <Scale className="w-5 h-5 text-purple-600" />
                        <span className="font-semibold text-gray-900">Parameter Adjustment</span>
                      </div>
                      <p className="text-xs text-gray-600">
                        Collateral ratio, fees, quotas. Requires 1% GOV threshold.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setProposalType('major')}
                      className={`p-4 border rounded-lg text-left ${
                        proposalType === 'major'
                          ? 'border-blue-600 bg-blue-100'
                          : 'border-gray-300'
                      }`}
                      disabled={!isProtocolOwner}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <Shield className="w-5 h-5 text-blue-600" />
                        <span className="font-semibold text-gray-900">Major Decision</span>
                      </div>
                      <p className="text-xs text-gray-600">
                        Collateral changes, upgrades. Owner only.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Threshold Info */}
                {proposalType === 'parameter' && (
                  <div className="p-3 bg-purple-100 rounded-lg flex items-start gap-2">
                    <Info className="w-4 h-4 text-purple-600 mt-0.5" />
                    <p className="text-sm text-gray-700">
                      <strong>Requirement:</strong> You need at least {formatUnits(proposalThreshold, 18)} GOV to create this proposal.
                      Your current balance: {govBalance ? formatUnits(govBalance, 18) : '0'} GOV
                    </p>
                  </div>
                )}

                {proposalType === 'major' && (
                  <div className="p-3 bg-blue-100 rounded-lg flex items-start gap-2">
                    <Shield className="w-4 h-4 text-blue-600 mt-0.5" />
                    <p className="text-sm text-gray-700">
                      <strong>Requirement:</strong> Only protocol owner can create major decision proposals.
                      {isProtocolOwner ? ' You are the owner.' : ' You are not the owner.'}
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Description
                  </label>
                  <textarea
                    value={proposalDescription}
                    onChange={(e) => setProposalDescription(e.target.value)}
                    className="w-full p-2 border border-gray-300 rounded"
                    rows={3}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Target Contract
                  </label>
                  <input
                    type="text"
                    value={proposalTarget}
                    onChange={(e) => setProposalTarget(e.target.value)}
                    placeholder="0x..."
                    className={`w-full p-2 border rounded ${proposalTarget.trim() && !isAddress(proposalTarget) ? 'border-red-600' : 'border-gray-300'}`}
                  />
                  {proposalTarget.trim() && !isAddress(proposalTarget) && (
                    <p className="text-red-600 text-xs mt-1">Invalid Ethereum address</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Calldata (hex)
                  </label>
                  <input
                    type="text"
                    value={proposalCalldata}
                    onChange={(e) => setProposalCalldata(e.target.value)}
                    placeholder="0x..."
                    className="w-full p-2 border border-gray-300 rounded"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Custom Voting Delay (optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        value={customVotingDelay}
                        onChange={(e) => setCustomVotingDelay(e.target.value)}
                        placeholder="Default: 1"
                        min="0"
                        step="0.1"
                        className="flex-1 p-2 border border-gray-300 rounded"
                      />
                      <select
                        value={customVotingDelayUnit}
                        onChange={(e) => setCustomVotingDelayUnit(e.target.value as 'seconds' | 'minutes' | 'hours')}
                        className="p-2 border border-gray-300 rounded"
                      >
                        <option value="seconds">Seconds</option>
                        <option value="minutes">Minutes</option>
                        <option value="hours">Hours</option>
                      </select>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">Leave empty for default (1 minute)</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Custom Voting Period (optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        value={customVotingPeriod}
                        onChange={(e) => setCustomVotingPeriod(e.target.value)}
                        placeholder="Default: 7"
                        min="0"
                        step="0.1"
                        className="flex-1 p-2 border border-gray-300 rounded"
                      />
                      <select
                        value={customVotingPeriodUnit}
                        onChange={(e) => setCustomVotingPeriodUnit(e.target.value as 'seconds' | 'minutes' | 'hours' | 'days')}
                        className="p-2 border border-gray-300 rounded"
                      >
                        <option value="seconds">Seconds</option>
                        <option value="minutes">Minutes</option>
                        <option value="hours">Hours</option>
                        <option value="days">Days</option>
                      </select>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">Leave empty for default (7 days)</p>
                  </div>
                </div>
                <div className="flex gap-2 justify-end pt-4">
                  <Button
                    onClick={() => setShowCreateProposal(false)}
                    variant="outline"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleCreateProposal}
                    className="bg-purple-600 hover:bg-purple-700 text-white"
                  >
                    Create Proposal
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
