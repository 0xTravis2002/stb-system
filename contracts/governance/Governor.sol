// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title IDIDRegistry
 * @notice Interface for DID Registry to get user DID level
 */
interface IDIDRegistry {
    function getDIDLevel(address _wallet) external view returns (uint256);
    function isDIDRegistered(address _wallet) external view returns (bool);
    function recordBehavior(address _wallet, int256 _delta) external;
}

/**
 * @title ProtocolGovernor
 * @dev Simplified governance contract for protocol parameter changes
 * Uses GOV token for voting (current balance, not past votes)
 */
contract ProtocolGovernor is Ownable, ReentrancyGuard {
    IERC20 public govToken;
    
    // Voting parameters (in seconds)
    uint256 public votingDelay = 60; // 1 minute
    uint256 public votingPeriod = 604800; // 1 week (in seconds)
    uint256 public quorumVotes = 4; // 4% of total supply

    // Maximum custom voting period (to prevent abuse)
    uint256 public maxVotingPeriod = 1209600; // 2 weeks (in seconds)

    // DID Registry for voting power boost
    IDIDRegistry public didRegistry;
    bool public didEnabled = true;

    // DID voting boost: level => multiplier (100 = 1x, 200 = 2x, etc.)
    mapping(uint256 => uint256) public didVotingMultipliers;
    
    // Proposal tracking
    uint256 public proposalCount;
    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => mapping(address => bool)) public hasVoted;

    // Vote weight snapshots to prevent flash loan attacks
    mapping(uint256 => mapping(address => uint256)) public voteSnapshots;

    // Timelock for proposal execution delay
    address public timelock;
    uint256 public timelockDelay = 86400; // 1 day
    
    struct Proposal {
        address proposer;
        address[] targets;
        uint256[] values;
        bytes[] calldatas;
        uint256 startTimestamp;
        uint256 endTimestamp;
        uint256 forVotes;
        uint256 againstVotes;
        bool executed;
        bool canceled;
        uint256 queuedAt;
        string description;
    }
    
    enum ProposalState {
        Pending,
        Active,
        Canceled,
        Defeated,
        Succeeded,
        Queued,
        Expired,
        Executed
    }
    
    event ProposalCreated(
        uint256 indexed proposalId,
        address proposer,
        address[] targets,
        uint256[] values,
        bytes[] calldatas,
        string description
    );
    
    event VoteCast(address indexed voter, uint256 proposalId, bool support, uint256 weight);
    event ProposalExecuted(uint256 indexed proposalId);
    event ProposalCanceled(uint256 indexed proposalId);
    
    constructor(address _govToken) Ownable(msg.sender) {
        govToken = IERC20(_govToken);
        
        // Initialize DID voting multipliers (100 = 1x, 200 = 2x, etc.)
        // Level 0 (no DID): 1x
        didVotingMultipliers[0] = 100;
        // Level 1: 2x
        didVotingMultipliers[1] = 200;
        // Level 2: 3x
        didVotingMultipliers[2] = 300;
        // Level 3: 4x
        didVotingMultipliers[3] = 400;
        // Level 4: 5x
        didVotingMultipliers[4] = 500;
        // Level 5: 6x
        didVotingMultipliers[5] = 600;
        // Level 6: 7x
        didVotingMultipliers[6] = 700;
        // Level 7: 8x
        didVotingMultipliers[7] = 800;
        // Level 8: 9x
        didVotingMultipliers[8] = 900;
        // Level 9: 10x
        didVotingMultipliers[9] = 1000;
        // Level 10: 10x (capped at contract limit)
        didVotingMultipliers[10] = 1000;
    }
    
    /**
     * @dev Internal function to create a new governance proposal with optional custom timing
     * @param targets Target addresses for the proposal
     * @param values ETH values for each target
     * @param calldatas Function call data for each target
     * @param description Proposal description
     * @param customVotingDelay Optional custom voting delay in seconds (0 to use default)
     * @param customVotingPeriod Optional custom voting period in seconds (0 to use default)
     */
    function _createProposal(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        string memory description,
        uint256 customVotingDelay,
        uint256 customVotingPeriod
    ) internal returns (uint256) {
        require(targets.length == values.length, "Governor: invalid proposal length");
        require(targets.length == calldatas.length, "Governor: invalid proposal length");
        require(targets.length > 0, "Governor: empty proposal");
        
        uint256 proposalId = proposalCount++;
        
        // Use custom parameters if provided, otherwise use defaults
        uint256 delay = customVotingDelay > 0 ? customVotingDelay : votingDelay;
        uint256 period = customVotingPeriod > 0 ? customVotingPeriod : votingPeriod;
        
        // Validate custom parameters
        require(delay <= 86400, "Governor: voting delay too high"); // Max 1 day
        require(period > 0 && period <= maxVotingPeriod, "Governor: invalid voting period");
        
        uint256 startTimestamp = block.timestamp + delay;
        uint256 endTimestamp = startTimestamp + period;
        
        proposals[proposalId] = Proposal({
            proposer: msg.sender,
            targets: targets,
            values: values,
            calldatas: calldatas,
            startTimestamp: startTimestamp,
            endTimestamp: endTimestamp,
            forVotes: 0,
            againstVotes: 0,
            executed: false,
            canceled: false,
            queuedAt: 0,
            description: description
        });
        
        emit ProposalCreated(proposalId, msg.sender, targets, values, calldatas, description);
        return proposalId;
    }
    
    /**
     * @dev Create a new governance proposal with optional custom timing
     * @param targets Target addresses for the proposal
     * @param values ETH values for each target
     * @param calldatas Function call data for each target
     * @param description Proposal description
     * @param customVotingDelay Optional custom voting delay in seconds (0 to use default)
     * @param customVotingPeriod Optional custom voting period in seconds (0 to use default)
     */
    function propose(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        string memory description,
        uint256 customVotingDelay,
        uint256 customVotingPeriod
    ) external returns (uint256) {
        return _createProposal(targets, values, calldatas, description, customVotingDelay, customVotingPeriod);
    }
    
    /**
     * @dev Create a new governance proposal (backward compatible)
     */
    function propose(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        string memory description
    ) external returns (uint256) {
        return _createProposal(targets, values, calldatas, description, 0, 0);
    }
    
    /**
     * @dev Cast a vote on a proposal with DID boost
     */
    function castVote(uint256 proposalId, bool support) external nonReentrant {
        ProposalState proposalState = state(proposalId);
        require(proposalState == ProposalState.Active, "Governor: voting not active");
        require(!hasVoted[proposalId][msg.sender], "Governor: already voted");

        // Snapshot voting weight on first vote to prevent flash loan attacks
        uint256 baseWeight = voteSnapshots[proposalId][msg.sender];
        if (baseWeight == 0) {
            baseWeight = govToken.balanceOf(msg.sender);
            require(baseWeight > 0, "Governor: no voting power");
            voteSnapshots[proposalId][msg.sender] = baseWeight;
        }

        // Calculate DID boost
        uint256 weight = getVotingPower(msg.sender, baseWeight);

        hasVoted[proposalId][msg.sender] = true;

        if (support) {
            proposals[proposalId].forVotes += weight;
        } else {
            proposals[proposalId].againstVotes += weight;
        }

        // Record behavior score: governance participation +2
        if (didEnabled && address(didRegistry) != address(0)) {
            didRegistry.recordBehavior(msg.sender, 2);
        }

        emit VoteCast(msg.sender, proposalId, support, weight);
    }

    /**
     * @dev Calculate voting power with DID boost
     * @param voter The voter address
     * @param baseWeight The base voting weight (GOV balance)
     * @return The boosted voting power
     */
    function getVotingPower(address voter, uint256 baseWeight) public view returns (uint256) {
        if (!didEnabled || address(didRegistry) == address(0)) {
            return baseWeight;
        }

        try didRegistry.getDIDLevel(voter) returns (uint256 level) {
            uint256 multiplier = didVotingMultipliers[level];
            return (baseWeight * multiplier) / 100;
        } catch {
            return baseWeight;
        }
    }
    
    /**
     * @dev Queue a successful proposal for timelock execution
     */
    function queue(uint256 proposalId) external nonReentrant {
        require(state(proposalId) == ProposalState.Succeeded, "Governor: proposal not queuable");

        Proposal storage proposal = proposals[proposalId];
        proposal.queuedAt = block.timestamp;
    }

    /**
     * @dev Execute a queued proposal after timelock delay
     */
    function execute(uint256 proposalId) external nonReentrant {
        ProposalState proposalState = state(proposalId);
        require(proposalState == ProposalState.Queued, "Governor: proposal not queued");

        Proposal storage proposal = proposals[proposalId];
        require(
            block.timestamp >= proposal.queuedAt + timelockDelay,
            "Governor: timelock delay not met"
        );

        // If timelock is set, only timelock can execute
        if (timelock != address(0)) {
            require(msg.sender == timelock, "Governor: only timelock can execute");
        }

        proposal.executed = true;

        for (uint256 i = 0; i < proposal.targets.length; i++) {
            (bool success, ) = proposal.targets[i].call{value: proposal.values[i]}(proposal.calldatas[i]);
            require(success, "Governor: proposal execution failed");
        }

        emit ProposalExecuted(proposalId);
    }

    /**
     * @dev Cancel a proposal (proposer, owner, or anyone if expired)
     */
    function cancel(uint256 proposalId) external {
        Proposal storage proposal = proposals[proposalId];
        ProposalState proposalState = state(proposalId);

        if (msg.sender == owner()) {
            require(
                proposalState == ProposalState.Pending ||
                proposalState == ProposalState.Active ||
                proposalState == ProposalState.Succeeded,
                "Governor: cannot cancel in current state"
            );
        } else if (proposalState == ProposalState.Pending) {
            require(msg.sender == proposal.proposer, "Governor: not proposer");
        } else if (block.timestamp > proposal.endTimestamp) {
            // Anyone can cancel expired proposals
            require(
                proposalState != ProposalState.Executed &&
                proposalState != ProposalState.Canceled,
                "Governor: proposal already finalized"
            );
        } else {
            revert("Governor: cannot cancel");
        }

        proposal.canceled = true;
        emit ProposalCanceled(proposalId);
    }
    
    /**
     * @dev Set DID Registry address (only owner)
     * @param _didRegistry The DID Registry contract address
     */
    function setDIDRegistry(address _didRegistry) external onlyOwner {
        didRegistry = IDIDRegistry(_didRegistry);
    }

    /**
     * @dev Enable/disable DID boost (only owner)
     * @param _enabled Whether DID boost is enabled
     */
    function setDIDEnabled(bool _enabled) external onlyOwner {
        didEnabled = _enabled;
    }

    /**
     * @dev Set the Timelock contract address (only owner)
     * @param _timelock The Timelock contract address
     */
    function setTimelock(address _timelock) external onlyOwner {
        require(_timelock != address(0), "Governor: invalid timelock address");
        timelock = _timelock;
    }

    /**
     * @dev Set the timelock delay (only owner)
     * @param _delay The timelock delay in seconds
     */
    function setTimelockDelay(uint256 _delay) external onlyOwner {
        require(_delay <= 1209600, "Governor: delay too high"); // Max 2 weeks
        timelockDelay = _delay;
    }

    /**
     * @dev Set DID voting multiplier for a specific level (only owner)
     * @param level The DID level
     * @param multiplier The multiplier (100 = 1x, 200 = 2x, etc.)
     */
    function setDIDVotingMultiplier(uint256 level, uint256 multiplier) external onlyOwner {
        require(multiplier >= 100, "Governor: multiplier must be at least 1x");
        require(multiplier <= 1000, "Governor: multiplier too high");
        didVotingMultipliers[level] = multiplier;
    }

    /**
     * @dev Get the state of a proposal
     */
    function state(uint256 proposalId) public view returns (ProposalState) {
        Proposal storage proposal = proposals[proposalId];

        if (proposal.canceled) {
            return ProposalState.Canceled;
        }

        if (proposal.executed) {
            return ProposalState.Executed;
        }

        if (block.timestamp <= proposal.startTimestamp) {
            return ProposalState.Pending;
        }
        
        if (block.timestamp <= proposal.endTimestamp) {
            return ProposalState.Active;
        }
        
        uint256 totalSupply = govToken.totalSupply();
        uint256 quorum = (totalSupply * quorumVotes) / 100;
        
        if (proposal.forVotes + proposal.againstVotes < quorum) {
            return ProposalState.Defeated;
        }
        
        if (proposal.forVotes > proposal.againstVotes) {
            if (proposal.queuedAt > 0) {
                return ProposalState.Queued;
            }
            return ProposalState.Succeeded;
        }

        return ProposalState.Defeated;
    }
    
    /**
     * @dev Get proposal details
     */
    function getProposal(uint256 proposalId) external view returns (
        address proposer,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        uint256 startTimestamp,
        uint256 endTimestamp,
        uint256 forVotes,
        uint256 againstVotes,
        bool executed,
        bool canceled,
        uint256 queuedAt,
        string memory description
    ) {
        Proposal storage proposal = proposals[proposalId];
        return (
            proposal.proposer,
            proposal.targets,
            proposal.values,
            proposal.calldatas,
            proposal.startTimestamp,
            proposal.endTimestamp,
            proposal.forVotes,
            proposal.againstVotes,
            proposal.executed,
            proposal.canceled,
            proposal.queuedAt,
            proposal.description
        );
    }
}
