// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title GOVRewardDistributor
 * @dev Distributes GOV tokens as rewards for STB minting
 * First-time minters receive GOV rewards based on minted amount
 */
contract GOVRewardDistributor is Ownable {
    using SafeERC20 for IERC20;
    
    IERC20 public govToken;
    address public protocolEngine;
    
    // Reward configuration
    uint256 public rewardPerSTB; // GOV per STB (scaled by 1e18)
    uint256 public totalRewardPool; // Total GOV allocated for rewards
    uint256 public totalDistributed; // Total GOV distributed
    
    // User tracking
    mapping(address => uint256) public totalMinted; // Total STB minted by user
    mapping(address => uint256) public pendingRewards; // Pending GOV rewards
    mapping(address => bool) public hasReceivedFirstReward; // Track first reward
    
    // Events
    event RewardDistributed(address indexed user, uint256 stbAmount, uint256 govReward);
    event RewardClaimed(address indexed user, uint256 amount);
    event RewardPoolIncreased(uint256 oldAmount, uint256 newAmount);
    event RewardPoolWithdrawn(address indexed owner, uint256 amount);
    event RewardRateUpdated(uint256 oldRate, uint256 newRate);
    event ProtocolEngineUpdated(address indexed oldEngine, address indexed newEngine);
    
    /**
     * @dev Constructor to initialize the reward distributor
     * @param _govToken Address of the GOV token
     * @param _protocolEngine Address of the ProtocolEngine contract
     * @param _rewardPerSTB Initial reward rate (GOV per STB, scaled by 1e18)
     * @param _initialRewardPool Initial reward pool size
     * @param _initialOwner Address of the initial owner
     */
    constructor(
        address _govToken,
        address _protocolEngine,
        uint256 _rewardPerSTB,
        uint256 _initialRewardPool,
        address _initialOwner
    ) Ownable(_initialOwner) {
        require(_govToken != address(0), "Invalid GOV token address");
        require(_protocolEngine != address(0), "Invalid protocol engine address");
        
        govToken = IERC20(_govToken);
        protocolEngine = _protocolEngine;
        rewardPerSTB = _rewardPerSTB;
        totalRewardPool = _initialRewardPool;
    }
    
    /**
     * @dev Modifier to restrict access to only ProtocolEngine
     */
    modifier onlyProtocolEngine() {
        require(msg.sender == protocolEngine, "Caller is not protocol engine");
        _;
    }
    
    /**
     * @dev Set ProtocolEngine address
     * @param _protocolEngine New ProtocolEngine address
     */
    function setProtocolEngine(address _protocolEngine) external onlyOwner {
        require(_protocolEngine != address(0), "Invalid protocol engine address");
        address oldEngine = protocolEngine;
        protocolEngine = _protocolEngine;
        emit ProtocolEngineUpdated(oldEngine, _protocolEngine);
    }
    
    /**
     * @dev Update reward rate
     * @param newRate New reward rate (GOV per STB, scaled by 1e18)
     */
    function setRewardRate(uint256 newRate) external onlyOwner {
        uint256 oldRate = rewardPerSTB;
        rewardPerSTB = newRate;
        emit RewardRateUpdated(oldRate, newRate);
    }
    
    /**
     * @dev Increase reward pool
     * @param amount Amount of GOV to add to reward pool
     */
    function increaseRewardPool(uint256 amount) external onlyOwner {
        require(govToken.transferFrom(msg.sender, address(this), amount), "Transfer failed");
        uint256 oldAmount = totalRewardPool;
        totalRewardPool += amount;
        emit RewardPoolIncreased(oldAmount, totalRewardPool);
    }
    
    /**
     * @dev Distribute reward for STB minting (called by ProtocolEngine)
     * @param user Address of the user who minted STB
     * @param stbAmount Amount of STB minted
     */
    function distributeReward(address user, uint256 stbAmount) external onlyProtocolEngine {
        require(stbAmount > 0, "Invalid STB amount");
        
        // Check if this is user's first mint
        if (!hasReceivedFirstReward[user]) {
            // Calculate reward: stbAmount * rewardPerSTB / 1e18
            uint256 reward = (stbAmount * rewardPerSTB) / 1e18;
            
            // Check if reward pool has enough funds
            if (totalDistributed + reward <= totalRewardPool) {
                pendingRewards[user] += reward;
                totalDistributed += reward;
                hasReceivedFirstReward[user] = true;
                
                emit RewardDistributed(user, stbAmount, reward);
            }
        }
        
        // Track total minted amount
        totalMinted[user] += stbAmount;
    }
    
    /**
     * @dev Claim pending GOV rewards
     */
    function claimReward() external {
        uint256 reward = pendingRewards[msg.sender];
        require(reward > 0, "No pending rewards");
        
        pendingRewards[msg.sender] = 0;
        
        govToken.safeTransfer(msg.sender, reward);
        
        emit RewardClaimed(msg.sender, reward);
    }
    
    /**
     * @dev Withdraw remaining reward pool (only owner, emergency only)
     */
    function withdrawRewardPool() external onlyOwner {
        uint256 remaining = totalRewardPool - totalDistributed;
        require(remaining > 0, "No remaining rewards");
        
        govToken.safeTransfer(msg.sender, remaining);
        totalRewardPool = totalDistributed;
        
        emit RewardPoolWithdrawn(msg.sender, remaining);
    }
    
    /**
     * @dev Get user reward info
     * @param user Address to check
     * @return pending Pending GOV rewards
     * @return totalMintedAmount Total STB minted
     * @return receivedFirstReward Whether user received first reward
     */
    function getUserRewardInfo(address user) external view returns (
        uint256 pending,
        uint256 totalMintedAmount,
        bool receivedFirstReward
    ) {
        pending = pendingRewards[user];
        totalMintedAmount = totalMinted[user];
        receivedFirstReward = hasReceivedFirstReward[user];
    }
    
    /**
     * @dev Get contract stats
     * @return poolSize Total reward pool size
     * @return distributed Total GOV distributed
     * @return remaining Remaining GOV in pool
     */
    function getContractStats() external view returns (
        uint256 poolSize,
        uint256 distributed,
        uint256 remaining
    ) {
        poolSize = totalRewardPool;
        distributed = totalDistributed;
        remaining = totalRewardPool - totalDistributed;
    }
    
    /**
     * @dev Get contract balance
     */
    function getContractBalance() external view returns (uint256) {
        return govToken.balanceOf(address(this));
    }
}
