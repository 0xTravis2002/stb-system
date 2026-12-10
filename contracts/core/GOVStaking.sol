// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title GOVStaking
/// @notice Time-weighted staking: rewards proportional to (GOV staked × staking duration)
contract GOVStaking is Ownable {
    IERC20 public govToken;
    IERC20 public stbToken;
    address public engine;
    address public treasury;

    struct Stake {
        uint256 amount;          // GOV staked
        uint256 since;           // timestamp when last staked (or 0 if not staking)
        uint256 rewardDebt;      // accumulated reward debt (used for accumulator)
    }

    mapping(address => Stake) public stakes;
    uint256 public totalStaked;

    // Time-weighted accumulator
    // rewardPerWeight: accumulated STB reward per (GOV × second), scaled by 1e36
    uint256 public rewardPerWeight;
    uint256 public lastUpdate;
    uint256 public rewardEndTime;

    // Remaining rewards to distribute (streamed over time)
    uint256 public rewardRate;    // STB per second (18 decimals)
    uint256 public rewardBalance;

    event EngineSet(address indexed engine);
    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event RewardsClaimed(address indexed user, uint256 amount);
    event RewardsNotified(uint256 amount, uint256 duration);

    modifier onlyEngine() {
        require(msg.sender == engine, "GOVStaking: only engine");
        _;
    }

    constructor(address _owner, address _govToken, address _stbToken) Ownable(_owner) {
        govToken = IERC20(_govToken);
        stbToken = IERC20(_stbToken);
    }

    function setEngine(address _engine) external onlyOwner {
        require(_engine != address(0), "GOVStaking: invalid engine address");
        engine = _engine;
        emit EngineSet(_engine);
    }

    function setTreasury(address _treasury) external onlyOwner {
        require(_treasury != address(0), "GOVStaking: invalid treasury address");
        treasury = _treasury;
    }

    function stakedBalanceOf(address user) external view returns (uint256) {
        return stakes[user].amount;
    }

    // ── Accumulator logic ──

    function _updateRewardPerWeight() private {
        if (totalStaked == 0) {
            lastUpdate = block.timestamp;
            return;
        }
        uint256 elapsed = _rewardElapsed();
        if (elapsed == 0) return;

        // rewardPerWeight += (elapsed × rewardRate × 1e36) / totalStaked
        rewardPerWeight += (elapsed * rewardRate * 1e36) / totalStaked;
        uint256 consumed = elapsed * rewardRate;
        if (consumed > rewardBalance) consumed = rewardBalance;
        rewardBalance -= consumed;
        lastUpdate = block.timestamp;
    }

    function _rewardElapsed() private view returns (uint256) {
        if (block.timestamp > rewardEndTime) return 0;
        return block.timestamp - lastUpdate;
    }

    // ── Called by Treasury (or owner directly) ──
    // STB should already be transferred to this contract before calling

    function notifyRewards(uint256 amount) external {
        require(msg.sender == owner() || msg.sender == treasury, "GOVStaking: not authorized");
        _updateRewardPerWeight();
        rewardBalance += amount;
        // Stream over 7 days (reset each time new rewards are added)
        rewardRate = rewardBalance / 7 days;
        rewardEndTime = block.timestamp + 7 days;
        emit RewardsNotified(amount, 7 days);
    }

    // ── Called by ProtocolEngine ──

    /// @dev Engine calls this after transferring GOV to this contract
    function stake(address user, uint256 amount) external onlyEngine {
        _updateRewardPerWeight();

        if (stakes[user].amount > 0) {
            uint256 pending = _pendingReward(user);
            if (pending > 0) {
                stbToken.transfer(user, pending);
                emit RewardsClaimed(user, pending);
            }
        }

        stakes[user].amount += amount;
        stakes[user].since = block.timestamp;
        stakes[user].rewardDebt = (stakes[user].amount * rewardPerWeight) / 1e36;
        totalStaked += amount;
        emit Staked(user, amount);
    }

    /// @dev Engine calls this, GOV is sent back to user
    function unstake(address user, uint256 amount) external onlyEngine {
        _updateRewardPerWeight();
        require(stakes[user].amount >= amount, "GOVStaking: insufficient stake");

        uint256 pending = _pendingReward(user);
        if (pending > 0) {
            stbToken.transfer(user, pending);
            emit RewardsClaimed(user, pending);
        }

        stakes[user].amount -= amount;
        stakes[user].since = stakes[user].amount > 0 ? block.timestamp : 0;
        stakes[user].rewardDebt = (stakes[user].amount * rewardPerWeight) / 1e36;
        totalStaked -= amount;

        govToken.transfer(user, amount);
        emit Unstaked(user, amount);
    }

    // ── Public (anyone can call for any user) ──

    function claimRewards(address user) external {
        _updateRewardPerWeight();
        uint256 pending = _pendingReward(user);
        require(pending > 0, "GOVStaking: no rewards");
        stakes[user].since = block.timestamp;
        stakes[user].rewardDebt = (stakes[user].amount * rewardPerWeight) / 1e36;
        stbToken.transfer(user, pending);
        emit RewardsClaimed(user, pending);
    }

    // ── Views ──

    function pendingReward(address user) external view returns (uint256) {
        return _pendingReward(user);
    }

    function _pendingReward(address user) private view returns (uint256) {
        Stake memory s = stakes[user];
        if (s.amount == 0) return 0;

        uint256 currentRPW = rewardPerWeight;
        if (totalStaked > 0) {
            uint256 elapsed = _rewardElapsed();
            if (elapsed > 0) {
                currentRPW += (elapsed * rewardRate * 1e36) / totalStaked;
            }
        }

        uint256 accumulated = (s.amount * currentRPW) / 1e36;
        return accumulated - s.rewardDebt;
    }
}
