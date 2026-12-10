// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IDIDRegistry {
    function getDIDLevel(address _wallet) external view returns (uint256);
    function isDIDRegistered(address _wallet) external view returns (bool);
}

interface INonfungiblePositionManager {
    struct Position {
        uint96 nonce;
        address operator;
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint256 feeGrowthInside0LastX128;
        uint256 feeGrowthInside1LastX128;
        uint128 tokensOwed0;
        uint128 tokensOwed1;
    }
    function ownerOf(uint256 tokenId) external view returns (address);
    function safeTransferFrom(address from, address to, uint256 tokenId) external;
    function positions(uint256 tokenId) external view returns (Position memory);
}

/**
 * @title LiquidityMining
 * @notice Liquidity mining contract — stake Uniswap V3 NFT positions to earn GOV rewards.
 *         Each staked position contributes its `liquidity` value as the weight for reward distribution.
 *         DID-registered users earn a boosted reward multiplier.
 */
contract LiquidityMining is Ownable, ReentrancyGuard, IERC721Receiver {
    using SafeERC20 for IERC20;

    // Staked position record
    struct StakedPosition {
        address owner;
        uint256 tokenId;
        uint128 liquidity;       // liquidity value from the V3 position
        uint256 rewardDebt;       // reward debt (accGovPerLiquidity * liquidity, scaled)
        uint256 stakeTime;        // block.timestamp of stake
    }

    // GOV reward token
    IERC20 public govToken;
    INonfungiblePositionManager public positionManager;

    // Pool filter: only positions matching these three values can be staked
    address public poolToken0;
    address public poolToken1;
    uint24 public poolFee;

    // Reward accounting
    uint256 public rewardPerBlock;
    uint256 public lastRewardBlock;
    uint256 public accGovPerLiquidity;      // accumulated GOV per unit of liquidity (scaled by 1e36)
    uint256 public totalLiquidityStaked;    // sum of all staked position liquidity values
    uint256 public totalRewardsPaid;

    uint256 public constant PRECISION = 1e36;

    // DID Registry for reward boost
    IDIDRegistry public didRegistry;
    bool public didBoostEnabled = true;
    mapping(uint256 => uint256) public didRewardMultipliers;  // 100 = 1x, 200 = 2x, ...

    // Staked positions
    mapping(uint256 => StakedPosition) public stakedPositions;   // tokenId => position
    mapping(address => uint256[]) public userTokenIds;            // user => staked tokenId list
    mapping(address => uint256) public userTotalLiquidity;        // user => sum of staked liquidity

    // Events
    event Stake(address indexed user, uint256 tokenId, uint128 liquidity);
    event Withdraw(address indexed user, uint256 tokenId, uint128 liquidity);
    event ClaimReward(address indexed user, uint256 amount);
    event RewardPerBlockUpdated(uint256 oldRate, uint256 newRate);
    event DIDRegistrySet(address indexed registry);
    event DIDBoostToggled(bool enabled);
    event PoolUpdated(address token0, address token1, uint24 fee);

    /**
     * @param _positionManager  Uniswap V3 NonfungiblePositionManager address
     * @param _govToken         GOV token address
     * @param _rewardPerBlock   GOV reward per block (18 decimals)
     * @param _poolToken0       Token0 of the target liquidity pool
     * @param _poolToken1       Token1 of the target liquidity pool
     * @param _poolFee          Fee tier of the target pool (e.g. 3000 for 0.3%)
     * @param _initialOwner     Initial contract owner
     */
    constructor(
        address _positionManager,
        address _govToken,
        uint256 _rewardPerBlock,
        address _poolToken0,
        address _poolToken1,
        uint24 _poolFee,
        address _initialOwner
    ) Ownable(_initialOwner) {
        require(_positionManager != address(0), "Invalid PositionManager");
        require(_govToken != address(0), "Invalid GOV token");
        require(_poolToken0 != address(0) && _poolToken1 != address(0), "Invalid pool tokens");
        require(_poolToken0 != _poolToken1, "Same token pair");

        positionManager = INonfungiblePositionManager(_positionManager);
        govToken = IERC20(_govToken);
        rewardPerBlock = _rewardPerBlock;
        lastRewardBlock = block.number;

        // Order tokens canonically
        if (_poolToken0 < _poolToken1) {
            poolToken0 = _poolToken0;
            poolToken1 = _poolToken1;
        } else {
            poolToken0 = _poolToken1;
            poolToken1 = _poolToken0;
        }
        poolFee = _poolFee;

        // DID reward multipliers (100 = 1x)
        didRewardMultipliers[0] = 100; didRewardMultipliers[1] = 200;
        didRewardMultipliers[2] = 300; didRewardMultipliers[3] = 400;
        didRewardMultipliers[4] = 500; didRewardMultipliers[5] = 600;
        didRewardMultipliers[6] = 700; didRewardMultipliers[7] = 800;
        didRewardMultipliers[8] = 900; didRewardMultipliers[9] = 1000;
        didRewardMultipliers[10] = 1000;
    }

    // ERC-721 receiver (required for safeTransferFrom to this contract)
    function onERC721Received(address, address, uint256, bytes calldata) external pure override returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }

    // ───── Pool helpers ─────

    function _isValidPool(uint256 tokenId) internal view returns (bool) {
        INonfungiblePositionManager.Position memory pos = positionManager.positions(tokenId);
        return (pos.token0 == poolToken0 && pos.token1 == poolToken1 && pos.fee == poolFee);
    }

    // ───── Reward accounting ─────

    function updatePool() public {
        if (block.number <= lastRewardBlock) return;
        if (totalLiquidityStaked == 0) {
            lastRewardBlock = block.number;
            return;
        }
        uint256 blocks = block.number - lastRewardBlock;
        uint256 reward = blocks * rewardPerBlock;
        accGovPerLiquidity += (reward * PRECISION) / totalLiquidityStaked;
        lastRewardBlock = block.number;
    }

    function _pendingReward(address user) internal view returns (uint256) {
        uint256 totalLiq = userTotalLiquidity[user];
        if (totalLiq == 0) return 0;

        uint256 _accGovPerLiq = accGovPerLiquidity;
        if (block.number > lastRewardBlock && totalLiquidityStaked > 0) {
            uint256 blocks = block.number - lastRewardBlock;
            uint256 reward = blocks * rewardPerBlock;
            _accGovPerLiq += (reward * PRECISION) / totalLiquidityStaked;
        }

        // Sum pending across all user positions
        uint256[] storage ids = userTokenIds[user];
        uint256 pending;
        for (uint256 i = 0; i < ids.length; i++) {
            StakedPosition storage sp = stakedPositions[ids[i]];
            if (sp.liquidity == 0) continue;
            uint256 earned = (sp.liquidity * _accGovPerLiq) / PRECISION;
            uint256 posPending = earned > sp.rewardDebt ? earned - sp.rewardDebt : 0;
            pending += posPending;
        }
        return pending;
    }

    /// @notice External view: get pending GOV reward for an address
    function pendingReward(address user) external view returns (uint256) {
        return _pendingReward(user);
    }

    function _applyDIDBoost(address user, uint256 baseAmount) internal view returns (uint256) {
        if (!didBoostEnabled || address(didRegistry) == address(0)) return baseAmount;
        try didRegistry.getDIDLevel(user) returns (uint256 level) {
            uint256 mult = didRewardMultipliers[level];
            return (baseAmount * mult) / 100;
        } catch {
            return baseAmount;
        }
    }

    // ───── Core operations ─────

    function stake(uint256 tokenId) external nonReentrant {
        require(positionManager.ownerOf(tokenId) == msg.sender, "Not owner of position");
        require(stakedPositions[tokenId].liquidity == 0, "Already staked");
        require(_isValidPool(tokenId), "Position not for target pool");

        INonfungiblePositionManager.Position memory pos = positionManager.positions(tokenId);
        require(pos.liquidity > 0, "Position has no liquidity");

        updatePool();

        // Claim any existing pending rewards before adding new stake
        uint256 pending = _pendingReward(msg.sender);
        if (pending > 0) {
            uint256 boosted = _applyDIDBoost(msg.sender, pending);
            _safeGovTransfer(msg.sender, boosted);
        }

        // Receive NFT
        positionManager.safeTransferFrom(msg.sender, address(this), tokenId);

        // Record
        stakedPositions[tokenId] = StakedPosition({
            owner: msg.sender,
            tokenId: tokenId,
            liquidity: pos.liquidity,
            rewardDebt: (uint256(pos.liquidity) * accGovPerLiquidity) / PRECISION,
            stakeTime: block.timestamp
        });
        userTokenIds[msg.sender].push(tokenId);
        userTotalLiquidity[msg.sender] += pos.liquidity;
        totalLiquidityStaked += pos.liquidity;

        emit Stake(msg.sender, tokenId, pos.liquidity);
    }

    function withdraw(uint256 tokenId) external nonReentrant {
        StakedPosition storage sp = stakedPositions[tokenId];
        require(sp.owner == msg.sender, "Not your position");
        require(sp.liquidity > 0, "Not staked");

        updatePool();

        // Calculate and send pending rewards
        uint256 pending = _pendingReward(msg.sender);
        if (pending > 0) {
            uint256 boosted = _applyDIDBoost(msg.sender, pending);
            // Mark this position's debt as paid before transferring
            sp.rewardDebt = (uint256(sp.liquidity) * accGovPerLiquidity) / PRECISION;
            _safeGovTransfer(msg.sender, boosted);
        }

        uint128 liq = sp.liquidity;
        totalLiquidityStaked -= liq;
        userTotalLiquidity[msg.sender] -= liq;

        // Remove from user's token list
        _removeUserToken(msg.sender, tokenId);

        // Clear storage
        delete stakedPositions[tokenId];

        // Return NFT
        positionManager.safeTransferFrom(address(this), msg.sender, tokenId);

        emit Withdraw(msg.sender, tokenId, liq);
    }

    function claimReward() external nonReentrant {
        require(userTokenIds[msg.sender].length > 0, "No staked positions");

        updatePool();

        uint256 pending = _pendingReward(msg.sender);
        require(pending > 0, "No pending rewards");

        // Update all position reward debts
        uint256[] storage ids = userTokenIds[msg.sender];
        for (uint256 i = 0; i < ids.length; i++) {
            StakedPosition storage sp = stakedPositions[ids[i]];
            if (sp.liquidity > 0) {
                sp.rewardDebt = (uint256(sp.liquidity) * accGovPerLiquidity) / PRECISION;
            }
        }

        uint256 boosted = _applyDIDBoost(msg.sender, pending);
        _safeGovTransfer(msg.sender, boosted);

        emit ClaimReward(msg.sender, boosted);
    }

    function _removeUserToken(address user, uint256 tokenId) internal {
        uint256[] storage ids = userTokenIds[user];
        for (uint256 i = 0; i < ids.length; i++) {
            if (ids[i] == tokenId) {
                ids[i] = ids[ids.length - 1];
                ids.pop();
                return;
            }
        }
    }

    function _safeGovTransfer(address to, uint256 amount) internal {
        uint256 bal = govToken.balanceOf(address(this));
        uint256 sendAmount = amount > bal ? bal : amount;
        if (sendAmount > 0) {
            govToken.safeTransfer(to, sendAmount);
            totalRewardsPaid += sendAmount;
        }
    }

    // ───── Read-only ─────

    function getUserTokenIds(address user) external view returns (uint256[] memory) {
        return userTokenIds[user];
    }

    function getUserStakedCount(address user) external view returns (uint256) {
        return userTokenIds[user].length;
    }

    function getPoolInfo() external view returns (
        uint256 _totalLiquidityStaked,
        uint256 _rewardPerBlock,
        uint256 _accGovPerLiquidity,
        uint256 _lastRewardBlock,
        address _poolToken0,
        address _poolToken1,
        uint24 _poolFee
    ) {
        return (totalLiquidityStaked, rewardPerBlock, accGovPerLiquidity, lastRewardBlock, poolToken0, poolToken1, poolFee);
    }

    function getUserRewardMultiplier(address user) external view returns (uint256) {
        if (!didBoostEnabled || address(didRegistry) == address(0)) return 100;
        try didRegistry.getDIDLevel(user) returns (uint256 level) {
            return didRewardMultipliers[level];
        } catch {
            return 100;
        }
    }

    // ───── Admin ─────

    function setRewardPerBlock(uint256 _rewardPerBlock) external onlyOwner {
        updatePool();
        uint256 old = rewardPerBlock;
        rewardPerBlock = _rewardPerBlock;
        emit RewardPerBlockUpdated(old, _rewardPerBlock);
    }

    function setDIDRegistry(address _didRegistry) external onlyOwner {
        didRegistry = IDIDRegistry(_didRegistry);
        emit DIDRegistrySet(_didRegistry);
    }

    function setDIDBoostEnabled(bool _enabled) external onlyOwner {
        didBoostEnabled = _enabled;
        emit DIDBoostToggled(_enabled);
    }

    function setDIDRewardMultiplier(uint256 level, uint256 multiplier) external onlyOwner {
        require(multiplier >= 100, "Below 1x");
        require(multiplier <= 1000, "Above 10x");
        didRewardMultipliers[level] = multiplier;
    }

    function setPool(address _token0, address _token1, uint24 _fee) external onlyOwner {
        require(_token0 != address(0) && _token1 != address(0), "Invalid tokens");
        require(_token0 != _token1, "Same token");
        require(totalLiquidityStaked == 0, "Pool has active stakes");
        if (_token0 < _token1) {
            poolToken0 = _token0; poolToken1 = _token1;
        } else {
            poolToken0 = _token1; poolToken1 = _token0;
        }
        poolFee = _fee;
        emit PoolUpdated(poolToken0, poolToken1, _fee);
    }

    function withdrawExcessGov(uint256 amount) external onlyOwner {
        uint256 bal = govToken.balanceOf(address(this));
        require(amount <= bal, "Insufficient balance");
        govToken.safeTransfer(msg.sender, amount);
    }
}
